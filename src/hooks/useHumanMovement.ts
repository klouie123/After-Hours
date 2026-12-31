import { useCallback, useEffect, useRef } from 'react';
import type { MovementInputMessage } from '../../shared/manorMovement.ts';

export type SendMovementInputFn = (input: MovementInputMessage) => void;

const SEND_INTERVAL_MS = 50;
const KEEPALIVE_INTERVAL_MS = 500;

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as { tagName?: string; isContentEditable?: boolean; getAttribute?: (k: string) => string | null };
  if (el.isContentEditable) return true;
  const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (typeof el.getAttribute === 'function' && el.getAttribute('role') === 'textbox') {
    return true;
  }
  return false;
}

export function computeKeyboardVector(pressedKeys: ReadonlySet<string>): { dx: number; dz: number } {
  let dx = 0;
  let dz = 0;
  if (pressedKeys.has('KeyA') || pressedKeys.has('ArrowLeft')) dx -= 1;
  if (pressedKeys.has('KeyD') || pressedKeys.has('ArrowRight')) dx += 1;
  if (pressedKeys.has('KeyW') || pressedKeys.has('ArrowUp')) dz -= 1;
  if (pressedKeys.has('KeyS') || pressedKeys.has('ArrowDown')) dz += 1;
  const mag = Math.hypot(dx, dz);
  if (mag > 1) {
    dx /= mag;
    dz /= mag;
  }
  return { dx, dz };
}

function normalizeCombined(
  a: { dx: number; dz: number },
  b: { dx: number; dz: number }
): { dx: number; dz: number } {
  let dx = a.dx + b.dx;
  let dz = a.dz + b.dz;
  const mag = Math.hypot(dx, dz);
  if (mag > 1) {
    dx /= mag;
    dz /= mag;
  }
  if (mag < 0.04) {
    return { dx: 0, dz: 0 };
  }
  return {
    dx: Math.round(dx * 1000) / 1000,
    dz: Math.round(dz * 1000) / 1000,
  };
}

/**
 * 3D-only human movement controller combining desktop WASD/Arrow keys and
 * touch virtual joystick intent.
 * - Never sends positions or zones — strictly `{ type: 'movement:input', seq, dx, dz }`.
 * - Ignores keyboard when typing in editable inputs/textareas/overlays.
 * - Immediately emits a zero-stop packet on key release, touch cancel, blur,
 *   visibility loss, pause, or phase exit.
 */
export function useHumanMovement({
  enabled,
  onSendInput,
}: {
  enabled: boolean;
  onSendInput?: SendMovementInputFn;
}): {
  setJoystickVector: (dx: number, dz: number) => void;
  stopAllMovement: () => void;
  getIntentVector: () => { dx: number; dz: number };
} {
  const sendRef = useRef(onSendInput);
  sendRef.current = onSendInput;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  const pressedKeysRef = useRef<Set<string>>(new Set());
  const joystickRef = useRef<{ dx: number; dz: number }>({ dx: 0, dz: 0 });
  const combinedIntentRef = useRef<{ dx: number; dz: number }>({ dx: 0, dz: 0 });
  const seqRef = useRef(1);
  const lastSentVecRef = useRef<{ dx: number; dz: number }>({ dx: 0, dz: 0 });
  const lastSentAtRef = useRef(0);
  const timerRef = useRef<number | null>(null);

  const emitNow = useCallback((dx: number, dz: number, force = false) => {
    const sender = sendRef.current;
    if (!sender) return;
    const now = Date.now();
    const prev = lastSentVecRef.current;
    const isZero = dx === 0 && dz === 0;
    const changed = Math.abs(dx - prev.dx) > 0.02 || Math.abs(dz - prev.dz) > 0.02;

    if (!force && !isZero) {
      if (!changed && now - lastSentAtRef.current < KEEPALIVE_INTERVAL_MS) return;
      if (changed && now - lastSentAtRef.current < SEND_INTERVAL_MS) return;
    }
    if (!force && isZero && prev.dx === 0 && prev.dz === 0) return;

    lastSentVecRef.current = { dx, dz };
    lastSentAtRef.current = now;
    const seq = seqRef.current++;
    sender({ type: 'movement:input', seq, dx, dz });
  }, []);

  const stopTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const syncLoop = useCallback(() => {
    const kb = computeKeyboardVector(pressedKeysRef.current);
    const combined = normalizeCombined(kb, joystickRef.current);

    if (!enabledRef.current) {
      combinedIntentRef.current.dx = 0;
      combinedIntentRef.current.dz = 0;
      emitNow(0, 0, lastSentVecRef.current.dx !== 0 || lastSentVecRef.current.dz !== 0);
      stopTimer();
      return;
    }

    combinedIntentRef.current.dx = combined.dx;
    combinedIntentRef.current.dz = combined.dz;

    if (combined.dx === 0 && combined.dz === 0) {
      emitNow(0, 0, lastSentVecRef.current.dx !== 0 || lastSentVecRef.current.dz !== 0);
      stopTimer();
      return;
    }

    emitNow(combined.dx, combined.dz, false);
    if (timerRef.current === null && typeof window !== 'undefined') {
      timerRef.current = window.setInterval(() => {
        if (!enabledRef.current) {
          combinedIntentRef.current.dx = 0;
          combinedIntentRef.current.dz = 0;
          emitNow(0, 0, true);
          stopTimer();
          return;
        }
        const curKb = computeKeyboardVector(pressedKeysRef.current);
        const cur = normalizeCombined(curKb, joystickRef.current);
        combinedIntentRef.current.dx = cur.dx;
        combinedIntentRef.current.dz = cur.dz;
        if (cur.dx === 0 && cur.dz === 0) {
          emitNow(0, 0, true);
          stopTimer();
        } else {
          emitNow(cur.dx, cur.dz, false);
        }
      }, SEND_INTERVAL_MS);
    }
  }, [emitNow, stopTimer]);

  const stopAllMovement = useCallback(() => {
    pressedKeysRef.current.clear();
    joystickRef.current = { dx: 0, dz: 0 };
    combinedIntentRef.current.dx = 0;
    combinedIntentRef.current.dz = 0;
    stopTimer();
    emitNow(0, 0, lastSentVecRef.current.dx !== 0 || lastSentVecRef.current.dz !== 0);
  }, [emitNow, stopTimer]);

  const getIntentVector = useCallback(() => combinedIntentRef.current, []);

  const setJoystickVector = useCallback(
    (dx: number, dz: number) => {
      if (!enabledRef.current) {
        joystickRef.current = { dx: 0, dz: 0 };
        stopAllMovement();
        return;
      }
      const mag = Math.hypot(dx, dz);
      joystickRef.current = mag > 1 ? { dx: dx / mag, dz: dz / mag } : { dx, dz };
      syncLoop();
    },
    [stopAllMovement, syncLoop]
  );

  useEffect(() => {
    if (!enabled) {
      stopAllMovement();
    }
  }, [enabled, stopAllMovement]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!enabledRef.current) return;
      if (isEditableTarget(event.target) || isEditableTarget(document.activeElement)) {
        if (pressedKeysRef.current.size > 0) stopAllMovement();
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const code = event.code;
      if (
        code === 'KeyW' ||
        code === 'KeyA' ||
        code === 'KeyS' ||
        code === 'KeyD' ||
        code === 'ArrowUp' ||
        code === 'ArrowDown' ||
        code === 'ArrowLeft' ||
        code === 'ArrowRight'
      ) {
        event.preventDefault();
        if (!pressedKeysRef.current.has(code)) {
          pressedKeysRef.current.add(code);
          syncLoop();
        }
      }
    };

    const onKeyUp = (event: KeyboardEvent) => {
      if (pressedKeysRef.current.delete(event.code)) {
        syncLoop();
      }
    };

    const onFocusLoss = () => {
      stopAllMovement();
    };

    const onVisibility = () => {
      if (document.hidden) stopAllMovement();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onFocusLoss);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onFocusLoss);
      document.removeEventListener('visibilitychange', onVisibility);
      stopAllMovement();
    };
  }, [stopAllMovement, syncLoop]);

  return { setJoystickVector, stopAllMovement, getIntentVector };
}
