#!/usr/bin/env bash
# SAF Platform – One-Click Public Deployment Script
# Usage: ./publish.sh

set -e

CYAN='\033[0;36m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; RED='\033[0;31m'; NC='\033[0m'

echo -e "${CYAN}🚀 Starting One-Click Publish...${NC}"

# 1. Build Frontend
echo -e "${YELLOW}📦 Building production assets...${NC}"
cd frontend
npm run build

# 2. Kill legacy processes on port 5173
echo -e "${YELLOW}🧹 Clearing port 5173...${NC}"
lsof -i :5173 -t | xargs kill -9 2>/dev/null || true
pkill -f "lt --port 5173" 2>/dev/null || true

# 3. Serve Production Build
echo -e "${YELLOW}🌐 Serving production build on port 5173...${NC}"
nohup npx -y vite preview --host 0.0.0.0 --port 5173 > ../frontend_preview.log 2>&1 &
echo -e "${GREEN}✓ Production server started.${NC}"

# 4. Start Tunnel
echo -e "${YELLOW}🔗 Establishing stable public tunnel...${NC}"
echo -e "${CYAN}URL: https://saf-compliance-pos.loca.lt${NC}"

# Start tunnel in a loop to ensure stability
nohup bash -c 'while true; do npx -y localtunnel --port 5173 --subdomain saf-compliance-pos; sleep 5; done' > ../tunnel.log 2>&1 &

echo ""
echo -e "${GREEN}========================================${NC}"
echo -e "${GREEN}  🎉 PLATFORM PUBLISHED SUCCESSFULLY!${NC}"
echo -e "${GREEN}========================================${NC}"
echo -e "  Public Link: ${CYAN}https://saf-compliance-pos.loca.lt${NC}"
echo -e "  Verification IP: ${YELLOW}92.70.130.53${NC}"
echo -e "${GREEN}========================================${NC}"
echo ""
