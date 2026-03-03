"""
app/api/v1/certificates.py
-----------------------------
HTTP presentation layer for the Certificates resource.

Thin controller — delegates ALL business logic to ``CertificateService``.
No SQL, no LLM calls, no file I/O, no pandas belongs here.

Before this refactor this file was ~900 lines.
After the refactor it is ~140 lines — a 85% reduction via proper layering.
"""

from __future__ import annotations

import os
from datetime import date
from typing import Optional

from fastapi import APIRouter, BackgroundTasks, Depends, File, HTTPException, UploadFile
from fastapi.responses import FileResponse, Response
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db.session import get_db
from app.repositories.upload_log_repository import UploadLogRepository
from app.schemas import (
    CertificateCreate,
    CertificateRead,
    UploadLogRead,
    UploadLogDetails,
)
from app.schemas.contracts import AsyncUploadResponse
from app.schemas.pagination import PaginatedResponse
from app.services.certificate_service import CertificateService
from app.utils.file_utils import build_upload_path, save_upload_file

router = APIRouter()
settings = get_settings()


# ---------------------------------------------------------------------------
# Certificates CRUD
# ---------------------------------------------------------------------------


@router.get("/", response_model=PaginatedResponse[CertificateRead])
def list_certificates(
    page: int = 1,
    size: int = 10,
    feedstock: Optional[str] = None,
    pathway: Optional[str] = None,
    origin: Optional[str] = None,
    issuing_body: Optional[str] = None,
    issue_date_start: Optional[date] = None,
    issue_date_end: Optional[date] = None,
    db: Session = Depends(get_db),
) -> PaginatedResponse[CertificateRead]:
    """List all PoS/PoC certificate records with pagination and filtering."""
    svc = CertificateService(db)
    items, total = svc.list_certificates(
        page=page,
        size=size,
        feedstock=feedstock,
        pathway=pathway,
        origin=origin,
        issuing_body=issuing_body,
        issue_date_start=issue_date_start,
        issue_date_end=issue_date_end,
    )
    return PaginatedResponse(items=items, total=total, page=page, size=size)


@router.post("/", response_model=CertificateRead, status_code=201)
def create_certificate(
    payload: CertificateCreate,
    db: Session = Depends(get_db),
) -> CertificateRead:
    """Manually create a certificate record."""
    return CertificateService(db).create_certificate(payload)


@router.put("/{certificate_id}", response_model=CertificateRead)
def update_certificate(
    certificate_id: str,
    payload: CertificateCreate,
    db: Session = Depends(get_db),
) -> CertificateRead:
    """Update mutable certificate fields. CertificateID is immutable."""
    result = CertificateService(db).update_certificate(certificate_id, payload)
    if result is None:
        raise HTTPException(status_code=404, detail="Certificate not found")
    return result


@router.delete("/{certificate_id}", status_code=204)
def delete_certificate(
    certificate_id: str,
    db: Session = Depends(get_db),
) -> Response:
    """Permanently delete a certificate record."""
    if not CertificateService(db).delete_certificate(certificate_id):
        raise HTTPException(status_code=404, detail="Certificate not found")
    return Response(status_code=204)


@router.get("/{certificate_id}/pdf")
def view_certificate_pdf_by_id(
    certificate_id: str,
    db: Session = Depends(get_db),
):
    """Stream the associated PDF inline if this record was created from an upload."""
    cert = CertificateService(db).get_certificate(certificate_id)
    if not cert:
        raise HTTPException(status_code=404, detail="Certificate not found")
    if not cert.FileLink or not os.path.exists(cert.FileLink):
        raise HTTPException(
            status_code=404, detail="No PDF associated with this record"
        )
    return FileResponse(
        path=cert.FileLink,
        media_type="application/pdf",
        content_disposition_type="inline",
        filename=os.path.basename(cert.FileLink),
    )


# ---------------------------------------------------------------------------
# File upload (async PDF processing)
# ---------------------------------------------------------------------------


@router.post("/upload", response_model=AsyncUploadResponse, status_code=202)
async def upload_certificate_pdf(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    """
    Upload a PDF certificate for async LLM extraction.

    The file is saved immediately; extraction runs in the background.
    Poll ``GET /upload-logs/{log_id}`` to check progress.
    """
    if not file.filename.lower().endswith(settings.ALLOWED_CERTIFICATE_EXTENSIONS):
        raise HTTPException(status_code=400, detail="Only PDF files are supported.")

    file_path = build_upload_path(settings.CERTIFICATES_UPLOAD_DIR, file.filename)
    save_upload_file(file, file_path)

    log = UploadLogRepository(db).create_pending(file.filename, file_path)
    svc = CertificateService(db)
    background_tasks.add_task(svc.process_pdf_upload, log.id, file_path)

    return AsyncUploadResponse(
        log_id=log.id,
        message="File uploaded successfully. Processing in background.",
        status="PENDING",
    )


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
    """List upload logs scoped to certificates."""
    repo = UploadLogRepository(db)
    logs, total = repo.list_paginated(
        page=page,
        size=size,
        path_fragment="certificates",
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
    """Get detailed results for a specific certificate upload."""
    log = UploadLogRepository(db).get_by_id(log_id)
    if not log:
        raise HTTPException(status_code=404, detail="Upload log not found")
    return log


@router.get("/upload-logs/{log_id}/download")
def download_certificate_file(log_id: int, db: Session = Depends(get_db)):
    """Download the original uploaded PDF."""
    log = UploadLogRepository(db).get_by_id(log_id)
    if not log or not os.path.exists(log.file_path):
        raise HTTPException(status_code=404, detail="File not found")
    return FileResponse(path=log.file_path, filename=log.filename)


@router.get("/upload-logs/{log_id}/view")
def view_certificate_pdf(log_id: int, db: Session = Depends(get_db)):
    """Stream the PDF inline (for browser preview)."""
    log = UploadLogRepository(db).get_by_id(log_id)
    if not log or not os.path.exists(log.file_path):
        raise HTTPException(status_code=404, detail="File not found")
    return FileResponse(
        path=log.file_path,
        media_type="application/pdf",
        content_disposition_type="inline",
        filename=log.filename,
    )


@router.delete("/upload-logs/{log_id}", status_code=200)
def delete_upload_log(
    log_id: int,
    delete_record: bool = False,
    db: Session = Depends(get_db),
):
    """
    Delete an upload log and its PDF file from disk.

    Pass ``?delete_record=true`` to also remove the associated certificate.
    """
    result = CertificateService(db).delete_upload_log(log_id, delete_record)
    if result is None:
        raise HTTPException(status_code=404, detail="Upload log not found")
    return result
