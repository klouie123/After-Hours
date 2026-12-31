import {
  FOYER_ACTOR_RADIUS,
  GHOST_REALM_ACTOR_RADIUS,
  HUMAN_ACCEL_MPS2,
  HUMAN_DECEL_MPS2,
  HUMAN_MAX_SPEED_MPS,
  clampAndSlideBedroomStep,
  clampAndSlideFoyerStep,
  clampAndSlideGhostRealmStep,
  computeDirectionYaw,
  isBedroomZone,
  normalizeAngleDelta,
  type ManorZone,
  type MovementActorState,
  type MovementPose,
} from '../../shared/manorMovement.ts';

/**
 * Pure client-side 3D movement smoothing, timestamped snapshot interpolation,
 * lightweight visual-only local prediction + reconciliation, and smooth walk-blend damping.
 * - Zero Three.js or DOM imports so headless unit tests and benchmarks run natively in Node.
 * - Server remains 100% authoritative at all times; client prediction never sends positions or zones.
 * - Zero per-frame allocations inside hot render-loop functions.
 */

export const INTERPOLATION_DELAY_MS = 120;
export const MAX_EXTRAPOLATION_MS = 65;
export const SNAPSHOT_BUFFER_CAPACITY = 6;
export const LOCAL_RECONCILE_ACTIVE_RATE = 4.5;
export const LOCAL_RECONCILE_IDLE_RATE = 10.5;
export const LOCAL_HARD_SNAP_DIST_M = 1.65;

export interface TimedMovementSample {
  ts: number;
  zone: ManorZone;
  x: number;
  z: number;
  yaw: number;
  pose: MovementPose;
  speed: number;
}

export interface InterpolatedActorSample {
  zone: ManorZone;
  x: number;
  z: number;
  yaw: number;
  pose: MovementPose;
  speed: number;
}

export interface WalkBlendState {
  walkBlend: number;
  smoothedSpeed: number;
  walkPhase: number;
  swing: number;
  bobOffsetY: number;
  isStepping: boolean;
}

function dampScalar(current: number, target: number, lambda: number, dtSec: number): number {
  if (dtSec <= 0) return current;
  return current + (target - current) * (1 - Math.exp(-lambda * dtSec));
}

export function createDefaultWalkBlendState(): WalkBlendState {
  return {
    walkBlend: 0,
    smoothedSpeed: 0,
    walkPhase: 0,
    swing: 0,
    bobOffsetY: 0,
    isStepping: false,
  };
}

/**
 * Pre-allocated timestamped snapshot ring buffer for one actor.
 * Rejects stale/out-of-order timestamps and clears immediately across zone changes
 * so actors never interpolate across disconnected manor rooms (Foyer -> Council -> Bedroom -> Ghost Realm).
 */
export class ActorInterpolationTrack {
  private readonly samples: TimedMovementSample[] = [];
  private count = 0;
  private lastAcceptedTs = -Infinity;
  private activeZone: ManorZone | null = null;

  constructor() {
    for (let i = 0; i < SNAPSHOT_BUFFER_CAPACITY; i++) {
      this.samples.push({
        ts: 0,
        zone: 'council',
        x: 0,
        z: 0,
        yaw: 0,
        pose: 'seated',
        speed: 0,
      });
    }
  }

  public get length(): number {
    return this.count;
  }

  public get latestTimestamp(): number {
    return this.lastAcceptedTs;
  }

  public reset(): void {
    this.count = 0;
    this.lastAcceptedTs = -Infinity;
    this.activeZone = null;
  }

  public push(actor: MovementActorState, messageTs?: number): boolean {
    const rawTs =
      Number.isFinite(actor.updatedAt) && actor.updatedAt > 0
        ? actor.updatedAt
        : typeof messageTs === 'number' && Number.isFinite(messageTs)
          ? messageTs
          : Date.now();
    const ts = rawTs;

    if (this.count > 0) {
      // Strictly reject out-of-order / stale timestamps
      if (ts < this.lastAcceptedTs) {
        return false;
      }

      // Cross-zone transition: clear historical buffer immediately and start fresh
      if (this.activeZone !== null && actor.zone !== this.activeZone) {
        this.count = 0;
        this.activeZone = actor.zone;
        this.lastAcceptedTs = ts;
        const first = this.samples[0];
        first.ts = ts;
        first.zone = actor.zone;
        first.x = actor.x;
        first.z = actor.z;
        first.yaw = actor.yaw;
        first.pose = actor.pose;
        first.speed = actor.speed;
        this.count = 1;
        return true;
      }

      // Same-timestamp deduplication against most recent accepted sample
      if (ts === this.lastAcceptedTs) {
        const latest = this.samples[this.count - 1];
        if (
          Math.abs(latest.x - actor.x) < 0.0005 &&
          Math.abs(latest.z - actor.z) < 0.0005 &&
          Math.abs(normalizeAngleDelta(latest.yaw - actor.yaw)) < 0.001 &&
          latest.pose === actor.pose &&
          Math.abs(latest.speed - actor.speed) < 0.005
        ) {
          return false;
        }
        latest.zone = actor.zone;
        latest.x = actor.x;
        latest.z = actor.z;
        latest.yaw = actor.yaw;
        latest.pose = actor.pose;
        latest.speed = actor.speed;
        return true;
      }
    }

    this.activeZone = actor.zone;
    this.lastAcceptedTs = ts;

    if (this.count < SNAPSHOT_BUFFER_CAPACITY) {
      const slot = this.samples[this.count];
      slot.ts = ts;
      slot.zone = actor.zone;
      slot.x = actor.x;
      slot.z = actor.z;
      slot.yaw = actor.yaw;
      slot.pose = actor.pose;
      slot.speed = actor.speed;
      this.count += 1;
    } else {
      // Shift references in pre-allocated buffer (zero heap allocations)
      const recycled = this.samples[0];
      for (let i = 0; i < SNAPSHOT_BUFFER_CAPACITY - 1; i++) {
        this.samples[i] = this.samples[i + 1];
      }
      recycled.ts = ts;
      recycled.zone = actor.zone;
      recycled.x = actor.x;
      recycled.z = actor.z;
      recycled.yaw = actor.yaw;
      recycled.pose = actor.pose;
      recycled.speed = actor.speed;
      this.samples[SNAPSHOT_BUFFER_CAPACITY - 1] = recycled;
    }

    return true;
  }

  public sample(renderServerTimeMs: number, out: InterpolatedActorSample): boolean {
    if (this.count === 0) return false;

    const first = this.samples[0];
    if (this.count === 1 || renderServerTimeMs <= first.ts) {
      out.zone = first.zone;
      out.x = first.x;
      out.z = first.z;
      out.yaw = first.yaw;
      out.pose = first.pose;
      out.speed = first.speed;
      return true;
    }

    const last = this.samples[this.count - 1];
    if (renderServerTimeMs >= last.ts) {
      const aheadMs = renderServerTimeMs - last.ts;
      out.zone = last.zone;
      out.yaw = last.yaw;
      if (aheadMs > 0 && aheadMs <= MAX_EXTRAPOLATION_MS && last.pose === 'walking' && last.speed > 0.1) {
        const dtSec = aheadMs / 1000;
        const stepX = last.x + Math.sin(last.yaw) * last.speed * dtSec;
        const stepZ = last.z + Math.cos(last.yaw) * last.speed * dtSec;
        // Clamp bounded extrapolation inside current zone bounds
        if (last.zone === 'foyer') {
          const slid = clampAndSlideFoyerStep(last.x, last.z, stepX, stepZ, FOYER_ACTOR_RADIUS);
          out.x = slid.x;
          out.z = slid.z;
        } else if (isBedroomZone(last.zone)) {
          const slid = clampAndSlideBedroomStep(last.x, last.z, stepX, stepZ);
          out.x = slid.x;
          out.z = slid.z;
        } else if (last.zone === 'ghost_realm') {
          const slid = clampAndSlideGhostRealmStep(last.x, last.z, stepX, stepZ, GHOST_REALM_ACTOR_RADIUS);
          out.x = slid.x;
          out.z = slid.z;
        } else {
          out.x = stepX;
          out.z = stepZ;
        }
        out.pose = last.pose;
        out.speed = last.speed;
      } else {
        out.x = last.x;
        out.z = last.z;
        // Prevent indefinite walking animation when server stopped sending updates
        out.pose = aheadMs > MAX_EXTRAPOLATION_MS && last.pose === 'walking' ? 'standing' : last.pose;
        out.speed = aheadMs > MAX_EXTRAPOLATION_MS ? 0 : last.speed;
      }
      return true;
    }

    // Locate bracketing interval [a, b]
    for (let i = 0; i < this.count - 1; i++) {
      const a = this.samples[i];
      const b = this.samples[i + 1];
      if (renderServerTimeMs >= a.ts && renderServerTimeMs <= b.ts) {
        const span = b.ts - a.ts;
        const alpha = span > 0 ? (renderServerTimeMs - a.ts) / span : 1;
        out.zone = b.zone;
        out.x = a.x + (b.x - a.x) * alpha;
        out.z = a.z + (b.z - a.z) * alpha;
        out.yaw = a.yaw + normalizeAngleDelta(b.yaw - a.yaw) * alpha;
        out.speed = a.speed + (b.speed - a.speed) * alpha;
        const moved = Math.hypot(b.x - a.x, b.z - a.z);
        out.pose =
          alpha < 0.92 && (a.pose === 'walking' || b.pose === 'walking') && moved > 0.015
            ? 'walking'
            : b.pose;
        return true;
      }
    }

    out.zone = last.zone;
    out.x = last.x;
    out.z = last.z;
    out.yaw = last.yaw;
    out.pose = last.pose;
    out.speed = last.speed;
    return true;
  }
}

export interface LocalPredictionOutput {
  x: number;
  z: number;
  yaw: number;
  speed: number;
  pose: MovementPose;
}

/**
 * Lightweight visual-only client prediction + smooth authoritative server reconciliation
 * for the active local human player inside walkable zones (`foyer`, `bedroom:*`, `ghost_realm`).
 */
export class LocalPlayerPredictor {
  private initialized = false;
  private zone: ManorZone | null = null;
  private x = 0;
  private z = 0;
  private vx = 0;
  private vz = 0;
  private yaw = 0;

  public reset(): void {
    this.initialized = false;
    this.zone = null;
    this.vx = 0;
    this.vz = 0;
  }

  public syncAuthoritative(zone: ManorZone, authX: number, authZ: number, authYaw: number): void {
    this.initialized = true;
    this.zone = zone;
    this.x = authX;
    this.z = authZ;
    this.yaw = authYaw;
    this.vx = 0;
    this.vz = 0;
  }

  public step(params: {
    active: boolean;
    zone: ManorZone;
    intentDx: number;
    intentDz: number;
    authX: number;
    authZ: number;
    authYaw: number;
    authSpeed: number;
    authPose: MovementPose;
    dtSec: number;
    out: LocalPredictionOutput;
  }): void {
    const { active, zone, authX, authZ, authYaw, authSpeed, authPose, dtSec, out } = params;

    const walkableZone = zone === 'foyer' || isBedroomZone(zone) || zone === 'ghost_realm';
    if (!active || !walkableZone || authPose === 'sleeping' || authPose === 'seated') {
      this.syncAuthoritative(zone, authX, authZ, authYaw);
      out.x = authX;
      out.z = authZ;
      out.yaw = authYaw;
      out.speed = authSpeed;
      out.pose = authPose;
      return;
    }

    if (!this.initialized || this.zone !== zone) {
      this.syncAuthoritative(zone, authX, authZ, authYaw);
    }

    // Clamp overly large frame gaps
    const dt = Math.max(0, Math.min(0.08, dtSec));

    let dx = Number.isFinite(params.intentDx) ? params.intentDx : 0;
    let dz = Number.isFinite(params.intentDz) ? params.intentDz : 0;
    const intentMag = Math.hypot(dx, dz);
    if (intentMag > 1) {
      dx /= intentMag;
      dz /= intentMag;
    } else if (intentMag < 0.04) {
      dx = 0;
      dz = 0;
    }
    const hasIntent = dx !== 0 || dz !== 0;

    if (dt > 0) {
      const targetVx = dx * HUMAN_MAX_SPEED_MPS;
      const targetVz = dz * HUMAN_MAX_SPEED_MPS;
      const accel = hasIntent ? HUMAN_ACCEL_MPS2 : HUMAN_DECEL_MPS2;
      const dvMax = accel * dt;
      const dvx = targetVx - this.vx;
      const dvz = targetVz - this.vz;
      const dvMag = Math.hypot(dvx, dvz);
      if (dvMag <= dvMax) {
        this.vx = targetVx;
        this.vz = targetVz;
      } else if (dvMag > 0) {
        this.vx += (dvx / dvMag) * dvMax;
        this.vz += (dvz / dvMag) * dvMax;
      }

      const speed = Math.hypot(this.vx, this.vz);
      if (speed >= 0.03) {
        const rawNextX = this.x + this.vx * dt;
        const rawNextZ = this.z + this.vz * dt;
        let slidX = rawNextX;
        let slidZ = rawNextZ;
        if (zone === 'foyer') {
          const slid = clampAndSlideFoyerStep(this.x, this.z, rawNextX, rawNextZ, FOYER_ACTOR_RADIUS);
          slidX = slid.x;
          slidZ = slid.z;
        } else if (isBedroomZone(zone)) {
          const slid = clampAndSlideBedroomStep(this.x, this.z, rawNextX, rawNextZ);
          slidX = slid.x;
          slidZ = slid.z;
        } else {
          const slid = clampAndSlideGhostRealmStep(
            this.x,
            this.z,
            rawNextX,
            rawNextZ,
            GHOST_REALM_ACTOR_RADIUS
          );
          slidX = slid.x;
          slidZ = slid.z;
        }
        if (Math.abs(slidX - rawNextX) > 0.001) this.vx = 0;
        if (Math.abs(slidZ - rawNextZ) > 0.001) this.vz = 0;
        this.x = slidX;
        this.z = slidZ;
      } else {
        this.vx = 0;
        this.vz = 0;
      }

      // Smooth authoritative reconciliation (hard-snap ONLY on large server correction/warp)
      const errX = authX - this.x;
      const errZ = authZ - this.z;
      const errDist = Math.hypot(errX, errZ);
      if (errDist >= LOCAL_HARD_SNAP_DIST_M) {
        this.x = authX;
        this.z = authZ;
        this.vx *= 0.25;
        this.vz *= 0.25;
      } else if (errDist > 0.002) {
        const rate = hasIntent ? LOCAL_RECONCILE_ACTIVE_RATE : LOCAL_RECONCILE_IDLE_RATE;
        const factor = 1 - Math.exp(-rate * dt);
        this.x += errX * factor;
        this.z += errZ * factor;
      }

      // Smooth yaw blend toward movement intent when actively moving, otherwise authoritative yaw
      const predSpeedNow = Math.hypot(this.vx, this.vz);
      const targetYaw =
        hasIntent && predSpeedNow > 0.1
          ? computeDirectionYaw(this.vx || dx, this.vz || dz)
          : authYaw;
      const yawDiff = normalizeAngleDelta(targetYaw - this.yaw);
      this.yaw += yawDiff * (1 - Math.exp(-13.5 * dt));
    }

    const combinedSpeed = Math.max(Math.hypot(this.vx, this.vz), hasIntent ? 0.25 : authSpeed);
    const visualDistFromAuth = Math.hypot(authX - this.x, authZ - this.z);
    const isMoving = combinedSpeed > 0.08 || (authPose === 'walking' && authSpeed > 0.08) || visualDistFromAuth > 0.14;

    out.x = this.x;
    out.z = this.z;
    out.yaw = this.yaw;
    out.speed = isMoving ? Math.min(HUMAN_MAX_SPEED_MPS, combinedSpeed) : 0;
    out.pose = isMoving ? 'walking' : 'standing';
  }
}

/**
 * Smoothly damps walkBlend (`0..1`) and speed-coupled stride phase.
 * Guarantees crisp zero-swing lock when stationary (`isStepping === false`).
 */
export function stepWalkBlendState(
  state: WalkBlendState,
  rawSpeedMps: number,
  distToTargetM: number,
  pose: MovementPose,
  inGhostRealm: boolean,
  dtSec: number
): void {
  const activelyWalking = pose === 'walking' && rawSpeedMps > 0.08;
  const residualSlide = distToTargetM > 0.085 && pose !== 'seated' && pose !== 'sleeping';
  const targetSpeed = activelyWalking
    ? rawSpeedMps
    : residualSlide
      ? Math.min(HUMAN_MAX_SPEED_MPS, Math.max(0.45, distToTargetM * 3.8))
      : 0;

  if (dtSec > 0) {
    const speedLambda = targetSpeed > state.smoothedSpeed ? 11.5 : 14.5;
    state.smoothedSpeed = dampScalar(state.smoothedSpeed, targetSpeed, speedLambda, dtSec);

    const targetBlend = targetSpeed > 0.08 ? 1 : 0;
    const blendLambda = targetBlend > state.walkBlend ? 12.0 : 14.0;
    state.walkBlend = dampScalar(state.walkBlend, targetBlend, blendLambda, dtSec);
  } else if (pose === 'seated' || pose === 'sleeping') {
    state.smoothedSpeed = 0;
    state.walkBlend = 0;
  }

  if (pose === 'seated' || pose === 'sleeping' || (state.walkBlend <= 0.015 && state.smoothedSpeed <= 0.05)) {
    state.walkBlend = 0;
    state.smoothedSpeed = 0;
    state.walkPhase = 0;
    state.swing = 0;
    state.bobOffsetY = 0;
    state.isStepping = false;
    return;
  }

  state.isStepping = true;
  const strideSpeed = Math.max(0.45, Math.min(2.8, state.smoothedSpeed));
  if (dtSec > 0) {
    state.walkPhase += dtSec * (4.4 * strideSpeed);
  }
  const ampScale = (inGhostRealm ? 0.18 : 0.28) * Math.min(1, strideSpeed / 1.35) * state.walkBlend;
  state.swing = Math.sin(state.walkPhase) * ampScale;
  state.bobOffsetY = inGhostRealm ? 0 : Math.abs(Math.sin(state.walkPhase)) * 0.024 * state.walkBlend;
}
