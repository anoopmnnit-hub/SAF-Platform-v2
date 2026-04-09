from __future__ import annotations

import logging
from datetime import date, timedelta
from typing import Optional, List

import pandas as pd
from sqlalchemy.orm import Session
from sqlalchemy import func

from app.core.config import get_settings
from app.db import models
from app.db.session import SessionLocal
from app.repositories.supplier_repository import SupplierRepository
from app.repositories.supplier_certificate_repository import SupplierCertificateRepository
from app.repositories.supplier_volume_repository import SupplierVolumeRepository
from app.repositories.upload_log_repository import UploadLogRepository
from app.schemas.suppliers import SupplierCreate, SupplierRead
from app.schemas.supplier_certificates import SupplierCertificateCreate, SupplierCertificateRead
from app.schemas.supplier_volumes import SupplierVolumeCreate, SupplierVolumeUpdate, SupplierVolumeRead
from app.utils.file_utils import read_spreadsheet
from app.utils.s3 import S3Client, build_s3_key

logger = logging.getLogger(__name__)


class SupplierService:
    """High-level operations for the Suppliers domain."""

    def __init__(self, db: Session) -> None:
        self._db = db
        self._repo = SupplierRepository(db)
        self._cert_repo = SupplierCertificateRepository(db)
        self._vol_repo = SupplierVolumeRepository(db)
        self._log_repo = UploadLogRepository(db)

    def list_suppliers(
        self,
        page: int,
        size: int,
        supplier_name: Optional[str] = None,
        unit: Optional[str] = None,
    ) -> tuple[list[models.Supplier], int]:
        """Return a page of suppliers."""
        return self._repo.list_paginated(
            page=page,
            size=size,
            supplier_name=supplier_name,
            unit=unit,
        )

    def get_supplier(self, supplier_id: str) -> Optional[models.Supplier]:
        return self._repo.get_by_id(supplier_id)

    def create_supplier(self, payload: SupplierCreate) -> models.Supplier:
        """Persist a new supplier."""
        entity = models.Supplier(**payload.model_dump())
        return self._repo.create(entity)

    def update_supplier(
        self, supplier_id: str, payload: SupplierCreate
    ) -> Optional[models.Supplier]:
        """Update a supplier."""
        supplier = self._repo.get_by_id(supplier_id)
        if supplier is None:
            return None
        return self._repo.update(supplier, payload.model_dump())

    def delete_supplier(self, supplier_id: str) -> bool:
        """Delete a supplier."""
        supplier = self._repo.get_by_id(supplier_id)
        if supplier is None:
            return False
        self._repo.delete(supplier)
        return True

    # --- Certificate Operations ---

    def list_certificates(self, supplier_id: str) -> List[models.SupplierCertificate]:
        return self._cert_repo.list_by_supplier(supplier_id)

    def add_certificate(self, payload: SupplierCertificateCreate) -> models.SupplierCertificate:
        entity = models.SupplierCertificate(**payload.model_dump())
        # Basic validation: if valid_until < today, status = Expired
        if entity.valid_until and entity.valid_until < date.today():
            entity.status = "Expired"
        else:
            entity.status = "Active"
        return self._cert_repo.create(entity)

    # --- Volume Operations ---

    def list_volumes(self, supplier_id: str) -> List[models.SupplierVolume]:
        return self._vol_repo.list_by_supplier(supplier_id)

    def add_volume(self, payload: SupplierVolumeCreate) -> models.SupplierVolume:
        return self._vol_repo.create(models.SupplierVolume(**payload.model_dump()))

    def update_volume(self, vol_id: int, payload: SupplierVolumeUpdate) -> Optional[models.SupplierVolume]:
        vol = self._vol_repo.get_by_id(vol_id)
        if not vol:
            return None
        return self._vol_repo.update(vol, payload.model_dump(exclude_unset=True))

    # --- Compliance Dashboard Logic ---

    def get_compliance_overview(self) -> List[dict]:
        """
        Returns a list of suppliers with their current compliance status and planned volumes.
        """
        suppliers = self._db.query(models.Supplier).all()
        current_year = date.today().year
        results = []

        for s in suppliers:
            # 1. Get latest certificate
            latest_cert = self._cert_repo.get_latest_by_supplier(s.SupplierID)
            
            # 2. Determine status
            cert_status = "🔴 Expired"
            expiry_date = None
            if latest_cert:
                expiry_date = latest_cert.valid_until
                if latest_cert.valid_until:
                    if latest_cert.valid_until < date.today():
                        cert_status = "🔴 Expired"
                    elif latest_cert.valid_until < date.today() + timedelta(days=90):
                        cert_status = "🟡 Expiring Soon"
                    else:
                        cert_status = "🟢 Valid"
                else:
                    cert_status = "🟢 Valid" # No expiry date means valid for now
            
            # 3. Get planned volumes for current and next year
            vol_curr = self._vol_repo.get_by_supplier_and_year(s.SupplierID, current_year)
            vol_next = self._vol_repo.get_by_supplier_and_year(s.SupplierID, current_year + 1)

            results.append({
                "SupplierID": s.SupplierID,
                "SupplierName": s.SupplierName,
                "CertStatus": cert_status,
                "ExpiryDate": expiry_date,
                "PlannedCurrent": float(vol_curr.planned_volume_tons) if vol_curr and vol_curr.planned_volume_tons else 0,
                "PlannedNext": float(vol_next.planned_volume_tons) if vol_next and vol_next.planned_volume_tons else 0,
            })

        return results

    # --- Background Upload (Legacy support / Basic onboarding) ---

    def process_upload(self, log_id: int, file_path: str) -> None:
        """Background task for bulk upload — S3 upload for audit trail if enabled."""
        db = SessionLocal()
        settings = get_settings()
        s3 = S3Client()
        try:
            repo = SupplierRepository(db)
            log_repo = UploadLogRepository(db)
            log = log_repo.get_by_id(log_id)
            if not log:
                return
            log_repo.mark_processing(log)

            # ── S3 Upload (audit copy) ──────────────────────────────────────
            if settings.S3_ENABLED and s3.enabled:
                s3_key = build_s3_key("suppliers", file_path)
                s3_url = s3.upload_file(
                    file_path, s3_key,
                    content_type="application/octet-stream"
                )
                if s3_url and log:
                    log.file_path = s3_url
                    db.commit()

            df = read_spreadsheet(file_path)
            successful, skipped, errors = self._import_rows(df, repo)
            summary = (
                f"Processed {len(df)} rows: {len(successful)} successful, "
                f"{len(skipped)} skipped, {len(errors)} errors."
            )
            log_repo.mark_completed(
                log, summary,
                {"successful": successful, "skipped": skipped, "errors": errors}
            )
        except Exception as exc:  # noqa: BLE001
            db.rollback()
            logger.exception("Supplier upload task %d failed: %s", log_id, exc)
            log = (
                db.query(models.FileUploadLog)
                .filter(models.FileUploadLog.id == log_id)
                .first()
            )
            if log:
                UploadLogRepository(db).mark_failed(log, str(exc))
        finally:
            db.close()

    @staticmethod
    def _import_rows(df: pd.DataFrame, repo: SupplierRepository) -> tuple[list, list, list]:
        """Legacy row import."""
        successful, skipped, errors = [], [], []
        for index, row in df.iterrows():
            supplier_id = str(row.get("SupplierID", "")).strip()
            if not supplier_id or repo.exists(supplier_id):
                skipped.append({"row": index + 2, "id": supplier_id, "reason": "Missing or Duplicate ID"})
                continue
            try:
                entity = models.Supplier(
                    SupplierID=supplier_id,
                    SupplierName=str(row.get("SupplierName", "")).strip(),
                    Country=str(row.get("Country", "")).strip() or None,
                    Status="Active"
                )
                repo.create(entity)
                successful.append({"row": index + 2, "id": supplier_id})
            except Exception as exc:
                errors.append({"row": index + 2, "id": supplier_id, "error": str(exc)})
        return successful, skipped, errors

