# Update structure documentation

Keep **human-curated structure docs** aligned with the codebase using **paths and export names**, not line numbers. See `.agents/rules/navigation.md`.

## When to run

- Adding new components or modules
- Moving or renaming exports
- After refactors that change public surface area

## Per-project pattern

| Project style | Doc to update |
| --- | --- |
| Nutrition Tracker (and similar) | `docs/CODE-MAP.md` + optional `docs/playbooks/` |
| Folio / legacy frontends | `STRUCTURE.md` + `STRUCTURE_AUTO.md` (export list only) |

Do **not** add `(line ~NNN)` entries to structure docs.

## Steps

1. **List structural changes** — new/removed/renamed `export function`, `export const`, route handlers, React components.
2. **Update the curated doc** — add a row or section: file path + symbol name + one-line responsibility.
3. **Regenerate auto export list** (if the project uses `STRUCTURE_AUTO.md`):
   ```bash
   grep -rh "^export " <source-dirs> --include="*.ts" --include="*.tsx" | \
     sed 's/:export/:/' | sort > STRUCTURE_AUTO.md
   ```
4. **Compare** curated doc vs auto list — missing exports get documented; stale names get removed.
5. **Commit** doc updates with the code change.

## Checklist

- [ ] New exports documented by **name** and **path**?
- [ ] Removed exports deleted from docs?
- [ ] No line numbers persisted in markdown?
- [ ] Nutrition Tracker: CODE-MAP (+ playbook if it’s a recurring task)?

## Example entry (navigation.md style)

```markdown
### components/NewComponent.tsx
- `NewComponent` — brief description
  - Props: prop1, prop2, optionalProp?
  - Theme: prefer design tokens over hardcoded colors
```

## Duplicate detection

1. Search curated structure / CODE-MAP for similar names (`grep -i widget docs/CODE-MAP.md`).
2. Regenerate or grep `^export` across the tree.
3. Consolidate duplicates in code, then update docs once.
