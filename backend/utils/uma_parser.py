import httpx
from bs4 import BeautifulSoup
import re
from sqlalchemy.orm import Session
from backend.core.logger import get_logger
from backend.database.models import Uma
import traceback

logger = get_logger(__name__)

class UmaDataUpdater:
    SOURCE_URL = "https://gametora.com/umamusume/characters"

    @staticmethod
    async def fetch_and_update_umas(db: Session) -> dict:
        """
        Автоматический парсер Gametora (HTML).
        """
        logger.info(f"Starting to fetch Uma data from Gametora: {UmaDataUpdater.SOURCE_URL}")
        added_count = 0
        updated_count = 0

        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                headers = {
                    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
                    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                    "Accept-Language": "en-US,en;q=0.5",
                }
                response = await client.get(UmaDataUpdater.SOURCE_URL, headers=headers)
                response.raise_for_status()

            soup = BeautifulSoup(response.text, "html.parser")
            
            # Убрали символ ^ (начала строки). Теперь найдет и /umamusume/... и https://gametora.com/umamusume/...
            character_links = soup.find_all("a", href=re.compile(r'/umamusume/characters/\d+-'))
            
            if not character_links:
                logger.warning("No character links found. Gametora HTML structure changed.")
                return {"status": "warning", "message": "No characters found on page"}

            seen_names = set()

            for link in character_links:
                img_tag = link.find("img")
                if not img_tag:
                    continue
                
                img_url = img_tag.get("src") or img_tag.get("data-src")
                if not img_url:
                    continue
                    
                if img_url.startswith("/"):
                    img_url = f"https://gametora.com{img_url}"

                name = ""
                # Попытка 1: Вытаскиваем имя из текста (игнорируя пустые блоки и звезды)
                text_spans =[s.get_text(separator=" ", strip=True) for s in link.find_all("span")]
                valid_texts = [text for text in text_spans if text and "⭐" not in text]
                
                if valid_texts:
                    # Заменяем переносы строк на пробелы (Nishino\nFlower -> Nishino Flower)
                    name = valid_texts[0].replace("\n", " ").strip()
                    name = re.sub(r'\s+', ' ', name)

                # Попытка 2 (Безотказная): Если HTML сломался, вытаскиваем имя прямо из ссылки
                if not name:
                    href = link.get("href", "")
                    match = re.search(r'/characters/\d+-(.+)', href)
                    if match:
                        raw_name = match.group(1)
                        # Превращаем nishino-flower в Nishino Flower
                        name = " ".join(word.capitalize() for word in raw_name.split('-'))

                if not name or name in seen_names:
                    continue
                
                seen_names.add(name)

                existing_uma = db.query(Uma).filter(Uma.name == name).first()
                
                if existing_uma:
                    if existing_uma.image_url != img_url:
                        existing_uma.image_url = img_url
                        updated_count += 1
                else:
                    new_uma = Uma(name=name, image_url=img_url)
                    db.add(new_uma)
                    added_count += 1

            db.commit()
            logger.info(f"Actualization complete. Added: {added_count}, Updated: {updated_count}")
            return {"status": "success", "added": added_count, "updated": updated_count}

        except Exception as e:
            logger.error(f"Unexpected error during actualization:\n{traceback.format_exc()}")
            db.rollback()
            raise Exception(f"Parsing error: {str(e)}")

    @staticmethod
    def update_from_json_data(db: Session, data: dict) -> dict:
        """
        Метод для ручной загрузки JSON файла от Game8 (в обход Cloudflare 403 Forbidden).
        """
        logger.info("Processing manual JSON data from Game8")
        try:
            added_count = 0
            updated_count = 0
            
            items = data.get("collectionArraySchema", {}).get("collectionItems",[])
            if not items:
                return {"status": "warning", "message": "No characters found in JSON"}

            seen_names = set()
            for item in items:
                raw_name = item.get("name", "")
                img_url = item.get("imageUrl", "")
                if not raw_name or not img_url:
                    continue
                    
                # В Game8 имена идут как "Special Week (Special Dreamer)". Отрезаем скобки.
                base_name = raw_name.split(" (")[0].strip()
                if base_name in seen_names:
                    continue
                
                seen_names.add(base_name)
                existing_uma = db.query(Uma).filter(Uma.name == base_name).first()
                
                if existing_uma:
                    if existing_uma.image_url != img_url:
                        existing_uma.image_url = img_url
                        updated_count += 1
                else:
                    db.add(Uma(name=base_name, image_url=img_url))
                    added_count += 1

            db.commit()
            logger.info(f"JSON Actualization complete. Added: {added_count}, Updated: {updated_count}")
            return {"status": "success", "added": added_count, "updated": updated_count}

        except Exception as e:
            logger.error(f"Error parsing manual JSON:\n{traceback.format_exc()}")
            db.rollback()
            raise Exception(f"Manual parsing error: {str(e)}")