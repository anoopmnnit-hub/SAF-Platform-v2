"""
app/repositories/upload_log_repository.py
------------------------------------------
Persistence layer for ``FileUploadLog`` records.

Shared across all three domains (contracts, deliveries, certificates) — DRY.
"""

from __future__ import annotations

import logging
from datetime import date
from typing import Optional

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.db import models
from app.repositories.base_repository import BaseRepository

logger = logging.getLogger(__name__)


class UploadLogRepository(BaseRepository[models.FileUploadLog]):
    """All database operations for ``FileUploadLog``."""

    def __init__(self, db: Session) -> None:
        super().__init__(db)

    # ------------------------------------------------------------------
    # BaseRepository interface
    # ------------------------------------------------------------------

    def get_by_id(self, log_id: int) -> Optional[models.FileUploadLog]:
        """Return a log entry by primary key or ``None``."""
        return (
            self._db.query(models.FileUploadLog)
            .filter(models.FileUploadLog.id == log_id)
            .first()
        )

    def list_paginated(
        self,
        page: int,
        size: int,
        path_fragment: str = "",
        status: Optional[str] = None,
        date_start: Optional[date] = None,
        date_end: Optional[date] = None,
        has_errors: Optional[bool] = None,
        has_skipped: Optional[bool] = None,
        has_successful: Optional[bool] = None,
    ) -> tuple[list[models.FileUploadLog], int]:
        """
        Return a page of upload logs filtered by domain path and status.

        Parameters
        ----------
        path_fragment:
            Domain subdirectory to filter by (e.g. ``"contracts"``).
        """
        query = self._db.query(models.FileUploadLog)

        if path_fragment:
            query = query.filter(models.FileUploadLog.file_path.contains(path_fragment))
        if status:
            query = query.filter(models.FileUploadLog.status == status)
        if date_start:
            query = query.filter(
                func.date(models.FileUploadLog.timestamp) >= date_start
            )
        if date_end:
            query = query.filter(func.date(models.FileUploadLog.timestamp) <= date_end)
        if has_errors is True:
            query = query.filter(~models.FileUploadLog.summary.ilike("% 0 errors."))
        elif has_errors is False:
            query = query.filter(models.FileUploadLog.summary.ilike("% 0 errors."))
        if has_skipped is True:
            query = query.filter(~models.FileUploadLog.summary.ilike("% 0 skipped,%"))
        elif has_skipped is False:
            query = query.filter(models.FileUploadLog.summary.ilike("% 0 skipped,%"))
        if has_successful is True:
            query = query.filter(
                ~models.FileUploadLog.summary.ilike("% 0 successful,%")
            )
        elif has_successful is False:
            query = query.filter(models.FileUploadLog.summary.ilike("% 0 successful,%"))

        total = query.count()
        logs = (
            query.order_by(models.FileUploadLog.timestamp.desc())
            .offset((page - 1) * size)
            .limit(size)
            .all()
        )
        return logs, total

    def create(self, entity: models.FileUploadLog) -> models.FileUploadLog:
        self._db.add(entity)
        self._db.commit()
        self._db.refresh(entity)
        return entity

    def delete(self, entity: models.FileUploadLog) -> None:
        self._db.delete(entity)
        self._db.commit()

    # ------------------------------------------------------------------
    # Domain-specific helpers
    # ------------------------------------------------------------------

    def create_pending(self, filename: str, file_path: str) -> models.FileUploadLog:
        """Create a new log entry in PENDING state."""
        log = models.FileUploadLog(
            filename=filename, file_path=file_path, status="PENDING"
        )
        return self.create(log)

    def mark_processing(self, log: models.FileUploadLog) -> None:
        """Set status to PROCESSING and commit."""
        log.status = "PROCESSING"
        self._db.commit()

    def mark_completed(
        self,
        log: models.FileUploadLog,
        summary: str,
        details: dict,
    ) -> None:
        """Set status to COMPLETED with summary/details and commit."""
        log.status = "COMPLETED"
        log.summary = summary
        log.details = details
        self._db.commit()

    def mark_failed(self, log: models.FileUploadLog, error_message: str) -> None:
        """Set status to FAILED and commit."""
        log.status = "FAILED"
        log.summary = f"Critical error: {error_message}"
        self._db.commit()
