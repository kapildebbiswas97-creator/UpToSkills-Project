import { describe, expect, it } from 'vitest';
import {
  ASSISTANT_EDGE_MARGIN,
  ASSISTANT_MIN_MARGIN,
  clampAssistantPosition,
  defaultAssistantPosition,
  positionForPreset,
  parseAssistantPosition,
  readStoredAssistantPosition,
  storeAssistantPosition,
  clearStoredAssistantPosition,
  assistantPositionStorageKey,
  anchorFromTopLeft,
  positionFromAnchor,
  parseAssistantAnchor,
  storeAssistantAnchor,
  readStoredAssistantAnchor
} from '../services/assistantPosition';

describe('movable assistant position', () => {
  it('defaults to the bottom-right corner with the configured margin', () => {
    const position = defaultAssistantPosition({ width: 1280, height: 800 }, { width: 430, height: 560 });
    expect(position.left).toBe(1280 - 430 - ASSISTANT_EDGE_MARGIN);
    expect(position.top).toBe(800 - 560 - ASSISTANT_EDGE_MARGIN);
  });

  it('clamps positions that would leave the viewport', () => {
    const clamped = clampAssistantPosition({ left: -100, top: 10_000 }, { width: 1000, height: 700 }, { width: 300, height: 200 });
    expect(clamped.left).toBe(ASSISTANT_MIN_MARGIN);
    expect(clamped.top).toBe(700 - 200 - ASSISTANT_MIN_MARGIN);
  });

  it('places the assistant at each corner or in the viewport centre', () => {
    const viewport = { width: 1280, height: 800 };
    const element = { width: 400, height: 500 };
    expect(positionForPreset('top-left', viewport, element)).toEqual({ left: 16, top: 16 });
    expect(positionForPreset('top-right', viewport, element)).toEqual({ left: 864, top: 16 });
    expect(positionForPreset('center', viewport, element)).toEqual({ left: 440, top: 150 });
    expect(positionForPreset('bottom-left', viewport, element)).toEqual({ left: 16, top: 284 });
    expect(positionForPreset('bottom-right', viewport, element)).toEqual({ left: 864, top: 284 });
  });

  it('keeps a minimum margin when the widget is larger than the viewport', () => {
    const clamped = clampAssistantPosition({ left: 5, top: 5 }, { width: 300, height: 400 }, { width: 400, height: 500 });
    expect(clamped.left).toBe(ASSISTANT_MIN_MARGIN);
    expect(clamped.top).toBe(ASSISTANT_MIN_MARGIN);
  });

  it('rejects malformed stored positions', () => {
    expect(parseAssistantPosition(null)).toBeNull();
    expect(parseAssistantPosition('not json')).toBeNull();
    expect(parseAssistantPosition(JSON.stringify({ left: -1, top: 10 }))).toBeNull();
    expect(parseAssistantPosition(JSON.stringify({ left: 10, top: 'x' }))).toBeNull();
  });

  it('round-trips a position through localStorage', () => {
    const storageKey = assistantPositionStorageKey('public');
    const store = new Map<string, string>();
    const previous = (globalThis as any).localStorage;
    (globalThis as any).localStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, String(value)),
      removeItem: (key: string) => store.delete(key)
    };

    try {
      storeAssistantPosition(storageKey, { left: 120, top: 240 });
      expect(readStoredAssistantPosition(storageKey)).toEqual({ left: 120, top: 240 });
      clearStoredAssistantPosition(storageKey);
      expect(readStoredAssistantPosition(storageKey)).toBeNull();
    } finally {
      (globalThis as any).localStorage = previous;
    }
  });

  it('derives the same anchor for launcher and panel dimensions', () => {
    const launcher = { width: 187, height: 46 };
    const panel = { width: 430, height: 560 };
    const launcherTopLeft = { left: 300, top: 300 };
    const anchor = anchorFromTopLeft(launcherTopLeft, launcher);
    const panelTopLeft = positionFromAnchor(anchor, panel, { width: 1366, height: 768 }, ASSISTANT_MIN_MARGIN);
    expect(anchorFromTopLeft(panelTopLeft, panel)).toEqual(anchor);
  });

  it('round-trips a persisted anchor independently of widget dimensions', () => {
    const store = new Map<string, string>();
    const previous = (globalThis as any).localStorage;
    (globalThis as any).localStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, String(value)),
      removeItem: (key: string) => store.delete(key)
    };
    try {
      const key = 'uptoskills_assistant_position_public_anchor_v2';
      const anchor = { x: 320, y: 480 };
      storeAssistantAnchor(key, anchor);
      expect(readStoredAssistantAnchor(key)).toEqual(anchor);
      expect(parseAssistantAnchor(store.get(key) ?? null)).toEqual(anchor);
    } finally {
      (globalThis as any).localStorage = previous;
    }
  });
});
