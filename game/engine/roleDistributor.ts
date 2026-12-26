import type { InstinctCardId, RoleId } from '../../shared/types.ts';
import {
  buildBalancedRolePool,
  INSTINCT_CARD_REGISTRY,
  ROLE_REGISTRY,
} from '../roles/roleRegistry.ts';

export interface AssignedRoleRecord {
  playerId: string;
  roleId: RoleId;
  instinctCardId?: InstinctCardId;
  instinctCardUsed: boolean;
  /** Primary uncompleted active target (legacy single-target compatibility) */
  executionerTargetId?: string;
  /** Multi-target Executioner (Option C): active + completed target IDs */
  executionerTargetIds?: string[];
  /** Multi-target Executioner (Option C): targets eliminated via daytime vote */
  executionerCompletedTargetIds?: string[];
  /** Multi-target Executioner (Option C): required day-vote eliminations to win */
  executionerQuota?: number;
  usesRemaining?: number;
  lastProtectedTargetId?: string;
  lastUsedNight?: number;
  promotedToAssassin?: boolean;
}

/**
 * Multi-Target Executioner (Option C) quota scaling by starting player count:
 * - 6–8 players: 2 targets
 * - 9–15 players: 3 targets
 * - 16–20 players: 4 targets
 */
export function getExecutionerQuota(playerCount: number): number {
  if (playerCount <= 8) return 2;
  if (playerCount <= 15) return 3;
  return 4;
}

/** Fisher-Yates shuffle using a provided RNG returning [0, 1) */
export function shuffle<T>(items: T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function pickInitialExecutionerTargets(params: {
  executionerId: string;
  quota: number;
  roles: Map<string, AssignedRoleRecord>;
  playerIds: string[];
  rng: () => number;
}): string[] {
  const { executionerId, quota, roles, playerIds, rng } = params;
  const crewCandidates = shuffle(
    Array.from(roles.values())
      .filter((r) => r.playerId !== executionerId && ROLE_REGISTRY[r.roleId].faction === 'crew')
      .map((r) => r.playerId),
    rng
  );
  const nonExecFallback = shuffle(
    playerIds.filter((id) => {
      if (id === executionerId) return false;
      const r = roles.get(id);
      return !r || (ROLE_REGISTRY[r.roleId].faction !== 'crew' && r.roleId !== 'executioner');
    }),
    rng
  );
  const anyOtherFallback = shuffle(
    playerIds.filter((id) => id !== executionerId),
    rng
  );

  const chosen: string[] = [];
  const seen = new Set<string>();
  for (const pool of [crewCandidates, nonExecFallback, anyOtherFallback]) {
    for (const id of pool) {
      if (seen.has(id)) continue;
      seen.add(id);
      chosen.push(id);
      if (chosen.length >= quota) return chosen;
    }
  }
  return chosen;
}

export interface ExecutionerTargetReplacement {
  executionerId: string;
  replacedTargetId: string;
  replacementTargetId: string | null;
}

/**
 * Replaces any Executioner's active mark that died outside daytime voting
 * (e.g. night attack or bodyguard sacrifice) with an eligible living non-self
 * player (preferring Crew not already marked/completed). Only applies to living
 * Executioners who have not yet fulfilled their quota.
 */
export function replaceFallenExecutionerTargets(params: {
  roles: Map<string, AssignedRoleRecord>;
  players: Array<{ id: string; isAlive: boolean }>;
  eliminatedPlayerIds: ReadonlySet<string>;
  rng: () => number;
}): ExecutionerTargetReplacement[] {
  const { roles, players, eliminatedPlayerIds, rng } = params;
  if (eliminatedPlayerIds.size === 0) return [];

  const livingPlayerSet = new Set(players.filter((p) => p.isAlive).map((p) => p.id));
  const replacements: ExecutionerTargetReplacement[] = [];

  for (const rec of roles.values()) {
    if (rec.roleId !== 'executioner') continue;
    if (!livingPlayerSet.has(rec.playerId)) continue;

    const completed = new Set(rec.executionerCompletedTargetIds ?? []);
    const activeIds =
      rec.executionerTargetIds && rec.executionerTargetIds.length > 0
        ? [...rec.executionerTargetIds]
        : rec.executionerTargetId
        ? [rec.executionerTargetId]
        : [];
    const quota = rec.executionerQuota ?? Math.max(1, activeIds.length);
    if (completed.size >= quota) continue;

    const nextActive: string[] = [];
    const fallenToReplace: string[] = [];

    for (const targetId of activeIds) {
      if (completed.has(targetId)) {
        nextActive.push(targetId);
        continue;
      }
      if (eliminatedPlayerIds.has(targetId) || !livingPlayerSet.has(targetId)) {
        fallenToReplace.push(targetId);
      } else {
        nextActive.push(targetId);
      }
    }

    if (fallenToReplace.length === 0) continue;

    const excluded = new Set<string>([rec.playerId, ...nextActive, ...completed]);
    const livingCrewPool = shuffle(
      players
        .filter((p) => {
          if (!p.isAlive || excluded.has(p.id)) return false;
          const tRec = roles.get(p.id);
          return tRec ? ROLE_REGISTRY[tRec.roleId].faction === 'crew' : false;
        })
        .map((p) => p.id),
      rng
    );
    const livingOtherNonExecPool = shuffle(
      players
        .filter((p) => {
          if (!p.isAlive || excluded.has(p.id)) return false;
          const tRec = roles.get(p.id);
          return tRec
            ? ROLE_REGISTRY[tRec.roleId].faction !== 'crew' && tRec.roleId !== 'executioner'
            : true;
        })
        .map((p) => p.id),
      rng
    );
    const livingAnyFallback = shuffle(
      players
        .filter((p) => p.isAlive && !excluded.has(p.id))
        .map((p) => p.id),
      rng
    );
    const candidateQueue = [...livingCrewPool, ...livingOtherNonExecPool, ...livingAnyFallback];
    const usedReplacements = new Set<string>();

    for (const fallenId of fallenToReplace) {
      let replacementId: string | null = null;
      for (const cand of candidateQueue) {
        if (usedReplacements.has(cand) || excluded.has(cand)) continue;
        replacementId = cand;
        usedReplacements.add(cand);
        excluded.add(cand);
        nextActive.push(cand);
        break;
      }
      replacements.push({
        executionerId: rec.playerId,
        replacedTargetId: fallenId,
        replacementTargetId: replacementId,
      });
    }

    rec.executionerTargetIds = nextActive;
    rec.executionerTargetId = nextActive.find((id) => !completed.has(id));
  }

  return replacements;
}

export function distributeRoles(params: {
  playerIds: string[];
  preferredCounts: Partial<Record<RoleId, number>>;
  allowInstinctCards: boolean;
  rng: () => number;
}): Map<string, AssignedRoleRecord> {
  const { playerIds, preferredCounts, allowInstinctCards, rng } = params;
  const pool = buildBalancedRolePool(playerIds.length, preferredCounts);
  const shuffledRoles = shuffle(pool, rng);
  const shuffledPlayers = shuffle(playerIds, rng);
  const instinctIds = Object.keys(INSTINCT_CARD_REGISTRY) as InstinctCardId[];

  const result = new Map<string, AssignedRoleRecord>();

  for (let i = 0; i < shuffledPlayers.length; i++) {
    const playerId = shuffledPlayers[i];
    const roleId = shuffledRoles[i];
    const def = ROLE_REGISTRY[roleId];

    const record: AssignedRoleRecord = {
      playerId,
      roleId,
      instinctCardUsed: false,
      usesRemaining: def.usesPerMatch,
    };

    if (roleId === 'crew_member' && allowInstinctCards) {
      const cardIndex = Math.floor(rng() * instinctIds.length);
      record.instinctCardId = instinctIds[cardIndex];
    }

    result.set(playerId, record);
  }

  // Assign Multi-Target Executioner (Option C) marks: Crew-first, distinct, never self
  const quota = getExecutionerQuota(playerIds.length);
  for (const record of result.values()) {
    if (record.roleId === 'executioner') {
      const targets = pickInitialExecutionerTargets({
        executionerId: record.playerId,
        quota,
        roles: result,
        playerIds,
        rng,
      });
      record.executionerQuota = Math.max(1, Math.min(quota, targets.length || quota));
      record.executionerTargetIds = targets;
      record.executionerCompletedTargetIds = [];
      record.executionerTargetId = targets[0];
    }
  }

  return result;
}

/**
 * Retained strictly for legacy test imports; Stage E maintains Crew win on Assassin death
 * without promoting Imposter helpers.
 */
export function maybePromoteAssassin(params: {
  roles: Map<string, AssignedRoleRecord>;
  alivePlayerIds: Set<string>;
}): string | null {
  const { roles, alivePlayerIds } = params;

  for (const [playerId, rec] of roles.entries()) {
    if (alivePlayerIds.has(playerId) && rec.roleId === 'assassin') {
      return null;
    }
  }

  const candidates = Array.from(roles.entries())
    .filter(
      ([playerId, rec]) =>
        alivePlayerIds.has(playerId) && ROLE_REGISTRY[rec.roleId].faction === 'imposter'
    )
    .sort((a, b) => {
      const prioA = ROLE_REGISTRY[a[1].roleId].leadershipPriority ?? 0;
      const prioB = ROLE_REGISTRY[b[1].roleId].leadershipPriority ?? 0;
      return prioB - prioA;
    });

  if (candidates.length === 0) {
    return null;
  }

  const [promotedId, record] = candidates[0];
  record.roleId = 'assassin';
  record.promotedToAssassin = true;
  return promotedId;
}
