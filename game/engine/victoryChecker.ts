import type { Faction, RoleId, VictorySummaryDTO } from '../../shared/types.ts';
import { ROLE_REGISTRY } from '../roles/roleRegistry.ts';
import type { AssignedRoleRecord } from './roleDistributor.ts';

export interface VictoryCheckPlayer {
  id: string;
  name: string;
  avatar: VictorySummaryDTO['fullRoster'][number]['avatar'];
  isAlive: boolean;
}

export interface VictoryCheckResult {
  isGameOver: boolean;
  winningFaction: Faction | 'none';
  reason: string;
  independentWinners: VictorySummaryDTO['independentWinners'];
  jokerJustWonPlayerId?: string;
}

/**
 * Evaluates Crew, Imposter, and Independent victory conditions cleanly.
 * Note:
 * - Crew wins when ALL Imposters are eliminated.
 * - Imposters win when surviving Imposters reach parity with all other active players.
 * - Joker wins immediately when voted out during the day (does not necessarily end the match).
 * - Executioner wins when their assigned target is voted out during the day.
 * - Survivor wins if alive when the main match ends.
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

    // Executioner objective check
    for (const p of players) {
      const rec = roles.get(p.id);
      if (
        rec?.roleId === 'executioner' &&
        rec.executionerTargetId === votedOutPlayerId &&
        !hasWinner(p.id)
      ) {
        independentWinners.push({
          playerId: p.id,
          playerName: p.name,
          roleId: 'executioner',
          roleName: ROLE_REGISTRY.executioner.name,
          objective: `Saw their marked target (${votedPlayer?.name ?? 'target'}) voted out.`,
        });
      }
    }
  }

  let aliveImposters = 0;
  let aliveOthers = 0;

  for (const p of players) {
    if (!p.isAlive) continue;
    const rec = roles.get(p.id);
    if (!rec) continue;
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

  if (aliveImposters === 0) {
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
