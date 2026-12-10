from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from backend.database.connection import get_db
from backend.database.crud import uma as crud_uma
from backend.core.logger import get_logger

logger = get_logger(__name__)
router = APIRouter(prefix="/api/umas", tags=["Umas"])

@router.get("/")
async def get_umas(db: Session = Depends(get_db)):
    logger.info("API: Fetching all Umas")
    try:
        umas = crud_uma.get_all_umas(db)
        return[{"id": u.id, "name": u.name, "image_url": u.image_url} for u in umas]
    except Exception as e:
        logger.error(f"API Error in get_umas: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))