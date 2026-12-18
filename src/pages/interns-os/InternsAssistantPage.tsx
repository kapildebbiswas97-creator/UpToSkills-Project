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
  Cpu
} from 'lucide-react';

interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  timestamp: string;
  citations?: Array<{ title: string; sourceUrl: string; excerpt: string }>;
  blocked?: boolean;
  model?: string;
  providerName?: string;
  usageTokens?: number;
  failedPrompt?: string;
}

export const InternsAssistantPage: React.FC = () => {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'm-1',
      sender: 'assistant',
      text: 'Hello! I am your UpToSkills Interns OS Assistant. I can help answer questions regarding your daily task submissions, leave requests, attendance policies, certificate releases, and meeting links. How can I support your internship workflow today?',
      timestamp: 'Just now'
    }
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [providerStatus, setProviderStatus] = useState(() => aiProvider.getStatus());
  const abortControllerRef = useRef<AbortController | null>(null);
  const requestSequenceRef = useRef(0);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    void aiProvider.refreshStatus().then(status => {
      if (active) setProviderStatus(status);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const handleStop = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setLoading(false);
  };

  const handleClearChat = () => {
    requestSequenceRef.current += 1;
    handleStop();
    setInput('');
    setMessages(messages.slice(0, 1));
  };

  const submitQuery = async (queryText: string) => {
    const query = queryText.trim();
    if (!query || loading) return;

    const userMsg: ChatMessage = {
      id: `msg-${Date.now()}`,
      sender: 'user',
      text: query,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    setMessages(prev => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    const controller = new AbortController();
    const requestSequence = ++requestSequenceRef.current;
    abortControllerRef.current = controller;

    try {
      const { internsRagService } = await import('../../services/internsRagService');
      const history = messages.map(m => ({ role: m.sender, content: m.text }));
      let response;
      try {
        response = await internsRagService.queryAsync(query, history, { signal: controller.signal });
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
        citations: response.citations,
        blocked: response.blocked,
        model: response.model,
        providerName: response.provider?.name,
        usageTokens: response.usage?.totalTokens
      };
      setMessages(prev => [...prev, assistantMsg]);
    } catch {
      if (requestSequence !== requestSequenceRef.current) return;
      setMessages(prev => [
        ...prev,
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
        setLoading(false);
      }
    }
  };

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    await submitQuery(input);
  };

  const samplePrompts = [
    'How do I submit proof for my assigned tasks?',
    'What is the policy for requesting sick or exam leave?',
    'How are weekly mentor ratings calculated?',
    'When will my completion certificate be released?'
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 pb-4 border-b border-slate-800">
        <div>
          <BrandLogo className="w-[145px] mb-3" priority />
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
        </div>
        <Button
          type="button"
          variant="secondary"
          onClick={handleClearChat}
          className="text-xs py-1.5 px-3 flex items-center gap-1.5"
        >
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          Clear Chat
        </Button>
      </div>

      <Card className="h-[min(650px,calc(100dvh-14rem))] bg-slate-900 border border-slate-800 rounded-2xl flex flex-col overflow-hidden p-0 md:p-0">
        <div role="log" aria-live="polite" aria-label="Assistant messages" className="flex-1 p-4 sm:p-6 overflow-y-auto space-y-4">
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
                    : msg.blocked
                    ? 'bg-red-950/40 border border-red-500/30 text-red-200 rounded-tl-none'
                    : 'bg-slate-800 text-slate-200 border border-slate-700/60 rounded-tl-none'
                }`}
              >
                {msg.blocked && (
                  <div className="flex items-center gap-1.5 text-red-400 font-bold mb-2">
                    <ShieldAlert className="w-4 h-4" aria-hidden="true" />
                    Internal Privacy Boundary
                  </div>
                )}

                <SafeMarkdownRenderer content={msg.text} />

                {msg.citations && msg.citations.length > 0 && (
                  <div className="mt-3 pt-3 border-t border-slate-700/80 space-y-1.5">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                      Internal Policy Citations:
                    </span>
                    {msg.citations.map((c, i) => {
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
                    {msg.model ? ` · ${msg.providerName || 'Local'} (${msg.model})` : ''}
                    {msg.usageTokens ? ` · ${msg.usageTokens} tokens` : ''}
                  </span>
                  {msg.sender === 'assistant' && msg.id !== 'm-1' && (
                    <div className="flex items-center gap-2">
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

        <div className="p-3 bg-slate-950/80 border-t border-slate-800 flex gap-2 overflow-x-auto">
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

        <form onSubmit={handleSend} className="p-3 sm:p-4 bg-slate-950 border-t border-slate-800 flex gap-2 sm:gap-3">
          <label htmlFor="interns-page-ai-input" className="sr-only">Ask Interns OS Assistant</label>
          <input
            id="interns-page-ai-input"
            type="text"
            maxLength={4000}
            disabled={loading}
            placeholder="Ask about tasks, attendance, ratings, certificates..."
            value={input}
            onChange={e => setInput(e.target.value)}
            className="flex-1 min-w-0 bg-slate-900 border border-slate-700 rounded-xl px-4 py-2.5 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-blue-500 disabled:opacity-50"
          />
          {loading ? (
            <Button variant="primary-orange" type="button" onClick={handleStop} aria-label="Stop generation" className="text-xs px-4">
              <Square className="w-4 h-4" />
            </Button>
          ) : (
            <Button variant="primary" type="submit" disabled={!input.trim()} aria-label="Send message" className="text-xs px-4">
              <Send className="w-4 h-4" />
            </Button>
          )}
        </form>
      </Card>
    </div>
  );
};
