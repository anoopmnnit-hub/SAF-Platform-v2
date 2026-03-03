"""
app/utils/date_utils.py
-----------------------
Date parsing helpers used across the application.

Single Responsibility: safely convert arbitrary date strings into
``datetime.date`` objects consumed by SQLAlchemy models.
"""

from __future__ import annotations

import logging
from datetime import date, datetime

logger = logging.getLogger(__name__)


def parse_date(date_str: str, fallback: date | None = None) -> date:
    """
    Convert an arbitrary date string to a ``datetime.date``.

    Tries python-dateutil first (flexible format detection), then falls
    back to ``fallback`` (defaults to today if not supplied).

    Parameters
    ----------
    date_str:
        Human-readable date string, e.g. ``"24/02/2026"`` or ``"2026-02-24"``.
    fallback:
        Returned when parsing fails. Defaults to ``datetime.today().date()``.

    Returns
    -------
    datetime.date
    """
    if fallback is None:
        fallback = datetime.today().date()

    if not date_str or not str(date_str).strip():
        return fallback

    try:
        from dateutil import parser as du_parser  # lazy import — optional dep

        return du_parser.parse(str(date_str)).date()
    except Exception as exc:  # noqa: BLE001
        logger.warning(
            "Could not parse date string '%s': %s — using fallback %s.",
            date_str,
            exc,
            fallback,
        )
        return fallback
