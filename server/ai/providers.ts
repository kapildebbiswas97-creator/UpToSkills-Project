/**
 * Free-tier and local AI provider adapters.
 *
 * Policy:
 * - Only providers that are explicitly configured through server environment
 *   variables are usable.
 * - OpenRouter is restricted to `:free` models so a configuration mistake
 *   cannot silently create paid usage.
 * - Every request has a bounded timeout. No adapter retries on its own; the
 *   router owns bounded retry and fallback.
 */

import {
  AIMessage,
  ProviderAdapter,
  ProviderCapabilities,
  ProviderChatRequest,
  ProviderChatResult,
  ProviderConfig,
  ProviderError
} from './types';

const DEFAULT_TIMEOUT_MS = Number(process.env.AI_REQUEST_TIMEOUT_MS) > 0
  ? Number(process.env.AI_REQUEST_TIMEOUT_MS)
  : 15_000;

const MAX_ERROR_MESSAGE = 300;

function sanitizeMessage(value: unknown): string {
  if (typeof value !== 'string') return 'Provider request failed.';
  return value.replace(/\s+/g, ' ').trim().slice(0, MAX_ERROR_MESSAGE) || 'Provider request failed.';
}

function requestTimeoutMs(): number {
  return Math.min(Math.max(DEFAULT_TIMEOUT_MS, 1_000), 60_000);
}

function parseRetryAfter(header: string | null): number | undefined {
  if (!header) return undefined;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds > 0) return Math.ceil(seconds);
  const date = Date.parse(header);
  if (Number.isFinite(date)) return Math.max(1, Math.ceil((date - Date.now()) / 1000));
  return undefined;
}

interface JsonResponse {
  data: any;
  response: Response;
}

async function postJson(
  providerId: string,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  externalSignal?: AbortSignal
): Promise<JsonResponse> {
  const controller = new AbortController();
  let timedOut = false;
  let externallyAborted = false;

  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, requestTimeoutMs());

  const onAbort = () => {
    externallyAborted = true;
    controller.abort();
  };
  externalSignal?.addEventListener('abort', onAbort, { once: true });

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: controller.signal
    });

    const raw = await response.text();
    let data: any = null;
    try {
      data = raw ? JSON.parse(raw) : null;
    } catch {
      data = null;
    }

    return { data, response };
  } catch (error) {
    if (externallyAborted) {
      throw new ProviderError({
        providerId,
        message: 'The client cancelled the AI request.',
        code: 'aborted',
        retryable: false
      });
    }
    if (timedOut) {
      throw new ProviderError({
        providerId,
        message: `The provider did not respond within ${requestTimeoutMs()} ms.`,
        code: 'timeout',
        retryable: true
      });
    }
    throw new ProviderError({
      providerId,
      message: 'The provider could not be reached.',
      code: 'network_error',
      retryable: true
    });
  } finally {
    clearTimeout(timeout);
    externalSignal?.removeEventListener('abort', onAbort);
  }
}

async function postStreaming(
  providerId: string,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  externalSignal: AbortSignal | undefined,
  onToken: (token: string) => void,
  extractToken: (event: any) => string,
  isComplete: (event: any) => boolean,
  extractUsage: (event: any) => { inputTokens?: number; outputTokens?: number } | undefined = () => undefined
): Promise<{ text: string; usage?: { inputTokens?: number; outputTokens?: number }; latencyMs: number }> {
  const controller = new AbortController();
  let timedOut = false;
  const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, requestTimeoutMs());
  const onAbort = () => controller.abort();
  if (externalSignal?.aborted) controller.abort();
  else externalSignal?.addEventListener('abort', onAbort, { once: true });

  const startedAt = Date.now();
  let text = '';
  let usage: { inputTokens?: number; outputTokens?: number } | undefined;
  let completed = false;
  let buffer = '';
  const consumeLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith(':')) return;
    const payload = trimmed.startsWith('data:') ? trimmed.slice(5).trim() : trimmed;
    if (!payload || payload === '[DONE]') return;
    let event: any;
    try { event = JSON.parse(payload); } catch { return; }
    const delta = extractToken(event);
    if (delta) { text += delta; onToken(delta); }
    if (isComplete(event)) completed = true;
    usage = extractUsage(event) || usage;
  };

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream, application/x-ndjson', ...headers },
      body: JSON.stringify(body),
      signal: controller.signal
    });
    if (!response.ok) {
      const raw = await response.text();
      let data: any;
      try { data = raw ? JSON.parse(raw) : null; } catch { data = null; }
      throwForHttpError(providerId, response, data);
    }
    if (!response.body) throw new ProviderError({ providerId, message: 'Provider returned no streaming response body.', code: 'empty_stream', retryable: true });

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';
      lines.forEach(consumeLine);
    }
    buffer += decoder.decode();
    if (buffer.trim()) consumeLine(buffer);
    if (!completed) throw new ProviderError({ providerId, message: 'The provider stream ended before a completion marker.', code: 'stream_interrupted', retryable: true });
    if (!text.trim()) throw new ProviderError({ providerId, message: 'Provider returned an empty response.', code: 'empty_response', retryable: false });
    return { text: text.trim(), usage, latencyMs: Date.now() - startedAt };
  } catch (error) {
    if (error instanceof ProviderError) throw error;
    if (externalSignal?.aborted) throw new ProviderError({ providerId, message: 'The client cancelled the AI request.', code: 'aborted', retryable: false });
    if (timedOut) throw new ProviderError({ providerId, message: `The provider did not respond within ${requestTimeoutMs()} ms.`, code: 'timeout', retryable: true });
    throw new ProviderError({ providerId, message: 'The provider streaming connection failed.', code: 'network_error', retryable: true });
  } finally {
    clearTimeout(timeout);
    externalSignal?.removeEventListener('abort', onAbort);
  }
}

function throwForHttpError(providerId: string, response: Response, data: any): void {
  if (response.ok) return;

  const providerMessage = sanitizeMessage(
    data?.error?.message ?? data?.error ?? data?.message ?? `HTTP ${response.status}`
  );

  let code = 'provider_error';
  let retryable = response.status >= 500;

  if (response.status === 401 || response.status === 403) {
    code = 'auth_error';
    retryable = false;
  } else if (response.status === 404) {
    code = 'model_not_found';
    retryable = false;
  } else if (response.status === 429) {
    code = 'rate_limited';
    retryable = true;
  } else if (response.status >= 400 && response.status < 500) {
    code = 'invalid_request';
    retryable = false;
  }

  throw new ProviderError({
    providerId,
    message: providerMessage,
    code,
    status: response.status,
    retryable,
    retryAfterSeconds: parseRetryAfter(response.headers.get('retry-after'))
  });
}

function normalizeMessages(messages: AIMessage[]): AIMessage[] {
  return messages
    .filter(message => message && typeof message.content === 'string' && message.content.trim().length > 0)
    .map(message => ({
      role: message.role === 'assistant' ? 'assistant' as const : 'user' as const,
      content: message.content.trim()
    }));
}

function parseUsage(data: any, inputKey: string, outputKey: string): { inputTokens?: number; outputTokens?: number } | undefined {
  const input = data?.[inputKey];
  const output = data?.[outputKey];
  if (typeof input !== 'number' && typeof output !== 'number') return undefined;
  return {
    inputTokens: typeof input === 'number' ? input : undefined,
    outputTokens: typeof output === 'number' ? output : undefined
  };
}

// ---------------------------------------------------------------------------
// Google Gemini (free tier)
// ---------------------------------------------------------------------------

export class GeminiProvider implements ProviderAdapter {
  public readonly config: ProviderConfig;
  private readonly apiKey: string;

  constructor(env: NodeJS.ProcessEnv = process.env) {
    this.apiKey = (env.GEMINI_API_KEY || env.GOOGLE_API_KEY || '').trim();
    this.config = {
      id: 'gemini',
      name: 'Google Gemini',
      model: (env.GEMINI_MODEL || 'gemini-2.0-flash').trim(),
      mode: 'cloud',
      freeTier: true,
      capabilities: {
        streaming: true,
        structuredOutput: false,
        toolCalling: false,
        embeddings: false,
        contextWindow: 1_000_000,
        maxOutputTokens: 1024
      }
    };
  }

  public isConfigured(): boolean {
    return this.apiKey.length > 0 && this.config.model.length > 0;
  }

  public configurationError(): string | null {
    if (!this.apiKey) return 'GEMINI_API_KEY is not configured.';
    return null;
  }

  public async chat(request: ProviderChatRequest): Promise<ProviderChatResult> {
    if (!this.isConfigured()) {
      throw new ProviderError({
        providerId: this.config.id,
        message: this.configurationError() || 'Gemini is not configured.',
        code: 'not_configured',
        retryable: false
      });
    }

    const messages = normalizeMessages(request.messages);
    if (messages.length === 0) {
      throw new ProviderError({
        providerId: this.config.id,
        message: 'At least one chat message is required.',
        code: 'invalid_request',
        retryable: false
      });
    }

    const startedAt = Date.now();
    const body: Record<string, unknown> = {
      contents: messages.map(message => ({
        role: message.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: message.content }]
      })),
      generationConfig: {
        temperature: typeof request.temperature === 'number' ? request.temperature : 0.4,
        maxOutputTokens: Math.min(
          typeof request.maxTokens === 'number' ? request.maxTokens : 700,
          this.config.capabilities.maxOutputTokens
        )
      }
    };

    if (request.system) {
      body.systemInstruction = { parts: [{ text: request.system }] };
    }

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.config.model)}:generateContent`;
    const { data, response } = await postJson(
      this.config.id,
      endpoint,
      { 'x-goog-api-key': this.apiKey },
      body,
      request.signal
    );

    throwForHttpError(this.config.id, response, data);

    const candidate = data?.candidates?.[0];
    const parts = candidate?.content?.parts;
    const text = Array.isArray(parts)
      ? parts.map((part: any) => (typeof part?.text === 'string' ? part.text : '')).join('').trim()
      : '';

    if (!text) {
      throw new ProviderError({
        providerId: this.config.id,
        message: candidate?.finishReason === 'SAFETY'
          ? 'Gemini blocked the response for safety reasons.'
          : 'Gemini returned an empty response.',
        code: candidate?.finishReason === 'SAFETY' ? 'content_blocked' : 'empty_response',
        retryable: false
      });
    }

    return {
      text,
      providerId: this.config.id,
      providerName: this.config.name,
      model: this.config.model,
      mode: this.config.mode,
      usage: parseUsage(data?.usageMetadata, 'promptTokenCount', 'candidatesTokenCount'),
      latencyMs: Date.now() - startedAt
    };
  }

  public async chatStream(request: ProviderChatRequest, onToken: (token: string) => void): Promise<ProviderChatResult> {
    if (!this.isConfigured()) throw new ProviderError({ providerId: this.config.id, message: this.configurationError() || 'Gemini is not configured.', code: 'not_configured', retryable: false });
    const messages = normalizeMessages(request.messages);
    if (messages.length === 0) throw new ProviderError({ providerId: this.config.id, message: 'At least one chat message is required.', code: 'invalid_request', retryable: false });
    const body: Record<string, unknown> = {
      contents: messages.map(message => ({ role: message.role === 'assistant' ? 'model' : 'user', parts: [{ text: message.content }] })),
      generationConfig: { temperature: typeof request.temperature === 'number' ? request.temperature : 0.4, maxOutputTokens: Math.min(typeof request.maxTokens === 'number' ? request.maxTokens : 700, this.config.capabilities.maxOutputTokens) }
    };
    if (request.system) body.systemInstruction = { parts: [{ text: request.system }] };
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.config.model)}:streamGenerateContent?alt=sse`;
    const streamed = await postStreaming(this.config.id, url, { 'x-goog-api-key': this.apiKey }, body, request.signal, onToken,
      event => Array.isArray(event?.candidates?.[0]?.content?.parts) ? event.candidates[0].content.parts.map((part: any) => typeof part?.text === 'string' ? part.text : '').join('') : '',
      event => typeof event?.candidates?.[0]?.finishReason === 'string' && event.candidates[0].finishReason.length > 0,
      event => parseUsage(event?.usageMetadata, 'promptTokenCount', 'candidatesTokenCount'));
    return { ...streamed, providerId: this.config.id, providerName: this.config.name, model: this.config.model, mode: this.config.mode };
  }
}

// ---------------------------------------------------------------------------
// OpenAI-compatible providers (Groq, OpenRouter)
// ---------------------------------------------------------------------------

interface OpenAICompatibleOptions {
  id: string;
  name: string;
  endpoint: string;
  model: string;
  apiKey: string;
  extraHeaders?: Record<string, string>;
}

class OpenAICompatibleProvider implements ProviderAdapter {
  public readonly config: ProviderConfig;
  private readonly apiKey: string;
  private readonly endpoint: string;
  private readonly extraHeaders: Record<string, string>;
  private readonly configError: string | null;

  constructor(options: OpenAICompatibleOptions, configError: string | null = null) {
    this.apiKey = options.apiKey;
    this.endpoint = options.endpoint;
    this.extraHeaders = options.extraHeaders || {};
    this.configError = configError;
    this.config = {
      id: options.id,
      name: options.name,
      model: options.model,
      mode: 'cloud',
      freeTier: true,
      capabilities: {
        streaming: true,
        structuredOutput: false,
        toolCalling: false,
        embeddings: false,
        contextWindow: 128_000,
        maxOutputTokens: 1024
      }
    };
  }

  public isConfigured(): boolean {
    return this.apiKey.length > 0 && this.configError === null;
  }

  public configurationError(): string | null {
    return this.configError;
  }

  public async chat(request: ProviderChatRequest): Promise<ProviderChatResult> {
    if (!this.isConfigured()) {
      throw new ProviderError({
        providerId: this.config.id,
        message: this.configurationError() || `${this.config.name} is not configured.`,
        code: 'not_configured',
        retryable: false
      });
    }

    const messages = normalizeMessages(request.messages);
    if (messages.length === 0) {
      throw new ProviderError({
        providerId: this.config.id,
        message: 'At least one chat message is required.',
        code: 'invalid_request',
        retryable: false
      });
    }

    const payloadMessages = request.system
      ? [{ role: 'system', content: request.system }, ...messages]
      : messages;

    const startedAt = Date.now();
    const { data, response } = await postJson(
      this.config.id,
      this.endpoint,
      {
        Authorization: `Bearer ${this.apiKey}`,
        ...this.extraHeaders
      },
      {
        model: this.config.model,
        messages: payloadMessages,
        temperature: typeof request.temperature === 'number' ? request.temperature : 0.4,
        max_tokens: Math.min(
          typeof request.maxTokens === 'number' ? request.maxTokens : 700,
          this.config.capabilities.maxOutputTokens
        ),
        stream: false
      },
      request.signal
    );

    throwForHttpError(this.config.id, response, data);

    const text = typeof data?.choices?.[0]?.message?.content === 'string'
      ? data.choices[0].message.content.trim()
      : '';

    if (!text) {
      throw new ProviderError({
        providerId: this.config.id,
        message: `${this.config.name} returned an empty response.`,
        code: 'empty_response',
        retryable: false
      });
    }

    return {
      text,
      providerId: this.config.id,
      providerName: this.config.name,
      model: this.config.model,
      mode: this.config.mode,
      usage: parseUsage(data?.usage, 'prompt_tokens', 'completion_tokens'),
      latencyMs: Date.now() - startedAt
    };
  }

  public async chatStream(request: ProviderChatRequest, onToken: (token: string) => void): Promise<ProviderChatResult> {
    if (!this.isConfigured()) throw new ProviderError({ providerId: this.config.id, message: this.configurationError() || `${this.config.name} is not configured.`, code: 'not_configured', retryable: false });
    const messages = normalizeMessages(request.messages);
    if (messages.length === 0) throw new ProviderError({ providerId: this.config.id, message: 'At least one chat message is required.', code: 'invalid_request', retryable: false });
    const payloadMessages = request.system ? [{ role: 'system', content: request.system }, ...messages] : messages;
    const streamed = await postStreaming(this.config.id, this.endpoint, { Authorization: `Bearer ${this.apiKey}`, ...this.extraHeaders }, {
      model: this.config.model,
      messages: payloadMessages,
      temperature: typeof request.temperature === 'number' ? request.temperature : 0.4,
      max_tokens: Math.min(typeof request.maxTokens === 'number' ? request.maxTokens : 700, this.config.capabilities.maxOutputTokens),
      stream: true
    }, request.signal, onToken,
    event => typeof event?.choices?.[0]?.delta?.content === 'string' ? event.choices[0].delta.content : '',
    event => typeof event?.choices?.[0]?.finish_reason === 'string' && event.choices[0].finish_reason.length > 0,
    event => parseUsage(event?.usage, 'prompt_tokens', 'completion_tokens'));
    return { ...streamed, providerId: this.config.id, providerName: this.config.name, model: this.config.model, mode: this.config.mode };
  }
}

export function createGroqProvider(env: NodeJS.ProcessEnv = process.env): ProviderAdapter {
  return new OpenAICompatibleProvider({
    id: 'groq',
    name: 'Groq',
    endpoint: (env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1').replace(/\/+$/, '') + '/chat/completions',
    model: (env.GROQ_MODEL || 'llama-3.3-70b-versatile').trim(),
    apiKey: (env.GROQ_API_KEY || '').trim()
  });
}

export function createOpenRouterProvider(env: NodeJS.ProcessEnv = process.env): ProviderAdapter {
  const model = (env.OPENROUTER_MODEL || 'meta-llama/llama-3.3-70b-instruct:free').trim();
  const configError = !model.endsWith(':free')
    ? 'OPENROUTER_MODEL must use a :free model to preserve the zero-cost policy.'
    : null;

  return new OpenAICompatibleProvider({
    id: 'openrouter',
    name: 'OpenRouter',
    endpoint: 'https://openrouter.ai/api/v1/chat/completions',
    model,
    apiKey: (env.OPENROUTER_API_KEY || '').trim(),
    extraHeaders: {
      'HTTP-Referer': env.PUBLIC_APP_URL || 'https://uptoskills-recreation.vercel.app',
      'X-Title': 'UpToSkills AI'
    }
  }, configError);
}

// ---------------------------------------------------------------------------
// Zhipu GLM (OpenAI-compatible)
// ---------------------------------------------------------------------------
// GLM-4-Flash is the recommended default because it is available on Zhipu's
// free tier. The provider is OpenAI-compatible, so the existing adapter covers
// it without provider-specific request/response handling.

export function createGlmProvider(env: NodeJS.ProcessEnv = process.env): ProviderAdapter {
  const baseUrl = (env.GLM_BASE_URL || 'https://open.bigmodel.cn/api/paas/v4').trim().replace(/\/+$/, '');
  const model = (env.GLM_MODEL || 'glm-4-flash').trim();
  const apiKey = (env.GLM_API_KEY || env.ZHIPU_API_KEY || '').trim();

  let configError: string | null = null;
  if (!apiKey) configError = 'GLM_API_KEY is not configured.';
  try {
    const parsed = new URL(baseUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      configError = 'GLM_BASE_URL must use http or https.';
    }
  } catch {
    configError = 'GLM_BASE_URL is not a valid URL.';
  }

  return new OpenAICompatibleProvider({
    id: 'glm',
    name: 'Zhipu GLM',
    endpoint: `${baseUrl}/chat/completions`,
    model,
    apiKey
  }, configError);
}

// ---------------------------------------------------------------------------
// Ollama (local inference)
// ---------------------------------------------------------------------------

export class OllamaProvider implements ProviderAdapter {
  public readonly config: ProviderConfig;
  private readonly baseUrl: string;
  private readonly apiKey: string;

  constructor(env: NodeJS.ProcessEnv = process.env) {
    this.baseUrl = (env.OLLAMA_BASE_URL || '').trim().replace(/\/+$/, '');
    this.apiKey = (env.OLLAMA_API_KEY || '').trim();
    this.config = {
      id: 'ollama',
      name: 'Ollama (local)',
      model: (env.OLLAMA_MODEL || 'llama3.2').trim(),
      mode: 'local',
      freeTier: true,
      capabilities: {
        streaming: true,
        structuredOutput: false,
        toolCalling: false,
        embeddings: false,
        contextWindow: 32_768,
        maxOutputTokens: 1024
      }
    };
  }

  public isConfigured(): boolean {
    if (!this.baseUrl) return false;
    try {
      const parsed = new URL(this.baseUrl);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      return false;
    }
  }

  public configurationError(): string | null {
    if (!this.baseUrl) return 'OLLAMA_BASE_URL is not configured.';
    try {
      const parsed = new URL(this.baseUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return 'OLLAMA_BASE_URL must use http or https.';
      }
      return null;
    } catch {
      return 'OLLAMA_BASE_URL is not a valid URL.';
    }
  }

  public async chat(request: ProviderChatRequest): Promise<ProviderChatResult> {
    if (!this.isConfigured()) {
      throw new ProviderError({
        providerId: this.config.id,
        message: this.configurationError() || 'Ollama is not configured.',
        code: 'not_configured',
        retryable: false
      });
    }

    const messages = normalizeMessages(request.messages);
    if (messages.length === 0) {
      throw new ProviderError({
        providerId: this.config.id,
        message: 'At least one chat message is required.',
        code: 'invalid_request',
        retryable: false
      });
    }

    const payloadMessages = request.system
      ? [{ role: 'system', content: request.system }, ...messages]
      : messages;

    const startedAt = Date.now();
    const headers: Record<string, string> = {};
    if (this.apiKey) headers.Authorization = `Bearer ${this.apiKey}`;

    const { data, response } = await postJson(
      this.config.id,
      `${this.baseUrl}/api/chat`,
      headers,
      {
        model: this.config.model,
        messages: payloadMessages,
        stream: false,
      think: false,
        options: {
          temperature: typeof request.temperature === 'number' ? request.temperature : 0.4,
          num_predict: Math.min(
            typeof request.maxTokens === 'number' ? request.maxTokens : 700,
            this.config.capabilities.maxOutputTokens
          )
        }
      },
      request.signal
    );

    throwForHttpError(this.config.id, response, data);

    const text = typeof data?.message?.content === 'string' ? data.message.content.trim() : '';
    if (!text) {
      throw new ProviderError({
        providerId: this.config.id,
        message: 'Ollama returned an empty response.',
        code: 'empty_response',
        retryable: false
      });
    }

    return {
      text,
      providerId: this.config.id,
      providerName: this.config.name,
      model: this.config.model,
      mode: this.config.mode,
      usage: parseUsage(data, 'prompt_eval_count', 'eval_count'),
      latencyMs: Date.now() - startedAt
    };
  }

  public async chatStream(request: ProviderChatRequest, onToken: (token: string) => void): Promise<ProviderChatResult> {
    if (!this.isConfigured()) throw new ProviderError({ providerId: this.config.id, message: this.configurationError() || 'Ollama is not configured.', code: 'not_configured', retryable: false });
    const messages = normalizeMessages(request.messages);
    if (messages.length === 0) throw new ProviderError({ providerId: this.config.id, message: 'At least one chat message is required.', code: 'invalid_request', retryable: false });
    const payloadMessages = request.system ? [{ role: 'system', content: request.system }, ...messages] : messages;
    const headers: Record<string, string> = {};
    if (this.apiKey) headers.Authorization = `Bearer ${this.apiKey}`;
    const streamed = await postStreaming(this.config.id, `${this.baseUrl}/api/chat`, headers, {
      model: this.config.model,
      messages: payloadMessages,
      stream: true,
      think: false,
      options: { temperature: typeof request.temperature === 'number' ? request.temperature : 0.4, num_predict: Math.min(typeof request.maxTokens === 'number' ? request.maxTokens : 700, this.config.capabilities.maxOutputTokens) }
    }, request.signal, onToken,
    event => typeof event?.message?.content === 'string' ? event.message.content : '',
    event => event?.done === true,
    event => parseUsage(event, 'prompt_eval_count', 'eval_count'));
    return { ...streamed, providerId: this.config.id, providerName: this.config.name, model: this.config.model, mode: this.config.mode };
  }
}

export function createDefaultProviders(env: NodeJS.ProcessEnv = process.env): ProviderAdapter[] {
  const providers: ProviderAdapter[] = [
    createGlmProvider(env),
    new GeminiProvider(env),
    createGroqProvider(env),
    createOpenRouterProvider(env),
    new OllamaProvider(env)
  ];

  const requestedOrder = (env.AI_PROVIDER_ORDER || '')
    .split(',')
    .map(id => id.trim().toLowerCase())
    .filter(Boolean);

  if (requestedOrder.length === 0) return providers;

  const rank = new Map(requestedOrder.map((id, index) => [id, index]));
  return [...providers].sort((a, b) => {
    const aRank = rank.has(a.config.id) ? rank.get(a.config.id)! : Number.MAX_SAFE_INTEGER;
    const bRank = rank.has(b.config.id) ? rank.get(b.config.id)! : Number.MAX_SAFE_INTEGER;
    return aRank - bRank;
  });
}
