"""
app/repositories/__init__.py
------------------------------
Marks this directory as a Python package (industry-standard convention).

While Python 3.3+ supports "implicit namespace packages" that work without
this file, __init__.py is kept here because:
  - It signals to IDEs, type-checkers (mypy/Pylint), and build tools that
    this folder is an importable package.
  - It is expected by tooling such as setuptools, pytest, and many linters.
  - It acts as a place to define the package's public API in the future
    (e.g. `from app.repositories import CertificateRepository`).

Contents: SQLAlchemy database persistence layer (one file per domain model).
"""
