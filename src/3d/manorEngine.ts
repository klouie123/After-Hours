import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CouncilCharacterManager } from './councilCharacters.ts';
import { buildProceduralGothicManor, type ProceduralManorHandle } from './proceduralManor.ts';
import {
  detectWebGLSupport,
  resolveManorQualityProfile,
  type WebGLProbeResult,
} from './qualityProfile.ts';
import type {
  ManorEngineStatusInfo,
  ManorQualityProfile,
  ManorSceneInput,
} from './types.ts';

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
  private readonly deps: ManorEngineDependencies;

  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly manor: ProceduralManorHandle;
  public readonly characters: CouncilCharacterManager;

  private renderer: ManorRendererLike | null = null;
  private quality: ManorQualityProfile;
  private statusInfo: ManorEngineStatusInfo = { status: 'idle' };
  private disposed = false;
  private started = false;
  private pausedRendering = false;
  private prefersReducedMotion = false;
  private sceneInput: ManorSceneInput;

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
    deps?: ManorEngineDependencies;
  }) {
    this.container = options.container;
    this.sceneInput = options.initialInput;
    this.onStatusChange = options.onStatusChange;
    this.deps = options.deps ?? {};

    this.prefersReducedMotion = this.readReducedMotion();
    this.quality = this.computeQualityProfile(false);

    // Core Three.js scene graph & atmosphere
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0d0f15);
    this.scene.fog = new THREE.FogExp2(0x0d0f15, 0.036);

    const { width, height } = this.measureSize();
    const aspect = height > 0 ? width / height : 16 / 9;
    this.camera = new THREE.PerspectiveCamera(aspect < 1 ? 50 : 40, aspect, 0.25, 60);
    this.applyCameraPreset(aspect, true, 0);

    this.manor = buildProceduralGothicManor({
      shadowsEnabled: this.quality.shadowsEnabled,
      shadowMapSize: this.quality.shadowMapSize,
    });
    this.scene.add(this.manor.root);

    this.characters = new CouncilCharacterManager(this.quality.shadowsEnabled);
    this.scene.add(this.characters.root);

    this.applySceneInput(this.sceneInput);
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

  public handleResize(): void {
    if (this.disposed || !this.renderer) return;
    const { width, height } = this.measureSize();
    if (width <= 0 || height <= 0) return;

    this.quality = this.computeQualityProfile(this.quality.isSoftwareGl);
    this.manor.setShadowsEnabled(this.quality.shadowsEnabled);
    this.characters.setShadowsEnabled(this.quality.shadowsEnabled);

    this.currentPixelRatio = Math.min(this.currentPixelRatio, this.quality.maxPixelRatio);
    this.renderer.setPixelRatio(this.currentPixelRatio);
    this.renderer.setSize(width, height, false);

    const aspect = width / height;
    this.camera.fov = aspect < 1 ? 50 : 40;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.applyCameraPreset(aspect, true, 0);

    if (this.statusInfo.status === 'ready' && !this.pausedRendering) {
      this.renderFrame();
    }
  }

  public setReducedMotion(enabled: boolean): void {
    if (this.disposed) return;
    this.prefersReducedMotion = enabled;
    this.applySceneInput(this.sceneInput);
    if (enabled) {
      const { width, height } = this.measureSize();
      const aspect = height > 0 ? width / height : 16 / 9;
      this.applyCameraPreset(aspect, true, 0);
    }
    if (this.statusInfo.status === 'ready') {
      this.renderFrame();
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
    const seatRadius = this.characters.updatePlayers(
      input.players,
      input.phase,
      this.prefersReducedMotion
    );
    // Keep table cleanly proportioned inside the seat ring
    this.manor.setTableRadius(seatRadius - 0.72);

    // Subtle decorative phase atmosphere (zero private data)
    switch (input.phase) {
      case 'NIGHT_INTRO':
      case 'NIGHT_ACTIONS':
      case 'NIGHT_RESOLUTION':
        this.manor.hemiLight.intensity = 0.44;
        this.manor.keyLight.intensity = 0.92;
        this.manor.rimLight.intensity = 0.95;
        this.manor.candelabraGlowLight.intensity = 2.6;
        this.manor.chandelierLight.intensity = 0.85;
        break;
      case 'VOTING':
      case 'EXECUTION':
        this.manor.hemiLight.intensity = 0.56;
        this.manor.keyLight.intensity = 1.25;
        this.manor.rimLight.intensity = 0.65;
        this.manor.candelabraGlowLight.intensity = 2.4;
        this.manor.chandelierLight.intensity = 1.35;
        break;
      case 'MORNING_ANNOUNCEMENT':
      case 'DISCUSSION':
        this.manor.hemiLight.intensity = 0.68;
        this.manor.keyLight.intensity = 1.45;
        this.manor.rimLight.intensity = 0.68;
        this.manor.candelabraGlowLight.intensity = 2.1;
        this.manor.chandelierLight.intensity = 1.45;
        break;
      default:
        this.manor.hemiLight.intensity = 0.62;
        this.manor.keyLight.intensity = 1.35;
        this.manor.rimLight.intensity = 0.72;
        this.manor.candelabraGlowLight.intensity = 2.35;
        this.manor.chandelierLight.intensity = 1.25;
        break;
    }
  }

  private applyCameraPreset(aspect: number, immediate: boolean, dtSec: number): void {
    const isPortrait = aspect < 1;
    const baseX = 0;
    const baseY = isPortrait ? 5.6 : 4.65;
    const baseZ = isPortrait ? 9.6 : 7.85;

    const motionActive = !this.prefersReducedMotion && !this.sceneInput.isPaused && !this.pausedRendering;
    const swayX = motionActive ? Math.sin(this.elapsedSec * 0.22) * 0.18 : 0;
    const swayY = motionActive ? Math.cos(this.elapsedSec * 0.17) * 0.05 : 0;

    _camDesired.set(baseX + swayX, baseY + swayY, baseZ);

    if (immediate) {
      this.camera.position.copy(_camDesired);
    } else {
      const lambda = 3.2;
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _camDesired.x, lambda, dtSec);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _camDesired.y, lambda, dtSec);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _camDesired.z, lambda, dtSec);
    }
    this.camera.lookAt(_camTarget);
  }

  private renderFrame(dtSec = 0): void {
    if (this.disposed || !this.renderer || this.pausedRendering) return;

    const motionActive = !this.prefersReducedMotion && !this.sceneInput.isPaused;
    if (motionActive) {
      this.elapsedSec += dtSec;
      // Subtle restrained candle breath (never strobing)
      for (const f of this.manor.flames) {
        const wave = Math.sin(this.elapsedSec * 4.2 + f.phaseOffset);
        f.mesh.scale.y = f.baseScaleY * (1 + wave * 0.075);
        f.mesh.position.y = f.baseY + wave * 0.004;
      }
      this.characters.animateIdle(this.elapsedSec, false, false);
    }

    this.applyCameraPreset(this.camera.aspect, dtSec === 0, dtSec);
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
