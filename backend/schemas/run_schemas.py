from pydantic import BaseModel
from typing import List

class RunCreate(BaseModel):
    score: int

class BulkRunCreate(BaseModel):
    scores: List[int]