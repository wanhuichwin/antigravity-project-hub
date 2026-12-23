#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

if [ ! -d "node_modules" ]; then
  echo "Installing frontend/server npm dependencies..."
  npm install
fi

if [ ! -d ".venv" ]; then
  echo "Creating Python virtual environment & installing google-antigravity SDK..."
  python3 -m venv .venv
  .venv/bin/pip install google-antigravity fastapi uvicorn
fi

if [ ! -d "dist" ]; then
  echo "Building frontend..."
  npm run build
fi

echo "Starting Antigravity Projects UI (Standalone SDK + Desktop Sync) on http://127.0.0.1:${PORT:-3847}"
NODE_ENV=production node server/index.mjs
