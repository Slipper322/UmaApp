import hashlib
import json
import re
from datetime import datetime, timezone
from pathlib import Path

from pydantic import BaseModel, Field, StrictInt


DISTANCES = {1: "Sprint", 2: "Mile", 3: "Medium", 4: "Long", 5: "Dirt"}
PLAYER_TEAM = 1
MAX_REPLAY_SIZE = 25 * 1024 * 1024
CAPTURE_NAME = re.compile(r"(?:TT-)?(\d{8}_\d{6}_\d{3})\.json", re.IGNORECASE)
CHARACTER_NAMES = json.loads(
    (Path(__file__).resolve().parents[2] / "data" / "umadump_character_names.json").read_text(
        encoding="utf-8"
    )
)


class RaceHorse(BaseModel):
    frame_order: StrictInt
    team_id: StrictInt
    team_member_id: StrictInt
    trained_chara_id: StrictInt
    chara_id: StrictInt
    viewer_id: StrictInt | None = None


class RaceStart(BaseModel):
    round: StrictInt
    race_instance_id: StrictInt
    random_seed: StrictInt
    race_horse_data_array: list[RaceHorse]


class ScoreEntry(BaseModel):
    score: StrictInt


class CharacterResult(BaseModel):
    frame_order: StrictInt
    viewer_id: StrictInt | None = None
    team_id: StrictInt
    trained_chara_id: StrictInt
    score_array: list[ScoreEntry]


class RaceResult(BaseModel):
    round: StrictInt
    distance_type: StrictInt
    chara_result_array: list[CharacterResult] = Field(max_length=18)


class TeamStadiumReplay(BaseModel):
    race_start_params_array: list[RaceStart] = Field(max_length=len(DISTANCES))
    race_result_array: list[RaceResult] = Field(max_length=len(DISTANCES))


def _fingerprint(*values: int) -> str:
    return hashlib.sha256(":".join(map(str, values)).encode()).hexdigest()


def _capture_time(filename: str) -> datetime | None:
    match = CAPTURE_NAME.fullmatch(filename)
    if match:
        try:
            return datetime.strptime(match[1], "%Y%m%d_%H%M%S_%f").astimezone(timezone.utc)
        except (ValueError, OverflowError, OSError):
            pass
    return None


def parse_team_stadium_replay(contents: bytes, filename: str, *, include_identity: bool = False) -> list[dict]:
    try:
        replay = TeamStadiumReplay.model_validate_json(contents.decode("utf-8-sig"))
    except ValueError as exc:
        raise ValueError("Ожидается JSON-реплей Team Trials из UmaDump.") from exc

    starts = {race.round: race for race in replay.race_start_params_array}
    run_date = _capture_time(filename)
    rows = []
    for race in replay.race_result_array:
        start = starts.get(race.round)
        distance = DISTANCES.get(race.distance_type)
        if start is None or distance is None:
            raise ValueError(f"В реплее отсутствуют данные для раунда {race.round}.")

        horses = {
            (horse.frame_order, horse.trained_chara_id): horse
            for horse in start.race_horse_data_array
            if horse.team_id == PLAYER_TEAM
        }
        for result in race.chara_result_array:
            if result.team_id != PLAYER_TEAM or not result.score_array:
                continue
            horse = horses.get((result.frame_order, result.trained_chara_id))
            if horse is None or result.trained_chara_id <= 0:
                raise ValueError(f"Не удалось определить участницу в раунде {race.round}.")

            # В score уже учтены бонусы соответствующей строки.
            score = sum(entry.score for entry in result.score_array)
            if not 0 <= score <= 2_147_483_647:
                raise ValueError(f"Некорректное значение PTS в раунде {race.round}.")

            build = (result.trained_chara_id, horse.chara_id, race.distance_type)
            viewer_id = result.viewer_id or horse.viewer_id or 0
            row = {
                "source_key": _fingerprint(*build, start.race_instance_id, start.random_seed),
                "build_key": _fingerprint(viewer_id, *build),
                "veteran_id": str(result.trained_chara_id),
                "character": CHARACTER_NAMES.get(str(horse.chara_id), f"Ума #{horse.chara_id}"),
                "distance": distance,
                "slot": horse.team_member_id,
                "score": score,
                "run_date": run_date,
            }
            if include_identity:
                row.update(viewer_id=str(viewer_id), chara_id=horse.chara_id)
            rows.append(row)

    if not rows:
        raise ValueError("В реплее нет результатов вашей команды.")
    return rows
