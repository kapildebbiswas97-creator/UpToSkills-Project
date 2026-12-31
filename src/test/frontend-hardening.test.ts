import { describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';
import { getPostLoginDestination } from '../services/authRouting';

const ROOT = path.resolve(__dirname, '../..');
const SRC = path.join(ROOT, 'src');

function collectSourceFiles(directory: string): string[] {
  const entries = fs.readdirSync(directory, { withFileTypes: true });
  const files: string[] = [];

  for (const entry of entries) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'test' || entry.name === '__tests__') continue;
      files.push(...collectSourceFiles(absolute));
      continue;
    }
    if (/\.(ts|tsx)$/.test(entry.name)) files.push(absolute);
  }

  return files;
}

const relative = (file: string): string => path.relative(ROOT, file).replace(/\\/g, '/');

describe('frontend hardening', () => {
  it('rejects external or malformed post-login destinations', () => {
    expect(getPostLoginDestination('candidate', { pathname: '/dashboard', search: '?tab=jobs', hash: '#top' }))
      .toBe('/dashboard?tab=jobs#top');

    expect(getPostLoginDestination('candidate', { pathname: '//outside.example' })).toBe('/dashboard');
    expect(getPostLoginDestination('candidate', { pathname: '/\\outside.example' })).toBe('/dashboard');
    expect(getPostLoginDestination('candidate', { pathname: '/dashboard\r\nLocation: https://outside.example' })).toBe('/dashboard');
    expect(getPostLoginDestination('candidate', { pathname: '/dashboard\u0000' })).toBe('/dashboard');

    expect(getPostLoginDestination('candidate', { pathname: '/dashboard', search: 'tab=jobs' })).toBe('/dashboard');
    expect(getPostLoginDestination('candidate', { pathname: '/dashboard', search: '?tab=jobs\r\nX-Test: 1' })).toBe('/dashboard');
    expect(getPostLoginDestination('candidate', { pathname: '/dashboard', hash: 'top' })).toBe('/dashboard');
    expect(getPostLoginDestination('candidate', { pathname: '/dashboard', hash: '#top\r\nX-Test: 1' })).toBe('/dashboard');
  });

  it('keeps every new-tab link opener-safe', () => {
    const offenders: string[] = [];

    for (const file of collectSourceFiles(SRC)) {
      if (!file.endsWith('.tsx')) continue;
      const source = fs.readFileSync(file, 'utf8');
      const anchors = source.split(/<a(?=[\s>])/).slice(1);

      for (const chunk of anchors) {
        const anchor = chunk.split('</a>')[0];
        if (!anchor.includes('target="_blank"')) continue;
        const rel = anchor.match(/\brel="([^"]*)"/)?.[1] ?? '';
        if (!rel.includes('noopener') || !rel.includes('noreferrer')) {
          offenders.push(relative(file));
          break;
        }
      }
    }

    expect(offenders).toEqual([]);
  });

  it('serves a strict CSP and baseline browser security headers', () => {
    const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8')) as {
      headers: Array<{ headers: Array<{ key: string; value: string }> }>;
    };
    const headers = new Map(
      vercel.headers
        .flatMap(entry => entry.headers)
        .map(header => [header.key.toLowerCase(), header.value])
    );

    expect(headers.get('content-security-policy')).toContain("default-src 'self'");
    expect(headers.get('content-security-policy')).toContain("object-src 'none'");
    expect(headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(headers.get('content-security-policy')).toContain("script-src 'self'");
    expect(headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    expect(headers.get('permissions-policy')).toContain('camera=()');
    expect(headers.get('strict-transport-security')).toContain('max-age=');
    expect(headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('keeps SPA fallback after filesystem handling without masking backend APIs', () => {
    const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8')) as {
      routes?: Array<Record<string, unknown>>;
      rewrites?: unknown;
    };

    expect(vercel.rewrites).toBeUndefined();
    expect(vercel.routes).toEqual(expect.arrayContaining([
      { handle: 'filesystem' },
      { src: '/(.*)', dest: '/index.html' }
    ]));
    expect(vercel.routes).not.toEqual(expect.arrayContaining([
      { src: '/api/(.*)', status: 404 }
    ]));
  });

  it('keeps provider credentials and direct provider endpoints out of browser source', () => {
    const browserSource = collectSourceFiles(SRC)
      .map(file => `\n/* ${relative(file)} */\n${fs.readFileSync(file, 'utf8')}`)
      .join('\n');

    const forbidden = [
      ['VITE', 'GEMINI', 'API', 'KEY'].join('_'),
      ['GOOGLE', 'API', 'KEY'].join('_'),
      ['OPENROUTER', 'API', 'KEY'].join('_'),
      ['GROQ', 'API', 'KEY'].join('_')
    ];

    for (const marker of forbidden) {
      expect(browserSource).not.toContain(marker);
    }
    expect(browserSource).not.toMatch(/import\.meta\.env/);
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

  it('keeps the shared modal keyboard-accessible', () => {
    const modal = fs.readFileSync(path.join(SRC, 'components/common/Modal.tsx'), 'utf8');

    expect(modal).toContain('role="dialog"');
    expect(modal).toContain('aria-modal="true"');
    expect(modal).toContain('FOCUSABLE_SELECTOR');
    expect(modal).toContain('previouslyFocusedRef');
    expect(modal).toContain("'Tab'");
    expect(modal).toContain("'Escape'");
  });
});
