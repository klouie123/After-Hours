import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as THREE from 'three';
import { AfterHoursAudioEngine } from '../src/services/audio.ts';
import {
  CouncilCharacterManager,
  computeSupineSleepTransform,
} from '../src/3d/councilCharacters.ts';
import {
  BED_MATTRESS_TOP_Y,
  BEDROOM_BED_ANCHOR,
} from '../shared/manorMovement.ts';
import type { AvatarId, PublicNarratorEvent, PublicPlayer } from '../shared/types.ts';
import { AfterHoursGameManager } from '../server/gameManager.ts';
import { createDefaultSettings } from '../game/roles/roleRegistry.ts';
import { LandscapeChatDrawer } from '../src/components/three/LandscapeChatDrawer.tsx';
import { LandscapeCardDeck } from '../src/components/three/LandscapeCardDeck.tsx';
import { VirtualJoystick } from '../src/components/three/VirtualJoystick.tsx';
import type { ClientGameState } from '../shared/types.ts';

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
];

function makePlayers(count: number): PublicPlayer[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `p-${idx + 1}`,
    name: idx === 0 ? 'Lady Eleanor of Ravenshollow' : `Guest ${idx + 1}`,
    avatar: AVATARS[idx % AVATARS.length],
    isHost: idx === 0,
    isReady: true,
    isAlive: idx !== count - 1,
    isConnected: true,
    seatIndex: idx,
    joinedAt: 1_000 + idx,
  }));
}

export function registerStage8b2LocalPlaytestCorrectionsTests(test: TestFn): void {
  test('Stage 8B.2 (1): Narrator audio engine defers while muted, replays on unmute, and 3D pages wire multi-gesture unlock', () => {
    const engine = new AfterHoursAudioEngine();
    const prevWindow = (globalThis as { window?: unknown }).window;
    const prevAudio = (globalThis as { Audio?: unknown }).Audio;
    const playedSrcs: string[] = [];

    class FakeAudio {
      public src: string;
      public preload = '';
      public volume = 1;
      public onerror: (() => void) | null = null;
      public onended: (() => void) | null = null;
      constructor(src: string) {
        this.src = src;
      }
      public play(): Promise<void> {
        playedSrcs.push(this.src);
        return Promise.resolve();
      }
      public pause(): void {}
    }

    (globalThis as { window?: unknown }).window = {};
    (globalThis as { Audio?: unknown }).Audio = FakeAudio;

    try {
      const ev: PublicNarratorEvent = {
        id: 'nar-8b2-1',
        type: 'system',
        dayNumber: 1,
        phase: 'LOBBY',
        title: 'Welcome',
        lines: ['The manor awaits.'],
        scene: 'manor_night',
        timestamp: Date.now(),
        audioKey: 'lobby_welcome',
      };

      engine.setMuted(true);
      assert.equal(engine.playNarratorEvent(ev), false);
      assert.equal(playedSrcs.length, 0);

      // Unmute replays the deferred narrator event once
      engine.setMuted(false);
      assert.equal(engine.resumeDeferredNarratorAfterUnmute(), true);
      assert.equal(playedSrcs.length, 1);
      assert.equal(playedSrcs[0].includes('lobby_welcome'), true);

      // Second unmute replay call does not duplicate playback
      assert.equal(engine.resumeDeferredNarratorAfterUnmute(), false);
      assert.equal(playedSrcs.length, 1);
    } finally {
      engine.dispose();
      (globalThis as { window?: unknown }).window = prevWindow;
      (globalThis as { Audio?: unknown }).Audio = prevAudio;
    }

    // Verify top-level multi-gesture unlock & narrator subscription exist in both 3D pages
    for (const pagePath of ['src/pages/Game3DPage.tsx', 'src/pages/Lobby3DPage.tsx']) {
      const src = fs.readFileSync(pagePath, 'utf8');
      assert.equal(src.includes("addEventListener('pointerdown'"), true, `${pagePath} must unlock on pointerdown`);
      assert.equal(src.includes("addEventListener('touchend'"), true, `${pagePath} must unlock on touchend`);
      assert.equal(src.includes("addEventListener('click'"), true, `${pagePath} must unlock on click`);
      assert.equal(src.includes("addEventListener('keydown'"), true, `${pagePath} must unlock on keydown`);
      assert.equal(src.includes('audioEngine.playNarratorEvent(state.narrator)'), true, `${pagePath} must trigger narrator at top level`);
    }
  });

  test('Stage 8B.2 (2): LandscapeChatDrawer unifies channel tabs in header with hideChannelTabs and >=44px close button', () => {
    const players = makePlayers(6);
    const html = renderToStaticMarkup(
      React.createElement(LandscapeChatDrawer, {
        open: true,
        onClose: () => {},
        allowedChannels: ['public', 'imposter'],
        chat: {
          lobby: [],
          public: [
            {
              id: 'm1',
              channel: 'public',
              senderId: players[0].id,
              senderName: players[0].name,
              senderAvatar: players[0].avatar,
              body: 'Who saw the lantern?',
              timestamp: 1_700_000_000_000,
            },
          ],
          imposter: [],
          ghost: [],
        },
        phase: 'DISCUSSION',
        self: players[0],
        isPaused: false,
        isDisplayMode: false,
        onSend: async () => {},
      })
    );
    assert.equal(html.includes('data-landscape-chat-header="true"'), true);
    assert.equal(html.includes('data-landscape-chat-body="true"'), true);
    // Only one tablist should be rendered because ChatPanel receives hideChannelTabs
    const tablistCount = (html.match(/role="tablist"/g) ?? []).length;
    assert.equal(tablistCount, 1, 'LandscapeChatDrawer must render a single unified tablist');
    assert.equal(html.includes('min-w-[44px] min-h-[44px]'), true);
    assert.equal(html.includes('Who saw the lantern?'), true);
  });

  test('Stage 8B.2 (3–4): Card deck anchors bottom-right clear of bottom-left joystick, and stray bottom-right NoticeOverlayLayer is gone', () => {
    const players = makePlayers(6);
    const state: ClientGameState = {
      roomCode: 'M8B2OK',
      roomId: 'room-8b2',
      phase: 'DISCUSSION',
      dayNumber: 1,
      revision: 2,
      serverTime: 100_000,
      phaseStartedAt: 95_000,
      phaseDeadlineAt: 155_000,
      isDisplayMode: false,
      settings: createDefaultSettings(6, { gameMode: '3d' }),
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
        id: 'n1',
        type: 'system',
        dayNumber: 1,
        phase: 'DISCUSSION',
        title: 'Council',
        lines: ['Debate begins.'],
        scene: 'voting_hall',
        timestamp: 99_000,
      },
      narratorHistory: [],
      privateRole: null,
      activePrompt: null,
      privateEvents: [],
      voteStatus: null,
      chat: { lobby: [], public: [], imposter: [], ghost: [] },
      allowedChatChannels: ['public'],
      victory: null,
      hasNightActionPending: false,
      judgment: null,
      forgottenEvidence: null,
    };

    const deckHtml = renderToStaticMarkup(
      React.createElement(LandscapeCardDeck, {
        state,
        cards: [
          {
            key: 'role',
            archetype: 'passive',
            kind: 'role',
            title: 'My Role',
            subtitle: 'Inspect dossier',
            badgeText: 'SEALED',
            tone: 'brass',
            requiresTarget: false,
            disabled: false,
          },
        ],
        expanded: false,
        onToggleExpanded: () => {},
        armedCardKey: null,
        pendingSkipConfirm: false,
        pendingAbstainConfirm: false,
        submissionClosed: false,
        submitting: false,
        remainingMs: 60_000,
        onPressCard: () => {},
        onConfirmSkipTonight: async () => true,
        onCancelSkipConfirm: () => {},
        onConfirmAbstain: async () => true,
        onCancelAbstainConfirm: () => {},
      })
    );
    assert.equal(deckHtml.includes('data-deck-anchor="bottom-right"'), true);
    assert.equal(deckHtml.includes('right-3'), true);

    const joystickHtml = renderToStaticMarkup(
      React.createElement(VirtualJoystick, {
        active: true,
        onMove: () => {},
        bottomOffsetPx: 16,
        allowWide: true,
      })
    );
    assert.equal(joystickHtml.includes('data-joystick-bottom="16"'), true);

    const game3dSrc = fs.readFileSync('src/pages/Game3DPage.tsx', 'utf8');
    assert.equal(game3dSrc.includes('fixed bottom-3 right-3'), false, 'Stray bottom-right notice wrapper must be removed');
    assert.equal(game3dSrc.includes('data-landscape-notice-banner="true"'), true);
    assert.equal(game3dSrc.includes('bottomOffsetPx={16}'), true);
  });

  test('Stage 8B.2 (5): getMovementSnapshot syncs phase before building snapshot and setActiveZone prevents foyer freeze', async () => {
    const gm = new AfterHoursGameManager();
    const baseTime = 500_000;
    const created = gm.createRoom({
      hostName: 'Host',
      hostAvatar: 'lantern',
      preset: 6,
      gameMode: '3d',
      now: baseTime,
    });
    const room = created.room;
    const hostSession = gm.authenticateToken(room.code, created.sessionToken)!;
    await gm.fillBotsToMin(hostSession);
    gm.startMatch(hostSession, baseTime + 100);

    // Move room phase to DISCUSSION and immediately request movement snapshot
    room.phase = 'DISCUSSION';
    const snap = gm.getMovementSnapshot(room, baseTime + 1_000);
    assert.ok(snap);
    assert.equal(snap.zone, 'council', 'getMovementSnapshot must sync zone to council immediately');
    assert.equal(
      Object.values(snap.actors).every((a) => a.zone === 'council' && a.pose === 'seated'),
      true,
      'All living actors must transition cleanly to seated council state without freezing in foyer'
    );
    gm.cleanupRoom(room.id);

    // Client-side: switching activeZone from foyer to council without a new packet must re-target chairs (never freeze in foyer)
    const manager = new CouncilCharacterManager(false);
    const players = makePlayers(6).map((p) => ({ ...p, isAlive: true }));
    manager.updatePlayers(players, 'LOBBY', false);
    manager.setActiveZone('foyer');
    manager.applyMovementMessage({
      type: 'movement:snapshot',
      roomId: room.id,
      zone: 'foyer',
      ts: 1000,
      actors: {
        'p-1': {
          id: 'p-1',
          zone: 'foyer',
          nodeId: 'foyer_center',
          targetNodeId: null,
          x: 0.4,
          z: 5.5,
          yaw: 0,
          pose: 'standing',
          speed: 0,
          updatedAt: 1000,
        },
      },
    });
    manager.setActiveZone('council');
    const p1Rig = manager.getAvatarRigs().find((r) => r.playerId === 'p-1');
    assert.ok(p1Rig);
    assert.equal(p1Rig.targetX, p1Rig.seatX);
    assert.equal(p1Rig.targetZ, p1Rig.seatZ);
    assert.equal(p1Rig.pose, 'seated');
    manager.dispose();
  });

  test('Stage 8B.2 (6): Public overhead nametags are strictly public, distance-scaled, upright, and isolated by zone visibility', () => {
    const manager = new CouncilCharacterManager(false);
    const players = makePlayers(20);
    manager.updatePlayers(players, 'DISCUSSION', false);
    assert.equal(manager.getNametagCount(), 20);

    const cam = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 100);
    cam.position.set(0, 6.5, 11.5);
    manager.setActiveZone('council');
    manager.animateMovement(0.016, 1.0, false, false, cam);

    const livingTag = manager.getNametagSprite('p-1');
    const eliminatedTag = manager.getNametagSprite('p-20');
    assert.ok(livingTag && eliminatedTag);
    assert.equal(livingTag.visible, true, 'Living guest nametag must be visible in council');
    assert.equal(eliminatedTag.visible, false, 'Eliminated guest nametag must be hidden in council');
    assert.equal(livingTag.userData.publicName, players[0].name);
    // Compact 20-player scale stays well within chair arc spacing (~1.23m)
    assert.ok(livingTag.scale.x <= 1.15, `Nametag width ${livingTag.scale.x} must stay uncluttered for 20 seats`);

    // Ghost Realm isolation: only eliminated guests show nametags
    manager.setActiveZone('ghost_realm');
    manager.animateMovement(0.016, 1.2, false, true, cam);
    assert.equal(livingTag.visible, false, 'Living nametag must hide in Ghost Realm');
    assert.equal(eliminatedTag.visible, true, 'Eliminated ghost nametag must show in Ghost Realm');

    // Bedroom isolation: ONLY local living owner shows nametag
    manager.setLocalPlayerId('p-1');
    manager.setActiveZone('bedroom');
    manager.animateMovement(0.016, 1.4, false, false, cam);
    assert.equal(livingTag.visible, true, 'Local owner nametag must show in own bedroom');
    assert.equal(manager.getNametagSprite('p-2')?.visible, false, 'Other guest nametags must stay hidden in private bedroom');
    assert.equal(eliminatedTag.visible, false);

    manager.dispose();
  });

  test('Stage 8B.2 (7): Supine sleeping orientation places head on north pillow, feet south, flush above mattress across arbitrary bed yaw', () => {
    // 1. Default north-aligned bed (yaw = 0)
    const t0 = computeSupineSleepTransform(BEDROOM_BED_ANCHOR);
    assert.equal(t0.rotX, -Math.PI / 2);
    assert.equal(t0.rotY, 0);

    // Transform local +Y (head at y=1.52) and local +Z (face/front) through avatar Euler('YXZ')
    const euler = new THREE.Euler(t0.rotX, t0.rotY, t0.rotZ, 'YXZ');
    const headLocal = new THREE.Vector3(0, 1.52, 0).applyEuler(euler);
    const frontLocal = new THREE.Vector3(0, 0, 1).applyEuler(euler);
    const headWorldZ = t0.z + headLocal.z;
    const feetWorldZ = t0.z;

    assert.ok(Math.abs(headWorldZ - BEDROOM_BED_ANCHOR.pillowZ) < 0.05, 'Head must rest squarely on north pillow');
    assert.ok(feetWorldZ > headWorldZ, 'Feet must extend south toward foot of bed');
    assert.ok(frontLocal.y > 0.99, 'Face/front must point straight up (supine)');
    assert.ok(t0.y - 0.25 >= BED_MATTRESS_TOP_Y - 1e-6, 'Back of torso must sit flush on mattress with zero clipping');

    // 2. Rotated bed (yaw = Math.PI / 2 -> pillow toward -X west, feet toward +X east)
    const rotated = computeSupineSleepTransform({
      x: 1,
      z: 2,
      yaw: Math.PI / 2,
      pillowZ: 1.23,
      mattressTopY: 0.62,
    });
    const eulerRot = new THREE.Euler(rotated.rotX, rotated.rotY, rotated.rotZ, 'YXZ');
    const headRot = new THREE.Vector3(0, 1.52, 0).applyEuler(eulerRot);
    const frontRot = new THREE.Vector3(0, 0, 1).applyEuler(eulerRot);
    assert.ok(headRot.x < -1.4, 'Rotated bed head must point along bed heading (-X)');
    assert.ok(rotated.x > rotated.x + headRot.x, 'Feet must lie opposite the head pillow');
    assert.ok(frontRot.y > 0.99, 'Rotated sleeper must remain supine facing upward');

    // 3. Verify CouncilCharacterManager applies identical supine transform in both animateMovement & reducedMotion snap
    const manager = new CouncilCharacterManager(false);
    const players = makePlayers(6).map((p) => ({ ...p, isAlive: true }));
    manager.updatePlayers(players, 'NIGHT_ACTIONS', false);
    manager.setLocalPlayerId('p-1');
    manager.setActiveZone('bedroom');
    manager.applyMovementMessage({
      type: 'movement:snapshot',
      roomId: 'r-bed',
      zone: 'bedroom:r-bed:m1:p-1',
      ts: 5000,
      actors: {
        'p-1': {
          id: 'p-1',
          zone: 'bedroom:r-bed:m1:p-1',
          nodeId: BEDROOM_BED_ANCHOR.nodeId,
          targetNodeId: null,
          x: BEDROOM_BED_ANCHOR.x,
          z: BEDROOM_BED_ANCHOR.z,
          yaw: BEDROOM_BED_ANCHOR.yaw,
          pose: 'sleeping',
          speed: 0,
          updatedAt: 5000,
        },
      },
    });
    const cam = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 100);
    cam.position.set(0, 4.5, 2.5);
    manager.animateMovement(0.016, 0, false, true, cam);
    const rig = manager.getAvatarRigs().find((r) => r.playerId === 'p-1');
    assert.ok(rig);
    assert.equal(rig.group.rotation.x, -Math.PI / 2);
    assert.equal(rig.group.rotation.order, 'YXZ');
    assert.ok(Math.abs(rig.group.position.z - t0.z) < 1e-4);
    assert.ok(rig.group.position.y >= BED_MATTRESS_TOP_Y + 0.24);
    manager.dispose();
  });
}
