from fastapi import APIRouter, Depends, HTTPException, UploadFile, File
from sqlalchemy.orm import Session
from backend.database.connection import get_db
from backend.utils.uma_parser import UmaDataUpdater
from backend.core.logger import get_logger
import json

logger = get_logger(__name__)
router = APIRouter(prefix="/api/settings", tags=["Settings"])

@router.post("/actualize-umas")
async def actualize_umas(db: Session = Depends(get_db)):
    logger.info("API request received: POST /api/settings/actualize-umas")
    try:
        result = await UmaDataUpdater.fetch_and_update_umas(db)
        return result
    except Exception as e:
        logger.error(f"API Error in actualize-umas: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

@router.post("/actualize-umas-json")
async def actualize_umas_json(file: UploadFile = File(...), db: Session = Depends(get_db)):
    logger.info("API request received: POST /api/settings/actualize-umas-json")
    try:
        content = await file.read()
        data = json.loads(content)
        result = UmaDataUpdater.update_from_json_data(db, data)
        return result
    except Exception as e:
        logger.error(f"API Error in actualize-umas-json: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))