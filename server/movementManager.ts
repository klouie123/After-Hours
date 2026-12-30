import type { GamePhase } from '../shared/types.ts';
import {
  FOYER_ACTOR_RADIUS,
  HUMAN_ACCEL_MPS2,
  HUMAN_DECEL_MPS2,
  HUMAN_MAX_SPEED_MPS,
  MANOR_MIN_ACTOR_SEPARATION,
  buildFoyerWaypointGraph,
  buildManorWaypointGraph,
  canViewerObserveActor,
  clampAndSlideFoyerStep,
  computeDirectionYaw,
  computeFoyerSpawnPosition,
  findNearestWaypointId,
  findShortestWaypointPath,
  getZoneForPhase,
  isMovementAllowedInPhase,
  isValidFoyerPosition,
  isValidManorPosition,
  isValidWaypointId,
  normalizeAngleDelta,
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
  phase: GamePhase;
  settings: {
    gameMode: '2d' | '3d';
  };
  pause: {
    isPaused: boolean;
  };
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

interface RoomMovementState {
  roomId: string;
  rosterSignature: string;
  activeZone: ActiveStage7BZone;
  councilGraph: ManorWaypointGraph;
  foyerGraph: ManorWaypointGraph;
  lastPhase: GamePhase;
  wasPaused: boolean;
  lastTickAtMs: number;
  actors: Map<string, ActorMovementInternal>;
}

const BOT_WALK_SPEED_MPS = 1.45;
const BOT_RETURN_SPEED_MPS = 2.05;
const MIN_STEP_DT_SEC = 0.05;
const MAX_STEP_DT_SEC = 0.6;
const EMIT_POS_EPSILON = 0.015;
const EMIT_YAW_EPSILON = 0.03;
const ARRIVAL_EPSILON = 0.04;
const HUMAN_INPUT_STALE_MS = 1200;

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
  return zone === 'foyer' ? state.foyerGraph : state.councilGraph;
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

  public getGraph(roomId: string, zone?: ActiveStage7BZone): ManorWaypointGraph | null {
    const state = this.rooms.get(roomId);
    if (!state) return null;
    if (zone === 'foyer') return state.foyerGraph;
    if (zone === 'council') return state.councilGraph;
    return state.activeZone === 'foyer' ? state.foyerGraph : state.councilGraph;
  }

  public removeBot(roomId: string, botId: string): void {
    const state = this.rooms.get(roomId);
    if (!state) return;
    state.actors.delete(botId);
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
   * against the recipient socket's identity, living status, and display-mode role.
   */
  public filterMessageForViewer(
    room: MovementRoomLike,
    message: MovementServerMessage,
    viewerPlayerId: string | null,
    isDisplayMode: boolean
  ): MovementServerMessage | null {
    if (room.settings.gameMode !== '3d') return null;
    const viewer = viewerPlayerId ? room.players.get(viewerPlayerId) ?? null : null;
    const isViewerAlive = viewer ? Boolean(viewer.isAlive) : true;

    if (message.type === 'movement:snapshot') {
      const filteredActors: Record<string, MovementActorState> = {};
      for (const [id, actor] of Object.entries(message.actors)) {
        if (canViewerObserveActor(viewerPlayerId, isViewerAlive, isDisplayMode, actor.zone)) {
          filteredActors[id] = actor;
        }
      }
      return {
        type: 'movement:snapshot',
        roomId: message.roomId,
        zone: message.zone,
        ts: message.ts,
        actors: filteredActors,
      };
    }

    const filteredUpdates = message.updates.filter((actor) =>
      canViewerObserveActor(viewerPlayerId, isViewerAlive, isDisplayMode, actor.zone)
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
   * Builds a zone-filtered snapshot for a specific viewer socket (or public-only view when omitted).
   */
  public buildSnapshot(
    room: MovementRoomLike,
    now = Date.now(),
    viewer?: { playerId: string | null; isDisplayMode: boolean }
  ): MovementSnapshotMessage | null {
    if (room.settings.gameMode !== '3d') return null;
    const state = this.ensureRoomState(room, now);
    const viewerPlayerId = viewer?.playerId ?? null;
    const isDisplayMode = viewer ? viewer.isDisplayMode : true;
    const viewerPlayer = viewerPlayerId ? room.players.get(viewerPlayerId) ?? null : null;
    const isViewerAlive = viewerPlayer ? Boolean(viewerPlayer.isAlive) : true;

    const actors: Record<string, MovementActorState> = {};
    for (const actor of state.actors.values()) {
      if (canViewerObserveActor(viewerPlayerId, isViewerAlive, isDisplayMode, actor.zone)) {
        actors[actor.id] = toPublicActor(actor);
      }
    }

    return {
      type: 'movement:snapshot',
      roomId: room.id,
      zone: state.activeZone,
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
      return { ok: false, reason: 'Only living human participants can submit movement input.' };
    }
    if (!player.isAlive) {
      return { ok: false, reason: 'Eliminated players cannot roam the manor.' };
    }
    if (room.pause.isPaused) {
      return { ok: false, reason: 'Movement is frozen while paused.' };
    }
    if (!isMovementAllowedInPhase(room.phase)) {
      return { ok: false, reason: 'Movement is not permitted in this phase.' };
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
    const actor = state.actors.get(playerId);
    if (!actor || actor.isBot) {
      return { ok: false, reason: 'Human movement state missing.' };
    }
    if (actor.zone !== 'foyer') {
      return { ok: false, reason: 'Free roaming is restricted to the Grand Foyer.' };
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
    if (!isValidManorPosition(graph, destNode.x, destNode.z, { allowSeatSlotIndex: actor.seatSlotIndex })) {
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
   * - Entering `'council'` (`ROLE_ASSIGNMENT`, `DISCUSSION`, etc.): seats living humans & bots cleanly at their unique chairs.
   * - Staying within `'council'`: preserves Stage 6D.1 no-teleport rule (mid-segment actors return smoothly along valid waypoints).
   */
  public onPhaseTransition(room: MovementRoomLike, now = Date.now()): MovementDeltaMessage | null {
    if (room.settings.gameMode !== '3d') return null;
    const state = this.ensureRoomState(room, now);
    const prevPhase = state.lastPhase;
    const nextZone = getZoneForPhase(room.phase);
    const zoneChanged = state.activeZone !== nextZone;
    state.lastPhase = room.phase;
    state.activeZone = nextZone;
    state.lastTickAtMs = now;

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

      // Eliminated actors remain seated in Council Chamber (Ghost Realm is Stage 7E)
      if (!player.isAlive) {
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

      if (zoneChanged) {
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
   * Advances all eligible human & bot actors by one bounded step inside the server 500ms loop.
   */
  public tickRoom(room: MovementRoomLike, now = Date.now()): MovementDeltaMessage | null {
    if (room.settings.gameMode !== '3d') return null;

    const state = this.ensureRoomState(room, now);

    // Freeze immediately while paused — preserve exact coordinates & paths for smooth resume
    if (room.pause.isPaused) {
      state.wasPaused = true;
      state.lastTickAtMs = now;
      return null;
    }

    // Clamp dt after resume/hitch so resuming never teleports any character
    let dtSec = (now - state.lastTickAtMs) / 1000;
    if (state.wasPaused || dtSec > MAX_STEP_DT_SEC) {
      dtSec = 0.5;
    } else if (dtSec < MIN_STEP_DT_SEC) {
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

    const movementAllowed = isMovementAllowedInPhase(room.phase);
    const updates: MovementActorState[] = [];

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

      // Leave externally-assigned restricted zones untouched during Stage 7B tick
      if (actor.zone !== 'foyer' && actor.zone !== 'council') {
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
              markEmitted(actor);
              updates.push(toPublicActor(actor));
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

        if (hasMaterialChange(actor)) {
          markEmitted(actor);
          updates.push(toPublicActor(actor));
        }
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

      if (hasMaterialChange(actor)) {
        markEmitted(actor);
        updates.push(toPublicActor(actor));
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
      actor.vx = 0;
      actor.vz = 0;
      actor.speed = 0;
      actor.pose = 'standing';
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
      actor.yaw = computeDirectionYaw(actor.vx || intentDx, actor.vz || intentDz);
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

    let state = this.rooms.get(room.id);
    if (!state) {
      const count = Math.max(1, orderedPlayers.length);
      state = {
        roomId: room.id,
        rosterSignature,
        activeZone,
        councilGraph: buildManorWaypointGraph(count),
        foyerGraph: buildFoyerWaypointGraph(count),
        lastPhase: room.phase,
        wasPaused: room.pause.isPaused,
        lastTickAtMs: now,
        actors: new Map(),
      };
      this.rooms.set(room.id, state);
      this.syncActorsWithRoster(state, orderedPlayers, now);
      return state;
    }

    if (state.rosterSignature !== rosterSignature) {
      const count = Math.max(1, orderedPlayers.length);
      state.rosterSignature = rosterSignature;
      state.councilGraph = buildManorWaypointGraph(count);
      state.foyerGraph = buildFoyerWaypointGraph(count);
      this.syncActorsWithRoster(state, orderedPlayers, now);
    }

    return state;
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
    now: number
  ): void {
    const liveIds = new Set<string>();
    const playerCount = Math.max(1, orderedPlayers.length);

    orderedPlayers.forEach((player, slotIdx) => {
      liveIds.add(player.id);
      const seatNodeId = `seat_${slotIdx}`;
      const seatNode = state.councilGraph.nodes[seatNodeId] ?? state.councilGraph.nodes.seat_0;
      const existing = state.actors.get(player.id);

      if (!existing) {
        const seed = ((player.botSeed ?? hashString(player.id)) ^ 0x9e3779b9) >>> 0;
        const r = nextMovementRng(seed);
        const initialZone: ManorZone = player.isAlive ? state.activeZone : 'council';
        const foyerSpawn = computeFoyerSpawnPosition(slotIdx, playerCount);
        const initialX = initialZone === 'foyer' ? foyerSpawn.x : seatNode.x;
        const initialZ = initialZone === 'foyer' ? foyerSpawn.z : seatNode.z;
        const initialYaw = initialZone === 'foyer' ? foyerSpawn.yaw : seatNode.yaw;
        const initialPose: MovementPose = initialZone === 'foyer' ? 'standing' : 'seated';
        const initialNodeId =
          initialZone === 'foyer'
            ? (findNearestWaypointId(
                state.foyerGraph.nodes,
                Object.keys(state.foyerGraph.nodes),
                initialX,
                initialZ
              ) ?? 'foyer_center')
            : seatNode.id;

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

      if (!player.isAlive && existing.zone === 'foyer') {
        this.placeActorAtCouncilSeat(state, existing, now);
        markEmitted(existing);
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
      }
    });

    for (const id of state.actors.keys()) {
      if (!liveIds.has(id)) {
        state.actors.delete(id);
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
          actor.yaw = computeDirectionYaw(upcoming.x - actor.x, upcoming.z - actor.z);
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

    if (isValidManorPosition(graph, stepX, stepZ, { allowSeatSlotIndex: actor.seatSlotIndex })) {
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

    actor.yaw = computeDirectionYaw(dx, dz);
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
