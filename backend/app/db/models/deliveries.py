from sqlalchemy import Column, String, Date, DECIMAL

from app.db.base import Base


class Delivery(Base):
    __tablename__ = "deliveries"

    DeliveryID = Column(String, primary_key=True, index=True)
    DeliveryDate = Column(Date, nullable=False)
    Supplier = Column(String, index=True, nullable=False)
    BatchNo = Column(String, index=True, nullable=False)
    Volume = Column(DECIMAL, nullable=False)
    Unit = Column(String, nullable=False)
    FeedstockReported = Column(String, nullable=True)
    PathwayReported = Column(String, nullable=True)
    Location = Column(String, nullable=True)
    FileLink = Column(String, nullable=True)

