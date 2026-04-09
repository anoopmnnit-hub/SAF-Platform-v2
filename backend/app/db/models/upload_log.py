from sqlalchemy import Column, String, Integer, DateTime, JSON
import datetime

from app.db.base import Base


class FileUploadLog(Base):
    __tablename__ = "file_upload_logs"

    id = Column(Integer, primary_key=True, index=True)
    filename = Column(String)
    file_path = Column(String)
    timestamp = Column(DateTime, default=datetime.datetime.utcnow)
    status = Column(String)  # PENDING, PROCESSING, COMPLETED, FAILED
    summary = Column(String, nullable=True)
    details = Column(JSON, nullable=True)
