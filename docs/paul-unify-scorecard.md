# PAUL Unify Scorecard — Folio PWA reload flash & caching fix

| Criterion | Result | Notes |
| --- | --- | --- |
| Plan followed | ✅ | Hardened HTML shell, versioned SW cache, precache list, updated server headers. |
| Type check (`npm run validate:types`) | ✅ | Passed. |
| Test gate (`npm test`) | ✅ | 18 tests passed. |
| Build gate (`npm run build:pwa`) | ✅ | Build succeeded; dist/sw.js and dist/index.html patched correctly. |
| Manual verification | ✅ | Server headers verified: /, /sw.js, /manifest.json → no-cache; static assets → immutable. |
| No unrelated changes | ✅ | Only touched web/PWA shell and serving layer. |

## Deferred / follow-up

- The Docker build already passes `APP_GIT_SHA`; the post-build script consumes `APP_GIT_SHA` or `EXPO_PUBLIC_APP_GIT_SHA`. For local builds without either, the cache name falls back to `folio-unknown-<timestamp>`, which still invalidates stale caches per build.
- No Caddyfile changes were required because Caddy proxies to `server.js`, which now sets the correct `Cache-Control` headers.
