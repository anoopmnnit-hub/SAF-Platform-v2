#!/usr/bin/env bash
# SAF Platform – macOS Stop Script
# Kills the backend (uvicorn, port 8000) and frontend (Vite, port 5173)
# Run from the project root: ./stop.sh

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

CYAN='\033[0;36m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; NC='\033[0m'

echo ""
echo -e "${CYAN}Stopping SAF Platform...${NC}"
echo ""

killed=0

# ── Kill by saved PID files (most reliable) ───────────────────────────────────
for pidfile in "$ROOT/.backend.pid" "$ROOT/.frontend.pid"; do
    if [ -f "$pidfile" ]; then
        pid=$(cat "$pidfile")
        if kill -0 "$pid" 2>/dev/null; then
            echo -e "${YELLOW}  Killing process PID $pid (from $(basename "$pidfile"))${NC}"
            kill -9 "$pid" 2>/dev/null && killed=$((killed + 1))
        fi
        rm -f "$pidfile"
    fi
done

# ── Kill by port (safety net) ─────────────────────────────────────────────────
for port in 8000 5173; do
    pids=$(lsof -ti tcp:"$port" 2>/dev/null || true)
    if [ -n "$pids" ]; then
        for pid in $pids; do
            echo -e "${YELLOW}  Killing process on port $port (PID $pid)${NC}"
            kill -9 "$pid" 2>/dev/null && killed=$((killed + 1)) || true
        done
    fi
done

# ── Result ────────────────────────────────────────────────────────────────────
echo ""
if [ "$killed" -eq 0 ]; then
    echo -e "${GREEN}  Nothing was running on ports 8000 / 5173.${NC}"
else
    echo -e "${GREEN}  Stopped $killed process(es). Ports 8000 and 5173 are now free.${NC}"
fi
echo ""
