from sqlalchemy.orm import Session
from backend.database.models import RunResult
from backend.core.logger import get_logger

logger = get_logger(__name__)

def add_run_result(db: Session, profile_id: int, score: int):
    try:
        logger.debug(f"Adding run result {score} to profile {profile_id}")
        new_run = RunResult(profile_id=profile_id, score=score)
        db.add(new_run)
        db.commit()
        db.refresh(new_run)
        return new_run
    except Exception as e:
        db.rollback()
        logger.error(f"Error adding run result: {str(e)}", exc_info=True)
        raise e

def add_bulk_run_results(db: Session, profile_id: int, scores: list[int]):
    """Сохраняет пакет забегов одной транзакцией."""
    try:
        logger.debug(f"Adding {len(scores)} run results to profile {profile_id}")
        new_runs = [RunResult(profile_id=profile_id, score=score) for score in scores]
        db.add_all(new_runs)
        db.commit()
        return new_runs
    except Exception as e:
        db.rollback()
        logger.error(f"Error adding bulk run results: {str(e)}", exc_info=True)
        raise e

def get_runs_by_profile(db: Session, profile_id: int):
    try:
        logger.debug(f"Fetching runs for profile {profile_id}")
        return db.query(RunResult).filter(RunResult.profile_id == profile_id).order_by(RunResult.run_date.desc()).all()
    except Exception as e:
        logger.error(f"Error fetching runs: {str(e)}", exc_info=True)
        raise e