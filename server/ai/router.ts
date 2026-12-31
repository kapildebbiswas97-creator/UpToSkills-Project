/**
 * AI router: provider selection, bounded retry, cooldowns, fallback, and
 * truthful runtime reporting.
 *
 * The router never fabricates an answer. If no provider succeeds it returns an
 * explicit failure so the caller can use the local grounded engine or show an
 * honest unavailable state.
 */

import {
  AIAttempt,
  AIChatOutcome,
  AIMessage,
  ProviderAdapter,
  ProviderChatRequest,
  ProviderError,
  ProviderRuntimeStatus,
  ProviderChatResult
} from './types';
import { createDefaultProviders } from './providers';

const MAX_MESSAGES = 20;
const MAX_MESSAGE_CHARS = 6_000;
const MAX_TOTAL_MESSAGE_CHARS = 24_000;
const MAX_SYSTEM_CHARS = 20_000;

export interface AIRouterOptions {
  maxRetriesPerProvider?: number;
  maxTotalAttempts?: number;
  retryDelayMs?: number;
}

interface ProviderStats {
  requestCount: number;
  successCount: number;
  failureCount: number;
  lastSuccessAt?: string;
  lastErrorCode?: string;
  lastErrorAt?: string;
  cooldownUntil?: number;
}

function toProviderError(providerId: string, error: unknown): ProviderError {
  if (error instanceof ProviderError) return error;
  const message = error instanceof Error && error.message
    ? error.message
    : 'Unknown provider failure.';
  return new ProviderError({
    providerId,
    message,
    code: 'provider_error',
    retryable: false
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export class AIRouter {
  private readonly providers: ProviderAdapter[];
  private readonly stats = new Map<string, ProviderStats>();
  private readonly maxRetriesPerProvider: number;
  private readonly maxTotalAttempts: number;
  private readonly retryDelayMs: number;

  constructor(providers: ProviderAdapter[] = createDefaultProviders(), options: AIRouterOptions = {}) {
    this.providers = providers;
    this.maxRetriesPerProvider = Math.min(Math.max(options.maxRetriesPerProvider ?? 1, 0), 2);
    this.maxTotalAttempts = Math.min(Math.max(options.maxTotalAttempts ?? 6, 1), 10);
    this.retryDelayMs = Math.max(options.retryDelayMs ?? 250, 0);

    for (const provider of providers) {
      this.stats.set(provider.config.id, {
        requestCount: 0,
        successCount: 0,
        failureCount: 0
      });
    }
  }

  public configuredCount(): number {
    return this.providers.filter(provider => provider.isConfigured()).length;
  }

  public listStatus(now = Date.now()): ProviderRuntimeStatus[] {
    return this.providers.map(provider => {
      const stats = this.stats.get(provider.config.id) || {
        requestCount: 0,
        successCount: 0,
        failureCount: 0
      };
      const configurationError = provider.configurationError() || undefined;

      return {
        id: provider.config.id,
        name: provider.config.name,
        model: provider.config.model,
        mode: provider.config.mode,
        configured: provider.isConfigured(),
        freeTier: provider.config.freeTier,
        capabilities: provider.config.capabilities,
        configurationError,
        cooldownRemainingMs: stats.cooldownUntil ? Math.max(0, stats.cooldownUntil - now) : 0,
        requestCount: stats.requestCount,
        successCount: stats.successCount,
        failureCount: stats.failureCount,
        lastSuccessAt: stats.lastSuccessAt,
        lastError: stats.lastErrorCode && stats.lastErrorAt
          ? { code: stats.lastErrorCode, at: stats.lastErrorAt }
          : undefined
      };
    });
  }

  public async chat(request: ProviderChatRequest): Promise<AIChatOutcome> {
    const validationError = this.validateRequest(request);
    if (validationError) {
      return { ok: false, attempts: [], errorCode: validationError };
    }

    const configured = this.providers.filter(provider => provider.isConfigured());
    if (configured.length === 0) {
      return {
        ok: false,
        attempts: [],
        errorCode: 'no_provider',
        errorMessage: 'No AI provider is configured on the server. Set a free-tier or local provider environment variable.'
      };
    }

    const attempts: AIAttempt[] = [];
    const now = Date.now();
    const available = configured.filter(provider => {
      const stats = this.stats.get(provider.config.id);
      return !stats?.cooldownUntil || stats.cooldownUntil <= now;
    });

    if (available.length === 0) {
      for (const provider of configured) {
        attempts.push({
          providerId: provider.config.id,
          providerName: provider.config.name,
          model: provider.config.model,
          outcome: 'skipped',
          code: 'cooldown'
        });
      }
      return {
        ok: false,
        attempts,
        errorCode: 'providers_cooling',
        errorMessage: 'All configured AI providers are cooling down after recent failures. Try again shortly.'
      };
    }

    const promptChars = (request.system?.length || 0) +
      request.messages.reduce((sum, message) => sum + message.content.length, 0);

    let totalAttempts = 0;
    let retryableFailureSeen = false;

    outer:
    for (const provider of configured) {
      const stats = this.stats.get(provider.config.id)!;
      if (stats.cooldownUntil && stats.cooldownUntil > Date.now()) {
        attempts.push({
          providerId: provider.config.id,
          providerName: provider.config.name,
          model: provider.config.model,
          outcome: 'skipped',
          code: 'cooldown'
        });
        continue;
      }

      // Conservative character budget (~3 chars per token) so oversized
      // prompts are skipped rather than sent and rejected upstream.
      if (promptChars > provider.config.capabilities.contextWindow * 3) {
        attempts.push({
          providerId: provider.config.id,
          providerName: provider.config.name,
          model: provider.config.model,
          outcome: 'skipped',
          code: 'context_too_large'
        });
        continue;
      }

      for (let retry = 0; retry <= this.maxRetriesPerProvider; retry++) {
        if (totalAttempts >= this.maxTotalAttempts) break outer;
        totalAttempts += 1;
        stats.requestCount += 1;

        try {
          const result: ProviderChatResult = await provider.chat(request);
          stats.successCount += 1;
          stats.lastSuccessAt = new Date().toISOString();
          stats.cooldownUntil = undefined;
          attempts.push({
            providerId: result.providerId,
            providerName: result.providerName,
            model: result.model,
            outcome: 'success',
            latencyMs: result.latencyMs
          });
          return { ok: true, result, attempts };
        } catch (error) {
          const providerError = toProviderError(provider.config.id, error);
          stats.failureCount += 1;
          stats.lastErrorCode = providerError.code;
          stats.lastErrorAt = new Date().toISOString();

          if (providerError.code === 'rate_limited') {
            stats.cooldownUntil = Date.now() + (providerError.retryAfterSeconds ?? 60) * 1000;
          } else if (providerError.code === 'auth_error') {
            stats.cooldownUntil = Date.now() + 5 * 60 * 1000;
          } else if (providerError.retryable) {
            stats.cooldownUntil = Date.now() + 15 * 1000;
          }

          attempts.push({
            providerId: provider.config.id,
            providerName: provider.config.name,
            model: provider.config.model,
            outcome: 'error',
            code: providerError.code,
            status: providerError.status
          });

          if (!providerError.retryable) break;
          retryableFailureSeen = true;

          if (retry < this.maxRetriesPerProvider && totalAttempts < this.maxTotalAttempts) {
            if (this.retryDelayMs > 0) await sleep(this.retryDelayMs * (retry + 1));
            continue;
          }
          break;
        }
      }
    }

    return {
      ok: false,
      attempts,
      errorCode: retryableFailureSeen ? 'providers_unavailable' : 'providers_failed',
      errorMessage: 'All configured AI providers failed or are unavailable. No answer was generated.'
    };
  }

  public async chatStream(request: ProviderChatRequest, onToken: (token: string) => void): Promise<AIChatOutcome> {
    const validationError = this.validateRequest(request);
    if (validationError) return { ok: false, attempts: [], errorCode: validationError, errorMessage: 'The chat request is invalid.' };
    const configured = this.providers.filter(provider => provider.isConfigured());
    if (configured.length === 0) return { ok: false, attempts: [], errorCode: 'no_provider', errorMessage: 'No AI provider is configured on the server. Configure a local or free-tier provider.' };
    const now = Date.now();
    const available = configured.filter(provider => {
      const stats = this.stats.get(provider.config.id);
      return !stats?.cooldownUntil || stats.cooldownUntil <= now;
    });
    if (!available.length) return { ok: false, attempts: configured.map(provider => ({ providerId: provider.config.id, providerName: provider.config.name, model: provider.config.model, outcome: 'skipped' as const, code: 'cooldown' })), errorCode: 'providers_cooling', errorMessage: 'All configured AI providers are cooling down. Try again shortly.' };
    const promptChars = (request.system?.length || 0) + request.messages.reduce((sum, message) => sum + message.content.length, 0);
    const attempts: AIAttempt[] = [];
    for (const provider of configured) {
      const stats = this.stats.get(provider.config.id)!;
      if (stats.cooldownUntil && stats.cooldownUntil > Date.now()) continue;
      if (promptChars > provider.config.capabilities.contextWindow * 3) {
        attempts.push({ providerId: provider.config.id, providerName: provider.config.name, model: provider.config.model, outcome: 'skipped', code: 'context_too_large' });
        continue;
      }
      stats.requestCount += 1;
      let emitted = false;
      try {
        const result = provider.chatStream
          ? await provider.chatStream(request, token => { emitted = true; onToken(token); })
          : await provider.chat(request).then(value => { emitted = true; onToken(value.text); return value; });
        stats.successCount += 1;
        stats.lastSuccessAt = new Date().toISOString();
        stats.cooldownUntil = undefined;
        attempts.push({ providerId: result.providerId, providerName: result.providerName, model: result.model, outcome: 'success', latencyMs: result.latencyMs });
        return { ok: true, result, attempts };
      } catch (error) {
        const providerError = toProviderError(provider.config.id, error);
        stats.failureCount += 1;
        stats.lastErrorCode = providerError.code;
        stats.lastErrorAt = new Date().toISOString();
        if (providerError.code === 'rate_limited') stats.cooldownUntil = Date.now() + (providerError.retryAfterSeconds ?? 60) * 1000;
        else if (providerError.code === 'auth_error') stats.cooldownUntil = Date.now() + 5 * 60 * 1000;
        else if (providerError.retryable) stats.cooldownUntil = Date.now() + 15 * 1000;
        attempts.push({ providerId: provider.config.id, providerName: provider.config.name, model: provider.config.model, outcome: 'error', code: emitted ? 'stream_interrupted' : providerError.code, status: providerError.status });
        // Once output is visible it is unsafe to switch models and append a different answer.
        if (emitted) return { ok: false, attempts, errorCode: 'stream_interrupted', errorMessage: 'The provider stream stopped before the response completed.' };
        if (!providerError.retryable) continue;
      }
    }
    return { ok: false, attempts, errorCode: 'providers_unavailable', errorMessage: 'All configured streaming providers failed. No answer was generated.' };
  }

  private validateRequest(request: ProviderChatRequest): string | null {
    if (!request || !Array.isArray(request.messages) || request.messages.length === 0) {
      return 'invalid_messages';
    }
    if (request.messages.length > MAX_MESSAGES) {
      return 'too_many_messages';
    }

    let total = 0;
    for (const message of request.messages as AIMessage[]) {
      if (!message || (message.role !== 'user' && message.role !== 'assistant')) {
        return 'invalid_message_role';
      }
      if (typeof message.content !== 'string' || message.content.trim().length === 0) {
        return 'empty_message';
      }
      if (message.content.length > MAX_MESSAGE_CHARS) {
        return 'message_too_long';
      }
      total += message.content.length;
    }

    if (total > MAX_TOTAL_MESSAGE_CHARS) return 'conversation_too_long';
    if (request.system && request.system.length > MAX_SYSTEM_CHARS) return 'system_prompt_too_long';
    return null;
  }
}

export function createDefaultAIRouter(): AIRouter {
  return new AIRouter(createDefaultProviders());
}
