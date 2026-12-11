---
description: Keep services/*API.ts changes in sync with *_AUTH.md docs in the same commit
alwaysApply: false
---

# API Documentation Synchronization

Changes to API client code must be reflected in the matching docs **in the same commit** — prevents doc drift and re-learning endpoint behavior later.

## When to apply

Editing `services/*API.ts` or auth/endpoint logic. Mapping: `kavitaAPI.ts`/`KavitaProvider.ts` → `docs/KAVITA_AUTH.md`; `audiobookshelfAPI.ts` → `docs/ABS_AUTH.md`.

## Rule

If changing ANY of: auth method (JWT/API key/password), endpoint URLs/paths, request/response format, error handling, added/removed endpoints, image upload/auth patterns → update the doc:

- Endpoint-specific behavior table
- Authentication methods section
- Changelog entry with date
- Current implementation / troubleshooting notes if behavior or a bug fix changed them

Commit code and doc together: `git add services/kavitaAPI.ts docs/KAVITA_AUTH.md && git commit -m "Fix Kavita cover upload auth, update KAVITA_AUTH.md"`. Never split them across commits.

## Verify before PR

`git diff --name-only | grep -E "(API\.ts|_AUTH\.md)"` — both code and docs should appear in the same diff.
