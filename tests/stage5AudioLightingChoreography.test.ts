import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import type { ClientGameState, GamePhase, PublicPlayer } from '../shared/types.ts';
import { createDefaultSettings } from '../game/roles/roleRegistry.ts';
import {
  computeExecutionAccentMultiplier,
  PAUSED_LIGHTING_SCALE,
  resolveManorLightingPreset,
} from '../src/3d/lightingChoreography.ts';
import { ManorEngine, type ManorRendererLike } from '../src/3d/manorEngine.ts';
import { buildPublicManorSceneInput } from '../src/3d/sceneInput.ts';
import {
  AfterHoursAudioEngine,
  computeMixedLevels,
  DEFAULT_AUDIO_PREFS,
  PAUSED_AMBIENCE_MULTIPLIER,
} from '../src/services/audio.ts';
import { PHASE_ATMOSPHERE } from '../src/services/audioRegistry.ts';

type TestFn = (name: string, fn: () => void | Promise<void>) => void;

const ALL_PHASES: GamePhase[] = [
  'LOBBY',
  'ROLE_ASSIGNMENT',
  'ROLE_BRIEFING',
  'NIGHT_INTRO',
  'NIGHT_ACTIONS',
  'NIGHT_RESOLUTION',
  'MORNING_ANNOUNCEMENT',
  'DISCUSSION',
  'VOTING',
  'EXECUTION',
  'VICTORY_CHECK',
  'GAME_OVER',
];

function makePublicPlayers(count: number): PublicPlayer[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `p-${idx + 1}`,
    name: `Guest ${idx + 1}`,
    avatar: 'lantern',
    isHost: idx === 0,
    isReady: true,
    isAlive: true,
    isConnected: true,
    seatIndex: idx,
    joinedAt: 1000 + idx,
  }));
}

function makeSceneState(
  phase: GamePhase,
  options: { isPaused?: boolean; isDisplayMode?: boolean; roleId?: 'assassin' | 'detective' } = {}
): ClientGameState {
  const players = makePublicPlayers(6);
  const isDisplayMode = options.isDisplayMode ?? false;
  return {
    roomCode: 'S5TEST',
    roomId: 'room-s5',
    phase,
    dayNumber: phase === 'LOBBY' ? 0 : 1,
    revision: 1,
    serverTime: 10_000,
    phaseStartedAt: 9_000,
    phaseDeadlineAt: null,
    isDisplayMode,
    settings: createDefaultSettings(6, { gameMode: '3d' }),
    players,
    self: isDisplayMode ? null : players[0],
    pause: {
      isPaused: options.isPaused ?? false,
      pausedAt: options.isPaused ? 9_500 : null,
      pausedByPlayerId: options.isPaused ? 'p-1' : null,
      pausedByName: options.isPaused ? 'Guest 1' : null,
      pausedFromPhase: options.isPaused ? phase : null,
      pausedRemainingMs: options.isPaused ? 12_000 : null,
      pauseVersion: options.isPaused ? 1 : 0,
      canResume: options.isPaused ?? false,
      initiatorConnected: true,
    },
    narrator: {
      id: `nar-${phase}`,
      type: 'system',
      dayNumber: 1,
      phase,
      title: 'Test Narrator',
      lines: ['Test line'],
      scene: 'manor_night',
      timestamp: 9_000,
    },
    narratorHistory: [],
    privateRole: isDisplayMode
      ? null
      : {
          roleId: options.roleId ?? 'assassin',
          roleName: 'SECRET_ROLE_LABEL',
          faction: options.roleId === 'detective' ? 'crew' : 'imposter',
          description: 'SECRET_DESC',
          abilityName: 'SECRET_ABILITY',
          abilityDescription: 'SECRET_ABILITY_DESC',
          winCondition: 'SECRET_WIN',
          specialInstructions: 'SECRET_INSTR',
          fellowImposters: [],
        },
    activePrompt: null,
    privateEvents: [],
    chat: { lobby: [], public: [], imposter: [], ghost: [] },
    allowedChatChannels: ['public'],
    hasNightActionPending: false,
    voteStatus: {
      votingOpen: phase === 'VOTING',
      myVoteTargetId: null,
      hasVoted: false,
      votesCastCount: 0,
      eligibleVotersCount: 6,
      voteWeight: 1,
    },
    victory: null,
  };
}

function createFakeContainer(): HTMLElement {
  const children: unknown[] = [];
  return {
    clientWidth: 1280,
    clientHeight: 720,
    appendChild(node: unknown) {
      children.push(node);
      return node;
    },
    removeChild(node: unknown) {
      const idx = children.indexOf(node);
      if (idx >= 0) children.splice(idx, 1);
      return node;
    },
    getBoundingClientRect() {
      return { width: 1280, height: 720, top: 0, left: 0, right: 1280, bottom: 720 };
    },
  } as unknown as HTMLElement;
}

function createFakeRenderer(): {
  renderer: ManorRendererLike;
  getRenderCount: () => number;
  isDisposed: () => boolean;
} {
  let renderCount = 0;
  let disposed = false;
  const domElement = {
    style: {},
    setAttribute() {},
    addEventListener() {},
    removeEventListener() {},
    parentNode: null,
  } as unknown as HTMLCanvasElement;

  const renderer: ManorRendererLike = {
    domElement,
    outputColorSpace: '',
    toneMapping: THREE.NoToneMapping,
    toneMappingExposure: 1,
    shadowMap: { enabled: false, type: THREE.PCFSoftShadowMap },
    setPixelRatio() {},
    setSize() {},
    render() {
      renderCount += 1;
    },
    dispose() {
      disposed = true;
    },
  };
  return {
    renderer,
    getRenderCount: () => renderCount,
    isDisposed: () => disposed,
  };
}

interface MockAudioStats {
  oscillatorCount: number;
  bufferSourceCount: number;
  startedFrequencies: number[];
  stoppedOscillators: number;
  suspendedCalls: number;
  resumedCalls: number;
  setState: (s: 'running' | 'suspended') => void;
}

function installMockWebAudio(): {
  stats: MockAudioStats;
  restore: () => void;
} {
  const prevWindow = (globalThis as Record<string, unknown>).window;
  const prevAudio = (globalThis as Record<string, unknown>).Audio;
  const prevDocument = (globalThis as Record<string, unknown>).document;

  const stats: MockAudioStats = {
    oscillatorCount: 0,
    bufferSourceCount: 0,
    startedFrequencies: [],
    stoppedOscillators: 0,
    suspendedCalls: 0,
    resumedCalls: 0,
    setState: () => {},
  };

  class MockAudioParam {
    value = 0;
    setTargetAtTime(val: number) {
      this.value = val;
    }
    setValueAtTime(val: number) {
      this.value = val;
    }
    exponentialRampToValueAtTime(val: number) {
      this.value = val;
    }
  }

  class MockNode {
    connect() {
      return this;
    }
    disconnect() {}
  }

  class MockGainNode extends MockNode {
    gain = new MockAudioParam();
  }

  class MockCompressorNode extends MockNode {
    threshold = new MockAudioParam();
    knee = new MockAudioParam();
    ratio = new MockAudioParam();
    attack = new MockAudioParam();
    release = new MockAudioParam();
  }

  class MockBiquadFilterNode extends MockNode {
    type = 'lowpass';
    frequency = new MockAudioParam();
    Q = new MockAudioParam();
  }

  class MockOscillatorNode extends MockNode {
    type: OscillatorType = 'sine';
    frequency = new MockAudioParam();
    constructor() {
      super();
      stats.oscillatorCount += 1;
    }
    start() {
      stats.startedFrequencies.push(this.frequency.value);
    }
    stop() {
      stats.stoppedOscillators += 1;
    }
  }

  class MockBufferSourceNode extends MockNode {
    buffer: unknown = null;
    loop = false;
    constructor() {
      super();
      stats.bufferSourceCount += 1;
    }
    start() {}
    stop() {}
  }

  class MockAudioContext {
    state: 'running' | 'suspended' = 'running';
    currentTime = 0;
    sampleRate = 4096;
    destination = new MockNode();
    constructor() {
      stats.setState = (next) => {
        this.state = next;
      };
    }
    createGain() {
      return new MockGainNode();
    }
    createDynamicsCompressor() {
      return new MockCompressorNode();
    }
    createBiquadFilter() {
      return new MockBiquadFilterNode();
    }
    createOscillator() {
      return new MockOscillatorNode();
    }
    createBuffer(_ch: number, len: number) {
      const data = new Float32Array(len);
      return { getChannelData: () => data };
    }
    createBufferSource() {
      return new MockBufferSourceNode();
    }
    async suspend() {
      this.state = 'suspended';
      stats.suspendedCalls += 1;
    }
    async resume() {
      this.state = 'running';
      stats.resumedCalls += 1;
    }
  }

  (globalThis as Record<string, unknown>).window = {
    AudioContext: MockAudioContext,
    localStorage: {
      getItem: () => null,
      setItem: () => {},
    },
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  (globalThis as Record<string, unknown>).Audio = undefined;
  (globalThis as Record<string, unknown>).document = {
    hidden: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  };

  return {
    stats,
    restore: () => {
      if (prevWindow === undefined) delete (globalThis as Record<string, unknown>).window;
      else (globalThis as Record<string, unknown>).window = prevWindow;
      if (prevAudio === undefined) delete (globalThis as Record<string, unknown>).Audio;
      else (globalThis as Record<string, unknown>).Audio = prevAudio;
      if (prevDocument === undefined) delete (globalThis as Record<string, unknown>).document;
      else (globalThis as Record<string, unknown>).document = prevDocument;
    },
  };
}

export function registerStage5AudioLightingChoreographyTests(test: TestFn): void {
  test('Stage 5: Lighting choreography defines distinct moods for all 12 phases with safe paused scaling and non-flashing EXECUTION dip', () => {
    for (const phase of ALL_PHASES) {
      const active = resolveManorLightingPreset(phase, false);
      const paused = resolveManorLightingPreset(phase, true);
      assert.equal(active.phase, phase);
      assert.ok(active.keyIntensity > 0 && active.hemiIntensity > 0);
      assert.ok(active.fogDensity >= 0.025 && active.fogDensity <= 0.05);
      assert.equal(paused.flameBreathAmplitude, 0, `${phase} paused flame breath must freeze`);
      assert.ok(
        Math.abs(paused.keyIntensity - active.keyIntensity * PAUSED_LIGHTING_SCALE) < 1e-6,
        `${phase} paused key light should scale by PAUSED_LIGHTING_SCALE`
      );
      assert.ok(paused.fogDensity >= active.fogDensity, `${phase} paused fog should deepen gently`);
    }

    const lobby = resolveManorLightingPreset('LOBBY', false);
    const night = resolveManorLightingPreset('NIGHT_ACTIONS', false);
    const morning = resolveManorLightingPreset('MORNING_ANNOUNCEMENT', false);
    const voting = resolveManorLightingPreset('VOTING', false);
    const gameOver = resolveManorLightingPreset('GAME_OVER', false);

    assert.ok(night.keyIntensity < lobby.keyIntensity, 'NIGHT_ACTIONS must be darker than LOBBY');
    assert.ok(night.hemiIntensity < lobby.hemiIntensity);
    assert.ok(night.fogDensity > lobby.fogDensity, 'NIGHT_ACTIONS fog must be denser than LOBBY');
    assert.ok(morning.keyIntensity > night.keyIntensity, 'MORNING_ANNOUNCEMENT must brighten from night');
    assert.ok(morning.windowEmissiveIntensity > lobby.windowEmissiveIntensity);
    assert.ok(voting.keyIntensity < morning.keyIntensity, 'VOTING must add restrained contrast');
    assert.ok(gameOver.keyIntensity >= morning.keyIntensity, 'GAME_OVER must settle into dignified warmth');

    // Non-flashing single smooth dip curve for EXECUTION
    assert.equal(computeExecutionAccentMultiplier(null, false), 1);
    assert.equal(computeExecutionAccentMultiplier(0.5, true), 1, 'Reduced motion must disable dip');
    assert.equal(computeExecutionAccentMultiplier(1.8, false), 1);
    let minDip = 1;
    let prev = 1;
    let directionChanges = 0;
    let goingDown = true;
    for (let i = 1; i <= 36; i++) {
      const t = i * 0.05;
      const val = computeExecutionAccentMultiplier(t, false);
      assert.ok(val >= 0.74 && val <= 1.0001, `EXECUTION dip out of safe range: ${val} at t=${t}`);
      minDip = Math.min(minDip, val);
      const nowDown = val < prev;
      if (i > 1 && nowDown !== goingDown) {
        directionChanges += 1;
        goingDown = nowDown;
      }
      prev = val;
    }
    assert.ok(minDip < 0.85, 'EXECUTION should produce a perceptible gentle dip');
    assert.equal(directionChanges, 1, 'EXECUTION curve must be a single smooth dip (zero flashing/strobing)');
  });

  test('Stage 5: ManorEngine smoothly damps lighting, matches fog/background, triggers one-shot EXECUTION dip only on live phase entry, and respects reduced motion', () => {
    const fake = createFakeRenderer();
    const engine = new ManorEngine({
      container: createFakeContainer(),
      initialInput: buildPublicManorSceneInput(makeSceneState('LOBBY')),
      deps: {
        probeWebGL: () => ({ supported: true, isSoftwareGl: false, rendererName: 'Mock GL' }),
        createRenderer: () => fake.renderer,
        createEnvironmentTexture: () => null,
        getViewportSize: () => ({ width: 1280, height: 720 }),
        getReducedMotion: () => false,
      },
    });

    assert.equal(engine.start().status, 'ready');
    const lobbyPreset = resolveManorLightingPreset('LOBBY', false);
    assert.equal(engine.getTargetLightingPreset().phase, 'LOBBY');
    assert.equal(engine.getExecutionAccentElapsedSec(), null);
    assert.equal((engine.scene.fog as THREE.FogExp2).density, lobbyPreset.fogDensity);
    assert.equal((engine.scene.background as THREE.Color).getHex(), lobbyPreset.backgroundColor);

    // Transition to NIGHT_ACTIONS: updateScene must NOT snap; renderFrame(dt) damps smoothly
    const nightPreset = resolveManorLightingPreset('NIGHT_ACTIONS', false);
    const beforeKey = engine.manor.keyLight.intensity;
    engine.updateScene(buildPublicManorSceneInput(makeSceneState('NIGHT_ACTIONS')));
    assert.equal(engine.getTargetLightingPreset().phase, 'NIGHT_ACTIONS');
    assert.equal(engine.manor.keyLight.intensity, beforeKey, 'updateScene must not snap lighting');

    const stepFrame = (dtSec: number) => {
      (engine as unknown as { renderFrame: (dt: number) => void }).renderFrame(dtSec);
    };
    stepFrame(0.25);
    const midKey = engine.manor.keyLight.intensity;
    assert.ok(
      midKey < beforeKey && midKey > nightPreset.keyIntensity,
      `Expected gradual damping between ${nightPreset.keyIntensity} and ${beforeKey}, got ${midKey}`
    );
    for (let i = 0; i < 12; i++) stepFrame(0.25);
    assert.ok(
      Math.abs(engine.manor.keyLight.intensity - nightPreset.keyIntensity) < 0.05,
      `Expected lighting to converge toward ${nightPreset.keyIntensity}, got ${engine.manor.keyLight.intensity}`
    );

    // Mounting directly into EXECUTION does NOT trigger the one-shot dip (reconnect safety)
    const directExecEngine = new ManorEngine({
      container: createFakeContainer(),
      initialInput: buildPublicManorSceneInput(makeSceneState('EXECUTION')),
      deps: {
        probeWebGL: () => ({ supported: true, isSoftwareGl: false, rendererName: 'Mock GL' }),
        createRenderer: () => createFakeRenderer().renderer,
        createEnvironmentTexture: () => null,
        getViewportSize: () => ({ width: 1280, height: 720 }),
        getReducedMotion: () => false,
      },
    });
    assert.equal(directExecEngine.getExecutionAccentElapsedSec(), null);
    directExecEngine.dispose();

    // Live transition into EXECUTION DOES trigger the one-shot dip; pause cancels it
    engine.updateScene(buildPublicManorSceneInput(makeSceneState('EXECUTION')));
    assert.equal(engine.getExecutionAccentElapsedSec(), 0);
    engine.updateScene(buildPublicManorSceneInput(makeSceneState('EXECUTION', { isPaused: true })));
    assert.equal(engine.getExecutionAccentElapsedSec(), null);
    assert.equal(engine.getTargetLightingPreset().flameBreathAmplitude, 0);

    // Reduced motion snaps lighting immediately and keeps execution dip disabled
    engine.setReducedMotion(true);
    const pausedExec = resolveManorLightingPreset('EXECUTION', true);
    assert.ok(Math.abs(engine.manor.keyLight.intensity - pausedExec.keyIntensity) < 1e-4);
    assert.equal(
      (engine.scene.background as THREE.Color).getHex(),
      pausedExec.backgroundColor
    );
    assert.equal(
      (engine.scene.fog as THREE.FogExp2).color.getHex(),
      pausedExec.backgroundColor
    );
    engine.updateScene(buildPublicManorSceneInput(makeSceneState('VOTING')));
    engine.updateScene(buildPublicManorSceneInput(makeSceneState('EXECUTION')));
    assert.equal(engine.getExecutionAccentElapsedSec(), null, 'Reduced motion must suppress EXECUTION dip');

    // Disposal is idempotent and releases renderer
    engine.dispose();
    engine.dispose();
    assert.equal(engine.isDisposed(), true);
    assert.equal(fake.isDisposed(), true);
    assert.equal(engine.isLoopActive(), false);
  });

  test('Stage 5: ManorEngine pauses loop when document is hidden, resumes on visible, and handles WebGL unavailable gracefully', () => {
    const prevDoc = (globalThis as Record<string, unknown>).document;
    const prevRaf = (globalThis as Record<string, unknown>).requestAnimationFrame;
    const prevCancelRaf = (globalThis as Record<string, unknown>).cancelAnimationFrame;
    let nextRafId = 1;
    const rafCallbacks = new Map<number, FrameRequestCallback>();
    const listeners: Record<string, (() => void) | null> = { visibilitychange: null };
    const fakeDoc = {
      hidden: false,
      addEventListener(type: string, cb: () => void) {
        listeners[type] = cb;
      },
      removeEventListener(type: string) {
        listeners[type] = null;
      },
    };
    (globalThis as Record<string, unknown>).document = fakeDoc;
    (globalThis as Record<string, unknown>).requestAnimationFrame = (cb: FrameRequestCallback) => {
      const id = nextRafId++;
      rafCallbacks.set(id, cb);
      return id;
    };
    (globalThis as Record<string, unknown>).cancelAnimationFrame = (id: number) => {
      rafCallbacks.delete(id);
    };

    try {
      const fake = createFakeRenderer();
      const engine = new ManorEngine({
        container: createFakeContainer(),
        initialInput: buildPublicManorSceneInput(makeSceneState('LOBBY')),
        deps: {
          probeWebGL: () => ({ supported: true, isSoftwareGl: false, rendererName: 'Mock GL' }),
          createRenderer: () => fake.renderer,
          createEnvironmentTexture: () => null,
          getViewportSize: () => ({ width: 1280, height: 720 }),
        },
      });
      assert.equal(engine.start().status, 'ready');
      assert.equal(engine.isLoopActive(), true, 'Loop must be active when visible');
      assert.ok(listeners.visibilitychange, 'Engine must listen for visibilitychange');

      fakeDoc.hidden = true;
      listeners.visibilitychange?.();
      assert.equal(engine.isLoopActive(), false, 'Hidden tab must halt render loop');

      fakeDoc.hidden = false;
      listeners.visibilitychange?.();
      assert.equal(engine.isLoopActive(), true, 'Visible tab must resume render loop');

      engine.dispose();
      assert.equal(listeners.visibilitychange, null, 'Dispose must remove visibilitychange listener');

      // WebGL fallback safety
      const fallbackEngine = new ManorEngine({
        container: createFakeContainer(),
        initialInput: buildPublicManorSceneInput(makeSceneState('LOBBY')),
        deps: {
          probeWebGL: () => ({ supported: false, isSoftwareGl: false, rendererName: '', reason: 'No WebGL2' }),
        },
      });
      const fallbackStatus = fallbackEngine.start();
      assert.equal(fallbackStatus.status, 'unavailable');
      assert.equal(fallbackEngine.isLoopActive(), false);
      fallbackEngine.dispose();
      assert.equal(fallbackEngine.isDisposed(), true);
    } finally {
      if (prevDoc === undefined) delete (globalThis as Record<string, unknown>).document;
      else (globalThis as Record<string, unknown>).document = prevDoc;
      if (prevRaf === undefined) delete (globalThis as Record<string, unknown>).requestAnimationFrame;
      else (globalThis as Record<string, unknown>).requestAnimationFrame = prevRaf;
      if (prevCancelRaf === undefined) delete (globalThis as Record<string, unknown>).cancelAnimationFrame;
      else (globalThis as Record<string, unknown>).cancelAnimationFrame = prevCancelRaf;
    }
  });

  test('Stage 5: Audio engine phase choreography, no duplicate ambience, pause scaling, mute timer clearing, and hidden-tab silence/restore', () => {
    const mock = installMockWebAudio();
    try {
      // Verify mixer scaling across phases and pause state
      const lobbyLevels = computeMixedLevels({
        phase: 'LOBBY',
        isPaused: false,
        isVoiceActive: false,
        muted: false,
        prefs: DEFAULT_AUDIO_PREFS,
      });
      const pausedLobbyLevels = computeMixedLevels({
        phase: 'LOBBY',
        isPaused: true,
        isVoiceActive: false,
        muted: false,
        prefs: DEFAULT_AUDIO_PREFS,
      });
      const mutedLevels = computeMixedLevels({
        phase: 'NIGHT_ACTIONS',
        isPaused: false,
        isVoiceActive: false,
        muted: true,
        prefs: DEFAULT_AUDIO_PREFS,
      });
      assert.ok(
        Math.abs(pausedLobbyLevels.droneGain - lobbyLevels.droneGain * PAUSED_AMBIENCE_MULTIPLIER) < 1e-6
      );
      assert.equal(mutedLevels.droneGain, 0);
      assert.equal(mutedLevels.windGain, 0);
      assert.equal(mutedLevels.sfxBusGain, 0);
      assert.equal(mutedLevels.voiceGain, 0);
      assert.ok(PHASE_ATMOSPHERE.NIGHT_ACTIONS.droneGain >= PHASE_ATMOSPHERE.LOBBY.droneGain);

      const engine = new AfterHoursAudioEngine();
      engine.applyPhaseAtmosphere('LOBBY', false);
      engine.unlock();
      assert.equal(engine.hasActiveAmbience(), true);
      const oscAfterStart = mock.stats.oscillatorCount;
      const bufAfterStart = mock.stats.bufferSourceCount;

      // Repeated start/apply/sync calls must NOT duplicate ambience nodes
      engine.startAmbience();
      engine.applyPhaseAtmosphere('LOBBY', false);
      engine.applyPhaseAtmosphere('NIGHT_ACTIONS', false);
      engine.syncAmbienceIfUnlocked();
      assert.equal(mock.stats.oscillatorCount, oscAfterStart, 'Must not duplicate drone oscillators');
      assert.equal(mock.stats.bufferSourceCount, bufAfterStart, 'Must not duplicate noise buffer sources');

      // Phase cues fire expected frequencies when SFX enabled
      const beforeCue = mock.stats.startedFrequencies.length;
      engine.playPhaseCue('EXECUTION');
      assert.ok(
        mock.stats.startedFrequencies.slice(beforeCue).includes(110),
        'EXECUTION cue must play low 110Hz impact'
      );

      const beforeSuspense = mock.stats.startedFrequencies.length;
      engine.playPhaseCue('ROLE_ASSIGNMENT');
      assert.ok(
        mock.stats.startedFrequencies.slice(beforeSuspense).includes(146.83),
        'ROLE_ASSIGNMENT cue must play subtle suspense tone'
      );

      // Muting immediately cancels pending delayed cue timers and silences new cues
      engine.playPhaseCue('GAME_OVER');
      engine.setMuted(true);
      const countAfterMute = mock.stats.oscillatorCount;
      engine.playPhaseCue('VOTING');
      assert.equal(mock.stats.oscillatorCount, countAfterMute, 'Muted engine must not spawn cue oscillators');

      // Disabled ambience/SFX preferences block creation
      engine.setMuted(false);
      engine.stopAmbience();
      engine.updatePreferences({ ambienceEnabled: false, sfxEnabled: false });
      const countBeforeDisabled = mock.stats.oscillatorCount;
      engine.startAmbience();
      engine.playPhaseCue('MORNING_ANNOUNCEMENT');
      assert.equal(mock.stats.oscillatorCount, countBeforeDisabled, 'Disabled prefs must not spawn audio nodes');

      // Re-enable and verify hidden-tab silence & restore
      engine.updatePreferences({ ambienceEnabled: true, sfxEnabled: true });
      engine.startAmbience();
      assert.equal(engine.hasActiveAmbience(), true);
      engine.setDocumentHidden(true);
      assert.equal(engine.isDocumentHidden(), true);
      assert.equal(engine.hasActiveAmbience(), false, 'Hidden tab must stop active ambience');
      assert.equal(mock.stats.suspendedCalls, 1, 'Hidden tab must suspend AudioContext');

      const oscWhileHidden = mock.stats.oscillatorCount;
      engine.playPhaseCue('EXECUTION');
      engine.startAmbience();
      assert.equal(mock.stats.oscillatorCount, oscWhileHidden, 'Hidden tab must block cues and ambience');

      engine.setDocumentHidden(false);
      assert.equal(engine.isDocumentHidden(), false);
      assert.equal(mock.stats.resumedCalls, 1, 'Visible tab must resume AudioContext');
      assert.equal(engine.hasActiveAmbience(), true, 'Visible tab must restore ambience that was playing');

      // Dispose is idempotent
      engine.dispose();
      engine.dispose();
      assert.equal(engine.hasActiveAmbience(), false);
      assert.equal(engine.isDocumentHidden(), false);
    } finally {
      mock.restore();
    }
  });

  test('Stage 5: Privacy, Shared Display parity, Stage 4 privacy preservation, and 2D isolation hold', () => {
    for (const phase of ALL_PHASES) {
      const imposterInput = buildPublicManorSceneInput(makeSceneState(phase, { roleId: 'assassin' }));
      const detectiveInput = buildPublicManorSceneInput(makeSceneState(phase, { roleId: 'detective' }));
      const displayInput = buildPublicManorSceneInput(makeSceneState(phase, { isDisplayMode: true }));

      assert.deepEqual(imposterInput.phase, detectiveInput.phase);
      assert.deepEqual(displayInput.phase, detectiveInput.phase);
      assert.equal(JSON.stringify(imposterInput).includes('SECRET_ROLE_LABEL'), false);
      assert.equal(JSON.stringify(displayInput).includes('SECRET_DESC'), false);

      // Lighting preset depends strictly on public phase & pause flag
      assert.deepEqual(
        resolveManorLightingPreset(imposterInput.phase, imposterInput.isPaused),
        resolveManorLightingPreset(displayInput.phase, displayInput.isPaused)
      );
    }

    // 2D pages remain completely free of 3D engine/choreography imports
    const lobby2d = fs.readFileSync('src/pages/LobbyPage.tsx', 'utf8');
    const game2d = fs.readFileSync('src/pages/GamePage.tsx', 'utf8');
    for (const [name, src] of [
      ['LobbyPage.tsx', lobby2d],
      ['GamePage.tsx', game2d],
    ]) {
      assert.equal(src.includes('lightingChoreography'), false, `${name} must not import lightingChoreography`);
      assert.equal(src.includes('GothicManorCanvas'), false, `${name} must not import GothicManorCanvas`);
      assert.equal(src.includes("from 'three'"), false, `${name} must not import three`);
    }

    // 3D pages wire Stage 5 audio lifecycle cleanly while preserving Stage 4 privacy resets
    const lobby3d = fs.readFileSync('src/pages/Lobby3DPage.tsx', 'utf8');
    const game3d = fs.readFileSync('src/pages/Game3DPage.tsx', 'utf8');
    assert.equal(lobby3d.includes("audioEngine.applyPhaseAtmosphere('LOBBY', false)"), true);
    assert.equal(lobby3d.includes('audioEngine.setDocumentHidden(document.hidden)'), true);
    assert.equal(lobby3d.includes('audioEngine.stopAmbience()'), true);
    assert.equal(lobby3d.includes('audioEngine.clearPendingCues()'), true);

    assert.equal(game3d.includes('audioEngine.playPhaseCue(state.phase)'), true);
    assert.equal(game3d.includes('audioEngine.syncAmbienceIfUnlocked()'), true);
    assert.equal(game3d.includes('audioEngine.setDocumentHidden(document.hidden)'), true);
    assert.equal(game3d.includes('if (document.hidden) setIsRoleRevealed(false);'), true);
    assert.equal(game3d.includes("if (state.phase === 'VOTING' || state.phase === 'ROLE_BRIEFING')"), true);
    assert.equal(game3d.includes('audioEngine.clearPendingCues()'), true);
  });
}
