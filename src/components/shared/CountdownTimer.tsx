import { useEffect, useRef, useState } from 'react';
import { audioEngine } from '../../services/audio.ts';

export function useServerCountdown(
  deadlineAt: number | null,
  serverTime: number,
  isPaused: boolean,
  pausedRemainingMs: number | null,
  tickSound = false,
  onExpire?: (deadlineAt: number) => void
): number | null {
  const [remainingMs, setRemainingMs] = useState<number | null>(() => {
    if (isPaused) return pausedRemainingMs;
    if (!deadlineAt) return null;
    return Math.max(0, deadlineAt - serverTime);
  });

  const onExpireRef = useRef(onExpire);
  onExpireRef.current = onExpire;
  const firedDeadlineRef = useRef<number | null>(null);

  useEffect(() => {
    if (isPaused) {
      setRemainingMs(pausedRemainingMs);
      return;
    }
    if (!deadlineAt) {
      firedDeadlineRef.current = null;
      setRemainingMs(null);
      return;
    }

    // Track clock skew between server and browser
    const offset = serverTime - Date.now();
    let lastSec = -1;

    const update = () => {
      const serverNow = Date.now() + offset;
      const ms = Math.max(0, deadlineAt - serverNow);
      setRemainingMs(ms);
      if (ms === 0 && firedDeadlineRef.current !== deadlineAt) {
        firedDeadlineRef.current = deadlineAt;
        onExpireRef.current?.(deadlineAt);
      }
      const sec = Math.ceil(ms / 1000);
      if (tickSound && sec > 0 && sec <= 5 && sec !== lastSec) {
        audioEngine.playTick();
      }
      lastSec = sec;
    };

    update();
    const id = window.setInterval(update, 250);
    return () => clearInterval(id);
  }, [deadlineAt, serverTime, isPaused, pausedRemainingMs, tickSound]);

  return remainingMs;
}

export function formatDuration(ms: number | null): string {
  if (ms === null) return '--:--';
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
