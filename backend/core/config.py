import os
from pydantic_settings import BaseSettings

class Settings(BaseSettings):
    APP_NAME: str = "Uma Analytics"
    ENV: str = "dev"
    HOST: str = "127.0.0.1"
    PORT: int = 8000
    DATABASE_URL: str = "sqlite:///./uma_dev.db"

    def set_env(self, env: str):
        self.ENV = env
        if env == "prod":
            self.DATABASE_URL = "sqlite:///./uma_prod.db" # В будущем можно заменить на PostgreSQL

settings = Settings()