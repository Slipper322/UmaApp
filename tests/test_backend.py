import json
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from backend.main import app
from backend.database.connection import get_db
from backend.database.models import Base, Uma
from backend.services.stats_service import StatsService

# Изолированная тестовая БД в памяти
SQLALCHEMY_DATABASE_URL = "sqlite:///:memory:"
engine = create_engine(
    SQLALCHEMY_DATABASE_URL,
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)
TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


def override_get_db():
    db = TestingSessionLocal()
    try:
        yield db
    finally:
        db.close()


app.dependency_overrides[get_db] = override_get_db
client = TestClient(app)


@pytest.fixture(autouse=True)
def setup_database():
    Base.metadata.create_all(bind=engine)
    yield
    Base.metadata.drop_all(bind=engine)


def test_stats_service_empty_and_basic():
    """Проверка расчета метрик на пустом наборе и базовых данных."""
    empty = StatsService.calculate_profile_stats([])
    assert empty["count"] == 0
    assert empty["avg"] == 0
    assert empty["team_carry_weight"] == 0

    # Забеги передаются от новых к старым (DESC)
    runs = [52000, 51000, 50000]
    stats = StatsService.calculate_profile_stats(runs, global_avg=50000.0, global_std=1000.0)
    assert stats["count"] == 3
    assert stats["max"] == 52000
    assert stats["min"] == 50000
    assert stats["avg"] == 51000.0
    assert stats["median"] == 51000.0
    assert stats["z_score"] == 1.0
    assert stats["abs_diff"] == 2000
    assert stats["trend_slope"] > 0

    # Проверка асимметрии (skewness): перекос к максимуму дает отрицательный skewness
    runs_skew = [50000, 50000, 10000]
    stats_skew = StatsService.calculate_profile_stats(runs_skew)
    assert stats_skew["skewness"] < 0


def test_roster_runs_and_stats_flow():
    """Интеграционный тест: профили, ростер 5x3, защита от дублей, забеги и аналитика."""
    db = TestingSessionLocal()
    uma_1 = Uma(name="Special Week", image_url="https://example.com/sw.png")
    uma_2 = Uma(name="Silence Suzuka", image_url="https://example.com/ss.png")
    db.add_all([uma_1, uma_2])
    db.commit()
    db.refresh(uma_1)
    db.refresh(uma_2)
    db.close()

    # 1. Создание двух билдов для одной Умы и одного для второй
    p1 = client.post("/api/profiles/", json={"uma_id": uma_1.id, "description": "Medium Build"}).json()
    p2 = client.post("/api/profiles/", json={"uma_id": uma_1.id, "description": "Long Build"}).json()
    p3 = client.post("/api/profiles/", json={"uma_id": uma_2.id, "description": "Mile Build"}).json()

    all_profs = client.get("/api/profiles/all").json()
    assert len(all_profs) == 3
    assert all(p["uma_id"] in (uma_1.id, uma_2.id) for p in all_profs)

    # 2. Назначение в активные слоты ростера
    act_1 = client.post(f"/api/profiles/{p1['id']}/activate-slot", json={"slot": "medium_1"})
    assert act_1.status_code == 200
    assert act_1.json()["slot"] == "medium_1"

    # Попытка поставить другую вариацию той же Uma в другой слот должна вернуть 400
    act_dup = client.post(f"/api/profiles/{p2['id']}/activate-slot", json={"slot": "long_1"})
    assert act_dup.status_code == 400

    act_3 = client.post(f"/api/profiles/{p3['id']}/activate-slot", json={"slot": "mile_1"})
    assert act_3.status_code == 200

    roster_res = client.get("/api/profiles/active-roster").json()
    assert "medium_1" in roster_res["roster"]
    assert "mile_1" in roster_res["roster"]

    # 3. Добавление одиночного и пакетного забегов
    run_res = client.post(f"/api/runs/target/{p1['id']}", json={"score": 55000})
    assert run_res.status_code == 200

    bulk_res = client.post(f"/api/runs/target/{p1['id']}/bulk", json={"scores": [54000, 56000]})
    assert bulk_res.status_code == 200
    assert bulk_res.json()["added_count"] == 2

    client.post(f"/api/runs/target/{p3['id']}", json={"score": 50000})

    # 4. Проверка эндпоинтов статистики
    dash = client.get("/api/stats/dashboard").json()
    assert dash["status"] == "success"
    assert dash["global"]["count"] == 4
    assert len(dash["roster"]["Medium"]) == 1
    assert dash["roster"]["Medium"][0]["stats"]["avg"] == 55000.0
    assert dash["dist_summaries"]["Medium"]["leader_id"] == p1["id"]

    compare = client.get(f"/api/stats/compare?profile_ids={p1['id']}&profile_ids={p3['id']}").json()
    assert compare["status"] == "success"
    assert len(compare["data"]) == 2

    toplists = client.get("/api/stats/top-lists").json()
    assert toplists["status"] == "success"
    assert toplists["top_avg"][0]["id"] == p1["id"]

    # 5. Очистка слота
    rem_res = client.post("/api/profiles/remove-slot", json={"slot": "medium_1"})
    assert rem_res.status_code == 200
    roster_after = client.get("/api/profiles/active-roster").json()
    assert "medium_1" not in roster_after["roster"]


def test_admin_crud_and_json_import():
    """Проверка импорта Game8 JSON и админского CRUD."""
    sample_json = {
        "collectionArraySchema": {
            "collectionItems": [
                {"name": "Oguri Cap (Starlight Beat)", "imageUrl": "https://example.com/oguri.png"},
                {"name": "Gold Ship (Red Strife)", "imageUrl": "https://example.com/golshi.png"},
            ]
        }
    }
    upload_res = client.post(
        "/api/settings/actualize-umas-json",
        files={"file": ("650.json", json.dumps(sample_json), "application/json")},
    )
    assert upload_res.status_code == 200
    assert upload_res.json()["added"] == 2

    umas = client.get("/api/umas/").json()
    assert len(umas) == 2
    oguri = next(u for u in umas if u["name"] == "Oguri Cap")

    prof = client.post("/api/profiles/", json={"uma_id": oguri["id"], "description": "Dirt Ace"}).json()
    run = client.post(f"/api/runs/target/{prof['id']}", json={"score": 48000}).json()

    # Обновление забега и профиля через админку
    upd_run = client.put(f"/api/admin/runs/{run['run_id']}", json={"score": 49500})
    assert upd_run.status_code == 200

    runs_list = client.get(f"/api/admin/profiles/{prof['id']}/runs").json()
    assert runs_list[0]["score"] == 49500

    upd_prof = client.put(f"/api/admin/profiles/{prof['id']}", json={"description": "Dirt Ace S+"})
    assert upd_prof.status_code == 200

    profs_list = client.get(f"/api/admin/umas/{oguri['id']}/profiles").json()
    assert profs_list[0]["description"] == "Dirt Ace S+"

    # Удаление забега -> профиля -> Умы
    assert client.delete(f"/api/admin/runs/{run['run_id']}").status_code == 200
    assert client.delete(f"/api/admin/profiles/{prof['id']}").status_code == 200
    assert client.delete(f"/api/admin/umas/{oguri['id']}").status_code == 200