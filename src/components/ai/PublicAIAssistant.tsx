import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Bot,
  X,
  Send,
  BookOpen,
  AlertCircle,
  ShieldCheck,
  RotateCcw,
  ExternalLink,
  Cpu,
  Copy,
  Check,
  Square,
  RefreshCw,
  GripVertical,
  LocateFixed,
  Move,
  Maximize2,
  Minimize2,
  Menu,
  AudioLines,
  Headphones,
  Paperclip,
  Volume2,
  VolumeX,
  FileText,
  LoaderCircle,
  Pause,
  Play
} from 'lucide-react';
import { aiProvider } from '../../services/aiProvider';
import { useDraggableAssistant } from '../../hooks/useDraggableAssistant';
import { isAssistantProgressiveRevealEnabled } from '../../services/assistantReveal';
import type { ConversationMessage } from '../../types';
import { BrandLogo } from '../common/BrandLogo';
import { SafeMarkdownRenderer } from './SafeMarkdownRenderer';
import { AssistantPositionControls } from './AssistantPositionControls';
import { sanitizeHttpUrl } from '../../services/runtimeConfig';
import { useAssistantConversations, type AssistantMessageRecord, type VoiceMessageMetadata } from '../../services/assistantConversations';
import { AssistantWorkspaceSidebar } from './AssistantWorkspaceSidebar';
import { useAssistantVoice } from '../../hooks/useAssistantVoice';
import { AssistantTranscriptReview } from './AssistantTranscriptReview';
import type { AssistantDocumentRef } from '../../services/assistantDocuments';
import { useAssistantDocuments } from '../../hooks/useAssistantDocuments';
import { AssistantRealtimeVoiceControl, AssistantVoiceMessageComposer, AssistantVoiceMessagePlayer } from './AssistantVoiceMessage';
import { AssistantHomepageBackdrop } from './AssistantHomepageBackdrop';
import { copyTextToClipboard } from '../../utils/clipboard';

type Message = AssistantMessageRecord;

const PUBLIC_WELCOME: Message[] = [{
  id: 'welcome',
  sender: 'assistant',
  text: "Hello! I am your UpToSkills AI Assistant.\n\nI can help you with:\n- **Technical concepts:** Python, AI/ML, Cloud, Web Development\n- **Career preparation:** Interview tips, ATS resume guidance, professional emails\n- **UpToSkills programs:** Virtual internships, Skill Leagues, and AI career tools\n\nHow can I help you today?",
  timestamp: 'Just now'
}];

export const PublicAIAssistant: React.FC<{ initiallyOpen?: boolean }> = ({ initiallyOpen = false }) => {
  const [isOpen, setIsOpen] = useState(initiallyOpen);
  const [isExpanded, setIsExpanded] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [showPositionControls, setShowPositionControls] = useState(false);
  const [input, setInput] = useState('');
  const [attachment, setAttachment] = useState<AssistantDocumentRef | null>(null);
  const [attachmentError, setAttachmentError] = useState('');
  const documentLibrary = useAssistantDocuments('public', isOpen);
  const history = useAssistantConversations('public', PUBLIC_WELCOME);
  const { messages, setMessages } = history;
  const [isTyping, setIsTyping] = useState(false);
  const [isVoiceMessageRecording, setIsVoiceMessageRecording] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [providerStatus, setProviderStatus] = useState(() => aiProvider.getStatus());
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const conversationRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const requestSequenceRef = useRef(0);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const expandedButtonRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const voice = useAssistantVoice('public', {
    onInterruptAI: () => {
      requestSequenceRef.current += 1;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      cancelReveal();
      isTypingRef.current = false;
      setIsTyping(false);
    }
  });
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const isTypingRef = useRef(isTyping);
  isTypingRef.current = isTyping;
  const attachmentRef = useRef(attachment);
  attachmentRef.current = attachment;
  const drag = useDraggableAssistant({ scope: 'public' });
  const [viewport, setViewport] = useState({ width: typeof window !== 'undefined' ? window.innerWidth : 1280, height: typeof window !== 'undefined' ? window.innerHeight : 800 });
  const shouldAutoScrollRef = useRef(true);
  const revealTimers = useRef<Map<string, number>>(new Map());
  const progressiveRevealEnabled = isAssistantProgressiveRevealEnabled();

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    void aiProvider.refreshStatus()
      .then(status => { if (active) setProviderStatus(status); })
      .catch(() => { /* Provider status is optional; local engine remains available. */ });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (isExpanded) {
          setIsExpanded(false);
          setIsSidebarOpen(false);
          return;
        }
        voice.stop();
        setIsOpen(false);
        setIsExpanded(false);
        launcherRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      active = false;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isExpanded, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const conversation = conversationRef.current;
    if (conversation) {
      conversation.scrollTop = 0;
    }
  }, [isOpen]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => setViewport({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const conversation = conversationRef.current;
    if (!conversation) return;
    const handleScroll = () => {
      const nearBottom = conversation.scrollHeight - conversation.scrollTop - conversation.clientHeight < 100;
      shouldAutoScrollRef.current = nearBottom;
    };
    conversation.addEventListener('scroll', handleScroll, { passive: true });
    return () => conversation.removeEventListener('scroll', handleScroll);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    if (!shouldAutoScrollRef.current) return;
    const conversation = conversationRef.current;
    if (conversation) {
      conversation.scrollTo({ top: conversation.scrollHeight, behavior: 'smooth' });
    }
  }, [messages, isTyping, isOpen]);

  const handleReset = () => {
    requestSequenceRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    cancelReveal();
    voice.stop();
    setIsTyping(false);
    setAttachmentError('');
    history.startNew();
    setInput('');
  };

  const handleStop = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    cancelReveal();
    voice.stop();
    setMessages(prev => prev.map(message =>
      message.isRevealing
        ? { ...message, revealedText: message.fullText ?? message.text, isRevealing: false }
        : message
    ));
    setIsTyping(false);
  };

  const handleCopyMessage = (id: string, text: string) => {
    void copyTextToClipboard(text).then(copied => {
      if (!copied) return;
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    });
  };

  const cancelReveal = useCallback((messageId?: string) => {
    if (messageId) {
      const timer = revealTimers.current.get(messageId);
      if (timer) window.clearTimeout(timer);
      revealTimers.current.delete(messageId);
    } else {
      revealTimers.current.forEach(timer => window.clearTimeout(timer));
      revealTimers.current.clear();
    }
  }, []);

  const revealMessage = useCallback((messageId: string, fullText: string) => {
    if (!progressiveRevealEnabled) {
      setMessages(prev => prev.map(message =>
        message.id === messageId
          ? { ...message, revealedText: fullText, isRevealing: false }
          : message
      ));
      return;
    }

    const chunkSize = fullText.length > 1200 ? 14 : 7;
    const delay = 18;
    let index = 0;

    const step = () => {
      index = Math.min(fullText.length, index + chunkSize);
      const done = index >= fullText.length;
      setMessages(prev => prev.map(message =>
        message.id === messageId
          ? { ...message, revealedText: fullText.slice(0, index), isRevealing: !done }
          : message
      ));

      if (!done) {
        const timer = window.setTimeout(step, delay);
        revealTimers.current.set(messageId, timer);
      } else {
        revealTimers.current.delete(messageId);
      }
    };

    step();
  }, [progressiveRevealEnabled]);

  const submitQuery = async (queryText: string, documentIds: string[] = [], voiceMessage?: VoiceMessageMetadata): Promise<string | void> => {
    const query = queryText.trim();
    if (!query || isTypingRef.current) return;

    const userMsg: Message = {
      id: String(Date.now()),
      sender: 'user',
      text: query,
      voiceMessage,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    const currentHistory: ConversationMessage[] = messagesRef.current.map(m => ({
      role: m.sender,
      content: m.text
    }));

    setMessages(prev => [...prev, userMsg]);
    setInput('');
    shouldAutoScrollRef.current = true;
    isTypingRef.current = true;
    setIsTyping(true);

    const controller = new AbortController();
    const requestSequence = ++requestSequenceRef.current;
    const streamingMessageId = `stream-${requestSequence}`;
    abortControllerRef.current = controller;

    try {
      const { publicRagService } = await import('../../services/publicRagService');
      const ragResult = await publicRagService.queryAsync(query, currentHistory, {
        signal: controller.signal,
        documentIds,
        onToken: token => setMessages(prev => {
          const current = prev.find(message => message.id === streamingMessageId);
          if (current) return prev.map(message => message.id === streamingMessageId ? { ...message, text: message.text + token, revealedText: message.text + token } : message);
          return [...prev, { id: streamingMessageId, sender: 'assistant', text: token, revealedText: token, timestamp: 'Streaming…' }];
        }),
        onStreamReset: () => setMessages(prev => prev.filter(message => message.id !== streamingMessageId))
      });
      if (requestSequence !== requestSequenceRef.current) return;
      const assistantId = String(Date.now() + 1);
      const assistantMsg: Message = {
        id: assistantId,
        sender: 'assistant',
        text: ragResult.answer,
        fullText: ragResult.answer,
        revealedText: progressiveRevealEnabled ? '' : ragResult.answer,
        isRevealing: progressiveRevealEnabled,
        responseMeta: ragResult,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      };
      setMessages(prev => [...prev.filter(message => message.id !== streamingMessageId), assistantMsg]);
      if (progressiveRevealEnabled) {
        revealMessage(assistantId, ragResult.answer);
      }
      return ragResult.answer;
    } catch (err) {
      if (requestSequence !== requestSequenceRef.current) return;
      if (controller.signal.aborted) {
        setMessages(prev => [...prev.filter(message => message.id !== streamingMessageId), {
          id: String(Date.now() + 1),
          sender: 'assistant',
          text: 'Generation stopped.',
          failedPrompt: query,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        }]);
      } else {
        try {
          const { publicRagService } = await import('../../services/publicRagService');
          const fallbackResult = publicRagService.query(query, currentHistory);
          setMessages(prev => [...prev.filter(message => message.id !== streamingMessageId), {
            id: String(Date.now() + 1),
            sender: 'assistant',
            text: fallbackResult.answer,
            responseMeta: fallbackResult,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          }]);
          return fallbackResult.answer;
        } catch {
          setMessages(prev => [...prev.filter(message => message.id !== streamingMessageId), {
            id: String(Date.now() + 1),
            sender: 'assistant',
            text: err instanceof Error ? err.message : 'The UpToSkills knowledge service could not be loaded. Please try again.',
            failedPrompt: query,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          }]);
        }
      }
    } finally {
      if (requestSequence === requestSequenceRef.current) {
        abortControllerRef.current = null;
        isTypingRef.current = false;
        setIsTyping(false);
      }
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (voice.isSpeaking) voice.stopSpeaking();
    const query = attachment ? (input.trim() || `Summarize the uploaded document ${attachment.name}.`) : input;
    await submitQuery(query, attachment ? [attachment.id] : []);
    setAttachmentError('');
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

  const panelWidth = Math.min(430, viewport.width - (viewport.width < 640 ? 48 : 16));
  const panelHeight = Math.min(560, viewport.height - 80);
  const panelMargin = 8;
  let baseLeft = 0;
  let baseTop = 0;
  if (drag.position) {
    baseLeft = drag.position.left;
    baseTop = drag.position.top;
  } else {
    baseLeft = viewport.width - 187 - 16;
    baseTop = viewport.height - 46 - 16;
  }
  let globalLeft = Math.min(Math.max(panelMargin, baseLeft), viewport.width - panelWidth - panelMargin);
  let globalTop = Math.min(Math.max(panelMargin, baseTop), viewport.height - panelHeight - panelMargin);
  const panelOffsetX = globalLeft - baseLeft;
  const panelOffsetY = globalTop - baseTop;

  return (
    <div ref={drag.containerRef} onKeyDown={event => {
      if (!isExpanded || event.key !== 'Tab') return;
      const focusable = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])')).filter(element => element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden' && getComputedStyle(element).display !== 'none');
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }} style={isExpanded ? { inset: 0, left: 0, top: 0, width: '100vw', height: '100dvh', transform: 'none' } : drag.style} className={`fixed ${isExpanded ? 'z-[100]' : 'z-50'}`}>
      {!isOpen && (
        <button
          ref={launcherRef}
          type="button"
          onPointerDown={drag.startDrag}
          onClick={() => {
            if (drag.consumeDrag()) return;
            setIsOpen(true);
          }}
          aria-expanded={false}
          title="Drag to reposition; click to open"
          className="relative flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-r from-blue-600 via-indigo-600 to-purple-600 text-white font-bold shadow-2xl shadow-blue-900/40 hover:scale-105 active:scale-95 transition-all duration-200 border border-white/20 touch-none select-none"
          style={{ userSelect: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none', touchAction: 'none' }}
          aria-label="Open UpToSkills AI Assistant (drag to reposition)"
        >
          <GripVertical className="absolute left-1.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/75" aria-hidden="true" />
          <Bot className="w-5 h-5 text-white" aria-hidden="true" />
          <span className="sr-only">AI Assistant</span>
          <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-emerald-400"></span>
        </button>
      )}

      {isOpen && (
        <div
          role="dialog"
          aria-label="UpToSkills AI Assistant"
          aria-modal={isExpanded}
          className={`assistant-panel ${isExpanded ? 'assistant-panel-expanded assistant-panel-with-homepage-bg rounded-none' : 'w-[calc(100vw-3rem)] sm:w-[430px] max-w-[min(430px,calc(100vw-3rem))] h-[min(560px,calc(100dvh-5rem))]'} rounded-2xl border border-gray-700 shadow-2xl flex flex-col overflow-hidden`}
          style={isExpanded ? undefined : { transform: `translate(${panelOffsetX}px, ${panelOffsetY}px)` }}
        >
          {isExpanded && <AssistantHomepageBackdrop />}
          {isExpanded && <AssistantWorkspaceSidebar
            scope="public"
            activeId={history.activeId}
            conversations={history.conversations}
            onNew={handleReset}
            onSelect={history.select}
            onRename={history.rename}
            onDelete={history.remove}
            onCloseMobile={() => setIsSidebarOpen(false)}
            onReturn={() => { setIsExpanded(false); setIsSidebarOpen(false); window.requestAnimationFrame(() => expandedButtonRef.current?.focus()); }}
            mobileOpen={isSidebarOpen}
            groundedSources={messages[messages.length - 1]?.responseMeta?.citations.length ?? 0}
            latestProvider={messages[messages.length - 1]?.responseMeta?.provider?.name}
            busy={isTyping}
          />}
          <div className="assistant-workspace-toolbar p-3.5 sm:p-4 border-b border-gray-700 flex items-center justify-between gap-2">
            <div className="assistant-toolbar-brand-row flex items-center gap-2.5 min-w-0">
              {isExpanded && <button type="button" onClick={() => setIsSidebarOpen(value => !value)} aria-label="Toggle conversation navigation" className="assistant-workspace-menu"><Menu size={19} /></button>}
              {!isExpanded && (
                <button
                  type="button"
                  onPointerDown={drag.startDrag}
                  onKeyDown={drag.handleKeyDown}
                  aria-label="Move AI assistant"
                  title="Drag to move; arrow keys to reposition; Home resets"
                  className={`p-1.5 rounded-lg text-gray-300 hover:text-white hover:bg-gray-800 transition-colors touch-none select-none ${drag.isDragging ? 'cursor-grabbing' : 'cursor-grab'}`}
                >
                  <GripVertical className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
              <BrandLogo className={`assistant-logo ${isExpanded ? 'assistant-expanded-toolbar-logo' : 'assistant-primary-logo w-[96px] sm:w-[120px]'} shrink-0 rounded`} />
              <div className="assistant-header-brand-copy min-w-0">
                <div className="assistant-brand-wordmark flex items-center gap-1.5">
                  <span>UpToSkills</span>
                  <span title="Grounded Verification Enabled" className="shrink-0"><ShieldCheck className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" /></span>
                </div>
                <div className="assistant-provider-status text-[10px] sm:text-[11px] text-gray-300 flex items-center gap-1 truncate">
                  <Cpu className="w-3 h-3 text-blue-400 shrink-0" aria-hidden="true" />
                  <span className="truncate">AI Assistant · {providerStatus.providerName} · {providerStatus.model}</span>
                </div>
              </div>
            </div>

            {(voice.voiceState !== 'idle' || isTyping) && (
              <span className="assistant-voice-state" role="status">
                {voice.voiceStateLabel || (isTyping ? 'Processing…' : '')}
              </span>
            )}
            <div className="assistant-toolbar-controls flex items-center gap-1 shrink-0">
              <button
                type="button"
                ref={expandedButtonRef}
                onClick={() => setIsExpanded(value => !value)}
                aria-expanded={isExpanded}
                aria-label={isExpanded ? 'Return to UpToSkills' : 'Expand assistant workspace'}
                title={isExpanded ? 'Return to UpToSkills' : 'Expand assistant workspace'}
                className="p-2 rounded-lg text-gray-300 hover:text-white hover:bg-gray-800 transition-colors"
              >
                {isExpanded ? <Minimize2 className="w-4 h-4" aria-hidden="true" /> : <Maximize2 className="w-4 h-4" aria-hidden="true" />}
              </button>
              {isExpanded && (voice.canLiveVoice || voice.isLiveMode) && <button
                type="button"
                disabled={!voice.canLiveVoice && !voice.isLiveMode}
                onClick={() => voice.isLiveMode ? voice.stop() : voice.startLive(async transcript => (await submitQuery(transcript, attachmentRef.current ? [attachmentRef.current.id] : [])))}
                aria-label={voice.isLiveMode ? 'End voice conversation' : 'Start voice conversation'}
                title={voice.canLiveVoice ? (voice.isLiveMode ? 'End voice conversation' : 'Start voice conversation') : voice.speechAvailabilityMessage}
                className={`p-2 rounded-lg transition-colors disabled:opacity-40 ${voice.isLiveMode ? 'bg-red-600 text-white' : 'text-gray-300 hover:text-white hover:bg-gray-800'}`}
              ><Headphones size={17} /></button>}
              {voice.isSpeaking && <>
                <button type="button" onClick={voice.isPaused ? voice.resumePlayback : voice.pausePlayback} aria-label={voice.isPaused ? 'Resume audio playback' : 'Pause audio playback'} title={voice.isPaused ? 'Resume audio playback' : 'Pause audio playback'} className="p-2 rounded-lg text-gray-300 hover:text-white hover:bg-gray-800">{voice.isPaused ? <Play size={17} /> : <Pause size={17} />}</button>
                <button type="button" onClick={voice.stopSpeaking} aria-label="Stop audio playback" title="Stop audio playback" className="p-2 rounded-lg text-gray-300 hover:text-white hover:bg-gray-800"><VolumeX size={17} /></button>
              </>}
              {!isExpanded && <button
                type="button"
                onClick={() => setShowPositionControls(value => !value)}
                aria-expanded={showPositionControls}
                aria-controls="public-assistant-position-controls"
                title="Choose assistant position"
                aria-label="Choose assistant position"
                className="p-2 rounded-lg text-gray-300 hover:text-white hover:bg-gray-800 transition-colors"
              >
                <Move className="w-4 h-4" aria-hidden="true" />
              </button>}
              {!isExpanded && <button
                type="button"
                onClick={drag.resetPosition}
                title="Reset assistant position"
                aria-label="Reset assistant position"
                className="p-2 rounded-lg text-gray-300 hover:text-white hover:bg-gray-800 transition-colors"
              >
                <LocateFixed className="w-4 h-4" />
              </button>}
              <button
                type="button"
                onClick={handleReset}
                title="Start new conversation"
                aria-label="Start new conversation"
                className="p-2 rounded-lg text-gray-300 hover:text-white hover:bg-gray-800 transition-colors"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => { voice.stop(); abortControllerRef.current?.abort(); setIsOpen(false); setIsExpanded(false); }}
                className="p-2 rounded-lg text-gray-300 hover:text-white hover:bg-gray-800 transition-colors"
                aria-label="Close AI Assistant"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {showPositionControls && !isExpanded && (
            <AssistantPositionControls
              id="public-assistant-position-controls"
              onSelect={drag.setPreset}
              onClose={() => setShowPositionControls(false)}
            />
          )}

          <div
            ref={conversationRef}
            role="log"
            aria-live="polite"
            aria-label="AI conversation messages"
            className={`assistant-brand-canvas flex-1 overflow-y-auto p-4 space-y-3.5 overscroll-contain ${isExpanded ? 'bg-transparent' : 'bg-[#111827]/80'}`}
          >
            {messages.map(msg => (
              <div
                key={msg.id}
                className={`flex flex-col ${msg.sender === 'user' ? 'items-end' : 'items-start'} ai-message-in`}
              >
                <div
                  className={`max-w-[90%] rounded-2xl px-3.5 sm:px-4 py-2.5 text-xs sm:text-sm leading-relaxed ${
                    msg.sender === 'user'
                      ? 'bg-blue-600 text-white rounded-br-none shadow-md'
                      : 'bg-[#1e293b] text-gray-200 border border-gray-700/80 rounded-bl-none shadow-md'
                  }`}
                >
                  <SafeMarkdownRenderer content={msg.revealedText ?? msg.text} />
                  {msg.voiceMessage && <AssistantVoiceMessagePlayer message={msg.voiceMessage} />}

                  {msg.sender === 'assistant' && msg.id !== 'welcome' && (
                    <div className="mt-2 pt-1.5 border-t border-gray-700/50 flex flex-wrap items-center justify-between gap-2 text-[10px] text-gray-400">
                      <div className="flex items-center gap-2">
                        {msg.responseMeta?.model && <span>{msg.responseMeta.provider?.name || 'Local'} · {msg.responseMeta.model}</span>}
                        {msg.responseMeta?.fallbackUsed && <span className="text-amber-300">Fallback provider used</span>}
                        {msg.responseMeta?.usage?.totalTokens && <span>· {msg.responseMeta.usage.totalTokens} tokens</span>}
                      </div>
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
                              className="inline-flex items-center justify-center rounded p-1 text-gray-300 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400"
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
                        {msg.isRevealing && (
                          <button
                            type="button"
                            onClick={() => {
                              cancelReveal(msg.id);
                              setMessages(prev => prev.map(message =>
                                message.id === msg.id
                                  ? { ...message, revealedText: message.fullText ?? message.text, isRevealing: false }
                                  : message
                              ));
                            }}
                            aria-label="Show full response"
                            className="inline-flex items-center gap-1 text-blue-300 hover:text-blue-200"
                          >
                            <span>Skip</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleCopyMessage(msg.id, msg.text)}
                          aria-label="Copy response text"
                          className="inline-flex items-center gap-1 text-gray-300 hover:text-white"
                        >
                          {copiedId === msg.id ? <Check className="w-3 h-3 text-emerald-400" aria-hidden="true" /> : <Copy className="w-3 h-3" aria-hidden="true" />}
                          <span>{copiedId === msg.id ? 'Copied' : 'Copy'}</span>
                        </button>
                        {!msg.failedPrompt && <button type="button" onClick={() => {
                          const priorPrompt = messages.slice(0, messages.indexOf(msg)).reverse().find(message => message.sender === 'user');
                          if (priorPrompt) void submitQuery(priorPrompt.text);
                        }} aria-label="Regenerate response" title="Regenerate response" className="inline-flex items-center gap-1 text-gray-300 hover:text-white"><RotateCcw size={13} aria-hidden="true" /><span>Regenerate</span></button>}
                      </div>
                    </div>
                  )}

                  {msg.responseMeta && msg.responseMeta.citations.length > 0 && (
                    <div className="mt-2.5 pt-2 border-t border-gray-700/80 space-y-1.5">
                      <div className="text-[10px] font-bold text-emerald-400 flex items-center gap-1 uppercase tracking-wider">
                        <BookOpen className="w-3 h-3" aria-hidden="true" />
                        <span>Sources:</span>
                      </div>
                      {msg.responseMeta.citations.map((c, i) => {
                        const safeHref = sanitizeHttpUrl(c.sourceUrl);
                        return (
                          <div key={i} className="assistant-source-card text-[11px] text-gray-300 bg-gray-900/80 p-2 rounded-lg border border-gray-800 space-y-0.5">
                            <div className="flex items-center justify-between gap-2">
                                <span className="assistant-source-title font-semibold text-gray-100 truncate">
                                {c.title}{c.section ? ` · ${c.section}` : ''}
                              </span>
                              {safeHref && (
                                <a
                                  href={safeHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-blue-400 hover:underline flex items-center gap-0.5 shrink-0"
                                >
                                  <span>Verify</span>
                                  <ExternalLink className="w-2.5 h-2.5" aria-hidden="true" />
                                </a>
                              )}
                            </div>
                            <p className="text-[10px] text-gray-400 line-clamp-2">{c.excerpt}</p>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {msg.responseMeta?.blocked && (
                    <div className="mt-1.5 text-[11px] text-red-400 flex items-center gap-1 font-semibold">
                      <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Security Policy Enforced</span>
                    </div>
                  )}
                </div>
                <span className="text-[10px] text-gray-400 mt-1 px-1">{msg.timestamp}</span>
              </div>
            ))}

            {isTyping && (
              <div
                role="status"
                aria-live="polite"
                aria-label="Assistant is thinking"
                className="flex items-center gap-3 text-xs text-gray-200 bg-gray-800/80 p-3 rounded-xl w-56 border border-gray-700/80"
              >
                <span className="flex items-center gap-1" aria-hidden="true">
                  <span className="w-1.5 h-1.5 rounded-full bg-blue-400 ai-thinking-dot"></span>
                  <span className="w-1.5 h-1.5 rounded-full bg-indigo-400 ai-thinking-dot"></span>
                  <span className="w-1.5 h-1.5 rounded-full bg-purple-400 ai-thinking-dot"></span>
                </span>
                <span className="ai-status-shimmer rounded">Thinking…</span>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          <div className={`assistant-workspace-prompts px-3 py-2 border-t border-gray-800 flex flex-wrap items-center gap-1.5 text-[11px] ${isExpanded ? 'assistant-workspace-prompts-glass hidden sm:flex' : 'bg-gray-900/90'}`}>
            <button
              type="button"
              onClick={() => { setInput('What is UpToSkills?'); inputRef.current?.focus(); }}
              className="px-2.5 py-1 rounded-full bg-gray-800 text-gray-200 hover:text-white border border-gray-700 whitespace-nowrap transition-colors"
            >
              What is UpToSkills?
            </button>
            <button
              type="button"
              onClick={() => { setInput('How can I find internship opportunities?'); inputRef.current?.focus(); }}
              className="px-2.5 py-1 rounded-full bg-gray-800 text-gray-200 hover:text-white border border-gray-700 whitespace-nowrap transition-colors"
            >
              Internships
            </button>
            <button
              type="button"
              onClick={() => { setInput('What learning resources are available?'); inputRef.current?.focus(); }}
              className="px-2.5 py-1 rounded-full bg-gray-800 text-gray-200 hover:text-white border border-gray-700 whitespace-nowrap transition-colors"
            >
              Learning Resources
            </button>
            <button
              type="button"
              onClick={() => { setInput('How do I access my dashboard?'); inputRef.current?.focus(); }}
              className="px-2.5 py-1 rounded-full bg-gray-800 text-gray-200 hover:text-white border border-gray-700 whitespace-nowrap transition-colors"
            >
              Dashboard
            </button>
          </div>

          <form onSubmit={handleSend} className={`assistant-workspace-composer p-3 border-t border-gray-700 flex flex-col items-stretch gap-2 ${isExpanded ? 'assistant-workspace-composer-glass' : 'bg-[#1f2937]'}`}>
            {attachment && <div className="assistant-attachment-chip"><FileText size={15} /><span>{attachment.name} · processed on server ({attachment.extractedCharacters.toLocaleString()} characters)</span><button type="button" onClick={() => void removeAttachment()} aria-label="Remove attachment"><X size={14} /></button></div>}
            {attachmentError && <p className="assistant-attachment-error" role="status">{attachmentError}</p>}
            {voice.voiceError && <p className="assistant-attachment-error" role="status">{voice.voiceError}</p>}
            {!voice.voiceError && voice.speechAvailabilityMessage && <p className="assistant-availability-note" role="status">{voice.speechAvailabilityMessage}</p>}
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
            <div className="assistant-composer-row flex items-center gap-2 min-w-0">
            <input ref={fileInputRef} type="file" accept=".pdf,.doc,.docx,.txt,.md,.csv,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg,.webp,.tif,.tiff" className="sr-only" onChange={event => void handleAttachment(event)} aria-label="Attach a supported document" />
            <label htmlFor="public-ai-input" className="sr-only">Ask the UpToSkills AI Assistant</label>
            <input
              id="public-ai-input"
              ref={inputRef}
              type="text"
              maxLength={4000}
              value={input}
              onChange={e => setInput(e.target.value)}
              disabled={isTyping}
              placeholder={voice.isListening ? 'Listening…' : 'Ask anything (Python, AI, internships, resumes)...'}
              className="assistant-composer-input flex-1 min-w-0 px-3 py-2 rounded-xl bg-gray-900 border border-gray-700 text-xs sm:text-sm text-white placeholder-gray-500 focus:outline-none focus:border-blue-500 disabled:opacity-50"
            />
            <div className="assistant-composer-control-group flex items-center justify-center gap-1 shrink-0">
              <button type="button" disabled={documentLibrary.isUploading} onClick={() => fileInputRef.current?.click()} aria-label="Attach document" title="Attach a supported document" className="p-2 rounded-xl text-gray-300 hover:text-white hover:bg-gray-800 disabled:opacity-50"><Paperclip size={17} /></button>
              {documentLibrary.documents.some(document => document.status === 'ready') && <select aria-label="Choose an uploaded document" value={attachment?.id || ''} onChange={event => { setAttachment(documentLibrary.documents.find(document => document.id === event.target.value && document.status === 'ready') || null); setAttachmentError(''); }} className="max-w-[130px] min-w-0 rounded-lg border border-gray-700 bg-gray-900 px-2 py-2 text-[10px] text-white"><option value="">My documents</option>{documentLibrary.documents.filter(document => document.status === 'ready').map(document => <option key={document.id} value={document.id}>{document.name}</option>)}</select>}
              <AssistantVoiceMessageComposer
                scope="public"
                disabled={isTyping || voice.isListening || voice.isProcessingAudio || voice.isLiveMode}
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
              aria-label={voice.isListening ? 'Stop voice transcription' : 'Start voice transcription'}
              title={voice.canRecordAudio ? 'Record speech and review its transcript' : voice.speechAvailabilityMessage}
              className={`p-2 rounded-xl text-gray-300 hover:text-white hover:bg-gray-800 disabled:opacity-40 ${voice.isListening && !voice.isLiveMode ? 'text-red-400 animate-pulse' : ''}`}
            >
              <AudioLines size={17} aria-hidden="true" />
            </button>
            </div>
            <div className="assistant-composer-submit-actions">
            {isTyping ? (
              <button
                type="button"
                onClick={handleStop}
                className="p-2 sm:p-2.5 rounded-xl bg-red-600 text-white hover:bg-red-500 transition-colors shrink-0 min-h-[40px] min-w-[40px] flex items-center justify-center"
                aria-label="Stop response generation"
              >
                <Square className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim() && !attachment}
                className="p-2 sm:p-2.5 rounded-xl bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-40 disabled:hover:bg-blue-600 transition-colors shrink-0 min-h-[40px] min-w-[40px] flex items-center justify-center"
                aria-label="Send query"
              >
                <Send className="w-4 h-4" />
              </button>
            )}
            </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
