import { useState } from 'react';
import { Check, Flame, Lock, Scale, AlertTriangle } from 'lucide-react';
import type { PublicPlayer, VoteStatusDTO } from '../../../shared/types.ts';
import { AvatarGlyph } from '../shared/AvatarGlyph.tsx';
import { PixelButton, PixelNotice, PixelPanel, StatusTag } from '../ui/PixelUI.tsx';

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
    <PixelPanel tone={voteStatus.tallySummary ? 'brass' : 'slate'} className="p-4 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5 min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#E8D9B7]">
            <Scale className="w-3.5 h-3.5 text-[#D7B273] shrink-0" aria-hidden="true" />
            <span className="font-pixel text-[10px] uppercase tracking-wider text-[#D7B273]">
              Secret Council Ballot
            </span>
            {!voteStatus.tallySummary && (
              <span className="font-mono tabular-nums text-[#A9A9B1]">
                · {voteStatus.votesCastCount} of {voteStatus.eligibleVotersCount} sealed
              </span>
            )}
            {abandonedCount > 0 && !voteStatus.tallySummary && (
              <>
                <span aria-hidden="true" className="text-[#94949F]">·</span>
                <span className="font-mono tabular-nums text-[#EE8C93]">
                  {abandonedCount} disconnected
                </span>
              </>
            )}
          </div>
          <h3 className="font-display text-2xl sm:text-3xl text-[#F4ECDA]">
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
            <p className="font-mono text-xs text-[#D7B273]">
              As Mayor, your secret ballot counts twice.
            </p>
          )}
        </div>
        {!voteStatus.tallySummary && (
          <StatusTag tone="info" className="shrink-0">
            Untimed
          </StatusTag>
        )}
      </div>

      {voteStatus.tallySummary ? (
        <div className="pt-3.5 border-t-2 border-dashed border-[#464652] space-y-2 text-sm text-[#E8D9B7]">
          {voteStatus.tallySummary.eliminatedPlayerName ? (
            <>
              <p>
                {voteStatus.tallySummary.eliminatedPlayerName} was removed from the gathering.
              </p>
              {voteStatus.tallySummary.revealedRoleName && (
                <p className="font-mono text-xs text-[#D7B273]">
                  Revealed identity: {voteStatus.tallySummary.revealedRoleName}
                </p>
              )}
            </>
          ) : (
            <p>
              The ballots closed without a decisive verdict. Everyone remains for the coming night.
            </p>
          )}
          <p className="font-mono text-xs text-[#A9A9B1] tabular-nums pt-1">
            Ballots tallied: {voteStatus.tallySummary.totalVotes} · Abstentions:{' '}
            {voteStatus.tallySummary.abstainCount}
          </p>
        </div>
      ) : !self?.isAlive ? (
        <PixelNotice tone="info">
          Eliminated guests observe the vote in silence. Individual ballots remain sealed.
        </PixelNotice>
      ) : playerAbandoned ? (
        <PixelNotice tone="error" icon={<AlertTriangle className="w-4 h-4 text-[#EE8C93]" aria-hidden="true" />}>
          Your voting eligibility expired while disconnected. No automatic vote or abstention was cast.
        </PixelNotice>
      ) : locked ? (
        <PixelNotice tone="brass" icon={<Lock className="w-4 h-4 text-[#D7B273]" aria-hidden="true" />}>
          <p className="text-sm text-[#F4ECDA] font-semibold">
            {voteStatus.myVoteTargetId === null
              ? 'You chose to abstain.'
              : `Your vote for ${
                  players.find((p) => p.id === voteStatus.myVoteTargetId)?.name ?? 'your selection'
                } is sealed.`}
          </p>
          <p className="text-xs text-[#A9A9B1] mt-1">
            Votes are final and cannot be changed. Waiting for remaining eligible guests.
          </p>
        </PixelNotice>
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
                  aria-pressed={isSelected}
                  onClick={() => {
                    if (!canVote || submitting) return;
                    setSelectedId(player.id);
                  }}
                  className={`min-h-[54px] px-3 py-2.5 rounded-[2px] border-2 text-left flex items-center justify-between gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                    isSelected
                      ? 'bg-[#3B2226] border-[#B0464E] text-[#F4ECDA]'
                      : allyRoleName
                      ? 'bg-[#2B2126] border-[#8F353B]/75 text-[#E8D9B7] hover:border-[#B0464E]'
                      : 'bg-[#17191F] border-[#464652] text-[#E8D9B7] hover:border-[#636373]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-8 h-8 rounded-[2px] bg-[#292A31] border border-[#464652] flex items-center justify-center shrink-0 text-[#D7B273]">
                      <AvatarGlyph avatar={player.avatar} className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <span className="block text-xs font-semibold truncate">{player.name}</span>
                      {allyRoleName && (
                        <span className="flex items-center gap-1 font-mono text-[11px] text-[#EE8C93] truncate">
                          <Flame className="w-3 h-3 shrink-0" aria-hidden="true" />
                          <span className="truncate">Imposter Ally · {allyRoleName}</span>
                        </span>
                      )}
                    </div>
                  </div>
                  {isSelected && (
                    <StatusTag tone="crimson" className="px-1.5 py-0.5 shrink-0">
                      <Check className="w-3 h-3" aria-hidden="true" />
                      <span className="sr-only">Selected</span>
                    </StatusTag>
                  )}
                </button>
              );
            })}
          </div>

          {selectedAllyRole && selectedPlayer && (
            <PixelNotice tone="error" icon={<Flame className="w-4 h-4 text-[#EE8C93]" aria-hidden="true" />}>
              {selectedPlayer.name} is an Imposter ally ({selectedAllyRole}). You may still seal this vote if intentional.
            </PixelNotice>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <PixelButton
              variant="danger"
              size="lg"
              disabled={!canVote || submitting || !selectedId}
              onClick={() => {
                if (!canVote || submitting || !selectedId) return;
                void onVote(selectedId);
              }}
              className="flex-1 min-w-[160px]"
            >
              {submitting ? 'Sealing...' : 'Seal Final Vote'}
            </PixelButton>

            <PixelButton
              variant="secondary"
              size="lg"
              disabled={!canVote || submitting}
              onClick={async () => {
                if (!canVote || submitting) return;
                const ok = await onVote(null);
                if (ok) setSelectedId(null);
              }}
              className="whitespace-nowrap"
            >
              Abstain
            </PixelButton>
          </div>

          <p className="font-mono text-[11px] text-[#A9A9B1] leading-relaxed">
            Individual votes are never disclosed. Once sealed, your ballot cannot be changed.
          </p>
        </>
      )}
    </PixelPanel>
  );
}
