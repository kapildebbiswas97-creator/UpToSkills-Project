/* eslint-disable no-console */
/**
 * UpToSkills voice assistant browser audit.
 *
 * IMPORTANT: This audit runs a REAL Chromium browser against the built frontend,
 * but the microphone, speech recognition, speech synthesis, audio playback, and
 * `/api/ai/*` speech/chat endpoints are MOCKED (deterministic fakes injected via
 * Playwright). It therefore verifies the frontend voice state machine, UI
 * states, backend request wiring, duplicate-submission guards, and resource
 * cleanup — it does NOT verify real microphone hardware, real speech accuracy,
 * real browser permission prompts, or real TTS voices.
 *
 * Usage:
 *   AUDIT_BASE_URL=http://127.0.0.1:4173 AUDIT_OUT=<dir> node tools/voice-browser-audit.cjs
 */
const { chromium } = require('playwright-core');
const fs = require('fs');
const os = require('os');
const path = require('path');

const BASE = (process.env.AUDIT_BASE_URL || 'http://127.0.0.1:4173').replace(/\/+$/, '');
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const OUT = process.env.AUDIT_OUT || path.join(os.tmpdir(), 'uptoskills-voice-audit');
const SHOTS = path.join(OUT, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });

const results = [];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function record(id, group, expected, actual, pass, evidence) {
  const status = pass ? 'PASS' : 'FAIL';
  results.push({ id, group, expected, actual, status, evidence: evidence === undefined ? null : evidence });
  console.log(`[${status}] ${id} | ${actual}`);
  return Boolean(pass);
}

const ANSWER_TEXT = 'UpToSkills offers virtual internships, skill leagues and career tools.';
const SSE_SUCCESS = [
  'data: {"type":"token","token":"UpToSkills "}',
  'data: {"type":"token","token":"offers virtual internships, "}',
  'data: {"type":"token","token":"skill leagues and career tools."}',
  'data: {"type":"done","provider":{"id":"voice-audit-mock","name":"Voice Audit Mock Gateway","mode":"cloud"},"model":"voice-audit-model","grounded":true,"fallbackUsed":false,"latencyMs":35,"usage":{"inputTokens":12,"outputTokens":9,"totalTokens":21},"documents":[]}',
  ''
].join('\n\n');

const BROWSER_SPEECH = {
  transcriptionConfigured: false,
  synthesisConfigured: false,
  realtimeAvailable: false,
  realtimeMessage: 'Mock: real-time transport is not configured.',
  localOnlyByDefault: true,
  maxAudioBytes: 26214400,
  note: 'Mock'
};
const SERVER_SPEECH = {
  transcriptionConfigured: true,
  synthesisConfigured: true,
  realtimeAvailable: false,
  realtimeMessage: 'Mock: real-time transport is not configured.',
  localOnlyByDefault: false,
  maxAudioBytes: 26214400,
  note: 'Mock'
};

/* ------------------------------------------------------------------ */
/* In-browser mock APIs (injected before any page script runs)        */
/* ------------------------------------------------------------------ */
function voiceMockInit(cfg) {
  const audit = {
    gumCalls: [], streams: [], stoppedTracks: [],
    recorders: [], recorderEvents: [],
    recognitions: [], recStarted: 0, recStopCalls: 0, recAbortCalls: 0,
    spoken: [], synth: { speakCalls: 0, pauseCalls: 0, resumeCalls: 0, cancelCalls: 0 },
    audioInstances: [], audioPlays: 0, audioPauses: 0,
    audioContexts: [],
    objectUrls: { created: [], revoked: [] },
    errors: [],
    pendingGum: null,
    nextId: 1
  };
  window.__voiceAudit = audit;
  window.__voiceAuditState = Object.assign({
    gumBehavior: 'grant',
    speechLevel: 0,
    speechDurationMs: 350,
    audioDurationMs: 350,
    audioPlayReject: false,
    recorderStopDelayMs: 30,
    recognitionStartDelayMs: 20
  }, cfg || {});
  const state = window.__voiceAuditState;

  function gumError(name) {
    const messages = {
      NotAllowedError: 'Permission denied',
      NotFoundError: 'Requested device not found',
      NotReadableError: 'Could not start audio source',
      OverconstrainedError: 'Overconstrained'
    };
    return new DOMException(messages[name] || 'getUserMedia failed', name || 'NotAllowedError');
  }

  function makeStream() {
    const id = audit.nextId++;
    const track = {
      id: 'track-' + id,
      kind: 'audio',
      enabled: true,
      readyState: 'live',
      stopCalls: 0,
      stop() {
        if (this.stopCalls === 0) {
          this.stopCalls += 1;
          this.readyState = 'ended';
          audit.stoppedTracks.push(this.id);
        }
      },
      addEventListener() {},
      removeEventListener() {},
      getSettings() { return {}; }
    };
    const stream = {
      id: 'stream-' + id,
      active: true,
      getTracks() { return [track]; },
      getAudioTracks() { return [track]; },
      getVideoTracks() { return []; }
    };
    audit.streams.push({ id, track, stream });
    return stream;
  }

  const mediaDevices = {
    getUserMedia(constraints) {
      audit.gumCalls.push({ id: audit.nextId++, constraints, at: Date.now() });
      const behavior = state.gumBehavior;
      if (behavior === 'deny') return Promise.reject(gumError('NotAllowedError'));
      if (behavior === 'notfound') return Promise.reject(gumError('NotFoundError'));
      if (behavior === 'busy') return Promise.reject(gumError('NotReadableError'));
      if (behavior === 'delay') {
        return new Promise((resolve, reject) => {
          audit.pendingGum = {
            resolve: () => { const s = makeStream(); resolve(s); return s.id; },
            reject: name => reject(gumError(name))
          };
        });
      }
      return Promise.resolve(makeStream());
    },
    enumerateDevices() { return Promise.resolve([]); },
    addEventListener() {},
    removeEventListener() {}
  };
  try {
    Object.defineProperty(navigator, 'mediaDevices', { value: mediaDevices, configurable: true });
  } catch (error) {
    audit.errors.push('mediaDevices mock failed: ' + String(error));
  }

  class MockMediaRecorder extends EventTarget {
    static isTypeSupported(type) {
      return ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].includes(type);
    }
    constructor(stream, options) {
      super();
      this.id = audit.nextId++;
      this.stream = stream;
      this.mimeType = (options && options.mimeType) || 'audio/webm';
      this.state = 'inactive';
      this.ondataavailable = null;
      this.onerror = null;
      this.onstop = null;
      this.onstart = null;
      this.onpause = null;
      this.onresume = null;
      this.timeslice = 0;
      audit.recorders.push(this);
    }
    start(timeslice) {
      if (this.state !== 'inactive') throw new DOMException('recorder already started', 'InvalidStateError');
      this.state = 'recording';
      this.timeslice = timeslice || 0;
      audit.recorderEvents.push({ id: this.id, type: 'start', at: Date.now() });
      setTimeout(() => { if (this.state !== 'inactive' && typeof this.onstart === 'function') this.onstart(new Event('start')); }, 5);
    }
    stop() {
      if (this.state === 'inactive') return;
      this.state = 'inactive';
      audit.recorderEvents.push({ id: this.id, type: 'stop', at: Date.now() });
      setTimeout(() => {
        try {
          if (typeof this.ondataavailable === 'function') {
            this.ondataavailable({ data: new Blob([new Uint8Array(4096)], { type: this.mimeType }) });
          }
        } catch (error) { audit.errors.push('ondataavailable: ' + String(error)); }
        try {
          if (typeof this.onstop === 'function') this.onstop(new Event('stop'));
        } catch (error) { audit.errors.push('onstop: ' + String(error)); }
      }, state.recorderStopDelayMs);
    }
    pause() {
      if (this.state === 'recording') {
        this.state = 'paused';
        audit.recorderEvents.push({ id: this.id, type: 'pause', at: Date.now() });
      }
    }
    resume() {
      if (this.state === 'paused') {
        this.state = 'recording';
        audit.recorderEvents.push({ id: this.id, type: 'resume', at: Date.now() });
      }
    }
    requestData() {}
  }
  Object.defineProperty(window, 'MediaRecorder', { value: MockMediaRecorder, configurable: true, writable: true });

  class MockSpeechRecognition {
    constructor() {
      this.id = audit.nextId++;
      this.continuous = false;
      this.interimResults = false;
      this.maxAlternatives = 1;
      this.lang = '';
      this.onstart = null;
      this.onresult = null;
      this.onerror = null;
      this.onend = null;
      this.started = false;
      this.startCount = 0;
      this.stopCount = 0;
      this.abortCount = 0;
      audit.recognitions.push(this);
    }
    start() {
      if (this.started) throw new DOMException('recognition has already started', 'InvalidStateError');
      this.started = true;
      this.startCount += 1;
      audit.recStarted += 1;
      setTimeout(() => {
        if (this.abortCount === 0 && typeof this.onstart === 'function') this.onstart(new Event('start'));
      }, state.recognitionStartDelayMs);
    }
    stop() {
      this.stopCount += 1;
      audit.recStopCalls += 1;
      const wasStarted = this.started;
      this.started = false;
      if (!wasStarted) return;
      setTimeout(() => { if (typeof this.onend === 'function') this.onend(new Event('end')); }, 5);
    }
    abort() {
      this.abortCount += 1;
      audit.recAbortCalls += 1;
      this.started = false;
    }
    emitResult(items) {
      const list = items.map(item => Object.assign(
        [{ transcript: item.text, confidence: typeof item.confidence === 'number' ? item.confidence : 0.9 }],
        { isFinal: Boolean(item.isFinal) }
      ));
      const event = Object.assign(new Event('result'), { resultIndex: 0, results: list });
      if (typeof this.onresult === 'function') this.onresult(event);
    }
    emitError(code) {
      const event = Object.assign(new Event('error'), { error: code, message: code });
      if (typeof this.onerror === 'function') this.onerror(event);
    }
    emitEnd() {
      if (typeof this.onend === 'function') this.onend(new Event('end'));
    }
  }
  if (cfg && cfg.speechRecognition === false) {
    try {
      Object.defineProperty(window, 'SpeechRecognition', { value: undefined, configurable: true, writable: true });
      Object.defineProperty(window, 'webkitSpeechRecognition', { value: undefined, configurable: true, writable: true });
    } catch (error) { audit.errors.push('SpeechRecognition disable failed: ' + String(error)); }
  } else {
    Object.defineProperty(window, 'SpeechRecognition', { value: MockSpeechRecognition, configurable: true, writable: true });
    Object.defineProperty(window, 'webkitSpeechRecognition', { value: MockSpeechRecognition, configurable: true, writable: true });
  }

  const synth = {
    speaking: false,
    paused: false,
    pending: false,
    current: null,
    speak(utterance) {
      audit.synth.speakCalls += 1;
      audit.spoken.push({ text: utterance.text, at: Date.now() });
      this.current = utterance;
      this.speaking = true;
      this.paused = false;
      setTimeout(() => {
        if (this.current === utterance && typeof utterance.onstart === 'function') utterance.onstart(new Event('start'));
      }, 10);
      const schedule = () => {
        const ms = state.speechDurationMs;
        if (typeof ms !== 'number') return;
        clearTimeout(utterance._endTimer);
        utterance._endTimer = setTimeout(() => {
          if (this.current !== utterance) return;
          if (this.paused) { schedule(); return; }
          this.finish(utterance);
        }, ms);
      };
      schedule();
    },
    finish(utterance) {
      const target = utterance || this.current;
      if (!target || this.current !== target) return false;
      clearTimeout(target._endTimer);
      this.current = null;
      this.speaking = false;
      this.paused = false;
      if (typeof target.onend === 'function') target.onend(new Event('end'));
      return true;
    },
    cancel() {
      audit.synth.cancelCalls += 1;
      const target = this.current;
      this.current = null;
      this.speaking = false;
      this.paused = false;
      if (target) {
        clearTimeout(target._endTimer);
        if (typeof target.onerror === 'function') {
          target.onerror(Object.assign(new Event('error'), { error: 'canceled' }));
        }
      }
    },
    pause() {
      audit.synth.pauseCalls += 1;
      if (this.speaking && !this.paused) {
        this.paused = true;
        if (this.current && typeof this.current.onpause === 'function') this.current.onpause(new Event('pause'));
      }
    },
    resume() {
      audit.synth.resumeCalls += 1;
      if (this.paused) {
        this.paused = false;
        if (this.current && typeof this.current.onresume === 'function') this.current.onresume(new Event('resume'));
      }
    },
    getVoices() { return []; },
    addEventListener() {},
    removeEventListener() {},
    onvoiceschanged: null
  };
  class MockSpeechSynthesisUtterance {
    constructor(text) {
      this.text = text == null ? '' : String(text);
      this.rate = 1;
      this.pitch = 1;
      this.volume = 1;
      this.lang = '';
      this.voice = null;
      this.onstart = null;
      this.onend = null;
      this.onerror = null;
      this.onpause = null;
      this.onresume = null;
    }
  }
  try {
    Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: MockSpeechSynthesisUtterance, configurable: true, writable: true });
  } catch (error) {
    audit.errors.push('speechSynthesis mock failed: ' + String(error));
  }

  class MockAudio {
    constructor(src) {
      this.id = audit.nextId++;
      this._src = src || '';
      this.paused = true;
      this.ended = false;
      this.onplay = null;
      this.onpause = null;
      this.onended = null;
      this.onerror = null;
      this.playCalls = 0;
      this.pauseCalls = 0;
      audit.audioInstances.push(this);
    }
    get src() { return this._src; }
    set src(value) {
      this._src = value || '';
      if (this._src === '') this.paused = true;
    }
    play() {
      this.playCalls += 1;
      this.ended = false;
      if (state.audioPlayReject) {
        const error = new Error('Audio playback was blocked by the browser.');
        error.name = 'NotAllowedError';
        return Promise.reject(error);
      }
      this.paused = false;
      audit.audioPlays += 1;
      setTimeout(() => {
        if (this.paused || this._src === '') return;
        if (typeof this.onplay === 'function') this.onplay(new Event('play'));
      }, 10);
      const schedule = () => {
        const ms = state.audioDurationMs;
        if (typeof ms !== 'number') return;
        clearTimeout(this._endTimer);
        this._endTimer = setTimeout(() => {
          if (this._src === '' || this.ended) return;
          if (this.paused) { schedule(); return; }
          this.finish();
        }, ms);
      };
      schedule();
      return Promise.resolve();
    }
    pause() {
      this.pauseCalls += 1;
      audit.audioPauses += 1;
      if (!this.paused && !this.ended) {
        this.paused = true;
        if (typeof this.onpause === 'function') this.onpause(new Event('pause'));
      }
    }
    finish() {
      if (this.ended || this._src === '') return false;
      clearTimeout(this._endTimer);
      this.ended = true;
      this.paused = true;
      if (typeof this.onended === 'function') this.onended(new Event('ended'));
      return true;
    }
  }
  Object.defineProperty(window, 'Audio', { value: MockAudio, configurable: true, writable: true });

  class MockAudioContext {
    constructor() {
      this.state = 'running';
      this.closed = false;
      audit.audioContexts.push(this);
    }
    createMediaStreamSource(stream) {
      return { stream, connect() {}, disconnect() {} };
    }
    createAnalyser() {
      return {
        fftSize: 512,
        connect() {},
        disconnect() {},
        getByteTimeDomainData(array) {
          const level = Number(state.speechLevel) || 0;
          const value = level > 0.03 ? 188 : 128;
          for (let i = 0; i < array.length; i += 1) array[i] = value;
        }
      };
    }
    close() {
      this.closed = true;
      this.state = 'closed';
      return Promise.resolve();
    }
  }
  try {
    Object.defineProperty(window, 'AudioContext', { value: MockAudioContext, configurable: true, writable: true });
    Object.defineProperty(window, 'webkitAudioContext', { value: MockAudioContext, configurable: true, writable: true });
  } catch (error) {
    audit.errors.push('AudioContext mock failed: ' + String(error));
  }

  try {
    const originalCreate = URL.createObjectURL.bind(URL);
    const originalRevoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = blob => {
      const url = originalCreate(blob);
      audit.objectUrls.created.push(url);
      return url;
    };
    URL.revokeObjectURL = url => {
      audit.objectUrls.revoked.push(url);
      try { originalRevoke(url); } catch (error) { /* ignore */ }
    };
  } catch (error) {
    audit.errors.push('URL mock failed: ' + String(error));
  }

  audit.resolvePendingGum = () => {
    if (!audit.pendingGum) return null;
    const pending = audit.pendingGum;
    audit.pendingGum = null;
    return pending.resolve();
  };
  audit.rejectPendingGum = name => {
    if (!audit.pendingGum) return false;
    const pending = audit.pendingGum;
    audit.pendingGum = null;
    pending.reject(name);
    return true;
  };
  audit.finishSpeech = () => synth.finish();
  audit.finishAllSpeech = () => {
    let guard = 0;
    while (synth.current && guard < 50) {
      synth.finish();
      guard += 1;
    }
    return guard;
  };
  audit.finishAudio = () => {
    for (let i = audit.audioInstances.length - 1; i >= 0; i -= 1) {
      if (audit.audioInstances[i].finish()) return true;
    }
    return false;
  };
}

/* ------------------------------------------------------------------ */
/* Node-side helpers                                                   */
/* ------------------------------------------------------------------ */
async function installVoiceMocks(context, opts = {}) {
  const speech = opts.speech || BROWSER_SPEECH;
  const cfg = {
    speechRecognition: opts.speechRecognition !== false,
    gumBehavior: opts.gumBehavior || 'grant',
    speechDurationMs: opts.speechDurationMs === undefined ? 350 : opts.speechDurationMs,
    audioDurationMs: opts.audioDurationMs === undefined ? 350 : opts.audioDurationMs,
    recorderStopDelayMs: opts.recorderStopDelayMs === undefined ? 30 : opts.recorderStopDelayMs
  };
  await context.addInitScript(voiceMockInit, cfg);
  const net = {
    speechMode: speech === SERVER_SPEECH ? 'server' : 'browser',
    audioStatusRequests: 0,
    chatRequests: [],
    transcriptionRequests: [],
    speechRequests: [],
    chatDelayMs: opts.chatDelayMs || 0,
    transcriptionDelayMs: opts.transcriptionDelayMs || 0,
    speechDelayMs: opts.speechDelayMs || 0,
    transcriptionText: opts.transcriptionText || 'Explain UpToSkills leagues',
    transcriptionError: null,
    speechError: null,
    speechStatus: 200
  };
  await context.route('**/api/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const pathname = url.pathname;
    try {
      if (pathname === '/api/ai/audio/status') {
        net.audioStatusRequests += 1;
        return await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ success: true, speech })
        });
      }
      if (pathname === '/api/ai/status') {
        return await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            success: true,
            mode: 'local',
            providers: [{ id: 'local', name: 'Local Grounded Engine', model: 'Local-RAG-v3', configured: false }]
          })
        });
      }
      if (pathname === '/api/auth/me') {
        return await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, user: null }) });
      }
      if (pathname === '/api/health') {
        return await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ status: 'ok', database: { driver: 'memory', connectedToPostgres: false } })
        });
      }
      if (pathname === '/api/ai/chat/stream') {
        let body = {};
        try { body = JSON.parse(request.postData() || '{}'); } catch { /* ignore */ }
        net.chatRequests.push({ body, at: Date.now() });
        if (net.chatDelayMs) await sleep(net.chatDelayMs);
        return await route.fulfill({
          status: 200,
          contentType: 'text/event-stream',
          headers: { 'Cache-Control': 'no-cache' },
          body: SSE_SUCCESS
        });
      }
      if (pathname === '/api/ai/audio/transcriptions') {
        const buffer = request.postDataBuffer();
        net.transcriptionRequests.push({
          bytes: buffer ? buffer.length : 0,
          contentType: request.headers()['content-type'] || '',
          at: Date.now()
        });
        if (net.transcriptionDelayMs) await sleep(net.transcriptionDelayMs);
        if (net.transcriptionError) {
          return await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ success: false, error: net.transcriptionError }) });
        }
        return await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, text: net.transcriptionText }) });
      }
      if (pathname === '/api/ai/audio/speech') {
        let body = {};
        try { body = JSON.parse(request.postData() || '{}'); } catch { /* ignore */ }
        net.speechRequests.push({ text: body.text, at: Date.now() });
        if (net.speechDelayMs) await sleep(net.speechDelayMs);
        if (net.speechError) {
          return await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ success: false, error: net.speechError }) });
        }
        return await route.fulfill({ status: 200, contentType: 'audio/mpeg', body: Buffer.from('ID3mock-audio-payload-0123456789abcdef') });
      }
      return await route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ success: false, error: 'Voice audit mock: endpoint not intercepted: ' + pathname }) });
    } catch {
      // The client may have aborted the request (stop / interrupt) before the mock fulfilled it.
      return undefined;
    }
  });
  return net;
}

async function createSession(browser, opts = {}) {
  const viewport = opts.viewport || { width: 1440, height: 900 };
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, locale: 'en-IN' });
  const net = await installVoiceMocks(context, opts);
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  page.on('pageerror', error => pageErrors.push(String(error.message || error).slice(0, 300)));
  page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text().slice(0, 300)); });
  return { context, page, net, pageErrors, consoleErrors, viewport };
}

async function openExpandedAssistant(page) {
  const launcher = page.locator('button[aria-label="Open UpToSkills AI Assistant (drag to reposition)"]').first();
  await launcher.waitFor({ state: 'visible', timeout: 10000 });
  await page.waitForTimeout(650);
  const dialog = page.locator('[role="dialog"]').first();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    if (await dialog.isVisible().catch(() => false)) break;
    await launcher.click({ timeout: 3000 }).catch(() => undefined);
    await page.waitForTimeout(400);
  }
  const expand = page.locator('button[aria-label="Expand assistant workspace"]').first();
  await expand.waitFor({ state: 'visible', timeout: 6000 });
  await expand.click();
  await page.locator('#public-ai-input').waitFor({ state: 'visible', timeout: 6000 });
  await page.waitForTimeout(250);
}

async function bootAssistant(session) {
  const { page, net } = session;
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  for (let i = 0; i < 60 && net.audioStatusRequests === 0; i += 1) await page.waitForTimeout(50);
  await page.waitForTimeout(200);
  await openExpandedAssistant(page);
}

const snapshot = page => page.evaluate(() => {
  const a = window.__voiceAudit;
  return {
    gumCalls: a.gumCalls.length,
    activeTracks: a.streams.filter(s => s.track.stopCalls === 0 && s.track.readyState === 'live').length,
    streams: a.streams.map(s => ({ id: s.id, trackId: s.track.id, stopCalls: s.track.stopCalls, readyState: s.track.readyState })),
    recorders: a.recorders.map(r => ({ id: r.id, state: r.state, mimeType: r.mimeType, stopCount: a.recorderEvents.filter(e => e.id === r.id && e.type === 'stop').length })),
    recordingRecorders: a.recorders.filter(r => r.state === 'recording' || r.state === 'paused').length,
    recorderEvents: a.recorderEvents.map(e => e.id + ':' + e.type),
    recognitions: a.recognitions.map(r => ({
      id: r.id, continuous: r.continuous, interimResults: r.interimResults,
      startCount: r.startCount, stopCount: r.stopCount, abortCount: r.abortCount,
      hasHandlers: Boolean(r.onresult || r.onerror || r.onend)
    })),
    recStarted: a.recStarted, recStopCalls: a.recStopCalls, recAbortCalls: a.recAbortCalls,
    spoken: a.spoken.map(s => s.text),
    synth: Object.assign({}, a.synth),
    audio: a.audioInstances.map(x => ({ id: x.id, playCalls: x.playCalls, pauseCalls: x.pauseCalls, paused: x.paused, ended: x.ended, srcEmpty: x._src === '' })),
    audioPlays: a.audioPlays, audioPauses: a.audioPauses,
    audioContexts: a.audioContexts.length,
    openContexts: a.audioContexts.filter(c => !c.closed).length,
    objectUrlsCreated: a.objectUrls.created.length,
    objectUrlsRevoked: a.objectUrls.revoked.length,
    errors: a.errors.slice(),
    pendingGum: Boolean(a.pendingGum)
  };
});

const liveInfo = page => page.evaluate(() => {
  const bar = document.querySelector('.assistant-voice-live-bar');
  const label = document.querySelector('.assistant-voice-live-label');
  const interim = document.querySelector('.assistant-voice-live-interim');
  const chip = document.querySelector('.assistant-voice-state');
  const err = document.querySelector('.assistant-attachment-error');
  const repeat = document.querySelector('.assistant-realtime-voice-control');
  const unavailable = document.querySelector('.assistant-realtime-voice-unavailable');
  const review = document.querySelector('.assistant-transcript-review');
  const draft = document.querySelector('#assistant-transcript-draft');
  return {
    barVisible: Boolean(bar),
    label: (label?.textContent || '').trim(),
    interim: (interim?.textContent || '').trim(),
    chip: (chip?.textContent || '').trim(),
    error: (err?.textContent || '').trim(),
    liveButtons: [...(bar?.querySelectorAll('button') || [])].map(b => b.getAttribute('aria-label')),
    hasStart: Boolean(repeat),
    startText: (repeat?.textContent || '').trim(),
    unavailable: (unavailable?.textContent || '').trim(),
    reviewText: (review?.textContent || '').trim(),
    draftValue: draft ? draft.value : null,
    logText: (document.querySelector('[role="log"]')?.innerText || '').replace(/\s+/g, ' ').trim()
  };
});

async function waitLiveLabel(page, label, timeout = 7000) {
  try {
    await page.waitForFunction(expected => {
      const bar = document.querySelector('.assistant-voice-live-bar');
      const el = bar?.querySelector('.assistant-voice-live-label');
      return Boolean(bar) && (el?.textContent || '').trim() === expected;
    }, label, { timeout, polling: 25 });
    return true;
  } catch { return false; }
}

async function waitChip(page, label, timeout = 7000) {
  try {
    await page.waitForFunction(expected => (document.querySelector('.assistant-voice-state')?.textContent || '').trim() === expected, label, { timeout, polling: 25 });
    return true;
  } catch { return false; }
}

async function waitChipGone(page, timeout = 7000) {
  try {
    await page.waitForFunction(() => !document.querySelector('.assistant-voice-state'), undefined, { timeout, polling: 25 });
    return true;
  } catch { return false; }
}

async function waitFor(page, predicate, timeout = 6000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (await predicate()) return true;
    await sleep(50);
  }
  return false;
}

async function emitRecognition(page, text, isFinal) {
  return page.evaluate(({ text, isFinal }) => {
    const a = window.__voiceAudit;
    const rec = [...a.recognitions].reverse().find(r => typeof r.onresult === 'function');
    if (!rec) return { ok: false, reason: 'no active recognition handlers' };
    rec.emitResult(text.map((t, i) => ({ text: t, isFinal: Array.isArray(isFinal) ? isFinal[i] : isFinal })));
    return { ok: true, id: rec.id };
  }, { text: Array.isArray(text) ? text : [text], isFinal: isFinal === undefined ? true : isFinal });
}

async function emitRecognitionError(page, code) {
  return page.evaluate(errorCode => {
    const a = window.__voiceAudit;
    const rec = [...a.recognitions].reverse().find(r => typeof r.onerror === 'function');
    if (!rec) return { ok: false, reason: 'no active recognition error handler' };
    rec.emitError(errorCode);
    return { ok: true, id: rec.id };
  }, code);
}

async function emitOnAnyRecognition(page, index, text, isFinal) {
  return page.evaluate(({ index, text, isFinal }) => {
    const rec = window.__voiceAudit.recognitions[index];
    if (!rec) return { ok: false, reason: 'no recognition at index' };
    rec.emitResult([{ text, isFinal }]);
    return { ok: true, id: rec.id, handlersActive: typeof rec.onresult === 'function' };
  }, { index, text, isFinal });
}

const patchState = (page, patch) => page.evaluate(values => Object.assign(window.__voiceAuditState, values), patch);
const clickLive = (page, ariaLabel) => page.locator(`.assistant-voice-live-bar button[aria-label="${ariaLabel}"]`).click({ timeout: 5000 });

async function runServerVadTurn(page, speechMs = 350) {
  // Speech for speechMs, then silence so the RMS silence detector commits the turn.
  await patchState(page, { speechLevel: 0.5 });
  await sleep(speechMs);
  await patchState(page, { speechLevel: 0 });
}

async function screenshot(page, name) {
  try { await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } catch { /* ignore */ }
}

/* ------------------------------------------------------------------ */
/* Scenarios                                                           */
/* ------------------------------------------------------------------ */

// A1: Browser SpeechRecognition + speechSynthesis live conversation, continuous loop.
async function scenarioBrowserLiveLoop(browser) {
  const group = 'A. Browser speech APIs (mocked)';
  const session = await createSession(browser, { speech: BROWSER_SPEECH, chatDelayMs: 450, speechDurationMs: null });
  const { page, net, pageErrors } = session;
  try {
    await bootAssistant(session);
    const before = await liveInfo(page);
    record('A1-live-initially-idle', group, 'no live bar, no mic activity before starting',
      `barVisible=${before.barVisible} start="${before.startText}"`, !before.barVisible && before.hasStart && /Start voice conversation/.test(before.startText), before);

    // Requesting-permission state using a delayed getUserMedia.
    await patchState(page, { gumBehavior: 'delay' });
    await page.locator('.assistant-realtime-voice-control').click();
    const requesting = await waitLiveLabel(page, 'Requesting mic…', 3000);
    const during = await snapshot(page);
    record('A1-requesting-permission-state', group, 'live bar shows "Requesting mic…" while awaiting getUserMedia',
      `requesting=${requesting} pendingGum=${during.pendingGum} gumCalls=${during.gumCalls}`, requesting && during.pendingGum && during.gumCalls === 1, during);
    await page.evaluate(() => window.__voiceAudit.resolvePendingGum());
    await patchState(page, { gumBehavior: 'grant' });
    const listening = await waitLiveLabel(page, 'Listening', 3000);
    const s1 = await snapshot(page);
    const rec1 = s1.recognitions[0];
    record('A1-listening-state', group, 'label "Listening"; SpeechRecognition started once continuous+interim; probe stream released',
      `label=${listening} recognitions=${s1.recognitions.length} started=${s1.recStarted} continuous=${rec1?.continuous} interim=${rec1?.interimResults} activeTracks=${s1.activeTracks} gumCalls=${s1.gumCalls}`,
      listening && s1.recognitions.length === 1 && s1.recStarted === 1 && rec1.continuous === true && rec1.interimResults === true && s1.activeTracks === 0 && s1.gumCalls === 1, s1);
    await screenshot(page, 'A1-listening');

    // Interim live transcript.
    await emitRecognition(page, 'what is', false);
    const interimOk = await waitFor(page, async () => (await liveInfo(page)).interim.includes('what is'), 2000);
    const li = await liveInfo(page);
    record('A1-live-interim-transcript', group, 'interim speech appears live in the voice bar while Listening',
      `interim="${li.interim}" label="${li.label}"`, interimOk && li.label === 'Listening', li);

    // Final result + duplicate onresult emission (must not double-submit).
    await emitRecognition(page, 'what is UpToSkills', true);
    await sleep(120);
    const dupA = await emitRecognition(page, 'what is UpToSkills', true);
    await sleep(120);
    const dupB = await emitRecognition(page, 'what is UpToSkills', true);
    const aiResp = await waitLiveLabel(page, 'AI responding…', 6000);
    // The label flips to "AI responding…" before the local RAG step finishes and
    // the fetch reaches the intercepted /api/ai/chat/stream route; wait for it.
    const requestSeen = await waitFor(page, async () => net.chatRequests.length >= 1, 4000);
    await sleep(250);
    const chatCountAtAI = net.chatRequests.length;
    const lastBody = net.chatRequests[chatCountAtAI - 1]?.body;
    const sentText = lastBody?.messages?.[lastBody.messages.length - 1]?.content;
    record('A1-turn-sent-once-to-backend', group, 'final transcript commits once to existing /api/ai/chat/stream (no duplicate submission)',
      `aiResponding=${aiResp} requestSeen=${requestSeen} chatRequests=${chatCountAtAI} sent="${sentText}" dupEmits=${dupA.ok}/${dupB.ok}`,
      aiResp && requestSeen && chatCountAtAI === 1 && sentText === 'what is UpToSkills', { chatRequests: net.chatRequests.map(r => r.body?.messages?.slice(-1)) });

    const speaking = await waitLiveLabel(page, 'Speaking', 5000);
    const sSpeak = await snapshot(page);
    const liSpeak = await liveInfo(page);
    await screenshot(page, 'A1-speaking');
    record('A1-browser-tts-speaking', group, 'answer is spoken through browser speechSynthesis; state Speaking with Pause/Stop/Interrupt controls',
      `speaking=${speaking} spoken=${sSpeak.spoken.length} textMatches=${sSpeak.spoken[0] === ANSWER_TEXT} buttons=${liSpeak.liveButtons.join(',')}`,
      speaking && sSpeak.spoken.length === 1 && sSpeak.spoken[0] === ANSWER_TEXT && liSpeak.liveButtons.includes('Pause AI speech') && liSpeak.liveButtons.includes('Stop AI speech') && liSpeak.liveButtons.includes('Interrupt AI response and speak'), { spoken: sSpeak.spoken, liveButtons: liSpeak.liveButtons });

    // End the held utterance (simulates speechSynthesis onend) -> continuous conversation restarts capture.
    const endedChunks = await page.evaluate(() => window.__voiceAudit.finishAllSpeech());
    const relistened = await waitLiveLabel(page, 'Listening', 5000);
    await sleep(450);
    const s2 = await snapshot(page);
    const sAfter = await liveInfo(page);
    record('A1-continuous-loop-restarts-listening', group, 'after AI finishes speaking, live mode restarts listening once without extra chat submissions',
      `endedChunks=${endedChunks} relistened=${relistened} recognitions=${s2.recognitions.length} recStarted=${s2.recStarted} chatRequests=${net.chatRequests.length} spoken=${s2.spoken.length} label="${sAfter.label}"`,
      endedChunks >= 1 && relistened && s2.recognitions.length === 2 && s2.recognitions[1].startCount === 1 && s2.recognitions[0].hasHandlers === false && net.chatRequests.length === 1 && s2.spoken.length === 1 && sAfter.label === 'Listening', { s2, sAfter });

    // Ending the conversation cleans everything up.
    await clickLive(page, 'End voice conversation');
    const endedUi = await waitFor(page, async () => { const i = await liveInfo(page); return !i.barVisible && i.hasStart; }, 3000);
    const chipGone = await waitChipGone(page, 2000);
    const s3 = await snapshot(page);
    // A late event from the ended recognition must be ignored.
    await emitOnAnyRecognition(page, 1, 'late transcript after end', true);
    await sleep(600);
    const s4 = await snapshot(page);
    record('A1-end-conversation-cleanup', group, 'End stops recognition, clears state, ignores late events, and does not restart listening',
      `endedUi=${endedUi} chipGone=${chipGone} abortCount=${s3.recognitions[1]?.abortCount} lateChatRequests=${net.chatRequests.length} recognitions=${s4.recognitions.length} activeTracks=${s4.activeTracks} spokenAfter=${s4.spoken.length}`,
      endedUi && chipGone && s3.recognitions[1]?.abortCount === 1 && s4.recognitions[1].hasHandlers === false && net.chatRequests.length === 1 && s4.recognitions.length === 2 && s4.activeTracks === 0 && s4.spoken.length === 1, { s3, s4 });
    record('A1-no-page-errors', group, 'no uncaught page errors in live loop scenario', `pageErrors=${pageErrors.length}`, pageErrors.length === 0, { pageErrors });
  } finally {
    await session.context.close();
  }
}

// A2: Interrupt during AI response.
async function scenarioInterruptDuringResponse(browser) {
  const group = 'A. Browser speech APIs (mocked)';
  const session = await createSession(browser, { speech: BROWSER_SPEECH, chatDelayMs: 5000 });
  const { page, net, pageErrors } = session;
  try {
    await bootAssistant(session);
    await page.locator('.assistant-realtime-voice-control').click();
    await waitLiveLabel(page, 'Listening', 4000);
    await emitRecognition(page, 'What are UpToSkills leagues', true);
    const aiResp = await waitLiveLabel(page, 'AI responding…', 6000);
    const requestSeen = await waitFor(page, async () => net.chatRequests.length >= 1, 4000);
    const li = await liveInfo(page);
    record('A2-ai-responding-state', group, 'state "AI responding…" exposes Interrupt control while waiting for/streaming the answer',
      `aiResp=${aiResp} requestSeen=${requestSeen} chatRequests=${net.chatRequests.length} buttons=${li.liveButtons.join(',')}`,
      aiResp && requestSeen && net.chatRequests.length === 1 && li.liveButtons.includes('Interrupt AI response and speak'), li);
    await screenshot(page, 'A2-ai-responding');

    await clickLive(page, 'Interrupt AI response and speak');
    const relistened = await waitLiveLabel(page, 'Listening', 3000);
    const s1 = await snapshot(page);
    record('A2-interrupt-restarts-listening', group, 'Interrupt cancels the pending turn and immediately starts a fresh listening capture',
      `relistened=${relistened} recognitions=${s1.recognitions.length} secondStarted=${s1.recognitions[1]?.startCount} secondHasHandlers=${s1.recognitions[1]?.hasHandlers} firstHandlers=${s1.recognitions[0]?.hasHandlers} chatRequests=${net.chatRequests.length}`,
      relistened && s1.recognitions.length === 2 && s1.recognitions[1].startCount === 1 && s1.recognitions[1].hasHandlers === true && s1.recognitions[0].hasHandlers === false, s1);

    // Let the delayed response resolve; it must NOT be spoken.
    await sleep(2200);
    const s2 = await snapshot(page);
    const li2 = await liveInfo(page);
    record('A2-stale-answer-not-spoken', group, 'answer from the interrupted turn is not spoken and does not break the active capture',
      `spoken=${s2.spoken.length} label="${li2.label}" recognitions=${s2.recognitions.length} chatRequests=${net.chatRequests.length} activeTracks=${s2.activeTracks}`,
      s2.spoken.length === 0 && li2.label === 'Listening' && s2.recognitions.length === 2 && net.chatRequests.length === 1 && s2.activeTracks === 0, { s2, li2 });

    await clickLive(page, 'End voice conversation');
    await waitFor(page, async () => !(await liveInfo(page)).barVisible, 3000);
    const s3 = await snapshot(page);
    record('A2-interrupt-cleanup', group, 'End after interrupt leaves no active recognition or speech',
      `abortSecond=${s3.recognitions[1]?.abortCount} activeTracks=${s3.activeTracks}`, s3.recognitions[1]?.abortCount === 1 && s3.activeTracks === 0, s3);
    record('A2-no-page-errors', group, 'no uncaught page errors in interrupt scenario', `pageErrors=${pageErrors.length}`, pageErrors.length === 0, { pageErrors });
  } finally {
    await session.context.close();
  }
}

// A3: Pause / resume / stop speech / mute / unmute / interrupt while speaking.
async function scenarioLiveControls(browser) {
  const group = 'A. Browser speech APIs (mocked)';
  const session = await createSession(browser, { speech: BROWSER_SPEECH, speechDurationMs: null });
  const { page, net, pageErrors } = session;
  try {
    await bootAssistant(session);
    await page.locator('.assistant-realtime-voice-control').click();
    await waitLiveLabel(page, 'Listening', 4000);
    await emitRecognition(page, 'Tell me about UpToSkills', true);
    const speaking = await waitLiveLabel(page, 'Speaking', 7000);
    record('A3-speaking-held', group, 'held speech playback stays in Speaking until paused/stopped/ended',
      `speaking=${speaking} spoken=${(await snapshot(page)).spoken.length}`, speaking, await liveInfo(page));

    // Pause playback.
    await clickLive(page, 'Pause AI speech');
    const paused = await waitLiveLabel(page, 'Paused', 3000);
    const sPause = await snapshot(page);
    const liPause = await liveInfo(page);
    await screenshot(page, 'A3-paused');
    record('A3-pause-playback', group, 'Pause AI speech pauses synthesis and shows Paused with Resume',
      `paused=${paused} pauseCalls=${sPause.synth.pauseCalls} buttons=${liPause.liveButtons.join(',')}`,
      paused && sPause.synth.pauseCalls === 1 && liPause.liveButtons.includes('Resume voice conversation') && !liPause.liveButtons.includes('Pause AI speech') && liPause.liveButtons.includes('Stop AI speech'), { sPause, liPause });

    // Resume playback.
    await clickLive(page, 'Resume voice conversation');
    const resumed = await waitLiveLabel(page, 'Speaking', 3000);
    const sResume = await snapshot(page);
    record('A3-resume-playback', group, 'Resume voice conversation resumes the same speech playback',
      `resumed=${resumed} resumeCalls=${sResume.synth.resumeCalls} spoken=${sResume.spoken.length}`, resumed && sResume.synth.resumeCalls === 1 && sResume.spoken.length === 1, sResume);

    // Stop speech (End of playback without ending live session).
    await clickLive(page, 'Stop AI speech');
    const stopped = await waitLiveLabel(page, 'Paused', 3000);
    await sleep(600);
    const sStop = await snapshot(page);
    record('A3-stop-speech-pauses-loop', group, 'Stop AI speech cancels synthesis, parks the live session in Paused, and does not auto-restart listening',
      `stopped=${stopped} cancelCalls=${sStop.synth.cancelCalls} recognitions=${sStop.recognitions.length} chatRequests=${net.chatRequests.length}`,
      stopped && sStop.synth.cancelCalls >= 1 && sStop.recognitions.length === 1 && net.chatRequests.length === 1, sStop);

    // Resume conversation (listening) from paused.
    await clickLive(page, 'Resume voice conversation');
    const relisten = await waitLiveLabel(page, 'Listening', 4000);
    const sRe = await snapshot(page);
    record('A3-resume-conversation-listening', group, 'Resume from Paused starts a fresh capture and returns to Listening',
      `relisten=${relisten} recognitions=${sRe.recognitions.length} started=${sRe.recStarted} activeTracks=${sRe.activeTracks}`,
      relisten && sRe.recognitions.length === 2 && sRe.recognitions[1].startCount === 1 && sRe.activeTracks === 0, sRe);

    // Mute / unmute.
    await clickLive(page, 'Mute microphone');
    const muted = await waitLiveLabel(page, 'Muted', 3000);
    const liMuted = await liveInfo(page);
    await sleep(500);
    const sMute = await snapshot(page);
    await screenshot(page, 'A3-muted');
    record('A3-mute', group, 'Mute stops listening immediately (recognition aborted), shows Muted, offers Unmute',
      `muted=${muted} label="${liMuted.label}" rec2Aborts=${sMute.recognitions[1]?.abortCount} unmuteBtn=${liMuted.liveButtons.includes('Unmute microphone')} recognitions=${sMute.recognitions.length}`,
      muted && sMute.recognitions[1]?.abortCount === 1 && sMute.recognitions[1].hasHandlers === false && liMuted.liveButtons.includes('Unmute microphone') && sMute.recognitions.length === 2, { sMute, liMuted });

    await clickLive(page, 'Unmute microphone');
    const unmuted = await waitLiveLabel(page, 'Listening', 4000);
    const sUnmute = await snapshot(page);
    record('A3-unmute', group, 'Unmute starts a new capture once and returns to Listening',
      `unmuted=${unmuted} recognitions=${sUnmute.recognitions.length} started=${sUnmute.recStarted}`,
      unmuted && sUnmute.recognitions.length === 3 && sUnmute.recognitions[2].startCount === 1, sUnmute);

    // Second turn, then interrupt while Speaking. Use a question that the local
    // RAG step forwards to the mocked /api/ai/chat/stream gateway.
    await emitRecognition(page, 'what is UpToSkills', true);
    const speaking2 = await waitLiveLabel(page, 'Speaking', 7000);
    const secondRequestSeen = await waitFor(page, async () => net.chatRequests.length >= 2, 3000);
    const sBeforeInterrupt = await snapshot(page);
    await clickLive(page, 'Interrupt AI response and speak');
    const relisten2 = await waitLiveLabel(page, 'Listening', 4000);
    const sInterrupt = await snapshot(page);
    record('A3-interrupt-while-speaking', group, 'Interrupt during Speaking cancels speech and starts listening again',
      `speaking2=${speaking2} secondRequestSeen=${secondRequestSeen} relisten=${relisten2} spoken=${sBeforeInterrupt.spoken.length}->${sInterrupt.spoken.length} cancelCalls=${sInterrupt.synth.cancelCalls} recognitions=${sInterrupt.recognitions.length} chatRequests=${net.chatRequests.length}`,
      speaking2 && secondRequestSeen && relisten2 && sBeforeInterrupt.spoken.length === 2 && sInterrupt.synth.cancelCalls >= 2 && sInterrupt.recognitions.length === 4 && sInterrupt.recognitions[3].startCount === 1 && net.chatRequests.length === 2, { sBeforeInterrupt, sInterrupt });

    await clickLive(page, 'End voice conversation');
    await waitFor(page, async () => !(await liveInfo(page)).barVisible, 3000);
    const sEnd = await snapshot(page);
    record('A3-end-cleanup', group, 'End aborts the active recognition and leaves no live tracks',
      `abortLast=${sEnd.recognitions[3]?.abortCount} activeTracks=${sEnd.activeTracks}`, sEnd.recognitions[3]?.abortCount === 1 && sEnd.activeTracks === 0, sEnd);
    record('A3-no-page-errors', group, 'no uncaught page errors in live controls scenario', `pageErrors=${pageErrors.length}`, pageErrors.length === 0, { pageErrors });
  } finally {
    await session.context.close();
  }
}

// A4: Non-live push-to-talk transcription review, duplicate confirm guard, replay TTS reset.
async function scenarioTranscriptReviewAndReplay(browser) {
  const group = 'A. Browser speech APIs (mocked)';
  const session = await createSession(browser, { speech: BROWSER_SPEECH, chatDelayMs: 700, speechDurationMs: 300 });
  const { page, net, pageErrors } = session;
  try {
    await bootAssistant(session);
    await page.locator('button[aria-label="Start voice transcription"]').click();
    const listeningUi = await waitFor(page, async () => {
      const i = await liveInfo(page);
      return i.reviewText.includes('Listening…') && !i.barVisible;
    }, 4000);
    const sListen = await snapshot(page);
    record('A4-transcribe-listening', group, 'push-to-talk mic starts one recognition and shows the transcript review panel (not live mode)',
      `listeningUi=${listeningUi} recognitions=${sListen.recognitions.length} started=${sListen.recStarted} activeTracks=${sListen.activeTracks}`,
      listeningUi && sListen.recognitions.length === 1 && sListen.recStarted === 1 && sListen.activeTracks === 0, sListen);

    await emitRecognition(page, 'explain python', false);
    const interimUi = await waitFor(page, async () => (await liveInfo(page)).reviewText.includes('Listening: “explain python”'), 2500);
    record('A4-review-live-interim', group, 'interim transcript is shown inside the transcript review panel',
      `interimShown=${interimUi}`, interimUi, await liveInfo(page));

    await emitRecognition(page, 'explain python for data', true);
    const draftOk = await waitFor(page, async () => (await liveInfo(page)).draftValue === 'explain python for data', 5000);
    const liDraft = await liveInfo(page);
    await screenshot(page, 'A4-transcript-draft');
    record('A4-transcript-draft-ready', group, 'after silence commit the editable transcript draft appears for review (nothing sent yet)',
      `draft="${liDraft.draftValue}" chatRequests=${net.chatRequests.length}`,
      draftOk && net.chatRequests.length === 0 && liDraft.reviewText.includes('Send transcript'), liDraft);

    // Edit the draft, then double-click Send transcript before React can disable the button.
    // The edited text is a question the local RAG forwards to the mocked gateway.
    await page.locator('#assistant-transcript-draft').fill('what is UpToSkills');
    await page.evaluate(() => {
      const button = [...document.querySelectorAll('.assistant-transcript-actions button')].find(b => /Send transcript/.test(b.textContent || ''));
      button.click();
      button.click();
    });
    const generating = await waitFor(page, async () => {
      const i = await liveInfo(page);
      return i.reviewText.includes('Generating AI response…') || i.chip === 'AI responding…';
    }, 2500);
    const requestSeen = await waitFor(page, async () => net.chatRequests.length >= 1, 4000);
    await sleep(250);
    const requestsWhilePending = net.chatRequests.length;
    const lastBody = net.chatRequests[0]?.body;
    const sentText = lastBody?.messages?.[lastBody.messages.length - 1]?.content;
    const speaking = await waitChip(page, 'Speaking', 5000);
    const spokenEnd = await waitChipGone(page, 5000);
    const sDone = await snapshot(page);
    const liDone = await liveInfo(page);
    record('A4-confirm-single-submit-and-speak', group, 'Send transcript double-click submits exactly one request with the edited text, speaks the answer, then returns to Idle',
      `generating=${generating} requestSeen=${requestSeen} requests=${requestsWhilePending}->${net.chatRequests.length} sent="${sentText}" speaking=${speaking} idleAgain=${spokenEnd} chip="${liDone.chip}" draftGone=${liDone.draftValue === null} spoken=${sDone.spoken.length}`,
      generating && requestSeen && requestsWhilePending === 1 && net.chatRequests.length === 1 && sentText === 'what is UpToSkills' && speaking && spokenEnd && liDone.chip === '' && liDone.draftValue === null && sDone.spoken.length === 1 && sDone.spoken[0] === ANSWER_TEXT, { sDone, liDone });

    // Replay an assistant message: must speak and return to Idle (previously stuck in Speaking).
    const replay = page.locator('[role="log"] button[aria-label="Play assistant response audio"]').last();
    await replay.waitFor({ state: 'visible', timeout: 4000 });
    const sBeforeReplay = await snapshot(page);
    await replay.click();
    const replaySpeaking = await waitChip(page, 'Speaking', 3000);
    const replayIdle = await waitChipGone(page, 4000);
    const sReplay = await snapshot(page);
    const replayLabel = await page.evaluate(() => {
      const buttons = [...document.querySelectorAll('[role="log"] button[aria-label]')];
      return buttons.map(b => b.getAttribute('aria-label')).filter(l => /speaking|Play assistant response audio|speech generation/i.test(l));
    });
    const replayedText = sReplay.spoken.slice(sBeforeReplay.spoken.length).join(' ');
    record('A4-replay-returns-to-idle', group, 'replay TTS shows Speaking then resets to Idle and restores the Play button',
      `replaySpeaking=${replaySpeaking} idleAgain=${replayIdle} speakCalls=${sBeforeReplay.synth.speakCalls}->${sReplay.synth.speakCalls} replayedText="${replayedText}" buttons=${replayLabel.join(',')}`,
      replaySpeaking && replayIdle && sReplay.synth.speakCalls > sBeforeReplay.synth.speakCalls && replayedText.includes(ANSWER_TEXT) && replayLabel.includes('Play assistant response audio'), { sReplay, replayLabel });
    record('A4-no-page-errors', group, 'no uncaught page errors in transcript review scenario', `pageErrors=${pageErrors.length}`, pageErrors.length === 0, { pageErrors });
  } finally {
    await session.context.close();
  }
}

// A5: Microphone and recognition error states + recovery + empty-turn cap.
async function scenarioBrowserErrors(browser) {
  const group = 'A. Browser speech APIs (mocked)';
  const session = await createSession(browser, { speech: BROWSER_SPEECH });
  const { page, net, pageErrors } = session;
  try {
    await bootAssistant(session);
    const startBtn = page.locator('.assistant-realtime-voice-control');

    // Permission denied.
    await patchState(page, { gumBehavior: 'deny' });
    await startBtn.click();
    const denyOk = await waitFor(page, async () => {
      const i = await liveInfo(page);
      return i.error.includes('Microphone permission was denied') && !i.barVisible && i.chip === 'Voice error' && i.hasStart;
    }, 3000);
    await screenshot(page, 'A5-permission-denied');
    const sDeny = await snapshot(page);
    record('A5-permission-denied', group, 'NotAllowedError shows a clear permission error, returns to idle UI, and starts no recognition',
      `errorUi=${denyOk} recognitions=${sDeny.recognitions.length} gumCalls=${sDeny.gumCalls}`, denyOk && sDeny.recognitions.length === 0 && sDeny.gumCalls === 1, { sDeny, info: await liveInfo(page) });

    // No device.
    await patchState(page, { gumBehavior: 'notfound' });
    await startBtn.click();
    const noDeviceOk = await waitFor(page, async () => (await liveInfo(page)).error.includes('No microphone was detected'), 3000);
    record('A5-no-microphone', group, 'NotFoundError shows a clear "No microphone was detected" message',
      `errorUi=${noDeviceOk} recognitions=${(await snapshot(page)).recognitions.length}`, noDeviceOk && (await snapshot(page)).recognitions.length === 0, await liveInfo(page));

    // Device busy.
    await patchState(page, { gumBehavior: 'busy' });
    await startBtn.click();
    const busyOk = await waitFor(page, async () => (await liveInfo(page)).error.includes('The microphone is busy in another application'), 3000);
    record('A5-microphone-busy', group, 'NotReadableError shows a clear "microphone is busy" message',
      `errorUi=${busyOk} recognitions=${(await snapshot(page)).recognitions.length}`, busyOk && (await snapshot(page)).recognitions.length === 0, await liveInfo(page));

    // Recovery after grant.
    await patchState(page, { gumBehavior: 'grant' });
    await startBtn.click();
    const recovered = await waitLiveLabel(page, 'Listening', 4000);
    record('A5-recover-after-device-errors', group, 'clicking Start again after fixing permissions recovers into Listening',
      `recovered=${recovered} recognitions=${(await snapshot(page)).recognitions.length} error="${(await liveInfo(page)).error}"`,
      recovered && (await snapshot(page)).recognitions.length === 1 && (await liveInfo(page)).error === '', await liveInfo(page));

    // Recognition error: not-allowed.
    await emitRecognitionError(page, 'not-allowed');
    const notAllowedOk = await waitFor(page, async () => {
      const i = await liveInfo(page);
      return i.error.includes('Microphone permission was denied') && !i.barVisible && i.chip === 'Voice error';
    }, 3000);
    record('A5-recognition-not-allowed', group, 'SpeechRecognition "not-allowed" error ends live mode and reports permission denial',
      `errorUi=${notAllowedOk}`, notAllowedOk, await liveInfo(page));

    // Restart, then audio-capture error.
    await startBtn.click();
    await waitLiveLabel(page, 'Listening', 4000);
    await emitRecognitionError(page, 'audio-capture');
    const audioCaptureOk = await waitFor(page, async () => {
      const i = await liveInfo(page);
      return i.error.includes('Microphone audio capture failed') && !i.barVisible && i.chip === 'Voice error';
    }, 3000);
    record('A5-recognition-audio-capture', group, 'SpeechRecognition "audio-capture" error reports capture failure',
      `errorUi=${audioCaptureOk}`, audioCaptureOk, await liveInfo(page));

    // Restart, then network error (keeps live session paused-resumable).
    await startBtn.click();
    await waitLiveLabel(page, 'Listening', 4000);
    await emitRecognitionError(page, 'network');
    const networkOk = await waitFor(page, async () => {
      const i = await liveInfo(page);
      return i.error.includes('Speech recognition network connection was interrupted') && i.barVisible && i.chip === 'Voice error' && i.liveButtons.includes('Resume voice conversation');
    }, 3000);
    record('A5-recognition-network-error', group, 'network error keeps the live bar with a Resume action',
      `errorUi=${networkOk}`, networkOk, await liveInfo(page));

    // Resume from error, then 3 empty turns -> paused with guidance and no infinite retry loop.
    await clickLive(page, 'Resume voice conversation');
    const resumed = await waitLiveLabel(page, 'Listening', 4000);
    const recBefore = (await snapshot(page)).recognitions.length;
    for (let i = 0; i < 3; i += 1) {
      await sleep(i === 0 ? 120 : 700);
      const emitted = await emitRecognitionError(page, 'no-speech');
      if (!emitted.ok) break;
      if (i < 2) await waitFor(page, async () => (await snapshot(page)).recognitions.length === recBefore + i + 1, 2500);
    }
    const capped = await waitFor(page, async () => {
      const i = await liveInfo(page);
      return i.label === 'Paused' && i.error.includes('No speech was detected') && i.error.includes('Resume conversation');
    }, 4000);
    await sleep(900);
    const sCap = await snapshot(page);
    record('A5-empty-turn-loop-capped', group, 'three consecutive no-speech turns pause the live loop with guidance instead of retrying forever',
      `resumed=${resumed} capped=${capped} recognitions=${recBefore}->${sCap.recognitions.length}(expected +2 retries after 3 empty turns) chatRequests=${net.chatRequests.length} label="${(await liveInfo(page)).label}"`,
      resumed && capped && sCap.recognitions.length === recBefore + 2 && net.chatRequests.length === 0, { sCap, info: await liveInfo(page) });

    // Resume again works after cap.
    await clickLive(page, 'Resume voice conversation');
    const resumedAgain = await waitLiveLabel(page, 'Listening', 4000);
    record('A5-resume-after-cap', group, 'Resume conversation after the empty-turn cap starts listening again',
      `resumedAgain=${resumedAgain} recognitions=${(await snapshot(page)).recognitions.length}`, resumedAgain, await liveInfo(page));

    await clickLive(page, 'End voice conversation');
    await waitFor(page, async () => !(await liveInfo(page)).barVisible, 3000);
    const sEnd = await snapshot(page);
    record('A5-end-cleanup', group, 'End cleans up recognition and tracks after error recovery flows',
      `activeTracks=${sEnd.activeTracks} lastAborted=${sEnd.recognitions[sEnd.recognitions.length - 1]?.abortCount} chatRequests=${net.chatRequests.length}`,
      sEnd.activeTracks === 0 && sEnd.recognitions[sEnd.recognitions.length - 1]?.abortCount === 1 && net.chatRequests.length === 0, sEnd);
    record('A5-no-page-errors', group, 'no uncaught page errors in browser error scenario', `pageErrors=${pageErrors.length}`, pageErrors.length === 0, { pageErrors });
  } finally {
    await session.context.close();
  }
}

// B1: Server STT + server TTS live turn with VAD, continuous loop, resource cleanup.
async function scenarioServerLiveLoop(browser) {
  const group = 'B. Server STT/TTS path (mocked)';
  const session = await createSession(browser, { speech: SERVER_SPEECH, audioDurationMs: 320, transcriptionDelayMs: 300, chatDelayMs: 250 });
  const { page, net, pageErrors } = session;
  try {
    await bootAssistant(session);
    const li0 = await liveInfo(page);
    record('B1-server-mode-ready', group, 'server speech config enables live voice; no browser SpeechRecognition used',
      `startVisible=${li0.hasStart} text="${li0.startText}" recognitions=${(await snapshot(page)).recognitions.length}`,
      li0.hasStart && (await snapshot(page)).recognitions.length === 0, li0);

    await page.locator('.assistant-realtime-voice-control').click();
    const listening = await waitLiveLabel(page, 'Listening', 4000);
    const s1 = await snapshot(page);
    record('B1-listening-recorder-vad', group, 'live capture opens one mic stream, records with MediaRecorder, and starts AudioContext VAD',
      `listening=${listening} gumCalls=${s1.gumCalls} recorders=${s1.recorders.length} recording=${s1.recordingRecorders} activeTracks=${s1.activeTracks} openContexts=${s1.openContexts} recognitions=${s1.recognitions.length}`,
      listening && s1.gumCalls === 1 && s1.recorders.length === 1 && s1.recordingRecorders === 1 && s1.activeTracks === 1 && s1.openContexts === 1 && s1.recognitions.length === 0, s1);
    await screenshot(page, 'B1-listening');

    // Turn 1: speech then silence -> VAD commits -> transcription -> chat -> speech synthesis -> audio playback.
    await runServerVadTurn(page);
    const processing = await waitLiveLabel(page, 'Processing…', 6000);
    const sProcessing = await snapshot(page);
    record('B1-processing-state', group, 'silence VAD commits the turn, releases recorder/mic, and shows Processing…',
      `processing=${processing} transcriptionReq=${net.transcriptionRequests.length} recording=${sProcessing.recordingRecorders} activeTracks=${sProcessing.activeTracks} openContexts=${sProcessing.openContexts}`,
      processing && net.transcriptionRequests.length === 1 && sProcessing.recordingRecorders === 0 && sProcessing.activeTracks === 0 && sProcessing.openContexts === 0 && sProcessing.recorders[0].stopCount === 1, { sProcessing, net: { t: net.transcriptionRequests } });
    await screenshot(page, 'B1-processing');

    const aiResp = await waitLiveLabel(page, 'AI responding…', 5000);
    const speaking = await waitLiveLabel(page, 'Speaking', 6000);
    const sSpeak = await snapshot(page);
    const tr = net.transcriptionRequests[0];
    const chatBody = net.chatRequests[0]?.body;
    const sentText = chatBody?.messages?.[chatBody.messages.length - 1]?.content;
    await screenshot(page, 'B1-speaking');
    record('B1-turn-pipeline', group, 'recorded audio is transcribed via /api/ai/audio/transcriptions, sent to /api/ai/chat/stream, and spoken via /api/ai/audio/speech playback',
      `aiResp=${aiResp} speaking=${speaking} transcription=${net.transcriptionRequests.length}(bytes=${tr?.bytes},multipart=${/multipart\/form-data/.test(tr?.contentType || '')}) chat=${net.chatRequests.length} sent="${sentText}" speechReq=${net.speechRequests.length} speechTextMatches=${net.speechRequests[0]?.text === ANSWER_TEXT} audioPlays=${sSpeak.audioPlays} recognitions=${sSpeak.recognitions.length}`,
      aiResp && speaking && net.transcriptionRequests.length === 1 && tr.bytes > 0 && /multipart\/form-data/.test(tr.contentType) && net.chatRequests.length === 1 && sentText === 'Explain UpToSkills leagues' && net.speechRequests.length === 1 && net.speechRequests[0].text === ANSWER_TEXT && sSpeak.audioPlays === 1 && sSpeak.recognitions.length === 0, { sSpeak, speechRequests: net.speechRequests });

    // Audio ends -> loop restarts with a second recorder + mic stream.
    const relisten = await waitLiveLabel(page, 'Listening', 5000);
    await sleep(250);
    const s2 = await snapshot(page);
    record('B1-continuous-loop-new-capture', group, 'after server TTS playback completes, a fresh recorder and mic stream start for the next turn',
      `relisten=${relisten} recorders=${s2.recorders.length} recording=${s2.recordingRecorders} gumCalls=${s2.gumCalls} activeTracks=${s2.activeTracks} openContexts=${s2.openContexts} objectUrls=${s2.objectUrlsCreated}/${s2.objectUrlsRevoked} spokenBrowser=${s2.spoken.length}`,
      relisten && s2.recorders.length === 2 && s2.recordingRecorders === 1 && s2.gumCalls === 2 && s2.activeTracks === 1 && s2.openContexts === 1 && s2.objectUrlsCreated === 1 && s2.objectUrlsRevoked === 1 && s2.spoken.length === 0 && net.chatRequests.length === 1, s2);

    // Turn 2 completes the loop again.
    await runServerVadTurn(page);
    const turn2Speaking = await waitLiveLabel(page, 'Speaking', 9000);
    const relisten2 = await waitLiveLabel(page, 'Listening', 6000);
    await sleep(200);
    const s3 = await snapshot(page);
    record('B1-second-continuous-turn', group, 'second continuous turn completes transcription -> chat -> speech and returns to Listening',
      `turn2Speaking=${turn2Speaking} relisten2=${relisten2} transcription=${net.transcriptionRequests.length} chat=${net.chatRequests.length} speech=${net.speechRequests.length} audioPlays=${s3.audioPlays} recorders=${s3.recorders.length} recording=${s3.recordingRecorders} objectUrls=${s3.objectUrlsCreated}/${s3.objectUrlsRevoked}`,
      turn2Speaking && relisten2 && net.transcriptionRequests.length === 2 && net.chatRequests.length === 2 && net.speechRequests.length === 2 && s3.audioPlays === 2 && s3.recorders.length === 3 && s3.recordingRecorders === 1 && s3.objectUrlsCreated === 2 && s3.objectUrlsRevoked === 2, s3);

    await clickLive(page, 'End voice conversation');
    await waitFor(page, async () => !(await liveInfo(page)).barVisible, 3000);
    await sleep(150);
    const sEnd = await snapshot(page);
    record('B1-end-cleanup', group, 'End stops the active recorder/mic/VAD and revokes audio object URLs',
      `activeTracks=${sEnd.activeTracks} recording=${sEnd.recordingRecorders} openContexts=${sEnd.openContexts} urls=${sEnd.objectUrlsCreated}/${sEnd.objectUrlsRevoked} lastRecorder=${sEnd.recorders[sEnd.recorders.length - 1]?.state}`,
      sEnd.activeTracks === 0 && sEnd.recordingRecorders === 0 && sEnd.openContexts === 0 && sEnd.objectUrlsCreated === sEnd.objectUrlsRevoked && sEnd.recorders.every(r => r.state === 'inactive'), sEnd);
    record('B1-no-page-errors', group, 'no uncaught page errors in server live loop scenario', `pageErrors=${pageErrors.length}`, pageErrors.length === 0, { pageErrors });
  } finally {
    await session.context.close();
  }
}

// B2: Recorder race regression — stale recorder onstop must not tear down a newer capture.
async function scenarioRecorderRace(browser) {
  const group = 'B. Server STT/TTS path (mocked)';
  const session = await createSession(browser, { speech: SERVER_SPEECH, audioDurationMs: 300, recorderStopDelayMs: 1400 });
  const { page, net, pageErrors } = session;
  try {
    await bootAssistant(session);
    await page.locator('.assistant-realtime-voice-control').click();
    await waitLiveLabel(page, 'Listening', 4000);
    const s0 = await snapshot(page);
    record('B2-setup', group, 'recorder #1 is recording with an open mic stream', `recorders=${s0.recorders.length} recording=${s0.recordingRecorders} activeTracks=${s0.activeTracks}`, s0.recorders.length === 1 && s0.recordingRecorders === 1 && s0.activeTracks === 1, s0);
    const rec1Id = s0.recorders[0].id;

    // VAD calls finishRecorder(false): recorder #1 becomes inactive, its onstop is delayed 1400ms.
    await runServerVadTurn(page, 300);
    const stopIssued = await waitFor(page, async () => (await snapshot(page)).recorderEvents.includes(rec1Id + ':stop'), 6000);
    const sPending = await snapshot(page);
    record('B2-old-recorder-stop-pending', group, 'recorder #1 stop is issued and its async onstop has not fired yet',
      `stopIssued=${stopIssued} recorder1=${sPending.recorders[0]?.state} transcribeRequests=${net.transcriptionRequests.length}`,
      stopIssued && sPending.recorders[0].state === 'inactive' && net.transcriptionRequests.length === 0, sPending);

    // Mute and unmute before the old onstop fires.
    await clickLive(page, 'Mute microphone');
    const muted = await waitLiveLabel(page, 'Muted', 2500);
    await clickLive(page, 'Unmute microphone');
    const relisten = await waitLiveLabel(page, 'Listening', 3000);
    const sNew = await snapshot(page);
    record('B2-new-capture-started', group, 'Mute + Unmute while old onstop is pending starts recorder #2 on a fresh stream',
      `muted=${muted} relisten=${relisten} recorders=${sNew.recorders.length} recording=${sNew.recordingRecorders} gumCalls=${sNew.gumCalls} activeTracks=${sNew.activeTracks} openContexts=${sNew.openContexts}`,
      muted && relisten && sNew.recorders.length === 2 && sNew.recorders[0].state === 'inactive' && sNew.recorders[1].state === 'recording' && sNew.gumCalls === 2 && sNew.activeTracks === 1 && sNew.openContexts === 1, sNew);

    // Wait past the old recorder's delayed onstop.
    await sleep(1800);
    const sAfterOldOnstop = await snapshot(page);
    const liAfter = await liveInfo(page);
    record('B2-stale-onstop-does-not-break-new-capture', group, 'stale recorder #1 onstop leaves recorder #2, its stream, VAD timer, and listening state intact (no transcription of discarded audio)',
      `label="${liAfter.label}" recording=${sAfterOldOnstop.recordingRecorders} stream2=${JSON.stringify(sAfterOldOnstop.streams[1])} activeTracks=${sAfterOldOnstop.activeTracks} openContexts=${sAfterOldOnstop.openContexts} transcriptionReq=${net.transcriptionRequests.length} chatReq=${net.chatRequests.length}`,
      liAfter.label === 'Listening' && sAfterOldOnstop.recordingRecorders === 1 && sAfterOldOnstop.recorders[1].state === 'recording' && sAfterOldOnstop.streams[1].stopCalls === 0 && sAfterOldOnstop.streams[1].readyState === 'live' && sAfterOldOnstop.activeTracks === 1 && sAfterOldOnstop.openContexts === 1 && net.transcriptionRequests.length === 0 && net.chatRequests.length === 0, { sAfterOldOnstop, liAfter });

    // The surviving capture must complete a full turn.
    await runServerVadTurn(page, 350);
    const speaking = await waitLiveLabel(page, 'Speaking', 9000);
    const relistened = await waitLiveLabel(page, 'Listening', 6000);
    await sleep(200);
    const sDone = await snapshot(page);
    record('B2-new-capture-completes-turn', group, 'the new capture (recorder #2) commits via VAD and completes transcription -> chat -> speech',
      `speaking=${speaking} relistened=${relistened} transcriptionReq=${net.transcriptionRequests.length} chatReq=${net.chatRequests.length} speechReq=${net.speechRequests.length} audioPlays=${sDone.audioPlays} recorders=${sDone.recorders.length} recording=${sDone.recordingRecorders}`,
      speaking && relistened && net.transcriptionRequests.length === 1 && net.chatRequests.length === 1 && net.speechRequests.length === 1 && sDone.audioPlays === 1 && sDone.recorders.length === 3 && sDone.recordingRecorders === 1, sDone);

    await clickLive(page, 'End voice conversation');
    await waitFor(page, async () => !(await liveInfo(page)).barVisible, 3000);
    const sEnd = await snapshot(page);
    record('B2-end-cleanup', group, 'End cleans up recorder, tracks, AudioContext and object URLs',
      `activeTracks=${sEnd.activeTracks} recording=${sEnd.recordingRecorders} openContexts=${sEnd.openContexts} urls=${sEnd.objectUrlsCreated}/${sEnd.objectUrlsRevoked}`,
      sEnd.activeTracks === 0 && sEnd.recordingRecorders === 0 && sEnd.openContexts === 0 && sEnd.objectUrlsCreated === sEnd.objectUrlsRevoked, sEnd);
    record('B2-no-page-errors', group, 'no uncaught page errors in recorder race scenario', `pageErrors=${pageErrors.length}`, pageErrors.length === 0, { pageErrors });
  } finally {
    await session.context.close();
  }
}

// B3: Server TTS pause / resume / stop / interrupt controls.
async function scenarioServerControls(browser) {
  const group = 'B. Server STT/TTS path (mocked)';
  const session = await createSession(browser, { speech: SERVER_SPEECH, audioDurationMs: null });
  const { page, net, pageErrors } = session;
  try {
    await bootAssistant(session);
    await page.locator('.assistant-realtime-voice-control').click();
    await waitLiveLabel(page, 'Listening', 4000);
    await runServerVadTurn(page);
    const speaking = await waitLiveLabel(page, 'Speaking', 9000);
    const sSpeak = await snapshot(page);
    const liSpeak = await liveInfo(page);
    record('B3-server-audio-speaking', group, 'server speech audio plays through an Audio element; state Speaking with Pause/Stop/Interrupt',
      `speaking=${speaking} audioInstances=${sSpeak.audio.length} audioPlays=${sSpeak.audioPlays} buttons=${liSpeak.liveButtons.join(',')}`,
      speaking && sSpeak.audio.length === 1 && sSpeak.audioPlays === 1 && liSpeak.liveButtons.includes('Pause AI speech') && liSpeak.liveButtons.includes('Stop AI speech') && liSpeak.liveButtons.includes('Interrupt AI response and speak'), { sSpeak, liSpeak });
    await screenshot(page, 'B3-speaking');

    await clickLive(page, 'Pause AI speech');
    const paused = await waitLiveLabel(page, 'Paused', 3000);
    const sPause = await snapshot(page);
    const liPause = await liveInfo(page);
    await screenshot(page, 'B3-paused');
    record('B3-pause-audio', group, 'Pause AI speech pauses the Audio element and shows Paused with Resume',
      `paused=${paused} audioPauseCalls=${sPause.audio[0]?.pauseCalls} audioPaused=${sPause.audio[0]?.paused} buttons=${liPause.liveButtons.join(',')}`,
      paused && sPause.audio[0].pauseCalls >= 1 && sPause.audio[0].paused === true && liPause.liveButtons.includes('Resume voice conversation') && liPause.liveButtons.includes('Stop AI speech') && !liPause.liveButtons.includes('Pause AI speech'), { sPause, liPause });

    await clickLive(page, 'Resume voice conversation');
    const resumed = await waitLiveLabel(page, 'Speaking', 3000);
    const sResume = await snapshot(page);
    record('B3-resume-audio', group, 'Resume voice conversation resumes the same Audio element',
      `resumed=${resumed} audioPlayCalls=${sResume.audio[0]?.playCalls} audioPaused=${sResume.audio[0]?.paused} audioInstances=${sResume.audio.length}`,
      resumed && sResume.audio[0].playCalls === 2 && sResume.audio[0].paused === false && sResume.audio.length === 1, sResume);

    await clickLive(page, 'Stop AI speech');
    const stopped = await waitLiveLabel(page, 'Paused', 3000);
    await sleep(600);
    const sStop = await snapshot(page);
    record('B3-stop-audio', group, 'Stop AI speech releases audio (src cleared), pauses the live loop, and starts no new capture',
      `stopped=${stopped} srcEmpty=${sStop.audio[0]?.srcEmpty} recorders=${sStop.recorders.length} gumCalls=${sStop.gumCalls} urls=${sStop.objectUrlsCreated}/${sStop.objectUrlsRevoked}`,
      stopped && sStop.audio[0].srcEmpty === true && sStop.recorders.length === 1 && sStop.gumCalls === 1 && sStop.objectUrlsCreated === 1 && sStop.objectUrlsRevoked === 1, sStop);

    await clickLive(page, 'Resume voice conversation');
    const relisten = await waitLiveLabel(page, 'Listening', 4000);
    const sRelisten = await snapshot(page);
    record('B3-resume-conversation', group, 'Resume after Stop speech starts a fresh recorder on a fresh mic stream',
      `relisten=${relisten} recorders=${sRelisten.recorders.length} recording=${sRelisten.recordingRecorders} gumCalls=${sRelisten.gumCalls} activeTracks=${sRelisten.activeTracks}`,
      relisten && sRelisten.recorders.length === 2 && sRelisten.recordingRecorders === 1 && sRelisten.gumCalls === 2 && sRelisten.activeTracks === 1, sRelisten);

    // Interrupt while AI is responding on the second turn.
    net.chatDelayMs = 600;
    await runServerVadTurn(page);
    const aiResp = await waitLiveLabel(page, 'AI responding…', 9000);
    await clickLive(page, 'Interrupt AI response and speak');
    const relisten2 = await waitLiveLabel(page, 'Listening', 4000);
    await sleep(900);
    const sInt = await snapshot(page);
    record('B3-interrupt-during-ai-responding', group, 'Interrupt during AI responding aborts the stale answer (not spoken), starts a new recorder, and keeps listening',
      `aiResp=${aiResp} relisten=${relisten2} recorders=${sInt.recorders.length} recording=${sInt.recordingRecorders} speechReq=${net.speechRequests.length} audioInstances=${sInt.audio.length} chatReq=${net.chatRequests.length} activeTracks=${sInt.activeTracks}`,
      aiResp && relisten2 && sInt.recorders.length === 3 && sInt.recordingRecorders === 1 && net.speechRequests.length === 1 && sInt.audio.length === 1 && net.chatRequests.length === 2 && sInt.activeTracks === 1, sInt);

    await clickLive(page, 'End voice conversation');
    await waitFor(page, async () => !(await liveInfo(page)).barVisible, 3000);
    await sleep(150);
    const sEnd = await snapshot(page);
    record('B3-end-cleanup', group, 'End releases the active recorder, mic stream, AudioContext, and audio object URLs',
      `activeTracks=${sEnd.activeTracks} recording=${sEnd.recordingRecorders} openContexts=${sEnd.openContexts} urls=${sEnd.objectUrlsCreated}/${sEnd.objectUrlsRevoked}`,
      sEnd.activeTracks === 0 && sEnd.recordingRecorders === 0 && sEnd.openContexts === 0 && sEnd.objectUrlsCreated === sEnd.objectUrlsRevoked, sEnd);
    record('B3-no-page-errors', group, 'no uncaught page errors in server controls scenario', `pageErrors=${pageErrors.length}`, pageErrors.length === 0, { pageErrors });
  } finally {
    await session.context.close();
  }
}

// B4: Server speech error paths.
async function scenarioServerErrors(browser) {
  const group = 'B. Server STT/TTS path (mocked)';
  const session = await createSession(browser, { speech: SERVER_SPEECH, audioDurationMs: 300 });
  const { page, net, pageErrors } = session;
  try {
    await bootAssistant(session);
    await page.locator('.assistant-realtime-voice-control').click();
    await waitLiveLabel(page, 'Listening', 4000);

    // 4a: Speech synthesis HTTP 500.
    net.speechError = 'Speech synthesis provider is unavailable (mock).';
    await runServerVadTurn(page);
    const ttsErrorOk = await waitFor(page, async () => {
      const i = await liveInfo(page);
      return i.error.includes('Speech synthesis provider is unavailable') && i.chip === 'Voice error' && i.barVisible && i.liveButtons.includes('Resume voice conversation');
    }, 9000);
    const sTtsErr = await snapshot(page);
    await screenshot(page, 'B4-tts-error');
    record('B4-tts-http-error', group, 'speech synthesis HTTP failure surfaces the server error in an error state with Resume (no audio created)',
      `errorUi=${ttsErrorOk} audioInstances=${sTtsErr.audio.length} recording=${sTtsErr.recordingRecorders} activeTracks=${sTtsErr.activeTracks}`,
      ttsErrorOk && sTtsErr.audio.length === 0 && sTtsErr.recordingRecorders === 0 && sTtsErr.activeTracks === 0, { sTtsErr, info: await liveInfo(page) });

    await clickLive(page, 'Resume voice conversation');
    const resumed1 = await waitLiveLabel(page, 'Listening', 4000);
    record('B4-resume-after-tts-error', group, 'Resume after TTS error starts listening again', `resumed=${resumed1}`, resumed1, await liveInfo(page));

    // 4b: Audio playback rejected.
    net.speechError = null;
    await patchState(page, { audioPlayReject: true });
    await runServerVadTurn(page);
    const playRejectOk = await waitFor(page, async () => {
      const i = await liveInfo(page);
      return i.error.includes('Audio playback was blocked by the browser') && i.chip === 'Voice error' && i.barVisible;
    }, 9000);
    await sleep(250);
    const liPlayErr = await liveInfo(page);
    record('B4-audio-play-rejected', group, 'blocked audio.play() rejection shows an error and keeps the error state (not overwritten by cleanup)',
      `errorUi=${playRejectOk} chip="${liPlayErr.chip}" error="${liPlayErr.error}"`, playRejectOk && liPlayErr.chip === 'Voice error', liPlayErr);
    await patchState(page, { audioPlayReject: false });
    await clickLive(page, 'Resume voice conversation');
    const resumed2 = await waitLiveLabel(page, 'Listening', 4000);

    // 4c: Transcription HTTP 500.
    net.transcriptionError = 'Transcription provider rejected the audio (mock).';
    const chatsBefore = net.chatRequests.length;
    await runServerVadTurn(page);
    const transErrorOk = await waitFor(page, async () => {
      const i = await liveInfo(page);
      return i.error.includes('Transcription provider rejected the audio') && i.chip === 'Voice error';
    }, 9000);
    record('B4-transcription-http-error', group, 'transcription HTTP failure shows the server error and does not send anything to chat',
      `resumed=${resumed2} errorUi=${transErrorOk} chatRequests=${chatsBefore}->${net.chatRequests.length}`, resumed2 && transErrorOk && net.chatRequests.length === chatsBefore, await liveInfo(page));
    net.transcriptionError = null;
    await clickLive(page, 'Resume voice conversation');
    const resumed3 = await waitLiveLabel(page, 'Listening', 4000);

    // 4d: Interrupt while speech synthesis request is still loading (slow /api/ai/audio/speech).
    net.speechDelayMs = 900;
    const speechBefore = net.speechRequests.length;
    const audioBefore = (await snapshot(page)).audio.length;
    await runServerVadTurn(page);
    const speechRequestStarted = await waitFor(page, async () => net.speechRequests.length === speechBefore + 1, 9000);
    await clickLive(page, 'Interrupt AI response and speak');
    const resumed4 = await waitLiveLabel(page, 'Listening', 4000);
    await sleep(1100);
    const sInt = await snapshot(page);
    const liInt = await liveInfo(page);
    record('B4-interrupt-during-speech-loading', group, 'interrupt while /api/ai/audio/speech is pending aborts the request, creates no audio, and restarts listening',
      `resumed=${resumed3} speechStarted=${speechRequestStarted} relisten=${resumed4} speechReq=${net.speechRequests.length} audio=${audioBefore}->${sInt.audio.length} label="${liInt.label}" recording=${sInt.recordingRecorders} error="${liInt.error}"`,
      resumed3 && speechRequestStarted && resumed4 && sInt.audio.length === audioBefore && liInt.label === 'Listening' && sInt.recordingRecorders === 1 && liInt.error === '', { sInt, liInt });

    await clickLive(page, 'End voice conversation');
    await waitFor(page, async () => !(await liveInfo(page)).barVisible, 3000);
    const sEnd = await snapshot(page);
    record('B4-end-cleanup', group, 'End cleans up all resources after error paths', `activeTracks=${sEnd.activeTracks} recording=${sEnd.recordingRecorders} openContexts=${sEnd.openContexts}`, sEnd.activeTracks === 0 && sEnd.recordingRecorders === 0 && sEnd.openContexts === 0, sEnd);
    record('B4-no-page-errors', group, 'no uncaught page errors in server error scenario', `pageErrors=${pageErrors.length}`, pageErrors.length === 0, { pageErrors });
  } finally {
    await session.context.close();
  }
}

// B5: Voice message composer with server STT.
async function scenarioServerVoiceMessage(browser) {
  const group = 'B. Server STT/TTS path (mocked)';
  const session = await createSession(browser, { speech: SERVER_SPEECH, recorderStopDelayMs: 40 });
  const { page, net, pageErrors } = session;
  try {
    await bootAssistant(session);
    net.transcriptionText = 'Voice note about internships';

    // Permission denial first.
    await patchState(page, { gumBehavior: 'deny' });
    await page.locator('button[aria-label="Record voice message"]').click();
    const deniedOk = await waitFor(page, async () => (await page.locator('.assistant-voice-message-error').innerText().catch(() => '')).includes('Microphone permission was denied'), 3000);
    record('B5-voice-message-permission-denied', group, 'voice message recorder reports clear permission denial error',
      `errorUi=${deniedOk}`, deniedOk, { text: await page.locator('.assistant-voice-message-error').innerText().catch(() => '') });

    // Busy device message mapping in recorder hook.
    await patchState(page, { gumBehavior: 'busy' });
    await page.locator('button[aria-label="Record voice message"]').click();
    const busyOk = await waitFor(page, async () => (await page.locator('.assistant-voice-message-error').innerText().catch(() => '')).includes('microphone is busy in another application'), 3000);
    record('B5-voice-message-busy', group, 'voice message recorder reports microphone busy error', `errorUi=${busyOk}`, busyOk);

    // Record in server STT mode: no parallel browser recognition.
    await patchState(page, { gumBehavior: 'grant' });
    await page.locator('button[aria-label="Record voice message"]').click();
    const recordingOk = await page.locator('.assistant-voice-recording-state').waitFor({ state: 'visible', timeout: 3000 }).then(() => true).catch(() => false);
    const sRec = await snapshot(page);
    const recText = await page.locator('.assistant-voice-recording-state').innerText().catch(() => '');
    record('B5-recording-no-parallel-recognition', group, 'with server STT configured the recorder does not start a parallel browser SpeechRecognition listener',
      `recordingUi=${recordingOk} text="${recText.replace(/\s+/g, ' ').trim()}" recording=${sRec.recordingRecorders} activeTracks=${sRec.activeTracks} recognitions=${sRec.recognitions.length}`,
      recordingOk && /Recording/.test(recText) && sRec.recordingRecorders === 1 && sRec.activeTracks === 1 && sRec.recognitions.length === 0, sRec);

    await sleep(350);
    await page.locator('button[aria-label="Pause voice recording"]').click();
    const pausedText = await page.locator('.assistant-voice-recording-state').innerText().catch(() => '');
    const sPaused = await snapshot(page);
    await page.locator('button[aria-label="Resume voice recording"]').click();
    const resumedText = await page.locator('.assistant-voice-recording-state').innerText().catch(() => '');
    const sResumed = await snapshot(page);
    record('B5-recording-pause-resume', group, 'voice message recording supports pause and resume',
      `paused="${pausedText.replace(/\s+/g, ' ').trim()}" resumed="${resumedText.replace(/\s+/g, ' ').trim()}" recorderStates=${sPaused.recorders.map(r => r.state).join(',')}->${sResumed.recorders.map(r => r.state).join(',')}`,
      /paused/i.test(pausedText) && sPaused.recorders[sPaused.recorders.length - 1]?.state === 'paused' && !/paused/i.test(resumedText) && sResumed.recorders[sResumed.recorders.length - 1]?.state === 'recording', { sPaused, sResumed });

    await page.locator('button[aria-label="Finish voice recording"]').click();
    const previewOk = await page.locator('.assistant-voice-message-review').waitFor({ state: 'visible', timeout: 3000 }).then(() => true).catch(() => false);
    const previewText = await page.locator('.assistant-voice-message-review').innerText().catch(() => '');
    const hasPreviewAudio = await page.locator('.assistant-voice-message-review audio').count();
    const hasTranscriptInput = await page.locator('.assistant-voice-message-review input[placeholder="Type or edit recognized speech…"]').count();
    const sDraft = await snapshot(page);
    await screenshot(page, 'B5-voice-message-preview');
    record('B5-preview-and-mic-release', group, 'finishing recording releases the mic, shows audio preview + Send button, and hides manual transcript editing for server STT',
      `preview=${previewOk} hasAudio=${hasPreviewAudio === 1} transcriptInput=${hasTranscriptInput} activeTracks=${sDraft.activeTracks} recording=${sDraft.recordingRecorders} recognitions=${sDraft.recognitions.length}`,
      previewOk && /Voice message preview/.test(previewText) && hasPreviewAudio === 1 && hasTranscriptInput === 0 && sDraft.activeTracks === 0 && sDraft.recordingRecorders === 0 && sDraft.recognitions.length === 0, { previewText: previewText.replace(/\s+/g, ' ').slice(0, 160), sDraft });

    await page.locator('.assistant-voice-message-actions button', { hasText: 'Send voice message' }).click();
    const sentOk = await waitFor(page, async () => {
      const li = await liveInfo(page);
      return net.chatRequests.length === 1 && li.logText.includes('Voice note about internships');
    }, 6000);
    const sSent = await snapshot(page);
    const body = net.chatRequests[0]?.body;
    const sentText = body?.messages?.[body.messages.length - 1]?.content;
    const draftGone = await page.locator('.assistant-voice-message-review').count();
    record('B5-send-voice-message-server-stt', group, 'Send voice message uploads audio to /api/ai/audio/transcriptions, sends transcript to chat, and clears the draft',
      `sent=${sentOk} transcriptionReq=${net.transcriptionRequests.length} sentText="${sentText}" chatReq=${net.chatRequests.length} previewClosed=${draftGone === 0} activeTracks=${sSent.activeTracks}`,
      sentOk && net.transcriptionRequests.length === 1 && sentText === 'Voice note about internships' && draftGone === 0 && sSent.activeTracks === 0 && sSent.recognitions.length === 0, { sentText, chatRequests: net.chatRequests.length });
    record('B5-no-page-errors', group, 'no uncaught page errors in server voice message scenario', `pageErrors=${pageErrors.length}`, pageErrors.length === 0, { pageErrors });
  } finally {
    await session.context.close();
  }
}

// C: Browser-mode voice message recorder with parallel browser transcript + cancel + errors.
async function scenarioBrowserVoiceMessage(browser) {
  const group = 'C. Voice message recorder (browser STT)';
  const session = await createSession(browser, { speech: BROWSER_SPEECH, recorderStopDelayMs: 40 });
  const { page, net, pageErrors } = session;
  try {
    await bootAssistant(session);
    await page.locator('button[aria-label="Record voice message"]').click();
    const recordingOk = await page.locator('.assistant-voice-recording-state').waitFor({ state: 'visible', timeout: 3000 }).then(() => true).catch(() => false);
    await sleep(120);
    const s1 = await snapshot(page);
    record('C1-browser-recorder-starts-parallel-recognition', group, 'browser STT mode records audio and starts the browser SpeechRecognition transcript helper',
      `recordingUi=${recordingOk} recording=${s1.recordingRecorders} activeTracks=${s1.activeTracks} recognitions=${s1.recognitions.length} recStarted=${s1.recStarted}`,
      recordingOk && s1.recordingRecorders === 1 && s1.activeTracks === 1 && s1.recognitions.length === 1 && s1.recStarted === 1, s1);

    await emitRecognition(page, 'voice note from browser', true);
    await sleep(120);
    await page.locator('button[aria-label="Pause voice recording"]').click();
    await sleep(80);
    const sPause = await snapshot(page);
    await page.locator('button[aria-label="Resume voice recording"]').click();
    await sleep(150);
    const sResume = await snapshot(page);
    record('C2-pause-resume-restarts-transcript-helper', group, 'pausing stops the transcript helper; resuming starts a new one without duplicate listeners',
      `recAfterPause=${sPause.recognitions.length}(stopped=${sPause.recognitions[0]?.stopCount}) recAfterResume=${sResume.recognitions.length} recStarted=${sResume.recStarted} recording=${sResume.recordingRecorders}`,
      sPause.recognitions[0]?.stopCount >= 1 && sPause.recognitions[0].hasHandlers === true || sPause.recStopCalls >= 1 ? sResume.recognitions.length === 2 && sResume.recStarted === 2 && sResume.recordingRecorders === 1 : false, { sPause, sResume });

    await emitRecognition(page, 'voice note from browser', true);
    await sleep(120);
    await page.locator('button[aria-label="Finish voice recording"]').click();
    const previewOk = await page.locator('.assistant-voice-message-review').waitFor({ state: 'visible', timeout: 3000 }).then(() => true).catch(() => false);
    const input = page.locator('.assistant-voice-message-review input[placeholder="Type or edit recognized speech…"]');
    const inputValue = await input.inputValue().catch(() => '');
    const sDraft = await snapshot(page);
    record('C3-browser-transcript-prefilled-and-mic-released', group, 'finishing recording prefills the transcript from browser recognition and releases the microphone',
      `preview=${previewOk} transcript="${inputValue}" activeTracks=${sDraft.activeTracks} recording=${sDraft.recordingRecorders}`,
      previewOk && inputValue === 'voice note from browser' && sDraft.activeTracks === 0 && sDraft.recordingRecorders === 0, { sDraft, inputValue });
    await screenshot(page, 'C3-voice-message-preview');

    await input.fill('voice note from browser edited');
    await page.locator('.assistant-voice-message-actions button', { hasText: 'Send voice message' }).click();
    const sentOk = await waitFor(page, async () => net.chatRequests.length === 1 && (await liveInfo(page)).logText.includes('voice note from browser edited'), 5000);
    const body = net.chatRequests[0]?.body;
    const sentText = body?.messages?.[body.messages.length - 1]?.content;
    record('C4-browser-voice-message-sent', group, 'edited transcript is sent to the existing chat endpoint without server transcription',
      `sent=${sentOk} sentText="${sentText}" transcriptionReq=${net.transcriptionRequests.length} chatReq=${net.chatRequests.length}`,
      sentOk && sentText === 'voice note from browser edited' && net.transcriptionRequests.length === 0 && net.chatRequests.length === 1, { sentText });

    // Cancel recording discards everything and releases the mic.
    await page.locator('button[aria-label="Record voice message"]').click();
    await page.locator('.assistant-voice-recording-state').waitFor({ state: 'visible', timeout: 3000 }).catch(() => undefined);
    await sleep(150);
    const sBeforeCancel = await snapshot(page);
    await page.locator('button[aria-label="Cancel voice recording"]').click();
    await sleep(300);
    const sCancel = await snapshot(page);
    const previewAfterCancel = await page.locator('.assistant-voice-message-review').count();
    record('C5-cancel-recording-cleans-up', group, 'Cancel voice recording stops the recorder, aborts recognition, releases mic tracks, and discards the draft',
      `recordersBefore=${sBeforeCancel.recorders.length} activeTracksBefore=${sBeforeCancel.activeTracks} after: activeTracks=${sCancel.activeTracks} recording=${sCancel.recordingRecorders} recHasHandlers=${sCancel.recognitions[sCancel.recognitions.length - 1]?.hasHandlers} preview=${previewAfterCancel}`,
      sBeforeCancel.activeTracks === 1 && sCancel.activeTracks === 0 && sCancel.recordingRecorders === 0 && sCancel.recognitions[sCancel.recognitions.length - 1]?.hasHandlers === false && previewAfterCancel === 0, { sBeforeCancel, sCancel });
    record('C-no-page-errors', group, 'no uncaught page errors in browser voice message scenario', `pageErrors=${pageErrors.length}`, pageErrors.length === 0, { pageErrors });
  } finally {
    await session.context.close();
  }
}

// D: Resource cleanup on close / navigation / pending permission.
async function scenarioCleanup(browser) {
  const group = 'D. Resource cleanup';

  // D1: Closing the panel while live start awaits getUserMedia resolves the promise later.
  {
    const session = await createSession(browser, { speech: BROWSER_SPEECH });
    const { page, pageErrors } = session;
    try {
      await bootAssistant(session);
      await patchState(page, { gumBehavior: 'delay' });
      await page.locator('.assistant-realtime-voice-control').click();
      const requesting = await waitLiveLabel(page, 'Requesting mic…', 3000);
      await page.locator('button[aria-label="Close AI Assistant"]').click();
      await sleep(250);
      const resolved = await page.evaluate(() => Boolean(window.__voiceAudit.resolvePendingGum()));
      await sleep(400);
      const s = await snapshot(page);
      record('D1-close-during-pending-permission', group, 'closing the assistant while getUserMedia is pending stops the late stream and starts no recognition',
        `requesting=${requesting} resolved=${resolved} activeTracks=${s.activeTracks} stoppedTracks=${s.streams.filter(x => x.stopCalls > 0).length} recognitions=${s.recognitions.length} recorders=${s.recorders.length}`,
        requesting && resolved && s.activeTracks === 0 && s.streams.length === 1 && s.streams[0].stopCalls === 1 && s.recognitions.length === 0 && s.recorders.length === 0, s);
      record('D1-no-page-errors', group, 'no uncaught page errors in close-during-permission scenario', `pageErrors=${pageErrors.length}`, pageErrors.length === 0, { pageErrors });
    } finally {
      await session.context.close();
    }
  }

  // D2: Closing the panel while the voice message recorder awaits getUserMedia (unmounts composer).
  {
    const session = await createSession(browser, { speech: BROWSER_SPEECH, recorderStopDelayMs: 40 });
    const { page, pageErrors } = session;
    try {
      await bootAssistant(session);
      await patchState(page, { gumBehavior: 'delay' });
      await page.locator('button[aria-label="Record voice message"]').click();
      await sleep(200);
      const pending = await snapshot(page);
      await page.locator('button[aria-label="Close AI Assistant"]').click();
      await sleep(200);
      const resolved = await page.evaluate(() => Boolean(window.__voiceAudit.resolvePendingGum()));
      await sleep(450);
      const s = await snapshot(page);
      record('D2-voice-message-unmount-during-pending-permission', group, 'closing the assistant while voice-message getUserMedia is pending releases the late stream (no background recording)',
        `pending=${pending.pendingGum} resolved=${resolved} activeTracks=${s.activeTracks} streams=${s.streams.length} stopped=${s.streams.filter(x => x.stopCalls === 1).length} recorders=${s.recorders.length} recognitions=${s.recognitions.length}`,
        pending.pendingGum && resolved && s.streams.length === 1 && s.streams[0].stopCalls === 1 && s.activeTracks === 0 && s.recorders.length === 0 && s.recognitions.length === 0, s);
      record('D2-no-page-errors', group, 'no uncaught page errors in voice-message unmount scenario', `pageErrors=${pageErrors.length}`, pageErrors.length === 0, { pageErrors });
    } finally {
      await session.context.close();
    }
  }

  // D3: SPA navigation away while a live server-mode conversation is active unmounts the assistant.
  {
    const session = await createSession(browser, { speech: SERVER_SPEECH, audioDurationMs: 300 });
    const { page, pageErrors } = session;
    try {
      await bootAssistant(session);
      await page.locator('.assistant-realtime-voice-control').click();
      await waitLiveLabel(page, 'Listening', 4000);
      const before = await snapshot(page);
      await page.evaluate(() => {
        window.history.pushState({}, '', '/about');
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
      const navigated = await waitFor(page, async () => {
        const text = await page.locator('body').innerText().catch(() => '');
        return /About/i.test(text) && (await page.locator('.assistant-realtime-voice-control').count()) === 0;
      }, 5000);
      await sleep(400);
      const after = await snapshot(page);
      const openRecorders = after.recorders.filter(r => r.state === 'recording' || r.state === 'paused').length;
      record('D3-navigation-unmount-cleans-live-session', group, 'navigating away unmounts the assistant and stops recorder, mic tracks, and AudioContext (no background microphone)',
        `before:track=${before.activeTracks},rec=${before.recordingRecorders},ctx=${before.openContexts} navigated=${navigated} after:track=${after.activeTracks},rec=${openRecorders},ctx=${after.openContexts},stoppedTracks=${after.streams.filter(x => x.stopCalls === 1).length}`,
        navigated && before.activeTracks === 1 && after.activeTracks === 0 && openRecorders === 0 && after.openContexts === 0 && after.streams.every(x => x.stopCalls === 1), { before, after });
      record('D3-no-page-errors', group, 'no uncaught page errors during navigation unmount', `pageErrors=${pageErrors.length}`, pageErrors.length === 0, { pageErrors });
    } finally {
      await session.context.close();
    }
  }
}

// E: Unsupported browser (no SpeechRecognition, no server STT).
async function scenarioUnsupported(browser) {
  const group = 'E. Unsupported browser';
  const session = await createSession(browser, { speech: BROWSER_SPEECH, speechRecognition: false });
  const { page, pageErrors } = session;
  try {
    await bootAssistant(session);
    const li = await liveInfo(page);
    const s = await snapshot(page);
    const micBtn = page.locator('button[aria-label="Start voice transcription"]');
    const micDisabled = await micBtn.isDisabled().catch(() => null);
    const micTitle = await micBtn.getAttribute('title').catch(() => null);
    const noteText = await page.locator('.assistant-availability-note').innerText().catch(() => '');
    await screenshot(page, 'E-unsupported');
    record('E-unsupported-voice-unavailable', group, 'without SpeechRecognition or server STT, live voice is unavailable and the push-to-talk mic is disabled with guidance',
      `unavailable="${li.unavailable}" startVisible=${li.hasStart} micDisabled=${micDisabled} note="${noteText}"`,
      /Voice conversation unavailable in this browser/.test(li.unavailable) && !li.hasStart && micDisabled === true && /Speech recognition is unavailable in this browser/.test(noteText) && /Chrome\/Edge/.test(micTitle || ''), { li, noteText, micTitle, s });
    record('E-no-page-errors', group, 'no uncaught page errors in unsupported browser scenario', `pageErrors=${pageErrors.length}`, pageErrors.length === 0, { pageErrors });
  } finally {
    await session.context.close();
  }
}

/* ------------------------------------------------------------------ */
/* Runner                                                              */
/* ------------------------------------------------------------------ */
async function scenario(id, fn) {
  try {
    await fn();
  } catch (error) {
    record(`${id}-harness-exception`, 'Harness', 'scenario completes without harness exception', String((error && error.stack) || error).split('\n').slice(0, 3).join(' | '), false);
  }
}

(async () => {
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  console.log(`Voice audit (MOCKED speech APIs + MOCKED network) | base: ${BASE} | Chrome: ${browser.version()} | output: ${OUT}`);
  try {
    await scenario('A1', () => scenarioBrowserLiveLoop(browser));
    await scenario('A2', () => scenarioInterruptDuringResponse(browser));
    await scenario('A3', () => scenarioLiveControls(browser));
    await scenario('A4', () => scenarioTranscriptReviewAndReplay(browser));
    await scenario('A5', () => scenarioBrowserErrors(browser));
    await scenario('B1', () => scenarioServerLiveLoop(browser));
    await scenario('B2', () => scenarioRecorderRace(browser));
    await scenario('B3', () => scenarioServerControls(browser));
    await scenario('B4', () => scenarioServerErrors(browser));
    await scenario('B5', () => scenarioServerVoiceMessage(browser));
    await scenario('C', () => scenarioBrowserVoiceMessage(browser));
    await scenario('D', () => scenarioCleanup(browser));
    await scenario('E', () => scenarioUnsupported(browser));
  } finally {
    await browser.close();
  }
  const summary = {
    base: BASE,
    ranAt: new Date().toISOString(),
    mode: 'MOCKED speech APIs + MOCKED /api endpoints in a real Chromium browser (not real microphone/speech testing)',
    total: results.length,
    passed: results.filter(r => r.status === 'PASS').length,
    failed: results.filter(r => r.status === 'FAIL').length,
    results
  };
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(summary, null, 2));
  console.log(`SUMMARY total=${summary.total} passed=${summary.passed} failed=${summary.failed}`);
  if (summary.failed) process.exitCode = 1;
})().catch(error => { console.error('VOICE AUDIT FATAL', error); process.exit(2); });
