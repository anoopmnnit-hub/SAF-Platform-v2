from sqlalchemy import Column, String, Date, DECIMAL, Integer, DateTime, JSON
import datetime

from app.db.base import Base


class Supplier(Base):
    __tablename__ = "suppliers"

    SupplierID = Column(String, primary_key=True, index=True)
    SupplierName = Column(String, index=True, nullable=False)

    # --- New onboarding fields ---
    Country = Column(String, nullable=True)
    ContactPerson = Column(String, nullable=True)
    Email = Column(String, nullable=True)
    Phone = Column(String, nullable=True)
    Status = Column(String, nullable=True, default="Active")  # Active, Inactive

    # --- Legacy fields kept for backward compatibility ---
    CertificateNo = Column(String, nullable=True)
    CertificateValidFrom = Column(Date, nullable=True)
    CertificateValidTo = Column(Date, nullable=True)
    TotalVolumePlanned = Column(DECIMAL, nullable=True)
    Unit = Column(String, nullable=True)
    VolumeStartDate = Column(Date, nullable=True)
    VolumeEndDate = Column(Date, nullable=True)
    PlausabilityCheck1 = Column(String, nullable=True)
    PlausabilityCheck2 = Column(String, nullable=True)
    PlausabilityCheckCriteria3 = Column(String, nullable=True)
    AllowedDeliveryLocation = Column(String, nullable=True)
    DensityFactor = Column(DECIMAL, nullable=True)
    # Supplier-level volumetric conversion factor (e.g. 1.25 m3/mt for SAF)
    ConversionFactor = Column(DECIMAL, nullable=True, default=1.25)
    ConversionFactorUnit = Column(String, nullable=True, default="m3/mt")

