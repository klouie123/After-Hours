import assert from 'node:assert/strict';
import fs from 'node:fs';
import { AfterHoursGameManager, DEFAULT_PLAYER_DISCONNECT_GRACE_MS } from '../server/gameManager.ts';
import { InMemoryPersistenceStore } from '../server/persistence/inMemoryStore.ts';
import { canTransition, getNextDefaultPhase } from '../game/engine/stateMachine.ts';
import { ROLE_REGISTRY } from '../game/roles/roleRegistry.ts';
import {
  SIGNIFICANT_CREW_ROLES,
  buildMorningAnnouncementNarration,
  isSignificantCrewRole,
} from '../game/narration/narratorTemplates.ts';
import { AfterHoursAudioEngine } from '../src/services/audio.ts';
import { AUDIO_ASSET_MANIFEST, PHASE_ATMOSPHERE } from '../src/services/audioRegistry.ts';
import { localizeNarratorEvent } from '../src/services/narrationLocalization.ts';

type TestFn = (name: string, fn: () => void | Promise<void>) => void;

function createSixPlayerRoom(
  gm: AfterHoursGameManager,
  baseTime: number,
  options?: { revealRoleOnElimination?: boolean }
) {
  const created = gm.createRoom({
    hostName: 'Host',
    hostAvatar: 'lantern',
    preset: 6,
    now: baseTime,
  });
  const tokens: string[] = [created.sessionToken];
  for (let i = 2; i <= 6; i++) {
    const joined = gm.joinRoom({
      roomCode: created.room.code,
      name: `P${i}`,
      avatar: 'mask',
      now: baseTime,
    });
    assert.equal(joined.ok, true);
    if (joined.ok) tokens.push(joined.sessionToken);
  }
  if (options?.revealRoleOnElimination !== undefined) {
    created.room.settings.revealRoleOnElimination = options.revealRoleOnElimination;
  }
  return {
    room: created.room,
    host: created.host,
    hostToken: created.sessionToken,
    tokens,
    sessions: tokens.map((t) => gm.authenticateToken(created.room.code, t)!),
  };
}

function advanceAllBriefingHumans(gm: AfterHoursGameManager, roomCode: string, tokens: string[], now: number): void {
  for (const token of tokens) {
    const session = gm.authenticateToken(roomCode, token);
    if (session?.player && session.player.isAlive && !session.player.isBot && !session.player.isReady) {
      const res = gm.setReady(session, true, now);
      assert.equal(res.ok, true);
    }
  }
}

export function registerStageUpdateTests(test: TestFn): void {
  // --- STAGE 1: Mobile sync & sealed role card contracts ---
  test('Stage 1 contracts: WS revision pong, bounded fallback poll, single-fire expiry, and WebKit-safe role card', () => {
    const serverSrc = fs.readFileSync('server.ts', 'utf8');
    assert.equal(serverSrc.includes("type: 'pong'"), true);
    assert.equal(serverSrc.includes('revision:'), true);
    assert.equal(serverSrc.includes('phase:'), true);

    const rtSrc = fs.readFileSync('src/services/realtime.ts', 'utf8');
    assert.equal(rtSrc.includes('getLocalRevision'), true);
    assert.equal(rtSrc.includes('onRevisionMismatch'), true);
    assert.equal(rtSrc.includes('onFallbackPoll'), true);
    assert.equal(rtSrc.includes('VISIBILITY_STALE_CHECK_MS'), true);

    const timerSrc = fs.readFileSync('src/components/shared/CountdownTimer.tsx', 'utf8');
    assert.equal(timerSrc.includes('onExpire'), true);
    assert.equal(timerSrc.includes('firedDeadlineRef'), true);

    const css = fs.readFileSync('src/index.css', 'utf8');
    assert.equal(css.includes('-webkit-perspective'), true);
    assert.equal(css.includes('-webkit-transform-style'), true);
    assert.equal(css.includes('.card-face-front'), true);
    assert.equal(css.includes('.card-face-back'), true);

    const cardSrc = fs.readFileSync('src/components/roles/PrivateRoleCard.tsx', 'utf8');
    assert.equal(cardSrc.includes('inlineMode'), true);
    assert.equal(cardSrc.includes('pointerEvents:'), true);
    assert.equal(cardSrc.includes('aria-hidden'), true);
    assert.equal(cardSrc.includes('visibility:'), true);
    assert.equal(cardSrc.includes('specialInstructions'), true);
    // Outer backface-hidden planes must not have overflow-hidden/overflow-y-auto (prevents WebKit 3D bleed)
    assert.equal(/card-face-(?:front|back)[^"]*overflow-(?:hidden|y-auto)/.test(cardSrc), false);
  });

  // --- STAGE 2: ROLE_BRIEFING & Imposter chat phase gate ---
  test('Stage 2: ROLE_BRIEFING requires self-only human readiness, blocks force-advance, gates Imposter chat until NIGHT_INTRO, and preserves Display Mode isolation', async () => {
    assert.equal(canTransition('ROLE_ASSIGNMENT', 'ROLE_BRIEFING'), true);
    assert.equal(canTransition('ROLE_ASSIGNMENT', 'NIGHT_INTRO'), false);
    assert.equal(canTransition('ROLE_BRIEFING', 'NIGHT_INTRO'), true);
    assert.equal(getNextDefaultPhase('ROLE_ASSIGNMENT'), 'ROLE_BRIEFING');
    assert.equal(getNextDefaultPhase('ROLE_BRIEFING'), 'NIGHT_INTRO');

    const store = new InMemoryPersistenceStore();
    const gm = new AfterHoursGameManager(store);
    const t0 = 20_000_000;
    const { room, hostToken, tokens, sessions } = createSixPlayerRoom(gm, t0);
    const hostSession = sessions[0];
    const display = gm.joinDisplay(room.code);
    assert.equal(display.ok, true);
    if (!display.ok) return;

    assert.equal(gm.startMatch(hostSession, t0).ok, true);
    assert.equal(room.phase, 'ROLE_ASSIGNMENT');
    assert.equal(room.dayNumber, 1);

    const impEntry = Array.from(room.roles.entries()).find(([, r]) => ROLE_REGISTRY[r.roleId].faction === 'imposter')!;
    const impPlayer = room.players.get(impEntry[0])!;

    // Imposter chat MUST be blocked (write & read) in ROLE_ASSIGNMENT
    const impWriteRA = gm.sendChatMessage(
      { room, player: impPlayer, isDisplayMode: false },
      { channel: 'imposter', body: 'Too early', now: t0 + 100 }
    );
    assert.equal(impWriteRA.ok, false);
    if (!impWriteRA.ok) assert.equal(impWriteRA.status, 403);
    assert.equal(
      gm.buildClientState(room, impPlayer, false).allowedChatChannels.includes('imposter'),
      false
    );

    // Advance ROLE_ASSIGNMENT -> ROLE_BRIEFING
    gm.tick(room.phaseDeadlineAt! + 10);
    assert.equal(room.phase, 'ROLE_BRIEFING');
    assert.equal(room.dayNumber, 1);
    assert.equal(room.phaseDeadlineAt, null);

    // Host cannot force-advance ROLE_BRIEFING
    const forceRes = gm.requestAdvance(hostSession, t0 + 20_000);
    assert.equal(forceRes.ok, false);
    if (!forceRes.ok) assert.equal(forceRes.status, 400);

    // Imposter chat MUST still be blocked in ROLE_BRIEFING
    const impWriteRB = gm.sendChatMessage(
      { room, player: impPlayer, isDisplayMode: false },
      { channel: 'imposter', body: 'Still too early', now: t0 + 20_100 }
    );
    assert.equal(impWriteRB.ok, false);
    if (!impWriteRB.ok) assert.equal(impWriteRB.status, 403);
    assert.equal(
      gm.buildClientState(room, impPlayer, false).allowedChatChannels.includes('imposter'),
      false
    );

    // Shared display sees zero private info during ROLE_BRIEFING
    const dispState = gm.buildClientState(room, null, true);
    assert.equal(dispState.privateRole, null);
    assert.equal(dispState.activePrompt, null);
    assert.equal(dispState.chat.imposter.length, 0);

    // First 5 humans confirm ready — match MUST stay in ROLE_BRIEFING
    for (let i = 0; i < 5; i++) {
      assert.equal(gm.setReady(sessions[i], true, t0 + 21_000 + i).ok, true);
    }
    assert.equal(room.phase, 'ROLE_BRIEFING');
    assert.equal(gm.buildClientState(room, sessions[0].player, false).self?.briefingReady, true);
    assert.equal(gm.buildClientState(room, sessions[5].player, false).self?.briefingReady, false);

    // Trying to un-ready during ROLE_BRIEFING does not advance, and reconnect preserves readiness
    await gm.flushPendingWrites();
    const gmRec = new AfterHoursGameManager(store);
    await gmRec.recoverFromPersistence(t0 + 22_000);
    const recRoom = gmRec.getRoomByCode(room.code)!;
    assert.equal(recRoom.phase, 'ROLE_BRIEFING');
    const recHost = gmRec.authenticateToken(room.code, hostToken)!;
    assert.equal(recHost.player?.isReady, true);
    assert.equal(gmRec.buildClientState(recRoom, recHost.player, false).privateRole?.roleId, room.roles.get(recHost.player!.id)?.roleId);

    // Final human confirms ready -> transitions immediately to NIGHT_INTRO where Imposter chat OPENS
    const lastSession = gmRec.authenticateToken(room.code, tokens[5])!;
    assert.equal(gmRec.setReady(lastSession, true, t0 + 23_000).ok, true);
    assert.equal(recRoom.phase, 'NIGHT_INTRO');

    const recImp = recRoom.players.get(impPlayer.id)!;
    assert.equal(
      gmRec.buildClientState(recRoom, recImp, false).allowedChatChannels.includes('imposter'),
      true
    );
    assert.equal(
      gmRec.sendChatMessage(
        { room: recRoom, player: recImp, isDisplayMode: false },
        { channel: 'imposter', body: 'Night has fallen', now: t0 + 23_100 }
      ).ok,
      true
    );
  });

  // --- STAGE 2B: Bots auto-ready in ROLE_BRIEFING ---
  test('Stage 2b: Bots are automatically marked ready during ROLE_BRIEFING', async () => {
    const gm = new AfterHoursGameManager();
    const t0 = 21_000_000;
    const { room, host, sessionToken } = gm.createRoom({ hostName: 'SoloHost', hostAvatar: 'lantern', preset: 6, now: t0 });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    assert.equal((await gm.fillBotsToMin(hostSession, { profile: 'defensive' })).ok, true);
    assert.equal(gm.startMatch(hostSession, t0).ok, true);

    gm.tick(room.phaseDeadlineAt! + 10);
    assert.equal(room.phase, 'ROLE_BRIEFING');
    for (const p of room.players.values()) {
      if (p.isBot) assert.equal(p.isReady, true);
      else assert.equal(p.isReady, false);
    }

    // Only the human needs to confirm to enter NIGHT_INTRO
    assert.equal(gm.setReady(hostSession, true, t0 + 50_000).ok, true);
    assert.equal(room.phase, 'NIGHT_INTRO');
    assert.equal(host.isReady, true);
  });

  // --- STAGE 3: Simultaneous shared night timer & significant crew loss ---
  test('Stage 3: Shared night timer stays active after early submissions and emits simultaneous prompts', () => {
    const gm = new AfterHoursGameManager();
    const t0 = 22_000_000;
    const { room, tokens } = createSixPlayerRoom(gm, t0, { revealRoleOnElimination: false });
    gm.startMatch(gm.authenticateToken(room.code, tokens[0])!, t0);
    gm.tick(room.phaseDeadlineAt! + 10);
    advanceAllBriefingHumans(gm, room.code, tokens, t0 + 15_000);
    assert.equal(room.phase, 'NIGHT_INTRO');
    gm.tick(room.phaseDeadlineAt! + 10);
    assert.equal(room.phase, 'NIGHT_ACTIONS');
    assert.equal(room.nightStepDeadlineAt, null);
    const sharedDeadline = room.phaseDeadlineAt!;
    assert.ok(sharedDeadline > t0);

    // Every living queued actor gets their prompt simultaneously with the SAME shared deadline
    assert.ok(room.nightQueue.length >= 2);
    for (const item of room.nightQueue) {
      const actor = room.players.get(item.actorId)!;
      const st = gm.buildClientState(room, actor, false);
      assert.equal(st.activePrompt?.promptId, item.promptId);
      assert.equal(st.activePrompt?.deadlineAt, sharedDeadline);
      assert.equal(st.activePrompt?.submitted, false);
    }

    // Every actor submits/skips early -> night MUST stay open until sharedDeadline
    const earlyNow = room.phaseStartedAt + 1000;
    for (const item of room.nightQueue) {
      const actor = room.players.get(item.actorId)!;
      const res = gm.submitNightAction(
        { room, player: actor, isDisplayMode: false },
        { promptId: item.promptId, targetId: null, skip: true },
        earlyNow
      );
      assert.equal(res.ok, true);
      assert.equal(gm.buildClientState(room, actor, false).activePrompt?.submitted, true);
    }
    assert.equal(room.phase, 'NIGHT_ACTIONS', 'Early completion must NOT end shared night timer');
    gm.tick(sharedDeadline - 1);
    assert.equal(room.phase, 'NIGHT_ACTIONS');

    // Ticking at sharedDeadline resolves night cleanly once
    gm.tick(sharedDeadline);
    assert.equal(room.phase, 'MORNING_ANNOUNCEMENT');
    // Skipped instinct cards stay unconsumed
    for (const rec of room.roles.values()) {
      assert.equal(rec.instinctCardUsed, false);
    }
  });

  test('Stage 3b: Significant Crew loss teaser triggers ONLY for direct Assassin night_attack on allowlisted roles', () => {
    for (const role of ['detective', 'doctor', 'sheriff', 'bodyguard', 'tracker', 'psychic', 'mayor']) {
      assert.equal(SIGNIFICANT_CREW_ROLES.has(role as never), true);
      assert.equal(isSignificantCrewRole(role as never), true);
    }
    for (const role of ['crew_member', 'assassin', 'silencer', 'manipulator', 'framer', 'joker']) {
      assert.equal(isSignificantCrewRole(role as never), false);
    }

    // Direct night attack on allowlisted role -> teaser emitted, exact role NOT leaked when reveal=false
    const keyEvent = buildMorningAnnouncementNarration('nar-1', 2, [
      {
        name: 'Elena',
        reason: 'night_attack',
        significance: 'key_crew_loss',
      },
    ]);
    assert.equal(keyEvent.keyCrewLoss, true);
    assert.equal(keyEvent.audioKey, 'morning_key_crew_loss');
    assert.equal(
      keyEvent.lines.some((l) => l.includes('key member of the crew has been assassinated')),
      true
    );
    assert.equal(keyEvent.lines.join(' ').toLowerCase().includes('detective'), false);
    assert.equal(keyEvent.lines.join(' ').toLowerCase().includes('doctor'), false);

    // Bodyguard sacrifice / ordinary crew loss -> NO teaser
    const sacrificeEvent = buildMorningAnnouncementNarration('nar-2', 2, [
      {
        name: 'Marcus',
        reason: 'bodyguard_sacrifice',
        significance: 'standard',
      },
    ]);
    assert.equal(sacrificeEvent.keyCrewLoss, undefined);
    assert.equal(sacrificeEvent.audioKey, 'morning_deaths');
    assert.equal(
      sacrificeEvent.lines.some((l) => l.includes('key member of the crew has been assassinated')),
      false
    );
  });

  // --- STAGE 4: Untimed immutable voting, disconnect grace & bots ---
  test('Stage 4: Untimed immutable voting enforces 409 lock, manual Abstain, 60s disconnect grace, abandonment expiry without auto-abstain, and bot completion', async () => {
    assert.equal(DEFAULT_PLAYER_DISCONNECT_GRACE_MS, 60_000);

    const gm = new AfterHoursGameManager(undefined, { playerDisconnectGraceMs: 60_000 });
    const t0 = 23_000_000;
    const { room, tokens } = createSixPlayerRoom(gm, t0);
    gm.startMatch(gm.authenticateToken(room.code, tokens[0])!, t0);
    gm.tick(room.phaseDeadlineAt! + 10);
    advanceAllBriefingHumans(gm, room.code, tokens, t0 + 10_000);
    gm.tick(room.phaseDeadlineAt! + 10); // NIGHT_ACTIONS
    gm.tick(room.phaseDeadlineAt! + 10); // MORNING_ANNOUNCEMENT
    gm.tick(room.phaseDeadlineAt! + 10); // DISCUSSION
    gm.tick(room.phaseDeadlineAt! + 10); // VOTING

    assert.equal(room.phase, 'VOTING');
    assert.equal(room.phaseDeadlineAt, null);

    const players = Array.from(room.players.values());
    const [p0, p1, p2, p3, p4, p5] = players;
    p5.isAlive = false; // Dead player must NOT block completion

    // Manual abstain accepted and immutable (409 on any change)
    assert.equal(gm.submitVote({ room, player: p0, isDisplayMode: false }, null, t0 + 100_000).ok, true);
    const revote = gm.submitVote({ room, player: p0, isDisplayMode: false }, p1.id, t0 + 100_100);
    assert.equal(revote.ok, false);
    if (!revote.ok) assert.equal(revote.status, 409);

    // Players 1, 2, 3 cast final votes; p4 disconnects
    assert.equal(gm.submitVote({ room, player: p1, isDisplayMode: false }, p2.id, t0 + 100_200).ok, true);
    assert.equal(gm.submitVote({ room, player: p2, isDisplayMode: false }, p1.id, t0 + 100_300).ok, true);
    assert.equal(gm.submitVote({ room, player: p3, isDisplayMode: false }, p2.id, t0 + 100_400).ok, true);

    const p4Session = { room, player: p4, isDisplayMode: false };
    gm.markConnection(p4Session, false, t0 + 101_000);
    // Repeated close must NOT reset disconnectedAt
    gm.markConnection(p4Session, false, t0 + 115_000);
    assert.equal(p4.disconnectedAt, t0 + 101_000);

    // During grace window (59.999s), p4 remains eligible and voting stays open
    gm.tick(t0 + 101_000 + 59_999);
    assert.equal(room.phase, 'VOTING');
    assert.equal(gm.buildClientState(room, p4, false).self?.votingAbandoned, undefined);

    // Reconnect clears disconnectedAt cleanly and keeps voting open
    gm.markConnection(p4Session, true, t0 + 160_999);
    assert.equal(p4.disconnectedAt, null);
    gm.tick(t0 + 165_000);
    assert.equal(room.phase, 'VOTING');

    // Disconnect again and expire grace window -> formally abandoned, NO auto-abstain, resolves VOTING -> EXECUTION once
    gm.markConnection(p4Session, false, t0 + 170_000);
    gm.tick(t0 + 170_000 + 60_000);
    assert.equal(room.phase, 'EXECUTION');
    assert.equal(room.votes.has(p4.id), false, 'Abandoned voter must NEVER receive auto-abstain');
    assert.equal(room.lastVoteSummary?.totalVotes, 4); // p0 (abstain), p1, p2, p3
    assert.equal(room.lastVoteSummary?.abstainCount, 1);
    assert.equal(room.lastVoteSummary?.eliminatedPlayerId, p2.id);

    // Bots also vote cleanly during untimed VOTING (phaseDeadlineAt === null)
    const gmBots = new AfterHoursGameManager();
    const b0 = 24_000_000;
    const br = gmBots.createRoom({ hostName: 'BotHost', hostAvatar: 'lantern', preset: 6, now: b0 });
    const bh = gmBots.authenticateToken(br.room.code, br.sessionToken)!;
    assert.equal((await gmBots.fillBotsToMin(bh, { profile: 'aggressive' })).ok, true);
    gmBots.startMatch(bh, b0);
    br.room.phase = 'VOTING';
    br.room.dayNumber = 1;
    br.room.phaseDeadlineAt = null;
    br.room.votes = new Map();
    gmBots.processBots(br.room, b0 + 1000);
    gmBots.processBots(br.room, b0 + 10_000);
    assert.equal(br.room.votes.size, 5, 'All 5 bots must vote even when phaseDeadlineAt is null');
    assert.equal(br.room.phase, 'VOTING', 'Still waiting for human host vote');
  });

  // --- STAGE 5: Hybrid narrator localization & safe audio engine ---
  test('Stage 5: Audio engine deduplicates events, degrades silently for pending assets, and localizes Filipino preserving dynamic names', () => {
    const engine = new AfterHoursAudioEngine();
    engine.seedPlayedEvents([{ id: 'nar-hist-1' }]);
    assert.equal(engine.hasPlayedEvent('nar-hist-1'), true);
    assert.equal(
      engine.playNarratorEvent({
        id: 'nar-hist-1',
        type: 'phase_change',
        scene: 'manor_night',
        phase: 'NIGHT_INTRO',
        dayNumber: 1,
        title: 'Night',
        lines: ['Line'],
        timestamp: 1,
        audioKey: 'night_intro_first',
      }),
      false
    );

    // Pending asset stays silent (no error thrown, returns false)
    assert.equal(
      engine.playNarratorEvent({
        id: 'nar-new-1',
        type: 'morning_report',
        scene: 'morning_fog',
        phase: 'MORNING_ANNOUNCEMENT',
        dayNumber: 2,
        title: 'Dawn',
        lines: ['Line'],
        timestamp: 2,
        audioKey: 'morning_key_crew_loss',
      }),
      false
    );
    assert.equal(engine.hasPlayedEvent('nar-new-1'), true);

    // Manifest honesty check: every entry/locale marked ready MUST exist as a real non-empty file on disk
    for (const [key, entry] of Object.entries(AUDIO_ASSET_MANIFEST)) {
      for (const lang of ['en', 'fil'] as const) {
        const claimedReady = entry.readyLanguages ? Boolean(entry.readyLanguages[lang]) : entry.status === 'ready';
        const diskPath = `public${entry.paths[lang]}`;
        const exists = fs.existsSync(diskPath) && fs.statSync(diskPath).size > 2048;
        assert.equal(
          claimedReady,
          exists,
          `Manifest honesty mismatch for ${key} (${lang}): ready=${claimedReady}, fileExists=${exists}`
        );
      }
    }
    assert.ok(PHASE_ATMOSPHERE.ROLE_BRIEFING);
    assert.ok(PHASE_ATMOSPHERE.NIGHT_ACTIONS);

    // Filipino localization preserves dynamic casualty name and omits English teaser duplicate
    const morning = buildMorningAnnouncementNarration('nar-fil-1', 2, [
      { name: 'Clara', reason: 'night_attack', significance: 'key_crew_loss' },
    ]);
    const fil = localizeNarratorEvent(morning, 'fil');
    assert.equal(fil.title.includes('Ika-2 na Araw'), true);
    assert.equal(fil.lines.some((l) => l.includes('Clara')), true);
    assert.equal(fil.lines.some((l) => l.includes('mahalagang kasapi ng crew')), true);
    assert.equal(fil.lines.some((l) => l.includes('A key member of the crew')), false);
  });

  test('Audit regression: leaveRoom and recoverFromPersistence set disconnectedAt to avoid VOTING deadlocks, and ROLE_BRIEFING enforces pause freeze', async () => {
    // 1. ROLE_BRIEFING setReady must reject when match is paused
    const store = new InMemoryPersistenceStore();
    const gm = new AfterHoursGameManager(store, { playerDisconnectGraceMs: 60_000 });
    const t0 = 25_000_000;
    const { room, tokens } = createSixPlayerRoom(gm, t0);
    gm.startMatch(gm.authenticateToken(room.code, tokens[0])!, t0);
    gm.tick(room.phaseDeadlineAt! + 10);
    assert.equal(room.phase, 'ROLE_BRIEFING');

    // Five players mark ready; host pauses before last player marks ready
    for (let i = 0; i < 5; i++) {
      assert.equal(gm.setReady(gm.authenticateToken(room.code, tokens[i])!, true, t0 + 1000).ok, true);
    }
    const pauseRes = gm.pauseGame(gm.authenticateToken(room.code, tokens[0])!, { now: t0 + 2000 });
    assert.equal(pauseRes.ok, true);
    const pausedReady = gm.setReady(gm.authenticateToken(room.code, tokens[5])!, true, t0 + 2500);
    assert.equal(pausedReady.ok, false);
    if (!pausedReady.ok) assert.equal(pausedReady.status, 409);
    assert.equal(room.phase, 'ROLE_BRIEFING');
    assert.equal(room.pause.isPaused, true);

    assert.equal(gm.resumeGame(gm.authenticateToken(room.code, tokens[0])!, { now: t0 + 3000 }).ok, true);
    assert.equal(gm.setReady(gm.authenticateToken(room.code, tokens[5])!, true, t0 + 3500).ok, true);
    assert.equal(room.phase, 'NIGHT_INTRO');

    // 2. Reach VOTING and verify explicit leaveRoom without WS close starts 60s abandonment grace
    gm.tick(room.phaseDeadlineAt! + 10); // NIGHT_ACTIONS
    gm.tick(room.phaseDeadlineAt! + 10); // MORNING_ANNOUNCEMENT
    gm.tick(room.phaseDeadlineAt! + 10); // DISCUSSION
    gm.tick(room.phaseDeadlineAt! + 10); // VOTING
    assert.equal(room.phase, 'VOTING');

    const living = Array.from(room.players.values()).filter((p) => p.isAlive);
    assert.ok(living.length >= 4);
    for (let i = 0; i < living.length - 2; i++) {
      const target = living[(i + 1) % living.length];
      assert.equal(gm.submitVote({ room, player: living[i], isDisplayMode: false }, target.id, t0 + 120_000).ok, true);
    }
    const departing = living[living.length - 2];
    const crashedVoter = living[living.length - 1];
    gm.leaveRoom({ room, player: departing, isDisplayMode: false }, t0 + 121_000);
    assert.equal(departing.isConnected, false);
    assert.equal(departing.disconnectedAt, t0 + 121_000);
    assert.equal(crashedVoter.disconnectedAt ?? null, null);

    // 3. Simulate server restart during VOTING while crashedVoter was still connected and never returns:
    // recoverFromPersistence must initialize crashedVoter.disconnectedAt = recoveryTime so voting cannot deadlock
    await gm.flushPendingWrites();
    const gmRecovered = new AfterHoursGameManager(store, { playerDisconnectGraceMs: 60_000 });
    const recoveryTime = t0 + 130_000;
    await gmRecovered.recoverFromPersistence(recoveryTime);
    const recoveredRoom = gmRecovered.getRoomByCode(room.code)!;
    assert.equal(recoveredRoom.phase, 'VOTING');
    const recDeparted = recoveredRoom.players.get(departing.id)!;
    const recCrashed = recoveredRoom.players.get(crashedVoter.id)!;
    assert.equal(recDeparted.isConnected, false);
    assert.equal(recDeparted.disconnectedAt, t0 + 121_000);
    assert.equal(recCrashed.isConnected, false);
    assert.equal(recCrashed.disconnectedAt, recoveryTime);

    // At departing grace expiry (t0 + 181_000), departing is abandoned, but crashedVoter keeps voting open until recoveryTime + 60s
    gmRecovered.tick(t0 + 181_000);
    assert.equal(recoveredRoom.phase, 'VOTING');
    gmRecovered.tick(recoveryTime + 59_999);
    assert.equal(recoveredRoom.phase, 'VOTING');

    // At 60s post-recovery: unreturned crashedVoter is abandoned and voting resolves cleanly
    gmRecovered.tick(recoveryTime + 60_000);
    assert.equal(recoveredRoom.phase, 'EXECUTION');

    // QA-BUG-1 regression: VotingPanel must hide live "X of Y sealed" counter once tallySummary is present
    // so EXECUTION never displays impossible counts like "6 of 5 sealed" after elimination updates isAlive=false.
    const votingPanelSrc = fs.readFileSync('src/components/voting/VotingPanel.tsx', 'utf8');
    const sealedIdx = votingPanelSrc.indexOf('of {voteStatus.eligibleVotersCount} sealed');
    assert.ok(sealedIdx > 0, 'VotingPanel sealed counter must exist');
    const preceding = votingPanelSrc.slice(Math.max(0, sealedIdx - 220), sealedIdx);
    assert.equal(
      preceding.includes('!voteStatus.tallySummary'),
      true,
      'VotingPanel must guard the live sealed counter with !voteStatus.tallySummary'
    );
  });
}
