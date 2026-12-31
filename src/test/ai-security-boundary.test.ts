import { describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';

/**
 * Static security-boundary regression test.
 *
 * These assertions protect architectural guarantees that unit behavior tests
 * cannot observe: provider credentials must never be readable by the browser,
 * and the browser must never call providers directly.
 */

const ROOT = path.resolve(__dirname, '../..');
const SRC = path.join(ROOT, 'src');

function collectSourceFiles(directory: string): string[] {
  const entries = fs.readdirSync(directory, { withFileTypes: true });
  const files: string[] = [];

  for (const entry of entries) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      // Test files deliberately contain some of the forbidden strings as
      // assertions, so they are not part of the shipped browser bundle.
      if (entry.name === 'test' || entry.name === '__tests__') continue;
      files.push(...collectSourceFiles(absolute));
      continue;
    }
    if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) files.push(absolute);
  }

  return files;
}

function readBrowserSource(): string {
  return collectSourceFiles(SRC)
    .map(file => `\n/* ${path.relative(ROOT, file)} */\n${fs.readFileSync(file, 'utf8')}`)
    .join('\n');
}

describe('AI security boundary', () => {
  const browserSource = readBrowserSource();

  it('never exposes provider keys or Vite-exposed secret variables to the browser', () => {
    // Build the forbidden strings at runtime so this test is not itself a
    // source of the credential patterns it scans for.
    const forbidden = [
      ['VITE', 'GEMINI', 'API', 'KEY'].join('_'),
      ['GOOGLE', 'API', 'KEY'].join('_'),
      ['OPENROUTER', 'API', 'KEY'].join('_'),
      ['GROQ', 'API', 'KEY'].join('_'),
      ['GLM', 'API', 'KEY'].join('_'),
      ['ZHIPU', 'API', 'KEY'].join('_')
    ];

    for (const marker of forbidden) {
      expect(browserSource).not.toContain(marker);
    }
    expect(browserSource).not.toMatch(/import\.meta\.env/);
  });

  it('routes all browser AI traffic through the server gateway', () => {
    expect(browserSource).toContain("'/api/ai/chat/stream'");
    expect(browserSource).toContain("'/api/ai/status'");

    const directProviderEndpoints = [
      ['generativelanguage', 'googleapis', 'com'].join('.'),
      ['api', 'groq', 'com'].join('.'),
      ['openrouter', 'ai', 'api'].join('.'),
      ['api', 'openai', 'com'].join('.')
    ];

    for (const endpoint of directProviderEndpoints) {
      expect(browserSource).not.toContain(endpoint);
    }
  });

  it('keeps server password hashing and session-token protections in place', () => {
    const security = fs.readFileSync(path.join(ROOT, 'server/security.ts'), 'utf8');

    expect(security).toContain('crypto.scryptSync');
    expect(security).toContain('crypto.timingSafeEqual');
    expect(security).toContain('crypto.randomBytes');
    expect(security).toContain('hashSessionToken');
    expect(security).toContain('legacyHashPassword');
  });

  it('documents only server-side AI configuration in the environment template', () => {
    const envExample = fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8');
    const activeViteVariables = envExample
      .split(/\r?\n/)
      .filter(line => /^\s*VITE_[A-Z0-9_]+\s*=/.test(line));

    expect(activeViteVariables).toEqual([]);
    expect(envExample).toContain('GEMINI_API_KEY=');
    expect(envExample).toContain('GLM_API_KEY=');
    expect(envExample).toContain('AI_PROVIDER_ORDER=');
  });
});
