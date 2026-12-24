import type { GamePhase } from '../../shared/types.ts';

export const ALLOWED_TRANSITIONS: Record<GamePhase, GamePhase[]> = {
  LOBBY: ['ROLE_ASSIGNMENT'],
  ROLE_ASSIGNMENT: ['ROLE_BRIEFING', 'LOBBY'],
  ROLE_BRIEFING: ['NIGHT_INTRO', 'LOBBY'],
  NIGHT_INTRO: ['NIGHT_ACTIONS'],
  NIGHT_ACTIONS: ['NIGHT_RESOLUTION'],
  NIGHT_RESOLUTION: ['MORNING_ANNOUNCEMENT'],
  MORNING_ANNOUNCEMENT: ['VICTORY_CHECK', 'DISCUSSION'],
  DISCUSSION: ['VOTING'],
  VOTING: ['EXECUTION'],
  EXECUTION: ['VICTORY_CHECK'],
  VICTORY_CHECK: ['GAME_OVER', 'NIGHT_INTRO', 'DISCUSSION'],
  GAME_OVER: ['LOBBY'],
};

export function canTransition(from: GamePhase, to: GamePhase): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export function assertTransition(from: GamePhase, to: GamePhase): void {
  if (!canTransition(from, to)) {
    throw new Error(`Invalid phase transition: ${from} -> ${to}`);
  }
}

export function isMatchActive(phase: GamePhase): boolean {
  return phase !== 'LOBBY' && phase !== 'GAME_OVER';
}

export function canPauseInPhase(phase: GamePhase): boolean {
  return phase !== 'LOBBY' && phase !== 'GAME_OVER';
}

export function getNextDefaultPhase(
  current: GamePhase,
  options?: { gameOver?: boolean; cameFromMorning?: boolean }
): GamePhase | null {
  switch (current) {
    case 'LOBBY':
      return 'ROLE_ASSIGNMENT';
    case 'ROLE_ASSIGNMENT':
      return 'ROLE_BRIEFING';
    case 'ROLE_BRIEFING':
      return 'NIGHT_INTRO';
    case 'NIGHT_INTRO':
      return 'NIGHT_ACTIONS';
    case 'NIGHT_ACTIONS':
      return 'NIGHT_RESOLUTION';
    case 'NIGHT_RESOLUTION':
      return 'MORNING_ANNOUNCEMENT';
    case 'MORNING_ANNOUNCEMENT':
      return options?.cameFromMorning ? 'VICTORY_CHECK' : 'DISCUSSION';
    case 'DISCUSSION':
      return 'VOTING';
    case 'VOTING':
      return 'EXECUTION';
    case 'EXECUTION':
      return 'VICTORY_CHECK';
    case 'VICTORY_CHECK':
      return options?.gameOver ? 'GAME_OVER' : options?.cameFromMorning ? 'DISCUSSION' : 'NIGHT_INTRO';
    case 'GAME_OVER':
      return 'LOBBY';
    default:
      return null;
  }
}
