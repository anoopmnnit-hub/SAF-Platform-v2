from datetime import date, datetime
from decimal import Decimal
from typing import Optional
from pydantic import BaseModel


class SupplierCertificateBase(BaseModel):
    supplier_id: str
    certificate_type: Optional[str] = None
    certificate_number: Optional[str] = None
    issued_date: Optional[date] = None
    valid_from: Optional[date] = None
    valid_until: Optional[date] = None
    uploaded_file: Optional[str] = None


class SupplierCertificateCreate(SupplierCertificateBase):
    pass


class SupplierCertificateRead(SupplierCertificateBase):
    id: int
    status: Optional[str] = None
    created_at: Optional[datetime] = None
    cert_status: Optional[str] = None  # computed: Active / Expiring Soon / Expired

    class Config:
        from_attributes = True
