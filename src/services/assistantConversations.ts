import type { RagResponse } from '../types';
import { useCallback, useEffect, useState } from 'react';
import { db } from './databaseService';

export interface AssistantMessageRecord {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  fullText?: string;
  revealedText?: string;
  isRevealing?: boolean;
  responseMeta?: RagResponse;
  timestamp: string;
  failedPrompt?: string;
}

export interface AssistantConversation {
  id: string;
  title: string;
  updatedAt: number;
  messages: AssistantMessageRecord[];
}

const STORAGE_PREFIX = 'uptoskills_assistant_conversations_v1_';
const MAX_CONVERSATIONS = 40;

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
      return next;
    });
  }, [scope]);

  const remove = useCallback((id: string) => {
    const remaining = conversations.filter(conversation => conversation.id !== id);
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
