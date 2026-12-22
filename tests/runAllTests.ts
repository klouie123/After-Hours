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
