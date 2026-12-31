import { z } from 'zod';
import type { GamePhase } from '../shared/types.ts';
import {
  GHOST_TASK_RATE_LIMIT_MESSAGE,
  buildGhostTaskRateLimitKey,
  type RateLimitResult,
} from './rateLimiter.ts';
import {
  GHOST_EVIDENCE_STATIONS,
  GHOST_STATION_BY_ID,
  GHOST_TASK_COOLDOWN_MS,
  GHOST_TASK_MIN_DWELL_MS,
  MAX_ACTIVE_TASKS_PER_GHOST,
  MAX_EVIDENCE_CLUES,
  computeEvidenceQuota,
  generateGhostTaskChallenge,
  hashEvidenceSeed,
  isWithinGhostStationRange,
  verifyGhostTaskAnswer,
  type ForgottenEvidenceClueDTO,
  type ForgottenEvidenceClientDTO,
  type GhostLedgerFacts,
  type GhostStationId,
  type GhostTaskClientDTO,
  type PersistedGhostEvidenceState,
  type PersistedGhostTaskRecord,
} from '../shared/ghostEvidence.ts';
import { ROLE_REGISTRY } from '../game/roles/roleRegistry.ts';
import type { AssignedRoleRecord } from '../game/engine/roleDistributor.ts';

export interface GhostEvidenceRoomLike {
  id: string;
  matchId?: string;
  phase: GamePhase;
  dayNumber: number;
  settings: {
    gameMode: '2d' | '3d';
    revealRoleOnElimination: boolean;
  };
  pause: {
    isPaused: boolean;
  };
  judgment?: {
    exilePlayerId?: string | null;
  } | null;
  players: Map<
    string,
    {
      id: string;
      isAlive: boolean;
      isBot?: boolean;
      eliminationReason?: 'night_attack' | 'day_vote' | 'bodyguard_sacrifice';
    }
  >;
  roles: Map<string, AssignedRoleRecord>;
  ghostEvidence?: GhostEvidenceState | null;
}

export interface GhostEvidenceState {
  matchId: string;
  initialPlayerCount: number;
  milestoneUnitSize: number;
  maxUnits: number;
  perGhostCap: number;
  completedUnits: number;
  unlockedClues: ForgottenEvidenceClueDTO[];
  tasksByPlayer: Map<string, PersistedGhostTaskRecord[]>;
  completedTaskIds: Set<string>;
  completedCountByPlayer: Map<string, number>;
  lastCompletedAtByPlayer: Map<string, number>;
  processedIdempotencyKeys: Set<string>;
  nextTaskOrdinalByPlayer: Map<string, number>;
  ledgerFacts: GhostLedgerFacts;
}

export interface GhostTaskSubmissionResult {
  ok: true;
  alreadyProcessed: boolean;
  completedUnits: number;
  maxUnits: number;
  newlyUnlockedClue: ForgottenEvidenceClueDTO | null;
}

export interface GhostTaskSubmissionError {
  ok: false;
  status: number;
  error: string;
}

function emptyLedgerFacts(): GhostLedgerFacts {
  return {
    anySaveOccurred: false,
    anySilenceOccurred: false,
    anyDeceptionOccurred: false,
    anyMultiStrikeNight: false,
    peacefulNightNumbers: [],
  };
}

function resolveMatchId(room: GhostEvidenceRoomLike): string {
  return typeof room.matchId === 'string' && room.matchId.trim().length > 0
    ? room.matchId.trim()
    : 'm1';
}

function isPlayerActivelyExiling(room: GhostEvidenceRoomLike, playerId: string): boolean {
  return Boolean(room.phase === 'EXECUTION' && room.judgment?.exilePlayerId === playerId);
}

export function createEmptyGhostEvidenceState(
  matchId: string,
  initialPlayerCount: number
): GhostEvidenceState {
  const quota = computeEvidenceQuota(initialPlayerCount);
  return {
    matchId,
    initialPlayerCount: Math.max(6, Math.min(20, Math.round(initialPlayerCount))),
    milestoneUnitSize: quota.milestoneUnitSize,
    maxUnits: quota.maxUnits,
    perGhostCap: quota.perGhostCap,
    completedUnits: 0,
    unlockedClues: [],
    tasksByPlayer: new Map(),
    completedTaskIds: new Set(),
    completedCountByPlayer: new Map(),
    lastCompletedAtByPlayer: new Map(),
    processedIdempotencyKeys: new Set(),
    nextTaskOrdinalByPlayer: new Map(),
    ledgerFacts: emptyLedgerFacts(),
  };
}

export function ensureGhostEvidenceState(room: GhostEvidenceRoomLike): GhostEvidenceState | null {
  if (room.settings.gameMode !== '3d') return null;
  const matchId = resolveMatchId(room);
  if (room.ghostEvidence && room.ghostEvidence.matchId === matchId) {
    return room.ghostEvidence;
  }
  const created = createEmptyGhostEvidenceState(matchId, Math.max(6, room.players.size));
  room.ghostEvidence = created;
  return created;
}

/**
 * Records strictly neutral, aggregate night-resolution mechanics for truthful clue synthesis.
 * Never stores actor/target IDs, names, or secret role assignments.
 */
export function recordNightLedgerFacts(
  room: GhostEvidenceRoomLike,
  facts: {
    nightNumber: number;
    hadSave: boolean;
    hadSilence: boolean;
    hadDeception: boolean;
    hadMultiStrike: boolean;
    deathCount: number;
  }
): void {
  const state = ensureGhostEvidenceState(room);
  if (!state) return;
  if (facts.hadSave) state.ledgerFacts.anySaveOccurred = true;
  if (facts.hadSilence) state.ledgerFacts.anySilenceOccurred = true;
  if (facts.hadDeception) state.ledgerFacts.anyDeceptionOccurred = true;
  if (facts.hadMultiStrike) state.ledgerFacts.anyMultiStrikeNight = true;
  if (
    facts.deathCount === 0 &&
    facts.nightNumber >= 2 &&
    !state.ledgerFacts.peacefulNightNumbers.includes(facts.nightNumber)
  ) {
    state.ledgerFacts.peacefulNightNumbers.push(facts.nightNumber);
  }
}

/**
 * Deterministically assigns up to `MAX_ACTIVE_TASKS_PER_GHOST` tasks across distinct stations.
 * Fairness invariant: NEVER inspects `roleId` or `faction` — every eliminated participant
 * receives equal eligibility, difficulty, and pacing.
 */
export function ensureGhostTasksAssigned(
  room: GhostEvidenceRoomLike,
  playerId: string,
  now = Date.now()
): PersistedGhostTaskRecord[] {
  const state = ensureGhostEvidenceState(room);
  if (!state) return [];
  const player = room.players.get(playerId);
  if (!player || player.isAlive) return [];
  if (room.phase === 'LOBBY' || room.phase === 'GAME_OVER') return [];
  if (isPlayerActivelyExiling(room, playerId)) return [];

  const completedByPlayer = state.completedCountByPlayer.get(playerId) ?? 0;
  const existing = state.tasksByPlayer.get(playerId) ?? [];
  const active = existing.filter((t) => t.status === 'assigned' && t.matchId === state.matchId);
  const remainingPersonalAllowance = Math.max(0, state.perGhostCap - completedByPlayer - active.length);
  const remainingSharedAllowance = Math.max(0, state.maxUnits - state.completedUnits - active.length);
  const toAssign = Math.min(
    MAX_ACTIVE_TASKS_PER_GHOST - active.length,
    remainingPersonalAllowance,
    remainingSharedAllowance
  );

  if (toAssign <= 0) {
    state.tasksByPlayer.set(playerId, active);
    return active;
  }

  const usedStationIds = new Set<GhostStationId>(active.map((t) => t.stationId));
  let ordinal = state.nextTaskOrdinalByPlayer.get(playerId) ?? 0;

  for (let i = 0; i < toAssign; i++) {
    const available = GHOST_EVIDENCE_STATIONS.filter((s) => !usedStationIds.has(s.stationId));
    const pool = available.length > 0 ? available : GHOST_EVIDENCE_STATIONS;
    const seed = `${state.matchId}:${playerId}:task:${ordinal}`;
    const pickIdx = hashEvidenceSeed(seed) % pool.length;
    const spec = pool[pickIdx];
    const { challenge, solution } = generateGhostTaskChallenge(seed, spec.category);
    const taskId = `gt-${state.matchId}-${hashEvidenceSeed(`${seed}:id`).toString(36)}-${ordinal}`;

    const record: PersistedGhostTaskRecord = {
      taskId,
      ownerPlayerId: playerId,
      matchId: state.matchId,
      stationId: spec.stationId,
      category: spec.category,
      status: 'assigned',
      challenge,
      solution,
      assignedAt: now,
      minReadyAt: now + Math.max(GHOST_TASK_MIN_DWELL_MS, spec.minDwellMs),
    };
    active.push(record);
    usedStationIds.add(spec.stationId);
    ordinal += 1;
  }

  state.nextTaskOrdinalByPlayer.set(playerId, ordinal);
  state.tasksByPlayer.set(playerId, active);
  return active;
}

/**
 * Shifts active task dwell and cooldown timers forward on unpause so pausing
 * never bypasses server validation or freezes a ghost out of progress.
 */
export function shiftGhostEvidenceTimersOnResume(
  room: GhostEvidenceRoomLike,
  pausedDurationMs: number
): void {
  const state = room.ghostEvidence;
  if (!state || !Number.isFinite(pausedDurationMs) || pausedDurationMs <= 0) return;

  for (const tasks of state.tasksByPlayer.values()) {
    for (const t of tasks) {
      if (t.status === 'assigned') {
        t.assignedAt += pausedDurationMs;
        t.minReadyAt += pausedDurationMs;
      }
    }
  }
  for (const [playerId, lastAt] of state.lastCompletedAtByPlayer.entries()) {
    state.lastCompletedAtByPlayer.set(playerId, lastAt + pausedDurationMs);
  }
}

/**
 * Generates a 100% truthful, non-identifying Clue for the given milestone tier.
 * Strict guarantees:
 * - Never names any living player, Assassin, or seat index.
 * - Never leaks exact hidden roles of living players or unrevealed dead players.
 * - Guards fallen-faction tallies with `deadCount >= 2` when `revealRoleOnElimination` is false.
 */
export function synthesizeTruthfulClue(
  room: GhostEvidenceRoomLike,
  state: GhostEvidenceState,
  tier: 1 | 2 | 3,
  now: number
): ForgottenEvidenceClueDTO {
  const clueId = `${state.matchId}:clue:${tier}`;
  const usedTexts = new Set(state.unlockedClues.map((c) => c.text));

  const deadPlayers = Array.from(room.players.values()).filter((p) => !p.isAlive);
  const deadCount = deadPlayers.length;
  const canShareFallenFactionTally = deadCount >= 2;

  const candidates: Array<{ title: string; text: string }> = [];

  if (canShareFallenFactionTally) {
    let deadCrew = 0;
    let deadImposter = 0;
    let deadIndep = 0;
    for (const p of deadPlayers) {
      const rec = room.roles.get(p.id);
      if (!rec) continue;
      const faction = ROLE_REGISTRY[rec.roleId].faction;
      if (faction === 'crew') deadCrew += 1;
      else if (faction === 'imposter') deadImposter += 1;
      else deadIndep += 1;
    }
    candidates.push({
      title: 'The Fallen Ledger',
      text: `Across ${deadCount} fallen souls recorded in the manor: ${deadCrew} Crew, ${deadImposter} Shadow, and ${deadIndep} Outsider${deadIndep === 1 ? '' : 's'}.`,
    });
    candidates.push({
      title: 'Shadow Count Among the Fallen',
      text: `${deadImposter} of the ${deadCount} fallen belonged to the Shadow faction.`,
    });
  }

  // Truthful aggregate settled night-ledger facts (no actor/target names, no roles)
  if (state.ledgerFacts.anySaveOccurred) {
    candidates.push({
      title: 'An Unseen Shield Held',
      text: 'At least once after dusk, a protective vigil prevented bloodshed before dawn.',
    });
  }
  if (state.ledgerFacts.anySilenceOccurred) {
    candidates.push({
      title: 'Ink Upon a Doorway',
      text: 'Silencing ink sealed at least one voice during a past night.',
    });
  }
  if (state.ledgerFacts.anyDeceptionOccurred) {
    candidates.push({
      title: 'Altered Records',
      text: 'Deception tampered with an investigative trail during a settled night.',
    });
  }
  if (state.ledgerFacts.anyMultiStrikeNight) {
    candidates.push({
      title: 'Crossed Steel in Darkness',
      text: 'More than one strike echoed during a single past night.',
    });
  }
  if (state.ledgerFacts.peacefulNightNumbers.length > 0) {
    const nightNum = state.ledgerFacts.peacefulNightNumbers[state.ledgerFacts.peacefulNightNumbers.length - 1];
    candidates.push({
      title: 'A Quiet Vigil',
      text: `No life was claimed on Night ${nightNum}: either the shadows withheld their hand or protection held.`,
    });
  }

  // Safe neutral fallback based purely on settled elimination counts (zero faction leakage)
  const nightFalls = deadPlayers.filter((p) => p.eliminationReason === 'night_attack').length;
  const voteFalls = deadPlayers.filter((p) => p.eliminationReason === 'day_vote').length;
  const sacrificeFalls = deadPlayers.filter((p) => p.eliminationReason === 'bodyguard_sacrifice').length;
  candidates.push({
    title: 'Echo of the Manor Log',
    text: `So far, ${nightFalls} fell after dusk, ${voteFalls} by council verdict, and ${sacrificeFalls} through sacrifice.`,
  });
  const aliveCount = Array.from(room.players.values()).filter((p) => p.isAlive).length;
  candidates.push({
    title: 'Living Assembly Census',
    text: `${aliveCount} living ${aliveCount === 1 ? 'guest remains' : 'guests remain'} in the manor.`,
  });

  const chosen = candidates.find((c) => !usedTexts.has(c.text)) ?? candidates[candidates.length - 1];
  return {
    clueId,
    tier,
    title: chosen.title,
    text: chosen.text,
    unlockedAt: now,
    unlockedDay: room.dayNumber,
    unlockedPhase: room.phase,
  };
}

/**
 * Authoritative validator & processor for BOTH human and bot Ghost Realm task submissions.
 * Zero shortcuts exist for bots or clients — every check runs uniformly here.
 */
export function submitGhostTaskAction(
  room: GhostEvidenceRoomLike,
  player: { id: string; isAlive: boolean; isBot?: boolean } | null,
  params: {
    taskId: string;
    answer: unknown;
    idempotencyKey?: string;
    actorPosition: { x: number; z: number; zone: string } | null;
    isDisplayMode: boolean;
    now?: number;
  }
): GhostTaskSubmissionResult | GhostTaskSubmissionError {
  const now = params.now ?? Date.now();
  if (room.settings.gameMode !== '3d') {
    return { ok: false, status: 400, error: 'Ghost tasks are only active in 3D mode.' };
  }
  if (params.isDisplayMode || !player) {
    return { ok: false, status: 403, error: 'Only eliminated participants can complete ghost tasks.' };
  }
  if (player.isAlive) {
    return { ok: false, status: 403, error: 'Living participants cannot access Ghost Realm tasks.' };
  }
  if (room.phase === 'LOBBY' || room.phase === 'GAME_OVER') {
    return { ok: false, status: 400, error: 'Ghost tasks are closed outside active matches.' };
  }
  if (room.pause.isPaused) {
    return { ok: false, status: 409, error: 'Ghost tasks are frozen while the game is paused.' };
  }
  if (isPlayerActivelyExiling(room, player.id)) {
    return { ok: false, status: 409, error: 'Finish the Manor Judgment before entering Ghost Realm tasks.' };
  }

  const state = ensureGhostEvidenceState(room);
  if (!state) {
    return { ok: false, status: 400, error: 'Forgotten Evidence is not active.' };
  }

  const idempotencyKey =
    typeof params.idempotencyKey === 'string' && params.idempotencyKey.trim().length > 0
      ? params.idempotencyKey.trim().slice(0, 128)
      : null;

  if (idempotencyKey && state.processedIdempotencyKeys.has(idempotencyKey)) {
    return {
      ok: true,
      alreadyProcessed: true,
      completedUnits: state.completedUnits,
      maxUnits: state.maxUnits,
      newlyUnlockedClue: null,
    };
  }

  if (state.completedTaskIds.has(params.taskId)) {
    return { ok: false, status: 409, error: 'This task has already been completed.' };
  }

  const playerTasks = state.tasksByPlayer.get(player.id) ?? [];
  const task = playerTasks.find((t) => t.taskId === params.taskId);
  if (!task || task.ownerPlayerId !== player.id || task.matchId !== state.matchId) {
    return { ok: false, status: 404, error: 'Ghost task not found or belongs to another match/soul.' };
  }
  if (task.status !== 'assigned') {
    return { ok: false, status: 409, error: 'Ghost task is no longer active.' };
  }

  const personalDone = state.completedCountByPlayer.get(player.id) ?? 0;
  if (personalDone >= state.perGhostCap) {
    return { ok: false, status: 409, error: 'You have reached your personal evidence contribution cap.' };
  }
  if (state.completedUnits >= state.maxUnits) {
    return { ok: false, status: 409, error: 'All Forgotten Evidence clues have already been unlocked.' };
  }

  // Enforce Ghost Realm location and authoritative shrine proximity
  if (!params.actorPosition || params.actorPosition.zone !== 'ghost_realm') {
    return { ok: false, status: 409, error: 'You must be inside the Ghost Realm to complete tasks.' };
  }
  if (!isWithinGhostStationRange(task.stationId, params.actorPosition.x, params.actorPosition.z)) {
    return { ok: false, status: 409, error: 'Move closer to the assigned evidence shrine first.' };
  }

  // Enforce unpaused dwell & cooldown guards
  if (now < task.minReadyAt) {
    return { ok: false, status: 429, error: 'Focus on the shrine a moment longer before sealing it.' };
  }
  const lastDoneAt = state.lastCompletedAtByPlayer.get(player.id) ?? 0;
  if (lastDoneAt > 0 && now - lastDoneAt < GHOST_TASK_COOLDOWN_MS) {
    return { ok: false, status: 429, error: 'Allow the spectral veil to settle before your next task.' };
  }

  // Verify challenge answer against server-authoritative solution
  if (!verifyGhostTaskAnswer(task.challenge, task.solution, params.answer)) {
    return { ok: false, status: 400, error: 'The evidence pattern does not match. Check the shrine cue and try again.' };
  }

  // Commit atomically (strictly +1 server-controlled progress unit)
  task.status = 'completed';
  task.completedAt = now;
  state.completedTaskIds.add(task.taskId);
  if (idempotencyKey) {
    state.processedIdempotencyKeys.add(idempotencyKey);
    if (state.processedIdempotencyKeys.size > 400) {
      const oldest = state.processedIdempotencyKeys.values().next().value;
      if (oldest) state.processedIdempotencyKeys.delete(oldest);
    }
  }
  state.completedCountByPlayer.set(player.id, personalDone + 1);
  state.lastCompletedAtByPlayer.set(player.id, now);
  state.completedUnits = Math.min(state.maxUnits, state.completedUnits + 1);

  // Replenish queue smoothly up to personal/match cap
  ensureGhostTasksAssigned(room, player.id, now);

  // Check if a shared milestone clue unlocked
  let newlyUnlockedClue: ForgottenEvidenceClueDTO | null = null;
  for (let tierNum = 1; tierNum <= MAX_EVIDENCE_CLUES; tierNum++) {
    const tier = tierNum as 1 | 2 | 3;
    const threshold = tier * state.milestoneUnitSize;
    const alreadyUnlocked = state.unlockedClues.some((c) => c.tier === tier);
    if (!alreadyUnlocked && state.completedUnits >= threshold) {
      newlyUnlockedClue = synthesizeTruthfulClue(room, state, tier, now);
      state.unlockedClues.push(newlyUnlockedClue);
      break;
    }
  }

  return {
    ok: true,
    alreadyProcessed: false,
    completedUnits: state.completedUnits,
    maxUnits: state.maxUnits,
    newlyUnlockedClue,
  };
}

/**
 * Projects Forgotten Evidence safely into `ClientGameState`.
 * - Returns `null` for 2D mode.
 * - Living players & Shared Display receive ONLY `unlockedClues[]` (zero personal tasks or progress counts).
 * - Eliminated non-Display players (outside active self-exile) receive `ghostProgress` for their own tasks only.
 */
export function buildForgottenEvidenceClientDTO(
  room: GhostEvidenceRoomLike,
  player: { id: string; isAlive: boolean } | null,
  isDisplayMode: boolean
): ForgottenEvidenceClientDTO | null {
  if (room.settings.gameMode !== '3d') return null;
  const state = room.ghostEvidence;
  const unlockedClues = state ? state.unlockedClues.map((c) => ({ ...c })) : [];

  const isGhostViewer = Boolean(
    !isDisplayMode &&
      player &&
      !player.isAlive &&
      !isPlayerActivelyExiling(room, player.id) &&
      room.phase !== 'LOBBY' &&
      room.phase !== 'GAME_OVER'
  );

  if (!isGhostViewer || !player) {
    return {
      enabled: true,
      unlockedClues,
    };
  }

  const activeState = ensureGhostEvidenceState(room);
  if (!activeState) {
    return { enabled: false, unlockedClues: [] };
  }

  const assigned = ensureGhostTasksAssigned(room, player.id);
  const activeTasks: GhostTaskClientDTO[] = assigned.map((t) => {
    const spec = GHOST_STATION_BY_ID[t.stationId];
    return {
      taskId: t.taskId,
      stationId: t.stationId,
      category: t.category,
      stationLabel: spec.label,
      title: spec.taskTitle,
      instruction: spec.instruction,
      status: t.status,
      challenge: {
        category: t.challenge.category,
        tokens: [...t.challenge.tokens],
        pattern: [...t.challenge.pattern],
        expectedLength: t.challenge.expectedLength,
        maxValue: t.challenge.maxValue,
      },
      minReadyAt: t.minReadyAt,
    };
  });

  const nextTier = activeState.unlockedClues.length + 1;
  const nextThresholdUnits =
    nextTier <= MAX_EVIDENCE_CLUES ? nextTier * activeState.milestoneUnitSize : null;
  const lastDoneAt = activeState.lastCompletedAtByPlayer.get(player.id) ?? 0;

  return {
    enabled: true,
    unlockedClues,
    ghostProgress: {
      sharedCompletedUnits: activeState.completedUnits,
      milestoneUnitSize: activeState.milestoneUnitSize,
      maxUnits: activeState.maxUnits,
      nextThresholdUnits,
      cluesUnlockedCount: activeState.unlockedClues.length,
      maxClues: MAX_EVIDENCE_CLUES,
      personalCompletedCount: activeState.completedCountByPlayer.get(player.id) ?? 0,
      personalCap: activeState.perGhostCap,
      activeTasks,
      activeStationIds: activeTasks.map((t) => t.stationId),
      cooldownReadyAt: lastDoneAt > 0 ? lastDoneAt + GHOST_TASK_COOLDOWN_MS : 0,
    },
  };
}

export function getNextBotGhostTask(
  room: GhostEvidenceRoomLike,
  botId: string,
  now: number
): { task: PersistedGhostTaskRecord; waypointId: string; cooldownReadyAt: number } | null {
  const state = ensureGhostEvidenceState(room);
  if (!state) return null;
  const tasks = ensureGhostTasksAssigned(room, botId, now);
  if (tasks.length === 0) return null;
  const task = tasks[0];
  const spec = GHOST_STATION_BY_ID[task.stationId];
  const lastDoneAt = state.lastCompletedAtByPlayer.get(botId) ?? 0;
  return {
    task,
    waypointId: spec.waypointId,
    cooldownReadyAt: lastDoneAt > 0 ? lastDoneAt + GHOST_TASK_COOLDOWN_MS : 0,
  };
}

export function serializeGhostEvidenceState(
  room: GhostEvidenceRoomLike
): PersistedGhostEvidenceState | undefined {
  const state = room.ghostEvidence;
  if (!state || room.phase === 'LOBBY') return undefined;

  const tasksByPlayer: Record<string, PersistedGhostTaskRecord[]> = {};
  for (const [pid, list] of state.tasksByPlayer.entries()) {
    tasksByPlayer[pid] = list.map((t) => ({
      ...t,
      challenge: {
        ...t.challenge,
        tokens: [...t.challenge.tokens],
        pattern: [...t.challenge.pattern],
      },
      solution: [...t.solution],
    }));
  }

  return {
    matchId: state.matchId,
    initialPlayerCount: state.initialPlayerCount,
    milestoneUnitSize: state.milestoneUnitSize,
    maxUnits: state.maxUnits,
    perGhostCap: state.perGhostCap,
    completedUnits: state.completedUnits,
    unlockedClues: state.unlockedClues.map((c) => ({ ...c })),
    tasksByPlayer,
    completedTaskIds: Array.from(state.completedTaskIds),
    completedCountByPlayer: Object.fromEntries(state.completedCountByPlayer.entries()),
    lastCompletedAtByPlayer: Object.fromEntries(state.lastCompletedAtByPlayer.entries()),
    processedIdempotencyKeys: Array.from(state.processedIdempotencyKeys).slice(-250),
    nextTaskOrdinalByPlayer: Object.fromEntries(state.nextTaskOrdinalByPlayer.entries()),
    ledgerFacts: {
      ...state.ledgerFacts,
      peacefulNightNumbers: [...state.ledgerFacts.peacefulNightNumbers],
    },
  };
}

export function hydrateGhostEvidenceState(
  raw: PersistedGhostEvidenceState | undefined | null
): GhostEvidenceState | null {
  if (!raw || typeof raw !== 'object' || typeof raw.matchId !== 'string') return null;
  const quota = computeEvidenceQuota(
    typeof raw.initialPlayerCount === 'number' ? raw.initialPlayerCount : 6
  );
  const tasksByPlayer = new Map<string, PersistedGhostTaskRecord[]>();
  if (raw.tasksByPlayer && typeof raw.tasksByPlayer === 'object') {
    for (const [pid, list] of Object.entries(raw.tasksByPlayer)) {
      if (!Array.isArray(list)) continue;
      tasksByPlayer.set(
        pid,
        list
          .filter((t) => t && typeof t.taskId === 'string' && typeof t.stationId === 'string')
          .map((t) => ({
            ...t,
            challenge: {
              ...t.challenge,
              tokens: Array.isArray(t.challenge?.tokens) ? t.challenge.tokens.map(String) : [],
              pattern: Array.isArray(t.challenge?.pattern) ? t.challenge.pattern.map(Number) : [],
            },
            solution: Array.isArray(t.solution) ? t.solution.map(Number) : [],
          }))
      );
    }
  }

  return {
    matchId: raw.matchId,
    initialPlayerCount:
      typeof raw.initialPlayerCount === 'number' ? Math.max(6, Math.min(20, raw.initialPlayerCount)) : 6,
    milestoneUnitSize:
      typeof raw.milestoneUnitSize === 'number' && raw.milestoneUnitSize >= 4
        ? raw.milestoneUnitSize
        : quota.milestoneUnitSize,
    maxUnits:
      typeof raw.maxUnits === 'number' && raw.maxUnits >= 12 ? raw.maxUnits : quota.maxUnits,
    perGhostCap:
      typeof raw.perGhostCap === 'number' && raw.perGhostCap >= 4
        ? raw.perGhostCap
        : quota.perGhostCap,
    completedUnits: typeof raw.completedUnits === 'number' ? Math.max(0, raw.completedUnits) : 0,
    unlockedClues: Array.isArray(raw.unlockedClues) ? raw.unlockedClues.map((c) => ({ ...c })) : [],
    tasksByPlayer,
    completedTaskIds: new Set(Array.isArray(raw.completedTaskIds) ? raw.completedTaskIds.map(String) : []),
    completedCountByPlayer: new Map(
      Object.entries(raw.completedCountByPlayer ?? {}).map(([k, v]) => [k, Number(v) || 0])
    ),
    lastCompletedAtByPlayer: new Map(
      Object.entries(raw.lastCompletedAtByPlayer ?? {}).map(([k, v]) => [k, Number(v) || 0])
    ),
    processedIdempotencyKeys: new Set(
      Array.isArray(raw.processedIdempotencyKeys) ? raw.processedIdempotencyKeys.map(String) : []
    ),
    nextTaskOrdinalByPlayer: new Map(
      Object.entries(raw.nextTaskOrdinalByPlayer ?? {}).map(([k, v]) => [k, Number(v) || 0])
    ),
    ledgerFacts: {
      anySaveOccurred: Boolean(raw.ledgerFacts?.anySaveOccurred),
      anySilenceOccurred: Boolean(raw.ledgerFacts?.anySilenceOccurred),
      anyDeceptionOccurred: Boolean(raw.ledgerFacts?.anyDeceptionOccurred),
      anyMultiStrikeNight: Boolean(raw.ledgerFacts?.anyMultiStrikeNight),
      peacefulNightNumbers: Array.isArray(raw.ledgerFacts?.peacefulNightNumbers)
        ? raw.ledgerFacts.peacefulNightNumbers.map(Number).filter(Number.isFinite)
        : [],
    },
  };
}

/** Shared HTTP + WebSocket validation schema for Ghost Realm task submissions. */
export const ghostTaskPayloadSchema = z.object({
  taskId: z.string().min(1).max(128),
  answer: z.array(z.number().int().min(0).max(10)).min(1).max(8),
  idempotencyKey: z.string().max(128).optional(),
});

export type GhostTaskPayload = z.infer<typeof ghostTaskPayloadSchema>;

export interface GhostTaskWsClientIdentity {
  roomId: string;
  playerId: string | null;
  isDisplayMode: boolean;
}

export type GhostTaskWsResponse =
  | {
      type: 'ghost:task_result';
      ok: true;
      alreadyProcessed: boolean;
      clueUnlocked: boolean;
    }
  | {
      type: 'ghost:task_result';
      ok: false;
      status: number;
      error: string;
      retryAfterSec?: number;
    };

/**
 * Shared WebSocket `ghost:task_submit` processor ensuring identical auth,
 * per-authenticated-(roomId, playerId) rate limiting, payload validation, and
 * `submitGhostTask()` authority as HTTP `POST /api/game/ghost-task`.
 */
export function processGhostTaskWsSubmission<
  TRoom extends GhostEvidenceRoomLike,
  TPlayer extends { id: string; isAlive: boolean; isBot?: boolean },
>(params: {
  client: GhostTaskWsClientIdentity | null;
  rawMessage: unknown;
  limiter: { check: (key: string) => RateLimitResult };
  resolveRoomAndPlayer: (
    roomId: string,
    playerId: string
  ) => { room: TRoom; player: TPlayer } | null;
  submitGhostTask: (
    room: TRoom,
    player: TPlayer,
    payload: GhostTaskPayload
  ) =>
    | { ok: true; alreadyProcessed: boolean; clueUnlocked: boolean }
    | { ok: false; status: number; error: string };
}): GhostTaskWsResponse {
  const { client, rawMessage, limiter, resolveRoomAndPlayer, submitGhostTask } = params;
  if (!client || client.isDisplayMode || !client.playerId || !client.roomId) {
    return {
      type: 'ghost:task_result',
      ok: false,
      status: 401,
      error: 'Unauthorized ghost task submission.',
    };
  }

  // Always throttle by server-authenticated (roomId, playerId), never client-supplied identity
  const rateResult = limiter.check(buildGhostTaskRateLimitKey(client.roomId, client.playerId));
  if (!rateResult.allowed) {
    return {
      type: 'ghost:task_result',
      ok: false,
      status: 429,
      error: GHOST_TASK_RATE_LIMIT_MESSAGE,
      retryAfterSec: rateResult.retryAfterSec,
    };
  }

  const parsed = ghostTaskPayloadSchema.safeParse(rawMessage);
  if (!parsed.success) {
    return {
      type: 'ghost:task_result',
      ok: false,
      status: 400,
      error: 'Invalid ghost task payload.',
    };
  }

  const resolved = resolveRoomAndPlayer(client.roomId, client.playerId);
  if (!resolved || resolved.room.settings.gameMode !== '3d') {
    return {
      type: 'ghost:task_result',
      ok: false,
      status: 404,
      error: 'Ghost tasks unavailable.',
    };
  }

  const result = submitGhostTask(resolved.room, resolved.player, parsed.data);
  if (!result.ok) {
    return {
      type: 'ghost:task_result',
      ok: false,
      status: result.status,
      error: result.error,
    };
  }

  return {
    type: 'ghost:task_result',
    ok: true,
    alreadyProcessed: result.alreadyProcessed,
    clueUnlocked: result.clueUnlocked,
  };
}
