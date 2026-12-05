#!/usr/bin/env bash
# Consistent online snapshot of the Kavita sqlite DB.
# Safe to run while Kavita is up (sqlite backup API handles WAL).
# Retention: keeps the newest $KEEP snapshots in kavita_data/backups/db/.
set -euo pipefail

REPO_DIR="$(cd "$(dirname "$0")/.." && pwd)"
DB="$REPO_DIR/kavita_data/kavita.db"
OUT_DIR="$REPO_DIR/kavita_data/backups/db"
KEEP="${KEEP:-14}"

[ -f "$DB" ] || { echo "backup-kavita-db: $DB not found"; exit 1; }
mkdir -p "$OUT_DIR"

OUT="$OUT_DIR/kavita_db_$(date -u +%Y-%m-%dT%H_%M_%SZ).db"
python3 - "$DB" "$OUT" <<'PY'
import sqlite3, sys
src_path, dst_path = sys.argv[1], sys.argv[2]
src = sqlite3.connect(f"file:{src_path}?mode=ro", uri=True)
dst = sqlite3.connect(dst_path)
src.backup(dst)
dst.close(); src.close()
PY

# Retain newest $KEEP snapshots
ls -1t "$OUT_DIR"/kavita_db_*.db 2>/dev/null | tail -n +$((KEEP + 1)) | xargs -r rm -f

echo "backup-kavita-db: wrote $OUT"
