import { useEffect, useState } from 'react';
import { Ban, Check, Lock } from 'lucide-react';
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
  sharedRemainingMs,
}: {
  prompt: PrivateActionPrompt;
  serverTime: number;
  isPaused: boolean;
  onSubmit: (targetId: string | null, message?: string, skip?: boolean) => Promise<boolean | void>;
  submitting: boolean;
  sharedRemainingMs?: number | null;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(prompt.submittedTargetId ?? null);
  const [tipMessage, setTipMessage] = useState(prompt.submittedMessage ?? '');

  useEffect(() => {
    setSelectedId(prompt.submittedTargetId ?? null);
    setTipMessage(prompt.submittedMessage ?? '');
  }, [prompt.promptId, prompt.submittedTargetId, prompt.submittedMessage]);

  // GamePage supplies the single Shared Night Countdown (`sharedRemainingMs`).
  // Only fall back to useServerCountdown when rendered standalone outside GamePage.
  const fallbackRemainingMs = useServerCountdown(
    sharedRemainingMs === undefined ? prompt.deadlineAt : null,
    serverTime,
    isPaused,
    null,
    false
  );
  const remainingMs = sharedRemainingMs !== undefined ? sharedRemainingMs : fallbackRemainingMs;
  const isExpired = !isPaused && remainingMs !== null && remainingMs <= 0;
  const isSkipped = Boolean(prompt.skipped);
  const controlsDisabled = submitting || isPaused || isExpired || isSkipped;

  const hasPendingConfirmation = Boolean(prompt.submitted && !isSkipped);
  const confirmedTarget = hasPendingConfirmation && prompt.submittedTargetId
    ? prompt.eligibleTargets.find((target) => target.id === prompt.submittedTargetId) ?? null
    : null;

  const normalizedTip = tipMessage.trim();
  const normalizedSavedTip = (prompt.submittedMessage ?? '').trim();
  const matchesSavedChoice =
    hasPendingConfirmation &&
    (prompt.requiresTarget
      ? selectedId === (prompt.submittedTargetId ?? null) &&
        (!prompt.allowMessage || normalizedTip === normalizedSavedTip)
      : true);

  const hasDraftChange =
    hasPendingConfirmation &&
    prompt.requiresTarget &&
    (selectedId !== (prompt.submittedTargetId ?? null) ||
      (prompt.allowMessage && normalizedTip !== normalizedSavedTip));

  if (isSkipped) {
    return (
      <section className="bg-[#18181D] border border-white/15 rounded-2xl p-5 md:p-6 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-1.5 text-xs text-[#9B968B]">
              <Ban className="w-3.5 h-3.5" />
              <span>Private Prompt · Night Action Passed</span>
            </div>
            <h3 className="font-display text-2xl md:text-3xl text-[#F0EDE6]">Night Action Passed</h3>
            <p className="text-xs md:text-sm text-[#9B968B] leading-relaxed">
              You chose to pass on your ability tonight. This choice is final—dawn arrives when the Shared Night Countdown ends.
            </p>
          </div>
          {remainingMs !== null && (
            <div className="text-right shrink-0">
              <div className="text-[11px] uppercase tracking-wider text-[#9B968B]">
                Shared Night Countdown
              </div>
              <div className="font-mono tabular-nums text-base text-[#DFD0AE]">
                {formatDuration(remainingMs)}
              </div>
            </div>
          )}
        </div>
      </section>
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
          <div className="text-right shrink-0" title="Shared Night Countdown">
            <div className="text-[11px] uppercase tracking-wider text-[#9B968B]">
              Shared Night Countdown
            </div>
            <div className="font-mono tabular-nums text-base text-[#DFD0AE]">
              {formatDuration(remainingMs)}
            </div>
          </div>
        )}
      </div>

      {hasPendingConfirmation && (
        <div className="rounded-xl bg-[#121216] border border-[#C9A45C]/35 px-4 py-3 flex items-start gap-3">
          <span className="w-6 h-6 rounded-lg bg-[#C9A45C]/15 text-[#C9A45C] flex items-center justify-center shrink-0 mt-0.5">
            <Check className="w-3.5 h-3.5" />
          </span>
          <div className="min-w-0 space-y-0.5">
            <p className="text-xs font-medium text-[#F0EDE6]">
              {confirmedTarget
                ? `Current Confirmed Target: ${confirmedTarget.name}`
                : 'Current Action Confirmed'}
            </p>
            <p className="text-xs text-[#9B968B] leading-relaxed">
              {hasDraftChange
                ? 'New selection ready—confirm Update Target below to replace your pending choice before the Shared Night Countdown ends.'
                : 'Recorded for night resolution. You may change your selection or pass at any time until the Shared Night Countdown ends.'}
            </p>
          </div>
        </div>
      )}

      {prompt.requiresTarget && (
        <div className="grid grid-cols-1 min-[380px]:grid-cols-2 sm:grid-cols-3 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
          {prompt.eligibleTargets.map((target) => {
            const active = selectedId === target.id;
            const isConfirmedTarget = hasPendingConfirmation && prompt.submittedTargetId === target.id;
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
                <div className="min-w-0 flex-1">
                  <span className="block text-xs font-medium truncate">{target.name}</span>
                  {isConfirmedTarget && (
                    <span className="block text-[10px] text-[#C9A45C] truncate">Confirmed</span>
                  )}
                </div>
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
          disabled={controlsDisabled || (prompt.requiresTarget && !selectedId) || matchesSavedChoice}
          onClick={() => {
            if (controlsDisabled || (prompt.requiresTarget && !selectedId) || matchesSavedChoice) return;
            void onSubmit(
              resolveNightActionTargetId(prompt, selectedId),
              prompt.allowMessage ? tipMessage : undefined,
              false
            );
          }}
          className="flex-1 min-h-[48px] px-5 py-3 rounded-lg bg-[#C9A45C] text-[#0A0A0C] font-semibold text-sm hover:bg-[#DFD0AE] disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
        >
          {submitting
            ? 'Submitting...'
            : hasPendingConfirmation && prompt.requiresTarget
            ? 'Update Target'
            : 'Confirm Action'}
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
