/* eslint-disable no-console */
/**
 * UpToSkills frontend UI / responsive / theme / chat browser audit.
 *
 * Runs a real Chromium browser (Playwright + locally installed Chrome) against a
 * built frontend (default: local static preview http://127.0.0.1:4173).
 *
 * AI gateway + speech status endpoints are intercepted with deterministic mocks
 * so the audit can run offline and reproducibly. Everything else (layout, CSS,
 * theme switching, routing, accessibility labels, overflow, chat UI) is real.
 *
 * Usage:
 *   AUDIT_BASE_URL=http://127.0.0.1:4173 AUDIT_OUT=<dir> node tools/ui-browser-audit.cjs
 */
const { chromium } = require('playwright-core');
const fs = require('fs');
const os = require('os');
const path = require('path');

const BASE = (process.env.AUDIT_BASE_URL || 'http://127.0.0.1:4173').replace(/\/+$/, '');
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const OUT = process.env.AUDIT_OUT || path.join(os.tmpdir(), 'uptoskills-ui-audit');
fs.mkdirSync(OUT, { recursive: true });

const results = [];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function record(id, viewport, theme, expected, actual, pass, evidence) {
  const status = pass ? 'PASS' : 'FAIL';
  results.push({ id, viewport, theme, expected, actual, status, evidence: evidence || null });
  console.log(`[${status}] ${id} | ${viewport} | ${theme} | ${actual}`);
}

const SSE_SUCCESS = [
  'data: {"type":"token","token":"UpToSkills "}',
  'data: {"type":"token","token":"offers virtual internships, "}',
  'data: {"type":"token","token":"skill leagues and career tools."}',
  'data: {"type":"done","provider":{"id":"audit-mock","name":"Audit Mock Gateway","mode":"cloud"},"model":"audit-model","grounded":true,"fallbackUsed":false,"latencyMs":42,"usage":{"inputTokens":12,"outputTokens":9,"totalTokens":21},"documents":[]}',
  ''
].join('\n\n');

async function installApiMocks(context, options = {}) {
  const chatRequests = [];
  let chatCount = 0;
  await context.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    const pathname = url.pathname;
    if (pathname === '/api/auth/me') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, user: null })
      });
    }
    if (pathname === '/api/health') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          status: 'ok',
          database: { driver: 'memory', connectedToPostgres: false }
        })
      });
    }
    if (pathname === '/api/ai/status') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          mode: 'local',
          providers: [{ id: 'local', name: 'Local Grounded Engine', model: 'Local-RAG-v3', configured: false }]
        })
      });
    }
    if (pathname === '/api/ai/audio/status') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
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
        })
      });
    }
    if (pathname === '/api/ai/chat/stream') {
      chatCount += 1;
      let requestBody = {};
      try { requestBody = JSON.parse(route.request().postData() || '{}'); } catch { /* ignore */ }
      chatRequests.push({ index: chatCount, body: requestBody, method: route.request().method() });
      const mode = options.chatMode || 'success';
      if (mode === 'slow' || (options.slowFirstChat && chatCount === options.slowFirstChat)) {
        await sleep(options.slowDelayMs || 2500);
      } else if (options.chatDelayMs) {
        await sleep(options.chatDelayMs);
      }
      try {
        return await route.fulfill({
          status: 200,
          contentType: 'text/event-stream',
          headers: { 'Cache-Control': 'no-cache' },
          body: SSE_SUCCESS
        });
      } catch {
        return undefined;
      }
    }
    return route.fulfill({
      status: 404,
      contentType: 'application/json',
      body: JSON.stringify({ success: false, error: 'Audit mock: endpoint not intercepted.' })
    });
  });
  return { chatRequests };
}

async function newAuditPage(browser, viewport, options = {}) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 1,
    locale: 'en-IN',
    permissions: options.permissions || []
  });
  const mocks = await installApiMocks(context, options);
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  const failedRequests = [];
  page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text().slice(0, 300)); });
  page.on('pageerror', error => pageErrors.push(String(error.message || error).slice(0, 300)));
  page.on('requestfailed', request => {
    const failure = request.failure()?.errorText || 'unknown';
    if (!failure.includes('ERR_ABORTED')) failedRequests.push(`${request.method()} ${request.url()} ${failure}`);
  });
  return { context, page, mocks, consoleErrors, pageErrors, failedRequests };
}

async function setTheme(page, theme) {
  const current = await page.evaluate(() => document.documentElement.classList.contains('light') ? 'light' : 'dark');
  if (current === theme) return true;
  const toggle = page.locator('button[aria-label="Switch to light mode"], button[aria-label="Switch to dark mode"]').first();
  if (await toggle.count()) {
    await toggle.click({ timeout: 3000 }).catch(() => undefined);
    await page.waitForTimeout(350);
  }
  if (await page.evaluate(() => document.documentElement.classList.contains('light') ? 'light' : 'dark') !== theme) {
    await page.evaluate(target => {
      document.documentElement.classList.toggle('light', target === 'light');
      document.documentElement.classList.toggle('dark', target === 'dark');
      try { localStorage.setItem('uptoskills_theme', target); } catch { /* ignore */ }
    }, theme);
    await page.waitForTimeout(250);
  }
  return (await page.evaluate(() => document.documentElement.classList.contains('light') ? 'light' : 'dark')) === theme;
}

async function openAssistant(page) {
  const launcher = page.locator('button[aria-label="Open UpToSkills AI Assistant (drag to reposition)"]').first();
  if (!(await launcher.count())) return { opened: false, reason: 'launcher missing' };
  const dialog = page.locator('[role="dialog"]').first();
  for (let attempt = 0; attempt < 4; attempt += 1) {
    if (await dialog.isVisible().catch(() => false)) return { opened: true };
    await page.waitForTimeout(300);
    // The launcher finishes an initial position measurement shortly after mount;
    // a click during that window can be treated as a drag instead of open.
    await launcher.click({ timeout: 4000 }).catch(() => undefined);
    await page.waitForTimeout(450);
    if (await dialog.isVisible().catch(() => false)) return { opened: true };
  }
  return { opened: false, reason: 'dialog did not open after launcher clicks' };
}

async function expandAssistant(page) {
  const expand = page.locator('button[aria-label="Expand assistant workspace"]').first();
  await expand.waitFor({ state: 'visible', timeout: 4000 }).catch(() => undefined);
  if (!(await expand.count())) return false;
  await expand.click();
  await page.waitForTimeout(700);
  return true;
}

const layoutProbe = () => {
  const q = selector => document.querySelector(selector);
  const info = element => {
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return {
      x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height),
      right: Math.round(rect.right), bottom: Math.round(rect.bottom),
      bg: style.backgroundColor, bgImage: style.backgroundImage, color: style.color,
      borderRadius: style.borderRadius, display: style.display, visibility: style.visibility
    };
  };
  const dialog = q('[role="dialog"]');
  const sidebar = q('.assistant-workspace-sidebar');
  const brand = q('.assistant-workspace-brand');
  const logoImg = q('.assistant-workspace-sidebar img');
  const logoFrame = logoImg?.closest('.brand-logo-frame') || logoImg?.parentElement;
  const toolbar = q('.assistant-workspace-toolbar');
  const toolbarLogo = toolbar?.querySelector('img');
  const log = q('[role="log"]');
  const composer = q('.assistant-workspace-composer');
  const topLeft = document.elementFromPoint(6, 6);
  return {
    viewport: { width: innerWidth, height: innerHeight },
    htmlClass: document.documentElement.className,
    docOverflowX: document.documentElement.scrollWidth - innerWidth,
    bodyBg: getComputedStyle(document.body).backgroundColor,
    dialog: info(dialog),
    dialogOverflowX: dialog ? dialog.scrollWidth - dialog.clientWidth : null,
    sidebar: info(sidebar),
    brand: info(brand),
    logoImg: info(logoImg),
    logoFrame: info(logoFrame),
    logo: logoImg ? {
      src: logoImg.getAttribute('src'),
      naturalWidth: logoImg.naturalWidth,
      naturalHeight: logoImg.naturalHeight,
      complete: logoImg.complete,
      objectFit: getComputedStyle(logoImg).objectFit
    } : null,
    toolbar: info(toolbar),
    toolbarLogo: info(toolbarLogo),
    toolbarLogoLoaded: toolbarLogo ? { src: toolbarLogo.getAttribute('src'), naturalWidth: toolbarLogo.naturalWidth } : null,
    log: info(log),
    logOverflowX: log ? log.scrollWidth - log.clientWidth : null,
    composer: info(composer),
    topLeftClass: topLeft ? String(topLeft.className || '').slice(0, 140) : null,
    topLeftBg: topLeft ? getComputedStyle(topLeft).backgroundColor : null,
    topLeftBgImage: topLeft ? getComputedStyle(topLeft).backgroundImage : null
  };
};

function isLightColor(value) {
  if (!value) return false;
  // Multi-layer backgrounds (e.g. radial + linear gradients) are judged by the
  // final color stop, which is the opaque surface underneath the highlights.
  const matches = [...String(value).matchAll(/rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)/gi)];
  if (matches.length) {
    const [r, g, b] = matches[matches.length - 1].slice(1, 4).map(Number);
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) > 170;
  }
  return /255,\s*255,\s*255|248,\s*250,\s*252|241,\s*245,\s*249|243,\s*247,\s*252/i.test(value);
}

async function runViewportAssistantAudit(browser, vp) {
  const { context, page, consoleErrors, pageErrors, failedRequests } = await newAuditPage(browser, vp);
  const vpName = `${vp.width}x${vp.height}`;
  try {
    for (const theme of ['dark', 'light']) {
      await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(1300);
      await setTheme(page, theme);
      await page.waitForTimeout(500);

      const home = await page.evaluate(() => {
        const header = document.querySelector('header');
        const logo = header?.querySelector('img');
        const rect = logo?.getBoundingClientRect();
        return {
          title: document.title,
          overflowX: document.documentElement.scrollWidth - innerWidth,
          h1: document.querySelector('h1')?.innerText?.trim().slice(0, 90) || '',
          headerVisible: Boolean(header && header.getBoundingClientRect().height > 20),
          logoLoaded: Boolean(logo && logo.complete && logo.naturalWidth > 0),
          logoRect: rect ? { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.width), h: Math.round(rect.height) } : null,
          bodyBg: getComputedStyle(document.body).backgroundColor
        };
      });
      await page.screenshot({ path: path.join(OUT, `home-${vpName}-${theme}.png`) });
      record(`home-${theme}-${vpName}`, vpName, theme, 'homepage renders, no horizontal overflow, header logo loaded',
        `h1="${home.h1}" overflowX=${home.overflowX} logoLoaded=${home.logoLoaded} header=${home.headerVisible}`,
        home.h1.length > 0 && home.overflowX <= 1 && home.logoLoaded && home.headerVisible, home);

      const opened = await openAssistant(page);
      if (!opened.opened) {
        record(`floating-open-${theme}-${vpName}`, vpName, theme, 'assistant launcher opens dialog', opened.reason || 'failed', false);
        continue;
      }
      const floating = await page.evaluate(layoutProbe);
      await page.screenshot({ path: path.join(OUT, `assistant-floating-${vpName}-${theme}.png`) });
      const d = floating.dialog;
      const floatingInView = Boolean(d && d.x >= -1 && d.y >= -1 && d.right <= vp.width + 1 && d.bottom <= vp.height + 1 && d.width > 200 && d.height > 200);
      record(`floating-fit-${theme}-${vpName}`, vpName, theme, 'floating panel fully within viewport',
        d ? `rect=${d.x},${d.y},${d.width}x${d.height} viewport=${vp.width}x${vp.height} overflowX=${floating.dialogOverflowX}` : 'dialog missing',
        floatingInView && floating.dialogOverflowX <= 1, { dialog: d, dialogOverflowX: floating.dialogOverflowX, htmlClass: floating.htmlClass });
      const floatingLightOk = theme !== 'light' || isLightColor(d?.bg) || isLightColor(d?.bgImage);
      record(`floating-theme-${theme}-${vpName}`, vpName, theme, theme === 'light' ? 'floating panel uses light surface in light mode' : 'floating panel uses dark surface in dark mode',
        `bg=${d?.bg} bgImage=${String(d?.bgImage || '').slice(0, 80)}`, theme === 'light' ? floatingLightOk : !isLightColor(d?.bg), { bg: d?.bg, bgImage: d?.bgImage });

      const expanded = await expandAssistant(page);
      if (!expanded) {
        record(`expanded-${theme}-${vpName}`, vpName, theme, 'assistant expands', 'expand button missing', false);
        await page.locator('button[aria-label="Close AI Assistant"]').first().click().catch(() => undefined);
        continue;
      }
      const ex = await page.evaluate(layoutProbe);
      await page.screenshot({ path: path.join(OUT, `assistant-expanded-${vpName}-${theme}.png`) });
      const isMobile = vp.width <= 640;
      const panelFits = Boolean(ex.dialog && ex.dialog.x >= -1 && ex.dialog.y >= -1 && ex.dialog.width <= vp.width + 1 && ex.dialog.height <= vp.height + 2 && ex.docOverflowX <= 1 && ex.dialogOverflowX <= 1);
      record(`expanded-panel-${theme}-${vpName}`, vpName, theme, 'expanded workspace fills viewport without horizontal overflow/clipping',
        ex.dialog ? `rect=${ex.dialog.x},${ex.dialog.y},${ex.dialog.width}x${ex.dialog.height} viewport=${vp.width}x${vp.height} docOverflowX=${ex.docOverflowX} dialogOverflowX=${ex.dialogOverflowX}` : 'dialog missing',
        panelFits, { dialog: ex.dialog, docOverflowX: ex.docOverflowX, dialogOverflowX: ex.dialogOverflowX, log: ex.log, composer: ex.composer });

      if (!isMobile) {
        const sidebar = ex.sidebar;
        const logo = ex.logoImg;
        const frame = ex.logoFrame;
        const sidebarVisible = Boolean(sidebar && sidebar.x >= -1 && sidebar.width >= 200 && sidebar.height >= vp.height - 4);
        record(`expanded-sidebar-${theme}-${vpName}`, vpName, theme, 'workspace sidebar visible at full height',
          sidebar ? `x=${sidebar.x} w=${sidebar.width} h=${sidebar.height}` : 'missing', sidebarVisible, sidebar);
        const logoLoaded = Boolean(ex.logo && ex.logo.complete && ex.logo.naturalWidth > 0);
        const logoContained = Boolean(logo && frame && logo.width > 100 && logo.height > 20 && frame.width >= logo.width - 1 && logo.x >= sidebar.x - 1 && logo.right <= sidebar.x + sidebar.width + 1);
        const expectedAsset = theme === 'light' ? 'uptoskills-logo-light.png' : 'uptoskills-logo.png';
        const logoSrcOk = Boolean(ex.logo && String(ex.logo.src).endsWith(expectedAsset));
        record(`expanded-branding-${theme}-${vpName}`, vpName, theme, `sidebar logo loaded, unclipped, ${expectedAsset} in ${theme} mode`,
          `src=${ex.logo?.src} natural=${ex.logo?.naturalWidth}x${ex.logo?.naturalHeight} img=${logo?.x},${logo?.y},${logo?.width}x${logo?.height} frame=${frame?.width}x${frame?.height} contained=${logoContained}`,
          logoLoaded && logoContained && logoSrcOk, { logo: ex.logo, logoImg: logo, logoFrame: frame, sidebar });
        const toolbarBrandOk = Boolean(ex.toolbarLogoLoaded && ex.toolbarLogoLoaded.naturalWidth > 0 && ex.toolbarLogo && ex.toolbarLogo.x >= 0 && ex.toolbarLogo.right <= vp.width);
        record(`expanded-toolbar-brand-${theme}-${vpName}`, vpName, theme, 'toolbar brand logo visible and unclipped',
          `src=${ex.toolbarLogoLoaded?.src} natural=${ex.toolbarLogoLoaded?.naturalWidth} x=${ex.toolbarLogo?.x} right=${ex.toolbarLogo?.right}`,
          toolbarBrandOk, ex.toolbarLogoLoaded);

        const cornerOk = theme === 'light'
          ? (isLightColor(ex.sidebar?.bg) || isLightColor(ex.sidebar?.bgImage)) && (isLightColor(ex.topLeftBg) || isLightColor(ex.topLeftBgImage))
          : !isLightColor(ex.sidebar?.bg) && !isLightColor(ex.sidebar?.bgImage);
        record(`expanded-top-left-${theme}-${vpName}`, vpName, theme, theme === 'light' ? 'light-mode top-left corner is white/light (no black background)' : 'dark-mode top-left corner uses dark surface',
          `topLeftEl=${String(ex.topLeftClass).slice(0, 60)} topLeftBg=${ex.topLeftBg} topLeftBgImage=${String(ex.topLeftBgImage).slice(0, 100)} sidebarBgImage=${String(ex.sidebar?.bgImage).slice(0, 110)}`,
          cornerOk, { topLeftClass: ex.topLeftClass, topLeftBg: ex.topLeftBg, topLeftBgImage: ex.topLeftBgImage, sidebar: ex.sidebar });
      } else {
        const sidebarClosed = !ex.sidebar || ex.sidebar.x + ex.sidebar.width <= 2 || ex.sidebar.visibility === 'hidden' || ex.sidebar.display === 'none';
        record(`expanded-mobile-sidebar-closed-${theme}-${vpName}`, vpName, theme, 'mobile sidebar starts off-canvas',
          ex.sidebar ? `x=${ex.sidebar.x} right=${ex.sidebar.right} display=${ex.sidebar.display} visibility=${ex.sidebar.visibility}` : 'sidebar not rendered',
          sidebarClosed, ex.sidebar);
        const menu = page.locator('button[aria-label="Toggle conversation navigation"]').first();
        if (await menu.count()) {
          await menu.click();
          await page.waitForTimeout(450);
          const openState = await page.evaluate(() => {
            const sidebar = document.querySelector('.assistant-workspace-sidebar');
            const logo = sidebar?.querySelector('img');
            const rect = sidebar?.getBoundingClientRect();
            const logoRect = logo?.getBoundingClientRect();
            return {
              rect: rect ? { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) } : null,
              logoSrc: logo?.getAttribute('src') || null,
              logoLoaded: Boolean(logo && logo.complete && logo.naturalWidth > 0),
              logoRect: logoRect ? { x: Math.round(logoRect.x), y: Math.round(logoRect.y), width: Math.round(logoRect.width), height: Math.round(logoRect.height) } : null
            };
          });
          await page.screenshot({ path: path.join(OUT, `assistant-expanded-${vpName}-${theme}-sidebar.png`) });
          const openOk = Boolean(openState.rect && openState.rect.x >= -1 && openState.rect.x < 4 && openState.rect.width <= vp.width && openState.rect.height >= vp.height - 4 && openState.logoLoaded);
          record(`expanded-mobile-sidebar-open-${theme}-${vpName}`, vpName, theme, 'mobile sidebar opens from top-left with unclipped logo',
            `rect=${JSON.stringify(openState.rect)} logo=${openState.logoSrc} naturalLoaded=${openState.logoLoaded} logoRect=${JSON.stringify(openState.logoRect)}`,
            openOk, openState);
          const close = page.locator('.assistant-workspace-sidebar button[aria-label*="Close"], .assistant-workspace-mobile-close').first();
          if (await close.count()) { await close.click().catch(() => undefined); await page.waitForTimeout(350); }
        } else {
          record(`expanded-mobile-sidebar-open-${theme}-${vpName}`, vpName, theme, 'menu button toggles sidebar', 'menu button missing', false);
        }
      }

      const toolbarControls = await page.evaluate(() => {
        const toolbar = document.querySelector('.assistant-workspace-toolbar');
        const controls = toolbar?.querySelector('.assistant-toolbar-controls');
        const rect = controls?.getBoundingClientRect();
        const buttons = [...(toolbar?.querySelectorAll('button') || [])].filter(b => b.getClientRects().length > 0).map(b => ({
          label: b.getAttribute('aria-label') || b.title || b.innerText.trim().slice(0, 30),
          right: Math.round(b.getBoundingClientRect().right),
          left: Math.round(b.getBoundingClientRect().left)
        }));
        return { controls: rect ? { left: Math.round(rect.left), right: Math.round(rect.right), width: Math.round(rect.width) } : null, buttons };
      });
      const controlsVisible = Boolean(toolbarControls.controls && toolbarControls.controls.right <= vp.width + 1 && toolbarControls.controls.left >= 0);
      record(`expanded-toolbar-controls-${theme}-${vpName}`, vpName, theme, 'toolbar controls visible inside viewport',
        `controls=${JSON.stringify(toolbarControls.controls)} buttons=${toolbarControls.buttons.map(b => b.label).join(', ')}`, controlsVisible, toolbarControls);

      await page.locator('button[aria-label="Return to UpToSkills"]').first().click().catch(() => undefined);
      await page.waitForTimeout(350);
      await page.locator('button[aria-label="Close AI Assistant"]').first().click().catch(() => undefined);
      await page.waitForTimeout(250);
    }

    record(`console-errors-${vpName}`, vpName, 'both', 'no uncaught page errors during homepage/floating/expanded flows',
      `pageErrors=${pageErrors.length} consoleErrors=${consoleErrors.length} failedRequests=${failedRequests.length}`,
      pageErrors.length === 0, { pageErrors: pageErrors.slice(0, 5), consoleErrors: consoleErrors.slice(0, 5), failedRequests: failedRequests.slice(0, 5) });
  } finally {
    await context.close();
  }
}

async function runChatAudit(browser) {
  const vp = { width: 1440, height: 900 };
  const vpName = '1440x900';
  const { context, page, mocks, consoleErrors, pageErrors } = await newAuditPage(browser, vp, { slowFirstChat: 1, slowDelayMs: 1800, permissions: ['clipboard-read', 'clipboard-write'] });
  try {
    await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    await openAssistant(page);
    const didExpand = await expandAssistant(page);
    await page.locator('#public-ai-input').waitFor({ state: 'visible', timeout: 5000 }).catch(() => undefined);
    if (!didExpand || !(await page.locator('#public-ai-input').count())) {
      await page.screenshot({ path: path.join(OUT, 'chat-audit-open-failure.png') });
      throw new Error(`Chat audit could not open expanded public assistant (didExpand=${didExpand})`);
    }
    const input = page.locator('#public-ai-input');
    await input.fill('What is UpToSkills?');
    await page.locator('button[aria-label="Send query"]').click();
    await page.waitForTimeout(350);
    const busyState = await page.evaluate(() => ({
      userText: [...document.querySelectorAll('[role="log"] .items-end')].map(n => n.innerText.trim()).slice(-1)[0] || '',
      stopButton: document.querySelectorAll('button[aria-label="Stop response generation"]').length,
      inputDisabled: Boolean(document.querySelector('#public-ai-input')?.disabled)
    }));
    record('chat-submit-stop-state', vpName, 'dark', 'sending a query shows user message + stop button while generating',
      `user="${busyState.userText.slice(0, 40)}" stopButtons=${busyState.stopButton} inputDisabled=${busyState.inputDisabled}`,
      busyState.stopButton === 1 && busyState.userText.includes('What is UpToSkills?') && busyState.inputDisabled, busyState);

    await page.locator('button[aria-label="Stop response generation"]').click();
    await page.waitForTimeout(500);
    const stopped = await page.evaluate(() => ({
      logText: document.querySelector('[role="log"]')?.innerText || '',
      stopButton: document.querySelectorAll('button[aria-label="Stop response generation"]').length,
      retryButton: [...document.querySelectorAll('[role="log"] button')].filter(b => /retry/i.test(b.innerText)).length
    }));
    record('chat-stop-generation', vpName, 'dark', 'stop aborts the in-flight response and shows a retry affordance',
      `stopButton=${stopped.stopButton} retry=${stopped.retryButton} text="${stopped.logText.replace(/\s+/g, ' ').slice(-90)}"`,
      stopped.stopButton === 0 && stopped.retryButton >= 1 && /Generation stopped/i.test(stopped.logText), { logTextTail: stopped.logText.replace(/\s+/g, ' ').slice(-140) });

    // Retry -> completes with mocked streamed answer.
    const retry = page.locator('[role="log"] button', { hasText: 'Retry' }).first();
    await retry.click();
    await page.waitForTimeout(700);
    const answered = await page.evaluate(() => {
      const log = document.querySelector('[role="log"]');
      const buttons = [...(log?.querySelectorAll('button') || [])].map(b => b.getAttribute('aria-label') || b.innerText.trim());
      return { logText: log?.innerText || '', buttons };
    });
    const answerOk = /UpToSkills offers virtual internships, skill leagues and career tools\./.test(answered.logText) && /Audit Mock Gateway · audit-model/.test(answered.logText) && answered.buttons.includes('Copy response text') && answered.buttons.includes('Regenerate response') && answered.buttons.includes('Play assistant response audio');
    record('chat-response-render', vpName, 'dark', 'streamed gateway answer renders with provider metadata and action buttons',
      `answerPresent=${/offers virtual internships/.test(answered.logText)} meta=${/Audit Mock Gateway · audit-model/.test(answered.logText)} actions=${answered.buttons.slice(-4).join(', ')}`,
      answerOk, { logTail: answered.logText.replace(/\s+/g, ' ').slice(-260), buttons: answered.buttons.slice(-8) });

    // Copy button (clipboard permission granted in this context? fallback still flips label).
    await page.locator('button[aria-label="Copy response text"]').last().click();
    await page.waitForTimeout(350);
    const copiedLabel = await page.locator('[role="log"] button[aria-label="Copy response text"]').last().innerText();
    record('chat-copy-response', vpName, 'dark', 'copy button provides copied feedback', `label="${copiedLabel.trim()}"`, /copied/i.test(copiedLabel), { label: copiedLabel.trim() });

    // Regenerate -> issues another gateway request.
    const before = mocks.chatRequests.length;
    await page.locator('button[aria-label="Regenerate response"]').last().click();
    await page.waitForTimeout(900);
    const after = mocks.chatRequests.length;
    const lastUserMessage = await page.evaluate(() => [...document.querySelectorAll('[role="log"] .items-end')].map(n => n.innerText.trim()).slice(-1)[0] || '');
    record('chat-regenerate', vpName, 'dark', 'regenerate re-submits the prior user prompt to the existing /api/ai/chat/stream endpoint',
      `requests ${before}->${after} lastUser="${lastUserMessage.slice(0, 40)}" path=stream`,
      after === before + 1, { before, after, lastRequestBody: mocks.chatRequests[after - 1]?.body });

    // Empty input cannot submit.
    const disabledSend = await page.locator('button[aria-label="Send query"]').isDisabled().catch(() => null);
    record('chat-empty-send-disabled', vpName, 'dark', 'send button disabled when input is empty', `disabled=${disabledSend}`, disabledSend === true, { disabledSend });
    record('chat-console-clean', vpName, 'dark', 'no page errors during chat flow', `pageErrors=${pageErrors.length} consoleErrors=${consoleErrors.length}`, pageErrors.length === 0, { pageErrors: pageErrors.slice(0, 5), consoleErrors: consoleErrors.slice(0, 5) });
    await page.screenshot({ path: path.join(OUT, 'chat-response-dark-1440x900.png') });
  } finally {
    await context.close();
  }
}

async function runRoutesSmoke(browser) {
  const routes = ['/', '/intern-with-uptoskills', '/leagues', '/arena', '/events', '/ai-interview', '/help', '/blog', '/login', '/register', '/privacy-policy', '/verify', '/assistant', '/interns-os'];
  const viewports = [{ width: 1440, height: 900 }, { width: 390, height: 844 }];
  for (const vp of viewports) {
    const vpName = `${vp.width}x${vp.height}`;
    const { context, page, pageErrors } = await newAuditPage(browser, vp);
    try {
      for (const route of routes) {
        await page.goto(BASE + route, { waitUntil: 'domcontentloaded' });
        // Lazy route chunks load asynchronously; poll briefly for rendered
        // content instead of assuming a fixed delay is enough on every viewport.
        await page.waitForFunction(
          () => {
            const root = document.getElementById('root');
            const text = (document.body.innerText || '').trim();
            return Boolean(root && root.children.length > 0 && text.length > 80);
          },
          undefined,
          { timeout: 6000 }
        ).catch(() => undefined);
        await page.waitForTimeout(route === '/' ? 900 : 450);
        const probe = await page.evaluate(() => ({
          title: document.title,
          path: location.pathname + location.search,
          overflowX: document.documentElement.scrollWidth - innerWidth,
          bodyChars: (document.body.innerText || '').trim().length,
          h1: document.querySelector('h1')?.innerText?.trim().slice(0, 60) || '',
          rootChildren: document.getElementById('root')?.children.length || 0
        }));
        const pass = probe.rootChildren > 0 && probe.bodyChars > 80 && probe.overflowX <= 1 && probe.title.length > 0;
        record(`route-${route}-${vpName}`, vpName, 'default', 'route renders meaningful content without horizontal overflow',
          `-> ${probe.path} title="${probe.title.slice(0, 42)}" h1="${probe.h1}" chars=${probe.bodyChars} overflowX=${probe.overflowX}`,
          pass, probe);
      }
      record(`routes-page-errors-${vpName}`, vpName, 'default', 'no uncaught page errors across route smoke', `pageErrors=${pageErrors.length}`, pageErrors.length === 0, pageErrors.slice(0, 5));
    } finally {
      await context.close();
    }
  }
}

(async () => {
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  console.log(`Audit base: ${BASE} | Chrome: ${browser.version()} | output: ${OUT}`);
  try {
    await runViewportAssistantAudit(browser, { width: 1440, height: 900 });
    await runViewportAssistantAudit(browser, { width: 820, height: 1180 });
    await runViewportAssistantAudit(browser, { width: 390, height: 844 });
    await runViewportAssistantAudit(browser, { width: 360, height: 740 });
    await runChatAudit(browser);
    await runRoutesSmoke(browser);
  } finally {
    await browser.close();
  }
  const summary = {
    base: BASE,
    ranAt: new Date().toISOString(),
    total: results.length,
    passed: results.filter(r => r.status === 'PASS').length,
    failed: results.filter(r => r.status === 'FAIL').length,
    results
  };
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(summary, null, 2));
  console.log(`SUMMARY total=${summary.total} passed=${summary.passed} failed=${summary.failed}`);
  if (summary.failed) process.exitCode = 1;
})().catch(error => { console.error('AUDIT FATAL', error); process.exit(2); });
