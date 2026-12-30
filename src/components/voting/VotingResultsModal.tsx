import { Scale, X } from 'lucide-react';
import type { VoteStatusDTO } from '../../../shared/types.ts';
import { AvatarGlyph } from '../shared/AvatarGlyph.tsx';
import { PixelPanel, StatusTag } from '../ui/PixelUI.tsx';

export function VotingResultsModal({
  open,
  voteStatus,
  onClose,
  disableBackdropBlur = false,
  hideCloseButton = false,
  revealRemainingMs = null,
  willExile = false,
}: {
  open: boolean;
  voteStatus: VoteStatusDTO | null;
  onClose?: () => void;
  disableBackdropBlur?: boolean;
  hideCloseButton?: boolean;
  revealRemainingMs?: number | null;
  willExile?: boolean;
}) {
  if (!open || !voteStatus?.tallySummary) return null;

  const tally = voteStatus.tallySummary;
  const candidates = [...(tally.candidateResults ?? [])].sort((a, b) => {
    if (b.votes !== a.votes) return b.votes - a.votes;
    return a.seatIndex - b.seatIndex;
  });

  return (
    <div
      className={`fixed inset-0 z-50 ${
        disableBackdropBlur ? 'bg-[#0A0B0F]/86' : 'bg-[#0A0B0F]/80 backdrop-blur-[2px]'
      } flex items-center justify-center p-4 pb-safe animate-fade-in`}
      role="dialog"
      aria-modal="true"
      aria-label="Voting Results Verdict"
      onClick={(e) => {
        if (e.target === e.currentTarget && !hideCloseButton && onClose) onClose();
      }}
    >
      <PixelPanel tone="brass" className="w-full max-w-lg max-h-[85dvh] flex flex-col p-5 sm:p-6 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between gap-3 pb-3 border-b-2 border-[#464652]">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-[2px] bg-[#292A31] border border-[#464652] flex items-center justify-center text-[#D7B273] shrink-0">
              <Scale className="w-4 h-4" aria-hidden="true" />
            </span>
            <div>
              <p className="font-pixel text-[10px] uppercase tracking-wider text-[#D7B273]">
                Council Verdict · Day {tally.dayNumber ?? ''}
              </p>
              <h2 className="font-display text-xl sm:text-2xl text-[#F4ECDA] truncate">
                {tally.eliminatedPlayerName
                  ? `${tally.eliminatedPlayerName} Voted Out`
                  : tally.wasTie
                  ? 'Council Tied — No Elimination'
                  : 'No One Eliminated'}
              </h2>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {typeof revealRemainingMs === 'number' && Number.isFinite(revealRemainingMs) && (
              <StatusTag tone="brass" className="tabular-nums">
                {willExile ? 'Exile in ' : 'Closing in '}
                {Math.max(0, Math.ceil(revealRemainingMs / 1000))}s
              </StatusTag>
            )}
            {!hideCloseButton && onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close voting results"
                className="w-9 h-9 rounded-[2px] border-2 border-[#464652] bg-[#17191F] text-[#E8D9B7] flex items-center justify-center hover:border-[#B58A4A]"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        <div className="space-y-1.5 text-sm text-[#E8D9B7]">
          {tally.eliminatedPlayerName ? (
            <p>
              {tally.eliminatedPlayerName} received the majority verdict and was removed from the gathering.
            </p>
          ) : (
            <p>
              The ballots concluded without a decisive majority. Everyone remains for the night ahead.
            </p>
          )}
          {tally.revealedRoleName && (
            <p className="font-mono text-xs text-[#D7B273]">
              Revealed identity: {tally.revealedRoleName}
            </p>
          )}
        </div>

        <div className="space-y-2 pt-1">
          <p className="font-pixel text-[10px] uppercase tracking-wider text-[#A9A9B1]">
            Anonymous Ballot Tallies (Voter Identities Hidden)
          </p>
          <div className="max-h-[45dvh] overflow-y-auto overscroll-contain space-y-2 pr-1">
            {candidates.map((cand) => (
              <div
                key={cand.playerId}
                className={`px-3 py-2.5 rounded-[2px] border-2 flex items-center justify-between gap-3 ${
                  cand.isEliminated
                    ? 'bg-[#3B2226]/90 border-[#B0464E]'
                    : 'bg-[#17191F]/90 border-[#464652]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-8 h-8 rounded-[2px] bg-[#292A31] border border-[#464652] flex items-center justify-center text-[#D7B273] shrink-0">
                    <AvatarGlyph avatar={cand.avatar} className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <span className="block text-xs font-semibold text-[#F4ECDA] truncate">
                      {cand.playerName}
                    </span>
                    {cand.isEliminated && (
                      <span className="font-mono text-[10px] text-[#EE8C93]">Voted Out</span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-mono text-xs text-[#D7B273] tabular-nums">
                    {cand.votes} {cand.votes === 1 ? 'vote' : 'votes'}
                  </span>
                  {cand.isEliminated && (
                    <StatusTag tone="crimson" className="px-1.5 py-0.5">
                      Verdict
                    </StatusTag>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="pt-3 border-t-2 border-dashed border-[#464652] flex flex-wrap items-center justify-between gap-2 font-mono text-xs text-[#A9A9B1]">
          <span>Total Ballots: {tally.totalVotes}</span>
          <span>Abstentions: {tally.abstainCount}</span>
        </div>
      </PixelPanel>
    </div>
  );
}
