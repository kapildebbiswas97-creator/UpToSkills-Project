import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AddressInfo } from 'node:net';
import { createServer } from './index';
import { AIRouter } from './ai/router';
import { ProviderAdapter, ProviderChatRequest, ProviderChatResult, ProviderConfig } from './ai/types';

function streamingProvider(): ProviderAdapter {
  const config: ProviderConfig = {
    id: 'stream-test', name: 'Streaming Test Provider', model: 'local-test-model', mode: 'local', freeTier: true,
    capabilities: { streaming: true, structuredOutput: false, toolCalling: false, embeddings: false, contextWindow: 20_000, maxOutputTokens: 128 }
  };
  return {
    config,
    isConfigured: () => true,
    configurationError: () => null,
    async chat(): Promise<ProviderChatResult> { throw new Error('The streaming path must be used.'); },
    async chatStream(_request: ProviderChatRequest, onToken): Promise<ProviderChatResult> {
      onToken('Real ');
      await new Promise(resolve => setTimeout(resolve, 20));
      onToken('stream.');
      return { text: 'Real stream.', providerId: config.id, providerName: config.name, model: config.model, mode: 'local', latencyMs: 20 };
    }
  };
}

describe('AI gateway streaming transport', () => {
  const server = createServer({ aiRouter: new AIRouter([streamingProvider()], { maxRetriesPerProvider: 0, retryDelayMs: 0 }) });
  let baseUrl = '';
  beforeAll(async () => {
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => { await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); });

  it('streams actual adapter tokens and reports provider metadata after completion', async () => {
    const response = await fetch(`${baseUrl}/api/ai/chat/stream`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ assistant: 'public', messages: [{ role: 'user', content: 'Stream a test.' }] })
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    const body = await response.text();
    expect(body).toContain('"token":"Real "');
    expect(body).toContain('"token":"stream."');
    expect(body).toContain('"type":"done"');
    expect(body).toContain('"name":"Streaming Test Provider"');
  });

  it('keeps Interns OS authorization on the streaming endpoint', async () => {
    const response = await fetch(`${baseUrl}/api/ai/chat/stream`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ assistant: 'interns_os', messages: [{ role: 'user', content: 'Private question' }], evidence: [{ title: 'Policy', excerpt: 'Verified policy text.' }] })
    });
    expect(response.status).toBe(401);
    expect((await response.json()).code).toBe('authentication_required');
  });

  it('requires authentication before exposing agent run history', async () => {
    const response = await fetch(`${baseUrl}/api/ai/agent/runs`);
    expect(response.status).toBe(401);
    expect((await response.json()).code).toBe('authentication_required');
  });
  it('requires authentication before an approval queue can be read or decided', async () => {
    const list = await fetch(`${baseUrl}/api/ai/agent/approvals`);
    expect(list.status).toBe(401);
    expect((await list.json()).code).toBe('authentication_required');
    const decision = await fetch(`${baseUrl}/api/ai/agent/approvals/approval-1/decision`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ decision: 'approve' })
    });
    expect(decision.status).toBe(401);
    expect((await decision.json()).code).toBe('authentication_required');
  });

  it('reports real-time voice as unavailable when no bidirectional transport is configured', async () => {
    const status = await fetch(`${baseUrl}/api/ai/audio/status`);
    expect(status.status).toBe(200);
    expect((await status.json()).speech).toMatchObject({ realtimeAvailable: false });

    const response = await fetch(`${baseUrl}/api/ai/audio/realtime?assistant=public`, { method: 'POST' });
    expect(response.status).toBe(501);
    expect(await response.json()).toMatchObject({ success: false, code: 'realtime_voice_unavailable' });
  });

  it('keeps Interns OS authorization on the real-time voice boundary', async () => {
    const response = await fetch(`${baseUrl}/api/ai/audio/realtime?assistant=interns_os`, { method: 'POST' });
    expect(response.status).toBe(401);
    expect((await response.json()).code).toBe('authentication_required');
  });
});
