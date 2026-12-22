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
  executionerTargetId?: string;
  usesRemaining?: number;
  lastProtectedTargetId?: string;
  lastUsedNight?: number;
  promotedToAssassin?: boolean;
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

  // Assign Executioner targets (must be a living Crew member, never self)
  const crewTargets = Array.from(result.values())
    .filter((r) => ROLE_REGISTRY[r.roleId].faction === 'crew')
    .map((r) => r.playerId);

  for (const record of result.values()) {
    if (record.roleId === 'executioner') {
      const eligible = crewTargets.filter((id) => id !== record.playerId);
      const fallback = playerIds.filter((id) => id !== record.playerId);
      const source = eligible.length > 0 ? eligible : fallback;
      if (source.length > 0) {
        record.executionerTargetId = source[Math.floor(rng() * source.length)];
      }
    }
  }

  return result;
}

/**
 * If the current Assassin dies, promote the surviving Imposter with the highest
 * configured leadership priority to become the new Assassin.
 */
export function maybePromoteAssassin(params: {
  roles: Map<string, AssignedRoleRecord>;
  alivePlayerIds: Set<string>;
}): string | null {
  const { roles, alivePlayerIds } = params;

  // Check if a living Assassin already exists
  for (const [playerId, rec] of roles.entries()) {
    if (alivePlayerIds.has(playerId) && rec.roleId === 'assassin') {
      return null;
    }
  }

  // Find living Imposters ordered by leadershipPriority descending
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
