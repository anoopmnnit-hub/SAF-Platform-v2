from datetime import date
from decimal import Decimal
from pydantic import BaseModel, Field


class DeliveryBase(BaseModel):
    DeliveryID: str = Field(..., description="Unique ID from SAP/supplier")
    DeliveryDate: date
    Supplier: str
    BatchNo: str
    Volume: Decimal
    Unit: str
    FeedstockReported: str | None = None
    PathwayReported: str | None = None
    Location: str | None = None
    FileLink: str | None = None


class DeliveryCreate(DeliveryBase):
    pass


class DeliveryRead(DeliveryBase):
    class Config:
        from_attributes = True

