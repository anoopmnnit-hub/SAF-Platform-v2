"""
app/services/contract_service.py
----------------------------------
Business logic layer for the Contracts domain.

Responsibilities:
  - Orchestrate background spreadsheet import (pandas parse → DB upsert).
  - Compute derived fields (remaining volume, expiry status).
  - Translate between domain entities and Pydantic schemas.

The service never imports FastAPI, knows nothing about HTTP, and interacts
with the database exclusively through ``ContractRepository`` and
``UploadLogRepository`` — making it straightforward to unit-test in
isolation by passing in mock repositories.
"""

from __future__ import annotations

import logging
from datetime import date
from typing import Optional

import pandas as pd
from sqlalchemy.orm import Session

from app.db import models
from app.db.session import SessionLocal
from app.repositories.contract_repository import ContractRepository
from app.repositories.upload_log_repository import UploadLogRepository
from app.schemas import ContractCreate, ContractRead
from app.utils.file_utils import read_spreadsheet

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# Helper: build ContractRead with computed fields
# ---------------------------------------------------------------------------


def _to_contract_read(
    contract: models.Contract,
    delivered_volume: float = 0.0,
) -> ContractRead:
    """
    Convert a DB model to a ``ContractRead`` schema with computed fields.

    Parameters
    ----------
    contract:
        The ORM model instance.
    delivered_volume:
        Aggregated delivered volume (future: computed from deliveries table).
    """
    today = date.today()
    return ContractRead(
        ContractID=contract.ContractID,
        Supplier=contract.Supplier,
        TotalVolume=contract.TotalVolume,
        VolumeUnit=contract.VolumeUnit,
        Feedstock=contract.Feedstock,
        ProductionPathway=contract.ProductionPathway,
        REDCategory=contract.REDCategory,
        StartDate=contract.StartDate,
        EndDate=contract.EndDate,
        remaining_volume=contract.TotalVolume - delivered_volume,
        is_expired=contract.EndDate < today,
    )


# ---------------------------------------------------------------------------
# Service class
# ---------------------------------------------------------------------------


class ContractService:
    """
    High-level operations for the Contracts domain.

    Parameters
    ----------
    db:
        Active ``Session`` from a FastAPI dependency. Injected so the
        service can be constructed with a fake session in tests.
    """

    def __init__(self, db: Session) -> None:
        self._repo = ContractRepository(db)
        self._log_repo = UploadLogRepository(db)

    # ------------------------------------------------------------------
    # CRUD helpers called by the API controller
    # ------------------------------------------------------------------

    def list_contracts(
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
    ) -> tuple[list[ContractRead], int]:
        """Return a page of contracts with computed fields."""
        contracts, total = self._repo.list_paginated(
            page=page,
            size=size,
            supplier=supplier,
            volume_unit=volume_unit,
            feedstock=feedstock,
            production_pathway=production_pathway,
            status=status,
            valid_until_start=valid_until_start,
            valid_until_end=valid_until_end,
        )
        return [_to_contract_read(c) for c in contracts], total

    def create_contract(self, payload: ContractCreate) -> ContractRead:
        """Persist a new contract and return the schema representation."""
        entity = models.Contract(**payload.model_dump())
        created = self._repo.create(entity)
        return _to_contract_read(created)

    def update_contract(
        self, contract_id: str, payload: ContractCreate
    ) -> Optional[ContractRead]:
        """
        Update mutable fields. Returns ``None`` when not found so the
        controller can map this to a 404.
        """
        contract = self._repo.get_by_id(contract_id)
        if contract is None:
            return None
        updated = self._repo.update(contract, payload.model_dump())
        return _to_contract_read(updated)

    def delete_contract(self, contract_id: str) -> bool:
        """Delete a contract. Returns ``False`` when not found."""
        contract = self._repo.get_by_id(contract_id)
        if contract is None:
            return False
        self._repo.delete(contract)
        return True

    # ------------------------------------------------------------------
    # Background upload processing
    # ------------------------------------------------------------------

    def process_upload(self, log_id: int, file_path: str) -> None:
        """
        Background task: parse a CSV/Excel file and import contracts.

        Designed to run in FastAPI's ``BackgroundTasks``. Opens its own
        DB session because the request-scoped session is closed by the
        time the background task runs.
        """
        db = SessionLocal()
        try:
            repo = ContractRepository(db)
            log_repo = UploadLogRepository(db)

            log = log_repo.get_by_id(log_id)
            if not log:
                return

            log_repo.mark_processing(log)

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
            logger.exception("Contract upload task %d failed: %s", log_id, exc)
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
        df: pd.DataFrame, repo: ContractRepository
    ) -> tuple[list, list, list]:
        """Iterate DataFrame rows and upsert contracts."""
        successful: list = []
        skipped: list = []
        errors: list = []

        for index, row in df.iterrows():
            contract_id = str(row.get("ContractID", "")).strip()
            supplier = str(row.get("Supplier", "")).strip()

            if not contract_id or not supplier:
                errors.append(
                    {
                        "row": index + 2,
                        "id": contract_id,
                        "error": "Missing required fields (ContractID or Supplier)",
                    }
                )
                continue

            if repo.exists(contract_id):
                skipped.append(
                    {
                        "row": index + 2,
                        "id": contract_id,
                        "reason": "Duplicate ContractID",
                    }
                )
                continue

            try:
                start_date = _coerce_date(row.get("StartDate"))
                end_date = _coerce_date(row.get("EndDate"))

                entity = models.Contract(
                    ContractID=contract_id,
                    Supplier=supplier,
                    TotalVolume=float(row.get("TotalVolume", 0)),
                    VolumeUnit=str(row.get("VolumeUnit", "MT")).strip(),
                    Feedstock=str(row.get("Feedstock", "")).strip(),
                    ProductionPathway=str(row.get("ProductionPathway", "")).strip(),
                    REDCategory=str(row.get("REDCategory", "")).strip(),
                    StartDate=start_date,
                    EndDate=end_date,
                )
                repo.create(entity)
                successful.append({"row": index + 2, "id": contract_id})
            except Exception as exc:  # noqa: BLE001
                errors.append({"row": index + 2, "id": contract_id, "error": str(exc)})

        return successful, skipped, errors


def _coerce_date(value: object) -> Optional[str]:
    """Convert a pandas Timestamp or raw value to an ISO date string."""
    if isinstance(value, pd.Timestamp):
        return value.strftime("%Y-%m-%d")
    return value if value else None
