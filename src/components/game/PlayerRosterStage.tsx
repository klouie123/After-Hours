import { Check, Crosshair, Crown, Flame, Heart, Lock, Skull, StopCircle, Users, WifiOff } from 'lucide-react';
import type { Faction, PrivateRolePayload, PublicPlayer } from '../../../shared/types.ts';
import { ROLE_REGISTRY } from '../../../game/roles/roleRegistry.ts';
import { AvatarGlyph } from '../shared/AvatarGlyph.tsx';
import { PixelButton, PixelPanel } from '../ui/PixelUI.tsx';

export function resolveRosterPlayerCardState({
  player,
  isSelectedTarget,
  confirmedTargetId,
  eligibleTargetIds,
  targetingActive,
  dragActive,
  hoveredTargetId,
}: {
  player: PublicPlayer;
  isSelectedTarget: boolean;
  confirmedTargetId?: string | null;
  eligibleTargetIds?: ReadonlySet<string>;
  targetingActive?: boolean;
  dragActive?: boolean;
  hoveredTargetId?: string | null;
}) {
  const hasTargetingSet = Boolean((targetingActive || dragActive) && eligibleTargetIds);
  const isEligibleTarget = hasTargetingSet ? Boolean(eligibleTargetIds?.has(player.id)) : false;
  const isIneligibleTarget = hasTargetingSet && !isEligibleTarget;
  const isConfirmedTarget = Boolean(confirmedTargetId && confirmedTargetId === player.id);
  const isHoveredDrop = Boolean(dragActive && hoveredTargetId === player.id);

  return {
    hasTargetingSet,
    isEligibleTarget,
    isIneligibleTarget,
    isConfirmedTarget,
    isHoveredDrop,
    isStaged: isSelectedTarget && !isConfirmedTarget,
  };
}

export function PlayerRosterStage({
  players,
  self,
  isDisplayMode = false,
  selfRoleName,
  selfFaction,
  fellowImposters,
  highlightedIds,
  selectedTargetId,
  confirmedTargetId,
  eligibleTargetIds,
  targetingActive = false,
  dragActive = false,
  hoveredTargetId = null,
  ineligibleReasonById,
  onInvalidTargetTap,
  mode = 'compact',
  constrainHeight = false,
  onSelectPlayer,
  isHost = false,
  showEndMatch = false,
  endingMatch = false,
  onEndMatch,
}: {
  players: PublicPlayer[];
  self: PublicPlayer | null;
  isDisplayMode?: boolean;
  selfRoleName?: string;
  selfFaction?: Faction;
  fellowImposters?: PrivateRolePayload['fellowImposters'];
  highlightedIds?: ReadonlySet<string>;
  selectedTargetId?: string | null;
  confirmedTargetId?: string | null;
  eligibleTargetIds?: ReadonlySet<string>;
  targetingActive?: boolean;
  dragActive?: boolean;
  hoveredTargetId?: string | null;
  ineligibleReasonById?: ReadonlyMap<string, string>;
  onInvalidTargetTap?: (player: PublicPlayer, reason?: string) => void;
  mode?: 'compact' | 'expanded';
  constrainHeight?: boolean;
  onSelectPlayer: (player: PublicPlayer) => void;
  isHost?: boolean;
  showEndMatch?: boolean;
  endingMatch?: boolean;
  onEndMatch?: () => void;
}) {
  const showImposterAllies = Boolean(
    !isDisplayMode &&
      self?.isAlive &&
      selfFaction === 'imposter' &&
      Array.isArray(fellowImposters)
  );
  const allyById = new Map(
    showImposterAllies && fellowImposters
      ? fellowImposters.map((ally) => [ally.id, ally])
      : []
  );

  const aliveCount = players.filter((p) => p.isAlive).length;

  return (
    <section
      aria-label="Player roster"
      className={`rounded-[2px] border-2 ${
        dragActive ? 'border-[#D7B273]' : 'border-[#464652]'
      } bg-[#1C1E25] p-2 sm:p-2.5 flex flex-col gap-2 transition-colors ${
        mode === 'compact' && constrainHeight
          ? 'max-h-[152px]'
          : mode === 'compact'
          ? 'flex-1 min-h-0'
          : ''
      }`}
    >
      <div className="flex items-center justify-between gap-2 shrink-0 px-0.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <Users className="w-3.5 h-3.5 text-[#D7B273] shrink-0" aria-hidden="true" />
          <span className="font-pixel text-[10px] uppercase tracking-wider text-[#D7B273] whitespace-nowrap">
            Guests
          </span>
          <span className="font-mono text-[11px] tabular-nums text-[#E8D9B7] whitespace-nowrap">
            {aliveCount}/{players.length} alive
          </span>
          {showImposterAllies && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[2px] border border-[#8F353B] bg-[#3B2226] font-mono text-[10px] text-[#EE8C93] whitespace-nowrap">
              <Flame className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
              <span>Allies</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {mode === 'compact' && (
            <span className="font-mono text-[10px] text-[#A9A9B1] whitespace-nowrap">
              {dragActive ? 'Drop on guest' : targetingActive ? 'Select target' : 'Tap guest'}
            </span>
          )}
          {showEndMatch && isHost && onEndMatch && (
            <PixelButton
              variant="danger"
              size="sm"
              disabled={endingMatch}
              onClick={onEndMatch}
              className="whitespace-nowrap min-h-[36px] px-2.5 py-1"
            >
              <StopCircle className="w-3.5 h-3.5" aria-hidden="true" />
              <span>End Match</span>
            </PixelButton>
          )}
        </div>
      </div>

      {mode === 'expanded' && showImposterAllies && self && (
        <PixelPanel tone="crimson" className="p-3 space-y-2 shrink-0">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="font-pixel text-[10px] uppercase tracking-wider text-[#EE8C93] flex items-center gap-1.5">
              <Flame className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>Private Imposter Roster</span>
            </span>
            <span className="font-mono text-[#A9A9B1]">Living Imposters only</span>
          </div>
          <div className="grid grid-cols-1 gap-1.5 text-xs">
            <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[2px] bg-[#17191F] border border-[#8F353B]/70">
              <span className="font-medium text-[#F4ECDA] truncate">{self.name} (You)</span>
              <span className="font-mono text-[#EE8C93] shrink-0">{selfRoleName ?? 'Imposter'}</span>
            </div>
            {(fellowImposters ?? []).map((ally) => (
              <div
                key={ally.id}
                className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[2px] bg-[#17191F] border border-[#8F353B]/55"
              >
                <span className={`truncate ${ally.isAlive ? 'text-[#F4ECDA]' : 'line-through text-[#A9A9B1]'}`}>
                  {ally.name}
                </span>
                <span className="font-mono text-[#EE8C93] shrink-0">
                  {ally.roleName} · {ally.isAlive ? 'Alive' : 'Out'}
                </span>
              </div>
            ))}
          </div>
        </PixelPanel>
      )}

      <div
        className={`grid gap-1.5 ${
          mode === 'compact'
            ? 'flex-1 min-h-0 overflow-y-auto overscroll-contain grid-cols-3 min-[420px]:grid-cols-4 pr-0.5'
            : 'grid-cols-2 sm:grid-cols-3'
        }`}
      >
        {players.map((p) => {
          const isMe = self?.id === p.id;
          const ally = allyById.get(p.id);
          const isSelfImposter = showImposterAllies && isMe;
          const isHighlighted = Boolean(highlightedIds?.has(p.id));
          const isSelectedTarget = selectedTargetId === p.id;

          const targetState = resolveRosterPlayerCardState({
            player: p,
            isSelectedTarget,
            confirmedTargetId,
            eligibleTargetIds,
            targetingActive,
            dragActive,
            hoveredTargetId,
          });

          const hoverRing = targetState.isHoveredDrop
            ? targetState.isEligibleTarget
              ? 'ring-2 ring-[#F4ECDA]'
              : 'ring-2 ring-[#8F353B]'
            : '';

          const cardTone = targetState.isIneligibleTarget
            ? `bg-[#17191F]/65 ${ally ? 'border-[#8F353B]/45' : 'border-[#3C3D48]'} opacity-55`
            : targetState.isConfirmedTarget
            ? 'bg-[#213329] border-[#5F9E78]'
            : isSelectedTarget
            ? 'bg-[#3A3022] border-[#D7B273]'
            : targetState.isEligibleTarget
            ? `bg-[#292A31] ${ally ? 'border-[#B0464E]' : 'border-[#B58A4A]'}`
            : !p.isAlive
            ? `bg-[#17191F]/80 ${ally ? 'border-[#8F353B]/55' : 'border-[#3C3D48]'} opacity-75`
            : isHighlighted
            ? 'bg-[#292A31] border-[#D7B273]/80'
            : isSelfImposter || ally
            ? 'bg-[#2B2126] border-[#8F353B]'
            : isMe
            ? 'bg-[#292A31] border-[#B58A4A]'
            : 'bg-[#292A31] border-[#464652] hover:border-[#636373]';

          const eliminatedRoleLabel = !p.isAlive && p.revealedRole ? ROLE_REGISTRY[p.revealedRole]?.name : undefined;

          return (
            <button
              key={p.id}
              type="button"
              data-player-id={p.id}
              data-player-drop-id={p.id}
              data-target-eligible={targetState.hasTargetingSet ? (targetState.isEligibleTarget ? 'true' : 'false') : undefined}
              onClick={() => {
                if (targetingActive && eligibleTargetIds) {
                  if (eligibleTargetIds.has(p.id)) {
                    onSelectPlayer(p);
                  } else if (onInvalidTargetTap) {
                    onInvalidTargetTap(p, ineligibleReasonById?.get(p.id));
                  } else {
                    onSelectPlayer(p);
                  }
                  return;
                }
                onSelectPlayer(p);
              }}
              aria-label={`${p.name}, ${p.isAlive ? 'Alive' : 'Eliminated'}${
                ally ? ', Imposter Ally' : ''
              }${targetState.isConfirmedTarget ? ', Confirmed target' : isSelectedTarget ? ', Staged target' : ''}${
                targetState.isIneligibleTarget ? ', Ineligible target' : ''
              }. ${targetingActive ? 'Tap to select or inspect' : 'Tap for details'}`}
              className={`min-h-[48px] px-2 py-1.5 rounded-[2px] border-2 text-left flex items-center gap-1.5 transition-colors focus-visible:outline-[#D7B273] ${cardTone} ${hoverRing}`}
            >
              <span className="relative w-7 h-7 rounded-[2px] bg-[#17191F] border border-[#464652] flex items-center justify-center shrink-0 text-[#D7B273]">
                <AvatarGlyph avatar={p.avatar} className="w-3.5 h-3.5" />
                {!p.isBot && !p.isConnected && (
                  <span
                    className="absolute -top-1 -right-1 w-3 h-3 rounded-[1px] bg-[#3B2226] border border-[#8F353B] flex items-center justify-center"
                    title="Reconnecting"
                  >
                    <WifiOff className="w-2 h-2 text-[#EE8C93]" aria-hidden="true" />
                  </span>
                )}
              </span>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1 min-w-0">
                  <span
                    className={`text-[11px] font-semibold truncate ${
                      !p.isAlive ? 'line-through text-[#A9A9B1]' : 'text-[#F4ECDA]'
                    }`}
                  >
                    {p.name}
                  </span>
                  {p.isHost && <Crown className="w-2.5 h-2.5 text-[#D7B273] shrink-0" aria-hidden="true" />}
                  {(ally || isSelfImposter) && (
                    <Flame className="w-2.5 h-2.5 text-[#EE8C93] shrink-0" aria-hidden="true" />
                  )}
                  {targetState.isConfirmedTarget && (
                    <Check className="w-3 h-3 text-[#8ED0A6] shrink-0 ml-auto" aria-hidden="true" />
                  )}
                  {!targetState.isConfirmedTarget && targetState.isEligibleTarget && dragActive && (
                    <Crosshair className="w-2.5 h-2.5 text-[#D7B273] shrink-0 ml-auto" aria-hidden="true" />
                  )}
                  {targetState.isIneligibleTarget && (
                    <Lock className="w-2.5 h-2.5 text-[#A9A9B1] shrink-0 ml-auto" aria-hidden="true" />
                  )}
                </div>

                <div className="flex items-center gap-1 font-mono text-[10px] leading-tight truncate">
                  {targetState.isConfirmedTarget ? (
                    <span className="text-[#8ED0A6] truncate">Confirmed</span>
                  ) : targetState.isStaged ? (
                    <span className="text-[#D7B273] truncate">Staged</span>
                  ) : p.isAlive ? (
                    <span className="inline-flex items-center gap-0.5 text-[#8ED0A6] truncate">
                      <Heart className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                      <span>{isMe ? 'You' : 'ALIVE'}</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-0.5 text-[#EE8C93] truncate">
                      <Skull className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">{p.eliminationReason === 'day_vote' ? 'VOTED OUT' : 'KILLED'}{eliminatedRoleLabel ? ` · ${eliminatedRoleLabel}` : ''}</span>
                    </span>
                  )}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
