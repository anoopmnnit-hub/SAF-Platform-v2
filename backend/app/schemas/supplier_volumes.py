from datetime import datetime
from decimal import Decimal
from typing import Optional
from pydantic import BaseModel


class SupplierVolumeBase(BaseModel):
    supplier_id: str
    year: int
    planned_volume_tons: Optional[Decimal] = None
    actual_volume_tons: Optional[Decimal] = None
    conversion_factor: Optional[Decimal] = None
    conversion_factor_unit: Optional[str] = None


class SupplierVolumeCreate(SupplierVolumeBase):
    pass


class SupplierVolumeUpdate(BaseModel):
    planned_volume_tons: Optional[Decimal] = None
    actual_volume_tons: Optional[Decimal] = None
    conversion_factor: Optional[Decimal] = None
    conversion_factor_unit: Optional[str] = None


class SupplierVolumeRead(SupplierVolumeBase):
    id: int
    created_at: Optional[datetime] = None

    class Config:
        from_attributes = True
