from datetime import timezone

from sqlalchemy import select
from sqlalchemy.dialects.sqlite import insert
from sqlalchemy.orm import Session
from backend.database.models import Profile, RunResult, UmaDumpImport
from backend.core.logger import get_logger
from backend.schemas.run_schemas import UmaDumpRunCreate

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

def stage_umadump_runs(db: Session, runs: list[UmaDumpRunCreate]) -> int:
    added = []
    for run in runs:
        claim = insert(UmaDumpImport).values(source_key=run.source_key).on_conflict_do_nothing()
        if db.execute(claim).rowcount:
            added.append(run)

    profile_ids = set(db.scalars(select(Profile.id)))
    if any(run.profile_id not in profile_ids for run in added):
        raise ValueError("Один из выбранных профилей был удалён. Выберите профиль заново.")

    for run in added:
        result = RunResult(profile_id=run.profile_id, score=run.score)
        if run.run_date is not None:
            result.run_date = run.run_date.astimezone(timezone.utc).replace(tzinfo=None)
        db.add(result)
    return len(added)


def add_umadump_runs(db: Session, runs: list[UmaDumpRunCreate]) -> int:
    try:
        added = stage_umadump_runs(db, runs)
        db.commit()
        return added
    except Exception:
        db.rollback()
        raise


def get_runs_by_profile(db: Session, profile_id: int):
    try:
        logger.debug(f"Fetching runs for profile {profile_id}")
        return db.query(RunResult).filter(RunResult.profile_id == profile_id).order_by(RunResult.run_date.desc()).all()
    except Exception as e:
        logger.error(f"Error fetching runs: {str(e)}", exc_info=True)
        raise e
