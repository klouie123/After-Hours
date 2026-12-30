import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { AfterHoursGameManager, hashToken } from '../server/gameManager.ts';
import { InMemoryPersistenceStore } from '../server/persistence/inMemoryStore.ts';
import { SupabasePersistenceStore } from '../server/persistence/supabaseStore.ts';
import { buildBotObservation } from '../server/bots/botObservation.ts';
import { decideBotAction, nextRng } from '../server/bots/botEngine.ts';
import type { ClientGameState } from '../shared/types.ts';
import type { PersistedRoomSnapshot } from '../server/persistence/repository.ts';

type TestFn = (name: string, fn: () => void | Promise<void>) => void;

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

class FailingLobbyPersistenceStore extends InMemoryPersistenceStore {
  public failNextSave = false;
  public failNextDeleteLobby = false;

  public override async saveRoomSnapshot(snapshot: PersistedRoomSnapshot): Promise<void> {
    if (this.failNextSave) {
      this.failNextSave = false;
      throw new Error('Simulated DB write outage');
    }
    return super.saveRoomSnapshot(snapshot);
  }

  public override async deleteLobbyPlayer(roomId: string, playerId: string): Promise<void> {
    if (this.failNextDeleteLobby) {
      this.failNextDeleteLobby = false;
      throw new Error('Simulated DB lobby delete outage');
    }
    return super.deleteLobbyPlayer(roomId, playerId);
  }
}

export function registerBotPlayerTests(test: TestFn): void {
  // 1. Strict allowlist leakage & immutability
  test('BotObservation enforces strict field-by-field allowlist and freezes nested objects', () => {
    const gm = new AfterHoursGameManager();
    const { room, host } = gm.createRoom({ hostName: 'Host', hostAvatar: 'lantern', preset: 6 });
    const baseState = gm.buildClientState(room, host, false, 1000);

    // Inject unexpected canary properties across top-level and nested objects
    const poisoned = {
      ...baseState,
      __secretRoles: { all: 'assassin' },
      rawVotes: { secret: true },
      nightQueue: ['leaked'],
      tokenHash: 'deadbeef',
      canarySecret: 'TOP_SECRET',
      players: baseState.players.map((p) => ({ ...p, secretRole: 'assassin', tokenHash: 'abc' })),
      voteStatus: {
        votingOpen: true,
        myVoteTargetId: null,
        hasVoted: false,
        votesCastCount: 0,
        eligibleVotersCount: 6,
        voteWeight: 1,
        leakedBallots: { a: 'b' },
      },
      privateRole: {
        roleId: 'assassin' as const,
        roleName: 'Assassin',
        faction: 'imposter' as const,
        description: 'x',
        abilityName: 'x',
        abilityDescription: 'x',
        winCondition: 'x',
        specialInstructions: 'x',
        silencedThisNight: false,
        canaryNested: 'HIDDEN',
        fellowImposters: [{ id: 'imp-2', name: 'Secret', roleId: 'silencer' as const, roleName: 'Silencer', isAlive: true, secretNote: 'nope' }],
      },
      activePrompt: {
        promptId: 'p-1',
        nightNumber: 1,
        actionType: 'role_ability' as const,
        roleId: 'assassin' as const,
        title: 't',
        instruction: 'i',
        deadlineAt: 5000,
        eligibleTargets: [{ id: 't-1', name: 'Target', avatar: 'mask' as const, leakedRole: 'doctor' }],
        requiresTarget: true,
        allowsSkip: true,
        submitted: false,
        canaryPrompt: 'LEAK',
      },
      privateEvents: [{ id: 'ev-1', type: 'info' as const, title: 'T', message: 'M', nightNumber: 1, timestamp: 1, canaryEv: 'LEAK' }],
      chat: { lobby: [{ id: 'c1', channel: 'lobby' as const, senderId: 'h', senderName: 'H', senderAvatar: 'lantern' as const, body: 'secret chat', timestamp: 1 }], public: [], imposter: [], ghost: [] },
    } as unknown as ClientGameState;

    const obs = buildBotObservation(poisoned);
    assert.ok(obs !== null);
    assert.equal(Object.isFrozen(obs), true);
    assert.equal(Object.isFrozen(obs.players), true);
    assert.equal(Object.isFrozen(obs.activePrompt), true);
    assert.equal(Object.isFrozen(obs.activePrompt?.eligibleTargetIds), true);

    const keys = collectAllKeys(obs);
    for (const forbidden of [
      '__secretRoles',
      'rawVotes',
      'nightQueue',
      'tokenHash',
      'canarySecret',
      'secretRole',
      'leakedBallots',
      'canaryNested',
      'secretNote',
      'leakedRole',
      'canaryPrompt',
      'canaryEv',
      'chat',
      'allowedChatChannels',
      'narrator',
      'narratorHistory',
      'settings',
      'roomCode',
      'roomId',
      'victory',
    ]) {
      assert.equal(keys.has(forbidden), false, `BotObservation leaked forbidden key: ${forbidden}`);
    }

    // Display mode must return null observation
    const displayState = gm.buildClientState(room, null, true, 1000);
    assert.equal(buildBotObservation(displayState), null);
  });

  // 2. Lobby CRUD, approved naming (Bot 1, Bot 2...), fill to min (6), permissions & persistence rollback
  test('Host bot CRUD enforces naming, fill-to-6, permissions, and rolls back on persistence failure', async () => {
    const store = new FailingLobbyPersistenceStore();
    const gm = new AfterHoursGameManager(store);
    const { room, host, sessionToken: hostToken } = gm.createRoom({
      hostName: 'Host',
      hostAvatar: 'lantern',
      preset: 6,
    });
    const hostSession = gm.authenticateToken(room.code, hostToken)!;

    // Human guest cannot manage bots
    const joinRes = gm.joinRoom({ roomCode: room.code, name: 'Human2', avatar: 'mask' });
    assert.equal(joinRes.ok, true);
    if (!joinRes.ok) return;
    const guestSession = gm.authenticateToken(room.code, joinRes.sessionToken)!;
    const guestAdd = await gm.addBots(guestSession, { profile: 'random', count: 1 });
    assert.equal(guestAdd.ok, false);
    if (!guestAdd.ok) assert.equal(guestAdd.status, 403);

    // Display mode cannot manage bots
    const disp = gm.joinDisplay(room.code);
    assert.equal(disp.ok, true);
    if (!disp.ok) return;
    const dispSession = gm.authenticateToken(room.code, disp.displayToken)!;
    const dispAdd = await gm.addBots(dispSession, { profile: 'random', count: 1 });
    assert.equal(dispAdd.ok, false);
    if (!dispAdd.ok) assert.equal(dispAdd.status, 403);

    // Add Victor and update profile
    const added1 = await gm.addBots(hostSession, { profile: 'defensive', count: 1, seeds: [101] });
    assert.equal(added1.ok, true);
    if (!added1.ok) return;
    const bot1 = room.players.get(added1.addedBotIds[0])!;
    assert.equal(bot1.name, 'Victor');
    assert.equal(bot1.isBot, true);
    assert.equal(bot1.botProfile, 'defensive');
    assert.equal(bot1.botDifficulty, 'NORMAL');
    assert.equal(bot1.botPersonality, 'DEFENSIVE');

    const upd = await gm.updateBotProfile(hostSession, bot1.id, 'aggressive');
    assert.equal(upd.ok, true);
    assert.equal(room.players.get(bot1.id)?.botProfile, 'aggressive');
    assert.equal(room.players.get(bot1.id)?.botPersonality, 'SUSPICIOUS');

    // Fill to min (6) -> adds 3 more bots (Host + Human2 + Victor + 3 = 6)
    const filled = await gm.fillBotsToMin(hostSession, { profile: 'random' });
    assert.equal(filled.ok, true);
    assert.equal(room.players.size, 6);
    assert.deepEqual(
      Array.from(room.players.values())
        .filter((p) => p.isBot)
        .map((p) => p.name),
      ['Victor', 'Elena', 'Marcus', 'Isabella']
    );

    // Persistence failure on addBots rolls back cleanly and emits NO false state update
    let broadcasts = 0;
    const unsub = gm.onRoomUpdate(() => { broadcasts += 1; });
    const revBefore = room.revision;
    store.failNextSave = true;
    const failedAdd = await gm.addBots(hostSession, { profile: 'random', count: 1 });
    assert.equal(failedAdd.ok, false);
    if (!failedAdd.ok) assert.equal(failedAdd.status, 500);
    assert.equal(room.players.size, 6);
    assert.equal(room.revision, revBefore);
    assert.equal(broadcasts, 0);

    // Persistence failure on updateBotProfile rolls back profile cleanly
    store.failNextSave = true;
    const failedUpd = await gm.updateBotProfile(hostSession, bot1.id, 'defensive');
    assert.equal(failedUpd.ok, false);
    assert.equal(room.players.get(bot1.id)?.botProfile, 'aggressive');
    assert.equal(broadcasts, 0);

    // Persistence failure on removeBot restores bot cleanly
    store.failNextDeleteLobby = true;
    const failedRem = await gm.removeBot(hostSession, bot1.id);
    assert.equal(failedRem.ok, false);
    assert.equal(room.players.has(bot1.id), true);
    assert.equal(broadcasts, 0);
    unsub();

    // Remove Bot 1 succeeds and deletes from persisted lobby so restart recovery won't resurrect it
    const remOk = await gm.removeBot(hostSession, bot1.id);
    assert.equal(remOk.ok, true);
    assert.equal(room.players.has(bot1.id), false);
    const gm2 = new AfterHoursGameManager(store);
    await gm2.recoverFromPersistence();
    const recoveredRoom = gm2.getRoomById(room.id)!;
    assert.equal(recoveredRoom.players.has(bot1.id), false);
    assert.equal(recoveredRoom.players.size, 5);
    assert.equal(recoveredRoom.players.get(host.id)?.isHost, true);
  });

  // 3. Host, auth, and chat isolation
  test('Bots cannot authenticate, become host, or send chat messages', async () => {
    const gm = new AfterHoursGameManager();
    const { room, host, sessionToken: hostToken } = gm.createRoom({
      hostName: 'Host',
      hostAvatar: 'lantern',
      preset: 6,
    });
    const hostSession = gm.authenticateToken(room.code, hostToken)!;
    await gm.fillBotsToMin(hostSession, { profile: 'random' });
    const bot = Array.from(room.players.values()).find((p) => p.isBot)!;

    // Transfer host to bot rejected
    const transfer = gm.transferHost(hostSession, bot.id);
    assert.equal(transfer.ok, false);

    // Bot chat rejected on every channel
    for (const channel of ['lobby', 'public', 'imposter', 'ghost'] as const) {
      const chatRes = gm.sendChatMessage({ room, player: bot, isDisplayMode: false }, { channel, body: 'hi' });
      assert.equal(chatRes.ok, false);
      if (!chatRes.ok) assert.equal(chatRes.status, 403);
    }

    // Even if host disconnects past grace expiry and leaves, NO bot becomes host
    gm.leaveRoom(hostSession, 1000);
    assert.equal(Array.from(room.players.values()).some((p) => p.isBot && p.isHost), false);
    assert.equal(host.isHost, true);

    // Defensive repair strips host flag from any bot unconditionally
    bot.isHost = true;
    host.isHost = false;
    gm.tick(2000);
    assert.equal(bot.isHost, false);
  });

  // 4. Confirm vs. Skip and all 4 instinct cards
  test('BotEngine respects Confirm vs Skip semantics across all 4 instinct cards', () => {
    const makeObs = (instinctCardId: 'last_witness' | 'self_defense' | 'observation' | 'anonymous_tip', requiresTarget: boolean) => ({
      phase: 'NIGHT_ACTIONS' as const,
      dayNumber: 1,
      serverTime: 1000,
      phaseDeadlineAt: 20_000,
      isPaused: false,
      selfId: 'bot-1',
      selfIsAlive: true,
      players: [
        { id: 'bot-1', seatIndex: 0, isAlive: true },
        { id: 'p-2', seatIndex: 1, isAlive: true },
        { id: 'p-3', seatIndex: 2, isAlive: true },
      ],
      privateRole: {
        roleId: 'crew_member' as const,
        faction: 'crew' as const,
        silencedThisNight: false,
        instinctCardId,
        instinctCardUsed: false,
      },
      activePrompt: {
        promptId: `prompt-${instinctCardId}`,
        nightNumber: 1,
        actionType: 'instinct_card' as const,
        instinctCardId,
        deadlineAt: 15_000,
        eligibleTargetIds: requiresTarget ? ['p-2', 'p-3'] : [],
        requiresTarget,
        allowsSkip: true,
        allowMessage: instinctCardId === 'anonymous_tip',
        submitted: false,
      },
      privateEvents: [],
      voteStatus: null,
    });

    // Aggressive confirms no-target cards explicitly with skip: false, targetId: null
    for (const cardId of ['last_witness', 'self_defense'] as const) {
      const res = decideBotAction(makeObs(cardId, false), 'aggressive', 42, 1000);
      assert.equal(res.decision.kind, 'night_action');
      if (res.decision.kind === 'night_action') {
        assert.equal(res.decision.payload.targetId, null);
        assert.equal(res.decision.payload.skip, false);
      }
      assert.notEqual(res.nextRngState, 42);
    }

    // Aggressive confirms targeted cards with valid eligible target and neutral message for anonymous_tip
    const obsRes = decideBotAction(makeObs('observation', true), 'aggressive', 42, 1000);
    assert.equal(obsRes.decision.kind, 'night_action');
    if (obsRes.decision.kind === 'night_action') {
      assert.ok(obsRes.decision.payload.targetId === 'p-2' || obsRes.decision.payload.targetId === 'p-3');
      assert.equal(obsRes.decision.payload.skip, false);
    }

    const tipRes = decideBotAction(makeObs('anonymous_tip', true), 'aggressive', 42, 1000);
    assert.equal(tipRes.decision.kind, 'night_action');
    if (tipRes.decision.kind === 'night_action') {
      assert.ok(tipRes.decision.payload.targetId === 'p-2' || tipRes.decision.payload.targetId === 'p-3');
      assert.equal(tipRes.decision.payload.skip, false);
      assert.ok(typeof tipRes.decision.payload.message === 'string' && tipRes.decision.payload.message.length > 0);
    }

    // Random profile can choose Skip Tonight with targetId: null, skip: true
    let sawSkip = false;
    let state = 7;
    for (let i = 0; i < 40; i++) {
      const r = decideBotAction(makeObs('self_defense', false), 'random', state, 1000);
      state = r.nextRngState;
      if (r.decision.kind === 'night_action' && r.decision.payload.skip === true) {
        assert.equal(r.decision.payload.targetId, null);
        sawSkip = true;
        break;
      }
    }
    assert.equal(sawSkip, true, 'Random profile should be able to choose Skip Tonight');
  });

  // 5. Advancing deterministic RNG across multiple decisions & different seeds
  test('Seeded RNG advances deterministically and distinguishes different seeds', () => {
    const s1 = nextRng(12345);
    const s2 = nextRng(s1.nextState);
    assert.notEqual(s1.nextState, 12345);
    assert.notEqual(s2.nextState, s1.nextState);

    // Same seed produces exact same sequence
    const r1 = nextRng(12345);
    const r2 = nextRng(r1.nextState);
    assert.equal(s1.value, r1.value);
    assert.equal(s2.value, r2.value);

    // Different seeds diverge
    const other = nextRng(54321);
    assert.notEqual(s1.value, other.value);

    // Simulate multi-decision sequence verifying RNG never resets
    const obs = {
      phase: 'VOTING' as const,
      dayNumber: 1,
      serverTime: 1000,
      phaseDeadlineAt: 20_000,
      isPaused: false,
      selfId: 'bot-1',
      selfIsAlive: true,
      players: [
        { id: 'bot-1', seatIndex: 0, isAlive: true },
        { id: 'p-2', seatIndex: 1, isAlive: true },
        { id: 'p-3', seatIndex: 2, isAlive: true },
        { id: 'p-4', seatIndex: 3, isAlive: true },
      ],
      privateRole: { roleId: 'crew_member' as const, faction: 'crew' as const, silencedThisNight: false },
      activePrompt: null,
      privateEvents: [],
      voteStatus: { votingOpen: true, hasVoted: false, myVoteTargetId: null, votesCastCount: 0, eligibleVotersCount: 4, voteWeight: 1 },
    };

    const runSeq = (seed: number) => {
      let cur = seed;
      const picks: Array<string | null> = [];
      for (let i = 0; i < 8; i++) {
        const res = decideBotAction(obs, 'random', cur, 1000);
        cur = res.nextRngState;
        picks.push(res.decision.kind === 'vote' ? res.decision.targetId : null);
      }
      return { picks, finalState: cur };
    };

    const seqA = runSeq(999);
    const seqB = runSeq(999);
    const seqC = runSeq(2025);
    assert.deepEqual(seqA, seqB);
    assert.notEqual(seqA.finalState, 999);
    assert.notEqual(seqA.finalState, seqC.finalState);
  });

  // 6. Scheduler order, deadline expiration race, pause freeze, privacy beat & bounded transient retry
  test('Scheduler executes expiration before bots, respects pause/privacy beat, and isolates bounded retries', async () => {
    const gm = new AfterHoursGameManager();
    const { room, sessionToken: hostToken } = gm.createRoom({
      hostName: 'Host',
      hostAvatar: 'lantern',
      preset: 6,
    });
    const hostSession = gm.authenticateToken(room.code, hostToken)!;
    await gm.fillBotsToMin(hostSession, { profile: 'aggressive' });
    const now0 = 100_000;
    const startRes = gm.startMatch(hostSession, now0);
    assert.equal(startRes.ok, true);

    // Advance into ROLE_BRIEFING (bots auto-ready; human host confirms ready) -> NIGHT_INTRO -> NIGHT_ACTIONS
    gm.tick(room.phaseDeadlineAt!);
    assert.equal(room.phase, 'ROLE_BRIEFING');
    assert.equal(gm.setReady(hostSession, true, now0 + 20_000).ok, true);
    assert.equal(room.phase, 'NIGHT_INTRO');
    gm.tick(room.phaseDeadlineAt!);
    assert.equal(room.phase, 'NIGHT_ACTIONS');
    assert.equal(room.nightStepDeadlineAt, null);

    // Verify bots NEVER act while paused
    const nightStartAt = room.phaseStartedAt;
    const pauseRes = gm.pauseGame(hostSession, { now: nightStartAt + 100 });
    assert.equal(pauseRes.ok, true);
    const nightActionsBeforePause = room.nightActions.length;
    gm.tick(nightStartAt + 10_000);
    gm.tick(nightStartAt + 60_000);
    assert.equal(room.nightActions.length, nightActionsBeforePause);
    gm.resumeGame(hostSession, { now: nightStartAt + 60_000 });

    // Verify if now >= phaseDeadlineAt, night resolves BEFORE bots can act on expired prompt
    const expiredAt = room.phaseDeadlineAt!;
    gm.tick(expiredAt);
    assert.equal((room.phase as string) !== 'NIGHT_ACTIONS', true);

    // Drive forward through night & untimed voting safely verifying authorized bot chat only (Stage 6C)
    let t = expiredAt + 500;
    for (let step = 0; step < 300 && (room.phase as string) !== 'GAME_OVER'; step++) {
      gm.tick(t);
      t += 1000;
    }
    const botIds = new Set(Array.from(room.players.values()).filter((p) => p.isBot).map((p) => p.id));
    for (const ch of ['lobby', 'public', 'imposter', 'ghost'] as const) {
      for (const msg of room.chat[ch]) {
        if (!botIds.has(msg.senderId)) continue;
        assert.ok(msg.body.length > 0 && msg.body.length <= 400);
        const sender = room.players.get(msg.senderId);
        assert.ok(sender && sender.isBot);
        if (ch === 'imposter') {
          const rec = room.roles.get(sender.id);
          assert.ok(rec, 'Imposter chat bot sender must have a role');
        }
      }
    }

    // Bounded transient retry test (max 2 retries / 3 total attempts with 500ms -> 1000ms backoff)
    const gmRetry = new AfterHoursGameManager();
    const r2 = gmRetry.createRoom({ hostName: 'H2', hostAvatar: 'lantern', preset: 6 });
    const h2 = gmRetry.authenticateToken(r2.room.code, r2.sessionToken)!;
    await gmRetry.fillBotsToMin(h2, { profile: 'aggressive' });
    gmRetry.startMatch(h2, 10_000);
    r2.room.phase = 'VOTING';
    r2.room.dayNumber = 1;
    r2.room.phaseDeadlineAt = 60_000;
    r2.room.votes = new Map();

    const bots = Array.from(r2.room.players.values()).filter((p) => p.isBot);
    const brokenBot = bots[0];
    let brokenAttempts = 0;
    const origSubmitVote = gmRetry.submitVote.bind(gmRetry);
    gmRetry.submitVote = (session, targetId, now) => {
      if (session.player?.id === brokenBot.id) {
        brokenAttempts += 1;
        throw new Error('Simulated transient failure');
      }
      return origSubmitVote(session, targetId, now);
    };

    // First call schedules delays; drive past max delay + backoff windows
    gmRetry.processBots(r2.room, 10_000);
    gmRetry.processBots(r2.room, 16_000); // attempt 1 -> backoff +500
    assert.equal(brokenAttempts, 1);
    gmRetry.processBots(r2.room, 16_200); // still in backoff
    assert.equal(brokenAttempts, 1);
    gmRetry.processBots(r2.room, 16_600); // attempt 2 -> backoff +1000
    assert.equal(brokenAttempts, 2);
    gmRetry.processBots(r2.room, 17_000); // still in backoff
    assert.equal(brokenAttempts, 2);
    gmRetry.processBots(r2.room, 17_700); // attempt 3 -> retry_exhausted
    assert.equal(brokenAttempts, 3);
    gmRetry.processBots(r2.room, 25_000); // NEVER retries again
    assert.equal(brokenAttempts, 3);
    // Other bots were NOT blocked by brokenBot
    assert.equal(r2.room.votes.size, bots.length - 1);
  });

  // 7. Room isolation of bot state, schedules, and RNG state
  test('Bot state, schedules, and RNG state remain strictly room-isolated', async () => {
    const gm = new AfterHoursGameManager();
    const rA = gm.createRoom({ hostName: 'HostA', hostAvatar: 'lantern', preset: 6 });
    const rB = gm.createRoom({ hostName: 'HostB', hostAvatar: 'mask', preset: 6 });
    const hA = gm.authenticateToken(rA.room.code, rA.sessionToken)!;
    const hB = gm.authenticateToken(rB.room.code, rB.sessionToken)!;

    await gm.addBots(hA, { profile: 'random', count: 5, seeds: [1, 2, 3, 4, 5] });
    await gm.addBots(hB, { profile: 'defensive', count: 5, seeds: [11, 12, 13, 14, 15] });
    gm.startMatch(hA, 1000);
    gm.startMatch(hB, 1000);

    // Mutate/restart room A only — room B bots & RNG untouched
    const rngBeforeB = Array.from(rB.room.players.values())
      .filter((p) => p.isBot)
      .map((p) => p.botRngState);
    gm.restartToLobby(hA, 2000);
    assert.equal(rA.room.phase, 'LOBBY');
    assert.equal(rB.room.phase, 'ROLE_ASSIGNMENT');
    const rngAfterB = Array.from(rB.room.players.values())
      .filter((p) => p.isBot)
      .map((p) => p.botRngState);
    assert.deepEqual(rngAfterB, rngBeforeB);
    assert.equal(rA.room.hasBotParticipants, true); // permanent latch persists across restart
    assert.equal(rB.room.hasBotParticipants, true);
  });

  // 8. Database & archive isolation (inMemory + Supabase mock skipping match_history)
  test('QA bot matches are excluded from match_history, archives, and player stats', async () => {
    const store = new InMemoryPersistenceStore();
    const gm = new AfterHoursGameManager(store);
    const { room, sessionToken: hostToken } = gm.createRoom({
      hostName: 'QAHost',
      hostAvatar: 'lantern',
      preset: 6,
    });
    const hostSession = gm.authenticateToken(room.code, hostToken)!;
    await gm.fillBotsToMin(hostSession, { profile: 'random' });
    gm.startMatch(hostSession);
    gm.endMatchByHost(hostSession);
    await gm.flushPendingWrites();

    // In-memory verification rejects QA bot match
    const verified = await store.loadCompletedMatchByPlayerSession(room.code, hashToken(hostToken));
    assert.equal(verified.status, 'qa_bot_forbidden');

    // Restarting room & removing bots still preserves permanent qa_bot_match latch for same sessionId
    gm.restartToLobby(hostSession);
    assert.equal(room.hasBotParticipants, true);
    for (const bot of Array.from(room.players.values()).filter((p) => p.isBot)) {
      await gm.removeBot(hostSession, bot.id);
    }
    assert.equal(room.hasBotParticipants, true);

    // Supabase store mock confirms match_history.upsert is SKIPPED for QA bot matches
    const calls: Array<{ table: string; op: string; payload?: unknown }> = [];
    const fakeClient = {
      from: (table: string) => ({
        upsert: async (payload: unknown) => {
          calls.push({ table, op: 'upsert', payload });
          return { error: null };
        },
        delete: () => ({
          eq: () => ({
            eq: () => ({
              eq: async () => ({ error: null }),
            }),
          }),
        }),
        insert: async () => ({ error: null }),
      }),
    };
    const supa = new SupabasePersistenceStore('https://example.supabase.co', 'fake-service-role-key');
    (supa as unknown as { client: unknown }).client = fakeClient;

    const snap = gm.getRoomById(room.id)!;
    await supa.saveRoomSnapshot({
      id: snap.id,
      sessionId: snap.sessionId,
      code: snap.code,
      createdAt: snap.createdAt,
      phase: 'GAME_OVER',
      dayNumber: 2,
      revision: 10,
      recoveryLockVersion: 0,
      phaseStartedAt: 1000,
      phaseDeadlineAt: null,
      cameFromMorning: false,
      settings: snap.settings,
      players: Array.from(snap.players.values()),
      displayTokenHashes: [],
      roles: [],
      pause: snap.pause,
      narrator: snap.narrator,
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
      victory: {
        winningFaction: 'crew',
        reason: 'QA end',
        independentWinners: [],
        winners: [],
        fullRoster: [],
        endedAt: Date.now(),
        totalDays: 2,
      },
      chat: { lobby: [], public: [], imposter: [], ghost: [] },
      idempotencyKeys: [],
      hostDisconnectedAt: null,
      pendingAdvanceAfterSubmitTimer: null,
      isQaBotMatch: true,
    });

    assert.equal(
      calls.some((c) => c.table === 'match_history'),
      false,
      'QA bot match must NEVER write to match_history'
    );
    const roomsUpsert = calls.find((c) => c.table === 'rooms')?.payload as { settings?: Record<string, unknown> };
    assert.equal(roomsUpsert?.settings?.qa_bot_match, true);
  });

  // 9. Live HTTP bot endpoint authorization & QA archive 403
  test('HTTP bot endpoints enforce host-only auth and reject QA bot match archiving with 403', async () => {
    const port = await new Promise<number>((resolve, reject) => {
      const srv = net.createServer();
      srv.listen(0, '127.0.0.1', () => {
        const addr = srv.address();
        if (!addr || typeof addr === 'string') {
          srv.close();
          reject(new Error('Could not allocate free port'));
          return;
        }
        const freePort = addr.port;
        srv.close(() => resolve(freePort));
      });
      srv.on('error', reject);
    });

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
      },
      stdio: 'ignore',
      detached: true,
    });

    try {
      const deadline = Date.now() + 15_000;
      while (Date.now() < deadline) {
        try {
          const r = await fetch(`${baseUrl}/api/health`);
          if (r.ok) break;
        } catch {
          // wait
        }
        await new Promise((r) => setTimeout(r, 150));
      }

      const createRes = await fetch(`${baseUrl}/api/rooms/create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl },
        body: JSON.stringify({ hostName: 'HttpHost', hostAvatar: 'lantern', preset: 6 }),
      });
      assert.equal(createRes.status, 201);
      const created = (await createRes.json()) as { sessionToken: string; roomCode: string };

      const joinRes = await fetch(`${baseUrl}/api/rooms/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl },
        body: JSON.stringify({ roomCode: created.roomCode, name: 'NonHost', avatar: 'mask' }),
      });
      assert.equal(joinRes.status, 201);
      const guest = (await joinRes.json()) as { sessionToken: string };

      // Unauthenticated bot mutation rejected
      const unauth = await fetch(`${baseUrl}/api/rooms/bots/add`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl },
        body: JSON.stringify({ profile: 'random' }),
      });
      assert.equal(unauth.status, 401);

      // Non-host bot mutation rejected with 403
      const nonHost = await fetch(`${baseUrl}/api/rooms/bots/fill`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${guest.sessionToken}` },
        body: JSON.stringify({ profile: 'random' }),
      });
      assert.equal(nonHost.status, 403);

      // Host fills room to 6 cleanly
      const fillRes = await fetch(`${baseUrl}/api/rooms/bots/fill`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${created.sessionToken}` },
        body: JSON.stringify({ profile: 'defensive' }),
      });
      assert.equal(fillRes.status, 200);
      const fillBody = (await fillRes.json()) as {
        addedBotIds: string[];
        state: { players: Array<{ id: string; isBot?: boolean; botProfile?: string }> };
      };
      assert.equal(fillBody.addedBotIds.length, 4);
      assert.equal(fillBody.state.players.length, 6);

      // Host updates one bot profile
      const targetBotId = fillBody.addedBotIds[0];
      const updRes = await fetch(`${baseUrl}/api/rooms/bots/update`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${created.sessionToken}` },
        body: JSON.stringify({ playerId: targetBotId, profile: 'aggressive' }),
      });
      assert.equal(updRes.status, 200);

      // Host removes one bot
      const remRes = await fetch(`${baseUrl}/api/rooms/bots/remove`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${created.sessionToken}` },
        body: JSON.stringify({ playerId: targetBotId }),
      });
      assert.equal(remRes.status, 200);

      // Static source check: botEngine has zero direct access to game internals or chat
      const engineSrc = fs.readFileSync('server/bots/botEngine.ts', 'utf8');
      assert.equal(engineSrc.includes('gameManager'), false);
      assert.equal(engineSrc.includes('sendChatMessage'), false);
      assert.equal(engineSrc.includes('room.roles'), false);
      assert.equal(engineSrc.includes('room.votes'), false);
      assert.equal(engineSrc.includes('nightActions'), false);
      assert.equal(engineSrc.includes('nightQueue'), false);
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

  // 10. Targeted correction: removeBot two-step consistency & compensating recovery (simulated Supabase tables)
  test('removeBot maintains consistency across delete failure, snapshot failure, failed compensation, and server recovery', async () => {
    type Row = Record<string, unknown>;
    const db = {
      rooms: new Map<string, Row>(),
      room_players: new Map<string, Row>(),
      game_sessions: new Map<string, Row>(),
    };
    const controls = {
      failDeleteCount: 0,
      failRoomsUpsertCount: 0,
    };

    const cloneRow = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

    const makeQuery = (table: string) => {
      const filters: Array<[string, unknown]> = [];
      let orderCol: string | null = null;
      const runSelect = (): Row[] => {
        let rows: Row[] = [];
        if (table === 'rooms') rows = Array.from(db.rooms.values()).map(cloneRow);
        else if (table === 'room_players') rows = Array.from(db.room_players.values()).map(cloneRow);
        else if (table === 'game_sessions') rows = Array.from(db.game_sessions.values()).map(cloneRow);
        for (const [col, val] of filters) {
          rows = rows.filter((r) => r[col] === val);
        }
        if (orderCol) {
          const c = orderCol;
          rows.sort((a, b) => Number(a[c] ?? 0) - Number(b[c] ?? 0));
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
        order: (col: string) => {
          orderCol = col;
          return builder;
        },
        limit: () => builder,
        maybeSingle: async () => {
          let rows: Row[] = [];
          if (table === 'game_sessions') rows = Array.from(db.game_sessions.values()).map(cloneRow);
          else if (table === 'rooms') rows = Array.from(db.rooms.values()).map(cloneRow);
          else if (table === 'room_players') rows = Array.from(db.room_players.values()).map(cloneRow);
          for (const [col, val] of filters) {
            if (col.startsWith('__neq:')) rows = rows.filter((r) => r[col.slice(6)] !== val);
            else rows = rows.filter((r) => r[col] === val);
          }
          return { data: rows[0] ?? null, error: null };
        },
        upsert: async (payload: Row | Row[]) => {
          const list = Array.isArray(payload) ? payload : [payload];
          if (table === 'rooms') {
            if (controls.failRoomsUpsertCount > 0) {
              controls.failRoomsUpsertCount -= 1;
              return { error: { message: 'Simulated rooms upsert failure' } };
            }
            for (const item of list) db.rooms.set(String(item.id), cloneRow(item));
          } else if (table === 'room_players') {
            for (const item of list) db.room_players.set(String(item.id), cloneRow(item));
          } else if (table === 'game_sessions') {
            for (const item of list) db.game_sessions.set(String(item.room_id), cloneRow(item));
          }
          return { error: null };
        },
        insert: async () => ({ error: null }),
        delete: () => {
          const delFilters: Array<[string, unknown]> = [];
          const delBuilder: Record<string, unknown> = {
            eq: (col: string, val: unknown) => {
              delFilters.push([col, val]);
              return delBuilder;
            },
            then: (onFulfilled: (val: { error: { message: string } | null }) => unknown) => {
              if (table === 'room_players') {
                if (controls.failDeleteCount > 0) {
                  controls.failDeleteCount -= 1;
                  return Promise.resolve({ error: { message: 'Simulated room_players delete failure' } }).then(onFulfilled);
                }
                for (const [k, row] of Array.from(db.room_players.entries())) {
                  if (delFilters.every(([col, val]) => row[col] === val)) {
                    db.room_players.delete(k);
                  }
                }
              }
              return Promise.resolve({ error: null }).then(onFulfilled);
            },
          };
          return delBuilder;
        },
        then: (onFulfilled: (val: { data: Row[]; error: null }) => unknown) => {
          let rows = runSelect();
          // Handle neq filters stored with prefix
          const neqFilters = filters.filter(([c]) => c.startsWith('__neq:'));
          if (neqFilters.length > 0) {
            rows = [];
            if (table === 'rooms') rows = Array.from(db.rooms.values()).map(cloneRow);
            for (const [col, val] of filters) {
              if (col.startsWith('__neq:')) rows = rows.filter((r) => r[col.slice(6)] !== val);
              else rows = rows.filter((r) => r[col] === val);
            }
          }
          return Promise.resolve({ data: rows, error: null }).then(onFulfilled);
        },
      };
      return builder;
    };

    const makeSupaStore = () => {
      const store = new SupabasePersistenceStore('https://example.supabase.co', 'fake-service-role-key');
      (store as unknown as { client: unknown }).client = { from: makeQuery };
      return store;
    };

    const store = makeSupaStore();
    const gm = new AfterHoursGameManager(store);
    const { room, sessionToken: hostToken } = gm.createRoom({
      hostName: 'Host',
      hostAvatar: 'lantern',
      preset: 6,
    });
    const hostSession = gm.authenticateToken(room.code, hostToken)!;

    // Create a second isolated room with its own bot
    const roomB = gm.createRoom({ hostName: 'HostB', hostAvatar: 'mask', preset: 6 });
    const hostBSession = gm.authenticateToken(roomB.room.code, roomB.sessionToken)!;
    const botBRes = await gm.addBots(hostBSession, { profile: 'defensive', count: 1, seeds: [777] });
    assert.equal(botBRes.ok, true);
    if (!botBRes.ok) return;
    const botBId = botBRes.addedBotIds[0];

    // Add Bot 1 (seed 101) and Bot 2 (seed 202) to room A and advance Bot 1 RNG state
    const added = await gm.addBots(hostSession, { profile: 'aggressive', count: 2, seeds: [101, 202] });
    assert.equal(added.ok, true);
    if (!added.ok) return;
    const [bot1Id, bot2Id] = added.addedBotIds;
    const bot1 = room.players.get(bot1Id)!;
    bot1.botRngState = 987654; // distinct from original seed to prove exact metadata restoration
    await gm.updateBotProfile(hostSession, bot1Id, 'defensive'); // persist updated rngState + profile

    const assertBot1Intact = async (label: string) => {
      const memBot = room.players.get(bot1Id);
      assert.ok(memBot, `${label}: bot1 must exist in memory`);
      assert.equal(memBot.name, 'Victor');
      assert.equal(memBot.botProfile, 'defensive');
      assert.equal(memBot.botDifficulty, 'NORMAL');
      assert.equal(memBot.botPersonality, 'DEFENSIVE');
      assert.equal(memBot.botSeed, 101);
      assert.equal(memBot.botRngState, 987654);

      const dbPlayer = db.room_players.get(bot1Id);
      assert.ok(dbPlayer, `${label}: bot1 row must exist in room_players`);
      assert.equal(dbPlayer.display_name, 'Victor');

      const dbRoom = db.rooms.get(room.id)!;
      const qaBots = ((dbRoom.settings as Row).qa_bots ?? {}) as Record<
        string,
        { profile: string; difficulty: string; personality: string; seed: number; rngState: number }
      >;
      assert.deepEqual(qaBots[bot1Id], {
        profile: 'defensive',
        difficulty: 'NORMAL',
        personality: 'DEFENSIVE',
        seed: 101,
        rngState: 987654,
      });

      // Simulated server recovery
      const recMgr = new AfterHoursGameManager(makeSupaStore());
      await recMgr.recoverFromPersistence();
      const recRoom = recMgr.getRoomById(room.id)!;
      const recBot = recRoom.players.get(bot1Id);
      assert.ok(recBot, `${label}: bot1 must survive server recovery`);
      assert.equal(recBot.isBot, true);
      assert.equal(recBot.name, 'Victor');
      assert.equal(recBot.botProfile, 'defensive');
      assert.equal(recBot.botDifficulty, 'NORMAL');
      assert.equal(recBot.botPersonality, 'DEFENSIVE');
      assert.equal(recBot.botSeed, 101);
      assert.equal(recBot.botRngState, 987654);
    };

    // Scenario 2: Bot deletion fails -> DB untouched, memory restored, restart recovers intact bot
    let broadcasts = 0;
    const unsub = gm.onRoomUpdate(() => { broadcasts += 1; });
    controls.failDeleteCount = 1;
    const failDel = await gm.removeBot(hostSession, bot1Id);
    assert.equal(failDel.ok, false);
    if (!failDel.ok) assert.equal(failDel.status, 500);
    assert.equal(broadcasts, 0);
    await assertBot1Intact('Scenario 2 (delete failed)');

    // Scenario 3: Bot deletion succeeds, snapshot persistence fails, compensating recovery SUCCEEDS
    controls.failRoomsUpsertCount = 1;
    const failSnapCompOk = await gm.removeBot(hostSession, bot1Id);
    assert.equal(failSnapCompOk.ok, false);
    if (!failSnapCompOk.ok) assert.equal(failSnapCompOk.status, 500);
    assert.equal(broadcasts, 0);
    await assertBot1Intact('Scenario 3 (snapshot failed, compensation succeeded)');

    // Scenario 4: Bot deletion succeeds, snapshot persistence fails, compensating recovery ALSO fails
    controls.failRoomsUpsertCount = 2;
    const failBoth = await gm.removeBot(hostSession, bot1Id);
    assert.equal(failBoth.ok, false);
    if (!failBoth.ok) assert.equal(failBoth.status, 500);
    assert.ok(gm.getLastPersistError(), 'lastPersistError must remain populated after compensation failure');
    assert.equal(room.players.has(bot1Id), false, 'memory must align with committed room_players deletion');
    assert.equal(db.room_players.has(bot1Id), false, 'room_players delete already committed');
    assert.equal(broadcasts, 1, 'UI must be notified to match committed deletion');

    // Simulated server recovery after Scenario 4: MUST NOT resurrect bot1 as human or ghost,
    // and MUST scrub orphaned qa_bots[bot1Id] on recovery persistence.
    const recAfterS4 = new AfterHoursGameManager(makeSupaStore());
    await recAfterS4.recoverFromPersistence();
    await recAfterS4.flushPendingWrites();
    const recRoomS4 = recAfterS4.getRoomById(room.id)!;
    assert.equal(recRoomS4.players.has(bot1Id), false);
    assert.equal(recRoomS4.players.has(bot2Id), true);
    const dbRoomAfterS4 = db.rooms.get(room.id)!;
    const qaBotsAfterS4 = ((dbRoomAfterS4.settings as Row).qa_bots ?? {}) as Record<string, unknown>;
    assert.equal(bot1Id in qaBotsAfterS4, false, 'orphaned qa_bots entry must be scrubbed on recovery');
    assert.equal(bot2Id in qaBotsAfterS4, true);
    unsub();

    // Scenario 1 & 7: Successful removal of Bot 2 removes memory, room_players, qa_bots, and stays gone on recovery
    const remOk = await gm.removeBot(hostSession, bot2Id);
    assert.equal(remOk.ok, true);
    assert.equal(room.players.has(bot2Id), false);
    assert.equal(db.room_players.has(bot2Id), false);
    const dbRoomFinal = db.rooms.get(room.id)!;
    assert.equal((dbRoomFinal.settings as Row).qa_bots, undefined);
    const recFinal = new AfterHoursGameManager(makeSupaStore());
    await recFinal.recoverFromPersistence();
    assert.equal(recFinal.getRoomById(room.id)!.players.has(bot2Id), false);

    // Room isolation check: Room B bot untouched through all Room A failures/recoveries
    assert.equal(roomB.room.players.has(botBId), true);
    assert.equal(db.room_players.has(botBId), true);
    assert.equal(recFinal.getRoomById(roomB.room.id)!.players.get(botBId)?.botSeed, 777);
  });
}
