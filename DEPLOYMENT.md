# Deployment

This document covers two separate things and deliberately keeps them apart:

1. **Vercel production** — the existing live site, which this work **did not
   touch** (no files, settings, or deployments changed).
2. **Cloudflare Pages preview** — a dedicated *frontend-only* preview
   configuration prepared in this branch. It was **not deployed** because no
   Cloudflare credentials exist in this environment.

See [API_INTEGRATION.md](API_INTEGRATION.md) for the API base URL, CORS, cookie,
and endpoint rules referenced below.

## 1. Vercel production — verified status (untouched)

- **URL:** `https://uptoskills-ai-support-assistant.vercel.app/`
- **Probed:** 2026-12-21 (UTC) from this environment with `curl.exe` /
  `Invoke-WebRequest`.
- **Untouched:** `vercel.json`, Vercel project settings, domains, and
  deployments were not modified. `vercel.json` still contains the strict CSP
  (`connect-src 'self' https://api.duckduckgo.com`), `Permissions-Policy:
  camera=(), microphone=(), geolocation=(), payment=(), usb=()`, and the
  duplicate `buildCommand` keys (`"npm run build"` followed by
  `"npm run build:frontend"`). Tests in `src/test/` assert these constraints.

Observed live results:

| Probe | Result |
|---|---|
| `GET /` (static HTML) | `200`, `Server: Vercel`, `Last-Modified: Mon, 21 Dec 2026 08:23:26 GMT`; HTML references `/assets/index-BQ9OauaG.js` and `/assets/index-YKrMt6qY.css` (a different build from this branch's local `index-BoTPCTWp.js`). |
| `GET /api/health` | `500 Internal Server Error`, `X-Vercel-Error: FUNCTION_INVOCATION_FAILED`, body "A server error has occurred". |
| `GET /api/ai/status` | `404` (`X-Vercel-Error: NOT_FOUND`). |
| `GET /api/ai/audio/status` | `404`. |
| `GET /api/auth/me` | `404`. |
| `OPTIONS /api/ai/status` with `Origin: https://uptoskills-frontend-preview.pages.dev` | `404` and **no** `Access-Control-Allow-*` headers → the live API does not serve CORS for the preview origin (nor does it answer the preflight at all). |
| Response headers on `GET /` | `Strict-Transport-Security`, `X-Vercel-Cache`, `Access-Control-Allow-Origin: *`; **no** `Content-Security-Policy`, `X-Frame-Options`, or `Permissions-Policy` header was present on the live response, i.e. the headers declared in this repo's `vercel.json` are not what the live deployment is currently serving. |

**Conclusion:** live Vercel production currently serves the static frontend
shell only, and its API routes fail (`500`/`404`) without CORS. It cannot be
used as the backend for a Cloudflare Pages preview as-is, and this work did not
attempt to repair or redeploy it.

**Likely cause (hypothesis, not fixed here):** `vercel.json` declares
`"buildCommand"` twice — JSON parsers keep the last key, `npm run build:frontend`
(`tsc --noEmit && vite build`), which does **not** build `dist-server/`.
`api/[...path].ts` imports `../dist-server/index.mjs`, so the serverless function
would fail at load time (`FUNCTION_INVOCATION_FAILED` on `/api/health`). The repo
also has a `build:vercel` script (`npm run build:server && npm run build:frontend`)
that is not referenced by either `buildCommand`. The 404s on other `/api/*`
paths suggest the deployed build/configuration also predates or differs from
this repo's `vercel.json` routes. Fixing production is an owner decision and
was explicitly out of scope; if the owner wants to fix it, start by removing the
duplicate key / using `npm run build:vercel` and checking that the function
bundle includes `dist-server/`.

## 2. Local backend verification (for preview/integration testing)

The existing API server in `server/` was started locally and probed:

```powershell
npm run server          # PORT=5000 by default, uses .env if present (tsx server/run.ts)
```

| Probe (`http://127.0.0.1:5000`) | Result |
|---|---|
| `GET /api/health` | `200` `{"status":"online", "database":{"driver":"offline_fallback","connectedToPostgres":false,"databaseUrlConfigured":false,...}, "counts":{...}}` |
| `GET /api/ai/status` | `200` `{"success":true,"mode":"local-verified","configuredProviders":0, ...}` |
| `GET /api/ai/audio/status` | `200` `{"success":true,"speech":{"transcriptionConfigured":false,"synthesisConfigured":false,"realtimeAvailable":false,...}}` |

No PostgreSQL, AI provider keys, or speech providers were configured, so the
server correctly reported `offline_fallback` / `local-verified` / speech
unconfigured rather than faking availability. Local dev (`npm run dev`)
proxies `/api` to `http://localhost:5000` automatically; the static preview
(`node tools/serve-dist.cjs`) does not proxy, so a build used against a local
API needs `VITE_API_BASE_URL=http://localhost:5000` (allowed by CORS only while
`NODE_ENV !== 'production'`).

## 3. Cloudflare Pages preview — configuration included, NOT deployed

### Why it is not deployed

No Cloudflare credentials are available in this environment:

- `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `CF_API_TOKEN` — not set.
- No `~/.wrangler` / `%APPDATA%` wrangler config directory.
- `wrangler` is not installed locally (`node_modules/.bin/wrangler.cmd` absent);
  it can be run with `npx wrangler` which downloads it on demand.

**No Cloudflare deployment was performed and no `*.pages.dev` URL has been
verified.** The files below are ready for whoever has account access.

### Files added for the preview (frontend only)

| File | Purpose |
|---|---|
| `wrangler.toml` | `name = "uptoskills-frontend-preview"`, `pages_build_output_dir = "dist"`, `compatibility_date = "2026-12-01"`. Used by `wrangler pages deploy`. |
| `public/_redirects` | `/*    /index.html    200` — SPA fallback for deep links. Vite copies it to `dist/_redirects` (verified in the local build). |
| `public/_headers` | Preview response headers: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `X-XSS-Protection: 1; mode=block`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(self), geolocation=(), payment=(), usb=()`, `Strict-Transport-Security`, and immutable caching for `/assets/*`. **No CSP** — a strict `connect-src` would block the cross-origin API configured via `VITE_API_BASE_URL`. |
| `.env.preview.example` | Documents the only public build variable, `VITE_API_BASE_URL`. Committed through a `.gitignore` exception (`!.env.preview.example`); `.env` / `.env.*` remain ignored. |

`vercel.json` was **not** edited; the Cloudflare preview does not read it.

### Backend requirement (blocking for a *working* preview)

Cloudflare Pages hosts only the static `dist/` bundle. It does **not** run
`server/index.ts` or the Vercel function. The preview must point
`VITE_API_BASE_URL` at a working API origin, for example:

- **Option A — run the existing `server/` process on a long-running host**
  (container, VM, or a Node PaaS that keeps a process alive). Minimum env:

  ```env
  PORT=<host-assigned port>
  NODE_ENV=production
  CORS_ORIGINS=https://uptoskills-frontend-preview.pages.dev
  COOKIE_SAMESITE=None
  COOKIE_SECURE=1
  PUBLIC_APP_URL=https://uptoskills-frontend-preview.pages.dev
  # optional — everything below is optional and falls back honestly when unset:
  DATABASE_URL=            # PostgreSQL; without it the API runs in offline_fallback
  GLM_API_KEY=             # AI gateway (server-side only)
  SPEECH_STT_BASE_URL=     # optional Whisper-compatible STT
  SPEECH_TTS_BASE_URL=     # optional OpenAI-compatible TTS
  SPEECH_ALLOW_REMOTE=false
  ```

  Add every preview origin you actually use to `CORS_ORIGINS` (comma-separated,
  exact origin, no trailing slash, no wildcard) — the primary alias
  `https://uptoskills-frontend-preview.pages.dev` plus any per-branch/preview
  alias Cloudflare prints (for example a
  `https://<branch>.<project>.pages.dev` URL), since each browser origin must
  be listed. Serve the API over HTTPS (required for secure cookies and
  mixed-content avoidance).
  Start command: `npm run server` (under a process manager) or container
  equivalent; do not commit any real env values.

- **Option B — repair and use the Vercel API function** (owner action; see the
  hypothesis in section 1). If production is fixed and its `CORS_ORIGINS`
  includes `https://uptoskills-frontend-preview.pages.dev`, that API origin can
  be used as `VITE_API_BASE_URL`.

Note: a Cloudflare-hosted frontend and a separately hosted API are **different
sites**, so cross-site session cookies need `SameSite=None; Secure` on the API
for signed-in features (Interns OS assistant, conversations sync, documents,
tasks). The public assistant's local RAG answers work without cookies.

### Build-time variable — important

`vite.config.ts` reads `process.env.VITE_API_BASE_URL` directly (it does not
call `loadEnv`). A `.env.preview` file on disk is **not** picked up for this
value (verified: building with `--mode preview` and only `.env.preview` set did
not embed the URL). Set the variable in the process environment (or in the
Cloudflare Pages project's build environment variables).

```powershell
# Direct upload from a workstation (PowerShell)
$env:VITE_API_BASE_URL = 'https://your-working-api-host.example.com'   # no trailing slash
npm ci
npm run build:frontend
Test-Path dist\_redirects, dist\_headers   # both must exist
Select-String -Path dist\assets\*.js -Pattern 'your-working-api-host' -SimpleMatch | Select-Object -First 1
```

### Deploying — Option 1: direct upload with Wrangler

Requires a Cloudflare API token with **Cloudflare Pages: Edit** permission and
the account ID (create the token in the Cloudflare dashboard; never commit it).

```powershell
$env:CLOUDFLARE_API_TOKEN  = '<token>'      # do not commit / do not echo into files
$env:CLOUDFLARE_ACCOUNT_ID = '<account id>'

# First time only: create the Pages project (or let `pages deploy` create it)
npx wrangler pages project create uptoskills-frontend-preview --production-branch preview

# Deploy the already-built dist/ (contains _redirects and _headers)
npx wrangler pages deploy dist --project-name uptoskills-frontend-preview --branch preview
```

With `--production-branch preview`, the `preview` branch is the project's
production branch, so its primary alias should be
`https://uptoskills-frontend-preview.pages.dev`; Wrangler also prints a
per-deployment URL. Record the exact URL(s) Wrangler prints — do not assume
them. If the project name is already taken in the account, change `name` in
`wrangler.toml` and use the same name in the commands and in the API's
`CORS_ORIGINS`.

### Deploying — Option 2: Cloudflare Pages Git integration (dashboard or CI)

1. Cloudflare dashboard → **Workers & Pages → Create → Pages → Connect to Git** →
   select `kapildebbiswas97-creator/UpToSkills-Project`.
2. Project name: `uptoskills-frontend-preview`.
3. Production branch: the branch to preview (e.g.
   `kapil/uptoskills-frontend-completion`, or the default branch after review).
   Pull requests to that branch get preview deployments automatically.
4. Framework preset: **None** (or Vite with the settings below).
   - Build command: `npm run build:frontend`
   - Build output directory: `dist`
   - Root directory: `/` (leave empty)
5. Environment variables (Production **and** Preview):
   - `VITE_API_BASE_URL` = `https://<working-api-origin>` (no trailing slash,
     no secret)
   - `NODE_VERSION` = `22` (the repo requires Node `>=22.13.0`; check the
     account default and set this if needed)
6. Save and deploy. `_redirects` and `_headers` from `dist/` are applied by
   Cloudflare Pages automatically.

### Post-deploy verification (required before calling the preview live)

Replace `<preview>` and `<api>` with the real URLs:

```powershell
# 1. Static shell + preview headers
curl.exe -sS -D - -o NUL https://<preview>/
#    expect 200 and: permissions-policy: camera=(), microphone=(self), ...
#    x-content-type-options: nosniff, x-frame-options: DENY, referrer-policy: ...
#    (no content-security-policy header)

# 2. SPA fallback for a deep link
curl.exe -sS -o NUL -w "%{http_code}`n" https://<preview>/assistant
#    expect 200

# 3. Built bundle points at the intended API
curl.exe -sS https://<preview>/ | Select-String "assets/index-"
#    fetch that JS asset and search it for <api host> — must be present

# 4. CORS preflight from the preview origin (must return 204 with the origin echoed)
curl.exe -sS -D - -o NUL -X OPTIONS "https://<api>/api/ai/status" `
  -H "Origin: https://<preview>" -H "Access-Control-Request-Method: GET"
#    expect: HTTP/2 204, access-control-allow-origin: https://<preview>,
#            access-control-allow-credentials: true

# 5. API health through the preview origin
curl.exe -sS -i "https://<api>/api/ai/audio/status" -H "Origin: https://<preview>"
#    expect: 200 with access-control-allow-origin header and speech flags
```

Then open `https://<preview>/` in Chrome/Edge: verify the floating assistant,
the expanded assistant in light and dark mode, a text chat message, and run the
manual real-device voice checklist in [VOICE_ASSISTANT.md](VOICE_ASSISTANT.md).
Browser-level checks from this repo can also be pointed at the deployed URL:

```powershell
$env:AUDIT_BASE_URL = 'https://<preview>'
$env:AUDIT_OUT = "$env:TEMP\uptoskills-ui-audit-deployed"
node tools/ui-browser-audit.cjs        # UI/responsive/theme/chat, /api mocked
node tools/voice-browser-audit.cjs     # voice state machine, speech mocked
```

### What this preview does NOT do

- It does not replace or alter Vercel production.
- It does not host the API, database, or speech providers.
- It does not claim voice works on the deployed origin until the manual
  real-device checklist is completed there (HTTPS, `Permissions-Policy:
  microphone=(self)`, working API origin, CORS, and the browser's own speech
  service availability all matter).

## 4. Rollback / cleanup

- **Cloudflare preview:** in the dashboard delete the `uptoskills-frontend-preview`
  project, or `npx wrangler pages deployment list --project-name uptoskills-frontend-preview`
  to inspect deployments. Removing the preview has no effect on Vercel.
- **Vercel production:** not touched by this work. For any future owner-managed
  change, use Vercel's rollback/promote controls or revert commits on the
  production branch; never force-push.

## 5. Secrets checklist

- [x] No `.env` / `.env.preview` file is committed (`.gitignore` ignores `.env*`
      except `.env.preview.example`, which contains only a placeholder).
- [x] No provider key, database URL, session secret, or Cloudflare token is in
      the branch or in the built bundle.
- [x] Only `VITE_API_BASE_URL` (a public origin) is compiled into the frontend.
- [ ] For the future deploy: store `CLOUDFLARE_API_TOKEN`,
      `CLOUDFLARE_ACCOUNT_ID`, API provider keys, and `DATABASE_URL` in the
      respective platform's secret/environment store only.
