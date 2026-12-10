from sqlalchemy.orm import Session
from backend.database.models import Profile
from backend.core.logger import get_logger

logger = get_logger(__name__)

def get_active_profiles(db: Session):
    try:
        logger.debug("Fetching all active profiles in roster")
        return db.query(Profile).filter(Profile.active_slot.isnot(None)).all()
    except Exception as e:
        logger.error(f"Error fetching active profiles: {str(e)}", exc_info=True)
        raise e

def get_profile_by_id(db: Session, profile_id: int):
    try:
        return db.query(Profile).filter(Profile.id == profile_id).first()
    except Exception as e:
        logger.error(f"Error fetching profile by id: {str(e)}", exc_info=True)
        raise e

def set_active_profile_slot(db: Session, profile_id: int, slot: str):
    try:
        logger.info(f"Assigning profile {profile_id} to slot {slot}")
        target_profile = get_profile_by_id(db, profile_id)
        if not target_profile:
            return None

        # Проверка 1: Эта Uma уже есть в другом активном слоте? (дубликаты нельзя)
        existing_uma_slot = db.query(Profile).filter(
            Profile.active_slot.isnot(None),
            Profile.uma_id == target_profile.uma_id
        ).first()

        if existing_uma_slot and existing_uma_slot.id != profile_id:
            raise ValueError(f"Uma '{target_profile.uma.name}' уже используется в активном ростере (Слот: {existing_uma_slot.active_slot}). Дубликаты запрещены.")

        # Проверка 2: Если слот уже занят кем-то другим, освобождаем его
        occupied = db.query(Profile).filter(Profile.active_slot == slot).first()
        if occupied and occupied.id != profile_id:
            occupied.active_slot = None

        target_profile.active_slot = slot
        db.commit()
        return target_profile
    except Exception as e:
        db.rollback()
        logger.error(f"Error setting active profile slot: {str(e)}", exc_info=True)
        raise e

def remove_from_active_slot(db: Session, slot: str):
    try:
        logger.info(f"Removing profile from slot {slot}")
        occupied = db.query(Profile).filter(Profile.active_slot == slot).first()
        if occupied:
            occupied.active_slot = None
            db.commit()
    except Exception as e:
        db.rollback()
        logger.error(f"Error removing from slot: {str(e)}", exc_info=True)
        raise e

def create_profile(db: Session, uma_id: int, description: str):
    try:
        logger.info(f"Creating profile for Uma ID: {uma_id}")
        new_profile = Profile(uma_id=uma_id, description=description, active_slot=None)
        db.add(new_profile)
        db.commit()
        db.refresh(new_profile)
        return new_profile
    except Exception as e:
        db.rollback()
        logger.error(f"Error creating profile: {str(e)}", exc_info=True)
        raise e