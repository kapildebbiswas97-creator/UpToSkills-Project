import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  assistantConversationTitle,
  readAssistantConversations,
  writeAssistantConversations,
  type AssistantConversation
} from '../services/assistantConversations';

const storage = new Map<string, string>();

afterEach(() => {
  storage.clear();
  vi.unstubAllGlobals();
});

describe('assistant conversation history', () => {
  it('keeps a concise title based on the first user prompt', () => {
    expect(assistantConversationTitle([
      { id: 'welcome', sender: 'assistant', text: 'Hello', timestamp: 'now' },
      { id: 'question', sender: 'user', text: '  How do I find internships?  ', timestamp: 'now' }
    ])).toBe('How do I find internships?');
    expect(assistantConversationTitle([])).toBe('New conversation');
  });

  it('persists and restores conversations per assistant scope', () => {
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value)
      }
    });
    const publicChat: AssistantConversation = {
      id: 'public-1', title: 'Career roadmap', updatedAt: 42,
      messages: [{ id: 'msg-1', sender: 'user', text: 'Build my career roadmap', timestamp: 'now' }]
    };
    writeAssistantConversations('public', [publicChat]);

    expect(readAssistantConversations('public')).toEqual([publicChat]);
    expect(readAssistantConversations('interns_os')).toEqual([]);
  });
});
