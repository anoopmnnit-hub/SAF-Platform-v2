"""
app/repositories/certificate_repository.py
--------------------------------------------
Persistence layer for ``Certificate`` records.
"""

from __future__ import annotations

import logging
from datetime import date
from typing import Optional

from sqlalchemy.orm import Session

from app.db import models
from app.repositories.base_repository import BaseRepository

logger = logging.getLogger(__name__)


class CertificateRepository(BaseRepository[models.Certificate]):
    """All database operations for ``Certificate``."""

    def __init__(self, db: Session) -> None:
        super().__init__(db)

    # ------------------------------------------------------------------
    # BaseRepository interface
    # ------------------------------------------------------------------

    def get_by_id(self, certificate_id: str) -> Optional[models.Certificate]:
        """Return a certificate by its primary key or ``None``."""
        return (
            self._db.query(models.Certificate)
            .filter(models.Certificate.CertificateID == certificate_id)
            .first()
        )

    def list_paginated(
        self,
        page: int,
        size: int,
        feedstock: Optional[str] = None,
        pathway: Optional[str] = None,
        origin: Optional[str] = None,
        issuing_body: Optional[str] = None,
        issue_date_start: Optional[date] = None,
        issue_date_end: Optional[date] = None,
    ) -> tuple[list[models.Certificate], int]:
        """Return a page of certificates with optional filter criteria."""
        query = self._db.query(models.Certificate)

        if feedstock:
            query = query.filter(models.Certificate.Feedstock.ilike(f"%{feedstock}%"))
        if pathway:
            query = query.filter(models.Certificate.Pathway.ilike(f"%{pathway}%"))
        if origin:
            query = query.filter(
                models.Certificate.CountryOfOrigin.ilike(f"%{origin}%")
            )
        if issuing_body:
            query = query.filter(
                models.Certificate.IssuingBody.ilike(f"%{issuing_body}%")
            )
        if issue_date_start:
            query = query.filter(models.Certificate.IssueDate >= issue_date_start)
        if issue_date_end:
            query = query.filter(models.Certificate.IssueDate <= issue_date_end)

        total = query.count()
        certs = query.offset((page - 1) * size).limit(size).all()
        return certs, total

    def create(self, entity: models.Certificate) -> models.Certificate:
        self._db.add(entity)
        self._db.commit()
        self._db.refresh(entity)
        return entity

    def delete(self, entity: models.Certificate) -> None:
        self._db.delete(entity)
        self._db.commit()

    # ------------------------------------------------------------------
    # Domain-specific helpers
    # ------------------------------------------------------------------

    def exists(self, certificate_id: str) -> bool:
        """Return True if a certificate with this ID already exists."""
        return self.get_by_id(certificate_id) is not None

    def update(self, cert: models.Certificate, data: dict) -> models.Certificate:
        """Apply a dict of field updates to an existing certificate."""
        data.pop("CertificateID", None)  # primary key is immutable
        for key, value in data.items():
            setattr(cert, key, value)
        self._db.commit()
        self._db.refresh(cert)
        return cert

    def get_by_file_path(self, file_path: str) -> list[models.Certificate]:
        """Find certificates whose FileLink matches the given path."""
        return (
            self._db.query(models.Certificate)
            .filter(models.Certificate.FileLink == file_path)
            .all()
        )
