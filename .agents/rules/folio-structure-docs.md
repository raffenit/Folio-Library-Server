---
description: Keep folio-reader STRUCTURE.md curated and STRUCTURE_AUTO.md compared on every component change
alwaysApply: true
trigger: always_on
---

# Folio structure docs

`folio-reader/docs/STRUCTURE.md` is a **living, human-curated** map of component organization — it exists to be compared against reality, not just read. `STRUCTURE_AUTO.md` is the auto-generated export list. Keep them in sync with code changes.

## When adding, removing, or renaming components/modules in `folio-reader/`

1. **Update `docs/STRUCTURE.md` in the same change** — add/remove/rename the section, keep descriptions accurate.
2. **Regenerate `docs/STRUCTURE_AUTO.md`** (use the repo's existing generation script — check `package.json`/`docs/` for it) and diff export names against `STRUCTURE.md`. Flag any drift to the user rather than silently ignoring it.
3. **Never add `line ~NNN` anchors** — the file's own header deprecates them. Use symbol/export names + CODE-MAP.md paths; agents navigate by ripgrep on names.

## Do / Avoid

- Do treat STRUCTURE.md edits as part of the change, like CODE-MAP updates (see `folio-find-code`).
- Do prefer symbol names when migrating old sections.
- Avoid letting STRUCTURE.md drift stale — a structure doc that lies is worse than none.
- Avoid regenerating STRUCTURE_AUTO.md by hand-editing it; it must reflect the generator's output.
