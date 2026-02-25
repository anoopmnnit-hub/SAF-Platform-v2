from typing import List

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.db import models
from app.db.session import get_db
from app.schemas import CertificateCreate, CertificateRead


router = APIRouter()


@router.get("/certificates", response_model=List[CertificateRead])
def list_certificates(db: Session = Depends(get_db)) -> List[CertificateRead]:
    """List all PoS/PoC certificate records."""
    return db.query(models.Certificate).all()


@router.post("/certificates", response_model=CertificateRead, status_code=201)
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


@router.put("/certificates/{certificate_id}", response_model=CertificateRead)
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


@router.delete("/certificates/{certificate_id}", status_code=204)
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
