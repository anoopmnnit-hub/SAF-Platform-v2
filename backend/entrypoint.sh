#!/bin/bash

# Exit immediately if a command exits with a non-zero status.
set -e

echo "── SAF Platform Backend Startup ──"

# 1. Run migrations
# In production, we run alembic upgrade head to ensure the DB schema is up to date.
# Stamping might be needed if the DB was already created manually, but typically
# upgrade head is sufficient for professional workflows.
echo "Running database migrations..."
alembic upgrade head

# 2. Seed Admin User
echo "Seeding initial data..."
python seed_admin.py || echo "Seeding skipped or already exists."

# 3. Start the application
echo "Starting Application Server..."
exec gunicorn app.main:app \
    --workers 4 \
    --worker-class uvicorn.workers.UvicornWorker \
    --bind 0.0.0.0:8000 \
    --access-logfile - \
    --error-logfile - \
    --worker-tmp-dir /dev/shm
