"""
app/db/models/supplier_certificates.py
----------------------------------------
SQLAlchemy model for supplier certificate history.
Each certificate is a separate immutable record — old certs are never overwritten.
"""
import datetime
from sqlalchemy import Column, String, Date, Integer, DateTime, ForeignKey
from sqlalchemy.orm import relationship
from app.db.base import Base


class SupplierCertificate(Base):
    __tablename__ = "supplier_certificates"

    id = Column(Integer, primary_key=True, autoincrement=True, index=True)
    supplier_id = Column(String, ForeignKey("suppliers.SupplierID", ondelete="CASCADE"), nullable=False, index=True)
    certificate_type = Column(String, nullable=True)       # ISCC EU, RSB, etc.
    certificate_number = Column(String, nullable=True)
    issued_date = Column(Date, nullable=True)
    valid_from = Column(Date, nullable=True)
    valid_until = Column(Date, nullable=True)
    status = Column(String, nullable=True, default="Active")  # Active, Expired
    uploaded_file = Column(String, nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

