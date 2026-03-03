"""
app/api/v1/contracts.py
------------------------
HTTP presentation layer for the Contracts resource.

This controller is intentionally thin — it only:
  1. Declares the FastAPI routes and validates request parameters.
  2. Delegates business logic to ``ContractService``.
  3. Maps service results to HTTP responses.

No SQL, no pandas, no file I/O belongs here.
"""

from __future__ import annotations

from datetime import date
from typing import Optional

from fastapi import APIRouter, BackgroundTasks, Depends, File, HTTPException, UploadFile
from fastapi.responses import FileResponse, Response
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db.session import get_db
from app.schemas import ContractCreate, ContractRead, UploadLogRead, UploadLogDetails
from app.schemas.pagination import PaginatedResponse
from app.services.contract_service import ContractService
from app.repositories.upload_log_repository import UploadLogRepository
from app.utils.file_utils import build_upload_path, save_upload_file

import os

router = APIRouter()
settings = get_settings()


# ---------------------------------------------------------------------------
# Contracts CRUD
# ---------------------------------------------------------------------------


@router.get("/", response_model=PaginatedResponse[ContractRead])
def list_contracts(
    page: int = 1,
    size: int = 10,
    supplier: Optional[str] = None,
    volume_unit: Optional[str] = None,
    feedstock: Optional[str] = None,
    production_pathway: Optional[str] = None,
    status: Optional[str] = None,
    valid_until_start: Optional[date] = None,
    valid_until_end: Optional[date] = None,
    db: Session = Depends(get_db),
) -> PaginatedResponse[ContractRead]:
    """List contracts with pagination and optional filtering."""
    svc = ContractService(db)
    items, total = svc.list_contracts(
        page=page,
        size=size,
        supplier=supplier,
        volume_unit=volume_unit,
        feedstock=feedstock,
        production_pathway=production_pathway,
        status=status,
        valid_until_start=valid_until_start,
        valid_until_end=valid_until_end,
    )
    return PaginatedResponse(items=items, total=total, page=page, size=size)


@router.post("/", response_model=ContractRead, status_code=201)
def create_contract(
    payload: ContractCreate,
    db: Session = Depends(get_db),
) -> ContractRead:
    """Create a single contract record."""
    return ContractService(db).create_contract(payload)


@router.put("/{contract_id}", response_model=ContractRead)
def update_contract(
    contract_id: str,
    payload: ContractCreate,
    db: Session = Depends(get_db),
) -> ContractRead:
    """Update mutable contract fields. ContractID is immutable."""
    result = ContractService(db).update_contract(contract_id, payload)
    if result is None:
        raise HTTPException(status_code=404, detail="Contract not found")
    return result


@router.delete("/{contract_id}", status_code=204)
def delete_contract(
    contract_id: str,
    db: Session = Depends(get_db),
) -> Response:
    """Permanently delete a contract record."""
    if not ContractService(db).delete_contract(contract_id):
        raise HTTPException(status_code=404, detail="Contract not found")
    return Response(status_code=204)


# ---------------------------------------------------------------------------
# File upload (async)
# ---------------------------------------------------------------------------


@router.post("/upload", status_code=202)
async def upload_contracts(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    """
    Accept a CSV/Excel file; persist it and queue a background import task.
    Returns a ``log_id`` for polling status via ``/upload-logs/{log_id}``.
    """
    if not file.filename.endswith(settings.ALLOWED_SPREADSHEET_EXTENSIONS):
        raise HTTPException(
            status_code=400, detail="Only CSV or Excel files are accepted."
        )

    file_path = build_upload_path(settings.CONTRACTS_UPLOAD_DIR, file.filename)
    try:
        save_upload_file(file, file_path)
    except OSError as exc:
        raise HTTPException(
            status_code=500, detail=f"Could not save file: {exc}"
        ) from exc

    log = UploadLogRepository(db).create_pending(file.filename, file_path)

    svc = ContractService(db)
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
    """List upload logs scoped to contracts."""
    repo = UploadLogRepository(db)
    logs, total = repo.list_paginated(
        page=page,
        size=size,
        path_fragment="contracts",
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
def download_contract_file(log_id: int, db: Session = Depends(get_db)):
    """Download the original uploaded file."""
    log = UploadLogRepository(db).get_by_id(log_id)
    if not log or not os.path.exists(log.file_path):
        raise HTTPException(status_code=404, detail="File not found")
    return FileResponse(
        path=log.file_path, filename=log.filename, media_type="application/octet-stream"
    )


@router.get("/upload-logs/{log_id}/preview")
def preview_contract_file(log_id: int, db: Session = Depends(get_db)):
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
