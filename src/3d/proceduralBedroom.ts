import * as THREE from 'three';
import {
  BED_MATTRESS_TOP_Y,
  BEDROOM_HALF_DEPTH,
  BEDROOM_HALF_WIDTH,
} from '../../shared/manorMovement.ts';
import type { CandleFlameHandle } from './proceduralManor.ts';

export interface ProceduralBedroomHandle {
  root: THREE.Group;
  candleLight: THREE.PointLight;
  hearthLight: THREE.PointLight;
  keyLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  flameMat: THREE.MeshBasicMaterial;
  flames: CandleFlameHandle[];
  setShadowsEnabled: (enabled: boolean) => void;
}

function createBedroomFloorTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.fillStyle = '#241b16';
    ctx.fillRect(0, 0, 256, 256);

    const plankH = 32;
    for (let row = 0; row < 8; row++) {
      const y = row * plankH;
      const offset = (row % 2) * 48;
      for (let x = -offset; x < 256; x += 96) {
        const shade = (row + Math.floor((x + 96) / 96)) % 2 === 0 ? '#2b201a' : '#211813';
        ctx.fillStyle = shade;
        ctx.fillRect(x + 1, y + 1, 94, plankH - 2);
      }
      ctx.strokeStyle = 'rgba(10, 7, 5, 0.72)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(256, y);
      ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(4, 4);
    tex.needsUpdate = true;
    return tex;
  } catch {
    return null;
  }
}

function addFlame(
  parent: THREE.Object3D,
  flames: CandleFlameHandle[],
  flameMat: THREE.MeshBasicMaterial,
  x: number,
  y: number,
  z: number,
  scale = 1,
  phaseOffset = 0
): void {
  const mesh = new THREE.Mesh(new THREE.ConeGeometry(0.036 * scale, 0.13 * scale, 6), flameMat);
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
 * Single reusable gothic private bedroom template centered at local origin `(0, 0, 0)`.
 * Every furniture footprint matches `BEDROOM_OBSTACLES` and `BEDROOM_BED_ANCHOR` 1:1.
 * Rendered ONLY for the active living owner inside their own private bedroom — zero GPU waste.
 */
export function buildProceduralPrivateBedroom(options: {
  shadowsEnabled: boolean;
  shadowMapSize: number;
}): ProceduralBedroomHandle {
  const { shadowsEnabled, shadowMapSize } = options;
  const root = new THREE.Group();
  root.name = 'ProceduralPrivateBedroom';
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

  // Materials
  const floorTex = createBedroomFloorTexture();
  const floorMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: floorTex ?? undefined,
    roughness: 0.78,
    metalness: 0.05,
  });
  if (!floorTex) {
    floorMat.color.setHex(0x281e18);
  }
  const wallMat = new THREE.MeshStandardMaterial({
    color: 0x26242d,
    roughness: 0.9,
    metalness: 0.04,
  });
  const wainscotMat = new THREE.MeshStandardMaterial({
    color: 0x1d1613,
    roughness: 0.75,
    metalness: 0.06,
  });
  const stoneMat = new THREE.MeshStandardMaterial({
    color: 0x353540,
    roughness: 0.88,
    metalness: 0.08,
    flatShading: true,
  });
  const darkWoodMat = new THREE.MeshStandardMaterial({
    color: 0x2c1d16,
    roughness: 0.65,
    metalness: 0.08,
    flatShading: true,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xb78b4b,
    roughness: 0.36,
    metalness: 0.78,
  });
  const rugMat = new THREE.MeshStandardMaterial({
    color: 0x4b242a,
    roughness: 0.95,
    metalness: 0.02,
  });
  const rugTrimMat = new THREE.MeshStandardMaterial({
    color: 0x8f6b3a,
    roughness: 0.82,
    metalness: 0.15,
  });
  const linenMat = new THREE.MeshStandardMaterial({
    color: 0xcfc7b8,
    roughness: 0.92,
    metalness: 0.01,
  });
  const duvetMat = new THREE.MeshStandardMaterial({
    color: 0x3d2430,
    roughness: 0.9,
    metalness: 0.03,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x496182,
    emissive: 0x3b5984,
    emissiveIntensity: 0.95,
    roughness: 0.25,
    metalness: 0.1,
  });
  const waxMat = new THREE.MeshStandardMaterial({
    color: 0xe6dac2,
    roughness: 0.72,
    metalness: 0.02,
  });
  const emberMat = new THREE.MeshStandardMaterial({
    color: 0xd96629,
    emissive: 0xe0591b,
    emissiveIntensity: 1.4,
    roughness: 0.9,
  });
  const flameMat = new THREE.MeshBasicMaterial({ color: 0xffd27d });

  // --- Shell: Floor, Wainscoted Walls, Ceiling Trim ---
  const width = BEDROOM_HALF_WIDTH * 2;
  const depth = BEDROOM_HALF_DEPTH * 2;
  const wallH = 4.2;

  const floor = trackReceive(new THREE.Mesh(new THREE.PlaneGeometry(width, depth), floorMat));
  floor.rotation.x = -Math.PI / 2;
  root.add(floor);

  // North, West, East, and low South parapet walls (keeping south camera sightline open)
  const northWall = trackReceive(new THREE.Mesh(new THREE.BoxGeometry(width + 0.3, wallH, 0.26), wallMat));
  northWall.position.set(0, wallH / 2, -BEDROOM_HALF_DEPTH - 0.1);
  root.add(northWall);

  const westWall = trackReceive(new THREE.Mesh(new THREE.BoxGeometry(0.26, wallH, depth + 0.3), wallMat));
  westWall.position.set(-BEDROOM_HALF_WIDTH - 0.1, wallH / 2, 0);
  root.add(westWall);

  const eastWall = trackReceive(new THREE.Mesh(new THREE.BoxGeometry(0.26, wallH, depth + 0.3), wallMat));
  eastWall.position.set(BEDROOM_HALF_WIDTH + 0.1, wallH / 2, 0);
  root.add(eastWall);

  // Low south dado trim so the 3/4 camera looks cleanly into the room
  const southTrim = trackReceive(new THREE.Mesh(new THREE.BoxGeometry(width + 0.3, 0.42, 0.24), wainscotMat));
  southTrim.position.set(0, 0.21, BEDROOM_HALF_DEPTH + 0.1);
  root.add(southTrim);

  // Wood wainscoting panels around interior perimeter
  const northWainscot = new THREE.Mesh(new THREE.BoxGeometry(width, 1.05, 0.08), wainscotMat);
  northWainscot.position.set(0, 0.525, -BEDROOM_HALF_DEPTH + 0.05);
  const westWainscot = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.05, depth), wainscotMat);
  westWainscot.position.set(-BEDROOM_HALF_WIDTH + 0.05, 0.525, 0);
  const eastWainscot = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.05, depth), wainscotMat);
  eastWainscot.position.set(BEDROOM_HALF_WIDTH - 0.05, 0.525, 0);
  root.add(northWainscot, westWainscot, eastWainscot);

  // Woven gothic center rug beneath walking/spawn zone
  const rugBorder = trackReceive(new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.02, 3.2), rugTrimMat));
  rugBorder.position.set(0, 0.01, 0.85);
  const rugBody = trackReceive(new THREE.Mesh(new THREE.BoxGeometry(4.0, 0.025, 2.8), rugMat));
  rugBody.position.set(0, 0.015, 0.85);
  root.add(rugBorder, rugBody);

  // Arched Moonlit Window on north-west & north-east flanks
  for (const side of [-1, 1] as const) {
    const winGroup = new THREE.Group();
    winGroup.position.set(side * 3.15, 2.35, -BEDROOM_HALF_DEPTH + 0.08);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(1.45, 2.05, 0.12), darkWoodMat);
    const pane = new THREE.Mesh(new THREE.BoxGeometry(1.18, 1.78, 0.06), glassMat);
    pane.position.z = 0.04;
    const mullionV = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.82, 0.1), darkWoodMat);
    mullionV.position.z = 0.07;
    const mullionH = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.08, 0.1), darkWoodMat);
    mullionH.position.set(0, 0.15, 0.07);
    const sill = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.14, 0.24), stoneMat);
    sill.position.set(0, -1.04, 0.08);
    winGroup.add(frame, pane, mullionV, mullionH, sill);
    root.add(winGroup);
  }

  // --- Four-Poster Gothic Bed (footprint: x [-1.35, 1.35], z [-4.25, -1.65]) ---
  const bed = new THREE.Group();
  bed.name = 'BedroomBed';
  bed.position.set(0, 0, -2.95);

  // Bed frame base
  const frameBase = trackCast(trackReceive(new THREE.Mesh(new THREE.BoxGeometry(2.62, 0.34, 2.52), darkWoodMat)));
  frameBase.position.set(0, 0.17, 0);
  bed.add(frameBase);

  // Mattress: top sits EXACTLY at BED_MATTRESS_TOP_Y (0.62)
  const mattressH = Math.max(0.18, BED_MATTRESS_TOP_Y - 0.34);
  const mattress = trackReceive(new THREE.Mesh(new THREE.BoxGeometry(2.42, mattressH, 2.34), linenMat));
  mattress.position.set(0, 0.34 + mattressH / 2, 0);
  bed.add(mattress);

  // Draped duvet over lower portion of bed so sleeping head/chest remain clearly visible
  const duvet = trackReceive(new THREE.Mesh(new THREE.BoxGeometry(2.48, 0.09, 1.08), duvetMat));
  duvet.position.set(0, BED_MATTRESS_TOP_Y + 0.045, 0.62);
  bed.add(duvet);

  // Folded brass trim strip at edge of blanket
  const duvetTrim = new THREE.Mesh(new THREE.BoxGeometry(2.49, 0.04, 0.16), rugTrimMat);
  duvetTrim.position.set(0, BED_MATTRESS_TOP_Y + 0.08, 0.08);
  bed.add(duvetTrim);

  // Two plush pillows at north head end (matching BEDROOM_BED_ANCHOR.pillowZ = -3.72)
  for (const px of [-0.55, 0.55]) {
    const pillow = trackCast(new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.14, 0.44), linenMat));
    pillow.position.set(px, BED_MATTRESS_TOP_Y + 0.07, -0.78);
    pillow.rotation.x = 0.08;
    bed.add(pillow);
  }

  // Carved headboard against north wall
  const headboard = trackCast(new THREE.Mesh(new THREE.BoxGeometry(2.68, 1.55, 0.18), darkWoodMat));
  headboard.position.set(0, 0.92, -1.2);
  bed.add(headboard);

  // Four corner posts + subtle antique brass finials + canopy beams
  const postCoords: Array<[number, number]> = [
    [-1.24, -1.16],
    [1.24, -1.16],
    [-1.24, 1.16],
    [1.24, 1.16],
  ];
  for (const [px, pz] of postCoords) {
    const post = trackCast(new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.28, 0.14), darkWoodMat));
    post.position.set(px, 1.14, pz);
    const finial = new THREE.Mesh(new THREE.OctahedronGeometry(0.09, 0), brassMat);
    finial.position.set(px, 2.34, pz);
    bed.add(post, finial);
  }
  const railW1 = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.09, 0.09), darkWoodMat);
  railW1.position.set(0, 2.22, -1.16);
  const railW2 = railW1.clone();
  railW2.position.z = 1.16;
  const railL1 = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 2.4), darkWoodMat);
  railL1.position.set(-1.24, 2.22, 0);
  const railL2 = railL1.clone();
  railL2.position.x = 1.24;
  bed.add(railW1, railW2, railL1, railL2);
  root.add(bed);

  // --- Matching Bedside Nightstands + Candles (x [-2.35,-1.55] and [1.55,2.35], z [-4.1,-3.25]) ---
  for (const side of [-1, 1] as const) {
    const ns = new THREE.Group();
    ns.position.set(side * 1.95, 0, -3.68);
    const body = trackCast(trackReceive(new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.66, 0.78), darkWoodMat)));
    body.position.set(0, 0.33, 0);
    const top = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.06, 0.84), stoneMat);
    top.position.set(0, 0.69, 0);
    const holder = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 0.08, 8), brassMat);
    holder.position.set(0, 0.76, 0);
    const candle = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, 0.24, 8), waxMat);
    candle.position.set(0, 0.9, 0);
    ns.add(body, top, holder, candle);
    addFlame(ns, flames, flameMat, 0, 1.07, 0, 0.95, side > 0 ? 1.7 : 0.4);
    root.add(ns);
  }

  // --- Carved Wardrobe on West Wall (x [-5.1,-4.05], z [-1.25,1.35]) ---
  const wardrobe = new THREE.Group();
  wardrobe.position.set(-4.58, 0, 0.05);
  const wBody = trackCast(trackReceive(new THREE.Mesh(new THREE.BoxGeometry(0.98, 2.32, 2.48), darkWoodMat)));
  wBody.position.set(0, 1.16, 0);
  const wCrown = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.14, 2.6), darkWoodMat);
  wCrown.position.set(0, 2.39, 0);
  const wHandleL = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 8), brassMat);
  wHandleL.position.set(0.52, 1.15, -0.14);
  const wHandleR = wHandleL.clone();
  wHandleR.position.z = 0.14;
  wardrobe.add(wBody, wCrown, wHandleL, wHandleR);
  root.add(wardrobe);

  // --- Writing Desk & Stool on East Wall (x [3.65,5.05], z [-1.1,1.2]) ---
  const desk = new THREE.Group();
  desk.position.set(4.35, 0, 0.05);
  const deskTop = trackCast(trackReceive(new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.08, 2.15), darkWoodMat)));
  deskTop.position.set(0, 0.78, 0);
  for (const [lx, lz] of [
    [-0.5, -0.95],
    [0.5, -0.95],
    [-0.5, 0.95],
    [0.5, 0.95],
  ]) {
    const leg = trackCast(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.76, 0.1), darkWoodMat));
    leg.position.set(lx, 0.38, lz);
    desk.add(leg);
  }
  const parchment = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.015, 0.48), linenMat);
  parchment.position.set(-0.08, 0.83, -0.15);
  const inkwell = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.09, 8), brassMat);
  inkwell.position.set(0.18, 0.86, -0.35);
  const candle2 = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.22, 8), waxMat);
  candle2.position.set(0.28, 0.93, 0.52);
  addFlame(desk, flames, flameMat, 0.28, 1.09, 0.52, 0.85, 2.6);
  desk.add(deskTop, parchment, inkwell, candle2);
  root.add(desk);

  // --- Hope Chest in South-West Corner (x [-4.25,-2.35], z [3.15,4.15]) ---
  const chest = new THREE.Group();
  chest.position.set(-3.3, 0, 3.65);
  const cBody = trackCast(trackReceive(new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.56, 0.88), darkWoodMat)));
  cBody.position.set(0, 0.28, 0);
  const cLid = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.14, 0.92), wainscotMat);
  cLid.position.set(0, 0.62, 0);
  const cLock = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.2, 0.06), brassMat);
  cLock.position.set(0, 0.54, -0.45);
  chest.add(cBody, cLid, cLock);
  root.add(chest);

  // --- Private Stone Hearth in South-East Corner (x [2.15,4.15], z [3.35,4.45]) ---
  const hearth = new THREE.Group();
  hearth.position.set(3.15, 0, 3.9);
  const hMantel = trackCast(trackReceive(new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.95, 0.98), stoneMat)));
  hMantel.position.set(0, 0.975, 0);
  const hFirebox = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.72, 0.16), new THREE.MeshBasicMaterial({ color: 0x160d0a }));
  hFirebox.position.set(0, 0.44, -0.45);
  const hEmbers = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.16, 0.28), emberMat);
  hEmbers.position.set(0, 0.16, -0.38);
  addFlame(hearth, flames, flameMat, -0.18, 0.34, -0.38, 1.65, 0.9);
  addFlame(hearth, flames, flameMat, 0.16, 0.32, -0.38, 1.35, 3.1);
  const hShelf = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.16, 1.12), darkWoodMat);
  hShelf.position.set(0, 2.02, 0);
  hearth.add(hMantel, hFirebox, hEmbers, hShelf);
  root.add(hearth);

  // --- Lighting Rig (4 lights max for crisp mobile WebGL performance) ---
  const hemiLight = new THREE.HemisphereLight(0x4c6282, 0x211815, 0.65);
  const keyLight = new THREE.DirectionalLight(0x88a8dc, 1.05);
  keyLight.position.set(-4.5, 6.2, -3.5);
  if (shadowsEnabled) {
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(shadowMapSize, shadowMapSize);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 22;
    keyLight.shadow.camera.left = -7;
    keyLight.shadow.camera.right = 7;
    keyLight.shadow.camera.top = 7;
    keyLight.shadow.camera.bottom = -7;
  }

  const candleLight = new THREE.PointLight(0xffb86c, 1.85, 8.5, 1.6);
  candleLight.position.set(0, 1.65, -3.35);

  const hearthLight = new THREE.PointLight(0xff8e47, 1.45, 7.5, 1.7);
  hearthLight.position.set(2.85, 0.95, 2.9);

  root.add(hemiLight, keyLight, candleLight, hearthLight);

  const setShadowsEnabled = (enabled: boolean) => {
    keyLight.castShadow = enabled;
    for (const c of shadowCasters) c.castShadow = enabled;
    for (const r of shadowReceivers) r.receiveShadow = enabled;
  };

  return {
    root,
    candleLight,
    hearthLight,
    keyLight,
    hemiLight,
    flameMat,
    flames,
    setShadowsEnabled,
  };
}
