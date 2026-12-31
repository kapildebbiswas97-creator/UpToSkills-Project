# Voice Assistant

Voice is wired through the existing assistant chat pipeline — the assistant
still calls `submitQuery` in `PublicAIAssistant.tsx` /
`InternsOSAIAssistant.tsx` / `InternsAssistantPage.tsx`, which uses local RAG
and the existing `/api/ai/chat/stream` and `/api/ai/audio/*` endpoints. No
speech endpoints were invented.

| File | Role |
|---|---|
| `src/hooks/useAssistantVoice.ts` | Live conversation loop, push-to-talk, browser/server STT & TTS, playback controls, mute, interrupt, error mapping, cleanup. |
| `src/hooks/useAssistantVoiceMessageRecorder.ts` | Voice-message recorder (`MediaRecorder`, pause/resume, preview blob, optional parallel browser transcript). |
| `src/components/ai/AssistantVoiceMessage.tsx` | Live voice bar, transcript review bar, voice-message composer UI. |
| `src/components/ai/PublicAIAssistant.tsx`, `InternsOSAIAssistant.tsx`, `src/pages/interns-os/InternsAssistantPage.tsx` | Wire the hook to the assistant (`scope: 'public' | 'interns_os'`), replay buttons, `onInterruptAI` (aborts the in-flight chat request), and `handleSend` (stops speech before a typed send). |
| `src/services/assistantAudio.ts` | Calls `/api/ai/audio/status`, `/api/ai/audio/transcriptions`, `/api/ai/audio/speech`, `/api/ai/audio/realtime`. |

## Speech path selection

`GET /api/ai/audio/status` returns `{ speech: { transcriptionConfigured, synthesisConfigured, realtimeAvailable, ... } }`.
The hook picks each direction independently:

| Capability | Server path (when configured) | Browser fallback |
|---|---|---|
| Speech → text | `MediaRecorder` + `POST /api/ai/audio/transcriptions?assistant=<scope>` (multipart `file`), live VAD via `AudioContext` analyser in live mode | Web Speech API `SpeechRecognition` / `webkitSpeechRecognition` (`continuous`, `interimResults`, `lang = navigator.language`); mic access verified with a short `getUserMedia` probe whose tracks are stopped immediately so recognition gets exclusive device access |
| Text → speech | `POST /api/ai/audio/speech?assistant=<scope>` `{ text }` → audio blob → `Audio` element with object URL | `window.speechSynthesis` (`SpeechSynthesisUtterance`), chunked at ~220 chars |
| Real-time transport | **Not available.** `POST /api/ai/audio/realtime` exists on the server and returns `501 realtime_voice_unavailable` with an explanatory message; the frontend does not fake it or open a direct provider connection. | — |

With zero configuration (the default), both server flags are `false` and the
assistant runs entirely on the browser Web Speech APIs where available.

Text is sanitised for speech (`prepareTextForSpeech`): fenced code blocks are
replaced with "Code snippet omitted.", markdown links keep their label, bare
URLs are removed, and markdown punctuation is stripped.

## State machine

`VoiceLifecycleState` (`useAssistantVoice.ts`) and its UI labels:

| State | Label | Meaning |
|---|---|---|
| `idle` | *(empty)* | Not in a voice turn. |
| `requesting_permission` | `Requesting mic…` | Waiting for `getUserMedia` / mic probe. |
| `listening` | `Listening` (or `Muted` when live + muted) | Browser recognition active, or live recorder + VAD active. |
| `processing` | `Processing…` | Server STT transcription request in flight. |
| `ai_responding` | `AI responding…` | Transcript sent to the assistant; waiting for the answer (local RAG and/or `/api/ai/chat/stream`). |
| `speaking` | `Speaking` | Server audio playback or browser speech synthesis in progress. |
| `paused` | `Paused` (or `Muted`) | Paused by user: playback stopped, muted, empty-turn cap reached, or error cleared while live. |
| `error` | `Voice error` | Actionable `voiceError` text shown inline. |

The live bar offers: **Mute/Unmute**, **Pause playback / Resume playback** (when
speaking), **Stop AI speech** (speaking), **Interrupt AI response and speak**
(`ai_responding` or `speaking`), **Resume conversation** (`paused` / `error`),
**End voice conversation**.

## Live conversation loop

1. `startLive(handler)` (Start voice conversation) increments the session epoch,
   resets per-session flags, and calls `startTurnCapture(epoch)`.
2. **Server STT path:** requests mic via `verifyMicrophoneAccess` (uses echo
   cancellation/noise suppression/auto-gain, falls back to `{ audio: true }` on
   `OverconstrainedError`; a late stream after cancel/unmount is stopped and
   discarded). Creates a `MediaRecorder` (`audio/webm;codecs=opus` →
   `audio/webm` → `audio/mp4`), records in 400 ms timeslices, enforces a 25 MB
   byte cap and a 180 s max duration. In live mode a 120 ms VAD tick computes
   RMS on the analyser; speech is considered ended after `SILENCE_COMMIT_MS =
   1450` ms of silence; if no speech is heard at all for
   `IDLE_NO_SPEECH_MS = 12000` ms the turn is committed (empty).
3. **Browser path:** `getUserMedia` probe → tracks stopped → new
   `SpeechRecognition`; interim results are shown live; a 1450 ms silence timer
   (2200 ms for non-live) after the latest result finalises the turn; 12 s with
   no result finalises as empty; 180 s hard cap.
4. `processRecognizedTurn(transcript, epoch)`:
   - Empty transcript in live mode → counts toward
     `MAX_CONSECUTIVE_EMPTY_LIVE_TURNS = 3`; after 3 consecutive empty turns the
     session goes to `paused` with "No speech was detected. Click Resume
     conversation when you are ready to speak." (prevents infinite listen
     loops). Otherwise retries capture after 350 ms.
   - Live mode → `inFlightTurnRef` guard → `ai_responding` → `await handler(clean)`
     → `speak(answer, undefined, epoch)` → after speech completes and the epoch
     is still current, restarts listening after 300 ms (continuous
     conversation). If speech is stopped/paused, the loop stays `paused` until
     **Resume conversation**.
   - Non-live mode → puts the transcript into the editable review bar instead of
     sending it.
5. `confirmTranscript()` sends the reviewed/edited draft once (`inFlightTurnRef`
   guard; second click while in flight is ignored), speaks the answer with the
   same epoch, then returns to `idle`.

## Controls and interrupt semantics

| Action | Hook call | Effect |
|---|---|---|
| Pause playback | `pausePlayback()` | Pauses the `Audio` element or `speechSynthesis`; state `paused`. Live session stays open. |
| Resume playback | `resumePlayback()` | Resumes audio / synthesis; state `speaking`. |
| Stop AI speech | `stopSpeaking()` | Aborts synthesis fetch, releases audio, revokes object URL, cancels `speechSynthesis`, resets speaking flags. In a live session → `paused` (loop does not restart until **Resume conversation**); otherwise → `idle`. Used by message replay buttons and by `handleSend` before a typed send — it never ends the live session. |
| Interrupt AI response and speak | `interrupt()` | Increments epoch, releases `inFlightTurnRef`, calls `onInterruptAI()` (component aborts the chat `AbortController`), aborts synthesis, releases audio, clears processing/speaking flags, un-mutes and restarts capture immediately in live mode (or `idle`). A stale answer from the superseded epoch is never spoken. |
| Mute / Unmute | `toggleMute()` | Mute: stops timers, browser recognition, recorder (discarded), media tracks; state `paused`, label `Muted`. Unmute: restarts capture only when no turn is in flight, nothing is speaking, and no speech is loading. |
| Resume conversation | `resumeConversation()` | If paused while speaking, resumes playback; otherwise clears mute/empty-turn count and starts a fresh capture at a new epoch. |
| End voice conversation | `stop()` | Ends live mode and tears everything down: bumps epoch, clears timers, aborts browser recognition, discards recorder, aborts transcription/synthesis requests, stops tracks, releases audio, resets all flags to `idle`. |
| Discard transcript | `discardTranscript()` | Clears the review draft/interim/error. |

## Voice message composer

`AssistantVoiceMessage.tsx` uses `useAssistantVoiceMessageRecorder({ captureBrowserTranscript: !serverSttAvailable })`:

- **Server STT available:** records with `MediaRecorder` only; on send it POSTs
  the blob to `/api/ai/audio/transcriptions` and sends the returned text to the
  assistant.
- **Browser STT only:** starts a parallel `SpeechRecognition` so the transcript
  can be pre-filled and edited before sending; if no transcript was captured,
  the user types/edits it.
- Pause/resume toggles the recorder; **Preview** stops the mic, releases tracks,
  and plays the recorded blob from an object URL; **Send** releases the mic
  first; **Cancel** discards the recording and cleans up tracks/recognition.
- A busy guard (`startingRef`) prevents duplicate `getUserMedia` calls; a start
  token + `mountedRef` guard rejects a permission prompt that resolves after
  Cancel or unmount (late tracks are stopped). Stale recorder `onstop` events are
  ignored via `discardRecordersRef` + `isCurrent`.

## Hardening guarantees (covered by regression tests + mocked browser audit)

- **No duplicate submissions:** `inFlightTurnRef` guard in live turns and
  `confirmTranscript`; `finally` only releases the guard when the epoch is still
  current; assistant `submitQuery` also guards with `isTypingRef`.
- **No multiple mic listeners / recorders:** starting a capture tears down any
  previous recorder (marked discarded), recognizes, timers and tracks first;
  per-recorder local `chunks` plus `WeakSet<MediaRecorder>`
  `discardRecordersRef` ensure a late `onstop`/`ondataavailable` from an old
  recorder can never flush into or tear down the new capture (verified by
  scenario B2).
- **No repeated playback / stuck state:** each speech playback has a token and
  abort controller; `releaseAudio()` resolves any pending playback promise with
  `false` and revokes object URLs; `speak()` resets `voiceState` from
  `speaking`/`paused` to `idle` in non-live mode (or settles the live turn) on
  completion and error for both server TTS and browser `speechSynthesis`.
- **No infinite listening loop:** 3 consecutive empty live turns → `paused`;
  speech playback that completes false/aborted → `paused`; timers always check
  epoch and live/muted refs before restarting capture.
- **No audio leaks / background recording:** `stop()`, mute, errors, and
  component unmount (useEffect cleanup) clear timers, abort recognition,
  discard the recorder, abort transcription/synthesis fetches, stop all
  `MediaStreamTrack`s, and release audio elements + object URLs;
  late-resolving `getUserMedia` streams are stopped and ignored (verified by
  scenarios D1–D3).

## Error handling

| Condition | User-visible message |
|---|---|
| `NotAllowedError` / `SecurityError` / `PermissionDeniedError` | "Microphone permission was denied. Allow microphone access in browser settings and try again." |
| `NotFoundError` / `DevicesNotFoundError` or zero audio tracks | "No microphone was detected. Connect an audio input device and try again." |
| `NotReadableError` / `TrackStartError` | "The microphone is busy in another application. Close other audio apps and try again." |
| `AbortError` | "Microphone initialization was interrupted. Please try again." |
| Recognition `not-allowed` / `service-not-allowed` | "Microphone permission was denied. Allow microphone access in browser settings." (live mode ends) |
| Recognition `audio-capture` | "Microphone audio capture failed. Check your microphone connection." (live mode ends) |
| Recognition `network` | "Speech recognition network connection was interrupted. Please try again." |
| No speech (non-live or 3 live empty turns) | "No speech was detected…" (error in push-to-talk, `paused` in live mode) |
| Server TTS HTTP error / invalid audio | Backend error message or "The speech provider returned an empty or unsupported audio response." → `error` |
| Blocked autoplay (`audio.play()` rejects) | "Audio playback was blocked by the browser." → `error` |
| Server transcription error (HTTP / 429 / 501) | Backend error message → `error`, no chat request is made |
| Speech unavailable | Inline note, e.g. "Speech recognition is unavailable in this browser. Configure SPEECH_STT_BASE_URL or use Chrome/Edge for browser voice input." Start button hidden and mic disabled. |

## Browser support

| Browser | Browser STT (default) | Server STT (`SPEECH_STT_BASE_URL` + MediaRecorder) | Browser TTS | Notes |
|---|---|---|---|---|
| Chrome desktop (incl. 159 on Windows, used for audits) | Yes (`webkitSpeechRecognition`; relies on Google speech service and needs network) | Yes (`audio/webm;codecs=opus`) | Yes | Primary supported target. |
| Edge (Chromium) | Yes | Yes | Yes | Expected to behave like Chrome. |
| Chrome on Android | Yes | Yes | Yes | Expected; touch controls are responsive in the layout audit. |
| Firefox | No (`SpeechRecognition` not exposed by default) | Yes (`audio/webm;codecs=opus`) | Yes | Without server STT the UI shows the unavailable note and keeps text chat working. |
| Safari (macOS/iOS) | `webkitSpeechRecognition` exists but behaviour/permissions vary by version | Partial (`audio/mp4` is offered as a mimeType fallback) | Yes | Not verified on a real device in this work. |

Non-negotiable platform requirements for the microphone:

- **Secure context:** `getUserMedia` and `SpeechRecognition` only work on
  `https://` origins or `http://localhost` / `http://127.0.0.1`.
- **Permissions-Policy:** the document must allow microphone for itself. The
  Cloudflare preview `public/_headers` sets
  `Permissions-Policy: camera=(), microphone=(self), geolocation=(), payment=(), usb=()`.
  `vercel.json` production currently sets `microphone=()` (untouched by this
  work); the API's own `Permissions-Policy: microphone=()` only applies to API
  responses and does not block the page.
- **Cross-origin API:** if the frontend and API are on different origins, the
  API must list the frontend origin in `CORS_ORIGINS` and allow credentials, and
  the page must not have a CSP `connect-src` that excludes the API.

## Verification status — read carefully

**Automated (`tools/voice-browser-audit.cjs`) — 92/92 checks PASS, run in real
Chromium 159 against the built `dist` served at `http://127.0.0.1:4173`, with
the microphone, `MediaRecorder`, `SpeechRecognition`, `speechSynthesis`, `Audio`,
`AudioContext`, and all `/api/**` endpoints MOCKED.** It does **not** prove real
hardware or real speech-recognition accuracy. Scenarios:

- **A. Browser speech APIs (41 checks):** A1 live loop (idle → requesting
  permission → listening → interim transcript → single backend request →
  speaking → auto-restart listening → end cleanup), A2 interrupt while AI is
  responding (stale answer never spoken), A3 pause/resume/stop/mute/unmute/
  interrupt while speaking, A4 non-live transcript review + duplicate confirm
  click + replay TTS returning to idle, A5 denial/no-mic/busy errors, recovery,
  recognition `not-allowed`/`audio-capture`/`network`, 3-empty-turn cap and
  resume.
- **B. Server STT/TTS path (37 checks):** B1 live recorder + VAD pipeline →
  transcription → chat → speech → continuous loop for a second turn, B2 stale
  recorder `onstop` race during mute/relisten, B3 server TTS pause/resume/stop/
  interrupt, B4 TTS HTTP error, audio play rejection, transcription HTTP error,
  interrupt while speech is loading, B5 voice-message composer (denial, busy,
  record/pause/resume, preview, send with server STT).
- **C. Voice-message recorder with browser STT (6 checks):** parallel
  recognition, pause/resume, prefilled transcript + mic released, edit & send
  without transcription request, cancel cleanup.
- **D. Resource cleanup (6 checks):** close while permission prompt pending,
  composer unmount while permission pending, SPA navigation unmount during live
  session — zero active tracks/recorders/AudioContexts afterwards.
- **E. Unsupported browser (2 checks):** no `SpeechRecognition`, no server STT →
  unavailable note, start hidden, mic disabled, text chat usable.

**Not verified (must be done manually on real devices):** real microphone
capture, real browser permission prompts and OS-level denial, real
recognition accuracy/latency, real TTS voices, real autoplay policy, real
`Audio`/`AudioContext` output, real cross-origin mic on the deployed Cloudflare
URL, Firefox/Safari/mobile behaviour. Treat voice as **implemented and
mock-verified**, not hardware-verified.

## Manual real-device verification checklist

Run on the deployed preview URL (or `https://localhost` tunnel) in Chrome/Edge,
plus at least one check in Firefox and Safari if available. Record
Pass/Fail/Blocked for each step — do not skip the "Blocked" outcome.

1. **Availability:** open the public assistant with the API reachable and
   `/api/ai/audio/status` returning `transcriptionConfigured:false,
   synthesisConfigured:false`. Expect "Start voice conversation" visible in
   Chrome/Edge; in Firefox expect the unavailable note (unless server STT is
   configured) with text chat still working.
2. **Permission prompt:** click Start. Expect the browser's real mic prompt; UI
   shows "Requesting mic…". Deny → expect the permission-denied message, state
   "Voice error", no recording indicator, and no browser tab mic icon remaining.
3. **Allow + speak:** allow the mic and say "what is UpToSkills". Expect live
   interim transcript while speaking; the interim clears and "AI responding…"
   appears; only one user message is added to the chat; the answer text appears
   and is spoken; the label returns to "Listening" after speech finishes.
4. **Continuous second turn:** without clicking anything, ask a second question.
   Expect it to be captured, submitted once, and answered again; each answer
   spoken once (no double playback).
5. **Pause / resume playback:** while speaking, click Pause (audio stops, state
   "Paused") then Resume (audio continues). Verify in DevTools → Media that no
   extra audio element exists.
6. **Stop AI speech:** while speaking, click Stop AI speech. Expect audio to
   stop immediately, label "Paused", no automatic re-listen until you click
   Resume conversation.
7. **Interrupt:** ask a long question, then click "Interrupt AI response and
   speak" while "AI responding…". Expect the answer generation to stop (chat
   shows stopped/empty rather than a stale answer), no stale answer spoken, mic
   restarts to "Listening" immediately, and typing while speaking stops speech.
8. **Mute / unmute:** click Mute while listening → label "Muted"; the browser
   tab's mic-in-use indicator must disappear. Click Unmute → capture restarts
   and speaking works.
9. **Empty-turn cap:** click Start and stay silent. Expect retries then
   "Paused" with the "No speech was detected…" message after about 3 attempts;
   no infinite restart loop; mic indicator gone.
10. **End conversation:** click End voice conversation during listening and
    during speaking. Expect chip gone, state idle, mic indicator gone; nothing
    is submitted afterwards.
11. **Push-to-talk review:** click the mic (non-live), say a sentence, wait for
    it to stop, edit the draft, click send once (double-click quickly — only one
    chat message). Expect the reply spoken and state returning to idle.
12. **Replay button:** after a text answer, click "Play assistant response
    audio" (spoken once), click again while speaking (stops, returns to idle).
13. **Voice message composer (no server STT):** click the voice-message button,
    record, pause/resume, preview, edit the pre-filled transcript, send. Verify
    mic indicator disappears after recording stops and during preview/send.
14. **Voice message composer (server STT configured):** with
    `SPEECH_STT_BASE_URL` set on the API, record and send. Verify the network
    panel shows `POST /api/ai/audio/transcriptions?assistant=public` returning
    `{ success: true, text }`, no parallel browser recognition request, and the
    transcript is sent to chat.
15. **Server TTS:** with `SPEECH_TTS_BASE_URL` set, verify
    `POST /api/ai/audio/speech?assistant=public` returns audio, playback has
    pause/resume/stop, and stopping revokes the object URL.
16. **Cleanup:** while the permission prompt is open, close the assistant and
    navigate to another route; after allowing/denying, verify no mic indicator
    and no console errors. Repeat for the voice-message composer.
17. **Unavailable / offline:** block `/api/ai/audio/status` (or go offline) and
    verify text chat still works and voice falls back or shows an honest error
    without crashing.
18. **Unsupported browser:** open in a browser without `SpeechRecognition` and
    without server STT; verify the unavailable note, hidden Start button,
    disabled mic, and working text chat.
