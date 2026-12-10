import os
from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from fastapi.middleware.cors import CORSMiddleware
from backend.core.config import settings
from backend.core.logger import get_logger
from backend.database.models import Base
from sqlalchemy import inspect, text
from backend.database.connection import engine
from backend.api.routes import settings as settings_route, parse, uma, profiles, runs, stats, admin

logger = get_logger(__name__)

# Создание таблиц, если их нет
Base.metadata.create_all(bind=engine)

# Автоматический патч БД (миграция для старых sqlite баз без колонки active_slot)
try:
    inspector = inspect(engine)
    existing_columns = {col["name"] for col in inspector.get_columns("profiles")}
    if "active_slot" not in existing_columns:
        with engine.begin() as conn:
            conn.execute(text("ALTER TABLE profiles ADD COLUMN active_slot VARCHAR;"))
            conn.execute(text("CREATE UNIQUE INDEX ix_profiles_active_slot ON profiles (active_slot);"))
        logger.info("Applied migration: added active_slot column to profiles.")
except Exception as e:
    logger.warning(f"Migration check failed: {e}")

app = FastAPI(title=settings.APP_NAME)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Подключение роутеров
app.include_router(settings_route.router)
app.include_router(parse.router)
app.include_router(uma.router)
app.include_router(profiles.router)
app.include_router(runs.router)
app.include_router(stats.router)
app.include_router(admin.router)

# Раздача Frontend (SPA подход)
frontend_path = os.path.join(os.path.dirname(os.path.dirname(__file__)), "frontend")

if os.path.exists(frontend_path):
    app.mount("/css", StaticFiles(directory=os.path.join(frontend_path, "css")), name="css")
    app.mount("/js", StaticFiles(directory=os.path.join(frontend_path, "js")), name="js")

    @app.get("/")
    async def serve_spa():
        logger.debug("Serving index.html")
        return FileResponse(os.path.join(frontend_path, "index.html"))
else:
    logger.warning("Frontend folder not found. Running API-only mode.")