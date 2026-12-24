import type { RagResponse } from '../types';
import { useCallback, useEffect, useState } from 'react';
import { db } from './databaseService';
import { deleteAssistantVoiceMessages } from './assistantVoiceMessages';
import { getApiBaseUrl } from './runtimeConfig';

export interface AssistantMessageRecord {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  fullText?: string;
  revealedText?: string;
  isRevealing?: boolean;
  responseMeta?: RagResponse;
  voiceMessage?: VoiceMessageMetadata;
  timestamp: string;
  failedPrompt?: string;
}

export interface VoiceMessageMetadata {
  id: string;
  durationMs: number;
  mimeType: string;
}

export interface AssistantConversation {
  id: string;
  title: string;
  titleEdited?: boolean;
  updatedAt: number;
  messages: AssistantMessageRecord[];
}

const STORAGE_PREFIX = 'uptoskills_assistant_conversations_v1_';
const MAX_CONVERSATIONS = 40;

function sessionHeaders(): HeadersInit {
  const session = db.getActiveSession();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (session?.token && session.authMode !== 'cookie') headers.Authorization = `Bearer ${session.token}`;
  return headers;
}

async function saveRemoteConversation(scope: 'public' | 'interns_os', conversation: AssistantConversation): Promise<void> {
  if (!db.getActiveSession()) return;
  await fetch(`${getApiBaseUrl()}/api/ai/conversations?assistant=${scope}`, {
    method: 'PUT', credentials: 'include', headers: sessionHeaders(),
    body: JSON.stringify({ id: conversation.id, title: conversation.title, messages: conversation.messages })
  });
}

async function deleteRemoteConversation(scope: 'public' | 'interns_os', id: string): Promise<void> {
  if (!db.getActiveSession()) return;
  await fetch(`${getApiBaseUrl()}/api/ai/conversations/${encodeURIComponent(id)}?assistant=${scope}`, {
    method: 'DELETE', credentials: 'include', headers: sessionHeaders()
  });
}

function storageKey(scope: 'public' | 'interns_os'): string {
  const session = db.getActiveSession();
  const owner = session?.userId || session?.email || 'guest';
  return `${STORAGE_PREFIX}${scope}_${encodeURIComponent(owner)}`;
}

export function readAssistantConversations(scope: 'public' | 'interns_os'): AssistantConversation[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(storageKey(scope));
    const value: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(value)) return [];
    return value.filter((item): item is AssistantConversation =>
      Boolean(item && typeof item.id === 'string' && typeof item.title === 'string' &&
        typeof item.updatedAt === 'number' && Array.isArray(item.messages))
    ).slice(0, MAX_CONVERSATIONS);
  } catch {
    return [];
  }
}

function readActiveConversationId(scope: 'public' | 'interns_os'): string | null {
  if (typeof window === 'undefined') return null;
  try { return window.localStorage.getItem(`${storageKey(scope)}_active`); }
  catch { return null; }
}

export function writeAssistantConversations(
  scope: 'public' | 'interns_os',
  conversations: AssistantConversation[]
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey(scope), JSON.stringify(
      conversations.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_CONVERSATIONS)
    ));
  } catch {
    // Storage can be disabled or full; chat continues in memory.
  }
}

export function assistantConversationTitle(messages: AssistantMessageRecord[], fallback = 'New conversation'): string {
  const firstUserMessage = messages.find(message => message.sender === 'user')?.text.trim();
  if (!firstUserMessage) return fallback;
  return firstUserMessage.length > 48 ? `${firstUserMessage.slice(0, 47).trimEnd()}…` : firstUserMessage;
}

export function upsertActiveConversation(
  current: AssistantConversation[],
  activeId: string,
  messages: AssistantMessageRecord[]
): AssistantConversation[] {
  const existing = current.find(conversation => conversation.id === activeId);
  const keepCustomTitle = Boolean(existing && existing.titleEdited);
  return [{
    id: activeId,
    title: keepCustomTitle && existing ? existing.title : assistantConversationTitle(messages),
    ...(keepCustomTitle ? { titleEdited: true } : {}),
    updatedAt: Date.now(),
    messages
  }, ...current.filter(conversation => conversation.id !== activeId)];
}

function newConversationId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function useAssistantConversations(
  scope: 'public' | 'interns_os',
  welcomeMessages: AssistantMessageRecord[]
) {
  const activeKey = `${storageKey(scope)}_active`;
  const [conversations, setConversations] = useState(() => readAssistantConversations(scope));
  const [activeId, setActiveId] = useState(() => {
    const saved = readAssistantConversations(scope);
    const storedId = readActiveConversationId(scope);
    return (storedId && saved.some(conversation => conversation.id === storedId) ? storedId : saved[0]?.id) ?? newConversationId();
  });
  const [messages, setMessages] = useState<AssistantMessageRecord[]>(() => {
    const saved = readAssistantConversations(scope);
    const storedId = readActiveConversationId(scope);
    const active = saved.find(conversation => conversation.id === storedId) ?? saved[0];
    return active?.messages ?? welcomeMessages;
  });
  const [remoteLoaded, setRemoteLoaded] = useState(false);
  const session = db.getActiveSession();
  const ownerKey = session?.userId || session?.email || '';

  useEffect(() => {
    if (!ownerKey) { setRemoteLoaded(false); return; }
    let active = true;
    setRemoteLoaded(false);
    const headers = sessionHeaders();
    void fetch(`${getApiBaseUrl()}/api/ai/conversations?assistant=${scope}`, { credentials: 'include', headers })
      .then(response => response.ok ? response.json() : null)
      .then(data => {
        if (!active || !Array.isArray(data?.conversations)) return;
        const remote: AssistantConversation[] = data.conversations.filter((item: any) => typeof item?.id === 'string' && Array.isArray(item.messages)).map((item: any) => ({
          id: item.id,
          title: typeof item.title === 'string' ? item.title : 'Conversation',
          updatedAt: Date.parse(item.updated_at) || Date.now(),
          messages: item.messages.filter((message: any) => (message?.sender === 'user' || message?.sender === 'assistant') && typeof message?.text === 'string').slice(0, 100).map((message: any) => ({
            id: String(message.id || newConversationId()), sender: message.sender, text: message.text.slice(0, 6_000),
            timestamp: String(message.timestamp || ''), failedPrompt: typeof message.failedPrompt === 'string' ? message.failedPrompt.slice(0, 4_000) : undefined,
            voiceMessage: typeof message.voiceMessage?.id === 'string' && Number.isFinite(message.voiceMessage?.durationMs)
              ? { id: message.voiceMessage.id, durationMs: Math.max(0, Math.min(180_000, message.voiceMessage.durationMs)), mimeType: String(message.voiceMessage.mimeType || 'audio/webm').slice(0, 80) }
              : undefined
          }))
        })).slice(0, MAX_CONVERSATIONS);
        if (remote.length) {
          setConversations(remote);
          const stored = readActiveConversationId(scope);
          const selected = remote.find(conversation => conversation.id === stored) || remote[0];
          setActiveId(selected.id);
          setMessages(selected.messages.length ? selected.messages : welcomeMessages);
        }
        setRemoteLoaded(true);
      })
      .catch(() => { if (active) setRemoteLoaded(false); });
    return () => { active = false; };
  }, [ownerKey, scope, welcomeMessages]);

  useEffect(() => {
    setConversations(current => {
      const next = [{
        id: activeId,
        title: assistantConversationTitle(messages),
        updatedAt: Date.now(),
        messages
      }, ...current.filter(conversation => conversation.id !== activeId)];
      writeAssistantConversations(scope, next);
      return next;
    });
  }, [activeId, messages, scope]);

  useEffect(() => {
    if (!ownerKey || !remoteLoaded) return;
    const conversation = conversations.find(item => item.id === activeId);
    if (!conversation) return;
    const timer = window.setTimeout(() => { void saveRemoteConversation(scope, conversation).catch(() => undefined); }, 700);
    return () => window.clearTimeout(timer);
  }, [activeId, conversations, ownerKey, remoteLoaded, scope]);

  useEffect(() => {
    try { window.localStorage.setItem(activeKey, activeId); } catch { /* Optional persistence */ }
  }, [activeId, activeKey]);

  const startNew = useCallback(() => {
    setActiveId(newConversationId());
    setMessages(welcomeMessages.map(message => ({ ...message })));
  }, [welcomeMessages]);

  const select = useCallback((conversation: AssistantConversation) => {
    setActiveId(conversation.id);
    setMessages(conversation.messages);
  }, []);

  const rename = useCallback((id: string, title: string) => {
    setConversations(current => {
      const next = current.map(conversation => conversation.id === id ? { ...conversation, title, updatedAt: Date.now() } : conversation);
      writeAssistantConversations(scope, next);
      const changed = next.find(conversation => conversation.id === id);
      if (changed) void saveRemoteConversation(scope, changed).catch(() => undefined);
      return next;
    });
  }, [scope]);

  const remove = useCallback((id: string) => {
    const remaining = conversations.filter(conversation => conversation.id !== id);
    const removed = conversations.find(conversation => conversation.id === id);
    if (removed) {
      const voiceIds = removed.messages.map(message => message.voiceMessage?.id).filter((voiceId): voiceId is string => Boolean(voiceId));
      if (voiceIds.length) void deleteAssistantVoiceMessages(voiceIds).catch(() => undefined);
    }
    void deleteRemoteConversation(scope, id).catch(() => undefined);
    setConversations(remaining);
    writeAssistantConversations(scope, remaining);
    if (activeId === id) {
      const nextConversation = remaining[0];
      if (nextConversation) select(nextConversation);
      else startNew();
    }
  }, [activeId, conversations, scope, select, startNew]);

  return { messages, setMessages, conversations, activeId, startNew, select, rename, remove };
}
