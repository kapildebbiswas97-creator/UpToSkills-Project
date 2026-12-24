import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, FileText, MessageSquarePlus, Pencil, Search, Trash2, X } from 'lucide-react';
import type { AssistantConversation } from '../../services/assistantConversations';
import { BrandLogo } from '../common/BrandLogo';

interface Props {
  scope: 'public' | 'interns_os';
  activeId: string;
  conversations: AssistantConversation[];
  onNew: () => void;
  onSelect: (conversation: AssistantConversation) => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
  onCloseMobile: () => void;
  onReturn: () => void;
  returnLabel?: string;
  mobileOpen: boolean;
  groundedSources: number;
  latestProvider?: string;
  busy: boolean;
}

export const AssistantWorkspaceSidebar: React.FC<Props> = ({
  scope, activeId, conversations, onNew, onSelect, onRename, onDelete, onCloseMobile, onReturn, returnLabel, mobileOpen,
  groundedSources, latestProvider, busy
}) => {
  const [query, setQuery] = useState('');
  const mobileCloseRef = useRef<HTMLButtonElement>(null);
  const accent = scope === 'public' ? 'blue' : 'orange';
  const filtered = useMemo(() => conversations.filter(conversation =>
    conversation.title.toLowerCase().includes(query.toLowerCase()) ||
    conversation.messages.some(message => message.text.toLowerCase().includes(query.toLowerCase()))
  ), [conversations, query]);

  useEffect(() => {
    if (!mobileOpen) return;
    const frame = window.requestAnimationFrame(() => mobileCloseRef.current?.focus({ preventScroll: true }));
    return () => window.cancelAnimationFrame(frame);
  }, [mobileOpen]);

  return (
    <>
      <aside className={`assistant-workspace-sidebar assistant-workspace-sidebar-${scope} ${mobileOpen ? 'is-mobile-open' : ''}`} aria-label="Assistant workspace navigation">
        <div className="assistant-workspace-brand">
          <div className="assistant-workspace-brand-lockup">
            <BrandLogo priority className="assistant-workspace-logo" />
            <span className="assistant-brand-wordmark assistant-workspace-wordmark">UpToSkills</span>
          </div>
          <button type="button" className="assistant-workspace-mobile-close" onClick={onCloseMobile} aria-label="Close conversation navigation"><X size={18} /></button>
        </div>
        <button type="button" onClick={onNew} className={`assistant-workspace-new assistant-workspace-new-${accent}`}>
          <MessageSquarePlus size={17} aria-hidden="true" /> New chat
        </button>
        <label className="assistant-workspace-search">
          <Search size={16} aria-hidden="true" />
          <span className="sr-only">Search conversations</span>
          <input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search conversations" />
        </label>
        <div className="assistant-workspace-section-label">Recent conversations</div>
        <div className="assistant-workspace-history" role="list" aria-label="Conversation history">
          {filtered.length === 0 && <p className="assistant-workspace-empty">{query ? 'No matching conversations.' : 'Your conversations will appear here.'}</p>}
          {filtered.map(conversation => (
            <div key={conversation.id} role="listitem" className={`assistant-workspace-history-row ${activeId === conversation.id ? 'is-active' : ''}`}>
              <button type="button" onClick={() => { onSelect(conversation); onCloseMobile(); }} className="assistant-workspace-history-title" title={conversation.title}>
                {conversation.title}
              </button>
              <button type="button" onClick={() => {
                const nextTitle = window.prompt('Rename conversation', conversation.title)?.trim();
                if (nextTitle) onRename(conversation.id, nextTitle.slice(0, 80));
              }} aria-label={`Rename ${conversation.title}`} title="Rename conversation"><Pencil size={14} /></button>
              <button type="button" onClick={() => {
                if (window.confirm(`Delete “${conversation.title}”? This removes it from this browser.`)) onDelete(conversation.id);
              }} aria-label={`Delete ${conversation.title}`} title="Delete conversation"><Trash2 size={14} /></button>
            </div>
          ))}
        </div>
        <div className="assistant-workspace-nav" aria-label="UpToSkills tools">
          <div className="assistant-workspace-section-label">Workspace tools</div>
          {(scope === 'public'
            ? [['AI Resume Builder', '/ai-resume-builder'], ['AI Interview', '/ai-interview'], ['Skill Assessment', '/ai-assessment']]
            : [['My Tasks', '/interns-os/tasks'], ['Attendance', '/interns-os/attendance'], ['Requests', '/interns-os/requests']]
          ).map(([label, href]) => <a key={href} href={href} onClick={onReturn}>{label}</a>)}
        </div>
        <div className="assistant-workspace-activity" aria-live="polite">
          <div className="assistant-workspace-section-label"><Activity size={14} /> Activity</div>
          <div className="assistant-workspace-activity-row"><span className={`assistant-activity-dot ${busy ? 'is-busy' : ''}`} />{busy ? 'Request in progress' : 'Ready for a request'}</div>
          {latestProvider && <div className="assistant-workspace-activity-row"><FileText size={14} />Response from {latestProvider}</div>}
          {groundedSources > 0 && <div className="assistant-workspace-activity-row"><FileText size={14} />Retrieved {groundedSources} source{groundedSources === 1 ? '' : 's'}</div>}
          <p>Only activity returned by the current assistant services is shown. No external tools are connected.</p>
        </div>
        <button type="button" className="assistant-workspace-return-link" onClick={onReturn}>{returnLabel || 'Return to UpToSkills'}</button>
      </aside>
      <button type="button" className="assistant-workspace-backdrop" aria-label="Close conversation navigation" onClick={onCloseMobile} />
    </>
  );
};
