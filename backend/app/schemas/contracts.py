from datetime import date
from decimal import Decimal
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

