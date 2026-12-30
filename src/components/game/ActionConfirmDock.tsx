import { AlertTriangle, Ban, Check, Flame, Lock, Scale } from 'lucide-react';
import type { PrivateActionPrompt, PublicPlayer, VoteStatusDTO } from '../../../shared/types.ts';
import { resolveNightActionTargetId } from '../player/NightActionPanel.tsx';
import { PixelButton, PixelNotice } from '../ui/PixelUI.tsx';

export interface StagedSubmissionGuardInput {
  prompt: Pick<
    PrivateActionPrompt,
    'requiresTarget' | 'submitted' | 'skipped' | 'submittedTargetId' | 'allowMessage' | 'submittedMessage'
  >;
  stagedTargetId: string | null;
  tipMessage: string;
  submitting: boolean;
  isPaused: boolean;
  isExpired: boolean;
}

/**
 * Pure helper guaranteeing server-confirmed state vs draft changes never auto-submit
 * and confirm buttons unlock ONLY when explicit valid action changes exist.
 */
export function resolveNightDockActionState({
  prompt,
  stagedTargetId,
  tipMessage,
  submitting,
  isPaused,
  isExpired,
}: StagedSubmissionGuardInput) {
  const isSkipped = Boolean(prompt.skipped);
  const hasPendingConfirmation = Boolean(prompt.submitted && !isSkipped);
  const normalizedTip = tipMessage.trim();
  const normalizedSavedTip = (prompt.submittedMessage ?? '').trim();

  const matchesSavedChoice =
    hasPendingConfirmation &&
    (prompt.requiresTarget
      ? stagedTargetId === (prompt.submittedTargetId ?? null) &&
        (!prompt.allowMessage || normalizedTip === normalizedSavedTip)
      : true);

  const controlsDisabled = submitting || isPaused || isExpired || isSkipped;
  const canConfirm =
    !controlsDisabled &&
    (!prompt.requiresTarget || Boolean(stagedTargetId)) &&
    !matchesSavedChoice;

  const confirmLabel = submitting
    ? 'Submitting...'
    : hasPendingConfirmation && prompt.requiresTarget
    ? 'Update Target'
    : 'Confirm Action';

  return {
    isSkipped,
    hasPendingConfirmation,
    matchesSavedChoice,
    controlsDisabled,
    canConfirm,
    confirmLabel,
  };
}

export function ActionConfirmDock({
  prompt,
  stagedTargetId,
  tipMessage,
  onChangeTipMessage,
  pendingSkipConfirm,
  onRequestSkipConfirm,
  onCancelSkipConfirm,
  onConfirmNightAction,
  onConfirmSkipTonight,
  voteStatus,
  self,
  players,
  stagedVoteTargetId,
  pendingAbstainConfirm,
  onRequestAbstainConfirm,
  onCancelAbstainConfirm,
  onConfirmVote,
  imposterAllies,
  remainingMs,
  isPaused,
  submitting,
  feedbackMessage,
  nightAllyWarning,
  submissionClosed = false,
}: {
  prompt: PrivateActionPrompt | null;
  stagedTargetId: string | null;
  tipMessage: string;
  onChangeTipMessage: (val: string) => void;
  pendingSkipConfirm: boolean;
  onRequestSkipConfirm: () => void;
  onCancelSkipConfirm: () => void;
  onConfirmNightAction: (targetId: string | null, message?: string) => Promise<boolean>;
  onConfirmSkipTonight: () => Promise<boolean>;
  voteStatus: VoteStatusDTO | null;
  self: PublicPlayer | null;
  players: PublicPlayer[];
  stagedVoteTargetId: string | null;
  pendingAbstainConfirm: boolean;
  onRequestAbstainConfirm: () => void;
  onCancelAbstainConfirm: () => void;
  onConfirmVote: (targetId: string | null) => Promise<boolean>;
  imposterAllies?: Array<{ id: string; roleName: string }>;
  remainingMs: number | null;
  isPaused: boolean;
  submitting: boolean;
  feedbackMessage?: string | null;
  nightAllyWarning?: string | null;
  submissionClosed?: boolean;
}) {
  // Priority 1: Night Action prompt
  if (prompt) {
    const isExpired = !isPaused && remainingMs !== null && remainingMs <= 0;
    const isCutoffClosed = Boolean(submissionClosed && !isPaused && !isExpired);
    const guard = resolveNightDockActionState({
      prompt,
      stagedTargetId,
      tipMessage,
      submitting,
      isPaused,
      isExpired: isExpired || isCutoffClosed,
    });

    const stagedPlayer = stagedTargetId
      ? prompt.eligibleTargets.find((t) => t.id === stagedTargetId) ?? null
      : null;
    const confirmedPlayer =
      guard.hasPendingConfirmation && prompt.submittedTargetId
        ? prompt.eligibleTargets.find((t) => t.id === prompt.submittedTargetId) ?? null
        : null;

    if (guard.isSkipped) {
      return (
        <section
          data-confirm-dock="night-skipped"
          className="rounded-[2px] border-2 border-[#464652] bg-[#1C1E25] px-3 py-2 space-y-1"
          aria-live="polite"
        >
          <div className="flex items-center gap-1.5 font-pixel text-[10px] uppercase tracking-wider text-[#A9A9B1]">
            <Ban className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Night Action Passed</span>
          </div>
          <p className="text-xs text-[#A9A9B1]">
            Final for tonight. Dawn opens when the Shared Night Countdown finishes.
          </p>
        </section>
      );
    }

    if (pendingSkipConfirm) {
      return (
        <section
          data-confirm-dock="night-skip-confirm"
          className="rounded-[2px] border-2 border-[#8F353B] bg-[#2B1D20] px-3 py-2.5 space-y-2"
          aria-live="polite"
        >
          <div className="space-y-0.5">
            <p className="font-pixel text-[10px] uppercase tracking-wider text-[#EE8C93]">
              Final Choice · Skip Tonight
            </p>
            <p className="text-xs text-[#F4ECDA]">
              Pass on {prompt.title} tonight? Passing is final until dawn.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <PixelButton
              variant="danger"
              size="sm"
              disabled={guard.controlsDisabled}
              onClick={() => void onConfirmSkipTonight()}
              className="flex-1 min-h-[42px]"
            >
              {submitting ? 'Passing...' : 'Confirm Skip Tonight'}
            </PixelButton>
            <PixelButton
              variant="secondary"
              size="sm"
              disabled={submitting}
              onClick={onCancelSkipConfirm}
              className="min-h-[42px]"
            >
              Cancel
            </PixelButton>
          </div>
        </section>
      );
    }

    return (
      <section
        data-confirm-dock="night-action"
        className="rounded-[2px] border-2 border-[#B58A4A] bg-[#212229] px-3 py-2 space-y-2"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="min-w-0 flex-1" aria-live="polite">
            {guard.hasPendingConfirmation ? (
              <p className="text-[#8ED0A6] font-medium truncate flex items-center gap-1">
                <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {confirmedPlayer
                    ? `Confirmed: ${confirmedPlayer.name}`
                    : 'Confirmed Action'}
                  {stagedPlayer && stagedPlayer.id !== confirmedPlayer?.id
                    ? ` -> Staged: ${stagedPlayer.name}`
                    : ''}
                </span>
              </p>
            ) : stagedPlayer ? (
              <p className="text-[#F4ECDA] font-medium truncate">
                Staged Target: <span className="text-[#D7B273]">{stagedPlayer.name}</span>
              </p>
            ) : (
              <p className="text-[#A9A9B1] truncate">
                {prompt.requiresTarget
                  ? 'Tap card to select target or drag onto a guest.'
                  : 'Ready — confirm action when set.'}
              </p>
            )}
            {feedbackMessage && (
              <p className="font-mono text-[10px] text-[#EE8C93] truncate mt-0.5">
                {feedbackMessage}
              </p>
            )}
          </div>
        </div>

        {nightAllyWarning && (
          <div className="flex items-center gap-1.5 px-2 py-1 rounded-[2px] bg-[#3B2226] border border-[#8F353B] text-[11px] text-[#EE8C93]">
            <Flame className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{nightAllyWarning}</span>
          </div>
        )}

        {prompt.allowMessage && (
          <textarea
            id="mobile-anonymous-tip"
            aria-label="Anonymous Note (max 180 characters)"
            value={tipMessage}
            disabled={guard.controlsDisabled}
            onChange={(e) => onChangeTipMessage(e.target.value.slice(0, 180))}
            rows={1}
            placeholder="Optional unsigned warning (180 chars)..."
            className="w-full rounded-[2px] bg-[#17191F] border-2 border-[#464652] px-2.5 py-1.5 text-base sm:text-sm text-[#F4ECDA] placeholder:text-[#94949F] focus:border-[#D7B273] disabled:opacity-50"
          />
        )}

        {(isExpired || isCutoffClosed) && (
          <PixelNotice
            tone={isCutoffClosed ? 'error' : 'brass'}
            icon={<AlertTriangle className={`w-3.5 h-3.5 ${isCutoffClosed ? 'text-[#EE8C93]' : 'text-[#D7B273]'}`} aria-hidden="true" />}
          >
            {isCutoffClosed ? 'Final 10s — Submissions closed' : 'Night window closing...'}
          </PixelNotice>
        )}

        <div className="flex items-center gap-2">
          <PixelButton
            variant="primary"
            size="sm"
            disabled={!guard.canConfirm}
            onClick={() => {
              if (!guard.canConfirm) return;
              void onConfirmNightAction(
                resolveNightActionTargetId(prompt, stagedTargetId),
                prompt.allowMessage ? tipMessage : undefined
              );
            }}
            className="flex-1 min-h-[42px]"
          >
            {guard.confirmLabel}
          </PixelButton>
          {prompt.allowsSkip && (
            <PixelButton
              variant="secondary"
              size="sm"
              disabled={guard.controlsDisabled}
              onClick={onRequestSkipConfirm}
              className="min-h-[42px] whitespace-nowrap"
            >
              Skip
            </PixelButton>
          )}
        </div>
      </section>
    );
  }

  // Priority 2: Voting / Execution status dock
  if (voteStatus) {
    const locked = voteStatus.hasVoted;
    const abandoned = Boolean(self?.votingAbandoned);
    const canVote = Boolean(
      self?.isAlive && voteStatus.votingOpen && !isPaused && !locked && !abandoned
    );

    if (voteStatus.tallySummary) {
      return (
        <section
          data-confirm-dock="vote-tally"
          className="rounded-[2px] border-2 border-[#B58A4A] bg-[#212229] px-3 py-2 space-y-1"
          aria-live="polite"
        >
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[#F4ECDA] flex items-center gap-1.5">
              <Scale className="w-3.5 h-3.5 text-[#D7B273] shrink-0" aria-hidden="true" />
              {voteStatus.tallySummary.eliminatedPlayerName
                ? `${voteStatus.tallySummary.eliminatedPlayerName} Eliminated`
                : voteStatus.tallySummary.wasTie
                ? 'Council Tied — No Elimination'
                : 'No Elimination'}
            </span>
            <span className="font-mono text-[10px] text-[#A9A9B1] tabular-nums">
              {voteStatus.tallySummary.totalVotes} votes · {voteStatus.tallySummary.abstainCount} abst.
            </span>
          </div>
          {voteStatus.tallySummary.revealedRoleName && (
            <p className="font-mono text-[11px] text-[#D7B273]">
              Revealed role: {voteStatus.tallySummary.revealedRoleName}
            </p>
          )}
        </section>
      );
    }

    if (!self?.isAlive) {
      return (
        <section
          data-confirm-dock="vote-observer"
          className="rounded-[2px] border-2 border-[#464652] bg-[#1C1E25] px-3 py-2"
        >
          <p className="text-xs text-[#A9A9B1]">
            Eliminated guests observe voting in silence.
          </p>
        </section>
      );
    }

    if (abandoned) {
      return (
        <section
          data-confirm-dock="vote-abandoned"
          className="rounded-[2px] border-2 border-[#8F353B] bg-[#3B2226] px-3 py-2"
        >
          <p className="text-xs text-[#EE8C93]">
            Voting eligibility expired while disconnected.
          </p>
        </section>
      );
    }

    if (locked) {
      const targetName = voteStatus.myVoteTargetId
        ? players.find((p) => p.id === voteStatus.myVoteTargetId)?.name ?? 'your selection'
        : null;
      return (
        <section
          data-confirm-dock="vote-sealed"
          className="rounded-[2px] border-2 border-[#5F9E78] bg-[#213329] px-3 py-2 space-y-0.5"
          aria-live="polite"
        >
          <p className="text-xs font-semibold text-[#F4ECDA] flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-[#8ED0A6] shrink-0" aria-hidden="true" />
            <span>
              {targetName ? `Vote sealed for ${targetName}` : 'Abstention sealed'}
            </span>
          </p>
          <p className="font-mono text-[10px] text-[#A9A9B1] tabular-nums">
            {voteStatus.votesCastCount} of {voteStatus.eligibleVotersCount} sealed · Votes are final.
          </p>
        </section>
      );
    }

    if (pendingAbstainConfirm) {
      return (
        <section
          data-confirm-dock="vote-abstain-confirm"
          className="rounded-[2px] border-2 border-[#464652] bg-[#23252C] px-3 py-2.5 space-y-2"
          aria-live="polite"
        >
          <p className="text-xs text-[#F4ECDA]">
            Seal an abstention? Your ballot cannot be changed once cast.
          </p>
          <div className="flex items-center gap-2">
            <PixelButton
              variant="secondary"
              size="sm"
              disabled={!canVote || submitting}
              onClick={() => void onConfirmVote(null)}
              className="flex-1 min-h-[42px]"
            >
              {submitting ? 'Sealing...' : 'Confirm Abstain'}
            </PixelButton>
            <PixelButton
              variant="ghost"
              size="sm"
              disabled={submitting}
              onClick={onCancelAbstainConfirm}
              className="min-h-[42px]"
            >
              Cancel
            </PixelButton>
          </div>
        </section>
      );
    }

    const selectedSuspect = stagedVoteTargetId
      ? players.find((p) => p.id === stagedVoteTargetId && p.isAlive && p.id !== self.id) ?? null
      : null;
    const allyRoleName =
      self.isAlive && Array.isArray(imposterAllies) && selectedSuspect
        ? imposterAllies.find((a) => a.id === selectedSuspect.id)?.roleName
        : undefined;

    return (
      <section
        data-confirm-dock="vote-active"
        className="rounded-[2px] border-2 border-[#8F353B] bg-[#211B1F] px-3 py-2 space-y-2"
      >
        <div className="flex items-center justify-between gap-2 text-xs" aria-live="polite">
          <span className="truncate font-medium text-[#F4ECDA]">
            {selectedSuspect ? (
              <>
                Suspect: <span className="text-[#EE8C93]">{selectedSuspect.name}</span>
              </>
            ) : (
              <span className="text-[#A9A9B1]">Drag Council Ballot or tap a guest.</span>
            )}
          </span>
          <span className="font-mono text-[10px] text-[#A9A9B1] tabular-nums shrink-0">
            {voteStatus.votesCastCount}/{voteStatus.eligibleVotersCount}
          </span>
        </div>

        {allyRoleName && selectedSuspect && (
          <div className="flex items-center gap-1.5 px-2 py-1 rounded-[2px] bg-[#3B2226] border border-[#8F353B] text-[11px] text-[#EE8C93]">
            <Flame className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">
              {selectedSuspect.name} is an Imposter ally ({allyRoleName}).
            </span>
          </div>
        )}

        {feedbackMessage && (
          <p className="font-mono text-[10px] text-[#EE8C93] truncate">{feedbackMessage}</p>
        )}

        <div className="flex items-center gap-2">
          <PixelButton
            variant="danger"
            size="sm"
            disabled={!canVote || submitting || !selectedSuspect}
            onClick={() => {
              if (!canVote || submitting || !selectedSuspect) return;
              void onConfirmVote(selectedSuspect.id);
            }}
            className="flex-1 min-h-[42px]"
          >
            {submitting ? 'Sealing...' : 'Seal Final Vote'}
          </PixelButton>
          <PixelButton
            variant="secondary"
            size="sm"
            disabled={!canVote || submitting}
            onClick={onRequestAbstainConfirm}
            className="min-h-[42px] whitespace-nowrap"
          >
            Abstain
          </PixelButton>
        </div>
      </section>
    );
  }

  if (feedbackMessage) {
    return (
      <section
        data-confirm-dock="feedback"
        className="rounded-[2px] border-2 border-[#464652] bg-[#1C1E25] px-3 py-1.5"
        aria-live="polite"
      >
        <p className="font-mono text-[11px] text-[#D7B273] truncate">{feedbackMessage}</p>
      </section>
    );
  }

  return null;
}
