"""Run once to create all database tables."""
from app.db.base import Base
from app.db.session import engine
from app.db import models  # noqa: F401 – registers all models

Base.metadata.create_all(bind=engine)
print("✓ Database tables created successfully.")
