from __future__ import annotations

import logging
from datetime import date
from typing import Optional

from sqlalchemy.orm import Session

from app.db import models
from app.repositories.base_repository import BaseRepository

logger = logging.getLogger(__name__)


class SupplierRepository(BaseRepository[models.Supplier]):
    """All database operations for ``Supplier``."""

    def __init__(self, db: Session) -> None:
        super().__init__(db)

    def get_by_id(self, supplier_id: str) -> Optional[models.Supplier]:
        """Return a supplier by its primary key or ``None``."""
        return (
            self._db.query(models.Supplier)
            .filter(models.Supplier.SupplierID == supplier_id)
            .first()
        )

    def list_paginated(
        self,
        page: int,
        size: int,
        supplier_name: Optional[str] = None,
        unit: Optional[str] = None,
    ) -> tuple[list[models.Supplier], int]:
        """Return a page of suppliers with optional filter criteria."""
        query = self._db.query(models.Supplier)

        if supplier_name:
            query = query.filter(models.Supplier.SupplierName.ilike(f"%{supplier_name}%"))
        if unit:
            query = query.filter(models.Supplier.Unit == unit)

        total = query.count()
        suppliers = query.offset((page - 1) * size).limit(size).all()
        return suppliers, total

    def create(self, entity: models.Supplier) -> models.Supplier:
        self._db.add(entity)
        self._db.commit()
        self._db.refresh(entity)
        return entity

    def delete(self, entity: models.Supplier) -> None:
        self._db.delete(entity)
        self._db.commit()

    def exists(self, supplier_id: str) -> bool:
        """Return True if a supplier with this ID already exists."""
        return self.get_by_id(supplier_id) is not None

    def update(self, supplier: models.Supplier, data: dict) -> models.Supplier:
        """Apply a dict of field updates to an existing supplier."""
        data.pop("SupplierID", None)  # primary key is immutable
        for key, value in data.items():
            setattr(supplier, key, value)
        self._db.commit()
        self._db.refresh(supplier)
        return supplier

    def get_total_planned_volume(self, year: Optional[int] = None) -> float:
        """Sum TotalVolumePlanned from all suppliers."""
        from sqlalchemy import func, extract, or_
        query = self._db.query(func.sum(models.Supplier.TotalVolumePlanned))
        if year:
            # Check if year is within volume start and end dates, or if dates are null
            query = query.filter(
                or_(
                    (extract("year", models.Supplier.VolumeStartDate) <= year) & 
                    (extract("year", models.Supplier.VolumeEndDate) >= year),
                    models.Supplier.VolumeStartDate.is_(None)
                )
            )
        result = query.scalar()
        return float(result) if result else 0.0
