import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';

export const DRAG_THRESHOLD_PX = 10;
export const GHOST_VERTICAL_OFFSET_PX = 28;

export interface CardDragState {
  pointerId: number;
  cardKey: string;
  cardLabel: string;
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  isDragging: boolean;
  hoveredTargetId: string | null;
  hoveredIsEligible: boolean;
}

export function computeDragDistance(
  startX: number,
  startY: number,
  currentX: number,
  currentY: number
): number {
  return Math.hypot(currentX - startX, currentY - startY);
}

export function exceedsDragThreshold(
  startX: number,
  startY: number,
  currentX: number,
  currentY: number
): boolean {
  return computeDragDistance(startX, startY, currentX, currentY) >= DRAG_THRESHOLD_PX;
}

export function findDropTargetIdFromElements(elements: ArrayLike<Element> | null | undefined): string | null {
  if (!elements) return null;
  for (let i = 0; i < elements.length; i += 1) {
    const el = elements[i] as HTMLElement | undefined;
    if (!el) continue;
    const directAttr = el.getAttribute?.('data-player-drop-id') ?? el.dataset?.playerDropId;
    if (directAttr) return directAttr;
    const closestEl = el.closest?.('[data-player-drop-id]') as HTMLElement | null | undefined;
    const nestedAttr = closestEl?.getAttribute?.('data-player-drop-id') ?? closestEl?.dataset?.playerDropId;
    if (nestedAttr) return nestedAttr;
  }
  return null;
}

export function hitTestPlayerDropId(clientX: number, clientY: number): string | null {
  if (typeof document === 'undefined') return null;
  if (typeof document.elementsFromPoint === 'function') {
    const hitList = document.elementsFromPoint(clientX, clientY);
    return findDropTargetIdFromElements(hitList);
  }
  if (typeof document.elementFromPoint === 'function') {
    const single = document.elementFromPoint(clientX, clientY);
    return single ? findDropTargetIdFromElements([single]) : null;
  }
  return null;
}

/**
 * Pure drop-evaluation rule:
 * Dropping NEVER auto-submits; it ONLY stages a valid targetId when hoveredTargetId is eligible.
 */
export function resolveCardDropOutcome({
  hoveredTargetId,
  eligibleTargetIds,
}: {
  hoveredTargetId: string | null;
  eligibleTargetIds: ReadonlySet<string>;
}): { accepted: boolean; stagedTargetId: string | null } {
  if (hoveredTargetId && eligibleTargetIds.has(hoveredTargetId)) {
    return { accepted: true, stagedTargetId: hoveredTargetId };
  }
  return { accepted: false, stagedTargetId: null };
}

export function useCardDrag({
  enabled,
  eligibleTargetIds,
  onStageTarget,
  onInvalidDrop,
}: {
  enabled: boolean;
  eligibleTargetIds: ReadonlySet<string>;
  onStageTarget: (targetId: string, cardKey: string) => void;
  onInvalidDrop?: (hoveredTargetId: string | null, cardKey: string) => void;
}) {
  const [dragState, setDragState] = useState<CardDragState | null>(null);
  const dragRef = useRef<CardDragState | null>(null);
  const suppressNextClickRef = useRef(false);

  const eligibleRef = useRef(eligibleTargetIds);
  eligibleRef.current = eligibleTargetIds;

  const onStageTargetRef = useRef(onStageTarget);
  onStageTargetRef.current = onStageTarget;

  const onInvalidDropRef = useRef(onInvalidDrop);
  onInvalidDropRef.current = onInvalidDrop;

  const cancelDrag = useCallback(() => {
    dragRef.current = null;
    setDragState(null);
  }, []);

  useEffect(() => {
    if (!enabled) {
      cancelDrag();
    }
  }, [enabled, cancelDrag]);

  useEffect(() => {
    if (!dragState) return;

    const handleMove = (ev: PointerEvent) => {
      const current = dragRef.current;
      if (!current || ev.pointerId !== current.pointerId) return;

      const nextDragging =
        current.isDragging ||
        exceedsDragThreshold(current.startX, current.startY, ev.clientX, ev.clientY);

      const hoveredTargetId = nextDragging
        ? hitTestPlayerDropId(ev.clientX, ev.clientY)
        : null;
      const hoveredIsEligible = Boolean(
        hoveredTargetId && eligibleRef.current.has(hoveredTargetId)
      );

      if (nextDragging && ev.cancelable) {
        ev.preventDefault();
      }

      const updated: CardDragState = {
        ...current,
        currentX: ev.clientX,
        currentY: ev.clientY,
        isDragging: nextDragging,
        hoveredTargetId,
        hoveredIsEligible,
      };
      dragRef.current = updated;
      setDragState(updated);
    };

    const handleEnd = (ev: PointerEvent) => {
      const current = dragRef.current;
      if (!current || ev.pointerId !== current.pointerId) return;

      if (ev.type === 'pointerup' && current.isDragging) {
        suppressNextClickRef.current = true;
        window.setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 120);

        const finalHovered = hitTestPlayerDropId(ev.clientX, ev.clientY) ?? current.hoveredTargetId;
        const outcome = resolveCardDropOutcome({
          hoveredTargetId: finalHovered,
          eligibleTargetIds: eligibleRef.current,
        });
        if (outcome.accepted && outcome.stagedTargetId) {
          onStageTargetRef.current(outcome.stagedTargetId, current.cardKey);
        } else {
          onInvalidDropRef.current?.(finalHovered, current.cardKey);
        }
      }

      dragRef.current = null;
      setDragState(null);
    };

    const handleAbort = () => {
      dragRef.current = null;
      setDragState(null);
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        handleAbort();
      }
    };

    window.addEventListener('pointermove', handleMove, { passive: false });
    window.addEventListener('pointerup', handleEnd);
    window.addEventListener('pointercancel', handleAbort);
    window.addEventListener('blur', handleAbort);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleEnd);
      window.removeEventListener('pointercancel', handleAbort);
      window.removeEventListener('blur', handleAbort);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [dragState !== null]);

  const startCardPointerDown = useCallback(
    (cardKey: string, cardLabel: string, ev: ReactPointerEvent<HTMLElement>) => {
      if (!enabled) return;
      if (ev.button !== undefined && ev.button !== 0 && ev.pointerType === 'mouse') return;
      // Multi-touch safe: ignore secondary fingers while an active pointer session exists
      if (dragRef.current !== null) return;

      const initial: CardDragState = {
        pointerId: ev.pointerId,
        cardKey,
        cardLabel,
        startX: ev.clientX,
        startY: ev.clientY,
        currentX: ev.clientX,
        currentY: ev.clientY,
        isDragging: false,
        hoveredTargetId: null,
        hoveredIsEligible: false,
      };
      dragRef.current = initial;
      setDragState(initial);
    },
    [enabled]
  );

  const consumeSuppressedClick = useCallback((): boolean => {
    if (!suppressNextClickRef.current) return false;
    suppressNextClickRef.current = false;
    return true;
  }, []);

  return {
    dragState,
    startCardPointerDown,
    cancelDrag,
    consumeSuppressedClick,
  };
}
