import type { GamePhase } from './types.ts';

/**
 * Pure, dependency-free 3D manor navigation graph, multi-zone policy,
 * Grand Foyer collision geometry, and ephemeral movement protocol.
 * - Zero Three.js or Node.js imports (safe for both server validation and lazy 3D client).
 * - Never imported at runtime by 2D pages or entry bundles (type-only imports allowed).
 * - Carries zero private roles, factions, targets, actions, or bot reasoning.
 */

export type MovementPose = 'seated' | 'standing' | 'walking' | 'sleeping';

export type WaypointKind =
  | 'seat'
  | 'stand'
  | 'ring'
  | 'alcove'
  | 'foyer_center'
  | 'foyer_lounge'
  | 'foyer_stair'
  | 'foyer_entry'
  | 'foyer_passage'
  | 'bedroom_floor'
  | 'bedroom_bed'
  | 'ghost_center'
  | 'ghost_cloister'
  | 'ghost_alcove';

/**
 * Authoritative zone membership for every 3D actor.
 * Active in Stage 7E-1: `'foyer'`, `'council'`, `'bedroom:<roomId>:<matchId>:<playerId>'`, and `'ghost_realm'`.
 */
export type ManorZone = 'foyer' | 'council' | `bedroom:${string}` | 'ghost_realm';

export type ActiveStage7BZone = 'foyer' | 'council';
export type ActiveSceneZone = 'foyer' | 'council' | 'bedroom' | 'ghost_realm';

/**
 * Server-authoritative final submission cutoff for 3D Night Actions (ms before dawn deadline).
 * New submissions and Skip requests are strictly rejected when `now >= phaseDeadlineAt - NIGHT_ACTION_CUTOFF_MS`.
 */
export const NIGHT_ACTION_CUTOFF_MS = 10_000;

/**
 * Stage 7D ("The Manor's Judgment") authoritative 3D presentation timings.
 * 2D rooms preserve existing `executionDurationSec` unchanged.
 */
export const VOTING_RESULTS_REVEAL_MS = 5_000;
export const EXILE_CINEMATIC_MS = 10_000;
export const EXILE_DOOR_EXIT_Z = 10.4;

/**
 * Stage 8B: Decoupled movement simulation and network broadcast cadences.
 * - Server steps continuous 3D actor physics at 20Hz (`50ms`).
 * - Server throttles non-empty `movement:delta` broadcasts to ~12.5Hz (`80ms`).
 */
export const MOVEMENT_SIM_INTERVAL_MS = 50;
export const MOVEMENT_BROADCAST_INTERVAL_MS = 80;

export interface FoyerRectObstacle {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Decorative height hint (also reused for procedural mesh consistency). */
  height: number;
}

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
  zone: ManorZone;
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
  zone: ManorZone;
  isBot?: boolean;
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
  zone: ManorZone;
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

/**
 * Strictly bounded client-to-server movement INTENT frame.
 * Clients NEVER send authoritative positions, zones, speeds, or player IDs.
 */
export interface MovementInputMessage {
  type: 'movement:input';
  seq: number;
  dx: number;
  dz: number;
}

/**
 * Free-roam phases:
 * - LOBBY & MORNING_ANNOUNCEMENT: Grand Foyer exploration for living humans and bots.
 * - NIGHT_INTRO: Private bedroom exploration for each living participant in their own bedroom only.
 * NIGHT_ACTIONS places living actors automatically into bed (`pose: 'sleeping'`, movement disabled).
 * DISCUSSION seats all living participants in the Council Chamber.
 */
export const MOVEMENT_ALLOWED_PHASES: ReadonlySet<GamePhase> = new Set<GamePhase>([
  'LOBBY',
  'MORNING_ANNOUNCEMENT',
  'NIGHT_INTRO',
]);

export function isMovementAllowedInPhase(phase: GamePhase): boolean {
  return MOVEMENT_ALLOWED_PHASES.has(phase);
}

/**
 * Maps every game phase to its public manor zone (`'foyer'` or `'council'`).
 * During `NIGHT_INTRO` and `NIGHT_ACTIONS`, living players enter their private bedroom
 * while Display Mode and eliminated spectators remain in `'council'`.
 */
export function getZoneForPhase(phase: GamePhase): ActiveStage7BZone {
  return phase === 'LOBBY' || phase === 'MORNING_ANNOUNCEMENT' ? 'foyer' : 'council';
}

/**
 * Maps every game phase to the viewer's rendered 3D scene zone.
 * - Eliminated participants (except the actively-exiling Stage 7D victim during EXECUTION, LOBBY, and GAME_OVER)
 *   enter `'ghost_realm'`.
 * - Display Mode and unauthenticated viewers NEVER enter `'ghost_realm'` or `'bedroom'`.
 */
export function getSceneZoneForPhase(
  phase: GamePhase,
  options?: { isAlive?: boolean; isDisplayMode?: boolean; isActiveExileParticipant?: boolean }
): ActiveSceneZone {
  if (
    options &&
    options.isAlive === false &&
    !options.isDisplayMode &&
    !options.isActiveExileParticipant &&
    phase !== 'LOBBY' &&
    phase !== 'GAME_OVER'
  ) {
    return 'ghost_realm';
  }
  if (phase === 'LOBBY' || phase === 'MORNING_ANNOUNCEMENT') {
    return 'foyer';
  }
  if (
    phase === 'NIGHT_INTRO' ||
    phase === 'NIGHT_ACTIONS' ||
    phase === 'NIGHT_RESOLUTION'
  ) {
    if (options && (options.isDisplayMode || options.isAlive === false)) {
      return 'council';
    }
    return 'bedroom';
  }
  return 'council';
}

export function isRestrictedZone(zone: ManorZone): boolean {
  return zone === 'ghost_realm' || zone.startsWith('bedroom:');
}

export function isBedroomZone(zone: ManorZone | string): zone is `bedroom:${string}` {
  return typeof zone === 'string' && zone.startsWith('bedroom:');
}

export function isActiveStage7BZone(zone: string): zone is ActiveStage7BZone {
  return zone === 'foyer' || zone === 'council';
}

/**
 * Builds a deterministic, room-and-match-scoped private bedroom zone identifier.
 * Format: `bedroom:<roomId>:<matchId>:<playerId>`
 */
export function buildBedroomZoneId(
  roomId: string,
  matchId: string,
  playerId: string
): `bedroom:${string}` {
  const safeRoom = roomId.replace(/:/g, '_');
  const safeMatch = matchId.replace(/:/g, '_');
  const safePlayer = playerId.replace(/:/g, '_');
  return `bedroom:${safeRoom}:${safeMatch}:${safePlayer}`;
}

export interface ParsedBedroomZone {
  roomId: string | null;
  matchId: string | null;
  ownerId: string;
}

/**
 * Parses both room+match-scoped (`bedroom:<roomId>:<matchId>:<playerId>`)
 * and legacy (`bedroom:<playerId>`) private bedroom identifiers.
 * Rejects empty segments or malformed multi-colon spoofing attempts.
 */
export function parseBedroomZone(zone: string): ParsedBedroomZone | null {
  if (!zone.startsWith('bedroom:')) return null;
  const rest = zone.slice('bedroom:'.length);
  if (!rest) return null;
  const parts = rest.split(':');
  if (parts.length === 1) {
    return parts[0] ? { roomId: null, matchId: null, ownerId: parts[0] } : null;
  }
  if (parts.length === 3 && parts[0] && parts[1] && parts[2]) {
    return { roomId: parts[0], matchId: parts[1], ownerId: parts[2] };
  }
  return null;
}

/**
 * Server-side authorization gate determining whether a given viewer socket may
 * receive movement coordinates for an actor currently residing in `actorZone`.
 *
 * Strict bidirectional isolation:
 * - Unauthenticated viewers (`!isDisplayMode && !viewerPlayerId`): observe NOTHING.
 * - Living player (`isViewerAlive === true`): may observe `'foyer'`, `'council'`, and their own
 *   `'bedroom:<roomId>:<matchId>:<self>'`; NEVER observes `'ghost_realm'` or other bedrooms.
 * - Display Mode (`isDisplayMode === true`): may observe `'foyer'` and `'council'`; NEVER observes
 *   `'ghost_realm'` or any `'bedroom:...'`.
 * - Ghost player (`!isDisplayMode && viewerPlayerId && !isViewerAlive`):
 *   - Outside `LOBBY` / `GAME_OVER` and when NOT actively walking Stage 7D's Exile (`!isViewerCurrentlyExiling`):
 *     observes `'ghost_realm'` ONLY and NEVER observes `'foyer'`, `'council'`, or `'bedroom:...'`.
 *   - During their own active Stage 7D Exile walk (`isViewerCurrentlyExiling === true`), sees `'foyer'`/`'council'`
 *     until Dawn / post-Execution transfer into `'ghost_realm'`.
 */
export function canViewerObserveActor(
  viewerPlayerId: string | null,
  isViewerAlive: boolean,
  isDisplayMode: boolean,
  actorZone: ManorZone,
  scope?: {
    roomId?: string;
    matchId?: string;
    isViewerCurrentlyExiling?: boolean;
    phase?: GamePhase;
  }
): boolean {
  if (!isDisplayMode && !viewerPlayerId) {
    return false;
  }
  if (actorZone === 'foyer' || actorZone === 'council') {
    if (isDisplayMode) return true;
    if (scope?.phase === 'LOBBY' || scope?.phase === 'GAME_OVER' || scope?.isViewerCurrentlyExiling) {
      return true;
    }
    return isViewerAlive;
  }
  if (actorZone === 'ghost_realm') {
    if (isDisplayMode || !viewerPlayerId) return false;
    if (scope?.phase === 'GAME_OVER') return false;
    if (scope?.isViewerCurrentlyExiling) return false;
    return !isViewerAlive;
  }
  if (actorZone.startsWith('bedroom:')) {
    if (isDisplayMode || !viewerPlayerId || !isViewerAlive) return false;
    const parsed = parseBedroomZone(actorZone);
    if (!parsed) return false;
    if (scope?.roomId && parsed.roomId && parsed.roomId !== scope.roomId.replace(/:/g, '_')) {
      return false;
    }
    if (scope?.matchId && parsed.matchId && parsed.matchId !== scope.matchId.replace(/:/g, '_')) {
      return false;
    }
    const safeViewer = viewerPlayerId.replace(/:/g, '_');
    return parsed.ownerId === viewerPlayerId || parsed.ownerId === safeViewer;
  }
  return false;
}

// --- Shared Council Chamber Constants (matching src/3d/proceduralManor.ts & councilCharacters.ts) ---
export const MANOR_DAIS_RADIUS = 5.65;
export const MANOR_PILLAR_RING_RADIUS = 8.3;
export const MANOR_OUTER_WALL_RADIUS = 10.6;
export const MANOR_PROMENADE_RING_RADIUS = 5.05;
export const MANOR_PROMENADE_RING_COUNT = 16;
export const MANOR_ALCOVE_RADIUS = 6.25;
export const MANOR_MIN_ACTOR_SEPARATION = 0.85;
export const MANOR_PILLAR_CLEARANCE_RADIUS = 0.92;
export const MANOR_SEAT_CLEARANCE_RADIUS = 0.56;

// --- Shared Grand Foyer Constants (1:1 single source of truth with src/3d/proceduralFoyer.ts) ---
export const FOYER_HALF_WIDTH = 11.2;
export const FOYER_HALF_DEPTH = 8.8;
export const FOYER_ACTOR_RADIUS = 0.42;

export const FOYER_WALKABLE_BOUNDS = {
  minX: -FOYER_HALF_WIDTH + 0.95,
  maxX: FOYER_HALF_WIDTH - 0.95,
  minZ: -FOYER_HALF_DEPTH + 0.95,
  maxZ: FOYER_HALF_DEPTH - 0.95,
} as const;

/**
 * Authoritative solid obstacle footprints inside the Grand Foyer.
 * `proceduralFoyer.ts` places matching geometry at these exact bounds.
 */
export const FOYER_OBSTACLES: readonly FoyerRectObstacle[] = [
  // Grand central hearth & mantelpiece along the west wall
  { id: 'fireplace', minX: -11.2, maxX: -9.05, minZ: -2.55, maxZ: 2.55, height: 4.1 },
  // Flanking grand staircases on east and west corners rising toward upper gallery
  { id: 'stair_west_north', minX: -10.8, maxX: -6.2, minZ: -8.6, maxZ: -5.4, height: 3.4 },
  { id: 'stair_east_north', minX: 6.2, maxX: 10.8, minZ: -8.6, maxZ: -5.4, height: 3.4 },
  // East reading lounge cabinet / credenza opposite the fireplace
  { id: 'east_credenza', minX: 9.7, maxX: 11.1, minZ: -2.2, maxZ: 2.2, height: 1.5 },
  // South entrance vestibule pilasters flanking massive double front doors
  { id: 'entry_pillar_l', minX: -3.2, maxX: -2.2, minZ: 7.45, maxZ: 8.6, height: 6.5 },
  { id: 'entry_pillar_r', minX: 2.2, maxX: 3.2, minZ: 7.45, maxZ: 8.6, height: 6.5 },
  // Cozy lounge seating flanking the fireplace hearth (with wide center walkway!)
  { id: 'sofa_north', minX: -7.1, maxX: -4.2, minZ: -3.3, maxZ: -2.15, height: 0.95 },
  { id: 'sofa_south', minX: -7.1, maxX: -4.2, minZ: 2.15, maxZ: 3.3, height: 0.95 },
  { id: 'coffee_table_west', minX: -6.55, maxX: -4.75, minZ: -0.75, maxZ: 0.75, height: 0.55 },
  // East side sitting cluster
  { id: 'sofa_east', minX: 5.5, maxX: 6.75, minZ: -1.75, maxZ: 1.75, height: 0.95 },
  { id: 'coffee_table_east', minX: 3.9, maxX: 5.05, minZ: -0.95, maxZ: 0.95, height: 0.55 },
  // Structural gothic columns flanking the central passage
  { id: 'col_nw', minX: -3.15, maxX: -2.15, minZ: -5.3, maxZ: -4.3, height: 6.8 },
  { id: 'col_ne', minX: 2.15, maxX: 3.15, minZ: -5.3, maxZ: -4.3, height: 6.8 },
  { id: 'col_sw', minX: -3.15, maxX: -2.15, minZ: 3.7, maxZ: 4.7, height: 6.8 },
  { id: 'col_se', minX: 2.15, maxX: 3.15, minZ: 3.7, maxZ: 4.7, height: 6.8 },
];

export const FOYER_WAYPOINTS: ReadonlyArray<{
  id: string;
  kind: WaypointKind;
  x: number;
  z: number;
  yaw: number;
  neighbors: string[];
}> = [
  { id: 'foyer_center', kind: 'foyer_center', x: 0, z: 0, yaw: Math.PI, neighbors: ['foyer_passage', 'foyer_entry', 'foyer_lounge_w', 'foyer_lounge_e', 'foyer_nw', 'foyer_ne'] },
  { id: 'foyer_passage', kind: 'foyer_passage', x: 0, z: -5.6, yaw: Math.PI, neighbors: ['foyer_center', 'foyer_nw', 'foyer_ne'] },
  { id: 'foyer_entry', kind: 'foyer_entry', x: 0, z: 5.8, yaw: Math.PI, neighbors: ['foyer_center', 'foyer_sw', 'foyer_se'] },
  { id: 'foyer_nw', kind: 'foyer_stair', x: -4.6, z: -4.3, yaw: Math.PI * 0.75, neighbors: ['foyer_center', 'foyer_passage', 'foyer_hearth_n'] },
  { id: 'foyer_ne', kind: 'foyer_stair', x: 4.6, z: -4.3, yaw: -Math.PI * 0.75, neighbors: ['foyer_center', 'foyer_passage', 'foyer_east_n'] },
  { id: 'foyer_lounge_w', kind: 'foyer_lounge', x: -2.6, z: 0, yaw: -Math.PI / 2, neighbors: ['foyer_center', 'foyer_hearth_n', 'foyer_hearth_s', 'foyer_sw'] },
  { id: 'foyer_hearth_n', kind: 'foyer_lounge', x: -8.0, z: -1.35, yaw: -Math.PI / 2, neighbors: ['foyer_nw', 'foyer_lounge_w', 'foyer_hearth_s'] },
  { id: 'foyer_hearth_s', kind: 'foyer_lounge', x: -8.0, z: 1.35, yaw: -Math.PI / 2, neighbors: ['foyer_sw', 'foyer_lounge_w', 'foyer_hearth_n'] },
  { id: 'foyer_sw', kind: 'foyer_entry', x: -5.4, z: 5.5, yaw: 0.4, neighbors: ['foyer_entry', 'foyer_lounge_w', 'foyer_hearth_s'] },
  { id: 'foyer_lounge_e', kind: 'foyer_lounge', x: 2.5, z: 0, yaw: Math.PI / 2, neighbors: ['foyer_center', 'foyer_east_n', 'foyer_east_s', 'foyer_se'] },
  { id: 'foyer_east_n', kind: 'foyer_lounge', x: 7.9, z: -2.8, yaw: -Math.PI / 2, neighbors: ['foyer_ne', 'foyer_lounge_e', 'foyer_east_s'] },
  { id: 'foyer_east_s', kind: 'foyer_lounge', x: 7.9, z: 2.8, yaw: -Math.PI / 2, neighbors: ['foyer_se', 'foyer_lounge_e', 'foyer_east_n'] },
  { id: 'foyer_se', kind: 'foyer_entry', x: 5.4, z: 5.5, yaw: -0.4, neighbors: ['foyer_entry', 'foyer_lounge_e', 'foyer_east_s'] },
];

// Deterministic collision-free spawn slots inside the Grand Foyer (supports up to 20 participants)
const FOYER_SPAWN_RING: ReadonlyArray<{ x: number; z: number; yaw: number }> = [
  { x: 0.0, z: 2.6, yaw: Math.PI },
  { x: -1.4, z: 2.2, yaw: Math.PI * 0.9 },
  { x: 1.4, z: 2.2, yaw: -Math.PI * 0.9 },
  { x: -2.4, z: 0.9, yaw: Math.PI * 0.7 },
  { x: 2.4, z: 0.9, yaw: -Math.PI * 0.7 },
  { x: 0.0, z: 0.5, yaw: Math.PI },
  { x: -1.5, z: -1.2, yaw: Math.PI * 0.85 },
  { x: 1.5, z: -1.2, yaw: -Math.PI * 0.85 },
  { x: 0.0, z: -2.8, yaw: 0 },
  { x: -3.2, z: -1.5, yaw: Math.PI * 0.55 },
  { x: 3.0, z: -2.4, yaw: -Math.PI * 0.65 },
  { x: -1.2, z: 4.3, yaw: Math.PI },
  { x: 1.2, z: 4.3, yaw: Math.PI },
  { x: -4.4, z: 4.8, yaw: 0.6 },
  { x: 4.4, z: 4.8, yaw: -0.6 },
  { x: -4.4, z: -4.1, yaw: Math.PI * 0.6 },
  { x: 4.4, z: -4.1, yaw: -Math.PI * 0.6 },
  { x: -7.8, z: -0.1, yaw: -Math.PI / 2 },
  { x: 7.8, z: -2.4, yaw: -Math.PI / 2 },
  { x: 7.8, z: 2.4, yaw: -Math.PI / 2 },
];

export const HUMAN_MAX_SPEED_MPS = 2.75;
export const HUMAN_ACCEL_MPS2 = 12.0;
export const HUMAN_DECEL_MPS2 = 14.0;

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

export function computeFoyerSpawnPosition(
  slotIndex: number,
  _playerCount: number
): { x: number; z: number; yaw: number } {
  const idx = ((slotIndex % FOYER_SPAWN_RING.length) + FOYER_SPAWN_RING.length) % FOYER_SPAWN_RING.length;
  const slot = FOYER_SPAWN_RING[idx];
  return {
    x: roundCoord(slot.x),
    z: roundCoord(slot.z),
    yaw: roundCoord(slot.yaw),
  };
}

/**
 * Validates that a planar coordinate is strictly inside walkable Grand Foyer bounds
 * and clears every fireplace, staircase, sofa, coffee table, and column footprint.
 */
export function isValidFoyerPosition(
  x: number,
  z: number,
  radius = FOYER_ACTOR_RADIUS
): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
  if (
    x < FOYER_WALKABLE_BOUNDS.minX ||
    x > FOYER_WALKABLE_BOUNDS.maxX ||
    z < FOYER_WALKABLE_BOUNDS.minZ ||
    z > FOYER_WALKABLE_BOUNDS.maxZ
  ) {
    return false;
  }

  for (const obs of FOYER_OBSTACLES) {
    if (
      x > obs.minX - radius &&
      x < obs.maxX + radius &&
      z > obs.minZ - radius &&
      z < obs.maxZ + radius
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Moves a human or bot smoothly inside the Grand Foyer with wall/furniture sliding.
 * If the diagonal step collides, tries axis-aligned slides so movement feels crisp.
 */
export function clampAndSlideFoyerStep(
  curX: number,
  curZ: number,
  targetX: number,
  targetZ: number,
  radius = FOYER_ACTOR_RADIUS
): { x: number; z: number } {
  const cx = clamp(targetX, FOYER_WALKABLE_BOUNDS.minX, FOYER_WALKABLE_BOUNDS.maxX);
  const cz = clamp(targetZ, FOYER_WALKABLE_BOUNDS.minZ, FOYER_WALKABLE_BOUNDS.maxZ);

  if (isValidFoyerPosition(cx, cz, radius)) {
    return { x: cx, z: cz };
  }
  if (isValidFoyerPosition(cx, curZ, radius)) {
    return { x: cx, z: curZ };
  }
  if (isValidFoyerPosition(curX, cz, radius)) {
    return { x: curX, z: cz };
  }
  return { x: curX, z: curZ };
}

/**
 * Responsive fixed cinematic camera framing for the Council Chamber.
 * Guarantees all 6–20 participants and shoulders remain comfortably framed
 * across desktop (16:9), tablet (4:3), and mobile landscape (667x375 / 844x390),
 * with ZERO sway or player-relative drift.
 */
export interface CouncilCameraFraming {
  fov: number;
  x: number;
  y: number;
  z: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  horizontalSpan: number;
}

export function computeCouncilCameraFraming(
  playerCount: number,
  aspect: number
): CouncilCameraFraming {
  const safeCount = Math.max(1, Math.min(20, playerCount));
  const safeAspect = Number.isFinite(aspect) && aspect > 0.2 ? aspect : 16 / 9;
  const seatRadius = computeManorSeatRadius(safeCount);
  const isPortrait = safeAspect < 1;
  const fov = isPortrait ? 52 : safeAspect < 1.45 ? 46 : 42;
  const fovRad = (fov * Math.PI) / 180;
  const hFovRad = 2 * Math.atan(Math.tan(fovRad / 2) * safeAspect);

  // Horizontal radius encompassing furthest seated avatar shoulders + breathing room
  const paddedRadius = seatRadius + 0.92;
  // Minimum distance required so left/right seats stay inside horizontal frustum
  const minHorizontalDist = paddedRadius / Math.max(0.25, Math.tan(hFovRad / 2)) + seatRadius * 0.35;
  // Minimum distance so front/back seats fit inside vertical frustum
  const minVerticalDist = (paddedRadius * 0.95) / Math.max(0.25, Math.tan(fovRad / 2));

  const distance = clamp(Math.max(minHorizontalDist, minVerticalDist * 0.7, 8.1), 8.1, 13.8);
  const elevationFactor = isPortrait ? 0.56 : safeAspect > 1.85 ? 0.49 : 0.52;
  const y = clamp(distance * elevationFactor + (safeCount >= 16 ? 0.35 : 0), 4.65, 7.6);
  const z = clamp(Math.sqrt(Math.max(16, distance * distance - y * y * 0.22)), 7.8, 12.6);

  return {
    fov,
    x: 0,
    y: roundCoord(y),
    z: roundCoord(z),
    targetX: 0,
    targetY: 1.0,
    targetZ: -0.25,
    horizontalSpan: roundCoord(paddedRadius * 2),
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

export function findNearestWaypointId(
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

export function buildFoyerWaypointGraph(playerCount: number): ManorWaypointGraph {
  const count = Math.max(1, Math.min(20, playerCount));
  const nodes: Record<string, ManorWaypointNode> = {};
  const ringNodeIds: string[] = [];
  const alcoveNodeIds: string[] = [];

  for (const wp of FOYER_WAYPOINTS) {
    nodes[wp.id] = {
      id: wp.id,
      kind: wp.kind,
      x: wp.x,
      z: wp.z,
      yaw: wp.yaw,
      neighbors: [...wp.neighbors],
    };
    if (wp.kind === 'foyer_lounge' || wp.kind === 'foyer_center') {
      ringNodeIds.push(wp.id);
    } else {
      alcoveNodeIds.push(wp.id);
    }
  }

  // Ensure symmetric bidirectional edges
  for (const wp of FOYER_WAYPOINTS) {
    for (const nextId of wp.neighbors) {
      connectBidirectional(nodes, wp.id, nextId);
    }
  }

  return {
    zone: 'foyer',
    playerCount: count,
    seatRadius: computeManorSeatRadius(count),
    tableRadius: 0,
    daisRadius: 0,
    pillarRingRadius: 0,
    outerWallRadius: Math.hypot(FOYER_HALF_WIDTH, FOYER_HALF_DEPTH),
    nodes,
    seatNodeIds: [],
    standNodeIds: [],
    ringNodeIds,
    alcoveNodeIds,
  };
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
    const nearestRing = findNearestWaypointId(nodes, ringNodeIds, x, z);
    if (nearestRing) connectBidirectional(nodes, id, nearestRing);
  });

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
    const nearestRing = findNearestWaypointId(nodes, ringNodeIds, tx, tz);
    if (nearestRing) connectBidirectional(nodes, standId, nearestRing);
  }

  return {
    zone: 'council',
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
  if (graph.zone === 'foyer') {
    return isValidFoyerPosition(x, z);
  }
  if (graph.zone === 'ghost_realm') {
    return isValidGhostRealmPosition(x, z);
  }
  if (isBedroomZone(graph.zone)) {
    return isValidBedroomPosition(x, z);
  }

  const r = Math.hypot(x, z);
  if (r > graph.outerWallRadius - 1.1) return false;
  if (r < graph.tableRadius + 0.12) return false;

  for (let i = 0; i < 8; i++) {
    // North passage aisle (i === 4 at angle PI) stays clear between Council Chamber & Grand Foyer
    if (i === 4) continue;
    const angle = (i / 8) * Math.PI * 2;
    const px = Math.sin(angle) * graph.pillarRingRadius;
    const pz = Math.cos(angle) * graph.pillarRingRadius;
    if (Math.hypot(x - px, z - pz) < MANOR_PILLAR_CLEARANCE_RADIUS) {
      return false;
    }
  }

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

// --- Shared Private Bedroom Constants (1:1 single source of truth with src/3d/proceduralBedroom.ts) ---
export const BEDROOM_HALF_WIDTH = 5.2;
export const BEDROOM_HALF_DEPTH = 4.6;
export const BEDROOM_ACTOR_RADIUS = 0.36;
export const BED_MATTRESS_TOP_Y = 0.62;

export const BEDROOM_WALKABLE_BOUNDS = {
  minX: -BEDROOM_HALF_WIDTH + 0.45,
  maxX: BEDROOM_HALF_WIDTH - 0.45,
  minZ: -BEDROOM_HALF_DEPTH + 0.45,
  maxZ: BEDROOM_HALF_DEPTH - 0.45,
} as const;

export const BEDROOM_OBSTACLES: ReadonlyArray<FoyerRectObstacle> = [
  // Four-poster gothic bed against north wall
  { id: 'bed', minX: -1.35, maxX: 1.35, minZ: -4.25, maxZ: -1.65, height: 2.35 },
  // Matching bedside nightstands
  { id: 'nightstand_west', minX: -2.35, maxX: -1.55, minZ: -4.1, maxZ: -3.25, height: 0.72 },
  { id: 'nightstand_east', minX: 1.55, maxX: 2.35, minZ: -4.1, maxZ: -3.25, height: 0.72 },
  // Carved oak wardrobe on west wall
  { id: 'wardrobe', minX: -5.1, maxX: -4.05, minZ: -1.25, maxZ: 1.35, height: 2.45 },
  // Writing desk & chair on east wall
  { id: 'desk', minX: 3.65, maxX: 5.05, minZ: -1.1, maxZ: 1.2, height: 0.85 },
  // Hope chest in south-west corner
  { id: 'chest', minX: -4.25, maxX: -2.35, minZ: 3.15, maxZ: 4.15, height: 0.72 },
  // Small private stone hearth in south-east corner
  { id: 'hearth', minX: 2.15, maxX: 4.15, minZ: 3.35, maxZ: 4.45, height: 2.15 },
];

export const BEDROOM_BED_ANCHOR = {
  nodeId: 'bed_sleep',
  x: 0.0,
  z: -2.95,
  /** Facing south (toward foot of bed) while supine; head rests on north pillow. */
  yaw: 0.0,
  mattressTopY: BED_MATTRESS_TOP_Y,
  pillowZ: -3.72,
} as const;

export const BEDROOM_SPAWN_POS = {
  nodeId: 'bedroom_spawn',
  x: 0.0,
  z: 1.9,
  yaw: Math.PI,
} as const;

export const BEDROOM_WAYPOINTS: ReadonlyArray<ManorWaypointNode> = [
  { id: 'bed_sleep', kind: 'bedroom_bed', x: BEDROOM_BED_ANCHOR.x, z: BEDROOM_BED_ANCHOR.z, yaw: BEDROOM_BED_ANCHOR.yaw, neighbors: ['bedroom_center'] },
  { id: 'bedroom_spawn', kind: 'bedroom_floor', x: 0.0, z: 1.9, yaw: Math.PI, neighbors: ['bedroom_center', 'bedroom_south_west', 'bedroom_south_east'] },
  { id: 'bedroom_center', kind: 'bedroom_floor', x: 0.0, z: 0.35, yaw: Math.PI, neighbors: ['bedroom_spawn', 'bedroom_west', 'bedroom_east', 'bedroom_north_west', 'bedroom_north_east'] },
  { id: 'bedroom_west', kind: 'bedroom_floor', x: -2.2, z: 0.35, yaw: -Math.PI * 0.5, neighbors: ['bedroom_center', 'bedroom_south_west', 'bedroom_north_west'] },
  { id: 'bedroom_east', kind: 'bedroom_floor', x: 2.1, z: 0.35, yaw: Math.PI * 0.5, neighbors: ['bedroom_center', 'bedroom_south_east', 'bedroom_north_east'] },
  { id: 'bedroom_south_west', kind: 'bedroom_floor', x: -2.0, z: 2.0, yaw: Math.PI * 0.75, neighbors: ['bedroom_spawn', 'bedroom_west'] },
  { id: 'bedroom_south_east', kind: 'bedroom_floor', x: 1.9, z: 2.0, yaw: -Math.PI * 0.75, neighbors: ['bedroom_spawn', 'bedroom_east'] },
  { id: 'bedroom_north_west', kind: 'bedroom_floor', x: -2.2, z: -1.0, yaw: Math.PI * 0.2, neighbors: ['bedroom_center', 'bedroom_west', 'bedroom_bedside_west'] },
  { id: 'bedroom_north_east', kind: 'bedroom_floor', x: 2.1, z: -1.0, yaw: -Math.PI * 0.2, neighbors: ['bedroom_center', 'bedroom_east', 'bedroom_bedside_east'] },
  { id: 'bedroom_bedside_west', kind: 'bedroom_floor', x: -1.95, z: -2.25, yaw: Math.PI * 0.5, neighbors: ['bedroom_north_west'] },
  { id: 'bedroom_bedside_east', kind: 'bedroom_floor', x: 1.95, z: -2.25, yaw: -Math.PI * 0.5, neighbors: ['bedroom_north_east'] },
];

export const BEDROOM_ROAM_NODE_IDS: readonly string[] = BEDROOM_WAYPOINTS
  .filter((n) => n.kind === 'bedroom_floor')
  .map((n) => n.id);

export function buildBedroomWaypointGraph(): ManorWaypointGraph {
  const nodes: Record<string, ManorWaypointNode> = {};
  for (const raw of BEDROOM_WAYPOINTS) {
    nodes[raw.id] = {
      ...raw,
      neighbors: raw.neighbors.slice(),
    };
  }
  return {
    zone: 'foyer', // Base public type preserved; bedroom checks use BEDROOM_WAYPOINTS directly.
    playerCount: 1,
    seatRadius: 0,
    tableRadius: 0,
    daisRadius: 0,
    pillarRingRadius: 0,
    outerWallRadius: BEDROOM_HALF_WIDTH,
    nodes,
    seatNodeIds: [],
    standNodeIds: BEDROOM_ROAM_NODE_IDS.slice(),
    ringNodeIds: BEDROOM_ROAM_NODE_IDS.slice(),
    alcoveNodeIds: [],
  };
}

export function isValidBedroomPosition(x: number, z: number): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
  if (
    x < BEDROOM_WALKABLE_BOUNDS.minX ||
    x > BEDROOM_WALKABLE_BOUNDS.maxX ||
    z < BEDROOM_WALKABLE_BOUNDS.minZ ||
    z > BEDROOM_WALKABLE_BOUNDS.maxZ
  ) {
    return false;
  }
  for (const obs of BEDROOM_OBSTACLES) {
    if (
      x > obs.minX - BEDROOM_ACTOR_RADIUS &&
      x < obs.maxX + BEDROOM_ACTOR_RADIUS &&
      z > obs.minZ - BEDROOM_ACTOR_RADIUS &&
      z < obs.maxZ + BEDROOM_ACTOR_RADIUS
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Resolves a human or bot movement step inside a private bedroom with axis-sliding
 * obstacle collisions and strict wall clamping so actors never clip furniture or leave the room.
 */
export function clampAndSlideBedroomStep(
  curX: number,
  curZ: number,
  nextX: number,
  nextZ: number
): { x: number; z: number } {
  const cx = clamp(nextX, BEDROOM_WALKABLE_BOUNDS.minX, BEDROOM_WALKABLE_BOUNDS.maxX);
  const cz = clamp(nextZ, BEDROOM_WALKABLE_BOUNDS.minZ, BEDROOM_WALKABLE_BOUNDS.maxZ);
  if (isValidBedroomPosition(cx, cz)) {
    return { x: cx, z: cz };
  }
  if (isValidBedroomPosition(cx, curZ)) {
    return { x: cx, z: curZ };
  }
  if (isValidBedroomPosition(curX, cz)) {
    return { x: curX, z: cz };
  }
  return { x: curX, z: curZ };
}

export interface ExileTimelineFrame {
  progress: number;
  zone: ActiveStage7BZone;
  pose: MovementPose;
  nodeId: string;
  x: number;
  z: number;
  yaw: number;
  speed: number;
  passageDoorOpen: number;
  frontDoorOpen: number;
  exteriorFade: number;
  inCutTransition: boolean;
}

function smoothstep01(t: number): number {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

function samplePolyline(
  points: ReadonlyArray<{ x: number; z: number }>,
  u: number
): { x: number; z: number; yaw: number } {
  if (points.length === 0) return { x: 0, z: 0, yaw: 0 };
  if (points.length === 1) return { x: points[0].x, z: points[0].z, yaw: 0 };

  const cumLengths: number[] = [0];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const len = Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
    total += len;
    cumLengths.push(total);
  }
  if (total <= 1e-6) {
    const last = points[points.length - 1];
    return { x: last.x, z: last.z, yaw: 0 };
  }

  const targetDist = clamp(u, 0, 1) * total;
  for (let i = 1; i < points.length; i++) {
    const segStart = cumLengths[i - 1];
    const segEnd = cumLengths[i];
    if (targetDist <= segEnd || i === points.length - 1) {
      const segLen = Math.max(1e-6, segEnd - segStart);
      const frac = clamp((targetDist - segStart) / segLen, 0, 1);
      const a = points[i - 1];
      const b = points[i];
      return {
        x: roundCoord(a.x + (b.x - a.x) * frac),
        z: roundCoord(a.z + (b.z - a.z) * frac),
        yaw: roundCoord(computeDirectionYaw(b.x - a.x, b.z - a.z)),
      };
    }
  }
  const last = points[points.length - 1];
  const prev = points[points.length - 2];
  return {
    x: last.x,
    z: last.z,
    yaw: roundCoord(computeDirectionYaw(last.x - prev.x, last.z - prev.z)),
  };
}

/**
 * Pure, deterministic evaluation of Stage 7D's 10-second Manor Exile cinematic.
 * Shared identically by server MovementManager (non-teleporting sync + reconnect seek)
 * and client 3D rendering (door hinges, character walk, cut transition, exterior mist fade).
 */
export function evaluateExileTimeline(
  rawProgress: number,
  seatIndex: number,
  playerCount: number,
  councilGraph?: ManorWaypointGraph
): ExileTimelineFrame {
  const progress = clamp(Number.isFinite(rawProgress) ? rawProgress : 0, 0, 1);
  const graph = councilGraph ?? buildManorWaypointGraph(playerCount);
  const safeCount = Math.max(1, graph.playerCount);
  const safeSeatIndex = ((seatIndex % safeCount) + safeCount) % safeCount;
  const seatId = `seat_${safeSeatIndex}`;
  const seatNode = graph.nodes[seatId] ?? graph.nodes.seat_0;
  const standId = `stand_${safeSeatIndex}`;
  const standNode = graph.nodes[standId] ?? seatNode;

  const pathIds = findShortestWaypointPath(graph, seatNode.id, 'ring_8');
  const councilWaypoints: Array<{ x: number; z: number }> =
    pathIds.length > 0
      ? pathIds.map((id) => ({ x: graph.nodes[id].x, z: graph.nodes[id].z }))
      : [
          { x: seatNode.x, z: seatNode.z },
          { x: standNode.x, z: standNode.z },
        ];
  councilWaypoints.push({ x: 0, z: -9.85 });

  const passageDoorOpen =
    progress < 0.06
      ? 0
      : progress < 0.24
        ? smoothstep01((progress - 0.06) / 0.18)
        : 1;

  const frontDoorOpen =
    progress < 0.54
      ? 0
      : progress < 0.68
        ? smoothstep01((progress - 0.54) / 0.14)
        : progress < 0.88
          ? 1
          : progress < 0.98
            ? 1 - smoothstep01((progress - 0.88) / 0.1)
            : 0;

  const exteriorFade =
    progress < 0.76
      ? 0
      : progress < 0.88
        ? smoothstep01((progress - 0.76) / 0.12)
        : 1;

  const inCutTransition = progress >= 0.415 && progress < 0.445;

  // Stage A (0.00 - 0.12): Rise at council seat & turn toward promenade exit
  if (progress <= 0.12) {
    const turnAlpha = progress <= 0.05 ? 0 : smoothstep01((progress - 0.05) / 0.07);
    const outYaw = computeDirectionYaw(standNode.x - seatNode.x, standNode.z - seatNode.z);
    const yaw = roundCoord(seatNode.yaw + normalizeAngleDelta(outYaw - seatNode.yaw) * turnAlpha);
    return {
      progress,
      zone: 'council',
      pose: progress < 0.05 ? 'seated' : 'standing',
      nodeId: seatNode.id,
      x: seatNode.x,
      z: seatNode.z,
      yaw,
      speed: 0,
      passageDoorOpen,
      frontDoorOpen: 0,
      exteriorFade: 0,
      inCutTransition: false,
    };
  }

  // Stage B (0.12 - 0.42): Walk cleanly around perimeter promenade & north aisle through passage doors
  if (progress < 0.42) {
    const u = (progress - 0.12) / 0.3;
    const sampled = samplePolyline(councilWaypoints, u);
    const nearest =
      findNearestWaypointId(graph.nodes, Object.keys(graph.nodes), sampled.x, sampled.z) ??
      'ring_8';
    return {
      progress,
      zone: 'council',
      pose: 'walking',
      nodeId: nearest,
      x: sampled.x,
      z: sampled.z,
      yaw: sampled.yaw,
      speed: 2.35,
      passageDoorOpen,
      frontDoorOpen: 0,
      exteriorFade: 0,
      inCutTransition,
    };
  }

  // Stage C (0.42 - 0.88): Cut to Grand Foyer crimson runner & walk south through massive doors into midnight mist
  if (progress < 0.88) {
    const u = (progress - 0.42) / 0.46;
    const startZ = -4.0;
    const z = roundCoord(startZ + (EXILE_DOOR_EXIT_Z - startZ) * u);
    return {
      progress,
      zone: 'foyer',
      pose: 'walking',
      nodeId: z < -2 ? 'foyer_passage' : z < 3 ? 'foyer_center' : 'foyer_entry',
      x: 0,
      z,
      yaw: 0,
      speed: 2.8,
      passageDoorOpen: 1,
      frontDoorOpen,
      exteriorFade,
      inCutTransition,
    };
  }

  // Stage D (0.88 - 1.00): Avatar exited into exterior mist; massive front doors close shut
  return {
    progress,
    zone: 'foyer',
    pose: 'standing',
    nodeId: 'foyer_entry',
    x: 0,
    z: EXILE_DOOR_EXIT_Z,
    yaw: 0,
    speed: 0,
    passageDoorOpen: 1,
    frontDoorOpen,
    exteriorFade: 1,
    inCutTransition: false,
  };
}

// --- Shared Ghost Realm Sanctuary Constants (1:1 single source of truth with src/3d/proceduralGhostRealm.ts) ---
export const GHOST_REALM_HALF_WIDTH = 9.2;
export const GHOST_REALM_HALF_DEPTH = 8.4;
export const GHOST_REALM_ACTOR_RADIUS = 0.4;

export const GHOST_REALM_WALKABLE_BOUNDS = {
  minX: -GHOST_REALM_HALF_WIDTH + 0.9,
  maxX: GHOST_REALM_HALF_WIDTH - 0.9,
  minZ: -GHOST_REALM_HALF_DEPTH + 0.9,
  maxZ: GHOST_REALM_HALF_DEPTH - 0.9,
} as const;

export const GHOST_REALM_OBSTACLES: readonly FoyerRectObstacle[] = [
  // Central sunken moonlit cenotaph & reflecting basin
  { id: 'central_basin', minX: -1.35, maxX: 1.35, minZ: -1.35, maxZ: 1.35, height: 0.72 },
  // Four gothic cloister pillars framing the courtyard
  { id: 'pillar_nw', minX: -5.15, maxX: -4.25, minZ: -4.55, maxZ: -3.65, height: 5.4 },
  { id: 'pillar_ne', minX: 4.25, maxX: 5.15, minZ: -4.55, maxZ: -3.65, height: 5.4 },
  { id: 'pillar_sw', minX: -5.15, maxX: -4.25, minZ: 3.65, maxZ: 4.55, height: 5.4 },
  { id: 'pillar_se', minX: 4.25, maxX: 5.15, minZ: 3.65, maxZ: 4.55, height: 5.4 },
  // Side architectural stone plinths & north memorial wall buttress (decorative only)
  { id: 'west_plinth', minX: -7.9, maxX: -6.95, minZ: -1.1, maxZ: 1.1, height: 1.6 },
  { id: 'east_plinth', minX: 6.95, maxX: 7.9, minZ: -1.1, maxZ: 1.1, height: 1.6 },
  { id: 'north_memorial', minX: -1.8, maxX: 1.8, minZ: -7.25, maxZ: -6.25, height: 2.6 },
];

export const GHOST_REALM_WAYPOINTS: ReadonlyArray<ManorWaypointNode> = [
  { id: 'ghost_south', kind: 'ghost_center', x: 0, z: 3.15, yaw: Math.PI, neighbors: ['ghost_sw', 'ghost_se', 'ghost_south_deep'] },
  { id: 'ghost_north', kind: 'ghost_center', x: 0, z: -3.15, yaw: 0, neighbors: ['ghost_nw', 'ghost_ne', 'ghost_north_arc'] },
  { id: 'ghost_west', kind: 'ghost_center', x: -3.15, z: 0, yaw: Math.PI * 0.5, neighbors: ['ghost_nw', 'ghost_sw', 'ghost_outer_w'] },
  { id: 'ghost_east', kind: 'ghost_center', x: 3.15, z: 0, yaw: -Math.PI * 0.5, neighbors: ['ghost_ne', 'ghost_se', 'ghost_outer_e'] },
  { id: 'ghost_nw', kind: 'ghost_cloister', x: -2.65, z: -2.65, yaw: Math.PI * 0.25, neighbors: ['ghost_north', 'ghost_west'] },
  { id: 'ghost_ne', kind: 'ghost_cloister', x: 2.65, z: -2.65, yaw: -Math.PI * 0.25, neighbors: ['ghost_north', 'ghost_east'] },
  { id: 'ghost_sw', kind: 'ghost_cloister', x: -2.65, z: 2.65, yaw: Math.PI * 0.75, neighbors: ['ghost_south', 'ghost_west'] },
  { id: 'ghost_se', kind: 'ghost_cloister', x: 2.65, z: 2.65, yaw: -Math.PI * 0.75, neighbors: ['ghost_south', 'ghost_east'] },
  { id: 'ghost_outer_w', kind: 'ghost_cloister', x: -5.65, z: 0, yaw: Math.PI * 0.5, neighbors: ['ghost_west', 'ghost_alcove_nw', 'ghost_alcove_sw'] },
  { id: 'ghost_outer_e', kind: 'ghost_cloister', x: 5.65, z: 0, yaw: -Math.PI * 0.5, neighbors: ['ghost_east', 'ghost_alcove_ne', 'ghost_alcove_se'] },
  { id: 'ghost_south_deep', kind: 'ghost_alcove', x: 0, z: 5.65, yaw: Math.PI, neighbors: ['ghost_south', 'ghost_alcove_sw', 'ghost_alcove_se'] },
  { id: 'ghost_north_arc', kind: 'ghost_alcove', x: 0, z: -5.15, yaw: 0, neighbors: ['ghost_north', 'ghost_alcove_nw', 'ghost_alcove_ne'] },
  { id: 'ghost_alcove_nw', kind: 'ghost_alcove', x: -6.25, z: -5.45, yaw: Math.PI * 0.25, neighbors: ['ghost_outer_w', 'ghost_north_arc'] },
  { id: 'ghost_alcove_ne', kind: 'ghost_alcove', x: 6.25, z: -5.45, yaw: -Math.PI * 0.25, neighbors: ['ghost_outer_e', 'ghost_north_arc'] },
  { id: 'ghost_alcove_sw', kind: 'ghost_alcove', x: -6.25, z: 5.45, yaw: Math.PI * 0.75, neighbors: ['ghost_outer_w', 'ghost_south_deep'] },
  { id: 'ghost_alcove_se', kind: 'ghost_alcove', x: 6.25, z: 5.45, yaw: -Math.PI * 0.75, neighbors: ['ghost_outer_e', 'ghost_south_deep'] },
];

export const GHOST_REALM_ROAM_NODE_IDS: readonly string[] = GHOST_REALM_WAYPOINTS.map((n) => n.id);

export function buildGhostRealmWaypointGraph(): ManorWaypointGraph {
  const nodes: Record<string, ManorWaypointNode> = {};
  for (const raw of GHOST_REALM_WAYPOINTS) {
    nodes[raw.id] = {
      ...raw,
      neighbors: raw.neighbors.slice(),
    };
  }
  return {
    zone: 'ghost_realm',
    playerCount: 1,
    seatRadius: 0,
    tableRadius: 0,
    daisRadius: 0,
    pillarRingRadius: 0,
    outerWallRadius: GHOST_REALM_HALF_WIDTH,
    nodes,
    seatNodeIds: [],
    standNodeIds: GHOST_REALM_ROAM_NODE_IDS.slice(),
    ringNodeIds: GHOST_REALM_ROAM_NODE_IDS.slice(),
    alcoveNodeIds: GHOST_REALM_WAYPOINTS.filter((n) => n.kind === 'ghost_alcove').map((n) => n.id),
  };
}

export function isValidGhostRealmPosition(
  x: number,
  z: number,
  radius = GHOST_REALM_ACTOR_RADIUS
): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
  if (
    x < GHOST_REALM_WALKABLE_BOUNDS.minX ||
    x > GHOST_REALM_WALKABLE_BOUNDS.maxX ||
    z < GHOST_REALM_WALKABLE_BOUNDS.minZ ||
    z > GHOST_REALM_WALKABLE_BOUNDS.maxZ
  ) {
    return false;
  }
  for (const obs of GHOST_REALM_OBSTACLES) {
    if (
      x > obs.minX - radius &&
      x < obs.maxX + radius &&
      z > obs.minZ - radius &&
      z < obs.maxZ + radius
    ) {
      return false;
    }
  }
  return true;
}

export function clampAndSlideGhostRealmStep(
  curX: number,
  curZ: number,
  targetX: number,
  targetZ: number,
  radius = GHOST_REALM_ACTOR_RADIUS
): { x: number; z: number } {
  const cx = clamp(targetX, GHOST_REALM_WALKABLE_BOUNDS.minX, GHOST_REALM_WALKABLE_BOUNDS.maxX);
  const cz = clamp(targetZ, GHOST_REALM_WALKABLE_BOUNDS.minZ, GHOST_REALM_WALKABLE_BOUNDS.maxZ);
  if (isValidGhostRealmPosition(cx, cz, radius)) {
    return { x: cx, z: cz };
  }
  if (isValidGhostRealmPosition(cx, curZ, radius)) {
    return { x: cx, z: curZ };
  }
  if (isValidGhostRealmPosition(curX, cz, radius)) {
    return { x: curX, z: cz };
  }
  return { x: curX, z: curZ };
}

const GHOST_SPAWN_RING: ReadonlyArray<{ x: number; z: number; yaw: number; nodeId: string }> = [
  { x: 0.0, z: 3.15, yaw: Math.PI, nodeId: 'ghost_south' },
  { x: -2.65, z: 2.65, yaw: Math.PI * 0.75, nodeId: 'ghost_sw' },
  { x: 2.65, z: 2.65, yaw: -Math.PI * 0.75, nodeId: 'ghost_se' },
  { x: -3.15, z: 0.0, yaw: Math.PI * 0.5, nodeId: 'ghost_west' },
  { x: 3.15, z: 0.0, yaw: -Math.PI * 0.5, nodeId: 'ghost_east' },
  { x: -2.65, z: -2.65, yaw: Math.PI * 0.25, nodeId: 'ghost_nw' },
  { x: 2.65, z: -2.65, yaw: -Math.PI * 0.25, nodeId: 'ghost_ne' },
  { x: 0.0, z: -3.15, yaw: 0.0, nodeId: 'ghost_north' },
  { x: -5.65, z: 0.0, yaw: Math.PI * 0.5, nodeId: 'ghost_outer_w' },
  { x: 5.65, z: 0.0, yaw: -Math.PI * 0.5, nodeId: 'ghost_outer_e' },
  { x: 0.0, z: 5.65, yaw: Math.PI, nodeId: 'ghost_south_deep' },
  { x: 0.0, z: -5.15, yaw: 0.0, nodeId: 'ghost_north_arc' },
];

export function computeGhostSpawnPosition(
  slotIndex: number,
  playerCount = 20
): { x: number; z: number; yaw: number; nodeId: string } {
  const safeCount = Math.max(1, playerCount);
  const slot = ((slotIndex % safeCount) + safeCount) % safeCount;
  const candidate = GHOST_SPAWN_RING[slot % GHOST_SPAWN_RING.length];
  if (candidate && isValidGhostRealmPosition(candidate.x, candidate.z)) {
    return candidate;
  }
  const angle = (slot / Math.max(6, safeCount)) * Math.PI * 2;
  const rx = roundCoord(Math.sin(angle) * 3.15);
  const rz = roundCoord(Math.cos(angle) * 3.15);
  if (isValidGhostRealmPosition(rx, rz)) {
    return { x: rx, z: rz, yaw: roundCoord(computeSeatYaw(rx, rz)), nodeId: 'ghost_south' };
  }
  return { x: 0, z: 3.15, yaw: Math.PI, nodeId: 'ghost_south' };
}


