import * as THREE from 'three';
import type { AvatarId } from '../../shared/types.ts';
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

export interface CouncilCharacterRig {
  group: THREE.Group;
  headGroup: THREE.Group;
  readyFlame: THREE.Mesh | null;
  playerId: string;
  phaseOffset: number;
}

export class CouncilCharacterManager {
  public readonly root = new THREE.Group();
  private rigs: CouncilCharacterRig[] = [];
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
  private readonly mantleGeo = new THREE.CylinderGeometry(0.24, 0.29, 0.16, 7);
  private readonly armGeo = new THREE.CylinderGeometry(0.055, 0.05, 0.34, 6);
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
  private shadowsEnabled = false;

  constructor(shadowsEnabled = false) {
    this.root.name = 'CouncilCharacters';
    this.shadowsEnabled = shadowsEnabled;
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
    return this.rigs.length;
  }

  public getRigs(): readonly CouncilCharacterRig[] {
    return this.rigs;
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
    }

    if (reducedMotion) {
      for (const rig of this.rigs) {
        rig.headGroup.rotation.y = 0;
      }
    }

    return transforms[0]?.seatRadius ?? 3.25;
  }

  public animateIdle(elapsedSec: number, paused: boolean, reducedMotion: boolean): void {
    if (paused || reducedMotion) return;
    for (const rig of this.rigs) {
      if (rig.headGroup.userData.isEliminated) continue;
      rig.headGroup.rotation.y = Math.sin(elapsedSec * 0.75 + rig.phaseOffset) * 0.065;
      if (rig.readyFlame) {
        rig.readyFlame.scale.y = 1 + Math.sin(elapsedSec * 5.2 + rig.phaseOffset) * 0.08;
      }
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
    // Clear previous group hierarchy without disposing shared pool geometries/materials
    this.root.clear();
    this.rigs = [];

    ordered.forEach((player, idx) => {
      const seat = transforms[idx];
      if (!seat) return;

      const seatGroup = new THREE.Group();
      seatGroup.name = `CouncilSeat_${idx}`;
      seatGroup.position.set(seat.x, seat.y, seat.z);
      seatGroup.rotation.y = seat.yaw;

      // 1. Gothic Council Chair (grounded at local y = 0)
      const chair = new THREE.Group();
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
        chair.add(leg);
      }

      const seatCushion = new THREE.Mesh(this.chairSeatGeo, this.chairLeatherMat);
      seatCushion.position.set(0, 0.46, 0);
      seatCushion.castShadow = this.shadowsEnabled;
      chair.add(seatCushion);

      const backrest = new THREE.Mesh(this.chairBackGeo, this.chairWoodMat);
      backrest.position.set(0, 0.94, -0.23);
      backrest.castShadow = this.shadowsEnabled;
      chair.add(backrest);

      for (const fx of [-0.21, 0.21]) {
        const finial = new THREE.Mesh(this.finialGeo, this.brassMat);
        finial.position.set(fx, 1.44, -0.23);
        chair.add(finial);
      }
      seatGroup.add(chair);

      // 2. Seated Silhouette Figure (7 composite parts, zero role clues)
      const cloakMat = this.getOrCreateCloakMaterial(player);
      const headMat = player.isAlive ? this.headToneMat : this.headEliminatedMat;

      const lap = new THREE.Mesh(this.lapGeo, cloakMat);
      lap.position.set(0, 0.56, 0.14);
      lap.castShadow = this.shadowsEnabled;
      seatGroup.add(lap);

      const torso = new THREE.Mesh(this.torsoGeo, cloakMat);
      torso.position.set(0, 0.86, -0.02);
      torso.castShadow = this.shadowsEnabled;
      seatGroup.add(torso);

      const mantle = new THREE.Mesh(this.mantleGeo, cloakMat);
      mantle.position.set(0, 1.07, -0.02);
      mantle.castShadow = this.shadowsEnabled;
      seatGroup.add(mantle);

      const clasp = new THREE.Mesh(this.claspGeo, this.brassMat);
      clasp.position.set(0, 1.06, 0.24);
      seatGroup.add(clasp);

      for (const side of [-1, 1]) {
        const arm = new THREE.Mesh(this.armGeo, cloakMat);
        arm.position.set(side * 0.23, 0.78, 0.14);
        arm.rotation.x = 1.05;
        arm.rotation.z = side * -0.18;
        seatGroup.add(arm);
      }

      // Stylized faceted head + public avatar silhouette accent (no facial details)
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
      } else if (accessory === 'brim') {
        const brim = new THREE.Mesh(this.brimGeo, cloakMat);
        brim.position.set(0, 0.16, 0);
        const crown = new THREE.Mesh(this.hatCrownGeo, cloakMat);
        crown.position.set(0, 0.24, 0);
        headGroup.add(brim, crown);
      } else if (accessory === 'crownlet') {
        const band = new THREE.Mesh(this.crownletGeo, this.brassMat);
        band.position.set(0, 0.18, 0);
        headGroup.add(band);
      } else {
        const cowl = new THREE.Mesh(this.cowlGeo, cloakMat);
        cowl.position.set(0, -0.04, 0);
        headGroup.add(cowl);
      }

      seatGroup.add(headGroup);

      // Small public ready-state brass votive candle in front of seat (Lobby only)
      let readyFlame: THREE.Mesh | null = null;
      if (phase === 'LOBBY' && player.isReady && player.isAlive) {
        const cup = new THREE.Mesh(this.teaCupGeo, this.brassMat);
        cup.position.set(0, 0.85, 0.62);
        const wax = new THREE.Mesh(this.teaWaxGeo, this.candleWaxMat);
        wax.position.set(0, 0.89, 0.62);
        readyFlame = new THREE.Mesh(this.teaFlameGeo, this.readyFlameMat);
        readyFlame.position.set(0, 0.96, 0.62);
        seatGroup.add(cup, wax, readyFlame);
      }

      this.root.add(seatGroup);
      this.rigs.push({
        group: seatGroup,
        headGroup,
        readyFlame,
        playerId: player.id,
        phaseOffset: idx * 0.85,
      });
    });
  }

  public dispose(): void {
    this.root.clear();
    this.rigs = [];

    this.chairWoodMat.dispose();
    this.chairLeatherMat.dispose();
    this.brassMat.dispose();
    this.headToneMat.dispose();
    this.headEliminatedMat.dispose();
    this.eliminatedCloakMat.dispose();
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
    this.mantleGeo.dispose();
    this.armGeo.dispose();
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
  }
}
