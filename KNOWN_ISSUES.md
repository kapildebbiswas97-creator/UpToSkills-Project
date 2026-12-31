# Known Issues & Limitations

Status as of 2026-12-21 on branch `kapil/uptoskills-frontend-completion`.
Nothing here is hidden or downgraded to "passed" — each item states impact and
what was actually verified.

## Blockers / external dependencies

### 1. Live Vercel production API is failing (untouched)

- **Observed on `https://uptoskills-ai-support-assistant.vercel.app`:**
  - `GET /` → `200` static HTML (references `/assets/index-BQ9OauaG.js`,
    different from this branch's local build).
  - `GET /api/health` → `500`, `X-Vercel-Error: FUNCTION_INVOCATION_FAILED`.
  - `GET /api/ai/status`, `/api/ai/audio/status`, `/api/auth/me` → `404`.
  - `OPTIONS /api/ai/status` with `Origin: https://uptoskills-frontend-preview.pages.dev`
    → `404`, no `Access-Control-Allow-*` headers.
  - The live HTML response did not carry the CSP / `X-Frame-Options` /
    `Permissions-Policy` headers declared in this repo's `vercel.json`.
- **Impact:** on live production, sign-in, database-backed features, the AI
  gateway proxy, speech proxy, and conversation/document sync do not work. The
  frontend degrades to the local grounded RAG answers and shows honest
  unavailable errors for API-backed actions.
- **Likely cause (unconfirmed):** duplicate `buildCommand` in `vercel.json`
  resolves to `npm run build:frontend`, which does not build `dist-server/`
  imported by `api/[...path].ts`; the repo has an unused `build:vercel` script
  that builds both. The deployed build may also differ from this branch.
- **Why not fixed:** the task explicitly excluded modifying Vercel production
  and `vercel.json`; tests also pin the current `vercel.json` hardening values.
  Owner decision required. Details: [DEPLOYMENT.md](DEPLOYMENT.md).

### 2. Cloudflare Pages preview not deployed

- **Status:** configuration is committed (`wrangler.toml`, `public/_redirects`,
  `public/_headers`, `.env.preview.example`), but **no deployment was made** —
  no `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, or Wrangler session exist
  in this environment. No `*.pages.dev` URL has been verified.
- **Additional requirement:** the preview is static-only and needs a working
  API origin via `VITE_API_BASE_URL` with the preview origin(s) in the API's
  `CORS_ORIGINS` (and `COOKIE_SAMESITE=None`, `COOKIE_SECURE=1` for cross-site
  sessions). The currently live Vercel API is not usable for this (item 1).
- **Steps:** [DEPLOYMENT.md](DEPLOYMENT.md) section 3.

### 3. Real microphone / speech hardware not verified

- **What was tested:** `tools/voice-browser-audit.cjs` — 92/92 checks in real
  Chromium 159 against the built frontend, with `getUserMedia`, `MediaRecorder`,
  `SpeechRecognition`, `speechSynthesis`, `Audio`, `AudioContext`, and all
  `/api/**` endpoints **mocked**.
- **What was NOT tested:** real microphone capture and levels, real browser
  permission prompts (allow/deny), real speech recognition accuracy/latency,
  real TTS voices/autoplay policy, real audio output, real device switching,
  echo/feedback when speakers play while the mic is open, and real behavior on
  the deployed HTTPS origin in Firefox/Safari/mobile.
- **Residual risks to check manually** (see the 18-step checklist in
  [VOICE_ASSISTANT.md](VOICE_ASSISTANT.md)):
  - Chrome's `SpeechRecognition` depends on the browser vendor's online speech
    service; flaky networks can surface the `network` error.
  - Firefox has no `SpeechRecognition` by default; without server STT it shows
    the unavailable note and voice input is disabled (text chat still works).
  - Safari exposes `webkitSpeechRecognition` but behavior varies and was not
    tested on a real device. The server path offers `audio/mp4` as a fallback
    MIME type.
  - Barge-in during TTS playback over speakers is only supported via the
    explicit **Interrupt** / **Mute** / **Stop AI speech** controls, not by
    acoustic echo detection in the frontend; browser AEC may or may not keep
    the recognition from hearing the assistant.

### 4. Server-side speech providers & realtime voice transport

- `SPEECH_STT_BASE_URL` / `SPEECH_TTS_BASE_URL` are unset by default; the API
  honestly reports `transcriptionConfigured: false`, `synthesisConfigured:
  false`, `realtimeAvailable: false`.
- `POST /api/ai/audio/realtime` always returns `501 realtime_voice_unavailable`
  by design — there is no WebRTC/bidirectional audio transport. The frontend
  does not fake one.
- Server STT/TTS paths were exercised only against mocked `/api/ai/audio/*`
  responses in the browser audit and mocked fetch unit tests; no real
  OpenAI-compatible speech service was configured or called.

### 5. No live PostgreSQL, AI provider keys, or LLM calls verified

- The local API ran with PostgreSQL unavailable (`offline_fallback`,
  `connectedToPostgres: false`) and zero configured AI providers
  (`mode: "local-verified"`, `configuredProviders: 0`).
- Database-backed flows (private document upload — which returns `503
  document_storage_unavailable` without PostgreSQL — persisted conversations,
  accounts across restarts) were not exercised against a real PostgreSQL
  instance. No database reset/migration was run against any shared database.
- GLM/Gemini/Groq/OpenRouter/Ollama calls were not made with real keys; the
  gateway is covered by unit/integration tests with mocked upstream fetch.
- Online RAG accuracy/benchmarks against live provider answers are therefore
  not measured here; local grounded answers are covered by the Vitest suite.

## Frontend / tooling gaps

### 6. ESLint is not configured

- No ESLint config file, no `eslint` dependency, no `lint` script in
  `package.json`. `npm run lint` does not exist. Linting was **not run**.
  Static safety is covered by `tsc --noEmit` (frontend and server) plus 247
  Vitest tests and the browser audits.

### 7. No CI workflow

- `.github/` contains only PR/issue templates; there is no GitHub Actions
  workflow running typecheck/tests/build. All checks in
  [TESTING_REPORT.md](TESTING_REPORT.md) were run locally and manually.

### 8. Vitest uses the `node` environment

- `vite.config.ts` sets `test.environment: 'node'`, `pool: 'forks'`; there is
  no jsdom or `@testing-library/react`. Component/UI behavior is covered by
  source-contract tests and by the real-Chromium Playwright audits
  (`tools/ui-browser-audit.cjs`, `tools/voice-browser-audit.cjs`), which mock
  `/api/**` for deterministic offline runs. Browser audits require a local
  Chrome at `C:/Program Files/Google/Chrome/Application/chrome.exe` (override
  with `CHROME_PATH`) and `playwright-core` (dev dependency).

### 9. Browser audits use mocked network endpoints

- Both audits intercept `**/api/**`. They verify UI, layout, routing, chat
  state transitions, voice state machine wiring, and cleanup — not the real
  backend's response latency, payloads, or CORS behavior. End-to-end
  browser-against-live-API testing was not performed (local backend is
  offline_fallback and production API is broken).

### 10. Frontend forms calling routes absent from `server/`

These frontend calls have no matching handler in `server/index.ts` (the server
returns `404 Route <METHOD> <path> not found.` and `apiClient` surfaces an
honest unavailable/offline message):

- `POST /api/auth/change-password`
- `POST /api/auth/resend-verification`
- `/api/partners/college-mou`, `/api/partners/job-requirement`,
  `/api/partners/demo`, `/api/billing/pro-request`
- `/api/support/inquiries`, `/api/interns/suggestions`

Pre-existing gaps; no endpoints were invented or stubbed on the frontend.

### 11. Assistant answers can bypass `/api/ai/chat/stream` by design

- `kdOrchestrator.query` returns a local grounded answer for high-confidence
  curated knowledge and some policy/clarification prompts without calling the
  AI gateway. For example "About UpToSkills", "How do I access my dashboard",
  and conversational prompts are answered locally; "what is UpToSkills" in the
  audit fixture streams via the gateway. Testers should not treat "no
  `/api/ai/chat/stream` request" as a failure for such prompts.

### 12. Preview/static builds disable local demo auth fallback

- `isProductionBuild()` is `true` for `vite build` output; local demo auth
  fallbacks are disabled in production builds. A static preview built without a
  working API therefore cannot sign in (by design; it shows structured API
  errors). Use `npm run dev` with `npm run server` for local auth testing, or
  point `VITE_API_BASE_URL` at a working API.

### 13. Legacy artifacts and docs left in place

- `package.json` `name` is still `"uptoskills-recreation"` (legacy, harmless).
- Older `tools/` scripts default to legacy URLs (`assistant-position-browser-audit.cjs`
  → `https://uptoskills-recreation.vercel.app`, `capture-responsive.cjs` →
  `https://uptoskills.com`); `tools/assistant-audit-artifacts/*.json` are
  outputs of earlier runs. New audits default to `http://127.0.0.1:4173`.
- Older root/docs Markdown files (`COMPLETION_REPORT.md`,
  `FRONTEND_FINAL_COMPLETION_REPORT.md`, `TEST_AND_VERIFICATION_REPORT.md`,
  `FRONTEND_HANDOVER.md`, `docs/FRONTEND_VERIFICATION_REPORT.md`,
  `docs/FINAL_TL_HANDOVER.md`, etc.) predate this branch and may show stale
  URLs, test counts, or the old `uptoskills-recreation` production URL. They
  were intentionally left intact. Authoritative current docs are listed in
  [README.md](README.md).
- `vercel.json` still has the duplicate `buildCommand` key and strict
  `Permissions-Policy: microphone=()` (untouched by design; pinned by tests).

### 14. Production Permissions-Policy blocks microphone

- `vercel.json` (production) sets `Permissions-Policy: ... microphone=()`,
  which disables microphone access on that origin. The Cloudflare preview
  headers instead use `microphone=(self)`. If voice is ever expected to work on
  Vercel production, the owner must change that header (and the CSP
  `connect-src` if the API is cross-origin) together with the tests that pin
  it.
