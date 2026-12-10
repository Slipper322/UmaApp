import cv2
import numpy as np
import easyocr
import re
from backend.core.logger import get_logger

logger = get_logger(__name__)

class OCRService:
    _reader = None

    @classmethod
    def _get_reader(cls):
        """Ленивая инициализация EasyOCR с кэшированием экземпляра."""
        if cls._reader is None:
            logger.info("Initializing EasyOCR reader...")
            cls._reader = easyocr.Reader(['en'])
        return cls._reader

    @staticmethod
    def parse_uma_screenshot(image_path: str) -> list[dict]:
        """
        Ищет зеленые полоски прогресса как якоря координат.
        Зона чтения теперь зависит от ширины экрана, а не от заполненности полосы.
        """
        logger.info(f"Starting OCR parsing for image: {image_path}")
        results =[]
        try:
            reader = OCRService._get_reader()
            img = cv2.imread(image_path)
            if img is None:
                raise ValueError("Image not found or invalid format")

            img_h, img_w = img.shape[:2]
            hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
            
            # Маска для зеленого цвета полосок
            lower_green = np.array([35, 100, 100])
            upper_green = np.array([85, 255, 255])
            mask = cv2.inRange(hsv, lower_green, upper_green)
            
            contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
            bounding_boxes = [cv2.boundingRect(c) for c in contours]
            
            # ФИЛЬТР 1: Ширина > 10 (ловит даже минимальные очки), Высота логичная
            valid_boxes =[b for b in bounding_boxes if b[2] > 10 and 5 < b[3] < (img_h * 0.1)] 
            valid_boxes = sorted(valid_boxes, key=lambda b: b[1])

            # ФИЛЬТР 2: Убираем дубликаты на одной Y-линии (если контур визуально разорвался)
            unique_rows =[]
            for b in valid_boxes:
                if not any(abs(b[1] - u[1]) < 10 for u in unique_rows):
                    unique_rows.append(b)

            for x, y, w, h in unique_rows:
                # Динамическая высота обрезки (зависит от толщины самой полоски, обычно текст в 4-5 раз выше)
                y_top = max(0, y - int(h * 5.0)) 
                
                # Имя всегда слева от начала полоски до ~45% ширины экрана
                name_crop = img[y_top:y, x : min(img_w, x + int(img_w * 0.45))]
                
                # Очки всегда справа (от 45% до конца экрана)
                score_crop = img[y_top:y, min(img_w, x + int(img_w * 0.45)) : img_w]

                name_text = reader.readtext(name_crop, detail=0)
                score_text = reader.readtext(score_crop, detail=0)

                if name_text and score_text:
                    # Соединяем всё, что нашли (включая титулы, от них избавимся на фронте)
                    raw_name = " ".join(name_text).strip()
                    raw_score = " ".join(score_text).replace(',', '').strip()
                    
                    # Извлекаем только цифры из очков через Regex
                    score_match = re.search(r'\d+', raw_score)
                    if score_match:
                        parsed_score = int(score_match.group())
                        results.append({"name": raw_name, "score": parsed_score})
                        logger.debug(f"Parsed: {raw_name} - {parsed_score} pts")

            logger.info(f"Successfully parsed {len(results)} rows.")
            return results

        except Exception as e:
            logger.error(f"Error during OCR parsing: {str(e)}", exc_info=True)
            raise e