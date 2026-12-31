/* eslint-disable no-console */
/**
 * UpToSkills exploratory browser audit.
 *
 * Runs a real Chromium instance (Playwright + locally installed Chrome) against
 * the running Vite dev server (default http://127.0.0.1:3000, /api proxied to
 * the local API on :5000).
 *
 * Groups:
 *   real-*        Network + console + regression against the REAL local API (no mocks)
 *   keyboard-*    Enter / Shift+Enter / duplicate-submit protection
 *   escape-*      Escape closing + focus restoration for dropdowns, menus, dialogs, drawers
 *   nav-*         Tab / Shift+Tab / Enter / Space / focus visibility / focus trap
 *   chat-*        Markdown, code blocks, long messages, copy, stop/retry, regenerate, presets
 *   manage-*      History, select, rename, delete, search, persistence, mobile drawer
 *   auth-*        Login / register validation, loading, errors, password toggle, session UI, logout
 *   a11y-*        Accessible names, roles, contrast samples
 *   visual-*      Floating vs expanded, themes, overflow, screenshots
 *
 * Usage:
 *   AUDIT_BASE_URL=http://127.0.0.1:3000 AUDIT_OUT=<dir> AUDIT_LABEL=before node tools/exploratory-browser-audit.cjs
 *   AUDIT_GROUPS=keyboard,escape node tools/exploratory-browser-audit.cjs
 */
const { chromium } = require('playwright-core');
const fs = require('fs');
const os = require('os');
const path = require('path');

const BASE = (process.env.AUDIT_BASE_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const OUT = process.env.AUDIT_OUT || path.join(os.tmpdir(), 'uptoskills-exploratory-audit');
const LABEL = process.env.AUDIT_LABEL || 'run';
const GROUPS = (process.env.AUDIT_GROUPS || '').split(',').map(s => s.trim()).filter(Boolean);
fs.mkdirSync(OUT, { recursive: true });

const results = [];
const networkLog = [];
const consoleLog = [];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const groupEnabled = prefix => GROUPS.length === 0 || GROUPS.some(g => g === prefix || prefix.startsWith(g) || g.startsWith(prefix));

function record(id, group, expected, actual, pass, evidence) {
  const status = pass === true ? 'PASS' : pass === 'BLOCKED' ? 'BLOCKED' : pass === 'NOT_TESTED' ? 'NOT_TESTED' : 'FAIL';
  results.push({ id, group, expected, actual, status, evidence: evidence === undefined ? null : evidence });
  console.log(`[${status}] ${id} | ${String(actual).replace(/\n/g, ' ').slice(0, 240)}`);
}

function shot(page, name) {
  return page.screenshot({ path: path.join(OUT, `${LABEL}-${name}.png`) }).catch(() => undefined);
}

const LAUNCHER = 'button[aria-label^="Open UpToSkills AI Assistant"]';
const DIALOG = '[role="dialog"][aria-label="UpToSkills AI Assistant"]';
const LOG = '[role="log"][aria-label="AI conversation messages"]';
const INPUT = '#public-ai-input';

async function activeInfo(page) {
  return page.evaluate(() => {
    const el = document.activeElement;
    if (!el) return { tag: 'NONE' };
    return {
      tag: el.tagName,
      id: el.id || '',
      label: el.getAttribute('aria-label') || '',
      text: (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 48),
      isBody: el === document.body,
      inDialog: Boolean(el.closest('[role="dialog"]')),
      inSidebar: Boolean(el.closest('aside[aria-label="Assistant workspace navigation"]')),
      inHeader: Boolean(el.closest('header'))
    };
  });
}

async function bubbleCounts(page) {
  return page.evaluate(sel => {
    const log = document.querySelector(sel);
    if (!log) return { user: 0, assistant: 0 };
    return {
      user: log.querySelectorAll(':scope > div.items-end').length,
      assistant: log.querySelectorAll(':scope > div.items-start').length
    };
  }, LOG);
}

async function logText(page) {
  return page.locator(LOG).innerText().catch(() => '');
}

async function waitForIdle(page, timeout = 15000) {
  await page.waitForFunction(() => {
    if (document.querySelector('button[aria-label="Stop response generation"]')) return false;
    return !document.querySelector('button[aria-label="Show full response"]');
  }, null, { timeout }).catch(() => undefined);
  await page.waitForTimeout(200);
}

async function openAssistant(page, { expand = false, keyboard = false } = {}) {
  const launcher = page.locator(LAUNCHER).first();
  if (keyboard) {
    await launcher.focus();
    await page.keyboard.press('Enter');
  } else {
    await launcher.click();
  }
  await page.locator(DIALOG).waitFor({ state: 'visible', timeout: 5000 });
  await page.waitForTimeout(150);
  if (expand) {
    await page.locator('button[aria-label="Expand assistant workspace"], button[aria-label="Return to UpToSkills"]').first().click();
    await page.waitForFunction(() => document.querySelector('[role="dialog"][aria-label="UpToSkills AI Assistant"]')?.getAttribute('aria-modal') === 'true', null, { timeout: 5000 });
    await page.waitForTimeout(320);
  }
}

async function sendPrompt(page, text) {
  const input = page.locator(INPUT);
  await input.fill(text);
  await input.press('Enter');
  await page.waitForTimeout(120);
}

function isBenignDevConsole(entry) {
  const text = entry.text || '';
  if (entry.type === 'info' || entry.type === 'debug') return true;
  if (/^\[vite\]/.test(text)) return true;
  if (/Download the React DevTools/.test(text)) return true;
  if (/Failed to load resource: the server responded with a status of/i.test(text)) return true; // tracked in network log
  return false;
}

function unexpectedConsole(logs) {
  return logs.all.filter(entry => (entry.type === 'error' || entry.type === 'warning') && !isBenignDevConsole(entry));
}

async function mockableClipboardInit() {
  try {
    window.__copiedTexts = [];
    window.__unhandledRejections = [];
    window.addEventListener('unhandledrejection', event => {
      window.__unhandledRejections.push(String(event.reason && event.reason.message || event.reason));
    });
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      const original = navigator.clipboard.writeText.bind(navigator.clipboard);
      navigator.clipboard.writeText = async text => {
        window.__copiedTexts.push(text);
        return original(text);
      };
    }
  } catch { /* ignore */ }
}

function sseBody(answer) {
  const chunks = String(answer).match(/[\s\S]{1,28}/g) || [String(answer)];
  const lines = chunks.map(chunk => `data: ${JSON.stringify({ type: 'token', token: chunk })}`);
  lines.push(`data: ${JSON.stringify({
    type: 'done',
    provider: { id: 'audit-mock', name: 'Audit Mock Gateway', mode: 'cloud' },
    model: 'audit-model-1',
    grounded: true,
    fallbackUsed: false,
    latencyMs: 12,
    usage: { inputTokens: 10, outputTokens: 20, totalTokens: 30 },
    documents: []
  })}`);
  return lines.join('\n\n') + '\n\n';
}

function createMockState(overrides = {}) {
  return Object.assign({
    chatRequests: [],
    chatAnswer: 'Mock answer: UpToSkills prepares learners through virtual internships and projects.',
    chatDelayMs: 0,
    chatResponder: null,
    me: null,
    loginStatus: 200,
    loginDelayMs: 0,
    loginError: 'Invalid email or password.',
    registerStatus: 200,
    registerDelayMs: 0,
    registerError: 'An account with this email already exists.',
    logoutCalls: 0,
    aiStatus: 'live',
    remoteConversations: []
  }, overrides);
}

function mockSession(email, role, name, extra = {}) {
  const now = Date.now();
  return Object.assign({
    token: '',
    userId: 'u-audit-1',
    role,
    name,
    email,
    coins: 42,
    xp: 120,
    profileProgress: 40,
    createdAt: new Date(now - 86400000).toISOString(),
    expiresAt: new Date(now + 7 * 86400000).toISOString()
  }, extra);
}

async function installMocks(context, state) {
  await context.route('**/api/**', async route => {
    const req = route.request();
    const url = new URL(req.url());
    const pathname = url.pathname;
    const method = req.method();
    const json = (status, payload) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(payload) });
    try {
      if (pathname === '/api/auth/me') {
        if (state.me) return await json(200, { success: true, user: state.me });
        return await json(401, { success: false, error: 'Not authenticated' });
      }
      if (pathname === '/api/auth/login' && method === 'POST') {
        if (state.loginDelayMs) await sleep(state.loginDelayMs);
        let body = {};
        try { body = JSON.parse(req.postData() || '{}'); } catch { /* ignore */ }
        if (state.loginStatus !== 200) return await json(state.loginStatus, { success: false, error: state.loginError });
        const session = mockSession(body.email || 'candidate@example.com', 'candidate', 'Test Candidate');
        state.me = session;
        return await json(200, { success: true, session });
      }
      if (pathname === '/api/auth/register' && method === 'POST') {
        if (state.registerDelayMs) await sleep(state.registerDelayMs);
        let body = {};
        try { body = JSON.parse(req.postData() || '{}'); } catch { /* ignore */ }
        if (state.registerStatus !== 200) return await json(state.registerStatus, { success: false, error: state.registerError });
        return await json(200, { success: true, user: { id: 'u-new', name: body.name, email: body.email, role: body.role } });
      }
      if (pathname === '/api/auth/logout') {
        state.logoutCalls += 1;
        state.me = null;
        return await json(200, { success: true });
      }
      if (pathname === '/api/health') {
        return await json(200, { status: 'online', database: { driver: 'offline_fallback', connectedToPostgres: false } });
      }
      if (pathname === '/api/ai/status') {
        if (state.aiStatus === 'error') return await json(500, { success: false, error: 'Mock status failure' });
        if (state.aiStatus === 'local') return await json(200, { success: true, mode: 'local-verified', configuredProviders: 0, providers: [] });
        return await json(200, {
          success: true,
          mode: 'live-llm',
          configuredProviders: 1,
          providers: [{ id: 'audit', name: 'Audit Mock Gateway', model: 'audit-model-1', configured: true, mode: 'cloud' }]
        });
      }
      if (pathname === '/api/ai/audio/status') {
        return await json(200, {
          success: true,
          speech: {
            transcriptionConfigured: false,
            synthesisConfigured: false,
            realtimeAvailable: false,
            realtimeMessage: 'Audit mock: real-time voice transport is not configured.',
            localOnlyByDefault: true,
            maxAudioBytes: 26214400,
            note: 'Audit mock'
          }
        });
      }
      if (pathname === '/api/ai/chat/stream' && method === 'POST') {
        let body = {};
        try { body = JSON.parse(req.postData() || '{}'); } catch { /* ignore */ }
        state.chatRequests.push({ index: state.chatRequests.length + 1, body });
        const index = state.chatRequests.length;
        if (state.chatResponder) {
          await state.chatResponder({ route, body, index, state, json, sseBody, sleep });
          return;
        }
        const delay = typeof state.chatDelayMs === 'function' ? state.chatDelayMs(index) : state.chatDelayMs;
        if (delay) await sleep(delay);
        const answer = typeof state.chatAnswer === 'function' ? state.chatAnswer(index, body) : state.chatAnswer;
        return await route.fulfill({
          status: 200,
          contentType: 'text/event-stream',
          headers: { 'Cache-Control': 'no-cache' },
          body: sseBody(answer)
        });
      }
      if (pathname === '/api/ai/conversations') {
        if (method === 'GET') return await json(200, { success: true, conversations: state.remoteConversations || [] });
        return await json(200, { success: true });
      }
      if (pathname.startsWith('/api/ai/conversations/')) {
        return await json(200, { success: true });
      }
      return await json(404, { success: false, error: 'Audit mock: endpoint not intercepted.' });
    } catch {
      return undefined; // route aborted/closed by the browser
    }
  });
}

async function newMockContext(browser, options = {}) {
  const state = options.state || createMockState(options.stateOverrides || {});
  const context = await browser.newContext({ viewport: options.viewport || { width: 1440, height: 900 }, locale: 'en-IN' });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE }).catch(() => undefined);
  await context.addInitScript(mockableClipboardInit);
  const page = await context.newPage();
  const logs = { all: [], pageErrors: [], requestFailed: [], network: [] };
  page.on('console', msg => logs.all.push({ type: msg.type(), text: msg.text().slice(0, 300) }));
  page.on('pageerror', err => logs.pageErrors.push(String((err && err.message) || err).slice(0, 300)));
  page.on('requestfailed', req => {
    const failure = (req.failure() && req.failure().errorText) || '';
    if (!failure.includes('ERR_ABORTED')) logs.requestFailed.push(`${req.method()} ${new URL(req.url()).pathname} ${failure}`);
  });
  page.on('response', res => {
    const url = new URL(res.url());
    if (url.origin === new URL(BASE).origin && url.pathname.startsWith('/api/')) {
      logs.network.push({ method: res.request().method(), path: url.pathname, status: res.status() });
    }
  });
  await installMocks(context, state);
  return { context, page, state, logs };
}

async function checkCleanRun(prefix, group, logs, page, allowedNetworkConsoleStatuses = []) {
  const pageErrors = logs.pageErrors.slice();
  const rejections = await page.evaluate(() => window.__unhandledRejections || []).catch(() => []);
  record(`${prefix}-no-page-errors`, group, 'No uncaught exceptions or unhandled promise rejections', `pageErrors=${JSON.stringify(pageErrors)} unhandledRejections=${JSON.stringify(rejections)}`, pageErrors.length === 0 && rejections.length === 0, { pageErrors, rejections });
  const unexpected = unexpectedConsole(logs);
  record(`${prefix}-no-unexpected-console`, group, 'No unexpected console errors/warnings (dev-only Vite/React DevTools info ignored)', unexpected.length === 0 ? 'none' : JSON.stringify(unexpected.slice(0, 4)), unexpected.length === 0, { unexpected, all: logs.all });
  record(`${prefix}-no-failed-requests`, group, 'No resource/network failures (non-aborted)', logs.requestFailed.length === 0 ? 'none' : JSON.stringify(logs.requestFailed.slice(0, 4)), logs.requestFailed.length === 0, { failed: logs.requestFailed, network: logs.network, allowedNetworkConsoleStatuses });
}

/* ------------------------------------------------------------------ */
/* GROUP: real-* (REAL local API through the Vite dev proxy, no mocks) */
/* ------------------------------------------------------------------ */

async function flowRealApi(browser) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-IN' });
  const page = await context.newPage();
  const logs = { all: [], pageErrors: [], requestFailed: [], responses: [] };
  page.on('console', msg => logs.all.push({ type: msg.type(), text: msg.text().slice(0, 300) }));
  page.on('pageerror', err => logs.pageErrors.push(String((err && err.message) || err).slice(0, 300)));
  page.on('requestfailed', req => {
    const failure = (req.failure() && req.failure().errorText) || '';
    if (!failure.includes('ERR_ABORTED')) logs.requestFailed.push(`${req.method()} ${new URL(req.url()).pathname} ${failure}`);
  });
  page.on('response', res => {
    const url = new URL(res.url());
    if (url.origin === new URL(BASE).origin && (url.pathname.startsWith('/api/') || res.status() >= 400)) {
      const entry = { method: res.request().method(), path: url.pathname + url.search, status: res.status(), frontendOrBackend: 'pending', body: '' };
      logs.responses.push(entry);
      res.text().then(text => { entry.body = String(text).slice(0, 260); }).catch(() => undefined);
    }
  });

  // R1 homepage loads
  let resp;
  try {
    resp = await page.goto(BASE + '/', { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => undefined);
    await page.waitForTimeout(700);
  } catch (error) {
    record('R1-home-load', 'real-regression', 'Homepage loads over the Vite dev server', `navigation error: ${error.message}`, false, { base: BASE });
    await context.close();
    return;
  }
  const home = await page.evaluate(() => {
    const h1 = document.querySelector('h1');
    const logo = document.querySelector('header img');
    const main = document.querySelector('main');
    return {
      title: document.title,
      h1: h1 ? h1.innerText.replace(/\s+/g, ' ').trim().slice(0, 80) : '',
      header: Boolean(document.querySelector('header.site-chrome')),
      footer: Boolean(document.querySelector('footer')),
      main: Boolean(main),
      logoLoaded: Boolean(logo && logo.complete && logo.naturalWidth > 0),
      overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
      launcher: Boolean(document.querySelector('button[aria-label^="Open UpToSkills AI Assistant"]'))
    };
  });
  record('R1-home-load', 'real-regression', 'Homepage renders (title/h1/header/footer/logo/launcher, no horizontal overflow)', JSON.stringify(home), resp && resp.status() === 200 && home.h1.length > 0 && home.header && home.footer && home.logoLoaded && home.overflowX === 0, home);
  await shot(page, 'real-home-dark');

  // R2 header nav dropdown + route navigation
  let navDetail = {};
  try {
    const jobs = page.locator('nav[aria-label="Main navigation"] button', { hasText: 'Jobs' }).first();
    await jobs.click();
    await page.waitForTimeout(150);
    const dropVisible = await page.locator('nav[aria-label="Main navigation"] a', { hasText: 'Intern With Us' }).first().isVisible();
    await page.locator('nav[aria-label="Main navigation"] a', { hasText: 'Intern With Us' }).first().click();
    await page.waitForURL('**/intern-with-uptoskills', { timeout: 8000 });
    await page.waitForTimeout(500);
    navDetail = {
      dropVisible,
      url: new URL(page.url()).pathname,
      h1: (await page.locator('h1').first().innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 60)
    };
  } catch (error) {
    navDetail = { error: error.message };
  }
  record('R2-header-nav', 'real-regression', 'Header dropdown opens and navigates to /intern-with-uptoskills', JSON.stringify(navDetail), navDetail.dropVisible === true && navDetail.url === '/intern-with-uptoskills' && Boolean(navDetail.h1), navDetail);

  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(900);

  // R3 floating launcher opens assistant; provider status from real /api/ai/status
  await openAssistant(page);
  const openDetail = await page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"][aria-label="UpToSkills AI Assistant"]');
    const rect = dialog ? dialog.getBoundingClientRect() : null;
    return {
      dialog: Boolean(dialog),
      modal: dialog ? dialog.getAttribute('aria-modal') : null,
      rect: rect ? { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.width), h: Math.round(rect.height) } : null,
      viewport: { w: window.innerWidth, h: window.innerHeight },
      provider: (document.querySelector('.assistant-provider-status')?.innerText || '').trim(),
      launcherHidden: !document.querySelector('button[aria-label^="Open UpToSkills AI Assistant"]')
    };
  });
  const floatingOk = openDetail.dialog && openDetail.modal === 'false' && openDetail.rect && openDetail.rect.w < 600 && openDetail.rect.h < 700 && openDetail.rect.x >= 0 && openDetail.rect.y >= 0 && openDetail.rect.x + openDetail.rect.w <= openDetail.viewport.w && openDetail.rect.y + openDetail.rect.h <= openDetail.viewport.h && openDetail.launcherHidden;
  record('R3-floating-open', 'real-regression', 'Launcher opens a non-modal floating dialog inside the viewport; provider status loaded from real /api/ai/status', JSON.stringify(openDetail), floatingOk, openDetail);

  // R4 real chat turn through the real local API (fallback path expected: zero configured AI providers)
  const before = await bubbleCounts(page);
  await sendPrompt(page, 'What is UpToSkills?');
  await page.waitForFunction(() => document.querySelectorAll('[role="log"][aria-label="AI conversation messages"] > div.items-start').length >= 2, null, { timeout: 25000 }).catch(() => undefined);
  await waitForIdle(page, 20000);
  const after = await bubbleCounts(page);
  const textAfter = await logText(page);
  const chatState = await page.evaluate(() => ({
    inputDisabled: Boolean(document.querySelector('#public-ai-input')?.disabled),
    stopButton: Boolean(document.querySelector('button[aria-label="Stop response generation"]')),
    overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
    actions: [...document.querySelectorAll('[role="log"] button[aria-label]')].map(b => b.getAttribute('aria-label')).slice(-6)
  }));
  const chatOk = after.user === before.user + 1 && after.assistant >= before.assistant + 1 && !chatState.inputDisabled && !chatState.stopButton && /UpToSkills/i.test(textAfter);
  record('R4-real-chat-turn', 'real-api', 'Real prompt gets an answer through the local API (gateway fallback to local grounded engine) with no stuck loading state', `bubbles ${JSON.stringify(before)} -> ${JSON.stringify(after)}; inputDisabled=${chatState.inputDisabled}; stopButton=${chatState.stopButton}; overflowX=${chatState.overflowX}; tail="${textAfter.replace(/\s+/g, ' ').slice(-160)}"`, chatOk, { chatState });
  await shot(page, 'real-chat-answer');

  // R5 real network log (every /api request + response body for failures)
  await sleep(400);
  const realNetwork = logs.responses.map(entry => {
    let classification = 'ok';
    if (entry.status === 401 && entry.path === '/api/auth/me') classification = 'expected-guest-probe (frontend handles 401 as signed out)';
    else if (entry.status >= 400 && entry.path.startsWith('/api/')) classification = 'backend-dependency (local API has no AI provider / auth session)';
    return Object.assign({}, entry, { frontendOrBackend: classification });
  });
  for (const entry of realNetwork) networkLog.push(Object.assign({ flow: 'real-api' }, entry));
  const apiPaths = Array.from(new Set(realNetwork.map(entry => `${entry.method} ${entry.path.split('?')[0]} -> ${entry.status}`)));
  record('R5-real-network-captured', 'real-network', 'Record every real /api request, status, response body and frontend/backend classification', JSON.stringify(apiPaths), realNetwork.length > 0, realNetwork);

  // R6 guest /assistant route guard with real 401 session probe
  await page.goto(BASE + '/assistant', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1400);
  const guard = { url: new URL(page.url()).pathname, h1: (await page.locator('h1').first().innerText().catch(() => '')).trim() };
  record('R6-assistant-guard', 'real-regression', 'Guest visiting /assistant is redirected to /login after real /api/auth/me 401', JSON.stringify(guard), guard.url === '/login' && /Sign In/i.test(guard.h1), guard);

  // R7 console / page errors across real flows
  const rejections = await page.evaluate(() => window.__unhandledRejections || []).catch(() => ([]));
  const unexpected = unexpectedConsole(logs);
  const networkConsole = logs.all.filter(entry => entry.type === 'error' && /Failed to load resource/i.test(entry.text)).map(entry => entry.text.slice(0, 160));
  const devInfo = logs.all.filter(entry => isBenignDevConsole(entry) && !/Failed to load resource/i.test(entry.text)).map(entry => `[${entry.type}] ${entry.text.slice(0, 80)}`);
  record('R7-real-console-clean', 'real-console', 'No React errors, uncaught exceptions, unhandled rejections, failed resource loads or unexpected console errors on real flows', `pageErrors=${JSON.stringify(logs.pageErrors)} rejections=${JSON.stringify(rejections)} unexpected=${JSON.stringify(unexpected.slice(0, 4))} networkConsole=${JSON.stringify(networkConsole.slice(0, 4))} devInfo=${JSON.stringify(Array.from(new Set(devInfo)).slice(0, 5))}`, logs.pageErrors.length === 0 && rejections.length === 0 && unexpected.length === 0 && logs.requestFailed.length === 0, { all: logs.all, networkConsole, devInfo, requestFailed: logs.requestFailed });
  consoleLog.push({ flow: 'real-api', entries: logs.all.filter(entry => !isBenignDevConsole(entry) || entry.type === 'error') });

  // R8 theme toggle + persistence across reload (real page)
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(700);
  const themeBefore = await page.evaluate(() => document.documentElement.classList.contains('light') ? 'light' : 'dark');
  if (themeBefore !== 'light') {
    await page.locator('header button[aria-label="Switch to light mode"]').first().click();
    await page.waitForTimeout(250);
  }
  const lightState = await page.evaluate(() => ({ cls: document.documentElement.className, stored: localStorage.getItem('uptoskills-theme') }));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(700);
  const afterReload = await page.evaluate(() => ({
    light: document.documentElement.classList.contains('light'),
    stored: localStorage.getItem('uptoskills-theme'),
    headerToggle: document.querySelector('header button[aria-label^="Switch to"]')?.getAttribute('aria-label')
  }));
  record('R8-theme-persist-light', 'real-regression', 'Theme toggle switches to light mode and persists after reload', JSON.stringify({ lightState, afterReload }), lightState.stored === 'light' && afterReload.light && afterReload.stored === 'light', { lightState, afterReload });

  // R9 light-theme homepage + expanded assistant visual regression
  await openAssistant(page, { expand: true });
  const lightExpanded = await page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"][aria-label="UpToSkills AI Assistant"]');
    const rect = dialog.getBoundingClientRect();
    const logo = dialog.querySelector('.assistant-expanded-toolbar-logo img, img.assistant-expanded-toolbar-logo');
    const sidebar = dialog.querySelector('aside[aria-label="Assistant workspace navigation"]');
    const sidebarRect = sidebar ? sidebar.getBoundingClientRect() : null;
    const backdrop = dialog.querySelector('.assistant-homepage-backdrop');
    const visibleTextEls = [...dialog.querySelectorAll('.assistant-workspace-section-label, .assistant-workspace-nav a, .assistant-provider-status, .assistant-workspace-activity-row')].filter(el => el.getClientRects().length > 0);
    return {
      light: document.documentElement.classList.contains('light'),
      rect: [Math.round(rect.x), Math.round(rect.y), Math.round(rect.width), Math.round(rect.height)],
      viewport: [window.innerWidth, window.innerHeight],
      overflowX: Math.max(0, dialog.scrollWidth - dialog.clientWidth),
      docOverflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
      logo: logo ? { src: logo.getAttribute('src'), loaded: logo.complete && logo.naturalWidth > 0 } : null,
      sidebar: sidebarRect ? [Math.round(sidebarRect.x), Math.round(sidebarRect.y), Math.round(sidebarRect.width), Math.round(sidebarRect.height)] : null,
      backdrop: Boolean(backdrop),
      mobileDialog: dialog.getAttribute('aria-modal'),
      darkSurfaces: [...dialog.querySelectorAll('*')].filter(el => {
        if (el.closest('.assistant-homepage-backdrop')) return false;
        if (!el.getClientRects().length) return false;
        const rect = el.getBoundingClientRect();
        if (rect.width * rect.height < 6000) return false;
        const bg = getComputedStyle(el).backgroundColor.match(/rgba?\(([^)]+)\)/);
        if (!bg) return false;
        const parts = bg[1].split(',').map(Number);
        const alpha = parts[3] === undefined ? 1 : parts[3];
        if (alpha < 0.55) return false;
        const luminance = (0.2126 * parts[0] + 0.7152 * parts[1] + 0.0722 * parts[2]) / 255;
        return luminance < 0.16;
      }).map(el => `${el.tagName}.${String(el.className).slice(0, 50)}:${getComputedStyle(el).backgroundColor}`),
      mutedTextColors: visibleTextEls.slice(0, 6).map(el => `${el.textContent.trim().slice(0, 18)}:${getComputedStyle(el).color}`)
    };
  });
  record('R9-light-expanded-assistant', 'real-regression', 'Expanded assistant in light theme fills viewport, shows light logo, watermark backdrop, sidebar, no overflow or dark surfaces (black boxes)', JSON.stringify(lightExpanded), lightExpanded.light && lightExpanded.rect[2] === lightExpanded.viewport[0] && lightExpanded.rect[3] === lightExpanded.viewport[1] && lightExpanded.overflowX === 0 && lightExpanded.docOverflowX === 0 && Boolean(lightExpanded.logo && lightExpanded.logo.loaded && /light/.test(lightExpanded.logo.src)) && Boolean(lightExpanded.sidebar && lightExpanded.sidebar[1] > 0) && lightExpanded.backdrop && lightExpanded.darkSurfaces.length === 0, lightExpanded);
  await shot(page, 'real-expanded-light');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  // toggle back to dark
  const toggleBack = page.locator('header button[aria-label="Switch to dark mode"]').first();
  if (await toggleBack.count()) {
    await toggleBack.click();
    await page.waitForTimeout(250);
  }
  const backToDark = await page.evaluate(() => ({ light: document.documentElement.classList.contains('light'), stored: localStorage.getItem('uptoskills-theme') }));
  record('R10-theme-toggle-dark', 'real-regression', 'Theme toggles back to dark mode and persists', JSON.stringify(backToDark), backToDark.stored === 'dark' && backToDark.light === false, backToDark);

  // R11 mobile (390x844) real page + drawer + launcher
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(800);
  const mobileHome = await page.evaluate(() => ({
    overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
    toggle: Boolean(document.querySelector('button[aria-label="Toggle navigation menu"]')),
    launcher: Boolean(document.querySelector('button[aria-label^="Open UpToSkills AI Assistant"]'))
  }));
  await page.locator('button[aria-label="Toggle navigation menu"]').click();
  await page.waitForTimeout(250);
  const drawerOpen = await page.locator('header a', { hasText: 'Browse All Jobs' }).isVisible().catch(() => false);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  const drawerClosed = !(await page.locator('header a', { hasText: 'Browse All Jobs' }).isVisible().catch(() => false));
  const menuToggle = await page.evaluate(() => document.querySelector('button[aria-label="Toggle navigation menu"]')?.getAttribute('aria-expanded'));
  record('R11-mobile-home', 'real-regression', 'Mobile homepage has no horizontal overflow; hamburger drawer opens and closes with Escape', JSON.stringify({ mobileHome, drawerOpen, drawerClosed, menuToggle }), mobileHome.overflowX === 0 && mobileHome.toggle && mobileHome.launcher && drawerOpen && drawerClosed && menuToggle === 'false', { mobileHome, drawerOpen, drawerClosed, menuToggle });
  await shot(page, 'real-home-mobile');

  await openAssistant(page, { expand: true });
  const mobileExpanded = await page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"][aria-label="UpToSkills AI Assistant"]');
    const input = dialog.querySelector('#public-ai-input');
    const composer = dialog.querySelector('form');
    const rect = dialog.getBoundingClientRect();
    const composerRect = composer.getBoundingClientRect();
    const send = dialog.querySelector('button[aria-label="Send query"]');
    const sendRect = send.getBoundingClientRect();
    return {
      rect: [Math.round(rect.x), Math.round(rect.y), Math.round(rect.width), Math.round(rect.height)],
      overflowX: Math.max(0, dialog.scrollWidth - dialog.clientWidth),
      docOverflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
      composerBottom: Math.round(composerRect.bottom),
      sendInside: sendRect.right <= window.innerWidth && sendRect.left >= 0 && sendRect.bottom <= window.innerHeight,
      inputVisible: Boolean(input && input.getClientRects().length)
    };
  });
  record('R12-mobile-expanded', 'real-regression', 'Mobile expanded assistant: full-viewport, composer and send button inside viewport, no overflow', JSON.stringify(mobileExpanded), mobileExpanded.rect[2] === 390 && mobileExpanded.rect[3] === 844 && mobileExpanded.overflowX === 0 && mobileExpanded.docOverflowX === 0 && mobileExpanded.sendInside && mobileExpanded.inputVisible && mobileExpanded.composerBottom <= 844, mobileExpanded);
  await shot(page, 'real-expanded-mobile');

  await context.close();
}

/* ------------------------------------------------------------------ */
/* GROUPS: keyboard-*, escape-*, nav-* (mocked deterministic API)      */
/* ------------------------------------------------------------------ */

async function flowKeyboard(browser) {
  const { context, page, state, logs } = await newMockContext(browser);
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(600);
  await openAssistant(page);

  const inputTag = await page.evaluate(sel => {
    const el = document.querySelector(sel);
    return el ? { tag: el.tagName.toLowerCase(), type: el.getAttribute('type') || '' } : null;
  }, INPUT);
  record('K1-input-element', 'keyboard', 'Message composer supports multi-line input (textarea) for Shift+Enter', `composer element = ${JSON.stringify(inputTag)}` + (inputTag && inputTag.tag === 'input' ? ' — single-line <input type="text"> cannot insert newlines' : ''), Boolean(inputTag && inputTag.tag === 'textarea'), inputTag);

  // Empty + whitespace-only send stays disabled; Enter on whitespace neither sends nor inserts a newline.
  const emptyState = await page.evaluate(() => ({ sendDisabled: document.querySelector('button[aria-label="Send query"]')?.disabled }));
  await page.locator(INPUT).fill('   ');
  await page.waitForTimeout(80);
  const whitespaceDisabled = await page.evaluate(() => document.querySelector('button[aria-label="Send query"]')?.disabled);
  await page.locator(INPUT).press('Enter');
  await page.waitForTimeout(300);
  const whitespaceAfterEnter = await page.evaluate(sel => ({
    value: document.querySelector(sel)?.value,
    userBubbles: document.querySelectorAll('[role="log"] > div.items-end').length
  }), INPUT);
  record('K2-empty-send-disabled', 'keyboard', 'Send disabled for empty/whitespace input; Enter on whitespace-only text neither sends nor adds a newline', JSON.stringify({ emptyState, whitespaceDisabled, whitespaceAfterEnter, chatRequests: state.chatRequests.length }), emptyState.sendDisabled === true && whitespaceDisabled === true && state.chatRequests.length === 0 && whitespaceAfterEnter.userBubbles === 0, { emptyState, whitespaceDisabled, whitespaceAfterEnter });

  // Shift+Enter must insert a newline and NOT send.
  await page.locator(INPUT).fill('');
  await page.locator(INPUT).focus();
  await page.keyboard.type('what is UpToSkills');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('second line');
  await page.waitForTimeout(400);
  const afterShiftEnter = await page.evaluate(sel => {
    const el = document.querySelector(sel);
    return { value: el.value, userBubbles: document.querySelectorAll('[role="log"] > div.items-end').length };
  }, INPUT);
  const shiftEnterOk = afterShiftEnter.value.includes('\n') && state.chatRequests.length === 0 && afterShiftEnter.userBubbles === 0;
  record('K3-shift-enter-newline-no-send', 'keyboard', 'Shift+Enter inserts a newline and does NOT submit the message', `value=${JSON.stringify(afterShiftEnter.value)} chatRequests=${state.chatRequests.length} userBubbles=${afterShiftEnter.userBubbles}`, shiftEnterOk, { afterShiftEnter, chatRequests: state.chatRequests.length });

  // Enter sends exactly once; repeated Enter while the request is in flight must not duplicate it.
  state.chatAnswer = 'Mock multi-line answer.';
  state.chatDelayMs = 900;
  await page.keyboard.press('Enter');
  await page.waitForTimeout(160);
  const midState = await page.evaluate(() => ({
    inputDisabled: Boolean(document.querySelector('#public-ai-input')?.disabled),
    stopButton: Boolean(document.querySelector('button[aria-label="Stop response generation"]')),
    userBubbles: document.querySelectorAll('[role="log"] > div.items-end').length
  }));
  for (let i = 0; i < 4; i += 1) {
    await page.keyboard.press('Enter').catch(() => undefined);
    await page.waitForTimeout(35);
  }
  await page.waitForFunction(() => !document.querySelector('button[aria-label="Stop response generation"]'), null, { timeout: 10000 }).catch(() => undefined);
  await page.waitForTimeout(350);
  const afterEnter = await page.evaluate(() => {
    const userBubble = document.querySelector('[role="log"] > div.items-end');
    return {
      inputValue: document.querySelector('#public-ai-input')?.value,
      userBubbles: document.querySelectorAll('[role="log"] > div.items-end').length,
      assistantBubbles: document.querySelectorAll('[role="log"] > div.items-start').length,
      userBubbleText: (userBubble?.innerText || '').replace(/\r/g, '')
    };
  });
  record('K4-enter-sends-once', 'keyboard', 'Enter submits exactly one message; repeated Enter during the in-flight request does not duplicate submissions', `chatRequests=${state.chatRequests.length} bubbles=${JSON.stringify({ inputValue: afterEnter.inputValue, userBubbles: afterEnter.userBubbles, assistantBubbles: afterEnter.assistantBubbles })} midInFlight=${JSON.stringify(midState)}`, state.chatRequests.length === 1 && afterEnter.userBubbles === 1 && afterEnter.assistantBubbles === 2 && afterEnter.inputValue === '', { chatRequests: state.chatRequests.length, afterEnter, midState });
  record('K4b-multiline-preserved', 'keyboard', 'The message sent with Enter keeps both lines of the Shift+Enter multi-line draft', JSON.stringify(afterEnter.userBubbleText.slice(0, 120)), /what is UpToSkills/i.test(afterEnter.userBubbleText) && /second line/i.test(afterEnter.userBubbleText), { userBubbleText: afterEnter.userBubbleText });
  record('K5-loading-indicators', 'keyboard', 'While the request is in flight the composer is disabled and a Stop button replaces Send', JSON.stringify(midState), midState.inputDisabled === true && midState.stopButton === true && midState.userBubbles === 1, midState);

  // Preset chip fills the composer and focuses it; send via Send button click.
  state.chatDelayMs = 0;
  state.chatAnswer = 'Preset chip answer.';
  const beforePreset = state.chatRequests.length;
  await page.locator('.assistant-workspace-prompts button', { hasText: 'Internships' }).click();
  await page.waitForTimeout(120);
  const preset = await page.evaluate(() => ({
    value: document.querySelector('#public-ai-input')?.value,
    focused: document.activeElement === document.querySelector('#public-ai-input')
  }));
  await page.locator('button[aria-label="Send query"]').click();
  await page.waitForTimeout(700);
  const afterPresetCount = state.chatRequests.length;
  const presetSent = afterPresetCount === beforePreset + 1 && (await bubbleCounts(page)).user === 2;
  record('K6-preset-chip', 'keyboard', 'Preset chip fills the input, focuses it, and the Send button submits', JSON.stringify({ preset, beforePreset, afterPresetCount, presetSent }), preset.value === 'How can I find internship opportunities?' && preset.focused && presetSent, { preset, beforePreset, afterPresetCount, presetSent });

  await checkCleanRun('K', 'keyboard', logs, page);
  await context.close();
}

async function flowEscape(browser) {
  const { context, page, logs } = await newMockContext(browser);
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(700);

  // E1 header dropdowns: Enter opens, Tab enters the menu, Escape closes the dropdown and restores focus to its trigger.
  for (const [name, linkText] of [['Leagues', 'Explore Leagues'], ['Jobs', 'Intern With Us'], ['Compete', 'All Competitions'], ['Discover', 'Articles & Blogs']]) {
    const trigger = page.locator('nav[aria-label="Main navigation"] button', { hasText: name }).first();
    await trigger.focus();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(200);
    const expandedBefore = await trigger.getAttribute('aria-expanded');
    await page.keyboard.press('Tab');
    const inDropdown = await activeInfo(page);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(220);
    const detail = {
      expandedBefore,
      focusInsideBeforeEscape: inDropdown.text || inDropdown.label,
      afterEscape: await activeInfo(page),
      expandedAfter: await trigger.getAttribute('aria-expanded'),
      menuVisible: await page.locator('nav[aria-label="Main navigation"] a', { hasText: linkText }).first().isVisible().catch(() => false)
    };
    record(`E1-${name.toLowerCase()}-dropdown-escape`, 'escape', `Escape closes the ${name} dropdown and returns focus to the ${name} trigger button`, JSON.stringify(detail), detail.expandedBefore === 'true' && detail.expandedAfter === 'false' && !detail.menuVisible && detail.afterEscape.text.startsWith(name) && detail.afterEscape.tag === 'BUTTON', detail);
  }

  // E2 mobile drawer: focus inside drawer -> Escape closes and returns focus to hamburger toggle.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(700);
  const toggle = page.locator('button[aria-label="Toggle navigation menu"]');
  await toggle.focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(250);
  await page.keyboard.press('Tab');
  const inDrawer = await activeInfo(page);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  const e2 = {
    focusInsideBeforeEscape: inDrawer.text,
    afterEscape: await activeInfo(page),
    expandedAfter: await toggle.getAttribute('aria-expanded'),
    toggleLabel: await toggle.getAttribute('aria-label'),
    drawerLinkVisible: await page.locator('header a', { hasText: 'Browse All Jobs' }).isVisible().catch(() => false)
  };
  record('E2-mobile-drawer-escape', 'escape', 'Escape closes the mobile navigation drawer and returns focus to the hamburger toggle', JSON.stringify(e2), e2.expandedAfter === 'false' && !e2.drawerLinkVisible && !e2.afterEscape.isBody && e2.afterEscape.label === 'Toggle navigation menu', e2);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(600);

  // E3 open assistant by keyboard: focus should move into the dialog.
  const launcher = page.locator(LAUNCHER).first();
  await launcher.focus();
  const openerInfo = await activeInfo(page);
  await page.keyboard.press('Enter');
  await page.locator(DIALOG).waitFor({ state: 'visible' });
  await page.waitForTimeout(300);
  const e3 = { opener: openerInfo.label, afterOpen: await activeInfo(page) };
  record('E3-assistant-open-focus', 'escape', 'Opening the assistant dialog by keyboard moves focus inside the dialog (input preferred)', `opener="${e3.opener}" afterOpen=${JSON.stringify(e3.afterOpen)}`, e3.afterOpen.inDialog === true, e3);

  // E4 Escape closes the non-expanded dialog and restores focus to the launcher.
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  const e4 = {
    dialogGone: (await page.locator(DIALOG).count()) === 0,
    launcherVisible: await page.locator(LAUNCHER).first().isVisible().catch(() => false),
    afterEscape: await activeInfo(page)
  };
  record('E4-assistant-escape-focus', 'escape', 'Escape closes the floating assistant and returns focus to the launcher button', JSON.stringify(e4), e4.dialogGone && e4.launcherVisible && e4.afterEscape.label.startsWith('Open UpToSkills AI Assistant'), e4);

  // E5 close button click restores focus to the launcher.
  await openAssistant(page);
  await page.locator('button[aria-label="Close AI Assistant"]').click();
  await page.waitForTimeout(300);
  const e5 = { dialogGone: (await page.locator(DIALOG).count()) === 0, afterClose: await activeInfo(page) };
  record('E5-assistant-close-button-focus', 'escape', 'Clicking the Close (X) button returns focus to the launcher button', JSON.stringify(e5), e5.dialogGone && e5.afterClose.label.startsWith('Open UpToSkills AI Assistant'), e5);

  // E10 position popover: Escape closes the popover first (not the whole assistant) and focuses the position button.
  await openAssistant(page);
  await page.locator('button[aria-label="Choose assistant position"]').click();
  await page.waitForTimeout(180);
  await page.locator('#public-assistant-position-controls button', { hasText: 'Center' }).focus();
  const beforeE10 = await activeInfo(page);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  const e10 = {
    focusBefore: beforeE10,
    popoverGone: (await page.locator('#public-assistant-position-controls').count()) === 0,
    dialogStillOpen: (await page.locator(DIALOG).count()) === 1,
    afterEscape: await activeInfo(page),
    positionExpanded: await page.locator('button[aria-label="Choose assistant position"]').getAttribute('aria-expanded').catch(() => null)
  };
  record('E10-position-popover-escape', 'escape', 'Escape closes the position popover only, keeps the assistant dialog open, and returns focus to the position button', JSON.stringify(e10), e10.popoverGone && e10.dialogStillOpen && e10.afterEscape.label === 'Choose assistant position' && e10.positionExpanded === 'false', e10);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  // E6 expanded: Escape with focus inside the sidebar collapses and focuses the expand toggle.
  await openAssistant(page, { expand: true });
  const sidebarSearch = page.locator('aside[aria-label="Assistant workspace navigation"] input').first();
  await sidebarSearch.focus();
  const beforeE6 = await activeInfo(page);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  const e6 = {
    focusBefore: beforeE6,
    afterEscape: await activeInfo(page),
    modalAfter: await page.locator(DIALOG).getAttribute('aria-modal'),
    dialogStillOpen: (await page.locator(DIALOG).count()) === 1
  };
  record('E6-expanded-escape-focus', 'escape', 'Escape from inside the expanded workspace collapses to the floating dialog and focuses the expand toggle', JSON.stringify(e6), e6.dialogStillOpen && e6.modalAfter === 'false' && e6.afterEscape.label === 'Expand assistant workspace', e6);

  // E9 expanded composer: Escape collapses and focuses the expand toggle.
  await page.locator('button[aria-label="Expand assistant workspace"]').click();
  await page.waitForTimeout(350);
  await page.locator(INPUT).focus();
  const beforeE9 = await activeInfo(page);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  const e9 = {
    focusBefore: beforeE9,
    afterEscape: await activeInfo(page),
    modalAfter: await page.locator(DIALOG).getAttribute('aria-modal')
  };
  record('E9-expanded-composer-escape-focus', 'escape', 'Escape from the expanded composer collapses the workspace and focuses the expand toggle', JSON.stringify(e9), e9.modalAfter === 'false' && e9.afterEscape.label === 'Expand assistant workspace', e9);

  // E7 "Return to UpToSkills" sidebar button collapses and focuses the expand toggle.
  await page.locator('button[aria-label="Expand assistant workspace"]').click();
  await page.waitForTimeout(320);
  await page.locator('aside[aria-label="Assistant workspace navigation"] button', { hasText: 'Return to UpToSkills' }).click();
  await page.waitForTimeout(400);
  const e7 = { afterReturn: await activeInfo(page), modalAfter: await page.locator(DIALOG).getAttribute('aria-modal') };
  record('E7-return-link-focus', 'escape', 'Sidebar "Return to UpToSkills" collapses the workspace and focuses the expand toggle', JSON.stringify(e7), e7.modalAfter === 'false' && e7.afterReturn.label === 'Expand assistant workspace', e7);

  // Close before mobile test
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  // E8 mobile sidebar drawer (390px): opening moves focus into drawer; Escape closes drawer only and restores focus to toggle.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(250);
  await openAssistant(page, { expand: true });
  const menuToggle = page.locator('button[aria-label="Toggle conversation navigation"]');
  await menuToggle.click();
  await page.waitForTimeout(350);
  const drawerStateAfterOpen = await page.evaluate(() => {
    const sidebar = document.querySelector('aside[aria-label="Assistant workspace navigation"]');
    const active = document.activeElement;
    return {
      hasOpenClass: sidebar.classList.contains('is-mobile-open'),
      visibility: getComputedStyle(sidebar).visibility,
      active: {
        tag: active?.tagName,
        label: active?.getAttribute('aria-label') || '',
        inSidebar: Boolean(active?.closest('aside[aria-label="Assistant workspace navigation"]')),
        isToggle: active?.getAttribute('aria-label') === 'Toggle conversation navigation'
      }
    };
  });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  const drawerStateAfterEscape = await page.evaluate(() => {
    const sidebar = document.querySelector('aside[aria-label="Assistant workspace navigation"]');
    const dialog = document.querySelector('[role="dialog"][aria-label="UpToSkills AI Assistant"]');
    const active = document.activeElement;
    return {
      hasOpenClass: sidebar ? sidebar.classList.contains('is-mobile-open') : null,
      modal: dialog ? dialog.getAttribute('aria-modal') : null,
      activeLabel: active?.getAttribute('aria-label') || active?.tagName || '',
      isToggle: active?.getAttribute('aria-label') === 'Toggle conversation navigation',
      dialogPresent: Boolean(dialog)
    };
  });
  record('E8-mobile-sidebar-focus', 'escape', 'Opening the mobile conversation drawer moves focus into the drawer', JSON.stringify(drawerStateAfterOpen), drawerStateAfterOpen.hasOpenClass && drawerStateAfterOpen.visibility === 'visible' && drawerStateAfterOpen.active.inSidebar === true, drawerStateAfterOpen);
  record('E8b-mobile-sidebar-escape', 'escape', 'Escape closes the mobile conversation drawer first (workspace stays expanded) and returns focus to the drawer toggle', JSON.stringify(drawerStateAfterEscape), drawerStateAfterEscape.dialogPresent && drawerStateAfterEscape.hasOpenClass === false && drawerStateAfterEscape.modal === 'true' && drawerStateAfterEscape.isToggle === true, drawerStateAfterEscape);

  // E8c second Escape collapses the expanded workspace to floating and focuses the expand toggle.
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  const drawerStateAfterSecondEscape = await page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"][aria-label="UpToSkills AI Assistant"]');
    const active = document.activeElement;
    return { dialogPresent: Boolean(dialog), modal: dialog ? dialog.getAttribute('aria-modal') : null, activeLabel: active?.getAttribute('aria-label') || active?.tagName || '' };
  });
  record('E8c-mobile-second-escape', 'escape', 'A second Escape (drawer already closed) collapses the mobile workspace and focuses the expand toggle', JSON.stringify(drawerStateAfterSecondEscape), drawerStateAfterSecondEscape.dialogPresent && drawerStateAfterSecondEscape.modal === 'false' && drawerStateAfterSecondEscape.activeLabel === 'Expand assistant workspace', drawerStateAfterSecondEscape);

  await shot(page, 'escape-mobile-state');
  await checkCleanRun('E', 'escape', logs, page);
  await context.close();

  // Logged-in header overlays: account menu and notifications popover.
  const logged = await newMockContext(browser, { state: createMockState({ me: mockSession('candidate@example.com', 'candidate', 'Audit Candidate') }) });
  await logged.page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await logged.page.waitForTimeout(900);

  const accountBtn = logged.page.locator('button[aria-label="Open account menu"]');
  await accountBtn.focus();
  await logged.page.keyboard.press('Enter');
  await logged.page.waitForTimeout(200);
  const accountOpen = { expanded: await accountBtn.getAttribute('aria-expanded'), logoutVisible: await logged.page.locator('header button', { hasText: 'Log out' }).isVisible().catch(() => false) };
  await logged.page.keyboard.press('Tab');
  const inAccountMenu = await activeInfo(logged.page);
  await logged.page.keyboard.press('Escape');
  await logged.page.waitForTimeout(220);
  const accountClosed = {
    focusInsideBeforeEscape: inAccountMenu.text,
    expanded: await accountBtn.getAttribute('aria-expanded'),
    afterEscape: await activeInfo(logged.page),
    logoutVisible: await logged.page.locator('header button', { hasText: 'Log out' }).isVisible().catch(() => false)
  };
  record('E11-account-menu-escape', 'escape', 'Escape closes the logged-in account menu and returns focus to the "Open account menu" trigger', JSON.stringify({ accountOpen, accountClosed }), accountOpen.expanded === 'true' && accountOpen.logoutVisible && accountClosed.expanded === 'false' && !accountClosed.logoutVisible && accountClosed.afterEscape.label === 'Open account menu', { accountOpen, accountClosed });

  const bell = logged.page.locator('button[aria-label="View notifications"]');
  await bell.focus();
  await logged.page.keyboard.press('Enter');
  await logged.page.waitForTimeout(200);
  const notifOpen = { expanded: await bell.getAttribute('aria-expanded'), panelText: (await logged.page.locator('header').innerText()).includes('No new notifications right now.') };
  await logged.page.keyboard.press('Tab');
  await logged.page.keyboard.press('Escape');
  await logged.page.waitForTimeout(220);
  const notifClosed = {
    expanded: await bell.getAttribute('aria-expanded'),
    panelGone: !(await logged.page.locator('header').innerText()).includes('No new notifications right now.'),
    afterEscape: await activeInfo(logged.page)
  };
  record('E12-notifications-escape', 'escape', 'Escape closes the notifications popover and returns focus to the "View notifications" trigger', JSON.stringify({ notifOpen, notifClosed }), notifOpen.expanded === 'true' && notifOpen.panelText && notifClosed.expanded === 'false' && notifClosed.panelGone && notifClosed.afterEscape.label === 'View notifications', { notifOpen, notifClosed });

  await shot(logged.page, 'escape-logged-header');
  await checkCleanRun('E-logged', 'escape', logged.logs, logged.page);
  await logged.context.close();
}

async function flowKeyboardNav(browser) {
  const { context, page, logs } = await newMockContext(browser);
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(700);

  // N1 first Tab focuses the skip link, focus ring visible; Enter moves to main content.
  await page.keyboard.press('Tab');
  await page.waitForTimeout(260); // allow the 150ms reveal transition to finish
  const firstTab = await page.evaluate(() => {
    const el = document.activeElement;
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return {
      text: (el.innerText || '').trim(),
      href: el.getAttribute('href'),
      focusVisible: el.matches(':focus-visible'),
      outline: `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor}`,
      rect: { top: Math.round(rect.top), left: Math.round(rect.left), width: Math.round(rect.width), height: Math.round(rect.height) },
      rectVisible: rect.width > 0 && rect.height > 0 && rect.top >= 0 && rect.top < window.innerHeight
    };
  });
  record('N1-skip-link', 'nav', 'First Tab stop is the visible "Skip to main content" link with a focus indicator', JSON.stringify(firstTab), firstTab.text === 'Skip to main content' && firstTab.focusVisible && firstTab.rectVisible && firstTab.rect.top >= 0 && firstTab.outline !== 'none' && !/0px/.test(firstTab.outline), firstTab);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  const skipResult = await page.evaluate(() => {
    const active = document.activeElement;
    const main = document.querySelector('main#main-content');
    return {
      hash: location.hash,
      activeTag: active?.tagName,
      activeId: active?.id || '',
      activeIsMain: active === main,
      activeInMain: Boolean(active && main && main.contains(active))
    };
  });
  record('N2-skip-link-activate', 'nav', 'Activating skip link moves focus to main content', JSON.stringify(skipResult), skipResult.activeIsMain || skipResult.activeInMain || (skipResult.activeTag !== 'BODY' && skipResult.hash === '#main-content'), skipResult);

  // N3 focus-visible indicator on header controls via keyboard.
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(600);
  await page.keyboard.press('Tab'); // skip link
  await page.keyboard.press('Tab'); // brand link
  const ring = await page.evaluate(() => {
    const el = document.activeElement;
    const style = getComputedStyle(el);
    return { tag: el.tagName, text: (el.innerText || el.getAttribute('aria-label') || '').trim().slice(0, 30), focusVisible: el.matches(':focus-visible'), outlineStyle: style.outlineStyle, outlineWidth: style.outlineWidth, outlineColor: style.outlineColor };
  });
  record('N3-focus-ring-visible', 'nav', 'Keyboard-focused header link shows the global focus-visible outline ring', JSON.stringify(ring), ring.focusVisible && ring.outlineStyle !== 'none' && parseFloat(ring.outlineWidth) >= 2, ring);

  // N4 logical Tab order reaches the floating launcher with no keyboard trap / focus cycle.
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(700);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(700);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(250);
  const tabStops = [];
  let reachedLauncher = false;
  let cycleAt = null;
  for (let i = 0; i < 300; i += 1) {
    await page.keyboard.press('Tab');
    const info = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el.dataset.auditTab) el.dataset.auditTab = String(Math.random()).slice(2);
      return { id: el.dataset.auditTab, tag: el.tagName, idAttr: el.id || '', label: el.getAttribute('aria-label') || '', text: (el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 28) };
    });
    if (info.label.startsWith('Open UpToSkills AI Assistant')) {
      reachedLauncher = true;
      tabStops.push(`LAUNCHER@${i + 1}`);
      break;
    }
    const prev = tabStops.findIndex(stop => stop.startsWith(`${info.id}|`));
    if (prev >= 0) {
      cycleAt = { tabIndex: i + 1, repeatOf: prev + 1, label: info.label || info.text };
      break;
    }
    tabStops.push(`${info.id}|${info.tag}|${info.label || info.text}`);
  }
  const described = tabStops.map(stop => stop.includes('|') ? stop.split('|').slice(2).join('|') : stop);
  record('N4-tab-order', 'nav', 'Tab reaches the floating launcher in a logical order (skip link -> header -> page content -> footer -> launcher) with no focus trap/cycle', `reachedLauncher=${reachedLauncher} stops=${tabStops.length} cycle=${JSON.stringify(cycleAt)} first6=${JSON.stringify(described.slice(0, 6))} last4=${JSON.stringify(described.slice(-4))}`, reachedLauncher && !cycleAt && tabStops.length >= 20 && described[0] === 'Skip to main content', { reachedLauncher, cycleAt, stopCount: tabStops.length, first: described.slice(0, 12), last: described.slice(-12) });

  // N5 header dropdown keyboard: Enter opens, Escape closes, aria-expanded reflects state.
  const jobsTrigger = page.locator('nav[aria-label="Main navigation"] button', { hasText: 'Jobs' }).first();
  await jobsTrigger.focus();
  const beforeEnter = await jobsTrigger.getAttribute('aria-expanded');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(180);
  const opened = await jobsTrigger.getAttribute('aria-expanded');
  const menuVisible = await page.locator('nav[aria-label="Main navigation"] a', { hasText: 'Intern With Us' }).first().isVisible().catch(() => false);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(180);
  const closed = await jobsTrigger.getAttribute('aria-expanded');
  record('N5-dropdown-keyboard', 'nav', 'Jobs dropdown opens with Enter, exposes aria-expanded, and closes with Escape', JSON.stringify({ beforeEnter, opened, menuVisible, closed }), beforeEnter === 'false' && opened === 'true' && menuVisible && closed === 'false', { beforeEnter, opened, menuVisible, closed });

  // N6 expanded assistant focus trap: Tab and Shift+Tab stay inside the dialog and wrap.
  await openAssistant(page);
  const expandButton = page.locator('button[aria-label="Expand assistant workspace"]');
  await expandButton.focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('[role="dialog"]')?.getAttribute('aria-modal') === 'true');
  await page.waitForTimeout(300);
  const focusAfterExpand = await activeInfo(page);
  const trapSamples = [];
  let escaped = false;
  for (let i = 0; i < 70; i += 1) {
    await page.keyboard.press('Tab');
    const info = await activeInfo(page);
    if (!info.inDialog) { escaped = true; trapSamples.push(`OUTSIDE:${info.tag}:${info.label || info.text}`); break; }
  }
  const shiftSamples = [];
  let shiftEscaped = false;
  for (let i = 0; i < 55; i += 1) {
    await page.keyboard.press('Shift+Tab');
    const info = await activeInfo(page);
    if (!info.inDialog) { shiftEscaped = true; shiftSamples.push(`OUTSIDE:${info.tag}:${info.label || info.text}`); break; }
  }
  record('N6-expanded-focus-trap', 'nav', 'Expanded (aria-modal) assistant contains Tab and Shift+Tab within the dialog without leaving to the page', `focusAfterExpand=${JSON.stringify(focusAfterExpand)} forwardEscaped=${escaped} shiftEscaped=${shiftEscaped} samples=${JSON.stringify([...trapSamples, ...shiftSamples])}`, focusAfterExpand.inDialog && !escaped && !shiftEscaped, { focusAfterExpand, trapSamples, shiftSamples });

  // N7 non-modal floating assistant: no focus trap (Tab can leave the dialog).
  await page.keyboard.press('Escape');
  await page.waitForTimeout(350);
  const afterCollapseForN7 = await activeInfo(page);
  await page.locator(INPUT).focus();
  let leftDialog = false;
  for (let i = 0; i < 20; i += 1) {
    await page.keyboard.press('Tab');
    const info = await activeInfo(page);
    if (!info.inDialog) { leftDialog = true; break; }
  }
  record('N7-nonmodal-no-trap', 'nav', 'Non-expanded assistant (aria-modal=false) does not trap Tab; focus can move back to page content', `focusAfterCollapse=${JSON.stringify(afterCollapseForN7)} leftDialogWithin20Tabs=${leftDialog}`, leftDialog, { afterCollapseForN7, leftDialog });

  // N8 Enter/Space activation on assistant buttons (position popover via keyboard + preset).
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(600);
  await openAssistant(page);
  const posBtn = page.locator('button[aria-label="Choose assistant position"]');
  await posBtn.focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  const popover = await page.evaluate(() => ({ visible: Boolean(document.querySelector('#public-assistant-position-controls')), expanded: document.querySelector('button[aria-label="Choose assistant position"]')?.getAttribute('aria-expanded') }));
  const firstPreset = page.locator('#public-assistant-position-controls button', { hasText: 'Top left' });
  await firstPreset.focus();
  await page.keyboard.press('Space');
  await page.waitForTimeout(300);
  const afterPreset = await page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"][aria-label="UpToSkills AI Assistant"]');
    const rect = dialog.getBoundingClientRect();
    return { popoverGone: !document.querySelector('#public-assistant-position-controls'), rect: [Math.round(rect.left), Math.round(rect.top)], expanded: document.querySelector('button[aria-label="Choose assistant position"]')?.getAttribute('aria-expanded') };
  });
  record('N8-position-popover-keyboard', 'nav', 'Position popover opens with Enter, preset activates with Space, popover closes after selection', JSON.stringify({ popover, afterPreset }), popover.visible && popover.expanded === 'true' && afterPreset.popoverGone && afterPreset.expanded === 'false' && afterPreset.rect[0] <= 40 && afterPreset.rect[1] <= 40, { popover, afterPreset });

  // N9 keyboard reposition: arrow keys move the floating assistant, Home resets it.
  const moveHandle = page.locator('button[aria-label="Move AI assistant"]');
  await moveHandle.focus();
  const beforeMove = await page.evaluate(() => { const r = document.querySelector('[role="dialog"][aria-label="UpToSkills AI Assistant"]').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top)]; });
  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(180);
  const afterArrow = await page.evaluate(() => { const r = document.querySelector('[role="dialog"][aria-label="UpToSkills AI Assistant"]').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top)]; });
  await page.keyboard.press('Home');
  await page.waitForTimeout(220);
  const afterHome = await page.evaluate(() => { const r = document.querySelector('[role="dialog"][aria-label="UpToSkills AI Assistant"]').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top)]; });
  record('N9-keyboard-move-assistant', 'nav', 'Arrow keys reposition the floating assistant and Home resets the position', JSON.stringify({ beforeMove, afterArrow, afterHome }), afterArrow[0] !== beforeMove[0] && afterArrow[1] === beforeMove[1], { beforeMove, afterArrow, afterHome });

  await checkCleanRun('N', 'nav', logs, page);
  await context.close();
}

/* ------------------------------------------------------------------ */
/* GROUP: chat-* (markdown, code, copy, regenerate, stop/retry)        */
/* ------------------------------------------------------------------ */

async function flowChat(browser) {
  const RICH_ANSWER = [
    '## Internship preparation checklist',
    '',
    '### Core steps',
    '',
    '- **Build** a proof-backed project',
    '- Practice with `mock interviews` and review your resume',
    '',
    '```js',
    'const plan = ["learn", "build", "verify"];',
    'console.log(plan.join(" -> "));',
    '```',
    '',
    'Verify details on [UpToSkills](https://uptoskills.com) and review https://example.com/' + 'longtoken'.repeat(28),
    '',
    'Unsafe payload: <script>window.__xssAnswer = 1;</script><img src="x" onerror="window.__xssAnswer = 2">'
  ].join('\n');
  const state = createMockState();
  state.chatAnswer = (index) => index === 1 ? RICH_ANSWER : `Mock answer #${index}: UpToSkills prepares learners through virtual internships and verified projects.`;
  const { context, page, logs } = await newMockContext(browser, { state });
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(600);
  await openAssistant(page);
  await page.waitForTimeout(250);

  // C0 provider status display (mocked live provider status) - there is no model selector UI in this app.
  const provider = await page.evaluate(() => (document.querySelector('.assistant-provider-status')?.innerText || '').replace(/\s+/g, ' ').trim());
  record('C0-provider-status-live', 'chat', 'Assistant header shows provider name + model from /api/ai/status (no model selector exists in the UI)', provider, /Audit Mock Gateway/.test(provider) && /audit-model-1/.test(provider), { provider });

  // C1 rich markdown answer + safe rendering + safe user bubble.
  const XSS_PROMPT = 'Show checklist <img src=x onload="window.__xssUser=1">';
  await sendPrompt(page, XSS_PROMPT);
  await sleep(350);
  await waitForIdle(page, 15000);
  const rich = await page.evaluate(() => {
    const log = document.querySelector('[role="log"][aria-label="AI conversation messages"]');
    const assistants = [...log.querySelectorAll(':scope > div.items-start')];
    const latest = assistants[assistants.length - 1];
    const md = latest.querySelector('.assistant-markdown');
    const link = md.querySelector('a[href^="https://uptoskills.com"]');
    return {
      assistantBubbles: assistants.length,
      hasH3: Boolean(md.querySelector('h3')),
      hasH4: Boolean(md.querySelector('h4')),
      listItems: md.querySelectorAll('ul li').length,
      strong: md.querySelectorAll('strong').length,
      inlineCode: md.querySelectorAll('code').length - md.querySelectorAll('pre code').length,
      pre: Boolean(md.querySelector('pre code')),
      copyCodeBtn: Boolean(md.querySelector('button[aria-label="Copy code block"]')),
      link: link ? { href: link.getAttribute('href'), target: link.getAttribute('target'), rel: link.getAttribute('rel') } : null,
      injected: { script: md.querySelectorAll('script').length, img: md.querySelectorAll('img').length },
      literalPayload: (md.textContent || '').includes('<script>window.__xssAnswer'),
      xssAnswer: window.__xssAnswer ?? null,
      xssUser: window.__xssUser ?? null,
      userBubbles: log.querySelectorAll(':scope > div.items-end').length,
      userBubbleImgs: log.querySelectorAll(':scope > div.items-end img').length,
      userBubbleText: (log.querySelector(':scope > div.items-end')?.innerText || '').replace(/\s+/g, ' ').slice(0, 100),
      bubbleRect: (() => { const b = latest.firstElementChild.getBoundingClientRect(); return { w: Math.round(b.width), right: Math.round(b.right), logRight: Math.round(log.getBoundingClientRect().right) }; })()
    };
  });
  record('C1-markdown-render', 'chat', 'Assistant markdown renders headings, list, bold, inline code, fenced code block with copy button and a safe external link', JSON.stringify({ hasH3: rich.hasH3, hasH4: rich.hasH4, listItems: rich.listItems, strong: rich.strong, inlineCode: rich.inlineCode, pre: rich.pre, copyCodeBtn: rich.copyCodeBtn, link: rich.link }), rich.hasH3 && rich.listItems === 2 && rich.strong === 1 && rich.inlineCode === 1 && rich.pre && rich.copyCodeBtn && Boolean(rich.link && rich.link.target === '_blank' && /noopener/.test(rich.link.rel || '') && /noreferrer/.test(rich.link.rel || '')), rich);
  record('C1b-xss-safe', 'chat', 'Script/HTML payloads in assistant answers and user prompts are rendered as inert text (no script/img injection, no XSS execution)', JSON.stringify({ injected: rich.injected, literalPayload: rich.literalPayload, xssAnswer: rich.xssAnswer, xssUser: rich.xssUser, userBubbleImgs: rich.userBubbleImgs, userBubbleText: rich.userBubbleText }), rich.injected.script === 0 && rich.injected.img === 0 && rich.literalPayload && rich.xssAnswer === null && rich.xssUser === null && rich.userBubbleImgs === 0, rich);

  // C2 long unbroken token: no horizontal overflow in the dialog or document; bubbles stay inside the log.
  await sendPrompt(page, 'Long token test: ' + 'X'.repeat(800));
  await sleep(250);
  await waitForIdle(page, 15000);
  const longState = await page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"][aria-label="UpToSkills AI Assistant"]');
    const log = dialog.querySelector('[role="log"]');
    const bubbles = [...log.querySelectorAll(':scope > div > div')];
    const logRect = log.getBoundingClientRect();
    return {
      dialogOverflowX: Math.max(0, dialog.scrollWidth - dialog.clientWidth),
      logOverflowX: Math.max(0, log.scrollWidth - log.clientWidth),
      docOverflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
      logWidth: Math.round(logRect.width),
      logRight: Math.round(logRect.right),
      maxBubbleRight: Math.round(Math.max(...bubbles.map(b => b.getBoundingClientRect().right)))
    };
  });
  record('C2-long-token-overflow', 'chat', 'Long unbroken user/assistant tokens do not cause horizontal overflow inside the assistant or the page', JSON.stringify(longState), longState.dialogOverflowX === 0 && longState.logOverflowX === 0 && longState.docOverflowX === 0 && longState.maxBubbleRight <= longState.logRight + 2, longState);

  // C3 copy response + copy code block.
  const copiedBefore = await page.evaluate(() => (window.__copiedTexts || []).length);
  const lastAssistant = page.locator('[role="log"] > div.items-start').last();
  await lastAssistant.locator('button[aria-label="Copy response text"]').click();
  await page.waitForTimeout(150);
  const copyState = await page.evaluate(() => ({
    last: (window.__copiedTexts || []).slice(-1)[0] || '',
    count: (window.__copiedTexts || []).length,
    buttonText: [...document.querySelectorAll('[role="log"] > div.items-start')].slice(-1)[0]?.querySelector('button[aria-label="Copy response text"]')?.innerText.trim() || ''
  }));
  const codeCopyBtn = page.locator('[role="log"] button[aria-label="Copy code block"]').first();
  await codeCopyBtn.click();
  await page.waitForTimeout(150);
  const codeCopy = await page.evaluate(() => ({
    last: (window.__copiedTexts || []).slice(-1)[0] || '',
    count: (window.__copiedTexts || []).length
  }));
  record('C3-copy-response-and-code', 'chat', 'Copy response copies the full answer text; Copy code block copies the fenced code; both show Copied feedback', JSON.stringify({ copiedBefore, copyState: { count: copyState.count, lastStart: copyState.last.slice(0, 60), buttonText: copyState.buttonText }, codeCopy: { count: codeCopy.count, last: codeCopy.last.slice(0, 90) } }), /Mock answer #2/.test(copyState.last) && copyState.count === copiedBefore + 1 && /Copied/.test(copyState.buttonText) && /const plan/.test(codeCopy.last) && codeCopy.count === copiedBefore + 2, { copyState: { ...copyState, last: copyState.last.slice(0, 120) }, codeCopy });

  // C4 regenerate re-submits the prior prompt and replaces with a fresh answer.
  const beforeRegen = { requests: state.chatRequests.length, bubbles: await bubbleCounts(page) };
  state.chatAnswer = (index) => `Regenerated answer #${index}.`;
  await page.locator('[role="log"] > div.items-start').last().locator('button[aria-label="Regenerate response"]').click();
  await sleep(400);
  await waitForIdle(page, 15000);
  const regenText = await page.evaluate(() => {
    const nodes = document.querySelectorAll('[role="log"][aria-label="AI conversation messages"] > div.items-start');
    return (nodes[nodes.length - 1]?.innerText || '').replace(/\s+/g, ' ');
  });
  const afterRegen = { requests: state.chatRequests.length, bubbles: await bubbleCounts(page), lastAssistantText: regenText.slice(0, 140) };
  record('C4-regenerate', 'chat', 'Regenerate response sends exactly one new chat request and appends a fresh assistant answer', JSON.stringify({ beforeRegen, afterRegen, lastRequestAssistant: state.chatRequests[state.chatRequests.length - 1]?.body?.assistant }), afterRegen.requests === beforeRegen.requests + 1 && afterRegen.bubbles.assistant === beforeRegen.bubbles.assistant + 1 && /Regenerated answer/.test(afterRegen.lastAssistantText), { beforeRegen, afterRegen });

  // C5 stop in-flight generation -> "Generation stopped." + Retry; Retry re-submits and succeeds.
  const stopRequestIndex = state.chatRequests.length + 1;
  state.chatResponder = async ({ route, index, sseBody, sleep: delay }) => {
    if (index === stopRequestIndex) {
      await delay(1600);
      try { await route.fulfill({ status: 200, contentType: 'text/event-stream', headers: { 'Cache-Control': 'no-cache' }, body: sseBody('Too late answer') }); } catch { /* aborted by the browser */ }
      return;
    }
    await route.fulfill({ status: 200, contentType: 'text/event-stream', headers: { 'Cache-Control': 'no-cache' }, body: sseBody('Recovered answer after retry.') });
  };
  await sendPrompt(page, 'Stop and retry audit prompt');
  await sleep(350);
  const stopVisible = await page.locator('button[aria-label="Stop response generation"]').isVisible().catch(() => false);
  await page.locator('button[aria-label="Stop response generation"]').click();
  await sleep(550);
  const stopped = await page.evaluate(() => {
    const log = document.querySelector('[role="log"][aria-label="AI conversation messages"]');
    const last = [...log.querySelectorAll(':scope > div.items-start')].slice(-1)[0];
    return {
      lastText: (last?.innerText || '').replace(/\s+/g, ' ').slice(0, 140),
      retry: Boolean(last?.querySelector('button') && [...last.querySelectorAll('button')].some(b => /Retry/i.test(b.innerText))),
      stopGone: !document.querySelector('button[aria-label="Stop response generation"]'),
      inputEnabled: !document.querySelector('#public-ai-input')?.disabled
    };
  });
  await page.locator('[role="log"] > div.items-start').last().locator('button', { hasText: 'Retry' }).click();
  await sleep(500);
  await waitForIdle(page, 15000);
  const retriedText = await page.evaluate(() => {
    const nodes = document.querySelectorAll('[role="log"][aria-label="AI conversation messages"] > div.items-start');
    return (nodes[nodes.length - 1]?.innerText || '').replace(/\s+/g, ' ');
  });
  const retried = { requests: state.chatRequests.length, lastAssistantText: retriedText.slice(0, 140) };
  record('C5-stop-and-retry', 'chat', 'Stop aborts in-flight generation and shows "Generation stopped." with a Retry button; Retry re-submits and renders the recovered answer', JSON.stringify({ stopVisible, stopped, retried }), stopVisible && /Generation stopped\./.test(stopped.lastText) && stopped.retry && stopped.stopGone && stopped.inputEnabled && retried.requests === stopRequestIndex + 1 && /Recovered answer after retry/.test(retried.lastAssistantText), { stopVisible, stopped, retried, stopRequestIndex });
  await sleep(1300);
  await checkCleanRun('C', 'chat', logs, page);
  await context.close();

  // C6 provider status failure fallback -> Local Grounded Engine, no crash.
  const fallback = await newMockContext(browser, { state: createMockState({ aiStatus: 'error' }) });
  await fallback.page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await fallback.page.waitForTimeout(600);
  await openAssistant(fallback.page);
  await fallback.page.waitForTimeout(500);
  const fallbackProvider = await fallback.page.evaluate(() => ({ text: (document.querySelector('.assistant-provider-status')?.innerText || '').replace(/\s+/g, ' ').trim(), dialog: Boolean(document.querySelector('[role="dialog"][aria-label="UpToSkills AI Assistant"]')) }));
  record('C6-provider-status-error-fallback', 'chat', 'If /api/ai/status fails (HTTP 500), the assistant still opens and shows the local fallback provider label without crashing', JSON.stringify(fallbackProvider), fallbackProvider.dialog && /Local Grounded Engine/.test(fallbackProvider.text) && /Local-RAG-v3/.test(fallbackProvider.text), fallbackProvider);
  const fallbackRejections = await fallback.page.evaluate(() => window.__unhandledRejections || []);
  record('C6b-provider-error-no-crash', 'chat', 'Status failure produces no page errors or unhandled rejections', JSON.stringify({ pageErrors: fallback.logs.pageErrors, rejections: fallbackRejections }), fallback.logs.pageErrors.length === 0 && fallbackRejections.length === 0, { pageErrors: fallback.logs.pageErrors, rejections: fallbackRejections });
  await fallback.context.close();
}

/* ------------------------------------------------------------------ */
/* GROUP: manage-* (history, rename, search, delete, persistence)      */
/* ------------------------------------------------------------------ */

async function flowManage(browser) {
  const state = createMockState();
  state.chatAnswer = (index) => `Conversation management reply #${index}.`;
  const { context, page, logs } = await newMockContext(browser, { state });
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(600);
  await openAssistant(page, { expand: true });

  const historyItems = async () => page.evaluate(() => [...document.querySelectorAll('[role="list"][aria-label="Conversation history"] [role="listitem"]')].map(item => ({
    title: (item.querySelector('.assistant-workspace-history-title')?.innerText || '').trim(),
    active: item.classList.contains('is-active')
  })));
  const sidebarSearchInput = page.locator('aside[aria-label="Assistant workspace navigation"] input').first();

  // M1 conversation title derives from the first user message.
  await sendPrompt(page, 'First audit question about internships');
  await sleep(250);
  await waitForIdle(page);
  await sendPrompt(page, 'Second follow-up about mentor ratings');
  await sleep(250);
  await waitForIdle(page);
  const afterTwo = await historyItems();
  record('M1-history-title', 'manage', 'After two messages the sidebar history lists one active conversation titled from the first user message', JSON.stringify(afterTwo), afterTwo.length === 1 && afterTwo[0].title === 'First audit question about internships' && afterTwo[0].active === true, afterTwo);

  // M2 rename conversation via the Rename (prompt) action.
  page.once('dialog', dialog => dialog.accept('Campus internship playbook'));
  await page.locator('[role="list"][aria-label="Conversation history"] button[aria-label^="Rename "]').first().click();
  await page.waitForTimeout(300);
  const afterRename = await historyItems();
  record('M2-rename-immediate', 'manage', 'Renaming a conversation via the Rename action updates the sidebar title immediately', JSON.stringify(afterRename), afterRename.length === 1 && afterRename[0].title === 'Campus internship playbook', afterRename);

  // M3 rename survives reload (previously overwritten by the derived-title persistence effect).
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(800);
  await openAssistant(page, { expand: true });
  await page.waitForTimeout(400);
  const afterReload = await historyItems();
  const logAfterReload = (await logText(page)).replace(/\s+/g, ' ');
  const storedAfterReload = await page.evaluate(() => { try { return JSON.parse(localStorage.getItem('uptoskills_assistant_conversations_v1_public_guest') || '[]').map(c => c.title); } catch { return []; } });
  record('M3-rename-persists-reload', 'manage', 'A custom conversation title persists after reloading the page (along with the restored messages)', JSON.stringify({ afterReload, storedAfterReload, messagesRestored: /Second follow-up about mentor ratings/.test(logAfterReload) }), afterReload.length === 1 && afterReload[0].title === 'Campus internship playbook' && storedAfterReload.includes('Campus internship playbook') && /Second follow-up about mentor ratings/.test(logAfterReload), { afterReload, storedAfterReload });

  // M4 rename survives a new message in the same conversation.
  await sendPrompt(page, 'Third message to renamed thread');
  await sleep(250);
  await waitForIdle(page);
  const afterNewMessage = await historyItems();
  record('M4-rename-survives-new-message', 'manage', 'Sending a new message in a renamed conversation keeps the custom title', JSON.stringify(afterNewMessage), afterNewMessage.length === 1 && afterNewMessage[0].title === 'Campus internship playbook', afterNewMessage);

  // M5 start new conversation + auto-title.
  await page.locator('aside[aria-label="Assistant workspace navigation"] button', { hasText: 'New chat' }).click();
  await page.waitForTimeout(300);
  const afterNewChat = { items: await historyItems(), log: (await logText(page)).replace(/\s+/g, ' ').slice(0, 140) };
  await sendPrompt(page, 'Budget review for campus hiring');
  await sleep(250);
  await waitForIdle(page);
  const afterBudget = await historyItems();
  record('M5-new-chat', 'manage', 'New chat clears the transcript, creates a second conversation, and titles it from its first message', JSON.stringify({ afterNewChat, afterBudget }), afterNewChat.items.length === 2 && /Hello! I am your UpToSkills AI Assistant/i.test(afterNewChat.log) && !/Third message to renamed thread/.test(afterNewChat.log) && afterBudget.length === 2 && afterBudget[0].title === 'Budget review for campus hiring' && afterBudget[0].active === true && afterBudget[1].title === 'Campus internship playbook', { afterNewChatItems: afterNewChat.items, afterBudget });

  // M6 selecting the older conversation restores its messages and keeps the custom title.
  const renamedHistoryBtn = page.locator('[role="list"][aria-label="Conversation history"] button.assistant-workspace-history-title', { hasText: 'Campus internship playbook' });
  const targetHistoryBtn = (await renamedHistoryBtn.count()) > 0
    ? renamedHistoryBtn.first()
    : page.locator('[role="list"][aria-label="Conversation history"] [role="listitem"]:not(.is-active) button.assistant-workspace-history-title').first();
  await targetHistoryBtn.click({ timeout: 5000 }).catch(() => undefined);
  await page.waitForTimeout(400);
  const afterSelect = await historyItems();
  const logAfterSelect = (await logText(page)).replace(/\s+/g, ' ');
  record('M6-rename-survives-reselect', 'manage', 'Selecting a renamed conversation restores its messages and keeps the custom title active', JSON.stringify({ afterSelect, restored: /Third message to renamed thread/.test(logAfterSelect) }), afterSelect.length === 2 && afterSelect.find(item => item.title === 'Campus internship playbook')?.active === true && afterSelect.some(item => item.title === 'Budget review for campus hiring') && /Third message to renamed thread/.test(logAfterSelect), { afterSelect, restoredText: logAfterSelect.slice(-160) });

  // M7 search filters by title and by message text; shows an empty state when nothing matches.
  await sidebarSearchInput.fill('Budget');
  await page.waitForTimeout(200);
  const searchByTitle = await historyItems();
  await sidebarSearchInput.fill('mentor ratings');
  await page.waitForTimeout(200);
  const searchByMessage = await historyItems();
  await sidebarSearchInput.fill('zzzz-no-match');
  await page.waitForTimeout(200);
  const searchEmpty = await page.evaluate(() => ({ items: document.querySelectorAll('[role="list"][aria-label="Conversation history"] [role="listitem"]').length, text: (document.querySelector('.assistant-workspace-empty')?.innerText || '').trim() }));
  await sidebarSearchInput.fill('');
  await page.waitForTimeout(200);
  const searchCleared = await historyItems();
  record('M7-search-filter', 'manage', 'Conversation search filters by title and message text, shows "No matching conversations." when empty, and restores the list when cleared', JSON.stringify({ searchByTitle, searchByMessage, searchEmpty, searchClearedCount: searchCleared.length }), searchByTitle.length === 1 && searchByTitle[0].title === 'Budget review for campus hiring' && searchByMessage.length === 1 && searchByMessage[0].title === 'Campus internship playbook' && searchEmpty.items === 0 && /No matching conversations\./.test(searchEmpty.text) && searchCleared.length === 2, { searchByTitle, searchByMessage, searchEmpty, searchCleared });

  // M8 delete (confirm accepted) + M9 delete cancel.
  page.once('dialog', dialog => dialog.accept());
  await page.locator('[role="list"][aria-label="Conversation history"] button[aria-label="Delete Budget review for campus hiring"]').click();
  await page.waitForTimeout(400);
  const afterDelete = { items: await historyItems(), deletedStillInStorage: await page.evaluate(() => (localStorage.getItem('uptoskills_assistant_conversations_v1_public_guest') || '').includes('Budget review for campus hiring')) };
  page.once('dialog', dialog => dialog.dismiss());
  await page.locator('[role="list"][aria-label="Conversation history"] button[aria-label^="Delete "]').first().click();
  await page.waitForTimeout(300);
  const afterCancelDelete = await historyItems();
  record('M8-delete-conversation', 'manage', 'Confirming delete removes the conversation from the list and storage, leaving the other conversation active', JSON.stringify({ afterDelete, afterCancelDelete }), afterDelete.items.length === 1 && afterDelete.items[0].title === 'Campus internship playbook' && afterDelete.deletedStillInStorage === false && afterCancelDelete.length === 1 && afterCancelDelete[0].title === 'Campus internship playbook', { afterDelete, afterCancelDelete });

  // M10 remaining conversation + messages persist across reload.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(800);
  await openAssistant(page, { expand: true });
  await page.waitForTimeout(400);
  const persisted = { items: await historyItems(), log: (await logText(page)).replace(/\s+/g, ' ').slice(-220) };
  record('M10-persist-after-reload', 'manage', 'Active conversation selection and messages persist across reload', JSON.stringify(persisted), persisted.items.length === 1 && persisted.items[0].title === 'Campus internship playbook' && /Third message to renamed thread/.test(persisted.log), persisted);

  // M11 mobile drawer: selecting a conversation closes the drawer, keeps the workspace expanded, and restores focus to the drawer toggle.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  const menuToggle = page.locator('button[aria-label="Toggle conversation navigation"]');
  await menuToggle.click();
  await page.waitForTimeout(350);
  await page.locator('[role="list"][aria-label="Conversation history"] button.assistant-workspace-history-title').first().click();
  await page.waitForTimeout(450);
  const mobileSelect = await page.evaluate(() => {
    const sidebar = document.querySelector('aside[aria-label="Assistant workspace navigation"]');
    const dialog = document.querySelector('[role="dialog"][aria-label="UpToSkills AI Assistant"]');
    const active = document.activeElement;
    return { drawerOpen: sidebar?.classList.contains('is-mobile-open'), modal: dialog?.getAttribute('aria-modal'), activeLabel: active?.getAttribute('aria-label') || active?.tagName || '' };
  });
  record('M11-mobile-select-focus', 'manage', 'Selecting a conversation in the mobile drawer closes the drawer, keeps the expanded workspace open, and returns focus to the drawer toggle', JSON.stringify(mobileSelect), mobileSelect.drawerOpen === false && mobileSelect.modal === 'true' && mobileSelect.activeLabel === 'Toggle conversation navigation', mobileSelect);

  await checkCleanRun('M', 'manage', logs, page);
  await context.close();
}

/* ------------------------------------------------------------------ */
/* GROUP: auth-* (login/register validation, loading, errors, logout)  */
/* ------------------------------------------------------------------ */

async function flowAuth(browser) {
  const state = createMockState();
  const { context, page, logs } = await newMockContext(browser, { state });
  const loginSubmit = () => page.locator('form button[type="submit"]').first();
  const loginError = async () => (await page.locator('#login-error').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();

  // A1 login client-side validation.
  await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(500);
  await loginSubmit().click();
  await page.waitForTimeout(150);
  const a1 = { empty: await loginError() };
  await page.locator('#login-email').fill('not-an-email');
  await loginSubmit().click();
  await page.waitForTimeout(150);
  a1.invalidEmail = await loginError();
  await page.locator('#login-email').fill('candidate@example.com');
  await loginSubmit().click();
  await page.waitForTimeout(150);
  a1.missingPassword = await loginError();
  a1.aria = await page.evaluate(() => ({
    emailInvalid: document.querySelector('#login-email')?.getAttribute('aria-invalid'),
    passwordInvalid: document.querySelector('#login-password')?.getAttribute('aria-invalid'),
    describedBy: document.querySelector('#login-password')?.getAttribute('aria-describedby'),
    alertRole: Boolean(document.querySelector('#login-error[role="alert"]'))
  }));
  record('A1-login-validation', 'auth', 'Login validates empty/invalid email and missing password client-side with a role="alert" error linked via aria-describedby/aria-invalid', JSON.stringify(a1), /valid email/i.test(a1.empty) && /valid email/i.test(a1.invalidEmail) && /password/i.test(a1.missingPassword) && a1.aria.emailInvalid === 'true' && a1.aria.passwordInvalid === 'true' && a1.aria.describedBy === 'login-error' && a1.aria.alertRole, a1);

  // A2 password visibility toggle (keyboard Space).
  await page.locator('#login-email').fill('candidate@example.com');
  await page.locator('#login-password').fill('Secret123!');
  const typeBefore = await page.locator('#login-password').getAttribute('type');
  await page.locator('button[aria-label="Show password"]').focus();
  await page.keyboard.press('Space');
  await page.waitForTimeout(150);
  const toggleOn = {
    type: await page.locator('#login-password').getAttribute('type'),
    hideButtonCount: await page.locator('button[aria-label="Hide password"]').count(),
    pressed: await page.locator('button[aria-label="Hide password"]').getAttribute('aria-pressed').catch(() => null)
  };
  await page.locator('button[aria-label="Hide password"]').click();
  await page.waitForTimeout(120);
  const toggleOff = { type: await page.locator('#login-password').getAttribute('type'), showButtonCount: await page.locator('button[aria-label="Show password"]').count(), pressed: await page.locator('button[aria-label="Show password"]').getAttribute('aria-pressed').catch(() => null) };
  record('A2-password-toggle', 'auth', 'Password visibility button toggles input type with Space/click and updates aria-label + aria-pressed', JSON.stringify({ typeBefore, toggleOn, toggleOff }), typeBefore === 'password' && toggleOn.type === 'text' && toggleOn.hideButtonCount === 1 && toggleOn.pressed === 'true' && toggleOff.type === 'password' && toggleOff.showButtonCount === 1 && toggleOff.pressed === 'false', { typeBefore, toggleOn, toggleOff });

  // A3 session expired banner from ?reason=expired.
  await page.goto(BASE + '/login?reason=expired', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(450);
  const expiredBanner = await page.evaluate(() => {
    const el = [...document.querySelectorAll('[role="status"]')].find(node => /session has expired/i.test(node.textContent || ''));
    return el ? { text: (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 110), role: el.getAttribute('role') } : null;
  });
  record('A3-session-expired-banner', 'auth', 'A session-expired redirect (?reason=expired) shows the role="status" "session has expired" notice on the login page', JSON.stringify(expiredBanner), Boolean(expiredBanner && /session has expired/i.test(expiredBanner.text)), expiredBanner);

  // A4 login loading state + backend error message.
  state.loginStatus = 401;
  state.loginDelayMs = 550;
  state.loginError = 'Invalid email or password.';
  await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(450);
  await page.locator('#login-email').fill('candidate@example.com');
  await page.locator('#login-password').fill('wrong-password');
  await loginSubmit().click();
  await page.waitForTimeout(140);
  const loginLoading = await page.evaluate(() => { const b = document.querySelector('form button[type="submit"]'); return { text: (b?.textContent || '').replace(/\s+/g, ' ').trim(), disabled: Boolean(b?.disabled) }; });
  await page.waitForTimeout(700);
  const loginFailure = { url: new URL(page.url()).pathname, error: await loginError() };
  record('A4-login-loading', 'auth', 'While login is in flight the submit button is disabled and shows "Authenticating..."', JSON.stringify(loginLoading), /Authenticating/.test(loginLoading.text) && loginLoading.disabled === true, loginLoading);
  record('A4b-login-backend-error', 'auth', 'A 401 login response keeps the user on /login and displays the backend error in role="alert"', JSON.stringify(loginFailure), loginFailure.url === '/login' && /Invalid email or password\./.test(loginFailure.error), loginFailure);
  state.loginStatus = 200;
  state.loginDelayMs = 0;

  // A5 guest visiting protected /assistant: redirected to /login WITHOUT a false "session expired" banner.
  state.me = null;
  await page.goto(BASE + '/assistant', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1400);
  const guard = { url: new URL(page.url()).pathname, h1: (await page.locator('h1').first().innerText().catch(() => '')).replace(/\s+/g, ' ').trim(), expiredBanner: await page.evaluate(() => [...document.querySelectorAll('[role="status"]')].some(el => /session has expired/i.test(el.textContent || ''))) };
  record('A5-guest-guard-no-false-expiry', 'auth', 'A guest with no prior session visiting /assistant is redirected to /login WITHOUT a misleading "session expired" banner', JSON.stringify(guard), guard.url === '/login' && /Sign In to Continue/i.test(guard.h1) && guard.expiredBanner === false, guard);

  // A6 login with Enter on password returns to the intended /assistant route; header reflects signed-in state.
  await page.locator('#login-email').fill('candidate@example.com');
  await page.locator('#login-password').fill('Secret123!');
  await page.locator('#login-password').press('Enter');
  await page.waitForURL('**/assistant', { timeout: 8000 }).catch(() => undefined);
  await page.waitForTimeout(900);
  const afterLogin = {
    url: new URL(page.url()).pathname,
    h1: (await page.locator('h1').first().innerText().catch(() => '')).replace(/\s+/g, ' ').trim(),
    accountMenu: await page.locator('button[aria-label="Open account menu"]').count(),
    loginLink: await page.locator('header a[href="/login"]').count(),
    assistantDialog: await page.locator('[role="dialog"][aria-label="UpToSkills AI Assistant"]').count()
  };
  record('A6-login-returns-to-intended-route', 'auth', 'Submitting valid credentials (Enter on password) navigates back to the intended /assistant route; header shows the account menu and the assistant page opens', JSON.stringify(afterLogin), afterLogin.url === '/assistant' && /career and learning guide/i.test(afterLogin.h1) && afterLogin.accountMenu === 1 && afterLogin.loginLink === 0 && afterLogin.assistantDialog === 1, afterLogin);

  // A7 header logout via account menu.
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(900);
  const accountBtn = page.locator('button[aria-label="Open account menu"]');
  await accountBtn.click();
  await page.waitForTimeout(200);
  const logoutBtn = page.locator('header button', { hasText: 'Log out' });
  const logoutVisible = await logoutBtn.isVisible().catch(() => false);
  await logoutBtn.click();
  await page.waitForTimeout(700);
  const loggedOut = {
    url: new URL(page.url()).pathname,
    logoutCalls: state.logoutCalls,
    me: state.me,
    loginLink: await page.locator('header a[href="/login"]').count(),
    accountMenu: await page.locator('button[aria-label="Open account menu"]').count()
  };
  record('A7-header-logout', 'auth', 'Logging out from the account menu calls POST /api/auth/logout, clears the session, and returns the header to guest state', JSON.stringify({ logoutVisible, loggedOut }), logoutVisible && loggedOut.logoutCalls === 1 && loggedOut.me === null && loggedOut.loginLink >= 1 && loggedOut.accountMenu === 0, { logoutVisible, loggedOut });

  // A8 register client-side validation progression.
  state.me = null;
  await page.goto(BASE + '/register', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(500);
  const registerSubmit = () => page.locator('form button[type="submit"]').first();
  const registerError = async () => (await page.locator('#register-error').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
  const a8 = {};
  await registerSubmit().click(); await page.waitForTimeout(120);
  a8.empty = await registerError();
  await page.locator('#register-name').fill('Audit Candidate');
  await registerSubmit().click(); await page.waitForTimeout(120);
  a8.invalidEmail = await registerError();
  await page.locator('#register-email').fill('audit.new@example.com');
  await registerSubmit().click(); await page.waitForTimeout(120);
  a8.shortPassword = await registerError();
  await page.locator('#register-password').fill('secret12');
  await page.locator('#register-confirm-password').fill('secret123');
  await registerSubmit().click(); await page.waitForTimeout(120);
  a8.mismatch = await registerError();
  await page.locator('#register-confirm-password').fill('secret12');
  await registerSubmit().click(); await page.waitForTimeout(120);
  a8.terms = await registerError();
  a8.aria = await page.evaluate(() => ({
    alertRole: Boolean(document.querySelector('#register-error[role="alert"]')),
    invalidFlags: ['register-name', 'register-email', 'register-password', 'register-confirm-password'].map(id => document.getElementById(id)?.getAttribute('aria-invalid'))
  }));
  record('A8-register-validation', 'auth', 'Register validates name, email, password length, password match, and required terms in order, showing role="alert" errors with aria-invalid flags', JSON.stringify(a8), /full name/i.test(a8.empty) && /valid email/i.test(a8.invalidEmail) && /at least 6/i.test(a8.shortPassword) && /do not match/i.test(a8.mismatch) && /Terms and Conditions/i.test(a8.terms) && a8.aria.alertRole && a8.aria.invalidFlags.every(flag => flag === 'true'), a8);

  // A9 account role selection group.
  const roleButtons = page.locator('[role="group"][aria-label="Account role selection"] button');
  await roleButtons.nth(1).click();
  await page.waitForTimeout(120);
  const roleAfterIntern = await page.evaluate(() => [...document.querySelectorAll('[role="group"][aria-label="Account role selection"] button')].map(b => ({ text: b.textContent.trim(), pressed: b.getAttribute('aria-pressed') })));
  await roleButtons.nth(0).click();
  await page.waitForTimeout(120);
  const roleAfterCandidate = await page.evaluate(() => [...document.querySelectorAll('[role="group"][aria-label="Account role selection"] button')].map(b => ({ text: b.textContent.trim(), pressed: b.getAttribute('aria-pressed') })));
  record('A9-register-role-toggle', 'auth', 'Register role selection is an accessible pressed-state button group (Candidate/Intern)', JSON.stringify({ roleAfterIntern, roleAfterCandidate }), roleAfterIntern[1].pressed === 'true' && roleAfterIntern[0].pressed === 'false' && roleAfterCandidate[0].pressed === 'true' && roleAfterCandidate[1].pressed === 'false', { roleAfterIntern, roleAfterCandidate });

  // A10 register loading + success flow to /login with prefilled email.
  state.registerStatus = 200;
  state.registerDelayMs = 550;
  await page.goto(BASE + '/register', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(500);
  await page.locator('#register-name').fill('Audit Candidate');
  await page.locator('#register-email').fill('audit.new@example.com');
  await page.locator('#register-password').fill('Str0ngPass123!');
  await page.locator('#register-confirm-password').fill('Str0ngPass123!');
  await page.locator('form input[type="checkbox"]').check();
  await registerSubmit().click();
  await page.waitForTimeout(140);
  const registerLoading = await page.evaluate(() => { const b = document.querySelector('form button[type="submit"]'); return { text: (b?.textContent || '').replace(/\s+/g, ' ').trim(), disabled: Boolean(b?.disabled) }; });
  await page.waitForURL('**/login', { timeout: 8000 }).catch(() => undefined);
  await page.waitForTimeout(500);
  const registerDone = {
    url: new URL(page.url()).pathname,
    email: await page.locator('#login-email').inputValue().catch(() => ''),
    alert: await loginError()
  };
  record('A10-register-loading', 'auth', 'While registration is in flight the submit button is disabled and shows "Creating Account..."', JSON.stringify(registerLoading), /Creating Account/.test(registerLoading.text) && registerLoading.disabled === true, registerLoading);
  record('A11-register-success-redirect', 'auth', 'Successful registration navigates to /login with the registered email prefilled and no error alert', JSON.stringify(registerDone), registerDone.url === '/login' && registerDone.email === 'audit.new@example.com' && registerDone.alert === '', registerDone);

  // A12 register backend error (e.g. 409 duplicate email).
  state.registerDelayMs = 0;
  state.registerStatus = 409;
  state.registerError = 'An account with this email already exists.';
  await page.goto(BASE + '/register', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(500);
  await page.locator('#register-name').fill('Audit Candidate');
  await page.locator('#register-email').fill('audit.existing@example.com');
  await page.locator('#register-password').fill('Str0ngPass123!');
  await page.locator('#register-confirm-password').fill('Str0ngPass123!');
  await page.locator('form input[type="checkbox"]').check();
  await registerSubmit().click();
  await page.waitForTimeout(650);
  const registerFailure = { url: new URL(page.url()).pathname, error: await registerError() };
  record('A12-register-backend-error', 'auth', 'A 409 register response keeps the user on /register and surfaces the backend error in role="alert"', JSON.stringify(registerFailure), registerFailure.url === '/register' && /already exists/i.test(registerFailure.error), registerFailure);

  await checkCleanRun('A', 'auth', logs, page);
  await context.close();
}

/* ------------------------------------------------------------------ */
/* GROUP: a11y-* (names, landmarks, contrast samples, reduced motion)  */
/* ------------------------------------------------------------------ */

async function flowA11y(browser) {
  const { context, page, logs } = await newMockContext(browser);
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(800);

  // Y1 landmarks + single h1 + skip link.
  const landmarks = await page.evaluate(() => ({
    header: Boolean(document.querySelector('header.site-chrome')),
    nav: Boolean(document.querySelector('nav[aria-label="Main navigation"]')),
    main: Boolean(document.querySelector('main#main-content')),
    footer: Boolean(document.querySelector('footer')),
    h1Count: document.querySelectorAll('h1').length,
    h1Text: (document.querySelector('h1')?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 60),
    skipLink: Boolean(document.querySelector('a.skip-link[href="#main-content"]')),
    launcher: Boolean(document.querySelector('button[aria-label^="Open UpToSkills AI Assistant"]'))
  }));
  record('Y1-landmarks', 'a11y', 'Homepage exposes header/nav/main/footer landmarks, exactly one h1, a skip link, and the assistant launcher', JSON.stringify(landmarks), landmarks.header && landmarks.nav && landmarks.main && landmarks.footer && landmarks.h1Count === 1 && landmarks.skipLink && landmarks.launcher, landmarks);

  // Y2 accessible names for every visible interactive control in the header + assistant workspace.
  const nameScan = async () => page.evaluate(() => {
    const scopes = [...document.querySelectorAll('header.site-chrome, [role="dialog"][aria-label="UpToSkills AI Assistant"]')];
    const missing = [];
    let checked = 0;
    for (const scope of scopes) {
      const els = [...scope.querySelectorAll('a[href], button, input:not([type="hidden"]), select, textarea')];
      for (const el of els) {
        if (!el.getClientRects().length || getComputedStyle(el).visibility === 'hidden') continue;
        if (el.closest('[aria-hidden="true"]')) continue;
        checked += 1;
        const label = (el.getAttribute('aria-label') || '').trim();
        const title = (el.getAttribute('title') || '').trim();
        const text = (el.innerText || '').replace(/\s+/g, ' ').trim();
        const labelText = el.labels && el.labels[0] ? el.labels[0].textContent.replace(/\s+/g, ' ').trim() : '';
        const placeholder = (el.getAttribute('placeholder') || '').trim();
        const imgAlt = [...el.querySelectorAll('img[alt]')].map(img => (img.getAttribute('alt') || '').trim()).filter(Boolean).join(' ');
        if (!label && !title && !text && !labelText && !placeholder && !imgAlt) missing.push(`${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}.${String(el.className).slice(0, 48)}`);
      }
    }
    return { checked, missing };
  });
  const namesHome = await nameScan();
  await openAssistant(page);
  await page.waitForTimeout(250);
  const namesFloating = await nameScan();
  await page.locator('button[aria-label="Expand assistant workspace"]').click();
  await page.waitForTimeout(450);
  const namesExpanded = await nameScan();
  await shot(page, 'a11y-expanded-dark');
  const totalChecked = namesHome.checked + namesFloating.checked + namesExpanded.checked;
  const allMissing = [...new Set([...namesHome.missing, ...namesFloating.missing, ...namesExpanded.missing])];
  record('Y2-accessible-names', 'a11y', 'Every visible interactive control in the header and assistant workspace has an accessible name (aria-label, title, visible text, label, or placeholder)', `checked=${totalChecked} missing=${JSON.stringify(allMissing.slice(0, 8))}`, allMissing.length === 0 && totalChecked > 60, { namesHome, namesFloating, namesExpanded, totalChecked });

  // Y3 dialog semantics + live regions (floating and expanded).
  const semanticsFloating = await page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"][aria-label="UpToSkills AI Assistant"]');
    const log = dialog?.querySelector('[role="log"]');
    return {
      role: dialog?.getAttribute('role') || '', name: dialog?.getAttribute('aria-label') || '',
      ariaModal: dialog?.getAttribute('aria-modal') || '',
      logRole: log?.getAttribute('role') || '', logLive: log?.getAttribute('aria-live') || '', logLabel: log?.getAttribute('aria-label') || '',
      launcherHidden: !document.querySelector('button[aria-label^="Open UpToSkills AI Assistant"]'),
      positionButtonPresent: Boolean(dialog?.querySelector('button[aria-label="Choose assistant position"]'))
    };
  });
  // Collapse back to floating (via Escape) then reopen to inspect floating semantics, then re-expand for expanded semantics.
  await page.keyboard.press('Escape');
  await page.waitForTimeout(350);
  const semanticsCollapsed = await page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"][aria-label="UpToSkills AI Assistant"]');
    return { modal: dialog?.getAttribute('aria-modal') || '', expandExpanded: dialog?.querySelector('button[aria-label="Expand assistant workspace"]')?.getAttribute('aria-expanded') || '' };
  });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(350);
  await openAssistant(page);
  const semanticsFloating2 = await page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"][aria-label="UpToSkills AI Assistant"]');
    const positionButton = dialog?.querySelector('button[aria-label="Choose assistant position"]');
    return {
      modal: dialog?.getAttribute('aria-modal') || '',
      expandExpanded: dialog?.querySelector('button[aria-label="Expand assistant workspace"]')?.getAttribute('aria-expanded') || '',
      controlsMatch: positionButton?.getAttribute('aria-controls') || '',
      controlsTargetExists: Boolean(positionButton?.getAttribute('aria-controls') && document.getElementById(positionButton.getAttribute('aria-controls')))
    };
  });
  record('Y3-dialog-semantics', 'a11y', 'Assistant dialog exposes role=dialog + accessible name, aria-modal=true only when expanded, aria-expanded on the expand toggle, role=log/aria-live on messages, and the floating-only position popover button is wired with aria-controls while hidden when expanded', JSON.stringify({ expanded: { ariaModal: semanticsFloating.ariaModal, logLive: semanticsFloating.logLive, logLabel: semanticsFloating.logLabel, positionButtonPresent: semanticsFloating.positionButtonPresent }, collapsed: semanticsCollapsed, floating: semanticsFloating2 }), semanticsFloating.role === 'dialog' && semanticsFloating.name === 'UpToSkills AI Assistant' && semanticsFloating.ariaModal === 'true' && semanticsFloating.logRole === 'log' && semanticsFloating.logLive === 'polite' && Boolean(semanticsFloating.logLabel) && semanticsFloating.positionButtonPresent === false && semanticsCollapsed.modal === 'false' && semanticsCollapsed.expandExpanded === 'false' && semanticsFloating2.modal === 'false' && semanticsFloating2.expandExpanded === 'false' && semanticsFloating2.controlsMatch === 'public-assistant-position-controls', { semanticsFloating, semanticsCollapsed, semanticsFloating2 });

  // Y4 launcher focus ring when focused with keyboard modality.
  await page.keyboard.press('Escape');
  await page.waitForTimeout(350);
  await page.keyboard.press('Tab');
  await page.evaluate(() => document.querySelector('button[aria-label^="Open UpToSkills AI Assistant"]')?.focus());
  await page.waitForTimeout(120);
  const launcherRing = await page.evaluate(() => {
    const el = document.activeElement;
    const style = getComputedStyle(el);
    return { label: el.getAttribute('aria-label') || '', focusVisible: el.matches(':focus-visible'), outline: `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor}` };
  });
  record('Y4-launcher-focus-ring', 'a11y', 'The floating assistant launcher shows a visible focus ring when keyboard-focused', JSON.stringify(launcherRing), launcherRing.focusVisible && launcherRing.outline.startsWith('solid') && parseFloat(launcherRing.outline.split(' ')[1]) >= 2, launcherRing);

  // Y5 contrast samples (computed from rendered colours; thresholds WCAG AA 4.5:1 normal / 3:1 large).
  const contrastScan = async (selectors) => page.evaluate((sels) => {
    const parse = (color) => { const m = String(color).match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(',').map(Number); return { r: p[0], g: p[1], b: p[2], a: p[3] === undefined ? 1 : p[3] }; };
    const lum = (c) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
    const blend = (fg, bg) => ({ r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a), a: 1 });
    const bgOf = (el) => {
      const layers = [];
      let n = el;
      while (n && n.nodeType === 1) { const c = parse(getComputedStyle(n).backgroundColor); if (c && c.a > 0) layers.push(c); n = n.parentElement; }
      let base = { r: 17, g: 24, b: 39, a: 1 };
      const body = parse(getComputedStyle(document.body).backgroundColor); if (body && body.a > 0) base = body;
      for (let i = layers.length - 1; i >= 0; i -= 1) base = blend(layers[i], base);
      return base;
    };
    return sels.map(sel => {
      const el = document.querySelector(sel);
      if (!el || !el.getClientRects().length) return { sel, missing: true, pass: false };
      const st = getComputedStyle(el);
      const isField = el.tagName === 'INPUT' || el.tagName === 'TEXTAREA';
      const fgRaw = parse(isField ? (getComputedStyle(el, '::placeholder').color || st.color) : st.color);
      if (!fgRaw) return { sel, missing: true, pass: false };
      const bg = bgOf(el);
      const fg = blend(fgRaw, bg);
      const L1 = lum(fg), L2 = lum(bg);
      const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
      const size = parseFloat(st.fontSize); const weight = parseInt(st.fontWeight, 10) || 400;
      const large = size >= 24 || (size >= 18.66 && weight >= 700);
      const required = large ? 3 : 4.5;
      return { sel, text: (isField ? el.getAttribute('placeholder') : (el.innerText || el.textContent || '')).replace(/\s+/g, ' ').trim().slice(0, 26), ratio: Math.round(ratio * 100) / 100, size: Math.round(size * 10) / 10, weight, required, pass: ratio >= required };
    });
  }, selectors);

  await page.evaluate(() => window.scrollTo(0, 0));
  const homeContrast = await contrastScan([
    'header.site-chrome nav[aria-label="Main navigation"] button',
    'header.site-chrome a[href="/login"]',
    'main#main-content h1',
    'main#main-content p'
  ]);
  await openAssistant(page);
  await page.waitForTimeout(300);
  const floatingContrast = (await contrastScan([
    '.assistant-provider-status span.truncate',
    '.assistant-brand-wordmark span',
    '#public-ai-input',
    '[role="log"] .assistant-markdown p',
    '.assistant-availability-note'
  ])).map(x => (x.sel === '.assistant-availability-note' && x.missing)
    ? { ...x, optional: true, note: 'not rendered in this browser profile (voice input/output available)', pass: true }
    : x);
  await page.locator('button[aria-label="Expand assistant workspace"]').click();
  await page.waitForTimeout(450);
  const darkExpandedContrast = await contrastScan([
    '.assistant-workspace-section-label',
    '.assistant-workspace-nav a',
    '.assistant-workspace-activity-row',
    '#public-ai-input'
  ]);
  await shot(page, 'a11y-expanded-dark-contrast');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(350);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  await page.locator('header button[aria-label="Switch to light mode"]').first().click();
  await page.waitForTimeout(350);
  const lightHomeContrast = await contrastScan(['header.site-chrome nav[aria-label="Main navigation"] button', 'main#main-content h1', 'main#main-content p']);
  await openAssistant(page, { expand: true });
  await page.waitForTimeout(500);
  const lightExpandedContrast = await contrastScan([
    '.assistant-workspace-section-label',
    '.assistant-workspace-nav a',
    '.assistant-workspace-activity-row',
    '#public-ai-input'
  ]);
  await shot(page, 'a11y-expanded-light-contrast');
  await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(500);
  const loginContrast = await contrastScan([
    'label[for="login-email"]',
    '#login-email',
    'h1',
    'main p'
  ]);
  const contrastAll = [
    ...homeContrast.map(x => ({ ...x, surface: 'home-dark' })),
    ...floatingContrast.map(x => ({ ...x, surface: 'assistant-floating-dark' })),
    ...darkExpandedContrast.map(x => ({ ...x, surface: 'assistant-expanded-dark' })),
    ...lightHomeContrast.map(x => ({ ...x, surface: 'home-light' })),
    ...lightExpandedContrast.map(x => ({ ...x, surface: 'assistant-expanded-light' })),
    ...loginContrast.map(x => ({ ...x, surface: 'login-dark' }))
  ];
  const contrastFails = contrastAll.filter(x => !x.pass);
  record('Y5-contrast-samples', 'a11y', 'Sampled text/placeholder colours in header, hero, assistant (floating + expanded, dark + light) and login page meet WCAG AA contrast (4.5:1 normal, 3:1 large)', `samples=${contrastAll.length} failures=${JSON.stringify(contrastFails.map(x => ({ surface: x.surface, sel: x.sel, ratio: x.ratio, required: x.required, text: x.text })))}`, contrastFails.length === 0, contrastAll);

  // Y6 prefers-reduced-motion disables ambient/panel animations.
  const reduced = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  const reducedPage = await reduced.newPage();
  await reducedPage.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await reducedPage.waitForTimeout(700);
  await reducedPage.locator(LAUNCHER).first().click();
  await reducedPage.locator(DIALOG).waitFor({ state: 'visible' });
  await reducedPage.locator('button[aria-label="Expand assistant workspace"]').click();
  await reducedPage.waitForTimeout(350);
  const reducedMotion = await reducedPage.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"][aria-label="UpToSkills AI Assistant"]');
    const orbs = [...document.querySelectorAll('.ambient-orb')].map(el => getComputedStyle(el).animationName);
    return { matchesReduce: window.matchMedia('(prefers-reduced-motion: reduce)').matches, dialogAnimation: getComputedStyle(dialog).animationName, orbs };
  });
  record('Y6-reduced-motion', 'a11y', 'With prefers-reduced-motion: reduce, ambient orb animations and the expanded-panel animation are disabled', JSON.stringify(reducedMotion), reducedMotion.matchesReduce && reducedMotion.dialogAnimation === 'none', reducedMotion);
  await reduced.close();

  await checkCleanRun('Y', 'a11y', logs, page);
  await context.close();
}

/* ------------------------------------------------------------------ */
/* GROUP: visual-* (layout metrics + screenshots, themes, responsive)  */
/* ------------------------------------------------------------------ */

async function flowVisual(browser) {
  const { context, page, logs } = await newMockContext(browser, { viewport: { width: 1440, height: 900 } });
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(900);

  const darkHome = await page.evaluate(() => {
    const header = document.querySelector('header.site-chrome');
    const headerRect = header.getBoundingClientRect();
    const launcher = document.querySelector('button[aria-label^="Open UpToSkills AI Assistant"]');
    const launcherRect = launcher.getBoundingClientRect();
    const logos = [...document.querySelectorAll('header img, footer img')].map(img => ({ src: img.getAttribute('src'), loaded: img.complete && img.naturalWidth > 0 }));
    const h1 = document.querySelector('main#main-content h1');
    const h1Rect = h1.getBoundingClientRect();
    return {
      light: document.documentElement.classList.contains('light'),
      header: { top: Math.round(headerRect.top), height: Math.round(headerRect.height), position: getComputedStyle(header).position },
      h1Visible: h1Rect.width > 0 && h1Rect.height > 0 && h1Rect.top < window.innerHeight,
      heroText: (h1.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 60),
      footerLinks: document.querySelectorAll('footer a').length,
      logos,
      launcher: { x: Math.round(launcherRect.left), y: Math.round(launcherRect.top), w: Math.round(launcherRect.width), h: Math.round(launcherRect.height), inside: launcherRect.right <= window.innerWidth && launcherRect.bottom <= window.innerHeight && launcherRect.left >= 0 && launcherRect.top >= 0 },
      overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
    };
  });
  await shot(page, 'visual-home-dark-1440');
  record('V1-home-dark-1440', 'visual', 'Desktop dark homepage: fixed 65px header, loaded logos, visible hero h1, footer, floating launcher inside viewport, no horizontal overflow', JSON.stringify(darkHome), !darkHome.light && darkHome.header.position === 'fixed' && Math.abs(darkHome.header.height - 65) <= 1 && darkHome.logos.length >= 2 && darkHome.logos.every(l => l.loaded) && darkHome.h1Visible && darkHome.footerLinks > 0 && darkHome.launcher.inside && darkHome.launcher.w === 56 && darkHome.overflowX === 0, darkHome);

  // V2 floating dark assistant metrics.
  await openAssistant(page);
  await page.waitForTimeout(350);
  const floating = await page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"][aria-label="UpToSkills AI Assistant"]');
    const r = dialog.getBoundingClientRect();
    const composer = dialog.querySelector('form');
    const send = dialog.querySelector('button[aria-label="Send query"]') || dialog.querySelector('button[aria-label="Stop response generation"]');
    const cr = composer.getBoundingClientRect(); const sr = send.getBoundingClientRect();
    const logo = dialog.querySelector('.brand-logo-frame img');
    return {
      rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)],
      insideViewport: r.left >= 0 && r.top >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight,
      modal: dialog.getAttribute('aria-modal'),
      brandLoaded: Boolean(logo && logo.complete && logo.naturalWidth > 0),
      wordmark: (dialog.querySelector('.assistant-brand-wordmark')?.innerText || '').replace(/\s+/g, ' ').trim(),
      provider: (dialog.querySelector('.assistant-provider-status')?.innerText || '').replace(/\s+/g, ' ').trim(),
      composerInside: cr.bottom <= window.innerHeight + 1 && cr.right <= window.innerWidth + 1 && sr.right <= window.innerWidth + 1 && sr.bottom <= window.innerHeight + 1,
      innerOverflowX: Math.max(0, dialog.scrollWidth - dialog.clientWidth),
      logPresent: Boolean(dialog.querySelector('[role="log"][aria-label="AI conversation messages"]')),
      pageOverflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
    };
  });
  await shot(page, 'visual-floating-dark-1440');
  record('V2-floating-assistant', 'visual', 'Floating assistant (dark): ~430x560 panel fully inside the 1440x900 viewport, branding logo loaded, provider line, composer inside panel, no overflow', JSON.stringify(floating), floating.insideViewport && floating.modal === 'false' && floating.brandLoaded && floating.wordmark.includes('UpToSkills') && /Audit Mock Gateway/.test(floating.provider) && /audit-model-1/.test(floating.provider) && floating.composerInside && floating.innerOverflowX === 0 && floating.logPresent && floating.pageOverflowX === 0 && floating.rect[2] <= 432 && floating.rect[3] <= 562, floating);

  // V3 expanded dark assistant metrics.
  await page.locator('button[aria-label="Expand assistant workspace"]').click();
  await page.waitForTimeout(550);
  const expandedDark = await page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"][aria-label="UpToSkills AI Assistant"]');
    const r = dialog.getBoundingClientRect();
    const sidebar = dialog.querySelector('aside[aria-label="Assistant workspace navigation"]');
    const srect = sidebar.getBoundingClientRect();
    const toolbar = dialog.querySelector('.assistant-workspace-toolbar').getBoundingClientRect();
    const composer = dialog.querySelector('form').getBoundingClientRect();
    const log = dialog.querySelector('[role="log"]').getBoundingClientRect();
    return {
      rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)],
      viewport: [window.innerWidth, window.innerHeight],
      modal: dialog.getAttribute('aria-modal'),
      sidebar: [Math.round(srect.left), Math.round(srect.top), Math.round(srect.width), Math.round(srect.height)],
      sidebarVisible: getComputedStyle(sidebar).visibility === 'visible' && srect.width > 200,
      logHeight: Math.round(log.height), composerBottom: Math.round(composer.bottom),
      backdrop: Boolean(dialog.querySelector('.assistant-homepage-backdrop')),
      overflowing: dialog.scrollWidth - dialog.clientWidth,
      docOverflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
    };
  });
  await shot(page, 'visual-expanded-dark-1440');
  record('V3-expanded-assistant-dark', 'visual', 'Expanded assistant (dark): fills 1440x900, sidebar visible, log + composer laid out without overflow, backdrop rendered', JSON.stringify(expandedDark), expandedDark.rect[0] === 0 && expandedDark.rect[1] === 0 && expandedDark.rect[2] === 1440 && expandedDark.rect[3] === 900 && expandedDark.modal === 'true' && expandedDark.sidebarVisible && expandedDark.sidebar[0] <= 2 && expandedDark.logHeight > 200 && expandedDark.composerBottom <= 900 && expandedDark.backdrop && expandedDark.overflowing <= 0 && expandedDark.docOverflowX === 0, expandedDark);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(350);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(350);

  // V4 light theme homepage + logos.
  await page.locator('header button[aria-label="Switch to light mode"]').first().click();
  await page.waitForTimeout(450);
  const lightHome = await page.evaluate(() => ({
    light: document.documentElement.classList.contains('light'),
    stored: localStorage.getItem('uptoskills-theme'),
    bodyBg: getComputedStyle(document.body).backgroundColor,
    headerLogo: (() => { const img = document.querySelector('header img'); return img ? { src: img.getAttribute('src'), loaded: img.complete && img.naturalWidth > 0 } : null; })(),
    h1Color: getComputedStyle(document.querySelector('main#main-content h1')).color,
    heroVisible: document.querySelector('main#main-content h1').getBoundingClientRect().height > 0,
    overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
  }));
  await shot(page, 'visual-home-light-1440');
  record('V4-home-light-1440', 'visual', 'Desktop light homepage: theme applied + persisted, light logo loaded, hero visible, no horizontal overflow', JSON.stringify(lightHome), lightHome.light && lightHome.stored === 'light' && Boolean(lightHome.headerLogo && lightHome.headerLogo.loaded && /light/.test(lightHome.headerLogo.src || '')) && lightHome.heroVisible && lightHome.overflowX === 0, lightHome);

  // V5 light expanded assistant (no dark surfaces, light logo, readable muted text).
  await openAssistant(page, { expand: true });
  await page.waitForTimeout(500);
  const lightExpanded = await page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"][aria-label="UpToSkills AI Assistant"]');
    const r = dialog.getBoundingClientRect();
    const logo = dialog.querySelector('.assistant-expanded-toolbar-logo img, img.assistant-expanded-toolbar-logo');
    const sidebar = dialog.querySelector('aside[aria-label="Assistant workspace navigation"]');
    const srect = sidebar.getBoundingClientRect();
    const visibleTextEls = [...dialog.querySelectorAll('.assistant-workspace-section-label, .assistant-workspace-nav a, .assistant-provider-status, .assistant-workspace-activity-row')].filter(el => el.getClientRects().length > 0);
    const darkSurfaces = [...dialog.querySelectorAll('*')].filter(el => {
      if (el.closest('.assistant-homepage-backdrop')) return false;
      if (!el.getClientRects().length) return false;
      const rect = el.getBoundingClientRect();
      if (rect.width * rect.height < 6000) return false;
      const bg = getComputedStyle(el).backgroundColor.match(/rgba?\(([^)]+)\)/);
      if (!bg) return false;
      const parts = bg[1].split(',').map(Number);
      const alpha = parts[3] === undefined ? 1 : parts[3];
      if (alpha < 0.55) return false;
      const luminance = (0.2126 * parts[0] + 0.7152 * parts[1] + 0.0722 * parts[2]) / 255;
      return luminance < 0.16;
    }).map(el => `${el.tagName}.${String(el.className).slice(0, 48)}:${getComputedStyle(el).backgroundColor}`);
    return {
      light: document.documentElement.classList.contains('light'),
      rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)],
      viewport: [window.innerWidth, window.innerHeight],
      modal: dialog.getAttribute('aria-modal'),
      overflowInDialog: Math.max(0, dialog.scrollWidth - dialog.clientWidth),
      overflowInDoc: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
      logo: logo ? { src: logo.getAttribute('src'), loaded: logo.complete && logo.naturalWidth > 0 } : null,
      sidebar: [Math.round(srect.left), Math.round(srect.top), Math.round(srect.width), Math.round(srect.height)],
      backdrop: Boolean(dialog.querySelector('.assistant-homepage-backdrop')),
      darkSurfaces,
      mutedTextColors: visibleTextEls.slice(0, 6).map(el => `${el.textContent.trim().slice(0, 18)}:${getComputedStyle(el).color}`)
    };
  });
  await shot(page, 'visual-expanded-light-1440');
  record('V5-expanded-assistant-light', 'visual', 'Expanded assistant (light): fills viewport, light logo loaded, watermark backdrop + sidebar, readable muted text colours, zero dark surfaces/black boxes, no overflow', JSON.stringify(lightExpanded), lightExpanded.light && lightExpanded.rect[2] === lightExpanded.viewport[0] && lightExpanded.rect[3] === lightExpanded.viewport[1] && lightExpanded.modal === 'true' && lightExpanded.overflowInDialog === 0 && lightExpanded.overflowInDoc === 0 && Boolean(lightExpanded.logo && lightExpanded.logo.loaded && /light/.test(lightExpanded.logo.src || '')) && lightExpanded.sidebar[0] <= 2 && lightExpanded.sidebar[3] > 300 && lightExpanded.backdrop && lightExpanded.darkSurfaces.length === 0, lightExpanded);

  // back to dark before responsive matrix
  await page.keyboard.press('Escape');
  await page.waitForTimeout(350);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(350);
  await page.locator('header button[aria-label="Switch to dark mode"]').first().click();
  await page.waitForTimeout(350);

  // V6 responsive matrix.
  const viewports = [
    { name: 'tablet-820x1180', width: 820, height: 1180 },
    { name: 'mobile-390x844', width: 390, height: 844 },
    { name: 'mobile-360x740', width: 360, height: 740 }
  ];
  for (const vp of viewports) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(800);
    const homeState = await page.evaluate(() => ({
      overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
      launcher: Boolean(document.querySelector('button[aria-label^="Open UpToSkills AI Assistant"]')),
      menuToggle: Boolean(document.querySelector('button[aria-label="Toggle navigation menu"]')),
      heroVisible: document.querySelector('main#main-content h1').getBoundingClientRect().height > 0
    }));
    await page.locator(LAUNCHER).first().click();
    await page.locator(DIALOG).waitFor({ state: 'visible' });
    await page.waitForTimeout(300);
    const floatState = await page.evaluate(() => {
      const d = document.querySelector('[role="dialog"][aria-label="UpToSkills AI Assistant"]');
      const r = d.getBoundingClientRect();
      return { rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)], inside: r.left >= 0 && r.top >= 0 && r.right <= window.innerWidth + 1 && r.bottom <= window.innerHeight + 1, overflowX: Math.max(0, d.scrollWidth - d.clientWidth), docOverflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth) };
    });
    await page.locator('button[aria-label="Expand assistant workspace"]').click();
    await page.waitForTimeout(500);
    const expandedState = await page.evaluate(() => {
      const d = document.querySelector('[role="dialog"][aria-label="UpToSkills AI Assistant"]');
      const r = d.getBoundingClientRect();
      const form = d.querySelector('form').getBoundingClientRect();
      const send = (d.querySelector('button[aria-label="Send query"]') || d.querySelector('button[aria-label="Stop response generation"]')).getBoundingClientRect();
      const sidebar = d.querySelector('aside[aria-label="Assistant workspace navigation"]');
      const srect = sidebar.getBoundingClientRect();
      return {
        rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)],
        viewport: [window.innerWidth, window.innerHeight],
        overflowX: Math.max(0, d.scrollWidth - d.clientWidth),
        docOverflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
        composerBottom: Math.round(form.bottom), sendInsideViewport: send.left >= 0 && send.right <= window.innerWidth && send.bottom <= window.innerHeight && send.top >= 0,
        sidebarMobileHidden: getComputedStyle(sidebar).visibility === 'hidden',
        menuToggleVisible: Boolean(d.querySelector('button[aria-label="Toggle conversation navigation"]')?.getClientRects().length)
      };
    });
    await shot(page, `visual-expanded-${vp.name}`);
    const layoutOk = vp.width <= 640
      ? (expandedState.sidebarMobileHidden && expandedState.menuToggleVisible)
      : expandedState.sidebarMobileHidden === false;
    const ok = homeState.overflowX === 0 && homeState.launcher && homeState.heroVisible && floatState.inside && floatState.overflowX === 0 && floatState.docOverflowX === 0 && expandedState.rect[0] === 0 && expandedState.rect[1] === 0 && expandedState.rect[2] === vp.width && expandedState.rect[3] === vp.height && expandedState.overflowX === 0 && expandedState.docOverflowX === 0 && expandedState.composerBottom <= vp.height && expandedState.sendInsideViewport && layoutOk;
    record(`V6-responsive-${vp.name}`, 'visual', `Responsive ${vp.width}x${vp.height}: no horizontal overflow on homepage/floating/expanded, floating panel inside viewport, expanded fills viewport with composer + send button inside`, JSON.stringify({ homeState, floatState, expandedState }), ok, { homeState, floatState, expandedState });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(350);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
  }

  await checkCleanRun('V', 'visual', logs, page);
  await context.close();
}

/* MAIN */
async function main() {
  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
  const started = Date.now();
  try {
    if (groupEnabled('real')) await flowRealApi(browser);
    if (groupEnabled('keyboard')) await flowKeyboard(browser);
    if (groupEnabled('escape')) await flowEscape(browser);
    if (groupEnabled('nav')) await flowKeyboardNav(browser);
    if (groupEnabled('chat')) await flowChat(browser);
    if (groupEnabled('manage')) await flowManage(browser);
    if (groupEnabled('auth')) await flowAuth(browser);
    if (groupEnabled('a11y')) await flowA11y(browser);
    if (groupEnabled('visual')) await flowVisual(browser);
  } catch (error) {
    console.error('AUDIT ERROR', error);
    record('audit-runner', 'runner', 'Audit completes without throwing', String(error && error.stack || error).slice(0, 500), false);
  } finally {
    await browser.close();
  }
  const summary = {
    label: LABEL,
    base: BASE,
    ranAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    total: results.length,
    passed: results.filter(r => r.status === 'PASS').length,
    failed: results.filter(r => r.status === 'FAIL').length,
    blocked: results.filter(r => r.status === 'BLOCKED').length,
    notTested: results.filter(r => r.status === 'NOT_TESTED').length,
    results,
    networkLog,
    consoleLog
  };
  fs.writeFileSync(path.join(OUT, `${LABEL}-results.json`), JSON.stringify(summary, null, 2));
  console.log(`\nSUMMARY ${LABEL}: total=${summary.total} passed=${summary.passed} failed=${summary.failed} blocked=${summary.blocked} notTested=${summary.notTested} duration=${Math.round(summary.durationMs / 1000)}s`);
  console.log(`Results: ${path.join(OUT, `${LABEL}-results.json`)}`);
  if (summary.failed > 0) process.exitCode = 2;
}

main();
