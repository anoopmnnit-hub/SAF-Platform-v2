"""
app/db/models/supplier_volumes.py
------------------------------------
SQLAlchemy model for per-year supplier volume planning.
"""
import datetime
from sqlalchemy import Column, String, Integer, DateTime, ForeignKey, DECIMAL
from app.db.base import Base


class SupplierVolume(Base):
    __tablename__ = "supplier_volumes"

    id = Column(Integer, primary_key=True, autoincrement=True, index=True)
    supplier_id = Column(String, ForeignKey("suppliers.SupplierID", ondelete="CASCADE"), nullable=False, index=True)
    year = Column(Integer, nullable=False)
    planned_volume_tons = Column(DECIMAL, nullable=True)
    actual_volume_tons = Column(DECIMAL, nullable=True)
    # Conversion factor between mt and m3 (e.g. 1.25 m3/mt for SAF)
    conversion_factor = Column(DECIMAL, nullable=True, default=1.25)
    conversion_factor_unit = Column(String, nullable=True, default="m3/mt")
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
