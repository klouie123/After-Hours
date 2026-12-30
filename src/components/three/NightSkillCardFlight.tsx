import { Ban, Check, Lock, Sparkles, X } from 'lucide-react';
import { useEffect, useState } from 'react';

export interface SkillCardFlightState {
  seq: number;
  title: string;
  kind: 'primary' | 'skip';
  status: 'pending' | 'confirmed' | 'rejected';
}

/**
 * Lightweight 3D-only night skill card flight animation overlay.
 * - Raises the selected/confirmed card from the deck toward the sleeping character.
 * - Final `"Confirmed"` / `"Passed"` seal renders ONLY after the server responds `ok: true`.
 * - Rejections immediately cancel and display a brief error state without showing success.
 * - No glass blur filters; honors `prefers-reduced-motion: reduce`; zero WebSocket traffic.
 */
export function NightSkillCardFlight({
  flight,
  onClear,
}: {
  flight: SkillCardFlightState | null;
  onClear: (seq: number) => void;
}) {
  const [phase, setPhase] = useState<'launch' | 'arrived'>('launch');
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    return undefined;
  }, []);

  useEffect(() => {
    if (!flight) return;
    if (reducedMotion || flight.status !== 'pending') {
      setPhase('arrived');
    } else {
      setPhase('launch');
      const raf = requestAnimationFrame(() => setPhase('arrived'));
      return () => cancelAnimationFrame(raf);
    }
  }, [flight, reducedMotion]);

  useEffect(() => {
    if (!flight) return;
    if (flight.status === 'confirmed' || flight.status === 'rejected') {
      const delay = reducedMotion ? 750 : 1250;
      const timer = window.setTimeout(() => onClear(flight.seq), delay);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [flight, onClear, reducedMotion]);

  if (!flight) return null;

  const isSkip = flight.kind === 'skip';
  const isConfirmed = flight.status === 'confirmed';
  const isRejected = flight.status === 'rejected';

  const borderClass = isRejected
    ? 'border-[#8F353B] bg-[#311A1E] text-[#EE8C93]'
    : isConfirmed
    ? isSkip
      ? 'border-[#8A8F9C] bg-[#242730] text-[#E3E5EC]'
      : 'border-[#5F9E78] bg-[#1E2E24] text-[#8ED0A6]'
    : 'border-[#D7B273] bg-[#231F1B] text-[#F4ECDA]';

  const motionClass = reducedMotion
    ? 'opacity-100 scale-100 translate-y-0'
    : phase === 'launch'
    ? 'opacity-90 translate-y-24 scale-90'
    : isRejected
    ? 'opacity-95 translate-y-4 scale-95'
    : isConfirmed
    ? 'opacity-100 -translate-y-4 scale-105'
    : 'opacity-95 -translate-y-2 scale-100';

  return (
    <div
      data-skill-card-flight={flight.status}
      aria-live="polite"
      className="fixed inset-x-0 top-1/3 z-30 flex justify-center pointer-events-none select-none px-4"
    >
      <div
        className={`flex items-center gap-2.5 px-4 py-2.5 rounded-[2px] border-2 shadow-lg transition-all duration-300 ease-out ${borderClass} ${motionClass}`}
      >
        <span className="shrink-0">
          {isRejected ? (
            <X className="w-4 h-4 text-[#EE8C93]" aria-hidden="true" />
          ) : isConfirmed ? (
            isSkip ? (
              <Ban className="w-4 h-4 text-[#E3E5EC]" aria-hidden="true" />
            ) : (
              <Check className="w-4 h-4 text-[#8ED0A6]" aria-hidden="true" />
            )
          ) : (
            <Sparkles className="w-4 h-4 text-[#D7B273]" aria-hidden="true" />
          )}
        </span>
        <div className="min-w-0">
          <div className="font-pixel text-[10px] uppercase tracking-wider truncate">
            {isRejected
              ? 'Action Rejected'
              : isConfirmed
              ? isSkip
                ? 'Night Passed'
                : 'Confirmed'
              : isSkip
              ? 'Sending Pass...'
              : 'Sealing Card...'}
          </div>
          <div className="text-xs font-medium text-[#F4ECDA] truncate max-w-[200px]">
            {flight.title}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Crisp non-blurred status badge rendered over the 3D Night Actions UI once the final 10-second cutoff closes.
 */
export function NightCutoffClosedBanner({ remainingLabel }: { remainingLabel?: string }) {
  return (
    <div
      data-night-cutoff-closed="true"
      aria-live="polite"
      className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-[2px] border-2 border-[#8F353B] bg-[#2B1D20] text-[#EE8C93]"
    >
      <span className="flex items-center gap-1.5 font-pixel text-[10px] uppercase tracking-wider">
        <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>Submissions Closed · Final 10s</span>
      </span>
      {remainingLabel && (
        <span className="font-mono text-xs tabular-nums text-[#F4ECDA] shrink-0">
          {remainingLabel}
        </span>
      )}
    </div>
  );
}
