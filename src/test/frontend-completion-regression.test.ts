import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { copyTextToClipboard } from '../utils/clipboard';
import { apiClient } from '../services/apiClient';

const ROOT = path.resolve(__dirname, '../..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('copyTextToClipboard', () => {
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');

  const setNavigator = (value: unknown) => {
    Object.defineProperty(globalThis, 'navigator', { value, configurable: true, writable: true });
  };
  const setDocument = (value: unknown) => {
    Object.defineProperty(globalThis, 'document', { value, configurable: true, writable: true });
  };

  afterEach(() => {
    if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator);
    else delete (globalThis as any).navigator;
    if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
    else delete (globalThis as any).document;
  });

  it('resolves true when the async Clipboard API succeeds', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    setNavigator({ clipboard: { writeText } });

    await expect(copyTextToClipboard('hello clipboard')).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith('hello clipboard');
  });

  it('resolves false without throwing when clipboard permission is denied and no DOM is available', async () => {
    setNavigator({ clipboard: { writeText: vi.fn().mockRejectedValue(new Error('NotAllowedError')) } });
    delete (globalThis as any).document;

    await expect(copyTextToClipboard('denied')).resolves.toBe(false);
  });

  it('falls back to a hidden textarea + execCommand when clipboard.writeText rejects', async () => {
    const execCommand = vi.fn().mockReturnValue(true);
    const textarea = {
      value: '',
      style: {} as Record<string, string>,
      setAttribute: vi.fn(),
      select: vi.fn()
    };
    const appended: unknown[] = [];
    const removeChild = vi.fn();
    setNavigator({ clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } });
    setDocument({
      body: { appendChild: (el: unknown) => appended.push(el), removeChild },
      createElement: () => textarea,
      execCommand
    });

    await expect(copyTextToClipboard('fallback copy')).resolves.toBe(true);
    expect(textarea.value).toBe('fallback copy');
    expect(textarea.setAttribute).toHaveBeenCalledWith('readonly', '');
    expect(textarea.select).toHaveBeenCalledTimes(1);
    expect(execCommand).toHaveBeenCalledWith('copy');
    expect(appended).toContain(textarea);
    expect(removeChild).toHaveBeenCalledWith(textarea);
  });

  it('is used across the UI instead of raw navigator.clipboard.writeText handlers', () => {
    const files = [
      'src/components/ai/PublicAIAssistant.tsx',
      'src/components/ai/InternsOSAIAssistant.tsx',
      'src/components/ai/SafeMarkdownRenderer.tsx',
      'src/components/public/InteractiveResumeBuilder.tsx',
      'src/pages/public/RssFeedsPage.tsx',
      'src/pages/public/ContentPages.tsx',
      'src/pages/interns-os/InternsAssistantPage.tsx',
      'src/pages/interns-os/InternsOSAdditionalPages.tsx'
    ];
    for (const file of files) {
      const source = read(file);
      expect(source, file).toContain("import { copyTextToClipboard } from '../../utils/clipboard';");
      expect(source, file).toContain('copyTextToClipboard(');
      expect(source, file).not.toMatch(/navigator\.clipboard/);
    }
  });
});

describe('voice assistant hardening regressions', () => {
  it('replay controls stop only speech playback and never end the live voice session', () => {
    const files = [
      'src/components/ai/PublicAIAssistant.tsx',
      'src/components/ai/InternsOSAIAssistant.tsx',
      'src/pages/interns-os/InternsAssistantPage.tsx'
    ];
    const replayHandler = 'onClick={() => (isThisSpeaking || isThisLoading) ? voice.stopSpeaking() : void voice.speak(msg.text, msg.id)}';
    for (const file of files) {
      const source = read(file);
      expect(source, file).toContain(replayHandler);
      expect(source, file).toContain('if (voice.isSpeaking) voice.stopSpeaking();');
      expect(source, file).not.toContain('isThisSpeaking ? voice.stop() :');
    }
    const hook = read('src/hooks/useAssistantVoice.ts');
    expect(hook).toContain('if (liveRef.current) {');
    expect(hook).toContain("setSafeVoiceState('paused');");
  });

  it('useAssistantVoice isolates per-recorder chunks, discards stale onstop events, and guards duplicate turns', () => {
    const voice = read('src/hooks/useAssistantVoice.ts');

    expect(voice).toContain('const discardRecordersRef = useRef<WeakSet<MediaRecorder>>(new WeakSet());');
    expect(voice).toContain('if (discard) discardRecordersRef.current.add(recorder);');
    expect(voice).toContain('let chunks: BlobPart[] = [];');
    expect(voice).toContain('if (recorderRef.current !== recorder || !event.data.size) return;');
    expect(voice).toContain('const isCurrent = recorderRef.current === recorder;');
    expect(voice).toContain('const wasDiscarded = discardRecordersRef.current.has(recorder);');
    expect(voice).toContain('if (wasDiscarded || !isCurrent || epoch !== sessionEpochRef.current) {');

    expect(voice).toContain('if (inFlightTurnRef.current || epoch !== sessionEpochRef.current) return;');
    expect(voice).toContain('if (!transcript || !handlerRef.current || inFlightTurnRef.current) return;');
    expect(voice).toMatch(/if \(epoch === sessionEpochRef\.current\) \{\s*inFlightTurnRef\.current = false;\s*\}/);
    expect(voice).toContain('} else if (!inFlightTurnRef.current && !isSpeakingRef.current && !isLoadingSpeechRef.current) {');

    // Speech completion in live mode must return to idle (not stay stuck on Speaking),
    // for both server TTS and browser speechSynthesis paths.
    const liveTtsResets = voice.match(/typeof expectedEpoch === 'number' \? 'idle' : 'paused'/g) || [];
    expect(liveTtsResets.length).toBe(2);
  });

  it('voice message recorder cancels stale getUserMedia starts, discards stale recorders, and only runs browser transcript when needed', () => {
    const recorder = read('src/hooks/useAssistantVoiceMessageRecorder.ts');
    const component = read('src/components/ai/AssistantVoiceMessage.tsx');

    expect(recorder).toContain('captureBrowserTranscript?: boolean;');
    expect(recorder).toContain('const mountedRef = useRef(true);');
    expect(recorder).toContain('const startingRef = useRef(false);');
    expect(recorder).toContain('const startTokenRef = useRef(0);');
    expect(recorder).toContain('const discardRecordersRef = useRef<WeakSet<MediaRecorder>>(new WeakSet());');
    expect(recorder).toContain('let chunks: BlobPart[] = [];');
    expect(recorder).toContain('if (!mountedRef.current || token !== startTokenRef.current) {');
    expect(recorder).toContain('if (wasDiscarded || !isCurrent) {');
    expect(recorder).toContain('if (captureBrowserTranscriptRef.current) startParallelRecognition();');
    expect(recorder).toContain('startTokenRef.current += 1;');

    expect(component).toContain('useAssistantVoiceMessageRecorder({ captureBrowserTranscript: !serverSttAvailable })');
  });

  it('validates email addresses without accepting domains that have no dot', async () => {
    const apiClientSource = read('src/services/apiClient.ts');
    expect(apiClientSource).toContain('/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/');

    const invalid = await apiClient.register('Test User', 'user@domain', 'password123', 'candidate');
    expect(invalid.success).toBe(false);
    expect(invalid.error).toContain('valid email');

    const whitespace = await apiClient.register('Test User', 'user name@domain.com', 'password123', 'candidate');
    expect(whitespace.success).toBe(false);
    expect(whitespace.error).toContain('valid email');
  });
});

describe('assistant frosted conversation veil', () => {
  it('keeps hero copy behind the conversation log legible in both dark and light expanded assistants', () => {
    const css = read('src/index.css');
    expect(css).toMatch(/\.assistant-panel-with-homepage-bg > \[role="log"\] \{[^}]*backdrop-filter: blur\(/);
    expect(css).toMatch(/html\.light \.assistant-panel-with-homepage-bg > \[role="log"\] \{[^}]*backdrop-filter: blur\(/);
    expect(css).not.toMatch(/html\.light \.assistant-panel-with-homepage-bg > \[role="log"\] \{\s*background: transparent !important;/);
  });
});

describe('Cloudflare Pages frontend preview configuration', () => {
  it('ships SPA fallback, preview-only headers, and wrangler config without touching Vercel production', () => {
    const redirects = read('public/_redirects');
    const headers = read('public/_headers');
    const wrangler = read('wrangler.toml');
    const envPreview = read('.env.preview.example');
    const vercel = JSON.parse(read('vercel.json')) as {
      headers: Array<{ headers: Array<{ key: string; value: string }> }>;
    };

    expect(redirects).toContain('/*    /index.html    200');
    expect(headers).toContain('Permissions-Policy: camera=(), microphone=(self), geolocation=(), payment=(), usb=()');
    expect(headers).not.toMatch(/^\s*Content-Security-Policy:/m);
    expect(headers).toContain('/assets/*');
    expect(headers).toContain('Cache-Control: public, max-age=31536000, immutable');
    expect(wrangler).toContain('name = "uptoskills-frontend-preview"');
    expect(wrangler).toContain('pages_build_output_dir = "dist"');
    expect(envPreview).toContain('VITE_API_BASE_URL=');

    // Production Vercel hardening must remain untouched by the preview config.
    const allHeaders = vercel.headers.flatMap(group => group.headers);
    expect(allHeaders.find(h => h.key === 'Permissions-Policy')?.value).toContain('microphone=()');
    expect(allHeaders.find(h => h.key === 'Content-Security-Policy')?.value)
      .toContain("connect-src 'self' https://api.duckduckgo.com");
  });
});
