from sqlalchemy import Column, String, Date, DECIMAL, Integer, DateTime, JSON
import datetime

from app.db.base import Base


class Contract(Base):
    __tablename__ = "contracts"

    ContractID = Column(String, primary_key=True, index=True)
    Supplier = Column(String, index=True, nullable=False)
    TotalVolume = Column(DECIMAL, nullable=False)
    VolumeUnit = Column(String, nullable=False)
    Feedstock = Column(String, nullable=False)
    ProductionPathway = Column(String, nullable=False)
    REDCategory = Column(String, nullable=False)
    StartDate = Column(Date, nullable=False)
    EndDate = Column(Date, nullable=False)


class FileUploadLog(Base):
    __tablename__ = "file_upload_logs"

    id = Column(Integer, primary_key=True, index=True)
    filename = Column(String, nullable=False)
    file_path = Column(String, nullable=False)
    timestamp = Column(DateTime, default=datetime.datetime.utcnow)
    status = Column(String, default="PENDING")  # PENDING, PROCESSING, COMPLETED, FAILED
    summary = Column(String, nullable=True)
    details = Column(JSON, nullable=True)  # storing results: successful, skipped, errors
