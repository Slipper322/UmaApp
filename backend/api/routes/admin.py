from fastapi import APIRouter, Depends, HTTPException, Body
from sqlalchemy.orm import Session
from backend.database.connection import get_db
from backend.database.models import Uma, Profile, RunResult
from backend.core.logger import get_logger

logger = get_logger(__name__)
router = APIRouter(prefix="/api/admin", tags=["Admin"])

# --- UMA ---
@router.delete("/umas/{uma_id}")
async def delete_uma(uma_id: int, db: Session = Depends(get_db)):
    uma = db.query(Uma).filter(Uma.id == uma_id).first()
    if not uma: raise HTTPException(status_code=404, detail="Uma not found")
    db.delete(uma)
    db.commit()
    return {"status": "success"}

# --- PROFILES ---
@router.get("/umas/{uma_id}/profiles")
async def get_profiles_for_uma(uma_id: int, db: Session = Depends(get_db)):
    profs = db.query(Profile).filter(Profile.uma_id == uma_id).all()
    return[{"id": p.id, "description": p.description, "active_slot": p.active_slot} for p in profs]

@router.put("/profiles/{profile_id}")
async def update_profile(profile_id: int, payload: dict = Body(...), db: Session = Depends(get_db)):
    prof = db.query(Profile).filter(Profile.id == profile_id).first()
    if not prof: raise HTTPException(status_code=404, detail="Profile not found")
    if "description" in payload: prof.description = payload["description"]
    if "uma_id" in payload: prof.uma_id = payload["uma_id"]
    db.commit()
    return {"status": "success"}

@router.delete("/profiles/{profile_id}")
async def delete_profile(profile_id: int, db: Session = Depends(get_db)):
    prof = db.query(Profile).filter(Profile.id == profile_id).first()
    if not prof: raise HTTPException(status_code=404, detail="Profile not found")
    db.delete(prof)
    db.commit()
    return {"status": "success"}

# --- RUNS ---
@router.get("/profiles/{profile_id}/runs")
async def get_runs_for_profile(profile_id: int, db: Session = Depends(get_db)):
    runs = db.query(RunResult).filter(RunResult.profile_id == profile_id).order_by(RunResult.run_date.desc()).all()
    return[{"id": r.id, "score": r.score, "date": r.run_date.strftime("%Y-%m-%d %H:%M")} for r in runs]

@router.put("/runs/{run_id}")
async def update_run(run_id: int, payload: dict = Body(...), db: Session = Depends(get_db)):
    run = db.query(RunResult).filter(RunResult.id == run_id).first()
    if not run: raise HTTPException(status_code=404, detail="Run not found")
    if "score" in payload: run.score = payload["score"]
    if "profile_id" in payload: run.profile_id = payload["profile_id"]
    db.commit()
    return {"status": "success"}

@router.delete("/runs/{run_id}")
async def delete_run(run_id: int, db: Session = Depends(get_db)):
    run = db.query(RunResult).filter(RunResult.id == run_id).first()
    if not run: raise HTTPException(status_code=404, detail="Run not found")
    db.delete(run)
    db.commit()
    return {"status": "success"}