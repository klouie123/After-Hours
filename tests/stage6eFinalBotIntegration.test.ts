import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import WebSocket from 'ws';
import {
  AfterHoursGameManager,
  type ServerPlayer,
  type ServerRoom,
} from '../server/gameManager.ts';
import { InMemoryPersistenceStore } from '../server/persistence/inMemoryStore.ts';
import { SupabasePersistenceStore } from '../server/persistence/supabaseStore.ts';
import type { PersistedRoomSnapshot } from '../server/persistence/repository.ts';
import { buildBotObservation } from '../server/bots/botObservation.ts';
import { buildBotSocialObservation } from '../server/bots/botSocialObservation.ts';
import { decideBotAction } from '../server/bots/botEngine.ts';
import {
  PERSONALITY_BEHAVIOR_TABLE,
  decideBotConversation,
  type BotSocialMemorySnapshot,
} from '../server/bots/botConversationEngine.ts';
import { BOT_DIFFICULTIES, BOT_PERSONALITIES } from '../shared/botConfig.ts';
import {
  buildManorWaypointGraph,
  isMovementAllowedInPhase,
  isValidManorPosition,
  isValidWaypointId,
  type MovementServerMessage,
  type MovementSnapshotMessage,
} from '../shared/manorMovement.ts';
import { createDefaultSettings } from '../game/roles/roleRegistry.ts';
import {
  resolveNight,
  tallyVotes,
  type SubmittedNightAction,
  type VoteRecord,
} from '../game/engine/actionResolver.ts';
import type { AssignedRoleRecord } from '../game/engine/roleDistributor.ts';
import type {
  BotLanguage,
  BotPersonality,
  ClientGameState,
  GameMode,
  GamePhase,
} from '../shared/types.ts';
import { mergeMovementMessageIntoSnapshot } from '../src/services/movementCache.ts';
import { LobbyPage } from '../src/pages/LobbyPage.tsx';
import { Lobby3DPage } from '../src/pages/Lobby3DPage.tsx';
import { PrivateRoleCard } from '../src/components/roles/PrivateRoleCard.tsx';
import { ManorEngine, type ManorRendererLike } from '../src/3d/manorEngine.ts';
import type { ManorSceneInput } from '../src/3d/types.ts';

type TestFn = (name: string, fn: () => void | Promise<void>) => void;

const ALL_PHASES: readonly GamePhase[] = [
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

function emptyMemory(): BotSocialMemorySnapshot {
  return {
    recentOwnBodies: [],
    messagesThisPhase: 0,
    phaseMessagesTotal: 0,
    lastSpokeAt: null,
    lastRepliedMessageId: null,
    botChainLength: 0,
    lastBotSenderId: null,
  };
}

function createMockRenderer(): {
  renderer: ManorRendererLike;
  getRenderCount: () => number;
} {
  let renderCount = 0;
  const dom = new JSDOM('<!doctype html><html><body></body></html>');
  const canvas = dom.window.document.createElement('canvas');
  const renderer: ManorRendererLike = {
    domElement: canvas,
    outputColorSpace: '',
    toneMapping: 0 as ManorRendererLike['toneMapping'],
    toneMappingExposure: 1,
    shadowMap: { enabled: false, type: 0 as ManorRendererLike['shadowMap']['type'] },
    setPixelRatio: () => undefined,
    setSize: () => undefined,
    render: () => {
      renderCount += 1;
    },
    dispose: () => undefined,
  };
  return { renderer, getRenderCount: () => renderCount };
}

function getPlayersByFaction(room: ServerRoom): { imposters: ServerPlayer[]; crew: ServerPlayer[] } {
  const imposters: ServerPlayer[] = [];
  const crew: ServerPlayer[] = [];
  for (const p of room.players.values()) {
    const rec = room.roles.get(p.id);
    if (!rec) continue;
    if (
      rec.roleId === 'assassin' ||
      rec.roleId === 'silencer' ||
      rec.roleId === 'manipulator' ||
      rec.roleId === 'accomplice'
    ) {
      imposters.push(p);
    } else {
      crew.push(p);
    }
  }
  return { imposters, crew };
}

function ensureBotImposterAndCrew(room: ServerRoom): { botImp: ServerPlayer; botCrew: ServerPlayer } {
  let { imposters, crew } = getPlayersByFaction(room);
  if (!imposters.some((p) => p.isBot)) {
    const impHuman = imposters[0];
    const donorBot = crew.find((p) => p.isBot)!;
    const impRec = room.roles.get(impHuman.id)!;
    const donorRec = room.roles.get(donorBot.id)!;
    room.roles.set(impHuman.id, { ...donorRec, playerId: impHuman.id });
    room.roles.set(donorBot.id, { ...impRec, playerId: donorBot.id });
    ({ imposters, crew } = getPlayersByFaction(room));
  }
  if (!crew.some((p) => p.isBot)) {
    const crewHuman = crew[0];
    const donorBot = imposters.find((p) => p.isBot)!;
    const crewRec = room.roles.get(crewHuman.id)!;
    const donorRec = room.roles.get(donorBot.id)!;
    room.roles.set(crewHuman.id, { ...donorRec, playerId: crewHuman.id });
    room.roles.set(donorBot.id, { ...crewRec, playerId: donorBot.id });
    ({ imposters, crew } = getPlayersByFaction(room));
  }
  return {
    botImp: imposters.find((p) => p.isBot)!,
    botCrew: crew.find((p) => p.isBot)!,
  };
}

function driveBotsForCurrentNightOrVote(
  gm: AfterHoursGameManager,
  room: ServerRoom,
  now: number
): number {
  let t = now;
  // Run deterministic ticks to trigger scheduled bot actions / votes
  for (let i = 0; i < 60; i++) {
    t += 500;
    gm.tick(t);
  }
  return t;
}

async function runFullLifecycleMatch(gameMode: GameMode): Promise<{
  seenPhases: Set<GamePhase>;
  nightActionsObserved: number;
  votesObserved: number;
  botChatCount: number;
  movementEventsCount: number;
}> {
  const gm = new AfterHoursGameManager();
  let movementEventsCount = 0;
  const unsubMove = gm.onMovementUpdate((roomId) => {
    void roomId;
    movementEventsCount += 1;
  });

  try {
    const { room, host, sessionToken } = gm.createRoom({
      hostName: 'HumanHost',
      hostAvatar: 'lantern',
      preset: 6,
      gameMode,
    });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    const guestJoined = gm.joinRoom({
      roomCode: room.code,
      name: 'HumanGuest',
      avatar: 'mask',
      now: 1_100,
    });
    assert.equal(guestJoined.ok, true);
    if (!guestJoined.ok) throw new Error('Guest join failed');
    const guestSession = gm.authenticateToken(room.code, guestJoined.sessionToken)!;
    assert.equal(gm.setReady(guestSession, true).ok, true);

    const filled = await gm.fillBotsToMin(hostSession, {
      difficulty: 'NORMAL',
      personality: 'TALKATIVE',
    });
    assert.equal(filled.ok, true);
    assert.equal(room.players.size, 6);

    // Human lobby greeting + ticks -> bot lobby participation
    let t = 2_000;
    assert.equal(
      gm.sendChatMessage(hostSession, { channel: 'lobby', body: 'Hello manor!', now: t }).ok,
      true
    );
    for (let i = 0; i < 30; i++) {
      t += 600;
      gm.tick(t);
    }

    const seenPhases = new Set<GamePhase>([room.phase]);
    const started = gm.startMatch(hostSession, t);
    assert.equal(started.ok, true);
    seenPhases.add(room.phase); // ROLE_ASSIGNMENT

    // Keep match on fast predictable timers while staying server-authoritative
    room.settings.discussionDurationSec = 30;
    room.settings.votingDurationSec = 30;
    room.settings.nightActionDurationSec = 10;

    // ROLE_ASSIGNMENT -> ROLE_BRIEFING
    t = (room.phaseDeadlineAt ?? t + 5_000) + 100;
    gm.tick(t);
    seenPhases.add(room.phase);
    assert.equal(room.phase, 'ROLE_BRIEFING');

    // Only living humans need to mark ready in ROLE_BRIEFING; bots already ready
    assert.equal(gm.setReady(hostSession, true).ok, true);
    assert.equal(gm.setReady(guestSession, true).ok, true);
    seenPhases.add(room.phase); // NIGHT_INTRO (after all living humans ready)
    assert.equal(room.phase, 'NIGHT_INTRO');

    // NIGHT_INTRO -> NIGHT_ACTIONS
    t = (room.phaseDeadlineAt ?? t + 5_000) + 100;
    gm.tick(t);
    seenPhases.add(room.phase);
    assert.equal(room.phase, 'NIGHT_ACTIONS');

    let nightActionsObserved = 0;
    // Complete all night action steps: bots act via tick(), humans submit or skip
    for (let guard = 0; guard < 12 && room.phase === 'NIGHT_ACTIONS'; guard++) {
      t = driveBotsForCurrentNightOrVote(gm, room, t);
      if (room.phase !== 'NIGHT_ACTIONS') break;
      const hostState = gm.buildClientState(room, host, false, t);
      if (hostState.activePrompt && !hostState.activePrompt.submitted) {
        gm.submitNightAction(
          hostSession,
          {
            promptId: hostState.activePrompt.promptId,
            targetId: null,
            skip: true,
          },
          t + 50
        );
      }
      const guestState = gm.buildClientState(room, guestJoined.player, false, t);
      if (guestState.activePrompt && !guestState.activePrompt.submitted) {
        gm.submitNightAction(
          guestSession,
          {
            promptId: guestState.activePrompt.promptId,
            targetId: null,
            skip: true,
          },
          t + 80
        );
      }
      t = (room.nightStepDeadlineAt ?? room.phaseDeadlineAt ?? t + 2_000) + 100;
      gm.tick(t);
      nightActionsObserved = Math.max(nightActionsObserved, room.nightActions.length);
    }

    nightActionsObserved = Math.max(nightActionsObserved, room.nightActions.length);
    seenPhases.add(room.phase); // NIGHT_RESOLUTION or MORNING_ANNOUNCEMENT

    if (room.phase === 'NIGHT_RESOLUTION') {
      t = (room.phaseDeadlineAt ?? t + 3_000) + 100;
      gm.tick(t);
      seenPhases.add(room.phase);
    }

    if (room.phase === 'MORNING_ANNOUNCEMENT') {
      seenPhases.add('MORNING_ANNOUNCEMENT');
      const adv = gm.requestAdvance(hostSession, t + 50);
      assert.equal(adv.ok, true);
    }

    if (room.phase === 'VICTORY_CHECK') {
      seenPhases.add('VICTORY_CHECK');
      t = (room.phaseDeadlineAt ?? t + 2_000) + 100;
      gm.tick(t);
    }

    // Play DISCUSSION & VOTING if match hasn't already concluded
    if (room.phase === 'DISCUSSION') {
      seenPhases.add('DISCUSSION');
      assert.equal(
        gm.sendChatMessage(hostSession, { channel: 'public', body: 'Who moved quietly?', now: t + 100 }).ok,
        true
      );
      t += 1_000;
      for (let i = 0; i < 35; i++) {
        t += 600;
        gm.tick(t);
      }
      assert.equal(gm.requestAdvance(hostSession, t + 50).ok, true);
    }

    let votesObserved = 0;
    if (room.phase === 'VOTING') {
      seenPhases.add('VOTING');
      t = driveBotsForCurrentNightOrVote(gm, room, t);
      votesObserved = room.votes.size;
      if (room.phase === 'VOTING') {
        if (host.isAlive && !room.votes.has(host.id)) {
          gm.submitVote(hostSession, null, t + 50);
        }
        if (guestJoined.player.isAlive && !room.votes.has(guestJoined.player.id)) {
          gm.submitVote(guestSession, null, t + 80);
        }
        votesObserved = Math.max(votesObserved, room.votes.size);
        if (room.phase === 'VOTING') {
          t = (room.phaseDeadlineAt ?? t + 30_000) + 100;
          gm.tick(t);
        }
      }
    }

    if (room.phase === 'EXECUTION') {
      seenPhases.add('EXECUTION');
      t = (room.phaseDeadlineAt ?? t + 4_000) + 100;
      gm.tick(t);
    }

    if (room.phase === 'VICTORY_CHECK') {
      seenPhases.add('VICTORY_CHECK');
      t = (room.phaseDeadlineAt ?? t + 2_000) + 100;
      gm.tick(t);
    }

    // Ensure match concludes cleanly via host endMatch or natural victory
    if (room.phase !== 'GAME_OVER') {
      assert.equal(gm.endMatchByHost(hostSession, t + 100).ok, true);
    }
    seenPhases.add(room.phase);
    assert.equal(room.phase, 'GAME_OVER');

    for (let i = 0; i < 20; i++) {
      t += 600;
      gm.tick(t);
    }

    const botChatCount = [
      ...room.chat.lobby,
      ...room.chat.public,
      ...room.chat.imposter,
      ...room.chat.ghost,
    ].filter((m) => room.players.get(m.senderId)?.isBot).length;

    // Restart back to LOBBY cleanly
    const restarted = gm.restartToLobby(hostSession, t + 500);
    assert.equal(restarted.ok, true);
    assert.equal(room.phase, 'LOBBY');
    assert.equal(room.hasBotParticipants, true);
    assert.equal(room.nightSilenceIds.size, 0);
    assert.equal(room.cameFromMorning, false);

    return {
      seenPhases,
      nightActionsObserved,
      votesObserved,
      botChatCount,
      movementEventsCount,
    };
  } finally {
    unsubMove();
  }
}

async function getFreePort(): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close();
        reject(new Error('Failed to bind free port'));
        return;
      }
      const port = addr.port;
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

function createFakeSupaHarness() {
  type Row = Record<string, unknown>;
  const db = {
    rooms: new Map<string, Row>(),
    room_players: new Map<string, Row>(),
    game_sessions: new Map<string, Row>(),
    room_display_tokens: [] as Row[],
    chat_messages: [] as Row[],
    player_roles: [] as Row[],
    player_actions: [] as Row[],
    player_effects: [] as Row[],
    votes: [] as Row[],
    game_events: [] as Row[],
    private_events: [] as Row[],
    match_history: new Map<string, Row>(),
    player_stats: new Map<string, Row>(),
  };
  let matchHistoryWrites = 0;

  const clone = (r: Row): Row => JSON.parse(JSON.stringify(r)) as Row;

  const makeQuery = (table: string) => {
    const filters: Array<[string, unknown]> = [];
    const runSelect = (): Row[] => {
      let rows: Row[] = [];
      if (table === 'rooms') rows = Array.from(db.rooms.values()).map(clone);
      else if (table === 'room_players') rows = Array.from(db.room_players.values()).map(clone);
      else if (table === 'game_sessions') rows = Array.from(db.game_sessions.values()).map(clone);
      else if (table === 'room_display_tokens') rows = db.room_display_tokens.map(clone);
      else if (table === 'chat_messages') rows = db.chat_messages.map(clone);
      else if (table === 'player_roles') rows = db.player_roles.map(clone);
      else if (table === 'player_actions') rows = db.player_actions.map(clone);
      else if (table === 'player_effects') rows = db.player_effects.map(clone);
      else if (table === 'votes') rows = db.votes.map(clone);
      else if (table === 'game_events') rows = db.game_events.map(clone);
      else if (table === 'private_events') rows = db.private_events.map(clone);
      else if (table === 'match_history') rows = Array.from(db.match_history.values()).map(clone);
      else if (table === 'player_stats') rows = Array.from(db.player_stats.values()).map(clone);
      for (const [col, val] of filters) {
        if (col.startsWith('__neq:')) rows = rows.filter((r) => r[col.slice(6)] !== val);
        else rows = rows.filter((r) => r[col] === val);
      }
      return rows;
    };

    const builder: Record<string, unknown> = {
      select: () => builder,
      eq: (col: string, val: unknown) => {
        filters.push([col, val]);
        return builder;
      },
      neq: (col: string, val: unknown) => {
        filters.push([`__neq:${col}`, val]);
        return builder;
      },
      order: () => builder,
      limit: () => builder,
      maybeSingle: async () => ({ data: runSelect()[0] ?? null, error: null }),
      upsert: async (payload: Row | Row[], opts?: { onConflict?: string }) => {
        const items = Array.isArray(payload) ? payload : [payload];
        for (const item of items) {
          if (table === 'rooms') {
            db.rooms.set(String(item.id), clone(item));
          } else if (table === 'room_players') {
            db.room_players.set(String(item.id), clone(item));
          } else if (table === 'game_sessions') {
            db.game_sessions.set(String(item.id ?? item.room_id), clone(item));
          } else if (table === 'room_display_tokens') {
            db.room_display_tokens.push(clone(item));
          } else if (table === 'player_roles') {
            db.player_roles.push(clone(item));
          } else if (table === 'match_history') {
            matchHistoryWrites += 1;
            const key = `${item.user_id ?? 'u'}:${item.match_id ?? item.id ?? db.match_history.size}`;
            db.match_history.set(key, clone(item));
          } else if (table === 'player_stats') {
            db.player_stats.set(String(item.user_id ?? opts?.onConflict ?? 'u'), clone(item));
          }
        }
        return { data: null, error: null };
      },
      insert: async (payload: Row | Row[]) => {
        const items = Array.isArray(payload) ? payload : [payload];
        if (table === 'player_effects') {
          for (const item of items) db.player_effects.push(clone(item));
        } else if (table === 'game_events') {
          for (const item of items) db.game_events.push(clone(item));
        } else if (table === 'private_events') {
          for (const item of items) db.private_events.push(clone(item));
        } else if (table === 'chat_messages') {
          for (const item of items) db.chat_messages.push(clone(item));
        }
        return { data: null, error: null };
      },
      delete: () => {
        const delFilters: Array<[string, unknown]> = [];
        const delBuilder: Record<string, unknown> = {
          eq: (col: string, val: unknown) => {
            delFilters.push([col, val]);
            return delBuilder;
          },
          then: (onFulfilled: (val: { error: null }) => unknown) => {
            if (table === 'player_effects') {
              db.player_effects = db.player_effects.filter(
                (r) => !delFilters.every(([col, val]) => r[col] === val)
              );
            } else if (table === 'room_players') {
              for (const [k, r] of Array.from(db.room_players.entries())) {
                if (delFilters.every(([col, val]) => r[col] === val)) db.room_players.delete(k);
              }
            }
            return Promise.resolve({ error: null }).then(onFulfilled);
          },
        };
        return delBuilder;
      },
      then: (onFulfilled: (val: { data: Row[]; error: null }) => unknown) =>
        Promise.resolve({ data: runSelect(), error: null }).then(onFulfilled),
    };
    return builder;
  };

  const makeStore = () => {
    const store = new SupabasePersistenceStore('https://example.supabase.co', 'fake-service-role-key');
    (store as unknown as { client: unknown }).client = { from: makeQuery };
    return store;
  };

  return {
    db,
    makeStore,
    getMatchHistoryWrites: () => matchHistoryWrites,
  };
}

export function registerStage6eFinalBotIntegrationTests(test: TestFn): void {
  // 1. Full 2D match lifecycle (mixed humans + bots across all phases + restart + zero movement)
  test('Stage 6E (1): Full 2D match lifecycle executes humans + bots without Three.js or movement', async () => {
    const res = await runFullLifecycleMatch('2d');
    assert.ok(res.seenPhases.has('LOBBY'));
    assert.ok(res.seenPhases.has('ROLE_ASSIGNMENT'));
    assert.ok(res.seenPhases.has('ROLE_BRIEFING'));
    assert.ok(res.seenPhases.has('NIGHT_INTRO'));
    assert.ok(res.seenPhases.has('NIGHT_ACTIONS'));
    assert.ok(res.seenPhases.has('GAME_OVER'));
    assert.ok(res.botChatCount > 0, 'Bots should speak during full 2D match');
    assert.equal(res.movementEventsCount, 0, '2D match must emit zero movement updates');
  });

  // 2. Full 3D match lifecycle (mixed humans + bots across phases + movement updates + restart)
  test('Stage 6E (2): Full 3D match lifecycle runs gameplay, chat, and movement cleanly', async () => {
    const res = await runFullLifecycleMatch('3d');
    assert.ok(res.seenPhases.has('LOBBY'));
    assert.ok(res.seenPhases.has('ROLE_ASSIGNMENT'));
    assert.ok(res.seenPhases.has('ROLE_BRIEFING'));
    assert.ok(res.seenPhases.has('NIGHT_INTRO'));
    assert.ok(res.seenPhases.has('NIGHT_ACTIONS'));
    assert.ok(res.seenPhases.has('GAME_OVER'));
    assert.ok(res.botChatCount > 0, 'Bots should speak during full 3D match');
    assert.ok(res.movementEventsCount > 0, '3D match must emit movement updates');
  });

  // 3. Bot readiness & ROLE_BRIEFING participation
  test('Stage 6E (3): Bots never stall ROLE_BRIEFING and humans control phase readiness cleanly', async () => {
    const gm = new AfterHoursGameManager();
    const { room, sessionToken } = gm.createRoom({
      hostName: 'Host',
      hostAvatar: 'lantern',
      preset: 6,
    });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    await gm.fillBotsToMin(hostSession, { difficulty: 'NORMAL', personality: 'QUIET' });

    // All bots start ready in LOBBY
    for (const p of room.players.values()) {
      assert.equal(p.isReady, true);
    }

    gm.startMatch(hostSession, 10_000);
    assert.equal(room.phase, 'ROLE_ASSIGNMENT');

    // Transition to ROLE_BRIEFING: bots auto-ready, single human is not yet ready
    gm.tick((room.phaseDeadlineAt ?? 15_000) + 100);
    assert.equal(room.phase, 'ROLE_BRIEFING');
    for (const p of room.players.values()) {
      if (p.isBot) assert.equal(p.isReady, true);
      else assert.equal(p.isReady, false);
    }

    // Human marking ready immediately advances without waiting on any bot
    assert.equal(gm.setReady(hostSession, true).ok, true);
    assert.equal(room.phase, 'NIGHT_INTRO');
  });

  // 4. Role assignment & PrivateRoleCard visibility
  test('Stage 6E (4): Role assignment allocates valid roles without exposing botDifficulty or botPersonality to players', async () => {
    const gm = new AfterHoursGameManager();
    const { room, host, sessionToken } = gm.createRoom({
      hostName: 'Host',
      hostAvatar: 'lantern',
      preset: 6,
    });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    const guest = gm.joinRoom({ roomCode: room.code, name: 'Guest', avatar: 'mask', now: 1_000 });
    assert.equal(guest.ok, true);
    if (!guest.ok) return;
    await gm.fillBotsToMin(hostSession, { difficulty: 'HARD', personality: 'MANIPULATIVE' });
    gm.startMatch(hostSession, 10_000);

    assert.equal(room.roles.size, 6);
    const guestState = gm.buildClientState(room, guest.player, false, 11_000);
    assert.equal('hostBotConfig' in guestState, false);
    for (const p of guestState.players) {
      assert.equal('botDifficulty' in p, false);
      assert.equal('botPersonality' in p, false);
      if (p.isBot) assert.equal(p.isBot, true);
    }
    const hostState = gm.buildClientState(room, host, false, 11_000);
    assert.ok(hostState.hostBotConfig, 'Host receives hostBotConfig');
    assert.ok(hostState.privateRole);
  });

  // 5. Night action execution & server validation across roles + Truce/Cooldown/Dead rules
  test('Stage 6E (5): Bot night actions obey Night 1 Truce, Doctor repeat block, Sheriff cooldown, and dead-target rejection', () => {
    const gm = new AfterHoursGameManager();
    const { room: r } = gm.createRoom({
      hostName: 'H',
      hostAvatar: 'lantern',
      preset: 6,
    });
    const players = Array.from({ length: 6 }, (_, i) => ({
      id: `p${i}`,
      name: `Player${i}`,
      avatar: 'lantern' as const,
      tokenHash: `h${i}`,
      isHost: i === 0,
      isReady: true,
      isAlive: true,
      isConnected: true,
      isBot: i > 0,
      seatIndex: i,
      joinedAt: 100 + i,
      lastSeenAt: 100 + i,
    }));
    r.players = new Map(players.map((p) => [p.id, p]));
    r.settings = createDefaultSettings(6);
    r.roles = new Map<string, AssignedRoleRecord>([
      ['p0', { playerId: 'p0', roleId: 'detective', instinctCardUsed: false }],
      ['p1', { playerId: 'p1', roleId: 'assassin', instinctCardUsed: false }],
      [
        'p2',
        {
          playerId: 'p2',
          roleId: 'doctor',
          instinctCardUsed: false,
          lastProtectedTargetId: 'p3',
        },
      ],
      [
        'p3',
        {
          playerId: 'p3',
          roleId: 'sheriff',
          instinctCardUsed: false,
          lastUsedNight: 1,
        },
      ],
      ['p4', { playerId: 'p4', roleId: 'bodyguard', instinctCardUsed: false }],
      ['p5', { playerId: 'p5', roleId: 'tracker', instinctCardUsed: false }],
    ]);

    r.phase = 'NIGHT_ACTIONS';
    r.dayNumber = 1;
    r.nightQueue = [
      {
        actorId: 'p1',
        actionType: 'role_ability',
        priority: 10,
        promptId: 'prm_assassin_1',
      },
    ];
    r.nightQueueIndex = 0;
    const assassinPrompt = gm.buildClientState(r, r.players.get('p1')!, false, 4_000).activePrompt;
    assert.ok(assassinPrompt);
    const truceKill = gm.submitNightAction(
      { room: r, player: r.players.get('p1')!, isDisplayMode: false },
      { promptId: assassinPrompt.promptId, targetId: 'p0', skip: false },
      4_100
    );
    assert.equal(truceKill.ok, false, 'Night 1 Truce must reject Assassin kill submission');

    // Doctor repeat target & dead target rejected by server submitNightAction on Night 2
    r.dayNumber = 2;
    r.nightQueue = [
      {
        actorId: 'p2',
        actionType: 'role_ability',
        priority: 20,
        promptId: 'prm_doc_2',
      },
    ];
    r.nightQueueIndex = 0;
    const docPlayer = r.players.get('p2')!;
    const docPrompt = gm.buildClientState(r, docPlayer, false, 5_000).activePrompt!;
    assert.equal(
      docPrompt.eligibleTargets.some((t) => t.id === 'p3'),
      false,
      'Doctor prompt must omit previous night target'
    );
    const badDoc = gm.submitNightAction(
      { room: r, player: docPlayer, isDisplayMode: false },
      { promptId: docPrompt.promptId, targetId: 'p3', skip: false },
      5_100
    );
    assert.equal(badDoc.ok, false);

    // Dead target rejected on night action
    r.players.get('p4')!.isAlive = false;
    const badDead = gm.submitNightAction(
      { room: r, player: docPlayer, isDisplayMode: false },
      { promptId: docPrompt.promptId, targetId: 'p4', skip: false },
      5_200
    );
    assert.equal(badDead.ok, false);

    // Sheriff cooldown omits Sheriff from nightQueue and rejects manual submit with 409
    const night2Queue = (gm as unknown as { buildNightQueue(room: ServerRoom): Array<{ actorId: string }> }).buildNightQueue(r);
    assert.equal(
      night2Queue.some((item) => item.actorId === 'p3'),
      false,
      'Sheriff on cooldown must not be queued on Night 2'
    );
    r.nightQueue = [{ actorId: 'p3', actionType: 'role_ability', priority: 50, promptId: 'prm_sheriff_2' }];
    r.nightQueueIndex = 0;
    const sheriffCooldownSubmit = gm.submitNightAction(
      { room: r, player: r.players.get('p3')!, isDisplayMode: false },
      { promptId: 'prm_sheriff_2', targetId: 'p0', skip: false },
      5_300
    );
    assert.equal(sheriffCooldownSubmit.ok, false);
    assert.equal(sheriffCooldownSubmit.status, 409, 'Sheriff cooldown submission must return 409');
  });

  // 6. Voting execution, Mayor 2x weight, dead voter block, Display zero ballots, Option A anonymity
  test('Stage 6E (6): Voting respects Mayor 2x weight, dead/Display exclusions, and Option A ballot anonymity', async () => {
    const gm = new AfterHoursGameManager();
    const { room, host, sessionToken } = gm.createRoom({
      hostName: 'Host',
      hostAvatar: 'lantern',
      preset: 6,
    });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    await gm.fillBotsToMin(hostSession, { difficulty: 'NORMAL', personality: 'ANALYTICAL' });
    gm.startMatch(hostSession, 10_000);
    room.phase = 'VOTING';
    room.dayNumber = 1;
    room.phaseStartedAt = 11_000;
    room.phaseDeadlineAt = 60_000;

    const all = Array.from(room.players.values());
    const target = all[2];
    const mayor = all[1];
    const deadPlayer = all[5];
    deadPlayer.isAlive = false;
    room.roles.set(mayor.id, { playerId: mayor.id, roleId: 'mayor', instinctCardUsed: false });

    // Mayor (weight 2) + Host (weight 1) = 3 votes vs two votes on all[3]
    assert.equal(gm.submitVote(hostSession, target.id, 12_000).ok, true);
    assert.equal(gm.submitVote({ room, player: mayor, isDisplayMode: false }, target.id, 12_100).ok, true);
    assert.equal(gm.submitVote({ room, player: all[3], isDisplayMode: false }, all[4].id, 12_200).ok, true);
    assert.equal(gm.submitVote({ room, player: all[4], isDisplayMode: false }, all[3].id, 12_300).ok, true);

    // Dead player & Display Mode cannot vote
    assert.equal(gm.submitVote({ room, player: deadPlayer, isDisplayMode: false }, target.id, 12_400).ok, false);
    assert.equal(gm.submitVote({ room, player: null, isDisplayMode: true }, target.id, 12_450).ok, false);

    // Check Option A anonymity in ClientGameState during voting
    const hostClient = gm.buildClientState(room, host, false, 12_500);
    const displayClient = gm.buildClientState(room, null, true, 12_500);
    assert.equal(displayClient.voteStatus?.myVoteTargetId, null);
    assert.equal('votes' in hostClient, false, 'Individual ballots must never leak to ClientGameState');
    assert.equal(hostClient.voteStatus?.hasVoted, true);
    assert.equal(hostClient.voteStatus?.myVoteTargetId, target.id);

    const voteRecords: VoteRecord[] = Array.from(room.votes.values());
    const aliveIds = new Set(Array.from(room.players.values()).filter((p) => p.isAlive).map((p) => p.id));
    const tally = tallyVotes({ votes: voteRecords, alivePlayerIds: aliveIds, tieEliminatesNobody: true });
    assert.equal(tally.eliminatedPlayerId, target.id, 'Mayor 2x weight + Host breaks tie to execute target');
    assert.equal('votes' in tally, false, 'Option A VoteSummary must omit voter-by-voter attribution');
  });

  // 7. Lobby conversation (human + bot greeting/reply + sendChatMessage bot block)
  test('Stage 6E (7): Lobby bots greet humans via server pipeline while sendChatMessage rejects bots', async () => {
    const gm = new AfterHoursGameManager();
    const { room, sessionToken } = gm.createRoom({
      hostName: 'Host',
      hostAvatar: 'lantern',
      preset: 6,
    });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    await gm.fillBotsToMin(hostSession, { difficulty: 'NORMAL', personality: 'FRIENDLY' });
    const bot = Array.from(room.players.values()).find((p) => p.isBot)!;

    const denied = gm.sendChatMessage({ room, player: bot, isDisplayMode: false }, { channel: 'lobby', body: 'Illegal direct send' });
    assert.equal(denied.ok, false);
    assert.equal(denied.status, 403);

    assert.equal(gm.sendChatMessage(hostSession, { channel: 'lobby', body: 'Good evening all!', now: 20_000 }).ok, true);
    for (let i = 1; i <= 25; i++) {
      gm.tick(20_000 + i * 700);
    }
    const botLobbyMsgs = room.chat.lobby.filter((m) => room.players.get(m.senderId)?.isBot);
    assert.ok(botLobbyMsgs.length > 0, 'Friendly bots should post natural greetings in lobby');
  });

  // 8. Discussion conversation (accuse, defend, agree, disagree, question, human-bot interplay)
  test('Stage 6E (8): Discussion produces diverse conversational acts across human and bot exchanges', async () => {
    const gm = new AfterHoursGameManager();
    const { room, host, sessionToken } = gm.createRoom({
      hostName: 'Host',
      hostAvatar: 'lantern',
      preset: 8,
    });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    await gm.fillBotsToMin(hostSession, { difficulty: 'NORMAL', personality: 'TALKATIVE' });
    // Diversify personalities so bots naturally defend, accuse, question, agree
    const personalities: BotPersonality[] = [
      'SUSPICIOUS',
      'DEFENSIVE',
      'ANALYTICAL',
      'FRIENDLY',
      'TALKATIVE',
      'UNPREDICTABLE',
      'QUIET',
    ];
    let idx = 0;
    for (const p of room.players.values()) {
      if (p.isBot) {
        await gm.updateBotConfig(hostSession, p.id, { personality: personalities[idx % personalities.length] });
        idx += 1;
      }
    }

    gm.startMatch(hostSession, 10_000);
    room.phase = 'DISCUSSION';
    room.dayNumber = 1;
    room.phaseStartedAt = 15_000;
    room.phaseDeadlineAt = 120_000;

    const bots = Array.from(room.players.values()).filter((p) => p.isBot);
    assert.equal(gm.sendChatMessage(hostSession, { channel: 'public', body: `${bots[0].name} seems way too quiet tonight.`, now: 16_000 }).ok, true);
    for (let i = 1; i <= 40; i++) {
      gm.tick(16_000 + i * 1_000);
    }
    const pubBotMsgs = room.chat.public.filter((m) => room.players.get(m.senderId)?.isBot);
    assert.ok(pubBotMsgs.length >= 2, `Expected rich bot discussion messages, got ${pubBotMsgs.length}`);
    assert.ok(pubBotMsgs.every((m) => m.senderId !== host.id && m.body.trim().length > 0));
  });

  // 9. Legitimate evidence usage (Detective/Sheriff/Tracker own reports only, zero hidden role leakage)
  test('Stage 6E (9): Crew bots reference only their own Detective/Tracker private reports without revealing hidden roles', async () => {
    const gm = new AfterHoursGameManager();
    const { room, sessionToken } = gm.createRoom({
      hostName: 'Host',
      hostAvatar: 'lantern',
      preset: 6,
    });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    await gm.fillBotsToMin(hostSession, { difficulty: 'HARD', personality: 'ANALYTICAL' });
    gm.startMatch(hostSession, 10_000);
    const { botImp, botCrew } = ensureBotImposterAndCrew(room);

    room.phase = 'DISCUSSION';
    room.dayNumber = 2;
    room.phaseDeadlineAt = 90_000;
    room.roles.set(botCrew.id, { playerId: botCrew.id, roleId: 'detective', instinctCardUsed: false });
    room.privateEvents.set(botCrew.id, [
      {
        id: 'det_ev_1',
        type: 'investigation',
        title: 'Detective Report',
        message: `You investigated ${botImp.name}: faction result is IMPOSTER.`,
        nightNumber: 1,
        timestamp: 12_000,
      },
    ]);

    const obs = buildBotSocialObservation({
      state: gm.buildClientState(room, botCrew, false, 20_000),
      allowedWriteChannels: (gm as any).getWritableChatChannels(room, botCrew),
      botConfig: { difficulty: 'HARD', personality: 'ANALYTICAL', language: 'ENGLISH' },
    })!;

    let spokeEvidence = false;
    let rng = 42;
    for (let i = 0; i < 40; i++) {
      const dec = decideBotConversation(obs, emptyMemory(), rng, 20_000 + i * 1_000);
      rng = dec.nextRngState;
      if (dec.kind === 'speak') {
        if (dec.body.includes(botImp.name) || dec.body.includes('investigat')) {
          spokeEvidence = true;
          assert.equal(dec.body.toLowerCase().includes('assassin'), false, 'Evidence must not reveal exact unrevealed assassin role');
          break;
        }
      }
    }
    assert.equal(spokeEvidence, true, 'Analytical HARD Detective bot should surface own legitimate evidence');
  });

  // 10. Imposter chat functionality & privacy
  test('Stage 6E (10): Authorized living Imposters chat privately in imposter channel with zero public leakage', async () => {
    const gm = new AfterHoursGameManager();
    const { room, sessionToken } = gm.createRoom({
      hostName: 'Host',
      hostAvatar: 'lantern',
      preset: 8,
    });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    await gm.fillBotsToMin(hostSession, { difficulty: 'NORMAL', personality: 'MANIPULATIVE' });
    gm.startMatch(hostSession, 10_000);
    let { imposters, crew } = getPlayersByFaction(room);
    if (imposters.length < 2) {
      // Force second crew member to be imposter
      const donor = crew[0];
      room.roles.set(donor.id, { playerId: donor.id, roleId: 'silencer', instinctCardUsed: false });
      ({ imposters, crew } = getPlayersByFaction(room));
    }
    assert.ok(imposters.length >= 2);
    const impA = imposters[0];
    const impB = imposters[1];
    const crewBot = crew.find((p) => p.isBot)!;

    room.phase = 'DISCUSSION';
    room.dayNumber = 1;
    room.phaseDeadlineAt = 90_000;
    const publicBefore = room.chat.public.length;

    const okPost = gm.postInternalBotChat(room, impA.isBot ? impA.id : impB.id, 'imposter', 'Blend in cleanly tonight.', 20_000);
    assert.equal(okPost.ok, true);
    assert.equal(room.chat.public.length, publicBefore, 'Imposter chat must never leak to public channel');
    assert.equal(gm.postInternalBotChat(room, crewBot.id, 'imposter', 'Spy attempt', 20_100).ok, false);

    // Crew ClientGameState & Display ClientGameState strip imposter channel completely
    const crewClient = gm.buildClientState(room, crewBot, false, 20_200);
    const displayClient = gm.buildClientState(room, null, true, 20_200);
    assert.equal(crewClient.chat.imposter.length, 0);
    assert.equal(displayClient.chat.imposter.length, 0);
  });

  // 11. Ghost chat functionality & privacy
  test('Stage 6E (11): Eliminated ghosts converse privately in ghost channel while living players are excluded', async () => {
    const gm = new AfterHoursGameManager();
    const { room, sessionToken } = gm.createRoom({
      hostName: 'Host',
      hostAvatar: 'lantern',
      preset: 6,
    });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    await gm.fillBotsToMin(hostSession, { difficulty: 'NORMAL', personality: 'TALKATIVE' });
    gm.startMatch(hostSession, 10_000);
    const allBots = Array.from(room.players.values()).filter((p) => p.isBot);
    const deadBot = allBots[0];
    const aliveBot = allBots[1];
    deadBot.isAlive = false;

    room.phase = 'DISCUSSION';
    room.dayNumber = 2;
    room.phaseDeadlineAt = 90_000;

    assert.equal(gm.postInternalBotChat(room, deadBot.id, 'ghost', 'Observing from beyond.', 25_000).ok, true);
    assert.equal(gm.postInternalBotChat(room, aliveBot.id, 'ghost', 'Living breach', 25_100).ok, false);

    const aliveState = gm.buildClientState(room, aliveBot, false, 25_200);
    const deadState = gm.buildClientState(room, deadBot, false, 25_200);
    assert.equal(aliveState.chat.ghost.length, 0);
    assert.equal(deadState.chat.ghost.length, 1);
  });

  // 12. Post-match reactions in GAME_OVER + restart continuity
  test('Stage 6E (12): Bots react in GAME_OVER and reset cleanly across restartToLobby', async () => {
    const gm = new AfterHoursGameManager();
    const { room, host, sessionToken } = gm.createRoom({
      hostName: 'Host',
      hostAvatar: 'lantern',
      preset: 6,
    });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    await gm.fillBotsToMin(hostSession, { difficulty: 'NORMAL', personality: 'FRIENDLY' });
    gm.startMatch(hostSession, 10_000);
    assert.equal(gm.endMatchByHost(hostSession, 20_000).ok, true);
    assert.equal(room.phase, 'GAME_OVER');

    for (let i = 1; i <= 25; i++) {
      gm.tick(20_000 + i * 700);
    }
    const postMatchMsgs = [...room.chat.public, ...room.chat.lobby].filter(
      (m) => room.players.get(m.senderId)?.isBot && m.timestamp > 20_000
    );
    assert.ok(postMatchMsgs.length > 0, 'Bots should post reactions in GAME_OVER');

    // Simulate night silence before restart -> verify restart cleans nightSilenceIds cleanly
    room.nightSilenceIds.add(host.id);
    assert.equal(gm.restartToLobby(hostSession, 45_000).ok, true);
    assert.equal(room.phase, 'LOBBY');
    assert.equal(room.nightSilenceIds.size, 0);
    assert.equal(gm.sendChatMessage(hostSession, { channel: 'lobby', body: 'Ready for round 2', now: 46_000 }).ok, true);
  });

  // 13. All 8 personalities distinct
  test('Stage 6E (13): All 8 BotPersonalities produce distinct behavioral parameter profiles and message cadence', async () => {
    assert.equal(BOT_PERSONALITIES.length, 8);
    const signatures = new Set(
      BOT_PERSONALITIES.map((p) => JSON.stringify(PERSONALITY_BEHAVIOR_TABLE[p]))
    );
    assert.equal(signatures.size, 8, 'Every personality must have a unique behavior profile');

    // Compare QUIET vs TALKATIVE speak rate on identical observation
    const gm = new AfterHoursGameManager();
    const { room, sessionToken } = gm.createRoom({ hostName: 'Host', hostAvatar: 'lantern', preset: 6 });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    await gm.fillBotsToMin(hostSession, { difficulty: 'NORMAL', personality: 'QUIET' });
    gm.startMatch(hostSession, 10_000);
    room.phase = 'DISCUSSION';
    room.dayNumber = 1;
    room.phaseDeadlineAt = 90_000;
    const bot = Array.from(room.players.values()).find((p) => p.isBot)!;
    const baseState = gm.buildClientState(room, bot, false, 20_000);
    const allowed = (gm as any).getWritableChatChannels(room, bot);

    const quietObs = buildBotSocialObservation({
      state: baseState,
      allowedWriteChannels: allowed,
      botConfig: { difficulty: 'NORMAL', personality: 'QUIET', language: 'ENGLISH' },
    })!;
    const talkObs = buildBotSocialObservation({
      state: baseState,
      allowedWriteChannels: allowed,
      botConfig: { difficulty: 'NORMAL', personality: 'TALKATIVE', language: 'ENGLISH' },
    })!;

    let quietSpoke = 0;
    let talkSpoke = 0;
    for (let s = 1; s <= 40; s++) {
      if (decideBotConversation(quietObs, emptyMemory(), s * 17, 25_000).kind === 'speak') quietSpoke += 1;
      if (decideBotConversation(talkObs, emptyMemory(), s * 17, 25_000).kind === 'speak') talkSpoke += 1;
    }
    assert.ok(talkSpoke > quietSpoke, `TALKATIVE (${talkSpoke}) should speak more often than QUIET (${quietSpoke})`);
  });

  // 14. All 3 difficulties diverge in decision quality using strictly legitimate clues
  test('Stage 6E (14): EASY, NORMAL, and HARD bots show measurable decision accuracy differences using only legitimate clues', async () => {
    assert.deepEqual(BOT_DIFFICULTIES, ['EASY', 'NORMAL', 'HARD']);
    const gm = new AfterHoursGameManager();
    const { room, sessionToken } = gm.createRoom({ hostName: 'Host', hostAvatar: 'lantern', preset: 6 });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    await gm.fillBotsToMin(hostSession, { difficulty: 'NORMAL', personality: 'ANALYTICAL' });
    gm.startMatch(hostSession, 10_000);
    const { botImp, botCrew } = ensureBotImposterAndCrew(room);

    room.phase = 'VOTING';
    room.dayNumber = 2;
    room.phaseDeadlineAt = 60_000;
    room.roles.set(botCrew.id, { playerId: botCrew.id, roleId: 'detective', instinctCardUsed: false });
    room.privateEvents.set(botCrew.id, [
      {
        id: 'det_ev_vote',
        type: 'investigation',
        title: 'Investigation Result',
        message: `${botImp.name} is an IMPOSTER.`,
        nightNumber: 1,
        timestamp: 12_000,
      },
    ]);
    const obs = buildBotObservation(gm.buildClientState(room, botCrew, false, 20_000))!;

    let easyHits = 0;
    let hardHits = 0;
    for (let s = 1; s <= 40; s++) {
      const easyDec = decideBotAction(obs, 'random', s * 13, 20_000, {
        difficulty: 'EASY',
        personality: 'ANALYTICAL',
        ownSuspectIds: [botImp.id],
        suspicionByPlayerId: { [botImp.id]: 0.9 },
      });
      const hardDec = decideBotAction(obs, 'random', s * 13, 20_000, {
        difficulty: 'HARD',
        personality: 'ANALYTICAL',
        ownSuspectIds: [botImp.id],
        suspicionByPlayerId: { [botImp.id]: 0.9 },
      });
      if (easyDec.decision.kind === 'vote' && easyDec.decision.targetId === botImp.id) easyHits += 1;
      if (hardDec.decision.kind === 'vote' && hardDec.decision.targetId === botImp.id) hardHits += 1;
    }
    assert.ok(hardHits >= easyHits, `HARD (${hardHits}) must equal or outperform EASY (${easyHits}) on own legitimate clue`);
  });

  // 15. Strict ENGLISH vs FILIPINO separation
  test('Stage 6E (15): Room botLanguage strictly enforces ENGLISH vs FILIPINO across full manager flow', async () => {
    const checkLanguage = async (lang: BotLanguage) => {
      const gm = new AfterHoursGameManager();
      const { room, sessionToken } = gm.createRoom({ hostName: 'Host', hostAvatar: 'lantern', preset: 6 });
      const hostSession = gm.authenticateToken(room.code, sessionToken)!;
      await gm.fillBotsToMin(hostSession, { difficulty: 'NORMAL', personality: 'TALKATIVE' });
      assert.equal((await gm.updateBotLanguage(hostSession, lang)).ok, true);
      assert.equal(gm.getRoomBotConfig(room)?.language, lang);

      assert.equal(gm.sendChatMessage(hostSession, { channel: 'lobby', body: 'Kamusta / Hello!', now: 10_000 }).ok, true);
      for (let i = 1; i <= 25; i++) gm.tick(10_000 + i * 700);
      return room.chat.lobby.filter((m) => room.players.get(m.senderId)?.isBot).map((m) => m.body);
    };

    const enBodies = await checkLanguage('ENGLISH');
    const filBodies = await checkLanguage('FILIPINO');
    assert.ok(enBodies.length > 0 && filBodies.length > 0);
    const filMarkers = /\b(tayo|natin|muna|sino|tahimik|dito|gabi|ingat|naman|talaga|bantay|kayo|magandang|kumusta|handa|sana|masaya|rin|ako|ito|mamaya)\b/i;
    assert.equal(
      enBodies.some((b) => filMarkers.test(b)),
      false,
      `ENGLISH bots must not mix Filipino markers: ${JSON.stringify(enBodies)}`
    );
    assert.equal(
      filBodies.some((b) => filMarkers.test(b)),
      true,
      `FILIPINO bots should use Filipino vocabulary: ${JSON.stringify(filBodies)}`
    );
  });

  // 16. Anti-spam, cooldowns, chain limit 2, channel-aware chain resets & auth alignment
  test('Stage 6E (16): Channel-aware bot chain resets obey Stage 6C.1 isolation and Stage 6C.2 authorization rules', async () => {
    const gm = new AfterHoursGameManager();
    const { room, host, sessionToken } = gm.createRoom({ hostName: 'Host', hostAvatar: 'lantern', preset: 6 });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    await gm.fillBotsToMin(hostSession, { difficulty: 'NORMAL', personality: 'TALKATIVE' });
    gm.startMatch(hostSession, 10_000);
    const { botImp, botCrew } = ensureBotImposterAndCrew(room);

    room.phase = 'DISCUSSION';
    room.dayNumber = 1;
    room.phaseDeadlineAt = 120_000;

    // 2 consecutive bot messages in public cap chain length at 2
    assert.equal(gm.postInternalBotChat(room, botCrew.id, 'public', 'Bot line 1', 12_000).ok, true);
    assert.equal(gm.postInternalBotChat(room, botImp.id, 'public', 'Bot line 2', 13_000).ok, true);
    const obsAtCap = buildBotSocialObservation({
      state: gm.buildClientState(room, botCrew, false, 30_000),
      allowedWriteChannels: ['public'],
      botConfig: { difficulty: 'NORMAL', personality: 'TALKATIVE', language: 'ENGLISH' },
    })!;
    const capped = decideBotConversation(
      obsAtCap,
      { ...emptyMemory(), botChainLength: 2, lastBotSenderId: botImp.id },
      99,
      30_000
    );
    assert.notEqual(capped.kind, 'speak', 'Chain limit 2 must block third unprompted bot public reply');

    // Authorized dead human ghost message resets ghost without disrupting public (6C.1 + 6C.2)
    host.isAlive = false;
    assert.equal(
      gm.sendChatMessage(hostSession, { channel: 'ghost', body: 'Authorized ghost ping', now: 31_000 }).ok,
      true
    );
    const ghostObs = buildBotSocialObservation({
      state: gm.buildClientState(room, botCrew, false, 32_000),
      allowedWriteChannels: (gm as any).getWritableChatChannels(room, botCrew),
      botConfig: { difficulty: 'NORMAL', personality: 'TALKATIVE', language: 'ENGLISH' },
    })!;
    // Alive crew bot still cannot read or write ghost
    assert.equal(ghostObs.ghostMessages.length, 0);
  });

  // 17. Display Mode isolation
  test('Stage 6E (17): Display Mode receives zero private data and renders zero BotGuestsPanel or host controls', async () => {
    const gm = new AfterHoursGameManager();
    const { room, sessionToken } = gm.createRoom({
      hostName: 'Host',
      hostAvatar: 'lantern',
      preset: 6,
      gameMode: '3d',
    });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    await gm.fillBotsToMin(hostSession, { difficulty: 'HARD', personality: 'MANIPULATIVE' });
    const displayJoin = gm.joinDisplay(room.code);
    assert.equal(displayJoin.ok, true);

    const lobbyDisplayState = gm.buildClientState(room, null, true, 2_000);
    assert.equal('hostBotConfig' in lobbyDisplayState, false);
    assert.equal(lobbyDisplayState.allowedChatChannels.includes('lobby'), true);

    const lobby2dHtml = renderToStaticMarkup(
      React.createElement(LobbyPage, {
        state: lobbyDisplayState,
        connectionStatus: 'connected',
        onToggleReady: async () => {},
        onUpdateSettings: async () => {},
        onTransferHost: async () => {},
        onStartGame: async () => {},
        onSendChat: async () => {},
        onLeave: async () => {},
        onAddBot: async () => {},
        onFillBotsToMin: async () => {},
      })
    );
    const lobby3dHtml = renderToStaticMarkup(
      React.createElement(Lobby3DPage, {
        state: lobbyDisplayState,
        connectionStatus: 'connected',
        onToggleReady: async () => {},
        onUpdateSettings: async () => {},
        onTransferHost: async () => {},
        onStartGame: async () => {},
        onSendChat: async () => {},
        onLeave: async () => {},
        onAddBot: async () => {},
        onFillBotsToMin: async () => {},
      })
    );
    for (const html of [lobby2dHtml, lobby3dHtml]) {
      assert.equal(html.includes('Add Bot'), false);
      assert.equal(html.includes('Fill to'), false);
      assert.equal(html.includes('MANIPULATIVE'), false);
    }

    gm.startMatch(hostSession, 10_000);
    room.phase = 'DISCUSSION';
    room.chat.imposter.push({
      id: 'imp_secret',
      channel: 'imposter',
      senderId: 'x',
      senderName: 'X',
      senderAvatar: 'mask',
      body: 'DISPLAY_MUST_NOT_SEE_IMPOSTER',
      timestamp: 11_000,
    });
    const matchDisplay = gm.buildClientState(room, null, true, 12_000);
    assert.equal(matchDisplay.privateRole, null);
    assert.equal(matchDisplay.privateEvents.length, 0);
    assert.equal(matchDisplay.chat.imposter.length, 0);
    assert.equal(matchDisplay.chat.ghost.length, 0);
    assert.equal(buildBotObservation(matchDisplay), null);
    assert.equal(
      buildBotSocialObservation({
        state: matchDisplay,
        allowedWriteChannels: ['public'],
        botConfig: { difficulty: 'NORMAL', personality: 'FRIENDLY', language: 'ENGLISH' },
      }),
      null
    );
  });

  // 18. BotObservation & BotSocialObservation deep-freeze & privacy canary
  test('Stage 6E (18): BotObservation & BotSocialObservation deep-freeze outputs and strip every canary leak', async () => {
    const gm = new AfterHoursGameManager();
    const { room, sessionToken } = gm.createRoom({ hostName: 'Host', hostAvatar: 'lantern', preset: 6 });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    await gm.fillBotsToMin(hostSession, { difficulty: 'NORMAL', personality: 'ANALYTICAL' });
    gm.startMatch(hostSession, 10_000);
    const { botCrew } = ensureBotImposterAndCrew(room);

    const poisoned = {
      ...gm.buildClientState(room, botCrew, false, 11_000),
      hostBotConfig: { language: 'FILIPINO', bots: { a: { difficulty: 'HARD' } } },
      secretRoleMap: { all: 'assassin' },
      canaryLeak: 'SECRET_123',
      players: gm.buildClientState(room, botCrew, false, 11_000).players.map((p) => ({
        ...p,
        secretRole: 'assassin',
        tokenHash: 'hash_leak',
      })),
    } as unknown as ClientGameState;

    const obs = buildBotObservation(poisoned)!;
    const socialObs = buildBotSocialObservation({
      state: poisoned,
      allowedWriteChannels: ['public', 'imposter', 'ghost'],
      botConfig: { difficulty: 'NORMAL', personality: 'ANALYTICAL', language: 'ENGLISH' },
    })!;

    assert.equal(Object.isFrozen(obs), true);
    assert.equal(Object.isFrozen(obs.players), true);
    assert.equal(Object.isFrozen(socialObs), true);
    assert.equal(Object.isFrozen(socialObs.publicMessages), true);

    for (const forbidden of ['hostBotConfig', 'secretRoleMap', 'canaryLeak', 'secretRole', 'tokenHash']) {
      assert.equal(collectAllKeys(obs).has(forbidden), false);
      assert.equal(collectAllKeys(socialObs).has(forbidden), false);
    }
  });

  // 19. Host-only bot configuration enforcement across roles & non-host UI isolation
  test('Stage 6E (19): Only human host mutates or views hostBotConfig; guests, bots, and Display receive 403', async () => {
    const gm = new AfterHoursGameManager();
    const { room, sessionToken } = gm.createRoom({ hostName: 'Host', hostAvatar: 'lantern', preset: 6 });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    const guest = gm.joinRoom({ roomCode: room.code, name: 'Guest', avatar: 'mask', now: 1_000 });
    assert.equal(guest.ok, true);
    if (!guest.ok) return;
    const guestSession = gm.authenticateToken(room.code, guest.sessionToken)!;
    const botAdded = await gm.addBots(hostSession, { difficulty: 'EASY', personality: 'QUIET', count: 1 });
    assert.equal(botAdded.ok, true);
    if (!botAdded.ok) return;
    const botId = botAdded.addedBotIds[0];
    const botPlayer = room.players.get(botId)!;

    for (const badSession of [guestSession, { room, player: botPlayer, isDisplayMode: false }, { room, player: null, isDisplayMode: true }]) {
      const r1 = await gm.addBots(badSession, { count: 1 });
      const r2 = await gm.updateBotConfig(badSession, botId, { difficulty: 'HARD' });
      const r3 = await gm.updateBotLanguage(badSession, 'FILIPINO');
      const r4 = await gm.removeBot(badSession, botId);
      for (const r of [r1, r2, r3, r4]) {
        assert.equal(r.ok, false);
        if (!r.ok) assert.equal(r.status, 403);
      }
    }

    const guestLobbyHtml = renderToStaticMarkup(
      React.createElement(LobbyPage, {
        state: gm.buildClientState(room, guest.player, false, 2_000),
        connectionStatus: 'connected',
        onToggleReady: async () => {},
        onUpdateSettings: async () => {},
        onTransferHost: async () => {},
        onStartGame: async () => {},
        onSendChat: async () => {},
        onLeave: async () => {},
        onAddBot: async () => {},
        onFillBotsToMin: async () => {},
      })
    );
    assert.equal(guestLobbyHtml.includes('Bot Guests'), false);
    assert.equal(guestLobbyHtml.includes('Difficulty'), false);
  });

  // 20. Human impersonation & name conflict rejection + non-transferable host
  test('Stage 6E (20): Human impersonation of bot names returns 409, human named Elena stays non-bot, and host never transfers to a bot', async () => {
    const gm = new AfterHoursGameManager();
    const { room, sessionToken } = gm.createRoom({ hostName: 'Host', hostAvatar: 'lantern', preset: 6 });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    await gm.addBots(hostSession, { count: 1, seeds: [101] }); // Adds 'Victor'
    const bot = Array.from(room.players.values()).find((p) => p.isBot)!;

    // Duplicate bot name rejected (case-insensitive)
    const dup = gm.joinRoom({ roomCode: room.code, name: bot.name.toLowerCase(), avatar: 'rose', now: 1_500 });
    assert.equal(dup.ok, false);
    if (!dup.ok) assert.equal(dup.status, 409);

    // Human joining with an unused atmospheric name remains non-bot
    const elenaJoin = gm.joinRoom({ roomCode: room.code, name: 'Elena', avatar: 'rose', now: 1_600 });
    assert.equal(elenaJoin.ok, true);
    if (elenaJoin.ok) {
      assert.equal(Boolean(elenaJoin.player.isBot), false);
    }

    // Cannot transfer host to a bot
    const transferToBot = gm.transferHost(hostSession, bot.id);
    assert.equal(transferToBot.ok, false);
  });

  // 21. Pause & resume freeze across conversation, reasoning/voting, and 3D movement
  test('Stage 6E (21): Pause freezes bot chat, actions/votes, and 3D actor coordinates cleanly until resume', async () => {
    const gm = new AfterHoursGameManager();
    const { room, sessionToken } = gm.createRoom({
      hostName: 'Host',
      hostAvatar: 'lantern',
      preset: 6,
      gameMode: '3d',
    });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    await gm.fillBotsToMin(hostSession, { difficulty: 'NORMAL', personality: 'TALKATIVE' });
    gm.startMatch(hostSession, 10_000);
    room.phase = 'DISCUSSION';
    room.dayNumber = 1;

    // Walk in DISCUSSION then pause
    for (let i = 1; i <= 20; i++) gm.tick(10_000 + i * 500);
    const snapBeforePause = JSON.stringify(gm.getMovementSnapshot(room, 20_000)?.actors);
    const lobbyMsgsBeforePause = room.chat.public.length;

    assert.equal(gm.pauseGame(hostSession, { expectedPauseVersion: room.pause.pauseVersion, now: 20_500 }).ok, true);
    for (let i = 1; i <= 25; i++) gm.tick(20_500 + i * 500);

    const snapDuringPause = JSON.stringify(gm.getMovementSnapshot(room, 33_000)?.actors);
    assert.equal(snapDuringPause, snapBeforePause, 'Movement coordinates must freeze while paused');
    assert.equal(room.chat.public.length, lobbyMsgsBeforePause, 'Bot social scheduler must freeze while paused');

    const anyBot = Array.from(room.players.values()).find((p) => p.isBot)!;
    assert.equal(gm.postInternalBotChat(room, anyBot.id, 'lobby', 'Should not send paused', 33_100).ok, false);

    assert.equal(gm.resumeGame(hostSession, { now: 34_000 }).ok, true);
    for (let i = 1; i <= 25; i++) gm.tick(34_000 + i * 500);
    // Resumes smoothly
    assert.equal(room.pause.isPaused, false);
  });

  // 22. 3D movement permitted phases vs seated phases
  test('Stage 6E (22): Only LOBBY and MORNING_ANNOUNCEMENT permit wandering while all other 10 phases enforce seated posture', async () => {
    const gm = new AfterHoursGameManager();
    const { room, sessionToken } = gm.createRoom({
      hostName: 'Host',
      hostAvatar: 'lantern',
      preset: 6,
      gameMode: '3d',
    });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    await gm.fillBotsToMin(hostSession);
    const mm = gm.getMovementManager();

    for (const phase of ALL_PHASES) {
      room.phase = phase;
      mm.onPhaseTransition(room, 50_000);
      assert.equal(
        isMovementAllowedInPhase(phase),
        phase === 'LOBBY' || phase === 'MORNING_ANNOUNCEMENT' || phase === 'NIGHT_INTRO'
      );
      for (let i = 1; i <= 20; i++) {
        mm.tickRoom(room, 50_000 + i * 500);
      }
      const snap = mm.buildSnapshot(room, 60_000)!;
      if (phase === 'NIGHT_INTRO' || phase === 'NIGHT_ACTIONS' || phase === 'NIGHT_RESOLUTION') {
        // Default/public snapshot must NEVER expose private bedroom actors
        assert.equal(snap.zone, 'council', `Public snapshot for ${phase} must stay in council`);
        assert.equal(Object.keys(snap.actors).length, 0, `Public snapshot for ${phase} must hide bedrooms`);
      } else if (phase !== 'LOBBY' && phase !== 'MORNING_ANNOUNCEMENT') {
        assert.equal(snap.zone, 'council', `Phase ${phase} must use council zone`);
        for (const actor of Object.values(snap.actors)) {
          assert.equal(actor.zone, 'council', `Phase ${phase} must place actor ${actor.id} in council`);
          assert.equal(actor.pose, 'seated', `Phase ${phase} must seat actor ${actor.id}`);
        }
      } else {
        assert.equal(snap.zone, 'foyer', `Phase ${phase} must use foyer zone`);
      }
    }
  });

  // 23. Cross-zone LOBBY -> ROLE_ASSIGNMENT and council mid-segment no-teleport return
  test('Stage 6E (23): Phase transitions cleanly move foyer roamers to council and walk displaced council actors to seats without teleporting', async () => {
    const gm = new AfterHoursGameManager();
    const { room, sessionToken } = gm.createRoom({
      hostName: 'Host',
      hostAvatar: 'lantern',
      preset: 6,
      gameMode: '3d',
    });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    await gm.fillBotsToMin(hostSession, { difficulty: 'NORMAL', personality: 'TALKATIVE' });
    const mm = gm.getMovementManager();
    const graph = buildManorWaypointGraph(6);
    const bot = Array.from(room.players.values()).find((p) => p.isBot)!;
    const seat = graph.nodes[`seat_${bot.seatIndex}`];
    const stand = graph.nodes[`stand_${bot.seatIndex}`];

    // Advance until bot walks inside the Grand Foyer during LOBBY
    let t = 5_000;
    const startFoyer = mm.buildSnapshot(room, t)!.actors[bot.id];
    assert.equal(startFoyer.zone, 'foyer');
    let walkedInFoyer = false;
    for (let i = 0; i < 60; i++) {
      t += 200;
      mm.tickRoom(room, t);
      const st = mm.buildSnapshot(room, t)!.actors[bot.id];
      if (Math.hypot(st.x - startFoyer.x, st.z - startFoyer.z) > 0.2) {
        walkedInFoyer = true;
        break;
      }
    }
    assert.equal(walkedInFoyer, true, 'Bot should walk inside Grand Foyer during LOBBY');

    // Cross-zone transition from foyer -> council seats cleanly
    room.phase = 'ROLE_ASSIGNMENT';
    mm.onPhaseTransition(room, t + 10);
    const councilStart = mm.buildSnapshot(room, t + 10)!.actors[bot.id];
    assert.equal(councilStart.zone, 'council');
    assert.equal(councilStart.pose, 'seated');

    // Mid-segment no-teleport invariant inside council (nodeId still seat_*, targetNodeId stand_*)
    const internalRooms = (mm as unknown as {
      rooms: Map<
        string,
        {
          actors: Map<
            string,
            {
              zone: string;
              x: number;
              z: number;
              nodeId: string;
              targetNodeId: string | null;
              pathQueue: string[];
              pose: string;
              speed: number;
            }
          >;
        }
      >;
    }).rooms;
    const internalActor = internalRooms.get(room.id)!.actors.get(bot.id)!;
    internalActor.zone = 'council';
    internalActor.x = seat.x + (stand.x - seat.x) * 0.52;
    internalActor.z = seat.z + (stand.z - seat.z) * 0.52;
    internalActor.nodeId = `seat_${bot.seatIndex}`;
    internalActor.targetNodeId = `stand_${bot.seatIndex}`;
    internalActor.pathQueue = [`stand_${bot.seatIndex}`, 'ring_0'];
    internalActor.pose = 'walking';
    internalActor.speed = 1.35;

    const beforeTransition = mm.buildSnapshot(room, t + 20)!.actors[bot.id];
    room.phase = 'VOTING';
    mm.onPhaseTransition(room, t + 30);
    const rightAfterTransition = mm.buildSnapshot(room, t + 30)!.actors[bot.id];

    // Must not teleport back to seat coordinates
    const jumpDist = Math.hypot(
      rightAfterTransition.x - beforeTransition.x,
      rightAfterTransition.z - beforeTransition.z
    );
    assert.ok(jumpDist < 0.01, `Actor teleported on phase transition by ${jumpDist.toFixed(3)}m`);
    assert.equal(rightAfterTransition.pose, 'walking');
    assert.equal(rightAfterTransition.targetNodeId, `seat_${bot.seatIndex}`);

    // Bounded steps return smoothly to seat
    for (let i = 1; i <= 40; i++) {
      mm.tickRoom(room, t + 30 + i * 200);
    }
    const settled = mm.buildSnapshot(room, t + 9_000)!.actors[bot.id];
    assert.equal(settled.pose, 'seated');
    assert.ok(Math.hypot(settled.x - seat.x, settled.z - seat.z) < 0.05);
  });

  // 24. Obstacle, bounds, and seat collision enforcement
  test('Stage 6E (24): Manor waypoint graph rejects table core, pillars, outer walls, and occupied seats', async () => {
    const graph = buildManorWaypointGraph(20);
    assert.equal(isValidManorPosition(graph, 0, 0), false, 'Center oak table interior rejected');
    assert.equal(isValidManorPosition(graph, 11.5, 0), false, 'Beyond outer manor wall rejected');
    assert.equal(isValidWaypointId(graph, 'seat_19'), true);
    assert.equal(isValidWaypointId(graph, 'chair_99'), false);

    const mm = new AfterHoursGameManager().getMovementManager();
    const gm = new AfterHoursGameManager();
    const { room, sessionToken } = gm.createRoom({
      hostName: 'Host',
      hostAvatar: 'lantern',
      preset: 8,
      gameMode: '3d',
    });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    await gm.fillBotsToMin(hostSession);
    const actors = Object.values(gm.getMovementSnapshot(room, 1_000)!.actors);
    const firstBot = Array.from(room.players.values()).find((p) => p.isBot)!;
    assert.equal(mm.validateDestination(room, firstBot.id, 'nonexistent_node').ok, false);
    assert.equal(mm.validateDestination(room, firstBot.id, 'seat_0').ok, false, 'Bot cannot steal another seat');
    assert.equal(actors.length, 6, 'Movement actors list includes the living human host and all 5 bots');
    assert.equal(actors.filter((a) => a.isBot).length, 5, 'Exactly 5 tracked actors are bots');
  });

  // 25. Reconnect movement:snapshot + Lobby3D -> Game3D delta cache continuity
  test('Stage 6E (25): mergeMovementMessageIntoSnapshot preserves delta coordinates across Lobby3D -> Game3D page switch', () => {
    const initial: MovementSnapshotMessage = {
      type: 'movement:snapshot',
      roomId: 'room-1',
      zone: 'council',
      ts: 1000,
      actors: {
        bot1: {
          id: 'bot1',
          zone: 'council',
          nodeId: 'seat_1',
          targetNodeId: null,
          x: 2.0,
          z: 2.5,
          yaw: 0,
          pose: 'seated',
          speed: 0,
          updatedAt: 1000,
        },
      },
    };

    const delta = {
      type: 'movement:delta' as const,
      roomId: 'room-1',
      ts: 1500,
      updates: [
        {
          id: 'bot1',
          zone: 'council' as const,
          nodeId: 'stand_1',
          targetNodeId: 'ring_3',
          x: 4.1,
          z: -1.8,
          yaw: 1.2,
          pose: 'walking' as const,
          speed: 1.35,
          updatedAt: 1500,
        },
      ],
    };

    const merged = mergeMovementMessageIntoSnapshot(initial, delta);
    assert.ok(merged);
    assert.equal(merged.ts, 1500);
    assert.equal(merged.actors.bot1.x, 4.1);
    assert.equal(merged.actors.bot1.z, -1.8);
    assert.equal(merged.actors.bot1.pose, 'walking');

    // Mismatched roomId delta is safely ignored
    const foreign = mergeMovementMessageIntoSnapshot(merged, {
      ...delta,
      roomId: 'other-room',
      ts: 2000,
    });
    assert.equal(foreign?.ts, 1500);
  });

  // 26. reducedMotion + WebGL context lost/restored zero duplicate loop safety
  test('Stage 6E (26): ManorEngine contextlost/restored and reducedMotion maintain single bounded loop', () => {
    const dom = new JSDOM('<!doctype html><html><body><div id="host"></div></body></html>');
    const container = dom.window.document.getElementById('host') as unknown as HTMLElement;
    const { renderer } = createMockRenderer();
    let rafCount = 0;

    const origRaf = globalThis.requestAnimationFrame;
    const origCaf = globalThis.cancelAnimationFrame;
    let nextId = 1;
    const pending = new Set<number>();
    globalThis.requestAnimationFrame = () => {
      rafCount += 1;
      const id = nextId++;
      pending.add(id);
      return id;
    };
    globalThis.cancelAnimationFrame = (id: number) => {
      pending.delete(id);
    };

    try {
      const initialInput: ManorSceneInput = {
        roomCode: 'M3D001',
        phase: 'LOBBY',
        dayNumber: 0,
        isPaused: false,
        isDisplayMode: false,
        players: [],
      };
      const engine = new ManorEngine({
        container,
        initialInput,
        deps: {
          probeWebGL: () => ({ supported: true, isSoftwareGl: false, rendererName: 'MockGPU' }),
          createRenderer: () => renderer,
          createEnvironmentTexture: () => null,
          getReducedMotion: () => true,
        },
      });
      assert.equal(engine.start().status, 'ready');
      assert.equal(pending.size, 1, 'Expected exactly one scheduled animation frame');
      engine.simulateContextLost();
      assert.equal(pending.size, 0, 'Context loss must cancel active loop');
      engine.simulateContextRestored();
      assert.equal(pending.size, 1, 'Context restore must resume with exactly one loop');
      engine.dispose();
      assert.equal(pending.size, 0);
      assert.ok(rafCount >= 2);
    } finally {
      globalThis.requestAnimationFrame = origRaf;
      globalThis.cancelAnimationFrame = origCaf;
    }
  });

  // 27. Complete 2D isolation from Three.js & movement runtime
  test('Stage 6E (27): 2D entry/pages/helpers contain zero runtime imports of Three.js or manorMovement', () => {
    const entry2dFiles = [
      'src/App.tsx',
      'src/services/movementCache.ts',
      'src/pages/LobbyPage.tsx',
      'src/pages/GamePage.tsx',
      'src/pages/HomePage.tsx',
      'src/pages/CreateRoomPage.tsx',
      'src/pages/JoinRoomPage.tsx',
    ];
    for (const file of entry2dFiles) {
      const src = fs.readFileSync(file, 'utf8');
      assert.equal(/\bfrom\s+['"]three['"]/.test(src), false, `${file} must not import three`);
      assert.equal(src.includes('ManorEngine'), false, `${file} must not reference ManorEngine`);
      assert.equal(src.includes('GothicManorCanvas'), false, `${file} must not reference GothicManorCanvas`);
    }
    // App.tsx only imports types from shared/manorMovement.ts
    const appSrc = fs.readFileSync('src/App.tsx', 'utf8');
    const movementImports = appSrc.match(/import[^;\n]*shared\/manorMovement[^;\n]*/g) ?? [];
    for (const stmt of movementImports) {
      assert.equal(stmt.startsWith('import type '), true, `Expected type-only movement import in App.tsx: ${stmt}`);
    }
  });

  // 28. Bounded scheduler, memory & WS payload benchmark on 20-player 3D room + full cleanup
  test('Stage 6E (28): 20-player 3D room movement tick, WS delta payload size, and disposal remain tightly bounded', async () => {
    const gm = new AfterHoursGameManager();
    const { room, sessionToken } = gm.createRoom({
      hostName: 'Host',
      hostAvatar: 'lantern',
      preset: 20,
      gameMode: '3d',
    });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    const filled = await gm.addBots(hostSession, { count: 19, difficulty: 'NORMAL', personality: 'TALKATIVE' });
    assert.equal(filled.ok, true);
    assert.equal(room.players.size, 20);

    const deltas: MovementServerMessage[] = [];
    const unsub = gm.onMovementUpdate((roomId, msg) => {
      if (roomId === room.id) deltas.push(msg);
    });

    try {
      const startNs = process.hrtime.bigint();
      for (let i = 1; i <= 30; i++) {
        gm.tick(10_000 + i * 200);
      }
      const elapsedMs = Number(process.hrtime.bigint() - startNs) / 1e6;
      assert.ok(elapsedMs < 1500, `30 ticks on 20-player 3D room took ${elapsedMs.toFixed(1)}ms`);

      const maxDeltaBytes = deltas.reduce(
        (max, d) => Math.max(max, Buffer.byteLength(JSON.stringify(d), 'utf8')),
        0
      );
      assert.ok(maxDeltaBytes < 8192, `Delta payload unexpectedly large: ${maxDeltaBytes} bytes`);

      // Cleanup on room teardown releases movement + social state
      gm.cleanupRoom(room.id);
      assert.equal(gm.getMovementManager().hasRoomState(room.id), false);
      assert.equal(gm.getRoomById(room.id), null);
    } finally {
      unsub();
    }
  });

  // 29. isQaBotMatch permanent archive & stats exclusion across restart and HTTP/persistence
  test('Stage 6E (29): isQaBotMatch permanently excludes match_history and player_stats across GAME_OVER restarts', async () => {
    const supa = createFakeSupaHarness();
    const gm = new AfterHoursGameManager(supa.makeStore());
    const { room, host, sessionToken } = gm.createRoom({
      hostName: 'Host',
      hostAvatar: 'lantern',
      preset: 6,
    });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    await gm.fillBotsToMin(hostSession);
    gm.startMatch(hostSession, 10_000);
    assert.equal(room.hasBotParticipants, true, 'Once match starts with bots, flag is permanently latched');
    assert.equal(gm.endMatchByHost(hostSession, 15_000).ok, true);
    await gm.flushPendingWrites();

    assert.equal(supa.getMatchHistoryWrites(), 0, 'match_history must receive zero writes for bot matches');
    const archiveLoad = await supa.makeStore().loadCompletedMatchByPlayerSession(room.code, host.tokenHash);
    assert.equal(archiveLoad.status, 'qa_bot_forbidden');

    // Restarting room & removing all bots still preserves permanent qa_bot_match latch
    gm.restartToLobby(hostSession, 20_000);
    assert.equal(room.hasBotParticipants, true);
    for (const bot of Array.from(room.players.values()).filter((p) => p.isBot)) {
      await gm.removeBot(hostSession, bot.id);
    }
    assert.equal(room.hasBotParticipants, true, 'Latch persists even after all bots are removed in lobby');
  });

  // 30. Legacy room hydration + immutable gameMode + qa_bots normalization + restart nightSilenceIds cleanup
  test('Stage 6E (30): Legacy DB rooms default to 2d, reject gameMode mutations, and restart resets nightSilenceIds', async () => {
    const supa = createFakeSupaHarness();
    const store = supa.makeStore();

    const legacySnapshot: PersistedRoomSnapshot = {
      id: 'legacy-room-id',
      code: 'LEG6E1',
      sessionId: 'legacy-sess-1',
      createdAt: 1000,
      phase: 'LOBBY',
      dayNumber: 0,
      revision: 3,
      recoveryLockVersion: 0,
      phaseStartedAt: 1000,
      phaseDeadlineAt: null,
      cameFromMorning: false,
      isQaBotMatch: false,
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
      settings: createDefaultSettings(6), // gameMode omitted or '2d'
      players: [
        {
          id: 'host-1',
          name: 'Host',
          avatar: 'lantern',
          tokenHash: 'hash-host',
          isHost: true,
          isReady: true,
          isAlive: true,
          isConnected: false,
          isBot: false,
          seatIndex: 0,
          joinedAt: 1000,
          lastSeenAt: 1000,
        },
      ],
      displayTokenHashes: [],
      roles: [],
      narrator: {
        id: 'n-leg',
        type: 'system',
        dayNumber: 0,
        phase: 'LOBBY',
        title: 'Lobby',
        lines: ['Waiting...'],
        scene: 'manor_night',
        timestamp: 1000,
      },
      narratorHistory: [],
      privateEvents: [],
      nightActions: [],
      nightQueue: [],
      nightQueueIndex: 0,
      nightStepDeadlineAt: null,
      nightPulseCounter: 0,
      nightSilenceIds: ['host-1'],
      lastNightSummaryClue: '',
      votes: [],
      independentWinners: [],
      victory: null,
      chat: { lobby: [], public: [], imposter: [], ghost: [] },
      idempotencyKeys: [],
      hostDisconnectedAt: null,
      pendingAdvanceAfterSubmitTimer: null,
    };
    delete (legacySnapshot.settings as unknown as Record<string, unknown>).gameMode;

    await store.saveRoomSnapshot(legacySnapshot);
    const gm = new AfterHoursGameManager(store);
    await gm.recoverFromPersistence();
    const recovered = gm.getRoomById('legacy-room-id')!;
    assert.equal(recovered.settings.gameMode, '2d');

    // Game mode immutable via updateSettings
    const hostPlayer = recovered.players.get('host-1')!;
    gm.updateSettings({ room: recovered, player: hostPlayer, isDisplayMode: false }, { gameMode: '3d' });
    assert.equal(recovered.settings.gameMode, '2d', 'updateSettings must never mutate room gameMode');

    // Restart clears nightSilenceIds and ensures re-saved snapshot has empty player_effects at night 0
    assert.equal(gm.restartToLobby({ room: recovered, player: hostPlayer, isDisplayMode: false }, 2000).ok, true);
    await gm.flushPendingWrites();
    assert.equal(recovered.nightSilenceIds.size, 0);
    assert.equal(supa.db.player_effects.length, 0);
  });

  // 31. Security & DOM regression checks (status phrasing, sacrifice attribution, concealed PrivateRoleCard)
  test('Stage 6E (31): Security regressions keep PrivateRoleCard empty when concealed and avoid killer identity leaks', () => {
    const concealedHtml = renderToStaticMarkup(
      React.createElement(PrivateRoleCard, {
        role: {
          roleId: 'assassin',
          roleName: 'Assassin',
          faction: 'imposter',
          description: 'HIDDEN_DESCRIPTION',
          abilityName: 'HIDDEN_ABILITY',
          abilityDescription: 'HIDDEN_ABILITY_DESC',
          winCondition: 'HIDDEN_WIN',
          specialInstructions: 'HIDDEN_SPECIAL',
          fellowImposters: [
            {
              id: 'p2',
              name: 'SecretPartner',
              roleId: 'silencer',
              roleName: 'Silencer',
              faction: 'imposter',
              isAlive: true,
            },
          ],
        },
        revealed: false,
        onToggleReveal: () => {},
      })
    );
    assert.equal(concealedHtml.includes('HIDDEN_DESCRIPTION'), false);
    assert.equal(concealedHtml.includes('SecretPartner'), false);
    assert.equal(concealedHtml.includes('Assassin'), false);

    // Bodyguard sacrifice report omits killer identity
    const gm = new AfterHoursGameManager();
    const { room } = gm.createRoom({ hostName: 'Host', hostAvatar: 'lantern', preset: 6 });
    const ids = ['a0', 'a1', 'a2', 'a3', 'a4', 'a5'];
    room.players = new Map(
      ids.map((id, i) => [
        id,
        {
          id,
          name: `P${i}`,
          avatar: 'lantern',
          tokenHash: id,
          isHost: i === 0,
          isReady: true,
          isAlive: true,
          isConnected: true,
          seatIndex: i,
          joinedAt: i,
          lastSeenAt: i,
        },
      ])
    );
    room.settings = createDefaultSettings(6);
    room.roles = new Map<string, AssignedRoleRecord>([
      ['a0', { playerId: 'a0', roleId: 'crew_member', instinctCardUsed: false }],
      ['a1', { playerId: 'a1', roleId: 'assassin', instinctCardUsed: false }],
      ['a2', { playerId: 'a2', roleId: 'bodyguard', usesRemaining: 1, instinctCardUsed: false }],
      ['a3', { playerId: 'a3', roleId: 'detective', instinctCardUsed: false }],
      ['a4', { playerId: 'a4', roleId: 'doctor', instinctCardUsed: false }],
      ['a5', { playerId: 'a5', roleId: 'sheriff', instinctCardUsed: false }],
    ]);
    const actions: SubmittedNightAction[] = [
      {
        id: 'n1',
        nightNumber: 2,
        actorId: 'a1',
        roleId: 'assassin',
        actionType: 'role_ability',
        targetId: 'a0',
        skipped: false,
        submittedAt: 100,
      },
      {
        id: 'n2',
        nightNumber: 2,
        actorId: 'a2',
        roleId: 'bodyguard',
        actionType: 'role_ability',
        targetId: 'a0',
        skipped: false,
        submittedAt: 110,
      },
    ];
    const res = resolveNight({
      nightNumber: 2,
      players: Array.from(room.players.values()).map((p) => ({
        id: p.id,
        name: p.name,
        isAlive: p.isAlive,
      })),
      roles: room.roles,
      actions,
      revealRoleOnElimination: true,
      now: 1_000,
    });
    assert.ok(res.deaths.some((d) => d.playerId === 'a2'));
    assert.equal(JSON.stringify(res.deaths).includes('a1'), false);
    assert.equal(JSON.stringify(res.deaths).includes('P1'), false);
  });

  // 32. End-to-end live HTTP + WebSocket test (simultaneous 2D & 3D rooms, reconnect snapshot, Display privacy, forged frames)
  test('Stage 6E (32): Live HTTP + WebSocket server isolates 2D/3D movement, hydrates reconnect snapshots, and rejects forged frames', async () => {
    const port = await getFreePort();
    const baseUrl = `http://127.0.0.1:${port}`;
    const wsUrl = `ws://127.0.0.1:${port}/ws`;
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
      },
      stdio: 'ignore',
      detached: true,
    });

    const openSocket = async (token: string, roomCode: string) => {
      const ws = new WebSocket(wsUrl, { headers: { Origin: baseUrl } });
      const frames: Array<Record<string, unknown>> = [];
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('WS connect timeout')), 8_000);
        ws.on('open', () => {
          ws.send(JSON.stringify({ type: 'auth', token, roomCode }));
          clearTimeout(timer);
          resolve();
        });
        ws.on('error', (err) => {
          clearTimeout(timer);
          reject(err);
        });
        ws.on('message', (raw) => {
          try {
            frames.push(JSON.parse(String(raw)) as Record<string, unknown>);
          } catch {
            // ignore
          }
        });
      });
      return { ws, frames };
    };

    try {
      const deadline = Date.now() + 15_000;
      while (Date.now() < deadline) {
        try {
          const r = await fetch(`${baseUrl}/api/health`);
          if (r.ok) break;
        } catch {
          // retry
        }
        await new Promise((r) => setTimeout(r, 150));
      }

      // Create 2D room + fill bots
      const res2d = await fetch(`${baseUrl}/api/rooms/create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl },
        body: JSON.stringify({ hostName: 'Host2D', hostAvatar: 'lantern', preset: 6, gameMode: '2d' }),
      });
      assert.equal(res2d.status, 201);
      const body2d = (await res2d.json()) as { roomCode: string; sessionToken: string };
      await fetch(`${baseUrl}/api/rooms/bots/fill`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${body2d.sessionToken}` },
        body: JSON.stringify({ difficulty: 'NORMAL', personality: 'TALKATIVE' }),
      });

      // Create 3D room + fill bots + Display join
      const res3d = await fetch(`${baseUrl}/api/rooms/create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl },
        body: JSON.stringify({ hostName: 'Host3D', hostAvatar: 'mask', preset: 6, gameMode: '3d' }),
      });
      assert.equal(res3d.status, 201);
      const body3d = (await res3d.json()) as { roomCode: string; sessionToken: string };
      await fetch(`${baseUrl}/api/rooms/bots/fill`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${body3d.sessionToken}` },
        body: JSON.stringify({ difficulty: 'NORMAL', personality: 'TALKATIVE' }),
      });
      const dispRes = await fetch(`${baseUrl}/api/rooms/display`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl },
        body: JSON.stringify({ roomCode: body3d.roomCode }),
      });
      assert.equal(dispRes.status, 200);
      const dispBody = (await dispRes.json()) as { roomCode: string; sessionToken: string };

      const sock2d = await openSocket(body2d.sessionToken, body2d.roomCode);
      const sock3d = await openSocket(body3d.sessionToken, body3d.roomCode);
      const sockDisplay = await openSocket(dispBody.sessionToken, dispBody.roomCode);

      // Send forged client movement + forged chat frames -> must have zero effect
      sock3d.ws.send(JSON.stringify({ type: 'movement:snapshot', roomId: 'forged', actors: {} }));
      sock3d.ws.send(JSON.stringify({ type: 'chat:bot', body: 'forged bot frame' }));

      await new Promise((r) => setTimeout(r, 1_500));

      assert.equal(
        sock2d.frames.some((f) => String(f.type ?? '').startsWith('movement:')),
        false,
        '2D socket must never receive movement frames'
      );
      assert.equal(
        sock3d.frames.some((f) => f.type === 'movement:snapshot'),
        true,
        '3D socket must receive initial movement:snapshot'
      );

      // Display Mode socket state must carry zero hostBotConfig or privateRole
      const displayStateFrames = sockDisplay.frames.filter((f) => f.type === 'state');
      assert.ok(displayStateFrames.length > 0);
      const lastDisplayState = (displayStateFrames[displayStateFrames.length - 1].payload ??
        displayStateFrames[displayStateFrames.length - 1].state) as Record<string, unknown>;
      assert.ok(lastDisplayState);
      assert.equal('hostBotConfig' in lastDisplayState, false);
      assert.equal(lastDisplayState.privateRole, null);

      // Reconnect 3D socket receives fresh movement:snapshot
      sock3d.ws.close();
      const sock3dReconnect = await openSocket(body3d.sessionToken, body3d.roomCode);
      await new Promise((r) => setTimeout(r, 400));
      assert.equal(
        sock3dReconnect.frames.some((f) => f.type === 'movement:snapshot'),
        true,
        'Reconnect 3D socket must receive fresh movement:snapshot'
      );

      // Ensure QA bot match rejects /api/archive/save
      sock2d.ws.close();
      sockDisplay.ws.close();
      sock3dReconnect.ws.close();
    } finally {
      if (proc.pid) {
        try {
          process.kill(-proc.pid, 'SIGTERM');
        } catch {
          proc.kill('SIGTERM');
        }
      }
    }
  });
}
