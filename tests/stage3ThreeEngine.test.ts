import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as THREE from 'three';
import type { AvatarId, ClientGameState, PublicPlayer } from '../shared/types.ts';
import { createDefaultSettings } from '../game/roles/roleRegistry.ts';
import { buildPublicManorSceneInput } from '../src/3d/sceneInput.ts';
import { detectWebGLSupport, resolveManorQualityProfile } from '../src/3d/qualityProfile.ts';
import { buildProceduralGothicManor } from '../src/3d/proceduralManor.ts';
import { computeCouncilSeatTransforms, CouncilCharacterManager } from '../src/3d/councilCharacters.ts';
import { ManorEngine, type ManorRendererLike } from '../src/3d/manorEngine.ts';
import { Lobby3DPage } from '../src/pages/Lobby3DPage.tsx';
import { Game3DPage } from '../src/pages/Game3DPage.tsx';

type TestFn = (name: string, fn: () => void | Promise<void>) => void;

const AVATARS: AvatarId[] = [
  'lantern',
  'mask',
  'raven',
  'hourglass',
  'key',
  'quill',
  'mirror',
  'crown',
  'rose',
  'compass',
  'chalice',
  'candle',
  'moth',
  'dagger',
  'moon',
  'chess',
  'owl',
  'pocketwatch',
  'spectacles',
  'seal',
];

function makePlayers(count: number, deadIds: Set<string> = new Set()): PublicPlayer[] {
  return Array.from({ length: count }, (_, idx) => {
    const id = `player-${idx + 1}`;
    const isAlive = !deadIds.has(id);
    return {
      id,
      name: `Guest ${idx + 1}`,
      avatar: AVATARS[idx % AVATARS.length],
      isHost: idx === 0,
      isReady: idx % 2 === 0,
      isAlive,
      isConnected: idx !== 2,
      seatIndex: idx,
      joinedAt: 1_000 + idx,
      revealedRole: isAlive ? undefined : 'detective',
      revealedFaction: isAlive ? undefined : 'crew',
      eliminationReason: isAlive ? undefined : 'night_attack',
      eliminatedDay: isAlive ? undefined : 1,
    };
  });
}

function makeClientState(overrides: Partial<ClientGameState> = {}): ClientGameState {
  const players = overrides.players ?? makePlayers(8);
  return {
    roomCode: 'M3D300',
    roomId: 'room-stage3-1',
    phase: 'LOBBY',
    dayNumber: 0,
    revision: 1,
    serverTime: 100_000,
    phaseStartedAt: 95_000,
    phaseDeadlineAt: null,
    isDisplayMode: false,
    settings: createDefaultSettings(8, { gameMode: '3d' }),
    players,
    self: players[0],
    pause: {
      isPaused: false,
      pausedAt: null,
      pausedByPlayerId: null,
      pausedByName: null,
      pausedFromPhase: null,
      pausedRemainingMs: null,
      pauseVersion: 0,
      canResume: false,
      initiatorConnected: false,
    },
    narrator: {
      id: 'nar-s3',
      type: 'system',
      dayNumber: 0,
      phase: 'LOBBY',
      title: 'Council Chambers Prepared',
      lines: ['Candlelight warms the gothic oak table.'],
      scene: 'manor_night',
      timestamp: 99_000,
    },
    narratorHistory: [],
    privateRole: {
      roleId: 'assassin',
      roleName: 'SECRET_ROLE_SHOULD_NEVER_APPEAR_IN_3D',
      faction: 'imposter',
      description: 'SECRET_DESC',
      abilityName: 'SECRET_ABILITY',
      abilityDescription: 'SECRET_ABILITY_DESC',
      winCondition: 'SECRET_WIN',
      specialInstructions: 'SECRET_INSTR',
      fellowImposters: [
        {
          id: 'player-2',
          name: 'Guest 2',
          roleId: 'silencer',
          roleName: 'Silencer',
          faction: 'imposter',
          isAlive: true,
        },
      ],
    },
    activePrompt: {
      promptId: 'secret-prompt-s3',
      nightNumber: 1,
      actionType: 'role_ability',
      roleId: 'assassin',
      title: 'SECRET_PROMPT_TITLE',
      instruction: 'SECRET_PROMPT_INSTRUCTION',
      deadlineAt: 130_000,
      eligibleTargets: [],
      requiresTarget: true,
      allowsSkip: true,
      submittedTargetId: null,
      submitted: false,
    },
    privateEvents: [
      {
        id: 'secret-ev-1',
        type: 'investigation',
        title: 'SECRET_PRIVATE_EVENT',
        message: 'SECRET_PRIVATE_BODY',
        nightNumber: 1,
        timestamp: 99_000,
      },
    ],
    voteStatus: {
      votingOpen: true,
      myVoteTargetId: 'player-4',
      hasVoted: true,
      votesCastCount: 3,
      eligibleVotersCount: 8,
      voteWeight: 1,
    },
    allowedChatChannels: ['lobby', 'public', 'imposter'],
    chat: {
      lobby: [
        {
          id: 'c-lob',
          channel: 'lobby',
          senderId: 'player-1',
          senderName: 'Guest 1',
          senderAvatar: 'lantern',
          body: 'Public lobby greeting.',
          timestamp: 99_100,
          isSystem: false,
        },
      ],
      public: [
        {
          id: 'c-pub',
          channel: 'public',
          senderId: 'player-1',
          senderName: 'Guest 1',
          senderAvatar: 'lantern',
          body: 'SECRET_PUBLIC_CHAT_MUST_NOT_BE_IN_SCENE_INPUT',
          timestamp: 99_200,
          isSystem: false,
        },
      ],
      imposter: [
        {
          id: 'c-imp',
          channel: 'imposter',
          senderId: 'player-1',
          senderName: 'Guest 1',
          senderAvatar: 'lantern',
          body: 'SECRET_IMPOSTER_CHAT_BODY',
          timestamp: 99_300,
          isSystem: false,
        },
      ],
      ghost: [
        {
          id: 'c-gh',
          channel: 'ghost',
          senderId: 'player-5',
          senderName: 'Guest 5',
          senderAvatar: 'moon',
          body: 'SECRET_GHOST_CHAT_BODY',
          timestamp: 99_400,
          isSystem: false,
        },
      ],
    },
    victory: null,
    isQaBotMatch: false,
    hasNightActionPending: false,
    ...overrides,
  };
}

function createFakeDomHost() {
  const children: unknown[] = [];
  const canvasListeners = new Map<string, Array<(e: unknown) => void>>();
  const canvasAttrs = new Map<string, string>();
  const fakeCanvas = {
    style: {} as Record<string, string>,
    setAttribute: (k: string, v: string) => {
      canvasAttrs.set(k, v);
    },
    getAttribute: (k: string) => canvasAttrs.get(k) ?? null,
    addEventListener: (ev: string, fn: (e: unknown) => void) => {
      const list = canvasListeners.get(ev) ?? [];
      list.push(fn);
      canvasListeners.set(ev, list);
    },
    removeEventListener: (ev: string, fn: (e: unknown) => void) => {
      const list = canvasListeners.get(ev) ?? [];
      canvasListeners.set(
        ev,
        list.filter((item) => item !== fn)
      );
    },
    remove: () => {
      const idx = children.indexOf(fakeCanvas);
      if (idx >= 0) children.splice(idx, 1);
    },
  } as unknown as HTMLCanvasElement;

  const container = {
    clientWidth: 1280,
    clientHeight: 720,
    getBoundingClientRect: () => ({ width: container.clientWidth, height: container.clientHeight }),
    appendChild: (node: unknown) => {
      children.push(node);
      return node;
    },
  } as unknown as HTMLElement;

  let renderCalls = 0;
  let disposeCalls = 0;
  let lastPixelRatio = 1;
  let lastWidth = 0;
  let lastHeight = 0;

  const createRenderer = (): ManorRendererLike => ({
    domElement: fakeCanvas,
    outputColorSpace: THREE.SRGBColorSpace,
    toneMapping: THREE.ACESFilmicToneMapping,
    toneMappingExposure: 1,
    shadowMap: { enabled: false, type: THREE.PCFSoftShadowMap },
    setPixelRatio: (dpr: number) => {
      lastPixelRatio = dpr;
    },
    setSize: (w: number, h: number) => {
      lastWidth = w;
      lastHeight = h;
    },
    render: () => {
      renderCalls += 1;
    },
    compile: () => {},
    dispose: () => {
      disposeCalls += 1;
    },
  });

  return {
    container,
    children,
    canvasAttrs,
    createRenderer,
    metrics: () => ({
      renderCalls,
      disposeCalls,
      lastPixelRatio,
      lastWidth,
      lastHeight,
      childCount: children.length,
    }),
  };
}

export function registerStage3ThreeEngineTests(test: TestFn): void {
  test('Stage 3 (1): Privacy projection strips all secret roles, prompts, ballots, and chat from 3D input', () => {
    const state = makeClientState({
      phase: 'NIGHT_ACTIONS',
      dayNumber: 2,
      players: makePlayers(8, new Set(['player-8'])),
    });

    const projected = buildPublicManorSceneInput(state);
    const serialized = JSON.stringify(projected);

    assert.equal(projected.roomCode, 'M3D300');
    assert.equal(projected.phase, 'NIGHT_ACTIONS');
    assert.equal(projected.players.length, 8);
    assert.equal(projected.players[7].isAlive, false);
    assert.equal(projected.players[2].isConnected, false);

    assert.equal(serialized.includes('SECRET_ROLE_SHOULD_NEVER_APPEAR_IN_3D'), false);
    assert.equal(serialized.includes('SECRET_PROMPT_TITLE'), false);
    assert.equal(serialized.includes('SECRET_PRIVATE_EVENT'), false);
    assert.equal(serialized.includes('SECRET_IMPOSTER_CHAT_BODY'), false);
    assert.equal(serialized.includes('SECRET_GHOST_CHAT_BODY'), false);
    assert.equal(serialized.includes('SECRET_PUBLIC_CHAT_MUST_NOT_BE_IN_SCENE_INPUT'), false);
    assert.equal(serialized.includes('detective'), false);
    assert.equal(serialized.includes('myVoteTargetId'), false);
  });

  test('Stage 3 (2): WebGL probe & adaptive desktop / mobile / software quality profiles resolve cleanly', () => {
    const noDocProbe = detectWebGLSupport(undefined);
    assert.equal(noDocProbe.supported, false);

    const noGlProbe = detectWebGLSupport(
      () => ({ getContext: () => null } as unknown as HTMLCanvasElement)
    );
    assert.equal(noGlProbe.supported, false);

    let lostCalled = false;
    const swiftProbe = detectWebGLSupport(
      () =>
        ({
          getContext: (kind: string) =>
            kind === 'webgl2'
              ? {
                  RENDERER: 0x1f01,
                  getExtension: (name: string) =>
                    name === 'WEBGL_lose_context'
                      ? { loseContext: () => { lostCalled = true; } }
                      : null,
                  getParameter: () => 'Google SwiftShader Subzero',
                }
              : null,
        } as unknown as HTMLCanvasElement)
    );
    assert.equal(swiftProbe.supported, true);
    assert.equal(swiftProbe.isSoftwareGl, true);
    assert.equal(lostCalled, true);

    const desktop = resolveManorQualityProfile({
      viewportWidth: 1440,
      devicePixelRatio: 2,
      isSoftwareGl: false,
      isCoarsePointer: false,
    });
    assert.equal(desktop.tier, 'desktop');
    assert.equal(desktop.shadowsEnabled, true);
    assert.equal(desktop.maxPixelRatio, 1.5);

    const mobile = resolveManorQualityProfile({
      viewportWidth: 390,
      devicePixelRatio: 3,
      isSoftwareGl: false,
      isCoarsePointer: true,
    });
    assert.equal(mobile.tier, 'mobile_conservative');
    assert.equal(mobile.shadowsEnabled, false);
    assert.equal(mobile.antialias, false);
    assert.equal(mobile.maxPixelRatio, 1.25);

    const software = resolveManorQualityProfile({
      viewportWidth: 1280,
      devicePixelRatio: 2,
      isSoftwareGl: true,
      isCoarsePointer: false,
    });
    assert.equal(software.tier, 'software_safe');
    assert.equal(software.shadowsEnabled, false);
    assert.equal(software.maxPixelRatio, 1);
  });

  test('Stage 3 (3): Procedural gothic manor builds architectural elements & council characters scale 6-20 deterministically', () => {
    const manor = buildProceduralGothicManor({ shadowsEnabled: true, shadowMapSize: 1024 });
    assert.equal(manor.root.name, 'GothicManorChamber');
    assert.ok(manor.flames.length >= 10, 'Sconces, candelabra, and table candles should exist');
    assert.ok(manor.root.children.length >= 15, 'Floor, dais, walls, windows, pillars, table, and lights');

    const mgr = new CouncilCharacterManager(false);
    // Test 6 and 20 players, plus shuffled input order yielding deterministic transforms
    const p6 = makePlayers(6);
    const p6Shuffled = [p6[4], p6[1], p6[5], p6[0], p6[3], p6[2]];
    assert.deepEqual(computeCouncilSeatTransforms(p6), computeCouncilSeatTransforms(p6Shuffled));

    const p20 = makePlayers(20, new Set(['player-7', 'player-12']));
    const seatRadius20 = mgr.updatePlayers(p20, 'DISCUSSION', false);
    assert.equal(mgr.getCharacterCount(), 20);
    assert.ok(seatRadius20 >= 3.8, 'Seat radius scales outward for 20 guests');

    const transforms20 = computeCouncilSeatTransforms(p20);
    const first = transforms20[0];
    const second = transforms20[1];
    const spacing = Math.hypot(first.x - second.x, first.z - second.z);
    assert.ok(spacing > 1.0, `Expected clean seat separation at 20 players, got ${spacing.toFixed(2)}m`);

    // Check eliminated rig has bowed posture and zero role leak in scene metadata
    const eliminatedRig = mgr.getRigs().find((r) => r.playerId === 'player-7');
    assert.ok(eliminatedRig);
    assert.equal(eliminatedRig.headGroup.userData.isEliminated, true);
    assert.ok(eliminatedRig.headGroup.rotation.x > 0.2);

    // Lobby ready candle appears only in LOBBY phase for ready alive players
    mgr.updatePlayers(p6, 'LOBBY', false);
    const lobbyReadyRig = mgr.getRigs().find((r) => r.playerId === 'player-1');
    const lobbyWaitingRig = mgr.getRigs().find((r) => r.playerId === 'player-2');
    assert.ok(lobbyReadyRig?.readyFlame);
    assert.equal(lobbyWaitingRig?.readyFlame, null);

    mgr.dispose();
    assert.equal(mgr.getCharacterCount(), 0);
  });

  test('Stage 3 (4): ManorEngine handles init, portrait/landscape resize, reduced motion, WebGL loss/recovery, fallback, and strict disposal', () => {
    const host = createFakeDomHost();
    const statuses: string[] = [];
    let currentSize = { width: 1280, height: 720 };

    const engine = new ManorEngine({
      container: host.container,
      initialInput: buildPublicManorSceneInput(makeClientState()),
      onStatusChange: (s) => statuses.push(s.status),
      deps: {
        probeWebGL: () => ({ supported: true, isSoftwareGl: false, rendererName: 'MockGPU' }),
        createRenderer: host.createRenderer,
        createEnvironmentTexture: () => null,
        getViewportSize: () => currentSize,
        getDevicePixelRatio: () => 2,
        isCoarsePointer: () => false,
        getReducedMotion: () => false,
      },
    });

    const startRes = engine.start();
    assert.equal(startRes.status, 'ready');
    assert.equal(host.metrics().childCount, 1);
    assert.equal(host.canvasAttrs.get('aria-hidden'), 'true');
    assert.equal(host.metrics().lastWidth, 1280);
    assert.equal(host.metrics().lastHeight, 720);
    assert.equal(engine.camera.fov, 46);

    // Switch to mobile portrait viewport -> quality adapts & FOV widens cleanly
    currentSize = { width: 390, height: 844 };
    engine.handleResize();
    assert.equal(engine.getQualityProfile().tier, 'mobile_conservative');
    assert.equal(engine.camera.fov, 54);
    assert.equal(host.metrics().lastWidth, 390);
    assert.equal(host.metrics().lastHeight, 844);

    // Reduced motion zeroes idle sway & stops camera drift
    engine.setReducedMotion(true);
    const camPosA = engine.camera.position.clone();
    engine.updateScene(buildPublicManorSceneInput(makeClientState({ dayNumber: 2 })));
    assert.equal(engine.camera.position.distanceTo(camPosA) < 0.001, true);

    // Context lost & restored lifecycle
    engine.simulateContextLost();
    assert.equal(engine.getStatus().status, 'context_lost');
    engine.simulateContextRestored();
    assert.equal(engine.getStatus().status, 'ready');

    // Strict idempotent disposal cleans DOM node, renderer, and loop
    engine.dispose();
    engine.dispose();
    assert.equal(engine.isDisposed(), true);
    assert.equal(engine.isLoopActive(), false);
    assert.equal(host.metrics().childCount, 0);
    assert.equal(host.metrics().disposeCalls, 1);

    // Fallback when WebGL probe reports unsupported
    const noGlHost = createFakeDomHost();
    const unsupportedEngine = new ManorEngine({
      container: noGlHost.container,
      initialInput: buildPublicManorSceneInput(makeClientState()),
      deps: {
        probeWebGL: () => ({
          supported: false,
          isSoftwareGl: true,
          rendererName: 'none',
          reason: 'Headless WebGL disabled',
        }),
      },
    });
    const unavailRes = unsupportedEngine.start();
    assert.equal(unavailRes.status, 'unavailable');
    assert.equal(unavailRes.reason, 'Headless WebGL disabled');
    assert.equal(noGlHost.metrics().childCount, 0);
    unsupportedEngine.dispose();

    // Fallback when renderer instantiation throws unexpectedly
    const throwingEngine = new ManorEngine({
      container: createFakeDomHost().container,
      initialInput: buildPublicManorSceneInput(makeClientState()),
      deps: {
        probeWebGL: () => ({ supported: true, isSoftwareGl: false, rendererName: 'MockGPU' }),
        createRenderer: () => {
          throw new Error('Context creation blocked');
        },
      },
    });
    const throwRes = throwingEngine.start();
    assert.equal(throwRes.status, 'unavailable');
    assert.ok(throwRes.reason?.includes('Context creation blocked'));
    throwingEngine.dispose();
  });

  test('Stage 3 (5): Lobby3DPage & Game3DPage render pointer-none accessible 3D canvas behind HUD without backdrop-blur or 2D regressions', () => {
    const state = makeClientState({ phase: 'VOTING', dayNumber: 1 });
    const lobbyHtml = renderToStaticMarkup(
      React.createElement(Lobby3DPage, {
        state: makeClientState({ phase: 'LOBBY' }),
        connectionStatus: 'connected',
        onToggleReady: async () => {},
        onUpdateSettings: async () => {},
        onTransferHost: async () => {},
        onStartGame: async () => {},
        onSendChat: async () => {},
        onLeave: async () => {},
      })
    );

    assert.equal(lobbyHtml.includes('data-3d-stage="4"'), true);
    assert.equal(lobbyHtml.includes('role="img"'), true);
    assert.equal(lobbyHtml.includes('Stylized 3D gothic manor council chamber'), true);
    assert.equal(lobbyHtml.includes('pointer-events-none'), true);
    assert.equal(lobbyHtml.includes('backdrop-blur'), false);
    assert.equal(lobbyHtml.includes('SECRET_ROLE_SHOULD_NEVER_APPEAR_IN_3D'), false);

    const gameHtml = renderToStaticMarkup(
      React.createElement(Game3DPage, {
        state,
        connectionStatus: 'connected',
        onPause: async () => {},
        onResume: async () => {},
        onSubmitAction: async () => {},
        onVote: async () => {},
        onBriefingReady: async () => {},
        onSendChat: async () => {},
        onAdvance: async () => {},
        onRestart: async () => {},
        onEndMatch: async () => {},
        onTransferHost: async () => {},
        onLeave: async () => {},
      })
    );

    assert.equal(gameHtml.includes('data-3d-stage="4"'), true);
    assert.equal(gameHtml.includes('role="img"'), true);
    assert.equal(gameHtml.includes('pointer-events-none'), true);
    assert.equal(gameHtml.includes('backdrop-blur'), false);
    assert.equal(gameHtml.includes('Pause'), true);
    assert.equal(gameHtml.includes('Cast Your Vote'), false); // state.voteStatus.hasVoted is true -> Ballot Sealed
    assert.equal(gameHtml.includes('Ballot Sealed'), true);
    assert.equal(gameHtml.includes('SECRET_ROLE_SHOULD_NEVER_APPEAR_IN_3D'), false);

    // Ensure 2D LobbyPage & GamePage remain completely decoupled from src/3d or three
    const lobby2d = fs.readFileSync('src/pages/LobbyPage.tsx', 'utf8');
    const game2d = fs.readFileSync('src/pages/GamePage.tsx', 'utf8');
    assert.equal(lobby2d.includes('3d/'), false);
    assert.equal(game2d.includes('3d/'), false);
    assert.equal(lobby2d.includes('GothicManorCanvas'), false);
    assert.equal(game2d.includes('GothicManorCanvas'), false);
  });
}
