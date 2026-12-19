import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('fullscreen AI assistant homepage integration', () => {
  it('renders the live UpToSkills homepage backdrop only when PublicAIAssistant is expanded', () => {
    const publicAssistant = read('src/components/ai/PublicAIAssistant.tsx');
    const backdrop = read('src/components/ai/AssistantHomepageBackdrop.tsx');

    expect(publicAssistant).toContain('{isExpanded && <AssistantHomepageBackdrop />}');
    expect(publicAssistant).toContain("isExpanded ? 'assistant-panel-expanded assistant-panel-with-homepage-bg rounded-none'");
    expect(publicAssistant).toContain("isExpanded ? 'bg-transparent' : 'bg-[#111827]/80'");
    expect(backdrop).toContain('aria-hidden="true"');
    expect(backdrop).toContain("Let&apos;s Make");
    expect(backdrop).toContain('Freshers');
    expect(backdrop).toContain('Employable!');
    expect(backdrop).toContain('UPTOSKILLS PRO');
    expect(backdrop).toContain('<BrandLogo');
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
});
