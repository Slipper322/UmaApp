import os
import tempfile
import shutil
from fastapi import APIRouter, UploadFile, File, HTTPException
from backend.services.ocr_service import OCRService
from backend.core.logger import get_logger

logger = get_logger(__name__)
router = APIRouter(prefix="/api/parse", tags=["Parser"])

@router.post("/")
async def parse_screenshot(file: UploadFile = File(...)):
    logger.info(f"Received file for parsing: {file.filename}")
    temp_file_path = None
    try:
        # Создаем временный файл
        fd, temp_file_path = tempfile.mkstemp(suffix=".png")
        with os.fdopen(fd, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer)
        
        # Вызываем сервис OCR
        results = OCRService.parse_uma_screenshot(temp_file_path)
        
        return {"status": "success", "data": results}
    except Exception as e:
        logger.error(f"Failed to parse image: {str(e)}", exc_info=True)
        raise HTTPException(status_code=500, detail="Error during image parsing")
    finally:
        # Всегда удаляем временный файл
        if temp_file_path and os.path.exists(temp_file_path):
            os.remove(temp_file_path)
            logger.debug(f"Temporary file {temp_file_path} deleted")