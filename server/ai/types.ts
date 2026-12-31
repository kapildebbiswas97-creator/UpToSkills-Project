/**
 * Provider-independent AI contracts used by the server-side AI gateway.
 * No API keys or provider-specific shapes cross this boundary.
 */

export type AssistantScope = 'public' | 'interns_os';
export type ProviderMode = 'cloud' | 'local';

export interface AIMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface AIUsage {
  inputTokens?: number;
  outputTokens?: number;
}

export interface ProviderCapabilities {
  streaming: boolean;
  structuredOutput: boolean;
  toolCalling: boolean;
  embeddings: boolean;
  contextWindow: number;
  maxOutputTokens: number;
}

export interface ProviderConfig {
  id: string;
  name: string;
  model: string;
  mode: ProviderMode;
  freeTier: boolean;
  capabilities: ProviderCapabilities;
}

export interface ProviderChatRequest {
  messages: AIMessage[];
  system?: string;
  maxTokens?: number;
  temperature?: number;
  signal?: AbortSignal;
}

export interface ProviderChatResult {
  text: string;
  providerId: string;
  providerName: string;
  model: string;
  mode: ProviderMode;
  usage?: AIUsage;
  latencyMs: number;
}

export interface ProviderAdapter {
  readonly config: ProviderConfig;
  /** True only when all required configuration is present and valid. */
  isConfigured(): boolean;
  /** Human-readable reason when isConfigured() is false. Never contains secrets. */
  configurationError(): string | null;
  chat(request: ProviderChatRequest): Promise<ProviderChatResult>;
  /** Streams actual provider tokens when supported. */
  chatStream?(request: ProviderChatRequest, onToken: (token: string) => void): Promise<ProviderChatResult>;
}

export class ProviderError extends Error {
  public readonly providerId: string;
  public readonly code: string;
  public readonly status?: number;
  public readonly retryable: boolean;
  public readonly retryAfterSeconds?: number;

  constructor(options: {
    providerId: string;
    message: string;
    code: string;
    status?: number;
    retryable: boolean;
    retryAfterSeconds?: number;
  }) {
    super(options.message);
    this.name = 'ProviderError';
    this.providerId = options.providerId;
    this.code = options.code;
    this.status = options.status;
    this.retryable = options.retryable;
    this.retryAfterSeconds = options.retryAfterSeconds;
  }
}

export interface ProviderRuntimeStatus {
  id: string;
  name: string;
  model: string;
  mode: ProviderMode;
  configured: boolean;
  freeTier: boolean;
  capabilities: ProviderCapabilities;
  configurationError?: string;
  cooldownRemainingMs: number;
  requestCount: number;
  successCount: number;
  failureCount: number;
  lastSuccessAt?: string;
  lastError?: {
    code: string;
    at: string;
  };
}

export interface AIAttempt {
  providerId: string;
  providerName: string;
  model: string;
  outcome: 'success' | 'error' | 'skipped';
  code?: string;
  status?: number;
  latencyMs?: number;
}

export interface AIChatOutcome {
  ok: boolean;
  result?: ProviderChatResult;
  attempts: AIAttempt[];
  errorCode?: string;
  errorMessage?: string;
}
