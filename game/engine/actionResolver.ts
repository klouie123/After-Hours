import type { InstinctCardId, PrivateEvent, RoleId } from '../../shared/types.ts';
import { ROLE_REGISTRY } from '../roles/roleRegistry.ts';
import type { AssignedRoleRecord } from './roleDistributor.ts';

export interface SubmittedNightAction {
  id: string;
  nightNumber: number;
  actorId: string;
  actionType: 'role_ability' | 'instinct_card';
  roleId?: RoleId;
  instinctCardId?: InstinctCardId;
  targetId: string | null; // null = skip for role_ability or no-target instinct_card confirm
  skipped?: boolean;
  message?: string; // for anonymous_tip
  submittedAt: number;
}

export interface NightPlayerSnapshot {
  id: string;
  name: string;
  isAlive: boolean;
}

export interface NightDeath {
  playerId: string;
  playerName: string;
  reason: 'night_attack' | 'bodyguard_sacrifice';
  revealedRoleId?: RoleId;
  revealedRoleName?: string;
}

export interface NightResolutionOutput {
  deaths: NightDeath[];
  privateEventsByPlayer: Map<string, PrivateEvent[]>;
  silencedPlayerIds: Set<string>;
  manipulatedPlayerIds: Set<string>;
  bodyguardInterceptedActorIds: Set<string>;
  lastNightSummaryClue: string;
  visitedByPlayer: Map<string, boolean>;
}

/**
 * Deterministic 12-step simultaneous night resolution engine.
 * Pure function: produces zero side effects outside returned data.
 */
export function resolveNight(params: {
  nightNumber: number;
  players: NightPlayerSnapshot[];
  roles: Map<string, AssignedRoleRecord>;
  actions: SubmittedNightAction[];
  revealRoleOnElimination: boolean;
  lastNightClueFallback?: string;
  now: number;
}): NightResolutionOutput {
  const { nightNumber, players, roles, actions, revealRoleOnElimination, now } = params;

  const playerMap = new Map<string, NightPlayerSnapshot>();
  for (const p of players) playerMap.set(p.id, p);

  const privateEventsByPlayer = new Map<string, PrivateEvent[]>();
  const addPrivateEvent = (playerId: string, ev: Omit<PrivateEvent, 'id' | 'nightNumber' | 'timestamp'>) => {
    const list = privateEventsByPlayer.get(playerId) ?? [];
    list.push({
      ...ev,
      id: `pe-${nightNumber}-${playerId}-${list.length + 1}-${now}`,
      nightNumber,
      timestamp: now,
    });
    privateEventsByPlayer.set(playerId, list);
  };

  // Step 1 & 2: Validate submitted actions (alive actors, latest valid choice wins per actor+type,
  // invalid replacements never erase an earlier valid action, and voluntary skips are final).
  const validRoleActions = new Map<string, SubmittedNightAction>();
  const validInstinctActions = new Map<string, SubmittedNightAction>();
  const passedRoleActors = new Set<string>();
  const passedInstinctActors = new Set<string>();
  const visitedByPlayer = new Map<string, boolean>();

  for (const action of actions) {
    const actor = playerMap.get(action.actorId);
    const roleRec = roles.get(action.actorId);
    if (!actor || !actor.isAlive || !roleRec) continue;

    if (action.actionType === 'role_ability') {
      if (passedRoleActors.has(action.actorId)) continue; // Skip is final
      if (action.skipped || action.targetId === null) {
        validRoleActions.delete(action.actorId);
        passedRoleActors.add(action.actorId);
        continue;
      }

      const def = ROLE_REGISTRY[roleRec.roleId];
      const target = playerMap.get(action.targetId);
      if (!target) continue;

      if (def.targetRequirement === 'dead_any') {
        if (target.isAlive) continue;
      } else {
        if (!target.isAlive) continue;
        if (def.targetRequirement === 'alive_other' && target.id === actor.id) continue;
        if (roleRec.roleId === 'assassin') {
          const targetRec = roles.get(target.id);
          if (targetRec && ROLE_REGISTRY[targetRec.roleId].faction === 'imposter') continue;
        }
      }
      if (def.noConsecutiveRepeat && roleRec.lastProtectedTargetId === action.targetId) {
        continue;
      }
      if (def.usesPerMatch !== undefined && (roleRec.usesRemaining ?? 0) <= 0) {
        continue;
      }
      validRoleActions.set(action.actorId, action);
    } else if (action.actionType === 'instinct_card') {
      if (passedInstinctActors.has(action.actorId)) continue; // Skip is final
      if (action.skipped) {
        validInstinctActions.delete(action.actorId);
        passedInstinctActors.add(action.actorId);
        continue;
      }
      if (!roleRec.instinctCardId || roleRec.instinctCardUsed) continue;
      if (action.instinctCardId !== roleRec.instinctCardId) continue;

      if (action.instinctCardId === 'observation' || action.instinctCardId === 'anonymous_tip') {
        if (!action.targetId) continue;
        const target = playerMap.get(action.targetId);
        if (!target || !target.isAlive || target.id === actor.id) continue;
      }
      validInstinctActions.set(action.actorId, action);
    }
  }

  // Step 3: Apply silencing and action-blocking effects
  const silencedPlayerIds = new Set<string>();
  for (const action of validRoleActions.values()) {
    const rec = roles.get(action.actorId);
    if (rec?.roleId === 'silencer' && action.targetId) {
      silencedPlayerIds.add(action.targetId);
      visitedByPlayer.set(action.actorId, true);
      addPrivateEvent(action.targetId, {
        type: 'blocked',
        title: 'An Unseen Interference',
        message: 'Something prevented you from acting tonight.',
      });
    }
  }

  // Track active manipulator targets (only if Manipulator is not silenced)
  const manipulatedPlayerIds = new Set<string>();
  for (const action of validRoleActions.values()) {
    const rec = roles.get(action.actorId);
    if (rec?.roleId === 'manipulator' && action.targetId && !silencedPlayerIds.has(action.actorId)) {
      manipulatedPlayerIds.add(action.targetId);
      visitedByPlayer.set(action.actorId, true);
    }
  }

  // Record visits for non-silenced role actions
  for (const action of validRoleActions.values()) {
    if (!silencedPlayerIds.has(action.actorId) && action.targetId) {
      visitedByPlayer.set(action.actorId, true);
    }
  }

  // Step 4: Determine valid attacks (ONLY Assassin performs the sole faction kill!)
  let attackTargetId: string | null = null;
  let attackActorId: string | null = null;
  for (const action of validRoleActions.values()) {
    const rec = roles.get(action.actorId);
    if (rec?.roleId === 'assassin' && action.targetId) {
      const targetRec = roles.get(action.targetId);
      if (targetRec && ROLE_REGISTRY[targetRec.roleId].faction === 'imposter') {
        continue;
      }
      if (nightNumber === 1) {
        addPrivateEvent(action.actorId, {
          type: 'blocked',
          title: 'First Night Truce',
          message: 'Orders forbid eliminating anyone on the first night.',
        });
        continue;
      }
      if (silencedPlayerIds.has(action.actorId)) {
        addPrivateEvent(action.actorId, {
          type: 'blocked',
          title: 'Order Interrupted',
          message: 'Your command could not be carried out tonight.',
        });
      } else {
        attackTargetId = action.targetId;
        attackActorId = action.actorId;
      }
      break;
    }
  }

  // Step 5: Collect Bodyguard interceptions
  const bodyguardByTarget = new Map<string, string>();
  for (const action of validRoleActions.values()) {
    const rec = roles.get(action.actorId);
    if (rec?.roleId === 'bodyguard' && action.targetId && !silencedPlayerIds.has(action.actorId)) {
      bodyguardByTarget.set(action.targetId, action.actorId);
    }
  }

  // Step 6: Collect Doctor protections & Self Defense Instinct Card
  const protectedPlayerIds = new Set<string>();
  const doctorProtectionsByTarget = new Map<string, string[]>();
  for (const action of validRoleActions.values()) {
    const rec = roles.get(action.actorId);
    if (rec?.roleId === 'doctor' && action.targetId && !silencedPlayerIds.has(action.actorId)) {
      protectedPlayerIds.add(action.targetId);
      const list = doctorProtectionsByTarget.get(action.targetId) ?? [];
      list.push(action.actorId);
      doctorProtectionsByTarget.set(action.targetId, list);
    }
  }
  for (const action of validInstinctActions.values()) {
    if (action.instinctCardId === 'self_defense' && !silencedPlayerIds.has(action.actorId)) {
      protectedPlayerIds.add(action.actorId);
    }
  }

  // Step 7: Determine deaths
  const deaths: NightDeath[] = [];
  const bodyguardInterceptedActorIds = new Set<string>();
  if (attackTargetId) {
    const guardId = bodyguardByTarget.get(attackTargetId);
    const isTargetProtected = protectedPlayerIds.has(attackTargetId);

    if (isTargetProtected) {
      // Doctor or Self Defense saved the target
      const targetPlayer = playerMap.get(attackTargetId);
      if (targetPlayer) {
        addPrivateEvent(attackTargetId, {
          type: 'protection',
          title: 'A Narrow Escape',
          message: 'You were targeted in the night, yet protection kept you breathing.',
        });
      }
      // Notify only protecting Doctor(s) with private Shield Held confirmation (never naming the attacker)
      for (const doctorId of doctorProtectionsByTarget.get(attackTargetId) ?? []) {
        addPrivateEvent(doctorId, {
          type: 'protection',
          title: 'Shield Held',
          message:
            doctorId === attackTargetId
              ? 'Your medical ward held—a lethal strike against you was deflected tonight.'
              : `Your medical shield held—${targetPlayer?.name ?? 'your patient'} survived a targeted strike tonight.`,
        });
      }
    } else if (guardId) {
      // Bodyguard actually intercepts the strike meant for attackTargetId
      bodyguardInterceptedActorIds.add(guardId);
      const guardPlayer = playerMap.get(guardId);
      const guardRec = roles.get(guardId);
      const targetPlayer = playerMap.get(attackTargetId);
      if (guardPlayer && !protectedPlayerIds.has(guardId)) {
        deaths.push({
          playerId: guardId,
          playerName: guardPlayer.name,
          reason: 'bodyguard_sacrifice',
          revealedRoleId: revealRoleOnElimination ? guardRec?.roleId : undefined,
          revealedRoleName: revealRoleOnElimination && guardRec ? ROLE_REGISTRY[guardRec.roleId].name : undefined,
        });
        addPrivateEvent(guardId, {
          type: 'protection',
          title: 'Sworn Duty Fulfilled',
          message: `You stepped in front of the strike meant for ${targetPlayer?.name ?? 'your ward'}.`,
        });
      } else if (guardPlayer) {
        // Doctor protected the Bodyguard during their interception
        addPrivateEvent(guardId, {
          type: 'protection',
          title: 'Sworn Duty Fulfilled',
          message: `You stepped in front of the strike meant for ${targetPlayer?.name ?? 'your ward'}, and medical aid kept you standing.`,
        });
        for (const doctorId of doctorProtectionsByTarget.get(guardId) ?? []) {
          addPrivateEvent(doctorId, {
            type: 'protection',
            title: 'Shield Held',
            message: `Your medical shield held—${guardPlayer.name} survived a lethal strike tonight.`,
          });
        }
      }
      if (targetPlayer) {
        addPrivateEvent(targetPlayer.id, {
          type: 'protection',
          title: 'Shielded in the Dark',
          message: 'Someone placed themselves between you and danger tonight.',
        });
      }
    } else {
      const targetPlayer = playerMap.get(attackTargetId);
      const targetRec = roles.get(attackTargetId);
      if (targetPlayer) {
        deaths.push({
          playerId: attackTargetId,
          playerName: targetPlayer.name,
          reason: 'night_attack',
          revealedRoleId: revealRoleOnElimination ? targetRec?.roleId : undefined,
          revealedRoleName: revealRoleOnElimination && targetRec ? ROLE_REGISTRY[targetRec.roleId].name : undefined,
        });
      }
    }
  }

  // Step 8 & 9: Investigations, Tracking, Psychic & Manipulator corruption
  for (const action of validRoleActions.values()) {
    const rec = roles.get(action.actorId);
    if (!rec || !action.targetId || silencedPlayerIds.has(action.actorId)) continue;
    const targetPlayer = playerMap.get(action.targetId);
    const targetRec = roles.get(action.targetId);
    if (!targetPlayer || !targetRec) continue;

    const targetDef = ROLE_REGISTRY[targetRec.roleId];
    const isManipulated = manipulatedPlayerIds.has(targetPlayer.id);

    if (rec.roleId === 'detective') {
      const realIsImposter = targetDef.faction === 'imposter';
      const reportedIsImposter = isManipulated ? !realIsImposter : realIsImposter;
      addPrivateEvent(action.actorId, {
        type: 'investigation',
        title: 'Detective Report',
        message: reportedIsImposter
          ? `Your inquiry indicates ${targetPlayer.name} belongs to the Imposter faction.`
          : `Your inquiry indicates ${targetPlayer.name} does not belong to the Imposter faction.`,
      });
    } else if (rec.roleId === 'sheriff') {
      const realSuspicious = targetDef.appearsSuspiciousToSheriff;
      const reportedSuspicious = isManipulated ? !realSuspicious : realSuspicious;
      addPrivateEvent(action.actorId, {
        type: 'investigation',
        title: 'Sheriff Check',
        message: reportedSuspicious
          ? `${targetPlayer.name} appears suspicious.`
          : `${targetPlayer.name} appears clean.`,
      });
    } else if (rec.roleId === 'tracker') {
      const didVisit = visitedByPlayer.get(targetPlayer.id) ?? false;
      const reported = isManipulated ? !didVisit : didVisit;
      addPrivateEvent(action.actorId, {
        type: 'tracking',
        title: 'Hallway Watch',
        message: reported
          ? `${targetPlayer.name} left their room during the night.`
          : `${targetPlayer.name} remained inside all night.`,
      });
    } else if (rec.roleId === 'psychic') {
      const factionLabel =
        targetDef.faction === 'imposter'
          ? 'moved among shadows'
          : targetDef.faction === 'independent'
          ? 'served only themselves'
          : 'stood with the guests';
      addPrivateEvent(action.actorId, {
        type: 'psychic_clue',
        title: 'Lingering Echo',
        message: `You sense that ${targetPlayer.name} ${factionLabel}.`,
      });
    }
  }

  // Step 10: Resolve Instinct Cards
  const lastNightSummaryClue =
    deaths.length > 0
      ? 'At least one attack broke the silence during the night.'
      : attackTargetId
      ? 'A strike was attempted in the dark, yet intervention spared the target.'
      : params.lastNightClueFallback ?? 'The previous night passed without a confirmed fatality.';

  for (const action of validInstinctActions.values()) {
    if (silencedPlayerIds.has(action.actorId)) continue;
    const cardId = action.instinctCardId;
    if (cardId === 'last_witness') {
      addPrivateEvent(action.actorId, {
        type: 'instinct_result',
        title: 'Last Witness Clue',
        message: lastNightSummaryClue,
      });
    } else if (cardId === 'observation' && action.targetId) {
      const target = playerMap.get(action.targetId);
      const acted =
        (visitedByPlayer.get(action.targetId) ?? false) ||
        validInstinctActions.has(action.targetId);
      const isManipulated = manipulatedPlayerIds.has(action.targetId);
      const reported = isManipulated ? !acted : acted;
      if (target) {
        addPrivateEvent(action.actorId, {
          type: 'instinct_result',
          title: 'Observation Note',
          message: reported
            ? `You noticed activity from ${target.name} during the night.`
            : `${target.name} appeared quiet all night.`,
        });
      }
    } else if (cardId === 'anonymous_tip' && action.targetId) {
      const safeMessage = (action.message ?? 'Watch your back today.').trim().slice(0, 180);
      addPrivateEvent(action.targetId, {
        type: 'anonymous_tip',
        title: 'Unsigned Note',
        message: safeMessage || 'Watch your back today.',
      });
      addPrivateEvent(action.actorId, {
        type: 'instinct_result',
        title: 'Anonymous Tip Sent',
        message: 'Your unsigned note was slipped beneath their door.',
      });
    }
  }

  // Suppress unused variable warning for attackActorId (kept for potential auditing)
  void attackActorId;

  return {
    deaths,
    privateEventsByPlayer,
    silencedPlayerIds,
    manipulatedPlayerIds,
    bodyguardInterceptedActorIds,
    lastNightSummaryClue,
    visitedByPlayer,
  };
}

export interface VoteRecord {
  voterId: string;
  targetId: string | null; // null = abstain
  weight: number;
}

export interface VoteTallyResult {
  eliminatedPlayerId: string | null;
  wasTie: boolean;
  totalVotes: number;
  abstainCount: number;
  countsByTarget: Map<string, number>;
}

export function tallyVotes(params: {
  votes: VoteRecord[];
  alivePlayerIds: Set<string>;
  tieEliminatesNobody: boolean;
}): VoteTallyResult {
  const { votes, alivePlayerIds, tieEliminatesNobody } = params;
  const countsByTarget = new Map<string, number>();
  let totalVotes = 0;
  let abstainCount = 0;

  for (const vote of votes) {
    if (!alivePlayerIds.has(vote.voterId)) continue;
    totalVotes += vote.weight;
    if (!vote.targetId || !alivePlayerIds.has(vote.targetId)) {
      abstainCount += vote.weight;
      continue;
    }
    countsByTarget.set(vote.targetId, (countsByTarget.get(vote.targetId) ?? 0) + vote.weight);
  }

  let topCount = 0;
  let leaders: string[] = [];
  for (const [targetId, count] of countsByTarget.entries()) {
    if (count > topCount) {
      topCount = count;
      leaders = [targetId];
    } else if (count === topCount) {
      leaders.push(targetId);
    }
  }

  if (leaders.length === 0 || topCount === 0) {
    return {
      eliminatedPlayerId: null,
      wasTie: false,
      totalVotes,
      abstainCount,
      countsByTarget,
    };
  }

  if (leaders.length > 1) {
    return {
      eliminatedPlayerId: tieEliminatesNobody ? null : leaders[0],
      wasTie: true,
      totalVotes,
      abstainCount,
      countsByTarget,
    };
  }

  return {
    eliminatedPlayerId: leaders[0],
    wasTie: false,
    totalVotes,
    abstainCount,
    countsByTarget,
  };
}
