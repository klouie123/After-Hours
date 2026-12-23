import { useState } from 'react';
import { Check, Scale } from 'lucide-react';
import type { PublicPlayer, VoteStatusDTO } from '../../../shared/types.ts';
import { AvatarGlyph } from '../shared/AvatarGlyph.tsx';
import { formatDuration } from '../shared/CountdownTimer.tsx';

export function VotingPanel({
  players,
  self,
  voteStatus,
  remainingMs,
  isPaused,
  onVote,
  submitting,
}: {
  players: PublicPlayer[];
  self: PublicPlayer | null;
  voteStatus: VoteStatusDTO;
  remainingMs: number | null;
  isPaused: boolean;
  onVote: (targetId: string | null) => Promise<boolean | void>;
  submitting: boolean;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(voteStatus.myVoteTargetId);
  const aliveOthers = players.filter((p) => p.isAlive && p.id !== self?.id);
  const isExpired = !isPaused && remainingMs !== null && remainingMs <= 0;
  const canVote = Boolean(self?.isAlive && voteStatus.votingOpen && !isPaused && !isExpired);

  return (
    <section className="bg-[#18181D] border border-white/10 rounded-2xl p-5 md:p-6 space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-[#DFD0AE]">
            <Scale className="w-3.5 h-3.5" />
            <span>Secret Council Ballot</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums text-[#9B968B]">
              {voteStatus.votesCastCount} of {voteStatus.eligibleVotersCount} sealed
            </span>
          </div>
          <h3 className="font-display text-2xl text-[#F0EDE6]">
            {voteStatus.tallySummary
              ? voteStatus.tallySummary.eliminatedPlayerName
                ? `${voteStatus.tallySummary.eliminatedPlayerName} Eliminated`
                : voteStatus.tallySummary.wasTie
                ? 'Council Tied — No Elimination'
                : 'No Elimination'
              : 'Cast Your Vote'}
          </h3>
          {voteStatus.voteWeight > 1 && !voteStatus.tallySummary && (
            <p className="text-xs text-[#C9A45C]">
              As Mayor, your secret ballot counts twice.
            </p>
          )}
        </div>
        {remainingMs !== null && voteStatus.votingOpen && (
          <span className="font-mono tabular-nums text-sm text-[#DFD0AE] shrink-0">
            {formatDuration(remainingMs)}
          </span>
        )}
      </div>

      {voteStatus.tallySummary ? (
        <div className="pt-3 border-t border-white/10 space-y-1.5 text-sm text-[#CFCAC0]">
          {voteStatus.tallySummary.eliminatedPlayerName ? (
            <>
              <p>
                {voteStatus.tallySummary.eliminatedPlayerName} was removed from the gathering.
              </p>
              {voteStatus.tallySummary.revealedRoleName && (
                <p className="text-[#C9A45C]">
                  Revealed identity: {voteStatus.tallySummary.revealedRoleName}
                </p>
              )}
            </>
          ) : (
            <p>
              The ballots closed without a decisive verdict. Everyone remains for the coming night.
            </p>
          )}
          <p className="text-xs text-[#6F6B63] tabular-nums pt-1">
            Ballots tallied: {voteStatus.tallySummary.totalVotes} · Abstentions:{' '}
            {voteStatus.tallySummary.abstainCount}
          </p>
        </div>
      ) : !self?.isAlive ? (
        <p className="text-sm text-[#9B968B]">
          Eliminated guests observe the vote in silence. Individual ballots remain sealed.
        </p>
      ) : (
        <>
          <div className="grid grid-cols-1 min-[380px]:grid-cols-2 sm:grid-cols-3 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
            {aliveOthers.map((player) => {
              const isSelected = selectedId === player.id;
              const isSaved = voteStatus.hasVoted && voteStatus.myVoteTargetId === player.id;
              return (
                <button
                  key={player.id}
                  type="button"
                  disabled={!canVote || submitting}
                  onClick={() => {
                    if (!canVote || submitting) return;
                    setSelectedId(player.id);
                  }}
                  className={`min-h-[52px] px-3 py-2.5 rounded-xl border text-left flex items-center justify-between gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                    isSelected
                      ? 'bg-[#8B2635]/20 border-[#B83B4D] text-[#F0EDE6]'
                      : 'bg-[#121216] border-white/10 text-[#CFCAC0] hover:border-white/25'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-8 h-8 rounded-full bg-white/5 flex items-center justify-center shrink-0 text-[#DFD0AE]">
                      <AvatarGlyph avatar={player.avatar} className="w-4 h-4" />
                    </span>
                    <span className="text-xs font-medium truncate">{player.name}</span>
                  </div>
                  {isSaved && <Check className="w-3.5 h-3.5 text-[#C9A45C] shrink-0" />}
                </button>
              );
            })}
          </div>

          {isExpired && voteStatus.votingOpen && (
            <p className="text-xs text-[#DFD0AE]">
              Voting has closed — tallying ballots...
            </p>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={!canVote || submitting || !selectedId}
              onClick={() => {
                if (!canVote || submitting || !selectedId) return;
                void onVote(selectedId);
              }}
              className="flex-1 min-h-[48px] px-5 py-3 rounded-lg bg-[#8B2635] text-[#F0EDE6] font-semibold text-sm hover:bg-[#A32F40] disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
            >
              {submitting
                ? 'Sealing...'
                : voteStatus.hasVoted
                ? 'Change Secret Vote'
                : 'Seal Secret Vote'}
            </button>

            <button
              type="button"
              disabled={!canVote || submitting}
              onClick={async () => {
                if (!canVote || submitting) return;
                const ok = await onVote(null);
                if (ok) setSelectedId(null);
              }}
              className={`min-h-[48px] px-5 py-3 rounded-lg border text-sm transition-colors disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap ${
                voteStatus.hasVoted && voteStatus.myVoteTargetId === null
                  ? 'border-[#C9A45C] text-[#DFD0AE]'
                  : 'border-white/15 text-[#9B968B] hover:text-[#F0EDE6]'
              }`}
            >
              Abstain
            </button>
          </div>

          <p className="text-xs text-[#6F6B63]">
            Individual votes are never disclosed. You may update your selection until the timer expires.
          </p>
        </>
      )}
    </section>
  );
}
