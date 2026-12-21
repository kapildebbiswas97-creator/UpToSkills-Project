# API Integration

The frontend talks **only** to the existing `/api/*` HTTP contract exposed by
`server/index.ts` (native Node HTTP server, also mounted through
`api/[...path].ts` on Vercel). The browser bundle never connects to PostgreSQL,
never reads provider keys, and no new API endpoints were introduced for this
work. If an endpoint is not implemented, the UI shows an honest
offline/unavailable message and the local RAG engine still answers assistant
questions.

## 1. API base URL resolution

`src/services/runtimeConfig.ts` → `getApiBaseUrl()` resolves the origin in this
order (first valid `http(s)` URL wins; trailing slashes are stripped):

1. `<meta name="uptoskills-api-url" content="https://api.example.com">` in the
   served HTML (runtime override without rebuilding).
2. `window.__UPTOSKILLS_CONFIG__.apiBaseUrl` (runtime script/config override).
3. `__APP_API_BASE_URL__` — a Vite compile-time define populated from
   `process.env.VITE_API_BASE_URL` in `vite.config.ts`.
4. `window.location.origin` (same-origin `/api`).

Behaviour by environment:

| Environment | How the API origin is determined |
|---|---|
| Local dev (`npm run dev`) | `VITE_API_BASE_URL` is normally empty → same origin `http://localhost:3000`, and Vite proxies `/api` to `API_PROXY_TARGET` (default `http://localhost:5000`, see `vite.config.ts`). |
| Local static preview (`node tools/serve-dist.cjs`) | Same as build: if built without `VITE_API_BASE_URL`, `/api` calls hit the static server and fail; build with the variable set (or use the meta tag) to talk to a real API. |
| Cloudflare Pages preview | Built with `VITE_API_BASE_URL=https://<working-api-origin>` (see [DEPLOYMENT.md](DEPLOYMENT.md)). |
| Vercel production | No `VITE_API_BASE_URL` set → same origin `https://uptoskills-ai-support-assistant.vercel.app/api/*`. Currently those routes fail (see [DEPLOYMENT.md](DEPLOYMENT.md)); production was not modified. |

> **Important build detail:** `vite.config.ts` reads
> `process.env.VITE_API_BASE_URL` directly (it does not call `loadEnv`). A
> `.env` / `.env.preview` file on disk is **not** picked up for the API base
> URL — the variable must be present in the process environment when
> `npm run build:frontend` runs (or in the Cloudflare Pages project's build
> environment variables). Verified empirically: a `vite build --mode preview`
> with only `.env.preview` containing `VITE_API_BASE_URL` did **not** embed the
> value in the bundle.

## 2. Request conventions

- **Credentials:** `fetch(..., { credentials: 'include' })` is used on every API
  call so HttpOnly session cookies work across origins (when the API allows the
  origin via CORS and the cookie is `SameSite=None; Secure`).
- **Bearer fallback:** a non-cookie session token, when present in
  `databaseService`, is sent as `Authorization: Bearer <token>`.
- **Timeouts:** `apiClient.requestJson` uses `AbortController` — 12 s default,
  5 s for `/api/health`. Timeouts/network failures return a structured
  `ApiResult` (`code: 'timeout' | 'offline'`), never an unhandled throw to UI
  event handlers.
- **401 handling:** any 401 other than login/register calls
  `db.logout(undefined, 'expired')` and the UI surfaces "session expired".
- **Rate limiting:** the server returns `429` with `Retry-After`; the assistant
  gateway surfaces the backend error message. Server limits: global 240
  requests / 60 s per IP, `/api/ai/chat/stream` 30 / 60 s per IP,
  speech transcription 10 / 60 s per IP, speech synthesis 20 / 60 s per IP
  (`server/index.ts` limiters).
- **No secrets in the browser:** only `VITE_API_BASE_URL` is compiled into the
  bundle. Provider keys, speech keys, database URLs, and session secrets are
  server-only.

## 3. CORS, cookies, and headers on the API

From `server/security.ts`:

- `getCorsHeaders(origin)` returns `Access-Control-Allow-Origin: <origin>`,
  `Access-Control-Allow-Credentials: true`, allowed methods
  `GET, POST, PUT, PATCH, DELETE, OPTIONS`, allowed headers
  `Content-Type, Authorization, X-Requested-With`, `Access-Control-Max-Age: 600`,
  and `Vary: Origin` — **only** when the origin is:
  - listed in `CORS_ORIGINS` (comma-separated, exact match, no wildcard), or
  - `http(s)://localhost[:port]` / `http(s)://127.0.0.1[:port]` while
    `NODE_ENV !== 'production'`.
- Disallowed or missing origins receive only `Vary: Origin` (the browser blocks
  the cross-origin response). `OPTIONS` preflight returns `204` before routing.
- `applySecurityHeaders` sets on API responses only: `X-Content-Type-Options:
  nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`,
  `Permissions-Policy: camera=(), microphone=(), geolocation=()`, and
  `Strict-Transport-Security` when `NODE_ENV === 'production'`.
  `Permissions-Policy: microphone=()` on **API responses** does not affect the
  frontend document's microphone access; the frontend document's policy comes
  from `public/_headers` (Cloudflare preview: `microphone=(self)`) or
  `vercel.json` (production: `microphone=()` — voice is intentionally blocked
  there unless production headers are changed by the owner).
- Session cookie options: `COOKIE_SAMESITE` (`Lax` default) and `COOKIE_SECURE`
  (`Secure` is forced when `SameSite=None`, `COOKIE_SECURE=1`, or
  `NODE_ENV=production`). For a Cloudflare Pages frontend + separate API host,
  set `COOKIE_SAMESITE=None` and `COOKIE_SECURE=1` on the API.

## 4. Endpoint reference (existing contract)

### Health & status

| Method & path | Purpose | Used by |
|---|---|---|
| `GET /api/health`, `GET /api/status` | Liveness; reports DB driver (`postgres` or `offline_fallback`) without leaking credentials. | `apiClient.checkHealth()` |
| `GET /api/ai/status`, `GET /api/ai/providers` | Gateway mode, configured providers, per-provider capabilities. | `aiProvider.refreshAIStatus()` |
| `GET /api/ai/audio/status` | `{ success, speech: { transcriptionConfigured, synthesisConfigured, realtimeAvailable, realtimeMessage, localOnlyByDefault, maxAudioBytes, note } }`. | `assistantAudio.getAssistantAudioStatus()` |

### AI chat

| Method & path | Purpose |
|---|---|
| `POST /api/ai/chat/stream` | Server-Sent Events stream. Body: assistant query payload (`assistant: 'public' | 'interns_os'`, messages/query, optional document/RAG context). Events: `token` chunks, `done` metadata (provider, model, grounded, fallbackUsed, latencyMs, usage, documents), `error`. `interns_os` requires an authenticated session (401 otherwise). |
| `POST /api/ai/chat` | Non-streaming JSON chat completion through the same gateway. |

Frontend flow (`PublicAIAssistant.submitQuery`): append user message → local
RAG (`publicRagService` / `internsRagService` → `kdOrchestrator.query`) → for
gateway-eligible questions stream `/api/ai/chat/stream` with `AbortController`
→ progressive reveal → metadata/sources/actions. Cancelling aborts the fetch
and shows "Generation stopped." with Retry. If the gateway is unreachable, the
local grounded answer is shown without fabricated citations.

### Conversations, documents, agent

| Method & path | Purpose |
|---|---|
| `GET /api/ai/conversations?assistant=<scope>` | List the signed-in user's conversations. |
| `PUT /api/ai/conversations?assistant=<scope>` | Upsert `{ id, title, messages }` (debounced 700 ms after changes). |
| `DELETE /api/ai/conversations/:id?assistant=<scope>` | Delete a conversation. |
| `GET /api/ai/documents?assistant=<scope>` | List uploaded assistant documents. |
| `POST /api/ai/documents?assistant=<scope>` | Multipart upload (single file, original bytes parsed in memory and discarded; only extracted text is stored). Requires PostgreSQL (`503 document_storage_unavailable` otherwise) and a signed-in session; limited to 12 uploads / 60 s per owner. |
| `GET` / `DELETE /api/ai/documents/:id` | Fetch metadata or delete a document (owner-scoped, signed-in session required). |
| `POST /api/ai/agent/runs`, `GET /api/ai/agent/runs` | Create / list read-only agent runs. |
| `GET /api/ai/agent/approvals`, `POST /api/ai/agent/approvals/:id/decision` | List pending approvals and approve/reject them. |

Conversations are cached in `localStorage` per scope+owner
(`uptoskills_assistant_conversations_v1_<scope>_<owner>`, last 40) and
synchronised to the server for signed-in users when the API is reachable.
Voice-message audio blobs live in IndexedDB (`assistantVoiceMessages.ts`), not
on the server.

### Speech proxy (existing routes, optional providers)

| Method & path | Request | Response |
|---|---|---|
| `POST /api/ai/audio/transcriptions?assistant=<scope>` | `multipart/form-data` with `file` (`webm`/`ogg`/`m4a`/`wav`, ≤ `maxAudioBytes`, default 25 MB) | `{ success: true, text }` or `{ success: false, error }`. `501` when `SPEECH_STT_BASE_URL` is unconfigured. |
| `POST /api/ai/audio/speech?assistant=<scope>` | JSON `{ text }` | Audio bytes (`response.blob()`) or JSON error. `501` when `SPEECH_TTS_BASE_URL` is unconfigured. |
| `POST /api/ai/audio/realtime?assistant=<scope>` | none | JSON; `501`/error explaining that no WebRTC/bidirectional transport is configured. Never faked by the frontend. |

Provider configuration is opt-in via `SPEECH_STT_BASE_URL`, `SPEECH_TTS_BASE_URL`,
`SPEECH_API_KEY`, models/voice, and `SPEECH_ALLOW_REMOTE` (default `false`,
loopback endpoints only). With no speech env vars, `/api/ai/audio/status`
reports `transcriptionConfigured: false`, `synthesisConfigured: false`,
`realtimeAvailable: false`, and the assistant uses browser Web Speech APIs.

### Auth, tasks, certificates, jobs, requests, competitions

| Method & path | Notes |
|---|---|
| `POST /api/auth/register` | `{ name, email, password, role }`; server validates email, hashes password with scrypt; duplicate email rejected. Frontend mirrors email validation (`/^[^\s@]+@[^\s@]+\.[^\s@]+$/`). |
| `POST /api/auth/login` | `{ email, password }`; sets HttpOnly session cookie and returns user/session. |
| `GET /api/auth/me` | Session hydration; `401` when anonymous (treated as signed out, not an error banner). |
| `POST /api/auth/logout` | Clears session cookie. |
| `POST /api/auth/forgot-password`, `POST /api/auth/reset-password` | Reset token flow: forgot-password creates a 30-minute single-use token (stored hashed); the raw token is returned as `devResetToken` only when `NODE_ENV !== 'production'`. The bundled server does not send email itself. |
| `POST /api/auth/verify-email`, `PATCH /api/auth/profile` | Email verification and profile update. |
| `GET /api/tasks`, `POST /api/tasks/:id/proof` | Interns OS task list and proof submission. |
| `GET /api/certificates/verify/:token` | Public certificate lookup. |
| `POST /api/jobs/:id/apply` | Job application submission. |
| `GET`/`POST /api/requests`, `GET /api/competitions` | Interns OS requests and competitions. |

**Frontend calls without a matching route in the bundled `server/`:**

- `POST /api/auth/change-password` (change-password form)
- `POST /api/auth/resend-verification` (resend verification email)
- `/api/partners/college-mou`, `/api/partners/job-requirement`,
  `/api/partners/demo`, `/api/billing/pro-request` (corporate/college/pro
  request modals)
- `/api/support/inquiries`, `/api/interns/suggestions` (inquiry forms)

The bundled server answers unmatched routes with `404 { success: false, error:
"Route <METHOD> <path> not found." }`. `apiClient` maps that to the existing
honest offline/unavailable message for the form; no data is silently discarded
or claimed as submitted. These gaps pre-date this work and are listed in
[KNOWN_ISSUES.md](KNOWN_ISSUES.md).

## 5. Error format & handling

- Server JSON errors use `{ success: false, error: string, code?: string }` with
  appropriate status codes (`400` validation, `401` auth, `404` not found,
  `429` rate limit, `500` unexpected, `501` speech provider unconfigured).
- `apiClient` normalises failures into `{ success: false, code, error, status?,
  retryAfterSeconds? }` where `code` is one of `offline`, `timeout`,
  `session_expired`, `forbidden`, `rate_limited`, `endpoint_unavailable`,
  `validation_error`, `server_error`.
- The AI provider client keeps the local grounded engine as the fallback and
  reports gateway errors inline in the assistant without crashing the chat.

## 6. Cross-origin checklist for a new frontend origin

1. Deploy/serve the API somewhere reachable over HTTPS.
2. Set on the API: `NODE_ENV=production`, `CORS_ORIGINS` containing the exact
   frontend origin(s) (comma-separated, e.g.
   `https://uptoskills-frontend-preview.pages.dev`), `COOKIE_SAMESITE=None`,
   `COOKIE_SECURE=1`, `PUBLIC_APP_URL=<frontend origin>`.
3. Build the frontend with `VITE_API_BASE_URL=<API origin>` (no trailing slash).
4. Ensure the frontend document allows microphone for itself:
   `Permissions-Policy: microphone=(self)` (already in `public/_headers` for the
   Cloudflare preview). Do not add a CSP `connect-src` that excludes the API
   origin (the preview deliberately ships no CSP; production `vercel.json` was
   left unchanged).
5. Verify preflight and a real request from the browser:
   `curl -i -X OPTIONS "<API>/api/ai/status" -H "Origin: <frontend origin>" -H "Access-Control-Request-Method: GET"`
   must return `204` with `Access-Control-Allow-Origin: <frontend origin>` and
   `Access-Control-Allow-Credentials: true`.
