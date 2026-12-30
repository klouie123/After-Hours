import { useEffect, useState } from 'react';
import { AlertTriangle, Ban, Check, Lock } from 'lucide-react';
import type { PrivateActionPrompt } from '../../../shared/types.ts';
import { AvatarGlyph } from '../shared/AvatarGlyph.tsx';
import { formatDuration, useServerCountdown } from '../shared/CountdownTimer.tsx';
import { PixelButton, PixelNotice, PixelPanel, StatusTag } from '../ui/PixelUI.tsx';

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
  submissionCutoffMs = 0,
}: {
  prompt: PrivateActionPrompt;
  serverTime: number;
  isPaused: boolean;
  onSubmit: (targetId: string | null, message?: string, skip?: boolean) => Promise<boolean | void>;
  submitting: boolean;
  sharedRemainingMs?: number | null;
  submissionCutoffMs?: number;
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
  const isCutoffClosed =
    !isPaused &&
    submissionCutoffMs > 0 &&
    remainingMs !== null &&
    remainingMs > 0 &&
    remainingMs <= submissionCutoffMs;
  const isLowTime = !isPaused && remainingMs !== null && remainingMs > 0 && remainingMs <= 10000;
  const isSkipped = Boolean(prompt.skipped);
  const controlsDisabled = submitting || isPaused || isExpired || isCutoffClosed || isSkipped;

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
      <PixelPanel tone="slate" className="p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-1.5 font-pixel text-[10px] uppercase tracking-wider text-[#A9A9B1]">
              <Ban className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Private Prompt · Passed</span>
            </div>
            <h3 className="font-display text-2xl sm:text-3xl text-[#F4ECDA]">Night Action Passed</h3>
            <p className="text-xs sm:text-sm text-[#A9A9B1] leading-relaxed">
              You chose to pass on your ability tonight. This choice is final—dawn arrives when the Shared Night Countdown ends.
            </p>
          </div>
          {remainingMs !== null && (
            <div className="px-3 py-2 bg-[#17191F] border-2 border-[#464652] rounded-[2px] text-right shrink-0">
              <div className="font-pixel text-[10px] uppercase tracking-wider text-[#A9A9B1]">
                Shared Night Countdown
              </div>
              <div className="font-mono tabular-nums text-base font-semibold text-[#D7B273] mt-0.5">
                {formatDuration(remainingMs)}
              </div>
            </div>
          )}
        </div>
      </PixelPanel>
    );
  }

  return (
    <PixelPanel tone="brass" className="p-4 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5 min-w-0 flex-1">
          <div className="flex items-center gap-1.5 font-pixel text-[10px] uppercase tracking-wider text-[#D7B273]">
            <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Private Prompt · Only you see this</span>
          </div>
          <h3 className="font-display text-2xl sm:text-3xl text-[#F4ECDA]">{prompt.title}</h3>
          <p className="text-xs sm:text-sm text-[#A9A9B1] leading-relaxed">{prompt.instruction}</p>
        </div>

        {remainingMs !== null && (
          <div
            className={`px-3 py-2 rounded-[2px] border-2 text-right shrink-0 ${
              isLowTime
                ? 'bg-[#3B2226] border-[#8F353B]'
                : 'bg-[#17191F] border-[#464652]'
            }`}
            title="Shared Night Countdown"
          >
            <div className="font-pixel text-[10px] uppercase tracking-wider text-[#A9A9B1] flex items-center justify-end gap-1">
              {isLowTime && <AlertTriangle className="w-3 h-3 text-[#EE8C93] shrink-0" aria-hidden="true" />}
              <span>Shared Night Countdown</span>
            </div>
            <div
              className={`font-mono tabular-nums text-lg font-semibold mt-0.5 ${
                isLowTime ? 'text-[#EE8C93]' : 'text-[#D7B273]'
              }`}
            >
              {formatDuration(remainingMs)}
            </div>
          </div>
        )}
      </div>

      {hasPendingConfirmation && (
        <PixelNotice
          tone="success"
          icon={<Check className="w-4 h-4 text-[#8ED0A6]" aria-hidden="true" />}
        >
          <p className="font-semibold text-[#F4ECDA]">
            {confirmedTarget
              ? `Current Confirmed Target: ${confirmedTarget.name}`
              : 'Current Action Confirmed'}
          </p>
          <p className="text-[#A9A9B1] mt-0.5">
            {hasDraftChange
              ? 'New selection ready—confirm Update Target below to replace your pending choice before the Shared Night Countdown ends.'
              : 'Recorded for night resolution. You may change your selection or pass at any time until the Shared Night Countdown ends.'}
          </p>
        </PixelNotice>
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
                aria-pressed={active}
                onClick={() => setSelectedId(target.id)}
                className={`min-h-[54px] px-3 py-2.5 rounded-[2px] border-2 text-left flex items-center justify-between gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                  active
                    ? 'bg-[#3A3022] border-[#D7B273] text-[#F4ECDA]'
                    : 'bg-[#17191F] border-[#464652] text-[#E8D9B7] hover:border-[#636373]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-8 h-8 rounded-[2px] bg-[#292A31] border border-[#464652] flex items-center justify-center shrink-0 text-[#D7B273]">
                    <AvatarGlyph avatar={target.avatar} className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <span className="block text-xs font-semibold truncate">{target.name}</span>
                    {isConfirmedTarget && (
                      <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#8ED0A6]">
                        Confirmed
                      </span>
                    )}
                  </div>
                </div>
                {active && (
                  <StatusTag tone="brass" className="px-1.5 py-0.5 shrink-0">
                    <Check className="w-3 h-3" aria-hidden="true" />
                    <span className="sr-only">Selected</span>
                  </StatusTag>
                )}
              </button>
            );
          })}
        </div>
      )}

      {prompt.allowMessage && (
        <div className="space-y-1.5">
          <label htmlFor="anonymous-tip" className="font-pixel text-[10px] uppercase tracking-wider text-[#A9A9B1] block">
            Anonymous Note (max 180 characters)
          </label>
          <textarea
            id="anonymous-tip"
            value={tipMessage}
            disabled={controlsDisabled}
            onChange={(e) => setTipMessage(e.target.value.slice(0, 180))}
            rows={2}
            placeholder="Write a brief unsigned warning or clue..."
            className="w-full rounded-[2px] bg-[#17191F] border-2 border-[#464652] px-3.5 py-2.5 text-base sm:text-sm text-[#F4ECDA] placeholder:text-[#94949F] focus:border-[#D7B273] disabled:opacity-50 disabled:cursor-not-allowed"
          />
        </div>
      )}

      {(isExpired || isCutoffClosed) && (
        <PixelNotice
          tone={isCutoffClosed ? 'error' : 'brass'}
          icon={<AlertTriangle className={`w-4 h-4 ${isCutoffClosed ? 'text-[#EE8C93]' : 'text-[#D7B273]'}`} aria-hidden="true" />}
        >
          {isCutoffClosed
            ? 'Submissions closed for the final 10 seconds before dawn.'
            : 'This night action has expired or is no longer available.'}
        </PixelNotice>
      )}

      <div className="flex flex-wrap items-center gap-3 pt-1">
        <PixelButton
          variant="primary"
          size="lg"
          disabled={controlsDisabled || (prompt.requiresTarget && !selectedId) || matchesSavedChoice}
          onClick={() => {
            if (controlsDisabled || (prompt.requiresTarget && !selectedId) || matchesSavedChoice) return;
            void onSubmit(
              resolveNightActionTargetId(prompt, selectedId),
              prompt.allowMessage ? tipMessage : undefined,
              false
            );
          }}
          className="flex-1 min-w-[160px]"
        >
          {submitting
            ? 'Submitting...'
            : hasPendingConfirmation && prompt.requiresTarget
            ? 'Update Target'
            : 'Confirm Action'}
        </PixelButton>

        {prompt.allowsSkip && (
          <PixelButton
            variant="secondary"
            size="lg"
            disabled={controlsDisabled}
            onClick={() => {
              if (controlsDisabled) return;
              void onSubmit(null, undefined, true);
            }}
            className="whitespace-nowrap"
          >
            Skip Tonight
          </PixelButton>
        )}
      </div>
    </PixelPanel>
  );
}
