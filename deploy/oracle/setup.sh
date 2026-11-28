#!/usr/bin/env bash
# Wizard: one-command install on an Oracle Cloud "Always Free" Ubuntu 22.04 server (any Ubuntu 22.04 works).
#
#   git clone https://github.com/<you>/Wizard.git ~/Wizard
#   cd ~/Wizard
#   bash deploy/oracle/setup.sh [domain] [email]
#
#   domain  optional. Default: a free https address from sslip.io built from this server's IP,
#           e.g. wizard-129-146-10-20.sslip.io (no sign-up, works with Let's Encrypt).
#   email   optional. Let's Encrypt uses it only to warn you before the certificate expires.
#
# It installs Python/Node/nginx, the backend and frontend, keeps both running with systemd (they start
# on boot and restart if they crash), opens ports 80/443, and gets a free HTTPS certificate.
# Safe to run again: every step checks before it changes anything.
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
RUN_USER="$(id -un)"
say() { printf '\n\033[1;35m==> %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m!! %s\033[0m\n' "$*"; }

if [ "$(id -u)" -eq 0 ]; then
  echo "Run this as your normal user (e.g. ubuntu), not root. It uses sudo where needed."
  exit 1
fi
if ! grep -q 'VERSION_ID="22.04"' /etc/os-release 2>/dev/null; then
  warn "This script is made for Ubuntu 22.04 (Python 3.10). Other versions may fail on the speech packages."
fi

PUBLIC_IP="$(curl -fsS --max-time 10 https://api.ipify.org || curl -fsS --max-time 10 https://ifconfig.me || true)"
DOMAIN="${1:-}"
if [ -z "$DOMAIN" ]; then
  [ -n "$PUBLIC_IP" ] || { echo "Couldn't detect this server's public IP. Pass a domain: bash $0 your.domain"; exit 1; }
  DOMAIN="wizard-${PUBLIC_IP//./-}.sslip.io"
fi
EMAIL="${2:-}"
echo "Wizard will be served at: https://$DOMAIN"

# ------------------------------------------------------------------ memory: swap for small servers
say "Checking memory"
MEM_MB=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)
if [ "$MEM_MB" -lt 4000 ] && ! swapon --show | grep -q '/swapfile'; then
  echo "Only ${MEM_MB} MB RAM: adding a 4 GB swap file so the build and speech models fit."
  sudo fallocate -l 4G /swapfile
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile
  sudo swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

# ------------------------------------------------------------------ system packages
say "Installing system packages"
sudo apt-get update -y
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y \
  python3 python3-venv python3-dev build-essential git curl openssl \
  nginx certbot python3-certbot-nginx iptables-persistent

if ! command -v node >/dev/null || ! node -v | grep -qE '^v(20|22)\.'; then
  say "Installing Node.js 20"
  curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi

# ------------------------------------------------------------------ firewall (Oracle images block 80/443)
say "Opening ports 80 and 443"
for port in 80 443; do
  if ! sudo iptables -C INPUT -p tcp -m state --state NEW --dport "$port" -j ACCEPT 2>/dev/null; then
    sudo iptables -I INPUT 1 -p tcp -m state --state NEW --dport "$port" -j ACCEPT
  fi
done
sudo netfilter-persistent save >/dev/null

# ------------------------------------------------------------------ backend
say "Setting up the backend (Python packages: this takes a few minutes)"
cd "$APP_DIR/backend"
[ -x .venv/bin/python ] || python3 -m venv .venv
.venv/bin/python -m pip install --upgrade pip -q
.venv/bin/python -m pip install -r requirements.txt -q

# ------------------------------------------------------------------ .env (secrets stay on the server)
say "Configuring .env"
cd "$APP_DIR"
[ -f .env ] || cp .env.example .env
chmod 600 .env
env_get() { grep -E "^$1=" .env | tail -1 | cut -d= -f2- | sed -E 's/[[:space:]]+#.*$//; s/^"//; s/"$//' || true; }
env_set() {  # replace KEY=... (or append it), value taken literally
  python3 - "$1" "$2" <<'PY'
import re, sys
key, value = sys.argv[1], sys.argv[2]
lines = open(".env", encoding="utf-8").read().split("\n")
for i, line in enumerate(lines):
    if re.match(rf"\s*{re.escape(key)}\s*=", line):
        lines[i] = f"{key}={value}"
        break
else:
    lines.append(f"{key}={value}")
open(".env", "w", encoding="utf-8").write("\n".join(lines))
PY
}
env_set CORS_ORIGINS "https://$DOMAIN"
env_set HOST "127.0.0.1"
env_set PORT "8000"

PASSWORD="$(env_get ACCESS_PASSWORD)"
NEW_PASSWORD=""
if [ -z "$PASSWORD" ]; then
  PASSWORD="$(openssl rand -base64 18 | tr -d '/+=' | cut -c1-20)"
  env_set ACCESS_PASSWORD "$PASSWORD"
  NEW_PASSWORD=1
fi
if [ -z "$(env_get GEMINI_API_KEY)" ]; then
  read -rsp "Gemini API key (finds the element you describe; Enter to skip): " key; echo
  [ -n "$key" ] && env_set GEMINI_API_KEY "$key"
fi
if [ -z "$(env_get GROQ_API_KEY)" ]; then
  read -rsp "Groq API key (fast speech-to-text and voice; Enter to skip): " key; echo
  [ -n "$key" ] && env_set GROQ_API_KEY "$key"
fi

# ------------------------------------------------------------------ frontend
say "Building the frontend"
cd "$APP_DIR/frontend"
# overrides frontend/.env.production: served at the site root, backend on the same address
cat > .env.production.local <<EOF
NEXT_PUBLIC_BASE_PATH=
NEXT_PUBLIC_BACKEND_URL=https://$DOMAIN
EOF
npm ci --no-audit --no-fund
npm run build   # also packs the Wizard pen into public/wizard-pen.zip

# ------------------------------------------------------------------ systemd services
say "Installing the services (start on boot, restart on crash)"
for svc in wizard-backend wizard-frontend; do
  sed -e "s#__APP_DIR__#$APP_DIR#g" -e "s#__USER__#$RUN_USER#g" \
    "$APP_DIR/deploy/oracle/$svc.service" | sudo tee "/etc/systemd/system/$svc.service" >/dev/null
done
sudo systemctl daemon-reload
sudo systemctl enable wizard-backend wizard-frontend >/dev/null
sudo systemctl restart wizard-backend wizard-frontend

# ------------------------------------------------------------------ nginx + https
say "Configuring nginx and HTTPS for $DOMAIN"
sed "s#__DOMAIN__#$DOMAIN#g" "$APP_DIR/deploy/oracle/nginx-wizard.conf" | sudo tee /etc/nginx/sites-available/wizard >/dev/null
sudo ln -sf /etc/nginx/sites-available/wizard /etc/nginx/sites-enabled/wizard
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t
sudo systemctl reload nginx
if [ -n "$EMAIL" ]; then
  sudo certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos --redirect -m "$EMAIL"
else
  sudo certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos --redirect --register-unsafely-without-email
fi

# ------------------------------------------------------------------ wait until it answers
say "Starting Wizard (the first start downloads the speech models)"
for _ in $(seq 1 90); do
  if curl -fsS "http://127.0.0.1:8000/api/health" >/dev/null 2>&1 && curl -fsS -o /dev/null "http://127.0.0.1:3000/login"; then
    break
  fi
  sleep 2
done

cat <<EOF

============================================================
 Wizard is live:   https://$DOMAIN
 Password:         $( [ -n "$NEW_PASSWORD" ] && echo "$PASSWORD   (new: save it now)" || echo "the ACCESS_PASSWORD in $APP_DIR/.env" )

 Wizard pen (extension) on each computer:
   download it from https://$DOMAIN/wizard-pen.zip, then in its popup set
   Wizard address = https://$DOMAIN   and   Access key = the password above.

 Logs:     journalctl -u wizard-backend -f     (or wizard-frontend)
 Update:   bash $APP_DIR/deploy/oracle/update.sh
============================================================
EOF
