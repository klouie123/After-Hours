import assert from 'node:assert/strict';
import { AfterHoursGameManager } from '../server/gameManager.ts';
import { InMemoryPersistenceStore } from '../server/persistence/inMemoryStore.ts';
import { createDefaultSettings } from '../game/roles/roleRegistry.ts';
import { canTransition } from '../game/engine/stateMachine.ts';

type TestFn = (name: string, fn: () => void | Promise<void>) => void;

function createBriefingReadyRoom(baseTime: number, withStore = false) {
  const store = withStore ? new InMemoryPersistenceStore() : undefined;
  const gm = new AfterHoursGameManager(store);
  const created = gm.createRoom({
    hostName: 'Host',
    hostAvatar: 'lantern',
    minPlayers: 6,
    maxPlayers: 6,
    now: baseTime,
  });

  const tokens: string[] = [created.sessionToken];
  const players = [created.host];

  for (let i = 2; i <= 6; i++) {
    const joined = gm.joinRoom({
      roomCode: created.room.code,
      name: `P${i}`,
      avatar: 'mask',
      now: baseTime + i,
    });
    assert.equal(joined.ok, true);
    if (joined.ok) {
      tokens.push(joined.sessionToken);
      players.push(joined.player);
    }
  }

  const hostSession = gm.authenticateToken(created.room.code, created.sessionToken)!;
  assert.equal(gm.startMatch(hostSession, baseTime + 50).ok, true);

  if (created.room.phase === 'ROLE_ASSIGNMENT' && created.room.phaseDeadlineAt !== null) {
    gm.tick(created.room.phaseDeadlineAt);
  }
  assert.equal(created.room.phase, 'ROLE_BRIEFING');

  const enterTime = baseTime + 20_000;
  for (const token of tokens) {
    const session = gm.authenticateToken(created.room.code, token)!;
    if (session.player && session.player.isAlive && !session.player.isReady) {
      const res = gm.setReady(session, true, enterTime);
      assert.equal(res.ok, true);
    }
  }

  return { gm, store, room: created.room, hostSession, tokens, players, enterTime };
}

export function registerNightfallCountdownTests(test: TestFn): void {
  test('Nightfall Countdown (1): default duration is 15s and all other phase durations remain unchanged', () => {
    const defaults = createDefaultSettings(6);
    assert.equal(defaults.nightIntroDurationSec, 15);
    assert.equal(defaults.nightActionDurationSec, 30);
    assert.equal(defaults.morningDurationSec, 12);
    assert.equal(defaults.executionDurationSec, 12);
    assert.equal(defaults.roleRevealDurationSec, 18);
    assert.equal(defaults.discussionDurationSec, 120);
    assert.equal(defaults.votingDurationSec, 60);
  });

  test('Nightfall Countdown (2): server sets 15s deadline on Night 1 and advances strictly at >= deadline while Night Actions stays 30s', () => {
    const baseTime = 1_900_000_000_000;
    const { gm, room, enterTime } = createBriefingReadyRoom(baseTime);

    assert.equal(room.phase, 'NIGHT_INTRO');
    assert.equal(room.dayNumber, 1);
    assert.equal(room.phaseStartedAt, enterTime);
    assert.equal(room.phaseDeadlineAt, enterTime + 15_000);

    // Must NOT advance at the old 10s mark or 1ms before 15s
    gm.tick(enterTime + 10_000);
    assert.equal(room.phase, 'NIGHT_INTRO');
    gm.tick(enterTime + 14_999);
    assert.equal(room.phase, 'NIGHT_INTRO');

    // Advances cleanly to NIGHT_ACTIONS at exact 15s deadline
    const transitionTime = enterTime + 15_000;
    gm.tick(transitionTime);
    assert.equal(room.phase, 'NIGHT_ACTIONS');
    assert.equal(room.phaseStartedAt, transitionTime);
    // Shared Night Action timer remains unchanged at 30s
    assert.equal(room.phaseDeadlineAt, transitionTime + 30_000);
  });

  test('Nightfall Countdown (3): all connected players and shared display receive identical authoritative 15s deadline', () => {
    const baseTime = 1_900_000_100_000;
    const { gm, room, players, enterTime } = createBriefingReadyRoom(baseTime);
    const snapshotNow = enterTime + 3_250;

    const expectedDeadline = enterTime + 15_000;
    assert.equal(room.phaseDeadlineAt, expectedDeadline);

    for (const player of players) {
      const state = gm.buildClientState(room, player, false, snapshotNow);
      assert.equal(state.phase, 'NIGHT_INTRO');
      assert.equal(state.phaseDeadlineAt, expectedDeadline);
      assert.equal(state.serverTime, snapshotNow);
      assert.equal(state.phaseDeadlineAt! - state.serverTime, 11_750);
    }

    const displayState = gm.buildClientState(room, null, true, snapshotNow);
    assert.equal(displayState.phase, 'NIGHT_INTRO');
    assert.equal(displayState.phaseDeadlineAt, expectedDeadline);
    assert.equal(displayState.serverTime, snapshotNow);
    assert.equal(displayState.phaseDeadlineAt! - displayState.serverTime, 11_750);
  });

  test('Nightfall Countdown (4): pause and resume during NIGHT_INTRO preserve exact remaining time', () => {
    const baseTime = 1_900_000_200_000;
    const { gm, room, hostSession, players, enterTime } = createBriefingReadyRoom(baseTime);

    assert.equal(room.phase, 'NIGHT_INTRO');
    assert.equal(room.phaseDeadlineAt, enterTime + 15_000);

    // Pause after 4.2s elapsed -> 10.8s remaining
    const pauseAt = enterTime + 4_200;
    const pauseRes = gm.pauseGame(hostSession, { now: pauseAt });
    assert.equal(pauseRes.ok, true);
    assert.equal(room.pause.isPaused, true);
    assert.equal(room.pause.pausedRemainingMs, 10_800);
    assert.equal(room.phaseDeadlineAt, null);

    // Ticking well past original 15s deadline while paused must NOT advance
    gm.tick(enterTime + 30_000);
    assert.equal(room.phase, 'NIGHT_INTRO');

    // Resume 20s later -> deadline restores with exact 10.8s remaining
    const resumeAt = pauseAt + 20_000;
    const resumeRes = gm.resumeGame(hostSession, { now: resumeAt });
    assert.equal(resumeRes.ok, true);
    assert.equal(room.pause.isPaused, false);
    assert.equal(room.phaseDeadlineAt, resumeAt + 10_800);

    const viewAfterResume = gm.buildClientState(room, players[1], false, resumeAt);
    assert.equal(viewAfterResume.phaseDeadlineAt! - viewAfterResume.serverTime, 10_800);

    // Does not advance early, advances cleanly at restored deadline
    gm.tick(resumeAt + 10_799);
    assert.equal(room.phase, 'NIGHT_INTRO');
    gm.tick(resumeAt + 10_800);
    assert.equal(room.phase, 'NIGHT_ACTIONS');
    assert.equal(room.phaseDeadlineAt, resumeAt + 10_800 + 30_000);
  });

  test('Nightfall Countdown (5): reconnection restores exact remaining time and Night 2+ uses 15s deadline', async () => {
    const baseTime = 1_900_000_300_000;
    const { gm, store, room, tokens, enterTime } = createBriefingReadyRoom(baseTime, true);
    assert.equal(room.phase, 'NIGHT_INTRO');
    assert.equal(room.phaseDeadlineAt, enterTime + 15_000);

    await gm.flushPendingWrites();

    // Recover into a fresh manager instance mid-Nightfall (6.5s elapsed -> 8.5s remaining)
    const reconnectAt = enterTime + 6_500;
    const recoveredGm = new AfterHoursGameManager(store);
    await recoveredGm.recoverFromPersistence(reconnectAt);
    const reconnectedSession = recoveredGm.authenticateToken(room.code, tokens[2]);
    assert.ok(reconnectedSession && reconnectedSession.player);
    const restoredState = recoveredGm.buildClientState(
      reconnectedSession.room,
      reconnectedSession.player,
      false,
      reconnectAt
    );
    assert.equal(restoredState.phase, 'NIGHT_INTRO');
    assert.equal(restoredState.phaseDeadlineAt, enterTime + 15_000);
    assert.equal(restoredState.phaseDeadlineAt! - restoredState.serverTime, 8_500);

    // Progress naturally through Night 1 -> Morning -> Discussion -> Voting (tie) -> Execution -> VICTORY_CHECK -> Night 2
    assert.equal(canTransition('VICTORY_CHECK', 'NIGHT_INTRO'), true);
    gm.tick(enterTime + 15_000); // NIGHT_ACTIONS
    assert.equal(room.phase, 'NIGHT_ACTIONS');
    gm.tick(room.phaseDeadlineAt!); // MORNING_ANNOUNCEMENT
    assert.equal(room.phase, 'MORNING_ANNOUNCEMENT');
    gm.tick(room.phaseDeadlineAt!); // DISCUSSION
    assert.equal(room.phase, 'DISCUSSION');
    gm.tick(room.phaseDeadlineAt!); // VOTING
    assert.equal(room.phase, 'VOTING');

    for (const token of tokens) {
      const session = gm.authenticateToken(room.code, token)!;
      if (session.player && session.player.isAlive) {
        assert.equal(gm.submitVote(session, null, room.phaseStartedAt + 500).ok, true);
      }
    }
    assert.equal(room.phase, 'EXECUTION');
    const night2Start = room.phaseDeadlineAt!;
    gm.tick(night2Start);
    assert.equal(room.phase, 'NIGHT_INTRO');
    assert.equal(room.dayNumber, 2);
    assert.equal(room.phaseDeadlineAt, night2Start + 15_000);
  });
}
