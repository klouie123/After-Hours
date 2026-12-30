import type { GamePhase } from './types.ts';

/**
 * Pure, dependency-free 3D manor navigation graph and ephemeral movement protocol.
 * - Zero Three.js or Node.js imports (safe for both server validation and lazy 3D client).
 * - Never imported at runtime by 2D pages or entry bundles.
 * - Carries zero private roles, factions, targets, actions, or bot reasoning.
 */

export type MovementPose = 'seated' | 'standing' | 'walking';

export type WaypointKind = 'seat' | 'stand' | 'ring' | 'alcove';

export interface ManorWaypointNode {
  id: string;
  kind: WaypointKind;
  x: number;
  z: number;
  yaw: number;
  seatIndex?: number;
  neighbors: string[];
}

export interface ManorWaypointGraph {
  playerCount: number;
  seatRadius: number;
  tableRadius: number;
  daisRadius: number;
  pillarRingRadius: number;
  outerWallRadius: number;
  nodes: Record<string, ManorWaypointNode>;
  seatNodeIds: string[];
  standNodeIds: string[];
  ringNodeIds: string[];
  alcoveNodeIds: string[];
}

export interface MovementActorState {
  id: string;
  nodeId: string;
  targetNodeId: string | null;
  x: number;
  z: number;
  yaw: number;
  pose: MovementPose;
  speed: number;
  updatedAt: number;
}

export interface MovementSnapshotMessage {
  type: 'movement:snapshot';
  roomId: string;
  ts: number;
  actors: Record<string, MovementActorState>;
}

export interface MovementDeltaMessage {
  type: 'movement:delta';
  roomId: string;
  ts: number;
  updates: MovementActorState[];
}

export type MovementServerMessage = MovementSnapshotMessage | MovementDeltaMessage;

export const MOVEMENT_ALLOWED_PHASES: ReadonlySet<GamePhase> = new Set<GamePhase>([
  'LOBBY',
  'DISCUSSION',
]);

export function isMovementAllowedInPhase(phase: GamePhase): boolean {
  return MOVEMENT_ALLOWED_PHASES.has(phase);
}

// Authoritative chamber constants matching src/3d/proceduralManor.ts & src/3d/councilCharacters.ts
export const MANOR_DAIS_RADIUS = 5.65;
export const MANOR_PILLAR_RING_RADIUS = 8.3;
export const MANOR_OUTER_WALL_RADIUS = 10.6;
export const MANOR_PROMENADE_RING_RADIUS = 5.05;
export const MANOR_PROMENADE_RING_COUNT = 16;
export const MANOR_ALCOVE_RADIUS = 6.25;
export const MANOR_MIN_ACTOR_SEPARATION = 0.85;
export const MANOR_PILLAR_CLEARANCE_RADIUS = 0.92;
export const MANOR_SEAT_CLEARANCE_RADIUS = 0.56;

const ALCOVE_ANGLES: readonly number[] = [
  Math.PI * 0.625,
  Math.PI * 0.875,
  Math.PI * 1.125,
  Math.PI * 1.375,
];

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function roundCoord(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function computeManorSeatRadius(playerCount: number): number {
  return clamp(3.25 + Math.max(0, playerCount - 6) * 0.048, 3.25, 3.92);
}

export function computeSeatYaw(x: number, z: number): number {
  return Math.atan2(-x, -z);
}

export function computeDirectionYaw(dx: number, dz: number): number {
  return Math.atan2(dx, dz);
}

export function normalizeAngleDelta(delta: number): number {
  let d = delta;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function computeSeatSlotTransform(
  seatIndex: number,
  playerCount: number
): { x: number; z: number; yaw: number; seatRadius: number } {
  const safeCount = Math.max(1, Math.min(20, playerCount));
  const seatRadius = computeManorSeatRadius(safeCount);
  const slotTotal = Math.max(safeCount, 6);
  const baseAngleOffset = Math.PI / slotTotal;
  const theta = (seatIndex / safeCount) * Math.PI * 2 + baseAngleOffset;
  const x = Math.sin(theta) * seatRadius;
  const z = Math.cos(theta) * seatRadius;
  return {
    x: roundCoord(x),
    z: roundCoord(z),
    yaw: roundCoord(computeSeatYaw(x, z)),
    seatRadius,
  };
}

function connectBidirectional(
  nodes: Record<string, ManorWaypointNode>,
  aId: string,
  bId: string
): void {
  const a = nodes[aId];
  const b = nodes[bId];
  if (!a || !b || aId === bId) return;
  if (!a.neighbors.includes(bId)) a.neighbors.push(bId);
  if (!b.neighbors.includes(aId)) b.neighbors.push(aId);
}

function findNearestNodeId(
  nodes: Record<string, ManorWaypointNode>,
  candidateIds: readonly string[],
  x: number,
  z: number
): string | null {
  let bestId: string | null = null;
  let bestDistSq = Infinity;
  for (const id of candidateIds) {
    const n = nodes[id];
    if (!n) continue;
    const dx = n.x - x;
    const dz = n.z - z;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestId = id;
    }
  }
  return bestId;
}

export function buildManorWaypointGraph(playerCount: number): ManorWaypointGraph {
  const count = Math.max(1, Math.min(20, playerCount));
  const seatRadius = computeManorSeatRadius(count);
  const tableRadius = clamp(seatRadius - 0.72, 2.25, 3.15);
  const standRadius = Math.min(MANOR_PROMENADE_RING_RADIUS - 0.35, seatRadius + 0.82);

  const nodes: Record<string, ManorWaypointNode> = {};
  const seatNodeIds: string[] = [];
  const standNodeIds: string[] = [];
  const ringNodeIds: string[] = [];
  const alcoveNodeIds: string[] = [];

  // 16 promenade ring nodes inside dais edge, clear of chairs and pillars
  for (let j = 0; j < MANOR_PROMENADE_RING_COUNT; j++) {
    const theta = (j / MANOR_PROMENADE_RING_COUNT) * Math.PI * 2;
    const x = roundCoord(Math.sin(theta) * MANOR_PROMENADE_RING_RADIUS);
    const z = roundCoord(Math.cos(theta) * MANOR_PROMENADE_RING_RADIUS);
    const id = `ring_${j}`;
    nodes[id] = {
      id,
      kind: 'ring',
      x,
      z,
      yaw: roundCoord(computeSeatYaw(x, z)),
      neighbors: [],
    };
    ringNodeIds.push(id);
  }
  for (let j = 0; j < ringNodeIds.length; j++) {
    connectBidirectional(nodes, ringNodeIds[j], ringNodeIds[(j + 1) % ringNodeIds.length]);
  }

  // 4 rear/flank alcove huddle nodes clear of pillars and south camera lane (i = 0)
  ALCOVE_ANGLES.forEach((theta, k) => {
    const x = roundCoord(Math.sin(theta) * MANOR_ALCOVE_RADIUS);
    const z = roundCoord(Math.cos(theta) * MANOR_ALCOVE_RADIUS);
    const id = `alcove_${k}`;
    nodes[id] = {
      id,
      kind: 'alcove',
      x,
      z,
      yaw: roundCoord(computeSeatYaw(x, z)),
      neighbors: [],
    };
    alcoveNodeIds.push(id);
    const nearestRing = findNearestNodeId(nodes, ringNodeIds, x, z);
    if (nearestRing) connectBidirectional(nodes, id, nearestRing);
  });

  // Per-slot seat + behind-chair standing waypoints matching computeCouncilSeatTransforms order
  const slotTotal = Math.max(count, 6);
  const baseAngleOffset = Math.PI / slotTotal;
  for (let i = 0; i < count; i++) {
    const theta = (i / count) * Math.PI * 2 + baseAngleOffset;
    const sx = roundCoord(Math.sin(theta) * seatRadius);
    const sz = roundCoord(Math.cos(theta) * seatRadius);
    const seatId = `seat_${i}`;
    nodes[seatId] = {
      id: seatId,
      kind: 'seat',
      x: sx,
      z: sz,
      yaw: roundCoord(computeSeatYaw(sx, sz)),
      seatIndex: i,
      neighbors: [],
    };
    seatNodeIds.push(seatId);

    const tx = roundCoord(Math.sin(theta) * standRadius);
    const tz = roundCoord(Math.cos(theta) * standRadius);
    const standId = `stand_${i}`;
    nodes[standId] = {
      id: standId,
      kind: 'stand',
      x: tx,
      z: tz,
      yaw: roundCoord(computeSeatYaw(tx, tz)),
      seatIndex: i,
      neighbors: [],
    };
    standNodeIds.push(standId);

    connectBidirectional(nodes, seatId, standId);
    const nearestRing = findNearestNodeId(nodes, ringNodeIds, tx, tz);
    if (nearestRing) connectBidirectional(nodes, standId, nearestRing);
  }

  return {
    playerCount: count,
    seatRadius,
    tableRadius,
    daisRadius: MANOR_DAIS_RADIUS,
    pillarRingRadius: MANOR_PILLAR_RING_RADIUS,
    outerWallRadius: MANOR_OUTER_WALL_RADIUS,
    nodes,
    seatNodeIds,
    standNodeIds,
    ringNodeIds,
    alcoveNodeIds,
  };
}

export function isValidWaypointId(graph: ManorWaypointGraph, nodeId: string): boolean {
  return typeof nodeId === 'string' && Object.prototype.hasOwnProperty.call(graph.nodes, nodeId);
}

/**
 * Validates that a planar position stays strictly inside walkable chamber space
 * and never penetrates the central council table, stone pillars, or outer walls.
 */
export function isValidManorPosition(
  graph: ManorWaypointGraph,
  x: number,
  z: number,
  options?: { allowSeatSlotIndex?: number }
): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;

  const r = Math.hypot(x, z);
  if (r > graph.outerWallRadius - 1.1) return false;
  if (r < graph.tableRadius + 0.12) return false;

  // Check pillar plinth clearance (8 pillars around r = 8.3)
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2;
    const px = Math.sin(angle) * graph.pillarRingRadius;
    const pz = Math.cos(angle) * graph.pillarRingRadius;
    if (Math.hypot(x - px, z - pz) < MANOR_PILLAR_CLEARANCE_RADIUS) {
      return false;
    }
  }

  // Allow radial seat/stand transitions only for the actor's own seat; reject walking inside other chairs
  for (const seatId of graph.seatNodeIds) {
    const seatNode = graph.nodes[seatId];
    if (!seatNode) continue;
    if (options?.allowSeatSlotIndex !== undefined && seatNode.seatIndex === options.allowSeatSlotIndex) {
      continue;
    }
    if (Math.hypot(x - seatNode.x, z - seatNode.z) < MANOR_SEAT_CLEARANCE_RADIUS) {
      return false;
    }
  }

  return true;
}

/**
 * Deterministic BFS shortest path between two valid waypoints.
 * Returns the full node sequence INCLUDING start and destination, or [] if unreachable/invalid.
 */
export function findShortestWaypointPath(
  graph: ManorWaypointGraph,
  fromNodeId: string,
  toNodeId: string
): string[] {
  if (!isValidWaypointId(graph, fromNodeId) || !isValidWaypointId(graph, toNodeId)) {
    return [];
  }
  if (fromNodeId === toNodeId) return [fromNodeId];

  const queue: string[] = [fromNodeId];
  const visited = new Set<string>([fromNodeId]);
  const parent = new Map<string, string>();

  while (queue.length > 0) {
    const cur = queue.shift()!;
    const node = graph.nodes[cur];
    if (!node) continue;

    // Sort neighbors deterministically so tie-breaks never fluctuate
    const neighbors = node.neighbors.slice().sort();
    for (const next of neighbors) {
      if (visited.has(next)) continue;
      visited.add(next);
      parent.set(next, cur);
      if (next === toNodeId) {
        const path: string[] = [toNodeId];
        let step: string | undefined = cur;
        while (step !== undefined) {
          path.push(step);
          step = parent.get(step);
        }
        path.reverse();
        return path;
      }
      queue.push(next);
    }
  }

  return [];
}
