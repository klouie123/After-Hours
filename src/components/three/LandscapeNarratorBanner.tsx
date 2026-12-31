import { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type { PublicNarratorEvent } from '../../../shared/types.ts';

/**
 * Non-blocking compact floating subtitle bar for the 3D Landscape HUD.
 * Keeps center 3D world open (>70% unobstructed) instead of rendering a towering narrator card.
 * Zero compositor blur filters, zero continuous pulse animations, and safe under `prefers-reduced-motion`.
 */
export function LandscapeNarratorBanner({
  event,
  captionsEnabled,
  isPaused,
}: {
  event: PublicNarratorEvent;
  captionsEnabled: boolean;
  isPaused: boolean;
}) {
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    setExpanded(false);
  }, [event.id]);

  if (isPaused || !captionsEnabled) return null;

  const primaryLine = event.lines[0] ?? '';
  const hasMoreLines = event.lines.length > 1;

  return (
    <div
      role="status"
      aria-live="polite"
      data-landscape-narrator-bar="true"
      className="fixed top-[3.65rem] left-1/2 -translate-x-1/2 z-20 w-[min(32rem,calc(100vw-13rem))] max-w-[92vw] pointer-events-none"
    >
      <div className="rounded-[2px] border border-[#7C5F34] bg-[#101217]/88 px-3 py-1.5 text-center shadow-[0_3px_0_rgba(10,11,15,0.65)] pointer-events-auto">
        <div className="flex items-center justify-center gap-2">
          <span className="font-pixel text-[9px] uppercase tracking-wider text-[#D7B273] truncate">
            {event.title}
          </span>
          {hasMoreLines && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
              aria-label={expanded ? 'Collapse narration' : 'Expand narration'}
              className="min-w-[44px] min-h-[44px] rounded-[2px] border border-[#464652] bg-[#1E2027] text-[#D7B273] flex items-center justify-center shrink-0"
            >
              {expanded ? (
                <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </button>
          )}
        </div>
        {primaryLine && (
          <p className="text-[11px] sm:text-xs text-[#F4ECDA] leading-snug line-clamp-2 mt-0.5">
            {primaryLine}
          </p>
        )}
        {expanded && event.lines.length > 1 && (
          <div className="mt-1 pt-1 border-t border-[#3C3D48] space-y-0.5">
            {event.lines.slice(1).map((line, i) => (
              <p key={i} className="text-[11px] text-[#E8D9B7] leading-snug">
                {line}
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
