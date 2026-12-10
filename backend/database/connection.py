from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from backend.core.config import settings
from backend.core.logger import get_logger

logger = get_logger(__name__)

try:
    engine = create_engine(
        settings.DATABASE_URL, 
        connect_args={"check_same_thread": False} # Только для SQLite
    )
    SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    logger.info("Database engine configured successfully.")
except Exception as e:
    logger.critical(f"Failed to configure database: {str(e)}", exc_info=True)
    raise e

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()