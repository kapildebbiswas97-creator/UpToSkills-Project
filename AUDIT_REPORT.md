# Frontend Audit Report

Date: 2026-12-21
Branch: `kapil/uptoskills-frontend-completion` (base `b5584d1`, from
`kapil/complete-frontend-redesign`)
Scope: existing UpToSkills AI Support Assistant frontend (public site + Interns
OS portal), its voice assistant, and preview-deployment configuration. No
rebuild, no new API endpoints, no production changes.

## 1. Method & evidence

| Activity | How it was done | Result type |
|---|---|---|
| Static checks | `tsc --noEmit`, `tsc -p tsconfig.server.json --noEmit`, `vite build` | Real |
| Unit/integration | Vitest (`vitest run src server`), node environment | Real (mocked fetch/upstream where external services are involved) |
| Source audit | Manual review of assistants, voice hooks, API client, CSS, server CORS/routes | Real |
| UI/responsive/theme browser audit | `tools/ui-browser-audit.cjs` — Playwright + installed Chrome 159 against built `dist` at `http://127.0.0.1:4173`; `/api/**` mocked; screenshots saved | Real Chromium, mocked API |
| Voice browser audit | `tools/voice-browser-audit.cjs` — Playwright + Chrome 159; microphone, `MediaRecorder`, `SpeechRecognition`, `speechSynthesis`, `Audio`, `AudioContext`, `/api/**` mocked | **Mocked speech** in real Chromium |
| Live API probes | `curl.exe` / `Invoke-WebRequest` against Vercel production and the local `server/` process | Real network |
| Real microphone / speech / PostgreSQL / LLM / Cloudflare deploy | Not performed (no hardware, DB, keys, or credentials in this environment) | Manual / blocked |

Exact commands and final counts are in [TESTING_REPORT.md](TESTING_REPORT.md).
Screenshots and JSON results from the runs live outside the repo in the
temporary audit output directories (`ui-audit/`, `voice-audit/`); re-running the
two `tools/*-browser-audit.cjs` scripts regenerates them.

## 2. Baseline

- `npm run typecheck`: pass. `npm run typecheck:server`: pass.
  `npm run build:frontend`: pass.
- Full Vitest baseline: 34 files / 237 tests passed after stabilising two
  timing-sensitive tests (see 3.9). One lint step was impossible: no ESLint
  config, dependency, or script exists.
- No Cloudflare credentials or Wrangler state; `wrangler` not installed.
- Live Vercel production: static HTML `200`; API broken (`/api/health` 500
  `FUNCTION_INVOCATION_FAILED`; `/api/ai/status`, `/api/ai/audio/status`,
  `/api/auth/me` 404; no CORS preflight for preview origin). Production was
  left untouched.

## 3. Findings and fixes

### 3.1 Clipboard actions could throw and falsely report success

- **Finding:** assistant message copy, markdown code-block copy, resume builder
  copy, RSS copy, content-page copy and Interns OS page copy handlers called
  `navigator.clipboard?.writeText(...)` directly without awaiting or handling
  rejection, then immediately showed "Copied". In non-focused documents,
  iframes, denied-permission or legacy contexts this produced unhandled promise
  rejections and misleading feedback (and older browsers without the async API
  did nothing).
- **Fix:** added `src/utils/clipboard.ts` → `copyTextToClipboard(text)`:
  tries `navigator.clipboard.writeText`, falls back to a hidden readonly
  `<textarea>` + `document.execCommand('copy')` with cleanup, never throws, and
  resolves `true`/`false`. All eight call sites now import the helper and only
  show "Copied" when it resolves `true`.
  (`PublicAIAssistant.tsx`, `InternsOSAIAssistant.tsx`,
  `SafeMarkdownRenderer.tsx`, `InteractiveResumeBuilder.tsx`,
  `RssFeedsPage.tsx`, `ContentPages.tsx`, `InternsOSAdditionalPages.tsx`,
  `InternsAssistantPage.tsx`.)

### 3.2 Message replay ended the whole live voice session

- **Finding:** the "Play assistant response audio / Stop speaking" button in
  the public assistant, floating Interns OS assistant and Interns OS assistant
  page called `voice.stop()` while speech was active. `stop()` is the full
  teardown (ends live mode, clears transcripts, resets everything) — stopping
  replay audio silently killed an active live conversation. Typed sends also
  did not stop ongoing speech.
- **Fix:** replay handlers now call `voice.stopSpeaking()` (aborts synthesis,
  releases audio and object URLs; in a live session moves to `paused`, otherwise
  to `idle`). `handleSend` in all three components calls
  `voice.stopSpeaking()` when `voice.isSpeaking` before submitting typed text.

### 3.3 Live voice state got stuck after TTS completion / stale refs

- **Finding:** in `useAssistantVoice.ts`:
  - server-TTS completion and browser `speechSynthesis` completion reset
    `isSpeaking`/`isPaused` but did not consistently settle `voiceState`
    (`Speaking` could remain after playback ended), and the server path could
    run completion logic twice;
  - unmute checked rendered state instead of live refs, allowing a capture
    restart while a turn was still in flight or speech was loading;
  - `synthesisAbortRef` could be cleared by a superseded request.
- **Fix:** both TTS paths now reset the voice state from `speaking`/`paused`
  (live: settle to `idle`/let the live turn continue; non-live: `idle`), the
  server `finish` is `settled`-guarded, `synthesisAbortRef` is cleared only when
  it is still the active controller, and `toggleMute` checks
  `isSpeakingRef`/`isLoadingSpeechRef`/`inFlightTurnRef`.

### 3.4 Recorder race: stale `MediaRecorder.onstop` could corrupt the next capture

- **Finding:** `finishRecorder()` stopped a recorder asynchronously; the
  `onstop` callback then unconditionally stopped media tracks, cleared timers
  and pushed shared audio chunks. When a new capture had already started (mute
  → unmute/relisten, interrupt), the old recorder's late `onstop` could tear
  down the new stream/timers or flush stale audio into the new turn.
- **Fix:** per-recorder local `chunks`, a `WeakSet<MediaRecorder>`
  `discardRecordersRef` marked by `finishRecorder(discard)`, and
  `isCurrent`/epoch checks in `onstop` and `ondataavailable`. Stale/discarded
  recorder events now only clear their own local data. Reproduced and verified
  by voice-audit scenario B2 (pending old `onstop` during new capture → new
  capture stays live and completes its turn; zero stale transcriptions).

### 3.5 Duplicate voice submissions and in-flight guard leaks

- **Finding:** a turn's `inFlightTurnRef` release in `finally` was not guarded
  by the session epoch, so a superseded turn could release the guard belonging
  to a newer turn; `confirmTranscript` lacked an in-flight check, so a fast
  double click could submit the reviewed transcript twice.
- **Fix:** `inFlightTurnRef` is released only when `epoch ===
  sessionEpochRef.current`; `confirmTranscript` returns early when
  `inFlightTurnRef.current` is true; `interrupt()` bumps the epoch and resets
  the guard so the next turn can start immediately while stale answers are
  discarded (`onInterruptAI` aborts the chat `AbortController`).

### 3.6 Voice-message recorder: async start races and unnecessary parallel recognition

- **Finding:** `useAssistantVoiceMessageRecorder` could start duplicate
  `getUserMedia` requests, leave a late-resolving stream/tracks alive after
  Cancel or unmount, or let a stale recorder `onstop` fire into a new recording.
  It also always started a parallel browser `SpeechRecognition` even when the
  server STT proxy was configured (duplicate recognition request).
- **Fix:** rewritten with `mountedRef`, `startingRef` busy guard, incrementing
  `startTokenRef` (late permission results release tracks and return),
  per-recorder chunks + `discardRecordersRef` + `isCurrent` `onstop` guard,
  error mapping, and unmount cleanup. New option
  `{ captureBrowserTranscript?: boolean }`; `AssistantVoiceMessage.tsx` passes
  `{ captureBrowserTranscript: !serverSttAvailable }`.

### 3.7 Expanded assistant readability over the homepage backdrop

- **Finding:** in expanded mode the assistant sits over the live homepage
  hero backdrop; in dark mode the conversation log was quite transparent and in
  light mode `html.light .assistant-panel-with-homepage-bg > [role="log"]` was
  `background: transparent !important`, letting hero copy compete with
  conversation text. Assistant bubbles and the light sidebar were also more
  translucent than ideal.
- **Fix (CSS only, `src/index.css`):**
  - dark expanded log: frosted veil
    `linear-gradient(180deg, rgba(6,10,22,0.44), rgba(6,10,22,0.6))` +
    `backdrop-filter: blur(10px) saturate(130%)`; helper/user bubble
    `rgba(11,18,34,0.96)`;
  - light expanded log: light veil
    `linear-gradient(180deg, rgba(248,250,252,0.66), rgba(241,245,249,0.76)) !important`
    + `blur(10px) saturate(130%)`; bubble `rgba(255,255,255,0.97)`;
    secondary bubble `rgba(255,255,255,0.96)`;
  - light sidebar: `rgba(255,255,255,0.96) → rgba(243,247,252,0.95)`.
- **Verification:** UI audit checks `expanded-panel-*`,
  `expanded-branding-*`, `expanded-top-left-*` at 1440×900, 820×1180, 390×844,
  360×740 in both themes, plus screenshot inspection
  (`assistant-expanded-1440x900-{dark,light}.png`,
  `chat-response-dark-1440x900.png`). Light-mode top-left corner is white, no
  black surfaces in light mode, UpToSkills logo/wordmark is unclipped in
  toolbar/sidebar/floating launcher in both themes.

### 3.8 Broken email validation regex in `resendVerification`

- **Finding:** `apiClient.resendVerification` used
  `/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/` (double-escaped inside a regex literal),
  which rejects valid emails such as `user@domain.com` because it matches a
  literal backslash. Register/login/forgot-password used the correct pattern.
- **Fix:** replaced with `/^[^\s@]+@[^\s@]+\.[^\s@]+$/`, matching the rest of
  the client. Covered by source assertion + invalid-email tests.

### 3.9 Flaky baseline tests stabilised without weakening assertions

- **Finding:** in full parallel runs, two baseline tests failed
  intermittently: the Interns OS AI-gateway test in
  `server/ai-gateway.test.ts` (registration does two scrypt derivations + HTTP
  round-trips; exceeded the 5 s default under fork contention) and Category 1 of
  `src/test/real-world-rag-and-auth-benchmark.test.ts` (first-call lazy index
  warm-up skewed the single-sample `< 50 ms` latency assertion).
- **Fix:** explicit `20_000` ms timeout on the gateway test; Category 1 now
  warms up once and asserts the median of three steady-state samples is
  `< 50 ms`. All original assertions remain.

### 3.10 Voice behaviour reviewed and verified as correct (no product change)

- State labels (`idle` → empty, `requesting_permission` → "Requesting mic…",
  `listening` → "Listening"/"Muted", `processing` → "Processing…",
  `ai_responding` → "AI responding…", `speaking` → "Speaking", `paused` →
  "Paused"/"Muted", `error` → "Voice error").
- Live loop with browser speech and with server STT + VAD, continuous
  conversation restart, 3-empty-turn cap, 12 s no-speech commit, 180 s / 25 MB
  limits.
- Pause/resume/stop playback, stop-speaking-pauses-loop, mute/unmute (mic
  indicator released), interrupt during AI responding or during speech loading,
  unsupported-browser note, permission denial / no device / busy device /
  recognition errors, cleanup on close/unmount/navigation.
- All of the above passed in the 92-check mocked voice browser audit; real
  hardware remains on the manual checklist.

## 4. What was verified in the UI/responsive/theme audit (105 checks)

`tools/ui-browser-audit.cjs`, run against the built frontend at
`http://127.0.0.1:4173` with `/api/**` mocked, in real Chrome 159:

- **4 viewports × 2 themes** (1440×900, 820×1180, 390×844, 360×740; dark and
  light): homepage renders; floating assistant launcher fits within viewport
  and uses the correct theme class/asset; expanded panel, sidebar, workspace
  branding, toolbar brand and toolbar controls render; on phones the sidebar is
  an overlay (closed → open → closed); top-left corner colour; no horizontal
  overflow; zero console/page errors.
- **Chat flow:** empty send disabled; submit shows typing/stop state; stop
  generation shows the stopped state; streamed response renders; copy action
  works (helper path) with clean console; regenerate re-submits; no console
  errors.
- **Route smokes (14 routes × 2 viewports):** `/`,
  `/intern-with-uptoskills`, `/leagues`, `/arena`, `/events`, `/ai-interview`,
  `/help`, `/blog`, `/login`, `/register`, `/privacy-policy`, `/verify`,
  `/assistant`, `/interns-os` (redirects to login when unauthenticated) — all
  load without page errors.

Visual evidence (screenshots in the temp `ui-audit` directory): home and
assistant in both themes at all four viewports, mobile sidebar open/closed,
chat response.

## 5. What the voice audit does and does not prove

- **Proves (mocked speech):** state machine, UI labels/controls, single backend
  submission, replay/replay-stop semantics, live-loop restart, interrupt
  discarding stale answers, error mapping and recovery, 3-empty-turn cap,
  server STT/TTS wiring (URLs, multipart/form, `{ text }`, audio blob playback),
  recorder race safety, voice-message composer flows, and resource cleanup
  (tracks, recorders, AudioContexts, object URLs, abort calls).
- **Does not prove:** real microphone capture, real browser/OS permission
  prompts, real speech-recognition accuracy or availability (Chrome's service
  needs network; Firefox lacks it), real TTS voices, real autoplay policies,
  real device switching, or behavior on deployed HTTPS origins with a real
  cross-origin API. Manual checklist: [VOICE_ASSISTANT.md](VOICE_ASSISTANT.md).

## 6. Deployment & production audit notes

- `vercel.json` was not modified. Live production currently behaves
  differently from it (see [DEPLOYMENT.md](DEPLOYMENT.md) section 1 and
  [KNOWN_ISSUES.md](KNOWN_ISSUES.md) item 1).
- Cloudflare Pages preview config added (`wrangler.toml`, `public/_redirects`,
  `public/_headers`, `.env.preview.example`). Built `dist/` verified to contain
  `_redirects` and `_headers`. **Not deployed** — no Cloudflare credentials.
- `vite.config.ts` reads `VITE_API_BASE_URL` from `process.env`; verified
  empirically that a `.env.preview` file alone does not embed the value, so the
  docs instruct setting the environment variable (shell or Cloudflare project
  settings).
- CORS on the existing server is allowlist-only (`CORS_ORIGINS`), with
  localhost allowed only outside production; preview origin must be added
  there explicitly (`https://uptoskills-frontend-preview.pages.dev` + any
  branch alias).

## 7. Regression tests added

`src/test/frontend-completion-regression.test.ts` (10 tests):

- `copyTextToClipboard`: async success, denied-without-DOM resolves `false`
  without throwing, hidden-textarea fallback, and source checks that all eight
  UI call sites import the helper instead of raw `navigator.clipboard`.
- Voice regressions: replay handlers call `voice.stopSpeaking()` and typed send
  stops speech; per-recorder chunks / `discardRecordersRef` / epoch guards /
  in-flight guard release / duplicate confirm guard / two TTS state-reset paths;
  recorder `captureBrowserTranscript` wiring and stale-start guards.
- Email validation regex + invalid-email rejection.
- Frosted conversation veil present in both themes (no `transparent !important`
  light rule).
- Cloudflare preview files (SPA fallback, preview-only headers with
  `microphone=(self)` and no CSP header, wrangler name/output dir, env example)
  and an assertion that `vercel.json` production hardening (CSP `connect-src`,
  `microphone=()`) is unchanged.

## 8. Remaining risks / follow-ups

Tracked in [KNOWN_ISSUES.md](KNOWN_ISSUES.md). Highest priority for the team:

1. Decide on and fix the live API (Vercel function build or a long-running API
   host), then set `CORS_ORIGINS` and cookie settings per origin.
2. Deploy the Cloudflare Pages preview with real credentials, verify headers /
   SPA fallback / API host in the bundle / CORS preflight, then run the manual
   real-device voice checklist on the deployed URL.
3. Configure server STT/TTS or accept browser-only voice (Chrome/Edge); note
   Firefox needs server STT for voice input.
4. Add ESLint + CI when the team is ready (not added here to avoid changing the
   toolchain beyond scope).
