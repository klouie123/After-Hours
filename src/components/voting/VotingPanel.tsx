import { useState } from 'react';
import { Check, Flame, Lock, Scale } from 'lucide-react';
import type { PublicPlayer, VoteStatusDTO } from '../../../shared/types.ts';
import { AvatarGlyph } from '../shared/AvatarGlyph.tsx';

export function VotingPanel({
  players,
  self,
  voteStatus,
  isPaused,
  onVote,
  submitting,
  imposterAllies,
}: {
  players: PublicPlayer[];
  self: PublicPlayer | null;
  voteStatus: VoteStatusDTO;
  remainingMs?: number | null;
  isPaused: boolean;
  onVote: (targetId: string | null) => Promise<boolean | void>;
  submitting: boolean;
  imposterAllies?: Array<{ id: string; roleName: string }>;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(voteStatus.myVoteTargetId);
  const aliveOthers = players.filter((p) => p.isAlive && p.id !== self?.id);
  const locked = voteStatus.hasVoted;
  const playerAbandoned = Boolean(self?.votingAbandoned);
  const canVote = Boolean(
    self?.isAlive && voteStatus.votingOpen && !isPaused && !locked && !playerAbandoned
  );
  const abandonedCount = voteStatus.abandonedVotersCount ?? 0;
  const allyRoleById = new Map(
    self?.isAlive && Array.isArray(imposterAllies)
      ? imposterAllies.map((ally) => [ally.id, ally.roleName])
      : []
  );
  const selectedAllyRole = selectedId ? allyRoleById.get(selectedId) : undefined;
  const selectedPlayer = selectedId ? aliveOthers.find((p) => p.id === selectedId) : undefined;

  return (
    <section className="bg-[#18181D] border border-white/10 rounded-2xl p-5 md:p-6 space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#DFD0AE]">
            <Scale className="w-3.5 h-3.5" />
            <span>Secret Council Ballot</span>
            {!voteStatus.tallySummary && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums text-[#9B968B]">
                  {voteStatus.votesCastCount} of {voteStatus.eligibleVotersCount} sealed
                </span>
              </>
            )}
            {abandonedCount > 0 && !voteStatus.tallySummary && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums text-[#9B968B]">
                  {abandonedCount} disconnected
                </span>
              </>
            )}
          </div>
          <h3 className="font-display text-2xl text-[#F0EDE6]">
            {voteStatus.tallySummary
              ? voteStatus.tallySummary.eliminatedPlayerName
                ? `${voteStatus.tallySummary.eliminatedPlayerName} Eliminated`
                : voteStatus.tallySummary.wasTie
                ? 'Council Tied — No Elimination'
                : 'No Elimination'
              : locked
              ? 'Ballot Sealed'
              : 'Cast Your Vote'}
          </h3>
          {voteStatus.voteWeight > 1 && !voteStatus.tallySummary && (
            <p className="text-xs text-[#C9A45C]">
              As Mayor, your secret ballot counts twice.
            </p>
          )}
        </div>
        {!voteStatus.tallySummary && (
          <span className="text-[11px] uppercase tracking-wider text-[#9B968B] shrink-0 pt-0.5">
            Untimed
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
      ) : playerAbandoned ? (
        <p className="text-sm text-[#9B968B]">
          Your voting eligibility expired while disconnected. No automatic vote or abstention was cast.
        </p>
      ) : locked ? (
        <div className="p-4 rounded-xl bg-[#121216] border border-[#C9A45C]/30 flex items-start gap-3">
          <Lock className="w-4 h-4 text-[#C9A45C] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="text-sm text-[#F0EDE6] font-medium">
              {voteStatus.myVoteTargetId === null
                ? 'You chose to abstain.'
                : `Your vote for ${
                    players.find((p) => p.id === voteStatus.myVoteTargetId)?.name ?? 'your selection'
                  } is sealed.`}
            </p>
            <p className="text-xs text-[#9B968B]">
              Votes are final and cannot be changed. Waiting for remaining eligible guests.
            </p>
          </div>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 min-[380px]:grid-cols-2 sm:grid-cols-3 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
            {aliveOthers.map((player) => {
              const isSelected = selectedId === player.id;
              const allyRoleName = allyRoleById.get(player.id);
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
                      : allyRoleName
                      ? 'bg-[#121216] border-[#8B2635]/45 text-[#CFCAC0] hover:border-[#B83B4D]/70'
                      : 'bg-[#121216] border-white/10 text-[#CFCAC0] hover:border-white/25'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-8 h-8 rounded-full bg-white/5 flex items-center justify-center shrink-0 text-[#DFD0AE]">
                      <AvatarGlyph avatar={player.avatar} className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <span className="block text-xs font-medium truncate">{player.name}</span>
                      {allyRoleName && (
                        <span className="flex items-center gap-1 text-[11px] text-[#E06C7C] truncate">
                          <Flame className="w-3 h-3 shrink-0" aria-hidden="true" />
                          <span className="truncate">Imposter Ally · {allyRoleName}</span>
                        </span>
                      )}
                    </div>
                  </div>
                  {isSelected && <Check className="w-3.5 h-3.5 text-[#C9A45C] shrink-0" />}
                </button>
              );
            })}
          </div>

          {selectedAllyRole && selectedPlayer && (
            <p className="text-xs text-[#E06C7C]">
              {selectedPlayer.name} is an Imposter ally ({selectedAllyRole}). You may still seal this vote if intentional.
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
              {submitting ? 'Sealing...' : 'Seal Final Vote'}
            </button>

            <button
              type="button"
              disabled={!canVote || submitting}
              onClick={async () => {
                if (!canVote || submitting) return;
                const ok = await onVote(null);
                if (ok) setSelectedId(null);
              }}
              className="min-h-[48px] px-5 py-3 rounded-lg border border-white/15 text-[#9B968B] hover:text-[#F0EDE6] text-sm transition-colors disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
            >
              Abstain
            </button>
          </div>

          <p className="text-xs text-[#6F6B63]">
            Individual votes are never disclosed. Once sealed, your ballot cannot be changed.
          </p>
        </>
      )}
    </section>
  );
}
