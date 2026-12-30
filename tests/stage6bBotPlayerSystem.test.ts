import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import { spawn } from 'node:child_process';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AfterHoursGameManager } from '../server/gameManager.ts';
import { InMemoryPersistenceStore } from '../server/persistence/inMemoryStore.ts';
import { SupabasePersistenceStore } from '../server/persistence/supabaseStore.ts';
import {
  BOT_DIFFICULTIES,
  BOT_NAME_POOL,
  BOT_PERSONALITIES,
} from '../shared/botConfig.ts';
import type { ClientGameState } from '../shared/types.ts';
import { LobbyPage } from '../src/pages/LobbyPage.tsx';
import { Lobby3DPage } from '../src/pages/Lobby3DPage.tsx';
import { PlayerListPanel } from '../src/components/player/PlayerListPanel.tsx';
import { PlayerDetailOverlay } from '../src/components/game/PlayerDetailOverlay.tsx';

type TestFn = (name: string, fn: () => void | Promise<void>) => void;

async function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        server.close(() => reject(new Error('Failed to get free port')));
        return;
      }
      const { port } = addr;
      server.close(() => resolve(port));
    });
    server.on('error', reject);
  });
}

function collectAllKeys(obj: unknown, out = new Set<string>()): Set<string> {
  if (!obj || typeof obj !== 'object') return out;
  if (Array.isArray(obj)) {
    for (const item of obj) collectAllKeys(item, out);
    return out;
  }
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    out.add(k);
    collectAllKeys(v, out);
  }
  return out;
}

export function registerStage6bBotPlayerSystemTests(test: TestFn): void {
  test('Stage 6B (1): Atmospheric manor identities avoid duplicate IDs/names across 20 players and human collisions', async () => {
    const gm = new AfterHoursGameManager();
    const { room, sessionToken: hostToken } = gm.createRoom({
      hostName: 'Victor', // Intentional collision with first name in pool
      hostAvatar: 'lantern',
      preset: 20,
    });
    const hostSession = gm.authenticateToken(room.code, hostToken)!;

    // Add 19 bots to fill 20-player room
    const addRes = await gm.addBots(hostSession, {
      difficulty: 'HARD',
      personality: 'ANALYTICAL',
      count: 19,
    });
    assert.equal(addRes.ok, true);
    if (!addRes.ok) return;

    assert.equal(room.players.size, 20);
    const ids = new Set<string>();
    const names = new Set<string>();
    const seats = new Set<number>();
    for (const p of room.players.values()) {
      assert.equal(ids.has(p.id), false, 'Duplicate player ID detected');
      assert.equal(names.has(p.name.toLowerCase()), false, `Duplicate player name detected: ${p.name}`);
      assert.equal(seats.has(p.seatIndex), false, `Duplicate seatIndex detected: ${p.seatIndex}`);
      ids.add(p.id);
      names.add(p.name.toLowerCase());
      seats.add(p.seatIndex);
    }

    const bots = Array.from(room.players.values()).filter((p) => p.isBot);
    assert.equal(bots.length, 19);
    // Human claimed "Victor", so first bot skips straight to "Elena"
    assert.equal(bots[0].name, 'Elena');
    // At least 18 bots used names from BOT_NAME_POOL (19th falls back cleanly without collision)
    const poolLower = new Set(BOT_NAME_POOL.map((n) => n.toLowerCase()));
    const poolMatches = bots.filter((b) => poolLower.has(b.name.toLowerCase()));
    assert.equal(poolMatches.length, 19);

    // 21st bot rejected due to capacity (409)
    const overflow = await gm.addBots(hostSession, { difficulty: 'EASY', personality: 'QUIET', count: 1 });
    assert.equal(overflow.ok, false);
    if (!overflow.ok) assert.equal(overflow.status, 409);

    // Human cannot join with an existing bot's name (case-insensitive)
    const rem = await gm.removeBot(hostSession, bots[0].id);
    assert.equal(rem.ok, true);
    const humanDup = gm.joinRoom({ roomCode: room.code, name: bots[1].name.toLowerCase(), avatar: 'mask' });
    assert.equal(humanDup.ok, false);
    if (!humanDup.ok) assert.equal(humanDup.status, 409);

    // Explicit bot identity is never inferred from a human named like a bot
    const humanNamedElena = gm.joinRoom({ roomCode: room.code, name: 'Elena', avatar: 'owl' });
    assert.equal(humanNamedElena.ok, true);
    if (humanNamedElena.ok) {
      assert.equal(Boolean(humanNamedElena.player.isBot), false);
    }
  });

  test('Stage 6B (2): Difficulty, personality, and language settings are host-only and strictly omitted from guest, Display, and PublicPlayer state', async () => {
    const gm = new AfterHoursGameManager();
    const { room, host, sessionToken: hostToken } = gm.createRoom({
      hostName: 'Host',
      hostAvatar: 'lantern',
      preset: 6,
    });
    const hostSession = gm.authenticateToken(room.code, hostToken)!;

    const guestJoin = gm.joinRoom({ roomCode: room.code, name: 'GuestHuman', avatar: 'mask' });
    assert.equal(guestJoin.ok, true);
    if (!guestJoin.ok) return;
    const guestSession = gm.authenticateToken(room.code, guestJoin.sessionToken)!;

    const dispJoin = gm.joinDisplay(room.code);
    assert.equal(dispJoin.ok, true);
    if (!dispJoin.ok) return;

    // Non-host and Display rejected from adding/updating bots or changing language
    const guestAdd = await gm.addBots(guestSession, { difficulty: 'HARD', personality: 'MANIPULATIVE' });
    assert.equal(guestAdd.ok, false);
    if (!guestAdd.ok) assert.equal(guestAdd.status, 403);

    const guestLang = await gm.updateBotLanguage(guestSession, 'FILIPINO');
    assert.equal(guestLang.ok, false);
    if (!guestLang.ok) assert.equal(guestLang.status, 403);

    // Host adds bot with explicit difficulty/personality & sets language to FILIPINO
    const addRes = await gm.addBots(hostSession, {
      difficulty: 'HARD',
      personality: 'MANIPULATIVE',
      count: 1,
    });
    assert.equal(addRes.ok, true);
    if (!addRes.ok) return;
    const botId = addRes.addedBotIds[0];
    const botPlayer = room.players.get(botId)!;

    const langRes = await gm.updateBotLanguage(hostSession, 'FILIPINO');
    assert.equal(langRes.ok, true);

    // Non-host cannot modify existing bot config
    const guestUpd = await gm.updateBotConfig(guestSession, botId, { difficulty: 'EASY' });
    assert.equal(guestUpd.ok, false);
    if (!guestUpd.ok) assert.equal(guestUpd.status, 403);

    // Host state includes hostBotConfig with exact private values
    const hostState = gm.buildClientState(room, host, false);
    assert.ok(hostState.hostBotConfig);
    assert.equal(hostState.hostBotConfig.language, 'FILIPINO');
    assert.equal(hostState.hostBotConfig.bots[botId].difficulty, 'HARD');
    assert.equal(hostState.hostBotConfig.bots[botId].personality, 'MANIPULATIVE');

    // PublicPlayer NEVER contains botProfile, difficulty, personality, or language even for host
    const hostViewOfBot = hostState.players.find((p) => p.id === botId)!;
    assert.equal(hostViewOfBot.isBot, true);
    assert.equal('botProfile' in hostViewOfBot, false);
    assert.equal('botDifficulty' in hostViewOfBot, false);
    assert.equal('botPersonality' in hostViewOfBot, false);
    assert.equal('difficulty' in hostViewOfBot, false);
    assert.equal('personality' in hostViewOfBot, false);

    // Guest, Display, and Bot states omit hostBotConfig and leak zero private keys
    for (const [label, st] of [
      ['guest', gm.buildClientState(room, guestJoin.player, false)],
      ['display', gm.buildClientState(room, null, true)],
      ['bot', gm.buildClientState(room, botPlayer, false)],
    ] as Array<[string, ClientGameState]>) {
      assert.equal(st.hostBotConfig, undefined, `${label} must not receive hostBotConfig`);
      assert.equal('hostBotConfig' in st, false, `${label} must not even have hostBotConfig key`);
      const keys = collectAllKeys(st);
      for (const forbidden of [
        'botProfile',
        'botDifficulty',
        'botPersonality',
        'botLanguage',
        'qa_bots',
        'qa_bot_match',
        'qa_bot_language',
        'difficulty',
        'personality',
      ]) {
        assert.equal(keys.has(forbidden), false, `${label} state leaked key: ${forbidden}`);
      }
    }

    // Invalid configuration rejected cleanly without mutating state
    const badDiff = await gm.updateBotConfig(hostSession, botId, { difficulty: 'IMPOSSIBLE' as never });
    assert.equal(badDiff.ok, false);
    if (!badDiff.ok) assert.equal(badDiff.status, 400);

    const badPers = await gm.updateBotConfig(hostSession, botId, { personality: 'CHAOTIC' as never });
    assert.equal(badPers.ok, false);
    if (!badPers.ok) assert.equal(badPers.status, 400);

    const badLang = await gm.updateBotLanguage(hostSession, 'SPANISH' as never);
    assert.equal(badLang.ok, false);
    if (!badLang.ok) assert.equal(badLang.status, 400);

    assert.equal(room.players.get(botId)?.botDifficulty, 'HARD');
    assert.equal(room.players.get(botId)?.botPersonality, 'MANIPULATIVE');
    assert.equal(room.botLanguage, 'FILIPINO');
  });

  test('Stage 6B (3): All 3 difficulties and 8 personalities validate, lock during match, persist across restart, and hydrate legacy snapshots safely', async () => {
    const store = new InMemoryPersistenceStore();
    const gm = new AfterHoursGameManager(store);
    const { room, sessionToken: hostToken } = gm.createRoom({
      hostName: 'Host',
      hostAvatar: 'lantern',
      preset: 10,
    });
    const hostSession = gm.authenticateToken(room.code, hostToken)!;

    // Exercise every personality and difficulty
    const addedIds: string[] = [];
    for (let i = 0; i < BOT_PERSONALITIES.length; i++) {
      const difficulty = BOT_DIFFICULTIES[i % BOT_DIFFICULTIES.length];
      const personality = BOT_PERSONALITIES[i];
      const res = await gm.addBots(hostSession, { difficulty, personality, count: 1 });
      assert.equal(res.ok, true);
      if (res.ok) addedIds.push(res.addedBotIds[0]);
    }
    assert.equal(addedIds.length, 8);
    await gm.updateBotLanguage(hostSession, 'FILIPINO');

    // Start match -> bot config is locked (400 in non-LOBBY phase)
    const startRes = gm.startMatch(hostSession);
    assert.equal(startRes.ok, true);
    assert.equal(room.hasBotParticipants, true);
    const lockedUpd = await gm.updateBotConfig(hostSession, addedIds[0], { difficulty: 'EASY' });
    assert.equal(lockedUpd.ok, false);
    if (!lockedUpd.ok) assert.equal(lockedUpd.status, 400);
    const lockedLang = await gm.updateBotLanguage(hostSession, 'ENGLISH');
    assert.equal(lockedLang.ok, false);
    if (!lockedLang.ok) assert.equal(lockedLang.status, 400);

    await gm.flushPendingWrites();

    // Restart to lobby preserves bot identities, settings, and permanent QA archive latch
    const restartRes = gm.restartToLobby(hostSession);
    assert.equal(restartRes.ok, true);
    assert.equal(room.hasBotParticipants, true);
    assert.equal(room.botLanguage, 'FILIPINO');
    assert.equal(room.players.get(addedIds[0])?.botPersonality, 'QUIET');
    await gm.flushPendingWrites();

    // Recovery from persistence restores exact settings without duplicating bots
    const recGm = new AfterHoursGameManager(store);
    const rec = await recGm.recoverFromPersistence();
    assert.equal(rec.recoveredRooms, 1);
    const recRoom = recGm.getRoomByCode(room.code)!;
    assert.equal(recRoom.players.size, 9);
    assert.equal(recRoom.botLanguage, 'FILIPINO');
    const cfg = recGm.getRoomBotConfig(recRoom);
    assert.equal(cfg.language, 'FILIPINO');
    assert.equal(Object.keys(cfg.bots).length, 8);

    // Explicit human host leave must NEVER promote a bot to host
    const recHost = Array.from(recRoom.players.values()).find((p) => p.isHost && !p.isBot)!;
    const leaveRes = recGm.leaveRoom({ room: recRoom, player: recHost, isDisplayMode: false });
    assert.equal(leaveRes.ok, true);
    assert.equal(leaveRes.migratedToHostId, null);
    assert.equal(Array.from(recRoom.players.values()).some((p) => p.isBot && p.isHost), false);

    // Room cleanup removes persisted room and all its bots cleanly
    await store.deleteRoom(recRoom.id);
    const afterDelGm = new AfterHoursGameManager(store);
    const afterDelRec = await afterDelGm.recoverFromPersistence();
    assert.equal(afterDelRec.recoveredRooms, 0);
    assert.equal(afterDelGm.getRoomByCode(room.code), null);
  });

  test('Stage 6B (4): SupabasePersistenceStore hydrates legacy qa_bots snapshots safely, normalizes invalid values, and strips private keys from settings', async () => {
    const dbRoom = {
      id: 'room-legacy-1',
      code: 'LEG6BC',
      status: 'LOBBY',
      created_at: new Date().toISOString(),
      settings: {
        minPlayers: 6,
        maxPlayers: 10,
        preset: 6,
        gameMode: '2d',
        qa_bot_match: true,
        qa_bot_language: 'INVALID_LANG',
        qa_bots: {
          'bot-legacy-1': { profile: 'defensive', seed: 12, rngState: 34 },
          'bot-legacy-2': { profile: 'bogus', difficulty: 'OMEGA', personality: 'ALIEN', seed: 56 },
        },
      },
    };
    const dbPlayers = [
      {
        id: 'human-1',
        room_id: 'room-legacy-1',
        display_name: 'Victor',
        avatar: 'lantern',
        session_token_hash: 'h1',
        seat_index: 0,
        is_host: true,
        is_ready: true,
        is_alive: true,
        is_connected: true,
      },
      {
        id: 'bot-legacy-1',
        room_id: 'room-legacy-1',
        display_name: 'Victor', // Collides with human -> bot renamed safely
        avatar: 'owl',
        session_token_hash: 'b1',
        seat_index: 1,
        is_host: true, // Corrupted flag -> forced false
        is_ready: false, // Corrupted flag -> forced true
        is_alive: true,
        is_connected: false, // Forced true for bots
      },
      {
        id: 'bot-legacy-1', // Duplicate row -> deduplicated
        room_id: 'room-legacy-1',
        display_name: 'Victor',
        avatar: 'owl',
        session_token_hash: 'b1',
        seat_index: 1,
        is_host: false,
        is_ready: true,
        is_alive: true,
        is_connected: true,
      },
      {
        id: 'bot-legacy-2',
        room_id: 'room-legacy-1',
        display_name: 'Elena',
        avatar: 'mask',
        session_token_hash: 'b2',
        seat_index: 2,
        is_host: false,
        is_ready: true,
        is_alive: true,
        is_connected: true,
      },
    ];
    const dbSession = {
      id: 'sess-legacy-1',
      room_id: 'room-legacy-1',
      phase: 'LOBBY',
      day_number: 0,
      revision: 1,
      recovery_lock_version: 0,
      phase_started_at: new Date().toISOString(),
      phase_deadline_at: null,
      came_from_morning: false,
      is_paused: false,
      pause_version: 0,
      night_queue: [],
      night_queue_index: 0,
      night_silence_ids: [],
      independent_winners: [],
      idempotency_keys: [],
    };

    const makeQuery = (table: string) => {
      const builder: Record<string, unknown> = {
        select: () => builder,
        eq: () => builder,
        neq: () => builder,
        order: () => builder,
        limit: () => builder,
        upsert: async () => ({ error: null }),
        maybeSingle: async () => ({
          data: table === 'game_sessions' ? dbSession : null,
          error: null,
        }),
        then: (onFulfilled: (v: { data: unknown[]; error: null }) => unknown) => {
          const data =
            table === 'rooms'
              ? [dbRoom]
              : table === 'room_players'
              ? dbPlayers
              : [];
          return Promise.resolve({ data, error: null }).then(onFulfilled);
        },
      };
      return builder;
    };

    const store = new SupabasePersistenceStore('https://example.supabase.co', 'fake-key');
    (store as unknown as { client: unknown }).client = { from: makeQuery };
    const gm = new AfterHoursGameManager(store);
    const rec = await gm.recoverFromPersistence();
    assert.equal(rec.recoveredRooms, 1);

    const room = gm.getRoomByCode('LEG6BC')!;
    assert.equal(room.players.size, 3);
    assert.equal(room.botLanguage, 'ENGLISH');
    assert.equal(room.hasBotParticipants, true);

    const settingsRec = room.settings as unknown as Record<string, unknown>;
    assert.equal('qa_bots' in settingsRec, false);
    assert.equal('qa_bot_match' in settingsRec, false);
    assert.equal('qa_bot_language' in settingsRec, false);

    const bot1 = room.players.get('bot-legacy-1')!;
    assert.equal(bot1.isBot, true);
    assert.equal(bot1.isHost, false);
    assert.equal(bot1.isReady, true);
    assert.equal(bot1.isConnected, true);
    assert.equal(bot1.botDifficulty, 'NORMAL');
    assert.equal(bot1.botPersonality, 'DEFENSIVE');
    assert.notEqual(bot1.name.toLowerCase(), 'victor', 'Human name collision must rename bot safely');

    const bot2 = room.players.get('bot-legacy-2')!;
    assert.equal(bot2.botProfile, 'random');
    assert.equal(bot2.botDifficulty, 'NORMAL');
    assert.equal(bot2.botPersonality, 'UNPREDICTABLE');
  });

  test('Stage 6B (5): 2D/3D Lobby UI and player views render Bot Guests host-only, show BOT badge to all, and hide private settings from guests', () => {
    const gm = new AfterHoursGameManager();
    const { room, host, sessionToken } = gm.createRoom({
      hostName: 'Host',
      hostAvatar: 'lantern',
      preset: 6,
      gameMode: '2d',
    });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    const joined = gm.joinRoom({ roomCode: room.code, name: 'Guest', avatar: 'mask' });
    assert.equal(joined.ok, true);
    if (!joined.ok) return;

    // Seed bot directly for sync SSR check
    const bot = {
      id: 'bot-ui-1',
      name: 'Marcus',
      avatar: 'owl' as const,
      tokenHash: 'unusable',
      isHost: false,
      isReady: true,
      isAlive: true,
      isConnected: true,
      seatIndex: 2,
      joinedAt: Date.now(),
      lastSeenAt: Date.now(),
      isBot: true,
      botProfile: 'aggressive' as const,
      botDifficulty: 'HARD' as const,
      botPersonality: 'MANIPULATIVE' as const,
      botSeed: 7,
      botRngState: 7,
    };
    room.players.set(bot.id, bot);

    const noop = async () => {};
    const hostState2d = gm.buildClientState(room, host, false);
    const guestState2d = gm.buildClientState(room, joined.player, false);

    const lobbyHost2d = renderToStaticMarkup(
      React.createElement(LobbyPage, {
        state: hostState2d,
        connectionStatus: 'connected',
        onToggleReady: noop,
        onUpdateSettings: noop,
        onTransferHost: noop,
        onStartGame: noop,
        onSendChat: noop,
        onLeave: noop,
        onAddBot: noop,
        onFillBotsToMin: noop,
        onUpdateBotConfig: noop,
        onUpdateBotLanguage: noop,
        onRemoveBot: noop,
      })
    );
    assert.equal(lobbyHost2d.includes('Bot Guests'), true);
    assert.equal(lobbyHost2d.includes('QA Bot Players'), false);
    assert.equal(lobbyHost2d.includes('Add Bot Guest'), true);
    assert.equal(lobbyHost2d.includes('Default bot difficulty'), true);
    assert.equal(lobbyHost2d.includes('Default bot personality'), true);
    assert.equal(lobbyHost2d.includes('Bot conversation language'), true);
    assert.equal(lobbyHost2d.includes('Marcus'), true);
    assert.equal(lobbyHost2d.includes('>BOT<'), true);

    const lobbyGuest2d = renderToStaticMarkup(
      React.createElement(LobbyPage, {
        state: guestState2d,
        connectionStatus: 'connected',
        onToggleReady: noop,
        onUpdateSettings: noop,
        onTransferHost: noop,
        onStartGame: noop,
        onSendChat: noop,
        onLeave: noop,
        onAddBot: noop,
        onFillBotsToMin: noop,
        onUpdateBotConfig: noop,
        onUpdateBotLanguage: noop,
        onRemoveBot: noop,
      })
    );
    assert.equal(lobbyGuest2d.includes('Bot Guests'), false);
    assert.equal(lobbyGuest2d.includes('Default bot difficulty'), false);
    assert.equal(lobbyGuest2d.includes('Bot conversation language'), false);
    assert.equal(lobbyGuest2d.includes('Marcus'), true);
    assert.equal(lobbyGuest2d.includes('>BOT<'), true);
    assert.equal(lobbyGuest2d.includes('MANIPULATIVE'), false);
    assert.equal(lobbyGuest2d.includes('Manipulative'), false);
    assert.equal(lobbyGuest2d.includes('HARD'), false);

    // 3D lobby preserves no backdrop-blur and parity
    const hostState3d = { ...hostState2d, settings: { ...hostState2d.settings, gameMode: '3d' as const } };
    const lobbyHost3d = renderToStaticMarkup(
      React.createElement(Lobby3DPage, {
        state: hostState3d,
        connectionStatus: 'connected',
        onToggleReady: noop,
        onUpdateSettings: noop,
        onTransferHost: noop,
        onStartGame: noop,
        onSendChat: noop,
        onLeave: noop,
        onAddBot: noop,
        onFillBotsToMin: noop,
        onUpdateBotConfig: noop,
        onUpdateBotLanguage: noop,
        onRemoveBot: noop,
      })
    );
    assert.equal(lobbyHost3d.includes('Bot Guests'), true);
    assert.equal(lobbyHost3d.includes('backdrop-blur'), false);
    assert.equal(lobbyHost3d.includes('>BOT<'), true);

    // PlayerDetailOverlay & PlayerListPanel never reveal difficulty/personality
    const detailHtml = renderToStaticMarkup(
      React.createElement(PlayerDetailOverlay, {
        player: guestState2d.players.find((p) => p.id === bot.id)!,
        self: guestState2d.self,
        roomCode: guestState2d.roomCode,
        canTransferHost: false,
        transferring: false,
        onTransferHost: noop,
        onClose: () => {},
      })
    );
    assert.equal(detailHtml.includes('>BOT<'), true);
    assert.equal(detailHtml.includes('aggressive'), false);
    assert.equal(detailHtml.includes('Manipulative'), false);

    const listHtml = renderToStaticMarkup(
      React.createElement(PlayerListPanel, {
        players: guestState2d.players,
        self: guestState2d.self,
        isLobby: true,
        canTransferHost: false,
      })
    );
    assert.equal(listHtml.includes('>BOT<'), true);
    assert.equal(listHtml.includes('Marcus difficulty'), false);
    assert.equal(listHtml.includes('Marcus personality'), false);

    // Three.js isolation check
    assert.equal(fs.readFileSync('shared/botConfig.ts', 'utf8').includes('three'), false);
    assert.equal(fs.readFileSync('src/components/lobby/BotGuestsPanel.tsx', 'utf8').includes('three'), false);
    void hostSession;
  });

  test('Stage 6B (6): HTTP bot endpoints validate difficulty/personality/language, reject non-host/impersonation, and omit private config for guests', async () => {
    const port = await findFreePort();
    const baseUrl = `http://127.0.0.1:${port}`;
    const proc = spawn('npx', ['tsx', 'server.ts'], {
      env: { ...process.env, PORT: String(port), NODE_ENV: 'development' },
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true,
    });

    try {
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Server failed to start')), 12_000);
        const poll = async () => {
          try {
            const res = await fetch(`${baseUrl}/api/health`);
            if (res.ok) {
              clearTimeout(timeout);
              resolve();
              return;
            }
          } catch {
            // retry
          }
          setTimeout(poll, 150);
        };
        poll();
      });

      const createdRes = await fetch(`${baseUrl}/api/rooms/create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hostName: 'HostHTTP', hostAvatar: 'lantern', minPlayers: 6, maxPlayers: 10 }),
      });
      assert.equal(createdRes.status, 201);
      const created = (await createdRes.json()) as {
        sessionToken: string;
        roomCode: string;
        state: ClientGameState;
      };

      // Client cannot spoof bot status via join payload
      const joinRes = await fetch(`${baseUrl}/api/rooms/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomCode: created.roomCode,
          name: 'HumanGuest',
          avatar: 'mask',
          isBot: true,
          botDifficulty: 'HARD',
          botPersonality: 'ANALYTICAL',
        }),
      });
      assert.equal(joinRes.status, 201);
      const guest = (await joinRes.json()) as { sessionToken: string; state: ClientGameState };
      assert.equal(Boolean(guest.state.self?.isBot), false);
      assert.equal(guest.state.hostBotConfig, undefined);

      // Invalid difficulty / personality / language rejected with 400
      const badAdd = await fetch(`${baseUrl}/api/rooms/bots/add`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${created.sessionToken}` },
        body: JSON.stringify({ difficulty: 'GODMODE', personality: 'ANALYTICAL', count: 1 }),
      });
      assert.equal(badAdd.status, 400);

      const badLang = await fetch(`${baseUrl}/api/rooms/bots/language`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${created.sessionToken}` },
        body: JSON.stringify({ language: 'FRENCH' }),
      });
      assert.equal(badLang.status, 400);

      // Host adds bot with explicit config & updates language
      const addOk = await fetch(`${baseUrl}/api/rooms/bots/add`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${created.sessionToken}` },
        body: JSON.stringify({ difficulty: 'HARD', personality: 'ANALYTICAL', count: 1 }),
      });
      assert.equal(addOk.status, 201);
      const addBody = (await addOk.json()) as { addedBotIds: string[]; state: ClientGameState };
      const botId = addBody.addedBotIds[0];
      assert.equal(addBody.state.hostBotConfig?.bots[botId]?.difficulty, 'HARD');
      assert.equal(addBody.state.hostBotConfig?.bots[botId]?.personality, 'ANALYTICAL');

      const langOk = await fetch(`${baseUrl}/api/rooms/bots/language`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${created.sessionToken}` },
        body: JSON.stringify({ language: 'FILIPINO' }),
      });
      assert.equal(langOk.status, 200);
      const langBody = (await langOk.json()) as { state: ClientGameState };
      assert.equal(langBody.state.hostBotConfig?.language, 'FILIPINO');

      // Non-host blocked from updating bot config or language (403)
      const guestUpd = await fetch(`${baseUrl}/api/rooms/bots/update`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${guest.sessionToken}` },
        body: JSON.stringify({ playerId: botId, difficulty: 'EASY' }),
      });
      assert.equal(guestUpd.status, 403);

      const guestLang = await fetch(`${baseUrl}/api/rooms/bots/language`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${guest.sessionToken}` },
        body: JSON.stringify({ language: 'ENGLISH' }),
      });
      assert.equal(guestLang.status, 403);

      // Guest GET /api/game/state never leaks hostBotConfig, difficulty, personality, or language
      const guestStateRes = await fetch(`${baseUrl}/api/game/state`, {
        headers: { Authorization: `Bearer ${guest.sessionToken}` },
      });
      assert.equal(guestStateRes.status, 200);
      const guestStateBody = (await guestStateRes.json()) as { state: ClientGameState };
      assert.equal(guestStateBody.state.hostBotConfig, undefined);
      assert.equal(guestStateBody.state.players.find((p) => p.id === botId)?.isBot, true);
      const guestKeys = collectAllKeys(guestStateBody.state);
      assert.equal(guestKeys.has('botProfile'), false);
      assert.equal(guestKeys.has('difficulty'), false);
      assert.equal(guestKeys.has('personality'), false);
      assert.equal(guestKeys.has('hostBotConfig'), false);
    } finally {
      if (proc.pid) {
        try {
          process.kill(-proc.pid, 'SIGTERM');
        } catch {
          // already exited
        }
      }
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          if (proc.pid) {
            try {
              process.kill(-proc.pid, 'SIGKILL');
            } catch {
              // already exited
            }
          }
          resolve();
        }, 2500);
        proc.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  });
}
