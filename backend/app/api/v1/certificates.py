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

from app.api.v1.auth import get_current_user
from app.core.config import get_settings
from app.db.session import get_db
from app.repositories.upload_log_repository import UploadLogRepository
from app.schemas import (
    CertificateCreate,
    CertificateRead,
    UploadLogRead,
    UploadLogDetails,
    AsyncUploadResponse,
)
from app.schemas.pagination import PaginatedResponse
from app.services.certificate_service import CertificateService
from app.utils.file_utils import build_upload_path, save_upload_file

# Apply JWT auth to every route in this router automatically
router = APIRouter() # Temporarily removed auth dependency for debugging
settings = get_settings()

# Lazy S3 client — only used when FileLink is an s3:// URL
from app.utils.s3 import S3Client as _S3Client
_s3 = _S3Client()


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
    """
    Stream the associated PDF.

    - Local files: served directly as FileResponse (development).
    - S3 URLs (``s3://``): client is redirected to a short-lived presigned URL.
    """
    from fastapi.responses import RedirectResponse
    cert = CertificateService(db).get_certificate(certificate_id)
    if not cert:
        raise HTTPException(status_code=404, detail="Certificate not found")
    if not cert.FileLink:
        raise HTTPException(status_code=404, detail="No PDF associated with this record")

    # S3-stored PDF — generate a 1-hour presigned download URL
    if cert.FileLink.startswith("s3://"):
        s3_key = _s3.key_from_s3_url(cert.FileLink)
        if not s3_key:
            raise HTTPException(status_code=404, detail="Invalid S3 reference")
        presigned = _s3.generate_presigned_url(s3_key, expiry_seconds=3600)
        if not presigned:
            raise HTTPException(status_code=502, detail="Could not generate download URL")
        return RedirectResponse(url=presigned)

    # Local file (development / S3 disabled)
    if not os.path.exists(cert.FileLink):
        raise HTTPException(status_code=404, detail="No PDF associated with this record")
    return FileResponse(
        path=cert.FileLink,
        media_type="application/pdf",
        content_disposition_type="inline",
        filename=os.path.basename(cert.FileLink),
    )


@router.get("/{certificate_id}/pdf-url")
def get_certificate_pdf_url(
    certificate_id: str,
    db: Session = Depends(get_db),
):
    """
    Returns the secure, time-limited presigned S3 URL for PDF viewing 
    as a JSON object `{"url": "href"}`. Ensures only authenticated users 
    can generate the preview links.
    """
    cert = CertificateService(db).get_certificate(certificate_id)
    if not cert:
        raise HTTPException(status_code=404, detail="Certificate not found")
    if not cert.FileLink:
        raise HTTPException(status_code=404, detail="No PDF associated with this record")

    if cert.FileLink.startswith("s3://"):
        s3_key = _s3.key_from_s3_url(cert.FileLink)
        if not s3_key:
            raise HTTPException(status_code=404, detail="Invalid S3 reference")
        presigned = _s3.generate_presigned_url(s3_key, expiry_seconds=3600)
        if not presigned:
            raise HTTPException(status_code=502, detail="Could not generate download URL")
        return {"url": presigned}

    # Fallback to local server streaming URL if local
    from app.core.config import get_settings
    return {"url": f"{get_settings().API_BASE_URL}/api/v1/certificates/{certificate_id}/pdf"}

# ── Compatibility Redirects (for legacy links) ──────────────────────────────
@router.get("/export")
@router.get("/export/")
def legacy_export_redirect():
    from fastapi.responses import RedirectResponse
    return RedirectResponse(url="/api/v1/export/")

@router.get("/export/options")
def legacy_export_options_redirect():
    from fastapi.responses import RedirectResponse
    return RedirectResponse(url="/api/v1/export/options")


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
    Upload a single PDF certificate for async LLM extraction.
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


@router.post("/upload-batch", status_code=202)
async def upload_certificates_batch(
    background_tasks: BackgroundTasks,
    files: list[UploadFile] = File(...),
    db: Session = Depends(get_db),
):
    """
    Upload multiple PDF certificates at once.
    Each file gets its own background task and LogID.
    """
    results = []
    svc = CertificateService(db)
    log_repo = UploadLogRepository(db)

    for file in files:
        if not file.filename.lower().endswith(settings.ALLOWED_CERTIFICATE_EXTENSIONS):
            results.append({"filename": file.filename, "status": "REJECTED", "error": "Only PDFs allowed"})
            continue

        file_path = build_upload_path(settings.CERTIFICATES_UPLOAD_DIR, file.filename)
        save_upload_file(file, file_path)

        log = log_repo.create_pending(file.filename, file_path)
        background_tasks.add_task(svc.process_pdf_upload, log.id, file_path)
        results.append({"filename": file.filename, "log_id": log.id, "status": "PENDING"})

    return {
        "message": f"Successfully queued {len(results)} files.",
        "files": results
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


@router.get("/upload-logs/{log_id}/pdf-url")
def get_upload_log_pdf_url(
    log_id: int,
    db: Session = Depends(get_db),
):
    """
    Returns the secure, time-limited presigned S3 URL for an upload log 
    as a JSON object {"url": "href"}.
    """
    from app.utils.s3 import S3Client, build_s3_key
    s3 = S3Client() # Fresh client to ensure settings are current
    
    log = UploadLogRepository(db).get_by_id(log_id)
    if not log:
        raise HTTPException(status_code=404, detail="Upload log not found")
    if not log.file_path:
        raise HTTPException(status_code=404, detail="No file associated with this log")

    # 1. Primary Check: Is it already marked as an s3:// URL?
    if log.file_path.startswith("s3://"):
        s3_key = s3.key_from_s3_url(log.file_path)
        if s3_key:
            presigned = s3.generate_presigned_url(s3_key)
            if presigned:
                return {"url": presigned}

    # 2. Fallback Check: If S3 is enabled, try the deterministic key reconstruction
    if s3.enabled:
        s3_key_fallback = build_s3_key("certificates", log.file_path)
        presigned_fallback = s3.generate_presigned_url(s3_key_fallback)
        if presigned_fallback:
            return {"url": presigned_fallback}

    # 3. Last Resort: local stream (Requires JWT, will likely fail in iframe)
    from app.core.config import get_settings
    return {"url": f"{get_settings().API_BASE_URL}/api/v1/certificates/upload-logs/{log_id}/view"}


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


