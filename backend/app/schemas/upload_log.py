from datetime import datetime
from typing import List, Optional
from pydantic import BaseModel


class UploadResultItem(BaseModel):
    row: int
    id: str
    extracted_data: Optional[dict] = None
    reason: Optional[str] = None
    error: Optional[str] = None


class UploadResult(BaseModel):
    message: Optional[str] = None
    successful: List[UploadResultItem] = []
    skipped: List[UploadResultItem] = []
    errors: List[UploadResultItem] = []


class UploadLogRead(BaseModel):
    id: int
    filename: str
    timestamp: datetime
    status: str
    summary: Optional[str] = None
    details: Optional[UploadResult] = None

    class Config:
        from_attributes = True


class UploadLogDetails(UploadLogRead):
    pass


class AsyncUploadResponse(BaseModel):
    log_id: int
    message: str
    status: str
