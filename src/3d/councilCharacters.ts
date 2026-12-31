import * as THREE from 'three';
import type { AvatarId } from '../../shared/types.ts';
import {
  BED_MATTRESS_TOP_Y,
  BEDROOM_BED_ANCHOR,
  isBedroomZone,
  normalizeAngleDelta,
  type ActiveSceneZone,
  type MovementActorState,
  type MovementPose,
  type MovementServerMessage,
} from '../../shared/manorMovement.ts';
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
    this.localPlayerId = playerId;
    this.refreshZoneVisibility();
  }

  public setActiveZone(zone: ActiveSceneZone): void {
    this.activeZone = zone;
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
          `${p.id}:${p.avatar}:${p.seatIndex}:${p.isAlive ? 1 : 0}:${p.isConnected ? 1 : 0}:${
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
   * frame without rebuilding any geometry or triggering React re-renders.
   */
  public applyMovementMessage(message: MovementServerMessage, reducedMotion = false): void {
    if (message.type === 'movement:snapshot') {
      const seen = new Set<string>();
      for (const actor of Object.values(message.actors)) {
        seen.add(actor.id);
        this.lastMovementByPlayerId.set(actor.id, actor);
        const rig = this.avatarRigById.get(actor.id);
        if (rig) {
          this.applyActorTarget(rig, actor, reducedMotion);
        }
      }
      // Return any player absent from the snapshot smoothly back to their own seat (outside bedroom and ghost_realm)
      if (this.activeZone !== 'bedroom' && this.activeZone !== 'ghost_realm') {
        for (const rig of this.avatarRigs) {
          if (!seen.has(rig.playerId)) {
            this.lastMovementByPlayerId.delete(rig.playerId);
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
      this.lastMovementByPlayerId.set(actor.id, actor);
      const rig = this.avatarRigById.get(actor.id);
      if (rig) {
        this.applyActorTarget(rig, actor, reducedMotion);
      }
    }
  }

  public clearMovementTargets(reducedMotion = false): void {
    this.lastMovementByPlayerId.clear();
    for (const rig of this.avatarRigs) {
      rig.targetX = rig.seatX;
      rig.targetZ = rig.seatZ;
      rig.targetYaw = rig.seatYaw;
      rig.pose = 'seated';
      rig.speed = 0;
      if (reducedMotion) this.snapRigToTarget(rig);
    }
  }

  /**
   * Updates smooth position/yaw interpolation, pose visibility (seated vs standing/walking),
   * and restrained idle head/candle animations inside the existing Three.js render loop.
   * Zero allocations per frame.
   */
  public animateMovement(
    dtSec: number,
    elapsedSec: number,
    paused: boolean,
    reducedMotion: boolean
  ): void {
    if (paused) return;

    if (reducedMotion) {
      for (const rig of this.avatarRigs) {
        this.snapRigToTarget(rig);
        rig.headGroup.rotation.y = 0;
      }
      return;
    }

    const posLambda = 6.5;
    const yawLambda = 8.0;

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
        if (exile.pose === 'walking' && !reducedMotion) {
          const strideSpeed = Math.max(0.8, Math.min(2.8, exile.speed || 2.2));
          rig.walkPhase += dtSec * (4.6 * strideSpeed);
          const swing = Math.sin(rig.walkPhase) * 0.28 * Math.min(1, strideSpeed / 1.4);
          this.applyPoseGeometry(rig, 'walking', swing);
          rig.group.position.y = groundY + Math.abs(Math.sin(rig.walkPhase)) * 0.025;
        } else {
          rig.walkPhase = 0;
          this.applyPoseGeometry(rig, exile.pose, 0);
          rig.group.position.y = groundY;
        }
        rig.headGroup.rotation.y = 0;
        continue;
      }

      if (rig.isEliminated && this.activeZone !== 'ghost_realm') {
        // Eliminated players outside Ghost Realm (or in Game Over wrap-up) stay seated and still at their chair
        rig.group.position.set(rig.seatX, rig.seatY, rig.seatZ);
        rig.group.rotation.set(0, rig.seatYaw, 0);
        this.applyPoseGeometry(rig, 'seated', 0);
        continue;
      }

      if (this.activeZone === 'bedroom' && rig.pose === 'sleeping') {
        rig.walkPhase = 0;
        const breath = Math.sin(elapsedSec * 1.45 + rig.phaseOffset) * 0.012;
        rig.group.position.set(
          BEDROOM_BED_ANCHOR.x,
          BED_MATTRESS_TOP_Y + 0.16 + breath,
          BEDROOM_BED_ANCHOR.z - 0.85
        );
        // Supine pitch so torso & head rest squarely on north pillows and feet extend south
        rig.group.rotation.set(Math.PI / 2, 0, 0);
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
        rig.group.position.x = THREE.MathUtils.damp(
          rig.group.position.x,
          rig.targetX,
          posLambda,
          dtSec
        );
        rig.group.position.z = THREE.MathUtils.damp(
          rig.group.position.z,
          rig.targetZ,
          posLambda,
          dtSec
        );
        const yawDelta = normalizeAngleDelta(rig.targetYaw - rig.group.rotation.y);
        rig.group.rotation.y += yawDelta * (1 - Math.exp(-yawLambda * dtSec));
      }

      const distToTarget = Math.hypot(
        rig.targetX - rig.group.position.x,
        rig.targetZ - rig.group.position.z
      );
      const isMoving =
        (rig.pose === 'walking' && rig.speed > 0.08) || distToTarget > 0.08;
      const effectivePose: MovementPose = isMoving
        ? 'walking'
        : this.activeZone === 'foyer' || this.activeZone === 'bedroom' || inGhostRealm
          ? 'standing'
          : rig.pose;

      if (effectivePose === 'walking') {
        const strideSpeed = Math.max(0.5, Math.min(2.8, rig.speed || 1.4));
        rig.walkPhase += dtSec * (4.6 * strideSpeed);
        const swing = Math.sin(rig.walkPhase) * (inGhostRealm ? 0.18 : 0.28) * Math.min(1, strideSpeed / 1.4);
        this.applyPoseGeometry(rig, 'walking', swing);
        rig.group.position.y = groundY + (inGhostRealm ? 0 : Math.abs(Math.sin(rig.walkPhase)) * 0.025);
      } else if (effectivePose === 'standing') {
        rig.walkPhase = 0;
        this.applyPoseGeometry(rig, 'standing', 0);
        rig.group.position.y = groundY;
      } else {
        rig.walkPhase = 0;
        this.applyPoseGeometry(rig, 'seated', 0);
        rig.group.position.y = groundY;
      }

      // Subtle public-only idle head breathing (never leaks roles or actions)
      rig.headGroup.rotation.y =
        Math.sin(elapsedSec * 0.75 + rig.phaseOffset) * (effectivePose === 'walking' ? 0.03 : 0.065);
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

    rig.targetX = actor.x;
    rig.targetZ = actor.z;
    rig.targetYaw = actor.yaw;
    rig.pose = actor.pose;
    rig.speed = actor.speed;

    if (reducedMotion) {
      this.snapRigToTarget(rig);
    }
  }

  private snapRigToTarget(rig: AvatarRig): void {
    if (this.activeZone === 'bedroom' && rig.pose === 'sleeping' && !rig.isEliminated) {
      rig.group.position.set(
        BEDROOM_BED_ANCHOR.x,
        BED_MATTRESS_TOP_Y + 0.16,
        BEDROOM_BED_ANCHOR.z - 0.85
      );
      rig.group.rotation.set(Math.PI / 2, 0, 0);
      rig.walkPhase = 0;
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
    // Clear previous hierarchies without disposing shared pool geometries/materials
    this.chairsRoot.clear();
    this.avatarsRoot.clear();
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
    this.chairRigs = [];
    this.avatarRigs = [];
    this.avatarRigById.clear();
    this.lastMovementByPlayerId.clear();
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
