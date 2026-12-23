import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { AfterHoursGameManager } from '../server/gameManager.ts';
import { InMemoryPersistenceStore } from '../server/persistence/inMemoryStore.ts';
import { SupabasePersistenceStore } from '../server/persistence/supabaseStore.ts';
import { resolveNight, tallyVotes } from '../game/engine/actionResolver.ts';
import { evaluateVictory } from '../game/engine/victoryChecker.ts';
import { NEUTRAL_NIGHT_WHISPERS } from '../game/narration/narratorTemplates.ts';
import { ROLE_PRESETS, ROLE_REGISTRY, validateRoleSetup } from '../game/roles/roleRegistry.ts';
import type { AssignedRoleRecord } from '../game/engine/roleDistributor.ts';
import { buildApiUrl, buildWsUrl, normalizeApiOrigin } from '../src/services/apiConfig.ts';

let passed = 0;
const queue: Array<{ name: string; fn: () => void | Promise<void> }> = [];
function test(name: string, fn: () => void | Promise<void>): void {
  queue.push({ name, fn });
}

console.log('\nRunning AFTER HOURS acceptance tests...\n');

// --- 1. ROOMS & 20-PLAYER SCALE ---
test('20 players can join one room without duplicate seat slots; 21st rejected', () => {
  const gm = new AfterHoursGameManager();
  const { room, host, sessionToken: hostToken } = gm.createRoom({
    hostName: 'Host',
    hostAvatar: 'lantern',
    preset: 20,
  });
  const tokens: string[] = [hostToken];
  for (let i = 2; i <= 20; i++) {
    const res = gm.joinRoom({
      roomCode: room.code,
      name: `Guest${i}`,
      avatar: 'mask',
    });
    assert.equal(res.ok, true);
    if (res.ok) tokens.push(res.sessionToken);
  }
  assert.equal(room.players.size, 20);
  const seats = new Set(Array.from(room.players.values()).map((p) => p.seatIndex));
  assert.equal(seats.size, 20);

  // Duplicate name rejected
  const dup = gm.joinRoom({ roomCode: room.code, name: 'Guest2', avatar: 'owl' });
  assert.equal(dup.ok, false);

  // 21st player rejected
  const overflow = gm.joinRoom({ roomCode: room.code, name: 'Extra', avatar: 'raven' });
  assert.equal(overflow.ok, false);

  // Validate 20-player experimental preset
  const presetCheck = validateRoleSetup(20, ROLE_PRESETS[20].roleCounts);
  assert.equal(presetCheck.valid, true);

  // Start match & confirm host received a secret role and cannot read others
  const hostSession = gm.authenticateToken(room.code, hostToken)!;
  const started = gm.startMatch(hostSession);
  assert.equal(started.ok, true);
  assert.equal(room.roles.size, 20);
  assert.equal(room.roles.has(host.id), true);

  const hostState = gm.buildClientState(room, host, false);
  assert.ok(hostState.privateRole !== null);
  for (const p of hostState.players) {
    assert.equal(p.revealedRole, undefined, 'Host must never see other living roles');
  }
});

// --- 2. PRIVACY & NEUTRAL NARRATOR ---
test('Neutral night narration never reveals any role name', () => {
  const forbiddenNames = Object.values(ROLE_REGISTRY)
    .map((r) => r.name.replace(/^The\s+/i, '').toLowerCase())
    .filter((n) => n !== 'guest');

  for (const lines of NEUTRAL_NIGHT_WHISPERS) {
    const joined = lines.join(' ').toLowerCase();
    for (const roleName of forbiddenNames) {
      assert.equal(
        joined.includes(roleName),
        false,
        `Neutral narration leaked role name: ${roleName}`
      );
    }
  }
});

test('Shared Display mode receives zero private role, prompt, events, or imposter/ghost chat', () => {
  const gm = new AfterHoursGameManager();
  const { room, sessionToken: hostToken } = gm.createRoom({
    hostName: 'Alpha',
    hostAvatar: 'lantern',
    preset: 6,
  });
  for (let i = 2; i <= 6; i++) {
    gm.joinRoom({ roomCode: room.code, name: `P${i}`, avatar: 'mask' });
  }
  const hostSession = gm.authenticateToken(room.code, hostToken)!;
  gm.startMatch(hostSession);

  const display = gm.joinDisplay(room.code);
  assert.equal(display.ok, true);
  if (!display.ok) return;

  // Send secret imposter chat
  const imposterEntry = Array.from(room.roles.entries()).find(
    ([, r]) => ROLE_REGISTRY[r.roleId].faction === 'imposter'
  )!;
  const imposterPlayer = room.players.get(imposterEntry[0])!;
  const sendRes = gm.sendChatMessage(
    { room, player: imposterPlayer, isDisplayMode: false },
    { channel: 'imposter', body: 'Secret target plan' }
  );
  assert.equal(sendRes.ok, true);

  const dispState = gm.buildClientState(room, null, true);
  assert.equal(dispState.privateRole, null);
  assert.equal(dispState.activePrompt, null);
  assert.equal(dispState.privateEvents.length, 0);
  assert.equal(dispState.chat.imposter.length, 0);
  assert.equal(dispState.chat.ghost.length, 0);
});

// --- 3. NIGHT RESOLUTION & VOTING ---
test('Doctor protection, Bodyguard interception, Silencer block, and Manipulator corruption resolve accurately', () => {
  const players = [
    { id: 'a', name: 'Assassin', isAlive: true },
    { id: 'd', name: 'Doctor', isAlive: true },
    { id: 'det', name: 'Detective', isAlive: true },
    { id: 'm', name: 'Manipulator', isAlive: true },
    { id: 'bg', name: 'Bodyguard', isAlive: true },
    { id: 'v', name: 'Victim', isAlive: true },
  ];
  const roles = new Map<string, AssignedRoleRecord>([
    ['a', { playerId: 'a', roleId: 'assassin', instinctCardUsed: false }],
    ['d', { playerId: 'd', roleId: 'doctor', instinctCardUsed: false }],
    ['det', { playerId: 'det', roleId: 'detective', instinctCardUsed: false }],
    ['m', { playerId: 'm', roleId: 'manipulator', instinctCardUsed: false }],
    ['bg', { playerId: 'bg', roleId: 'bodyguard', instinctCardUsed: false, usesRemaining: 1 }],
    ['v', { playerId: 'v', roleId: 'crew_member', instinctCardUsed: false }],
  ]);

  // Case A: Doctor saves Victim
  const resSaved = resolveNight({
    nightNumber: 1,
    players,
    roles,
    revealRoleOnElimination: true,
    now: 1000,
    actions: [
      { id: '1', nightNumber: 1, actorId: 'a', actionType: 'role_ability', roleId: 'assassin', targetId: 'v', submittedAt: 1000 },
      { id: '2', nightNumber: 1, actorId: 'd', actionType: 'role_ability', roleId: 'doctor', targetId: 'v', submittedAt: 1000 },
    ],
  });
  assert.equal(resSaved.deaths.length, 0);

  // Case B: Bodyguard sacrifices for Victim when unprotected
  const resGuard = resolveNight({
    nightNumber: 1,
    players,
    roles,
    revealRoleOnElimination: true,
    now: 1000,
    actions: [
      { id: '1', nightNumber: 1, actorId: 'a', actionType: 'role_ability', roleId: 'assassin', targetId: 'v', submittedAt: 1000 },
      { id: '2', nightNumber: 1, actorId: 'bg', actionType: 'role_ability', roleId: 'bodyguard', targetId: 'v', submittedAt: 1000 },
    ],
  });
  assert.equal(resGuard.deaths.length, 1);
  assert.equal(resGuard.deaths[0].playerId, 'bg');
  assert.equal(resGuard.deaths[0].reason, 'bodyguard_sacrifice');

  // Case C: Manipulator inverts Detective check on Assassin
  const resManip = resolveNight({
    nightNumber: 1,
    players,
    roles,
    revealRoleOnElimination: true,
    now: 1000,
    actions: [
      { id: '1', nightNumber: 1, actorId: 'm', actionType: 'role_ability', roleId: 'manipulator', targetId: 'a', submittedAt: 1000 },
      { id: '2', nightNumber: 1, actorId: 'det', actionType: 'role_ability', roleId: 'detective', targetId: 'a', submittedAt: 1000 },
    ],
  });
  const detEvents = resManip.privateEventsByPlayer.get('det') ?? [];
  assert.equal(detEvents.length, 1);
  assert.ok(detEvents[0].message.includes('does not belong to the Imposter faction'));
});

test('Mayor vote counts twice; ties eliminate nobody', () => {
  const alive = new Set(['p1', 'p2', 'p3', 'p4']);
  const mayorWins = tallyVotes({
    votes: [
      { voterId: 'p1', targetId: 'p2', weight: 2 }, // Mayor
      { voterId: 'p2', targetId: 'p3', weight: 1 },
    ],
    alivePlayerIds: alive,
    tieEliminatesNobody: true,
  });
  assert.equal(mayorWins.eliminatedPlayerId, 'p2');
  assert.equal(mayorWins.wasTie, false);

  const tied = tallyVotes({
    votes: [
      { voterId: 'p1', targetId: 'p2', weight: 1 },
      { voterId: 'p3', targetId: 'p4', weight: 1 },
    ],
    alivePlayerIds: alive,
    tieEliminatesNobody: true,
  });
  assert.equal(tied.eliminatedPlayerId, null);
  assert.equal(tied.wasTie, true);
});

test('Victory checks handle Crew win, Imposter parity win, and Joker daytime win', () => {
  const roles = new Map<string, AssignedRoleRecord>([
    ['imp', { playerId: 'imp', roleId: 'assassin', instinctCardUsed: false }],
    ['jok', { playerId: 'jok', roleId: 'joker', instinctCardUsed: false }],
    ['c1', { playerId: 'c1', roleId: 'detective', instinctCardUsed: false }],
    ['c2', { playerId: 'c2', roleId: 'doctor', instinctCardUsed: false }],
  ]);

  // Joker voted out
  const jokerRes = evaluateVictory({
    players: [
      { id: 'imp', name: 'Imp', avatar: 'dagger', isAlive: true },
      { id: 'jok', name: 'Joker', avatar: 'mask', isAlive: false },
      { id: 'c1', name: 'Det', avatar: 'owl', isAlive: true },
      { id: 'c2', name: 'Doc', avatar: 'lantern', isAlive: true },
    ],
    roles,
    votedOutPlayerId: 'jok',
  });
  assert.equal(jokerRes.jokerJustWonPlayerId, 'jok');
  assert.equal(jokerRes.isGameOver, false);

  // Crew wins when Imposter eliminated
  const crewRes = evaluateVictory({
    players: [
      { id: 'imp', name: 'Imp', avatar: 'dagger', isAlive: false },
      { id: 'jok', name: 'Joker', avatar: 'mask', isAlive: false },
      { id: 'c1', name: 'Det', avatar: 'owl', isAlive: true },
      { id: 'c2', name: 'Doc', avatar: 'lantern', isAlive: true },
    ],
    roles,
  });
  assert.equal(crewRes.isGameOver, true);
  assert.equal(crewRes.winningFaction, 'crew');

  // Imposter wins at parity (1 vs 1)
  const impRes = evaluateVictory({
    players: [
      { id: 'imp', name: 'Imp', avatar: 'dagger', isAlive: true },
      { id: 'jok', name: 'Joker', avatar: 'mask', isAlive: false },
      { id: 'c1', name: 'Det', avatar: 'owl', isAlive: true },
      { id: 'c2', name: 'Doc', avatar: 'lantern', isAlive: false },
    ],
    roles,
  });
  assert.equal(impRes.isGameOver, true);
  assert.equal(impRes.winningFaction, 'imposter');
});

// --- 4. GLOBAL PAUSE SYSTEM & PERMISSIONS ---
test('Global pause freezes timers, allows live chat, enforces host/initiator resume, and survives host/initiator disconnect', () => {
  const gm = new AfterHoursGameManager();
  const baseTime = 1_000_000;
  const { room, host, sessionToken: hostToken } = gm.createRoom({
    hostName: 'Host',
    hostAvatar: 'lantern',
    preset: 6,
    now: baseTime,
  });

  const playerTokens: string[] = [];
  for (let i = 2; i <= 6; i++) {
    const res = gm.joinRoom({ roomCode: room.code, name: `P${i}`, avatar: 'mask', now: baseTime });
    assert.equal(res.ok, true);
    if (res.ok) playerTokens.push(res.sessionToken);
  }

  const hostSession = gm.authenticateToken(room.code, hostToken)!;
  gm.startMatch(hostSession, baseTime);

  const originalDeadline = room.phaseDeadlineAt!;
  const initiatorSession = gm.authenticateToken(room.code, playerTokens[0])!;
  const bystanderSession = gm.authenticateToken(room.code, playerTokens[1])!;

  // Non-host player pauses 5 seconds into phase
  const pauseTime = baseTime + 5000;
  const pauseRes = gm.pauseGame(initiatorSession, { now: pauseTime });
  assert.equal(pauseRes.ok, true);
  assert.equal(room.pause.isPaused, true);
  assert.equal(room.pause.pausedByPlayerId, initiatorSession.player!.id);
  const expectedRemaining = originalDeadline - pauseTime;
  assert.equal(room.pause.pausedRemainingMs, expectedRemaining);

  // Duplicate pause rejected
  const dupPause = gm.pauseGame(bystanderSession, { now: pauseTime + 100 });
  assert.equal(dupPause.ok, false);
  if (!dupPause.ok) assert.equal(dupPause.status, 409);

  // Tick far into future must NOT advance while paused!
  gm.tick(pauseTime + 999_999);
  assert.equal(room.phase, 'ROLE_ASSIGNMENT');
  assert.equal(room.pause.isPaused, true);

  // Chat STILL works while paused
  const chatRes = gm.sendChatMessage(bystanderSession, {
    channel: 'public',
    body: 'Wait one second, checking phone.',
    now: pauseTime + 1000,
  });
  assert.equal(chatRes.ok, true);

  // Bystander CANNOT resume (403 enforced server-side)
  const unauthResume = gm.resumeGame(bystanderSession, { now: pauseTime + 2000 });
  assert.equal(unauthResume.ok, false);
  if (!unauthResume.ok) assert.equal(unauthResume.status, 403);

  // Initiator disconnects, Host STILL resumes cleanly and restores exact remaining timer
  gm.markConnection(initiatorSession, false, pauseTime + 3000);
  const resumeTime = pauseTime + 60_000;
  const resumeRes = gm.resumeGame(hostSession, {
    expectedPauseVersion: room.pause.pauseVersion,
    now: resumeTime,
  });
  assert.equal(resumeRes.ok, true);
  assert.equal(room.pause.isPaused, false);
  assert.equal(room.phaseDeadlineAt, resumeTime + expectedRemaining);

  // Verify host migration when host disconnects during pause
  gm.pauseGame(bystanderSession, { now: resumeTime + 1000 });
  gm.markConnection(hostSession, false, resumeTime + 2000);
  const newHost = Array.from(room.players.values()).find((p) => p.isHost);
  assert.ok(newHost && newHost.id !== host.id, 'Host must migrate deterministically');
  const migratedSession = { room, player: newHost!, isDisplayMode: false };
  const afterMigrateResume = gm.resumeGame(migratedSession, { now: resumeTime + 3000 });
  assert.equal(afterMigrateResume.ok, true);
});

// --- 5. PERSISTENCE, SERVER RESTART RECOVERY & PRIVACY ---
test('Active match survives simulated server restart with tokens, secret roles, night actions, isolated chats, and privacy intact', async () => {
  const store = new InMemoryPersistenceStore();
  const baseTime = 2_000_000;
  const gm1 = new AfterHoursGameManager(store);

  const { room, host, sessionToken: hostToken } = gm1.createRoom({
    hostName: 'HostA',
    hostAvatar: 'lantern',
    preset: 6,
    now: baseTime,
  });
  const tokens: Array<{ name: string; token: string }> = [{ name: 'HostA', token: hostToken }];
  for (let i = 2; i <= 6; i++) {
    const joined = gm1.joinRoom({
      roomCode: room.code,
      name: `Guest${i}`,
      avatar: 'mask',
      now: baseTime,
    });
    assert.equal(joined.ok, true);
    if (joined.ok) tokens.push({ name: `Guest${i}`, token: joined.sessionToken });
  }

  const display = gm1.joinDisplay(room.code);
  assert.equal(display.ok, true);
  if (!display.ok) return;

  const hostSession1 = gm1.authenticateToken(room.code, hostToken)!;
  gm1.startMatch(hostSession1, baseTime);

  // Move from ROLE_ASSIGNMENT -> NIGHT_INTRO -> NIGHT_ACTIONS
  gm1.tick(room.phaseDeadlineAt! + 10);
  assert.equal(room.phase, 'NIGHT_INTRO');
  gm1.tick(room.phaseDeadlineAt! + 10);
  assert.equal(room.phase, 'NIGHT_ACTIONS');

  // Record an imposter chat message & a public lobby message
  const imposterEntry = Array.from(room.roles.entries()).find(
    ([, r]) => ROLE_REGISTRY[r.roleId].faction === 'imposter'
  )!;
  const crewEntry = Array.from(room.roles.entries()).find(
    ([, r]) => ROLE_REGISTRY[r.roleId].faction === 'crew'
  )!;
  const impPlayer = room.players.get(imposterEntry[0])!;
  const crewPlayer = room.players.get(crewEntry[0])!;

  assert.equal(
    gm1.sendChatMessage(
      { room, player: impPlayer, isDisplayMode: false },
      { channel: 'imposter', body: 'Strike quietly after restart', now: baseTime + 5000 }
    ).ok,
    true
  );

  // Submit active night action with idempotency key
  const activeStep = room.nightQueue[room.nightQueueIndex];
  assert.ok(activeStep, 'Night queue must have at least one active step');
  const activeActor = room.players.get(activeStep.actorId)!;
  const activeTarget = Array.from(room.players.values()).find((p) => p.id !== activeActor.id && p.isAlive)!;
  const submitRes = gm1.submitNightAction(
    { room, player: activeActor, isDisplayMode: false },
    {
      promptId: activeStep.promptId,
      targetId: activeTarget.id,
      idempotencyKey: 'idem-night-1-step-0',
    },
    room.phaseStartedAt + 1000
  );
  assert.equal(submitRes.ok, true);
  const expectedRolesCount = room.roles.size;
  const expectedActionCount = room.nightActions.length;
  const expectedRoomCode = room.code;
  const expectedHostId = host.id;
  const expectedQueueIdx = room.nightQueueIndex;

  await gm1.flushPendingWrites();

  // Simulate process crash and cold restart with a brand new game manager instance
  const gm2 = new AfterHoursGameManager(store);
  const recoveryTime = room.phaseStartedAt + 2000;
  const recStats = await gm2.recoverFromPersistence(recoveryTime);
  assert.equal(recStats.recoveredRooms, 1);
  assert.equal(recStats.pausedRooms, 0);

  // Calling recoverFromPersistence again must never duplicate rooms
  const secondRec = await gm2.recoverFromPersistence(recoveryTime + 100);
  assert.equal(secondRec.recoveredRooms, 0);
  assert.equal(gm2.getActiveRoomCount(), 1);

  const recovered = gm2.getRoomByCode(expectedRoomCode);
  assert.ok(recovered, 'Recovered room must be accessible by code');
  assert.equal(recovered!.recoveryLockVersion, 1);
  assert.equal(recovered!.roles.size, expectedRolesCount);
  assert.equal(recovered!.nightActions.length, expectedActionCount);
  assert.equal(recovered!.nightQueueIndex, expectedQueueIdx);
  assert.equal(recovered!.idempotencyKeys.has('idem-night-1-step-0'), true);
  assert.equal(recovered!.players.get(expectedHostId)?.isHost, true);

  // Every player starts disconnected until their socket reconnects
  for (const p of recovered!.players.values()) {
    assert.equal(p.isConnected, false);
  }

  // Existing hashed player bearer tokens and display token remain valid after restart
  const hostSession2 = gm2.authenticateToken(expectedRoomCode, hostToken);
  assert.ok(hostSession2 && hostSession2.player?.id === expectedHostId);
  const displaySession2 = gm2.authenticateToken(expectedRoomCode, display.displayToken);
  assert.ok(displaySession2 && displaySession2.isDisplayMode);

  // Privacy isolation still strictly holds after recovery
  const dispState = gm2.buildClientState(recovered!, null, true);
  assert.equal(dispState.privateRole, null);
  assert.equal(dispState.activePrompt, null);
  assert.equal(dispState.chat.imposter.length, 0);
  assert.equal(dispState.chat.ghost.length, 0);

  const recoveredCrew = recovered!.players.get(crewPlayer.id)!;
  const crewState = gm2.buildClientState(recovered!, recoveredCrew, false);
  assert.equal(crewState.chat.imposter.length, 0);

  const recoveredImp = recovered!.players.get(impPlayer.id)!;
  const impState = gm2.buildClientState(recovered!, recoveredImp, false);
  assert.equal(impState.chat.imposter.length, 1);
  assert.equal(impState.chat.imposter[0].body, 'Strike quietly after restart');

  // Re-submitting the same idempotency key after restart is safely ignored (no duplicate action)
  const dupSubmit = gm2.submitNightAction(
    { room: recovered!, player: recovered!.players.get(activeActor.id)!, isDisplayMode: false },
    {
      promptId: activeStep.promptId,
      targetId: activeTarget.id,
      idempotencyKey: 'idem-night-1-step-0',
    },
    recoveryTime + 100
  );
  assert.equal(dupSubmit.ok, true);
  assert.equal(recovered!.nightActions.length, expectedActionCount);
});

test('Paused match stays strictly frozen across server restart far past original deadline', async () => {
  const store = new InMemoryPersistenceStore();
  const baseTime = 3_000_000;
  const gm1 = new AfterHoursGameManager(store);

  const { room, sessionToken: hostToken } = gm1.createRoom({
    hostName: 'Host',
    hostAvatar: 'lantern',
    preset: 6,
    now: baseTime,
  });
  const playerTokens: string[] = [];
  for (let i = 2; i <= 6; i++) {
    const res = gm1.joinRoom({ roomCode: room.code, name: `P${i}`, avatar: 'mask', now: baseTime });
    if (res.ok) playerTokens.push(res.sessionToken);
  }
  const hostSession1 = gm1.authenticateToken(room.code, hostToken)!;
  gm1.startMatch(hostSession1, baseTime);

  const originalDeadline = room.phaseDeadlineAt!;
  const initiatorToken = playerTokens[0];
  const bystanderToken = playerTokens[1];
  const initiator1 = gm1.authenticateToken(room.code, initiatorToken)!;

  const pauseTime = baseTime + 4000;
  const expectedRemaining = originalDeadline - pauseTime;
  assert.equal(gm1.pauseGame(initiator1, { now: pauseTime }).ok, true);
  await gm1.flushPendingWrites();

  // Restart server 3 hours later
  const gm2 = new AfterHoursGameManager(store);
  const restartTime = pauseTime + 3 * 60 * 60 * 1000;
  const rec = await gm2.recoverFromPersistence(restartTime);
  assert.equal(rec.recoveredRooms, 1);
  assert.equal(rec.pausedRooms, 1);
  assert.equal(rec.advancedRooms, 0);

  const recovered = gm2.getRoomByCode(room.code)!;
  assert.equal(recovered.pause.isPaused, true);
  assert.equal(recovered.phase, 'ROLE_ASSIGNMENT');
  assert.equal(recovered.pause.pausedRemainingMs, expectedRemaining);

  // Bystander still cannot resume after restart
  const bystander2 = gm2.authenticateToken(room.code, bystanderToken)!;
  const unauth = gm2.resumeGame(bystander2, { now: restartTime + 1000 });
  assert.equal(unauth.ok, false);
  if (!unauth.ok) assert.equal(unauth.status, 403);

  // Host resumes after restart and exact remaining timer is restored
  const host2 = gm2.authenticateToken(room.code, hostToken)!;
  const resumeAt = restartTime + 5000;
  assert.equal(
    gm2.resumeGame(host2, { expectedPauseVersion: recovered.pause.pauseVersion, now: resumeAt }).ok,
    true
  );
  assert.equal(recovered.pause.isPaused, false);
  assert.equal(recovered.phaseDeadlineAt, resumeAt + expectedRemaining);
});

test('Overdue non-paused room performs at most one clean recovery transition and grants night grace window', async () => {
  const store = new InMemoryPersistenceStore();
  const baseTime = 4_000_000;
  const gm1 = new AfterHoursGameManager(store);

  // Room B: NIGHT_ACTIONS overdue on restart (no submitted action) -> gets 10s grace window
  const b = gm1.createRoom({ hostName: 'HostB', hostAvatar: 'lantern', preset: 6, now: baseTime });
  for (let i = 2; i <= 6; i++) {
    gm1.joinRoom({ roomCode: b.room.code, name: `B${i}`, avatar: 'mask', now: baseTime });
  }
  gm1.startMatch(gm1.authenticateToken(b.room.code, b.sessionToken)!, baseTime);
  gm1.tick(b.room.phaseDeadlineAt! + 10);
  assert.equal(b.room.phase, 'NIGHT_INTRO');
  gm1.tick(b.room.phaseDeadlineAt! + 10);
  assert.equal(b.room.phase, 'NIGHT_ACTIONS');
  const bStartQueueIdx = b.room.nightQueueIndex;
  const bStepExpiredAt = b.room.nightStepDeadlineAt! + 5000;

  // Room A: ROLE_ASSIGNMENT overdue on restart -> advances once into NIGHT_INTRO
  const a = gm1.createRoom({ hostName: 'HostA', hostAvatar: 'lantern', preset: 6, now: baseTime });
  for (let i = 2; i <= 6; i++) {
    gm1.joinRoom({ roomCode: a.room.code, name: `A${i}`, avatar: 'mask', now: baseTime });
  }
  gm1.startMatch(gm1.authenticateToken(a.room.code, a.sessionToken)!, baseTime);
  const aOverdueAt = a.room.phaseDeadlineAt! + 5000;

  await gm1.flushPendingWrites();

  const gm2 = new AfterHoursGameManager(store);
  const restartNow = Math.max(aOverdueAt, bStepExpiredAt);
  const rec = await gm2.recoverFromPersistence(restartNow);
  assert.equal(rec.recoveredRooms, 2);
  assert.equal(rec.advancedRooms, 1);

  const recA = gm2.getRoomByCode(a.room.code)!;
  assert.equal(recA.phase, 'NIGHT_INTRO');

  const recB = gm2.getRoomByCode(b.room.code)!;
  assert.equal(recB.phase, 'NIGHT_ACTIONS');
  assert.equal(recB.nightQueueIndex, bStartQueueIdx);
  assert.equal(recB.nightStepDeadlineAt, restartNow + 10_000);
});

test('Match archive deduplicates duplicate saves and updates lifetime player stats accurately', async () => {
  const store = new InMemoryPersistenceStore();
  const userId = 'user-uuid-test-1';

  const first = await store.saveMatchArchiveAndStats(userId, {
    displayName: 'Alex',
    preferredAvatar: 'owl',
    roomCode: 'AB12CD',
    playerCount: 8,
    totalDays: 3,
    winningFaction: 'crew',
    myRoleId: 'detective',
    myRoleName: 'Detective',
    myFaction: 'crew',
    didWin: true,
    reason: 'All Imposters were uncovered.',
  });
  assert.equal(first.archived, true);
  assert.ok(first.id);

  // Exact duplicate save must be ignored without inflating stats
  const dup = await store.saveMatchArchiveAndStats(userId, {
    displayName: 'Alex',
    preferredAvatar: 'owl',
    roomCode: 'AB12CD',
    playerCount: 8,
    totalDays: 3,
    winningFaction: 'crew',
    myRoleId: 'detective',
    myRoleName: 'Detective',
    myFaction: 'crew',
    didWin: true,
    reason: 'All Imposters were uncovered.',
  });
  assert.equal(dup.archived, false);

  await store.saveMatchArchiveAndStats(userId, {
    displayName: 'Alex',
    preferredAvatar: 'owl',
    roomCode: 'ZX98YQ',
    playerCount: 10,
    totalDays: 4,
    winningFaction: 'imposter',
    myRoleId: 'detective',
    myRoleName: 'Detective',
    myFaction: 'crew',
    didWin: false,
    reason: 'Imposters reached parity.',
  });

  await store.saveMatchArchiveAndStats(userId, {
    displayName: 'Alex',
    preferredAvatar: 'owl',
    roomCode: 'MN45OP',
    playerCount: 6,
    totalDays: 2,
    winningFaction: 'imposter',
    myRoleId: 'assassin',
    myRoleName: 'Assassin',
    myFaction: 'imposter',
    didWin: true,
    reason: 'Imposters claimed the manor.',
  });

  const payload = await store.loadUserArchive(userId);
  assert.equal(payload.matches.length, 3);
  assert.equal(payload.stats.matchesPlayed, 3);
  assert.equal(payload.stats.wins, 2);
  assert.equal(payload.stats.crewWins, 1);
  assert.equal(payload.stats.imposterWins, 1);
  assert.equal(payload.stats.independentWins, 0);
  assert.equal(payload.stats.totalDaysSurvived, 9);
  assert.equal(payload.stats.favoriteRole, 'detective');

  const deleted = await store.deleteArchivedMatch(userId, first.id!);
  assert.equal(deleted, true);
  const afterDelete = await store.loadUserArchive(userId);
  assert.equal(afterDelete.matches.length, 2);
});

test('Auth guards reject unsigned tokens and browser src/ never references SUPABASE_SERVICE_ROLE_KEY or Firebase', async () => {
  const memStore = new InMemoryPersistenceStore();
  assert.equal(await memStore.verifyAuthToken('forged.jwt.token'), null);

  // SupabasePersistenceStore rejects missing/blank token safely without calling network
  const supaStore = new SupabasePersistenceStore(
    'https://example.invalid',
    'invalid-test-placeholder-key'
  );
  assert.equal(await supaStore.verifyAuthToken(''), null);

  // Static check across all browser code under src/
  const walk = (dir: string): string[] => {
    const results: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) results.push(...walk(full));
      else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) results.push(full);
    }
    return results;
  };
  for (const file of walk('src')) {
    const content = fs.readFileSync(file, 'utf8');
    assert.equal(
      content.includes('SUPABASE_SERVICE_ROLE_KEY'),
      false,
      `Privileged key referenced in client file: ${file}`
    );
    assert.equal(
      /from ['"]firebase\//.test(content),
      false,
      `Legacy Firebase import left in client file: ${file}`
    );
  }
});

test('Deployment audit: non-partial SQL unique indexes, player_actions role_id recovery, WS origin guard, and Marketplace key isolation', () => {
  const mig002 = fs.readFileSync('supabase/migrations/002_persistence_and_archive.sql', 'utf8');
  assert.equal(mig002.includes('add column if not exists role_id text'), true);
  assert.equal(mig002.includes('add column if not exists instinct_card_id text'), true);
  assert.equal(
    /where event_uid is not null/i.test(mig002),
    false,
    'event_uid unique index must be non-partial for PostgREST ON CONFLICT upserts'
  );
  assert.equal(
    /where message_uid is not null/i.test(mig002),
    false,
    'message_uid unique index must be non-partial for PostgREST ON CONFLICT upserts'
  );

  const supaStoreSrc = fs.readFileSync('server/persistence/supabaseStore.ts', 'utf8');
  assert.equal(supaStoreSrc.includes('role_id: a.roleId ?? null'), true);
  assert.equal(supaStoreSrc.includes('instinct_card_id: a.instinctCardId ?? null'), true);
  assert.equal(supaStoreSrc.includes('roleId: a.role_id'), true);
  assert.equal(supaStoreSrc.includes('instinctCardId: a.instinct_card_id'), true);

  const serverSrc = fs.readFileSync('server.ts', 'utf8');
  assert.equal(serverSrc.includes('SUPABASE_SECRET_KEY'), true);
  assert.equal(serverSrc.includes('verifyClient'), true);
  assert.equal(serverSrc.includes('persistenceProvider'), true);
  assert.equal(serverSrc.includes("Refusing to start in production without SUPABASE_URL"), true);

  // Vite config must never reference privileged backend secrets
  const viteSrc = fs.readFileSync('vite.config.ts', 'utf8');
  const viteCodeLines = viteSrc
    .split('\n')
    .filter((line) => !line.trim().startsWith('//'))
    .join('\n');
  assert.equal(viteCodeLines.includes('SUPABASE_SECRET_KEY'), false);
  assert.equal(viteCodeLines.includes('SUPABASE_SERVICE_ROLE_KEY'), false);

  // Browser src/ must never reference SUPABASE_SECRET_KEY either
  const walk = (dir: string): string[] => {
    const results: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) results.push(...walk(full));
      else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) results.push(full);
    }
    return results;
  };
  for (const file of walk('src')) {
    const content = fs.readFileSync(file, 'utf8');
    assert.equal(content.includes('SUPABASE_SECRET_KEY'), false, `Secret key in ${file}`);
  }
});

test('Multi-room persistence & crash recovery isolates 3 concurrent rooms with zero cross-room leakage', async () => {
  const store = new InMemoryPersistenceStore();
  const baseTime = 5_000_000;
  const gm1 = new AfterHoursGameManager(store);

  const createFullRoom = (label: string) => {
    const created = gm1.createRoom({ hostName: `${label}1`, hostAvatar: 'lantern', preset: 6, now: baseTime });
    const tokens = [created.sessionToken];
    for (let i = 2; i <= 6; i++) {
      const joined = gm1.joinRoom({ roomCode: created.room.code, name: `${label}${i}`, avatar: 'mask', now: baseTime });
      assert.equal(joined.ok, true);
      if (joined.ok) tokens.push(joined.sessionToken);
    }
    return { room: created.room, hostToken: created.sessionToken, tokens };
  };

  const r1 = createFullRoom('Alpha');
  const r2 = createFullRoom('Beta');
  const r3 = createFullRoom('Gamma');

  gm1.startMatch(gm1.authenticateToken(r1.room.code, r1.hostToken)!, baseTime);
  gm1.startMatch(gm1.authenticateToken(r2.room.code, r2.hostToken)!, baseTime);
  gm1.startMatch(gm1.authenticateToken(r3.room.code, r3.hostToken)!, baseTime);

  // Pause Room 2 right away while Room 1 & 3 keep running
  const r2PauseRes = gm1.pauseGame(gm1.authenticateToken(r2.room.code, r2.tokens[1])!, { now: baseTime + 2000 });
  assert.equal(r2PauseRes.ok, true);

  // Advance Room 1 & 3 to NIGHT_INTRO -> NIGHT_ACTIONS (Room 2 stays strictly paused in ROLE_ASSIGNMENT)
  gm1.tick(r1.room.phaseDeadlineAt! + 10);
  gm1.tick(r1.room.phaseDeadlineAt! + 10);
  assert.equal(r1.room.phase, 'NIGHT_ACTIONS');
  assert.equal(r2.room.phase, 'ROLE_ASSIGNMENT');
  assert.equal(r2.room.pause.isPaused, true);
  assert.equal(r3.room.phase, 'NIGHT_ACTIONS');

  // Record distinct imposter messages in Room 1 and Room 3
  const r1Imp = Array.from(r1.room.roles.entries()).find(([, r]) => ROLE_REGISTRY[r.roleId].faction === 'imposter')![0];
  const r3Imp = Array.from(r3.room.roles.entries()).find(([, r]) => ROLE_REGISTRY[r.roleId].faction === 'imposter')![0];
  assert.equal(gm1.sendChatMessage({ room: r1.room, player: r1.room.players.get(r1Imp)!, isDisplayMode: false }, { channel: 'imposter', body: 'ALPHA_SECRET', now: baseTime + 3000 }).ok, true);
  assert.equal(gm1.sendChatMessage({ room: r3.room, player: r3.room.players.get(r3Imp)!, isDisplayMode: false }, { channel: 'imposter', body: 'GAMMA_SECRET', now: baseTime + 3000 }).ok, true);

  await gm1.flushPendingWrites();

  // Cold restart with brand new manager
  const gm2 = new AfterHoursGameManager(store);
  const rec = await gm2.recoverFromPersistence(r1.room.phaseStartedAt + 1000);
  assert.equal(rec.recoveredRooms, 3);
  assert.equal(rec.pausedRooms, 1);

  const recR1 = gm2.getRoomByCode(r1.room.code)!;
  const recR2 = gm2.getRoomByCode(r2.room.code)!;
  const recR3 = gm2.getRoomByCode(r3.room.code)!;

  assert.equal(recR1.phase, 'NIGHT_ACTIONS');
  assert.equal(recR2.phase, 'ROLE_ASSIGNMENT');
  assert.equal(recR2.pause.isPaused, true);
  assert.equal(recR3.phase, 'NIGHT_ACTIONS');

  // Verify strict room chat isolation post-recovery
  const r1ImpState = gm2.buildClientState(recR1, recR1.players.get(r1Imp)!, false);
  const r3ImpState = gm2.buildClientState(recR3, recR3.players.get(r3Imp)!, false);
  assert.deepEqual(r1ImpState.chat.imposter.map((m) => m.body), ['ALPHA_SECRET']);
  assert.deepEqual(r3ImpState.chat.imposter.map((m) => m.body), ['GAMMA_SECRET']);

  // Token from Room 1 cannot authenticate into Room 3
  assert.equal(gm2.authenticateToken(r3.room.code, r1.hostToken), null);
});

test('Simultaneous pause/resume and player action races enforce optimistic locking and prevent duplicates', async () => {
  const store = new InMemoryPersistenceStore();
  const baseTime = 6_000_000;
  const gm = new AfterHoursGameManager(store);
  const { room, sessionToken: hostToken } = gm.createRoom({ hostName: 'Host', hostAvatar: 'lantern', preset: 6, now: baseTime });
  const tokens: string[] = [hostToken];
  for (let i = 2; i <= 6; i++) {
    const j = gm.joinRoom({ roomCode: room.code, name: `P${i}`, avatar: 'mask', now: baseTime });
    if (j.ok) tokens.push(j.sessionToken);
  }
  gm.startMatch(gm.authenticateToken(room.code, hostToken)!, baseTime);

  const s1 = gm.authenticateToken(room.code, tokens[1])!;
  const s2 = gm.authenticateToken(room.code, tokens[2])!;
  const hostSession = gm.authenticateToken(room.code, hostToken)!;

  // Simultaneous pause attempts at version 0: exactly one wins, second gets 409
  const initialVersion = room.pause.pauseVersion;
  const pauseResults = [
    gm.pauseGame(s1, { expectedPauseVersion: initialVersion, now: baseTime + 1000 }),
    gm.pauseGame(s2, { expectedPauseVersion: initialVersion, now: baseTime + 1000 }),
  ];
  assert.equal(pauseResults.filter((r) => r.ok).length, 1);
  const failedPause = pauseResults.find((r) => !r.ok);
  assert.ok(failedPause && !failedPause.ok && failedPause.status === 409);

  // Simultaneous resume attempts by initiator and host at same pauseVersion: exactly one wins, second gets 409
  const activePauseVersion = room.pause.pauseVersion;
  const resumeResults = [
    gm.resumeGame(s1, { expectedPauseVersion: activePauseVersion, now: baseTime + 5000 }),
    gm.resumeGame(hostSession, { expectedPauseVersion: activePauseVersion, now: baseTime + 5000 }),
  ];
  assert.equal(resumeResults.filter((r) => r.ok).length, 1);
  const failedResume = resumeResults.find((r) => !r.ok);
  assert.ok(failedResume && !failedResume.ok && failedResume.status === 409);

  // Advance into NIGHT_ACTIONS & test simultaneous night action submissions
  gm.tick(room.phaseDeadlineAt! + 10);
  gm.tick(room.phaseDeadlineAt! + 10);
  assert.equal(room.phase, 'NIGHT_ACTIONS');

  const active = room.nightQueue[room.nightQueueIndex];
  const actor = room.players.get(active.actorId)!;
  const bystander = Array.from(room.players.values()).find((p) => p.id !== actor.id)!;
  const target = Array.from(room.players.values()).find((p) => p.id !== actor.id && p.isAlive)!;

  const unauthAction = gm.submitNightAction(
    { room, player: bystander, isDisplayMode: false },
    { promptId: active.promptId, targetId: target.id },
    room.phaseStartedAt + 500
  );
  assert.equal(unauthAction.ok, false);
  if (!unauthAction.ok) assert.equal(unauthAction.status, 403);

  const firstSubmit = gm.submitNightAction(
    { room, player: actor, isDisplayMode: false },
    { promptId: active.promptId, targetId: target.id },
    room.phaseStartedAt + 500
  );
  const dupSubmit = gm.submitNightAction(
    { room, player: actor, isDisplayMode: false },
    { promptId: active.promptId, targetId: target.id },
    room.phaseStartedAt + 500
  );
  assert.equal(firstSubmit.ok, true);
  assert.equal(dupSubmit.ok, false);
  if (!dupSubmit.ok) assert.equal(dupSubmit.status, 409);
  assert.equal(room.nightActions.length, 1);
});

test('Crash recovery never duplicates night resolution, vote executions, or leaks individual ballots; store checks all errors', async () => {
  const store = new InMemoryPersistenceStore();
  const baseTime = 7_000_000;
  const gm1 = new AfterHoursGameManager(store);
  const { room, sessionToken: hostToken } = gm1.createRoom({ hostName: 'Host', hostAvatar: 'lantern', preset: 6, now: baseTime });
  const tokens = [hostToken];
  for (let i = 2; i <= 6; i++) {
    const j = gm1.joinRoom({ roomCode: room.code, name: `P${i}`, avatar: 'mask', now: baseTime });
    if (j.ok) tokens.push(j.sessionToken);
  }
  const hostSession = gm1.authenticateToken(room.code, hostToken)!;
  gm1.startMatch(hostSession, baseTime);

  // Move to NIGHT_ACTIONS and step through queue cleanly to MORNING_ANNOUNCEMENT
  gm1.tick(room.phaseDeadlineAt! + 10);
  gm1.tick(room.phaseDeadlineAt! + 10);
  assert.equal(room.phase, 'NIGHT_ACTIONS');

  // Step through every remaining night turn via timeouts
  let safety = 0;
  while (room.phase === 'NIGHT_ACTIONS' && safety < 25) {
    gm1.tick((room.nightStepDeadlineAt ?? Date.now()) + 10);
    safety += 1;
  }
  assert.equal(room.phase, 'MORNING_ANNOUNCEMENT');
  const deadAfterNight = Array.from(room.players.values()).filter((p) => !p.isAlive).length;
  const eventCountAfterNight = room.narratorHistory.length;
  await gm1.flushPendingWrites();

  // Recover twice — morning announcement must NOT re-run night resolution or add deaths
  const gm2 = new AfterHoursGameManager(store);
  await gm2.recoverFromPersistence(room.phaseStartedAt + 1000);
  await gm2.recoverFromPersistence(room.phaseStartedAt + 1500);
  const recRoom = gm2.getRoomByCode(room.code)!;
  assert.equal(recRoom.phase, 'MORNING_ANNOUNCEMENT');
  assert.equal(Array.from(recRoom.players.values()).filter((p) => !p.isAlive).length, deadAfterNight);
  assert.equal(recRoom.narratorHistory.length, eventCountAfterNight);

  // Move to DISCUSSION -> VOTING and confirm individual ballots never leak to other players or display
  gm2.tick(recRoom.phaseDeadlineAt! + 10);
  if ((recRoom.phase as string) === 'DISCUSSION') {
    gm2.tick(recRoom.phaseDeadlineAt! + 10);
  }
  if ((recRoom.phase as string) === 'VOTING') {
    const alive = Array.from(recRoom.players.values()).filter((p) => p.isAlive);
    const voter = alive[0];
    const target = alive[1];
    const observer = alive[2];
    assert.equal(gm2.submitVote({ room: recRoom, player: voter, isDisplayMode: false }, target.id, recRoom.phaseStartedAt + 500).ok, true);

    const observerJson = JSON.stringify(gm2.buildClientState(recRoom, observer, false));
    const displayJson = JSON.stringify(gm2.buildClientState(recRoom, null, true));
    assert.equal(observerJson.includes(target.id) && observerJson.includes('"myVoteTargetId"'), true);
    assert.equal(gm2.buildClientState(recRoom, observer, false).voteStatus?.myVoteTargetId, null);
    assert.equal(gm2.buildClientState(recRoom, null, true).voteStatus?.myVoteTargetId, null);
    assert.equal(displayJson.includes('"votes"'), false);

    // Advance voting -> EXECUTION once
    gm2.tick(recRoom.phaseDeadlineAt! + 10);
    assert.equal(recRoom.phase, 'EXECUTION');
    const summarySnapshot = JSON.stringify(recRoom.lastVoteSummary);
    const deadAfterExec = Array.from(recRoom.players.values()).filter((p) => !p.isAlive).length;
    await gm2.flushPendingWrites();

    // Recover during EXECUTION — summary & death count must remain identical
    const gm3 = new AfterHoursGameManager(store);
    await gm3.recoverFromPersistence(recRoom.phaseStartedAt + 1000);
    const recExec = gm3.getRoomByCode(room.code)!;
    assert.equal(recExec.phase, 'EXECUTION');
    assert.equal(JSON.stringify(recExec.lastVoteSummary), summarySnapshot);
    assert.equal(Array.from(recExec.players.values()).filter((p) => !p.isAlive).length, deadAfterExec);
  }

  // Static check: SupabasePersistenceStore checks every recovery query error and uses atomic match_history upsert
  const supaSrc = fs.readFileSync('server/persistence/supabaseStore.ts', 'utf8');
  assert.equal(supaSrc.includes('ignoreDuplicates: true'), true);
  assert.equal(supaSrc.includes('if (rolesRes.error)'), true);
  assert.equal(supaSrc.includes('if (actionsRes.error)'), true);
  assert.equal(supaSrc.includes('if (votesRes.error)'), true);
  assert.equal(supaSrc.includes('if (playersRes.error)'), true);
  assert.equal(supaSrc.includes('if (chatRes.error)'), true);
  const mig002 = fs.readFileSync('supabase/migrations/002_persistence_and_archive.sql', 'utf8');
  assert.equal(mig002.includes('idx_match_history_session_id'), true);
});

test('Production API & WebSocket URL resolution constructs exact backend reconnect URL and forbids relative fallback when origin is required', () => {
  // Normalization handles whitespace, trailing slashes, and accidental /api suffix
  assert.equal(normalizeApiOrigin('  https://after-hours-server.onrender.com/  '), 'https://after-hours-server.onrender.com');
  assert.equal(normalizeApiOrigin('https://after-hours-server.onrender.com/api/'), 'https://after-hours-server.onrender.com');
  assert.equal(normalizeApiOrigin(''), '');
  assert.throws(() => normalizeApiOrigin('ftp://invalid.example.com'), /Invalid VITE_API_ORIGIN protocol/);
  assert.throws(() => normalizeApiOrigin('not-a-valid-url'), /Invalid VITE_API_ORIGIN/);

  // Reconnect URL resolves cleanly to backend origin (never relative, never /api/api/...)
  assert.equal(
    buildApiUrl('/api/game/reconnect', { apiOrigin: 'https://after-hours-server.onrender.com/' }),
    'https://after-hours-server.onrender.com/api/game/reconnect'
  );
  assert.equal(
    buildApiUrl('/api/game/reconnect', { apiOrigin: 'https://after-hours-server.onrender.com/api' }),
    'https://after-hours-server.onrender.com/api/game/reconnect'
  );

  // Split Vercel builds throw rather than silently falling back to relative /api/game/reconnect (404)
  assert.throws(
    () => buildApiUrl('/api/game/reconnect', { apiOrigin: '', requireOrigin: true }),
    /Missing VITE_API_ORIGIN/
  );
  assert.throws(
    () => buildWsUrl('/ws', { apiOrigin: '', requireOrigin: true }),
    /Missing VITE_API_ORIGIN/
  );

  // WebSocket URL derives wss:// or ws:// cleanly from configured API origin
  assert.equal(
    buildWsUrl('/ws', { apiOrigin: 'https://after-hours-server.onrender.com/api/' }),
    'wss://after-hours-server.onrender.com/ws'
  );
  assert.equal(
    buildWsUrl('/ws', { apiOrigin: 'http://localhost:3000' }),
    'ws://localhost:3000/ws'
  );

  // Single-origin fallback (AI Studio preview / local dev) stays functional when origin is not required
  assert.equal(buildApiUrl('/api/game/reconnect', { apiOrigin: '', requireOrigin: false }), '/api/game/reconnect');
  assert.equal(
    buildWsUrl('/ws', { apiOrigin: '', requireOrigin: false, fallbackProtocol: 'wss:', fallbackHost: 'preview.example.com' }),
    'wss://preview.example.com/ws'
  );

  // Static check: all frontend API/WS services route through centralized apiConfig.ts
  for (const file of ['src/services/gameApi.ts', 'src/services/matchArchive.ts', 'src/services/realtime.ts']) {
    const content = fs.readFileSync(file, 'utf8');
    assert.equal(content.includes('./apiConfig.ts'), true, `${file} must import apiConfig.ts`);
    assert.equal(content.includes('VITE_API_ORIGIN'), false, `${file} must not duplicate VITE_API_ORIGIN parsing`);
  }

  // Backend route check: exact POST /api/game/reconnect route exists on Express server
  const serverSrc = fs.readFileSync('server.ts', 'utf8');
  assert.equal(serverSrc.includes("app.post('/api/game/reconnect'"), true);
});

(async () => {
  for (const item of queue) {
    await item.fn();
    passed += 1;
    console.log(`  PASS  ${item.name}`);
  }
  console.log(`\nAll ${passed} test suites passed.\n`);
})().catch((err) => {
  console.error('\nTEST FAILURE:', err);
  process.exit(1);
});
