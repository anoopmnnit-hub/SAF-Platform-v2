"""
app/repositories/delivery_repository.py
-----------------------------------------
Persistence layer for ``Delivery`` records.
"""

from __future__ import annotations

import logging
from datetime import date
from typing import Optional

from sqlalchemy.orm import Session

from app.db import models
from app.repositories.base_repository import BaseRepository

logger = logging.getLogger(__name__)


class DeliveryRepository(BaseRepository[models.Delivery]):
    """All database operations for ``Delivery``."""

    def __init__(self, db: Session) -> None:
        super().__init__(db)

    # ------------------------------------------------------------------
    # BaseRepository interface
    # ------------------------------------------------------------------

    def get_by_id(self, delivery_id: str) -> Optional[models.Delivery]:
        """Return a delivery by its primary key or ``None``."""
        return (
            self._db.query(models.Delivery)
            .filter(models.Delivery.DeliveryID == delivery_id)
            .first()
        )

    def list_paginated(
        self,
        page: int,
        size: int,
        supplier: Optional[str] = None,
        unit: Optional[str] = None,
        location: Optional[str] = None,
        date_start: Optional[date] = None,
        date_end: Optional[date] = None,
    ) -> tuple[list[models.Delivery], int]:
        """Return a page of deliveries with optional filter criteria."""
        query = self._db.query(models.Delivery)

        if supplier:
            query = query.filter(models.Delivery.Supplier.ilike(f"%{supplier}%"))
        if unit:
            query = query.filter(models.Delivery.Unit == unit)
        if location:
            query = query.filter(models.Delivery.Location.ilike(f"%{location}%"))
        if date_start:
            query = query.filter(models.Delivery.DeliveryDate >= date_start)
        if date_end:
            query = query.filter(models.Delivery.DeliveryDate <= date_end)

        total = query.count()
        deliveries = query.offset((page - 1) * size).limit(size).all()
        return deliveries, total

    def create(self, entity: models.Delivery) -> models.Delivery:
        self._db.add(entity)
        self._db.commit()
        self._db.refresh(entity)
        return entity

    def delete(self, entity: models.Delivery) -> None:
        self._db.delete(entity)
        self._db.commit()

    # ------------------------------------------------------------------
    # Domain-specific helpers
    # ------------------------------------------------------------------

    def exists(self, delivery_id: str) -> bool:
        """Return True if a delivery with this ID already exists."""
        return self.get_by_id(delivery_id) is not None

    def update(self, delivery: models.Delivery, data: dict) -> models.Delivery:
        """Apply a dict of field updates to an existing delivery."""
        data.pop("DeliveryID", None)  # primary key is immutable
        for key, value in data.items():
            setattr(delivery, key, value)
        self._db.commit()
        self._db.refresh(delivery)
        return delivery
