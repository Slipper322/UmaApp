from sqlalchemy.orm import Session
from backend.database.models import Uma
from backend.core.logger import get_logger

logger = get_logger(__name__)

def get_all_umas(db: Session):
    try:
        logger.debug("Fetching all Umas from DB")
        return db.query(Uma).order_by(Uma.name).all()
    except Exception as e:
        logger.error(f"Error fetching Umas: {str(e)}", exc_info=True)
        raise e