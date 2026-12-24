import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { getVoiceStateLabel, prepareTextForSpeech } from '../hooks/useAssistantVoice';

const ROOT = path.resolve(__dirname, '../..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('fullscreen AI assistant homepage integration & light mode branding', () => {
  it('uses the real homepage backdrop for fullscreen and no embedded backdrop for expanded PublicAIAssistant', () => {
    const publicAssistant = read('src/components/ai/PublicAIAssistant.tsx');

    expect(publicAssistant).toContain('import { AssistantHomepageBackdrop }');
    expect(publicAssistant).toContain('{isFullscreen && <AssistantHomepageBackdrop />}');
    expect(publicAssistant).toContain("assistant-panel-with-homepage-bg");
    expect(publicAssistant).toContain("isFullscreen ? 'assistant-panel-expanded assistant-panel-fullscreen assistant-panel-with-homepage-bg rounded-none'");
    expect(publicAssistant).toContain("assistant-panel-workspace");
    expect(publicAssistant).toContain("isExpanded ? 'bg-transparent' : 'bg-[#111827]/80'");
  });

  it('keeps complete unclipped logo and wordmark above the sidebar separator', () => {
    const sidebar = read('src/components/ai/AssistantWorkspaceSidebar.tsx');
    const css = read('src/index.css');

    expect(sidebar).toContain('assistant-workspace-brand-lockup');
    expect(sidebar).toContain('<BrandLogo priority className="assistant-workspace-logo" />');
    expect(sidebar).toContain('UpToSkills');
    expect(css).toContain('border-bottom: 1px solid rgba(148, 163, 184, 0.2)');
    expect(css).toContain('aspect-ratio: 230 / 58');
    expect(css).toContain('.assistant-panel-with-homepage-bg .assistant-brand-canvas::before');
    expect(css).toContain('html.light .assistant-panel-with-homepage-bg .assistant-homepage-backdrop');
    expect(css).toContain('html.light .assistant-panel-with-homepage-bg > [role="log"]');
    expect(css).toContain('html.light .assistant-homepage-sun');
  });

  it('uses polished, accessible fullscreen message and composer layouts', () => {
    const css = read('src/index.css');

    expect(css).toContain('.assistant-panel-expanded [role="log"] .ai-message-in');
    expect(css).toContain('scrollbar-gutter: stable');
    expect(css).toContain('.assistant-panel-expanded .assistant-workspace-composer button:focus-visible');
    expect(css).toContain('html.light .assistant-panel-expanded [role="log"] .assistant-markdown > div.rounded-lg');
  });

  it('separates fullscreen, expanded glass, and launcher visual treatments', () => {
    const css = read('src/index.css');

    expect(css).toContain('.assistant-panel-fullscreen');
    expect(css).toContain('backdrop-filter: none');
    expect(css).toContain('.assistant-panel-workspace');
    expect(css).toContain('backdrop-filter: blur(18px) saturate(135%)');
    expect(css).toContain('html.light .assistant-launcher');
  });

  it('restores the original full-page UpToSkills atmospheric texture in fullscreen themes', () => {
    const css = read('src/index.css');

    expect(css).toContain('.assistant-homepage-backdrop');
    expect(css).toContain('.assistant-homepage-glow-blue');
    expect(css).toContain('html.light .assistant-panel-with-homepage-bg .assistant-homepage-backdrop');
  });

  it('renders tables and blockquotes through the secure markdown renderer', () => {
    const renderer = read('src/components/ai/SafeMarkdownRenderer.tsx');

    expect(renderer).toContain('assistant-markdown-table-wrap');
    expect(renderer).toContain('assistant-markdown-blockquote');
    expect(renderer).not.toContain('dangerouslySetInnerHTML');
  });

  it('provides a transparent light-mode logo asset and removes dark frames in light mode', () => {
    const brandLogo = read('src/components/common/BrandLogo.tsx');
    const css = read('src/index.css');
    const lightPngPath = path.join(ROOT, 'public/brand/uptoskills-logo-light.png');

    expect(fs.existsSync(lightPngPath)).toBe(true);
    const png = fs.readFileSync(lightPngPath);
    expect(png.readUInt32BE(16)).toBe(230);
    expect(png.readUInt32BE(20)).toBe(58);
    expect(png[25]).toBe(6); // RGBA with alpha channel

    expect(brandLogo).toContain('/brand/uptoskills-logo-light.png');
    expect(brandLogo).toContain('/brand/uptoskills-logo.png');
    expect(brandLogo).toContain('MutationObserver');
    expect(css).toContain('html.light .brand-logo-frame');
    expect(css).toContain('background-color: transparent !important');
  });

  it('prepares markdown assistant responses cleanly for speech output and labels voice states accurately', () => {
    const speechText = prepareTextForSpeech('**UpToSkills** helps with [Internships](https://uptoskills.com/interns). `npm test` ```js\nconsole.log(1)\n```');
    expect(speechText).not.toContain('**');
    expect(speechText).not.toContain('https://');
    expect(speechText).toContain('UpToSkills helps with Internships.');
    expect(speechText).toContain('Code snippet omitted.');

    expect(getVoiceStateLabel('idle', false)).toBe('');
    expect(getVoiceStateLabel('requesting_permission', false)).toBe('Requesting mic…');
    expect(getVoiceStateLabel('listening', false)).toBe('Listening');
    expect(getVoiceStateLabel('listening', true)).toBe('Muted');
    expect(getVoiceStateLabel('processing', false)).toBe('Processing…');
    expect(getVoiceStateLabel('ai_responding', false)).toBe('AI responding…');
    expect(getVoiceStateLabel('speaking', false)).toBe('Speaking');
    expect(getVoiceStateLabel('paused', false)).toBe('Paused');
    expect(getVoiceStateLabel('paused', true)).toBe('Muted');
    expect(getVoiceStateLabel('error', false)).toBe('Voice error');
  });

  it('wires voice conversation lifecycle controls into both Public and Interns OS assistants', () => {
    const publicAssistant = read('src/components/ai/PublicAIAssistant.tsx');
    const internsAssistant = read('src/components/ai/InternsOSAIAssistant.tsx');
    const internsPage = read('src/pages/interns-os/InternsAssistantPage.tsx');
    const voiceControl = read('src/components/ai/AssistantVoiceMessage.tsx');

    for (const file of [publicAssistant, internsAssistant, internsPage]) {
      expect(file).toContain('onInterruptAI');
      expect(file).toContain('onToggleMute={voice.toggleMute}');
      expect(file).toContain('onInterrupt={voice.interrupt}');
      expect(file).toContain('onResumeConversation={voice.resumeConversation}');
      expect(file).toContain('onStopSpeaking={voice.stopSpeaking}');
    }
    expect(voiceControl).toContain('Start continuous voice conversation');
    expect(voiceControl).not.toContain('<span>Start voice conversation</span>');
    expect(voiceControl).toContain('End voice conversation');
    expect(voiceControl).toContain('Mute microphone');
    expect(voiceControl).toContain('Interrupt AI response and speak');
  });

  it('keeps live conversation, voice-message recording, and chat dictation as distinct controls', () => {
    const publicAssistant = read('src/components/ai/PublicAIAssistant.tsx');
    const internsAssistant = read('src/components/ai/InternsOSAIAssistant.tsx');
    const internsPage = read('src/pages/interns-os/InternsAssistantPage.tsx');
    const voiceControl = read('src/components/ai/AssistantVoiceMessage.tsx');

    expect(publicAssistant).not.toContain('isExpanded && (voice.canLiveVoice');
    expect(internsAssistant).not.toContain('isExpanded && (voice.canLiveVoice');
    expect(internsPage).not.toContain('isExpanded && (voice.canLiveVoice');
    expect(publicAssistant).toContain('Dictate one chat message');
    expect(internsAssistant).toContain('Dictate one chat message');
    expect(internsPage).toContain('Dictate one chat message');
    expect(voiceControl).toContain('Record and send a voice message');
  });

  it('makes the floating header draggable and removes dedicated position controls', () => {
    const publicAssistant = read('src/components/ai/PublicAIAssistant.tsx');
    const internsAssistant = read('src/components/ai/InternsOSAIAssistant.tsx');

    for (const source of [publicAssistant, internsAssistant]) {
      expect(source).toContain('assistant-floating-header-drag');
      expect(source).toContain("target instanceof Element && target.closest('button, a, input, select, textarea, [role=\"button\"]')");
      expect(source).not.toContain('aria-label="Move AI assistant"');
      expect(source).not.toContain('aria-label="Reset assistant position"');
    }
  });
});
