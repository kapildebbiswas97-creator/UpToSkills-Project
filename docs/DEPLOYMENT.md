# Deployment Guide (docs/)

> **Current, authoritative deployment documentation is [../DEPLOYMENT.md](../DEPLOYMENT.md).**
> This file previously described the legacy `uptoskills-recreation` Vercel
> project and `master` branch. It has been rewritten on branch
> `kapil/uptoskills-frontend-completion` to reflect the current repository and
> verified state. Historical Vercel history is in Git; do not rely on the old
> URLs below.

**Last verified:** 21 December 2026 (UTC)
**Repository:** `https://github.com/kapildebbiswas97-creator/UpToSkills-Project.git`
**Work branch:** `kapil/uptoskills-frontend-completion`
**Vercel production URL:** https://uptoskills-ai-support-assistant.vercel.app/
**Production status:** static frontend loads (`200`); API routes fail
(`/api/health` → `500 FUNCTION_INVOCATION_FAILED`, `/api/ai/status`,
`/api/ai/audio/status`, `/api/auth/me` → `404`; no CORS preflight for
`https://uptoskills-frontend-preview.pages.dev`). **Not modified by this work.**

## What is deployed where

| Target | What | Status |
|---|---|---|
| Vercel production `uptoskills-ai-support-assistant.vercel.app` | Static Vite build (plus a serverless entry `api/[...path].ts` declared in `vercel.json`). | Untouched. Static HTML `200`; API broken as probed above. Live HTML references `/assets/index-BQ9OauaG.js` (a build that differs from this branch's local build). |
| Local preview `http://127.0.0.1:4173` (`PORT=4173 node tools/serve-dist.cjs`) | Static `dist/` served locally. | Used for the browser audits (105 UI checks + 92 mocked voice checks, all passing). |
| Local API `http://127.0.0.1:5000` (`npm run server`) | Existing `server/` process. | `/api/health` `200` (`offline_fallback`), `/api/ai/status` `200` (`local-verified`, 0 providers), `/api/ai/audio/status` `200` (speech unconfigured). |
| Cloudflare Pages `uptoskills-frontend-preview` (planned) | Frontend-only preview of `dist/`, configured via `wrangler.toml`, `public/_redirects`, `public/_headers`, `.env.preview.example`. | **Not deployed** — no Cloudflare credentials in this environment. Config + exact steps in [../DEPLOYMENT.md](../DEPLOYMENT.md). |

## Vercel production configuration (unchanged)

`vercel.json` was **not** edited. It still contains:

- `framework: "vite"`, `outputDirectory: "dist"`, routes `/api/(.*)` →
  `/api/[...path]`, filesystem, then `/(.*)` → `/index.html`.
- A duplicate `"buildCommand"` key (`"npm run build"` followed by
  `"npm run build:frontend"`); JSON parsers keep the last one, which does not
  build `dist-server/` — the module imported by `api/[...path].ts`. This is a
  plausible cause of the live `FUNCTION_INVOCATION_FAILED`, not a confirmed fix
  (production changes are out of scope).
- `headers`: immutable cache for `/assets/(.*)`; for `/(.*)`:
  `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
  `X-XSS-Protection: 1; mode=block`, `Referrer-Policy:
  strict-origin-when-cross-origin`, `Permissions-Policy: camera=(),
  microphone=(), geolocation=(), payment=(), usb=()` (voice is blocked on
  production while this header stands), `Strict-Transport-Security`, and CSP:

  ```text
  default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none';
  form-action 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'
  https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:;
  img-src 'self' data: https:; connect-src 'self' https://api.duckduckgo.com;
  media-src 'self'; manifest-src 'self'; worker-src 'none';
  upgrade-insecure-requests
  ```

  Note: the live HTML response on 2026-12-21 did **not** include these headers
  (only HSTS / Vercel cache headers / `Access-Control-Allow-Origin: *`), so the
  deployed project currently differs from this `vercel.json`. Tests in
  `src/test/` assert the repo's `vercel.json` values; update them together if
  the owner ever changes production.

## Cloudflare Pages preview (not deployed)

Frontend-only; it does **not** host the API. Required build variable:
`VITE_API_BASE_URL=https://<working-api-origin>` set in the build environment
(`vite.config.ts` reads `process.env`; a `.env.preview` file alone is not
enough). The API origin must list the preview origin(s) in `CORS_ORIGINS`,
with `COOKIE_SAMESITE=None`, `COOKIE_SECURE=1` for cross-site sessions.

The preview's `public/_headers` intentionally sets
`Permissions-Policy: microphone=(self)` (so voice can work in the browser) and
ships **no CSP** (a strict `connect-src` would block the cross-origin API).
`public/_redirects` provides the SPA fallback `/* /index.html 200`.

Step-by-step Wrangler and Git-integration instructions, the backend env
template, and post-deploy verification commands are in section 3 of
[../DEPLOYMENT.md](../DEPLOYMENT.md). Do not claim a preview is live until the real `*.pages.dev` URL
exists and the post-deploy checks (headers, SPA deep link, bundle API host,
CORS preflight, manual voice checklist) pass.

## Environment variables (summary)

- **Frontend (public, build-time only):** `VITE_API_BASE_URL` (origin, no
  trailing slash, never a secret). Empty = same origin `/api` (Vite dev proxy or
  co-hosted API). Optional local proxy target: `API_PROXY_TARGET`.
- **API host (server-side secrets):** `PORT`, `NODE_ENV=production`,
  `CORS_ORIGINS`, `COOKIE_SAMESITE`, `COOKIE_SECURE`, `PUBLIC_APP_URL`,
  `SESSION_TTL_MS`, `MAX_JSON_BODY_BYTES`, `TRUST_PROXY`, optional
  `DATABASE_URL`/`PG*`, AI provider keys (`GLM_API_KEY`, `GEMINI_API_KEY`,
  `GROQ_API_KEY`, `OPENROUTER_API_KEY` with `:free` models only, `OLLAMA_*`),
  optional speech (`SPEECH_STT_BASE_URL`, `SPEECH_TTS_BASE_URL`,
  `SPEECH_API_KEY`, `SPEECH_ALLOW_REMOTE=false`). Full template: `.env.example`.

## Local commands

```powershell
npm install
npm run server           # API on http://localhost:5000 (offline_fallback without PostgreSQL)
npm run dev              # Vite dev server on http://localhost:3000, proxies /api -> :5000
npm run typecheck
npm run typecheck:server
npm run test:all         # vitest run src server
npm run build:frontend   # tsc --noEmit && vite build -> dist/
$env:PORT='4173'; node tools/serve-dist.cjs   # static preview of dist/
```

## Secrets checklist

- [x] No `.env` file or real credential is committed (`.env.preview.example`
      contains only a placeholder origin).
- [x] No secret is prefixed with `VITE_`.
- [ ] API/Cloudflare secrets belong in the hosting platform's environment store
      and must never be committed or printed into build logs.
