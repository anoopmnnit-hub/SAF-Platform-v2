from __future__ import annotations

import logging
from typing import Optional, List

from sqlalchemy.orm import Session

from app.db import models
from app.repositories.base_repository import BaseRepository

logger = logging.getLogger(__name__)


class SupplierVolumeRepository(BaseRepository[models.SupplierVolume]):
    """All database operations for ``SupplierVolume``."""

    def __init__(self, db: Session) -> None:
        super().__init__(db)

    def get_by_id(self, vol_id: int) -> Optional[models.SupplierVolume]:
        return (
            self._db.query(models.SupplierVolume)
            .filter(models.SupplierVolume.id == vol_id)
            .first()
        )

    def list_by_supplier(self, supplier_id: str) -> List[models.SupplierVolume]:
        return (
            self._db.query(models.SupplierVolume)
            .filter(models.SupplierVolume.supplier_id == supplier_id)
            .order_by(models.SupplierVolume.year)
            .all()
        )

    def get_by_supplier_and_year(self, supplier_id: str, year: int) -> Optional[models.SupplierVolume]:
        return (
            self._db.query(models.SupplierVolume)
            .filter(
                models.SupplierVolume.supplier_id == supplier_id,
                models.SupplierVolume.year == year
            )
            .first()
        )

    def create(self, entity: models.SupplierVolume) -> models.SupplierVolume:
        self._db.add(entity)
        self._db.commit()
        self._db.refresh(entity)
        return entity

    def update(self, volume: models.SupplierVolume, data: dict) -> models.SupplierVolume:
        for key, value in data.items():
            setattr(volume, key, value)
        self._db.commit()
        self._db.refresh(volume)
        return volume

    def list_paginated(self, page: int, size: int) -> tuple[List[models.SupplierVolume], int]:
        query = self._db.query(models.SupplierVolume)
        total = query.count()
        items = query.order_by(models.SupplierVolume.id).offset((page - 1) * size).limit(size).all()
        return items, total

    def delete(self, volume: models.SupplierVolume) -> None:
        self._db.delete(volume)
        self._db.commit()
