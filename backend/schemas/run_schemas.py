from pydantic import AwareDatetime, BaseModel, Field
from typing import List

class RunCreate(BaseModel):
    score: int

class BulkRunCreate(BaseModel):
    scores: List[int]


class UmaDumpRunCreate(BaseModel):
    source_key: str = Field(pattern=r"^[a-f0-9]{64}$")
    profile_id: int = Field(gt=0, le=2**63 - 1, strict=True)
    score: int = Field(ge=0, le=2_147_483_647, strict=True)
    run_date: AwareDatetime | None = None
