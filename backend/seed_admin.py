"""
seed_admin.py
--------------
One-time script to create an initial admin user in the database.

Usage (from backend/ with venv activated):
    python seed_admin.py

The script is idempotent — it will skip silently if the email already exists.
"""

import getpass
import sys
import os

# Ensure the backend app is importable
sys.path.insert(0, os.path.dirname(__file__))

from dotenv import load_dotenv
load_dotenv()

from app.db.session import SessionLocal, engine
from app.db.base import Base
from app.db.models.user import User
from app.core.security import hash_password

# ── Defaults (can be overridden via env vars) ---------------------------------
DEFAULT_EMAIL = os.getenv("SEED_ADMIN_EMAIL", "admin@traceon.co")
DEFAULT_NAME  = os.getenv("SEED_ADMIN_NAME",  "Platform Admin")
DEFAULT_ORG   = os.getenv("SEED_ADMIN_ORG",   "traceon")


def main():
    print("\n========================================")
    print("  SAF Platform — Seed Admin User")
    print("========================================\n")

    # Create tables if they don't exist
    Base.metadata.create_all(bind=engine)

    db = SessionLocal()
    try:
        # Non-interactive defaults for cloud environment
        email = os.getenv("SEED_ADMIN_EMAIL", DEFAULT_EMAIL)
        name  = os.getenv("SEED_ADMIN_NAME",  DEFAULT_NAME)
        org   = os.getenv("SEED_ADMIN_ORG",   DEFAULT_ORG)

        # Check if user already exists
        existing = db.query(User).filter(User.email == email).first()
        if existing:
            print(f"\n⚠️  User '{email}' already exists — skipping.")
            return

        env_password = os.getenv("SEED_ADMIN_PASSWORD")
        if env_password:
            password = env_password
        else:
            # Prompt for password (hidden input)
            while True:
                password = getpass.getpass("Password (min 8 chars): ")
                if len(password) < 8:
                    print("  ✗ Password too short. Please try again.")
                    continue
                confirm = getpass.getpass("Confirm password:        ")
                if password != confirm:
                    print("  ✗ Passwords do not match. Please try again.")
                    continue
                break

        user = User(
            email=email,
            hashed_password=hash_password(password),
            full_name=name,
            organisation=org,
            role="admin",
            is_active=True,
        )
        db.add(user)
        db.commit()
        db.refresh(user)

        print(f"\n✅ Admin user created successfully!")
        print(f"   Email:        {user.email}")
        print(f"   Name:         {user.full_name}")
        print(f"   Organisation: {user.organisation}")
        print(f"   Role:         {user.role}")
        print(f"   ID:           {user.id}")
        print("\n  Use these credentials to log in at /api/v1/auth/login\n")

    except KeyboardInterrupt:
        print("\n\nAborted.")
    finally:
        db.close()


if __name__ == "__main__":
    main()
