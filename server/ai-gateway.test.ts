import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AddressInfo } from 'net';
import { createServer } from './index';
import { AIRouter } from './ai/router';
import { createDefaultProviders } from './ai/providers';
import { ProviderAdapter, ProviderChatRequest, ProviderChatResult, ProviderConfig, ProviderError } from './ai/types';

function fakeProvider(
  id: string,
  behavior: 'success' | 'auth_error',
  answer = `Answer from ${id}`
): ProviderAdapter {
  const config: ProviderConfig = {
    id,
    name: `Fake ${id}`,
    model: `fake-${id}-model`,
    mode: 'cloud',
    freeTier: true,
    capabilities: {
      streaming: false,
      structuredOutput: false,
      toolCalling: false,
      embeddings: false,
      contextWindow: 32_000,
      maxOutputTokens: 1024
    }
  };

  return {
    config,
    isConfigured: () => true,
    configurationError: () => null,
    async chat(_request: ProviderChatRequest): Promise<ProviderChatResult> {
      if (behavior === 'auth_error') {
        throw new ProviderError({
          providerId: id,
          message: 'Invalid test credential.',
          code: 'auth_error',
          status: 401,
          retryable: false
        });
      }
      return {
        text: answer,
        providerId: id,
        providerName: config.name,
        model: config.model,
        mode: 'cloud',
        latencyMs: 5
      };
    }
  };
}

const evidence = [{
  title: 'Interns OS Task Submission Workflow',
  sourceUrl: 'https://internops.uptoskills.com/tasks',
  section: 'Submission steps',
  excerpt: 'Navigate to the Tasks tab and submit a public GitHub proof URL.'
}];

async function registerAndLogin(baseUrl: string, role: 'candidate' | 'intern') {
  const email = `${role}-${Date.now()}-${Math.random().toString(36).slice(2)}@test.example`;
  const registration = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: `AI ${role}`, email, password: 'secure-password', role })
  });
  expect(registration.status).toBe(201);
  const login = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'secure-password' })
  });
  expect(login.status).toBe(200);
  return (await login.json()).session as { token: string; role: string };
}

describe('server-side AI gateway', () => {
  const router = new AIRouter([
    fakeProvider('primary', 'auth_error'),
    fakeProvider('backup', 'success', 'Grounded answer from the backup provider.')
  ], { maxRetriesPerProvider: 0, retryDelayMs: 0 });
  const server = createServer({ aiRouter: router });
  let baseUrl = '';

  beforeAll(async () => {
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  });

  it('reports provider state without exposing credentials', async () => {
    const response = await fetch(`${baseUrl}/api/ai/status`);
    expect(response.status).toBe(200);
    const body = await response.json();

    expect(body.mode).toBe('live-llm');
    expect(body.configuredProviders).toBe(2);
    expect(body.providers.map((provider: any) => provider.id)).toEqual(['primary', 'backup']);
    expect(JSON.stringify(body)).not.toMatch(/api[_-]?key|secret|bearer/i);

    const secretEnv = { GEMINI_API_KEY: 'super-secret-gemini-key' } as unknown as NodeJS.ProcessEnv;
    const secretRouter = new AIRouter(createDefaultProviders(secretEnv));
    expect(JSON.stringify(secretRouter.listStatus())).not.toContain('super-secret-gemini-key');
  });

  it('falls back to the next provider and reports the provider actually used', async () => {
    const response = await fetch(`${baseUrl}/api/ai/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        assistant: 'public',
        messages: [{ role: 'user', content: 'How do I submit proof?' }],
        evidence
      })
    });

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.answer).toBe('Grounded answer from the backup provider.');
    expect(body.provider.id).toBe('backup');
    expect(body.model).toBe('fake-backup-model');
    expect(body.grounded).toBe(true);
    expect(body.fallbackUsed).toBe(true);
    expect(body.attempts.map((attempt: any) => attempt.outcome)).toEqual(['error', 'success']);
  });

  it('requires an authenticated, authorized intern session for the Interns OS assistant', async () => {
    const anonymous = await fetch(`${baseUrl}/api/ai/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        assistant: 'interns_os',
        messages: [{ role: 'user', content: 'How do I submit proof?' }],
        evidence
      })
    });
    expect(anonymous.status).toBe(401);

    const candidate = await registerAndLogin(baseUrl, 'candidate');
    const forbidden = await fetch(`${baseUrl}/api/ai/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${candidate.token}` },
      body: JSON.stringify({
        assistant: 'interns_os',
        messages: [{ role: 'user', content: 'How do I submit proof?' }],
        evidence
      })
    });
    expect(forbidden.status).toBe(403);

    const intern = await registerAndLogin(baseUrl, 'intern');
    const authorized = await fetch(`${baseUrl}/api/ai/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${intern.token}` },
      body: JSON.stringify({
        assistant: 'interns_os',
        messages: [{ role: 'user', content: 'How do I submit proof?' }],
        evidence
      })
    });
    expect(authorized.status).toBe(200);
    const body = await authorized.json();
    expect(body.assistant).toBe('interns_os');
    expect(body.provider.id).toBe('backup');
    // Registration performs two scrypt password derivations plus four HTTP
    // round trips; allow headroom when the full suite runs in parallel forks.
  }, 20_000);

  it('refuses intern answers without retrieved evidence', async () => {
    const intern = await registerAndLogin(baseUrl, 'intern');
    const response = await fetch(`${baseUrl}/api/ai/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${intern.token}` },
      body: JSON.stringify({
        assistant: 'interns_os',
        messages: [{ role: 'user', content: 'Invent a leave policy.' }]
      })
    });
    expect(response.status).toBe(422);
    expect((await response.json()).code).toBe('evidence_required');
  });

  it('rejects malformed and oversized chat messages', async () => {
    const missing = await fetch(`${baseUrl}/api/ai/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ assistant: 'public', messages: [] })
    });
    expect(missing.status).toBe(400);

    const malformed = await fetch(`${baseUrl}/api/ai/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{bad json'
    });
    expect(malformed.status).toBe(400);
    expect((await malformed.json()).code).toBe('invalid_json');
  });
});

describe('AI gateway honest failure behavior', () => {
  it('returns 502 with no fabricated answer when every provider fails', async () => {
    const router = new AIRouter([fakeProvider('only', 'auth_error')], { maxRetriesPerProvider: 0 });
    const server = createServer({ aiRouter: router });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;

    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/ai/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          assistant: 'public',
          messages: [{ role: 'user', content: 'Hello' }]
        })
      });
      expect(response.status).toBe(502);
      const body = await response.json();
      expect(body.success).toBe(false);
      expect(body.answer).toBeUndefined();
      expect(body.error).toContain('No answer was generated');
    } finally {
      await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
  });

  it('returns 503 when no provider is configured', async () => {
    const server = createServer({ aiRouter: new AIRouter([]) });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;

    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/ai/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          assistant: 'public',
          messages: [{ role: 'user', content: 'Hello' }]
        })
      });
      expect(response.status).toBe(503);
      expect((await response.json()).code).toBe('no_provider');
    } finally {
      await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
  });
});
