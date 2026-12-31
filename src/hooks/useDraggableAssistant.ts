import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ASSISTANT_EDGE_MARGIN,
  ASSISTANT_MIN_MARGIN,
  AssistantAnchor,
  AssistantPosition,
  AssistantPositionPreset,
  anchorFromTopLeft,
  assistantAnchorStorageKey,
  clampAssistantPosition,
  clearStoredAssistantAnchor,
  defaultAssistantAnchor,
  positionFromAnchor,
  positionForPreset,
  readStoredAssistantAnchor,
  storeAssistantAnchor
} from '../services/assistantPosition';

export type AssistantScope = 'public' | 'interns_os';

interface DragState {
  pointerId: number;
  pointerType: string;
  startX: number;
  startY: number;
  startLeft: number;
  startTop: number;
  latest: AssistantPosition;
  activated: boolean;
  moved: boolean;
  longPressTimer: number | null;
}

interface UseDraggableAssistantOptions {
  scope: AssistantScope;
  margin?: number;
  keyboardStep?: number;
  suspended?: boolean;
}

export interface DraggableAssistant {
  containerRef: React.RefObject<HTMLDivElement>;
  style: React.CSSProperties;
  isDragging: boolean;
  position: AssistantPosition | null;
  startDrag: (event: React.PointerEvent<HTMLElement>) => void;
  consumeDrag: () => boolean;
  handleKeyDown: (event: React.KeyboardEvent<HTMLElement>) => void;
  resetPosition: () => void;
  setPreset: (preset: AssistantPositionPreset) => void;
}

interface Size { width: number; height: number }

type ReclampReason = 'size' | 'viewport';

function viewportSize(): Size {
  if (typeof window === 'undefined') return { width: 0, height: 0 };
  return { width: window.innerWidth, height: window.innerHeight };
}

const TOUCH_LONG_PRESS_MS = 260;
const TOUCH_MOVE_THRESHOLD = 16;
const MOUSE_MOVE_THRESHOLD = 4;

export function useDraggableAssistant({
  scope,
  margin = ASSISTANT_EDGE_MARGIN,
  keyboardStep = 16,
  suspended = false
}: UseDraggableAssistantOptions): DraggableAssistant {
  const anchorStorageKey = assistantAnchorStorageKey(scope);
  const containerRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const dragEndingRef = useRef(false);
  const movedRef = useRef(false);
  const positionRef = useRef<AssistantPosition | null>(null);
  const anchorRef = useRef<AssistantAnchor | null>(null);
  const [position, setPosition] = useState<AssistantPosition | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const listenersAttachedRef = useRef(false);
  const moveListenerRef = useRef<((e: PointerEvent) => void) | null>(null);
  const endListenerRef = useRef<((e: PointerEvent) => void) | null>(null);

  const applyPosition = useCallback((next: AssistantPosition | null) => {
    positionRef.current = next;
    setPosition(next);
  }, []);

  const elementSize = useCallback((): Size => {
    const rect = containerRef.current?.getBoundingClientRect();
    return { width: rect?.width ?? 0, height: rect?.height ?? 0 };
  }, []);

  const commitAnchor = useCallback((anchor: AssistantAnchor) => {
    anchorRef.current = anchor;
    storeAssistantAnchor(anchorStorageKey, anchor);
  }, [anchorStorageKey]);

  const syncFromAnchor = useCallback((reason: ReclampReason) => {
    if (suspended) return;
    const element = elementSize();
    if (element.width === 0 || element.height === 0) return;

    let anchor = anchorRef.current;
    if (!anchor) {
      const stored = readStoredAssistantAnchor(anchorStorageKey);
      anchor = stored ?? defaultAssistantAnchor(viewportSize(), element, margin);
      anchorRef.current = anchor;
      if (!stored) storeAssistantAnchor(anchorStorageKey, anchor);
    }

    const next = positionFromAnchor(anchor, element, viewportSize(), ASSISTANT_MIN_MARGIN);
    applyPosition(next);

    if (reason === 'viewport') {
      const clampedAnchor = anchorFromTopLeft(next, element);
      if (Math.abs(clampedAnchor.x - anchor.x) > 0.5 || Math.abs(clampedAnchor.y - anchor.y) > 0.5) {
        commitAnchor(clampedAnchor);
      }
    }
  }, [applyPosition, anchorStorageKey, commitAnchor, elementSize, margin, suspended]);

  useLayoutEffect(() => {
    if (typeof window === 'undefined') return;
    syncFromAnchor('size');
  }, [syncFromAnchor]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const onViewportChange = () => {
      if (suspended || dragRef.current?.activated || dragEndingRef.current) return;
      syncFromAnchor('viewport');
    };

    window.addEventListener('resize', onViewportChange);
    window.addEventListener('orientationchange', onViewportChange);

    return () => {
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('orientationchange', onViewportChange);
    };
  }, [syncFromAnchor, suspended]);

  useEffect(() => {
    return () => {
      const drag = dragRef.current;
      if (drag?.longPressTimer) window.clearTimeout(drag.longPressTimer);
      dragRef.current = null;
      if (moveListenerRef.current) window.removeEventListener('pointermove', moveListenerRef.current);
      if (endListenerRef.current) {
        window.removeEventListener('pointerup', endListenerRef.current);
        window.removeEventListener('pointercancel', endListenerRef.current);
      }
    };
  }, []);

  const detachListeners = useCallback(() => {
    if (moveListenerRef.current) {
      window.removeEventListener('pointermove', moveListenerRef.current);
      moveListenerRef.current = null;
    }
    if (endListenerRef.current) {
      window.removeEventListener('pointerup', endListenerRef.current);
      window.removeEventListener('pointercancel', endListenerRef.current);
      endListenerRef.current = null;
    }
    listenersAttachedRef.current = false;
  }, []);

  const handlePointerMove = useCallback((event: PointerEvent) => {
    const drag = dragRef.current;
    if (!drag || event.pointerId !== drag.pointerId) return;

    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;

    if (!drag.activated) {
      const threshold = drag.pointerType === 'touch' ? TOUCH_MOVE_THRESHOLD : MOUSE_MOVE_THRESHOLD;
      const distance = Math.hypot(dx, dy);

      if (drag.pointerType === 'touch' && drag.longPressTimer && distance > 6) {
        window.clearTimeout(drag.longPressTimer);
        drag.longPressTimer = null;
      }

      if (distance < threshold) {
        return;
      }

      drag.activated = true;
      drag.moved = true;
      movedRef.current = true;
      if (drag.longPressTimer) {
        window.clearTimeout(drag.longPressTimer);
        drag.longPressTimer = null;
      }
      setIsDragging(true);
    }

    if (!drag.activated) return;

    try { event.preventDefault(); } catch { /* ignore */ }

    const next = clampAssistantPosition(
      { left: drag.startLeft + dx, top: drag.startTop + dy },
      viewportSize(),
      elementSize(),
      ASSISTANT_MIN_MARGIN
    );
    drag.latest = next;
    applyPosition(next);
    commitAnchor(anchorFromTopLeft(next, elementSize()));
  }, [applyPosition, commitAnchor, elementSize]);

  const handlePointerEnd = useCallback((event: PointerEvent) => {
    const drag = dragRef.current;
    if (!drag || event.pointerId !== drag.pointerId) return;

    if (drag.longPressTimer) {
      window.clearTimeout(drag.longPressTimer);
      drag.longPressTimer = null;
    }

    const wasActivated = drag.activated;
    if (wasActivated) {
      const anchor = anchorFromTopLeft(drag.latest, elementSize());
      commitAnchor(anchor);
      applyPosition(drag.latest);
      dragEndingRef.current = true;
      window.setTimeout(() => {
        dragEndingRef.current = false;
        syncFromAnchor('size');
      }, 60);
    }
    dragRef.current = null;
    setIsDragging(false);
    movedRef.current = wasActivated;
    detachListeners();
  }, [applyPosition, commitAnchor, elementSize, detachListeners, syncFromAnchor]);

  const startDrag = useCallback((event: React.PointerEvent<HTMLElement>) => {
    if (event.button !== 0 && event.pointerType !== 'touch') return;

    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;

    if (dragRef.current) {
      if (dragRef.current.longPressTimer) window.clearTimeout(dragRef.current.longPressTimer);
      dragRef.current = null;
    }

    const isTouch = event.pointerType === 'touch';
    let longPressTimer: number | null = null;
    if (isTouch) {
      longPressTimer = window.setTimeout(() => {
        const drag = dragRef.current;
        if (!drag || drag.pointerId !== event.pointerId) return;
        if (drag.moved) return;
        drag.activated = true;
        drag.moved = true;
        movedRef.current = true;
        setIsDragging(true);
        applyPosition(drag.latest);
      }, TOUCH_LONG_PRESS_MS);
    }

    dragRef.current = {
      pointerId: event.pointerId,
      pointerType: event.pointerType || 'mouse',
      startX: event.clientX,
      startY: event.clientY,
      startLeft: rect.left,
      startTop: rect.top,
      latest: { left: rect.left, top: rect.top },
      activated: false,
      moved: false,
      longPressTimer
    };
    movedRef.current = false;
    setIsDragging(false);

    if (!listenersAttachedRef.current) {
      const moveFn = (e: PointerEvent) => handlePointerMove(e);
      const endFn = (e: PointerEvent) => handlePointerEnd(e);
      moveListenerRef.current = moveFn;
      endListenerRef.current = endFn;
      window.addEventListener('pointermove', moveFn);
      window.addEventListener('pointerup', endFn);
      window.addEventListener('pointercancel', endFn);
      listenersAttachedRef.current = true;
    }
  }, [applyPosition, handlePointerEnd, handlePointerMove]);

  const consumeDrag = useCallback((): boolean => {
    const moved = movedRef.current;
    movedRef.current = false;
    return moved;
  }, []);

  const handleKeyDown = useCallback((event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Home') {
      event.preventDefault();
      const element = elementSize();
      if (element.width === 0 || element.height === 0) return;
      commitAnchor(defaultAssistantAnchor(viewportSize(), element, margin));
      syncFromAnchor('size');
      return;
    }

    let dx = 0;
    let dy = 0;
    const step = event.shiftKey ? keyboardStep * 3 : keyboardStep;

    if (event.key === 'ArrowLeft') dx = -step;
    else if (event.key === 'ArrowRight') dx = step;
    else if (event.key === 'ArrowUp') dy = -step;
    else if (event.key === 'ArrowDown') dy = step;
    else return;

    event.preventDefault();
    const element = elementSize();
    if (element.width === 0 || element.height === 0) return;

    const current = positionRef.current ?? positionFromAnchor(
      anchorRef.current ?? defaultAssistantAnchor(viewportSize(), element, margin),
      element,
      viewportSize(),
      ASSISTANT_MIN_MARGIN
    );
    const next = clampAssistantPosition(
      { left: current.left + dx, top: current.top + dy },
      viewportSize(),
      element,
      ASSISTANT_MIN_MARGIN
    );
    applyPosition(next);
    commitAnchor(anchorFromTopLeft(next, element));
    movedRef.current = true;
  }, [applyPosition, commitAnchor, elementSize, keyboardStep, margin, syncFromAnchor]);

  const resetPosition = useCallback(() => {
    const element = elementSize();
    if (element.width === 0 || element.height === 0) return;
    clearStoredAssistantAnchor(anchorStorageKey);
    anchorRef.current = defaultAssistantAnchor(viewportSize(), element, margin);
    syncFromAnchor('size');
    movedRef.current = true;
  }, [anchorStorageKey, elementSize, margin, syncFromAnchor]);

  const setPreset = useCallback((preset: AssistantPositionPreset) => {
    const element = elementSize();
    if (element.width === 0 || element.height === 0) return;
    const next = positionForPreset(preset, viewportSize(), element, margin);
    applyPosition(next);
    commitAnchor(anchorFromTopLeft(next, element));
  }, [applyPosition, commitAnchor, elementSize, margin]);

  return {
    containerRef,
    style: position
      ? { left: `${position.left}px`, top: `${position.top}px` }
      : { right: `${margin}px`, bottom: `${margin}px` },
    isDragging,
    position,
    startDrag,
    consumeDrag,
    handleKeyDown,
    resetPosition,
    setPreset
  };
}
