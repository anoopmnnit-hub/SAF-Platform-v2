from datetime import date, datetime
from decimal import Decimal
from typing import List, Dict, Any, Optional
from pydantic import BaseModel


class ContractBase(BaseModel):
    ContractID: str
    Supplier: str
    TotalVolume: Decimal
    VolumeUnit: str
    Feedstock: str
    ProductionPathway: str
    REDCategory: str
    StartDate: date
    EndDate: date


class ContractCreate(ContractBase):
    pass


class ContractRead(ContractBase):
    remaining_volume: Decimal | None = None
    is_expired: bool | None = None

    class Config:
        from_attributes = True


class UploadLogRead(BaseModel):
    id: int
    filename: str
    timestamp: datetime
    status: str
    summary: Optional[str] = None

    class Config:
        from_attributes = True


class UploadLogDetails(UploadLogRead):
    file_path: str
    details: Optional[Dict[str, Any]] = None

class AsyncUploadResponse(BaseModel):
    log_id: int
    message: str
    status: str
