# AI and RAG Integration

**Status:** Server gateway and token streaming are implemented. Local Ollama
streaming was exercised against `qwen3:4b`; no remote or paid AI provider was
configured. PostgreSQL and speech services were not available for live tests.
The Vercel deployment is a static frontend and does not host these API routes.

## Architecture

```text
Browser assistant UI
  -> POST /api/ai/chat/stream (same origin or VITE_API_BASE_URL)
    -> server/ai/router.ts
      -> provider adapters in server/ai/providers.ts
        -> GLM / Gemini / Groq / OpenRouter / Ollama
  -> if no provider is configured or all fail
    -> local grounded RAG fallback in src/services/ai/ragEngine.ts
```

Provider keys are read only by the server. The browser never receives a
provider key. The frontend bundle has no direct provider endpoint or credential.

## Provider priority

`AI_PROVIDER_ORDER` controls the order. The default is:

```env
AI_PROVIDER_ORDER=glm,gemini,groq,openrouter,ollama
```

Only providers with valid configuration are attempted. The router applies:

- Per-provider timeout (`AI_REQUEST_TIMEOUT_MS`, default 15000 ms).
- Bounded retry per provider.
- Cooldown after provider failures.
- Fallback to the next configured provider.
- Truthful attempt reporting; it never fabricates a successful provider call.

## Provider configuration

### Zhipu GLM (primary)

```env
GLM_API_KEY=
GLM_MODEL=glm-4-flash
GLM_BASE_URL=https://open.bigmodel.cn/api/paas/v4
```

`GLM-4-Flash` is intended for free-tier use. Verify current quotas and terms
with the provider before production.

### Google Gemini (optional fallback)

```env
GEMINI_API_KEY=
GEMINI_MODEL=gemini-2.0-flash
```

### Groq (optional free tier)

```env
GROQ_API_KEY=
GROQ_MODEL=llama-3.3-70b-versatile
GROQ_BASE_URL=https://api.groq.com/openai/v1
```

### OpenRouter (free models only)

```env
OPENROUTER_API_KEY=
OPENROUTER_MODEL=meta-llama/llama-3.3-70b-instruct:free
```

The server rejects an OpenRouter model that does not end in `:free` so a
configuration mistake cannot start a paid request.

### Ollama (local or private server)

```env
OLLAMA_BASE_URL=
OLLAMA_MODEL=llama3.2
OLLAMA_API_KEY=
```

A Vercel-hosted frontend cannot reach a developer's `localhost`. Use Ollama only
for local development or a private server reachable by the API host.

## API endpoints

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/ai/status` | Configured providers, cooldowns, counters, last error |
| `GET` | `/api/ai/providers` | Provider capabilities and configuration state |
| `POST` | `/api/ai/chat/stream` | Server-sent-event token stream through the gateway |
| `POST` | `/api/ai/chat` | Non-streaming compatibility endpoint |
| `GET/PUT` | `/api/ai/conversations` | Authenticated PostgreSQL conversation sync |
| `GET/POST` | `/api/ai/documents` | Authenticated upload and list of extracted documents |
| `GET/DELETE` | `/api/ai/documents/:id` | Owner-scoped document access/deletion |
| `GET` | `/api/ai/audio/status` | Reports configured transcription and synthesis services |
| `POST` | `/api/ai/audio/transcriptions` | Server-side audio upload and transcription |
| `POST` | `/api/ai/audio/speech` | Server-side speech synthesis |
| `GET/POST` | `/api/ai/agent/runs` | Owner-scoped agent history and Interns OS read-only task run |

The streaming endpoint emits `token`, then a final `done` record with provider,
model, evidence and timing metadata. Provider keys stay server-side. The
streaming adapters cover Gemini, OpenAI-compatible providers and Ollama; adapters
without streaming support return one completed text chunk.

## Documents, voice, and agent execution

Private documents require an authenticated session and PostgreSQL. The upload size limit is 8 MB. PDF, DOCX, XLSX, PPTX, TXT, Markdown, CSV and supported image formats are extracted server-side; image OCR uses the packaged English Tesseract model. Legacy DOC/PPT conversion requires LibreOffice (`soffice`) or `LIBREOFFICE_PATH`. Upload bytes are not retained: extracted text and metadata are stored. Interns OS documents are scoped to the authenticated user's intern assistant. Chat accepts up to three ready, owned document IDs and includes their text as untrusted context. Authenticated users can list, select and delete previous uploads. Extracted text and metadata remain until user deletion or account deletion (foreign-key cascade).

Audio routes require compatible STT/TTS services. Configure local OpenAI-compatible endpoints with `SPEECH_STT_BASE_URL` and `SPEECH_TTS_BASE_URL`. Remote hosts are rejected unless `SPEECH_ALLOW_REMOTE=true`. Recording sends audio for transcription; users review and edit the transcript before sending. Live voice loops through transcription, grounded chat and configured synthesis. No browser speech synthesis is presented as provider-backed service. No STT/TTS service is configured in the current environment.

The registered agent tools include read-only listing of the signed-in intern's tasks and requests, plus submitting task proof. The model's JSON plan is schema validated and tool names are allow-listed. Read-only queries run automatically with the session's intern ID. Task-proof submission enters `approval_required` and waits for a different administrator. The approval screen shows requester, objective, exact arguments and consequences. Approval is bound to a canonical hash of the arguments, expires after 15 minutes, and is single-use; task update, approval decision, journal and final result are written in one PostgreSQL transaction. Rejection cancels the run without executing the action. Current steps persist running/completed/failed journal states. The UI polls pending approvals every 15 seconds; active agent runs do not stream progress to the browser. Cancellation, replay/recovery of interrupted runs and general purpose write actions are not implemented. PostgreSQL and an AI provider are required for execution.
Example request:

```json
{
  "assistant": "public",
  "messages": [
    { "role": "user", "content": "How do I prepare for a frontend interview?" }
  ],
  "evidence": []
}
```

Example success response:

```json
{
  "success": true,
  "data": {
    "text": "...",
    "providerId": "glm",
    "providerName": "Zhipu GLM",
    "model": "glm-4-flash",
    "mode": "cloud",
    "latencyMs": 1234
  }
}
```

If no provider is configured, the API returns `503` with code `no_provider`. The
frontend can then use its local grounded RAG answer and label it as local, rather
than presenting a fake provider result.

## RAG

The repository contains two layers:

1. **Local lexical RAG** in `src/services/ai/ragEngine.ts`:
   - Built-in knowledge documents.
   - Role/audience filtering.
   - TF-IDF-style ranking.
   - Used by the browser when the server gateway is unavailable.
2. **Server knowledge table** `knowledge_documents`:
   - Audience-scoped documents (`public`, `interns_os`, `shared`, `admin`).
   - Admin ingestion UI exists in the frontend.
   - Server-side retrieval and embedding/indexing are not production-complete.

Production RAG ingestion, embeddings, vector indexing, and evaluation are not
part of the completed scope. Do not claim they are live.

## Security rules

- Never put a provider key in a `VITE_` variable.
- Never call a provider directly from browser code.
- Do not log full prompts containing personal data.
- Validate and bound message count, message size, and total input size.
- Keep the free-tier policy: OpenRouter must use `:free` models.
- Treat provider output as untrusted text; render it through the safe markdown
  renderer.

## Verification

Without credentials:

```powershell
curl.exe http://localhost:5000/api/ai/status
curl.exe http://localhost:5000/api/ai/providers
```

The response should show `configured: false` and a clear configuration error,
not a fabricated healthy state.

With credentials, run a controlled single request and record:

- Provider and model used.
- Latency.
- Whether the response came from the provider or the local fallback.
- Any quota or rate-limit error.

## Known limitations

- Real PDF, Office and image fixture files were not available for full-format extraction tests. Unit coverage checks text/CSV processing and invalid signatures. Verify each format with real files in a configured local environment. DOC/PPT conversion also requires LibreOffice.

- No remote GLM, Gemini, Groq, or OpenRouter request has been verified. A local
  Ollama streaming request has been verified.
- PostgreSQL migration, restart persistence, cross-account isolation, and the approval transaction have not been live-tested here because no PostgreSQL server is available. Configure PostgreSQL and run the server to apply `server/db/schema.sql` before end-to-end verification.
- Provider-backed speech-to-text/text-to-speech has not been live-tested because no speech service is configured.
- The deployed Vercel site cannot call `/api/ai/*` because the API is not hosted
  there. See `docs/DEPLOYMENT.md`.
- Rate limits and cooldowns are process-local.
- Evidence supplied by the client is validated for shape but is not
  cryptographically signed.
