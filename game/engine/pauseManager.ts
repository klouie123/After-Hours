import type { GamePhase } from '../../shared/types.ts';
import { canPauseInPhase } from './stateMachine.ts';

export interface PauseRecord {
  isPaused: boolean;
  pausedByPlayerId: string | null;
  pausedByName: string | null;
  pausedAt: number | null;
  pausedFromPhase: GamePhase | null;
  pausedRemainingMs: number | null;
  pausedNightRemainingMs: number | null;
  pauseVersion: number;
}

export function createInitialPauseRecord(): PauseRecord {
  return {
    isPaused: false,
    pausedByPlayerId: null,
    pausedByName: null,
    pausedAt: null,
    pausedFromPhase: null,
    pausedRemainingMs: null,
    pausedNightRemainingMs: null,
    pauseVersion: 0,
  };
}

export function applyPause(params: {
  current: PauseRecord;
  phase: GamePhase;
  phaseDeadlineAt: number | null;
  nightStepDeadlineAt: number | null;
  actorPlayerId: string;
  actorName: string;
  expectedPauseVersion?: number;
  now: number;
}): { ok: true; next: PauseRecord } | { ok: false; status: number; error: string } {
  const {
    current,
    phase,
    phaseDeadlineAt,
    nightStepDeadlineAt,
    actorPlayerId,
    actorName,
    expectedPauseVersion,
    now,
  } = params;

  if (!canPauseInPhase(phase)) {
    return {
      ok: false,
      status: 400,
      error: 'Cannot pause outside an active match.',
    };
  }

  if (expectedPauseVersion !== undefined && expectedPauseVersion !== current.pauseVersion) {
    return {
      ok: false,
      status: 409,
      error: 'Pause state has already changed.',
    };
  }

  if (current.isPaused) {
    return {
      ok: false,
      status: 409,
      error: 'The match is already paused.',
    };
  }

  const remainingMs = phaseDeadlineAt !== null ? Math.max(1000, phaseDeadlineAt - now) : null;
  const nightRemainingMs =
    nightStepDeadlineAt !== null ? Math.max(1000, nightStepDeadlineAt - now) : null;

  return {
    ok: true,
    next: {
      isPaused: true,
      pausedByPlayerId: actorPlayerId,
      pausedByName: actorName,
      pausedAt: now,
      pausedFromPhase: phase,
      pausedRemainingMs: remainingMs,
      pausedNightRemainingMs: nightRemainingMs,
      pauseVersion: current.pauseVersion + 1,
    },
  };
}

export function canPlayerResume(params: {
  pause: PauseRecord;
  playerId: string;
  isHost: boolean;
}): boolean {
  if (!params.pause.isPaused) return false;
  return params.isHost || params.pause.pausedByPlayerId === params.playerId;
}

export function applyResume(params: {
  current: PauseRecord;
  actorPlayerId: string;
  actorIsHost: boolean;
  expectedPauseVersion?: number;
  now: number;
}):
  | {
      ok: true;
      next: PauseRecord;
      restoredPhaseDeadlineAt: number | null;
      restoredNightStepDeadlineAt: number | null;
    }
  | { ok: false; status: number; error: string } {
  const { current, actorPlayerId, actorIsHost, expectedPauseVersion, now } = params;

  if (expectedPauseVersion !== undefined && expectedPauseVersion !== current.pauseVersion) {
    return {
      ok: false,
      status: 409,
      error: 'Pause state has already changed.',
    };
  }

  if (!current.isPaused) {
    return {
      ok: false,
      status: 409,
      error: 'The match is not currently paused.',
    };
  }

  if (!canPlayerResume({ pause: current, playerId: actorPlayerId, isHost: actorIsHost })) {
    return {
      ok: false,
      status: 403,
      error: 'Only the host or the player who paused can resume the match.',
    };
  }

  const restoredPhaseDeadlineAt =
    current.pausedRemainingMs !== null ? now + Math.max(1000, current.pausedRemainingMs) : null;
  const restoredNightStepDeadlineAt =
    current.pausedNightRemainingMs !== null
      ? now + Math.max(1000, current.pausedNightRemainingMs)
      : null;

  return {
    ok: true,
    restoredPhaseDeadlineAt,
    restoredNightStepDeadlineAt,
    next: {
      isPaused: false,
      pausedByPlayerId: null,
      pausedByName: null,
      pausedAt: null,
      pausedFromPhase: null,
      pausedRemainingMs: null,
      pausedNightRemainingMs: null,
      pauseVersion: current.pauseVersion + 1,
    },
  };
}
