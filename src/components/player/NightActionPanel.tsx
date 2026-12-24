import { useState } from 'react';
import { Check, Lock } from 'lucide-react';
import type { PrivateActionPrompt } from '../../../shared/types.ts';
import { AvatarGlyph } from '../shared/AvatarGlyph.tsx';
import { formatDuration, useServerCountdown } from '../shared/CountdownTimer.tsx';

export function resolveNightActionTargetId(
  prompt: Pick<PrivateActionPrompt, 'requiresTarget'>,
  selectedId: string | null
): string | null {
  return prompt.requiresTarget ? selectedId : null;
}

export function NightActionPanel({
  prompt,
  serverTime,
  isPaused,
  onSubmit,
  submitting,
}: {
  prompt: PrivateActionPrompt;
  serverTime: number;
  isPaused: boolean;
  onSubmit: (targetId: string | null, message?: string, skip?: boolean) => Promise<boolean | void>;
  submitting: boolean;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tipMessage, setTipMessage] = useState('');
  const remainingMs = useServerCountdown(prompt.deadlineAt, serverTime, isPaused, null, false);
  const isExpired = !isPaused && remainingMs !== null && remainingMs <= 0;
  const controlsDisabled = submitting || isPaused || isExpired;

  if (prompt.submitted) {
    return (
      <div className="bg-[#18181D] border border-[#C9A45C]/30 rounded-2xl p-6 text-center space-y-2">
        <div className="w-10 h-10 rounded-full bg-[#C9A45C]/15 text-[#C9A45C] flex items-center justify-center mx-auto">
          <Check className="w-5 h-5" />
        </div>
        <h3 className="font-display text-2xl text-[#F0EDE6]">Decision Sealed</h3>
        <p className="text-xs text-[#9B968B] leading-relaxed max-w-sm mx-auto">
          Your private choice is recorded. Dawn arrives when the shared night timer ends—do not react out loud.
        </p>
        {remainingMs !== null && (
          <p className="font-mono tabular-nums text-xs text-[#DFD0AE] pt-1">
            {formatDuration(remainingMs)} remaining
          </p>
        )}
      </div>
    );
  }

  return (
    <section className="bg-[#18181D] border border-[#C9A45C]/40 rounded-2xl p-5 md:p-6 space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-xs text-[#C9A45C]">
            <Lock className="w-3.5 h-3.5" />
            <span>Private Prompt · Only you see this</span>
          </div>
          <h3 className="font-display text-2xl md:text-3xl text-[#F0EDE6]">{prompt.title}</h3>
          <p className="text-xs md:text-sm text-[#9B968B] leading-relaxed">{prompt.instruction}</p>
        </div>
        {remainingMs !== null && (
          <div className="font-mono tabular-nums text-sm text-[#DFD0AE] shrink-0" title="Shared night timer">
            {formatDuration(remainingMs)}
          </div>
        )}
      </div>

      {prompt.requiresTarget && (
        <div className="grid grid-cols-1 min-[380px]:grid-cols-2 sm:grid-cols-3 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
          {prompt.eligibleTargets.map((target) => {
            const active = selectedId === target.id;
            return (
              <button
                key={target.id}
                type="button"
                disabled={controlsDisabled}
                onClick={() => setSelectedId(target.id)}
                className={`min-h-[52px] px-3 py-2.5 rounded-xl border text-left flex items-center gap-2.5 transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                  active
                    ? 'bg-[#C9A45C]/15 border-[#C9A45C] text-[#F0EDE6]'
                    : 'bg-[#121216] border-white/10 text-[#CFCAC0] hover:border-white/25'
                }`}
              >
                <span className="w-8 h-8 rounded-full bg-white/5 flex items-center justify-center shrink-0 text-[#DFD0AE]">
                  <AvatarGlyph avatar={target.avatar} className="w-4 h-4" />
                </span>
                <span className="text-xs font-medium truncate">{target.name}</span>
              </button>
            );
          })}
        </div>
      )}

      {prompt.allowMessage && (
        <div className="space-y-1.5">
          <label htmlFor="anonymous-tip" className="text-xs text-[#9B968B]">
            Anonymous Note (max 180 characters)
          </label>
          <textarea
            id="anonymous-tip"
            value={tipMessage}
            disabled={controlsDisabled}
            onChange={(e) => setTipMessage(e.target.value.slice(0, 180))}
            rows={2}
            placeholder="Write a brief unsigned warning or clue..."
            className="w-full rounded-xl bg-[#121216] border border-white/10 px-3.5 py-2.5 text-base sm:text-sm text-[#F0EDE6] placeholder:text-[#6F6B63] focus:outline-none focus:border-[#C9A45C] disabled:opacity-50 disabled:cursor-not-allowed"
          />
        </div>
      )}

      {isExpired && (
        <p className="text-xs text-[#DFD0AE]">
          This night action has expired or is no longer available.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3 pt-1">
        <button
          type="button"
          disabled={controlsDisabled || (prompt.requiresTarget && !selectedId)}
          onClick={() => {
            if (controlsDisabled || (prompt.requiresTarget && !selectedId)) return;
            void onSubmit(
              resolveNightActionTargetId(prompt, selectedId),
              prompt.allowMessage ? tipMessage : undefined,
              false
            );
          }}
          className="flex-1 min-h-[48px] px-5 py-3 rounded-lg bg-[#C9A45C] text-[#0A0A0C] font-semibold text-sm hover:bg-[#DFD0AE] disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
        >
          {submitting ? 'Submitting...' : 'Confirm Action'}
        </button>

        {prompt.allowsSkip && (
          <button
            type="button"
            disabled={controlsDisabled}
            onClick={() => {
              if (controlsDisabled) return;
              void onSubmit(null, undefined, true);
            }}
            className="min-h-[48px] px-5 py-3 rounded-lg border border-white/15 text-[#CFCAC0] text-sm hover:text-[#F0EDE6] hover:border-white/30 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
          >
            Skip Tonight
          </button>
        )}
      </div>
    </section>
  );
}
