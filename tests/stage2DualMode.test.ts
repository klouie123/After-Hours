import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  normalizeGameMode,
  type ClientGameState,
  type GameMode,
  type PublicPlayer,
  type RoomSettings,
} from '../shared/types.ts';
import { createDefaultSettings } from '../game/roles/roleRegistry.ts';
import { AfterHoursGameManager } from '../server/gameManager.ts';
import { InMemoryPersistenceStore } from '../server/persistence/inMemoryStore.ts';
import { SupabasePersistenceStore } from '../server/persistence/supabaseStore.ts';
import type { PersistedRoomSnapshot } from '../server/persistence/repository.ts';
import { HomePage } from '../src/pages/HomePage.tsx';
import { CreateRoomPage } from '../src/pages/CreateRoomPage.tsx';
import { Lobby3DPage } from '../src/pages/Lobby3DPage.tsx';
import { Game3DPage } from '../src/pages/Game3DPage.tsx';

type TestFn = (name: string, fn: () => void | Promise<void>) => void;

function makeSettings(gameMode: GameMode = '3d', overrides: Partial<RoomSettings> = {}): RoomSettings {
  return {
    ...createDefaultSettings(6, { gameMode }),
    ...overrides,
  };
}

function makePlayers(count: number): PublicPlayer[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `p-${idx + 1}`,
    name: `Guest ${idx + 1}`,
    avatar: 'lantern',
    isHost: idx === 0,
    isReady: true,
    isAlive: idx !== count - 1,
    isConnected: true,
    seatIndex: idx,
    joinedAt: 1_000 + idx,
    revealedRole: idx === count - 1 ? 'crew_member' : undefined,
    eliminationReason: idx === count - 1 ? 'night_attack' : undefined,
    eliminatedDay: idx === count - 1 ? 1 : undefined,
  }));
}

function make3DClientState(overrides: Partial<ClientGameState> = {}): ClientGameState {
  const players = overrides.players ?? makePlayers(6);
  return {
    roomCode: 'M3D999',
    roomId: 'room-3d-1',
    phase: 'LOBBY',
    dayNumber: 0,
    revision: 3,
    serverTime: 50_000,
    phaseStartedAt: 40_000,
    phaseDeadlineAt: null,
    isDisplayMode: false,
    settings: makeSettings('3d'),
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
      id: 'nar-1',
      type: 'system',
      dayNumber: 0,
      phase: 'LOBBY',
      title: 'The Manor Doors Open',
      lines: ['Six guests gather beneath the chandelier.'],
      scene: 'manor_night',
      timestamp: 49_000,
    },
    narratorHistory: [],
    privateRole: null,
    activePrompt: null,
    privateEvents: [],
    voteStatus: null,
    allowedChatChannels: ['lobby'],
    chat: {
      lobby: [
        {
          id: 'msg-1',
          channel: 'lobby',
          senderId: 'p-1',
          senderName: 'Guest 1',
          senderAvatar: 'lantern',
          body: 'Testing 3D lobby chat.',
          timestamp: 49_500,
          isSystem: false,
        },
      ],
      public: [],
      imposter: [],
      ghost: [],
    },
    victory: null,
    isQaBotMatch: false,
    hasNightActionPending: false,
    ...overrides,
  };
}

async function getFreePort(): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close();
        reject(new Error('Failed to allocate port'));
        return;
      }
      const { port } = addr;
      srv.close(() => resolve(port));
    });
  });
}

export function registerStage2DualModeTests(test: TestFn): void {
  test('Stage 2 (1-3): Default, explicit 2d, and explicit 3d room modes work across normalizeGameMode & createRoom', async () => {
    assert.equal(normalizeGameMode(undefined), '2d');
    assert.equal(normalizeGameMode(null), '2d');
    assert.equal(normalizeGameMode('invalid'), '2d');
    assert.equal(normalizeGameMode('2d'), '2d');
    assert.equal(normalizeGameMode('3d'), '3d');

    const store = new InMemoryPersistenceStore();
    const gm = new AfterHoursGameManager(store);

    const defRoom = gm.createRoom({ hostName: 'HostDef', hostAvatar: 'lantern' });
    assert.equal(defRoom.room.settings.gameMode, '2d');
    assert.equal(gm.buildClientState(defRoom.room, defRoom.host, false).settings.gameMode, '2d');

    const room2d = gm.createRoom({ hostName: 'Host2D', hostAvatar: 'mask', gameMode: '2d' });
    assert.equal(room2d.room.settings.gameMode, '2d');

    const room3d = gm.createRoom({ hostName: 'Host3D', hostAvatar: 'crown', gameMode: '3d' });
    assert.equal(room3d.room.settings.gameMode, '3d');
    assert.equal(gm.buildClientState(room3d.room, room3d.host, false).settings.gameMode, '3d');
  });

  test('Stage 2 (4-6): Live HTTP server validates gameMode, locks settings post-creation, and preserves mode across join/display/reconnect', async () => {
    const port = await getFreePort();
    const baseUrl = `http://127.0.0.1:${port}`;
    const tsxBin = path.resolve(process.cwd(), 'node_modules/.bin/tsx');
    const proc = spawn(tsxBin, ['server.ts'], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        NODE_ENV: 'production',
        ALLOW_IN_MEMORY_PERSISTENCE: 'true',
        PORT: String(port),
        SUPABASE_URL: '',
        SUPABASE_SECRET_KEY: '',
        SUPABASE_SERVICE_ROLE_KEY: '',
        HEALTH_CHECK_SECRET: '',
      },
      stdio: 'ignore',
      detached: true,
    });

    const waitForReady = async () => {
      const deadline = Date.now() + 15_000;
      while (Date.now() < deadline) {
        try {
          const res = await fetch(`${baseUrl}/api/health`);
          if (res.ok) return;
        } catch {
          // Server still starting
        }
        await new Promise((r) => setTimeout(r, 150));
      }
      throw new Error('Stage 2 test server failed to start within 15s');
    };

    try {
      await waitForReady();

      // Invalid gameMode -> HTTP 400
      const badCreate = await fetch(`${baseUrl}/api/rooms/create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl },
        body: JSON.stringify({
          hostName: 'BadModeHost',
          hostAvatar: 'lantern',
          gameMode: 'vr',
        }),
      });
      assert.equal(badCreate.status, 400);
      const badErr = (await badCreate.json()) as { error: string };
      assert.equal(badErr.error, 'Invalid game mode. Choose either 2d or 3d.');

      // Create default room without gameMode -> '2d'
      const defaultCreate = await fetch(`${baseUrl}/api/rooms/create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl },
        body: JSON.stringify({ hostName: 'DefaultHost', hostAvatar: 'lantern' }),
      });
      assert.equal(defaultCreate.status, 201);
      const defaultBody = (await defaultCreate.json()) as {
        roomCode: string;
        state: ClientGameState;
      };
      assert.equal(defaultBody.state.settings.gameMode, '2d');

      // Create explicit 3d room -> '3d'
      const create3d = await fetch(`${baseUrl}/api/rooms/create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl },
        body: JSON.stringify({
          hostName: 'HostThreeD',
          hostAvatar: 'crown',
          minPlayers: 6,
          maxPlayers: 10,
          gameMode: '3d',
        }),
      });
      assert.equal(create3d.status, 201);
      const body3d = (await create3d.json()) as {
        sessionToken: string;
        roomCode: string;
        state: ClientGameState;
      };
      assert.equal(body3d.state.settings.gameMode, '3d');

      // Attempt host settings mutation to flip gameMode & locked fields -> gameMode stays '3d', valid patch applies
      const mutateSettings = await fetch(`${baseUrl}/api/rooms/settings`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: baseUrl,
          Authorization: `Bearer ${body3d.sessionToken}`,
        },
        body: JSON.stringify({
          gameMode: '2d',
          discussionDurationSec: 150,
          allowLateJoin: true,
          enabledRoles: ['assassin'],
        }),
      });
      assert.equal(mutateSettings.status, 200);
      const afterSettings = (await mutateSettings.json()) as { state: ClientGameState };
      assert.equal(afterSettings.state.settings.gameMode, '3d');
      assert.equal(afterSettings.state.settings.discussionDurationSec, 150);
      assert.equal(afterSettings.state.settings.allowLateJoin, false);
      assert.notDeepEqual(afterSettings.state.settings.enabledRoles, ['assassin']);

      // Guest join inherits '3d'
      const joinGuest = await fetch(`${baseUrl}/api/rooms/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl },
        body: JSON.stringify({
          roomCode: body3d.roomCode,
          name: 'GuestThreeD',
          avatar: 'owl',
        }),
      });
      assert.equal(joinGuest.status, 201);
      const guestBody = (await joinGuest.json()) as {
        sessionToken: string;
        state: ClientGameState;
      };
      assert.equal(guestBody.state.settings.gameMode, '3d');

      // Display join inherits '3d'
      const joinDisplay = await fetch(`${baseUrl}/api/rooms/display`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl },
        body: JSON.stringify({ roomCode: body3d.roomCode }),
      });
      assert.equal(joinDisplay.status, 200);
      const displayBody = (await joinDisplay.json()) as {
        sessionToken: string;
        state: ClientGameState;
      };
      assert.equal(displayBody.state.isDisplayMode, true);
      assert.equal(displayBody.state.settings.gameMode, '3d');

      // Reconnect preserves '3d' for guest & display
      const reconnectGuest = await fetch(`${baseUrl}/api/game/reconnect`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: baseUrl,
          Authorization: `Bearer ${guestBody.sessionToken}`,
        },
        body: JSON.stringify({ roomCode: body3d.roomCode }),
      });
      assert.equal(reconnectGuest.status, 200);
      const reconnected = (await reconnectGuest.json()) as { state: ClientGameState };
      assert.equal(reconnected.state.settings.gameMode, '3d');
    } finally {
      try {
        process.kill(-proc.pid!, 'SIGKILL');
      } catch {
        try {
          proc.kill('SIGKILL');
        } catch {
          // Already exited
        }
      }
    }
  });

  test('Stage 2 (7-8): Legacy snapshots without gameMode hydrate safely as 2d and 3d survives persistence & restartToLobby', async () => {
    const legacySettings = { ...createDefaultSettings(8) } as Record<string, unknown>;
    delete legacySettings.gameMode;
    legacySettings.discussionDurationSec = 195;

    // A) GameManager hydration backfills missing gameMode -> '2d' while preserving other settings
    const legacySnapshot: PersistedRoomSnapshot = {
      id: 'legacy-room-1',
      sessionId: 'legacy-sess-1',
      code: 'LEG2D1',
      createdAt: 10_000,
      phase: 'LOBBY',
      dayNumber: 0,
      revision: 4,
      recoveryLockVersion: 0,
      phaseStartedAt: 10_000,
      phaseDeadlineAt: null,
      cameFromMorning: false,
      settings: legacySettings as unknown as RoomSettings,
      isQaBotMatch: false,
      players: [
        {
          id: 'host-legacy',
          name: 'LegacyHost',
          avatar: 'lantern',
          tokenHash: 'hash-legacy-host',
          isHost: true,
          isReady: true,
          isAlive: true,
          isConnected: true,
          seatIndex: 0,
          joinedAt: 10_000,
          lastSeenAt: 10_000,
        },
      ],
      displayTokenHashes: [],
      roles: [],
      pause: {
        isPaused: false,
        pausedAt: null,
        pausedByPlayerId: null,
        pausedByName: null,
        pausedFromPhase: null,
        pausedRemainingMs: null,
        pausedNightRemainingMs: null,
        pauseVersion: 0,
      },
      narrator: {
        id: 'n-leg',
        type: 'system',
        dayNumber: 0,
        phase: 'LOBBY',
        title: 'Lobby',
        lines: ['Waiting...'],
        scene: 'manor_night',
        timestamp: 10_000,
      },
      narratorHistory: [],
      privateEvents: [],
      nightQueue: [],
      nightQueueIndex: 0,
      nightStepDeadlineAt: null,
      nightActions: [],
      nightPulseCounter: 0,
      nightSilenceIds: [],
      lastNightSummaryClue: '',
      votes: [],
      independentWinners: [],
      victory: null,
      chat: { lobby: [], public: [], imposter: [], ghost: [] },
      idempotencyKeys: [],
      hostDisconnectedAt: null,
      pendingAdvanceAfterSubmitTimer: null,
    };

    const memStore = new InMemoryPersistenceStore();
    await memStore.saveRoomSnapshot(legacySnapshot);

    const recoveredManager = new AfterHoursGameManager(memStore);
    await recoveredManager.recoverFromPersistence();
    const recoveredLegacy = recoveredManager.getRoomByCode('LEG2D1');
    assert.ok(recoveredLegacy);
    assert.equal(recoveredLegacy.settings.gameMode, '2d');
    assert.equal(recoveredLegacy.settings.discussionDurationSec, 195);
    assert.equal(recoveredLegacy.settings.minPlayers, 6);

    // B) SupabasePersistenceStore.loadActiveRoomSnapshots normalizes missing gameMode -> '2d'
    const fakeSupabaseClient = {
      from: (table: string) => {
        const makeQuery = (rows: unknown[], single = false): unknown => {
          const result = single
            ? { data: rows[0] ?? null, error: null }
            : { data: rows, error: null };
          const chain: Record<string, unknown> = {
            select: () => chain,
            neq: () => chain,
            eq: () => chain,
            order: () => chain,
            limit: () => Promise.resolve(result),
            maybeSingle: () => Promise.resolve(result),
            then: (resolve: (v: unknown) => unknown, reject?: (r: unknown) => unknown) =>
              Promise.resolve(result).then(resolve, reject),
          };
          return chain;
        };

        switch (table) {
          case 'rooms':
            return makeQuery([
              {
                id: 'supa-r1',
                code: 'OLD999',
                created_at: '2026-01-01T00:00:00.000Z',
                settings: {
                  ...legacySettings,
                  qa_bot_match: false,
                },
              },
            ]);
          case 'room_players':
            return makeQuery([
              {
                id: 'p-supa-1',
                display_name: 'OldHost',
                avatar: 'lantern',
                session_token_hash: 'tokhash',
                is_host: true,
                is_ready: true,
                is_alive: true,
                seat_index: 0,
                joined_at: '2026-01-01T00:00:00.000Z',
                last_seen_at: '2026-01-01T00:00:00.000Z',
              },
            ]);
          case 'game_sessions':
            return makeQuery(
              [
                {
                  id: 'supa-sess-1',
                  phase: 'LOBBY',
                  day_number: 0,
                  revision: 2,
                  recovery_lock_version: 0,
                  phase_started_at: '2026-01-01T00:00:00.000Z',
                  phase_deadline_at: null,
                  came_from_morning: false,
                  night_queue: [],
                  night_queue_index: 0,
                  night_step_deadline_at: null,
                  night_pulse_counter: 0,
                  last_night_clue: null,
                  last_vote_summary: null,
                  independent_winners: [],
                  victory_summary: null,
                  is_paused: false,
                  paused_at: null,
                  paused_by_player_id: null,
                  paused_by_name: null,
                  pause_expires_at: null,
                  paused_remaining_ms: null,
                  pause_version: 0,
                },
              ],
              true
            );
          default:
            return makeQuery([]);
        }
      },
    };
    const supaStore = new SupabasePersistenceStore('https://example.supabase.co', 'fake-service-role-key');
    (supaStore as unknown as { client: unknown }).client = fakeSupabaseClient;
    const loadedSnapshots = await supaStore.loadActiveRoomSnapshots();
    assert.equal(loadedSnapshots.length, 1);
    assert.equal(loadedSnapshots[0].settings.gameMode, '2d');
    assert.equal(loadedSnapshots[0].settings.discussionDurationSec, 195);

    // C) Persisted '3d' room survives recoverFromPersistence and restartToLobby
    const liveStore = new InMemoryPersistenceStore();
    const gm3d = new AfterHoursGameManager(liveStore);
    const created = gm3d.createRoom({ hostName: 'ThreeDHost', hostAvatar: 'lantern', gameMode: '3d' });
    await gm3d.fillBotsToMin(
      { room: created.room, player: created.host, isDisplayMode: false },
      { profile: 'random' }
    );
    const started = gm3d.startMatch({ room: created.room, player: created.host, isDisplayMode: false }, 200_000);
    assert.equal(started.ok, true);
    gm3d.endMatchByHost({ room: created.room, player: created.host, isDisplayMode: false }, 210_000);
    assert.equal(created.room.phase, 'GAME_OVER');

    const restarted = gm3d.restartToLobby({ room: created.room, player: created.host, isDisplayMode: false }, 215_000);
    assert.equal(restarted.ok, true);
    assert.equal(created.room.phase, 'LOBBY');
    assert.equal(created.room.settings.gameMode, '3d');

    await gm3d.flushPendingWrites();
    const recovered3dMgr = new AfterHoursGameManager(liveStore);
    await recovered3dMgr.recoverFromPersistence();
    const recovered3d = recovered3dMgr.getRoomByCode(created.room.code);
    assert.ok(recovered3d);
    assert.equal(recovered3d.settings.gameMode, '3d');
  });

  test('Stage 2 (9): 3D rooms keep exact role secrecy, Display privacy, voting, pause, and victory parity', () => {
    const store = new InMemoryPersistenceStore();
    const gm = new AfterHoursGameManager(store);
    const { room, host } = gm.createRoom({
      hostName: 'Mode3DHost',
      hostAvatar: 'lantern',
      minPlayers: 6,
      maxPlayers: 10,
      gameMode: '3d',
      now: 10_000,
    });

    const guests = Array.from({ length: 5 }, (_, i) => {
      const joined = gm.joinRoom({
        roomCode: room.code,
        name: `Guest${i + 2}`,
        avatar: 'mask',
        now: 10_010 + i,
      });
      assert.equal(joined.ok, true);
      if (!joined.ok) throw new Error('Join failed');
      assert.equal(joined.room.settings.gameMode, '3d');
      gm.setReady({ room, player: joined.player, isDisplayMode: false }, true);
      return joined.player;
    });

    const disp = gm.joinDisplay(room.code);
    assert.equal(disp.ok, true);

    // Host cannot change gameMode in manager.updateSettings either
    gm.updateSettings(
      { room, player: host, isDisplayMode: false },
      { gameMode: '2d' as GameMode, votingDurationSec: 45 }
    );
    assert.equal(room.settings.gameMode, '3d');
    assert.equal(room.settings.votingDurationSec, 45);

    const startRes = gm.startMatch({ room, player: host, isDisplayMode: false }, 20_000);
    assert.equal(startRes.ok, true);
    assert.equal(room.phase, 'ROLE_ASSIGNMENT');
    assert.equal(room.settings.gameMode, '3d');

    // Check Display Mode isolation in active 3D room
    const dispState = gm.buildClientState(room, null, true, 21_000);
    assert.equal(dispState.settings.gameMode, '3d');
    assert.equal(dispState.privateRole, null);
    assert.equal(dispState.activePrompt, null);
    assert.deepEqual(dispState.privateEvents, []);
    assert.deepEqual(dispState.allowedChatChannels, ['public']);
    assert.equal(dispState.allowedChatChannels.includes('imposter'), false);
    assert.equal(dispState.allowedChatChannels.includes('ghost'), false);

    // Pause / Resume works identically in 3D room
    const pauseRes = gm.pauseGame(
      { room, player: host, isDisplayMode: false },
      { expectedPauseVersion: 0, now: 22_000 }
    );
    assert.equal(pauseRes.ok, true);
    assert.equal(room.pause.isPaused, true);
    const resumeRes = gm.resumeGame(
      { room, player: host, isDisplayMode: false },
      { expectedPauseVersion: room.pause.pauseVersion, now: 24_000 }
    );
    assert.equal(resumeRes.ok, true);
    assert.equal(room.pause.isPaused, false);

    // Advance straight through briefing -> night intro -> night actions -> skip -> dawn -> discussion -> voting
    room.phase = 'ROLE_BRIEFING';
    for (const p of [host, ...guests]) {
      gm.setReady({ room, player: p, isDisplayMode: false }, true, 30_000);
    }
    assert.equal(room.phase, 'NIGHT_INTRO');
    gm.tick((room.phaseDeadlineAt ?? 45_000) + 1);
    assert.equal(room.phase, 'NIGHT_ACTIONS');

    // Voting parity + secret ballot check
    room.phase = 'VOTING';
    room.phaseStartedAt = 50_000;
    room.phaseDeadlineAt = null;
    room.votes.clear();
    const target = guests[0];
    for (const voter of [host, ...guests.slice(1)]) {
      const vRes = gm.submitVote({ room, player: voter, isDisplayMode: false }, target.id, 51_000);
      assert.equal(vRes.ok, true);
    }
    const gStateBeforeClose = gm.buildClientState(room, guests[1], false, 51_500);
    assert.equal(gStateBeforeClose.settings.gameMode, '3d');
    assert.equal('votes' in gStateBeforeClose, false);
    assert.equal(gStateBeforeClose.voteStatus?.myVoteTargetId, target.id);

    // Complete final vote -> EXECUTION -> VICTORY_CHECK
    const finalVote = gm.submitVote({ room, player: target, isDisplayMode: false }, null, 52_000);
    assert.equal(finalVote.ok, true);
    assert.equal(room.phase, 'EXECUTION');

    // End match -> GAME_OVER
    gm.endMatchByHost({ room, player: host, isDisplayMode: false }, 60_000);
    assert.equal(room.phase, 'GAME_OVER');
    assert.ok(room.victory);
    assert.equal(gm.buildClientState(room, host, false, 61_000).settings.gameMode, '3d');
  });

  test('Stage 2 (10-12): HomePage & CreateRoomPage render 2D/3D lobby selection accurately while preserving desktop hero & submit CTA', () => {
    const homeHtml = renderToStaticMarkup(
      React.createElement(HomePage, {
        authUser: null,
        authConfigured: false,
        onGoCreate: () => {},
        onGoJoin: () => {},
        onGoDisplay: () => {},
        onSignInGoogle: async () => {},
        onSignInEmail: async () => {},
        onSignUpEmail: async () => {},
        onSignOut: async () => {},
        archive: [],
        stats: null,
        archiveLoading: false,
        onLoadArchive: async () => {},
        onDeleteArchive: async () => {},
      })
    );
    assert.equal(homeHtml.includes('Create 2D Lobby'), true);
    assert.equal(homeHtml.includes('Create 3D Lobby'), true);
    assert.equal(homeHtml.includes('Create Room'), true);
    assert.equal(homeHtml.includes('Create Private Room'), true);

    const create2dHtml = renderToStaticMarkup(
      React.createElement(CreateRoomPage, {
        initialMode: '2d',
        onBack: () => {},
        onCreate: async () => {},
      })
    );
    assert.equal(create2dHtml.includes('2D Classic'), true);
    assert.equal(create2dHtml.includes('2D Lobby'), true);
    assert.equal(create2dHtml.includes('3D Lobby'), true);
    assert.equal(create2dHtml.includes('Open Private Room'), true);

    const create3dHtml = renderToStaticMarkup(
      React.createElement(CreateRoomPage, {
        initialMode: '3d',
        onBack: () => {},
        onCreate: async () => {},
      })
    );
    assert.equal(create3dHtml.includes('3D Preview'), true);
    assert.equal(create3dHtml.includes('Open Private Room'), true);
  });

  test('Stage 2 (13): Lobby3DPage and Game3DPage preserve 3D mode lock, role concealment, and zero-secret Display Mode', () => {
    const lobbyState = make3DClientState();
    const lobby3dHtml = renderToStaticMarkup(
      React.createElement(Lobby3DPage, {
        state: lobbyState,
        connectionStatus: 'connected',
        onToggleReady: async () => {},
        onUpdateSettings: async () => {},
        onTransferHost: async () => {},
        onStartGame: async () => {},
        onSendChat: async () => {},
        onLeave: async () => {},
      })
    );
    assert.equal(lobby3dHtml.includes('data-game-mode="3d"'), true);
    assert.equal(lobby3dHtml.includes('3D Manor Council Lobby'), true);
    assert.equal(lobby3dHtml.includes('M3D999'), true);
    assert.equal(lobby3dHtml.includes('Testing 3D lobby chat.'), true);

    // Even when full match gameplay state is present in Game3DPage, the role card starts concealed
    // (never leaking privateRole into DOM before explicit reveal), publicDisplay hides ALL private fields,
    // and unauthorized ghost chat never appears when 'ghost' is outside allowedChatChannels.
    const matchState = make3DClientState({
      phase: 'NIGHT_ACTIONS',
      dayNumber: 1,
      phaseDeadlineAt: 75_000,
      settings: {
        ...makeSettings('3d'),
        narratorTextSpeed: 'instant',
      },
      narrator: {
        id: 'nar-night',
        type: 'phase_change',
        dayNumber: 1,
        phase: 'NIGHT_ACTIONS',
        title: 'Midnight Falls',
        lines: ['The manor corridors fall silent.'],
        scene: 'manor_night',
        timestamp: 50_000,
      },
      privateRole: {
        roleId: 'assassin',
        roleName: 'SECRET_ASSASSIN_ROLE',
        faction: 'imposter',
        description: 'SECRET_ROLE_DESCRIPTION',
        abilityName: 'SECRET_NIGHT_ELIMINATE',
        abilityDescription: 'SECRET_ABILITY_TEXT',
        winCondition: 'SECRET_WIN_CONDITION',
        specialInstructions: 'SECRET_INSTRUCTIONS',
        fellowImposters: [
          {
            id: 'p-2',
            name: 'Guest 2',
            roleId: 'silencer',
            roleName: 'Silencer',
            faction: 'imposter',
            isAlive: true,
          },
        ],
      },
      activePrompt: {
        promptId: 'prompt-secret-1',
        nightNumber: 1,
        actionType: 'role_ability',
        roleId: 'assassin',
        title: 'SECRET_PROMPT_TITLE',
        instruction: 'SECRET_PROMPT_INSTRUCTION',
        deadlineAt: 75_000,
        eligibleTargets: [],
        requiresTarget: true,
        allowsSkip: true,
        submittedTargetId: null,
        submitted: false,
      },
      privateEvents: [
        {
          id: 'pe-1',
          type: 'investigation',
          title: 'SECRET_EVENT_TITLE',
          message: 'SECRET_EVENT_BODY',
          nightNumber: 1,
          timestamp: 50_000,
        },
      ],
      allowedChatChannels: ['public', 'imposter'],
      chat: {
        lobby: [],
        public: [
          {
            id: 'pub-1',
            channel: 'public',
            senderId: 'p-1',
            senderName: 'Guest 1',
            senderAvatar: 'lantern',
            body: 'PUBLIC_CHAT_STAGE4_ACTIVE',
            timestamp: 50_000,
            isSystem: false,
          },
        ],
        imposter: [
          {
            id: 'imp-1',
            channel: 'imposter',
            senderId: 'p-1',
            senderName: 'Guest 1',
            senderAvatar: 'lantern',
            body: 'AUTHORIZED_IMPOSTER_CHAT_BODY',
            timestamp: 50_000,
            isSystem: false,
          },
        ],
        ghost: [
          {
            id: 'gh-1',
            channel: 'ghost',
            senderId: 'p-6',
            senderName: 'Guest 6',
            senderAvatar: 'lantern',
            body: 'SECRET_GHOST_CHAT_BODY',
            timestamp: 50_000,
            isSystem: false,
          },
        ],
      },
    });

    const game3dHtml = renderToStaticMarkup(
      React.createElement(Game3DPage, {
        state: matchState,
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
    assert.equal(game3dHtml.includes('data-game-mode="3d"'), true);
    assert.equal(game3dHtml.includes('Midnight Falls'), true);
    assert.equal(game3dHtml.includes('The manor corridors fall silent.'), true);
    assert.equal(game3dHtml.includes('PUBLIC_CHAT_STAGE4_ACTIVE'), true);
    assert.equal(game3dHtml.includes('SECRET_PROMPT_TITLE'), true);
    assert.equal(game3dHtml.includes('SECRET_EVENT_BODY'), true);
    // Role identity remains concealed from initial DOM (default sideTab='chat', PrivateRoleCard collapsed)
    assert.equal(game3dHtml.includes('SECRET_ASSASSIN_ROLE'), false);
    assert.equal(game3dHtml.includes('SECRET_ROLE_DESCRIPTION'), false);
    // Unauthorized Ghost chat never leaks to living players
    assert.equal(game3dHtml.includes('SECRET_GHOST_CHAT_BODY'), false);

    // Display mode badge & exit action render cleanly with ZERO private data even if defensively passed
    const display3dHtml = renderToStaticMarkup(
      React.createElement(Game3DPage, {
        state: {
          ...matchState,
          phase: 'DISCUSSION',
          dayNumber: 1,
          isDisplayMode: true,
          self: null,
        },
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
    assert.equal(display3dHtml.includes('Shared Display'), true);
    assert.equal(display3dHtml.includes('Exit Display'), true);
    assert.equal(display3dHtml.includes('SECRET_ASSASSIN_ROLE'), false);
    assert.equal(display3dHtml.includes('SECRET_PROMPT_TITLE'), false);
    assert.equal(display3dHtml.includes('SECRET_EVENT_BODY'), false);
    assert.equal(display3dHtml.includes('AUTHORIZED_IMPOSTER_CHAT_BODY'), false);
    assert.equal(display3dHtml.includes('SECRET_GHOST_CHAT_BODY'), false);
    assert.equal(display3dHtml.includes('Pause Match'), false);
  });

  test('Stage 2 (14): App.tsx lazy-loads 3D pages, preserves 2D routing, and isolates Three.js strictly to src/3d/', () => {
    const appSrc = fs.readFileSync('src/App.tsx', 'utf8');
    assert.equal(appSrc.includes("import { LobbyPage } from './pages/LobbyPage.tsx'"), true);
    assert.equal(appSrc.includes("import { GamePage } from './pages/GamePage.tsx'"), true);
    assert.equal(appSrc.includes("lazy(() => import('./pages/Lobby3DPage.tsx'))"), true);
    assert.equal(appSrc.includes("lazy(() => import('./pages/Game3DPage.tsx'))"), true);
    assert.equal(appSrc.includes('normalizeGameMode(gameState.settings?.gameMode)'), true);
    assert.equal(appSrc.includes('Mode3DLoadingShell'), true);

    const pkgSrc = fs.readFileSync('package.json', 'utf8');
    assert.equal(/"three"\s*:/.test(pkgSrc), true);
    assert.equal(pkgSrc.includes('@react-three/fiber'), false);
    assert.equal(pkgSrc.includes('@babylonjs/core'), false);

    const runtimeDirs = ['src', 'server', 'game', 'shared'];
    const walk = (dir: string): string[] => {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      const files: string[] = [];
      for (const e of entries) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) files.push(...walk(full));
        else if (/\.(ts|tsx)$/.test(e.name)) files.push(full);
      }
      return files;
    };
    for (const rootDir of runtimeDirs) {
      for (const file of walk(rootDir)) {
        const content = fs.readFileSync(file, 'utf8');
        const normalized = file.replace(/\\/g, '/');
        assert.equal(
          /from\s+['"](@react-three\/|@babylonjs\/)/.test(content),
          false,
          `${file} must not import forbidden 3D wrappers`
        );
        if (!normalized.startsWith('src/3d/')) {
          assert.equal(
            /from\s+['"]three(\/[^'"]*)?['"]/.test(content),
            false,
            `${file} must not import three outside src/3d/`
          );
        }
      }
    }
  });
}
