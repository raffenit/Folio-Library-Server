#!/usr/bin/env bash
# One-time setup: sudo deploy/install-db-backup.sh
set -euo pipefail

[ "$(id -u)" -eq 0 ] || { echo "Run with sudo"; exit 1; }
REPO_DIR="$(cd "$(dirname "$0")/.." && pwd)"

cat > /etc/systemd/system/folio-db-backup.service <<UNIT
[Unit]
Description=Snapshot Kavita sqlite DB
After=docker.service

[Service]
Type=oneshot
Environment="FOLIO_REPO_DIR=$REPO_DIR"
ExecStart=/usr/bin/env bash "$REPO_DIR/deploy/backup-kavita-db.sh"
UNIT

cat > /etc/systemd/system/folio-db-backup.timer <<UNIT
[Unit]
Description=Snapshot Kavita DB 4x/day (keeps 14 snapshots)

[Timer]
OnCalendar=*-*-* 00,06,12,18:20:00
Persistent=true

[Install]
WantedBy=timers.target
UNIT

systemctl daemon-reload
systemctl enable --now folio-db-backup.timer
"$REPO_DIR/deploy/backup-kavita-db.sh"
echo "Installed. Next runs: systemctl list-timers folio-db-backup.timer"
