import json
from collections import defaultdict
from pathlib import Path
from typing import Annotated

from pydantic import BaseModel, Field, TypeAdapter
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.database.models import Profile, Uma, UmaDumpVeteran
from backend.services.umadump_service import CHARACTER_NAMES


MAX_VETERAN_EXPORT_SIZE = 64 * 1024 * 1024
Grade = Annotated[int, Field(ge=0, le=8)]
Stat = Annotated[int, Field(ge=0, le=10_000)]


class Skill(BaseModel):
    skill_id: int = Field(gt=0, le=2**31 - 1)
    level: int = Field(default=1, ge=0, le=100)


class VeteranExport(BaseModel):
    viewer_id: int = Field(ge=0)
    trained_chara_id: int = Field(gt=0)
    card_id: int = Field(gt=0, le=2**31 - 1)
    speed: Stat
    stamina: Stat
    power: Stat
    guts: Stat
    wiz: Stat
    rank_score: int = Field(ge=0, le=1_000_000)
    rarity: int = Field(default=3, ge=0, le=10)
    talent_level: int = Field(default=5, ge=0, le=10)
    running_style: int = Field(default=0, ge=0, le=5)
    proper_distance_short: Grade
    proper_distance_mile: Grade
    proper_distance_middle: Grade
    proper_distance_long: Grade
    proper_ground_turf: Grade
    proper_ground_dirt: Grade
    proper_running_style_nige: Grade
    proper_running_style_senko: Grade
    proper_running_style_sashi: Grade
    proper_running_style_oikomi: Grade
    skill_array: list[Skill] = Field(default_factory=list)

    def simulator_data(self) -> dict:
        chara_id = self.card_id // 100
        return {
            "cardId": self.card_id,
            "charaId": chara_id,
            "name": CHARACTER_NAMES.get(str(chara_id), f"Ума #{chara_id}"),
            "title": f"#{self.trained_chara_id}",
            "rankScore": self.rank_score,
            "talentLevel": self.talent_level,
            "rarity": self.rarity,
            "speed": self.speed,
            "stamina": self.stamina,
            "power": self.power,
            "guts": self.guts,
            "wit": self.wiz,
            "runningStyle": self.running_style,
            "aptitudes": {
                "short": self.proper_distance_short,
                "mile": self.proper_distance_mile,
                "middle": self.proper_distance_middle,
                "long": self.proper_distance_long,
                "turf": self.proper_ground_turf,
                "dirt": self.proper_ground_dirt,
                "nige": self.proper_running_style_nige,
                "senko": self.proper_running_style_senko,
                "sashi": self.proper_running_style_sashi,
                "oikomi": self.proper_running_style_oikomi,
            },
            "skills": [{"id": skill.skill_id, "level": skill.level} for skill in self.skill_array],
        }


veterans_adapter = TypeAdapter(list[VeteranExport])


def parse_veterans(contents: bytes) -> list[VeteranExport]:
    try:
        return veterans_adapter.validate_json(contents.decode("utf-8-sig"))
    except ValueError as exc:
        raise ValueError("Ожидается список воспитанных ум из trained_chara_data.json.") from exc


def sync_veterans(db: Session, records: list[VeteranExport], previous_account: str | None = None) -> str | None:
    by_account = defaultdict(dict)
    for record in records:
        by_account[str(record.viewer_id)][str(record.trained_chara_id)] = record
    if not by_account and previous_account is not None:
        by_account[previous_account] = {}

    for account, entries in by_account.items():
        existing = {
            row.trained_chara_id: row
            for row in db.scalars(select(UmaDumpVeteran).where(UmaDumpVeteran.viewer_id == account))
        }
        for key, row in existing.items():
            row.available = key in entries
        for key, record in entries.items():
            data = record.simulator_data()
            row = existing.get(key)
            if row:
                row.chara_id = data["charaId"]
                row.data = data
            else:
                db.add(UmaDumpVeteran(
                    viewer_id=account, trained_chara_id=key, chara_id=data["charaId"], data=data,
                ))
    return next(iter(by_account)) if len(by_account) == 1 else None


def normalize_name(name: str) -> str:
    return "".join(char for char in name.casefold() if char.isalnum())


catalogue = json.loads((Path(__file__).resolve().parents[2] / "data" / "650.json").read_text(encoding="utf-8"))
portraits = {
    normalize_name(item["name"].split(" (", 1)[0]): item["imageUrl"]
    for item in reversed(catalogue["collectionArraySchema"]["collectionItems"])
}


def ensure_profiles(db: Session, veterans) -> None:
    by_name = {normalize_name(uma.name): uma for uma in db.scalars(select(Uma).order_by(Uma.id.desc()))}
    for veteran in veterans:
        if veteran.profile:
            continue
        name = veteran.data["name"]
        key = normalize_name(name)
        if key not in by_name:
            by_name[key] = Uma(name=name, image_url=portraits.get(key))
        veteran.profile = Profile(
            uma=by_name[key], description=f"UmaDump · {veteran.data['rankScore']} · #{veteran.trained_chara_id}",
        )
    db.flush()
