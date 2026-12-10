from pydantic import BaseModel, ConfigDict
from typing import Optional
from datetime import datetime

class ProfileCreate(BaseModel):
    uma_id: int
    description: str

class ProfileResponse(BaseModel):
    id: int
    uma_id: int
    description: str
    active_slot: Optional[str] = None
    created_at: datetime
    
    model_config = ConfigDict(from_attributes=True)