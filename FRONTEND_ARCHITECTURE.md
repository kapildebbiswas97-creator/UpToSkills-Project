# Frontend Architecture

This document describes the frontend as it exists on branch
`kapil/uptoskills-frontend-completion`. It is a description of the current
codebase, not a redesign proposal.

## Runtime topology

```text
Browser (React 18 + TS + Vite bundle)
  ├─ React Router 7 SPA routes (public site + Interns OS portal)
  ├─ Assistants (Public + Interns OS)
  │    ├─ local RAG engine (src/services/ai, src/data)  ← retrieval + curated answers
  │    └─ speech: browser Web Speech API  OR  /api/ai/audio/* proxy
  └─ fetch('/api/...')  → API origin resolved by src/services/runtimeConfig.ts
                            ├─ local dev: Vite proxy → http://localhost:5000
                            ├─ Cloudflare Pages preview: VITE_API_BASE_URL
                            └─ Vercel production: same-origin /api (currently failing)

API process (server/)  ←→  PostgreSQL (optional; offline_fallback otherwise)
                       ←→  AI providers (GLM primary; Gemini/Groq/OpenRouter/Ollama optional)
                       ←→  Speech providers (optional OpenAI-compatible STT/TTS)
```

The browser never opens a database connection. All persistence and provider
calls go through the `/api/*` contract documented in
[API_INTEGRATION.md](API_INTEGRATION.md).

## Source layout

| Path | Responsibility |
|---|---|
| `index.html` | Vite HTML entry, title/meta, brand favicon, Google Fonts. No inline scripts (CSP-safe on Vercel). |
| `src/main.tsx` | React root, `AppErrorBoundary`, imports `src/index.css`. |
| `src/App.tsx` | `ThemeProvider` → `AuthProvider` → `BrowserRouter`; lazy-loaded route table for public and Interns OS pages; `RouteTitleSync`; `ProtectedRoute` / `InternsOSAccessRoute`. |
| `src/context/` | Theme context (`dark`/`light` on `<html class>` + `localStorage`), auth context/session. |
| `src/pages/public/` | Public pages: home, jobs, internships, leagues, arena, events, hackathons, Startupthon, AI tools, corporate/college, blog, shorts, RSS, help, legal, certificate verification, auth pages, standalone `/assistant`. |
| `src/pages/interns-os/` | Protected Interns OS workspace: dashboard, tasks, attendance, ratings, certificates, team, notices, profile, assistant, meetings, requests, social, knowledge, discussions, etc. |
| `src/pages/admin/` | Admin knowledge-base page. |
| `src/components/ai/` | AI assistant UI: `PublicAIAssistant`, `InternsOSAIAssistant`, `AssistantVoiceMessage` (live bar + composer + voice message recorder UI), `AssistantTranscriptReview`, `AssistantWorkspaceSidebar`, `AssistantHomepageBackdrop`, `AssistantPositionControls`, `SafeMarkdownRenderer`. |
| `src/components/common/` | `BrandLogo`, `ProtectedRoute`, error boundary, shared UI. |
| `src/components/public/` | Public interactive widgets (e.g. `InteractiveResumeBuilder`). |
| `src/hooks/useAssistantVoice.ts` | Voice state machine: live conversation loop, push-to-talk STT, browser/server STT & TTS, pause/resume/stop/interrupt, mute, error mapping, cleanup. |
| `src/hooks/useAssistantVoiceMessageRecorder.ts` | Voice-message recorder: `MediaRecorder`, pause/resume, preview blob, optional parallel browser transcript, safe unmount handling. |
| `src/hooks/useDraggableAssistant.ts` | Floating assistant drag/keyboard movement and persisted anchor. |
| `src/hooks/useAssistantDocuments.ts` | Assistant document library wiring. |
| `src/services/runtimeConfig.ts` | Resolves API base URL (meta tag → `window.__UPTOSKILLS_CONFIG__` → `VITE_API_BASE_URL` → same origin) and `isProductionBuild()`. |
| `src/services/apiClient.ts` | Auth, tasks, inquiries, certificate/job endpoints; cookies via `credentials: 'include'`; validation. |
| `src/services/aiProvider.ts` | SSE client for `/api/ai/chat/stream` plus status refresh `/api/ai/status`. |
| `src/services/publicRagService.ts`, `internsRagService.ts` | Scope-specific RAG entry points. |
| `src/services/ai/` | Retrieval engine, orchestrator (`kdOrchestrator.ts`), agents (quality, security, etc.). |
| `src/services/assistantAudio.ts` | `/api/ai/audio/{status,transcriptions,speech,realtime}` client functions. |
| `src/services/assistantConversations.ts`, `assistantDocuments.ts`, `assistantVoiceMessages.ts`, `assistantPosition.ts`, `assistantReveal.ts`, `assistantAgent.ts` | Local conversation history, document library, IndexedDB voice-message storage, position persistence, reveal animation, agent runs. |
| `src/utils/clipboard.ts` | `copyTextToClipboard(text)` with async Clipboard API + hidden-textarea fallback; never throws. |
| `src/index.css` | Tailwind layers, design tokens, assistant light/dark theming, homepage backdrop, frosted conversation veil, responsive rules. |
| `src/test/` | Vitest suites (node environment): component/source contracts, auth, RAG, hardening, accessibility, regression tests. |
| `public/` | Brand logos (`brand/uptoskills-logo.png`, `brand/uptoskills-logo-light.png`) and Cloudflare Pages files (`_redirects`, `_headers`). |

## Routing and access control

- `react-router-dom` v7 `BrowserRouter`; all pages are lazy-loaded behind a
  shared `Suspense` fallback.
- Public routes are directly accessible (including `/assistant` and `/rss`).
- Interns OS routes live under `/interns-os/*` and are wrapped by
  `InternsOSAccessRoute` → `ProtectedRoute` (role-gated). Unauthenticated
  visits redirect to `/login`. `/interns-os/assistant` is the dedicated Interns
  OS assistant page.
- SPA fallback (`/* → /index.html 200`) is provided on Vercel via `vercel.json`
  (rewrites) and on Cloudflare Pages via `public/_redirects`.
- Unknown paths render `NotFoundPage`; protected unknown paths do not leak
  whether a resource exists.

## AI assistants

Both assistants share the same hooks and visual language but mount independent
`useAssistantVoice` instances:

| | Public assistant | Interns OS assistant |
|---|---|---|
| Component | `PublicAIAssistant.tsx` | `InternsOSAIAssistant.tsx` (floating) and `InternsAssistantPage.tsx` (full page) |
| Mounted on | Public pages + `/assistant` (standalone `initiallyOpen`) | Interns OS layout/pages |
| Voice scope | `public` | `interns_os` (requires session for gateway calls) |
| RAG service | `publicRagService` | `internsRagService` |

Key behaviors:

- **Floating widget** (collapsed): draggable launcher, persisted anchor,
  keyboard reposition/reset controls.
- **Expanded workspace**: full-screen panel with sidebar (`AssistantWorkspaceSidebar`),
  toolbar, conversation log (`role="log"`), composer, and live homepage backdrop
  (`AssistantHomepageBackdrop`) when expanded.
- **Branding**: `BrandLogo` switches asset by theme
  (`/brand/uptoskills-logo.png` for dark, `/brand/uptoskills-logo-light.png` for
  light) and observes `html` class changes. Logos are rendered unclipped in
  sidebar, toolbar, and top-left of the expanded workspace.
- **Chat flow** (`submitQuery`): appends user message → local RAG
  (`publicRagService.queryAsync`) → SSE stream from `/api/ai/chat/stream` when
  the gateway is used → progressive reveal → metadata + sources + actions
  (Copy, Regenerate, Play/Stop speech). Stop cancels the request and shows
  "Generation stopped." with Retry. If the gateway is unavailable, the local
  grounded engine answers without inventing citations.
- **Copy actions**: every copy button calls `copyTextToClipboard` from
  `src/utils/clipboard.ts` and only shows "Copied" feedback when it resolves
  `true`; permission denials never surface as unhandled rejections.
- **Replay ("Play assistant response audio")** calls `voice.speak(...)`, and
  the active state calls `voice.stopSpeaking()` (not `voice.stop()`), so
  playback can be stopped without ending an active live voice session.

## Theming & visual system

- Tailwind CSS with class-based dark/light themes driven by `ThemeProvider`
  (`<html class="dark">` or `light`, `data-theme`, `color-scheme`, persisted in
  `localStorage`).
- `src/index.css` contains assistant-specific surface rules:
  - Dark expanded assistant: translucent glass toolbar, frosted veil on the
    conversation log over the homepage backdrop, opaque dark assistant bubbles
    (`rgba(11, 18, 34, 0.96)`).
  - Light expanded assistant: white top-left corner, light sidebar gradient
    (`rgba(255,255,255,0.96) → rgba(243,247,252,0.95)`), opaque white assistant
    bubbles (`rgba(255,255,255,0.97)`), frosted light conversation log veil.
  - The frosted log veil keeps hero copy behind the assistant decorative instead
    of competing with conversation text (validated visually in both themes).
- Logos in light mode use the transparent light asset; `.brand-logo-frame` is
  transparent in light mode.

## Build & output

- `npm run build:frontend` → `tsc --noEmit && vite build` → `dist/`.
- Vite `base` default `/`; assets under `dist/assets/` with content hashes.
- `modulePreload.polyfill` disabled so no inline script violates strict CSP.
- `public/` files (`brand/*`, `_redirects`, `_headers`) are copied verbatim to
  `dist/`.
- `VITE_API_BASE_URL` is inlined at build time via
  `__APP_API_BASE_URL__` (see `vite.config.ts` and `runtimeConfig.ts`).
- Local static serving for verification: `PORT=4173 node tools/serve-dist.cjs`.

## Error handling & resilience

- `AppErrorBoundary` wraps the app.
- Assistant voice errors are mapped to actionable messages (permission denied,
  no microphone, busy device, insecure context, recognition errors, provider
  HTTP errors, blocked audio playback) and shown inline.
- Assistant voice sessions clean up recognition instances, `MediaRecorder`
  instances, media stream tracks, `AudioContext`, timers, `Audio` element,
  object URLs, and synthesis requests on end, error, interrupt, mute, and
  component unmount.
- Network failures in API helpers return structured `ApiResult` errors instead
  of throwing to UI handlers.

## Adding new UI

- Reuse `copyTextToClipboard` for clipboard actions.
- Add new API calls only through existing `/api/*` endpoints (do not invent
  endpoints or connect to PostgreSQL from the browser).
- Keep assistant source strings covered by `src/test/fullscreen-assistant-ui.test.ts`
  consistent when editing `PublicAIAssistant.tsx`, `AssistantWorkspaceSidebar.tsx`,
  or the assistant CSS blocks.
- Do not change `vercel.json` for preview-only needs; preview-specific headers
  belong in `public/_headers`.
