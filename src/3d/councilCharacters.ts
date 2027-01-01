import * as THREE from 'three';
import type { AvatarId } from '../../shared/types.ts';
import {
  BED_MATTRESS_TOP_Y,
  BEDROOM_BED_ANCHOR,
  isBedroomZone,
  normalizeAngleDelta,
  type ActiveSceneZone,
  type ManorZone,
  type MovementActorState,
  type MovementPose,
  type MovementServerMessage,
} from '../../shared/manorMovement.ts';
import {
  ActorInterpolationTrack,
  INTERPOLATION_DELAY_MS,
  LocalPlayerPredictor,
  createDefaultWalkBlendState,
  stepWalkBlendState,
  type InterpolatedActorSample,
  type LocalPredictionOutput,
  type WalkBlendState,
} from './movementInterpolation.ts';
import type { ManorScenePlayer, SeatTransform } from './types.ts';

/**
 * Muted gothic cloak palette derived strictly from public player identity & avatar.
 * Never coupled to secret roles, factions, or votes.
 */
const PUBLIC_CLOAK_PALETTE = [
  0x54455e, // twilight plum
  0x394d63, // slate indigo
  0x5e4139, // oxblood umber
  0x3e554c, // mosspine
  0x61533b, // aged bronze cloth
  0x474a57, // ironwood slate
  0x5a3b48, // mulberry shadow
  0x425263, // storm harbor
] as const;

const AVATAR_ACCESSORY_STYLE: Record<AvatarId, 'hood' | 'brim' | 'collar' | 'crownlet'> = {
  lantern: 'hood',
  mask: 'collar',
  raven: 'hood',
  hourglass: 'collar',
  key: 'brim',
  quill: 'brim',
  mirror: 'collar',
  crown: 'crownlet',
  rose: 'collar',
  compass: 'brim',
  chalice: 'crownlet',
  candle: 'hood',
  moth: 'hood',
  dagger: 'brim',
  moon: 'hood',
  chess: 'crownlet',
  owl: 'hood',
  pocketwatch: 'collar',
  spectacles: 'brim',
  seal: 'crownlet',
};

function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Deterministic circular council seating transforms around the table.
 * Seats scale gracefully from 6 to 20 players with guaranteed arc clearance.
 */
export function computeCouncilSeatTransforms(
  players: readonly ManorScenePlayer[]
): SeatTransform[] {
  const ordered = [...players].sort(
    (a, b) => a.seatIndex - b.seatIndex || a.id.localeCompare(b.id)
  );
  const count = ordered.length;
  if (count === 0) return [];

  const seatRadius = THREE.MathUtils.clamp(
    3.25 + Math.max(0, count - 6) * 0.048,
    3.25,
    3.92
  );
  const slotTotal = Math.max(count, 6);
  // Half-step offset flanks the south camera sightline cleanly rather than blocking center view
  const baseAngleOffset = Math.PI / slotTotal;

  return ordered.map((player, index) => {
    const theta = (index / count) * Math.PI * 2 + baseAngleOffset;
    const x = Math.sin(theta) * seatRadius;
    const z = Math.cos(theta) * seatRadius;
    // Character +Z faces inward toward (0, 0)
    const yaw = Math.atan2(-x, -z);

    return {
      playerId: player.id,
      x,
      y: 0.08,
      z,
      yaw,
      seatRadius,
    };
  });
}

export interface SupineSleepTransform {
  x: number;
  y: number;
  z: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  nametagX: number;
  nametagY: number;
  nametagZ: number;
}

/**
 * Computes the world transform for a supine sleeping avatar aligned to `BEDROOM_BED_ANCHOR`.
 * Under rotation order `'YXZ'` with `rotX = -Math.PI / 2`:
 * - local `+Y` (head) points toward the bed pillow (`(-sin(yaw), 0, -cos(yaw))`, north `-Z` at `yaw = 0`),
 * - local `+Z` (face/front) points upward (`+Y` world = supine facing ceiling),
 * - feet (`local y = 0`) extend toward the foot of the bed (`+Z` south at `yaw = 0`),
 * - the back of the torso (`local z = -0.25`) rests flush on `BED_MATTRESS_TOP_Y` with zero clipping.
 */
export function computeSupineSleepTransform(
  anchor: {
    x: number;
    z: number;
    yaw: number;
    pillowZ?: number;
    mattressTopY?: number;
  } = BEDROOM_BED_ANCHOR
): SupineSleepTransform {
  const mattressY = anchor.mattressTopY ?? BED_MATTRESS_TOP_Y;
  const yaw = anchor.yaw;
  const headDirX = -Math.sin(yaw);
  const headDirZ = -Math.cos(yaw);
  const pillowOffset =
    typeof anchor.pillowZ === 'number' ? Math.abs(anchor.z - anchor.pillowZ) : 0.77;
  const pillowX = anchor.x + headDirX * pillowOffset;
  const pillowZ = anchor.z + headDirZ * pillowOffset;
  const headHeightLocal = 1.52;
  const torsoBackClearance = 0.25;
  return {
    x: pillowX - headDirX * headHeightLocal,
    y: mattressY + torsoBackClearance,
    z: pillowZ - headDirZ * headHeightLocal,
    rotX: -Math.PI / 2,
    rotY: yaw,
    rotZ: 0,
    nametagX: pillowX - headDirX * 0.25,
    nametagY: mattressY + 0.78,
    nametagZ: pillowZ - headDirZ * 0.25,
  };
}

export interface ChairRig {
  group: THREE.Group;
  readyFlame: THREE.Mesh | null;
  playerId: string;
  seatIndex: number;
  x: number;
  z: number;
  yaw: number;
}

export interface ExileCharacterOverride {
  playerId: string;
  zone: 'council' | 'foyer';
  pose: MovementPose;
  x: number;
  z: number;
  yaw: number;
  speed: number;
  exteriorFade: number;
}

export interface AvatarRig {
  group: THREE.Group;
  seatedPose: THREE.Group;
  standingPose: THREE.Group;
  headGroup: THREE.Group;
  headMesh: THREE.Mesh | null;
  cloakMeshes: THREE.Mesh[];
  baseCloakMat: THREE.Material;
  baseHeadMat: THREE.Material;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  readyFlame: THREE.Mesh | null;
  playerId: string;
  phaseOffset: number;
  isEliminated: boolean;
  seatX: number;
  seatY: number;
  seatZ: number;
  seatYaw: number;
  targetX: number;
  targetZ: number;
  targetYaw: number;
  pose: MovementPose;
  speed: number;
  walkPhase: number;
  walkBlendState: WalkBlendState;
}

/**
 * Legacy-compatible alias kept for existing Stage 3/5 callers and tests.
 */
export type CouncilCharacterRig = AvatarRig;

export class CouncilCharacterManager {
  public readonly root = new THREE.Group();
  public readonly chairsRoot = new THREE.Group();
  public readonly avatarsRoot = new THREE.Group();

  private chairRigs: ChairRig[] = [];
  private avatarRigs: AvatarRig[] = [];
  private avatarRigById = new Map<string, AvatarRig>();
  private lastMovementByPlayerId = new Map<string, MovementActorState>();
  private interpolationTracks = new Map<string, ActorInterpolationTrack>();
  private readonly localPredictor = new LocalPlayerPredictor();
  private readonly tmpSample: InterpolatedActorSample = {
    zone: 'council',
    x: 0,
    z: 0,
    yaw: 0,
    pose: 'seated',
    speed: 0,
  };
  private readonly tmpPrediction: LocalPredictionOutput = {
    x: 0,
    z: 0,
    yaw: 0,
    speed: 0,
    pose: 'standing',
  };
  private latestServerMovementTs = 0;
  private renderClockServerMs = 0;
  private localIntentDx = 0;
  private localIntentDz = 0;
  private localPredictionAllowed = false;
  private lastSignature = '';

  // Shared materials/geometries across seats for lean mobile GPU draw calls
  private readonly chairWoodMat = new THREE.MeshStandardMaterial({
    color: 0x261a15,
    roughness: 0.66,
    metalness: 0.08,
    flatShading: true,
  });
  private readonly chairLeatherMat = new THREE.MeshStandardMaterial({
    color: 0x352224,
    roughness: 0.85,
    metalness: 0.04,
  });
  private readonly brassMat = new THREE.MeshStandardMaterial({
    color: 0xb58a4a,
    roughness: 0.3,
    metalness: 0.85,
  });
  private readonly headToneMat = new THREE.MeshStandardMaterial({
    color: 0xc2b29b,
    roughness: 0.78,
    metalness: 0.04,
    flatShading: true,
  });
  private readonly headEliminatedMat = new THREE.MeshStandardMaterial({
    color: 0x565963,
    roughness: 0.9,
    metalness: 0.04,
    flatShading: true,
  });
  private readonly eliminatedCloakMat = new THREE.MeshStandardMaterial({
    color: 0x2c2e36,
    roughness: 0.92,
    metalness: 0.04,
    flatShading: true,
  });
  private readonly candleWaxMat = new THREE.MeshStandardMaterial({
    color: 0xeadcc2,
    roughness: 0.74,
    metalness: 0.02,
  });
  private readonly readyFlameMat = new THREE.MeshBasicMaterial({
    color: 0xffcd73,
  });

  // Shared structural geometries
  private readonly chairSeatGeo = new THREE.BoxGeometry(0.56, 0.08, 0.52);
  private readonly chairLegGeo = new THREE.CylinderGeometry(0.03, 0.024, 0.44, 6);
  private readonly chairBackGeo = new THREE.BoxGeometry(0.52, 0.92, 0.08);
  private readonly finialGeo = new THREE.OctahedronGeometry(0.045, 0);
  private readonly lapGeo = new THREE.BoxGeometry(0.38, 0.14, 0.36);
  private readonly torsoGeo = new THREE.CylinderGeometry(0.18, 0.25, 0.54, 7);
  private readonly standRobeGeo = new THREE.CylinderGeometry(0.22, 0.29, 0.46, 7);
  private readonly mantleGeo = new THREE.CylinderGeometry(0.24, 0.29, 0.16, 7);
  private readonly armGeo = new THREE.CylinderGeometry(0.055, 0.05, 0.34, 6);
  private readonly legGeo = new THREE.CylinderGeometry(0.068, 0.054, 0.52, 6);
  private readonly claspGeo = new THREE.OctahedronGeometry(0.045, 0);
  private readonly headGeo = new THREE.IcosahedronGeometry(0.132, 0);
  private readonly cowlGeo = new THREE.CylinderGeometry(0.165, 0.19, 0.14, 7);
  private readonly brimGeo = new THREE.CylinderGeometry(0.23, 0.23, 0.03, 8);
  private readonly hatCrownGeo = new THREE.CylinderGeometry(0.11, 0.14, 0.14, 7);
  private readonly crownletGeo = new THREE.CylinderGeometry(0.12, 0.1, 0.06, 6);
  private readonly hoodConeGeo = new THREE.ConeGeometry(0.165, 0.22, 7);
  private readonly teaCupGeo = new THREE.CylinderGeometry(0.048, 0.032, 0.04, 6);
  private readonly teaWaxGeo = new THREE.CylinderGeometry(0.024, 0.026, 0.07, 6);
  private readonly teaFlameGeo = new THREE.ConeGeometry(0.022, 0.06, 5);

  private readonly playerCloakMats = new Map<string, THREE.MeshStandardMaterial>();
  private readonly exileFadeCloakMat = new THREE.MeshStandardMaterial({
    color: 0x2c2e36,
    roughness: 0.92,
    metalness: 0.04,
    flatShading: true,
    transparent: true,
    opacity: 1,
  });
  private readonly exileFadeHeadMat = new THREE.MeshStandardMaterial({
    color: 0x565963,
    roughness: 0.9,
    metalness: 0.04,
    flatShading: true,
    transparent: true,
    opacity: 1,
  });
  // Uniform neutral spectral appearance shared identically by ALL ghosts (zero role/faction/hue leaks)
  private readonly spectralCloakMat = new THREE.MeshStandardMaterial({
    color: 0x8eaad4,
    emissive: 0x274469,
    emissiveIntensity: 0.36,
    roughness: 0.58,
    metalness: 0.08,
    flatShading: true,
    transparent: true,
    opacity: 0.62,
  });
  private readonly spectralHeadMat = new THREE.MeshStandardMaterial({
    color: 0xb7cce6,
    emissive: 0x2b4b73,
    emissiveIntensity: 0.3,
    roughness: 0.55,
    metalness: 0.05,
    flatShading: true,
    transparent: true,
    opacity: 0.66,
  });
  private exileOverride: ExileCharacterOverride | null = null;
  private fadedExileRigId: string | null = null;
  private shadowsEnabled = false;
  private activeZone: ActiveSceneZone = 'council';
  private localPlayerId: string | null = null;
  private readonly pulseRingGeo = new THREE.RingGeometry(0.42, 0.56, 28);
  private readonly pulseRingMat = new THREE.MeshBasicMaterial({
    color: 0xd7b273,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  private readonly pulseRing: THREE.Mesh;
  private pulseElapsedSec: number | null = null;
  private nametagSprites = new Map<string, THREE.Sprite>();
  private nametagMaterials = new Map<string, THREE.SpriteMaterial>();

  constructor(shadowsEnabled = false) {
    this.root.name = 'CouncilCharacters';
    this.chairsRoot.name = 'CouncilChairs';
    this.avatarsRoot.name = 'CouncilAvatars';
    this.pulseRing = new THREE.Mesh(this.pulseRingGeo, this.pulseRingMat);
    this.pulseRing.name = 'LocalSkillPulseRing';
    this.pulseRing.rotation.x = -Math.PI / 2;
    this.pulseRing.visible = false;
    this.root.add(this.chairsRoot, this.avatarsRoot, this.pulseRing);
    this.shadowsEnabled = shadowsEnabled;
  }

  public setLocalPlayerId(playerId: string | null): void {
    if (this.localPlayerId !== playerId) {
      this.localPredictor.reset();
    }
    this.localPlayerId = playerId;
    this.refreshZoneVisibility();
  }

  public setLocalMovementIntent(dx: number, dz: number, allowed = true): void {
    this.localIntentDx = Number.isFinite(dx) ? dx : 0;
    this.localIntentDz = Number.isFinite(dz) ? dz : 0;
    this.localPredictionAllowed = Boolean(allowed && this.localPlayerId);
  }

  public setActiveZone(zone: ActiveSceneZone): void {
    const zoneChanged = this.activeZone !== zone;
    if (zoneChanged) {
      this.localPredictor.reset();
    }
    this.activeZone = zone;
    if (zoneChanged) {
      // Re-apply latest known movement target for the new zone (or return to council seat)
      // so rigs never remain frozen at stale previous-zone coordinates if the transition packet arrived early.
      for (const rig of this.avatarRigs) {
        const known = this.lastMovementByPlayerId.get(rig.playerId);
        const matchesNewZone = known
          ? zone === 'bedroom'
            ? isBedroomZone(known.zone) && rig.playerId === this.localPlayerId
            : known.zone === zone
          : false;
        if (matchesNewZone && known) {
          this.applyActorTarget(rig, known, false);
        } else if (zone === 'council') {
          this.interpolationTracks.get(rig.playerId)?.reset();
          rig.targetX = rig.seatX;
          rig.targetZ = rig.seatZ;
          rig.targetYaw = rig.seatYaw;
          rig.pose = 'seated';
          rig.speed = 0;
        }
      }
    }
    this.refreshZoneVisibility();
    if (zone !== 'bedroom') {
      this.pulseElapsedSec = null;
      this.pulseRing.visible = false;
      this.pulseRingMat.opacity = 0;
    }
  }

  public setExileOverride(next: ExileCharacterOverride | null): void {
    this.exileOverride = next;
    const exileRig = next ? (this.avatarRigById.get(next.playerId) ?? null) : null;
    this.syncExileFadeMaterial(exileRig, next?.exteriorFade ?? 0);
    if (next && exileRig) {
      const groundY = next.zone === 'foyer' ? 0 : exileRig.seatY;
      exileRig.group.rotation.x = 0;
      exileRig.group.rotation.z = 0;
      exileRig.group.position.set(next.x, groundY, next.z);
      exileRig.group.rotation.y = next.yaw;
      exileRig.targetX = next.x;
      exileRig.targetZ = next.z;
      exileRig.targetYaw = next.yaw;
      exileRig.pose = next.pose;
      exileRig.speed = next.speed;
      if (next.pose !== 'walking') {
        this.applyPoseGeometry(exileRig, next.pose, 0);
      }
    }
    this.refreshZoneVisibility();
  }

  private syncExileFadeMaterial(rig: AvatarRig | null, exteriorFade: number): void {
    if (
      this.fadedExileRigId &&
      (!rig || rig.playerId !== this.fadedExileRigId || exteriorFade <= 0.01)
    ) {
      const prevRig = this.avatarRigById.get(this.fadedExileRigId);
      if (prevRig) {
        for (const m of prevRig.cloakMeshes) {
          m.material = prevRig.baseCloakMat;
        }
        if (prevRig.headMesh) {
          prevRig.headMesh.material = prevRig.baseHeadMat;
        }
      }
      this.fadedExileRigId = null;
    }

    if (rig && exteriorFade > 0.01 && exteriorFade < 0.995) {
      const opacity = Math.max(0, Math.min(1, 1 - exteriorFade));
      const baseColor = (rig.baseCloakMat as THREE.MeshStandardMaterial).color;
      if (baseColor) {
        this.exileFadeCloakMat.color.copy(baseColor);
      }
      this.exileFadeCloakMat.opacity = opacity;
      this.exileFadeHeadMat.opacity = opacity;
      if (this.fadedExileRigId !== rig.playerId) {
        for (const m of rig.cloakMeshes) {
          m.material = this.exileFadeCloakMat;
        }
        if (rig.headMesh) {
          rig.headMesh.material = this.exileFadeHeadMat;
        }
        this.fadedExileRigId = rig.playerId;
      }
    }
  }

  private applySpectralAppearance(rig: AvatarRig, spectral: boolean): void {
    const targetCloak = spectral ? this.spectralCloakMat : rig.baseCloakMat;
    const targetHead = spectral ? this.spectralHeadMat : rig.baseHeadMat;
    for (const m of rig.cloakMeshes) {
      if (m.material !== targetCloak) {
        m.material = targetCloak;
      }
    }
    if (rig.headMesh && rig.headMesh.material !== targetHead) {
      rig.headMesh.material = targetHead;
    }
  }

  private refreshZoneVisibility(): void {
    this.chairsRoot.visible = this.activeZone === 'council';
    for (const rig of this.avatarRigs) {
      if (this.exileOverride && this.exileOverride.playerId === rig.playerId) {
        if (this.fadedExileRigId !== rig.playerId) {
          this.applySpectralAppearance(rig, false);
        }
        rig.group.visible =
          this.activeZone === this.exileOverride.zone && this.exileOverride.exteriorFade < 0.995;
        continue;
      }
      if (this.activeZone === 'ghost_realm') {
        rig.group.visible = rig.isEliminated;
        this.applySpectralAppearance(rig, rig.isEliminated);
        continue;
      }
      if (this.fadedExileRigId !== rig.playerId) {
        this.applySpectralAppearance(rig, false);
      }
      if (this.activeZone === 'council' || this.activeZone === 'foyer') {
        rig.group.visible = !rig.isEliminated;
      } else {
        // Strict bedroom isolation: show ONLY the authenticated living owner's avatar.
        rig.group.visible = Boolean(
          this.localPlayerId && rig.playerId === this.localPlayerId && !rig.isEliminated
        );
      }
    }
    this.syncNametags();
  }

  public getNametagSprite(playerId: string): THREE.Sprite | null {
    return this.nametagSprites.get(playerId) ?? null;
  }

  public getNametagCount(): number {
    return this.nametagSprites.size;
  }

  private syncNametags(camera?: THREE.Camera): void {
    const sleepPose = computeSupineSleepTransform(BEDROOM_BED_ANCHOR);
    for (const rig of this.avatarRigs) {
      const nametag = this.nametagSprites.get(rig.playerId);
      if (!nametag) continue;
      nametag.visible = rig.group.visible;
      if (!nametag.visible) continue;
      const isSleeping = this.activeZone === 'bedroom' && rig.pose === 'sleeping';
      if (isSleeping) {
        nametag.position.set(sleepPose.nametagX, sleepPose.nametagY, sleepPose.nametagZ);
      } else {
        const heightOffset = rig.pose === 'seated' ? 1.76 : 1.96;
        nametag.position.set(
          rig.group.position.x,
          rig.group.position.y + heightOffset,
          rig.group.position.z
        );
      }
      if (camera) {
        const dist = camera.position.distanceTo(nametag.position);
        // Compact scaling keeps 20-player Council seating crisp and uncluttered
        const scaleFactor = THREE.MathUtils.clamp(0.75 + dist * 0.025, 0.75, 1.35);
        nametag.scale.set(0.78 * scaleFactor, 0.195 * scaleFactor, 1);
      }
    }
  }

  public triggerLocalSkillPulse(kind: 'primary' | 'skip' = 'primary'): void {
    if (this.activeZone !== 'bedroom' || !this.localPlayerId) return;
    this.pulseRingMat.color.setHex(kind === 'skip' ? 0x8a8f9c : 0xd7b273);
    this.pulseElapsedSec = 0;
    this.pulseRing.visible = true;
  }

  public getActiveZone(): ActiveSceneZone {
    return this.activeZone;
  }

  public getAvatarPosition(playerId: string): { x: number; z: number } | null {
    const rig = this.avatarRigById.get(playerId);
    if (!rig || !rig.group.visible) return null;
    return { x: rig.group.position.x, z: rig.group.position.z };
  }

  public setShadowsEnabled(enabled: boolean): void {
    this.shadowsEnabled = enabled;
    this.root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = enabled;
      }
    });
  }

  public getCharacterCount(): number {
    return this.avatarRigs.length;
  }

  public getChairRigs(): readonly ChairRig[] {
    return this.chairRigs;
  }

  public getAvatarRigs(): readonly AvatarRig[] {
    return this.avatarRigs;
  }

  public getRigs(): readonly CouncilCharacterRig[] {
    return this.avatarRigs;
  }

  public updatePlayers(
    players: readonly ManorScenePlayer[],
    phase: string,
    reducedMotion: boolean
  ): number {
    const transforms = computeCouncilSeatTransforms(players);
    const ordered = [...players].sort(
      (a, b) => a.seatIndex - b.seatIndex || a.id.localeCompare(b.id)
    );

    const signature = ordered
      .map(
        (p, idx) =>
          `${p.id}:${p.name}:${p.avatar}:${p.seatIndex}:${p.isAlive ? 1 : 0}:${p.isConnected ? 1 : 0}:${
            phase === 'LOBBY' && p.isReady ? 1 : 0
          }:${transforms[idx]?.x.toFixed(2)}:${transforms[idx]?.z.toFixed(2)}`
      )
      .join('|');

    if (signature !== this.lastSignature) {
      this.rebuildCharacters(ordered, transforms, phase);
      this.lastSignature = signature;
      this.refreshZoneVisibility();
    }

    if (reducedMotion) {
      for (const rig of this.avatarRigs) {
        rig.headGroup.rotation.y = 0;
        this.snapRigToTarget(rig);
      }
    }

    return transforms[0]?.seatRadius ?? 3.25;
  }

  /**
   * Applies an ephemeral server-authoritative `movement:snapshot` or `movement:delta`
   * frame into per-actor timestamped interpolation buffers without triggering React re-renders.
   */
  public applyMovementMessage(message: MovementServerMessage, reducedMotion = false): void {
    const msgTs = Number.isFinite(message.ts) ? message.ts : Date.now();
    if (msgTs > this.latestServerMovementTs) {
      this.latestServerMovementTs = msgTs;
      const desiredRenderMs = msgTs - INTERPOLATION_DELAY_MS;
      if (this.renderClockServerMs === 0 || Math.abs(desiredRenderMs - this.renderClockServerMs) > 450) {
        this.renderClockServerMs = desiredRenderMs;
      }
    }

    const pushActorSample = (actor: MovementActorState) => {
      const sampleTs =
        Number.isFinite(actor.updatedAt) && actor.updatedAt > 0 ? actor.updatedAt : msgTs;
      const prevKnown = this.lastMovementByPlayerId.get(actor.id);
      if (prevKnown && sampleTs < prevKnown.updatedAt && actor.zone === prevKnown.zone) {
        return; // Ignore stale/out-of-order actor update
      }
      this.lastMovementByPlayerId.set(actor.id, actor);

      let track = this.interpolationTracks.get(actor.id);
      if (!track) {
        track = new ActorInterpolationTrack();
        this.interpolationTracks.set(actor.id, track);
      }
      track.push(actor, msgTs);

      const rig = this.avatarRigById.get(actor.id);
      if (rig) {
        this.applyActorTarget(rig, actor, reducedMotion);
      }
    };

    if (message.type === 'movement:snapshot') {
      const seen = new Set<string>();
      for (const actor of Object.values(message.actors)) {
        seen.add(actor.id);
        pushActorSample(actor);
      }
      // Return any player absent from the snapshot smoothly back to their own seat (outside bedroom and ghost_realm)
      if (this.activeZone !== 'bedroom' && this.activeZone !== 'ghost_realm') {
        for (const rig of this.avatarRigs) {
          if (!seen.has(rig.playerId)) {
            this.lastMovementByPlayerId.delete(rig.playerId);
            this.interpolationTracks.get(rig.playerId)?.reset();
            rig.targetX = rig.seatX;
            rig.targetZ = rig.seatZ;
            rig.targetYaw = rig.seatYaw;
            rig.pose = 'seated';
            rig.speed = 0;
            if (reducedMotion) this.snapRigToTarget(rig);
          }
        }
      }
      return;
    }

    for (const actor of message.updates) {
      pushActorSample(actor);
    }
  }

  public clearMovementTargets(reducedMotion = false): void {
    this.lastMovementByPlayerId.clear();
    for (const track of this.interpolationTracks.values()) {
      track.reset();
    }
    this.localPredictor.reset();
    this.latestServerMovementTs = 0;
    this.renderClockServerMs = 0;
    for (const rig of this.avatarRigs) {
      rig.targetX = rig.seatX;
      rig.targetZ = rig.seatZ;
      rig.targetYaw = rig.seatYaw;
      rig.pose = 'seated';
      rig.speed = 0;
      rig.walkBlendState.walkBlend = 0;
      rig.walkBlendState.smoothedSpeed = 0;
      rig.walkBlendState.walkPhase = 0;
      rig.walkBlendState.swing = 0;
      rig.walkBlendState.bobOffsetY = 0;
      rig.walkBlendState.isStepping = false;
      if (reducedMotion) this.snapRigToTarget(rig);
    }
  }

  private resolveCurrentLocalZone(rig: AvatarRig): ManorZone {
    const known = this.lastMovementByPlayerId.get(rig.playerId);
    if (known) return known.zone;
    if (this.activeZone === 'bedroom' && this.localPlayerId) {
      return `bedroom:${this.localPlayerId}`;
    }
    return this.activeZone === 'foyer'
      ? 'foyer'
      : this.activeZone === 'ghost_realm'
        ? 'ghost_realm'
        : 'council';
  }

  /**
   * Updates smooth timestamped snapshot interpolation, local responsive prediction,
   * walkBlend damping, and restrained idle head/candle animations inside the Three.js render loop.
   * Zero allocations per frame.
   */
  public animateMovement(
    dtSec: number,
    elapsedSec: number,
    paused: boolean,
    reducedMotion: boolean,
    camera?: THREE.Camera
  ): void {
    if (paused) return;

    if (reducedMotion) {
      for (const rig of this.avatarRigs) {
        this.snapRigToTarget(rig);
        rig.headGroup.rotation.y = 0;
      }
      this.syncNametags(camera);
      return;
    }

    // Advance interpolation timeline forward cleanly and softly converge toward (latest - 120ms)
    if (this.latestServerMovementTs > 0 && dtSec > 0) {
      this.renderClockServerMs += dtSec * 1000;
      const desiredRenderMs = this.latestServerMovementTs - INTERPOLATION_DELAY_MS;
      const driftMs = desiredRenderMs - this.renderClockServerMs;
      if (Math.abs(driftMs) > 450) {
        this.renderClockServerMs = desiredRenderMs;
      } else {
        this.renderClockServerMs += driftMs * Math.min(0.25, dtSec * 3.0);
      }
    }

    const posLambda = 12.5;
    const yawLambda = 12.0;

    for (const rig of this.avatarRigs) {
      const exile =
        this.exileOverride && this.exileOverride.playerId === rig.playerId
          ? this.exileOverride
          : null;
      if (exile) {
        if (this.activeZone !== exile.zone || exile.exteriorFade >= 0.995) {
          rig.group.visible = false;
          continue;
        }
        rig.group.visible = true;
        const groundY = exile.zone === 'foyer' ? 0 : rig.seatY;
        rig.group.rotation.x = 0;
        rig.group.rotation.z = 0;
        rig.group.position.x = exile.x;
        rig.group.position.z = exile.z;
        rig.group.rotation.y = exile.yaw;
        stepWalkBlendState(
          rig.walkBlendState,
          exile.speed || 2.2,
          exile.pose === 'walking' ? 0.5 : 0,
          exile.pose,
          false,
          dtSec
        );
        rig.walkPhase = rig.walkBlendState.walkPhase;
        if (rig.walkBlendState.isStepping && !reducedMotion) {
          this.applyPoseGeometry(rig, 'walking', rig.walkBlendState.swing);
          rig.group.position.y = groundY + rig.walkBlendState.bobOffsetY;
        } else {
          this.applyPoseGeometry(rig, exile.pose === 'walking' ? 'standing' : exile.pose, 0);
          rig.group.position.y = groundY;
        }
        rig.headGroup.rotation.y = 0;
        continue;
      }

      if (rig.isEliminated && this.activeZone !== 'ghost_realm') {
        // Eliminated players outside Ghost Realm (or in Game Over wrap-up) stay seated and still at their chair
        rig.group.position.set(rig.seatX, rig.seatY, rig.seatZ);
        rig.group.rotation.set(0, rig.seatYaw, 0);
        stepWalkBlendState(rig.walkBlendState, 0, 0, 'seated', false, 0);
        this.applyPoseGeometry(rig, 'seated', 0);
        continue;
      }

      // Sample timestamped interpolation track for buffered remote/server motion
      let desiredX = rig.targetX;
      let desiredZ = rig.targetZ;
      let desiredYaw = rig.targetYaw;
      let desiredPose: MovementPose = rig.pose;
      let desiredSpeed = rig.speed;

      const track = this.interpolationTracks.get(rig.playerId);
      const isLocalHuman = Boolean(this.localPlayerId && rig.playerId === this.localPlayerId);
      if (track && track.sample(this.renderClockServerMs, this.tmpSample)) {
        const matchesActiveZone =
          this.activeZone === 'bedroom'
            ? isBedroomZone(this.tmpSample.zone) && isLocalHuman
            : this.tmpSample.zone === this.activeZone;
        if (matchesActiveZone) {
          desiredX = this.tmpSample.x;
          desiredZ = this.tmpSample.z;
          desiredYaw = this.tmpSample.yaw;
          desiredPose = this.tmpSample.pose;
          desiredSpeed = this.tmpSample.speed;
          rig.targetX = desiredX;
          rig.targetZ = desiredZ;
          rig.targetYaw = desiredYaw;
          rig.pose = desiredPose;
          rig.speed = desiredSpeed;
        }
      }

      // Visual-only responsive prediction + authoritative reconciliation for local player
      if (isLocalHuman) {
        const known = this.lastMovementByPlayerId.get(rig.playerId);
        const authX = known ? known.x : desiredX;
        const authZ = known ? known.z : desiredZ;
        const authYaw = known ? known.yaw : desiredYaw;
        const authSpeed = known ? known.speed : desiredSpeed;
        const authPose = known ? known.pose : desiredPose;
        this.localPredictor.step({
          active: this.localPredictionAllowed,
          zone: this.resolveCurrentLocalZone(rig),
          intentDx: this.localIntentDx,
          intentDz: this.localIntentDz,
          authX,
          authZ,
          authYaw,
          authSpeed,
          authPose,
          dtSec,
          out: this.tmpPrediction,
        });
        desiredX = this.tmpPrediction.x;
        desiredZ = this.tmpPrediction.z;
        desiredYaw = this.tmpPrediction.yaw;
        desiredSpeed = this.tmpPrediction.speed;
        desiredPose = this.tmpPrediction.pose;
      }

      if (this.activeZone === 'bedroom' && desiredPose === 'sleeping') {
        rig.walkPhase = 0;
        stepWalkBlendState(rig.walkBlendState, 0, 0, 'sleeping', false, 0);
        const breath = Math.sin(elapsedSec * 1.45 + rig.phaseOffset) * 0.012;
        const sleepPose = computeSupineSleepTransform(BEDROOM_BED_ANCHOR);
        rig.group.position.set(sleepPose.x, sleepPose.y + breath, sleepPose.z);
        rig.group.rotation.order = 'YXZ';
        rig.group.rotation.set(sleepPose.rotX, sleepPose.rotY, sleepPose.rotZ);
        this.applyPoseGeometry(rig, 'sleeping', 0);
        rig.headGroup.rotation.set(0, 0, 0);
        if (rig.readyFlame) {
          rig.readyFlame.scale.y = 1;
        }
        continue;
      }

      rig.group.rotation.x = 0;
      rig.group.rotation.z = 0;
      const inGhostRealm = this.activeZone === 'ghost_realm' && rig.isEliminated;
      const spectralHoverY = inGhostRealm
        ? 0.14 + Math.sin(elapsedSec * 2.0 + rig.phaseOffset) * 0.045
        : 0;
      const groundY =
        this.activeZone === 'foyer' || this.activeZone === 'bedroom' || inGhostRealm
          ? spectralHoverY
          : rig.seatY;

      if (dtSec > 0) {
        if (isLocalHuman && this.localPredictionAllowed && (this.activeZone === 'foyer' || this.activeZone === 'bedroom' || inGhostRealm)) {
          // Local predictor already integrates smooth damped physics + server reconciliation
          rig.group.position.x = desiredX;
          rig.group.position.z = desiredZ;
          rig.group.rotation.y = desiredYaw;
        } else {
          rig.group.position.x = THREE.MathUtils.damp(
            rig.group.position.x,
            desiredX,
            posLambda,
            dtSec
          );
          rig.group.position.z = THREE.MathUtils.damp(
            rig.group.position.z,
            desiredZ,
            posLambda,
            dtSec
          );
          const yawDelta = normalizeAngleDelta(desiredYaw - rig.group.rotation.y);
          rig.group.rotation.y += yawDelta * (1 - Math.exp(-yawLambda * dtSec));
        }
      }

      const distToTarget = Math.hypot(
        desiredX - rig.group.position.x,
        desiredZ - rig.group.position.z
      );

      stepWalkBlendState(
        rig.walkBlendState,
        desiredSpeed,
        distToTarget,
        desiredPose,
        inGhostRealm,
        dtSec
      );
      rig.walkPhase = rig.walkBlendState.walkPhase;

      const stationaryPose: MovementPose =
        this.activeZone === 'foyer' || this.activeZone === 'bedroom' || inGhostRealm
          ? 'standing'
          : desiredPose === 'walking'
            ? 'standing'
            : desiredPose;

      if (rig.walkBlendState.isStepping) {
        this.applyPoseGeometry(rig, 'walking', rig.walkBlendState.swing);
        rig.group.position.y = groundY + rig.walkBlendState.bobOffsetY;
      } else {
        this.applyPoseGeometry(rig, stationaryPose, 0);
        rig.group.position.y = groundY;
      }

      // Subtle public-only idle head breathing (never leaks roles or actions)
      rig.headGroup.rotation.y =
        Math.sin(elapsedSec * 0.75 + rig.phaseOffset) * (rig.walkBlendState.isStepping ? 0.03 : 0.065);
      if (rig.readyFlame) {
        rig.readyFlame.scale.y = 1 + Math.sin(elapsedSec * 5.2 + rig.phaseOffset) * 0.08;
      }
    }

    // Update lightweight local bedroom skill-card pulse ring
    if (this.pulseElapsedSec !== null && this.activeZone === 'bedroom' && this.localPlayerId) {
      this.pulseElapsedSec += dtSec;
      const duration = 0.95;
      if (this.pulseElapsedSec >= duration) {
        this.pulseElapsedSec = null;
        this.pulseRing.visible = false;
        this.pulseRingMat.opacity = 0;
      } else {
        const t = this.pulseElapsedSec / duration;
        const localRig = this.avatarRigById.get(this.localPlayerId);
        if (localRig) {
          const isSleeping = localRig.pose === 'sleeping';
          this.pulseRing.position.set(
            isSleeping ? BEDROOM_BED_ANCHOR.x : localRig.group.position.x,
            isSleeping ? BED_MATTRESS_TOP_Y + 0.34 : 0.08,
            isSleeping ? BEDROOM_BED_ANCHOR.z - 0.1 : localRig.group.position.z
          );
        }
        const scale = 0.85 + t * 1.45;
        this.pulseRing.scale.set(scale, scale, 1);
        this.pulseRingMat.opacity = (1 - t) * 0.78;
      }
    }

    this.syncNametags(camera);
  }

  public animateIdle(elapsedSec: number, paused: boolean, reducedMotion: boolean): void {
    this.animateMovement(0, elapsedSec, paused, reducedMotion);
  }

  private applyActorTarget(
    rig: AvatarRig,
    actor: MovementActorState,
    reducedMotion: boolean
  ): void {
    if (rig.isEliminated && this.activeZone !== 'ghost_realm') {
      rig.targetX = rig.seatX;
      rig.targetZ = rig.seatZ;
      rig.targetYaw = rig.seatYaw;
      rig.pose = 'seated';
      rig.speed = 0;
      this.snapRigToTarget(rig);
      return;
    }
    if (this.activeZone === 'ghost_realm' && !rig.isEliminated) {
      return;
    }

    // Ignore updates belonging to another scene zone so stale packets never jump across scenes
    const matchesActiveZone =
      this.activeZone === 'bedroom'
        ? isBedroomZone(actor.zone) && rig.playerId === this.localPlayerId
        : actor.zone === this.activeZone;
    if (!matchesActiveZone) {
      return;
    }

    const prevDist = Math.hypot(actor.x - rig.targetX, actor.z - rig.targetZ);
    rig.targetX = actor.x;
    rig.targetZ = actor.z;
    rig.targetYaw = actor.yaw;
    rig.pose = actor.pose;
    rig.speed = actor.speed;

    // Snap immediately only if reduced motion is active or if crossing a large teleport gap (> 2.5m on first/zone snap)
    if (reducedMotion || (prevDist > 4.0 && rig.group.position.distanceToSquared(rig.group.position) >= 0 && this.interpolationTracks.get(rig.playerId)?.length === 1)) {
      this.snapRigToTarget(rig);
    }
  }

  private snapRigToTarget(rig: AvatarRig): void {
    if (this.activeZone === 'bedroom' && rig.pose === 'sleeping' && !rig.isEliminated) {
      const sleepPose = computeSupineSleepTransform(BEDROOM_BED_ANCHOR);
      rig.group.position.set(sleepPose.x, sleepPose.y, sleepPose.z);
      rig.group.rotation.order = 'YXZ';
      rig.group.rotation.set(sleepPose.rotX, sleepPose.rotY, sleepPose.rotZ);
      rig.walkPhase = 0;
      stepWalkBlendState(rig.walkBlendState, 0, 0, 'sleeping', false, 0);
      this.applyPoseGeometry(rig, 'sleeping', 0);
      return;
    }
    const inGhostRealm = this.activeZone === 'ghost_realm' && rig.isEliminated;
    const groundY =
      this.activeZone === 'foyer' || this.activeZone === 'bedroom'
        ? 0
        : inGhostRealm
          ? 0.14
          : rig.seatY;
    rig.group.position.set(rig.targetX, groundY, rig.targetZ);
    rig.group.rotation.set(0, rig.targetYaw, 0);
    rig.walkPhase = 0;
    const pose: MovementPose =
      rig.isEliminated && !inGhostRealm
        ? 'seated'
        : (this.activeZone === 'foyer' || this.activeZone === 'bedroom' || inGhostRealm) &&
            rig.pose === 'seated'
          ? 'standing'
          : rig.pose;
    stepWalkBlendState(rig.walkBlendState, 0, 0, pose, inGhostRealm, 0);
    this.applyPoseGeometry(rig, pose, 0);
  }

  private applyPoseGeometry(rig: AvatarRig, pose: MovementPose, swing: number): void {
    const seated = pose === 'seated';
    const sleeping = pose === 'sleeping';
    rig.seatedPose.visible = seated;
    rig.standingPose.visible = !seated;
    rig.headGroup.position.y = seated ? 1.24 : 1.44;
    if (sleeping) {
      rig.leftLegPivot.rotation.x = 0;
      rig.rightLegPivot.rotation.x = 0;
      rig.leftArmPivot.rotation.x = 0.06;
      rig.rightArmPivot.rotation.x = 0.06;
      rig.leftArmPivot.rotation.z = 0.14;
      rig.rightArmPivot.rotation.z = -0.14;
    } else if (!seated) {
      rig.leftLegPivot.rotation.x = swing;
      rig.rightLegPivot.rotation.x = -swing;
      rig.leftArmPivot.rotation.x = -swing * 0.65;
      rig.rightArmPivot.rotation.x = swing * 0.65;
      rig.leftArmPivot.rotation.z = 0;
      rig.rightArmPivot.rotation.z = 0;
    } else {
      rig.leftLegPivot.rotation.x = 0;
      rig.rightLegPivot.rotation.x = 0;
      rig.leftArmPivot.rotation.x = 0;
      rig.rightArmPivot.rotation.x = 0;
      rig.leftArmPivot.rotation.z = 0;
      rig.rightArmPivot.rotation.z = 0;
    }
  }

  private getOrCreateCloakMaterial(player: ManorScenePlayer): THREE.MeshStandardMaterial {
    if (!player.isAlive) {
      return this.eliminatedCloakMat;
    }
    const key = `${player.avatar}:${player.isConnected ? 'on' : 'off'}:${hashString(player.id) % PUBLIC_CLOAK_PALETTE.length}`;
    const existing = this.playerCloakMats.get(key);
    if (existing) return existing;

    const paletteIdx =
      (hashString(player.id) + hashString(player.avatar)) % PUBLIC_CLOAK_PALETTE.length;
    const baseColor = new THREE.Color(PUBLIC_CLOAK_PALETTE[paletteIdx]);
    if (!player.isConnected) {
      baseColor.multiplyScalar(0.55);
    }

    const mat = new THREE.MeshStandardMaterial({
      color: baseColor,
      roughness: 0.84,
      metalness: 0.05,
      flatShading: true,
    });
    this.playerCloakMats.set(key, mat);
    return mat;
  }

  private rebuildCharacters(
    ordered: readonly ManorScenePlayer[],
    transforms: readonly SeatTransform[],
    phase: string
  ): void {
    // Clear previous hierarchies and nametags (do NOT dispose THREE.Sprite shared geometry)
    this.chairsRoot.clear();
    this.avatarsRoot.clear();
    this.nametagSprites.clear();
    for (const mat of this.nametagMaterials.values()) {
      mat.map?.dispose();
      mat.dispose();
    }
    this.nametagMaterials.clear();

    this.chairRigs = [];
    this.avatarRigs = [];
    this.avatarRigById.clear();
    this.fadedExileRigId = null;

    ordered.forEach((player, idx) => {
      const seat = transforms[idx];
      if (!seat) return;

      // 1. Static ChairRig (permanently anchored at seatTransform; never moves with avatar)
      const chairGroup = new THREE.Group();
      chairGroup.name = `ChairRig_${idx}`;
      chairGroup.position.set(seat.x, seat.y, seat.z);
      chairGroup.rotation.y = seat.yaw;

      const legOffsets: Array<[number, number]> = [
        [-0.22, -0.2],
        [0.22, -0.2],
        [-0.22, 0.2],
        [0.22, 0.2],
      ];
      for (const [lx, lz] of legOffsets) {
        const leg = new THREE.Mesh(this.chairLegGeo, this.chairWoodMat);
        leg.position.set(lx, 0.22, lz);
        leg.castShadow = this.shadowsEnabled;
        chairGroup.add(leg);
      }

      const seatCushion = new THREE.Mesh(this.chairSeatGeo, this.chairLeatherMat);
      seatCushion.position.set(0, 0.46, 0);
      seatCushion.castShadow = this.shadowsEnabled;
      chairGroup.add(seatCushion);

      const backrest = new THREE.Mesh(this.chairBackGeo, this.chairWoodMat);
      backrest.position.set(0, 0.94, -0.23);
      backrest.castShadow = this.shadowsEnabled;
      chairGroup.add(backrest);

      for (const fx of [-0.21, 0.21]) {
        const finial = new THREE.Mesh(this.finialGeo, this.brassMat);
        finial.position.set(fx, 1.44, -0.23);
        chairGroup.add(finial);
      }

      // Public ready-state brass votive candle stays anchored on the table in front of ChairRig
      let readyFlame: THREE.Mesh | null = null;
      if (phase === 'LOBBY' && player.isReady && player.isAlive) {
        const cup = new THREE.Mesh(this.teaCupGeo, this.brassMat);
        cup.position.set(0, 0.85, 0.62);
        const wax = new THREE.Mesh(this.teaWaxGeo, this.candleWaxMat);
        wax.position.set(0, 0.89, 0.62);
        readyFlame = new THREE.Mesh(this.teaFlameGeo, this.readyFlameMat);
        readyFlame.position.set(0, 0.96, 0.62);
        chairGroup.add(cup, wax, readyFlame);
      }

      this.chairsRoot.add(chairGroup);
      this.chairRigs.push({
        group: chairGroup,
        readyFlame,
        playerId: player.id,
        seatIndex: player.seatIndex,
        x: seat.x,
        z: seat.z,
        yaw: seat.yaw,
      });

      // 2. Movable AvatarRig (sibling under avatarsRoot; zero role clues)
      const avatarGroup = new THREE.Group();
      avatarGroup.name = `AvatarRig_${player.id}`;
      avatarGroup.position.set(seat.x, seat.y, seat.z);
      avatarGroup.rotation.y = seat.yaw;

      const cloakMat = this.getOrCreateCloakMaterial(player);
      const headMat = player.isAlive ? this.headToneMat : this.headEliminatedMat;
      const cloakMeshes: THREE.Mesh[] = [];

      // 2a. Seated Pose Group (preserves exact Stage 3 silhouette)
      const seatedPose = new THREE.Group();
      seatedPose.name = 'SeatedPose';

      const lap = new THREE.Mesh(this.lapGeo, cloakMat);
      lap.position.set(0, 0.56, 0.14);
      lap.castShadow = this.shadowsEnabled;
      seatedPose.add(lap);
      cloakMeshes.push(lap);

      const torso = new THREE.Mesh(this.torsoGeo, cloakMat);
      torso.position.set(0, 0.86, -0.02);
      torso.castShadow = this.shadowsEnabled;
      seatedPose.add(torso);
      cloakMeshes.push(torso);

      const mantle = new THREE.Mesh(this.mantleGeo, cloakMat);
      mantle.position.set(0, 1.07, -0.02);
      mantle.castShadow = this.shadowsEnabled;
      seatedPose.add(mantle);
      cloakMeshes.push(mantle);

      const clasp = new THREE.Mesh(this.claspGeo, this.brassMat);
      clasp.position.set(0, 1.06, 0.24);
      seatedPose.add(clasp);

      for (const side of [-1, 1]) {
        const arm = new THREE.Mesh(this.armGeo, cloakMat);
        arm.position.set(side * 0.23, 0.78, 0.14);
        arm.rotation.x = 1.05;
        arm.rotation.z = side * -0.18;
        seatedPose.add(arm);
        cloakMeshes.push(arm);
      }

      // 2b. Standing / Walking Pose Group (pivots grounded cleanly at y = 0)
      const standingPose = new THREE.Group();
      standingPose.name = 'StandingPose';
      standingPose.visible = false;

      const standTorso = new THREE.Mesh(this.torsoGeo, cloakMat);
      standTorso.position.set(0, 1.06, 0);
      standTorso.castShadow = this.shadowsEnabled;
      standingPose.add(standTorso);
      cloakMeshes.push(standTorso);

      const standRobe = new THREE.Mesh(this.standRobeGeo, cloakMat);
      standRobe.position.set(0, 0.68, 0);
      standRobe.castShadow = this.shadowsEnabled;
      standingPose.add(standRobe);
      cloakMeshes.push(standRobe);

      const standMantle = new THREE.Mesh(this.mantleGeo, cloakMat);
      standMantle.position.set(0, 1.27, 0);
      standMantle.castShadow = this.shadowsEnabled;
      standingPose.add(standMantle);
      cloakMeshes.push(standMantle);

      const standClasp = new THREE.Mesh(this.claspGeo, this.brassMat);
      standClasp.position.set(0, 1.26, 0.24);
      standingPose.add(standClasp);

      const leftLegPivot = new THREE.Group();
      leftLegPivot.position.set(-0.1, 0.52, 0);
      const leftLeg = new THREE.Mesh(this.legGeo, this.eliminatedCloakMat);
      leftLeg.position.set(0, -0.26, 0);
      leftLeg.castShadow = this.shadowsEnabled;
      leftLegPivot.add(leftLeg);

      const rightLegPivot = new THREE.Group();
      rightLegPivot.position.set(0.1, 0.52, 0);
      const rightLeg = new THREE.Mesh(this.legGeo, this.eliminatedCloakMat);
      rightLeg.position.set(0, -0.26, 0);
      rightLeg.castShadow = this.shadowsEnabled;
      rightLegPivot.add(rightLeg);

      const leftArmPivot = new THREE.Group();
      leftArmPivot.position.set(-0.25, 1.22, 0);
      const leftArm = new THREE.Mesh(this.armGeo, cloakMat);
      leftArm.position.set(0, -0.17, 0);
      leftArmPivot.add(leftArm);
      cloakMeshes.push(leftArm);

      const rightArmPivot = new THREE.Group();
      rightArmPivot.position.set(0.25, 1.22, 0);
      const rightArm = new THREE.Mesh(this.armGeo, cloakMat);
      rightArm.position.set(0, -0.17, 0);
      rightArmPivot.add(rightArm);
      cloakMeshes.push(rightArm);

      standingPose.add(leftLegPivot, rightLegPivot, leftArmPivot, rightArmPivot);

      // Shared faceted head + public avatar silhouette accent (zero facial details)
      const headGroup = new THREE.Group();
      headGroup.position.set(0, 1.24, 0);
      headGroup.userData.isEliminated = !player.isAlive;
      if (!player.isAlive) {
        headGroup.rotation.x = 0.28;
      }

      const head = new THREE.Mesh(this.headGeo, headMat);
      head.position.set(0, 0.08, 0.01);
      head.castShadow = this.shadowsEnabled;
      headGroup.add(head);

      const accessory = AVATAR_ACCESSORY_STYLE[player.avatar] ?? 'collar';
      if (accessory === 'hood') {
        const hood = new THREE.Mesh(this.hoodConeGeo, cloakMat);
        hood.position.set(0, 0.14, -0.03);
        hood.rotation.x = -0.25;
        headGroup.add(hood);
        cloakMeshes.push(hood);
      } else if (accessory === 'brim') {
        const brim = new THREE.Mesh(this.brimGeo, cloakMat);
        brim.position.set(0, 0.16, 0);
        const crown = new THREE.Mesh(this.hatCrownGeo, cloakMat);
        crown.position.set(0, 0.24, 0);
        headGroup.add(brim, crown);
        cloakMeshes.push(brim, crown);
      } else if (accessory === 'crownlet') {
        const band = new THREE.Mesh(this.crownletGeo, this.brassMat);
        band.position.set(0, 0.18, 0);
        headGroup.add(band);
      } else {
        const cowl = new THREE.Mesh(this.cowlGeo, cloakMat);
        cowl.position.set(0, -0.04, 0);
        headGroup.add(cowl);
        cloakMeshes.push(cowl);
      }

      avatarGroup.add(seatedPose, standingPose, headGroup);
      this.avatarsRoot.add(avatarGroup);

      // Overhead public nametag sprite (strictly public player.name — zero role/faction leaks)
      const displayName =
        player.name.length > 16 ? `${player.name.slice(0, 15).trimEnd()}…` : player.name;
      const canvas =
        typeof document !== 'undefined' && typeof document.createElement === 'function'
          ? document.createElement('canvas')
          : null;
      if (canvas) {
        canvas.width = 256;
        canvas.height = 64;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, 256, 64);
          ctx.fillStyle = 'rgba(15, 16, 23, 0.88)';
          ctx.beginPath();
          if (typeof ctx.roundRect === 'function') {
            ctx.roundRect(6, 6, 244, 52, 8);
          } else {
            ctx.rect(6, 6, 244, 52);
          }
          ctx.fill();
          ctx.strokeStyle = 'rgba(215, 178, 115, 0.65)';
          ctx.lineWidth = 2.5;
          ctx.stroke();

          ctx.fillStyle = '#F5ECD6';
          ctx.font = 'bold 24px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(displayName, 128, 33);
        }
      }
      const texture = canvas ? new THREE.CanvasTexture(canvas) : new THREE.Texture();
      texture.needsUpdate = true;
      const spriteMat = new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      });
      const nametagSprite = new THREE.Sprite(spriteMat);
      nametagSprite.scale.set(0.78, 0.195, 1);
      nametagSprite.position.set(seat.x, seat.y + 1.76, seat.z);
      nametagSprite.renderOrder = 10;
      nametagSprite.visible = false;
      nametagSprite.name = `Nametag_${player.id}`;
      nametagSprite.userData.publicName = player.name;
      this.avatarsRoot.add(nametagSprite);
      this.nametagSprites.set(player.id, nametagSprite);
      this.nametagMaterials.set(player.id, spriteMat);

      const rig: AvatarRig = {
        group: avatarGroup,
        seatedPose,
        standingPose,
        headGroup,
        headMesh: head,
        cloakMeshes,
        baseCloakMat: cloakMat,
        baseHeadMat: headMat,
        leftLegPivot,
        rightLegPivot,
        leftArmPivot,
        rightArmPivot,
        readyFlame,
        playerId: player.id,
        phaseOffset: idx * 0.85,
        isEliminated: !player.isAlive,
        seatX: seat.x,
        seatY: seat.y,
        seatZ: seat.z,
        seatYaw: seat.yaw,
        targetX: seat.x,
        targetZ: seat.z,
        targetYaw: seat.yaw,
        pose: 'seated',
        speed: 0,
        walkPhase: 0,
        walkBlendState: createDefaultWalkBlendState(),
      };

      // Re-apply last known movement state so roster updates never cause a visual jump
      const known = this.lastMovementByPlayerId.get(player.id);
      if (known && (!rig.isEliminated || this.activeZone === 'ghost_realm')) {
        this.applyActorTarget(rig, known, true);
      }

      this.avatarRigs.push(rig);
      this.avatarRigById.set(player.id, rig);
    });
  }

  public dispose(): void {
    this.chairsRoot.clear();
    this.avatarsRoot.clear();
    this.nametagSprites.clear();
    for (const mat of this.nametagMaterials.values()) {
      mat.map?.dispose();
      mat.dispose();
    }
    this.nametagMaterials.clear();
    this.chairRigs = [];
    this.avatarRigs = [];
    this.avatarRigById.clear();
    this.lastMovementByPlayerId.clear();
    this.interpolationTracks.clear();
    this.localPredictor.reset();
    this.exileOverride = null;
    this.fadedExileRigId = null;

    this.chairWoodMat.dispose();
    this.chairLeatherMat.dispose();
    this.brassMat.dispose();
    this.headToneMat.dispose();
    this.headEliminatedMat.dispose();
    this.eliminatedCloakMat.dispose();
    this.exileFadeCloakMat.dispose();
    this.exileFadeHeadMat.dispose();
    this.spectralCloakMat.dispose();
    this.spectralHeadMat.dispose();
    this.candleWaxMat.dispose();
    this.readyFlameMat.dispose();
    for (const mat of this.playerCloakMats.values()) {
      mat.dispose();
    }
    this.playerCloakMats.clear();

    this.chairSeatGeo.dispose();
    this.chairLegGeo.dispose();
    this.chairBackGeo.dispose();
    this.finialGeo.dispose();
    this.lapGeo.dispose();
    this.torsoGeo.dispose();
    this.standRobeGeo.dispose();
    this.mantleGeo.dispose();
    this.armGeo.dispose();
    this.legGeo.dispose();
    this.claspGeo.dispose();
    this.headGeo.dispose();
    this.cowlGeo.dispose();
    this.brimGeo.dispose();
    this.hatCrownGeo.dispose();
    this.crownletGeo.dispose();
    this.hoodConeGeo.dispose();
    this.teaCupGeo.dispose();
    this.teaWaxGeo.dispose();
    this.teaFlameGeo.dispose();
    this.pulseRingGeo.dispose();
    this.pulseRingMat.dispose();
  }
}
