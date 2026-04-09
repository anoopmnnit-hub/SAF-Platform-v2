from datetime import date, datetime
from decimal import Decimal
from typing import List, Dict, Any, Optional
from pydantic import BaseModel


class SupplierBase(BaseModel):
    SupplierID: str
    SupplierName: str

    # New onboarding fields
    Country: Optional[str] = None
    ContactPerson: Optional[str] = None
    Email: Optional[str] = None
    Phone: Optional[str] = None
    Status: Optional[str] = "Active"

    # Legacy fields
    CertificateNo: Optional[str] = None
    CertificateValidFrom: Optional[date] = None
    CertificateValidTo: Optional[date] = None
    TotalVolumePlanned: Optional[Decimal] = None
    Unit: Optional[str] = None
    VolumeStartDate: Optional[date] = None
    VolumeEndDate: Optional[date] = None
    PlausabilityCheck1: Optional[str] = None
    PlausabilityCheck2: Optional[str] = None
    PlausabilityCheckCriteria3: Optional[str] = None
    AllowedDeliveryLocation: Optional[str] = None
    DensityFactor: Optional[Decimal] = None
    # Volumetric conversion factor for this supplier (e.g. 1.25 m3/mt for SAF)
    ConversionFactor: Optional[Decimal] = None
    ConversionFactorUnit: Optional[str] = None


class SupplierCreate(SupplierBase):
    pass


class SupplierRead(SupplierBase):
    is_valid: bool | None = None

    class Config:
        from_attributes = True

