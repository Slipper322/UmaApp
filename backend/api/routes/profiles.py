from fastapi import APIRouter, Depends, HTTPException, Body
from sqlalchemy.orm import Session
from backend.database.connection import get_db
from backend.database.models import Profile
from backend.database.crud import profile as crud_profile
from backend.schemas.profile_schemas import ProfileCreate, ProfileResponse
from backend.core.logger import get_logger

logger = get_logger(__name__)
router = APIRouter(prefix="/api/profiles", tags=["Profiles"])

@router.post("/", response_model=ProfileResponse)
async def create_profile(profile_in: ProfileCreate, db: Session = Depends(get_db)):
    logger.info(f"API: Creating profile for Uma ID {profile_in.uma_id}")
    try:
        new_profile = crud_profile.create_profile(db, uma_id=profile_in.uma_id, description=profile_in.description)
        return new_profile
    except Exception as e:
        logger.error(f"API Error creating profile: {str(e)}")
        raise HTTPException(status_code=500, detail="Error creating profile")

@router.get("/active-roster")
async def get_active_roster(db: Session = Depends(get_db)):
    logger.debug("API: Fetching active roster")
    try:
        profs = crud_profile.get_active_profiles(db)
        roster = {}
        for p in profs:
            roster[p.active_slot] = {
                "id": p.id,
                "uma_name": p.uma.name,
                "uma_image": p.uma.image_url,
                "description": p.description
            }
        return {"status": "success", "roster": roster}
    except Exception as e:
        logger.error(f"API Error fetching active roster: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

@router.post("/{profile_id}/activate-slot")
async def activate_profile_slot(profile_id: int, slot: str = Body(..., embed=True), db: Session = Depends(get_db)):
    logger.info(f"API: Activating profile ID {profile_id} to slot {slot}")
    try:
        prof = crud_profile.set_active_profile_slot(db, profile_id, slot)
        if not prof:
            raise HTTPException(status_code=404, detail="Profile not found")
        return {"status": "success", "id": prof.id, "slot": prof.active_slot}
    except ValueError as ve:
        logger.warning(f"API ValueError activating slot: {str(ve)}")
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception as e:
        logger.error(f"API Error activating profile slot: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

@router.post("/remove-slot")
async def remove_profile_slot(slot: str = Body(..., embed=True), db: Session = Depends(get_db)):
    logger.info(f"API: Removing profile from slot {slot}")
    try:
        crud_profile.remove_from_active_slot(db, slot)
        return {"status": "success"}
    except Exception as e:
        logger.error(f"API Error removing slot: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

@router.get("/all")
async def get_all_profiles(db: Session = Depends(get_db)):
    logger.debug("API: Fetching all profiles")
    try:
        profiles = db.query(Profile).all()
        return [
            {
                "id": p.id,
                "uma_id": p.uma_id,
                "uma_name": p.uma.name,
                "uma_image": p.uma.image_url,
                "description": p.description,
                "active_slot": p.active_slot
            }
            for p in profiles
        ]
    except Exception as e:
        logger.error(f"API Error fetching all profiles: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))