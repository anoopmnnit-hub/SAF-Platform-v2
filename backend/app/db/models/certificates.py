from sqlalchemy import Column, String, Date, DECIMAL

from app.db.base import Base


class Certificate(Base):
    __tablename__ = "certificates"

    CertificateID = Column(String, primary_key=True, index=True)
    BatchNo = Column(String, index=True, nullable=False)
    CertifiedVolume = Column(DECIMAL, nullable=False)
    Feedstock = Column(String, nullable=False)
    Pathway = Column(String, nullable=False)
    GHGIntensity = Column(DECIMAL, nullable=False)
    CountryOfOrigin = Column(String, nullable=False)
    IssuingBody = Column(String, nullable=False)
    IssueDate = Column(Date, nullable=False)
    FileLink = Column(String, nullable=True)

