---
description: Folio stack — Kavita DB backup specifics before destructive operations
alwaysApply: false
---

# Folio stack: backup before destructive DB operations

Project-specific detail for the workspace-global `db-backup-before-destructive` rule.

## Kavita DB (Frankenstein server)

- **DB path**: `/mnt/media/Servers/docker-files/Folio-Library-Server/kavita_data/kavita.db` (+ `-wal`/`-shm`). Use the sqlite online backup API (`sqlite3.Connection.backup` in python3) — never `cp` the live `.db` alone; the WAL holds recent commits.
- **Scheduled snapshots**: `folio-db-backup.timer` runs `deploy/backup-kavita-db.sh` 4x/day, keeping 14 snapshots in `kavita_data/backups/db/`. Manual snapshot: run the script directly.
- **Kavita's own backups**: nightly full-config zips in `kavita_data/backups/` — good for full restores, too coarse for "undo my last hour of edits".
- Before bulk series-metadata edits (bulk-edit flows, scripts, API probes): snapshot first, verify the write afterwards by reading the value back — several Kavita endpoints return 200 while silently discarding locked fields.
