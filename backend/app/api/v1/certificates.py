from typing import List, Optional
from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.db import models
from app.db.session import get_db
from app.schemas import CertificateCreate, CertificateRead
from app.schemas.pagination import PaginatedResponse


router = APIRouter()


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
    db: Session = Depends(get_db)
) -> PaginatedResponse[CertificateRead]:
    """List all PoS/PoC certificate records with pagination and filtering."""
    query = db.query(models.Certificate)

    if feedstock:
        query = query.filter(models.Certificate.Feedstock.ilike(f"%{feedstock}%"))
    if pathway:
        query = query.filter(models.Certificate.Pathway.ilike(f"%{pathway}%"))
    if origin:
        query = query.filter(models.Certificate.CountryOfOrigin.ilike(f"%{origin}%"))
    if issuing_body:
        query = query.filter(models.Certificate.IssuingBody.ilike(f"%{issuing_body}%"))
    if issue_date_start:
        query = query.filter(models.Certificate.IssueDate >= issue_date_start)
    if issue_date_end:
        query = query.filter(models.Certificate.IssueDate <= issue_date_end)

    total = query.count()
    certs = query.offset((page - 1) * size).limit(size).all()
    return PaginatedResponse(items=certs, total=total, page=page, size=size)


@router.post("/", response_model=CertificateRead, status_code=201)
def create_certificate(
    payload: CertificateCreate,
    db: Session = Depends(get_db),
) -> CertificateRead:
    """Create a certificate record (parsed from PoS/PoC PDF in later iterations)."""
    cert = models.Certificate(**payload.model_dump())
    db.add(cert)
    db.commit()
    db.refresh(cert)
    return cert


@router.put("/{certificate_id}", response_model=CertificateRead)
def update_certificate(
    certificate_id: str,
    payload: CertificateCreate,
    db: Session = Depends(get_db),
) -> CertificateRead:
    """Update mutable certificate fields. CertificateID itself is immutable."""
    cert: models.Certificate | None = (
        db.query(models.Certificate)
        .filter(models.Certificate.CertificateID == certificate_id)
        .first()
    )
    if not cert:
        raise HTTPException(status_code=404, detail="Certificate not found")

    data = payload.model_dump()
    data.pop("CertificateID", None)

    for key, value in data.items():
        setattr(cert, key, value)

    db.commit()
    db.refresh(cert)
    return cert


@router.delete("/{certificate_id}", status_code=204)
def delete_certificate(
    certificate_id: str,
    db: Session = Depends(get_db),
) -> None:
    """Permanently delete a certificate record."""
    cert: models.Certificate | None = (
        db.query(models.Certificate)
        .filter(models.Certificate.CertificateID == certificate_id)
        .first()
    )
    if not cert:
        raise HTTPException(status_code=404, detail="Certificate not found")
    db.delete(cert)
    db.commit()
