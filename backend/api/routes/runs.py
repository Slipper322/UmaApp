from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from sqlalchemy import select
from sqlalchemy.orm import Session
from backend.database.connection import get_db
from backend.database.crud import profile as crud_profile
from backend.database.crud import run as crud_run
from backend.database.models import UmaDumpImport
from backend.schemas.run_schemas import RunCreate, BulkRunCreate, UmaDumpRunCreate
from backend.services.umadump_service import MAX_REPLAY_SIZE, parse_team_stadium_replay
from backend.core.logger import get_logger

logger = get_logger(__name__)
router = APIRouter(prefix="/api/runs", tags=["Runs"])

@router.post("/umadump/preview")
def preview_umadump(file: UploadFile = File(...), db: Session = Depends(get_db)):
    contents = file.file.read(MAX_REPLAY_SIZE + 1)
    if len(contents) > MAX_REPLAY_SIZE:
        raise HTTPException(status_code=413, detail="Размер реплея превышает 25 МБ.")
    try:
        rows = parse_team_stadium_replay(contents, file.filename or "")
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    unique_rows = {row["source_key"]: row for row in rows}
    existing = set(db.scalars(
        select(UmaDumpImport.source_key).where(UmaDumpImport.source_key.in_(unique_rows))
    ))
    return {
        "runs": [row for key, row in unique_rows.items() if key not in existing],
        "skipped_count": len(rows) - len(unique_rows.keys() - existing),
    }


@router.post("/umadump")
def save_umadump(runs: list[UmaDumpRunCreate], db: Session = Depends(get_db)):
    try:
        added = crud_run.add_umadump_runs(db, runs)
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return {"added_count": added, "skipped_count": len(runs) - added}


@router.post("/target/{profile_id}")
async def add_run_to_profile(profile_id: int, run_in: RunCreate, db: Session = Depends(get_db)):
    logger.info(f"API: Adding run {run_in.score} to profile {profile_id}")
    try:
        target_prof = crud_profile.get_profile_by_id(db, profile_id)
        if not target_prof:
            raise HTTPException(status_code=404, detail="Profile not found")

        new_run = crud_run.add_run_result(db, profile_id=target_prof.id, score=run_in.score)
        return {"status": "success", "run_id": new_run.id}
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"API Error adding run: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/target/{profile_id}/bulk")
async def add_bulk_runs_to_profile(profile_id: int, bulk_in: BulkRunCreate, db: Session = Depends(get_db)):
    logger.info(f"API: Adding {len(bulk_in.scores)} runs to profile {profile_id}")
    try:
        target_prof = crud_profile.get_profile_by_id(db, profile_id)
        if not target_prof:
            raise HTTPException(status_code=404, detail="Profile not found")

        added_runs = crud_run.add_bulk_run_results(db, profile_id=target_prof.id, scores=bulk_in.scores)
        return {"status": "success", "added_count": len(added_runs)}
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"API Error adding bulk runs: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))
