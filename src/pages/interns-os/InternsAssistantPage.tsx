import React, { useEffect, useRef, useState } from 'react';
import { Card } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { BrandLogo } from '../../components/common/BrandLogo';
import { SafeMarkdownRenderer } from '../../components/ai/SafeMarkdownRenderer';
import { aiProvider } from '../../services/aiProvider';
import { sanitizeHttpUrl } from '../../services/runtimeConfig';
import {
  Bot,
  Send,
  User,
  Sparkles,
  ShieldAlert,
  ExternalLink,
  RotateCcw,
  Copy,
  Check,
  Square,
  RefreshCw,
  Cpu,
  Maximize2,
  Minimize2,
  Menu,
  Mic,
  Volume2,
  VolumeX,
  Pause,
  Play,
  Paperclip,
  FileText,
  LoaderCircle
} from 'lucide-react';
import { useAssistantConversations, type AssistantMessageRecord, type VoiceMessageMetadata } from '../../services/assistantConversations';
import { AssistantWorkspaceSidebar } from '../../components/ai/AssistantWorkspaceSidebar';
import { useAssistantVoice } from '../../hooks/useAssistantVoice';
import { AssistantTranscriptReview } from '../../components/ai/AssistantTranscriptReview';
import { AssistantRealtimeVoiceControl, AssistantVoiceMessageComposer, AssistantVoiceMessagePlayer } from '../../components/ai/AssistantVoiceMessage';
import type { AssistantDocumentRef } from '../../services/assistantDocuments';
import { useAssistantDocuments } from '../../hooks/useAssistantDocuments';
import { decideAgentApproval, listAgentApprovals, runAssistantAgent, type AssistantAgentApproval, type AssistantAgentRun } from '../../services/assistantAgent';
import { db } from '../../services/databaseService';
import { copyTextToClipboard } from '../../utils/clipboard';

type ChatMessage = AssistantMessageRecord;

const INTERNS_PAGE_WELCOME: ChatMessage[] = [{
  id: 'interns-page-welcome',
  sender: 'assistant',
  text: 'Hello! I am your UpToSkills Interns OS Assistant. I can help answer questions regarding your daily task submissions, leave requests, attendance policies, certificate releases, and meeting links. How can I support your internship workflow today?',
  timestamp: 'Just now'
}];

export const InternsAssistantPage: React.FC = () => {
  const history = useAssistantConversations('interns_os', INTERNS_PAGE_WELCOME);
  const { messages, setMessages } = history;
  const [input, setInput] = useState('');
  const [attachment, setAttachment] = useState<AssistantDocumentRef | null>(null);
  const [attachmentError, setAttachmentError] = useState('');
  const documentLibrary = useAssistantDocuments('interns_os');
  const [loading, setLoading] = useState(false);
  const [isVoiceMessageRecording, setIsVoiceMessageRecording] = useState(false);
  const [agentBusy, setAgentBusy] = useState(false);
  const [agentRun, setAgentRun] = useState<AssistantAgentRun | null>(null);
  const [agentError, setAgentError] = useState('');
  const [pendingApprovals, setPendingApprovals] = useState<AssistantAgentApproval[]>([]);
  const [approvalActionId, setApprovalActionId] = useState<string | null>(null);
  const [approvalError, setApprovalError] = useState('');
  const [isExpanded, setIsExpanded] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [providerStatus, setProviderStatus] = useState(() => aiProvider.getStatus());
  const voice = useAssistantVoice('interns_os', {
    onInterruptAI: () => {
      requestSequenceRef.current += 1;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      loadingRef.current = false;
      setLoading(false);
    }
  });
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const loadingRef = useRef(loading);
  loadingRef.current = loading;
  const attachmentRef = useRef(attachment);
  attachmentRef.current = attachment;
  const abortControllerRef = useRef<AbortController | null>(null);
  const requestSequenceRef = useRef(0);
  const conversationRef = useRef<HTMLDivElement>(null);
  const hasMountedRef = useRef(false);
  const endRef = useRef<HTMLDivElement>(null);
  const expandedButtonRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const sidebarToggleRef = useRef<HTMLButtonElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    void aiProvider.refreshStatus().then(status => {
      if (active) setProviderStatus(status);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (db.getActiveSession()?.role !== 'admin') return;
    let active = true;
    const refresh = async () => {
      try { const approvals = await listAgentApprovals(); if (active) { setPendingApprovals(approvals); setApprovalError(''); } }
      catch (error) { if (active) setApprovalError(error instanceof Error ? error.message : 'Pending approvals could not be loaded.'); }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 15_000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);

  useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      return;
    }
    const log = conversationRef.current;
    if (log) {
      log.scrollTo({ top: log.scrollHeight, behavior: 'smooth' });
    }
  }, [messages, loading]);

  useEffect(() => {
    if (!isExpanded) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (isSidebarOpen) {
        setIsSidebarOpen(false);
        window.requestAnimationFrame(() => sidebarToggleRef.current?.focus());
        return;
      }
      if (isFullscreen) {
        setIsFullscreen(false);
        window.requestAnimationFrame(() => expandedButtonRef.current?.focus());
        return;
      }
      setIsExpanded(false);
      setIsSidebarOpen(false);
      window.requestAnimationFrame(() => expandedButtonRef.current?.focus());
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isExpanded, isFullscreen, isSidebarOpen]);

  useEffect(() => {
    const element = inputRef.current;
    if (!element) return;
    element.style.height = 'auto';
    const nextHeight = Math.min(element.scrollHeight, 120);
    element.style.height = `${nextHeight}px`;
    element.style.overflowY = element.scrollHeight > 120 ? 'auto' : 'hidden';
  }, [input, isExpanded]);

  const handleCopy = (id: string, text: string) => {
    void copyTextToClipboard(text).then(copied => {
      if (!copied) return;
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    });
  };

  const handleStop = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setLoading(false);
    voice.stop();
  };

  const handleRunAgent = async () => {
    const objective = input.trim();
    if (!objective || agentBusy) return;
    setAgentBusy(true);
    setAgentError('');
    setAgentRun(null);
    try {
      setAgentRun(await runAssistantAgent(objective));
    } catch (error) {
      setAgentError(error instanceof Error ? error.message : 'The agent run could not be completed.');
    } finally {
      setAgentBusy(false);
    }
  };

  const handleApprovalDecision = async (approvalId: string, decision: 'approve' | 'reject') => {
    setApprovalActionId(approvalId);
    setApprovalError('');
    try {
      await decideAgentApproval(approvalId, decision);
      setPendingApprovals(await listAgentApprovals());
    } catch (error) {
      setApprovalError(error instanceof Error ? error.message : 'The approval decision could not be saved.');
    } finally { setApprovalActionId(null); }
  };

  const handleClearChat = () => {
    requestSequenceRef.current += 1;
    handleStop();
    setInput('');
    setAttachmentError('');
    history.startNew();
  };

  const submitQuery = async (queryText: string, documentIds: string[] = [], voiceMessage?: VoiceMessageMetadata): Promise<string | void> => {
    const query = queryText.trim();
    if (!query || loadingRef.current) return;

    const userMsg: ChatMessage = {
      id: `msg-${Date.now()}`,
      sender: 'user',
      text: query,
      voiceMessage,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    setMessages(prev => [...prev, userMsg]);
    setInput('');
    loadingRef.current = true;
    setLoading(true);

    const controller = new AbortController();
    const requestSequence = ++requestSequenceRef.current;
    const streamingMessageId = `stream-${requestSequence}`;
    abortControllerRef.current = controller;

    try {
      const { internsRagService } = await import('../../services/internsRagService');
      const history = messagesRef.current.map(m => ({ role: m.sender, content: m.text }));
      let response;
      try {
        response = await internsRagService.queryAsync(query, history, {
          signal: controller.signal,
          documentIds,
          onToken: token => setMessages(prev => {
            const current = prev.find(message => message.id === streamingMessageId);
            if (current) return prev.map(message => message.id === streamingMessageId ? { ...message, text: message.text + token } : message);
            return [...prev, { id: streamingMessageId, sender: 'assistant', text: token, timestamp: 'Streaming…' }];
          }),
          onStreamReset: () => setMessages(prev => prev.filter(message => message.id !== streamingMessageId))
        });
      } catch (err) {
        if (controller.signal.aborted) throw err;
        response = internsRagService.query(query, history);
      }
      if (requestSequence !== requestSequenceRef.current) return;
      const assistantMsg: ChatMessage = {
        id: `msg-${Date.now() + 1}`,
        sender: 'assistant',
        text: response.answer,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        responseMeta: response
      };
      setMessages(prev => [...prev.filter(message => message.id !== streamingMessageId), assistantMsg]);
      return response.answer;
    } catch {
      if (requestSequence !== requestSequenceRef.current) return;
      setMessages(prev => [
        ...prev.filter(message => message.id !== streamingMessageId),
        {
          id: `msg-${Date.now() + 1}`,
          sender: 'assistant',
          text: controller.signal.aborted ? 'Generation stopped.' : 'An error occurred while querying the intern knowledge base. Please try again.',
          failedPrompt: query,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        }
      ]);
    } finally {
      if (requestSequence === requestSequenceRef.current) {
        abortControllerRef.current = null;
        loadingRef.current = false;
        setLoading(false);
      }
    }
  };

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (voice.isSpeaking) voice.stopSpeaking();
    const query = attachment ? (input.trim() || `Summarize the uploaded document ${attachment.name}.`) : input;
    setAttachmentError('');
    await submitQuery(query, attachment ? [attachment.id] : []);
  };

  const handleAttachment = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) { setAttachmentError('Documents must be 8 MB or smaller.'); return; }
    try {
      const uploaded = await documentLibrary.upload(file);
      setAttachment(uploaded);
      setAttachmentError('');
    } catch (error) {
      setAttachmentError(error instanceof Error ? error.message : 'The document could not be uploaded or processed.');
    }
  };

  const removeAttachment = async () => {
    if (!attachment) return;
    try { await documentLibrary.remove(attachment.id); setAttachment(null); }
    catch { setAttachmentError('The private document could not be deleted from storage.'); }
  };

  const samplePrompts = [
    'How do I submit proof for my assigned tasks?',
    'What is the policy for requesting sick or exam leave?',
    'How are weekly mentor ratings calculated?',
    'When will my completion certificate be released?'
  ];

  return (
    <div
      className={`assistant-route-workspace ${isFullscreen ? 'assistant-route-workspace-expanded' : isExpanded ? 'assistant-route-workspace-floating' : 'space-y-6'}`}
      role={isExpanded ? 'dialog' : undefined}
      aria-label={isExpanded ? 'Interns OS AI assistant workspace' : undefined}
      aria-modal={isFullscreen}
      onKeyDown={event => {
        if (!isExpanded || event.key !== 'Tab') return;
        const focusable = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])')).filter(element => element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden' && getComputedStyle(element).display !== 'none');
        if (focusable.length === 0) return;
        if (event.shiftKey && document.activeElement === focusable[0]) { event.preventDefault(); focusable[focusable.length - 1].focus(); }
        else if (!event.shiftKey && document.activeElement === focusable[focusable.length - 1]) { event.preventDefault(); focusable[0].focus(); }
      }}
    >
      {isExpanded && <AssistantWorkspaceSidebar
        scope="interns_os"
        activeId={history.activeId}
        conversations={history.conversations}
        onNew={handleClearChat}
        onSelect={history.select}
        onRename={history.rename}
        onDelete={history.remove}
        onCloseMobile={() => setIsSidebarOpen(false)}
        onReturn={() => { setIsExpanded(false); setIsFullscreen(false); setIsSidebarOpen(false); window.requestAnimationFrame(() => expandedButtonRef.current?.focus()); }}
        returnLabel="Return to Interns OS"
        mobileOpen={isSidebarOpen}
        groundedSources={messages[messages.length - 1]?.responseMeta?.citations.length ?? 0}
        latestProvider={messages[messages.length - 1]?.responseMeta?.provider?.name}
        busy={loading}
      />}
      <div className="assistant-route-header flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 pb-4 border-b border-slate-800">
        <div>
          <div className="assistant-route-brand-lockup">
            <BrandLogo className="assistant-route-brand-logo" priority />
            <span className="assistant-brand-wordmark">UpToSkills</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <h1 className="text-2xl font-bold text-white">Interns OS AI Assistant</h1>
            <Badge variant="primary" className="text-xs">Grounded RAG</Badge>
            <span className="inline-flex items-center gap-1 text-[11px] text-slate-300 bg-slate-800 px-2 py-0.5 rounded border border-slate-700">
              <Cpu className="w-3 h-3 text-orange-400" aria-hidden="true" />
              {providerStatus.providerName} · {providerStatus.model}
            </span>
          </div>
          <p className="text-xs text-slate-400">
            Automated internal guidance for onboarding, task workflows, attendance tracking, and platform policies.
          </p>
          {(voice.voiceState !== 'idle' || loading) && (
            <p className="assistant-voice-state mt-2" role="status">
              {voice.voiceStateLabel || (loading ? 'Processing…' : '')}
            </p>
          )}
          {voice.voiceError && <p className="assistant-attachment-error mt-2" role="status">{voice.voiceError}</p>}
          {!voice.voiceError && voice.speechAvailabilityMessage && <p className="assistant-availability-note mt-2" role="status">{voice.speechAvailabilityMessage}</p>}
        </div>
        <div className="flex items-center gap-2">
          {isExpanded && <button type="button" onClick={() => setIsSidebarOpen(value => !value)} aria-label="Toggle conversation navigation" className="assistant-workspace-menu"><Menu size={18} /></button>}
          <button type="button" onClick={() => {
            if (!isExpanded) {
              setIsExpanded(true);
              setIsFullscreen(false);
            } else if (!isFullscreen) {
              setIsFullscreen(true);
            } else {
              setIsFullscreen(false);
              setIsExpanded(false);
            }
          }} className="assistant-route-expand-button text-xs py-1.5 px-3 flex items-center gap-1.5" aria-label={isFullscreen ? 'Return to compact assistant' : isExpanded ? 'Enter full-screen assistant' : 'Expand assistant workspace'} ref={expandedButtonRef}>
            {isExpanded ? <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" /> : <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />}
            {isFullscreen ? 'Return to workspace' : isExpanded ? 'Full screen' : 'Expand workspace'}
          </button>
          <Button type="button" variant="secondary" onClick={handleClearChat} className="text-xs py-1.5 px-3 flex items-center gap-1.5">
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            Clear Chat
          </Button>
          {voice.isSpeaking && <button type="button" onClick={voice.isPaused ? voice.resumePlayback : voice.pausePlayback} aria-label={voice.isPaused ? 'Resume audio playback' : 'Pause audio playback'} className="p-2 rounded-lg text-slate-300 hover:bg-slate-800">{voice.isPaused ? <Play size={17} /> : <Pause size={17} />}</button>}
          {voice.isSpeaking && <button type="button" onClick={voice.stopSpeaking} aria-label="Stop audio playback" className="p-2 rounded-lg text-slate-300 hover:bg-slate-800"><VolumeX size={17} /></button>}
        </div>
      </div>

      <Card className="assistant-route-card h-[min(650px,calc(100dvh-14rem))] bg-slate-900 border border-slate-800 rounded-2xl flex flex-col overflow-hidden p-0 md:p-0">
        <div ref={conversationRef} role="log" aria-live="polite" aria-label="Assistant messages" className="assistant-brand-canvas flex-1 p-4 sm:p-6 overflow-y-auto space-y-4">
          {messages.map(msg => (
            <div
              key={msg.id}
              className={`flex items-start gap-3 ${msg.sender === 'user' ? 'flex-row-reverse' : ''}`}
            >
              <div
                className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 text-xs font-bold ${
                  msg.sender === 'user'
                    ? 'bg-blue-600 text-white'
                    : 'bg-purple-600 text-white'
                }`}
              >
                {msg.sender === 'user' ? <User className="w-4 h-4" aria-hidden="true" /> : <Bot className="w-4 h-4" aria-hidden="true" />}
              </div>

              <div
                className={`max-w-[85%] rounded-2xl p-4 text-xs leading-relaxed ${
                  msg.sender === 'user'
                    ? 'bg-blue-600 text-white rounded-tr-none'
                : msg.responseMeta?.blocked
                    ? 'bg-red-950/40 border border-red-500/30 text-red-200 rounded-tl-none'
                    : 'bg-slate-800 text-slate-200 border border-slate-700/60 rounded-tl-none'
                }`}
              >
                {msg.responseMeta?.blocked && (
                  <div className="flex items-center gap-1.5 text-red-400 font-bold mb-2">
                    <ShieldAlert className="w-4 h-4" aria-hidden="true" />
                    Internal Privacy Boundary
                  </div>
                )}

                <SafeMarkdownRenderer content={msg.text} />
                {msg.voiceMessage && <AssistantVoiceMessagePlayer message={msg.voiceMessage} />}

                {msg.responseMeta?.citations && msg.responseMeta.citations.length > 0 && (
                  <div className="mt-3 pt-3 border-t border-slate-700/80 space-y-1.5">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                      Internal Policy Citations:
                    </span>
                    {msg.responseMeta.citations.map((c, i) => {
                      const safeHref = sanitizeHttpUrl(c.sourceUrl);
                      return (
                        <div key={i} className="text-[11px] text-blue-300 bg-slate-900/60 p-2 rounded border border-slate-700 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold">{c.title}</span>
                            {safeHref && (
                              <a
                                href={safeHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[10px] text-orange-300 hover:underline shrink-0"
                              >
                                <span>Source</span>
                                <ExternalLink className="w-2.5 h-2.5" aria-hidden="true" />
                              </a>
                            )}
                          </div>
                          <div className="text-slate-300"><em>{c.excerpt}</em></div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="mt-2 pt-1.5 border-t border-slate-700/50 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400">
                  <span>
                    {msg.timestamp}
                    {msg.responseMeta?.model ? ` · ${msg.responseMeta.provider?.name || 'Local'} (${msg.responseMeta.model})` : ''}{msg.responseMeta?.fallbackUsed ? ' · fallback provider used' : ''}
                    {msg.responseMeta?.usage?.totalTokens ? ` · ${msg.responseMeta.usage.totalTokens} tokens` : ''}
                  </span>
                  {msg.sender === 'assistant' && msg.id !== 'interns-page-welcome' && (
                    <div className="flex items-center gap-2">
                      {(() => {
                        const isThisLoading = voice.isLoadingSpeech && voice.speakingMessageId === msg.id;
                        const isThisSpeaking = voice.isSpeaking && voice.speakingMessageId === msg.id;
                        return (
                          <button
                            type="button"
                            onClick={() => (isThisSpeaking || isThisLoading) ? voice.stopSpeaking() : void voice.speak(msg.text, msg.id)}
                            aria-label={isThisLoading ? 'Cancel speech generation' : isThisSpeaking ? 'Stop speaking' : 'Play assistant response audio'}
                            title={isThisLoading ? 'Cancel speech generation' : isThisSpeaking ? 'Stop speaking' : 'Play response aloud'}
                            className="inline-flex items-center justify-center rounded p-1 text-slate-300 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400"
                          >
                            {isThisLoading ? <LoaderCircle size={14} className="animate-spin" aria-hidden="true" /> : isThisSpeaking ? <VolumeX size={14} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
                          </button>
                        );
                      })()}
                      {msg.failedPrompt && (
                        <button
                          type="button"
                          onClick={() => void submitQuery(msg.failedPrompt!)}
                          className="inline-flex items-center gap-1 text-orange-300 hover:text-orange-200"
                        >
                          <RefreshCw className="w-3 h-3" aria-hidden="true" />
                          <span>Retry</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleCopy(msg.id, msg.text)}
                        aria-label="Copy assistant response"
                        className="inline-flex items-center gap-1 text-slate-300 hover:text-white"
                      >
                        {copiedId === msg.id ? <Check className="w-3 h-3 text-emerald-400" aria-hidden="true" /> : <Copy className="w-3 h-3" aria-hidden="true" />}
                        <span>{copiedId === msg.id ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          ))}

          {loading && (
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-full bg-purple-600 text-white flex items-center justify-center text-xs">
                <Bot className="w-4 h-4" aria-hidden="true" />
              </div>
              <div className="bg-slate-800 border border-slate-700 p-3 rounded-2xl rounded-tl-none text-xs text-slate-300 flex items-center gap-2">
                <Sparkles className="w-4 h-4 animate-spin text-purple-400" aria-hidden="true" />
                Retrieving verified intern policy knowledge...
              </div>
            </div>
          )}
          <div ref={endRef} />
        </div>

        <div className={`assistant-route-prompts p-3 bg-slate-950/80 border-t border-slate-800 flex gap-2 overflow-x-auto ${isExpanded ? 'hidden sm:flex' : ''}`}>
          {samplePrompts.map((p, i) => (
            <button
              type="button"
              key={i}
              onClick={() => setInput(p)}
              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200 whitespace-nowrap border border-slate-700 transition-colors"
            >
              {p}
            </button>
          ))}
        </div>

        <form onSubmit={handleSend} className="assistant-route-composer p-3 sm:p-4 bg-slate-950 border-t border-slate-800 flex flex-col gap-2 sm:gap-3">
          {db.getActiveSession()?.role === 'admin' && pendingApprovals.length > 0 && <section className="rounded-xl border border-amber-400/50 bg-amber-950/40 p-3 text-xs text-amber-50" aria-label="Pending agent approvals">
            <h2 className="font-semibold">Protected actions awaiting your approval</h2>
            <div className="mt-2 space-y-3">{pendingApprovals.map(approval => <article key={approval.id} className="rounded-lg border border-amber-300/30 p-3">
              <p><strong>Requested by:</strong> {approval.requester_name} ({approval.requester_email})</p>
              <p className="mt-1"><strong>Objective:</strong> {approval.objective}</p>
              <p className="mt-1"><strong>Action:</strong> {approval.tool_name}</p>
              <pre className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap break-all rounded bg-black/30 p-2">{JSON.stringify(approval.arguments, null, 2)}</pre>
              <p className="mt-1">{approval.consequences}</p>
              <p className="mt-1 text-amber-200">Expires {new Date(approval.expires_at).toLocaleString()}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button variant="primary" type="button" disabled={approvalActionId === approval.id} onClick={() => void handleApprovalDecision(approval.id, 'approve')} className="text-xs">Approve exact action</Button>
                <Button variant="secondary" type="button" disabled={approvalActionId === approval.id} onClick={() => void handleApprovalDecision(approval.id, 'reject')} className="text-xs">Reject</Button>
              </div>
            </article>)}</div>
          </section>}
          {approvalError && <p className="assistant-attachment-error" role="status">{approvalError}</p>}
          {(agentError || agentRun) && <div className="rounded-xl border border-slate-700 bg-slate-900/80 p-3 text-xs text-slate-200" role="status">
            {agentError && <p className="text-rose-300">{agentError}</p>}
            {agentRun && <><p className="font-semibold">Task run: {agentRun.status.replace('_', ' ')}</p><p className="mt-1 text-slate-300">{agentRun.plan.summary}</p><ul className="mt-2 space-y-1">{agentRun.journal.map(item => <li key={item.stepId}>{item.tool}: {item.status}{typeof item.recordCount === 'number' ? ` (${item.recordCount} records read)` : ''}{item.error ? ` — ${item.error}` : ''}</li>)}</ul>{agentRun.approval && <div className="mt-2 rounded border border-amber-400/50 bg-amber-950/30 p-2 text-amber-100"><p>Waiting for an administrator to review {agentRun.approval.tool}.</p><pre className="mt-1 whitespace-pre-wrap break-all">{JSON.stringify(agentRun.approval.arguments, null, 2)}</pre><p className="mt-1">{agentRun.approval.consequences}</p></div>}{agentRun.status === 'completed' && <p className="mt-2 text-emerald-300">Task completed from the execution journal.</p>}</>}
          </div>}
          {attachment && <div className="assistant-attachment-chip"><FileText size={15} /><span>{attachment.name} · processed on server ({attachment.extractedCharacters.toLocaleString()} characters)</span><button type="button" onClick={() => void removeAttachment()} aria-label="Remove attachment">×</button></div>}
          {attachmentError && <p className="assistant-attachment-error" role="status">{attachmentError}</p>}
          {documentLibrary.documents.filter(document => document.status === 'failed').map(document => <p key={document.id} className="assistant-attachment-error" role="status">{document.name}: server processing failed ({document.errorCode || 'unknown error'}).</p>)}
          {documentLibrary.isUploading && <p className="assistant-transcript-status" role="status">Uploading and processing document securely…</p>}
          <AssistantTranscriptReview
            draft={voice.transcriptDraft}
            interimTranscript={voice.interimTranscript}
            voiceState={voice.voiceState}
            isListening={voice.isListening && !voice.isLiveMode}
            isProcessing={voice.isProcessingAudio && !voice.isLiveMode}
            onDraftChange={voice.setTranscriptDraft}
            onConfirm={() => void voice.confirmTranscript()}
            onDiscard={voice.discardTranscript}
            onCancelRecording={voice.cancelRecording}
          />
          <AssistantRealtimeVoiceControl
            available={voice.canLiveVoice}
            message={voice.speechAvailabilityMessage}
            isLiveMode={voice.isLiveMode}
            voiceState={voice.voiceState}
            voiceStateLabel={voice.voiceStateLabel}
            interimTranscript={voice.interimTranscript}
            isMuted={voice.isMuted}
            isSpeaking={voice.isSpeaking}
            isPaused={voice.isPaused}
            onStart={() => void voice.startLive(async transcript => (await submitQuery(transcript, attachmentRef.current ? [attachmentRef.current.id] : [])))}
            onEnd={voice.stop}
            onToggleMute={voice.toggleMute}
            onInterrupt={voice.interrupt}
            onPausePlayback={voice.pausePlayback}
            onResumeConversation={voice.resumeConversation}
            onStopSpeaking={voice.stopSpeaking}
          />
          <div className="assistant-composer-row flex items-center gap-2 sm:gap-3 min-w-0">
          <input ref={fileInputRef} type="file" accept=".pdf,.doc,.docx,.txt,.md,.csv,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg,.webp,.tif,.tiff" className="sr-only" onChange={event => void handleAttachment(event)} aria-label="Attach a supported document" />
          <label htmlFor="interns-page-ai-input" className="sr-only">Ask Interns OS Assistant</label>
          <input
            id="interns-page-ai-input"
            type="text"
            maxLength={4000}
            disabled={loading}
            placeholder={voice.isListening ? 'Listening…' : 'Ask about tasks, attendance, ratings, certificates...'}
            value={input}
            onChange={e => setInput(e.target.value)}
            className="assistant-composer-input flex-1 min-w-0 bg-slate-900 border border-slate-700 rounded-xl px-4 py-2.5 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-blue-500 disabled:opacity-50"
          />
          <div className="assistant-composer-control-group flex items-center justify-center gap-1 shrink-0">
            <button type="button" disabled={documentLibrary.isUploading} onClick={() => fileInputRef.current?.click()} aria-label="Attach document" title="Attach a supported document" className="shrink-0 p-2 rounded-xl text-slate-300 hover:bg-slate-800 disabled:opacity-50"><Paperclip size={17} /></button>
            {documentLibrary.documents.some(document => document.status === 'ready') && <select aria-label="Choose an uploaded document" value={attachment?.id || ''} onChange={event => { setAttachment(documentLibrary.documents.find(document => document.id === event.target.value && document.status === 'ready') || null); setAttachmentError(''); }} className="max-w-[130px] min-w-0 rounded-lg border border-slate-700 bg-slate-900 px-2 py-2 text-[10px] text-white"><option value="">My documents</option>{documentLibrary.documents.filter(document => document.status === 'ready').map(document => <option key={document.id} value={document.id}>{document.name}</option>)}</select>}
            <AssistantVoiceMessageComposer
              scope="interns_os"
              disabled={loading || voice.isListening || voice.isProcessingAudio || voice.isLiveMode}
              canSend={voice.canRecordVoiceMessage}
              serverSttAvailable={voice.serverSttAvailable}
              unavailableMessage={voice.speechAvailabilityMessage}
              onRecordingChange={setIsVoiceMessageRecording}
              onSend={(transcript, metadata) => submitQuery(transcript, attachmentRef.current ? [attachmentRef.current.id] : [], metadata)}
            />
            <button
              type="button"
              disabled={isVoiceMessageRecording || voice.isLiveMode || !voice.canRecordAudio || (!voice.isListening && voice.isProcessingAudio)}
              onClick={() => voice.isListening ? voice.stopRecording() : void voice.start(async transcript => await submitQuery(transcript, attachmentRef.current ? [attachmentRef.current.id] : []))}
              aria-label={voice.isListening ? 'Stop dictation and review chat message' : 'Dictate one chat message'}
              title={voice.canRecordAudio ? 'Dictate one chat message and review it before sending' : voice.speechAvailabilityMessage}
              className={`shrink-0 p-2 rounded-xl text-slate-300 hover:bg-slate-800 disabled:opacity-40 ${voice.isListening && !voice.isLiveMode ? 'text-red-400 animate-pulse' : ''}`}
            >
              <Mic size={17} aria-hidden="true" />
            </button>
          </div>
          <div className="assistant-composer-submit-actions">
          {loading ? (
            <Button variant="primary-orange" type="button" onClick={handleStop} aria-label="Stop generation" className="text-xs px-4">
              <Square className="w-4 h-4" />
            </Button>
          ) : (
            <>
              <Button variant="primary" type="submit" disabled={(!input.trim() && !attachment) || agentBusy} aria-label="Send message" className="text-xs px-4">
                <Send className="w-4 h-4" />
              </Button>
              <Button variant="secondary" type="button" disabled={!input.trim() || agentBusy} onClick={() => void handleRunAgent()} aria-label="Run a read-only Interns OS task" title="Plan and run a registered read-only task" className="text-xs px-3">
                {agentBusy ? <Cpu className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}<span className="hidden sm:inline">{agentBusy ? 'Running' : 'Run task'}</span>
              </Button>
            </>
          )}
          </div>
          </div>
        </form>
      </Card>
    </div>
  );
};
