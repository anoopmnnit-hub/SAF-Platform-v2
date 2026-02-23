from datetime import date
from decimal import Decimal
from pydantic import BaseModel


class CertificateBase(BaseModel):
    CertificateID: str
    BatchNo: str
    CertifiedVolume: Decimal
    Feedstock: str
    Pathway: str
    GHGIntensity: Decimal
    CountryOfOrigin: str
    IssuingBody: str
    IssueDate: date
    FileLink: str | None = None


class CertificateCreate(CertificateBase):
    pass


class CertificateRead(CertificateBase):
    class Config:
        from_attributes = True

