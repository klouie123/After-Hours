import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import net from 'node:net';
import { AfterHoursGameManager, hashToken } from '../server/gameManager.ts';
import { InMemoryPersistenceStore } from '../server/persistence/inMemoryStore.ts';
import { SupabasePersistenceStore } from '../server/persistence/supabaseStore.ts';
import { registerBotPlayerTests } from './botPlayers.test.ts';
import { registerStageUpdateTests } from './stageUpdates.test.ts';
import { registerAutoBalanceAudioTests } from './autoBalanceAudio.test.ts';
import { registerVotingVictoryTests } from './votingVictory.test.ts';
import { registerImposterIntelligenceTests } from './imposterIntelligence.test.ts';
import { registerFlexibleNightActionsTests } from './flexibleNightActions.test.ts';
import { registerPhaseDeadlineReconcilerTests } from './phaseDeadlineReconciler.test.ts';
import { registerNightfallCountdownTests } from './nightfallCountdown.test.ts';
import { registerStageAMobileShellTests } from './stageAMobileShell.test.ts';
import { registerStageBMobileSkillDeckTests } from './stageBMobileSkillDeck.test.ts';
import { registerStageCAdaptiveTargetUxTests } from './stageCAdaptiveTargetUx.test.ts';
import { registerStageEFeatureAndVotingTests } from './stageEFeatureAndVoting.test.ts';
import { registerReleasePrepNarratorTests } from './releasePrepNarrator.test.ts';
import { registerHeaderFullscreenToggleTests } from './headerFullscreenToggle.test.ts';
import { registerQuickReliabilityFixTests } from './quickReliabilityFix.test.ts';
import { registerRoleEncyclopediaTests } from './roleEncyclopedia.test.ts';
import { registerStage2DualModeTests } from './stage2DualMode.test.ts';
import { registerStage3ThreeEngineTests } from './stage3ThreeEngine.test.ts';
import { registerStage4ThreeGameplayHudTests } from './stage4ThreeGameplayHud.test.ts';
import { registerStage4PrivacyLifecycleTests } from './stage4PrivacyLifecycle.test.ts';
import { registerStage5AudioLightingChoreographyTests } from './stage5AudioLightingChoreography.test.ts';
import { registerStage6bBotPlayerSystemTests } from './stage6bBotPlayerSystem.test.ts';
import { registerStage6cBotIntelligenceTests } from './stage6cBotIntelligence.test.ts';
import { registerStage6dBotMovementTests } from './stage6dBotMovement.test.ts';
import {
  FixedWindowRateLimiter,
  createDefaultRateLimitSuite,
  createRateLimitMiddleware,
} from '../server/rateLimiter.ts';
import { resolveNight, tallyVotes } from '../game/engine/actionResolver.ts';
import { evaluateVictory } from '../game/engine/victoryChecker.ts';
import { NEUTRAL_NIGHT_WHISPERS } from '../game/narration/narratorTemplates.ts';
import { ROLE_PRESETS, ROLE_REGISTRY, validateRoleSetup } from '../game/roles/roleRegistry.ts';
import type { AssignedRoleRecord } from '../game/engine/roleDistributor.ts';
import { buildApiUrl, buildWsUrl, normalizeApiOrigin } from '../src/services/apiConfig.ts';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NightActionPanel, resolveNightActionTargetId } from '../src/components/player/NightActionPanel.tsx';
import { VotingPanel } from '../src/components/voting/VotingPanel.tsx';
import {
  DEFAULT_RECONNECT_TIMEOUT_MS,
  MAX_WAKE_RETRY_WINDOW_MS,
  NIGHT_ACTION_EXPIRED_ERROR,
  NIGHT_ACTIONS_CLOSED_ERROR,
  STALE_NIGHT_ACTION_ERROR,
  VOTING_CLOSED_PHASE_ERROR,
  VOTING_DEADLINE_EXPIRED_ERROR,
  isSessionRejectedError,
  isStaleNightActionError,
  isTransientNetworkError,
  isVotingClosedError,
  reconnectWithWakeRetry,
  type ApiError,
  type WakeRetryProgress,
} from '../src/services/gameApi.ts';

let passed = 0;
const queue: Array<{ name: string; fn: () => void | Promise<void> }> = [];
function test(name: string, fn: () => void | Promise<void>): void {
  queue.push({ name, fn });
}

function advanceThroughBriefing(gm: AfterHoursGameManager, room: { code: string; phase: string; phaseDeadlineAt: number | null; players: Map<string, { id: string; isAlive: boolean; isBot?: boolean; isReady: boolean }> }, now?: number): void {
  if (room.phase === 'ROLE_ASSIGNMENT' && room.phaseDeadlineAt !== null) {
    gm.tick(room.phaseDeadlineAt + 10);
  }
  if (room.phase === 'ROLE_BRIEFING') {
    const t = now ?? Date.now();
    for (const p of Array.from(room.players.values())) {
      if (room.phase !== 'ROLE_BRIEFING') break;
      if (p.isAlive && !p.isBot && !p.isReady) {
        const res = gm.setReady({ room: room as never, player: p as never, isDisplayMode: false }, true, t);
        assert.equal(res.ok, true);
      }
    }
  }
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

  // Advance ROLE_ASSIGNMENT -> ROLE_BRIEFING -> NIGHT_INTRO where Imposter chat opens
  advanceThroughBriefing(gm, room);
  assert.equal(room.phase, 'NIGHT_INTRO');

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

  // Case A: Doctor saves Victim (Night 2+)
  const resSaved = resolveNight({
    nightNumber: 2,
    players,
    roles,
    revealRoleOnElimination: true,
    now: 1000,
    actions: [
      { id: '1', nightNumber: 2, actorId: 'a', actionType: 'role_ability', roleId: 'assassin', targetId: 'v', submittedAt: 1000 },
      { id: '2', nightNumber: 2, actorId: 'd', actionType: 'role_ability', roleId: 'doctor', targetId: 'v', submittedAt: 1000 },
    ],
  });
  assert.equal(resSaved.deaths.length, 0);

  // Case B: Bodyguard sacrifices for Victim when unprotected (Night 2+)
  const resGuard = resolveNight({
    nightNumber: 2,
    players,
    roles,
    revealRoleOnElimination: true,
    now: 1000,
    actions: [
      { id: '1', nightNumber: 2, actorId: 'a', actionType: 'role_ability', roleId: 'assassin', targetId: 'v', submittedAt: 1000 },
      { id: '2', nightNumber: 2, actorId: 'bg', actionType: 'role_ability', roleId: 'bodyguard', targetId: 'v', submittedAt: 1000 },
    ],
  });
  assert.equal(resGuard.deaths.length, 1);
  assert.equal(resGuard.deaths[0].playerId, 'bg');
  assert.equal(resGuard.deaths[0].reason, 'bodyguard_sacrifice');

  // Case Night 1 Truce: Assassin cannot kill on Night 1
  const resNight1Truce = resolveNight({
    nightNumber: 1,
    players,
    roles,
    revealRoleOnElimination: true,
    now: 1000,
    actions: [
      { id: '1', nightNumber: 1, actorId: 'a', actionType: 'role_ability', roleId: 'assassin', targetId: 'v', submittedAt: 1000 },
    ],
  });
  assert.equal(resNight1Truce.deaths.length, 0);
  const assassinEvents = resNight1Truce.privateEventsByPlayer.get('a') ?? [];
  assert.ok(assassinEvents.some((ev) => ev.title === 'First Night Truce'));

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

  // Verify host stays owner during brief disconnect grace window, then migrates ONLY after expiry during pause
  const pauseBeforeHostDrop = resumeTime + 1000;
  gm.pauseGame(bystanderSession, { now: pauseBeforeHostDrop });
  const frozenRemaining = room.pause.pausedRemainingMs;
  gm.markConnection(hostSession, false, resumeTime + 2000);
  // Immediately after disconnect (e.g., backgrounded phone), host MUST still own room
  assert.equal(host.isHost, true, 'Brief disconnect must NOT prematurely migrate host');
  // Tick past grace period: host migrates deterministically so pause resume is never locked, while phase stays frozen
  gm.tick(resumeTime + 2000 + gm.getHostDisconnectGraceMs() + 10);
  assert.equal(room.pause.isPaused, true, 'Grace-expiry host migration must never unpause match');
  assert.equal(room.pause.pausedRemainingMs, frozenRemaining, 'Paused timer must remain frozen');
  const newHost = Array.from(room.players.values()).find((p) => p.isHost);
  assert.ok(newHost && newHost.id !== host.id, 'Host must migrate deterministically after grace expiry');
  const migratedSession = { room, player: newHost!, isDisplayMode: false };
  const afterMigrateResume = gm.resumeGame(migratedSession, { now: resumeTime + 3000 + gm.getHostDisconnectGraceMs() });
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

  // Move from ROLE_ASSIGNMENT -> ROLE_BRIEFING -> NIGHT_INTRO -> NIGHT_ACTIONS
  advanceThroughBriefing(gm1, room, baseTime + 10_000);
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

  // Submit active night action with idempotency key (excluding Night 1 Assassin Truce step)
  const activeStep =
    room.nightQueue.find((q) => room.roles.get(q.actorId)?.roleId !== 'assassin') ??
    room.nightQueue[room.nightQueueIndex];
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

  // Room B: NIGHT_ACTIONS overdue on restart (shared timer) -> gets 10s shared grace window
  const b = gm1.createRoom({ hostName: 'HostB', hostAvatar: 'lantern', preset: 6, now: baseTime });
  for (let i = 2; i <= 6; i++) {
    gm1.joinRoom({ roomCode: b.room.code, name: `B${i}`, avatar: 'mask', now: baseTime });
  }
  gm1.startMatch(gm1.authenticateToken(b.room.code, b.sessionToken)!, baseTime);
  advanceThroughBriefing(gm1, b.room, baseTime + 10_000);
  assert.equal(b.room.phase, 'NIGHT_INTRO');
  gm1.tick(b.room.phaseDeadlineAt! + 10);
  assert.equal(b.room.phase, 'NIGHT_ACTIONS');
  assert.equal(b.room.nightStepDeadlineAt, null);
  const bExpiredAt = b.room.phaseDeadlineAt! + 5000;

  // Room A: ROLE_ASSIGNMENT overdue on restart -> advances once into ROLE_BRIEFING
  const a = gm1.createRoom({ hostName: 'HostA', hostAvatar: 'lantern', preset: 6, now: baseTime });
  for (let i = 2; i <= 6; i++) {
    gm1.joinRoom({ roomCode: a.room.code, name: `A${i}`, avatar: 'mask', now: baseTime });
  }
  gm1.startMatch(gm1.authenticateToken(a.room.code, a.sessionToken)!, baseTime);
  const aOverdueAt = a.room.phaseDeadlineAt! + 5000;

  await gm1.flushPendingWrites();

  const gm2 = new AfterHoursGameManager(store);
  const restartNow = Math.max(aOverdueAt, bExpiredAt);
  const rec = await gm2.recoverFromPersistence(restartNow);
  assert.equal(rec.recoveredRooms, 2);
  assert.equal(rec.advancedRooms, 1);

  const recA = gm2.getRoomByCode(a.room.code)!;
  assert.equal(recA.phase, 'ROLE_BRIEFING');

  const recB = gm2.getRoomByCode(b.room.code)!;
  assert.equal(recB.phase, 'NIGHT_ACTIONS');
  assert.equal(recB.nightStepDeadlineAt, null);
  assert.equal(recB.phaseDeadlineAt, restartNow + 10_000);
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
  assert.equal(deleted.deleted, true);
  const afterDelete = await store.loadUserArchive(userId);
  assert.equal(afterDelete.matches.length, 2);
  assert.equal(afterDelete.stats.matchesPlayed, 2);
  assert.equal(afterDelete.stats.wins, 1);
  assert.equal(afterDelete.stats.crewWins, 0);
  assert.equal(afterDelete.stats.imposterWins, 1);
  assert.equal(afterDelete.stats.totalDaysSurvived, 6);
  assert.equal(afterDelete.stats.roleCounts.detective, 1);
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

test('Supabase Persistence Executioner schema safeguard & Migration 005 verification', () => {
  const mig005 = fs.readFileSync('supabase/migrations/005_persistence_schema_safeguard.sql', 'utf8');
  assert.equal(mig005.includes('executioner_target_ids'), true);
  assert.equal(mig005.includes('executioner_eliminated_target_ids'), true);
  assert.equal(mig005.includes('executioner_quota'), true);
  assert.equal(mig005.includes("notify pgrst, 'reload schema'"), true);

  const supaStoreSrc = fs.readFileSync('server/persistence/supabaseStore.ts', 'utf8');
  assert.equal(supaStoreSrc.includes('executioner_eliminated_target_ids: completedIds'), true);
  assert.equal(supaStoreSrc.includes('executioner_target_ids: targetIds'), true);
  assert.equal(supaStoreSrc.includes('executioner_quota'), true);
  assert.equal(supaStoreSrc.includes('executioner_eliminated_target_ids'), true);
  assert.equal(supaStoreSrc.includes('retrying with legacy schema subset'), true);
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

  // Advance Room 1 & 3 to ROLE_BRIEFING -> NIGHT_INTRO -> NIGHT_ACTIONS (Room 2 stays strictly paused in ROLE_ASSIGNMENT)
  advanceThroughBriefing(gm1, r1.room, baseTime + 10_000);
  advanceThroughBriefing(gm1, r3.room, baseTime + 10_000);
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
  advanceThroughBriefing(gm, room, baseTime + 10_000);
  gm.tick(room.phaseDeadlineAt! + 10);
  assert.equal(room.phase, 'NIGHT_ACTIONS');

  const active =
    room.nightQueue.find((q) => room.roles.get(q.actorId)?.roleId !== 'assassin') ??
    room.nightQueue[room.nightQueueIndex];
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
  const replacementSubmit = gm.submitNightAction(
    { room, player: actor, isDisplayMode: false },
    { promptId: active.promptId, targetId: target.id },
    room.phaseStartedAt + 500
  );
  assert.equal(firstSubmit.ok, true);
  assert.equal(replacementSubmit.ok, true);
  assert.equal(room.nightActions.length, 1);

  const skipAfterSubmit = gm.submitNightAction(
    { room, player: actor, isDisplayMode: false },
    { promptId: active.promptId, targetId: null, skip: true },
    room.phaseStartedAt + 600
  );
  assert.equal(skipAfterSubmit.ok, true);
  assert.equal(room.nightActions.length, 0);

  const actionAfterSkip = gm.submitNightAction(
    { room, player: actor, isDisplayMode: false },
    { promptId: active.promptId, targetId: target.id },
    room.phaseStartedAt + 700
  );
  assert.equal(actionAfterSkip.ok, false);
  if (!actionAfterSkip.ok) assert.equal(actionAfterSkip.status, 409);
  assert.equal(room.nightActions.length, 0);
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

  // Move to NIGHT_ACTIONS and expire shared timer cleanly to MORNING_ANNOUNCEMENT
  advanceThroughBriefing(gm1, room, baseTime + 10_000);
  gm1.tick(room.phaseDeadlineAt! + 10);
  assert.equal(room.phase, 'NIGHT_ACTIONS');
  gm1.tick(room.phaseDeadlineAt!);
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

    // Untimed voting: cast remaining living voters' ballots to close VOTING -> EXECUTION once
    for (const p of alive.slice(1)) {
      gm2.submitVote({ room: recRoom, player: p, isDisplayMode: false }, null, recRoom.phaseStartedAt + 600);
    }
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

test('Reconnection regression: host & non-host backgrounding, grace window, duplicate/simultaneous reconnects, and no stolen ownership after migration', async () => {
  const store = new InMemoryPersistenceStore();
  const graceMs = 30_000;
  const gm = new AfterHoursGameManager(store, { hostDisconnectGraceMs: graceMs });
  const t0 = 5_000_000;

  // Scenario 1: Host creates room -> backgrounds browser -> Player B joins -> Host returns -> keeps ownership!
  const { room, host, sessionToken: hostToken } = gm.createRoom({
    hostName: 'AlphaHost',
    hostAvatar: 'lantern',
    preset: 6,
    now: t0,
  });
  const hostSession = gm.authenticateToken(room.code, hostToken)!;
  gm.markConnection(hostSession, false, t0 + 1000);
  assert.equal(host.isConnected, false);
  assert.equal(host.isHost, true, 'Backgrounding host must NOT lose ownership immediately');
  assert.equal(room.hostDisconnectedAt, t0 + 1000);

  // Player B joins while host is backgrounded
  const joinB = gm.joinRoom({ roomCode: room.code, name: 'BetaGuest', avatar: 'mask', now: t0 + 2000 });
  assert.equal(joinB.ok, true);
  if (!joinB.ok) return;
  assert.equal(host.isHost, true, 'Player B joining must NOT steal host ownership');
  assert.equal(joinB.player.isHost, false);

  // Tick BEFORE grace expiry — host must remain owner
  gm.tick(t0 + 1000 + graceMs - 500);
  assert.equal(host.isHost, true);
  assert.equal(joinB.player.isHost, false);

  // Host returns before grace expiry
  gm.markConnection(hostSession, true, t0 + 1000 + graceMs - 100);
  assert.equal(host.isConnected, true);
  assert.equal(host.isHost, true);
  assert.equal(room.hostDisconnectedAt, null);

  // Tick past original disconnect + grace — host MUST still be owner because timer was cleared
  gm.tick(t0 + 1000 + graceMs + 5000);
  assert.equal(host.isHost, true);
  assert.equal(Array.from(room.players.values()).filter((p) => p.isHost).length, 1);

  // Scenario 2: Non-host player backgrounds and returns — identity & seat unchanged, no duplicates
  const bSession = gm.authenticateToken(room.code, joinB.sessionToken)!;
  const origBId = joinB.player.id;
  const origBSeat = joinB.player.seatIndex;
  gm.markConnection(bSession, false, t0 + 40_000);
  gm.markConnection(bSession, true, t0 + 45_000);
  assert.equal(room.players.size, 2, 'No duplicate room_players allowed');
  assert.equal(room.players.get(origBId)?.seatIndex, origBSeat);
  assert.equal(room.players.get(origBId)?.isHost, false);

  // Scenario 3: Duplicate & simultaneous reconnect calls are idempotent and do not bump revisions needlessly
  const revBeforeDup = room.revision;
  gm.markConnection(hostSession, true, t0 + 46_000);
  gm.markConnection(bSession, true, t0 + 46_000);
  assert.equal(room.revision, revBeforeDup, 'Already-connected duplicate reconnects must be idempotent');

  // Scenario 4: Temporary network loss for host followed by reconnect before grace expiry
  gm.markConnection(hostSession, false, t0 + 50_000);
  gm.markConnection(hostSession, false, t0 + 55_000); // Repeated close must NOT reset disconnect timestamp
  assert.equal(room.hostDisconnectedAt, t0 + 50_000);
  gm.tick(t0 + 50_000 + graceMs - 1);
  assert.equal(host.isHost, true);

  // Scenario 5: Grace period expires while host is truly gone -> deterministic migration to BetaGuest
  gm.tick(t0 + 50_000 + graceMs + 1);
  assert.equal(host.isHost, false);
  assert.equal(joinB.player.isHost, true);
  assert.equal(Array.from(room.players.values()).filter((p) => p.isHost).length, 1);

  // Scenario 6: Original host returns AFTER legitimate migration -> stays in room, does NOT steal host back!
  gm.markConnection(hostSession, true, t0 + 90_000);
  assert.equal(host.isConnected, true);
  assert.equal(host.isHost, false, 'Returning former host must NOT steal ownership back after migration');
  assert.equal(joinB.player.isHost, true);
  const hostViewAfterReturn = gm.buildClientState(room, host, false);
  assert.equal(hostViewAfterReturn.self?.id, host.id);
  assert.equal(hostViewAfterReturn.self?.isHost, false);
  assert.equal(hostViewAfterReturn.players.length, 2);

  // Scenario 7: Explicit leaveRoom by current host (BetaGuest) migrates immediately to connected AlphaHost
  const leaveRes = gm.leaveRoom(bSession, t0 + 95_000);
  assert.equal(leaveRes.ok, true);
  assert.equal(leaveRes.migratedToHostId, host.id);
  assert.equal(host.isHost, true);
  assert.equal(joinB.player.isHost, false);
  assert.equal(Array.from(room.players.values()).filter((p) => p.isHost).length, 1);

  // Scenario 8: Verify persisted snapshot contains zero duplicate players and exact single host
  await gm.flushPendingWrites();
  const snaps = await store.loadActiveRoomSnapshots();
  assert.equal(snaps.length, 1);
  const uniqueIds = new Set(snaps[0].players.map((p) => p.id));
  assert.equal(uniqueIds.size, snaps[0].players.length);
  assert.equal(snaps[0].players.filter((p) => p.isHost).length, 1);
  assert.equal(snaps[0].players.find((p) => p.isHost)?.id, host.id);
});

test('Reconnection regression: refresh, backend restart, paused room safety, multi-room isolation, and frontend lifecycle guards', async () => {
  const store = new InMemoryPersistenceStore();
  const graceMs = 20_000;
  const gm1 = new AfterHoursGameManager(store, { hostDisconnectGraceMs: graceMs });
  const t0 = 6_000_000;

  // Create two independent rooms
  const r1 = gm1.createRoom({ hostName: 'R1Host', hostAvatar: 'lantern', preset: 6, now: t0 });
  const r2 = gm1.createRoom({ hostName: 'R2Host', hostAvatar: 'owl', preset: 6, now: t0 });
  const r1GuestTokens: string[] = [];
  for (let i = 2; i <= 6; i++) {
    const j = gm1.joinRoom({ roomCode: r1.room.code, name: `R1P${i}`, avatar: 'mask', now: t0 });
    assert.equal(j.ok, true);
    if (j.ok) r1GuestTokens.push(j.sessionToken);
  }
  const r2Guest = gm1.joinRoom({ roomCode: r2.room.code, name: 'R2P2', avatar: 'key', now: t0 });
  assert.equal(r2Guest.ok, true);

  // Start match in room 1, pause it, and flush to persistence
  const r1HostSession = gm1.authenticateToken(r1.room.code, r1.sessionToken)!;
  assert.equal(gm1.startMatch(r1HostSession, t0 + 1000).ok, true);
  assert.equal(gm1.pauseGame(r1HostSession, { now: t0 + 2000 }).ok, true);
  const frozenDeadline = r1.room.pause.pausedRemainingMs;
  const origR1HostRole = r1.room.roles.get(r1.host.id)!.roleId;
  await gm1.flushPendingWrites();

  // Simulate backend restart into brand new manager
  const gm2 = new AfterHoursGameManager(store, { hostDisconnectGraceMs: graceMs });
  const rec = await gm2.recoverFromPersistence(t0 + 10_000);
  assert.equal(rec.recoveredRooms, 2);
  assert.equal(rec.pausedRooms, 1);

  // Both rooms recover cleanly and independently; cross-room tokens are rejected
  assert.equal(gm2.authenticateToken(r1.room.code, r2.sessionToken), null);
  assert.equal(gm2.authenticateToken(r2.room.code, r1.sessionToken), null);

  // Refresh reconnect restores exact player identity, role, host status, and frozen pause state
  const r1RestoredHost = gm2.authenticateToken(r1.room.code, r1.sessionToken)!;
  assert.ok(r1RestoredHost && r1RestoredHost.player?.id === r1.host.id);
  gm2.markConnection(r1RestoredHost, true, t0 + 12_000);
  const r1State = gm2.buildClientState(r1RestoredHost.room, r1RestoredHost.player, false);
  assert.equal(r1State.roomCode, r1.room.code);
  assert.equal(r1State.self?.isHost, true);
  assert.equal(r1State.privateRole?.roleId, origR1HostRole);
  assert.equal(r1State.pause.isPaused, true);
  assert.equal(r1State.pause.pausedRemainingMs, frozenDeadline);
  // Zero leak of other players' secret roles during reconnect
  assert.equal(r1State.players.every((p) => p.revealedRole === undefined), true);

  // Independent room 2 reconnect works without affecting room 1
  const r2RestoredHost = gm2.authenticateToken(r2.room.code, r2.sessionToken)!;
  assert.ok(r2RestoredHost && r2RestoredHost.player?.id === r2.host.id);
  gm2.markConnection(r2RestoredHost, true, t0 + 12_500);
  assert.equal(r2RestoredHost.room.phase, 'LOBBY');
  assert.equal(r1RestoredHost.room.pause.isPaused, true);

  // Verify no duplicate players & room remains intact
  assert.equal(r1RestoredHost.room.players.size, 6);
  assert.equal(r2RestoredHost.room.players.size, 2);

  // Static contract checks for frontend lifecycle handlers (visibilitychange, pageshow, pagehide, online, dedupe, recovery UI)
  const realtimeSrc = fs.readFileSync('src/services/realtime.ts', 'utf8');
  assert.equal(realtimeSrc.includes("addEventListener('visibilitychange'"), true);
  assert.equal(realtimeSrc.includes("addEventListener('pageshow'"), true);
  assert.equal(realtimeSrc.includes("addEventListener('pagehide'"), true);
  assert.equal(realtimeSrc.includes("addEventListener('online'"), true);
  assert.equal(realtimeSrc.includes('PONG_STALE_TIMEOUT_MS'), true);
  assert.equal(realtimeSrc.includes('onAuthError'), true);

  const apiSrc = fs.readFileSync('src/services/gameApi.ts', 'utf8');
  assert.equal(apiSrc.includes('reconnectInFlight'), true);
  assert.equal(apiSrc.includes('isSessionRejectedError'), true);
  assert.equal(apiSrc.includes('AbortController'), true);
  // Confirm NO bearer token is ever persisted in localStorage/sessionStorage
  assert.equal(/localStorage\.(setItem|getItem|removeItem)/.test(apiSrc), false);
  assert.equal(/sessionStorage\.setItem\([^)]*token/i.test(apiSrc), false);
  assert.equal(apiSrc.includes('setItem(LAST_ROOM_HINT_KEY'), true);

  const appSrc = fs.readFileSync('src/App.tsx', 'utf8');
  assert.equal(appSrc.includes('Retry Connection'), true);
  assert.equal(appSrc.includes('next.revision >= prev.revision'), true);
  assert.equal(appSrc.includes('onResume: () =>'), true);

  // Server WebSocket dedupe & heartbeat check
  const serverSrc = fs.readFileSync('server.ts', 'utf8');
  assert.equal(serverSrc.includes('WS_HEARTBEAT_INTERVAL_MS'), true);
  assert.equal(serverSrc.includes("ws.on('pong'"), true);
  assert.equal(serverSrc.includes('manager.leaveRoom(session)'), true);
  assert.equal(serverSrc.includes('activeClient.playerId === nextPlayerId'), true);
  // Confirm server never logs raw tokens
  assert.equal(/console\.log.*sessionToken|console\.error.*sessionToken/.test(serverSrc), false);
});

test('Responsive viewport contract checks across mobile portrait/landscape, tablet, and desktop layouts', () => {
  const indexHtml = fs.readFileSync('index.html', 'utf8');
  assert.equal(indexHtml.includes('viewport-fit=cover'), true, 'Safe-area viewport-fit=cover required');

  const css = fs.readFileSync('src/index.css', 'utf8');
  assert.equal(css.includes('env(safe-area-inset-bottom)'), true);
  assert.equal(css.includes('env(safe-area-inset-top)'), true);
  assert.equal(css.includes('env(safe-area-inset-left)'), true);
  assert.equal(css.includes('@media (orientation: landscape)'), true);
  assert.equal(css.includes('overflow-x: hidden'), true);

  const gamePage = fs.readFileSync('src/pages/GamePage.tsx', 'utf8');
  const gameShell = fs.readFileSync('src/components/game/GameViewportShell.tsx', 'utf8');
  const bottomDock = fs.readFileSync('src/components/game/BottomGameDock.tsx', 'utf8');
  assert.equal(gameShell.includes('h-[100dvh]'), true, 'Fixed mobile 100dvh shell required');
  assert.equal(gameShell.includes('overflow-hidden'), true, 'Fixed mobile shell must avoid document scroll');
  assert.equal(gameShell.includes('grid-cols-12'), true, 'Tablet 2-column grid required');
  assert.equal(gameShell.includes('xl:col-span-8'), true, 'Desktop wide workspace ratio required');
  assert.equal(bottomDock.includes('md:hidden') && bottomDock.includes('pb-safe'), true, 'Mobile thumb bottom dock with safe-area required');
  assert.equal(gamePage.includes('setIsRoleRevealed(false)'), true, 'Role auto-conceal privacy preserved');

  const lobbyPage = fs.readFileSync('src/pages/LobbyPage.tsx', 'utf8');
  assert.equal(lobbyPage.includes('min-h-[100dvh]'), true);
  assert.equal(lobbyPage.includes('md:grid-cols-12'), true);
  assert.equal(lobbyPage.includes('overflow-x-auto'), true);

  const chatPanel = fs.readFileSync('src/components/chat/ChatPanel.tsx', 'utf8');
  assert.equal(chatPanel.includes('text-base sm:text-sm'), true, '16px mobile input prevents iOS auto-zoom');
  assert.equal(chatPanel.includes('enterKeyHint="send"'), true);

  const votingPanel = fs.readFileSync('src/components/voting/VotingPanel.tsx', 'utf8');
  assert.equal(votingPanel.includes('min-[380px]:grid-cols-2'), true);

  const nightPanel = fs.readFileSync('src/components/player/NightActionPanel.tsx', 'utf8');
  assert.equal(nightPanel.includes('min-[380px]:grid-cols-2'), true);
  assert.equal(nightPanel.includes('text-base sm:text-sm'), true);

  const pauseOverlay = fs.readFileSync('src/components/pause/PauseOverlay.tsx', 'utf8');
  assert.equal(pauseOverlay.includes('lg:grid-cols-12'), true);

  const roleCard = fs.readFileSync('src/components/roles/PrivateRoleCard.tsx', 'utf8');
  assert.equal(roleCard.includes('overflow-y-auto'), true);
  assert.equal(roleCard.includes('landscape-compact-role'), true);
});

test('Render Free cold start (45s–60s): timeouts never invalidate session, retries recover exact room & host identity without duplicates', async () => {
  // Sanity: wake retry window must cover prolonged 45–60s Render Free cold starts
  assert.ok(DEFAULT_RECONNECT_TIMEOUT_MS <= 30_000);
  assert.ok(MAX_WAKE_RETRY_WINDOW_MS >= 60_000, 'Wake retry window must exceed 60s cold start');

  const store = new InMemoryPersistenceStore();
  const gm = new AfterHoursGameManager(store, { hostDisconnectGraceMs: 60_000 });
  const t0 = 7_000_000;
  const { room, host, sessionToken: hostToken } = gm.createRoom({
    hostName: 'ColdStartHost',
    hostAvatar: 'lantern',
    preset: 6,
    now: t0,
  });
  const guest = gm.joinRoom({ roomCode: room.code, name: 'WarmGuest', avatar: 'mask', now: t0 + 100 });
  assert.equal(guest.ok, true);
  if (!guest.ok) return;

  // Host session drops transiently while Render Free instance sleeps
  const hostSession = gm.authenticateToken(room.code, hostToken)!;
  gm.markConnection(hostSession, false, t0 + 1000);
  assert.equal(host.isHost, true);
  await gm.flushPendingWrites();

  // Helper: simulate virtual-clock backend taking `wakeAtMs` milliseconds to wake up
  const runColdStartScenario = async (wakeAtMs: number) => {
    let virtualNow = 0;
    let calls = 0;
    const progressEvents: WakeRetryProgress[] = [];

    const restored = await reconnectWithWakeRetry({
      nowFn: () => virtualNow,
      sleepFn: async (ms) => {
        virtualNow += ms;
      },
      onProgress: (p) => progressEvents.push(p),
      attemptFn: async () => {
        calls += 1;
        // Simulate 25s frontend timeout abort while server is still asleep
        if (virtualNow + DEFAULT_RECONNECT_TIMEOUT_MS < wakeAtMs) {
          virtualNow += DEFAULT_RECONNECT_TIMEOUT_MS;
          const timeoutErr = new Error('Timeout waiting for sleeping server') as ApiError;
          timeoutErr.isTransient = true;
          timeoutErr.isTimeout = true;
          throw timeoutErr;
        }
        // Simulate brief 503 Bad Gateway right before server completes boot
        if (virtualNow < wakeAtMs) {
          virtualNow = wakeAtMs;
          const bootErr = new Error('Service Unavailable') as ApiError;
          bootErr.status = 503;
          bootErr.isTransient = true;
          throw bootErr;
        }
        // Server is awake! Authenticate existing token & restore exact session
        const session = gm.authenticateToken(room.code, hostToken);
        assert.ok(session && session.player?.id === host.id, 'Session must remain valid after timeouts');
        gm.markConnection(session!, true, t0 + wakeAtMs);
        return {
          roomCode: session!.room.code,
          state: gm.buildClientState(session!.room, session!.player, false),
        };
      },
    });

    return { restored, calls, progressEvents, finalVirtualMs: virtualNow };
  };

  // Scenario A: 45-second Render Free cold start
  const s45 = await runColdStartScenario(45_000);
  assert.ok(s45.calls >= 2, '45s cold start must retry past the 25s timeout');
  assert.equal(s45.restored.roomCode, room.code);
  assert.equal(s45.restored.state.self?.id, host.id);
  assert.equal(s45.restored.state.self?.isHost, true, 'Host identity must survive 45s cold start');
  assert.equal(s45.restored.state.players.length, 2, 'No duplicate players created across retries');
  assert.ok(s45.progressEvents.length >= 1, 'Progress updates must keep recovery UI informative');

  // Scenario B: 60-second Render Free cold start (multiple 25s timeouts before recovery)
  const s60 = await runColdStartScenario(60_000);
  assert.ok(s60.calls >= 3, '60s cold start must survive multiple 25s timeouts and still recover');
  assert.equal(s60.restored.roomCode, room.code);
  assert.equal(s60.restored.state.self?.id, host.id);
  assert.equal(s60.restored.state.self?.isHost, true, 'Host identity must survive 60s cold start');
  assert.equal(s60.restored.state.players.length, 2, 'No duplicate players created across retries');
  assert.equal(
    s60.progressEvents.every((p) => p.nextRetryInMs === null || p.nextRetryInMs > 0),
    true
  );

  // Scenario C: Timeout error classification never triggers session rejection / deletion
  const timeoutErr = new Error('Aborted') as ApiError;
  timeoutErr.isTransient = true;
  timeoutErr.isTimeout = true;
  assert.equal(isSessionRejectedError(timeoutErr), false);
  assert.equal(isTransientNetworkError(timeoutErr), true);

  // Scenario D: Explicit 401 stops retry loop immediately (no infinite spin)
  let rejectedCalls = 0;
  await assert.rejects(
    () =>
      reconnectWithWakeRetry({
        nowFn: () => 0,
        sleepFn: async () => {},
        attemptFn: async () => {
          rejectedCalls += 1;
          const err = new Error('Invalid or expired player session.') as ApiError;
          err.status = 401;
          err.isTransient = false;
          throw err;
        },
      }),
    /Invalid or expired/
  );
  assert.equal(rejectedCalls, 1, '401 rejection must not retry');

  // Scenario E: Caller cancellation (Return Home / Leave) stops wake retry immediately
  const abortCtrl = new AbortController();
  let cancelledCalls = 0;
  await assert.rejects(
    () =>
      reconnectWithWakeRetry({
        signal: abortCtrl.signal,
        nowFn: () => 0,
        sleepFn: async () => {
          abortCtrl.abort();
        },
        attemptFn: async () => {
          cancelledCalls += 1;
          const err = new Error('Still booting') as ApiError;
          err.status = 502;
          err.isTransient = true;
          throw err;
        },
      }),
    /Cancelled/
  );
  assert.equal(cancelledCalls, 1);

  // Scenario F: Static audit of gameApi dedupe, App wake loop, and WS ensureConnected wiring
  const apiSrc = fs.readFileSync('src/services/gameApi.ts', 'utf8');
  assert.equal(apiSrc.includes('!normalized || !reconnectInFlight.key'), true);
  assert.equal(apiSrc.includes('wrapped.isTimeout = isAbort'), true);
  const apiFetchBlock = apiSrc.slice(
    apiSrc.indexOf('async function apiFetch'),
    apiSrc.indexOf('let reconnectInFlight')
  );
  assert.equal(apiFetchBlock.length > 0, true);
  assert.equal(
    apiFetchBlock.includes('setMemorySessionToken(null)') || apiFetchBlock.includes('setLastRoomHint(null)'),
    false,
    'apiFetch timeout/error paths must never clear session token or room hint'
  );

  const appSrc = fs.readFileSync('src/App.tsx', 'utf8');
  assert.equal(appSrc.includes('startWakeRetryLoop'), true);
  assert.equal(appSrc.includes('subRef.current?.ensureConnected()'), true);
  assert.equal(appSrc.includes('cancelWakeRetry'), true);

  const rtSrc = fs.readFileSync('src/services/realtime.ts', 'utf8');
  assert.equal(rtSrc.includes('ensureConnected: () =>'), true);
  assert.equal(rtSrc.includes('if (authFailed || !ws'), true);
});

// --- 22. RATE LIMITER: WINDOWS, RECOVERY, SHARED WI-FI, CHAT SPAM & MEMORY BOUNDS ---
test('Rate limiter enforces limits with Retry-After, recovers after window, isolates players, and supports 20-player shared Wi-Fi', () => {
  let clock = 1_000_000;
  const limiter = new FixedWindowRateLimiter({
    windowMs: 10_000,
    max: 3,
    maxEntries: 5,
    nowFn: () => clock,
    cleanupIntervalMs: 0,
  });

  // Normal requests within limit succeed
  assert.equal(limiter.check('ip:1').allowed, true);
  assert.equal(limiter.check('ip:1').allowed, true);
  assert.equal(limiter.check('ip:1').allowed, true);

  // 4th request rejected with valid Retry-After seconds
  const blocked = limiter.check('ip:1');
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.equal(blocked.retryAfterSec >= 1 && blocked.retryAfterSec <= 10, true);

  // Different key unaffected
  assert.equal(limiter.check('ip:2').allowed, true);

  // Recovers cleanly once window expires
  clock += 10_001;
  const recovered = limiter.check('ip:1');
  assert.equal(recovered.allowed, true);
  assert.equal(recovered.remaining, 2);

  // Bounded memory eviction caps map growth
  for (let i = 0; i < 25; i++) {
    limiter.check(`flood:${i}`);
  }
  assert.equal(limiter.size() <= 100, true);
  limiter.dispose();

  // Middleware writes Retry-After and returns HTTP 429 JSON
  const mwLimiter = new FixedWindowRateLimiter({ windowMs: 5_000, max: 1, cleanupIntervalMs: 0 });
  const mw = createRateLimitMiddleware({
    limiter: mwLimiter,
    keyFn: () => 'same-client',
  });
  let nextCalls = 0;
  let statusCode = 200;
  const headers: Record<string, string> = {};
  let jsonBody: Record<string, unknown> | null = null;
  const fakeRes = {
    setHeader: (k: string, v: string) => { headers[k] = v; },
    status: (code: number) => {
      statusCode = code;
      return fakeRes;
    },
    json: (body: Record<string, unknown>) => { jsonBody = body; },
  };
  mw({} as never, fakeRes as never, () => { nextCalls += 1; });
  assert.equal(nextCalls, 1);
  mw({} as never, fakeRes as never, () => { nextCalls += 1; });
  assert.equal(nextCalls, 1);
  assert.equal(statusCode, 429);
  assert.ok(Number(headers['Retry-After']) >= 1);
  assert.ok(jsonBody && 'error' in jsonBody);
  mwLimiter.dispose();

  // Production defaults comfortably support 20 players sharing a single Wi-Fi IP
  const suite = createDefaultRateLimitSuite();
  try {
    for (let i = 1; i <= 20; i++) {
      assert.equal(suite.roomJoin.check('shared-wifi').allowed, true, `join ${i} must pass`);
      assert.equal(suite.reconnect.check('shared-wifi').allowed, true, `reconnect ${i} must pass`);
    }
    // Single chat spammer blocked without blocking another player in the same room
    for (let i = 0; i < 10; i++) {
      assert.equal(suite.chatPerPlayer.check('chat:p:spammer').allowed, true);
    }
    assert.equal(suite.chatPerPlayer.check('chat:p:spammer').allowed, false);
    assert.equal(suite.chatPerPlayer.check('chat:p:normal').allowed, true);

    // Room-wide chat cap still triggers under coordinated spam
    for (let i = 0; i < 80; i++) {
      assert.equal(suite.chatPerRoom.check('chat:r:room1').allowed, true);
    }
    assert.equal(suite.chatPerRoom.check('chat:r:room1').allowed, false);
    assert.equal(suite.chatPerRoom.check('chat:r:room2').allowed, true);
  } finally {
    suite.disposeAll();
  }
});

// --- 23. SERVER-AUTHORITATIVE ARCHIVE VERIFICATION & ANTI-TAMPERING ---
test('Authoritative match archive verifies completed participation, blocks forged/incomplete/cross-account claims, and keeps legacy reads working', async () => {
  const store = new InMemoryPersistenceStore();
  const gm = new AfterHoursGameManager(store);

  const created = gm.createRoom({ hostName: 'HostOne', hostAvatar: 'lantern', preset: 6 });
  const joiners = ['P2', 'P3', 'P4', 'P5', 'P6'].map((name) => {
    const res = gm.joinRoom({ roomCode: created.room.code, name, avatar: 'mask' });
    assert.equal(res.ok, true);
    return res;
  });

  // Flush initial room creation/join snapshots before querying persisted store
  await gm.flushPendingWrites();

  // Incomplete lobby match must NOT be archivable
  const lobbyCheck = await store.loadCompletedMatchByPlayerSession(
    created.room.code,
    hashToken(created.sessionToken)
  );
  assert.equal(lobbyCheck.status, 'in_progress');

  // Start match -> still in progress (not GAME_OVER)
  const hostSession = gm.authenticateToken(created.room.code, created.sessionToken)!;
  const startRes = gm.startMatch(hostSession);
  assert.equal(startRes.ok, true);
  await gm.flushPendingWrites();

  const activeCheck = await store.loadCompletedMatchByPlayerSession(
    created.room.code,
    hashToken(created.sessionToken)
  );
  assert.equal(activeCheck.status, 'in_progress');

  // End match cleanly into GAME_OVER (persists authoritative victory summary)
  const endRes = gm.endMatchByHost(hostSession);
  assert.equal(endRes.ok, true);
  await gm.flushPendingWrites();

  // Invalid token / wrong room code rejected
  const badToken = await store.loadCompletedMatchByPlayerSession(
    created.room.code,
    hashToken('not-a-real-player-token')
  );
  assert.equal(badToken.status, 'not_found');
  const wrongRoom = await store.loadCompletedMatchByPlayerSession(
    'ZZZ999',
    hashToken(created.sessionToken)
  );
  assert.equal(wrongRoom.status, 'not_found');

  // Legitimate player retrieves authoritative match record from persisted snapshot
  const verified = await store.loadCompletedMatchByPlayerSession(
    created.room.code,
    hashToken(created.sessionToken)
  );
  assert.equal(verified.status, 'completed');
  if (verified.status !== 'completed') return;

  const rosterEntry = created.room.victory!.fullRoster.find((r) => r.playerId === created.host.id)!;
  assert.equal(verified.match.playerId, created.host.id);
  assert.equal(verified.match.sessionId, created.room.sessionId);
  assert.equal(verified.match.winningFaction, created.room.victory!.winningFaction);
  assert.equal(verified.match.myRoleId, rosterEntry.roleId);
  assert.equal(verified.match.myRoleName, rosterEntry.roleName);
  assert.equal(verified.match.myFaction, rosterEntry.faction);
  assert.equal(verified.match.didWin, rosterEntry.won);
  assert.equal(verified.match.playerCount, 6);

  // First archive by legitimate owner succeeds
  const saved = await store.saveMatchArchiveAndStats('acct-owner-1', {
    displayName: 'HostOne',
    preferredAvatar: 'lantern',
    ...verified.match,
  });
  assert.equal(saved.archived, true);

  // Duplicate save by same owner is ignored and does not inflate stats
  const dup = await store.saveMatchArchiveAndStats('acct-owner-1', {
    displayName: 'HostOne',
    preferredAvatar: 'lantern',
    ...verified.match,
  });
  assert.equal(dup.archived, false);
  assert.equal(dup.conflict, undefined);

  // Different account attempting to claim the SAME player seat is blocked with conflict
  const stolen = await store.saveMatchArchiveAndStats('acct-attacker-2', {
    displayName: 'Attacker',
    preferredAvatar: 'dagger',
    ...verified.match,
  });
  assert.equal(stolen.archived, false);
  assert.equal(stolen.conflict, 'seat_already_archived');
  const attackerStats = await store.loadUserArchive('acct-attacker-2');
  assert.equal(attackerStats.matches.length, 0);
  assert.equal(attackerStats.stats.matchesPlayed, 0);

  // A different player in the same match can still archive their own seat cleanly
  const p2 = joiners[0];
  assert.equal(p2.ok, true);
  if (p2.ok) {
    const p2Verified = await store.loadCompletedMatchByPlayerSession(
      created.room.code,
      hashToken(p2.sessionToken)
    );
    assert.equal(p2Verified.status, 'completed');
    if (p2Verified.status === 'completed') {
      const p2Saved = await store.saveMatchArchiveAndStats('acct-player-2', {
        displayName: 'P2',
        preferredAvatar: 'mask',
        ...p2Verified.match,
      });
      assert.equal(p2Saved.archived, true);
    }
  }

  // Legacy archive rows without sessionId/playerId remain readable and unaffected
  const legacySaved = await store.saveMatchArchiveAndStats('acct-owner-1', {
    displayName: 'HostOne',
    preferredAvatar: 'lantern',
    roomCode: 'LEG123',
    playerCount: 8,
    totalDays: 3,
    winningFaction: 'crew',
    myRoleId: 'detective',
    myRoleName: 'Detective',
    myFaction: 'crew',
    didWin: true,
    reason: 'Legacy completed match.',
  });
  assert.equal(legacySaved.archived, true);

  const ownerArchive = await store.loadUserArchive('acct-owner-1');
  assert.equal(ownerArchive.matches.length, 2);
  assert.equal(ownerArchive.stats.matchesPlayed, 2);
});

// --- 24. LIVE HTTP INTEGRATION: HEALTH MINIMIZATION, LEAVE CSRF, SHARED WI-FI & 429 ---
test('HTTP server minimizes /api/health, enforces leave CSRF/origin rules, preserves bearer leave & host migration, and rate-limits abuse with 429', async () => {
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
      ALLOWED_ORIGINS: 'https://allowed.example.com',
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
        // Booting
      }
      await new Promise((r) => setTimeout(r, 150));
    }
    throw new Error('Test HTTP server failed to start within 15s');
  };

  try {
    await waitForReady();

    // 1. Minimal public /api/health payload (no internal metadata leaks)
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthBody = (await healthRes.json()) as Record<string, unknown>;
    assert.deepEqual(Object.keys(healthBody).sort(), ['ok', 'status']);
    assert.equal(healthBody.ok, true);
    assert.equal(healthBody.status, 'ok');
    assert.equal('persistenceProvider' in healthBody, false);
    assert.equal('supabaseConfigured' in healthBody, false);
    assert.equal('activeRooms' in healthBody, false);
    assert.equal('uptimeSec' in healthBody, false);

    // 2. Diagnostics endpoint returns 404 when HEALTH_CHECK_SECRET is unset
    const detailsRes = await fetch(`${baseUrl}/api/health/details`);
    assert.equal(detailsRes.status, 404);

    // 3. Create room + second player via HTTP
    const createRes = await fetch(`${baseUrl}/api/rooms/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({ hostName: 'HostA', hostAvatar: 'lantern', preset: 20 }),
    });
    assert.equal(createRes.status, 201);
    const setCookieHeader = createRes.headers.get('set-cookie') ?? '';
    assert.ok(setCookieHeader.includes('ah_session='));
    const created = (await createRes.json()) as {
      sessionToken: string;
      roomCode: string;
      state: { self: { id: string; isHost: boolean } };
    };
    const hostCookie = `ah_session=${encodeURIComponent(created.sessionToken)}; ah_room=${created.roomCode}`;

    const joinRes = await fetch(`${baseUrl}/api/rooms/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({ roomCode: created.roomCode, name: 'GuestB', avatar: 'mask' }),
    });
    assert.equal(joinRes.status, 201);
    const guestB = (await joinRes.json()) as {
      sessionToken: string;
      state: { self: { id: string; isHost: boolean } };
    };

    // 4. Shared Wi-Fi: 18 more players join from the same IP with zero 429s
    for (let i = 3; i <= 20; i++) {
      const r = await fetch(`${baseUrl}/api/rooms/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl },
        body: JSON.stringify({ roomCode: created.roomCode, name: `Guest${i}`, avatar: 'owl' }),
      });
      assert.equal(r.status, 201, `player ${i} join on shared IP must succeed`);
    }

    // 5. Foreign-origin cookie-authenticated POST /api/rooms/leave rejected with 403
    const evilLeave = await fetch(`${baseUrl}/api/rooms/leave`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://evil.example.net',
        Cookie: hostCookie,
      },
      body: JSON.stringify({ roomCode: created.roomCode }),
    });
    assert.equal(evilLeave.status, 403);
    assert.equal(evilLeave.headers.get('set-cookie'), null, 'rejected leave must not clear cookies');

    // Host must still be in room and still host after rejected CSRF attempt
    const stateCheck1 = await fetch(`${baseUrl}/api/game/state`, {
      headers: { Authorization: `Bearer ${created.sessionToken}` },
    });
    assert.equal(stateCheck1.status, 200);
    const s1 = (await stateCheck1.json()) as { state: { self: { isHost: boolean } } };
    assert.equal(s1.state.self.isHost, true);

    // 6. Missing Origin & Referer on cookie-authenticated POST /api/rooms/leave rejected with 403
    const noOriginCookieLeave = await fetch(`${baseUrl}/api/rooms/leave`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: hostCookie,
      },
      body: JSON.stringify({ roomCode: created.roomCode }),
    });
    assert.equal(noOriginCookieLeave.status, 403);

    // 7. Legitimate non-browser Bearer-authenticated leave (no Origin) succeeds & migrates host
    const bearerLeave = await fetch(`${baseUrl}/api/rooms/leave`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${created.sessionToken}`,
      },
      body: JSON.stringify({ roomCode: created.roomCode }),
    });
    assert.equal(bearerLeave.status, 200);
    assert.ok((bearerLeave.headers.get('set-cookie') ?? '').includes('Max-Age=0'));

    // Host migrated to another connected player
    const afterLeaveState = await fetch(`${baseUrl}/api/game/state`, {
      headers: { Authorization: `Bearer ${guestB.sessionToken}` },
    });
    assert.equal(afterLeaveState.status, 200);
    const s2 = (await afterLeaveState.json()) as {
      state: { players: Array<{ id: string; isHost: boolean; isConnected: boolean }> };
    };
    const formerHost = s2.state.players.find((p) => p.id === created.state.self.id);
    assert.ok(formerHost);
    assert.equal(formerHost.isConnected, false);
    assert.equal(formerHost.isHost, false);
    assert.equal(
      s2.state.players.some((p) => p.id !== created.state.self.id && p.isHost),
      true
    );

    // 8. Repeated leave with invalidated token succeeds safely (idempotent)
    const repeatLeave = await fetch(`${baseUrl}/api/rooms/leave`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${created.sessionToken}`,
      },
      body: JSON.stringify({ roomCode: created.roomCode }),
    });
    assert.equal(repeatLeave.status, 200);

    // 9. Same-origin cookie-authenticated leave succeeds
    const guestCookie = `ah_session=${encodeURIComponent(guestB.sessionToken)}; ah_room=${created.roomCode}`;
    const sameOriginLeave = await fetch(`${baseUrl}/api/rooms/leave`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: baseUrl,
        Cookie: guestCookie,
      },
      body: JSON.stringify({ roomCode: created.roomCode }),
    });
    assert.equal(sameOriginLeave.status, 200);
    assert.ok((sameOriginLeave.headers.get('set-cookie') ?? '').includes('Max-Age=0'));

    // 10. Unauthenticated archive save rejected with 401
    const unauthArchive = await fetch(`${baseUrl}/api/archive/save`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({ roomCode: created.roomCode, didWin: true }),
    });
    assert.equal(unauthArchive.status, 401);

    // 11. Room creation rate limit triggers HTTP 429 + Retry-After after 20 creates (1 already done)
    for (let i = 2; i <= 20; i++) {
      const r = await fetch(`${baseUrl}/api/rooms/create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: baseUrl },
        body: JSON.stringify({ hostName: `Maker${i}`, hostAvatar: 'lantern', preset: 6 }),
      });
      assert.equal(r.status, 201, `create ${i} should succeed`);
    }
    const throttled = await fetch(`${baseUrl}/api/rooms/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({ hostName: 'Spammer', hostAvatar: 'lantern', preset: 6 }),
    });
    assert.equal(throttled.status, 429);
    assert.ok(Number(throttled.headers.get('retry-after')) >= 1);

    // 12. Health endpoint remains unthrottled even when create bucket is exhausted
    const healthStillOk = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthStillOk.status, 200);
  } finally {
    if (proc.pid) {
      try {
        process.kill(-proc.pid, 'SIGTERM');
      } catch {
        // Already exited
      }
    }
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        if (proc.pid) {
          try {
            process.kill(-proc.pid, 'SIGKILL');
          } catch {
            // Already exited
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

// --- 25. STATIC SECURITY AUDIT: MIGRATION 003, RLS, SECRETS & CLIENT ARCHIVE PAYLOAD ---
test('Migration 003 hardens RPCs & RLS, no privileged keys use VITE_, and archive client omits forged outcome fields', () => {
  const mig003 = fs.readFileSync('supabase/migrations/003_security_hardening.sql', 'utf8');
  assert.equal(mig003.includes('set search_path = pg_catalog, public'), true);
  assert.equal(mig003.includes('archive_verified_match_and_update_stats'), true);
  assert.equal(mig003.includes('from public.game_sessions'), true);
  assert.equal(mig003.includes('from public.room_players'), true);
  assert.equal(mig003.includes('from public.match_history'), true);
  assert.equal(mig003.includes('pg_advisory_xact_lock'), true);
  assert.equal(mig003.includes("jsonb_typeof(v_match.victory_summary) <> 'object'"), true);
  assert.equal(mig003.includes("jsonb_typeof(v_match.victory_summary -> 'fullRoster') <> 'array'"), true);
  assert.equal(mig003.includes("jsonb_typeof(v_roster_entry -> 'won') = 'boolean'"), true);
  assert.equal(mig003.includes("jsonb_typeof(public.player_stats.role_counts) = 'object'"), true);
  assert.equal(mig003.includes('idx_match_archives_owner_session'), true);
  assert.equal(mig003.includes('idx_match_archives_session_player'), true);
  assert.equal(mig003.includes('drop policy if exists "match_archives_delete_own"'), true);
  assert.equal(mig003.includes('match_archives_deny_client_delete'), true);
  assert.equal(mig003.includes('player_stats_deny_client_delete'), true);
  assert.equal(
    mig003.includes('revoke insert, update, delete on table public.player_stats from anon, authenticated'),
    true
  );
  assert.equal(
    mig003.includes('revoke insert, update, delete on table public.match_archives from anon, authenticated'),
    true
  );
  assert.equal(
    mig003.includes('from public, anon, authenticated'),
    true
  );
  assert.equal(mig003.includes('to service_role'), true);
  // Profiles upsert must run strictly inside `if v_inserted_id is not null then`
  assert.equal(
    mig003.indexOf('insert into public.profiles') > mig003.indexOf('if v_inserted_id is not null then'),
    true
  );
  // Balanced $$ dollar-quoted function bodies (even count = 6 for three functions)
  const dollarQuotes = mig003.match(/\$\$/g) ?? [];
  assert.equal(dollarQuotes.length % 2, 0);
  assert.equal(dollarQuotes.length, 6);
  // Zero accidental non-SQL markdown fences or stray prose lines
  assert.equal(mig003.includes('```'), false);
  const nonCommentLines = mig003
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('--'));
  assert.ok(nonCommentLines.length > 50);

  // Server never trusts client-supplied winningFaction/didWin/myRoleName/myFaction
  const serverSrc = fs.readFileSync('server.ts', 'utf8');
  assert.equal(serverSrc.includes('isCookieMutationOriginAllowed'), true);
  assert.equal(serverSrc.includes('X-Player-Session'), true);
  assert.equal(serverSrc.includes('parsed.data.winningFaction'), false);
  assert.equal(serverSrc.includes('parsed.data.didWin'), false);
  assert.equal(serverSrc.includes('parsed.data.myRoleName'), false);
  assert.equal(serverSrc.includes('parsed.data.myFaction'), false);

  // Client archive helper includes credentials + X-Player-Session and drops outcome fields
  const archiveClient = fs.readFileSync('src/services/matchArchive.ts', 'utf8');
  assert.equal(archiveClient.includes("credentials: 'include'"), true);
  assert.equal(archiveClient.includes("X-Player-Session"), true);
  assert.equal(archiveClient.includes('winningFaction'), false);
  assert.equal(archiveClient.includes('didWin'), false);

  // No privileged Supabase keys ever prefixed with VITE_
  const envExample = fs.readFileSync('.env.example', 'utf8');
  assert.equal(envExample.includes('VITE_SUPABASE_SECRET'), false);
  assert.equal(envExample.includes('VITE_SUPABASE_SERVICE_ROLE'), false);
  const gitignore = fs.readFileSync('.gitignore', 'utf8');
  assert.equal(gitignore.includes('.env*'), true);
  assert.equal(gitignore.includes('!.env.example'), true);
});

// --- 26. ATOMIC ARCHIVE DELETION, STATS DECREMENT, ROLLBACK & RE-ARCHIVE INTEGRITY ---
test('Atomic archive deletion decrements stats safely, blocks cross-user/repeat/missing deletes, rolls back on error, and allows clean single-count re-archiving', async () => {
  const store = new InMemoryPersistenceStore();
  const owner = 'user-owner-delete-1';
  const other = 'user-other-delete-2';
  const sessionId = '11111111-1111-4111-8111-111111111111';
  const playerId = '22222222-2222-4222-8222-222222222222';

  const savedWin = await store.saveMatchArchiveAndStats(owner, {
    displayName: 'Host',
    preferredAvatar: 'lantern',
    sessionId,
    playerId,
    roomCode: 'DEL111',
    playerCount: 8,
    totalDays: 4,
    winningFaction: 'imposter',
    myRoleId: 'assassin',
    myRoleName: 'Assassin',
    myFaction: 'imposter',
    didWin: true,
    reason: 'Imposters claimed the manor.',
  });
  assert.equal(savedWin.archived, true);

  const savedLoss = await store.saveMatchArchiveAndStats(owner, {
    displayName: 'Host',
    preferredAvatar: 'lantern',
    sessionId: '33333333-3333-4333-8333-333333333333',
    playerId: '44444444-4444-4444-8444-444444444444',
    roomCode: 'DEL222',
    playerCount: 6,
    totalDays: 2,
    winningFaction: 'crew',
    myRoleId: 'detective',
    myRoleName: 'Detective',
    myFaction: 'crew',
    didWin: false,
    reason: 'Crew lost the manor.',
  });
  assert.equal(savedLoss.archived, true);

  // 1. Deleting another account's archive is forbidden and leaves stats untouched
  const forbidden = await store.deleteArchivedMatch(other, savedWin.id!);
  assert.deepEqual(forbidden, { deleted: false, reason: 'forbidden' });
  const beforeOwner = await store.loadUserArchive(owner);
  assert.equal(beforeOwner.matches.length, 2);
  assert.equal(beforeOwner.stats.matchesPlayed, 2);
  assert.equal(beforeOwner.stats.wins, 1);
  assert.equal(beforeOwner.stats.imposterWins, 1);
  assert.equal(beforeOwner.stats.totalDaysSurvived, 6);
  assert.equal(beforeOwner.stats.roleCounts.assassin, 1);

  // 2. Deleting a nonexistent archive returns not_found and leaves stats untouched
  const missing = await store.deleteArchivedMatch(owner, '99999999-9999-4999-8999-999999999999');
  assert.deepEqual(missing, { deleted: false, reason: 'not_found' });
  assert.equal((await store.loadUserArchive(owner)).stats.matchesPlayed, 2);

  // 3. Simulated DB failure rolls back both archive deletion and stats decrement
  store.setFailNextDeleteForTest(true);
  await assert.rejects(() => store.deleteArchivedMatch(owner, savedWin.id!), /Simulated archive deletion failure/);
  const afterFail = await store.loadUserArchive(owner);
  assert.equal(afterFail.matches.length, 2);
  assert.equal(afterFail.stats.matchesPlayed, 2);
  assert.equal(afterFail.stats.wins, 1);
  assert.equal(afterFail.stats.imposterWins, 1);
  assert.equal(afterFail.stats.roleCounts.assassin, 1);

  // 4. Successful delete decrements stats accurately & removes zeroed role count key
  const del1 = await store.deleteArchivedMatch(owner, savedWin.id!);
  assert.deepEqual(del1, { deleted: true });
  const afterDel1 = await store.loadUserArchive(owner);
  assert.equal(afterDel1.matches.length, 1);
  assert.equal(afterDel1.stats.matchesPlayed, 1);
  assert.equal(afterDel1.stats.wins, 0);
  assert.equal(afterDel1.stats.imposterWins, 0);
  assert.equal(afterDel1.stats.crewWins, 0);
  assert.equal(afterDel1.stats.totalDaysSurvived, 2);
  assert.equal('assassin' in afterDel1.stats.roleCounts, false);
  assert.equal(afterDel1.stats.roleCounts.detective, 1);
  assert.equal(afterDel1.stats.favoriteRole, 'detective');

  // 5. Repeated deletion does NOT decrement stats a second time
  const repeatDel = await store.deleteArchivedMatch(owner, savedWin.id!);
  assert.deepEqual(repeatDel, { deleted: false, reason: 'not_found' });
  const afterRepeat = await store.loadUserArchive(owner);
  assert.equal(afterRepeat.stats.matchesPlayed, 1);
  assert.equal(afterRepeat.stats.totalDaysSurvived, 2);

  // 6. Re-archiving the exact same completed match after deletion increments stats ONCE
  const reArchive = await store.saveMatchArchiveAndStats(owner, {
    displayName: 'Host',
    preferredAvatar: 'lantern',
    sessionId,
    playerId,
    roomCode: 'DEL111',
    playerCount: 8,
    totalDays: 4,
    winningFaction: 'imposter',
    myRoleId: 'assassin',
    myRoleName: 'Assassin',
    myFaction: 'imposter',
    didWin: true,
    reason: 'Imposters claimed the manor.',
  });
  assert.equal(reArchive.archived, true);
  const afterReArchive = await store.loadUserArchive(owner);
  assert.equal(afterReArchive.matches.length, 2);
  assert.equal(afterReArchive.stats.matchesPlayed, 2);
  assert.equal(afterReArchive.stats.wins, 1);
  assert.equal(afterReArchive.stats.imposterWins, 1);
  assert.equal(afterReArchive.stats.totalDaysSurvived, 6);
  assert.equal(afterReArchive.stats.roleCounts.assassin, 1);
  assert.equal(afterReArchive.stats.roleCounts.detective, 1);

  // 7. Deleting both archives clamps all counters cleanly to zero (never negative)
  assert.equal((await store.deleteArchivedMatch(owner, reArchive.id!)).deleted, true);
  assert.equal((await store.deleteArchivedMatch(owner, savedLoss.id!)).deleted, true);
  const emptyAfter = await store.loadUserArchive(owner);
  assert.equal(emptyAfter.matches.length, 0);
  assert.equal(emptyAfter.stats.matchesPlayed, 0);
  assert.equal(emptyAfter.stats.wins, 0);
  assert.equal(emptyAfter.stats.crewWins, 0);
  assert.equal(emptyAfter.stats.imposterWins, 0);
  assert.equal(emptyAfter.stats.independentWins, 0);
  assert.equal(emptyAfter.stats.totalDaysSurvived, 0);
  assert.deepEqual(emptyAfter.stats.roleCounts, {});
  assert.equal(emptyAfter.stats.favoriteRole, null);

  // 8. Static SQL verification of delete RPC, shared advisory locks & missing-stats rollback
  const mig003 = fs.readFileSync('supabase/migrations/003_security_hardening.sql', 'utf8');
  assert.equal(mig003.includes('set search_path = pg_catalog, public'), true);
  assert.equal(
    mig003.includes('revoke create on schema public from public, anon, authenticated'),
    true
  );
  assert.equal(mig003.includes('delete_archived_match_and_update_stats'), true);
  assert.equal(mig003.includes('for update;'), true);
  assert.equal(mig003.includes("raise exception 'Player statistics record not found for archive owner.'"), true);
  assert.equal(mig003.includes('hashtextextended(v_archived_row.session_id::text || \':\' || v_archived_row.player_id::text, 0)'), true);
  assert.equal(mig003.includes('hashtextextended(v_archived_row.owner_id::text || \':\' || v_archived_row.session_id::text, 1)'), true);
  assert.equal(mig003.includes('hashtextextended(p_match_id::text, 2)'), true);
  assert.equal(mig003.includes('pg_catalog.greatest('), false);
  assert.equal((mig003.match(/\$\$/g) ?? []).length, 6);
  assert.equal(
    mig003.includes("revoke all on function public.delete_archived_match_and_update_stats"),
    true
  );
});

test('Execution and Morning phase transition regression: routes through VICTORY_CHECK to NIGHT_INTRO, DISCUSSION, or GAME_OVER', () => {
  const gm = new AfterHoursGameManager();

  // 1. Nonterminal execution -> VICTORY_CHECK -> NIGHT_INTRO
  const r1 = gm.createRoom({ hostName: 'Host1', hostAvatar: 'lantern', preset: 6 });
  for (let i = 2; i <= 6; i++) { gm.joinRoom({ roomCode: r1.room.code, name: `R1P${i}`, avatar: 'mask' }); }
  const s1 = gm.authenticateToken(r1.room.code, r1.sessionToken)!;
  assert.equal(gm.startMatch(s1).ok, true);
  r1.room.phase = 'EXECUTION';
  r1.room.phaseStartedAt = Date.now() - 10000;
  r1.room.phaseDeadlineAt = Date.now() - 1;
  gm.tick();
  assert.equal(r1.room.phase, 'NIGHT_INTRO');

  // 2. Terminal execution -> VICTORY_CHECK -> GAME_OVER
  const r2 = gm.createRoom({ hostName: 'Host2', hostAvatar: 'lantern', preset: 6 });
  for (let i = 2; i <= 6; i++) { gm.joinRoom({ roomCode: r2.room.code, name: `R2P${i}`, avatar: 'mask' }); }
  const s2 = gm.authenticateToken(r2.room.code, r2.sessionToken)!;
  assert.equal(gm.startMatch(s2).ok, true);
  r2.room.phase = 'EXECUTION';
  r2.room.phaseStartedAt = Date.now() - 10000;
  r2.room.phaseDeadlineAt = Date.now() - 1;
  for (const [id, rec] of r2.room.roles.entries()) {
    if (ROLE_REGISTRY[rec.roleId].faction === 'imposter') {
      r2.room.players.get(id)!.isAlive = false;
    }
  }
  gm.tick();
  assert.equal(r2.room.phase, 'GAME_OVER');

  // 3. Nonterminal morning -> VICTORY_CHECK -> DISCUSSION
  const r3 = gm.createRoom({ hostName: 'Host3', hostAvatar: 'lantern', preset: 6 });
  for (let i = 2; i <= 6; i++) { gm.joinRoom({ roomCode: r3.room.code, name: `R3P${i}`, avatar: 'mask' }); }
  const s3 = gm.authenticateToken(r3.room.code, r3.sessionToken)!;
  assert.equal(gm.startMatch(s3).ok, true);
  r3.room.phase = 'MORNING_ANNOUNCEMENT';
  r3.room.phaseStartedAt = Date.now() - 10000;
  r3.room.phaseDeadlineAt = Date.now() - 1;
  gm.tick();
  assert.equal(r3.room.phase, 'DISCUSSION');

  // 4. Terminal morning -> VICTORY_CHECK -> GAME_OVER
  const r4 = gm.createRoom({ hostName: 'Host4', hostAvatar: 'lantern', preset: 6 });
  for (let i = 2; i <= 6; i++) { gm.joinRoom({ roomCode: r4.room.code, name: `R4P${i}`, avatar: 'mask' }); }
  const s4 = gm.authenticateToken(r4.room.code, r4.sessionToken)!;
  assert.equal(gm.startMatch(s4).ok, true);
  r4.room.phase = 'MORNING_ANNOUNCEMENT';
  r4.room.phaseStartedAt = Date.now() - 10000;
  r4.room.phaseDeadlineAt = Date.now() - 1;
  for (const [id, rec] of r4.room.roles.entries()) {
    if (ROLE_REGISTRY[rec.roleId].faction === 'imposter') {
      r4.room.players.get(id)!.isAlive = false;
    }
  }
  gm.tick();
  assert.equal(r4.room.phase, 'GAME_OVER');
});

test('Night action reliability regression: no-target null payloads, actor/prompt/deadline guards, card consumption safety, and UI expiration', () => {
  const createStartedRoom = () => {
    const gm = new AfterHoursGameManager();
    const baseTime = 8_000_000;
    const created = gm.createRoom({ hostName: 'P1', hostAvatar: 'lantern', preset: 6, now: baseTime });
    for (let i = 2; i <= 6; i++) {
      const res = gm.joinRoom({ roomCode: created.room.code, name: `P${i}`, avatar: 'mask', now: baseTime });
      assert.equal(res.ok, true);
    }
    const hostSession = gm.authenticateToken(created.room.code, created.sessionToken)!;
    assert.equal(gm.startMatch(hostSession, baseTime).ok, true);
    // Advance ROLE_ASSIGNMENT -> ROLE_BRIEFING -> NIGHT_INTRO -> NIGHT_ACTIONS
    advanceThroughBriefing(gm, created.room, baseTime + 10_000);
    gm.tick(created.room.phaseDeadlineAt! + 10);
    assert.equal(created.room.phase, 'NIGHT_ACTIONS');
    return { gm, room: created.room };
  };

  // Helper to configure a deterministic crew_member with a specific no-target instinct card as active actor
  const prepareInstinctPrompt = (cardId: 'last_witness' | 'self_defense') => {
    const { gm, room } = createStartedRoom();
    room.dayNumber = 2;
    const crewEntry = Array.from(room.roles.entries()).find(([, r]) => r.roleId === 'crew_member')!;
    const actor = room.players.get(crewEntry[0])!;
    crewEntry[1].instinctCardId = cardId;
    crewEntry[1].instinctCardUsed = false;

    const assassinEntry = Array.from(room.roles.entries()).find(([, r]) => r.roleId === 'assassin')!;
    const assassin = room.players.get(assassinEntry[0])!;

    const now = room.phaseStartedAt + 1000;
    const promptId = `test-prm-${cardId}`;
    room.nightQueue = [
      { actorId: assassin.id, actionType: 'role_ability', priority: 10, promptId: 'test-prm-assassin' },
      { actorId: actor.id, actionType: 'instinct_card', priority: 120, promptId },
    ];
    room.nightQueueIndex = 0;
    room.nightActions = [];
    room.phaseDeadlineAt = now + 30_000;
    room.nightStepDeadlineAt = null;
    room.pendingAdvanceAfterSubmitTimer = null;

    return { gm, room, actor, rec: crewEntry[1], assassin, promptId, now };
  };

  // 1. resolveNightActionTargetId sends null for no-target actions and selectedId for target-required actions
  assert.equal(resolveNightActionTargetId({ requiresTarget: false }, null), null);
  assert.equal(resolveNightActionTargetId({ requiresTarget: false }, 'some-id'), null);
  assert.equal(resolveNightActionTargetId({ requiresTarget: true }, 'player-42'), 'player-42');
  assert.equal(resolveNightActionTargetId({ requiresTarget: true }, null), null);

  // 2. Last Witness: literal 'activate' rejected without consuming card; null accepted and produces clue
  {
    const { gm, room, actor, rec, assassin, promptId, now } = prepareInstinctPrompt('last_witness');
    const other = Array.from(room.players.values()).find((p) => p.id !== actor.id && p.id !== assassin.id)!;

    // Target-required action (Assassin) submits a valid target ID and succeeds
    const validTargetSubmit = gm.submitNightAction(
      { room, player: assassin, isDisplayMode: false },
      { promptId: 'test-prm-assassin', targetId: other.id },
      now
    );
    assert.equal(validTargetSubmit.ok, true);
    assert.equal(room.nightActions.length, 1);

    // Simultaneous night prompts: wrong actor cannot submit another player's promptId
    const wrongActorRes = gm.submitNightAction(
      { room, player: actor, isDisplayMode: false },
      { promptId: 'test-prm-assassin', targetId: other.id },
      now + 100
    );
    assert.equal(wrongActorRes.ok, false);
    if (!wrongActorRes.ok) {
      assert.equal(wrongActorRes.status, 403);
      assert.equal(wrongActorRes.error, STALE_NIGHT_ACTION_ERROR);
    }
    assert.equal(rec.instinctCardUsed, false);

    // Assassin sees their prompt marked submitted while shared night timer remains open
    assert.equal(gm.buildClientState(room, assassin, false).activePrompt?.submitted, true);

    const activeState = gm.buildClientState(room, actor, false);
    assert.equal(activeState.activePrompt?.promptId, promptId);
    assert.equal(activeState.activePrompt?.requiresTarget, false);
    assert.equal(activeState.activePrompt?.deadlineAt, room.phaseDeadlineAt);

    // Old prompt ID rejected and does not consume card or record action
    const oldPromptRes = gm.submitNightAction(
      { room, player: actor, isDisplayMode: false },
      { promptId: 'test-prm-assassin', targetId: null, skip: false },
      now + 2000
    );
    assert.equal(oldPromptRes.ok, false);
    if (!oldPromptRes.ok) {
      assert.equal(oldPromptRes.status, 403);
      assert.equal(oldPromptRes.error, STALE_NIGHT_ACTION_ERROR);
    }
    assert.equal(rec.instinctCardUsed, false);
    assert.equal(room.nightActions.length, 1);

    // Literal 'activate' rejected with 400 and does NOT consume card or record action
    const badActivateRes = gm.submitNightAction(
      { room, player: actor, isDisplayMode: false },
      { promptId, targetId: 'activate', skip: false },
      now + 2100
    );
    assert.equal(badActivateRes.ok, false);
    if (!badActivateRes.ok) assert.equal(badActivateRes.status, 400);
    assert.equal(rec.instinctCardUsed, false);
    assert.equal(room.nightActions.length, 1);

    // Exactly at shared deadline rejected with 408 and does NOT consume card or record action
    const atDeadlineRes = gm.submitNightAction(
      { room, player: actor, isDisplayMode: false },
      { promptId, targetId: null, skip: false },
      room.phaseDeadlineAt!
    );
    assert.equal(atDeadlineRes.ok, false);
    if (!atDeadlineRes.ok) {
      assert.equal(atDeadlineRes.status, 408);
      assert.equal(atDeadlineRes.error, NIGHT_ACTION_EXPIRED_ERROR);
    }
    assert.equal(rec.instinctCardUsed, false);
    assert.equal(room.nightActions.length, 1);

    // Valid null submission with explicit skip: false before shared deadline records pending card without consuming early
    const okRes = gm.submitNightAction(
      { room, player: actor, isDisplayMode: false },
      { promptId, targetId: null, skip: false },
      room.phaseDeadlineAt! - 1
    );
    assert.equal(okRes.ok, true);
    assert.equal(rec.instinctCardUsed, false);
    assert.equal(room.nightActions.length, 2);
    assert.equal(room.nightActions[1].targetId, null);
    assert.equal(room.phase, 'NIGHT_ACTIONS');

    gm.tick(room.phaseDeadlineAt!);
    assert.equal(room.phase, 'MORNING_ANNOUNCEMENT');
    assert.equal(rec.instinctCardUsed, true);
    const actorNotes = room.privateEvents.get(actor.id) ?? [];
    assert.equal(actorNotes.some((e) => e.title === 'Last Witness Clue'), true);
  }

  // 3. Self Defense: null accepted, consumes card only on acceptance, and blocks Assassin attack
  {
    const { gm, room, actor, rec, assassin, promptId, now } = prepareInstinctPrompt('self_defense');
    assert.equal(
      gm.submitNightAction(
        { room, player: assassin, isDisplayMode: false },
        { promptId: 'test-prm-assassin', targetId: actor.id },
        now
      ).ok,
      true
    );

    // After shared deadline rejected without consuming card
    const lateRes = gm.submitNightAction(
      { room, player: actor, isDisplayMode: false },
      { promptId, targetId: null, skip: false },
      room.phaseDeadlineAt! + 50
    );
    assert.equal(lateRes.ok, false);
    if (!lateRes.ok) assert.equal(lateRes.status, 408);
    assert.equal(rec.instinctCardUsed, false);

    // Valid null submission with explicit skip: false before deadline saves actor from Assassin attack
    const okRes = gm.submitNightAction(
      { room, player: actor, isDisplayMode: false },
      { promptId, targetId: null, skip: false },
      room.phaseDeadlineAt! - 10
    );
    assert.equal(okRes.ok, true);
    assert.equal(rec.instinctCardUsed, false);
    assert.equal(room.nightActions[1].targetId, null);

    gm.tick(room.phaseDeadlineAt!);
    assert.equal(room.phase, 'MORNING_ANNOUNCEMENT');
    assert.equal(rec.instinctCardUsed, true);
    assert.equal(actor.isAlive, true, 'Self Defense must protect actor from Assassin kill');
  }

  // 4. Error classification helpers
  const staleErr = Object.assign(new Error(STALE_NIGHT_ACTION_ERROR), { status: 403 }) as ApiError;
  const expiredErr = Object.assign(new Error(NIGHT_ACTION_EXPIRED_ERROR), { status: 408 }) as ApiError;
  const closedErr = Object.assign(new Error(NIGHT_ACTIONS_CLOSED_ERROR), { status: 400 }) as ApiError;
  const badTargetErr = Object.assign(new Error('Selected target does not exist.'), { status: 400 }) as ApiError;
  assert.equal(isStaleNightActionError(staleErr), true);
  assert.equal(isStaleNightActionError(expiredErr), true);
  assert.equal(isStaleNightActionError(closedErr), true);
  assert.equal(isStaleNightActionError(badTargetErr), false);

  // 5. NightActionPanel UI: Confirm Action & Skip Tonight disabled at countdown zero, enabled before deadline
  const basePrompt = {
    promptId: 'prm-ui-1',
    nightNumber: 1,
    actionType: 'instinct_card' as const,
    instinctCardId: 'last_witness' as const,
    title: 'Instinct Card · Last Witness',
    instruction: 'Receive a quiet clue.',
    eligibleTargets: [],
    requiresTarget: false,
    allowsSkip: true,
    submitted: false,
    submittedTargetId: null,
  };
  const expiredHtml = renderToStaticMarkup(
    React.createElement(NightActionPanel, {
      prompt: { ...basePrompt, deadlineAt: 1000 },
      serverTime: 1000,
      isPaused: false,
      submitting: false,
      onSubmit: async () => true,
    })
  );
  assert.match(expiredHtml, /<button[^>]*disabled=""[^>]*>Confirm Action<\/button>/);
  assert.match(expiredHtml, /<button[^>]*disabled=""[^>]*>Skip Tonight<\/button>/);
  assert.equal(expiredHtml.includes('This night action has expired or is no longer available.'), true);

  const activeHtml = renderToStaticMarkup(
    React.createElement(NightActionPanel, {
      prompt: { ...basePrompt, deadlineAt: 6000 },
      serverTime: 1000,
      isPaused: false,
      submitting: false,
      onSubmit: async () => true,
    })
  );
  assert.doesNotMatch(activeHtml, /<button[^>]*disabled=""[^>]*>Confirm Action<\/button>/);
  assert.doesNotMatch(activeHtml, /<button[^>]*disabled=""[^>]*>Skip Tonight<\/button>/);

  // 6. Static wiring checks
  const panelSrc = fs.readFileSync('src/components/player/NightActionPanel.tsx', 'utf8');
  assert.equal(panelSrc.includes("'activate'"), false, 'NightActionPanel must never send literal activate');
  const appSrc = fs.readFileSync('src/App.tsx', 'utf8');
  assert.equal(appSrc.includes('isStaleNightActionError(err)'), true);
  assert.equal(appSrc.includes('refreshAuthoritativeState()'), true);
  const gamePageSrc = fs.readFileSync('src/pages/GamePage.tsx', 'utf8');
  assert.equal(gamePageSrc.includes('inFlightActionsRef'), true);
  assert.equal(gamePageSrc.includes('key={activePrompt.promptId}'), true);
});

test('Instinct card Confirm vs Skip semantics: all 4 cards, strict payload validation, queue advance, and persistence', async () => {
  type InstinctCard = 'last_witness' | 'self_defense' | 'observation' | 'anonymous_tip';

  const setupCardRoom = (cardId: InstinctCard, withStore = false) => {
    const store = withStore ? new InMemoryPersistenceStore() : undefined;
    const gm = new AfterHoursGameManager(store);
    const baseTime = 12_000_000;
    const created = gm.createRoom({ hostName: 'H1', hostAvatar: 'lantern', preset: 6, now: baseTime });
    for (let i = 2; i <= 6; i++) {
      gm.joinRoom({ roomCode: created.room.code, name: `H${i}`, avatar: 'mask', now: baseTime });
    }
    const hostSession = gm.authenticateToken(created.room.code, created.sessionToken)!;
    assert.equal(gm.startMatch(hostSession, baseTime).ok, true);
    advanceThroughBriefing(gm, created.room, baseTime + 10_000); // NIGHT_INTRO
    gm.tick(created.room.phaseDeadlineAt! + 10); // NIGHT_ACTIONS
    const room = created.room;
    room.dayNumber = 2;

    const crewEntry = Array.from(room.roles.entries()).find(([, r]) => r.roleId === 'crew_member')!;
    const actor = room.players.get(crewEntry[0])!;
    const rec = crewEntry[1];
    rec.instinctCardId = cardId;
    rec.instinctCardUsed = false;

    const assassinEntry = Array.from(room.roles.entries()).find(([, r]) => r.roleId === 'assassin')!;
    const assassin = room.players.get(assassinEntry[0])!;
    const other = Array.from(room.players.values()).find((p) => p.id !== actor.id && p.id !== assassin.id)!;

    const now = room.phaseStartedAt + 1000;
    const promptId = `prm-${cardId}`;
    room.nightQueue = [
      { actorId: actor.id, actionType: 'instinct_card', priority: 100, promptId },
      { actorId: assassin.id, actionType: 'role_ability', priority: 110, promptId: 'prm-assassin-next' },
    ];
    room.nightQueueIndex = 0;
    room.nightActions = [];
    room.phaseDeadlineAt = now + 30_000;
    room.nightStepDeadlineAt = null;
    room.pendingAdvanceAfterSubmitTimer = null;

    return { gm, store, room, actor, rec, assassin, other, promptId, now };
  };

  // 1. Last Witness: ambiguous null rejected, non-null rejected, skip does not consume/activate, confirm delivers clue
  {
    const { gm, room, actor, rec, assassin, other, promptId, now } = setupCardRoom('last_witness');
    const ambiguous = gm.submitNightAction(
      { room, player: actor, isDisplayMode: false },
      { promptId, targetId: null },
      now
    );
    assert.equal(ambiguous.ok, false);
    if (!ambiguous.ok) assert.equal(ambiguous.status, 400);
    assert.equal(rec.instinctCardUsed, false);
    assert.equal(room.nightActions.length, 0);

    const badSkipWithTarget = gm.submitNightAction(
      { room, player: actor, isDisplayMode: false },
      { promptId, targetId: other.id, skip: true },
      now + 10
    );
    assert.equal(badSkipWithTarget.ok, false);
    if (!badSkipWithTarget.ok) assert.equal(badSkipWithTarget.status, 400);
    assert.equal(room.nightActions.length, 0);

    const badConfirmWithTarget = gm.submitNightAction(
      { room, player: actor, isDisplayMode: false },
      { promptId, targetId: other.id, skip: false },
      now + 20
    );
    assert.equal(badConfirmWithTarget.ok, false);
    if (!badConfirmWithTarget.ok) assert.equal(badConfirmWithTarget.status, 400);
    assert.equal(rec.instinctCardUsed, false);
    assert.equal(room.nightActions.length, 0);

    const skipRes = gm.submitNightAction(
      { room, player: actor, isDisplayMode: false },
      { promptId, targetId: null, skip: true },
      now + 30
    );
    assert.equal(skipRes.ok, true);
    assert.equal(rec.instinctCardUsed, false);
    assert.equal(room.nightActions.length, 0);
    assert.equal(gm.buildClientState(room, actor, false).activePrompt?.submitted, true);

    // Follow-up confirm after skip rejected with 409 while shared timer runs
    const followUp = gm.submitNightAction(
      { room, player: actor, isDisplayMode: false },
      { promptId, targetId: null, skip: false },
      now + 100
    );
    assert.equal(followUp.ok, false);
    if (!followUp.ok) assert.equal(followUp.status, 409);
    assert.equal(rec.instinctCardUsed, false);
    assert.equal(room.nightActions.length, 0);

    // Assassin acts during the same shared window, then night resolves at deadline
    assert.equal(gm.submitNightAction({ room, player: assassin, isDisplayMode: false }, { promptId: 'prm-assassin-next', targetId: other.id, skip: false }, now + 1500).ok, true);
    assert.equal(room.phase, 'NIGHT_ACTIONS');
    gm.tick(room.phaseDeadlineAt!);
    assert.equal(room.phase, 'MORNING_ANNOUNCEMENT');
    assert.equal((room.privateEvents.get(actor.id) ?? []).some((e) => e.title === 'Last Witness Clue'), false);
    assert.equal(rec.instinctCardUsed, false);
  }

  // 2. Last Witness confirm + already-consumed rejection
  {
    const { gm, room, actor, rec, assassin, other, promptId, now } = setupCardRoom('last_witness');
    const confirmRes = gm.submitNightAction(
      { room, player: actor, isDisplayMode: false },
      { promptId, targetId: null, skip: false },
      now
    );
    assert.equal(confirmRes.ok, true);
    assert.equal(rec.instinctCardUsed, false);
    assert.equal(room.nightActions.length, 1);
    assert.equal(room.nightActions[0].targetId, null);

    assert.equal(gm.submitNightAction({ room, player: assassin, isDisplayMode: false }, { promptId: 'prm-assassin-next', targetId: other.id, skip: false }, now + 1500).ok, true);
    gm.tick(room.phaseDeadlineAt!);
    assert.equal(room.phase, 'MORNING_ANNOUNCEMENT');
    assert.equal((room.privateEvents.get(actor.id) ?? []).some((e) => e.title === 'Last Witness Clue'), true);
    // Original room.roles record stays consumed
    assert.equal(room.roles.get(actor.id)!.instinctCardUsed, true);

    // Attempting to re-activate a previously consumed card fails with 409
    room.phase = 'NIGHT_ACTIONS';
    room.dayNumber += 1;
    room.nightActions = [];
    room.nightQueue = [{ actorId: actor.id, actionType: 'instinct_card', priority: 100, promptId: 'prm-reuse' }];
    room.nightQueueIndex = 0;
    room.phaseDeadlineAt = now + 60_000;
    room.nightStepDeadlineAt = null;
    room.pendingAdvanceAfterSubmitTimer = null;
    const reuseRes = gm.submitNightAction(
      { room, player: actor, isDisplayMode: false },
      { promptId: 'prm-reuse', targetId: null, skip: false },
      now + 10_000
    );
    assert.equal(reuseRes.ok, false);
    if (!reuseRes.ok) assert.equal(reuseRes.status, 409);
    assert.equal(room.nightActions.length, 0);
  }

  // 3. Self Defense: skip leaves actor vulnerable & unconsumed; confirm protects & consumes
  {
    const { gm, room, actor, rec, assassin, promptId, now } = setupCardRoom('self_defense');
    assert.equal(
      gm.submitNightAction({ room, player: actor, isDisplayMode: false }, { promptId, targetId: null, skip: true }, now).ok,
      true
    );
    assert.equal(rec.instinctCardUsed, false);
    assert.equal(room.nightActions.length, 0);
    assert.equal(
      gm.submitNightAction({ room, player: assassin, isDisplayMode: false }, { promptId: 'prm-assassin-next', targetId: actor.id, skip: false }, now + 1500).ok,
      true
    );
    gm.tick(room.phaseDeadlineAt!);
    assert.equal(room.phase, 'MORNING_ANNOUNCEMENT');
    assert.equal(actor.isAlive, false, 'Skipping Self Defense must not protect the actor');
    assert.equal(rec.instinctCardUsed, false);
  }
  {
    const { gm, room, actor, rec, assassin, promptId, now } = setupCardRoom('self_defense');
    assert.equal(
      gm.submitNightAction({ room, player: actor, isDisplayMode: false }, { promptId, targetId: null, skip: false }, now).ok,
      true
    );
    assert.equal(rec.instinctCardUsed, false);
    assert.equal(
      gm.submitNightAction({ room, player: assassin, isDisplayMode: false }, { promptId: 'prm-assassin-next', targetId: actor.id, skip: false }, now + 1500).ok,
      true
    );
    gm.tick(room.phaseDeadlineAt!);
    assert.equal(room.phase, 'MORNING_ANNOUNCEMENT');
    assert.equal(actor.isAlive, true, 'Confirming Self Defense must protect the actor');
    assert.equal(room.roles.get(actor.id)!.instinctCardUsed, true);
  }

  // 4. Observation: confirm rejects null target, valid target delivers note & consumes; skip delivers nothing & keeps card
  {
    const { gm, room, actor, rec, assassin, other, promptId, now } = setupCardRoom('observation');
    const nullConfirm = gm.submitNightAction(
      { room, player: actor, isDisplayMode: false },
      { promptId, targetId: null, skip: false },
      now
    );
    assert.equal(nullConfirm.ok, false);
    if (!nullConfirm.ok) assert.equal(nullConfirm.status, 400);
    assert.equal(rec.instinctCardUsed, false);
    assert.equal(room.nightActions.length, 0);

    assert.equal(
      gm.submitNightAction({ room, player: actor, isDisplayMode: false }, { promptId, targetId: other.id, skip: false }, now + 10).ok,
      true
    );
    assert.equal(rec.instinctCardUsed, false);
    assert.equal(
      gm.submitNightAction({ room, player: assassin, isDisplayMode: false }, { promptId: 'prm-assassin-next', targetId: null, skip: true }, now + 1500).ok,
      true
    );
    gm.tick(room.phaseDeadlineAt!);
    assert.equal(room.phase, 'MORNING_ANNOUNCEMENT');
    assert.equal((room.privateEvents.get(actor.id) ?? []).some((e) => e.title === 'Observation Note'), true);
    assert.equal(room.roles.get(actor.id)!.instinctCardUsed, true);
  }
  {
    const { gm, room, actor, rec, assassin, promptId, now } = setupCardRoom('observation');
    assert.equal(
      gm.submitNightAction({ room, player: actor, isDisplayMode: false }, { promptId, targetId: null, skip: true }, now).ok,
      true
    );
    assert.equal(rec.instinctCardUsed, false);
    assert.equal(room.nightActions.length, 0);
    assert.equal(
      gm.submitNightAction({ room, player: assassin, isDisplayMode: false }, { promptId: 'prm-assassin-next', targetId: null, skip: true }, now + 1500).ok,
      true
    );
    gm.tick(room.phaseDeadlineAt!);
    assert.equal(room.phase, 'MORNING_ANNOUNCEMENT');
    assert.equal((room.privateEvents.get(actor.id) ?? []).some((e) => e.title === 'Observation Note'), false);
    assert.equal(rec.instinctCardUsed, false);
  }

  // 5. Anonymous Tip: confirm delivers tip & consumes; skip delivers nothing & keeps card
  {
    const { gm, room, actor, rec, assassin, other, promptId, now } = setupCardRoom('anonymous_tip');
    assert.equal(
      gm.submitNightAction(
        { room, player: actor, isDisplayMode: false },
        { promptId, targetId: other.id, message: 'Trust no one.', skip: false },
        now
      ).ok,
      true
    );
    assert.equal(rec.instinctCardUsed, false);
    assert.equal(
      gm.submitNightAction({ room, player: assassin, isDisplayMode: false }, { promptId: 'prm-assassin-next', targetId: null, skip: true }, now + 1500).ok,
      true
    );
    gm.tick(room.phaseDeadlineAt!);
    assert.equal(room.phase, 'MORNING_ANNOUNCEMENT');
    assert.equal((room.privateEvents.get(other.id) ?? []).some((e) => e.title === 'Unsigned Note' && e.message === 'Trust no one.'), true);
    assert.equal((room.privateEvents.get(actor.id) ?? []).some((e) => e.title === 'Anonymous Tip Sent'), true);
    assert.equal(room.roles.get(actor.id)!.instinctCardUsed, true);
  }
  {
    const { gm, room, actor, rec, assassin, other, promptId, now } = setupCardRoom('anonymous_tip');
    assert.equal(
      gm.submitNightAction({ room, player: actor, isDisplayMode: false }, { promptId, targetId: null, skip: true }, now).ok,
      true
    );
    assert.equal(rec.instinctCardUsed, false);
    assert.equal(room.nightActions.length, 0);
    assert.equal(
      gm.submitNightAction({ room, player: assassin, isDisplayMode: false }, { promptId: 'prm-assassin-next', targetId: null, skip: true }, now + 1500).ok,
      true
    );
    gm.tick(room.phaseDeadlineAt!);
    assert.equal(room.phase, 'MORNING_ANNOUNCEMENT');
    assert.equal((room.privateEvents.get(other.id) ?? []).some((e) => e.title === 'Unsigned Note'), false);
    assert.equal(rec.instinctCardUsed, false);
  }

  // 6. Persistence & recovery preserves unconsumed card (and confirmed card resolves cleanly)
  {
    const { gm, store, room, actor, promptId, now } = setupCardRoom('last_witness', true);
    assert.equal(
      gm.submitNightAction({ room, player: actor, isDisplayMode: false }, { promptId, targetId: null, skip: true }, now).ok,
      true
    );
    await gm.flushPendingWrites();

    const gmRecovered = new AfterHoursGameManager(store);
    await gmRecovered.recoverFromPersistence(now + 200);
    const recoveredRoom = gmRecovered.getRoomByCode(room.code)!;
    assert.equal(recoveredRoom.roles.get(actor.id)!.instinctCardUsed, false);
    assert.equal(recoveredRoom.nightActions.length, 0);
  }
  {
    const { gm, store, room, actor, assassin, promptId, now } = setupCardRoom('last_witness', true);
    assert.equal(
      gm.submitNightAction({ room, player: actor, isDisplayMode: false }, { promptId, targetId: null, skip: false }, now).ok,
      true
    );
    await gm.flushPendingWrites();

    const gmRecovered = new AfterHoursGameManager(store);
    await gmRecovered.recoverFromPersistence(now + 200);
    const recoveredRoom = gmRecovered.getRoomByCode(room.code)!;
    assert.equal(recoveredRoom.roles.get(actor.id)!.instinctCardUsed, false);
    assert.equal(gmRecovered.buildClientState(recoveredRoom, recoveredRoom.players.get(actor.id)!, false).activePrompt?.submitted, true);
    assert.equal(
      gmRecovered.submitNightAction(
        { room: recoveredRoom, player: recoveredRoom.players.get(assassin.id)!, isDisplayMode: false },
        { promptId: 'prm-assassin-next', targetId: null, skip: true },
        now + 1500
      ).ok,
      true
    );
    gmRecovered.tick(recoveredRoom.phaseDeadlineAt!);
    assert.equal(recoveredRoom.phase, 'MORNING_ANNOUNCEMENT');
    assert.equal((recoveredRoom.privateEvents.get(actor.id) ?? []).some((e) => e.title === 'Last Witness Clue'), true);
    assert.equal(recoveredRoom.roles.get(actor.id)!.instinctCardUsed, true);
  }

  // 7. Static wiring checks for server Zod schema and client explicit skip flags
  const serverSrc = fs.readFileSync('server.ts', 'utf8');
  assert.equal(serverSrc.includes('skip: z.boolean().optional()'), true);
  const panelSrc = fs.readFileSync('src/components/player/NightActionPanel.tsx', 'utf8');
  assert.equal(panelSrc.includes('void onSubmit(null, undefined, true);'), true);
  assert.equal(panelSrc.includes('prompt.allowMessage ? tipMessage : undefined,\n              false'), true);
  const gamePageSrc = fs.readFileSync('src/pages/GamePage.tsx', 'utf8');
  assert.equal(gamePageSrc.includes("runAction('pause'"), true);
  assert.equal(gamePageSrc.includes("runAction('transferHost'"), true);
  assert.equal(gamePageSrc.includes("runAction('nightAction'"), true);
  assert.equal(gamePageSrc.includes("runAction('vote'"), true);
});

test('Voting reliability regression: untimed immutable ballots, manual Abstain, closed phase guard, and UI lock state', () => {
  const createVotingRoom = () => {
    const gm = new AfterHoursGameManager();
    const baseTime = 9_000_000;
    const created = gm.createRoom({ hostName: 'V1', hostAvatar: 'lantern', preset: 6, now: baseTime });
    for (let i = 2; i <= 6; i++) {
      gm.joinRoom({ roomCode: created.room.code, name: `V${i}`, avatar: 'mask', now: baseTime });
    }
    const hostSession = gm.authenticateToken(created.room.code, created.sessionToken)!;
    assert.equal(gm.startMatch(hostSession, baseTime).ok, true);
    // Advance into VOTING cleanly via state machine
    advanceThroughBriefing(gm, created.room, baseTime + 10_000); // NIGHT_INTRO
    gm.tick(created.room.phaseDeadlineAt! + 10); // NIGHT_ACTIONS
    gm.tick(created.room.phaseDeadlineAt!); // MORNING_ANNOUNCEMENT
    assert.equal(created.room.phase, 'MORNING_ANNOUNCEMENT');
    gm.tick(created.room.phaseDeadlineAt! + 10); // DISCUSSION
    assert.equal(created.room.phase, 'DISCUSSION');
    gm.tick(created.room.phaseDeadlineAt! + 10); // VOTING
    assert.equal(created.room.phase, 'VOTING');
    assert.equal(created.room.phaseDeadlineAt, null);
    return { gm, room: created.room };
  };

  // Scenario A: valid vote, immutable 409 lock, invalid targets, self-vote, dead target, completion tally
  {
    const { gm, room } = createVotingRoom();
    const players = Array.from(room.players.values());
    const voter = players[0];
    const targetA = players[1];
    const targetB = players[2];
    const deadTarget = players[3];
    deadTarget.isAlive = false;
    const now = room.phaseStartedAt + 500;

    // Self-vote rejected
    const selfRes = gm.submitVote({ room, player: voter, isDisplayMode: false }, voter.id, now);
    assert.equal(selfRes.ok, false);
    if (!selfRes.ok) assert.equal(selfRes.status, 400);

    // Nonexistent target rejected
    const missingRes = gm.submitVote({ room, player: voter, isDisplayMode: false }, 'no-such-player', now);
    assert.equal(missingRes.ok, false);
    if (!missingRes.ok) assert.equal(missingRes.status, 400);

    // Eliminated target rejected
    const deadRes = gm.submitVote({ room, player: voter, isDisplayMode: false }, deadTarget.id, now);
    assert.equal(deadRes.ok, false);
    if (!deadRes.ok) assert.equal(deadRes.status, 400);

    // Valid vote succeeds and is strictly immutable (409 on change or abstain)
    assert.equal(gm.submitVote({ room, player: voter, isDisplayMode: false }, targetA.id, now + 10).ok, true);
    assert.equal(room.votes.get(voter.id)?.targetId, targetA.id);

    const changeToAbstain = gm.submitVote({ room, player: voter, isDisplayMode: false }, null, now + 20);
    assert.equal(changeToAbstain.ok, false);
    if (!changeToAbstain.ok) assert.equal(changeToAbstain.status, 409);

    const changeToOther = gm.submitVote({ room, player: voter, isDisplayMode: false }, targetB.id, now + 30);
    assert.equal(changeToOther.ok, false);
    if (!changeToOther.ok) assert.equal(changeToOther.status, 409);
    assert.equal(room.votes.get(voter.id)?.targetId, targetA.id);

    // Remaining living voters abstain manually -> closes cleanly into EXECUTION
    for (const p of players.filter((pl) => pl.isAlive && pl.id !== voter.id)) {
      assert.equal(gm.submitVote({ room, player: p, isDisplayMode: false }, null, now + 50).ok, true);
    }
    assert.equal(room.phase, 'EXECUTION');
    assert.equal(room.lastVoteSummary?.eliminatedPlayerId, targetA.id);
    assert.equal(room.lastVoteSummary?.abstainCount, 4);
  }

  // Scenario B: closed phase rejects late ballots without altering tally
  {
    const { gm, room } = createVotingRoom();
    const players = Array.from(room.players.values());
    const voter = players[0];
    const target = players[1];
    for (const p of players) {
      assert.equal(gm.submitVote({ room, player: p, isDisplayMode: false }, null, room.phaseStartedAt + 100).ok, true);
    }
    assert.equal(room.phase, 'EXECUTION');
    const summaryBefore = JSON.stringify(room.lastVoteSummary);

    const lateClosed = gm.submitVote({ room, player: voter, isDisplayMode: false }, target.id, room.phaseStartedAt + 200);
    assert.equal(lateClosed.ok, false);
    if (!lateClosed.ok) {
      assert.equal(lateClosed.status, 400);
      assert.equal(lateClosed.error, VOTING_CLOSED_PHASE_ERROR);
    }
    assert.equal(JSON.stringify(room.lastVoteSummary), summaryBefore);
  }

  // Scenario C: error classification for state refresh after late/closed rejection
  assert.equal(isVotingClosedError(Object.assign(new Error(VOTING_DEADLINE_EXPIRED_ERROR), { status: 408 })), true);
  assert.equal(isVotingClosedError(Object.assign(new Error(VOTING_CLOSED_PHASE_ERROR), { status: 400 })), true);
  assert.equal(isVotingClosedError(Object.assign(new Error('You cannot vote for yourself.'), { status: 400 })), false);
  assert.equal(isVotingClosedError(Object.assign(new Error('Invalid vote target.'), { status: 400 })), false);

  // Scenario D: VotingPanel shows Untimed, locks sealed ballots, and exposes Seal Final Vote + Abstain when open
  const selfPlayer = {
    id: 'p1',
    name: 'Alice',
    avatar: 'lantern' as const,
    isHost: true,
    isReady: true,
    isAlive: true,
    isConnected: true,
    seatIndex: 0,
    joinedAt: 1,
  };
  const otherPlayer = { ...selfPlayer, id: 'p2', name: 'Bob', isHost: false, seatIndex: 1 };
  const voteStatus = {
    votingOpen: true,
    myVoteTargetId: 'p2',
    hasVoted: true,
    votesCastCount: 1,
    eligibleVotersCount: 2,
    voteWeight: 1,
  };
  const lockedVoteHtml = renderToStaticMarkup(
    React.createElement(VotingPanel, {
      players: [selfPlayer, otherPlayer],
      self: selfPlayer,
      voteStatus,
      isPaused: false,
      submitting: false,
      onVote: async () => true,
    })
  );
  assert.equal(lockedVoteHtml.includes('Ballot Sealed'), true);
  assert.equal(lockedVoteHtml.includes('Votes are final and cannot be changed.'), true);
  assert.equal(lockedVoteHtml.includes('Change Secret Vote'), false);

  const openVoteHtml = renderToStaticMarkup(
    React.createElement(VotingPanel, {
      players: [selfPlayer, otherPlayer],
      self: selfPlayer,
      voteStatus: { ...voteStatus, hasVoted: false, myVoteTargetId: null },
      isPaused: false,
      submitting: false,
      onVote: async () => true,
    })
  );
  assert.equal(openVoteHtml.includes('Untimed'), true);
  assert.equal(openVoteHtml.includes('Seal Final Vote'), true);
  assert.doesNotMatch(openVoteHtml, /<button[^>]*disabled=""[^>]*>Abstain<\/button>/);

  // Scenario E: static wiring check that App refreshes state on closed/late voting error and VotingPanel awaits abstain
  const appSrc = fs.readFileSync('src/App.tsx', 'utf8');
  assert.equal(appSrc.includes('isVotingClosedError(err)'), true);
  const votePanelSrc = fs.readFileSync('src/components/voting/VotingPanel.tsx', 'utf8');
  assert.equal(votePanelSrc.includes('const ok = await onVote(null);'), true);
});

registerBotPlayerTests(test);
registerStageUpdateTests(test);
registerAutoBalanceAudioTests(test);
registerVotingVictoryTests(test);
registerImposterIntelligenceTests(test);
registerFlexibleNightActionsTests(test);
registerPhaseDeadlineReconcilerTests(test);
registerNightfallCountdownTests(test);
registerStageAMobileShellTests(test);
registerStageBMobileSkillDeckTests(test);
registerStageCAdaptiveTargetUxTests(test);
registerStageEFeatureAndVotingTests(test);
registerReleasePrepNarratorTests(test);
registerHeaderFullscreenToggleTests(test);
registerQuickReliabilityFixTests(test);
registerRoleEncyclopediaTests(test);
registerStage2DualModeTests(test);
registerStage3ThreeEngineTests(test);
registerStage4ThreeGameplayHudTests(test);
registerStage4PrivacyLifecycleTests(test);
registerStage5AudioLightingChoreographyTests(test);
registerStage6bBotPlayerSystemTests(test);
registerStage6cBotIntelligenceTests(test);
registerStage6dBotMovementTests(test);
import { registerStage6eFinalBotIntegrationTests } from './stage6eFinalBotIntegration.test.ts';
registerStage6eFinalBotIntegrationTests(test);
import { registerStage7bMultiZoneMovementTests } from './stage7bMultiZoneMovement.test.ts';
registerStage7bMultiZoneMovementTests(test);
import { registerStage7cPrivateBedroomsAndNightTests } from './stage7cPrivateBedroomsAndNight.test.ts';
registerStage7cPrivateBedroomsAndNightTests(test);
import { registerStage7dTheManorsJudgmentTests } from './stage7dTheManorsJudgment.test.ts';
registerStage7dTheManorsJudgmentTests(test);
import { registerStage7e1GhostRealmFoundationTests } from './stage7e1GhostRealmFoundation.test.ts';
registerStage7e1GhostRealmFoundationTests(test);
import { registerStage7e2e3fCompletionTests } from './stage7e2e3fCompletion.test.ts';
registerStage7e2e3fCompletionTests(test);
import { registerStage7f1GhostEvidenceReliabilityTests } from './stage7f1GhostEvidenceReliability.test.ts';
registerStage7f1GhostEvidenceReliabilityTests(test);
import { registerStage8aLandscapeHudTests } from './stage8aLandscapeHud.test.ts';
registerStage8aLandscapeHudTests(test);
import { registerStage8bSmoothMovementTests } from './stage8bSmoothMovement.test.ts';
registerStage8bSmoothMovementTests(test);
import { registerStage8b2LocalPlaytestCorrectionsTests } from './stage8b2LocalPlaytestCorrections.test.ts';
registerStage8b2LocalPlaytestCorrectionsTests(test);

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
