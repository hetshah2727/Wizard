#!/usr/bin/env bash
# Wizard: pull the latest code from GitHub and restart, on a server set up with setup.sh.
#   bash deploy/oracle/update.sh
set -euo pipefail
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$APP_DIR"

echo "==> Pulling the latest code"
git pull --ff-only

echo "==> Backend packages"
backend/.venv/bin/python -m pip install -r backend/requirements.txt -q

echo "==> Building the frontend"
cd frontend
npm ci --no-audit --no-fund
npm run build

echo "==> Restarting"
sudo systemctl restart wizard-backend wizard-frontend
echo "Done. Logs: journalctl -u wizard-backend -f"
