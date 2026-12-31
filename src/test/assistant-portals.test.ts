import { describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';

const source = (relativePath: string) => fs.readFileSync(path.resolve(__dirname, '..', relativePath), 'utf8');

describe('assistant portal navigation regressions', () => {
  it('keeps the public AI assistant as an authenticated lazy route from the dashboard', () => {
    const app = source('App.tsx');
    const dashboard = source('pages/public/UserDashboardPage.tsx');
    const assistant = source('pages/public/PublicAssistantPage.tsx');

    expect(app).toContain('const PublicAssistantPage = React.lazy(');
    expect(app).toContain('path="/assistant" element={<ProtectedRoute><PublicAssistantPage /></ProtectedRoute>}');
    expect(dashboard).toContain('to="/assistant"');
    expect(assistant).toContain('<PublicAIAssistant initiallyOpen />');
  });

  it('keeps the Interns OS assistant visible in the intern portal navigation and role protected', () => {
    const app = source('App.tsx');
    const sidebar = source('components/interns-os/InternsOSSidebar.tsx');
    const dashboard = source('pages/public/UserDashboardPage.tsx');

    expect(app).toContain('<ProtectedRoute requiredRole="intern">{layout}</ProtectedRoute>');
    expect(app).toContain('<Route path="assistant" element={<InternsAssistantPage />} />');
    // Assert the user-visible assistant entry and route instead of depending on
    // the sidebar's internal data shape.
    expect(sidebar).toContain("item('/interns-os/assistant', 'Interns OS AI Assistant', Bot)");
    expect(dashboard).toContain('to="/interns-os/assistant"');
  });

  it('makes both floating assistants draggable from their headers', () => {
    const publicAssistant = source('components/ai/PublicAIAssistant.tsx');
    const internsAssistant = source('components/ai/InternsOSAIAssistant.tsx');

    for (const assistant of [publicAssistant, internsAssistant]) {
      expect(assistant).toContain('useDraggableAssistant');
      expect(assistant).toContain('assistant-floating-header-drag');
      expect(assistant).not.toContain('aria-label="Move AI assistant"');
      expect(assistant).not.toContain('aria-label="Reset assistant position"');
    }

    expect(publicAssistant).toContain("scope: 'public'");
    expect(internsAssistant).toContain("scope: 'interns_os'");
  });

  it('uses theme-specific owl mascot artwork in both floating launchers', () => {
    const publicAssistant = source('components/ai/PublicAIAssistant.tsx');
    const internsAssistant = source('components/ai/InternsOSAIAssistant.tsx');
    const mascot = source('components/ai/AssistantMascot.tsx');
    const css = source('index.css');

    for (const assistant of [publicAssistant, internsAssistant]) {
      expect(assistant).toContain('<AssistantMascot');
      expect(assistant).not.toContain('<Bot ');
    }
    expect(mascot).toContain('/brand/mascot/uptoskills-owl-dark.png');
    expect(mascot).toContain('/brand/mascot/uptoskills-owl-light.png');
    expect(css).toContain('object-fit: contain');
  });

  it('does not mutate floating launcher position when opening expanded or fullscreen modes', () => {
    const publicAssistant = source('components/ai/PublicAIAssistant.tsx');
    const internsAssistant = source('components/ai/InternsOSAIAssistant.tsx');
    const draggableHook = source('hooks/useDraggableAssistant.ts');

    for (const assistant of [publicAssistant, internsAssistant]) {
      expect(assistant).not.toContain("drag.setPreset('center')");
      expect(assistant).toContain('suspended: isOpen');
    }
    expect(draggableHook).toContain('if (suspended) return');
  });

  it('keeps the mascot static without blink or wink animation code', () => {
    const mascot = source('components/ai/AssistantMascot.tsx');

    expect(mascot).not.toContain('setTimeout');
    expect(mascot).not.toContain('eyelid');
    expect(mascot).not.toContain('blink');
    expect(mascot).not.toContain('wink');
  });

  it('keeps expanded workspace and return controls on both floating assistants', () => {
    const publicAssistant = source('components/ai/PublicAIAssistant.tsx');
    const internsAssistant = source('components/ai/InternsOSAIAssistant.tsx');

    for (const assistant of [publicAssistant, internsAssistant]) {
      expect(assistant).toContain('assistant-panel-expanded');
      expect(assistant).toContain('assistant-panel-workspace');
      expect(assistant).toContain('Enter full-screen assistant');
      expect(assistant).toContain('setIsFullscreen(true)');
      expect(assistant).toContain('setIsExpanded(false)');
      expect(assistant).toContain('aria-label="Start new conversation"');
    }
  });

  it('loads the intern portal and both RAG services only when their route or assistant is used', () => {
    const app = source('App.tsx');
    const publicAssistant = source('components/ai/PublicAIAssistant.tsx');
    const internsAssistant = source('components/ai/InternsOSAIAssistant.tsx');

    expect(app).toContain('const InternsOSLayout = React.lazy(');
    expect(app).not.toContain("import { InternsOSLayout } from './components/interns-os/InternsOSLayout'");
    expect(publicAssistant).toContain("await import('../../services/publicRagService')");
    expect(internsAssistant).toContain("import('../../services/internsRagService')");
  });

  it('scopes launcher glow, 3D float, sparkles, and sibling intro strictly to the minimized launcher', () => {
    const publicAssistant = source('components/ai/PublicAIAssistant.tsx');
    const internsAssistant = source('components/ai/InternsOSAIAssistant.tsx');
    const mascot = source('components/ai/AssistantMascot.tsx');
    const css = source('index.css');

    for (const assistant of [publicAssistant, internsAssistant]) {
      expect(assistant).toContain('variant="launcher"');
      expect(assistant).toContain('<AssistantMascotIntro');
      expect(assistant).toContain('dismissMascotIntro();');
      // Internal message mascots remain on the default unmodified variant.
      expect(assistant).toContain('size={34} />');
      expect(assistant).not.toContain('animateOnResponse');
    }

    expect(mascot).toContain("Hey! I&apos;m your UpToSkills AI Assistant.");
    expect(mascot).toContain('Your companion for internship tasks, projects and learning.');
    expect(mascot).toContain('Tap to chat.');
    expect(mascot).toContain('<span className="assistant-mascot-intro-brand-line">UpToSkills AI</span>');
    expect(mascot).toContain('<span className="assistant-mascot-intro-role-line">Assistant</span>');
    expect(mascot).toContain('assistant-launcher-aura');
    expect(mascot).toContain('assistant-launcher-depth-shadow');
    expect(mascot).toContain('assistant-launcher-medallion');
    expect(mascot).toContain('assistant-launcher-glass-rim');
    expect(mascot).toContain('assistant-mascot-launcher-composition');
    expect(mascot).toContain('assistant-launcher-star-glow');
    expect(mascot).toContain('assistant-launcher-chat-symbol');
    expect(mascot).toContain('assistant-launcher-identity-pill');
    expect(mascot).toContain('assistant-launcher-identity-brand');
    expect(mascot).toContain('assistant-launcher-identity-role');
    expect(mascot).toContain('assistant-mascot-launcher-float');
    expect(mascot).not.toContain('assistant-launcher-glass-orb');
    expect(mascot).not.toContain('assistant-launcher-light-particle');
    expect(mascot).not.toContain('assistant-launcher-holo-ring');
    expect(mascot).not.toContain('assistant-launcher-chat-dot');
    expect(mascot).not.toContain('assistant-launcher-orbit');
    expect(mascot).not.toContain('assistant-mascot-launcher-parallax');

    // Internal mascot shell CSS stays isolated from launcher-only 3D medallion, aura, and star glow.
    expect(css).toContain('.assistant-launcher .assistant-mascot-launcher-shell');
    expect(css).toContain('html.light .assistant-launcher .assistant-mascot-launcher-shell');
    expect(css).toContain('.assistant-launcher-aura');
    expect(css).toContain('.assistant-launcher-star-glow');
    expect(css).toContain('.assistant-launcher-glass-rim');
    expect(css).toContain('.assistant-mascot-intro-brand-line');
    expect(css).toContain('white-space: nowrap');
    expect(css).toContain('@keyframes assistant-launcher-float-2d');
    expect(css).not.toContain('preserve-3d');
    expect(css).not.toContain('assistant-launcher-glass-orb');
    expect(css).not.toContain('assistant-launcher-light-particle');
    expect(css).not.toContain('assistant-launcher-chat-dot');
    expect(css).toContain('html.light .assistant-mascot-intro');
  });
});

describe('front-page mascot onboarding helpers', () => {
  it('persists dismissal safely and handles unavailable or throwing localStorage', async () => {
    const {
      computeMascotIntroPlacement,
      persistMascotIntroSeen,
      readMascotIntroSeen
    } = await import('../components/ai/AssistantMascot');

    // No window/localStorage in Node environment: graceful fallback.
    expect(readMascotIntroSeen('uptoskills_assistant_mascot_intro_seen')).toBe(false);
    expect(() => persistMascotIntroSeen('uptoskills_assistant_mascot_intro_seen')).not.toThrow();

    const store = new Map<string, string>();
    const originalWindow = (globalThis as { window?: unknown }).window;
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      writable: true,
      value: {
        localStorage: {
          getItem: (key: string) => store.get(key) ?? null,
          setItem: (key: string, value: string) => { store.set(key, value); }
        }
      }
    });

    try {
      expect(readMascotIntroSeen('uptoskills_assistant_mascot_intro_seen')).toBe(false);
      persistMascotIntroSeen('uptoskills_assistant_mascot_intro_seen');
      expect(readMascotIntroSeen('uptoskills_assistant_mascot_intro_seen')).toBe(true);

      // Throwing localStorage fails gracefully.
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        writable: true,
        value: {
          localStorage: {
            getItem: () => { throw new Error('SecurityError'); },
            setItem: () => { throw new Error('QuotaExceededError'); }
          }
        }
      });
      expect(readMascotIntroSeen('uptoskills_assistant_mascot_intro_seen')).toBe(false);
      expect(() => persistMascotIntroSeen('uptoskills_assistant_mascot_intro_seen')).not.toThrow();
    } finally {
      if (originalWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: originalWindow });
      }
    }

    expect(computeMascotIntroPlacement(null, { width: 1280, height: 800 })).toEqual({
      placement: 'left',
      verticalAlign: 'bottom'
    });
    expect(computeMascotIntroPlacement(null, { width: 375, height: 780 })).toEqual({
      placement: 'left',
      verticalAlign: 'bottom'
    });
    expect(computeMascotIntroPlacement({ left: 40, top: 40 }, { width: 1280, height: 800 })).toEqual({
      placement: 'right',
      verticalAlign: 'top'
    });
  });
});
