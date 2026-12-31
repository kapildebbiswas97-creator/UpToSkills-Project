# UpToSkills AI Support Assistant

Frontend completion, UI/UX hardening, and voice-assistant repair for the
UpToSkills public platform and the Interns OS portal. The repository contains
the React/Vite frontend, the optional Node HTTP API (a native Node `http` server
with manual routing in `server/index.ts` plus a Vercel serverless entry
`api/[...path].ts`), the local grounded RAG engine, and the AI provider gateway.

- **Repository:** `https://github.com/kapildebbiswas97-creator/UpToSkills-Project.git`
- **Working branch for this work:** `kapil/uptoskills-frontend-completion`
  (based on `kapil/complete-frontend-redesign` at `b5584d1`)
- **Production deployment (Vercel):** `https://uptoskills-ai-support-assistant.vercel.app/`
  — **not modified by this work**; see [DEPLOYMENT.md](DEPLOYMENT.md) for its
  current, verified status.
- **Frontend preview:** Cloudflare Pages configuration is included
  (`wrangler.toml`, `public/_redirects`, `public/_headers`,
  `.env.preview.example`). No Cloudflare deployment was performed because no
  Cloudflare credentials are available in this environment.

## What is in this repository

- Public marketing and product routes (home, jobs, internships, job fairs,
  leagues, arena, events, hackathons, Startupthon, AI interview / assessment /
  resume tools, corporate & college pages, blog, shorts, RSS, help center,
  legal pages, certificate verification).
- Authentication UI and protected routes for the Interns OS portal.
- Two AI assistant experiences — **Public AI Assistant**
  (`src/components/ai/PublicAIAssistant.tsx`) and **Interns OS Assistant**
  (`src/components/ai/InternsOSAIAssistant.tsx`,
  `src/pages/interns-os/InternsAssistantPage.tsx`).
- Floating assistant launcher and full-screen assistant workspace with light
  and dark themes, responsive layouts, and UpToSkills branding.
- Voice assistant: live conversation mode (browser Web Speech API or server
  STT/TTS), push-to-talk transcript review, and a voice-message composer with
  audio preview and optional transcription.
- Optional Node API (`server/`, `api/[...path].ts`) with auth, tasks, AI
  gateway, conversations, document library, agent runs, requests,
  competitions, certificate verification, job applications, and speech proxy
  routes.
- Local lexical RAG fallback and provider gateway (GLM primary; Gemini, Groq,
  OpenRouter `:free`, and Ollama optional).
- Vitest suite (frontend + server) and Playwright browser audits in `tools/`.

## Technology stack

| Layer | Stack |
|---|---|
| Frontend | React 18, TypeScript, Vite 6, Tailwind CSS 3, react-router-dom 7 |
| Backend | Node.js ≥ 22.13, TypeScript via `tsx`, native Node HTTP server; Vercel serverless entry `api/[...path].ts` |
| Database (optional) | PostgreSQL via `pg` (`server/db/schema.sql`); in-memory `offline_fallback` when unset/unavailable |
| AI | Server-side provider gateway: GLM (primary), Gemini, Groq, OpenRouter (`:free` only), Ollama |
| Speech | Browser Web Speech API (`SpeechRecognition`, `speechSynthesis`) by default; optional server proxy to OpenAI-compatible STT/TTS endpoints |
| Tests | Vitest (node environment), Playwright (`playwright-core` + local Chrome) |

## Quick start

```powershell
npm install
Copy-Item .env.example .env   # optional; the app runs with zero configuration
```

Frontend only (Vite dev server on port 3000, proxies `/api` to `http://localhost:5000`):

```powershell
npm run dev
```

Full stack locally:

```powershell
npm run server   # API on http://localhost:5000 (uses .env if present)
npm run dev      # frontend on http://localhost:3000
```

Production build:

```powershell
npm run build:frontend   # tsc --noEmit && vite build -> dist/
```

Preview the built frontend locally:

```powershell
$env:PORT='4173'; node tools/serve-dist.cjs
```

Never commit `.env` or any real credential. Only `VITE_API_BASE_URL` belongs in
the browser bundle, and it must never contain a secret.

## Verification snapshot

All results below were produced locally on 2026-12-21 (Node v24.16.0,
npm 11.13.0, Chrome 159.0.8154.108 on Windows). See
[TESTING_REPORT.md](TESTING_REPORT.md) for commands, scope, and the distinction
between real, mocked, and manual verification.

| Check | Result | Type |
|---|---|---|
| `npm run typecheck` | PASS, 0 errors | Real |
| `npm run typecheck:server` | PASS, 0 errors | Real |
| `npm run test:all` | PASS, 35 files / 247 tests | Real (unit/integration, node env) |
| `npm run build:frontend` | PASS, `dist/` built incl. `_redirects`/`_headers` | Real |
| `tools/ui-browser-audit.cjs` | PASS, 105/105 checks | Real Chromium, mocked `/api/**` |
| `tools/voice-browser-audit.cjs` | PASS, 92/92 checks | **Mocked** speech APIs + mocked `/api/**` in real Chromium |
| ESLint | Not run | No ESLint config or script exists in `package.json` |
| Real microphone / speech recognition / TTS | Not performed | Manual checklist in [VOICE_ASSISTANT.md](VOICE_ASSISTANT.md) |
| Cloudflare Pages deployment | Not performed | No Cloudflare credentials; config + steps in [DEPLOYMENT.md](DEPLOYMENT.md) |
| Live Vercel production API | Failing (HTTP 500/404) — untouched | Real network probe; see [DEPLOYMENT.md](DEPLOYMENT.md) |

## Environment configuration

Start from `.env.example` (server + local tooling) and `.env.preview.example`
(public build-time URL for the Cloudflare Pages preview).

Key rules:

- Never prefix a secret with `VITE_`. Only `VITE_API_BASE_URL` is compiled into
  the frontend.
- `VITE_API_BASE_URL` sets the API origin (no trailing slash). Empty means
  same-origin `/api` (Vite proxy in dev, or whichever host serves the frontend).
- Keep AI provider keys (`GLM_API_KEY`, `GEMINI_API_KEY`, `GROQ_API_KEY`,
  `OPENROUTER_API_KEY`, `OLLAMA_*`) server-side only.
- The frontend never connects directly to PostgreSQL; all persistence goes
  through `/api/*`.
- Speech providers are optional and disabled by default
  (`SPEECH_STT_BASE_URL`, `SPEECH_TTS_BASE_URL`, `SPEECH_API_KEY`,
  `SPEECH_ALLOW_REMOTE=false`). When unconfigured, the assistant uses browser
  Web Speech APIs where available.
- `CORS_ORIGINS` is a comma-separated allowlist (no wildcard). Local
  `http://localhost:*` / `http://127.0.0.1:*` origins are allowed only when
  `NODE_ENV !== 'production'`.

## Documentation

| Document | Contents |
|---|---|
| [AUDIT_REPORT.md](AUDIT_REPORT.md) | Frontend audit findings, fixes applied, before/after evidence |
| [FRONTEND_ARCHITECTURE.md](FRONTEND_ARCHITECTURE.md) | Frontend structure, routing, assistants, theming, state, build |
| [API_INTEGRATION.md](API_INTEGRATION.md) | API base URL, CORS/cookies, endpoint reference, streaming, errors |
| [VOICE_ASSISTANT.md](VOICE_ASSISTANT.md) | Voice states, live loop, browser vs server speech, cleanup, browser support, manual test checklist |
| [DEPLOYMENT.md](DEPLOYMENT.md) | Vercel production status (untouched), Cloudflare Pages preview setup, backend requirements |
| [TESTING_REPORT.md](TESTING_REPORT.md) | Exact test commands, results, mocked vs real, gaps |
| [KNOWN_ISSUES.md](KNOWN_ISSUES.md) | Open issues, external blockers, legacy items |
| [docs/](docs/) | Historical design/evidence documents and API/DB reference docs (some predate this branch) |

## Known limitations

- Live Vercel production serves the static frontend (HTTP 200) but its API
  routes currently fail (`/api/health` → 500, `/api/ai/status`,
  `/api/ai/audio/status`, `/api/auth/me` → 404, no CORS for the preview origin).
  This work did not modify Vercel production or `vercel.json`.
- A Cloudflare Pages preview must point `VITE_API_BASE_URL` at a working API
  deployment (the existing `server/` process or a fixed serverless API) whose
  `CORS_ORIGINS` includes the preview origin.
- Real microphone, speech-recognition, and text-to-speech behavior has not been
  verified on physical devices; automated voice tests use deterministic browser
  mocks.
- Server speech (Whisper-compatible STT / OpenAI-compatible TTS) and realtime
  voice transport are unconfigured by default.
- PostgreSQL is optional; the local API reports `offline_fallback` without a
  database.
- There is no ESLint configuration or script in `package.json`.

## Security notes

- Provider secrets stay server-side; the bundle only reads `VITE_API_BASE_URL`.
- Auth uses HttpOnly session cookies (`credentials: 'include'`) with optional
  bearer tokens for non-cookie sessions; passwords are hashed with scrypt on the
  server.
- CORS is allowlist-based (`CORS_ORIGINS`) with no wildcard fallback.
- The repository's `vercel.json` (not modified) declares production headers —
  strict CSP (`connect-src 'self' https://api.duckduckgo.com`) and
  `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(),
  usb=()` — but the live `GET /` probe on 2026-12-21 did **not** return those
  headers (only HSTS / Vercel cache headers / `Access-Control-Allow-Origin: *`),
  and `vercel.json` also contains a duplicate `buildCommand` key. See
  [DEPLOYMENT.md](DEPLOYMENT.md) section 1 for the verified live state.
  The Cloudflare preview ships its own `public/_headers` (with
  `Permissions-Policy: microphone=(self)` so voice works, and no restrictive
  CSP that would block a cross-origin API).
- Report security issues privately to the repository owner rather than opening a
  public issue with exploit details.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and [docs/OWNERSHIP.md](docs/OWNERSHIP.md).
Work on feature branches, open a pull request, and do not push unreviewed
changes directly to `master` or force-push shared branches.


## Team handoff and current deployment

For the practical team and Antigravity handoff, read [ANTIGRAVITY_HANDOFF.md](ANTIGRAVITY_HANDOFF.md). It records the repository and branch, local run commands, verified test scope, UI preservation requirements, and deployment status.

**Deployment status:** the latest Vercel preview built from this repository is [available here](https://uptoskills-recreation-csheros07.vercel.app/). It was built from branch `kapil/final-ui-fixes`, commit `31a5c0a5762ac9bc0832d378ba1d60d0963c1a9e`. This is a **preview deployment**, not production. The existing production deployment has not been promoted/replaced as part of this handoff. Verify the preview visually and complete the backend/production checks in `ANTIGRAVITY_HANDOFF.md` before promoting.
