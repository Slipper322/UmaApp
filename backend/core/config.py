from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings

class Settings(BaseSettings):
    APP_NAME: str = "Uma Analytics"
    ENV: str = "dev"
    HOST: str = "127.0.0.1"
    PORT: int = 8000
    DATABASE_URL: str = "sqlite:///./uma_dev.db"
    UMADUMP_DIR: Path | None = None
    UMADUMP_POLL_SECONDS: int = Field(default=10, ge=2)

    def set_env(self, env: str):
        self.ENV = env
        if env == "prod" and "DATABASE_URL" not in self.model_fields_set:
            self.DATABASE_URL = "sqlite:///./uma_prod.db" # В будущем можно заменить на PostgreSQL

settings = Settings()
