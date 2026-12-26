import type {
  ClientGameState,
  Faction,
  GamePhase,
  InstinctCardId,
  PrivateEvent,
  RoleId,
} from '../../shared/types.ts';

export interface BotObservationPlayer {
  readonly id: string;
  readonly seatIndex: number;
  readonly isAlive: boolean;
  readonly eliminationReason?: 'night_attack' | 'day_vote' | 'bodyguard_sacrifice';
  readonly revealedRole?: RoleId;
  readonly revealedFaction?: Faction;
}

export interface BotObservationFellowImposter {
  readonly id: string;
  readonly isAlive: boolean;
}

export interface BotObservationPrivateRole {
  readonly roleId: RoleId;
  readonly faction: Faction;
  readonly usesRemaining?: number;
  readonly cooldownRemainingNights?: number;
  readonly lastProtectedTargetId?: string;
  readonly silencedThisNight: boolean;
  readonly promotedToAssassin?: boolean;
  readonly executionerTargetId?: string;
  readonly executionerTargetIds?: readonly string[];
  readonly executionerCompletedTargetIds?: readonly string[];
  readonly executionerQuota?: number;
  readonly instinctCardId?: InstinctCardId;
  readonly instinctCardUsed?: boolean;
  readonly fellowImposters?: readonly BotObservationFellowImposter[];
}

export interface BotObservationPrompt {
  readonly promptId: string;
  readonly nightNumber: number;
  readonly actionType: 'role_ability' | 'instinct_card';
  readonly roleId?: RoleId;
  readonly instinctCardId?: InstinctCardId;
  readonly deadlineAt: number | null;
  readonly eligibleTargetIds: readonly string[];
  readonly requiresTarget: boolean;
  readonly allowsSkip: boolean;
  readonly allowMessage: boolean;
  readonly submitted: boolean;
}

export interface BotObservationPrivateEvent {
  readonly id: string;
  readonly type: PrivateEvent['type'];
  readonly message: string;
  readonly nightNumber: number;
}

export interface BotObservationVoteStatus {
  readonly votingOpen: boolean;
  readonly hasVoted: boolean;
  readonly myVoteTargetId: string | null;
  readonly votesCastCount: number;
  readonly eligibleVotersCount: number;
  readonly voteWeight: number;
}

export interface BotObservation {
  readonly phase: GamePhase;
  readonly dayNumber: number;
  readonly serverTime: number;
  readonly phaseDeadlineAt: number | null;
  readonly isPaused: boolean;
  readonly selfId: string;
  readonly selfIsAlive: boolean;
  readonly players: readonly BotObservationPlayer[];
  readonly privateRole: BotObservationPrivateRole | null;
  readonly activePrompt: BotObservationPrompt | null;
  readonly privateEvents: readonly BotObservationPrivateEvent[];
  readonly voteStatus: BotObservationVoteStatus | null;
}

/**
 * Constructs a deeply frozen BotObservation using a strict field-by-field allowlist.
 * NEVER spreads ClientGameState or nested objects, and NEVER copies chat, narrator,
 * settings, room tokens, pause initiator metadata, or any unrecognized property.
 */
export function buildBotObservation(state: ClientGameState): BotObservation | null {
  if (!state || state.isDisplayMode || !state.self) {
    return null;
  }

  const players: BotObservationPlayer[] = [];
  if (Array.isArray(state.players)) {
    for (const p of state.players) {
      if (!p || typeof p.id !== 'string') continue;
      const entry: {
        id: string;
        seatIndex: number;
        isAlive: boolean;
        eliminationReason?: 'night_attack' | 'day_vote' | 'bodyguard_sacrifice';
        revealedRole?: RoleId;
        revealedFaction?: Faction;
      } = {
        id: String(p.id),
        seatIndex: Number(p.seatIndex),
        isAlive: Boolean(p.isAlive),
      };
      if (p.eliminationReason !== undefined) {
        entry.eliminationReason = p.eliminationReason;
      }
      if (p.revealedRole !== undefined) {
        entry.revealedRole = p.revealedRole;
      }
      if (p.revealedFaction !== undefined) {
        entry.revealedFaction = p.revealedFaction;
      }
      players.push(Object.freeze(entry));
    }
  }

  let privateRole: BotObservationPrivateRole | null = null;
  if (state.privateRole) {
    const srcRole = state.privateRole;
    const builtRole: {
      roleId: RoleId;
      faction: Faction;
      usesRemaining?: number;
      cooldownRemainingNights?: number;
      lastProtectedTargetId?: string;
      silencedThisNight: boolean;
      promotedToAssassin?: boolean;
      executionerTargetId?: string;
      executionerTargetIds?: readonly string[];
      executionerCompletedTargetIds?: readonly string[];
      executionerQuota?: number;
      instinctCardId?: InstinctCardId;
      instinctCardUsed?: boolean;
      fellowImposters?: readonly BotObservationFellowImposter[];
    } = {
      roleId: srcRole.roleId,
      faction: srcRole.faction,
      silencedThisNight: Boolean(srcRole.silencedThisNight),
    };

    if (typeof srcRole.usesRemaining === 'number') {
      builtRole.usesRemaining = srcRole.usesRemaining;
    }
    if (typeof srcRole.cooldownRemainingNights === 'number') {
      builtRole.cooldownRemainingNights = srcRole.cooldownRemainingNights;
    }
    if (typeof srcRole.lastProtectedTargetId === 'string') {
      builtRole.lastProtectedTargetId = srcRole.lastProtectedTargetId;
    }
    if (typeof srcRole.promotedToAssassin === 'boolean') {
      builtRole.promotedToAssassin = srcRole.promotedToAssassin;
    }
    if (typeof srcRole.executionerTargetId === 'string') {
      builtRole.executionerTargetId = srcRole.executionerTargetId;
    }
    if (Array.isArray(srcRole.executionerTargets)) {
      builtRole.executionerTargetIds = Object.freeze(
        srcRole.executionerTargets.map((t) => String(t.playerId))
      );
    }
    if (Array.isArray(srcRole.executionerCompletedTargetIds)) {
      builtRole.executionerCompletedTargetIds = Object.freeze(
        srcRole.executionerCompletedTargetIds.map(String)
      );
    }
    if (typeof srcRole.executionerQuota === 'number') {
      builtRole.executionerQuota = srcRole.executionerQuota;
    }
    if (srcRole.instinctCard) {
      builtRole.instinctCardId = srcRole.instinctCard.id;
      builtRole.instinctCardUsed = Boolean(srcRole.instinctCard.used);
    }
    if (srcRole.faction === 'imposter' && Array.isArray(srcRole.fellowImposters)) {
      const fellows: BotObservationFellowImposter[] = [];
      for (const f of srcRole.fellowImposters) {
        if (!f || typeof f.id !== 'string') continue;
        fellows.push(
          Object.freeze({
            id: String(f.id),
            isAlive: Boolean(f.isAlive),
          })
        );
      }
      builtRole.fellowImposters = Object.freeze(fellows);
    }

    privateRole = Object.freeze(builtRole);
  }

  let activePrompt: BotObservationPrompt | null = null;
  if (state.activePrompt) {
    const srcPrompt = state.activePrompt;
    const eligibleTargetIds: string[] = [];
    if (Array.isArray(srcPrompt.eligibleTargets)) {
      for (const t of srcPrompt.eligibleTargets) {
        if (t && typeof t.id === 'string') {
          eligibleTargetIds.push(String(t.id));
        }
      }
    }

    const builtPrompt: {
      promptId: string;
      nightNumber: number;
      actionType: 'role_ability' | 'instinct_card';
      roleId?: RoleId;
      instinctCardId?: InstinctCardId;
      deadlineAt: number | null;
      eligibleTargetIds: readonly string[];
      requiresTarget: boolean;
      allowsSkip: boolean;
      allowMessage: boolean;
      submitted: boolean;
    } = {
      promptId: String(srcPrompt.promptId),
      nightNumber: Number(srcPrompt.nightNumber),
      actionType: srcPrompt.actionType,
      deadlineAt: typeof srcPrompt.deadlineAt === 'number' ? srcPrompt.deadlineAt : null,
      eligibleTargetIds: Object.freeze(eligibleTargetIds),
      requiresTarget: Boolean(srcPrompt.requiresTarget),
      allowsSkip: Boolean(srcPrompt.allowsSkip),
      allowMessage: Boolean(srcPrompt.allowMessage),
      submitted: Boolean(srcPrompt.submitted),
    };

    if (srcPrompt.roleId !== undefined) {
      builtPrompt.roleId = srcPrompt.roleId;
    }
    if (srcPrompt.instinctCardId !== undefined) {
      builtPrompt.instinctCardId = srcPrompt.instinctCardId;
    }

    activePrompt = Object.freeze(builtPrompt);
  }

  const privateEvents: BotObservationPrivateEvent[] = [];
  if (Array.isArray(state.privateEvents)) {
    for (const ev of state.privateEvents) {
      if (!ev || typeof ev.id !== 'string') continue;
      privateEvents.push(
        Object.freeze({
          id: String(ev.id),
          type: ev.type,
          message: String(ev.message),
          nightNumber: Number(ev.nightNumber),
        })
      );
    }
  }

  let voteStatus: BotObservationVoteStatus | null = null;
  if (state.voteStatus) {
    voteStatus = Object.freeze({
      votingOpen: Boolean(state.voteStatus.votingOpen),
      hasVoted: Boolean(state.voteStatus.hasVoted),
      myVoteTargetId:
        typeof state.voteStatus.myVoteTargetId === 'string'
          ? state.voteStatus.myVoteTargetId
          : null,
      votesCastCount: Number(state.voteStatus.votesCastCount),
      eligibleVotersCount: Number(state.voteStatus.eligibleVotersCount),
      voteWeight: Number(state.voteStatus.voteWeight),
    });
  }

  return Object.freeze({
    phase: state.phase,
    dayNumber: Number(state.dayNumber),
    serverTime: Number(state.serverTime),
    phaseDeadlineAt: typeof state.phaseDeadlineAt === 'number' ? state.phaseDeadlineAt : null,
    isPaused: Boolean(state.pause?.isPaused),
    selfId: String(state.self.id),
    selfIsAlive: Boolean(state.self.isAlive),
    players: Object.freeze(players),
    privateRole,
    activePrompt,
    privateEvents: Object.freeze(privateEvents),
    voteStatus,
  });
}
