#!/usr/bin/env bash
# One-time setup: sudo deploy/install-autodeploy.sh [interval, default 5min]
set -euo pipefail

[ "$(id -u)" -eq 0 ] || { echo "Run with sudo"; exit 1; }
REPO_DIR="$(cd "$(dirname "$0")/.." && pwd)"
INTERVAL="${1:-5min}"

cat > /etc/systemd/system/folio-autodeploy.service <<UNIT
[Unit]
Description=Pull and rebuild Folio when GitHub main changes
Wants=network-online.target
After=network-online.target docker.service

[Service]
Type=oneshot
StateDirectory=folio-autodeploy
Environment="FOLIO_REPO_DIR=$REPO_DIR"
ExecStart=/usr/bin/env bash "$REPO_DIR/deploy/folio-autodeploy.sh"
UNIT

cat > /etc/systemd/system/folio-autodeploy.timer <<UNIT
[Unit]
Description=Check GitHub for Folio updates every $INTERVAL

[Timer]
OnBootSec=2min
OnUnitActiveSec=$INTERVAL
Persistent=true

[Install]
WantedBy=timers.target
UNIT

systemctl daemon-reload
systemctl enable --now folio-autodeploy.timer
systemctl start folio-autodeploy.service --no-block
echo "Installed. Logs: journalctl -u folio-autodeploy -f"
