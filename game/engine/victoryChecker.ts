import type { Faction, RoleId, VictorySummaryDTO } from '../../shared/types.ts';
import { ROLE_REGISTRY } from '../roles/roleRegistry.ts';
import type { AssignedRoleRecord } from './roleDistributor.ts';

export interface VictoryCheckPlayer {
  id: string;
  name: string;
  avatar: VictorySummaryDTO['fullRoster'][number]['avatar'];
  isAlive: boolean;
  eliminationReason?: 'night_attack' | 'day_vote' | 'bodyguard_sacrifice';
  eliminatedDay?: number;
}

export interface ExecutionerProgressUpdate {
  playerId: string;
  eliminatedTargetId: string;
  completedCount: number;
  quota: number;
  justWon: boolean;
}

export interface VictoryCheckResult {
  isGameOver: boolean;
  winningFaction: Faction | 'none';
  reason: string;
  independentWinners: VictorySummaryDTO['independentWinners'];
  jokerJustWonPlayerId?: string;
  executionerJustWonPlayerIds?: string[];
  executionerProgressUpdates?: ExecutionerProgressUpdate[];
}

/**
 * Evaluates Crew, Imposter, and Independent victory conditions with a strict priority order:
 * 1. Independent daytime-vote objectives (non-ending):
 *    - Joker wins immediately when voted out during the day.
 *    - Executioner (Option C) advances quota when an assigned mark is voted out during the day
 *      while the Executioner remains alive, claiming independent victory upon reaching quota.
 * 2. Mutually exclusive faction match-end conditions:
 *    - Crew wins immediately if the Assassin is eliminated (even if Imposter helpers remain alive).
 *    - Crew wins if all Imposters are eliminated (aliveImposters === 0).
 *    - Imposters win when surviving Imposters reach parity with all other active players.
 * 3. End-of-match independent check (when isGameOver is true):
 *    - Survivor wins if alive when the match ends.
 */
export function evaluateVictory(params: {
  players: VictoryCheckPlayer[];
  roles: Map<string, AssignedRoleRecord>;
  votedOutPlayerId?: string | null;
  priorIndependentWinners?: VictorySummaryDTO['independentWinners'];
}): VictoryCheckResult {
  const { players, roles, votedOutPlayerId } = params;
  const independentWinners = [...(params.priorIndependentWinners ?? [])];

  const hasWinner = (playerId: string) =>
    independentWinners.some((w) => w.playerId === playerId);

  let jokerJustWonPlayerId: string | undefined;
  const executionerJustWonPlayerIds: string[] = [];
  const executionerProgressUpdates: ExecutionerProgressUpdate[] = [];

  if (votedOutPlayerId) {
    const votedPlayer = players.find((p) => p.id === votedOutPlayerId);
    const votedRole = roles.get(votedOutPlayerId);
    if (votedPlayer && votedRole?.roleId === 'joker' && !hasWinner(votedPlayer.id)) {
      jokerJustWonPlayerId = votedPlayer.id;
      independentWinners.push({
        playerId: votedPlayer.id,
        playerName: votedPlayer.name,
        roleId: 'joker',
        roleName: ROLE_REGISTRY.joker.name,
        objective: 'Voted out by the council during daytime execution.',
      });
    }

    // Executioner (Option C) objective check: must remain ALIVE when target is voted out
    for (const p of players) {
      if (!p.isAlive) continue;
      const rec = roles.get(p.id);
      if (rec?.roleId !== 'executioner' || hasWinner(p.id)) continue;

      const activeTargets =
        rec.executionerTargetIds && rec.executionerTargetIds.length > 0
          ? rec.executionerTargetIds
          : rec.executionerTargetId
          ? [rec.executionerTargetId]
          : [];
      const completed = rec.executionerCompletedTargetIds ?? [];
      const quota =
        rec.executionerQuota ??
        (rec.executionerTargetIds && rec.executionerTargetIds.length > 0
          ? rec.executionerTargetIds.length
          : 1);

      if (!activeTargets.includes(votedOutPlayerId) || completed.includes(votedOutPlayerId)) {
        continue;
      }

      const nextCompletedCount = completed.length + 1;
      const justWon = nextCompletedCount >= quota;
      executionerProgressUpdates.push({
        playerId: p.id,
        eliminatedTargetId: votedOutPlayerId,
        completedCount: nextCompletedCount,
        quota,
        justWon,
      });

      if (justWon) {
        executionerJustWonPlayerIds.push(p.id);
        independentWinners.push({
          playerId: p.id,
          playerName: p.name,
          roleId: 'executioner',
          roleName: ROLE_REGISTRY.executioner.name,
          objective:
            quota > 1
              ? `Saw all ${quota} marked targets condemned by daytime council votes while surviving.`
              : `Saw their marked target (${votedPlayer?.name ?? 'target'}) voted out.`,
        });
      }
    }
  }

  let hasAnyAssassin = false;
  let aliveAssassin = false;
  let aliveImposters = 0;
  let aliveOthers = 0;

  for (const p of players) {
    const rec = roles.get(p.id);
    if (!rec) continue;
    const isAssassin = rec.roleId === 'assassin';
    if (isAssassin) {
      hasAnyAssassin = true;
      if (p.isAlive) aliveAssassin = true;
    }
    if (!p.isAlive) continue;
    const faction = ROLE_REGISTRY[rec.roleId].faction;
    if (faction === 'imposter') {
      aliveImposters += 1;
    } else {
      aliveOthers += 1;
    }
  }

  let isGameOver = false;
  let winningFaction: Faction | 'none' = 'none';
  let reason = '';

  if (hasAnyAssassin && !aliveAssassin) {
    isGameOver = true;
    winningFaction = 'crew';
    reason = 'The Assassin has been eliminated. The Crew claims victory.';
  } else if (aliveImposters === 0) {
    isGameOver = true;
    winningFaction = 'crew';
    reason = 'Every Imposter has been eliminated. The Crew survives the night.';
  } else if (aliveImposters >= aliveOthers) {
    isGameOver = true;
    winningFaction = 'imposter';
    reason = 'Imposters have reached parity with the remaining guests.';
  }

  if (isGameOver) {
    // Evaluate Survivors alive at the end of the match
    for (const p of players) {
      const rec = roles.get(p.id);
      if (p.isAlive && rec?.roleId === 'survivor' && !hasWinner(p.id)) {
        independentWinners.push({
          playerId: p.id,
          playerName: p.name,
          roleId: 'survivor',
          roleName: ROLE_REGISTRY.survivor.name,
          objective: 'Remained alive until the gathering concluded.',
        });
      }
    }
  }

  return {
    isGameOver,
    winningFaction,
    reason,
    independentWinners,
    jokerJustWonPlayerId,
    executionerJustWonPlayerIds:
      executionerJustWonPlayerIds.length > 0 ? executionerJustWonPlayerIds : undefined,
    executionerProgressUpdates:
      executionerProgressUpdates.length > 0 ? executionerProgressUpdates : undefined,
  };
}

export function buildVictorySummary(params: {
  players: VictoryCheckPlayer[];
  roles: Map<string, AssignedRoleRecord>;
  result: VictoryCheckResult;
  totalDays: number;
  endedAt: number;
}): VictorySummaryDTO {
  const { players, roles, result, totalDays, endedAt } = params;
  const indepSet = new Set(result.independentWinners.map((w) => w.playerId));

  const fullRoster = players.map((p) => {
    const rec = roles.get(p.id);
    const roleId: RoleId = rec?.roleId ?? 'crew_member';
    const def = ROLE_REGISTRY[roleId];
    const won =
      def.faction === result.winningFaction || indepSet.has(p.id);
    return {
      playerId: p.id,
      playerName: p.name,
      avatar: p.avatar,
      roleId,
      roleName: def.name,
      faction: def.faction,
      isAlive: p.isAlive,
      won,
      ...(p.eliminationReason ? { eliminationReason: p.eliminationReason } : {}),
      ...(p.eliminatedDay !== undefined ? { eliminatedDay: p.eliminatedDay } : {}),
    };
  });

  const winners = fullRoster
    .filter((r) => r.won)
    .map((r) => ({
      playerId: r.playerId,
      playerName: r.playerName,
      roleId: r.roleId,
      roleName: r.roleName,
      faction: r.faction,
    }));

  return {
    winningFaction: result.winningFaction,
    reason: result.reason,
    independentWinners: result.independentWinners,
    winners,
    fullRoster,
    endedAt,
    totalDays,
  };
}
