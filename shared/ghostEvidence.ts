import type { GamePhase } from './types.ts';

/**
 * Shared pure constants, types, station geometry, challenge generators, and verifiers
 * for Stage 7E-2: THE FORGOTTEN EVIDENCE.
 *
 * Strictly zero Three.js, Node, or DOM imports — safe for both server and browser bundles.
 */

export type GhostTaskCategory =
  | 'restore'
  | 'manuscript'
  | 'symbols'
  | 'memories'
  | 'puzzles';

export type GhostStationId =
  | 'station_manuscript'
  | 'station_sigil'
  | 'station_reliquary'
  | 'station_memory'
  | 'station_lantern';

export interface GhostStationSpec {
  stationId: GhostStationId;
  category: GhostTaskCategory;
  label: string;
  shortLabel: string;
  taskTitle: string;
  instruction: string;
  /** World anchor for the shrine prop (matched 1:1 in src/3d/proceduralGhostRealm.ts) */
  anchorX: number;
  anchorZ: number;
  /** Connected walkable waypoint ID in GHOST_REALM_WAYPOINTS for bot navigation */
  waypointId: string;
  /** Maximum Euclidean distance (m) from anchor allowing server-authorized interaction */
  interactionRadius: number;
  minDwellMs: number;
}

/**
 * Five Ghost Realm evidence shrines positioned symmetrically alongside existing
 * GHOST_REALM_OBSTACLES and GHOST_REALM_WAYPOINTS so zero collision overlaps occur.
 */
export const GHOST_EVIDENCE_STATIONS: ReadonlyArray<GhostStationSpec> = [
  {
    stationId: 'station_manuscript',
    category: 'restore',
    label: "Archivist's Lectern",
    shortLabel: 'Lectern',
    taskTitle: 'Restore the Ledger',
    instruction: 'Order the 3 torn parchment fragments chronologically.',
    anchorX: 0,
    anchorZ: -5.75,
    waypointId: 'ghost_north_arc',
    interactionRadius: 2.95,
    minDwellMs: 1800,
  },
  {
    stationId: 'station_sigil',
    category: 'manuscript',
    label: 'Astral Astrolabe',
    shortLabel: 'Astrolabe',
    taskTitle: 'Align the Cipher Rings',
    instruction: 'Turn the 3 brass-silver rings to match the reference cipher.',
    anchorX: -6.35,
    anchorZ: 0,
    waypointId: 'ghost_outer_w',
    interactionRadius: 2.95,
    minDwellMs: 1800,
  },
  {
    stationId: 'station_reliquary',
    category: 'symbols',
    label: 'Sunken Reliquary',
    shortLabel: 'Reliquary',
    taskTitle: 'Seal the Scattered Shards',
    instruction: 'Activate the 3 carved relic symbols in the engraved order.',
    anchorX: 0,
    anchorZ: 0,
    waypointId: 'ghost_south',
    interactionRadius: 3.65,
    minDwellMs: 1800,
  },
  {
    stationId: 'station_memory',
    category: 'memories',
    label: 'Echoing Mirror',
    shortLabel: 'Mirror',
    taskTitle: 'Recall the Manor Echo',
    instruction: 'Repeat the 4-tone mirror echo sequence in order.',
    anchorX: 6.35,
    anchorZ: 0,
    waypointId: 'ghost_outer_e',
    interactionRadius: 2.95,
    minDwellMs: 1800,
  },
  {
    stationId: 'station_lantern',
    category: 'puzzles',
    label: 'Vigil Brazier',
    shortLabel: 'Brazier',
    taskTitle: 'Kindle the Vigil Ember',
    instruction: 'Set the twin wick dials to the quiet resonance marks.',
    anchorX: 0,
    anchorZ: 6.55,
    waypointId: 'ghost_south_deep',
    interactionRadius: 2.95,
    minDwellMs: 1800,
  },
];

export const GHOST_STATION_BY_ID: Readonly<Record<GhostStationId, GhostStationSpec>> =
  Object.fromEntries(GHOST_EVIDENCE_STATIONS.map((s) => [s.stationId, s])) as Record<
    GhostStationId,
    GhostStationSpec
  >;

export const MAX_EVIDENCE_CLUES = 3;
export const MAX_ACTIVE_TASKS_PER_GHOST = 3;
export const GHOST_TASK_COOLDOWN_MS = 4000;
export const GHOST_TASK_MIN_DWELL_MS = 1800;
export const GHOST_OBSERVE_REPEEK_COOLDOWN_MS = 4000;

const RECALL_DIAL_LABELS = ['I', 'II', 'III', 'IV'] as const;

export function doesGhostTaskRequireRecall(category: GhostTaskCategory): boolean {
  return category !== 'restore';
}

/**
 * Calm, non-reaction-speed reading window scaled to sequence length.
 * Client UX pacing only — server authority always verifies against `task.solution`.
 */
export function getGhostObservationDurationMs(challenge: GhostTaskChallengeDTO): number {
  if (!doesGhostTaskRequireRecall(challenge.category)) return 0;
  if (challenge.expectedLength <= 2) return 5000;
  if (challenge.expectedLength === 3) return 6000;
  return 7500;
}

export function formatGhostPatternStepLabels(challenge: GhostTaskChallengeDTO): string[] {
  if (!doesGhostTaskRequireRecall(challenge.category)) return [];
  if (challenge.category === 'manuscript' || challenge.category === 'puzzles') {
    return challenge.pattern.map(
      (v, i) => `${challenge.tokens[i] ?? `Dial ${i + 1}`} ${RECALL_DIAL_LABELS[v] ?? String(v)}`
    );
  }
  return challenge.pattern.map((idx) => challenge.tokens[idx] ?? String(idx));
}

export function computeEvidenceQuota(initialPlayerCount: number): {
  milestoneUnitSize: number;
  maxUnits: number;
  perGhostCap: number;
  maxClues: number;
} {
  const n = Math.max(6, Math.min(20, Math.round(initialPlayerCount)));
  const milestoneUnitSize = Math.max(4, Math.min(12, Math.round(n * 0.6)));
  const maxClues = MAX_EVIDENCE_CLUES;
  const maxUnits = milestoneUnitSize * maxClues;
  const perGhostCap = Math.max(4, Math.min(8, Math.ceil(milestoneUnitSize * 1.0)));
  return { milestoneUnitSize, maxUnits, perGhostCap, maxClues };
}

export function getGhostStationSpec(stationId: string): GhostStationSpec | null {
  return Object.prototype.hasOwnProperty.call(GHOST_STATION_BY_ID, stationId)
    ? GHOST_STATION_BY_ID[stationId as GhostStationId]
    : null;
}

export function isWithinGhostStationRange(
  stationId: GhostStationId,
  x: number,
  z: number,
  padding = 0
): boolean {
  const spec = GHOST_STATION_BY_ID[stationId];
  if (!spec || !Number.isFinite(x) || !Number.isFinite(z)) return false;
  return Math.hypot(x - spec.anchorX, z - spec.anchorZ) <= spec.interactionRadius + padding;
}

export function findNearbyGhostStation(
  x: number,
  z: number,
  filterStationIds?: ReadonlySet<string>
): GhostStationSpec | null {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  let best: GhostStationSpec | null = null;
  let bestDist = Infinity;
  for (const spec of GHOST_EVIDENCE_STATIONS) {
    if (filterStationIds && !filterStationIds.has(spec.stationId)) continue;
    const dist = Math.hypot(x - spec.anchorX, z - spec.anchorZ);
    if (dist <= spec.interactionRadius && dist < bestDist) {
      best = spec;
      bestDist = dist;
    }
  }
  return best;
}

/** Public prompt sent ONLY to the owning ghost player — contains challenge cues, never raw internal secrets. */
export interface GhostTaskChallengeDTO {
  category: GhostTaskCategory;
  /** Human-readable option tokens (order shuffled for restore; symbol labels for others). */
  tokens: string[];
  /** Reference pattern shown to solve sigil/symbol/echo/wick puzzles. */
  pattern: number[];
  /** Required length of submitted integer answer array. */
  expectedLength: number;
  /** Valid inclusive range `[0, maxValue]` for each integer entry. */
  maxValue: number;
}

export interface GhostTaskClientDTO {
  taskId: string;
  stationId: GhostStationId;
  category: GhostTaskCategory;
  stationLabel: string;
  title: string;
  instruction: string;
  status: 'assigned' | 'completed';
  challenge: GhostTaskChallengeDTO;
  minReadyAt: number;
}

export interface ForgottenEvidenceClueDTO {
  clueId: string;
  tier: 1 | 2 | 3;
  title: string;
  text: string;
  unlockedAt: number;
  unlockedDay: number;
  unlockedPhase: GamePhase;
}

/**
 * Client-safe projection attached to `ClientGameState.forgottenEvidence` (3D mode only).
 * - Living players and Display Mode receive ONLY `unlockedClues[]` (never personal tasks or progress counts).
 * - Eliminated non-Display ghosts additionally receive `ghostProgress`.
 */
export interface ForgottenEvidenceClientDTO {
  enabled: boolean;
  unlockedClues: ForgottenEvidenceClueDTO[];
  ghostProgress?: {
    sharedCompletedUnits: number;
    milestoneUnitSize: number;
    maxUnits: number;
    nextThresholdUnits: number | null;
    cluesUnlockedCount: number;
    maxClues: number;
    personalCompletedCount: number;
    personalCap: number;
    activeTasks: GhostTaskClientDTO[];
    activeStationIds: GhostStationId[];
    cooldownReadyAt: number;
  };
}

export interface GhostTaskSubmitPayload {
  taskId: string;
  answer: number[];
  idempotencyKey?: string;
}

export interface PersistedGhostTaskRecord {
  taskId: string;
  ownerPlayerId: string;
  matchId: string;
  stationId: GhostStationId;
  category: GhostTaskCategory;
  status: 'assigned' | 'completed';
  challenge: GhostTaskChallengeDTO;
  solution: number[];
  assignedAt: number;
  minReadyAt: number;
  completedAt?: number;
}

export interface GhostLedgerFacts {
  anySaveOccurred: boolean;
  anySilenceOccurred: boolean;
  anyDeceptionOccurred: boolean;
  anyMultiStrikeNight: boolean;
  peacefulNightNumbers: number[];
}

export interface PersistedGhostEvidenceState {
  matchId: string;
  initialPlayerCount: number;
  milestoneUnitSize: number;
  maxUnits: number;
  perGhostCap: number;
  completedUnits: number;
  unlockedClues: ForgottenEvidenceClueDTO[];
  tasksByPlayer: Record<string, PersistedGhostTaskRecord[]>;
  completedTaskIds: string[];
  completedCountByPlayer: Record<string, number>;
  lastCompletedAtByPlayer: Record<string, number>;
  processedIdempotencyKeys: string[];
  nextTaskOrdinalByPlayer: Record<string, number>;
  ledgerFacts: GhostLedgerFacts;
}

// --- Deterministic Seeded PRNG (isolated from gameplay RNG) ---
export function hashEvidenceSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function nextEvidenceRand(state: number): { value: number; next: number } {
  let t = (state + 0x6d2b79f5) >>> 0;
  let r = Math.imul(t ^ (t >>> 15), 1 | t);
  r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
  return {
    value: ((r ^ (r >>> 14)) >>> 0) / 0x100000000,
    next: t,
  };
}

const FRAGMENT_SETS: ReadonlyArray<ReadonlyArray<string>> = [
  ['I. Dusk Seal', 'II. Hall Entry', 'III. Last Entry'],
  ['I. Wax Stamp', 'II. Ink Ledger', 'III. Closed Page'],
  ['I. Door Chime', 'II. Lamp Lit', 'III. Bell Tolls'],
  ['I. Key Taken', 'II. Lock Turned', 'III. Key Returned'],
];

const SHARD_GLYPHS = ['Moon', 'Key', 'Bell', 'Quill'] as const;
const ECHO_TONES = ['Low', 'Mid', 'High', 'Chime'] as const;

export function generateGhostTaskChallenge(
  seedInput: string,
  category: GhostTaskCategory
): { challenge: GhostTaskChallengeDTO; solution: number[] } {
  let rng = hashEvidenceSeed(seedInput);
  const drawInt = (maxExclusive: number): number => {
    const r = nextEvidenceRand(rng);
    rng = r.next;
    return Math.floor(r.value * maxExclusive);
  };

  if (category === 'restore') {
    const set = FRAGMENT_SETS[drawInt(FRAGMENT_SETS.length)];
    // Permute display order [0, 1, 2] deterministically; solution is indices yielding [I, II, III]
    const displayOrder = [0, 1, 2];
    for (let i = displayOrder.length - 1; i > 0; i--) {
      const j = drawInt(i + 1);
      const tmp = displayOrder[i];
      displayOrder[i] = displayOrder[j];
      displayOrder[j] = tmp;
    }
    if (displayOrder[0] === 0 && displayOrder[1] === 1 && displayOrder[2] === 2) {
      displayOrder[0] = 1;
      displayOrder[1] = 0;
    }
    const tokens = displayOrder.map((origIdx) => set[origIdx]);
    const solution = [0, 1, 2].map((origIdx) => displayOrder.indexOf(origIdx));
    return {
      challenge: {
        category,
        tokens,
        pattern: [0, 1, 2],
        expectedLength: 3,
        maxValue: 2,
      },
      solution,
    };
  }

  if (category === 'manuscript') {
    // 3 concentric rings (0..3); align to target cipher pattern
    const pattern = [drawInt(4), drawInt(4), drawInt(4)];
    return {
      challenge: {
        category,
        tokens: ['Outer', 'Middle', 'Inner'],
        pattern,
        expectedLength: 3,
        maxValue: 3,
      },
      solution: pattern.slice(),
    };
  }

  if (category === 'symbols') {
    // 3 distinct shard symbols to tap in engraved sequence
    const pool = [0, 1, 2, 3];
    const pattern: number[] = [];
    for (let i = 0; i < 3; i++) {
      const pickIdx = drawInt(pool.length);
      pattern.push(pool[pickIdx]);
      pool.splice(pickIdx, 1);
    }
    return {
      challenge: {
        category,
        tokens: [...SHARD_GLYPHS],
        pattern,
        expectedLength: 3,
        maxValue: 3,
      },
      solution: pattern.slice(),
    };
  }

  if (category === 'memories') {
    // 4-tone mirror echo sequence
    const pattern = [drawInt(4), drawInt(4), drawInt(4), drawInt(4)];
    return {
      challenge: {
        category,
        tokens: [...ECHO_TONES],
        pattern,
        expectedLength: 4,
        maxValue: 3,
      },
      solution: pattern.slice(),
    };
  }

  // 'puzzles' — Vigil Brazier twin wick resonance dials (each 0..3)
  const pattern = [drawInt(4), drawInt(4)];
  return {
    challenge: {
      category,
      tokens: ['Left Wick', 'Right Wick'],
      pattern,
      expectedLength: 2,
      maxValue: 3,
    },
    solution: pattern.slice(),
  };
}

export function verifyGhostTaskAnswer(
  challenge: GhostTaskChallengeDTO,
  solution: readonly number[],
  submittedAnswer: unknown
): boolean {
  if (!Array.isArray(submittedAnswer)) return false;
  if (submittedAnswer.length !== challenge.expectedLength || submittedAnswer.length !== solution.length) {
    return false;
  }
  for (let i = 0; i < solution.length; i++) {
    const val = submittedAnswer[i];
    if (typeof val !== 'number' || !Number.isInteger(val) || val < 0 || val > challenge.maxValue) {
      return false;
    }
    if (val !== solution[i]) return false;
  }
  return true;
}
