# AI model selection backend requirement

The current `/api/ai/status` response exposes configured providers and their
models, but `/api/ai/chat/stream` has no supported provider/model selection
field and the server router does not accept a provider/model override. A frontend
model selector must therefore not be presented as switching live models until
the following contract is implemented.

## Chat request

Add one optional field to the existing `/api/ai/chat/stream` JSON request:

- `providerId`: configured provider identifier, for example `gemini`, `groq`, or
  `openrouter`.
- `model` may be omitted. If it is supplied, it must be validated against the
  allowlisted models for that provider.

The request should remain backward compatible: when neither field is supplied,
the existing provider order and fallback behavior should remain unchanged.

## Status response

Continue returning provider `id`, `name`, `model`, `configured`, `mode`, and
availability/cooldown information. Do not return credentials or secrets.

## Router behavior

- Select the requested configured provider before fallback.
- Reject unknown or unconfigured provider IDs safely.
- Reject unconfigured or disallowed models safely.
- Preserve conversation history and streaming behavior.
- Report the provider/model actually used in the existing streaming `done`
  event and non-streaming response.

## Frontend follow-up

After this contract exists, add a persisted selector that:

- shows only configured and currently available providers/models;
- disables unavailable or cooling-down choices with a clear reason;
- preserves conversation history when switching;
- applies the preference to subsequent requests only;
- handles unsupported or rejected selections with server-provided errors.
