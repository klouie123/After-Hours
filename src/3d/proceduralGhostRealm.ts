import * as THREE from 'three';
import {
  GHOST_REALM_HALF_DEPTH,
  GHOST_REALM_HALF_WIDTH,
  GHOST_REALM_OBSTACLES,
} from '../../shared/manorMovement.ts';
import type { CandleFlameHandle } from './proceduralManor.ts';

export interface ProceduralGhostRealmHandle {
  root: THREE.Group;
  hemiLight: THREE.HemisphereLight;
  moonKeyLight: THREE.DirectionalLight;
  basinGlowLight: THREE.PointLight;
  wispMat: THREE.MeshBasicMaterial;
  flames: CandleFlameHandle[];
  setShadowsEnabled: (enabled: boolean) => void;
}

function createGhostFloorTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.fillStyle = '#0e1422';
    ctx.fillRect(0, 0, 256, 256);

    const tile = 64;
    for (let y = 0; y < 256; y += tile) {
      for (let x = 0; x < 256; x += tile) {
        const checker = ((x / tile) + (y / tile)) % 2 === 0;
        ctx.fillStyle = checker ? '#12192b' : '#162033';
        ctx.fillRect(x + 2, y + 2, tile - 4, tile - 4);
      }
    }
    ctx.strokeStyle = 'rgba(72, 108, 152, 0.24)';
    ctx.lineWidth = 2;
    for (let i = 0; i <= 256; i += tile) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 256);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(256, i);
      ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(5, 5);
    tex.needsUpdate = true;
    return tex;
  } catch {
    return null;
  }
}

function addWispFlame(
  parent: THREE.Object3D,
  flames: CandleFlameHandle[],
  wispMat: THREE.MeshBasicMaterial,
  x: number,
  y: number,
  z: number,
  scale = 1,
  phaseOffset = 0
): void {
  const mesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.085 * scale, 0), wispMat);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  flames.push({
    mesh,
    baseY: y,
    baseScaleY: 1,
    phaseOffset,
  });
}

/**
 * Procedural 3D Ghost Realm Moonlit Cloister Sanctuary (Stage 7E-1 Foundation).
 * - Footprints match `GHOST_REALM_OBSTACLES` and `GHOST_REALM_HALF_WIDTH`/`GHOST_REALM_HALF_DEPTH` 1:1.
 * - Uses strictly 3 real-time lights (`<= 4` Stage 7E budget).
 * - Deliberately omits Stage 7E-2 evidence shrines, progress gauges, or interactive clue props.
 */
export function buildProceduralGhostRealm(options: {
  shadowsEnabled: boolean;
  shadowMapSize: number;
}): ProceduralGhostRealmHandle {
  const { shadowsEnabled, shadowMapSize } = options;
  const root = new THREE.Group();
  root.name = 'ProceduralGhostRealm';
  root.visible = false;

  const flames: CandleFlameHandle[] = [];
  const shadowCasters: THREE.Object3D[] = [];
  const shadowReceivers: THREE.Object3D[] = [];
  const trackCast = <T extends THREE.Object3D>(obj: T): T => {
    obj.castShadow = shadowsEnabled;
    shadowCasters.push(obj);
    return obj;
  };
  const trackReceive = <T extends THREE.Object3D>(obj: T): T => {
    obj.receiveShadow = shadowsEnabled;
    shadowReceivers.push(obj);
    return obj;
  };

  const floorTex = createGhostFloorTexture();
  const floorMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: floorTex ?? undefined,
    roughness: 0.72,
    metalness: 0.14,
  });
  if (!floorTex) {
    floorMat.color.setHex(0x131b2b);
  }

  const slateStoneMat = new THREE.MeshStandardMaterial({
    color: 0x20293a,
    roughness: 0.85,
    metalness: 0.12,
    flatShading: true,
  });
  const wallStoneMat = new THREE.MeshStandardMaterial({
    color: 0x161d2b,
    roughness: 0.9,
    metalness: 0.08,
  });
  const trimSilverMat = new THREE.MeshStandardMaterial({
    color: 0x5c7496,
    roughness: 0.45,
    metalness: 0.52,
  });
  const waterPoolMat = new THREE.MeshStandardMaterial({
    color: 0x2d4e70,
    emissive: 0x1b3754,
    emissiveIntensity: 0.62,
    roughness: 0.18,
    metalness: 0.4,
  });
  const wispMat = new THREE.MeshBasicMaterial({
    color: 0x9bd0ff,
  });

  // 1. Courtyard stone floor
  const floor = trackReceive(
    new THREE.Mesh(
      new THREE.PlaneGeometry(GHOST_REALM_HALF_WIDTH * 2, GHOST_REALM_HALF_DEPTH * 2),
      floorMat
    )
  );
  floor.rotation.x = -Math.PI / 2;
  root.add(floor);

  // Subtle concentric moonlit floor ring
  const floorRing = new THREE.Mesh(new THREE.RingGeometry(2.35, 2.52, 48), trimSilverMat);
  floorRing.rotation.x = -Math.PI / 2;
  floorRing.position.y = 0.01;
  root.add(floorRing);

  // 2. Perimeter low gothic parapet walls + tall shadowed arched walls
  const wallH = 6.2;
  const northWall = trackReceive(
    new THREE.Mesh(new THREE.BoxGeometry(GHOST_REALM_HALF_WIDTH * 2 + 0.6, wallH, 0.55), wallStoneMat)
  );
  northWall.position.set(0, wallH / 2, -GHOST_REALM_HALF_DEPTH - 0.15);
  root.add(northWall);

  const westWall = trackReceive(
    new THREE.Mesh(new THREE.BoxGeometry(0.55, wallH, GHOST_REALM_HALF_DEPTH * 2 + 0.6), wallStoneMat)
  );
  westWall.position.set(-GHOST_REALM_HALF_WIDTH - 0.15, wallH / 2, 0);
  root.add(westWall);

  const eastWall = trackReceive(
    new THREE.Mesh(new THREE.BoxGeometry(0.55, wallH, GHOST_REALM_HALF_DEPTH * 2 + 0.6), wallStoneMat)
  );
  eastWall.position.set(GHOST_REALM_HALF_WIDTH + 0.15, wallH / 2, 0);
  root.add(eastWall);

  // Low south balustrade so camera framing never gets clipped by a tall south wall
  const southParapet = trackReceive(
    new THREE.Mesh(new THREE.BoxGeometry(GHOST_REALM_HALF_WIDTH * 2 + 0.6, 1.05, 0.5), wallStoneMat)
  );
  southParapet.position.set(0, 0.525, GHOST_REALM_HALF_DEPTH + 0.15);
  root.add(southParapet);

  // Tall gothic arched moonlit windows on the north cloister wall
  const windowGlassMat = new THREE.MeshStandardMaterial({
    color: 0x3b5880,
    emissive: 0x2c4b75,
    emissiveIntensity: 0.9,
    roughness: 0.25,
    metalness: 0.2,
  });
  for (const wx of [-5.2, 0, 5.2]) {
    const frame = new THREE.Mesh(new THREE.BoxGeometry(2.1, 4.1, 0.22), trimSilverMat);
    frame.position.set(wx, 3.3, -GHOST_REALM_HALF_DEPTH + 0.14);
    root.add(frame);

    const glass = new THREE.Mesh(new THREE.PlaneGeometry(1.72, 3.65), windowGlassMat);
    glass.position.set(wx, 3.3, -GHOST_REALM_HALF_DEPTH + 0.27);
    root.add(glass);
  }

  // 3. Obstacles matching `GHOST_REALM_OBSTACLES` 1:1
  for (const obs of GHOST_REALM_OBSTACLES) {
    const width = obs.maxX - obs.minX;
    const depth = obs.maxZ - obs.minZ;
    const cx = (obs.minX + obs.maxX) * 0.5;
    const cz = (obs.minZ + obs.maxZ) * 0.5;

    if (obs.id === 'central_basin') {
      const curb = trackCast(
        trackReceive(new THREE.Mesh(new THREE.BoxGeometry(width, 0.52, depth), slateStoneMat))
      );
      curb.position.set(cx, 0.26, cz);
      root.add(curb);

      const trim = new THREE.Mesh(new THREE.BoxGeometry(width + 0.12, 0.1, depth + 0.12), trimSilverMat);
      trim.position.set(cx, 0.55, cz);
      root.add(trim);

      const water = new THREE.Mesh(new THREE.PlaneGeometry(width - 0.36, depth - 0.36), waterPoolMat);
      water.rotation.x = -Math.PI / 2;
      water.position.set(cx, 0.57, cz);
      root.add(water);

      const lanternBase = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.58, 6), trimSilverMat);
      lanternBase.position.set(cx, 0.82, cz);
      root.add(lanternBase);
      addWispFlame(root, flames, wispMat, cx, 1.32, cz, 1.55, 0.2);
    } else if (obs.id.startsWith('pillar_')) {
      const base = trackCast(
        trackReceive(new THREE.Mesh(new THREE.BoxGeometry(width, 0.45, depth), slateStoneMat))
      );
      base.position.set(cx, 0.225, cz);
      root.add(base);

      const shaft = trackCast(
        trackReceive(
          new THREE.Mesh(
            new THREE.CylinderGeometry(Math.min(width, depth) * 0.38, Math.min(width, depth) * 0.43, obs.height - 0.65, 8),
            slateStoneMat
          )
        )
      );
      shaft.position.set(cx, 0.45 + (obs.height - 0.65) * 0.5, cz);
      root.add(shaft);

      const sconceRing = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.16, 0.12, 6), trimSilverMat);
      sconceRing.position.set(cx * 0.85, 2.25, cz * 0.85);
      root.add(sconceRing);
      addWispFlame(root, flames, wispMat, cx * 0.85, 2.45, cz * 0.85, 0.9, cx + cz);
    } else {
      const plinth = trackCast(
        trackReceive(new THREE.Mesh(new THREE.BoxGeometry(width, obs.height, depth), slateStoneMat))
      );
      plinth.position.set(cx, obs.height * 0.5, cz);
      root.add(plinth);

      const cap = new THREE.Mesh(
        new THREE.BoxGeometry(width + 0.12, 0.12, depth + 0.12),
        trimSilverMat
      );
      cap.position.set(cx, obs.height + 0.06, cz);
      root.add(cap);
      addWispFlame(root, flames, wispMat, cx, obs.height + 0.36, cz, 1.0, cx * 0.7);
    }
  }

  // 4. Strictly 3 real-time lights (<= 4 limit)
  const hemiLight = new THREE.HemisphereLight(0x4d6b99, 0x101522, 0.68);
  root.add(hemiLight);

  const moonKeyLight = new THREE.DirectionalLight(0x9dc2f0, 1.18);
  moonKeyLight.position.set(-4.5, 11.5, -5.5);
  moonKeyLight.castShadow = shadowsEnabled;
  moonKeyLight.shadow.mapSize.set(shadowMapSize, shadowMapSize);
  moonKeyLight.shadow.camera.near = 2;
  moonKeyLight.shadow.camera.far = 28;
  moonKeyLight.shadow.camera.left = -10;
  moonKeyLight.shadow.camera.right = 10;
  moonKeyLight.shadow.camera.top = 10;
  moonKeyLight.shadow.camera.bottom = -10;
  moonKeyLight.shadow.bias = -0.0005;
  root.add(moonKeyLight);

  const basinGlowLight = new THREE.PointLight(0x76b2f0, 1.95, 16, 1.6);
  basinGlowLight.position.set(0, 1.65, 0);
  root.add(basinGlowLight);

  const setShadowsEnabled = (enabled: boolean): void => {
    moonKeyLight.castShadow = enabled;
    for (const c of shadowCasters) c.castShadow = enabled;
    for (const r of shadowReceivers) r.receiveShadow = enabled;
  };

  return {
    root,
    hemiLight,
    moonKeyLight,
    basinGlowLight,
    wispMat,
    flames,
    setShadowsEnabled,
  };
}
