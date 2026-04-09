"""
app/services/delivery_service.py
----------------------------------
Business logic layer for the Deliveries domain.
"""

from __future__ import annotations

import logging
from datetime import date
from typing import Optional

import pandas as pd
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db import models
from app.db.session import SessionLocal
from app.repositories.delivery_repository import DeliveryRepository
from app.repositories.upload_log_repository import UploadLogRepository
from app.schemas import DeliveryCreate
from app.utils.file_utils import read_spreadsheet
from app.utils.s3 import S3Client, build_s3_key

logger = logging.getLogger(__name__)


class DeliveryService:
    """
    High-level operations for the Deliveries domain.

    Parameters
    ----------
    db:
        Active ``Session`` injected by a FastAPI dependency.
    """

    def __init__(self, db: Session) -> None:
        self._repo = DeliveryRepository(db)
        self._log_repo = UploadLogRepository(db)

    # ------------------------------------------------------------------
    # CRUD helpers
    # ------------------------------------------------------------------

    def list_deliveries(
        self,
        page: int,
        size: int,
        supplier: Optional[str] = None,
        unit: Optional[str] = None,
        location: Optional[str] = None,
        date_start: Optional[date] = None,
        date_end: Optional[date] = None,
    ) -> tuple[list[models.Delivery], int]:
        """Return a paginated list of deliveries."""
        return self._repo.list_paginated(
            page=page,
            size=size,
            supplier=supplier,
            unit=unit,
            location=location,
            date_start=date_start,
            date_end=date_end,
        )

    def create_delivery(self, payload: DeliveryCreate) -> models.Delivery:
        """Create and return a new delivery record."""
        entity = models.Delivery(**payload.model_dump())
        return self._repo.create(entity)

    def update_delivery(
        self, delivery_id: str, payload: DeliveryCreate
    ) -> Optional[models.Delivery]:
        """Update mutable fields. Returns ``None`` when not found."""
        delivery = self._repo.get_by_id(delivery_id)
        if delivery is None:
            return None
        return self._repo.update(delivery, payload.model_dump())

    def delete_delivery(self, delivery_id: str) -> bool:
        """Delete a delivery. Returns ``False`` when not found."""
        delivery = self._repo.get_by_id(delivery_id)
        if delivery is None:
            return False
        self._repo.delete(delivery)
        return True

    # ------------------------------------------------------------------
    # Background upload processing
    # ------------------------------------------------------------------

    def process_upload(self, log_id: int, file_path: str) -> None:
        """
        Background task: parse a CSV/Excel file and import deliveries.

        If S3_ENABLED=true, the source spreadsheet is also uploaded to S3 for
        audit trail before processing. The local file is retained (it is small
        and may be needed for preview/download endpoints).

        Opens its own DB session independent of the request context.
        """
        db = SessionLocal()
        settings = get_settings()
        s3 = S3Client()
        try:
            repo = DeliveryRepository(db)
            log_repo = UploadLogRepository(db)

            log = log_repo.get_by_id(log_id)
            if not log:
                return

            log_repo.mark_processing(log)

            # ── S3 Upload (audit copy) ──────────────────────────────────────
            if settings.S3_ENABLED and s3.enabled:
                s3_key = build_s3_key("deliveries", file_path)
                s3_url = s3.upload_file(
                    file_path, s3_key,
                    content_type="application/octet-stream"
                )
                if s3_url and log:
                    # Update the log's file_path to S3 URL for download links
                    log.file_path = s3_url
                    db.commit()

            df = read_spreadsheet(file_path)
            successful, skipped, errors = self._import_rows(df, repo)

            summary = (
                f"Processed {len(df)} rows: {len(successful)} successful, "
                f"{len(skipped)} skipped, {len(errors)} errors."
            )
            log_repo.mark_completed(
                log,
                summary,
                {"successful": successful, "skipped": skipped, "errors": errors},
            )
        except Exception as exc:  # noqa: BLE001
            db.rollback()
            logger.exception("Delivery upload task %d failed: %s", log_id, exc)
            log = (
                db.query(models.FileUploadLog)
                .filter(models.FileUploadLog.id == log_id)
                .first()
            )
            if log:
                UploadLogRepository(db).mark_failed(log, str(exc))
        finally:
            db.close()

    # ------------------------------------------------------------------
    # Private helpers
    # ------------------------------------------------------------------

    @staticmethod
    def _import_rows(
        df: pd.DataFrame, repo: DeliveryRepository
    ) -> tuple[list, list, list]:
        """Iterate DataFrame rows and create deliveries."""
        successful: list = []
        skipped: list = []
        errors: list = []

        for index, row in df.iterrows():
            delivery_id = str(row.get("DeliveryID", "")).strip()
            supplier = str(row.get("Supplier", "")).strip()
            batch_no = str(row.get("BatchNo", "")).strip()

            if not delivery_id or not supplier or not batch_no:
                errors.append(
                    {
                        "row": index + 2,
                        "id": delivery_id,
                        "error": "Missing required fields (DeliveryID, Supplier, or BatchNo)",
                    }
                )
                continue

            if repo.exists(delivery_id):
                skipped.append(
                    {
                        "row": index + 2,
                        "id": delivery_id,
                        "reason": "Duplicate DeliveryID",
                    }
                )
                continue

            try:
                delivery_date = row.get("DeliveryDate")
                if isinstance(delivery_date, pd.Timestamp):
                    delivery_date = delivery_date.strftime("%Y-%m-%d")
                elif not delivery_date or pd.isna(delivery_date):
                    errors.append(
                        {
                            "row": index + 2,
                            "id": delivery_id,
                            "error": "Missing DeliveryDate",
                        }
                    )
                    continue

                entity = models.Delivery(
                    DeliveryID=delivery_id,
                    DeliveryDate=delivery_date,
                    Supplier=supplier,
                    BatchNo=batch_no,
                    Volume=float(row.get("Volume", 0)),
                    Unit=str(row.get("Unit", "MT")).strip(),
                    Location=str(row.get("Location", "")) or None,
                    FeedstockReported=str(row.get("FeedstockReported", "")) or None,
                    PathwayReported=str(row.get("PathwayReported", "")) or None,
                    FileLink=str(row.get("FileLink", "")) or None,
                )
                repo.create(entity)
                successful.append({"row": index + 2, "id": delivery_id})
            except Exception as exc:  # noqa: BLE001
                errors.append({"row": index + 2, "id": delivery_id, "error": str(exc)})

        return successful, skipped, errors
