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
from app.utils.geo_utils import address_to_iata, iata_display, normalize_country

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

    def get_total_volume_for_year(self, year: int) -> float:
        """Calculate total volume in Metric Tons (mt) for a specific year."""
        from sqlalchemy import func, extract
        result = (
            self._db.query(func.sum(models.Certificate.CertifiedVolume))
            .filter(extract("year", models.Certificate.IssueDate) == year)
            .scalar()
        )
        return float(result) if result else 0.0

    def get_volume_distribution_by_airport(self, year: int) -> list[dict]:
        """Aggregate total volume by airport using IATA codes."""
        from sqlalchemy import func, extract
        results = (
            self._db.query(
                models.Certificate.ReceivingPointAddress.label("address"),
                func.sum(models.Certificate.CertifiedVolume).label("value")
            )
            .filter(extract("year", models.Certificate.IssueDate) == year)
            .group_by(models.Certificate.ReceivingPointAddress)
            .all()
        )
        # Aggregate using IATA codes so multiple address strings for the same
        # airport are merged into one bucket.
        buckets: dict[str, dict] = {}
        for r in results:
            code, name = address_to_iata(r.address)
            label = iata_display(code, name)  # e.g. "LHR - London Heathrow Airport"
            vol = float(r.value or 0)
            if label in buckets:
                buckets[label]["value"] += vol
            else:
                buckets[label] = {"name": label, "code": code, "airport_name": name, "value": vol}
        return list(buckets.values())

    def get_volume_distribution_by_country(self, year: int) -> list[dict]:
        """Aggregate total volume in Metric Tons (mt) by country extracted from ReceivingPointAddress."""
        from sqlalchemy import func, extract
        
        # We fetch (address, volume) and aggregate in Python to handle string parsing reliably
        results = (
            self._db.query(
                models.Certificate.ReceivingPointAddress,
                func.sum(models.Certificate.CertifiedVolume)
            )
            .filter(extract("year", models.Certificate.IssueDate) == year)
            .group_by(models.Certificate.ReceivingPointAddress)
            .all()
        )
        
        distribution: dict[str, float] = {}
        for addr, vol in results:
            if addr and "," in addr:
                country = addr.split(",")[-1].strip()
            elif addr and "\n" in addr:
                country = addr.strip().split("\n")[-1].strip()
            else:
                country = addr.strip() if addr else "Unknown"

            country = normalize_country(country) or "Unknown"
            distribution[country] = distribution.get(country, 0) + float(vol or 0)

        return [{"name": k, "value": v} for k, v in distribution.items()]

    def get_avg_ghg_intensity_for_year(self, year: int) -> float:
        """Calculate average GHGIntensity for a specific year."""
        from sqlalchemy import func, extract
        result = (
            self._db.query(func.avg(models.Certificate.GHGIntensity))
            .filter(extract("year", models.Certificate.IssueDate) == year)
            .scalar()
        )
        return float(result) if result else 0.0

    def get_ghg_intensity_by_month(self, year: int) -> list[dict]:
        """Calculate average GHG intensity per month for a specific year."""
        from sqlalchemy import func, extract
        MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
                       "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
        results = (
            self._db.query(
                extract("month", models.Certificate.IssueDate).label("month"),
                func.avg(models.Certificate.GHGIntensity).label("avg_ghg"),
            )
            .filter(extract("year", models.Certificate.IssueDate) == year)
            .group_by(extract("month", models.Certificate.IssueDate))
            .order_by(extract("month", models.Certificate.IssueDate))
            .all()
        )
        return [
            {"month": MONTH_NAMES[int(r.month) - 1], "avg_ghg": round(float(r.avg_ghg or 0), 2)}
            for r in results
        ]
