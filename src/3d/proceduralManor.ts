import * as THREE from 'three';

export interface CandleFlameHandle {
  mesh: THREE.Mesh;
  baseY: number;
  baseScaleY: number;
  phaseOffset: number;
}

export interface ProceduralManorHandle {
  root: THREE.Group;
  tableGroup: THREE.Group;
  chandelierLight: THREE.PointLight;
  candelabraGlowLight: THREE.PointLight;
  keyLight: THREE.DirectionalLight;
  rimLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  windowGlassMat: THREE.MeshStandardMaterial;
  flameMat: THREE.MeshBasicMaterial;
  flames: CandleFlameHandle[];
  setTableRadius: (radius: number) => void;
  setShadowsEnabled: (enabled: boolean) => void;
  setPassageDoorOpen: (openAmount: number) => void;
  getPassageDoorOpen: () => number;
}

function createWindowGlowTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, '#4f6d9a');
    grad.addColorStop(0.55, '#2b3f60');
    grad.addColorStop(1, '#151c29');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 256);

    // Subtle gothic diamond lead muntins
    ctx.strokeStyle = 'rgba(12, 14, 20, 0.88)';
    ctx.lineWidth = 4;
    for (let y = -128; y < 384; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(128, y + 128);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(128, y);
      ctx.lineTo(0, y + 128);
      ctx.stroke();
    }

    // Center vertical mullion
    ctx.fillStyle = 'rgba(12, 14, 20, 0.92)';
    ctx.fillRect(61, 0, 6, 256);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  } catch {
    return null;
  }
}

function createContactShadowTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const grad = ctx.createRadialGradient(64, 64, 10, 64, 64, 64);
    grad.addColorStop(0, 'rgba(6, 7, 10, 0.72)');
    grad.addColorStop(0.6, 'rgba(6, 7, 10, 0.36)');
    grad.addColorStop(1, 'rgba(6, 7, 10, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  } catch {
    return null;
  }
}

function createLanternArchGroup(
  stoneMat: THREE.Material,
  darkStoneMat: THREE.Material,
  glassMat: THREE.Material
): THREE.Group {
  const win = new THREE.Group();

  // Left and right stone jambs
  const jambGeo = new THREE.BoxGeometry(0.28, 4.4, 0.32);
  const leftJamb = new THREE.Mesh(jambGeo, stoneMat);
  leftJamb.position.set(-0.92, 2.8, 0);
  const rightJamb = new THREE.Mesh(jambGeo, stoneMat);
  rightJamb.position.set(0.92, 2.8, 0);

  // Sill
  const sill = new THREE.Mesh(new THREE.BoxGeometry(2.26, 0.24, 0.42), darkStoneMat);
  sill.position.set(0, 0.56, 0.04);

  // Pointed gothic lancet lintel (two angled blocks)
  const archHalfGeo = new THREE.BoxGeometry(1.18, 0.26, 0.34);
  const leftArch = new THREE.Mesh(archHalfGeo, stoneMat);
  leftArch.position.set(-0.44, 5.36, 0);
  leftArch.rotation.z = 0.62;
  const rightArch = new THREE.Mesh(archHalfGeo, stoneMat);
  rightArch.position.set(0.44, 5.36, 0);
  rightArch.rotation.z = -0.62;

  // Inner stained glass plane
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(1.56, 4.6), glassMat);
  glass.position.set(0, 2.95, -0.04);

  // Center stone tracery bar
  const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.1, 4.4, 0.14), darkStoneMat);
  mullion.position.set(0, 2.85, 0.05);

  win.add(leftJamb, rightJamb, sill, leftArch, rightArch, glass, mullion);
  return win;
}

export function buildProceduralGothicManor(options?: {
  shadowsEnabled?: boolean;
  shadowMapSize?: 512 | 1024;
}): ProceduralManorHandle {
  const shadowsEnabled = Boolean(options?.shadowsEnabled);
  const shadowMapSize = options?.shadowMapSize ?? 1024;

  const root = new THREE.Group();
  root.name = 'GothicManorChamber';

  // --- Shared Restrained Materials (varied roughness/metalness >= 0.25 between adjacent parts) ---
  const floorStoneMat = new THREE.MeshStandardMaterial({
    color: 0x1b1d24,
    roughness: 0.88,
    metalness: 0.08,
    flatShading: true,
  });
  const daisStoneMat = new THREE.MeshStandardMaterial({
    color: 0x242731,
    roughness: 0.82,
    metalness: 0.12,
    flatShading: true,
  });
  const wallStoneMat = new THREE.MeshStandardMaterial({
    color: 0x161820,
    roughness: 0.92,
    metalness: 0.05,
  });
  const pillarStoneMat = new THREE.MeshStandardMaterial({
    color: 0x282a34,
    roughness: 0.82,
    metalness: 0.1,
    flatShading: true,
  });
  const darkWoodMat = new THREE.MeshStandardMaterial({
    color: 0x2c1e18,
    roughness: 0.64,
    metalness: 0.06,
    flatShading: true,
  });
  const antiqueBrassMat = new THREE.MeshStandardMaterial({
    color: 0xb58a4a,
    roughness: 0.3,
    metalness: 0.86,
  });
  const deepCrimsonRugMat = new THREE.MeshStandardMaterial({
    color: 0x381920,
    roughness: 0.95,
    metalness: 0.02,
  });
  const waxMat = new THREE.MeshStandardMaterial({
    color: 0xeadcc2,
    roughness: 0.72,
    metalness: 0.02,
  });
  const flameMat = new THREE.MeshBasicMaterial({
    color: 0xffc66d,
  });

  const windowTex = createWindowGlowTexture();
  const windowGlassMat = new THREE.MeshStandardMaterial({
    color: 0x334c74,
    map: windowTex,
    emissive: new THREE.Color(0x233859),
    emissiveIntensity: 0.85,
    roughness: 0.22,
    metalness: 0.15,
  });

  // --- Floor & Raised Council Dais ---
  const mainFloor = new THREE.Mesh(new THREE.CircleGeometry(14.5, 16), floorStoneMat);
  mainFloor.rotation.x = -Math.PI / 2;
  mainFloor.position.y = 0;
  mainFloor.receiveShadow = shadowsEnabled;
  root.add(mainFloor);

  const dais = new THREE.Mesh(new THREE.CylinderGeometry(5.65, 5.95, 0.08, 8), daisStoneMat);
  dais.position.y = 0.04;
  dais.receiveShadow = shadowsEnabled;
  root.add(dais);

  const rug = new THREE.Mesh(new THREE.CylinderGeometry(4.55, 4.55, 0.025, 16), deepCrimsonRugMat);
  rug.position.y = 0.095;
  rug.receiveShadow = shadowsEnabled;
  root.add(rug);

  const rugTrim = new THREE.Mesh(new THREE.TorusGeometry(4.56, 0.035, 6, 32), antiqueBrassMat);
  rugTrim.rotation.x = Math.PI / 2;
  rugTrim.position.y = 0.105;
  root.add(rugTrim);

  // Soft contact grounding disc beneath table pedestal
  const contactTex = createContactShadowTexture();
  if (contactTex) {
    const contactPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(5.2, 5.2),
      new THREE.MeshBasicMaterial({
        map: contactTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.55,
      })
    );
    contactPlane.rotation.x = -Math.PI / 2;
    contactPlane.position.y = 0.115;
    root.add(contactPlane);
  }

  // --- Chamber Perimeter Walls (back & side masonry enclosing the hall cleanly) ---
  const chamberRadius = 10.6;
  const wallHeight = 7.8;
  const wallGeo = new THREE.BoxGeometry(8.9, wallHeight, 0.45);
  const dadoGeo = new THREE.BoxGeometry(8.9, 1.45, 0.56);
  for (let i = 0; i < 8; i++) {
    // Keep front-center south opening unobstructed for camera placement
    if (i === 0) continue;
    const angle = (i / 8) * Math.PI * 2;
    const wallGroup = new THREE.Group();
    const wx = Math.sin(angle) * chamberRadius;
    const wz = Math.cos(angle) * chamberRadius;
    wallGroup.position.set(wx, 0, wz);
    wallGroup.rotation.y = angle + Math.PI;

    const wall = new THREE.Mesh(wallGeo, wallStoneMat);
    wall.position.y = wallHeight / 2;
    const dado = new THREE.Mesh(dadoGeo, darkWoodMat);
    dado.position.y = 0.72;

    wallGroup.add(wall, dado);
    root.add(wallGroup);
  }

  // --- 3 Tall Gothic Lancet Windows on NW, NE & East Walls (clear of North Foyer Passage) ---
  const windowAngles = [Math.PI - (Math.PI / 4), Math.PI + (Math.PI / 4), Math.PI / 2];
  for (const ang of windowAngles) {
    const winGroup = createLanternArchGroup(pillarStoneMat, wallStoneMat, windowGlassMat);
    const radius = chamberRadius - 0.3;
    winGroup.position.set(Math.sin(ang) * radius, 0.4, Math.cos(ang) * radius);
    winGroup.rotation.y = ang + Math.PI;
    root.add(winGroup);
  }

  // --- North Passage Double Doors Visually Connecting Council Chamber to the Grand Foyer ---
  const passageDoors = new THREE.Group();
  passageDoors.name = 'FoyerConnectionPassage';
  passageDoors.position.set(0, 0, -chamberRadius + 0.35);
  const pJambGeo = new THREE.BoxGeometry(0.44, 3.16, 0.52);
  const pJambL = new THREE.Mesh(pJambGeo, pillarStoneMat);
  pJambL.position.set(-1.38, 1.58, 0);
  const pJambR = new THREE.Mesh(pJambGeo, pillarStoneMat);
  pJambR.position.set(1.38, 1.58, 0);
  const pLintel = new THREE.Mesh(new THREE.BoxGeometry(3.26, 0.38, 0.58), pillarStoneMat);
  pLintel.position.set(0, 3.26, 0);

  // Dark threshold void backing so opening the north doors reveals the shadowed corridor toward the Foyer
  const pVoidBackdrop = new THREE.Mesh(
    new THREE.PlaneGeometry(2.34, 3.0),
    new THREE.MeshBasicMaterial({ color: 0x090b12 })
  );
  pVoidBackdrop.position.set(0, 1.5, -0.09);

  const pLeafGeo = new THREE.BoxGeometry(1.13, 2.98, 0.12);
  const pHandleGeo = new THREE.BoxGeometry(0.06, 0.24, 0.18);

  const pHingeL = new THREE.Group();
  pHingeL.name = 'PassageDoorHingeL';
  pHingeL.position.set(-1.14, 0, 0.02);
  const pLeafL = new THREE.Mesh(pLeafGeo, darkWoodMat);
  pLeafL.position.set(0.565, 1.49, 0);
  const pHandleL = new THREE.Mesh(pHandleGeo, antiqueBrassMat);
  pHandleL.position.set(0.98, 1.38, 0.06);
  pHingeL.add(pLeafL, pHandleL);

  const pHingeR = new THREE.Group();
  pHingeR.name = 'PassageDoorHingeR';
  pHingeR.position.set(1.14, 0, 0.02);
  const pLeafR = new THREE.Mesh(pLeafGeo, darkWoodMat);
  pLeafR.position.set(-0.565, 1.49, 0);
  const pHandleR = new THREE.Mesh(pHandleGeo, antiqueBrassMat);
  pHandleR.position.set(-0.98, 1.38, 0.06);
  pHingeR.add(pLeafR, pHandleR);

  const pCrest = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), antiqueBrassMat);
  pCrest.position.set(0, 3.64, 0.24);
  passageDoors.add(pJambL, pJambR, pLintel, pVoidBackdrop, pHingeL, pHingeR, pCrest);
  root.add(passageDoors);

  let passageDoorOpenAmount = 0;

  // --- Gothic Stone Pillars (skip i === 4 north pillar so ceremonial exit aisle stays clear) ---
  const pillarRingRadius = 8.3;
  const plinthGeo = new THREE.BoxGeometry(0.96, 0.52, 0.96);
  const shaftGeo = new THREE.CylinderGeometry(0.34, 0.4, 5.9, 8);
  const capitalGeo = new THREE.CylinderGeometry(0.54, 0.36, 0.42, 8);
  const beamGeo = new THREE.BoxGeometry(0.36, 0.42, 6.8);
  const sconceBracketGeo = new THREE.BoxGeometry(0.14, 0.36, 0.24);
  const sconceCupGeo = new THREE.CylinderGeometry(0.11, 0.06, 0.14, 6);
  const sconceCandleGeo = new THREE.CylinderGeometry(0.04, 0.045, 0.22, 6);
  const flameGeo = new THREE.ConeGeometry(0.036, 0.1, 5);

  const flames: CandleFlameHandle[] = [];

  for (let i = 0; i < 8; i++) {
    if (i === 4) continue;
    const angle = (i / 8) * Math.PI * 2;
    const px = Math.sin(angle) * pillarRingRadius;
    const pz = Math.cos(angle) * pillarRingRadius;

    const pillar = new THREE.Group();
    pillar.position.set(px, 0, pz);
    pillar.rotation.y = angle + Math.PI;

    const plinth = new THREE.Mesh(plinthGeo, daisStoneMat);
    plinth.position.y = 0.26;

    const shaft = new THREE.Mesh(shaftGeo, pillarStoneMat);
    shaft.position.y = 3.45;
    shaft.castShadow = shadowsEnabled;
    shaft.receiveShadow = shadowsEnabled;

    const capital = new THREE.Mesh(capitalGeo, daisStoneMat);
    capital.position.y = 6.55;

    pillar.add(plinth, shaft, capital);

    // Overhead gothic rib spanning from pillar toward central keystone ring
    const beam = new THREE.Mesh(beamGeo, darkWoodMat);
    beam.position.set(0, 6.85, 3.25);
    beam.rotation.x = -0.18;
    pillar.add(beam);

    // Warm antique brass sconces on rear/flank pillars visible in frame
    if (i >= 2 && i <= 6) {
      const sconceBack = new THREE.Mesh(sconceBracketGeo, antiqueBrassMat);
      sconceBack.position.set(0, 3.1, 0.44);
      const sconceCup = new THREE.Mesh(sconceCupGeo, antiqueBrassMat);
      sconceCup.position.set(0, 3.08, 0.58);
      const sconceCandle = new THREE.Mesh(sconceCandleGeo, waxMat);
      sconceCandle.position.set(0, 3.24, 0.58);
      const sconceFlame = new THREE.Mesh(flameGeo, flameMat);
      sconceFlame.position.set(0, 3.39, 0.58);
      pillar.add(sconceBack, sconceCup, sconceCandle, sconceFlame);

      flames.push({
        mesh: sconceFlame,
        baseY: 3.39,
        baseScaleY: 1,
        phaseOffset: i * 1.15,
      });
    }

    root.add(pillar);
  }

  // Central vaulted ceiling keystone medallion
  const ceilingKeystone = new THREE.Mesh(
    new THREE.CylinderGeometry(1.5, 1.8, 0.45, 8),
    darkWoodMat
  );
  ceilingKeystone.position.set(0, 7.55, 0);
  root.add(ceilingKeystone);

  // --- Central Gothic Council Table ---
  const tableGroup = new THREE.Group();
  tableGroup.name = 'CouncilTable';
  tableGroup.position.y = 0.1;

  // Base pedestal + 4 heavy splayed gothic legs
  const pedestalFoot = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.96, 0.22, 8), darkWoodMat);
  pedestalFoot.position.y = 0.11;
  pedestalFoot.castShadow = shadowsEnabled;

  const pedestalColumn = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.52, 0.58, 8), darkWoodMat);
  pedestalColumn.position.y = 0.44;
  pedestalColumn.castShadow = shadowsEnabled;

  const pedestalCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.52, 0.1, 8), antiqueBrassMat);
  pedestalCollar.position.y = 0.68;

  // Tabletop & inlaid brass trim (unit radius 1 scaled via group wrapper so table adapts cleanly)
  const tabletopParts = new THREE.Group();
  const tabletopMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(1, 0.96, 0.12, 16),
    darkWoodMat
  );
  tabletopMesh.position.y = 0.78;
  tabletopMesh.castShadow = shadowsEnabled;
  tabletopMesh.receiveShadow = shadowsEnabled;

  const tableBrassRim = new THREE.Mesh(
    new THREE.TorusGeometry(0.99, 0.02, 6, 32),
    antiqueBrassMat
  );
  tableBrassRim.rotation.x = Math.PI / 2;
  tableBrassRim.position.y = 0.82;

  const centerSeal = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.28, 0.02, 8),
    antiqueBrassMat
  );
  centerSeal.position.y = 0.845;

  tabletopParts.add(tabletopMesh, tableBrassRim, centerSeal);
  tabletopParts.scale.set(2.55, 1, 2.55);

  tableGroup.add(pedestalFoot, pedestalColumn, pedestalCollar, tabletopParts);

  // --- Centerpiece 5-Branch Candelabra ---
  const candelabra = new THREE.Group();
  candelabra.position.y = 0.855;

  const candBase = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.26, 0.08, 8), antiqueBrassMat);
  candBase.position.y = 0.04;
  const candStem = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.08, 0.44, 8), antiqueBrassMat);
  candStem.position.y = 0.28;
  const candCrossbar = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.04, 0.04), antiqueBrassMat);
  candCrossbar.position.y = 0.42;
  const candCrossbarB = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.54), antiqueBrassMat);
  candCrossbarB.position.y = 0.42;
  candelabra.add(candBase, candStem, candCrossbar, candCrossbarB);

  const candleBodyGeo = new THREE.CylinderGeometry(0.028, 0.032, 0.22, 6);
  const candleCupGeo = new THREE.CylinderGeometry(0.06, 0.035, 0.04, 6);
  const candelabraSpots: Array<[number, number, number]> = [
    [0, 0.53, 0],
    [0.25, 0.45, 0],
    [-0.25, 0.45, 0],
    [0, 0.45, 0.25],
    [0, 0.45, -0.25],
  ];
  candelabraSpots.forEach(([cx, cy, cz], idx) => {
    const cup = new THREE.Mesh(candleCupGeo, antiqueBrassMat);
    cup.position.set(cx, cy - 0.02, cz);
    const stick = new THREE.Mesh(candleBodyGeo, waxMat);
    stick.position.set(cx, cy + 0.09, cz);
    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(cx, cy + 0.24, cz);
    candelabra.add(cup, stick, flame);
    flames.push({
      mesh: flame,
      baseY: cy + 0.24,
      baseScaleY: 1.15,
      phaseOffset: idx * 1.4,
    });
  });

  // Ring of 6 perimeter table candles (with brass saucers)
  const smallWaxGeo = new THREE.CylinderGeometry(0.034, 0.038, 0.14, 6);
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const rx = Math.sin(ang) * 1.65;
    const rz = Math.cos(ang) * 1.65;
    const dish = new THREE.Mesh(candleCupGeo, antiqueBrassMat);
    dish.position.set(rx, 0.865, rz);
    const wax = new THREE.Mesh(smallWaxGeo, waxMat);
    wax.position.set(rx, 0.94, rz);
    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(rx, 1.05, rz);
    tableGroup.add(dish, wax, flame);
    flames.push({
      mesh: flame,
      baseY: 1.05,
      baseScaleY: 0.95,
      phaseOffset: 2.2 + i * 0.9,
    });
  }

  tableGroup.add(candelabra);
  root.add(tableGroup);

  // --- Gothic 3-Point Warm/Cool Lighting Rig ---
  const hemiLight = new THREE.HemisphereLight(0x526588, 0x161215, 0.62);
  hemiLight.position.set(0, 12, 0);
  root.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xffce8c, 1.35);
  keyLight.position.set(4.5, 9.5, 6.2);
  keyLight.castShadow = shadowsEnabled;
  keyLight.shadow.mapSize.set(shadowMapSize, shadowMapSize);
  keyLight.shadow.camera.near = 1.5;
  keyLight.shadow.camera.far = 24;
  keyLight.shadow.camera.left = -6.5;
  keyLight.shadow.camera.right = 6.5;
  keyLight.shadow.camera.top = 6.5;
  keyLight.shadow.camera.bottom = -6.5;
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.02;
  root.add(keyLight);

  // Cool moonlight rim coming from rear gothic lancet windows
  const rimLight = new THREE.DirectionalLight(0x7090c4, 0.72);
  rimLight.position.set(-3.5, 6.2, -9.5);
  root.add(rimLight);

  // Warm central candelabra glow illuminating the seated guests around the table
  const candelabraGlowLight = new THREE.PointLight(0xffaa52, 2.35, 16, 1.55);
  candelabraGlowLight.position.set(0, 1.85, 0);
  root.add(candelabraGlowLight);

  // Overhead warm brass chandelier fill
  const chandelierLight = new THREE.PointLight(0xe5b16a, 1.25, 22, 1.4);
  chandelierLight.position.set(0, 6.4, 0);
  root.add(chandelierLight);

  return {
    root,
    tableGroup,
    chandelierLight,
    candelabraGlowLight,
    keyLight,
    rimLight,
    hemiLight,
    windowGlassMat,
    flameMat,
    flames,
    setTableRadius: (radius: number) => {
      const clamped = Math.max(2.25, Math.min(3.15, radius));
      tabletopParts.scale.set(clamped, 1, clamped);
    },
    setShadowsEnabled: (enabled: boolean) => {
      keyLight.castShadow = enabled;
      mainFloor.receiveShadow = enabled;
      dais.receiveShadow = enabled;
      rug.receiveShadow = enabled;
      tabletopMesh.castShadow = enabled;
      tabletopMesh.receiveShadow = enabled;
      pedestalFoot.castShadow = enabled;
      pedestalColumn.castShadow = enabled;
    },
    setPassageDoorOpen: (openAmount: number) => {
      const clamped = Math.max(0, Math.min(1, Number.isFinite(openAmount) ? openAmount : 0));
      passageDoorOpenAmount = clamped;
      // Outer-hinged double oak doors swing open cleanly beside the passage jambs (+Z clearance)
      pHingeL.rotation.y = -clamped * 1.42;
      pHingeR.rotation.y = clamped * 1.42;
    },
    getPassageDoorOpen: () => passageDoorOpenAmount,
  };
}
