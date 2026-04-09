"""
app/api/v1/deliveries.py
--------------------------
HTTP presentation layer for the Deliveries resource.

Thin controller — delegates to ``DeliveryService``.
No SQL, no file I/O, no pandas here.
"""

from __future__ import annotations

import os
from datetime import date
from typing import Optional

from fastapi import APIRouter, BackgroundTasks, Depends, File, HTTPException, UploadFile
from fastapi.responses import FileResponse, Response
from sqlalchemy.orm import Session

from app.api.v1.auth import get_current_user
from app.core.config import get_settings
from app.db.models.user import User
from app.db.session import get_db
from app.schemas import DeliveryCreate, DeliveryRead, UploadLogRead, UploadLogDetails
from app.schemas.pagination import PaginatedResponse
from app.services.delivery_service import DeliveryService
from app.repositories.upload_log_repository import UploadLogRepository
from app.utils.file_utils import build_upload_path, save_upload_file

router = APIRouter()
settings = get_settings()


# ---------------------------------------------------------------------------
# Deliveries CRUD
# ---------------------------------------------------------------------------


@router.get("/", response_model=PaginatedResponse[DeliveryRead])
def list_deliveries(
    page: int = 1,
    size: int = 10,
    supplier: Optional[str] = None,
    unit: Optional[str] = None,
    location: Optional[str] = None,
    date_start: Optional[date] = None,
    date_end: Optional[date] = None,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
) -> PaginatedResponse[DeliveryRead]:
    """List all deliveries with pagination and filtering."""
    svc = DeliveryService(db)
    items, total = svc.list_deliveries(
        page=page,
        size=size,
        supplier=supplier,
        unit=unit,
        location=location,
        date_start=date_start,
        date_end=date_end,
    )
    return PaginatedResponse(items=items, total=total, page=page, size=size)


@router.post("/", response_model=DeliveryRead, status_code=201)
def create_delivery(
    payload: DeliveryCreate,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
) -> DeliveryRead:
    """Create a single delivery record."""
    return DeliveryService(db).create_delivery(payload)


@router.put("/{delivery_id}", response_model=DeliveryRead)
def update_delivery(
    delivery_id: str,
    payload: DeliveryCreate,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
) -> DeliveryRead:
    """Update mutable delivery fields. DeliveryID is immutable."""
    result = DeliveryService(db).update_delivery(delivery_id, payload)
    if result is None:
        raise HTTPException(status_code=404, detail="Delivery not found")
    return result


@router.delete("/{delivery_id}", status_code=204)
def delete_delivery(
    delivery_id: str,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
) -> Response:
    """Permanently delete a delivery record."""
    if not DeliveryService(db).delete_delivery(delivery_id):
        raise HTTPException(status_code=404, detail="Delivery not found")
    return Response(status_code=204)


# ---------------------------------------------------------------------------
# File upload (async)
# ---------------------------------------------------------------------------


@router.post("/upload", status_code=202)
async def upload_deliveries(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    """
    Accept a CSV/Excel file; persist it and queue a background import task.
    Returns a ``log_id`` for polling status via ``/upload-logs/{log_id}``.
    """
    if not file.filename.endswith(settings.ALLOWED_SPREADSHEET_EXTENSIONS):
        raise HTTPException(
            status_code=400, detail="Only CSV or Excel files are accepted."
        )

    file_path = build_upload_path(settings.DELIVERIES_UPLOAD_DIR, file.filename)
    try:
        save_upload_file(file, file_path)
    except OSError as exc:
        raise HTTPException(
            status_code=500, detail=f"Could not save file: {exc}"
        ) from exc

    log = UploadLogRepository(db).create_pending(file.filename, file_path)

    svc = DeliveryService(db)
    background_tasks.add_task(svc.process_upload, log.id, file_path)

    return {
        "log_id": log.id,
        "message": "File uploaded and processing started.",
        "status": "PENDING",
    }


# ---------------------------------------------------------------------------
# Upload logs
# ---------------------------------------------------------------------------


@router.get("/upload-logs", response_model=PaginatedResponse[UploadLogRead])
def list_upload_logs(
    page: int = 1,
    size: int = 10,
    date_start: Optional[date] = None,
    date_end: Optional[date] = None,
    status: Optional[str] = None,
    has_errors: Optional[bool] = None,
    has_skipped: Optional[bool] = None,
    has_successful: Optional[bool] = None,
    db: Session = Depends(get_db),
):
    """List upload logs scoped to deliveries."""
    repo = UploadLogRepository(db)
    logs, total = repo.list_paginated(
        page=page,
        size=size,
        path_fragment="deliveries",
        status=status,
        date_start=date_start,
        date_end=date_end,
        has_errors=has_errors,
        has_skipped=has_skipped,
        has_successful=has_successful,
    )
    return PaginatedResponse(items=logs, total=total, page=page, size=size)


@router.get("/upload-logs/{log_id}", response_model=UploadLogDetails)
def get_upload_log(log_id: int, db: Session = Depends(get_db)):
    """Get detailed results for a specific upload log."""
    log = UploadLogRepository(db).get_by_id(log_id)
    if not log:
        raise HTTPException(status_code=404, detail="Upload log not found")
    return log


@router.get("/upload-logs/{log_id}/download")
def download_delivery_file(log_id: int, db: Session = Depends(get_db)):
    """Download the original uploaded file."""
    log = UploadLogRepository(db).get_by_id(log_id)
    if not log or not os.path.exists(log.file_path):
        raise HTTPException(status_code=404, detail="File not found")
    return FileResponse(
        path=log.file_path, filename=log.filename, media_type="application/octet-stream"
    )


@router.get("/upload-logs/{log_id}/preview")
def preview_delivery_file(log_id: int, db: Session = Depends(get_db)):
    """Preview the first 50 rows of the uploaded file."""
    log = UploadLogRepository(db).get_by_id(log_id)
    if not log or not os.path.exists(log.file_path):
        raise HTTPException(status_code=404, detail="File not found")
    try:
        from app.utils.file_utils import read_spreadsheet

        df = read_spreadsheet(log.file_path, max_rows=50)
        return {"columns": df.columns.tolist(), "rows": df.to_dict(orient="records")}
    except Exception as exc:
        raise HTTPException(
            status_code=500, detail=f"Could not preview file: {exc}"
        ) from exc
