"""
app/repositories/base_repository.py
-------------------------------------
Abstract base class for all repository implementations.

Following the Dependency Inversion Principle (SOLID-D), services depend on
this abstraction rather than concrete SQLAlchemy details. This also makes
each repository trivially mockable in unit tests.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Generic, Optional, TypeVar

from sqlalchemy.orm import Session

M = TypeVar("M")  # SQLAlchemy model type


class BaseRepository(ABC, Generic[M]):
    """
    Generic persistence interface.

    Subclasses implement the abstract methods to interact with a specific
    SQLAlchemy model using the supplied ``Session``.

    Parameters
    ----------
    db:
        An active SQLAlchemy ``Session``. Lifetime is managed by the caller
        (typically a FastAPI dependency or a background-task context manager).
    """

    def __init__(self, db: Session) -> None:
        self._db = db

    @abstractmethod
    def get_by_id(self, entity_id: object) -> Optional[M]:
        """Return a single entity or ``None`` if not found."""

    @abstractmethod
    def list_paginated(self, page: int, size: int) -> tuple[list[M], int]:
        """Return a page of entities and the total count."""

    @abstractmethod
    def create(self, entity: M) -> M:
        """Persist a new entity and return it with DB-assigned fields."""

    @abstractmethod
    def delete(self, entity: M) -> None:
        """Remove an entity from the database."""

    # ------------------------------------------------------------------
    # Concrete helpers shared by all repos
    # ------------------------------------------------------------------

    def save(self) -> None:
        """Commit the current transaction."""
        self._db.commit()

    def refresh(self, entity: M) -> M:
        """Reload entity state from the DB after a commit."""
        self._db.refresh(entity)
        return entity
