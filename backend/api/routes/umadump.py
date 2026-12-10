from typing import Annotated, Literal

from fastapi import APIRouter, Body, Depends, File, HTTPException, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select, text, update
from sqlalchemy.orm import Session, joinedload

from backend.core.config import settings
from backend.database.connection import get_db
from backend.database.models import Profile, RunResult, UmaDumpVeteran
from backend.services.umadump_sync import current_status, save_pending_runs, sync_folder
from backend.services.umadump_veterans import MAX_VETERAN_EXPORT_SIZE, ensure_profiles, normalize_name, parse_veterans, sync_veterans


router = APIRouter(prefix="/api/umadump", tags=["UmaDump"])


class ProfileLink(BaseModel):
    profile_id: int | None = Field(default=None, gt=0, le=2**31 - 1)


class RosterSlot(BaseModel):
    veteran_id: int = Field(gt=0, le=2**31 - 1)
    distance: Literal["sprint", "mile", "medium", "long", "dirt"]
    position: int = Field(ge=1, le=3)
    style: int = Field(ge=1, le=4)


@router.get("/status")
def status(db: Session = Depends(get_db)):
    return current_status(db)


@router.post("/sync")
def sync(db: Session = Depends(get_db)):
    if settings.UMADUMP_DIR is None:
        raise HTTPException(409, "Папка экспорта UmaDump не настроена.")
    return sync_folder(db, settings.UMADUMP_DIR)


@router.post("/veterans")
def upload_veterans(file: UploadFile = File(...), db: Session = Depends(get_db)):
    contents = file.file.read(MAX_VETERAN_EXPORT_SIZE + 1)
    if len(contents) > MAX_VETERAN_EXPORT_SIZE:
        raise HTTPException(413, "Размер экспорта превышает 64 МБ.")
    try:
        records = parse_veterans(contents)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    db.execute(text("BEGIN IMMEDIATE"))
    sync_veterans(db, records)
    db.flush()
    added = save_pending_runs(db)
    db.commit()
    return {"veterans": len(records), "added_count": added}


@router.get("/veterans")
def list_veterans(db: Session = Depends(get_db)):
    history = (
        select(RunResult.profile_id, func.count().label("runs"), func.avg(RunResult.score).label("average"))
        .group_by(RunResult.profile_id)
        .subquery()
    )
    rows = db.execute(
        select(UmaDumpVeteran, history.c.runs, history.c.average)
        .options(joinedload(UmaDumpVeteran.profile))
        .outerjoin(Profile, UmaDumpVeteran.profile_id == Profile.id)
        .outerjoin(history, UmaDumpVeteran.profile_id == history.c.profile_id)
        .where(or_(UmaDumpVeteran.available, Profile.active_slot.isnot(None)))
        .order_by(UmaDumpVeteran.id)
    )
    return [
        {
            **veteran.data,
            "id": veteran.id,
            "account": veteran.viewer_id,
            "available": veteran.available,
            "profileId": veteran.profile_id,
            "activeSlot": veteran.profile.active_slot if veteran.profile else None,
            "rosterStyle": veteran.roster_style,
            "actualRuns": runs or 0,
            "actualAverage": average,
        }
        for veteran, runs, average in rows
    ]


@router.post("/veterans/{veteran_id}/profile")
def link_profile(veteran_id: int, link: ProfileLink, db: Session = Depends(get_db)):
    db.execute(text("BEGIN IMMEDIATE"))
    veteran = db.get(UmaDumpVeteran, veteran_id)
    if veteran is None:
        raise HTTPException(404, "Билд не найден.")
    if link.profile_id and veteran.profile_id != link.profile_id:
        profile = db.get(Profile, link.profile_id)
        if not profile or normalize_name(profile.uma.name) != normalize_name(veteran.data["name"]):
            raise HTTPException(422, "Выберите профиль того же персонажа.")
        if profile.veteran:
            raise HTTPException(409, "Этот профиль уже привязан к другому билду.")
        veteran.profile = profile
    else:
        ensure_profiles(db, [veteran])
    db.flush()
    profile_id = veteran.profile_id
    db.commit()
    return {"profile_id": profile_id}


@router.post("/roster")
def apply_roster(slots: Annotated[list[RosterSlot], Body(min_length=1, max_length=15)], db: Session = Depends(get_db)):
    db.execute(text("BEGIN IMMEDIATE"))
    by_id = {veteran.id: veteran for veteran in db.scalars(
        select(UmaDumpVeteran)
        .where(UmaDumpVeteran.id.in_([slot.veteran_id for slot in slots]), UmaDumpVeteran.available)
    )}
    targets = {(slot.distance, slot.position) for slot in slots}
    if len(by_id) != len(slots) or len(targets) != len(slots):
        raise HTTPException(422, "В составе есть повторы, занятые слоты или недоступные билды.")
    if len({veteran.chara_id for veteran in by_id.values()}) != len(slots):
        raise HTTPException(422, "В ростере может быть только один билд каждого персонажа.")
    if len({veteran.viewer_id for veteran in by_id.values()}) != 1:
        raise HTTPException(422, "Выберите билды одного аккаунта.")

    ensure_profiles(db, by_id.values())
    if len({veteran.profile.uma_id for veteran in by_id.values()}) != len(slots):
        raise HTTPException(422, "Связанные профили указывают на одного персонажа.")
    db.execute(update(Profile).where(Profile.active_slot.isnot(None)).values(active_slot=None))
    for slot in slots:
        veteran = by_id[slot.veteran_id]
        veteran.profile.active_slot = f"{slot.distance}_{slot.position}"
        veteran.roster_style = slot.style
    db.commit()
    return {"assigned_count": len(slots)}
