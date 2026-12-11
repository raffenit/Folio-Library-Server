---
description: Navigate Folio folio-reader via CODE-MAP, not STRUCTURE line numbers
globs:
  - "docker-files/Folio-Library-Server/**"
alwaysApply: false
trigger: glob
---

# Folio — find code first

1. `folio-reader/docs/CODE-MAP.md` for the Expo app.
2. Stack compose: `Folio-Library-Server/docs/CODE-MAP.md`.
3. Do not use legacy `(line ~NNN)` entries in `STRUCTURE.md` for new work.

Ripgrep symbols; see `.agents/rules/navigation.md`.
