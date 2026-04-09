from __future__ import annotations

from datetime import date
from typing import Optional, List

from fastapi import APIRouter, BackgroundTasks, Depends, File, HTTPException, UploadFile
from fastapi.responses import FileResponse, Response
from sqlalchemy.orm import Session

from app.api.v1.auth import get_current_user
from app.core.config import get_settings
from app.db.models.user import User
from app.db.session import get_db
from app.schemas.suppliers import SupplierCreate, SupplierRead
from app.schemas.supplier_certificates import SupplierCertificateCreate, SupplierCertificateRead
from app.schemas.supplier_volumes import SupplierVolumeCreate, SupplierVolumeUpdate, SupplierVolumeRead
from app.schemas.upload_log import UploadLogRead, UploadLogDetails
from app.schemas.pagination import PaginatedResponse
from app.services.supplier_service import SupplierService
from app.repositories.upload_log_repository import UploadLogRepository
from app.utils.file_utils import build_upload_path, save_upload_file

import os

router = APIRouter()
settings = get_settings()
_auth = Depends(get_current_user)


@router.get("/compliance-overview", response_model=List[dict])
def get_compliance_overview(
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    """Return a summary of all suppliers with cert status and planned volumes."""
    return SupplierService(db).get_compliance_overview()


@router.get("/", response_model=PaginatedResponse[SupplierRead])
def list_suppliers(
    page: int = 1,
    size: int = 10,
    supplier_name: Optional[str] = None,
    unit: Optional[str] = None,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
) -> PaginatedResponse[SupplierRead]:
    """List suppliers with pagination and optional filtering."""
    svc = SupplierService(db)
    items, total = svc.list_suppliers(
        page=page,
        size=size,
        supplier_name=supplier_name,
        unit=unit,
    )
    return PaginatedResponse(items=items, total=total, page=page, size=size)


@router.get("/{supplier_id}", response_model=SupplierRead)
def get_supplier(supplier_id: str, db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    """Get a single supplier by ID."""
    result = SupplierService(db).get_supplier(supplier_id)
    if result is None:
        raise HTTPException(status_code=404, detail="Supplier not found")
    return result


@router.post("/", response_model=SupplierRead, status_code=201)
def create_supplier(
    payload: SupplierCreate,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
) -> SupplierRead:
    """Create a single supplier record."""
    return SupplierService(db).create_supplier(payload)


@router.put("/{supplier_id}", response_model=SupplierRead)
def update_supplier(
    supplier_id: str,
    payload: SupplierCreate,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
) -> SupplierRead:
    """Update supplier fields. SupplierID is immutable."""
    result = SupplierService(db).update_supplier(supplier_id, payload)
    if result is None:
        raise HTTPException(status_code=404, detail="Supplier not found")
    return result


@router.delete("/{supplier_id}", status_code=204)
def delete_supplier(
    supplier_id: str,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
) -> Response:
    """Permanently delete a supplier record."""
    if not SupplierService(db).delete_supplier(supplier_id):
        raise HTTPException(status_code=404, detail="Supplier not found")
    return Response(status_code=204)


# --- Certificate History Endpoints ---

@router.get("/{supplier_id}/certificates", response_model=List[SupplierCertificateRead])
def list_supplier_certificates(supplier_id: str, db: Session = Depends(get_db)):
    """Get the full certificate history for a supplier."""
    return SupplierService(db).list_certificates(supplier_id)


@router.post("/{supplier_id}/certificates", response_model=SupplierCertificateRead, status_code=201)
def add_supplier_certificate(
    supplier_id: str,
    payload: SupplierCertificateCreate,
    db: Session = Depends(get_db)
):
    """Add a new certificate record to the supplier's history."""
    if payload.supplier_id != supplier_id:
        raise HTTPException(status_code=400, detail="Supplier ID mismatch")
    return SupplierService(db).add_certificate(payload)


# --- Volume Planning Endpoints ---

@router.get("/{supplier_id}/volumes", response_model=List[SupplierVolumeRead])
def list_supplier_volumes(supplier_id: str, db: Session = Depends(get_db)):
    """Get yearly volume planning for a supplier."""
    return SupplierService(db).list_volumes(supplier_id)


@router.post("/{supplier_id}/volumes", response_model=SupplierVolumeRead, status_code=201)
def add_supplier_volume(
    supplier_id: str,
    payload: SupplierVolumeCreate,
    db: Session = Depends(get_db)
):
    """Add a new yearly volume plan row."""
    if payload.supplier_id != supplier_id:
        raise HTTPException(status_code=400, detail="Supplier ID mismatch")
    return SupplierService(db).add_volume(payload)


@router.put("/{supplier_id}/volumes/{vol_id}", response_model=SupplierVolumeRead)
def update_supplier_volume(
    supplier_id: str,
    vol_id: int,
    payload: SupplierVolumeUpdate,
    db: Session = Depends(get_db)
):
    """Update planned or actual volume for a specific year."""
    result = SupplierService(db).update_volume(vol_id, payload)
    if not result:
        raise HTTPException(status_code=404, detail="Volume record not found")
    return result


# --- Bulk Upload logs ---

@router.post("/upload/", status_code=202)
async def upload_suppliers(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    """Bulk upload suppliers."""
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

    svc = SupplierService(db)
    background_tasks.add_task(svc.process_upload, log.id, file_path)

    return {
        "log_id": log.id,
        "message": "File uploaded and processing started.",
        "status": "PENDING",
    }


@router.get("/upload-logs/", response_model=PaginatedResponse[UploadLogRead])
def list_upload_logs(
    page: int = 1,
    size: int = 10,
    status: Optional[str] = None,
    db: Session = Depends(get_db),
):
    """List upload logs scoped to suppliers."""
    repo = UploadLogRepository(db)
    logs, total = repo.list_paginated(
        page=page,
        size=size,
        path_fragment="suppliers",
        status=status,
    )
    return PaginatedResponse(items=logs, total=total, page=page, size=size)


@router.get("/upload-logs/{log_id}/", response_model=UploadLogDetails)
def get_upload_log(log_id: int, db: Session = Depends(get_db)):
    """Get detailed results for a specific upload log."""
    log = UploadLogRepository(db).get_by_id(log_id)
    if not log:
        raise HTTPException(status_code=404, detail="Upload log not found")
    return log

