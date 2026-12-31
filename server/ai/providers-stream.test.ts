import { afterEach, describe, expect, it, vi } from 'vitest';
import { OllamaProvider } from './providers';

afterEach(() => vi.unstubAllGlobals());

function ollama() {
  return new OllamaProvider({ OLLAMA_BASE_URL: 'http://127.0.0.1:11434', OLLAMA_MODEL: 'test-model' } as NodeJS.ProcessEnv);
}

describe('provider streaming completion handling', () => {
  it('returns text only after the local provider completion marker', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response([
      `${JSON.stringify({ message: { content: 'hello ' }, done: false })}\n`,
      `${JSON.stringify({ message: { content: 'world' }, done: false })}\n`,
      `${JSON.stringify({ message: { content: '' }, done: true, eval_count: 2 })}\n`
    ].join(''), { status: 200, headers: { 'Content-Type': 'application/x-ndjson' } })));
    const tokens: string[] = [];
    const result = await ollama().chatStream({ messages: [{ role: 'user', content: 'hi' }] }, token => tokens.push(token));
    expect(result.text).toBe('hello world');
    expect(tokens).toEqual(['hello ', 'world']);
  });

  it('rejects a truncated stream after partial output instead of marking it complete', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(`${JSON.stringify({ message: { content: 'partial' }, done: false })}\n`, { status: 200 })));
    const tokens: string[] = [];
    await expect(ollama().chatStream({ messages: [{ role: 'user', content: 'hi' }] }, token => tokens.push(token)))
      .rejects.toMatchObject({ code: 'stream_interrupted' });
    expect(tokens).toEqual(['partial']);
  });
});
