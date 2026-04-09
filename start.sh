#!/usr/bin/env bash
# SAF Platform – macOS Local Startup Script
# Run from the project root: ./start.sh

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND="$ROOT/backend"
FRONTEND="$ROOT/frontend"

# ── Colours ──────────────────────────────────────────────────────────────────
CYAN='\033[0;36m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; RED='\033[0;31m'; NC='\033[0m'

echo ""
echo -e "${CYAN}========================================${NC}"
echo -e "${CYAN}  SAF Platform – Starting Services...  ${NC}"
echo -e "${CYAN}========================================${NC}"
echo ""

# ── PostgreSQL ────────────────────────────────────────────────────────────────
echo -e "${YELLOW}[ DB ] Checking PostgreSQL...${NC}"

# Install PostgreSQL via Homebrew if not present
if ! command -v psql &>/dev/null; then
    echo -e "${YELLOW}[ DB ] PostgreSQL not found. Installing via Homebrew...${NC}"
    brew install postgresql@18
    echo 'export PATH="/opt/homebrew/opt/postgresql@18/bin:$PATH"' >> ~/.zshrc
    export PATH="/opt/homebrew/opt/postgresql@18/bin:$PATH"
fi

# Start PostgreSQL service if it isn't running
if ! pg_isready -q 2>/dev/null; then
    echo -e "${YELLOW}[ DB ] Starting PostgreSQL service...${NC}"
    brew services start postgresql@18 2>/dev/null || brew services start postgresql 2>/dev/null || true
    # Give it a few seconds to come up
    sleep 3
    if ! pg_isready -q 2>/dev/null; then
        echo -e "${RED}[ DB ] ERROR: PostgreSQL failed to start. Check 'brew services list'.${NC}"
        exit 1
    fi
fi
echo -e "${GREEN}[ DB ] PostgreSQL is running.${NC}"

# Create DB user & database if they don't already exist
echo -e "${YELLOW}[ DB ] Checking database access...${NC}"

# Try to connect with saf_user first to see if it's already set up
if PGPASSWORD=saf_password psql -h localhost -U saf_user -d saf_platform -c "SELECT 1" &>/dev/null; then
    echo -e "${GREEN}[ DB ] Database already accessible with saf_user.${NC}"
else
    echo -e "${YELLOW}[ DB ] saf_user/saf_platform not accessible. Attempting creation via superuser...${NC}"
    # Create DB user & database if they don't already exist (requires superuser/whoami access)
    # This might prompt for password if pg_hba.conf requires it
    psql -U "$(whoami)" postgres -tc "SELECT 1 FROM pg_roles WHERE rolname='saf_user'" | grep -q 1 \
        || psql -U "$(whoami)" postgres -c "CREATE USER saf_user WITH PASSWORD 'saf_password';"
    
    psql -U "$(whoami)" postgres -tc "SELECT 1 FROM pg_database WHERE datname='saf_platform'" | grep -q 1 \
        || psql -U "$(whoami)" postgres -c "CREATE DATABASE saf_platform OWNER saf_user;"
    
    echo -e "${GREEN}[ DB ] Database creation attempt finished.${NC}"
fi

echo -e "${GREEN}[ DB ] Database ready.${NC}"
echo ""

# ── Node.js health-check ──────────────────────────────────────────────────────
# Installing postgresql@18 upgrades icu4c, which can break older Node builds
# compiled against the previous icu4c version (dyld error at startup).
echo -e "${YELLOW}[ NODE ] Checking Node.js health...${NC}"
if ! node --version &>/dev/null; then
    echo -e "${YELLOW}[ NODE ] Node.js appears broken (possible icu4c version mismatch after PostgreSQL install).${NC}"
    echo -e "${YELLOW}[ NODE ] Reinstalling Node.js via Homebrew to fix it...${NC}"
    brew reinstall node
    echo -e "${GREEN}[ NODE ] Node.js reinstalled. New version: $(node --version)${NC}"
else
    echo -e "${GREEN}[ NODE ] Node.js OK — $(node --version)${NC}"
fi
echo ""

# ── Backend ───────────────────────────────────────────────────────────────────
echo -e "${YELLOW}[ BACKEND ] Setting up Python environment...${NC}"
cd "$BACKEND"

# Create virtual environment if missing
if [ ! -d "venv" ]; then
    echo -e "${YELLOW}[ BACKEND ] Creating virtual environment...${NC}"
    python3 -m venv venv
fi

# Activate venv
source venv/bin/activate

echo -e "${YELLOW}[ BACKEND ] Installing Python dependencies...${NC}"
pip install -r requirements.txt --quiet

echo -e "${YELLOW}[ BACKEND ] Creating database tables...${NC}"
python create_tables.py

echo ""
echo -e "${GREEN}[ BACKEND ] Starting FastAPI on http://localhost:8000 ...${NC}"
echo -e "${GREEN}[ BACKEND ] API Docs available at http://localhost:8000/docs${NC}"
echo ""

# Export DATABASE_URL so uvicorn inherits it
export DATABASE_URL="${DATABASE_URL:-postgresql+psycopg2://saf_user:saf_password@localhost:5432/saf_platform}"

# Launch backend in background (log to backend.log)
nohup uvicorn app.main:app --reload --host 0.0.0.0 --port 8000 \
    > "$ROOT/backend.log" 2>&1 &
BACKEND_PID=$!
echo "$BACKEND_PID" > "$ROOT/.backend.pid"
echo -e "${GREEN}[ BACKEND ] Started (PID $BACKEND_PID). Logs → backend.log${NC}"

# ── Frontend ──────────────────────────────────────────────────────────────────
cd "$FRONTEND"
echo ""
echo -e "${YELLOW}[ FRONTEND ] Setting up...${NC}"

if [ ! -d "node_modules" ]; then
    echo -e "${YELLOW}[ FRONTEND ] Installing npm dependencies...${NC}"
    npm install
fi

echo -e "${GREEN}[ FRONTEND ] Starting React/Vite on http://localhost:5173 ...${NC}"
echo ""

# Launch frontend in background (log to frontend.log)
nohup npx vite --host 0.0.0.0 --port 5173 > "$ROOT/frontend.log" 2>&1 &
FRONTEND_PID=$!
echo "$FRONTEND_PID" > "$ROOT/.frontend.pid"
echo -e "${GREEN}[ FRONTEND ] Started (PID $FRONTEND_PID). Logs → frontend.log${NC}"

# ── Summary ───────────────────────────────────────────────────────────────────
echo ""
echo -e "${CYAN}========================================${NC}"
echo -e "${GREEN}  ✓ All services are starting up!${NC}"
echo -e "${CYAN}========================================${NC}"
echo ""
echo -e "  ${GREEN}• Backend  →  http://localhost:8000${NC}"
echo -e "  ${GREEN}• Frontend →  http://localhost:5173${NC}"
echo -e "  ${CYAN}• API Docs →  http://localhost:8000/docs${NC}"
echo ""
echo -e "  Logs: backend.log | frontend.log"
echo -e "  To stop: ${YELLOW}./stop.sh${NC}"
echo ""
echo -e "  Note: Give services ~5 seconds to fully initialise."
echo ""
