"""
app/utils/file_utils.py
-----------------------
Shared file-system helpers.

Centralises the common patterns of:
  - Creating time-stamped upload directories.
  - Saving an uploaded FastAPI ``UploadFile`` to disk.
  - Reading a spreadsheet (CSV or Excel) into a pandas DataFrame.

DRY: eliminates the near-identical copy of these operations that previously
existed in contracts.py, deliveries.py, and certificates.py.
"""

from __future__ import annotations

import os
import shutil
from datetime import date, datetime
from pathlib import Path

import pandas as pd
from fastapi import UploadFile


def build_upload_path(base_dir: str, filename: str) -> str:
    """
    Return a time-stamped, filesystem-safe absolute path for an upload.

    Structure: ``<base_dir>/<YYYY-MM-DD>/<HH-MM-SS>_<filename>``

    Parameters
    ----------
    base_dir:
        Root directory for the specific resource type (e.g. ``uploads/contracts``).
    filename:
        Original filename from the uploaded request.

    Returns
    -------
    str
        Absolute path where the file should be saved.
    """
    today_str = date.today().strftime("%Y-%m-%d")
    now_str = datetime.now().strftime("%H-%M-%S")
    safe_name = filename.replace(" ", "_").replace("/", "").replace("..", "")
    directory = os.path.join(base_dir, today_str)
    os.makedirs(directory, exist_ok=True)
    return os.path.abspath(os.path.join(directory, f"{now_str}_{safe_name}"))


def save_upload_file(upload_file: UploadFile, destination: str) -> None:
    """
    Persist an in-memory ``UploadFile`` to *destination* on disk.

    Parameters
    ----------
    upload_file:
        The FastAPI UploadFile object from the HTTP request.
    destination:
        Absolute path where the file should be written.

    Raises
    ------
    OSError
        If the file cannot be written (e.g. permissions, disk full).
    """
    with open(destination, "wb") as buffer:
        shutil.copyfileobj(upload_file.file, buffer)


def read_spreadsheet(file_path: str, max_rows: int | None = None) -> pd.DataFrame:
    """
    Load a CSV or Excel file into a pandas DataFrame.

    Parameters
    ----------
    file_path:
        Absolute path to the spreadsheet on disk.
    max_rows:
        If provided, read only the first *max_rows* rows (useful for preview).

    Returns
    -------
    pd.DataFrame
        DataFrame with ``NaN`` values replaced by ``None`` for JSON safety.

    Raises
    ------
    ValueError
        If the file extension is not recognised.
    """
    path = Path(file_path)
    kwargs: dict = {} if max_rows is None else {"nrows": max_rows}

    if path.suffix.lower() == ".csv":
        df = pd.read_csv(file_path, **kwargs)
    elif path.suffix.lower() in {".xls", ".xlsx"}:
        df = pd.read_excel(file_path, **kwargs)
    else:
        raise ValueError(f"Unsupported spreadsheet extension: '{path.suffix}'")

    # Replace NaN with None so downstream code can use idiomatic ``if value``
    df = df.where(pd.notna(df), None)
    df = df.replace({float("nan"): None})
    return df


def remove_file_and_empty_dir(file_path: str) -> bool:
    """
    Delete a file from disk and remove its parent directory if now empty.

    Parameters
    ----------
    file_path:
        Absolute path to the file to remove.

    Returns
    -------
    bool
        ``True`` if the file was deleted, ``False`` if it did not exist.
    """
    if not os.path.exists(file_path):
        return False

    os.remove(file_path)
    parent = os.path.dirname(file_path)
    if os.path.isdir(parent) and not os.listdir(parent):
        os.rmdir(parent)
    return True
