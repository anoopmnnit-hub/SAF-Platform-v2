from sqlalchemy import Column, String, Date, DECIMAL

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

