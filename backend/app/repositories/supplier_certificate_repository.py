from __future__ import annotations

import logging
from typing import Optional, List

from sqlalchemy.orm import Session
from sqlalchemy import desc

from app.db import models
from app.repositories.base_repository import BaseRepository

logger = logging.getLogger(__name__)


class SupplierCertificateRepository(BaseRepository[models.SupplierCertificate]):
    """All database operations for ``SupplierCertificate``."""

    def __init__(self, db: Session) -> None:
        super().__init__(db)

    def get_by_id(self, cert_id: int) -> Optional[models.SupplierCertificate]:
        return (
            self._db.query(models.SupplierCertificate)
            .filter(models.SupplierCertificate.id == cert_id)
            .first()
        )

    def list_by_supplier(self, supplier_id: str) -> List[models.SupplierCertificate]:
        return (
            self._db.query(models.SupplierCertificate)
            .filter(models.SupplierCertificate.supplier_id == supplier_id)
            .order_by(desc(models.SupplierCertificate.valid_until))
            .all()
        )

    def get_latest_by_supplier(self, supplier_id: str) -> Optional[models.SupplierCertificate]:
        return (
            self._db.query(models.SupplierCertificate)
            .filter(models.SupplierCertificate.supplier_id == supplier_id)
            .order_by(desc(models.SupplierCertificate.valid_until))
            .first()
        )

    def create(self, entity: models.SupplierCertificate) -> models.SupplierCertificate:
        self._db.add(entity)
        self._db.commit()
        self._db.refresh(entity)
        return entity

    def update(self, cert: models.SupplierCertificate, data: dict) -> models.SupplierCertificate:
        for key, value in data.items():
            setattr(cert, key, value)
        self._db.commit()
        self._db.refresh(cert)
        return cert

    def list_paginated(self, page: int, size: int) -> tuple[List[models.SupplierCertificate], int]:
        query = self._db.query(models.SupplierCertificate)
        total = query.count()
        items = query.order_by(desc(models.SupplierCertificate.id)).offset((page - 1) * size).limit(size).all()
        return items, total

    def delete(self, cert: models.SupplierCertificate) -> None:
        self._db.delete(cert)
        self._db.commit()
