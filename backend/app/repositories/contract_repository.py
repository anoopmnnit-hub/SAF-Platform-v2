"""
app/repositories/contract_repository.py
-----------------------------------------
Persistence layer for ``Contract`` records.
"""

from __future__ import annotations

import logging
from datetime import date
from typing import Optional

from sqlalchemy.orm import Session

from app.db import models
from app.repositories.base_repository import BaseRepository

logger = logging.getLogger(__name__)


class ContractRepository(BaseRepository[models.Contract]):
    """All database operations for ``Contract``."""

    def __init__(self, db: Session) -> None:
        super().__init__(db)

    # ------------------------------------------------------------------
    # BaseRepository interface
    # ------------------------------------------------------------------

    def get_by_id(self, contract_id: str) -> Optional[models.Contract]:
        """Return a contract by its primary key or ``None``."""
        return (
            self._db.query(models.Contract)
            .filter(models.Contract.ContractID == contract_id)
            .first()
        )

    def list_paginated(
        self,
        page: int,
        size: int,
        supplier: Optional[str] = None,
        volume_unit: Optional[str] = None,
        feedstock: Optional[str] = None,
        production_pathway: Optional[str] = None,
        status: Optional[str] = None,
        valid_until_start: Optional[date] = None,
        valid_until_end: Optional[date] = None,
    ) -> tuple[list[models.Contract], int]:
        """Return a page of contracts with optional filter criteria."""
        today = date.today()
        query = self._db.query(models.Contract)

        if supplier:
            query = query.filter(models.Contract.Supplier.ilike(f"%{supplier}%"))
        if volume_unit:
            query = query.filter(models.Contract.VolumeUnit == volume_unit)
        if feedstock:
            query = query.filter(models.Contract.Feedstock.ilike(f"%{feedstock}%"))
        if production_pathway:
            query = query.filter(
                models.Contract.ProductionPathway.ilike(f"%{production_pathway}%")
            )
        if valid_until_start:
            query = query.filter(models.Contract.EndDate >= valid_until_start)
        if valid_until_end:
            query = query.filter(models.Contract.EndDate <= valid_until_end)
        if status == "Active":
            query = query.filter(models.Contract.EndDate >= today)
        elif status == "Expired":
            query = query.filter(models.Contract.EndDate < today)

        total = query.count()
        contracts = query.offset((page - 1) * size).limit(size).all()
        return contracts, total

    def create(self, entity: models.Contract) -> models.Contract:
        self._db.add(entity)
        self._db.commit()
        self._db.refresh(entity)
        return entity

    def delete(self, entity: models.Contract) -> None:
        self._db.delete(entity)
        self._db.commit()

    # ------------------------------------------------------------------
    # Domain-specific helpers
    # ------------------------------------------------------------------

    def exists(self, contract_id: str) -> bool:
        """Return True if a contract with this ID already exists."""
        return self.get_by_id(contract_id) is not None

    def update(self, contract: models.Contract, data: dict) -> models.Contract:
        """Apply a dict of field updates to an existing contract."""
        data.pop("ContractID", None)  # primary key is immutable
        for key, value in data.items():
            setattr(contract, key, value)
        self._db.commit()
        self._db.refresh(contract)
        return contract
