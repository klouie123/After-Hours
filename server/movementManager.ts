import type { GamePhase, JudgmentStateDTO } from '../shared/types.ts';
import {
  BEDROOM_BED_ANCHOR,
  BEDROOM_ROAM_NODE_IDS,
  BEDROOM_SPAWN_POS,
  FOYER_ACTOR_RADIUS,
  GHOST_REALM_ACTOR_RADIUS,
  GHOST_REALM_ROAM_NODE_IDS,
  HUMAN_ACCEL_MPS2,
  HUMAN_DECEL_MPS2,
  HUMAN_MAX_SPEED_MPS,
  MANOR_MIN_ACTOR_SEPARATION,
  buildBedroomWaypointGraph,
  buildBedroomZoneId,
  buildFoyerWaypointGraph,
  buildGhostRealmWaypointGraph,
  buildManorWaypointGraph,
  canViewerObserveActor,
  clampAndSlideBedroomStep,
  clampAndSlideFoyerStep,
  clampAndSlideGhostRealmStep,
  computeDirectionYaw,
  computeFoyerSpawnPosition,
  computeGhostSpawnPosition,
  evaluateExileTimeline,
  findNearestWaypointId,
  findShortestWaypointPath,
  getZoneForPhase,
  isBedroomZone,
  isMovementAllowedInPhase,
  isValidBedroomPosition,
  isValidFoyerPosition,
  isValidGhostRealmPosition,
  isValidManorPosition,
  isValidWaypointId,
  normalizeAngleDelta,
  parseBedroomZone,
  type ActiveStage7BZone,
  type ManorWaypointGraph,
  type ManorZone,
  type MovementActorState,
  type MovementDeltaMessage,
  type MovementInputMessage,
  type MovementPose,
  type MovementServerMessage,
  type MovementSnapshotMessage,
} from '../shared/manorMovement.ts';

/**
 * Minimal room shape required by MovementManager — keeps zero coupling to secret roles,
 * ballots, private events, chat channels, or persistence.
 */
export interface MovementRoomLike {
  id: string;
  matchId?: string;
  phase: GamePhase;
  settings: {
    gameMode: '2d' | '3d';
  };
  pause: {
    isPaused: boolean;
    pausedAt?: number | null;
  };
  judgment?: JudgmentStateDTO | null;
  players: Map<
    string,
    {
      id: string;
      seatIndex: number;
      isAlive: boolean;
      isBot?: boolean;
      botSeed?: number;
    }
  >;
}

interface ActorMovementInternal {
  id: string;
  isBot: boolean;
  zone: ManorZone;
  seatSlotIndex: number;
  seatNodeId: string;
  nodeId: string;
  targetNodeId: string | null;
  pathQueue: string[];
  x: number;
  z: number;
  vx: number;
  vz: number;
  inputDx: number;
  inputDz: number;
  lastInputSeq: number;
  lastInputAtMs: number;
  yaw: number;
  pose: MovementPose;
  speed: number;
  dwellUntilMs: number;
  rngState: number;
  updatedAt: number;
  lastEmittedX: number;
  lastEmittedZ: number;
  lastEmittedYaw: number;
  lastEmittedPose: MovementPose;
  lastEmittedZone: ManorZone;
  lastEmittedTargetNodeId: string | null;
}

export interface BedroomAssignment {
  bedroomId: `bedroom:${string}`;
  zone: `bedroom:${string}`;
  roomId: string;
  matchId: string;
  playerId: string;
  createdAt: number;
}

interface ActiveExileTracking {
  eventId: string;
  playerId: string;
  startsAt: number;
  endsAt: number;
  durationMs: number;
  frozenProgress: number | null;
}

interface RoomMovementState {
  roomId: string;
  matchId: string;
  rosterSignature: string;
  activeZone: ActiveStage7BZone;
  councilGraph: ManorWaypointGraph;
  foyerGraph: ManorWaypointGraph;
  bedroomGraph: ManorWaypointGraph;
  ghostRealmGraph: ManorWaypointGraph;
  bedrooms: Map<string, BedroomAssignment>;
  activeExile: ActiveExileTracking | null;
  lastPhase: GamePhase;
  wasPaused: boolean;
  lastTickAtMs: number;
  actors: Map<string, ActorMovementInternal>;
}

const BOT_WALK_SPEED_MPS = 1.45;
const BOT_RETURN_SPEED_MPS = 2.05;
const BOT_TURN_SPEED_RAD_SEC = 10.5;
const HUMAN_TURN_SPEED_RAD_SEC = 13.5;
const MIN_STEP_DT_SEC = 0.005;
const MAX_STEP_DT_SEC = 0.5;
const RESUME_STEP_DT_SEC = 0.05;
const HITCH_CLAMP_DT_SEC = 0.15;
const EMIT_POS_EPSILON = 0.015;
const EMIT_YAW_EPSILON = 0.03;
const ARRIVAL_EPSILON = 0.04;
const HUMAN_INPUT_STALE_MS = 1200;

function blendActorYaw(
  currentYaw: number,
  targetYaw: number,
  turnSpeedRadSec: number,
  dtSec: number
): number {
  const diff = normalizeAngleDelta(targetYaw - currentYaw);
  const maxStep = turnSpeedRadSec * dtSec;
  if (Math.abs(diff) <= maxStep || Math.abs(diff) < 0.001) {
    return targetYaw;
  }
  return currentYaw + Math.sign(diff) * maxStep;
}

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function nextMovementRng(state: number): { value: number; next: number } {
  // Independent Mulberry32 stream — never touches gameplay botRngState
  let t = (state + 0x6d2b79f5) >>> 0;
  let r = Math.imul(t ^ (t >>> 15), 1 | t);
  r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
  return {
    value: ((r ^ (r >>> 14)) >>> 0) / 0x100000000,
    next: t,
  };
}

function toPublicActor(actor: ActorMovementInternal): MovementActorState {
  return {
    id: actor.id,
    zone: actor.zone,
    isBot: actor.isBot,
    nodeId: actor.nodeId,
    targetNodeId: actor.targetNodeId,
    x: Math.round(actor.x * 1000) / 1000,
    z: Math.round(actor.z * 1000) / 1000,
    yaw: Math.round(actor.yaw * 1000) / 1000,
    pose: actor.pose,
    speed: Math.round(actor.speed * 100) / 100,
    updatedAt: actor.updatedAt,
  };
}

function markEmitted(actor: ActorMovementInternal): void {
  actor.lastEmittedX = actor.x;
  actor.lastEmittedZ = actor.z;
  actor.lastEmittedYaw = actor.yaw;
  actor.lastEmittedPose = actor.pose;
  actor.lastEmittedZone = actor.zone;
  actor.lastEmittedTargetNodeId = actor.targetNodeId;
}

function hasMaterialChange(actor: ActorMovementInternal): boolean {
  return (
    Math.hypot(actor.x - actor.lastEmittedX, actor.z - actor.lastEmittedZ) > EMIT_POS_EPSILON ||
    Math.abs(normalizeAngleDelta(actor.yaw - actor.lastEmittedYaw)) > EMIT_YAW_EPSILON ||
    actor.pose !== actor.lastEmittedPose ||
    actor.zone !== actor.lastEmittedZone ||
    actor.targetNodeId !== actor.lastEmittedTargetNodeId
  );
}

function getGraphForZone(state: RoomMovementState, zone: ManorZone): ManorWaypointGraph {
  if (zone === 'foyer') return state.foyerGraph;
  if (zone === 'ghost_realm') return state.ghostRealmGraph;
  if (isBedroomZone(zone)) return state.bedroomGraph;
  return state.councilGraph;
}

function isNightBedroomPhase(phase: GamePhase): boolean {
  return phase === 'NIGHT_INTRO' || phase === 'NIGHT_ACTIONS' || phase === 'NIGHT_RESOLUTION';
}

function isPlayerCurrentlyExiling(room: MovementRoomLike, playerId: string | null): boolean {
  return Boolean(
    playerId &&
      room.phase === 'EXECUTION' &&
      room.judgment?.exilePlayerId === playerId
  );
}

function shouldActorResideInGhostRealm(
  room: MovementRoomLike,
  playerId: string,
  isAlive: boolean
): boolean {
  if (isAlive) return false;
  if (room.phase === 'LOBBY' || room.phase === 'GAME_OVER') return false;
  if (isPlayerCurrentlyExiling(room, playerId)) return false;
  return true;
}

function resolveMatchId(room: MovementRoomLike): string {
  return typeof room.matchId === 'string' && room.matchId.trim().length > 0
    ? room.matchId.trim()
    : 'm1';
}

function sanitizeInputVector(rawDx: unknown, rawDz: unknown): { dx: number; dz: number } | null {
  if (typeof rawDx !== 'number' || typeof rawDz !== 'number') return null;
  if (!Number.isFinite(rawDx) || !Number.isFinite(rawDz)) return null;
  const clampedDx = Math.max(-1, Math.min(1, rawDx));
  const clampedDz = Math.max(-1, Math.min(1, rawDz));
  const mag = Math.hypot(clampedDx, clampedDz);
  if (mag > 1) {
    return { dx: clampedDx / mag, dz: clampedDz / mag };
  }
  if (mag < 0.01) {
    return { dx: 0, dz: 0 };
  }
  return { dx: clampedDx, dz: clampedDz };
}

/**
 * Ephemeral, server-authoritative 3D multi-zone movement controller (Stage 7B).
 * - Tracks BOTH living humans and bots in `'foyer'` and `'council'`.
 * - Strictly isolated to `room.settings.gameMode === '3d'` (zero state/traffic for 2D rooms).
 * - Enforces server-side zone visibility filtering so restricted-zone actors
 *   (`'bedroom:<id>'`, `'ghost_realm'`) are never leaked to unauthorized clients.
 * - Never writes to Supabase, never touches ClientGameState, never exposes roles or actions.
 * - Driven exclusively by the existing 500ms server tick (zero independent timers).
 */
export class MovementManager {
  private readonly rooms = new Map<string, RoomMovementState>();

  public hasRoomState(roomId: string): boolean {
    return this.rooms.has(roomId);
  }

  public getRoomStateCount(): number {
    return this.rooms.size;
  }

  public getBotState(roomId: string, actorId: string): MovementActorState | null {
    return this.getActorState(roomId, actorId);
  }

  public getActorState(roomId: string, actorId: string): MovementActorState | null {
    const actor = this.rooms.get(roomId)?.actors.get(actorId);
    return actor ? toPublicActor(actor) : null;
  }

  public setGhostBotTargetWaypoint(
    room: MovementRoomLike,
    botId: string,
    destinationNodeId: string,
    now = Date.now()
  ): boolean {
    if (room.settings.gameMode !== '3d' || room.pause.isPaused) return false;
    const player = room.players.get(botId);
    if (!player || !player.isBot || player.isAlive) return false;
    const state = this.ensureRoomState(room, now);
    const actor = state.actors.get(botId);
    if (!actor || actor.zone !== 'ghost_realm') return false;
    if (!isValidWaypointId(state.ghostRealmGraph, destinationNodeId)) return false;
    if (actor.nodeId === destinationNodeId && !actor.targetNodeId && actor.pathQueue.length === 0) {
      return true;
    }
    const currentDest =
      actor.pathQueue.length > 0 ? actor.pathQueue[actor.pathQueue.length - 1] : actor.targetNodeId;
    if (currentDest === destinationNodeId) {
      return true;
    }
    const path = findShortestWaypointPath(state.ghostRealmGraph, actor.nodeId, destinationNodeId);
    if (path.length <= 1) {
      return actor.nodeId === destinationNodeId;
    }
    actor.pathQueue = path.slice(1);
    actor.targetNodeId = actor.pathQueue[0];
    actor.pose = 'walking';
    actor.speed = BOT_WALK_SPEED_MPS;
    actor.updatedAt = now;
    return true;
  }

  public getGraph(roomId: string, zone?: ManorZone): ManorWaypointGraph | null {
    const state = this.rooms.get(roomId);
    if (!state) return null;
    if (zone === 'foyer') return state.foyerGraph;
    if (zone === 'council') return state.councilGraph;
    if (zone === 'ghost_realm') return state.ghostRealmGraph;
    if (zone && isBedroomZone(zone)) return state.bedroomGraph;
    return state.activeZone === 'foyer' ? state.foyerGraph : state.councilGraph;
  }

  public removeBot(roomId: string, botId: string): void {
    const state = this.rooms.get(roomId);
    if (!state) return;
    state.actors.delete(botId);
    state.bedrooms.delete(botId);
  }

  public getBedroomAssignment(roomId: string, playerId: string): BedroomAssignment | null {
    const rec = this.rooms.get(roomId)?.bedrooms.get(playerId);
    return rec ? { ...rec } : null;
  }

  public getAllBedroomAssignments(roomId: string): BedroomAssignment[] {
    const state = this.rooms.get(roomId);
    if (!state) return [];
    return Array.from(state.bedrooms.values()).map((rec) => ({ ...rec }));
  }

  /**
   * Server-side authorization check for any direct bedroom access attempt.
   * Strictly rejects Display Mode, eliminated players, unauthorized players, and cross-room/cross-match IDs.
   */
  public requestBedroomAccess(
    room: MovementRoomLike,
    viewerPlayerId: string | null,
    requestedBedroomId: string,
    isDisplayMode: boolean
  ): { ok: true; assignment: BedroomAssignment } | { ok: false; reason: string } {
    if (room.settings.gameMode !== '3d') {
      return { ok: false, reason: 'Bedrooms are only available in 3D mode.' };
    }
    if (isDisplayMode || !viewerPlayerId) {
      return { ok: false, reason: 'Display mode and unauthenticated sockets cannot access private bedrooms.' };
    }
    const player = room.players.get(viewerPlayerId);
    if (!player || !player.isAlive) {
      return { ok: false, reason: 'Only living participants may access their assigned private bedroom.' };
    }
    const state = this.rooms.get(room.id);
    if (!state) {
      return { ok: false, reason: 'Room movement state not initialized.' };
    }
    const assignment = state.bedrooms.get(viewerPlayerId);
    if (!assignment) {
      return { ok: false, reason: 'No bedroom is currently assigned to you.' };
    }
    if (requestedBedroomId !== assignment.bedroomId) {
      return { ok: false, reason: 'Access to another participant or match bedroom is forbidden.' };
    }
    const parsed = parseBedroomZone(requestedBedroomId);
    if (
      !parsed ||
      parsed.ownerId !== viewerPlayerId.replace(/:/g, '_') ||
      (parsed.roomId !== null && parsed.roomId !== state.roomId.replace(/:/g, '_')) ||
      (parsed.matchId !== null && parsed.matchId !== state.matchId.replace(/:/g, '_'))
    ) {
      return { ok: false, reason: 'Invalid or unauthorized bedroom identifier.' };
    }
    return { ok: true, assignment: { ...assignment } };
  }

  public resetMatchBedrooms(roomId: string, newMatchId: string): void {
    const state = this.rooms.get(roomId);
    if (!state) return;
    state.matchId = newMatchId;
    state.bedrooms.clear();
    state.activeExile = null;
  }

  public cleanupRoom(roomId: string): void {
    this.rooms.delete(roomId);
  }

  public dispose(): void {
    this.rooms.clear();
  }

  /**
   * Server-only authoritative zone assignment (prepared for Stage 7C bedrooms & 7E Ghost Realm).
   * Clients can never invoke this directly.
   */
  public setActorZone(
    room: MovementRoomLike,
    actorId: string,
    targetZone: ManorZone,
    now = Date.now()
  ): boolean {
    if (room.settings.gameMode !== '3d') return false;
    const state = this.ensureRoomState(room, now);
    const actor = state.actors.get(actorId);
    if (!actor) return false;
    actor.zone = targetZone;
    actor.pathQueue = [];
    actor.targetNodeId = null;
    actor.vx = 0;
    actor.vz = 0;
    actor.inputDx = 0;
    actor.inputDz = 0;
    actor.speed = 0;
    actor.updatedAt = now;
    markEmitted(actor);
    return true;
  }

  /**
   * Filters any outbound `movement:snapshot` or `movement:delta` message strictly
   * against the recipient socket's identity, living status, room/match scope, and display-mode role.
   */
  public filterMessageForViewer(
    room: MovementRoomLike,
    message: MovementServerMessage,
    viewerPlayerId: string | null,
    isDisplayMode: boolean
  ): MovementServerMessage | null {
    if (room.settings.gameMode !== '3d') return null;
    if (!isDisplayMode && !viewerPlayerId) return null;
    const state = this.rooms.get(room.id);
    const isViewerCurrentlyExiling = isPlayerCurrentlyExiling(room, viewerPlayerId);
    const scope = {
      roomId: room.id,
      matchId: state?.matchId ?? resolveMatchId(room),
      isViewerCurrentlyExiling,
      phase: room.phase,
    };
    const viewer = viewerPlayerId ? room.players.get(viewerPlayerId) ?? null : null;
    const isViewerAlive = viewer ? Boolean(viewer.isAlive) : false;

    if (message.type === 'movement:snapshot') {
      const filteredActors: Record<string, MovementActorState> = {};
      for (const [id, actor] of Object.entries(message.actors)) {
        if (canViewerObserveActor(viewerPlayerId, isViewerAlive, isDisplayMode, actor.zone, scope)) {
          filteredActors[id] = actor;
        }
      }
      let resolvedZone: ManorZone = message.zone;
      if (
        !isDisplayMode &&
        viewerPlayerId &&
        !isViewerAlive &&
        !isViewerCurrentlyExiling &&
        room.phase !== 'LOBBY' &&
        room.phase !== 'GAME_OVER'
      ) {
        resolvedZone = 'ghost_realm';
      } else if (
        !canViewerObserveActor(viewerPlayerId, isViewerAlive, isDisplayMode, message.zone, scope)
      ) {
        resolvedZone = state?.activeZone ?? getZoneForPhase(room.phase);
      }
      return {
        type: 'movement:snapshot',
        roomId: message.roomId,
        zone: resolvedZone,
        ts: message.ts,
        actors: filteredActors,
      };
    }

    const filteredUpdates = message.updates.filter((actor) =>
      canViewerObserveActor(viewerPlayerId, isViewerAlive, isDisplayMode, actor.zone, scope)
    );
    if (filteredUpdates.length === 0) return null;
    return {
      type: 'movement:delta',
      roomId: message.roomId,
      ts: message.ts,
      updates: filteredUpdates,
    };
  }

  /**
   * Builds a zone-filtered snapshot for a specific viewer socket (or Display Mode when omitted).
   * - Ghost viewers (eliminated & not actively exiling) receive `'ghost_realm'` ONLY with zero living/bedroom actors.
   * - Living viewers during night phases receive ONLY their own private bedroom snapshot (zero `'ghost_realm'`).
   * - Display Mode receives `'foyer'` / `'council'` ONLY with zero bedroom or Ghost Realm actors.
   */
  public buildSnapshot(
    room: MovementRoomLike,
    now = Date.now(),
    viewer?: { playerId: string | null; isDisplayMode: boolean }
  ): MovementSnapshotMessage | null {
    if (room.settings.gameMode !== '3d') return null;
    const state = this.ensureRoomState(room, now);
    this.syncExileFromRoom(state, room, now);
    const viewerPlayerId = viewer?.playerId ?? null;
    const isDisplayMode = viewer ? viewer.isDisplayMode : true;
    if (!isDisplayMode && !viewerPlayerId) return null;

    const isViewerCurrentlyExiling = isPlayerCurrentlyExiling(room, viewerPlayerId);
    const scope = {
      roomId: room.id,
      matchId: state.matchId,
      isViewerCurrentlyExiling,
      phase: room.phase,
    };
    const viewerPlayer = viewerPlayerId ? room.players.get(viewerPlayerId) ?? null : null;
    const isViewerAlive = viewerPlayer ? Boolean(viewerPlayer.isAlive) : false;

    const actors: Record<string, MovementActorState> = {};
    for (const actor of state.actors.values()) {
      if (canViewerObserveActor(viewerPlayerId, isViewerAlive, isDisplayMode, actor.zone, scope)) {
        actors[actor.id] = toPublicActor(actor);
      }
    }

    let snapshotZone: ManorZone = state.activeZone;
    const viewerActor = viewerPlayerId ? state.actors.get(viewerPlayerId) ?? null : null;
    if (
      !isDisplayMode &&
      viewerPlayerId &&
      !isViewerAlive &&
      !isViewerCurrentlyExiling &&
      room.phase !== 'GAME_OVER' &&
      (room.phase !== 'LOBBY' || viewerActor?.zone === 'ghost_realm')
    ) {
      snapshotZone = 'ghost_realm';
    } else if (
      isNightBedroomPhase(room.phase) &&
      !isDisplayMode &&
      viewerPlayerId &&
      isViewerAlive
    ) {
      const ownBedroom = state.bedrooms.get(viewerPlayerId);
      if (ownBedroom) {
        snapshotZone = ownBedroom.zone;
      }
    }

    return {
      type: 'movement:snapshot',
      roomId: room.id,
      zone: snapshotZone,
      ts: now,
      actors,
    };
  }

  /**
   * Processes an authenticated human player's movement INTENT (`{ dx, dz, seq }`).
   * Strictly ignores any spoofed `playerId`, `zone`, `x`, `z`, `speed`, or `yaw`.
   */
  public applyHumanInput(
    room: MovementRoomLike,
    playerId: string,
    rawInput: Partial<MovementInputMessage> & Record<string, unknown>,
    now = Date.now()
  ): { ok: true } | { ok: false; reason: string } {
    if (room.settings.gameMode !== '3d') {
      return { ok: false, reason: 'Movement is disabled in 2D rooms.' };
    }
    const player = room.players.get(playerId);
    if (!player || player.isBot) {
      return { ok: false, reason: 'Only human participants can submit movement input.' };
    }
    if (room.pause.isPaused) {
      return { ok: false, reason: 'Movement is frozen while paused.' };
    }

    const seq = typeof rawInput.seq === 'number' && Number.isInteger(rawInput.seq) && rawInput.seq >= 0
      ? rawInput.seq
      : null;
    if (seq === null) {
      return { ok: false, reason: 'Invalid input sequence number.' };
    }

    const vec = sanitizeInputVector(rawInput.dx, rawInput.dz);
    if (!vec) {
      return { ok: false, reason: 'Invalid movement direction vector.' };
    }

    const state = this.ensureRoomState(room, now);
    this.syncExileFromRoom(state, room, now);
    const actor = state.actors.get(playerId);
    if (!actor || actor.isBot) {
      return { ok: false, reason: 'Human movement state missing.' };
    }

    const inGhostRealm =
      shouldActorResideInGhostRealm(room, playerId, player.isAlive) && actor.zone === 'ghost_realm';

    if (!player.isAlive && !inGhostRealm) {
      return { ok: false, reason: 'Eliminated players cannot roam outside the Ghost Realm.' };
    }
    if (player.isAlive && !isMovementAllowedInPhase(room.phase)) {
      return { ok: false, reason: 'Movement is not permitted in this phase.' };
    }

    const ownBedroom = state.bedrooms.get(playerId);
    const inAllowedFoyer =
      player.isAlive &&
      (room.phase === 'LOBBY' || room.phase === 'MORNING_ANNOUNCEMENT') &&
      actor.zone === 'foyer';
    const inOwnBedroomIntro =
      player.isAlive &&
      room.phase === 'NIGHT_INTRO' &&
      ownBedroom !== undefined &&
      actor.zone === ownBedroom.zone;

    if (!inGhostRealm && !inAllowedFoyer && !inOwnBedroomIntro) {
      return { ok: false, reason: 'Free roaming is restricted to your active allowed zone.' };
    }

    // Reject stale out-of-order packets
    if (seq <= actor.lastInputSeq && actor.lastInputSeq !== -1) {
      return { ok: false, reason: 'Stale movement input sequence.' };
    }

    actor.lastInputSeq = seq;
    actor.inputDx = vec.dx;
    actor.inputDz = vec.dz;
    actor.lastInputAtMs = now;
    if (vec.dx === 0 && vec.dz === 0) {
      actor.updatedAt = now;
    }
    return { ok: true };
  }

  /**
   * Validates whether a bot destination node is legally reachable and free of invalid collisions.
   */
  public validateDestination(
    room: MovementRoomLike,
    botId: string,
    destinationNodeId: string,
    now = Date.now()
  ): { ok: true; path: string[] } | { ok: false; reason: string } {
    if (room.settings.gameMode !== '3d') {
      return { ok: false, reason: 'Movement is disabled in 2D rooms.' };
    }
    const player = room.players.get(botId);
    if (!player || !player.isBot) {
      return { ok: false, reason: 'Unknown bot player.' };
    }
    const state = this.ensureRoomState(room, now);
    const actor = state.actors.get(botId);
    if (!actor) {
      return { ok: false, reason: 'Bot movement state missing.' };
    }
    const graph = getGraphForZone(state, actor.zone);
    if (!isValidWaypointId(graph, destinationNodeId)) {
      return { ok: false, reason: 'Invalid waypoint id.' };
    }
    const destNode = graph.nodes[destinationNodeId];
    const destValid = isBedroomZone(actor.zone)
      ? isValidBedroomPosition(destNode.x, destNode.z)
      : isValidManorPosition(graph, destNode.x, destNode.z, { allowSeatSlotIndex: actor.seatSlotIndex });
    if (!destValid) {
      return { ok: false, reason: 'Destination lies outside valid walkable manor bounds.' };
    }

    if (actor.zone === 'council' && destinationNodeId !== actor.seatNodeId) {
      if (!isMovementAllowedInPhase(room.phase)) {
        return { ok: false, reason: 'Movement is not permitted in this phase.' };
      }
      if (!player.isAlive) {
        return { ok: false, reason: 'Eliminated bots must remain seated.' };
      }
      if (room.pause.isPaused) {
        return { ok: false, reason: 'Movement is frozen while paused.' };
      }
      if (destNode.kind === 'seat') {
        return { ok: false, reason: 'Cannot occupy another player seat.' };
      }
      if (this.isNodeCrowded(state, graph, botId, destinationNodeId)) {
        return { ok: false, reason: 'Waypoint is currently occupied.' };
      }
    } else if (actor.zone === 'foyer') {
      if (!isMovementAllowedInPhase(room.phase)) {
        return { ok: false, reason: 'Movement is not permitted in this phase.' };
      }
      if (!player.isAlive) {
        return { ok: false, reason: 'Eliminated bots cannot roam the foyer.' };
      }
      if (room.pause.isPaused) {
        return { ok: false, reason: 'Movement is frozen while paused.' };
      }
      if (this.isNodeCrowded(state, graph, botId, destinationNodeId)) {
        return { ok: false, reason: 'Waypoint is currently occupied.' };
      }
    } else if (actor.zone === 'ghost_realm') {
      if (!shouldActorResideInGhostRealm(room, botId, player.isAlive)) {
        return { ok: false, reason: 'Bot is not authorized inside the Ghost Realm.' };
      }
      if (room.pause.isPaused) {
        return { ok: false, reason: 'Movement is frozen while paused.' };
      }
      if (this.isNodeCrowded(state, graph, botId, destinationNodeId)) {
        return { ok: false, reason: 'Waypoint is currently occupied.' };
      }
    } else if (isBedroomZone(actor.zone)) {
      if (room.phase !== 'NIGHT_INTRO') {
        return { ok: false, reason: 'Bedroom roaming is only permitted during Nightfall exploration.' };
      }
      if (!player.isAlive) {
        return { ok: false, reason: 'Eliminated bots cannot roam private bedrooms.' };
      }
      if (room.pause.isPaused) {
        return { ok: false, reason: 'Movement is frozen while paused.' };
      }
      if (destinationNodeId === BEDROOM_BED_ANCHOR.nodeId) {
        return { ok: false, reason: 'Bots cannot manually wander onto the sleeping bed anchor.' };
      }
    }

    const path = findShortestWaypointPath(graph, actor.nodeId, destinationNodeId);
    if (path.length === 0) {
      return { ok: false, reason: 'No valid path to destination.' };
    }
    return { ok: true, path };
  }

  /**
   * Assigns an authorized bot destination explicitly (also used by behavioral tests).
   */
  public assignDestination(
    room: MovementRoomLike,
    botId: string,
    destinationNodeId: string,
    now = Date.now()
  ): boolean {
    const check = this.validateDestination(room, botId, destinationNodeId, now);
    if (!check.ok) return false;
    const state = this.ensureRoomState(room, now);
    const actor = state.actors.get(botId);
    if (!actor) return false;

    const remaining = check.path.slice(1);
    if (remaining.length === 0) {
      actor.pathQueue = [];
      actor.targetNodeId = null;
      actor.pose =
        actor.zone === 'council' && destinationNodeId === actor.seatNodeId ? 'seated' : 'standing';
      actor.speed = 0;
      actor.updatedAt = now;
      return true;
    }

    actor.pathQueue = remaining;
    actor.targetNodeId = remaining[0];
    actor.pose = 'walking';
    actor.speed =
      actor.zone === 'council' && destinationNodeId === actor.seatNodeId
        ? BOT_RETURN_SPEED_MPS
        : BOT_WALK_SPEED_MPS;
    actor.updatedAt = now;
    return true;
  }

  public onPauseChanged(room: MovementRoomLike, now = Date.now()): void {
    if (room.settings.gameMode !== '3d') return;
    const state = this.rooms.get(room.id);
    if (!state) return;
    state.wasPaused = room.pause.isPaused;
    state.lastTickAtMs = now;
    if (room.pause.isPaused) {
      for (const actor of state.actors.values()) {
        actor.vx = 0;
        actor.vz = 0;
        actor.inputDx = 0;
        actor.inputDz = 0;
      }
    }
  }

  /**
   * Coordinates zone transitions & cancels incompatible movement on every phase change.
   * - Entering `'foyer'` (`LOBBY`, `MORNING_ANNOUNCEMENT`): places living humans & bots at collision-free foyer spawns.
   * - Entering `NIGHT_INTRO`: assigns unique private bedrooms to living humans & bots and places them inside to explore.
   * - Entering `NIGHT_ACTIONS` / `NIGHT_RESOLUTION`: automatically places every living participant in bed (`pose: 'sleeping'`).
   * - Entering `'council'` (`ROLE_ASSIGNMENT`, `DISCUSSION`, etc.): seats living humans & bots cleanly at their unique chairs.
   * - Staying within `'council'`: preserves Stage 6D.1 no-teleport rule (mid-segment actors return smoothly along valid waypoints).
   */
  public onPhaseTransition(room: MovementRoomLike, now = Date.now()): MovementDeltaMessage | null {
    if (room.settings.gameMode !== '3d') return null;
    const state = this.ensureRoomState(room, now);
    const prevPhase = state.lastPhase;
    const prevZone = state.activeZone;
    const nextZone = getZoneForPhase(room.phase);
    const enteringNightBedroom = isNightBedroomPhase(room.phase);
    state.lastPhase = room.phase;
    state.activeZone = nextZone;
    state.lastTickAtMs = now;
    this.syncExileFromRoom(state, room, now);
    const zoneChanged = prevZone !== state.activeZone;

    const allowed = isMovementAllowedInPhase(room.phase);
    const updates: MovementActorState[] = [];

    for (const actor of state.actors.values()) {
      const player = room.players.get(actor.id);
      if (!player) continue;

      // Always cancel stale human input across phase transitions
      actor.inputDx = 0;
      actor.inputDz = 0;
      actor.vx = 0;
      actor.vz = 0;

      // Stage 7D: Exiled participant walks along the deterministic Judgment path
      if (state.activeExile && state.activeExile.playerId === actor.id) {
        this.applyExileStep(state, room, actor, now);
        if (prevPhase !== room.phase || zoneChanged || hasMaterialChange(actor)) {
          markEmitted(actor);
          updates.push(toPublicActor(actor));
        }
        continue;
      }

      // Stage 7E-1: Eliminated actors (outside active Exile, LOBBY, and GAME_OVER) reside inside Ghost Realm
      if (!player.isAlive) {
        if (shouldActorResideInGhostRealm(room, actor.id, player.isAlive)) {
          state.bedrooms.delete(actor.id);
          if (actor.zone !== 'ghost_realm' || !isValidGhostRealmPosition(actor.x, actor.z)) {
            this.placeActorInGhostRealmSpawn(state, actor, room.players.size, now);
            actor.dwellUntilMs = now + 700 + Math.floor(actor.seatSlotIndex * 180);
          }
          if (prevPhase !== room.phase || zoneChanged || hasMaterialChange(actor)) {
            markEmitted(actor);
            updates.push(toPublicActor(actor));
          }
          continue;
        }

        // GAME_OVER / non-exiling wrap-up in Council Chamber
        if (actor.zone === 'council' && this.isActorStationaryAtSeat(state, actor)) {
          const seatNode = state.councilGraph.nodes[actor.seatNodeId];
          actor.pathQueue = [];
          actor.targetNodeId = null;
          if (seatNode) {
            actor.x = seatNode.x;
            actor.z = seatNode.z;
            actor.yaw = seatNode.yaw;
          }
          actor.pose = 'seated';
          actor.speed = 0;
        } else if (actor.zone !== 'council') {
          this.placeActorAtCouncilSeat(state, actor, now);
        } else {
          this.beginSmoothCouncilSeatReturn(state, actor);
        }
        actor.dwellUntilMs = now;
        actor.updatedAt = now;
        if (prevPhase !== room.phase || zoneChanged || hasMaterialChange(actor)) {
          markEmitted(actor);
          updates.push(toPublicActor(actor));
        }
        continue;
      }

      // Stage 7C: Private bedrooms during Nightfall Exploration (`NIGHT_INTRO`) & Sleeping (`NIGHT_ACTIONS` / `NIGHT_RESOLUTION`)
      if (enteringNightBedroom) {
        const assignment = this.ensureBedroomAssignment(state, actor.id, now);
        if (room.phase === 'NIGHT_INTRO') {
          if (actor.zone !== assignment.zone || prevPhase !== 'NIGHT_INTRO') {
            this.placeActorInBedroomSpawn(state, actor, assignment.zone, now);
            actor.dwellUntilMs = now + 700 + Math.floor(actor.seatSlotIndex * 180);
          }
        } else {
          // NIGHT_ACTIONS / NIGHT_RESOLUTION: automatic sleeping in assigned bed; movement disabled
          this.placeActorInBedroomBed(actor, assignment.zone, now);
          actor.dwellUntilMs = now;
        }
        if (prevPhase !== room.phase || hasMaterialChange(actor)) {
          markEmitted(actor);
          updates.push(toPublicActor(actor));
        }
        continue;
      }

      if (zoneChanged || actor.zone !== nextZone) {
        if (nextZone === 'foyer') {
          this.placeActorAtFoyerSpawn(state, actor, room.players.size, now);
          actor.dwellUntilMs = now + 900 + Math.floor(actor.seatSlotIndex * 280);
        } else {
          this.placeActorAtCouncilSeat(state, actor, now);
          actor.dwellUntilMs = now;
        }
        if (prevPhase !== room.phase || hasMaterialChange(actor)) {
          markEmitted(actor);
          updates.push(toPublicActor(actor));
        }
        continue;
      }

      // Same zone transition
      if (!allowed) {
        if (actor.zone === 'council') {
          if (this.isActorStationaryAtSeat(state, actor)) {
            const seatNode = state.councilGraph.nodes[actor.seatNodeId];
            actor.pathQueue = [];
            actor.targetNodeId = null;
            if (seatNode) {
              actor.x = seatNode.x;
              actor.z = seatNode.z;
              actor.yaw = seatNode.yaw;
            }
            actor.pose = 'seated';
            actor.speed = 0;
          } else {
            this.beginSmoothCouncilSeatReturn(state, actor);
          }
        }
        actor.dwellUntilMs = now;
        actor.updatedAt = now;
        if (prevPhase !== room.phase || hasMaterialChange(actor)) {
          markEmitted(actor);
          updates.push(toPublicActor(actor));
        }
      } else if (prevPhase !== room.phase) {
        actor.dwellUntilMs = now + 900 + Math.floor(actor.seatSlotIndex * 280);
      }
    }

    if (updates.length === 0) return null;
    return {
      type: 'movement:delta',
      roomId: room.id,
      ts: now,
      updates,
    };
  }

  /**
   * Advances all eligible human & bot actors by one bounded step.
   * Supports decoupled high-frequency physics simulation (e.g. 20Hz) with optional
   * throttled delta collection (`collectDelta: false` skips emission while preserving
   * `lastEmitted*` state for the next broadcast tick).
   */
  public tickRoom(
    room: MovementRoomLike,
    now = Date.now(),
    options?: { collectDelta?: boolean }
  ): MovementDeltaMessage | null {
    if (room.settings.gameMode !== '3d') return null;

    const collectDelta = options?.collectDelta !== false;
    const state = this.ensureRoomState(room, now);

    // Freeze immediately while paused — preserve exact coordinates & exile progress for smooth resume
    if (room.pause.isPaused) {
      state.wasPaused = true;
      this.syncExileFromRoom(state, room, now);
      state.lastTickAtMs = now;
      return null;
    }

    // Clamp dt on resume/hitch so resuming after pause never teleports any character
    const rawDtSec = (now - state.lastTickAtMs) / 1000;
    let dtSec = rawDtSec;
    if (state.wasPaused) {
      dtSec = RESUME_STEP_DT_SEC;
    } else if (rawDtSec > 0.6) {
      dtSec = HITCH_CLAMP_DT_SEC;
    } else if (rawDtSec > MAX_STEP_DT_SEC) {
      dtSec = MAX_STEP_DT_SEC;
    } else if (rawDtSec < MIN_STEP_DT_SEC) {
      dtSec = MIN_STEP_DT_SEC;
    }
    state.wasPaused = false;
    state.lastTickAtMs = now;

    if (state.lastPhase !== room.phase) {
      const transitionDelta = this.onPhaseTransition(room, now);
      if (transitionDelta) {
        return transitionDelta;
      }
    }

    this.syncExileFromRoom(state, room, now);

    const movementAllowed = isMovementAllowedInPhase(room.phase);
    const updates: MovementActorState[] = [];
    const emitActor = (actor: ActorMovementInternal): void => {
      if (!collectDelta) return;
      if (hasMaterialChange(actor)) {
        markEmitted(actor);
        updates.push(toPublicActor(actor));
      }
    };

    const orderedActors = Array.from(state.actors.values()).sort(
      (a, b) => a.seatSlotIndex - b.seatSlotIndex || a.id.localeCompare(b.id)
    );

    for (const actor of orderedActors) {
      const player = room.players.get(actor.id);
      if (!player) {
        state.actors.delete(actor.id);
        continue;
      }
      actor.isBot = Boolean(player.isBot);

      // --- Stage 7E-1 Ghost Realm tick (eliminated humans & bots outside Exile / LOBBY / GAME_OVER) ---
      if (shouldActorResideInGhostRealm(room, actor.id, player.isAlive)) {
        state.bedrooms.delete(actor.id);
        if (actor.zone !== 'ghost_realm' || !isValidGhostRealmPosition(actor.x, actor.z)) {
          this.placeActorInGhostRealmSpawn(state, actor, room.players.size, now);
          actor.dwellUntilMs = now + 700 + Math.floor(actor.seatSlotIndex * 180);
        } else if (actor.isBot) {
          if (actor.targetNodeId && actor.pathQueue.length > 0) {
            this.stepActorAlongPath(state, state.ghostRealmGraph, actor, BOT_WALK_SPEED_MPS, dtSec, now, false);
          } else if (now >= actor.dwellUntilMs) {
            this.chooseNextGhostBotMove(state, actor, now);
          }
        } else {
          this.stepHumanGhostActor(state, actor, dtSec, now);
        }
        emitActor(actor);
        continue;
      }

      // If an actor was placed in ghost_realm during LOBBY synthetic isolation tests, leave untouched while !player.isAlive;
      // otherwise transition living/GAME_OVER actors cleanly back to their active public zone.
      if (actor.zone === 'ghost_realm') {
        if (!player.isAlive && room.phase === 'LOBBY') {
          continue;
        }
        if (state.activeZone === 'foyer') {
          this.placeActorAtFoyerSpawn(state, actor, room.players.size, now);
        } else {
          this.placeActorAtCouncilSeat(state, actor, now);
        }
        emitActor(actor);
        continue;
      }

      // --- Stage 7C Private Bedroom tick ---
      if (isBedroomZone(actor.zone)) {
        if (!player.isAlive) {
          this.placeActorAtCouncilSeat(state, actor, now);
          emitActor(actor);
          continue;
        }
        if (room.phase === 'NIGHT_ACTIONS' || room.phase === 'NIGHT_RESOLUTION') {
          this.placeActorInBedroomBed(actor, actor.zone, now);
          emitActor(actor);
          continue;
        }
        if (room.phase === 'NIGHT_INTRO') {
          if (actor.isBot) {
            if (actor.targetNodeId && actor.pathQueue.length > 0) {
              this.stepActorAlongPath(state, state.bedroomGraph, actor, BOT_WALK_SPEED_MPS, dtSec, now, false);
            } else if (now >= actor.dwellUntilMs) {
              this.chooseNextBedroomBotMove(state, actor, now);
            }
          } else {
            this.stepHumanBedroomActor(state, actor, dtSec, now);
          }
          emitActor(actor);
          continue;
        }
        // Any non-night phase: return cleanly to active public zone
        if (state.activeZone === 'foyer') {
          this.placeActorAtFoyerSpawn(state, actor, room.players.size, now);
        } else {
          this.placeActorAtCouncilSeat(state, actor, now);
        }
        emitActor(actor);
        continue;
      }

      // Stage 7D: Exiled participant walks along deterministic Manor's Judgment exit path
      if (state.activeExile && state.activeExile.playerId === actor.id) {
        this.applyExileStep(state, room, actor, now);
        emitActor(actor);
        continue;
      }

      // Stationary phase or eliminated actor: remain seated (or return smoothly along council waypoints)
      if (!movementAllowed || !player.isAlive || actor.zone === 'council') {
        actor.inputDx = 0;
        actor.inputDz = 0;
        actor.vx = 0;
        actor.vz = 0;

        if (actor.zone === 'council' && this.isActorStationaryAtSeat(state, actor)) {
          const seatNode = state.councilGraph.nodes[actor.seatNodeId];
          if (seatNode) {
            actor.x = seatNode.x;
            actor.z = seatNode.z;
            actor.yaw = seatNode.yaw;
            actor.pose = 'seated';
            actor.speed = 0;
            if (hasMaterialChange(actor)) {
              actor.updatedAt = now;
              emitActor(actor);
            }
            continue;
          }
        }

        if (actor.zone !== 'council') {
          this.placeActorAtCouncilSeat(state, actor, now);
        } else {
          if (actor.pathQueue.length === 0 && !actor.targetNodeId) {
            this.beginSmoothCouncilSeatReturn(state, actor);
          }
          this.stepActorAlongPath(state, state.councilGraph, actor, BOT_RETURN_SPEED_MPS, dtSec, now, true);
        }

        emitActor(actor);
        continue;
      }

      // --- Active Grand Foyer free-roam (`LOBBY` or `MORNING_ANNOUNCEMENT`, living, unpaused) ---
      if (actor.isBot) {
        if (actor.targetNodeId && actor.pathQueue.length > 0) {
          this.stepActorAlongPath(state, state.foyerGraph, actor, BOT_WALK_SPEED_MPS, dtSec, now, false);
        } else if (now >= actor.dwellUntilMs) {
          this.chooseNextFoyerBotMove(state, actor, now);
        }
      } else {
        this.stepHumanFoyerActor(state, actor, dtSec, now);
      }

      emitActor(actor);
    }

    if (!collectDelta || updates.length === 0) return null;
    return {
      type: 'movement:delta',
      roomId: room.id,
      ts: now,
      updates,
    };
  }

  private isActorStationaryAtSeat(state: RoomMovementState, actor: ActorMovementInternal): boolean {
    if (actor.zone !== 'council') return false;
    if (actor.nodeId !== actor.seatNodeId) return false;
    if (actor.pathQueue.length > 0 || actor.targetNodeId !== null) return false;
    const seatNode = state.councilGraph.nodes[actor.seatNodeId];
    if (!seatNode) return false;
    return Math.hypot(actor.x - seatNode.x, actor.z - seatNode.z) <= ARRIVAL_EPSILON;
  }

  private placeActorAtCouncilSeat(
    state: RoomMovementState,
    actor: ActorMovementInternal,
    now: number
  ): void {
    const seatNode = state.councilGraph.nodes[actor.seatNodeId] ?? state.councilGraph.nodes.seat_0;
    actor.zone = 'council';
    actor.pathQueue = [];
    actor.targetNodeId = null;
    actor.nodeId = seatNode.id;
    actor.x = seatNode.x;
    actor.z = seatNode.z;
    actor.yaw = seatNode.yaw;
    actor.vx = 0;
    actor.vz = 0;
    actor.inputDx = 0;
    actor.inputDz = 0;
    actor.pose = 'seated';
    actor.speed = 0;
    actor.updatedAt = now;
  }

  private placeActorAtFoyerSpawn(
    state: RoomMovementState,
    actor: ActorMovementInternal,
    playerCount: number,
    now: number
  ): void {
    const spawn = computeFoyerSpawnPosition(actor.seatSlotIndex, playerCount);
    const nearest = findNearestWaypointId(
      state.foyerGraph.nodes,
      Object.keys(state.foyerGraph.nodes),
      spawn.x,
      spawn.z
    );
    actor.zone = 'foyer';
    actor.pathQueue = [];
    actor.targetNodeId = null;
    actor.nodeId = nearest ?? 'foyer_center';
    actor.x = spawn.x;
    actor.z = spawn.z;
    actor.yaw = spawn.yaw;
    actor.vx = 0;
    actor.vz = 0;
    actor.inputDx = 0;
    actor.inputDz = 0;
    actor.pose = 'standing';
    actor.speed = 0;
    actor.updatedAt = now;
  }

  private ensureBedroomAssignment(
    state: RoomMovementState,
    playerId: string,
    now: number
  ): BedroomAssignment {
    const existing = state.bedrooms.get(playerId);
    if (existing && existing.matchId === state.matchId && existing.roomId === state.roomId) {
      return existing;
    }
    const bedroomId = buildBedroomZoneId(state.roomId, state.matchId, playerId);
    const created: BedroomAssignment = {
      bedroomId,
      zone: bedroomId,
      roomId: state.roomId,
      matchId: state.matchId,
      playerId,
      createdAt: now,
    };
    state.bedrooms.set(playerId, created);
    return created;
  }

  private placeActorInBedroomSpawn(
    state: RoomMovementState,
    actor: ActorMovementInternal,
    bedroomZone: `bedroom:${string}`,
    now: number
  ): void {
    actor.zone = bedroomZone;
    actor.pathQueue = [];
    actor.targetNodeId = null;
    actor.nodeId = BEDROOM_SPAWN_POS.nodeId;
    actor.x = BEDROOM_SPAWN_POS.x;
    actor.z = BEDROOM_SPAWN_POS.z;
    actor.yaw = BEDROOM_SPAWN_POS.yaw;
    actor.vx = 0;
    actor.vz = 0;
    actor.inputDx = 0;
    actor.inputDz = 0;
    actor.pose = 'standing';
    actor.speed = 0;
    actor.updatedAt = now;
    if (!isValidBedroomPosition(actor.x, actor.z)) {
      const center = state.bedroomGraph.nodes.bedroom_center;
      if (center) {
        actor.x = center.x;
        actor.z = center.z;
        actor.nodeId = center.id;
      }
    }
  }

  private placeActorInBedroomBed(
    actor: ActorMovementInternal,
    bedroomZone: `bedroom:${string}`,
    now: number
  ): void {
    actor.zone = bedroomZone;
    actor.pathQueue = [];
    actor.targetNodeId = null;
    actor.nodeId = BEDROOM_BED_ANCHOR.nodeId;
    actor.x = BEDROOM_BED_ANCHOR.x;
    actor.z = BEDROOM_BED_ANCHOR.z;
    actor.yaw = BEDROOM_BED_ANCHOR.yaw;
    actor.vx = 0;
    actor.vz = 0;
    actor.inputDx = 0;
    actor.inputDz = 0;
    actor.pose = 'sleeping';
    actor.speed = 0;
    actor.updatedAt = now;
  }

  private placeActorInGhostRealmSpawn(
    state: RoomMovementState,
    actor: ActorMovementInternal,
    playerCount: number,
    now: number
  ): void {
    const spawn = computeGhostSpawnPosition(actor.seatSlotIndex, playerCount);
    const nearest = findNearestWaypointId(
      state.ghostRealmGraph.nodes,
      GHOST_REALM_ROAM_NODE_IDS.slice(),
      spawn.x,
      spawn.z
    );
    actor.zone = 'ghost_realm';
    actor.pathQueue = [];
    actor.targetNodeId = null;
    actor.nodeId = nearest ?? spawn.nodeId;
    actor.x = spawn.x;
    actor.z = spawn.z;
    actor.yaw = spawn.yaw;
    actor.vx = 0;
    actor.vz = 0;
    actor.inputDx = 0;
    actor.inputDz = 0;
    actor.pose = 'standing';
    actor.speed = 0;
    actor.updatedAt = now;
  }

  private stepHumanGhostActor(
    state: RoomMovementState,
    actor: ActorMovementInternal,
    dtSec: number,
    now: number
  ): void {
    const inputFresh = now - actor.lastInputAtMs <= HUMAN_INPUT_STALE_MS;
    const intentDx = inputFresh ? actor.inputDx : 0;
    const intentDz = inputFresh ? actor.inputDz : 0;
    if (!inputFresh) {
      actor.inputDx = 0;
      actor.inputDz = 0;
    }

    const targetVx = intentDx * HUMAN_MAX_SPEED_MPS;
    const targetVz = intentDz * HUMAN_MAX_SPEED_MPS;
    const accelRate = Math.hypot(intentDx, intentDz) > 0.01 ? HUMAN_ACCEL_MPS2 : HUMAN_DECEL_MPS2;
    const dvMax = accelRate * dtSec;

    const dvx = targetVx - actor.vx;
    const dvz = targetVz - actor.vz;
    const dvMag = Math.hypot(dvx, dvz);
    if (dvMag <= dvMax) {
      actor.vx = targetVx;
      actor.vz = targetVz;
    } else if (dvMag > 0) {
      actor.vx += (dvx / dvMag) * dvMax;
      actor.vz += (dvz / dvMag) * dvMax;
    }

    const curSpeed = Math.hypot(actor.vx, actor.vz);
    if (curSpeed < 0.03) {
      const wasMoving = actor.speed > 0 || actor.pose !== 'standing';
      actor.vx = 0;
      actor.vz = 0;
      actor.speed = 0;
      actor.pose = 'standing';
      if (wasMoving) actor.updatedAt = now;
      return;
    }

    const rawNextX = actor.x + actor.vx * dtSec;
    const rawNextZ = actor.z + actor.vz * dtSec;
    const slid = clampAndSlideGhostRealmStep(actor.x, actor.z, rawNextX, rawNextZ, GHOST_REALM_ACTOR_RADIUS);

    if (Math.abs(slid.x - rawNextX) > 0.001) actor.vx = 0;
    if (Math.abs(slid.z - rawNextZ) > 0.001) actor.vz = 0;

    const movedDist = Math.hypot(slid.x - actor.x, slid.z - actor.z);
    actor.x = slid.x;
    actor.z = slid.z;

    const actualSpeed = dtSec > 0 ? movedDist / dtSec : 0;
    if (actualSpeed < 0.05) {
      actor.speed = 0;
      actor.pose = 'standing';
    } else {
      actor.speed = Math.min(HUMAN_MAX_SPEED_MPS, actualSpeed);
      const targetYaw = computeDirectionYaw(actor.vx || intentDx, actor.vz || intentDz);
      actor.yaw = blendActorYaw(actor.yaw, targetYaw, HUMAN_TURN_SPEED_RAD_SEC, dtSec);
      actor.pose = 'walking';
    }

    const nearest = findNearestWaypointId(
      state.ghostRealmGraph.nodes,
      GHOST_REALM_ROAM_NODE_IDS.slice(),
      actor.x,
      actor.z
    );
    if (nearest) actor.nodeId = nearest;
    actor.updatedAt = now;
  }

  private stepHumanBedroomActor(
    state: RoomMovementState,
    actor: ActorMovementInternal,
    dtSec: number,
    now: number
  ): void {
    const inputFresh = now - actor.lastInputAtMs <= HUMAN_INPUT_STALE_MS;
    const intentDx = inputFresh ? actor.inputDx : 0;
    const intentDz = inputFresh ? actor.inputDz : 0;
    if (!inputFresh) {
      actor.inputDx = 0;
      actor.inputDz = 0;
    }

    const targetVx = intentDx * HUMAN_MAX_SPEED_MPS;
    const targetVz = intentDz * HUMAN_MAX_SPEED_MPS;
    const accelRate = Math.hypot(intentDx, intentDz) > 0.01 ? HUMAN_ACCEL_MPS2 : HUMAN_DECEL_MPS2;
    const dvMax = accelRate * dtSec;

    const dvx = targetVx - actor.vx;
    const dvz = targetVz - actor.vz;
    const dvMag = Math.hypot(dvx, dvz);
    if (dvMag <= dvMax) {
      actor.vx = targetVx;
      actor.vz = targetVz;
    } else if (dvMag > 0) {
      actor.vx += (dvx / dvMag) * dvMax;
      actor.vz += (dvz / dvMag) * dvMax;
    }

    const curSpeed = Math.hypot(actor.vx, actor.vz);
    if (curSpeed < 0.03) {
      const wasMoving = actor.speed > 0 || actor.pose !== 'standing';
      actor.vx = 0;
      actor.vz = 0;
      actor.speed = 0;
      actor.pose = 'standing';
      if (wasMoving) actor.updatedAt = now;
      return;
    }

    const rawNextX = actor.x + actor.vx * dtSec;
    const rawNextZ = actor.z + actor.vz * dtSec;
    const slid = clampAndSlideBedroomStep(actor.x, actor.z, rawNextX, rawNextZ);

    if (Math.abs(slid.x - rawNextX) > 0.001) actor.vx = 0;
    if (Math.abs(slid.z - rawNextZ) > 0.001) actor.vz = 0;

    const movedDist = Math.hypot(slid.x - actor.x, slid.z - actor.z);
    actor.x = slid.x;
    actor.z = slid.z;

    const actualSpeed = dtSec > 0 ? movedDist / dtSec : 0;
    if (actualSpeed < 0.05) {
      actor.speed = 0;
      actor.pose = 'standing';
    } else {
      actor.speed = Math.min(HUMAN_MAX_SPEED_MPS, actualSpeed);
      const targetYaw = computeDirectionYaw(actor.vx || intentDx, actor.vz || intentDz);
      actor.yaw = blendActorYaw(actor.yaw, targetYaw, HUMAN_TURN_SPEED_RAD_SEC, dtSec);
      actor.pose = 'walking';
    }

    const nearest = findNearestWaypointId(
      state.bedroomGraph.nodes,
      BEDROOM_ROAM_NODE_IDS.slice(),
      actor.x,
      actor.z
    );
    if (nearest) actor.nodeId = nearest;
    actor.updatedAt = now;
  }

  private beginSmoothCouncilSeatReturn(state: RoomMovementState, actor: ActorMovementInternal): void {
    const returnPath = findShortestWaypointPath(state.councilGraph, actor.nodeId, actor.seatNodeId);
    const returnSteps = returnPath.length > 1 ? returnPath.slice(1) : [actor.seatNodeId];
    actor.pathQueue = returnSteps;
    actor.targetNodeId = returnSteps[0];
    actor.pose = 'walking';
    actor.speed = BOT_RETURN_SPEED_MPS;
  }

  private stepHumanFoyerActor(
    state: RoomMovementState,
    actor: ActorMovementInternal,
    dtSec: number,
    now: number
  ): void {
    // Auto-clear stale input if client lost connection or stopped sending heartbeats
    const inputFresh = now - actor.lastInputAtMs <= HUMAN_INPUT_STALE_MS;
    const intentDx = inputFresh ? actor.inputDx : 0;
    const intentDz = inputFresh ? actor.inputDz : 0;
    if (!inputFresh) {
      actor.inputDx = 0;
      actor.inputDz = 0;
    }

    const targetVx = intentDx * HUMAN_MAX_SPEED_MPS;
    const targetVz = intentDz * HUMAN_MAX_SPEED_MPS;
    const accelRate = Math.hypot(intentDx, intentDz) > 0.01 ? HUMAN_ACCEL_MPS2 : HUMAN_DECEL_MPS2;
    const dvMax = accelRate * dtSec;

    const dvx = targetVx - actor.vx;
    const dvz = targetVz - actor.vz;
    const dvMag = Math.hypot(dvx, dvz);
    if (dvMag <= dvMax) {
      actor.vx = targetVx;
      actor.vz = targetVz;
    } else if (dvMag > 0) {
      actor.vx += (dvx / dvMag) * dvMax;
      actor.vz += (dvz / dvMag) * dvMax;
    }

    const curSpeed = Math.hypot(actor.vx, actor.vz);
    if (curSpeed < 0.03) {
      const wasMoving = actor.speed > 0 || actor.pose !== 'standing';
      actor.vx = 0;
      actor.vz = 0;
      actor.speed = 0;
      actor.pose = 'standing';
      if (wasMoving) actor.updatedAt = now;
      return;
    }

    const rawNextX = actor.x + actor.vx * dtSec;
    const rawNextZ = actor.z + actor.vz * dtSec;
    const slid = clampAndSlideFoyerStep(actor.x, actor.z, rawNextX, rawNextZ, FOYER_ACTOR_RADIUS);

    // Zero velocity along any blocked axis so player slides cleanly along walls/furniture
    if (Math.abs(slid.x - rawNextX) > 0.001) actor.vx = 0;
    if (Math.abs(slid.z - rawNextZ) > 0.001) actor.vz = 0;

    const movedDist = Math.hypot(slid.x - actor.x, slid.z - actor.z);
    actor.x = slid.x;
    actor.z = slid.z;

    const actualSpeed = dtSec > 0 ? movedDist / dtSec : 0;
    if (actualSpeed < 0.05) {
      actor.speed = 0;
      actor.pose = 'standing';
    } else {
      actor.speed = Math.min(HUMAN_MAX_SPEED_MPS, actualSpeed);
      const targetYaw = computeDirectionYaw(actor.vx || intentDx, actor.vz || intentDz);
      actor.yaw = blendActorYaw(actor.yaw, targetYaw, HUMAN_TURN_SPEED_RAD_SEC, dtSec);
      actor.pose = 'walking';
    }

    const nearest = findNearestWaypointId(
      state.foyerGraph.nodes,
      Object.keys(state.foyerGraph.nodes),
      actor.x,
      actor.z
    );
    if (nearest) actor.nodeId = nearest;
    actor.updatedAt = now;
  }

  private ensureRoomState(room: MovementRoomLike, now: number): RoomMovementState {
    const orderedPlayers = Array.from(room.players.values()).sort(
      (a, b) => a.seatIndex - b.seatIndex || a.id.localeCompare(b.id)
    );
    const rosterSignature = orderedPlayers
      .map((p) => `${p.id}:${p.seatIndex}:${p.isBot ? 'B' : 'H'}:${p.isAlive ? 1 : 0}`)
      .join('|');
    const activeZone = getZoneForPhase(room.phase);
    const matchId = resolveMatchId(room);

    let state = this.rooms.get(room.id);
    if (!state) {
      const count = Math.max(1, orderedPlayers.length);
      state = {
        roomId: room.id,
        matchId,
        rosterSignature,
        activeZone,
        councilGraph: buildManorWaypointGraph(count),
        foyerGraph: buildFoyerWaypointGraph(count),
        bedroomGraph: buildBedroomWaypointGraph(),
        ghostRealmGraph: buildGhostRealmWaypointGraph(),
        bedrooms: new Map(),
        activeExile: null,
        lastPhase: room.phase,
        wasPaused: room.pause.isPaused,
        lastTickAtMs: now,
        actors: new Map(),
      };
      this.rooms.set(room.id, state);
      this.syncExileFromRoom(state, room, now);
      this.syncActorsWithRoster(state, orderedPlayers, room.phase, now);
      return state;
    }

    if (state.matchId !== matchId) {
      state.matchId = matchId;
      state.bedrooms.clear();
      state.activeExile = null;
    }

    if (state.rosterSignature !== rosterSignature) {
      const count = Math.max(1, orderedPlayers.length);
      state.rosterSignature = rosterSignature;
      state.councilGraph = buildManorWaypointGraph(count);
      state.foyerGraph = buildFoyerWaypointGraph(count);
      this.syncActorsWithRoster(state, orderedPlayers, room.phase, now);
    }

    return state;
  }

  private syncExileFromRoom(
    state: RoomMovementState,
    room: MovementRoomLike,
    now: number
  ): void {
    const j = room.judgment;
    if (
      room.settings.gameMode !== '3d' ||
      room.phase !== 'EXECUTION' ||
      !j ||
      j.stage !== 'exile' ||
      !j.exilePlayerId
    ) {
      state.activeExile = null;
      if (!isNightBedroomPhase(room.phase)) {
        state.activeZone = getZoneForPhase(room.phase);
      }
      return;
    }

    const durationMs = j.exileDurationMs > 0 ? j.exileDurationMs : 10_000;
    const startsAt = j.exileStartsAt ?? now;
    const endsAt = j.exileEndsAt ?? startsAt + durationMs;

    if (!state.activeExile || state.activeExile.eventId !== j.eventId) {
      state.activeExile = {
        eventId: j.eventId,
        playerId: j.exilePlayerId,
        startsAt,
        endsAt,
        durationMs,
        frozenProgress: null,
      };
    } else {
      state.activeExile.startsAt = startsAt;
      state.activeExile.endsAt = endsAt;
      state.activeExile.durationMs = durationMs;
    }

    let progress: number;
    if (room.pause.isPaused) {
      if (state.activeExile.frozenProgress !== null) {
        progress = state.activeExile.frozenProgress;
      } else {
        const refNow =
          typeof room.pause.pausedAt === 'number' ? room.pause.pausedAt : state.lastTickAtMs;
        progress = Math.max(0, Math.min(1, (refNow - startsAt) / durationMs));
        state.activeExile.frozenProgress = progress;
      }
    } else {
      state.activeExile.frozenProgress = null;
      progress = Math.max(0, Math.min(1, (now - startsAt) / durationMs));
    }

    const exiledActor = state.actors.get(state.activeExile.playerId);
    if (exiledActor) {
      const frame = evaluateExileTimeline(
        progress,
        exiledActor.seatSlotIndex,
        state.councilGraph.playerCount,
        state.councilGraph
      );
      state.activeZone = frame.zone;
    } else {
      state.activeZone = progress < 0.42 ? 'council' : 'foyer';
    }
  }

  private applyExileStep(
    state: RoomMovementState,
    room: MovementRoomLike,
    actor: ActorMovementInternal,
    now: number
  ): void {
    const active = state.activeExile;
    if (!active) return;
    const rawProgress =
      room.pause.isPaused && active.frozenProgress !== null
        ? active.frozenProgress
        : Math.max(0, Math.min(1, (now - active.startsAt) / active.durationMs));
    const frame = evaluateExileTimeline(
      rawProgress,
      actor.seatSlotIndex,
      state.councilGraph.playerCount,
      state.councilGraph
    );
    actor.zone = frame.zone;
    actor.nodeId = frame.nodeId;
    actor.targetNodeId = null;
    actor.pathQueue = [];
    actor.x = frame.x;
    actor.z = frame.z;
    actor.yaw = frame.yaw;
    actor.pose = frame.pose;
    actor.speed = frame.speed;
    actor.vx = 0;
    actor.vz = 0;
    actor.inputDx = 0;
    actor.inputDz = 0;
    actor.updatedAt = now;
    state.activeZone = frame.zone;
  }

  private syncActorsWithRoster(
    state: RoomMovementState,
    orderedPlayers: ReadonlyArray<{
      id: string;
      seatIndex: number;
      isAlive: boolean;
      isBot?: boolean;
      botSeed?: number;
    }>,
    phase: GamePhase,
    now: number
  ): void {
    const liveIds = new Set<string>();
    const playerCount = Math.max(1, orderedPlayers.length);
    const inNightBedroom = isNightBedroomPhase(phase);

    orderedPlayers.forEach((player, slotIdx) => {
      liveIds.add(player.id);
      const seatNodeId = `seat_${slotIdx}`;
      const seatNode = state.councilGraph.nodes[seatNodeId] ?? state.councilGraph.nodes.seat_0;
      const existing = state.actors.get(player.id);

      if (!existing) {
        const seed = ((player.botSeed ?? hashString(player.id)) ^ 0x9e3779b9) >>> 0;
        const r = nextMovementRng(seed);
        const startInGhostRealm =
          !player.isAlive &&
          phase !== 'LOBBY' &&
          phase !== 'GAME_OVER' &&
          !(state.activeExile && state.activeExile.playerId === player.id);

        let initialZone: ManorZone = startInGhostRealm
          ? 'ghost_realm'
          : player.isAlive
            ? state.activeZone
            : 'council';
        const foyerSpawn = computeFoyerSpawnPosition(slotIdx, playerCount);
        const ghostSpawn = computeGhostSpawnPosition(slotIdx, playerCount);
        let initialX = startInGhostRealm
          ? ghostSpawn.x
          : initialZone === 'foyer'
            ? foyerSpawn.x
            : seatNode.x;
        let initialZ = startInGhostRealm
          ? ghostSpawn.z
          : initialZone === 'foyer'
            ? foyerSpawn.z
            : seatNode.z;
        let initialYaw = startInGhostRealm
          ? ghostSpawn.yaw
          : initialZone === 'foyer'
            ? foyerSpawn.yaw
            : seatNode.yaw;
        let initialPose: MovementPose =
          startInGhostRealm || initialZone === 'foyer' ? 'standing' : 'seated';
        let initialNodeId = startInGhostRealm
          ? ghostSpawn.nodeId
          : initialZone === 'foyer'
            ? (findNearestWaypointId(
                state.foyerGraph.nodes,
                Object.keys(state.foyerGraph.nodes),
                initialX,
                initialZ
              ) ?? 'foyer_center')
            : seatNode.id;

        if (player.isAlive && inNightBedroom) {
          const assignment = this.ensureBedroomAssignment(state, player.id, now);
          initialZone = assignment.zone;
          if (phase === 'NIGHT_INTRO') {
            initialX = BEDROOM_SPAWN_POS.x;
            initialZ = BEDROOM_SPAWN_POS.z;
            initialYaw = BEDROOM_SPAWN_POS.yaw;
            initialPose = 'standing';
            initialNodeId = BEDROOM_SPAWN_POS.nodeId;
          } else {
            initialX = BEDROOM_BED_ANCHOR.x;
            initialZ = BEDROOM_BED_ANCHOR.z;
            initialYaw = BEDROOM_BED_ANCHOR.yaw;
            initialPose = 'sleeping';
            initialNodeId = BEDROOM_BED_ANCHOR.nodeId;
          }
        }

        const actor: ActorMovementInternal = {
          id: player.id,
          isBot: Boolean(player.isBot),
          zone: initialZone,
          seatSlotIndex: slotIdx,
          seatNodeId: seatNode.id,
          nodeId: initialNodeId,
          targetNodeId: null,
          pathQueue: [],
          x: initialX,
          z: initialZ,
          vx: 0,
          vz: 0,
          inputDx: 0,
          inputDz: 0,
          lastInputSeq: -1,
          lastInputAtMs: 0,
          yaw: initialYaw,
          pose: initialPose,
          speed: 0,
          dwellUntilMs: now + 900 + Math.floor(r.value * 2800),
          rngState: r.next,
          updatedAt: now,
          lastEmittedX: initialX,
          lastEmittedZ: initialZ,
          lastEmittedYaw: initialYaw,
          lastEmittedPose: initialPose,
          lastEmittedZone: initialZone,
          lastEmittedTargetNodeId: null,
        };
        state.actors.set(player.id, actor);
        return;
      }

      existing.isBot = Boolean(player.isBot);
      existing.seatSlotIndex = slotIdx;
      existing.seatNodeId = seatNode.id;

      if (
        !player.isAlive &&
        phase !== 'LOBBY' &&
        phase !== 'GAME_OVER' &&
        !(state.activeExile && state.activeExile.playerId === player.id)
      ) {
        if (existing.zone !== 'ghost_realm' || !isValidGhostRealmPosition(existing.x, existing.z)) {
          state.bedrooms.delete(player.id);
          this.placeActorInGhostRealmSpawn(state, existing, playerCount, now);
          markEmitted(existing);
        }
        return;
      }

      const graph = getGraphForZone(state, existing.zone);
      if (existing.zone === 'council') {
        if (!isValidWaypointId(graph, existing.nodeId)) {
          this.placeActorAtCouncilSeat(state, existing, now);
          markEmitted(existing);
        } else if (existing.pose === 'seated' && existing.nodeId === seatNode.id) {
          existing.x = seatNode.x;
          existing.z = seatNode.z;
          existing.yaw = seatNode.yaw;
        }
      } else if (existing.zone === 'foyer' && !isValidFoyerPosition(existing.x, existing.z)) {
        this.placeActorAtFoyerSpawn(state, existing, playerCount, now);
        markEmitted(existing);
      } else if (existing.zone === 'ghost_realm' && !isValidGhostRealmPosition(existing.x, existing.z)) {
        this.placeActorInGhostRealmSpawn(state, existing, playerCount, now);
        markEmitted(existing);
      } else if (isBedroomZone(existing.zone) && existing.pose !== 'sleeping' && !isValidBedroomPosition(existing.x, existing.z)) {
        this.placeActorInBedroomSpawn(state, existing, existing.zone, now);
        markEmitted(existing);
      }
    });

    for (const id of state.actors.keys()) {
      if (!liveIds.has(id)) {
        state.actors.delete(id);
        state.bedrooms.delete(id);
      }
    }
  }

  private stepActorAlongPath(
    state: RoomMovementState,
    graph: ManorWaypointGraph,
    actor: ActorMovementInternal,
    speedMps: number,
    dtSec: number,
    now: number,
    returningToSeat: boolean
  ): void {
    const nextNodeId = actor.pathQueue[0] ?? actor.targetNodeId;
    if (!nextNodeId || !isValidWaypointId(graph, nextNodeId)) {
      actor.pathQueue = [];
      actor.targetNodeId = null;
      actor.speed = 0;
      actor.pose =
        actor.zone === 'council' && actor.nodeId === actor.seatNodeId ? 'seated' : 'standing';
      actor.updatedAt = now;
      return;
    }

    const targetNode = graph.nodes[nextNodeId];
    const dx = targetNode.x - actor.x;
    const dz = targetNode.z - actor.z;
    const dist = Math.hypot(dx, dz);
    const maxMove = speedMps * dtSec;

    if (dist <= Math.max(ARRIVAL_EPSILON, maxMove)) {
      actor.x = targetNode.x;
      actor.z = targetNode.z;
      actor.nodeId = targetNode.id;
      actor.pathQueue.shift();

      if (actor.pathQueue.length > 0) {
        const upcoming = graph.nodes[actor.pathQueue[0]];
        actor.targetNodeId = actor.pathQueue[0];
        if (upcoming) {
          const targetYaw = computeDirectionYaw(upcoming.x - actor.x, upcoming.z - actor.z);
          actor.yaw = blendActorYaw(actor.yaw, targetYaw, BOT_TURN_SPEED_RAD_SEC, dtSec);
        }
        actor.pose = 'walking';
        actor.speed = speedMps;
      } else {
        actor.targetNodeId = null;
        actor.speed = 0;
        actor.yaw = targetNode.yaw;
        actor.pose =
          actor.zone === 'council' && targetNode.id === actor.seatNodeId ? 'seated' : 'standing';
        if (!returningToSeat) {
          const r = nextMovementRng(actor.rngState);
          actor.rngState = r.next;
          actor.dwellUntilMs = now + 2200 + Math.floor(r.value * 4000);
        }
      }
      actor.updatedAt = now;
      return;
    }

    const stepX = actor.x + (dx / dist) * maxMove;
    const stepZ = actor.z + (dz / dist) * maxMove;

    if (isBedroomZone(actor.zone)) {
      if (isValidBedroomPosition(stepX, stepZ)) {
        actor.x = stepX;
        actor.z = stepZ;
      } else {
        const slid = clampAndSlideBedroomStep(actor.x, actor.z, stepX, stepZ);
        actor.x = slid.x;
        actor.z = slid.z;
      }
    } else if (actor.zone === 'ghost_realm') {
      if (isValidGhostRealmPosition(stepX, stepZ)) {
        actor.x = stepX;
        actor.z = stepZ;
      } else {
        const slid = clampAndSlideGhostRealmStep(actor.x, actor.z, stepX, stepZ, GHOST_REALM_ACTOR_RADIUS);
        actor.x = slid.x;
        actor.z = slid.z;
      }
    } else if (isValidManorPosition(graph, stepX, stepZ, { allowSeatSlotIndex: actor.seatSlotIndex })) {
      actor.x = stepX;
      actor.z = stepZ;
    } else if (actor.zone === 'foyer') {
      const slid = clampAndSlideFoyerStep(actor.x, actor.z, stepX, stepZ, FOYER_ACTOR_RADIUS);
      actor.x = slid.x;
      actor.z = slid.z;
    } else {
      actor.pathQueue = [];
      actor.targetNodeId = null;
      actor.speed = 0;
      actor.pose = actor.nodeId === actor.seatNodeId ? 'seated' : 'standing';
      actor.updatedAt = now;
      return;
    }

    const targetYaw = computeDirectionYaw(dx, dz);
    actor.yaw = blendActorYaw(actor.yaw, targetYaw, BOT_TURN_SPEED_RAD_SEC, dtSec);
    actor.pose = 'walking';
    actor.speed = speedMps;
    actor.updatedAt = now;
  }

  private chooseNextFoyerBotMove(
    state: RoomMovementState,
    actor: ActorMovementInternal,
    now: number
  ): void {
    const rChoice = nextMovementRng(actor.rngState);
    actor.rngState = rChoice.next;
    const rPick = nextMovementRng(actor.rngState);
    actor.rngState = rPick.next;
    const rDwell = nextMovementRng(actor.rngState);
    actor.rngState = rDwell.next;

    if (rChoice.value < 0.24) {
      actor.dwellUntilMs = now + 2000 + Math.floor(rDwell.value * 3200);
      return;
    }

    const candidates = Object.keys(state.foyerGraph.nodes).filter((nodeId) => {
      if (nodeId === actor.nodeId) return false;
      if (this.isNodeCrowded(state, state.foyerGraph, actor.id, nodeId)) return false;
      return true;
    });

    if (candidates.length === 0) {
      actor.dwellUntilMs = now + 1800 + Math.floor(rDwell.value * 2400);
      return;
    }

    const destId = candidates[Math.floor(rPick.value * candidates.length) % candidates.length];
    const path = findShortestWaypointPath(state.foyerGraph, actor.nodeId, destId);
    if (path.length <= 1) {
      actor.dwellUntilMs = now + 1800;
      return;
    }

    actor.pathQueue = path.slice(1);
    actor.targetNodeId = actor.pathQueue[0];
    actor.pose = 'walking';
    actor.speed = BOT_WALK_SPEED_MPS;
    actor.updatedAt = now;
  }

  private chooseNextBedroomBotMove(
    state: RoomMovementState,
    actor: ActorMovementInternal,
    now: number
  ): void {
    const rChoice = nextMovementRng(actor.rngState);
    actor.rngState = rChoice.next;
    const rPick = nextMovementRng(actor.rngState);
    actor.rngState = rPick.next;
    const rDwell = nextMovementRng(actor.rngState);
    actor.rngState = rDwell.next;

    if (rChoice.value < 0.28) {
      actor.dwellUntilMs = now + 1200 + Math.floor(rDwell.value * 2000);
      return;
    }

    const candidates = BEDROOM_ROAM_NODE_IDS.filter((nodeId) => nodeId !== actor.nodeId);
    if (candidates.length === 0) {
      actor.dwellUntilMs = now + 1500;
      return;
    }

    const destId = candidates[Math.floor(rPick.value * candidates.length) % candidates.length];
    const path = findShortestWaypointPath(state.bedroomGraph, actor.nodeId, destId);
    if (path.length <= 1) {
      actor.dwellUntilMs = now + 1200;
      return;
    }

    actor.pathQueue = path.slice(1);
    actor.targetNodeId = actor.pathQueue[0];
    actor.pose = 'walking';
    actor.speed = BOT_WALK_SPEED_MPS;
    actor.updatedAt = now;
  }

  private chooseNextGhostBotMove(
    state: RoomMovementState,
    actor: ActorMovementInternal,
    now: number
  ): void {
    const rChoice = nextMovementRng(actor.rngState);
    actor.rngState = rChoice.next;
    const rPick = nextMovementRng(actor.rngState);
    actor.rngState = rPick.next;
    const rDwell = nextMovementRng(actor.rngState);
    actor.rngState = rDwell.next;

    if (rChoice.value < 0.25) {
      actor.dwellUntilMs = now + 1800 + Math.floor(rDwell.value * 2600);
      return;
    }

    const candidates = GHOST_REALM_ROAM_NODE_IDS.filter((nodeId) => {
      if (nodeId === actor.nodeId) return false;
      if (this.isNodeCrowded(state, state.ghostRealmGraph, actor.id, nodeId)) return false;
      return true;
    });

    if (candidates.length === 0) {
      actor.dwellUntilMs = now + 1600 + Math.floor(rDwell.value * 1800);
      return;
    }

    const destId = candidates[Math.floor(rPick.value * candidates.length) % candidates.length];
    const path = findShortestWaypointPath(state.ghostRealmGraph, actor.nodeId, destId);
    if (path.length <= 1) {
      actor.dwellUntilMs = now + 1600;
      return;
    }

    actor.pathQueue = path.slice(1);
    actor.targetNodeId = actor.pathQueue[0];
    actor.pose = 'walking';
    actor.speed = BOT_WALK_SPEED_MPS;
    actor.updatedAt = now;
  }

  private isNodeCrowded(
    state: RoomMovementState,
    graph: ManorWaypointGraph,
    ignoreActorId: string,
    nodeId: string
  ): boolean {
    const node = graph.nodes[nodeId];
    if (!node) return true;

    for (const other of state.actors.values()) {
      if (other.id === ignoreActorId) continue;
      if (other.zone !== graph.zone) continue;
      const otherDest =
        other.pathQueue.length > 0 ? other.pathQueue[other.pathQueue.length - 1] : other.nodeId;
      if (otherDest === nodeId) return true;
      if (Math.hypot(other.x - node.x, other.z - node.z) < MANOR_MIN_ACTOR_SEPARATION) {
        return true;
      }
    }
    return false;
  }
}
