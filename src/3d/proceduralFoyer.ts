import * as THREE from 'three';
import { FOYER_HALF_DEPTH, FOYER_HALF_WIDTH } from '../../shared/manorMovement.ts';
import type { CandleFlameHandle } from './proceduralManor.ts';

export interface ProceduralFoyerHandle {
  root: THREE.Group;
  fireplaceLight: THREE.PointLight;
  chandelierLight: THREE.PointLight;
  keyLight: THREE.DirectionalLight;
  rimLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  flameMat: THREE.MeshBasicMaterial;
  flames: CandleFlameHandle[];
  setShadowsEnabled: (enabled: boolean) => void;
  setFrontDoorOpen: (openAmount: number) => void;
  getFrontDoorOpen: () => number;
}

function createFoyerFloorTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.fillStyle = '#1d1f26';
    ctx.fillRect(0, 0, 256, 256);

    const tile = 64;
    for (let y = 0; y < 256; y += tile) {
      for (let x = 0; x < 256; x += tile) {
        const isDark = ((x / tile) + (y / tile)) % 2 === 0;
        ctx.fillStyle = isDark ? '#181a21' : '#262933';
        ctx.fillRect(x + 2, y + 2, tile - 4, tile - 4);
      }
    }
    ctx.strokeStyle = 'rgba(10, 11, 15, 0.72)';
    ctx.lineWidth = 3;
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
    tex.repeat.set(6, 5);
    tex.needsUpdate = true;
    return tex;
  } catch {
    return null;
  }
}

function buildGrandStaircase(
  side: -1 | 1,
  stoneMat: THREE.Material,
  darkWoodMat: THREE.Material,
  brassMat: THREE.Material,
  shadowsEnabled: boolean
): THREE.Group {
  const stair = new THREE.Group();
  stair.name = side < 0 ? 'GrandStairWest' : 'GrandStairEast';

  // Position footprints match FOYER_OBSTACLES stair_west_north / stair_east_north
  const centerX = side * 8.5;
  stair.position.set(centerX, 0, -7.0);

  // Solid base plinth beneath stair rise
  const baseBlock = new THREE.Mesh(new THREE.BoxGeometry(4.55, 0.45, 3.15), stoneMat);
  baseBlock.position.set(0, 0.225, 0);
  baseBlock.receiveShadow = shadowsEnabled;
  stair.add(baseBlock);

  // 10 oak steps ascending outward toward upper gallery balcony
  const stepCount = 10;
  const stepGeo = new THREE.BoxGeometry(0.46, 0.28, 2.35);
  for (let i = 0; i < stepCount; i++) {
    const t = i / (stepCount - 1);
    const step = new THREE.Mesh(stepGeo, darkWoodMat);
    const sx = side * (-1.9 + t * 3.8);
    const sy = 0.25 + t * 3.05;
    step.position.set(sx, sy, 0);
    step.castShadow = shadowsEnabled;
    step.receiveShadow = shadowsEnabled;
    stair.add(step);
  }

  // Sloping stone side stringer & upper gallery landing
  const stringerGeo = new THREE.BoxGeometry(4.6, 0.34, 0.24);
  const stringer = new THREE.Mesh(stringerGeo, stoneMat);
  stringer.position.set(0, 1.82, 1.24);
  stringer.rotation.z = side * 0.65;
  stair.add(stringer);

  // Newel post at bottom of staircase with antique brass finial
  const newel = new THREE.Mesh(new THREE.BoxGeometry(0.32, 1.28, 0.32), stoneMat);
  newel.position.set(side * -2.05, 0.64, 1.28);
  const finial = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), brassMat);
  finial.position.set(side * -2.05, 1.4, 1.28);
  stair.add(newel, finial);

  // Balustrade rail angled up beside stairs
  const rail = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.1, 0.14), brassMat);
  rail.position.set(0, 2.55, 1.24);
  rail.rotation.z = side * 0.65;
  stair.add(rail);

  return stair;
}

function buildSofaGroup(
  woodMat: THREE.Material,
  velvetMat: THREE.Material,
  brassMat: THREE.Material,
  shadowsEnabled: boolean
): THREE.Group {
  const sofa = new THREE.Group();
  const base = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.24, 1.04), woodMat);
  base.position.y = 0.16;
  base.castShadow = shadowsEnabled;

  const cushion = new THREE.Mesh(new THREE.BoxGeometry(2.64, 0.24, 0.88), velvetMat);
  cushion.position.set(0, 0.38, 0.04);
  cushion.castShadow = shadowsEnabled;

  const back = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.62, 0.2), velvetMat);
  back.position.set(0, 0.68, -0.44);
  back.castShadow = shadowsEnabled;

  const armGeo = new THREE.BoxGeometry(0.22, 0.44, 1.0);
  const armL = new THREE.Mesh(armGeo, velvetMat);
  armL.position.set(-1.32, 0.5, 0);
  const armR = new THREE.Mesh(armGeo, velvetMat);
  armR.position.set(1.32, 0.5, 0);

  const trim = new THREE.Mesh(new THREE.BoxGeometry(2.84, 0.06, 0.06), brassMat);
  trim.position.set(0, 0.99, -0.44);

  sofa.add(base, cushion, back, armL, armR, trim);
  return sofa;
}

function buildCoffeeTable(
  woodMat: THREE.Material,
  brassMat: THREE.Material,
  waxMat: THREE.Material,
  flameMat: THREE.Material,
  flames: CandleFlameHandle[],
  width: number,
  depth: number,
  phaseOffset: number,
  shadowsEnabled: boolean
): THREE.Group {
  const table = new THREE.Group();
  const top = new THREE.Mesh(new THREE.BoxGeometry(width, 0.09, depth), woodMat);
  top.position.y = 0.46;
  top.castShadow = shadowsEnabled;
  top.receiveShadow = shadowsEnabled;

  const rim = new THREE.Mesh(new THREE.BoxGeometry(width + 0.04, 0.03, depth + 0.04), brassMat);
  rim.position.y = 0.5;

  const legGeo = new THREE.BoxGeometry(0.11, 0.44, 0.11);
  for (const lx of [-width * 0.4, width * 0.4]) {
    for (const lz of [-depth * 0.36, depth * 0.36]) {
      const leg = new THREE.Mesh(legGeo, woodMat);
      leg.position.set(lx, 0.22, lz);
      table.add(leg);
    }
  }

  const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.05, 0.05, 6), brassMat);
  cup.position.set(0, 0.53, 0);
  const wax = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.045, 0.18, 6), waxMat);
  wax.position.set(0, 0.62, 0);
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.038, 0.11, 5), flameMat);
  flame.position.set(0, 0.76, 0);
  flames.push({ mesh: flame, baseY: 0.76, baseScaleY: 1, phaseOffset });

  table.add(top, rim, cup, wax, flame);
  return table;
}

/**
 * Builds the procedural Gothic Grand Foyer (`LOBBY` and `MORNING_ANNOUNCEMENT` zone).
 * Coordinates match `FOYER_HALF_WIDTH`, `FOYER_HALF_DEPTH`, and `FOYER_OBSTACLES`
 * from `shared/manorMovement.ts` 1:1. Respects the 5-light mobile budget.
 */
export function buildProceduralGrandFoyer(options?: {
  shadowsEnabled?: boolean;
  shadowMapSize?: 512 | 1024;
}): ProceduralFoyerHandle {
  const shadowsEnabled = Boolean(options?.shadowsEnabled);
  const shadowMapSize = options?.shadowMapSize ?? 1024;

  const root = new THREE.Group();
  root.name = 'GothicGrandFoyer';

  const floorTex = createFoyerFloorTexture();
  const floorMat = new THREE.MeshStandardMaterial({
    color: 0x262933,
    map: floorTex,
    roughness: 0.85,
    metalness: 0.08,
  });
  const wallMat = new THREE.MeshStandardMaterial({
    color: 0x1a1c25,
    roughness: 0.92,
    metalness: 0.05,
  });
  const stoneMat = new THREE.MeshStandardMaterial({
    color: 0x2c2f3a,
    roughness: 0.82,
    metalness: 0.1,
    flatShading: true,
  });
  const darkWoodMat = new THREE.MeshStandardMaterial({
    color: 0x2e1f18,
    roughness: 0.62,
    metalness: 0.06,
    flatShading: true,
  });
  const velvetMat = new THREE.MeshStandardMaterial({
    color: 0x4b1f27,
    roughness: 0.94,
    metalness: 0.02,
  });
  const rugMat = new THREE.MeshStandardMaterial({
    color: 0x3b1a22,
    roughness: 0.96,
    metalness: 0.02,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xb58a4a,
    roughness: 0.28,
    metalness: 0.86,
  });
  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x1d2026,
    roughness: 0.42,
    metalness: 0.82,
  });
  const waxMat = new THREE.MeshStandardMaterial({
    color: 0xeadcc2,
    roughness: 0.72,
    metalness: 0.02,
  });
  const flameMat = new THREE.MeshBasicMaterial({ color: 0xffc66d });

  const flames: CandleFlameHandle[] = [];

  const W = FOYER_HALF_WIDTH * 2;
  const D = FOYER_HALF_DEPTH * 2;
  const wallH = 7.4;

  // --- Main Checkered Stone Floor & Central Crimson Runner Rug ---
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W + 0.6, D + 0.6), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0;
  floor.receiveShadow = shadowsEnabled;
  root.add(floor);

  const runner = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.025, D - 1.4), rugMat);
  runner.position.set(0, 0.015, 0);
  runner.receiveShadow = shadowsEnabled;
  root.add(runner);

  const runnerTrimGeo = new THREE.BoxGeometry(0.08, 0.03, D - 1.4);
  const trimL = new THREE.Mesh(runnerTrimGeo, brassMat);
  trimL.position.set(-1.58, 0.02, 0);
  const trimR = new THREE.Mesh(runnerTrimGeo, brassMat);
  trimR.position.set(1.58, 0.02, 0);
  root.add(trimL, trimR);

  const loungeRug = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.024, 6.2), rugMat);
  loungeRug.position.set(-5.7, 0.014, 0);
  loungeRug.receiveShadow = shadowsEnabled;
  root.add(loungeRug);

  // --- Perimeter Walls (South wall kept low-opacity/framed only at flanks for elevated camera sightline) ---
  const northWall = new THREE.Mesh(new THREE.BoxGeometry(W + 0.8, wallH, 0.45), wallMat);
  northWall.position.set(0, wallH / 2, -FOYER_HALF_DEPTH - 0.15);
  northWall.receiveShadow = shadowsEnabled;
  const northDado = new THREE.Mesh(new THREE.BoxGeometry(W + 0.4, 1.5, 0.56), darkWoodMat);
  northDado.position.set(0, 0.75, -FOYER_HALF_DEPTH - 0.1);

  const westWall = new THREE.Mesh(new THREE.BoxGeometry(0.45, wallH, D + 0.8), wallMat);
  westWall.position.set(-FOYER_HALF_WIDTH - 0.15, wallH / 2, 0);
  const westDado = new THREE.Mesh(new THREE.BoxGeometry(0.56, 1.5, D + 0.4), darkWoodMat);
  westDado.position.set(-FOYER_HALF_WIDTH - 0.1, 0.75, 0);

  const eastWall = new THREE.Mesh(new THREE.BoxGeometry(0.45, wallH, D + 0.8), wallMat);
  eastWall.position.set(FOYER_HALF_WIDTH + 0.15, wallH / 2, 0);
  const eastDado = new THREE.Mesh(new THREE.BoxGeometry(0.56, 1.5, D + 0.4), darkWoodMat);
  eastDado.position.set(FOYER_HALF_WIDTH + 0.1, 0.75, 0);

  root.add(northWall, northDado, westWall, westDado, eastWall, eastDado);

  // --- Upper Gallery Balcony Spanning North Wall ---
  const galleryDeck = new THREE.Mesh(new THREE.BoxGeometry(W + 0.2, 0.34, 1.9), darkWoodMat);
  galleryDeck.position.set(0, 3.45, -FOYER_HALF_DEPTH + 0.75);
  const galleryRail = new THREE.Mesh(new THREE.BoxGeometry(12.6, 0.14, 0.16), brassMat);
  galleryRail.position.set(0, 4.42, -FOYER_HALF_DEPTH + 1.65);
  root.add(galleryDeck, galleryRail);

  for (let gx = -5.8; gx <= 5.8; gx += 1.45) {
    const baluster = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.85, 0.1), stoneMat);
    baluster.position.set(gx, 3.98, -FOYER_HALF_DEPTH + 1.65);
    root.add(baluster);
  }

  // --- Central Gothic Passage Archway Leading North to the Council Chamber ---
  const passageGroup = new THREE.Group();
  passageGroup.name = 'CouncilPassageArch';
  passageGroup.position.set(0, 0, -FOYER_HALF_DEPTH + 0.12);

  const archJambGeo = new THREE.BoxGeometry(0.7, 3.25, 0.75);
  const jambL = new THREE.Mesh(archJambGeo, stoneMat);
  jambL.position.set(-1.95, 1.62, 0);
  const jambR = new THREE.Mesh(archJambGeo, stoneMat);
  jambR.position.set(1.95, 1.62, 0);

  const doorVoid = new THREE.Mesh(
    new THREE.PlaneGeometry(3.2, 3.1),
    new THREE.MeshBasicMaterial({ color: 0x090a0e })
  );
  doorVoid.position.set(0, 1.55, -0.05);

  const doorPanelGeo = new THREE.BoxGeometry(1.45, 3.0, 0.14);
  const doorL = new THREE.Mesh(doorPanelGeo, darkWoodMat);
  doorL.position.set(-1.12, 1.5, 0.34);
  doorL.rotation.y = 0.62;
  const doorR = new THREE.Mesh(doorPanelGeo, darkWoodMat);
  doorR.position.set(1.12, 1.5, 0.34);
  doorR.rotation.y = -0.62;

  const archLintel = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.42, 0.82), stoneMat);
  archLintel.position.set(0, 3.4, 0.04);

  const crest = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), brassMat);
  crest.position.set(0, 3.85, 0.42);

  passageGroup.add(jambL, jambR, doorVoid, doorL, doorR, archLintel, crest);
  root.add(passageGroup);

  // --- Massive Full-Height Double Front Entrance Doors (South Vestibule Landmark) ---
  const entryGroup = new THREE.Group();
  entryGroup.name = 'FrontEntranceDoors';
  entryGroup.position.set(0, 0, FOYER_HALF_DEPTH - 0.1);

  const entryThreshold = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.14, 1.35), stoneMat);
  entryThreshold.position.set(0, 0.07, -0.2);

  // Exterior night threshold plane & dark misty void visible when doors swing open
  const exteriorStoneStep = new THREE.Mesh(
    new THREE.PlaneGeometry(7.2, 4.5),
    new THREE.MeshBasicMaterial({ color: 0x0b0e16 })
  );
  exteriorStoneStep.rotation.x = -Math.PI / 2;
  exteriorStoneStep.position.set(0, 0.01, 2.25);

  const exteriorMistBackdrop = new THREE.Mesh(
    new THREE.PlaneGeometry(9.6, 5.4),
    new THREE.MeshBasicMaterial({ color: 0x090c14 })
  );
  exteriorMistBackdrop.rotation.y = Math.PI;
  exteriorMistBackdrop.position.set(0, 2.65, 3.6);

  const entryPillarGeo = new THREE.BoxGeometry(0.96, 4.75, 0.96);
  const epL = new THREE.Mesh(entryPillarGeo, stoneMat);
  epL.position.set(-2.45, 2.375, -0.25);
  const epR = new THREE.Mesh(entryPillarGeo, stoneMat);
  epR.position.set(2.45, 2.375, -0.25);

  const entryLintel = new THREE.Mesh(new THREE.BoxGeometry(6.1, 0.68, 1.05), stoneMat);
  entryLintel.position.set(0, 4.45, -0.25);

  const entryCrest = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), brassMat);
  entryCrest.position.set(0, 4.45, -0.82);

  const leafGeo = new THREE.BoxGeometry(1.9, 3.88, 0.2);
  const ironStrapGeo = new THREE.BoxGeometry(1.66, 0.09, 0.23);
  const knockerGeo = new THREE.TorusGeometry(0.15, 0.032, 6, 12);

  const frontDoorHingeL = new THREE.Group();
  frontDoorHingeL.name = 'FrontDoorHingeL';
  frontDoorHingeL.position.set(-1.92, 0, -0.08);
  const frontDoorL = new THREE.Mesh(leafGeo, darkWoodMat);
  frontDoorL.position.set(0.95, 1.96, 0);
  frontDoorL.castShadow = shadowsEnabled;
  const strapL1 = new THREE.Mesh(ironStrapGeo, ironMat);
  strapL1.position.set(0.95, 1.15, 0);
  const strapL2 = new THREE.Mesh(ironStrapGeo, ironMat);
  strapL2.position.set(0.95, 2.75, 0);
  const knockL = new THREE.Mesh(knockerGeo, brassMat);
  knockL.position.set(1.54, 1.68, -0.12);
  frontDoorHingeL.add(frontDoorL, strapL1, strapL2, knockL);

  const frontDoorHingeR = new THREE.Group();
  frontDoorHingeR.name = 'FrontDoorHingeR';
  frontDoorHingeR.position.set(1.92, 0, -0.08);
  const frontDoorR = new THREE.Mesh(leafGeo, darkWoodMat);
  frontDoorR.position.set(-0.95, 1.96, 0);
  frontDoorR.castShadow = shadowsEnabled;
  const strapR1 = new THREE.Mesh(ironStrapGeo, ironMat);
  strapR1.position.set(-0.95, 1.15, 0);
  const strapR2 = new THREE.Mesh(ironStrapGeo, ironMat);
  strapR2.position.set(-0.95, 2.75, 0);
  const knockR = new THREE.Mesh(knockerGeo, brassMat);
  knockR.position.set(-1.54, 1.68, -0.12);
  frontDoorHingeR.add(frontDoorR, strapR1, strapR2, knockR);

  entryGroup.add(
    entryThreshold,
    exteriorStoneStep,
    exteriorMistBackdrop,
    epL,
    epR,
    entryLintel,
    entryCrest,
    frontDoorHingeL,
    frontDoorHingeR
  );
  root.add(entryGroup);

  let frontDoorOpenAmount = 0;

  // --- Grand West Wall Fireplace Hearth & Animated Fire ---
  const hearth = new THREE.Group();
  hearth.name = 'GrandFireplace';
  hearth.position.set(-10.15, 0, 0);

  const hearthSlab = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.22, 5.0), stoneMat);
  hearthSlab.position.set(0, 0.11, 0);
  hearthSlab.receiveShadow = shadowsEnabled;

  const mantelBody = new THREE.Mesh(new THREE.BoxGeometry(1.65, 3.3, 4.4), stoneMat);
  mantelBody.position.set(-0.22, 1.85, 0);
  mantelBody.castShadow = shadowsEnabled;

  const firebox = new THREE.Mesh(
    new THREE.BoxGeometry(0.6, 1.35, 2.15),
    new THREE.MeshBasicMaterial({ color: 0x0d0806 })
  );
  firebox.position.set(0.45, 0.88, 0);

  const mantelShelf = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.26, 4.95), darkWoodMat);
  mantelShelf.position.set(-0.08, 2.05, 0);

  const chimneyBreast = new THREE.Mesh(new THREE.BoxGeometry(1.15, 3.9, 2.65), wallMat);
  chimneyBreast.position.set(-0.4, 5.4, 0);

  const grate = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.08, 1.55), ironMat);
  grate.position.set(0.55, 0.34, 0);

  const logGeo = new THREE.CylinderGeometry(0.11, 0.12, 1.3, 6);
  const logA = new THREE.Mesh(logGeo, darkWoodMat);
  logA.rotation.x = Math.PI / 2;
  logA.position.set(0.55, 0.44, 0);
  const logB = new THREE.Mesh(logGeo, darkWoodMat);
  logB.rotation.x = Math.PI / 2 + 0.18;
  logB.position.set(0.62, 0.56, 0.06);

  hearth.add(hearthSlab, mantelBody, firebox, mantelShelf, chimneyBreast, grate, logA, logB);

  const fireSpots: Array<[number, number, number, number]> = [
    [0.64, 0.86, 0, 1.55],
    [0.6, 0.78, -0.34, 1.2],
    [0.6, 0.78, 0.34, 1.2],
    [0.66, 0.72, -0.15, 1.05],
    [0.66, 0.72, 0.15, 1.05],
  ];
  fireSpots.forEach(([fx, fy, fz, scale], idx) => {
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.14 * scale, 0.46 * scale, 6), flameMat);
    flame.position.set(fx, fy, fz);
    hearth.add(flame);
    flames.push({ mesh: flame, baseY: fy, baseScaleY: 1, phaseOffset: idx * 1.1 });
  });
  root.add(hearth);

  // --- Flanking Grand Staircases ---
  root.add(buildGrandStaircase(-1, stoneMat, darkWoodMat, brassMat, shadowsEnabled));
  root.add(buildGrandStaircase(1, stoneMat, darkWoodMat, brassMat, shadowsEnabled));

  // --- Lounge Furniture Matching FOYER_OBSTACLES ---
  const sofaN = buildSofaGroup(darkWoodMat, velvetMat, brassMat, shadowsEnabled);
  sofaN.position.set(-5.65, 0, -2.72);
  root.add(sofaN);

  const sofaS = buildSofaGroup(darkWoodMat, velvetMat, brassMat, shadowsEnabled);
  sofaS.position.set(-5.65, 0, 2.72);
  sofaS.rotation.y = Math.PI;
  root.add(sofaS);

  const westTable = buildCoffeeTable(darkWoodMat, brassMat, waxMat, flameMat, flames, 1.78, 1.44, 0.5, shadowsEnabled);
  westTable.position.set(-5.65, 0, 0);
  root.add(westTable);

  const sofaE = buildSofaGroup(darkWoodMat, velvetMat, brassMat, shadowsEnabled);
  sofaE.position.set(6.12, 0, 0);
  sofaE.rotation.y = -Math.PI / 2;
  root.add(sofaE);

  const eastTable = buildCoffeeTable(darkWoodMat, brassMat, waxMat, flameMat, flames, 1.12, 1.84, 1.8, shadowsEnabled);
  eastTable.position.set(4.48, 0, 0);
  root.add(eastTable);

  // East wall credenza cabinet
  const credenza = new THREE.Mesh(new THREE.BoxGeometry(1.35, 1.18, 4.3), darkWoodMat);
  credenza.position.set(10.35, 0.59, 0);
  credenza.castShadow = shadowsEnabled;
  const credenzaTop = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.08, 4.4), brassMat);
  credenzaTop.position.set(10.35, 1.22, 0);
  root.add(credenza, credenzaTop);

  // --- 4 Structural Gothic Columns Flanking Central Nave ---
  const colPositions: Array<[number, number]> = [
    [-2.65, -4.8],
    [2.65, -4.8],
    [-2.65, 4.2],
    [2.65, 4.2],
  ];
  const colPlinthGeo = new THREE.BoxGeometry(0.95, 0.5, 0.95);
  const colShaftGeo = new THREE.CylinderGeometry(0.32, 0.38, 6.2, 8);
  const colCapGeo = new THREE.CylinderGeometry(0.54, 0.34, 0.42, 8);
  for (const [cx, cz] of colPositions) {
    const col = new THREE.Group();
    col.position.set(cx, 0, cz);
    const p = new THREE.Mesh(colPlinthGeo, stoneMat);
    p.position.y = 0.25;
    const s = new THREE.Mesh(colShaftGeo, stoneMat);
    s.position.y = 3.55;
    s.castShadow = shadowsEnabled;
    const c = new THREE.Mesh(colCapGeo, stoneMat);
    c.position.y = 6.75;
    col.add(p, s, c);
    root.add(col);
  }

  // Overhead chandelier silhouette (visual anchor without extra lights)
  const chandRing = new THREE.Mesh(new THREE.TorusGeometry(1.45, 0.07, 6, 20), brassMat);
  chandRing.rotation.x = Math.PI / 2;
  chandRing.position.set(0, 5.75, 0);
  const chandChain = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.8, 6), ironMat);
  chandChain.position.set(0, 6.65, 0);
  root.add(chandRing, chandChain);

  // --- 5-Light Budget Matching Council Chamber Discipline ---
  const hemiLight = new THREE.HemisphereLight(0x5b6e92, 0x1a1414, 0.72);
  hemiLight.position.set(0, 12, 0);
  root.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xffcf94, 1.25);
  keyLight.position.set(5.5, 10.5, 7.5);
  keyLight.castShadow = shadowsEnabled;
  keyLight.shadow.mapSize.set(shadowMapSize, shadowMapSize);
  keyLight.shadow.camera.near = 1.5;
  keyLight.shadow.camera.far = 28;
  keyLight.shadow.camera.left = -12;
  keyLight.shadow.camera.right = 12;
  keyLight.shadow.camera.top = 10;
  keyLight.shadow.camera.bottom = -10;
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.02;
  root.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x7494c8, 0.65);
  rimLight.position.set(3.5, 7.5, -10.5);
  root.add(rimLight);

  const fireplaceLight = new THREE.PointLight(0xff9b42, 2.6, 15, 1.45);
  fireplaceLight.position.set(-8.6, 1.8, 0);
  root.add(fireplaceLight);

  const chandelierLight = new THREE.PointLight(0xefc07c, 1.65, 28, 1.25);
  chandelierLight.position.set(0, 5.4, 0);
  root.add(chandelierLight);

  return {
    root,
    fireplaceLight,
    chandelierLight,
    keyLight,
    rimLight,
    hemiLight,
    flameMat,
    flames,
    setShadowsEnabled: (enabled: boolean) => {
      keyLight.castShadow = enabled;
      floor.receiveShadow = enabled;
      runner.receiveShadow = enabled;
      loungeRug.receiveShadow = enabled;
      credenza.castShadow = enabled;
      frontDoorL.castShadow = enabled;
      frontDoorR.castShadow = enabled;
    },
    setFrontDoorOpen: (openAmount: number) => {
      const clamped = Math.max(0, Math.min(1, Number.isFinite(openAmount) ? openAmount : 0));
      frontDoorOpenAmount = clamped;
      // Outer-hinged massive entrance doors swing outward (+Z) into the night exterior
      frontDoorHingeL.rotation.y = -clamped * 1.45;
      frontDoorHingeR.rotation.y = clamped * 1.45;
    },
    getFrontDoorOpen: () => frontDoorOpenAmount,
  };
}
