import type { GamePhase } from '../shared/types.ts';
import {
  MANOR_MIN_ACTOR_SEPARATION,
  buildManorWaypointGraph,
  computeDirectionYaw,
  findShortestWaypointPath,
  isMovementAllowedInPhase,
  isValidManorPosition,
  isValidWaypointId,
  normalizeAngleDelta,
  type ManorWaypointGraph,
  type MovementActorState,
  type MovementDeltaMessage,
  type MovementPose,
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

interface BotMovementInternal {
  id: string;
  seatSlotIndex: number;
  seatNodeId: string;
  nodeId: string;
  targetNodeId: string | null;
  pathQueue: string[];
  x: number;
  z: number;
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
  lastEmittedTargetNodeId: string | null;
}

interface RoomMovementState {
  roomId: string;
  rosterSignature: string;
  graph: ManorWaypointGraph;
  lastPhase: GamePhase;
  wasPaused: boolean;
  lastTickAtMs: number;
  actors: Map<string, BotMovementInternal>;
}

const BOT_WALK_SPEED_MPS = 1.35;
const BOT_RETURN_SPEED_MPS = 2.05;
const MIN_STEP_DT_SEC = 0.05;
const MAX_STEP_DT_SEC = 0.6;
const EMIT_POS_EPSILON = 0.015;
const EMIT_YAW_EPSILON = 0.03;
const ARRIVAL_EPSILON = 0.04;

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

function toPublicActor(actor: BotMovementInternal): MovementActorState {
  return {
    id: actor.id,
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

function markEmitted(actor: BotMovementInternal): void {
  actor.lastEmittedX = actor.x;
  actor.lastEmittedZ = actor.z;
  actor.lastEmittedYaw = actor.yaw;
  actor.lastEmittedPose = actor.pose;
  actor.lastEmittedTargetNodeId = actor.targetNodeId;
}

function hasMaterialChange(actor: BotMovementInternal): boolean {
  return (
    Math.hypot(actor.x - actor.lastEmittedX, actor.z - actor.lastEmittedZ) > EMIT_POS_EPSILON ||
    Math.abs(normalizeAngleDelta(actor.yaw - actor.lastEmittedYaw)) > EMIT_YAW_EPSILON ||
    actor.pose !== actor.lastEmittedPose ||
    actor.targetNodeId !== actor.lastEmittedTargetNodeId
  );
}

/**
 * Ephemeral, server-authoritative 3D bot movement controller.
 * - Strictly isolated to `room.settings.gameMode === '3d'` (zero state/traffic for 2D rooms).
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

  public getBotState(roomId: string, botId: string): MovementActorState | null {
    const actor = this.rooms.get(roomId)?.actors.get(botId);
    return actor ? toPublicActor(actor) : null;
  }

  public getGraph(roomId: string): ManorWaypointGraph | null {
    return this.rooms.get(roomId)?.graph ?? null;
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

  public buildSnapshot(room: MovementRoomLike, now = Date.now()): MovementSnapshotMessage | null {
    if (room.settings.gameMode !== '3d') return null;
    const state = this.ensureRoomState(room, now);
    const actors: Record<string, MovementActorState> = {};
    for (const actor of state.actors.values()) {
      actors[actor.id] = toPublicActor(actor);
    }
    return {
      type: 'movement:snapshot',
      roomId: room.id,
      ts: now,
      actors,
    };
  }

  /**
   * Validates whether a bot destination node is legally reachable and free of invalid collisions.
   * Always rejects 2D rooms, stationary phases, dead bots, unknown waypoints, and out-of-bounds nodes.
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
    if (!isValidWaypointId(state.graph, destinationNodeId)) {
      return { ok: false, reason: 'Invalid waypoint id.' };
    }
    const destNode = state.graph.nodes[destinationNodeId];
    if (!isValidManorPosition(state.graph, destNode.x, destNode.z, { allowSeatSlotIndex: actor.seatSlotIndex })) {
      return { ok: false, reason: 'Destination lies outside valid walkable manor bounds.' };
    }
    // Non-seat destinations require movement-allowed phase & living bot
    if (destinationNodeId !== actor.seatNodeId) {
      if (!isMovementAllowedInPhase(room.phase)) {
        return { ok: false, reason: 'Movement is not permitted in this phase.' };
      }
      if (!player.isAlive) {
        return { ok: false, reason: 'Eliminated bots must remain seated.' };
      }
      if (room.pause.isPaused) {
        return { ok: false, reason: 'Movement is frozen while paused.' };
      }
      // Reject claiming another player's seat node
      if (destNode.kind === 'seat') {
        return { ok: false, reason: 'Cannot occupy another player seat.' };
      }
      if (this.isNodeCrowded(state, botId, destinationNodeId)) {
        return { ok: false, reason: 'Waypoint is currently occupied.' };
      }
    }

    const path = findShortestWaypointPath(state.graph, actor.nodeId, destinationNodeId);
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
      actor.pose = destinationNodeId === actor.seatNodeId ? 'seated' : 'standing';
      actor.speed = 0;
      actor.updatedAt = now;
      return true;
    }

    actor.pathQueue = remaining;
    actor.targetNodeId = remaining[0];
    actor.pose = 'walking';
    actor.speed = destinationNodeId === actor.seatNodeId ? BOT_RETURN_SPEED_MPS : BOT_WALK_SPEED_MPS;
    actor.updatedAt = now;
    return true;
  }

  public onPauseChanged(room: MovementRoomLike, now = Date.now()): void {
    if (room.settings.gameMode !== '3d') return;
    const state = this.rooms.get(room.id);
    if (!state) return;
    state.wasPaused = room.pause.isPaused;
    state.lastTickAtMs = now;
  }

  /**
   * Cancels any incompatible wander paths when the phase changes and routes
   * away-from-seat bots smoothly back to their own assigned seats if stationary.
   */
  public onPhaseTransition(room: MovementRoomLike, now = Date.now()): MovementDeltaMessage | null {
    if (room.settings.gameMode !== '3d') return null;
    const state = this.ensureRoomState(room, now);
    const prevPhase = state.lastPhase;
    state.lastPhase = room.phase;

    const allowed = isMovementAllowedInPhase(room.phase);
    const updates: MovementActorState[] = [];

    for (const actor of state.actors.values()) {
      const player = room.players.get(actor.id);
      if (!player) continue;

      if (!allowed || !player.isAlive) {
        // Cancel any incompatible wander path immediately; only snap when genuinely stationary at seat
        if (this.isActorStationaryAtSeat(state, actor)) {
          const seatNode = state.graph.nodes[actor.seatNodeId];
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
          // Route smoothly back to assigned seat along valid waypoints without changing current coordinates
          const returnPath = findShortestWaypointPath(state.graph, actor.nodeId, actor.seatNodeId);
          const returnSteps = returnPath.length > 1 ? returnPath.slice(1) : [actor.seatNodeId];
          actor.pathQueue = returnSteps;
          actor.targetNodeId = returnSteps[0];
          actor.pose = 'walking';
          actor.speed = BOT_RETURN_SPEED_MPS;
        }
        actor.dwellUntilMs = now;
        actor.updatedAt = now;
        if (prevPhase !== room.phase || hasMaterialChange(actor)) {
          markEmitted(actor);
          updates.push(toPublicActor(actor));
        }
      } else if (prevPhase !== room.phase) {
        // Fresh permitted phase: clear stale wander dwells so bots settle cleanly
        actor.dwellUntilMs = now + 1000 + Math.floor(actor.seatSlotIndex * 350);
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
   * Advances all eligible bot actors by one bounded step inside the server 500ms loop.
   * Returns a compact `movement:delta` ONLY when at least one actor materially changed.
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

    // Detect external/synthetic phase changes cleanly
    if (state.lastPhase !== room.phase) {
      const transitionDelta = this.onPhaseTransition(room, now);
      if (transitionDelta) {
        return transitionDelta;
      }
    }

    const movementAllowed = isMovementAllowedInPhase(room.phase);
    const updates: MovementActorState[] = [];

    // Deterministic seat-slot iteration order
    const orderedActors = Array.from(state.actors.values()).sort(
      (a, b) => a.seatSlotIndex - b.seatSlotIndex || a.id.localeCompare(b.id)
    );

    for (const actor of orderedActors) {
      const player = room.players.get(actor.id);
      if (!player || !player.isBot) {
        state.actors.delete(actor.id);
        continue;
      }

      // Stationary phase or eliminated bot: stop wandering and return smoothly to own seat if displaced
      if (!movementAllowed || !player.isAlive) {
        if (this.isActorStationaryAtSeat(state, actor)) {
          const seatNode = state.graph.nodes[actor.seatNodeId];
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
        // Still returning to seat along valid waypoints
        if (actor.pathQueue.length === 0 && !actor.targetNodeId) {
          const returnPath = findShortestWaypointPath(state.graph, actor.nodeId, actor.seatNodeId);
          const returnSteps = returnPath.length > 1 ? returnPath.slice(1) : [actor.seatNodeId];
          actor.pathQueue = returnSteps;
          actor.targetNodeId = returnSteps[0];
        }
        this.stepActorAlongPath(state, actor, BOT_RETURN_SPEED_MPS, dtSec, now, true);
        if (hasMaterialChange(actor)) {
          markEmitted(actor);
          updates.push(toPublicActor(actor));
        }
        continue;
      }

      // Movement permitted (LOBBY or DISCUSSION, alive bot, unpaused)
      if (actor.targetNodeId && actor.pathQueue.length > 0) {
        this.stepActorAlongPath(state, actor, BOT_WALK_SPEED_MPS, dtSec, now, false);
      } else if (now >= actor.dwellUntilMs) {
        this.chooseNextDeterministicMove(state, actor, room.phase, now);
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

  private isActorStationaryAtSeat(state: RoomMovementState, actor: BotMovementInternal): boolean {
    if (actor.nodeId !== actor.seatNodeId) return false;
    if (actor.pathQueue.length > 0 || actor.targetNodeId !== null) return false;
    const seatNode = state.graph.nodes[actor.seatNodeId];
    if (!seatNode) return false;
    return Math.hypot(actor.x - seatNode.x, actor.z - seatNode.z) <= ARRIVAL_EPSILON;
  }

  private ensureRoomState(room: MovementRoomLike, now: number): RoomMovementState {
    const orderedPlayers = Array.from(room.players.values()).sort(
      (a, b) => a.seatIndex - b.seatIndex || a.id.localeCompare(b.id)
    );
    const rosterSignature = orderedPlayers
      .map((p) => `${p.id}:${p.seatIndex}:${p.isBot ? 'B' : 'H'}`)
      .join('|');

    let state = this.rooms.get(room.id);
    if (!state) {
      const graph = buildManorWaypointGraph(Math.max(1, orderedPlayers.length));
      state = {
        roomId: room.id,
        rosterSignature,
        graph,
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
      state.rosterSignature = rosterSignature;
      state.graph = buildManorWaypointGraph(Math.max(1, orderedPlayers.length));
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
    const liveBotIds = new Set<string>();
    orderedPlayers.forEach((player, slotIdx) => {
      if (!player.isBot) return;
      liveBotIds.add(player.id);
      const seatNodeId = `seat_${slotIdx}`;
      const seatNode = state.graph.nodes[seatNodeId] ?? state.graph.nodes.seat_0;
      const existing = state.actors.get(player.id);

      if (!existing) {
        const seed = ((player.botSeed ?? hashString(player.id)) ^ 0x9e3779b9) >>> 0;
        const r = nextMovementRng(seed);
        const actor: BotMovementInternal = {
          id: player.id,
          seatSlotIndex: slotIdx,
          seatNodeId: seatNode.id,
          nodeId: seatNode.id,
          targetNodeId: null,
          pathQueue: [],
          x: seatNode.x,
          z: seatNode.z,
          yaw: seatNode.yaw,
          pose: 'seated',
          speed: 0,
          dwellUntilMs: now + 1200 + Math.floor(r.value * 3200),
          rngState: r.next,
          updatedAt: now,
          lastEmittedX: seatNode.x,
          lastEmittedZ: seatNode.z,
          lastEmittedYaw: seatNode.yaw,
          lastEmittedPose: 'seated',
          lastEmittedTargetNodeId: null,
        };
        state.actors.set(player.id, actor);
        return;
      }

      // Keep bot safely anchored if seat slot index changed on roster resize
      existing.seatSlotIndex = slotIdx;
      existing.seatNodeId = seatNode.id;
      if (!isValidWaypointId(state.graph, existing.nodeId)) {
        existing.nodeId = seatNode.id;
        existing.targetNodeId = null;
        existing.pathQueue = [];
        existing.x = seatNode.x;
        existing.z = seatNode.z;
        existing.yaw = seatNode.yaw;
        existing.pose = 'seated';
        existing.speed = 0;
        markEmitted(existing);
      } else if (existing.pose === 'seated' && existing.nodeId === seatNode.id) {
        existing.x = seatNode.x;
        existing.z = seatNode.z;
        existing.yaw = seatNode.yaw;
      }
    });

    for (const id of state.actors.keys()) {
      if (!liveBotIds.has(id)) {
        state.actors.delete(id);
      }
    }
  }

  private stepActorAlongPath(
    state: RoomMovementState,
    actor: BotMovementInternal,
    speedMps: number,
    dtSec: number,
    now: number,
    returningToSeat: boolean
  ): void {
    const nextNodeId = actor.pathQueue[0] ?? actor.targetNodeId;
    if (!nextNodeId || !isValidWaypointId(state.graph, nextNodeId)) {
      actor.pathQueue = [];
      actor.targetNodeId = null;
      actor.speed = 0;
      actor.pose = actor.nodeId === actor.seatNodeId ? 'seated' : 'standing';
      actor.updatedAt = now;
      return;
    }

    const targetNode = state.graph.nodes[nextNodeId];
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
        const upcoming = state.graph.nodes[actor.pathQueue[0]];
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
        if (targetNode.id === actor.seatNodeId) {
          actor.pose = 'seated';
        } else {
          actor.pose = 'standing';
        }
        if (!returningToSeat) {
          const r = nextMovementRng(actor.rngState);
          actor.rngState = r.next;
          actor.dwellUntilMs = now + 2600 + Math.floor(r.value * 4400);
        }
      }
      actor.updatedAt = now;
      return;
    }

    const stepX = actor.x + (dx / dist) * maxMove;
    const stepZ = actor.z + (dz / dist) * maxMove;

    if (isValidManorPosition(state.graph, stepX, stepZ, { allowSeatSlotIndex: actor.seatSlotIndex })) {
      actor.x = stepX;
      actor.z = stepZ;
    } else {
      // Defensive abort if geometry rules ever reject an intermediate step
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

  private chooseNextDeterministicMove(
    state: RoomMovementState,
    actor: BotMovementInternal,
    phase: GamePhase,
    now: number
  ): void {
    const rChoice = nextMovementRng(actor.rngState);
    actor.rngState = rChoice.next;
    const rPick = nextMovementRng(actor.rngState);
    actor.rngState = rPick.next;
    const rDwell = nextMovementRng(actor.rngState);
    actor.rngState = rDwell.next;

    // Gentle pacing: sometimes sit/stand quietly rather than constantly pacing
    const stayChance = phase === 'DISCUSSION' ? 0.34 : 0.25;
    if (rChoice.value < stayChance) {
      if (actor.pose === 'seated') {
        actor.dwellUntilMs = now + 2200 + Math.floor(rDwell.value * 3600);
        return;
      }
      // Return to seat occasionally
      const returnPath = findShortestWaypointPath(state.graph, actor.nodeId, actor.seatNodeId);
      if (returnPath.length > 1) {
        actor.pathQueue = returnPath.slice(1);
        actor.targetNodeId = actor.pathQueue[0];
        actor.pose = 'walking';
        actor.speed = BOT_WALK_SPEED_MPS;
        actor.updatedAt = now;
        return;
      }
    }

    // Allowed destinations: own seat, own stand spot, promenade ring, alcoves (LOBBY also favors alcoves)
    const pool: string[] = [actor.seatNodeId, `stand_${actor.seatSlotIndex}`, ...state.graph.ringNodeIds];
    if (phase === 'LOBBY') {
      pool.push(...state.graph.alcoveNodeIds);
    }

    const candidates = pool.filter((nodeId) => {
      if (nodeId === actor.nodeId) return false;
      if (!isValidWaypointId(state.graph, nodeId)) return false;
      if (nodeId !== actor.seatNodeId && this.isNodeCrowded(state, actor.id, nodeId)) return false;
      return true;
    });

    if (candidates.length === 0) {
      actor.dwellUntilMs = now + 2200 + Math.floor(rDwell.value * 2800);
      return;
    }

    const destId = candidates[Math.floor(rPick.value * candidates.length) % candidates.length];
    const path = findShortestWaypointPath(state.graph, actor.nodeId, destId);
    if (path.length <= 1) {
      actor.dwellUntilMs = now + 2200;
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
    ignoreBotId: string,
    nodeId: string
  ): boolean {
    const node = state.graph.nodes[nodeId];
    if (!node) return true;

    for (const other of state.actors.values()) {
      if (other.id === ignoreBotId) continue;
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
