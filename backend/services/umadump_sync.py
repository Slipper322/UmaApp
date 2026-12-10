import asyncio
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from threading import Lock

from sqlalchemy import delete, func, select, text
from sqlalchemy.dialects.sqlite import insert
from sqlalchemy.orm import Session

from backend.core.config import settings
from backend.core.logger import get_logger
from backend.database.connection import SessionLocal
from backend.database.crud.run import stage_umadump_runs
from backend.database.models import UmaDumpFile, UmaDumpImport, UmaDumpPendingRun, UmaDumpVeteran
from backend.schemas.run_schemas import UmaDumpRunCreate
from backend.services.umadump_service import MAX_REPLAY_SIZE, parse_team_stadium_replay
from backend.services.umadump_veterans import MAX_VETERAN_EXPORT_SIZE, ensure_profiles, parse_veterans, sync_veterans


logger = get_logger(__name__)
sync_lock = Lock()
last_scan = {"scanned_at": None, "errors": []}


def save_pending_runs(db: Session) -> int:
    db.execute(delete(UmaDumpPendingRun).where(
        UmaDumpPendingRun.source_key.in_(select(UmaDumpImport.source_key))
    ))
    pending_runs = list(db.scalars(select(UmaDumpPendingRun)))
    if not pending_runs:
        return 0
    veterans = defaultdict(list)
    for veteran in db.scalars(select(UmaDumpVeteran)):
        veterans[(veteran.trained_chara_id, veteran.chara_id)].append(veteran)

    resolved = []
    for pending in pending_runs:
        row = pending.data
        candidates = veterans[(row["veteran_id"], row["chara_id"])]
        if row["viewer_id"] != "0":
            candidates = [veteran for veteran in candidates if veteran.viewer_id == row["viewer_id"]]
        if len(candidates) == 1:
            resolved.append((pending, candidates[0]))
    if not resolved:
        return 0

    ensure_profiles(db, (veteran for _, veteran in resolved))
    runs = [
        UmaDumpRunCreate.model_validate({**pending.data, "profile_id": veteran.profile_id})
        for pending, veteran in resolved
    ]
    added = stage_umadump_runs(db, runs)
    for pending, _ in resolved:
        db.delete(pending)
    return added


def read_export(path: Path, limit: int, expected_stamp: tuple[int, int]) -> bytes:
    with path.open("rb") as file:
        data = file.read(limit + 1)
    stat = path.stat()
    if (stat.st_size, stat.st_mtime_ns) != expected_stamp:
        raise ValueError("Файл ещё записывается. UmaApp повторит попытку.")
    if len(data) > limit:
        raise ValueError("Файл превышает лимит размера.")
    return data


def import_changed_file(db: Session, path: Path, collection: bool) -> None:
    stat = path.stat()
    stamp = (stat.st_size, stat.st_mtime_ns)
    path_key = str(path.resolve())
    old = db.get(UmaDumpFile, path_key)
    if old and (old.size, old.mtime_ns) == stamp:
        return
    db.rollback()

    data = read_export(path, MAX_VETERAN_EXPORT_SIZE if collection else MAX_REPLAY_SIZE, stamp)
    if collection:
        records = parse_veterans(data)
    else:
        rows = parse_team_stadium_replay(data, path.name, include_identity=True)

    db.execute(text("BEGIN IMMEDIATE"))
    old = db.get(UmaDumpFile, path_key)
    account = None
    if collection:
        account = sync_veterans(db, records, old.account if old else None)
    else:
        for row in rows:
            date = row["run_date"] or datetime.fromtimestamp(stat.st_mtime, timezone.utc)
            row["run_date"] = date.isoformat()
            db.execute(insert(UmaDumpPendingRun).values(source_key=row["source_key"], data=row)
                       .on_conflict_do_nothing())
    db.merge(UmaDumpFile(path=path_key, size=stamp[0], mtime_ns=stamp[1], account=account))
    db.commit()


def sync_folder(db: Session, directory: Path) -> dict:
    errors = []
    added = 0
    with sync_lock:
        root = directory.resolve()
        if not root.is_dir():
            errors.append("Папка экспорта UmaDump недоступна.")
        else:
            captures = list((root / "race_replays" / "team_stadium").glob("*.json"))
            captures += list((root / "race_replays").glob("TT-*.json"))
            collection = root / "trained_chara_data.json"
            files = [(collection, True)] if collection.is_file() else []
            files.extend((path, False) for path in sorted(captures))
            for path, is_collection in files:
                try:
                    if path.is_file() and path.resolve().is_relative_to(root):
                        import_changed_file(db, path, is_collection)
                except (ValueError, OSError) as exc:
                    db.rollback()
                    errors.append(f"{path.name} · {exc}")

            db.rollback()
            db.execute(text("BEGIN IMMEDIATE"))
            added = save_pending_runs(db)
            db.commit()
        last_scan.update(scanned_at=datetime.now(timezone.utc), errors=errors[-10:])
    return {"added_count": added, **last_scan}


def current_status(db: Session) -> dict:
    return {
        "configured": settings.UMADUMP_DIR is not None,
        "poll_seconds": settings.UMADUMP_POLL_SECONDS,
        "veterans": db.scalar(select(func.count()).select_from(UmaDumpVeteran).where(UmaDumpVeteran.available)),
        "pending": db.scalar(select(func.count()).select_from(UmaDumpPendingRun)),
        **last_scan,
    }


def scan_configured_folder() -> None:
    with SessionLocal() as db:
        sync_folder(db, settings.UMADUMP_DIR)


async def watch_exports() -> None:
    while True:
        try:
            await asyncio.to_thread(scan_configured_folder)
        except Exception:
            logger.exception("UmaDump folder sync failed")
            last_scan.update(
                scanned_at=datetime.now(timezone.utc),
                errors=["Синхронизация UmaDump завершилась ошибкой. Подробности в журнале приложения."],
            )
        await asyncio.sleep(settings.UMADUMP_POLL_SECONDS)
