import json
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from backend.main import app
from backend.database.connection import get_db
from backend.database.models import Base, Uma
from backend.core.config import settings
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


def test_umadump_preview_and_atomic_import():
    with TestingSessionLocal() as db:
        uma = Uma(name="Special Week")
        db.add(uma)
        db.commit()
        uma_id = uma.id
    profile = client.post("/api/profiles/", json={"uma_id": uma_id, "description": "Mile"}).json()

    player = {
        "frame_order": 4,
        "team_id": 1,
        "viewer_id": 112233,
        "trained_chara_id": 30001,
        "score_array": [{"score": 20000, "bonus_array": [{"bonus_score": 500}]}, {"score": 1500}],
    }
    opponent = {**player, "team_id": 2, "frame_order": 1, "viewer_id": 445566}
    horse = {
        "frame_order": 4, "team_id": 1, "team_member_id": 2,
        "trained_chara_id": 30001, "chara_id": 1001,
    }
    replay = {
        "race_start_params_array": [
            {"round": 1, "race_instance_id": 610005, "random_seed": 12, "race_horse_data_array": [horse]},
            {"round": 2, "race_instance_id": 610005, "random_seed": 13, "race_horse_data_array": [horse]},
        ],
        "race_result_array": [
            {"round": 2, "distance_type": 2, "team_total_score": 90000, "chara_result_array": [opponent, player]},
            {"round": 1, "distance_type": 2, "team_total_score": 90000, "chara_result_array": [opponent, player]},
        ],
    }
    preview_url = "/api/runs/umadump/preview"
    import_url = "/api/runs/umadump"
    capture = json.dumps(replay)
    preview = client.post(preview_url, files={"file": ("TT-20261019_094946_386.json", capture)})
    assert preview.status_code == 200
    rows = preview.json()["runs"]
    assert len(rows) == 2
    first, second = rows
    assert first["source_key"] != second["source_key"]
    assert first["build_key"] == second["build_key"]
    assert (first["character"], first["score"], first["distance"], first["slot"]) == (
        "Special Week", 21500, "Mile", 2,
    )
    assert first["run_date"].endswith(".386000+00:00") or first["run_date"].endswith(".386000Z")

    runs = [
        {**row, "profile_id": profile["id"]}
        for row in rows
    ]
    bad_runs = [runs[0], {**runs[1], "profile_id": profile["id"] + 1}]
    assert client.post(import_url, json=bad_runs).status_code == 409
    assert client.get(f"/api/admin/profiles/{profile['id']}/runs").json() == []
    assert client.post(import_url, json=runs).json() == {"added_count": 2, "skipped_count": 0}
    assert client.post(import_url, json=runs).json() == {"added_count": 0, "skipped_count": 2}

    for race in replay["race_result_array"]:
        for result in race["chara_result_array"]:
            result.pop("viewer_id", None)
    renamed = client.post(preview_url, files={"file": ("copy.json", json.dumps(replay, indent=2))})
    assert renamed.json() == {"runs": [], "skipped_count": 2}
    history = client.get(f"/api/admin/profiles/{profile['id']}/runs").json()
    assert [run["score"] for run in history] == [21500, 21500]
    assert client.post(preview_url, files={"file": ("invalid.json", "{}")}).status_code == 422


def test_umadump_folder_sync_and_roster(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "UMADUMP_DIR", tmp_path)
    replay_dir = tmp_path / "race_replays" / "team_stadium"
    replay_dir.mkdir(parents=True)
    player = {"frame_order": 2, "team_id": 1, "viewer_id": 9, "trained_chara_id": 11}
    replay = {
        "race_start_params_array": [{
            "round": 1, "race_instance_id": 610005, "random_seed": 2, "race_horse_data_array": [
                {**player, "chara_id": 1001, "team_member_id": 1},
            ],
        }],
        "race_result_array": [{
            "round": 1, "distance_type": 2, "chara_result_array": [
                {**player, "score_array": [{"score": 20000}, {"score": 1500}]},
            ],
        }],
    }
    replay_path = replay_dir / "TT-20261019_094946_386.json"
    replay_path.write_text(json.dumps(replay))
    assert client.post("/api/umadump/sync").json()["added_count"] == 0
    assert client.get("/api/umadump/status").json()["pending"] == 1

    veteran = {
        "viewer_id": 9, "trained_chara_id": 11, "card_id": 100101,
        "speed": 1200, "stamina": 900, "power": 1100, "guts": 450, "wiz": 950,
        "rank_score": 22000, "running_style": 2, "skill_array": [{"skill_id": 200142, "level": 1}],
        **{f"proper_distance_{key}": 7 for key in ("short", "mile", "middle", "long")},
        **{f"proper_ground_{key}": 7 for key in ("turf", "dirt")},
        **{f"proper_running_style_{key}": 7 for key in ("nige", "senko", "sashi", "oikomi")},
    }
    snapshot = tmp_path / "trained_chara_data.json"
    snapshot.write_text(json.dumps([veteran, {**veteran, "trained_chara_id": 12}, {
        **veteran, "trained_chara_id": 13, "card_id": 100201,
    }]))
    assert client.post("/api/umadump/sync").json()["added_count"] == 1
    first, duplicate, third = client.get("/api/umadump/veterans").json()
    assert (first["name"], first["wit"], first["actualAverage"], first["actualRuns"]) == (
        "Special Week", 950, 21500, 1
    )
    assert first["profileId"] is not None
    assert duplicate["profileId"] is None
    assert client.get("/api/umadump/status").json()["pending"] == 0

    slots = [
        {"veteran_id": first["id"], "distance": "mile", "position": 1, "style": 2},
        {"veteran_id": third["id"], "distance": "mile", "position": 2, "style": 1},
    ]
    assert client.post("/api/umadump/roster", json=slots).json()["assigned_count"] == 2
    slots[0]["position"], slots[1]["position"] = 2, 1
    assert client.post("/api/umadump/roster", json=slots).json()["assigned_count"] == 2
    assert client.post("/api/umadump/roster", json=[
        slots[0], {**slots[1], "veteran_id": duplicate["id"]},
    ]).status_code == 422
    current = client.get("/api/profiles/active-roster").json()["roster"]
    assert current["mile_2"]["id"] == first["profileId"]

    (replay_dir / "TT-20261019_104946_386.json").write_text(json.dumps(replay))
    snapshot.write_text(json.dumps([{**veteran, "speed": 1400}]))
    assert client.post("/api/umadump/sync").json()["added_count"] == 0
    refreshed, archived = client.get("/api/umadump/veterans").json()
    assert (refreshed["speed"], refreshed["profileId"], refreshed["actualRuns"]) == (1400, first["profileId"], 1)
    assert archived["available"] is False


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
