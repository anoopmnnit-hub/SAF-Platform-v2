#!/usr/bin/env bash
# share.sh - Share the SAF Platform via Cloudflare Tunnel (Stable)

set -e

# Support Homebrew and local paths on macOS
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
FRONTEND_PORT=5173
BACKEND_PORT=8000

echo "🚀 Sharing SAF Platform via Cloudflare..."

# 2. Check if services are running
if ! lsof -i :$FRONTEND_PORT -t >/dev/null; then
  echo "⚠️ Frontend is not running on $FRONTEND_PORT. Starting dev server..."
  nohup npm run dev --prefix frontend -- --host 0.0.0.0 --port $FRONTEND_PORT > frontend_share.log 2>&1 &
  sleep 5
fi

if ! lsof -i :$BACKEND_PORT -t >/dev/null; then
  echo "⚠️ Backend is not running on $BACKEND_PORT. Starting backend..."
  nohup ./start.sh > backend_share.log 2>&1 &
  sleep 5
fi

# 3. Start Cloudflare Tunnels
echo "🔗 Creating public URLs..."

# Kill previous cloudflared if any
pkill -f cloudflared || true

# Start tunnel for Frontend
# We use quick tunnels (no account needed)
mkfifo /tmp/cf_tunnel_pipe 2>/dev/null || true
nohup npx cloudflared tunnel --url http://localhost:$FRONTEND_PORT > cf_frontend.log 2>&1 &
nohup npx cloudflared tunnel --url http://localhost:$BACKEND_PORT > cf_backend.log 2>&1 &

echo "⏳ Waiting for URLs..."
sleep 10

FRONTEND_URL=$(grep -o 'https://[-a-z0-9.]*\.trycloudflare\.com' cf_frontend.log | head -n 1)
BACKEND_URL=$(grep -o 'https://[-a-z0-9.]*\.trycloudflare\.com' cf_backend.log | head -n 1)

if [ -z "$FRONTEND_URL" ]; then
  echo "❌ Failed to generate Frontend URL. Check cf_frontend.log"
  exit 1
fi

echo "=========================================="
echo "  🎉 PLATFORM SHARED SUCCESSFULLY!"
echo "=========================================="
echo "  Frontend: $FRONTEND_URL"
echo "  Backend:  $BACKEND_URL"
echo "=========================================="
echo "  Note: Update your .env.local on the "
echo "  hosting machine if the frontend needs "
echo "  to talk to the remote backend URL."
echo "=========================================="
