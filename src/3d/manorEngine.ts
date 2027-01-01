import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CouncilCharacterManager } from './councilCharacters.ts';
import { buildProceduralGothicManor, type ProceduralManorHandle } from './proceduralManor.ts';
import { buildProceduralGrandFoyer, type ProceduralFoyerHandle } from './proceduralFoyer.ts';
import { buildProceduralPrivateBedroom, type ProceduralBedroomHandle } from './proceduralBedroom.ts';
import { buildProceduralGhostRealm, type ProceduralGhostRealmHandle } from './proceduralGhostRealm.ts';
import {
  detectWebGLSupport,
  resolveManorQualityProfile,
  type WebGLProbeResult,
} from './qualityProfile.ts';
import {
  computeExecutionAccentMultiplier,
  resolveZoneLightingPreset,
  type ManorLightingPreset,
} from './lightingChoreography.ts';
import type {
  ManorEngineStatusInfo,
  ManorQualityProfile,
  ManorSceneInput,
} from './types.ts';
import {
  BED_MATTRESS_TOP_Y,
  BEDROOM_BED_ANCHOR,
  computeCouncilCameraFraming,
  evaluateExileTimeline,
  getSceneZoneForPhase,
  type ActiveSceneZone,
  type ExileTimelineFrame,
  type MovementServerMessage,
} from '../../shared/manorMovement.ts';
import {
  findNearbyGhostStation,
  getGhostStationSpec,
  type GhostStationId,
} from '../../shared/ghostEvidence.ts';

export interface ManorRendererLike {
  domElement: HTMLCanvasElement;
  outputColorSpace: string;
  toneMapping: THREE.ToneMapping;
  toneMappingExposure: number;
  shadowMap: {
    enabled: boolean;
    type: THREE.ShadowMapType;
  };
  setPixelRatio: (value: number) => void;
  setSize: (width: number, height: number, updateStyle?: boolean) => void;
  render: (scene: THREE.Scene, camera: THREE.Camera) => void;
  compile?: (scene: THREE.Scene, camera: THREE.Camera) => void;
  getContext?: () => WebGLRenderingContext | WebGL2RenderingContext;
  dispose: () => void;
}

export interface ManorEngineDependencies {
  probeWebGL?: () => WebGLProbeResult;
  createRenderer?: (options: {
    antialias: boolean;
    powerPreference: WebGLPowerPreference;
  }) => ManorRendererLike;
  createEnvironmentTexture?: (renderer: ManorRendererLike) => THREE.Texture | null;
  getViewportSize?: () => { width: number; height: number };
  getDevicePixelRatio?: () => number;
  isCoarsePointer?: () => boolean;
  getReducedMotion?: () => boolean;
}

const _camTarget = new THREE.Vector3(0, 1.05, -0.3);
const _camDesired = new THREE.Vector3(0, 4.7, 7.8);
const _tmpColor = new THREE.Color();

function dampColorHex(
  current: THREE.Color,
  targetHex: number,
  lambda: number,
  dtSec: number,
  immediate: boolean
): void {
  if (immediate) {
    current.setHex(targetHex);
    return;
  }
  _tmpColor.setHex(targetHex);
  current.r = THREE.MathUtils.damp(current.r, _tmpColor.r, lambda, dtSec);
  current.g = THREE.MathUtils.damp(current.g, _tmpColor.g, lambda, dtSec);
  current.b = THREE.MathUtils.damp(current.b, _tmpColor.b, lambda, dtSec);
}

function disposeMaterialTree(material: THREE.Material): void {
  const matRecord = material as unknown as Record<string, unknown>;
  for (const key of Object.keys(matRecord)) {
    const val = matRecord[key];
    if (val && typeof val === 'object' && 'isTexture' in val && (val as THREE.Texture).isTexture) {
      (val as THREE.Texture).dispose();
    }
  }
  material.dispose();
}

export function disposeSceneResources(scene: THREE.Scene): void {
  scene.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && typeof mesh.geometry.dispose === 'function') {
      mesh.geometry.dispose();
    }
    if (mesh.material) {
      if (Array.isArray(mesh.material)) {
        for (const m of mesh.material) {
          disposeMaterialTree(m);
        }
      } else {
        disposeMaterialTree(mesh.material);
      }
    }
  });
  if (scene.environment) {
    scene.environment.dispose();
    scene.environment = null;
  }
  scene.clear();
}

export class ManorEngine {
  private readonly container: HTMLElement;
  private readonly onStatusChange?: (info: ManorEngineStatusInfo) => void;
  private readonly onNearbyGhostStationChange?: (stationId: GhostStationId | null) => void;
  private readonly getMovementIntent?: () => { dx: number; dz: number };
  private readonly deps: ManorEngineDependencies;

  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly manor: ProceduralManorHandle;
  public readonly foyer: ProceduralFoyerHandle;
  public readonly bedroom: ProceduralBedroomHandle;
  public readonly ghostRealm: ProceduralGhostRealmHandle;
  public readonly characters: CouncilCharacterManager;

  private renderer: ManorRendererLike | null = null;
  private quality: ManorQualityProfile;
  private statusInfo: ManorEngineStatusInfo = { status: 'idle' };
  private disposed = false;
  private started = false;
  private pausedRendering = false;
  private prefersReducedMotion = false;
  private sceneInput: ManorSceneInput;
  private lastAppliedPhase: ManorSceneInput['phase'];
  private activeZone: ActiveSceneZone;
  private targetLighting: ManorLightingPreset;
  private executionAccentElapsedSec: number | null = null;
  private lightingInitialized = false;
  private serverClockOffsetMs = 0;
  private activeExileFrame: ExileTimelineFrame | null = null;
  private frozenExileProgress: number | null = null;
  private activeExileEventId: string | null = null;
  private readonly activeGhostStationIds = new Set<GhostStationId>();
  private nearbyGhostStationId: GhostStationId | null = null;

  private frameId = 0;
  private softwareTimerId = 0;
  private lastTickMs = 0;
  private elapsedSec = 0;
  private currentPixelRatio = 1;
  private slowFrameCount = 0;

  private resizeObserver: ResizeObserver | null = null;
  private motionMediaQuery: MediaQueryList | null = null;
  private handleWindowResizeBound: (() => void) | null = null;
  private handleVisibilityChangeBound: (() => void) | null = null;
  private handleMotionChangeBound: ((e: MediaQueryListEvent) => void) | null = null;
  private handleContextLostBound: ((e: Event) => void) | null = null;
  private handleContextRestoredBound: (() => void) | null = null;

  constructor(options: {
    container: HTMLElement;
    initialInput: ManorSceneInput;
    onStatusChange?: (info: ManorEngineStatusInfo) => void;
    onNearbyGhostStationChange?: (stationId: GhostStationId | null) => void;
    getMovementIntent?: () => { dx: number; dz: number };
    deps?: ManorEngineDependencies;
  }) {
    this.container = options.container;
    this.sceneInput = options.initialInput;
    this.onStatusChange = options.onStatusChange;
    this.onNearbyGhostStationChange = options.onNearbyGhostStationChange;
    this.getMovementIntent = options.getMovementIntent;
    this.deps = options.deps ?? {};

    this.prefersReducedMotion = this.readReducedMotion();
    this.quality = this.computeQualityProfile(false);
    this.lastAppliedPhase = this.sceneInput.phase;
    this.activeZone = this.resolveActiveSceneZone(this.sceneInput);
    this.targetLighting = resolveZoneLightingPreset(
      this.activeZone,
      this.sceneInput.phase,
      this.sceneInput.isPaused
    );

    // Core Three.js scene graph & atmosphere
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(this.targetLighting.backgroundColor);
    this.scene.fog = new THREE.FogExp2(
      this.targetLighting.backgroundColor,
      this.targetLighting.fogDensity
    );

    const { width, height } = this.measureSize();
    const aspect = height > 0 ? width / height : 16 / 9;
    this.camera = new THREE.PerspectiveCamera(aspect < 1 ? 52 : 42, aspect, 0.25, 70);

    this.manor = buildProceduralGothicManor({
      shadowsEnabled: this.quality.shadowsEnabled,
      shadowMapSize: this.quality.shadowMapSize,
    });
    this.scene.add(this.manor.root);

    this.foyer = buildProceduralGrandFoyer({
      shadowsEnabled: this.quality.shadowsEnabled,
      shadowMapSize: this.quality.shadowMapSize,
    });
    this.scene.add(this.foyer.root);

    this.bedroom = buildProceduralPrivateBedroom({
      shadowsEnabled: this.quality.shadowsEnabled,
      shadowMapSize: this.quality.shadowMapSize,
    });
    this.scene.add(this.bedroom.root);

    this.ghostRealm = buildProceduralGhostRealm({
      shadowsEnabled: this.quality.shadowsEnabled,
      shadowMapSize: this.quality.shadowMapSize,
    });
    this.scene.add(this.ghostRealm.root);

    this.characters = new CouncilCharacterManager(this.quality.shadowsEnabled);
    this.scene.add(this.characters.root);

    this.applySceneInput(this.sceneInput);
    this.applyCameraPreset(aspect, true, 0);
  }

  public getActiveZone(): ActiveSceneZone {
    return this.activeZone;
  }

  public triggerSkillCardPulse(kind: 'primary' | 'skip' = 'primary'): void {
    if (this.disposed || this.prefersReducedMotion || this.sceneInput.isPaused) return;
    this.characters.triggerLocalSkillPulse(kind);
    if (this.statusInfo.status === 'ready') {
      this.renderFrame();
    }
  }

  public setActiveGhostStationIds(ids: readonly string[] | undefined): void {
    if (this.disposed) return;
    this.activeGhostStationIds.clear();
    if (ids) {
      for (let i = 0; i < ids.length; i++) {
        const spec = getGhostStationSpec(ids[i]);
        if (spec) this.activeGhostStationIds.add(spec.stationId);
      }
    }
    this.ghostRealm.updateShrines(
      this.activeGhostStationIds,
      this.elapsedSec,
      this.prefersReducedMotion
    );
    this.syncNearbyGhostStation();
  }

  private syncNearbyGhostStation(): void {
    if (!this.onNearbyGhostStationChange) return;
    let nextId: GhostStationId | null = null;
    if (
      this.activeZone === 'ghost_realm' &&
      !this.sceneInput.isDisplayMode &&
      this.sceneInput.localPlayerId
    ) {
      const pos = this.characters.getAvatarPosition(this.sceneInput.localPlayerId);
      if (pos) {
        const station = findNearbyGhostStation(pos.x, pos.z);
        nextId = station ? station.stationId : null;
      }
    }
    if (nextId !== this.nearbyGhostStationId) {
      this.nearbyGhostStationId = nextId;
      this.onNearbyGhostStationChange(nextId);
    }
  }

  private resolveActiveSceneZone(input: ManorSceneInput): ActiveSceneZone {
    const localId = !input.isDisplayMode ? input.localPlayerId ?? null : null;
    const localPlayer = localId ? input.players.find((p) => p.id === localId) ?? null : null;
    const isAlive = localPlayer ? Boolean(localPlayer.isAlive) : false;
    const isActiveExileParticipant = Boolean(
      localId &&
        input.phase === 'EXECUTION' &&
        input.judgment?.exilePlayerId === localId
    );
    return getSceneZoneForPhase(input.phase, {
      isAlive,
      isDisplayMode: Boolean(input.isDisplayMode || !localId),
      isActiveExileParticipant,
    });
  }

  public getStatus(): ManorEngineStatusInfo {
    return this.statusInfo;
  }

  public getQualityProfile(): ManorQualityProfile {
    return this.quality;
  }

  public isDisposed(): boolean {
    return this.disposed;
  }

  public isLoopActive(): boolean {
    return !this.disposed && (this.frameId !== 0 || this.softwareTimerId !== 0);
  }

  public getCurrentPixelRatio(): number {
    return this.currentPixelRatio;
  }

  public getTargetLightingPreset(): ManorLightingPreset {
    return this.targetLighting;
  }

  public getExecutionAccentElapsedSec(): number | null {
    return this.executionAccentElapsedSec;
  }

  public getActiveExileFrame(): ExileTimelineFrame | null {
    return this.activeExileFrame;
  }

  public getPassageDoorOpen(): number {
    return this.manor.getPassageDoorOpen();
  }

  public getFrontDoorOpen(): number {
    return this.foyer.getFrontDoorOpen();
  }

  public start(): ManorEngineStatusInfo {
    if (this.disposed || this.started) return this.statusInfo;
    this.started = true;

    const probe = this.deps.probeWebGL ? this.deps.probeWebGL() : detectWebGLSupport();
    if (!probe.supported) {
      return this.emitStatus({
        status: 'unavailable',
        reason: probe.reason ?? 'WebGL is unavailable in this browser.',
      });
    }

    this.quality = this.computeQualityProfile(probe.isSoftwareGl);
    this.manor.setShadowsEnabled(this.quality.shadowsEnabled);
    this.foyer.setShadowsEnabled(this.quality.shadowsEnabled);
    this.bedroom.setShadowsEnabled(this.quality.shadowsEnabled);
    this.ghostRealm.setShadowsEnabled(this.quality.shadowsEnabled);
    this.characters.setShadowsEnabled(this.quality.shadowsEnabled);

    try {
      const renderer = this.deps.createRenderer
        ? this.deps.createRenderer({
            antialias: this.quality.antialias,
            powerPreference: 'high-performance',
          })
        : new THREE.WebGLRenderer({
            antialias: this.quality.antialias,
            powerPreference: 'high-performance',
            alpha: false,
          });

      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.12;
      renderer.shadowMap.enabled = this.quality.shadowsEnabled;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;

      this.currentPixelRatio = this.quality.maxPixelRatio;
      renderer.setPixelRatio(this.currentPixelRatio);

      const { width, height } = this.measureSize();
      renderer.setSize(width, height, false);
      renderer.domElement.style.display = 'block';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      renderer.domElement.style.pointerEvents = 'none';
      renderer.domElement.setAttribute('aria-hidden', 'true');

      if (this.quality.useEnvironmentMap) {
        const envTex = this.deps.createEnvironmentTexture
          ? this.deps.createEnvironmentTexture(renderer)
          : this.buildDefaultEnvironmentTexture(renderer);
        if (envTex) {
          this.scene.environment = envTex;
        }
      }

      if (!this.quality.isSoftwareGl && typeof renderer.compile === 'function') {
        try {
          renderer.compile(this.scene, this.camera);
        } catch {
          // Ignore shader pre-warm failure on mock/partial renderers
        }
      }

      this.renderer = renderer;
      this.container.appendChild(renderer.domElement);
      this.bindRuntimeListeners();

      this.emitStatus({
        status: 'ready',
        qualityTier: this.quality.tier,
      });

      this.renderFrame();
      this.scheduleNextTick();
      return this.statusInfo;
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? `3D rendering unavailable (${err.message}).`
          : '3D rendering failed to initialize.';
      this.cleanupRendererOnly();
      return this.emitStatus({
        status: 'unavailable',
        reason: msg,
      });
    }
  }

  public updateScene(input: ManorSceneInput): void {
    if (this.disposed) return;
    this.sceneInput = input;
    this.applySceneInput(input);
    if (this.statusInfo.status === 'ready') {
      this.renderFrame();
    }
  }

  public applyMovementMessage(message: MovementServerMessage): void {
    if (this.disposed) return;
    this.characters.applyMovementMessage(message, this.prefersReducedMotion);
  }

  public handleResize(): void {
    if (this.disposed || !this.renderer) return;
    const { width, height } = this.measureSize();
    if (width <= 0 || height <= 0) return;

    this.quality = this.computeQualityProfile(this.quality.isSoftwareGl);
    this.manor.setShadowsEnabled(this.quality.shadowsEnabled);
    this.foyer.setShadowsEnabled(this.quality.shadowsEnabled);
    this.bedroom.setShadowsEnabled(this.quality.shadowsEnabled);
    this.ghostRealm.setShadowsEnabled(this.quality.shadowsEnabled);
    this.characters.setShadowsEnabled(this.quality.shadowsEnabled);

    this.currentPixelRatio = Math.min(this.currentPixelRatio, this.quality.maxPixelRatio);
    this.renderer.setPixelRatio(this.currentPixelRatio);
    this.renderer.setSize(width, height, false);

    const aspect = width / height;
    this.camera.aspect = aspect;
    this.applyCameraPreset(aspect, true, 0);
    this.camera.updateProjectionMatrix();

    if (this.statusInfo.status === 'ready' && !this.pausedRendering) {
      this.renderFrame();
    }
  }

  public setReducedMotion(enabled: boolean): void {
    if (this.disposed) return;
    this.prefersReducedMotion = enabled;
    if (enabled) {
      this.executionAccentElapsedSec = null;
    }
    this.applySceneInput(this.sceneInput);
    if (enabled) {
      const { width, height } = this.measureSize();
      const aspect = height > 0 ? width / height : 16 / 9;
      this.applyCameraPreset(aspect, true, 0);
      this.applyLightingStep(0, true);
    }
    if (this.statusInfo.status === 'ready') {
      this.renderFrame(0);
    }
  }

  public simulateContextLost(): void {
    if (this.disposed) return;
    this.pausedRendering = true;
    this.cancelScheduledLoop();
    this.emitStatus({
      status: 'context_lost',
      reason: '3D graphics context was lost. Match controls remain active.',
      qualityTier: this.quality.tier,
    });
  }

  public simulateContextRestored(): void {
    if (this.disposed) return;
    this.pausedRendering = false;
    this.emitStatus({
      status: 'ready',
      qualityTier: this.quality.tier,
    });
    this.renderFrame();
    this.scheduleNextTick();
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.cancelScheduledLoop();
    this.unbindRuntimeListeners();
    this.characters.dispose();
    disposeSceneResources(this.scene);
    this.cleanupRendererOnly();
  }

  private emitStatus(next: ManorEngineStatusInfo): ManorEngineStatusInfo {
    this.statusInfo = next;
    this.onStatusChange?.(next);
    return next;
  }

  private buildDefaultEnvironmentTexture(renderer: ManorRendererLike): THREE.Texture | null {
    if (typeof THREE.PMREMGenerator !== 'function') return null;
    try {
      const pmrem = new THREE.PMREMGenerator(renderer as unknown as THREE.WebGLRenderer);
      const envScene = new RoomEnvironment();
      const target = pmrem.fromScene(envScene, 0.04);
      pmrem.dispose();
      envScene.traverse((obj) => {
        const m = obj as THREE.Mesh;
        m.geometry?.dispose?.();
        if (m.material) {
          if (Array.isArray(m.material)) m.material.forEach((mat) => mat.dispose());
          else m.material.dispose();
        }
      });
      return target.texture;
    } catch {
      return null;
    }
  }

  private measureSize(): { width: number; height: number } {
    if (this.deps.getViewportSize) {
      return this.deps.getViewportSize();
    }
    const rect = this.container.getBoundingClientRect?.();
    const width =
      rect && rect.width > 0
        ? rect.width
        : this.container.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1280);
    const height =
      rect && rect.height > 0
        ? rect.height
        : this.container.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 720);
    return { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) };
  }

  private readReducedMotion(): boolean {
    if (this.deps.getReducedMotion) return this.deps.getReducedMotion();
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }
    return false;
  }

  private computeQualityProfile(isSoftwareGl: boolean): ManorQualityProfile {
    const { width } = this.measureSize();
    const dpr =
      this.deps.getDevicePixelRatio?.() ??
      (typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
    const coarse =
      this.deps.isCoarsePointer?.() ??
      (typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(pointer: coarse)').matches
        : false);
    return resolveManorQualityProfile({
      viewportWidth: width,
      devicePixelRatio: dpr,
      isSoftwareGl,
      isCoarsePointer: coarse,
    });
  }

  private applySceneInput(input: ManorSceneInput): void {
    if (typeof input.serverTime === 'number' && Number.isFinite(input.serverTime)) {
      this.serverClockOffsetMs = input.serverTime - Date.now();
    }
    const localId = !input.isDisplayMode ? input.localPlayerId ?? null : null;
    this.characters.setLocalPlayerId(localId);

    const seatRadius = this.characters.updatePlayers(
      input.players,
      input.phase,
      this.prefersReducedMotion
    );
    // Keep table cleanly proportioned inside the seat ring
    this.manor.setTableRadius(seatRadius - 0.72);

    const zoneChanged = this.updateExileChoreography(Date.now());

    const phaseChanged = input.phase !== this.lastAppliedPhase;
    this.lastAppliedPhase = input.phase;

    this.targetLighting = resolveZoneLightingPreset(
      this.activeZone,
      input.phase,
      input.isPaused
    );

    if (zoneChanged) {
      this.applyCameraPreset(this.camera.aspect, true, 0);
      this.camera.updateProjectionMatrix();
    }

    // Trigger one-shot gentle EXECUTION accent ONLY on live transitions (never on initial mount/reconnect)
    if (this.lightingInitialized && phaseChanged) {
      if (input.phase === 'EXECUTION' && !input.isPaused && !this.prefersReducedMotion) {
        this.executionAccentElapsedSec = 0;
      } else {
        this.executionAccentElapsedSec = null;
      }
    } else if (input.isPaused || this.prefersReducedMotion) {
      this.executionAccentElapsedSec = null;
    }

    // Snap immediately on first hydration, under reduced motion, or while engine is paused/headless
    const snapImmediately =
      !this.lightingInitialized ||
      this.prefersReducedMotion ||
      this.statusInfo.status !== 'ready';
    this.applyLightingStep(0, snapImmediately);
    this.lightingInitialized = true;
  }

  private updateExileChoreography(localNowMs: number): boolean {
    const input = this.sceneInput;
    const j = input.judgment;
    const prevZone = this.activeZone;

    if (
      input.phase !== 'EXECUTION' ||
      !j ||
      j.stage !== 'exile' ||
      !j.exilePlayerId ||
      j.exileStartsAt == null ||
      j.exileDurationMs <= 0
    ) {
      this.activeExileFrame = null;
      this.activeExileEventId = null;
      this.frozenExileProgress = null;
      this.manor.setPassageDoorOpen(0);
      this.foyer.setFrontDoorOpen(0);
      this.characters.setExileOverride(null);

      const nextZone = this.resolveActiveSceneZone(input);
      this.activeZone = nextZone;
      this.manor.root.visible = nextZone === 'council';
      this.foyer.root.visible = nextZone === 'foyer';
      this.bedroom.root.visible = nextZone === 'bedroom';
      this.ghostRealm.root.visible = nextZone === 'ghost_realm';
      this.characters.setActiveZone(nextZone);
      return prevZone !== nextZone;
    }

    if (this.activeExileEventId !== j.eventId) {
      this.activeExileEventId = j.eventId;
      this.frozenExileProgress = null;
    }

    let progress: number;
    if (input.isPaused) {
      if (this.frozenExileProgress !== null) {
        progress = this.frozenExileProgress;
      } else {
        const refNow =
          typeof input.pausedAt === 'number' && Number.isFinite(input.pausedAt)
            ? input.pausedAt
            : localNowMs + this.serverClockOffsetMs;
        progress = Math.max(0, Math.min(1, (refNow - j.exileStartsAt) / j.exileDurationMs));
        this.frozenExileProgress = progress;
      }
    } else {
      this.frozenExileProgress = null;
      const serverNow = localNowMs + this.serverClockOffsetMs;
      progress = Math.max(0, Math.min(1, (serverNow - j.exileStartsAt) / j.exileDurationMs));
    }

    const ordered = [...input.players].sort(
      (a, b) => a.seatIndex - b.seatIndex || a.id.localeCompare(b.id)
    );
    const slotIdx = ordered.findIndex((p) => p.id === j.exilePlayerId);
    const seatSlot = slotIdx >= 0 ? slotIdx : 0;

    const frame = evaluateExileTimeline(progress, seatSlot, ordered.length || 6);
    this.activeExileFrame = frame;

    // Prior ghosts (not the active exile victim) stay isolated inside Ghost Realm even while living spectators watch Exile
    const resolvedViewerZone = this.resolveActiveSceneZone(input);
    if (resolvedViewerZone === 'ghost_realm') {
      this.activeZone = 'ghost_realm';
      this.manor.root.visible = false;
      this.foyer.root.visible = false;
      this.bedroom.root.visible = false;
      this.ghostRealm.root.visible = true;
      this.characters.setExileOverride(null);
      this.characters.setActiveZone('ghost_realm');
      return prevZone !== 'ghost_realm';
    }

    const nextZone: ActiveSceneZone = frame.zone;
    this.activeZone = nextZone;
    this.manor.root.visible = nextZone === 'council';
    this.foyer.root.visible = nextZone === 'foyer';
    this.bedroom.root.visible = false;
    this.ghostRealm.root.visible = false;

    this.manor.setPassageDoorOpen(frame.passageDoorOpen);
    this.foyer.setFrontDoorOpen(frame.frontDoorOpen);
    this.characters.setActiveZone(nextZone);
    this.characters.setExileOverride({
      playerId: j.exilePlayerId,
      zone: frame.zone,
      pose: frame.pose,
      x: frame.x,
      z: frame.z,
      yaw: frame.yaw,
      speed: frame.speed,
      exteriorFade: frame.exteriorFade,
    });

    return prevZone !== nextZone;
  }

  private applyLightingStep(dtSec: number, immediate: boolean): void {
    const preset = this.targetLighting;
    const lambda = preset.dampLambda;

    if (!immediate && this.executionAccentElapsedSec !== null && !this.sceneInput.isPaused) {
      this.executionAccentElapsedSec += dtSec;
      if (this.executionAccentElapsedSec >= 1.8) {
        this.executionAccentElapsedSec = null;
      }
    }

    const accentScale = computeExecutionAccentMultiplier(
      this.executionAccentElapsedSec,
      this.prefersReducedMotion || this.sceneInput.isPaused
    );

    const targetKey = preset.keyIntensity * accentScale;
    const targetChandelier = preset.chandelierIntensity * accentScale;
    const targetCandelabra =
      preset.candelabraIntensity * (1 + (1 - accentScale) * 0.28);

    if (immediate) {
      this.manor.hemiLight.intensity = preset.hemiIntensity;
      this.manor.keyLight.intensity = targetKey;
      this.manor.rimLight.intensity = preset.rimIntensity;
      this.manor.candelabraGlowLight.intensity = targetCandelabra;
      this.manor.chandelierLight.intensity = targetChandelier;
      this.manor.windowGlassMat.emissiveIntensity = preset.windowEmissiveIntensity;
      if (this.scene.fog instanceof THREE.FogExp2) {
        this.scene.fog.density = preset.fogDensity;
      }
    } else {
      this.manor.hemiLight.intensity = THREE.MathUtils.damp(
        this.manor.hemiLight.intensity,
        preset.hemiIntensity,
        lambda,
        dtSec
      );
      this.manor.keyLight.intensity = THREE.MathUtils.damp(
        this.manor.keyLight.intensity,
        targetKey,
        lambda,
        dtSec
      );
      this.manor.rimLight.intensity = THREE.MathUtils.damp(
        this.manor.rimLight.intensity,
        preset.rimIntensity,
        lambda,
        dtSec
      );
      this.manor.candelabraGlowLight.intensity = THREE.MathUtils.damp(
        this.manor.candelabraGlowLight.intensity,
        targetCandelabra,
        lambda,
        dtSec
      );
      this.manor.chandelierLight.intensity = THREE.MathUtils.damp(
        this.manor.chandelierLight.intensity,
        targetChandelier,
        lambda,
        dtSec
      );
      this.manor.windowGlassMat.emissiveIntensity = THREE.MathUtils.damp(
        this.manor.windowGlassMat.emissiveIntensity,
        preset.windowEmissiveIntensity,
        lambda,
        dtSec
      );
      if (this.scene.fog instanceof THREE.FogExp2) {
        this.scene.fog.density = THREE.MathUtils.damp(
          this.scene.fog.density,
          preset.fogDensity,
          lambda,
          dtSec
        );
      }
    }

    dampColorHex(this.manor.hemiLight.color, preset.hemiSkyColor, lambda, dtSec, immediate);
    dampColorHex(this.manor.hemiLight.groundColor, preset.hemiGroundColor, lambda, dtSec, immediate);
    dampColorHex(this.manor.keyLight.color, preset.keyColor, lambda, dtSec, immediate);
    dampColorHex(this.manor.rimLight.color, preset.rimColor, lambda, dtSec, immediate);
    dampColorHex(this.manor.candelabraGlowLight.color, preset.candelabraColor, lambda, dtSec, immediate);
    dampColorHex(this.manor.chandelierLight.color, preset.chandelierColor, lambda, dtSec, immediate);
    dampColorHex(this.manor.windowGlassMat.emissive, preset.windowEmissiveColor, lambda, dtSec, immediate);
    dampColorHex(this.manor.flameMat.color, preset.flameColor, lambda, dtSec, immediate);

    if (this.scene.background instanceof THREE.Color) {
      dampColorHex(this.scene.background, preset.backgroundColor, lambda, dtSec, immediate);
      if (this.scene.fog instanceof THREE.FogExp2) {
        this.scene.fog.color.copy(this.scene.background);
      }
    }
  }

  private applyCameraPreset(aspect: number, immediate: boolean, dtSec: number): void {
    if (this.activeZone === 'council') {
      // Fixed Cinematic Council Camera — strictly zero sway, responsive to 6–20 seats & aspect ratio
      const framing = computeCouncilCameraFraming(this.sceneInput.players.length, aspect);
      if (this.camera.fov !== framing.fov) {
        this.camera.fov = framing.fov;
        this.camera.updateProjectionMatrix();
      }
      _camDesired.set(framing.x, framing.y, framing.z);
      _camTarget.set(framing.targetX, framing.targetY, framing.targetZ);
      this.camera.position.copy(_camDesired);
      this.camera.lookAt(_camTarget);
      return;
    }

    if (this.activeZone === 'bedroom') {
      const targetFov = aspect < 1 ? 52 : 44;
      if (this.camera.fov !== targetFov) {
        this.camera.fov = targetFov;
        this.camera.updateProjectionMatrix();
      }

      if (this.sceneInput.phase === 'NIGHT_INTRO') {
        const localId = !this.sceneInput.isDisplayMode ? this.sceneInput.localPlayerId ?? null : null;
        const focus = localId ? this.characters.getAvatarPosition(localId) : null;
        if (focus) {
          _camTarget.set(focus.x * 0.55, 0.95, focus.z * 0.45 - 0.55);
          _camDesired.set(
            THREE.MathUtils.clamp(focus.x * 0.52, -2.5, 2.5),
            4.55,
            THREE.MathUtils.clamp(focus.z * 0.35 + 4.35, 2.8, 5.5)
          );
        } else {
          _camTarget.set(0, 0.95, -0.8);
          _camDesired.set(0, 4.65, 4.65);
        }
      } else {
        // NIGHT_ACTIONS / NIGHT_RESOLUTION: calm bedside framing on the sleeping avatar
        _camTarget.set(BEDROOM_BED_ANCHOR.x + 0.15, BED_MATTRESS_TOP_Y + 0.15, BEDROOM_BED_ANCHOR.z - 0.25);
        _camDesired.set(aspect < 1 ? 0.0 : -1.85, 3.15, 0.85);
      }

      if (immediate) {
        this.camera.position.copy(_camDesired);
      } else {
        const lambda = 4.2;
        this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _camDesired.x, lambda, dtSec);
        this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _camDesired.y, lambda, dtSec);
        this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _camDesired.z, lambda, dtSec);
      }
      this.camera.lookAt(_camTarget);
      return;
    }

    if (this.activeZone === 'ghost_realm') {
      const targetFov = aspect < 1 ? 54 : 46;
      if (this.camera.fov !== targetFov) {
        this.camera.fov = targetFov;
        this.camera.updateProjectionMatrix();
      }
      const localId = !this.sceneInput.isDisplayMode ? this.sceneInput.localPlayerId ?? null : null;
      const focus = localId ? this.characters.getAvatarPosition(localId) : null;
      if (focus) {
        _camTarget.set(focus.x * 0.72, 0.95, focus.z * 0.68 - 0.35);
        _camDesired.set(
          THREE.MathUtils.clamp(focus.x * 0.65, -4.4, 4.4),
          5.35,
          THREE.MathUtils.clamp(focus.z * 0.55 + 6.4, -1.8, 7.6)
        );
      } else {
        _camTarget.set(0, 0.95, -0.4);
        _camDesired.set(0, aspect < 1 ? 6.2 : 5.5, aspect < 1 ? 7.6 : 7.2);
      }
      if (immediate) {
        this.camera.position.copy(_camDesired);
      } else {
        const lambda = 4.4;
        this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _camDesired.x, lambda, dtSec);
        this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _camDesired.y, lambda, dtSec);
        this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _camDesired.z, lambda, dtSec);
      }
      this.camera.lookAt(_camTarget);
      return;
    }

    // Grand Foyer camera: fixed threshold framing for Exile, or interior elevated follow/overview for Lobby/Morning
    if (this.activeExileFrame && this.activeExileFrame.zone === 'foyer') {
      const targetFov = aspect < 1 ? 56 : 50;
      if (this.camera.fov !== targetFov) {
        this.camera.fov = targetFov;
        this.camera.updateProjectionMatrix();
      }
      _camDesired.set(1.55, 3.1, -8.3);
      _camTarget.set(0, 1.25, 3.2);
      this.camera.position.copy(_camDesired);
      this.camera.lookAt(_camTarget);
      return;
    }

    const targetFov = aspect < 1 ? 54 : 46;
    if (this.camera.fov !== targetFov) {
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
    }

    const localId = !this.sceneInput.isDisplayMode ? this.sceneInput.localPlayerId ?? null : null;
    const focus = localId ? this.characters.getAvatarPosition(localId) : null;

    if (focus) {
      const targetX = THREE.MathUtils.clamp(focus.x * 0.65, -4.6, 4.6);
      const targetZ = THREE.MathUtils.clamp(focus.z * 0.55 + 7.9, -2.5, 8.2);
      _camTarget.set(focus.x * 0.72, 1.0, focus.z * 0.62 - 0.6);
      _camDesired.set(targetX, 6.1, targetZ);
    } else {
      _camTarget.set(0, 1.15, -2.2);
      _camDesired.set(0, aspect < 1 ? 6.8 : 6.0, aspect < 1 ? 8.15 : 8.0);
    }

    if (immediate) {
      this.camera.position.copy(_camDesired);
    } else {
      const lambda = 4.5;
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _camDesired.x, lambda, dtSec);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _camDesired.y, lambda, dtSec);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _camDesired.z, lambda, dtSec);
    }
    this.camera.lookAt(_camTarget);
  }

  private renderFrame(dtSec = 0): void {
    if (this.disposed || !this.renderer || this.pausedRendering) return;

    const exileZoneChanged = this.updateExileChoreography(Date.now());
    const motionActive = !this.prefersReducedMotion && !this.sceneInput.isPaused;
    if (this.getMovementIntent && !this.sceneInput.isDisplayMode && !this.sceneInput.isPaused) {
      const intent = this.getMovementIntent();
      this.characters.setLocalMovementIntent(intent.dx, intent.dz, motionActive);
    } else {
      this.characters.setLocalMovementIntent(0, 0, false);
    }
    if (motionActive) {
      this.elapsedSec += dtSec;
      const amp = this.targetLighting.flameBreathAmplitude;
      const activeFlames =
        this.activeZone === 'foyer'
          ? this.foyer.flames
          : this.activeZone === 'bedroom'
            ? this.bedroom.flames
            : this.activeZone === 'ghost_realm'
              ? this.ghostRealm.flames
              : this.manor.flames;
      for (const f of activeFlames) {
        const wave = Math.sin(this.elapsedSec * 4.2 + f.phaseOffset);
        f.mesh.scale.y = f.baseScaleY * (1 + wave * amp);
        f.mesh.position.y = f.baseY + wave * (amp * 0.05);
      }
      if (this.activeZone === 'foyer') {
        this.foyer.fireplaceLight.intensity = 2.55 + Math.sin(this.elapsedSec * 6.5) * 0.16;
      } else if (this.activeZone === 'bedroom') {
        this.bedroom.candleLight.intensity = 1.85 + Math.sin(this.elapsedSec * 5.1) * 0.12;
        this.bedroom.hearthLight.intensity = 1.45 + Math.sin(this.elapsedSec * 6.8 + 0.9) * 0.14;
      } else if (this.activeZone === 'ghost_realm') {
        this.ghostRealm.basinGlowLight.intensity = 1.9 + Math.sin(this.elapsedSec * 2.4) * 0.14;
        this.ghostRealm.updateShrines(this.activeGhostStationIds, this.elapsedSec, false);
      }
      this.characters.animateMovement(dtSec, this.elapsedSec, false, false, this.camera);
    } else if (this.prefersReducedMotion) {
      if (this.activeZone === 'ghost_realm') {
        this.ghostRealm.updateShrines(this.activeGhostStationIds, this.elapsedSec, true);
      }
      this.characters.animateMovement(0, this.elapsedSec, false, true, this.camera);
    }

    if (this.activeZone === 'ghost_realm' || this.nearbyGhostStationId !== null) {
      this.syncNearbyGhostStation();
    }

    // Smoothly damp lighting toward active phase mood (snap immediately only under reduced motion)
    if (this.prefersReducedMotion) {
      this.applyLightingStep(0, true);
    } else if (dtSec > 0) {
      this.applyLightingStep(dtSec, false);
    }
    this.applyCameraPreset(this.camera.aspect, dtSec === 0 || exileZoneChanged, dtSec);
    this.renderer.render(this.scene, this.camera);
  }

  private scheduleNextTick(): void {
    if (this.disposed || this.pausedRendering || this.statusInfo.status !== 'ready') return;
    if (typeof document !== 'undefined' && document.hidden) return;

    if (this.quality.isSoftwareGl) {
      this.afterSoftwareDraw(() => {
        if (this.disposed || this.pausedRendering) return;
        this.tickFrame();
      });
      return;
    }

    if (typeof requestAnimationFrame === 'function') {
      this.frameId = requestAnimationFrame(() => {
        this.frameId = 0;
        this.tickFrame();
      });
    }
  }

  private tickFrame(): void {
    if (this.disposed || this.pausedRendering) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const rawDtMs = this.lastTickMs > 0 ? now - this.lastTickMs : 16.7;
    this.lastTickMs = now;
    const dtSec = Math.min(0.1, Math.max(0.001, rawDtMs / 1000));

    // Adaptive DPR drop on sluggish mobile hardware without context rebuild
    if (this.quality.tier === 'mobile_conservative' && this.currentPixelRatio > 1 && this.renderer) {
      if (rawDtMs > 46) {
        this.slowFrameCount += 1;
        if (this.slowFrameCount >= 24) {
          this.currentPixelRatio = 1;
          this.renderer.setPixelRatio(1);
          this.slowFrameCount = 0;
        }
      } else {
        this.slowFrameCount = Math.max(0, this.slowFrameCount - 1);
      }
    }

    this.renderFrame(dtSec);
    this.scheduleNextTick();
  }

  private afterSoftwareDraw(cb: () => void): void {
    if (typeof window === 'undefined' || !this.renderer?.getContext) {
      this.softwareTimerId = globalThis.setTimeout(cb, 80) as unknown as number;
      return;
    }
    try {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      if (typeof gl.fenceSync === 'function' && typeof gl.getSyncParameter === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (this.disposed) return;
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            this.softwareTimerId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            this.softwareTimerId = window.setTimeout(cb, 80);
          }
        };
        this.softwareTimerId = window.setTimeout(poll, 5);
        return;
      }
    } catch {
      // Fallback below
    }
    this.softwareTimerId = window.setTimeout(cb, 80);
  }

  private cancelScheduledLoop(): void {
    if (this.frameId !== 0 && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.frameId);
      this.frameId = 0;
    }
    if (this.softwareTimerId !== 0) {
      clearTimeout(this.softwareTimerId);
      this.softwareTimerId = 0;
    }
  }

  private bindRuntimeListeners(): void {
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      this.resizeObserver.observe(this.container);
    } else if (typeof window !== 'undefined') {
      this.handleWindowResizeBound = () => this.handleResize();
      window.addEventListener('resize', this.handleWindowResizeBound);
    }

    if (typeof document !== 'undefined') {
      this.handleVisibilityChangeBound = () => {
        if (this.disposed) return;
        if (document.hidden) {
          this.cancelScheduledLoop();
        } else if (this.statusInfo.status === 'ready' && !this.pausedRendering) {
          this.lastTickMs = 0;
          this.scheduleNextTick();
        }
      };
      document.addEventListener('visibilitychange', this.handleVisibilityChangeBound);
    }

    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      this.motionMediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.handleMotionChangeBound = (e: MediaQueryListEvent) => {
        this.setReducedMotion(e.matches);
      };
      this.motionMediaQuery.addEventListener?.('change', this.handleMotionChangeBound);
    }

    if (this.renderer?.domElement && typeof this.renderer.domElement.addEventListener === 'function') {
      this.handleContextLostBound = (e: Event) => {
        e.preventDefault?.();
        this.simulateContextLost();
      };
      this.handleContextRestoredBound = () => {
        this.simulateContextRestored();
      };
      this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLostBound);
      this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestoredBound);
    }
  }

  private unbindRuntimeListeners(): void {
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;

    if (this.handleWindowResizeBound && typeof window !== 'undefined') {
      window.removeEventListener('resize', this.handleWindowResizeBound);
      this.handleWindowResizeBound = null;
    }

    if (this.handleVisibilityChangeBound && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChangeBound);
      this.handleVisibilityChangeBound = null;
    }

    if (this.motionMediaQuery && this.handleMotionChangeBound) {
      this.motionMediaQuery.removeEventListener?.('change', this.handleMotionChangeBound);
      this.handleMotionChangeBound = null;
      this.motionMediaQuery = null;
    }

    if (this.renderer?.domElement && typeof this.renderer.domElement.removeEventListener === 'function') {
      if (this.handleContextLostBound) {
        this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLostBound);
        this.handleContextLostBound = null;
      }
      if (this.handleContextRestoredBound) {
        this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestoredBound);
        this.handleContextRestoredBound = null;
      }
    }
  }

  private cleanupRendererOnly(): void {
    if (!this.renderer) return;
    try {
      this.renderer.domElement?.remove?.();
    } catch {
      // Ignore DOM removal errors during teardown
    }
    try {
      this.renderer.dispose();
    } catch {
      // Ignore disposal failures on partial renderers
    }
    this.renderer = null;
  }
}
