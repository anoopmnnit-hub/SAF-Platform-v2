# ── BUILD STAGE ──────────────────────────────────────────────────────────────
FROM python:3.14-slim AS builder

WORKDIR /app

# Prevent Python from writing .pyc files and enable unbuffered logging
ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1

# Install build dependencies for libraries like psycopg2 or bcrypt if needed
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    libpq-dev \
    && rm -rf /var/lib/apt/lists/*

# Install dependencies into a virtual environment to keep them isolated
RUN python -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"

COPY requirements.txt .
RUN pip install --no-cache-dir --upgrade pip && \
    pip install --no-cache-dir -r requirements.txt

# ── RUNTIME STAGE ────────────────────────────────────────────────────────────
FROM python:3.14-slim

WORKDIR /app

# Setup non-root user with a home directory
RUN groupadd -r appuser && useradd -m -r -g appuser appuser
ENV HOME=/tmp

# Copy virtual environment from builder stage
COPY --from=builder /opt/venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"

# Install runtime dependencies (libpq for PostgreSql)
RUN apt-get update && apt-get install -y --no-install-recommends \
    libpq5 \
    && rm -rf /var/lib/apt/lists/*

# Copy application code
COPY . .

# Copy and prepare entrypoint script
RUN chmod +x entrypoint.sh && chown appuser:appuser entrypoint.sh
RUN chown -R appuser:appuser /app

USER appuser

EXPOSE 8000

# entrypoint.sh handles migrations and server startup
ENTRYPOINT ["./entrypoint.sh"]
