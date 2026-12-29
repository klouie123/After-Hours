import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { ClientGameState, GamePhase } from '../shared/types.ts';
import {
  DEFAULT_DEADLINE_MAX_ATTEMPTS,
  DEFAULT_DEADLINE_MAX_DELAY_MS,
  DEFAULT_DEADLINE_MAX_WINDOW_MS,
  DEFAULT_DEADLINE_RETRY_DELAYS_MS,
  PhaseDeadlineReconciler,
  type RefreshStateResult,
} from '../src/services/phaseDeadlineReconciler.ts';

type TestFn = (name: string, fn: () => void | Promise<void>) => void;

interface FakeTimer {
  id: number;
  fireAt: number;
  delayMs: number;
  fn: () => void;
  cleared: boolean;
}

function createFakeClock(startMs = 1_000_000) {
  let now = startMs;
  let nextId = 1;
  const timers = new Map<number, FakeTimer>();

  return {
    now: () => now,
    setTimerFn: (fn: () => void, delayMs: number) => {
      const id = nextId++;
      timers.set(id, { id, fireAt: now + delayMs, delayMs, fn, cleared: false });
      return id as unknown as ReturnType<typeof globalThis.setTimeout>;
    },
    clearTimerFn: (rawId: ReturnType<typeof globalThis.setTimeout>) => {
      const id = rawId as unknown as number;
      const entry = timers.get(id);
      if (entry) {
        entry.cleared = true;
        timers.delete(id);
      }
    },
    pendingTimers: () => Array.from(timers.values()).filter((t) => !t.cleared),
    async advanceBy(ms: number): Promise<void> {
      const target = now + ms;
      await flushMicrotasks(4);
      while (true) {
        const due = Array.from(timers.values())
          .filter((t) => !t.cleared && t.fireAt <= target)
          .sort((a, b) => a.fireAt - b.fireAt || a.id - b.id)[0];
        if (!due) break;
        now = due.fireAt;
        timers.delete(due.id);
        due.cleared = true;
        due.fn();
        await flushMicrotasks(4);
      }
      now = target;
    },
  };
}

function makeClientState(overrides?: Partial<{
  roomCode: string;
  phase: GamePhase;
  phaseDeadlineAt: number | null;
  revision: number;
  isPaused: boolean;
}>): ClientGameState {
  return {
    roomId: 'room-1',
    roomCode: overrides?.roomCode ?? 'ABCD12',
    phase: overrides?.phase ?? 'NIGHT_ACTIONS',
    dayNumber: 1,
    revision: overrides?.revision ?? 10,
    serverTime: 1_000_000,
    phaseStartedAt: 970_000,
    phaseDeadlineAt:
      overrides && 'phaseDeadlineAt' in overrides ? (overrides.phaseDeadlineAt ?? null) : 1_000_000,
    isDisplayMode: false,
    privateRole: null,
    hasNightActionPending: false,
    pause: {
      isPaused: overrides?.isPaused ?? false,
      pausedByPlayerId: overrides?.isPaused ? 'host-1' : null,
      pausedByName: overrides?.isPaused ? 'Host' : null,
      pausedAt: overrides?.isPaused ? 999_000 : null,
      pausedFromPhase: overrides?.isPaused ? (overrides?.phase ?? 'NIGHT_ACTIONS') : null,
      pausedRemainingMs: overrides?.isPaused ? 5_000 : null,
      canResume: false,
      pauseVersion: 1,
      initiatorConnected: true,
    },
    players: [],
    self: null,
    allowedChatChannels: ['public'],
    chat: { lobby: [], public: [], imposter: [], ghost: [] },
    narrator: {
      id: 'ev-1',
      type: 'phase_change',
      dayNumber: 1,
      phase: overrides?.phase ?? 'NIGHT_ACTIONS',
      title: 'Nightfall',
      lines: ['The manor sleeps.'],
      scene: 'manor_night',
      audioKey: 'night_intro_0',
      timestamp: 990_000,
    },
    narratorHistory: [],
    privateEvents: [],
    activePrompt: null,
    voteStatus: null,
    victory: null,
    settings: {
      gameMode: '2d',
      minPlayers: 6,
      maxPlayers: 10,
      preset: 6,
      enabledRoles: [],
      roleCounts: {},
      discussionDurationSec: 60,
      votingDurationSec: 60,
      nightActionDurationSec: 30,
      morningDurationSec: 12,
      executionDurationSec: 10,
      roleRevealDurationSec: 8,
      nightIntroDurationSec: 8,
      revealRoleOnElimination: true,
      tieEliminatesNobody: true,
      allowLateJoin: false,
      imposterChatEnabled: true,
      allowInstinctCards: true,
      narratorTextSpeed: 'normal',
      audioEnabled: true,
      soundEffectsEnabled: true,
      captionsEnabled: true,
    },
    isQaBotMatch: false,
  };
}

async function flushMicrotasks(turns = 8): Promise<void> {
  for (let i = 0; i < turns; i++) {
    await Promise.resolve();
  }
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

export function registerPhaseDeadlineReconcilerTests(test: TestFn): void {
  test('D-01 (1): Normal phase transition resolves immediately on first refresh and stops', async () => {
    const clock = createFakeClock(1_000_000);
    let current = makeClientState({ phase: 'NIGHT_ACTIONS', phaseDeadlineAt: 1_000_000, revision: 10 });
    let calls = 0;

    const reconciler = new PhaseDeadlineReconciler({
      getCurrentState: () => current,
      refreshState: async () => {
        calls += 1;
        current = makeClientState({
          phase: 'MORNING_ANNOUNCEMENT',
          phaseDeadlineAt: 1_020_000,
          revision: 11,
        });
        return { ok: true, state: current };
      },
      nowFn: clock.now,
      setTimerFn: clock.setTimerFn,
      clearTimerFn: clock.clearTimerFn,
    });

    assert.equal(
      reconciler.start({ roomCode: 'ABCD12', phase: 'NIGHT_ACTIONS', deadlineAt: 1_000_000 }),
      true
    );
    await Promise.resolve();
    await Promise.resolve();

    assert.equal(calls, 1);
    assert.equal(current.phase, 'MORNING_ANNOUNCEMENT');
    assert.equal(reconciler.isActive(), false);
    assert.equal(clock.pendingTimers().length, 0);
  });

  test('D-01 (2): Server transition delayed beyond 3 seconds keeps polling with bounded backoff until transition arrives', async () => {
    const clock = createFakeClock(1_000_000);
    let current = makeClientState({ phase: 'DISCUSSION', phaseDeadlineAt: 1_000_000, revision: 20 });
    const callTimes: number[] = [];

    const reconciler = new PhaseDeadlineReconciler({
      getCurrentState: () => current,
      refreshState: async () => {
        callTimes.push(clock.now() - 1_000_000);
        // Simulate server not transitioning until 6.5s after local countdown reached 00:00
        if (clock.now() - 1_000_000 >= 6_500) {
          current = makeClientState({ phase: 'VOTING', phaseDeadlineAt: null, revision: 21 });
        }
        return { ok: true, state: current };
      },
      nowFn: clock.now,
      setTimerFn: clock.setTimerFn,
      clearTimerFn: clock.clearTimerFn,
    });

    reconciler.start({ roomCode: 'ABCD12', phase: 'DISCUSSION', deadlineAt: 1_000_000 });
    await clock.advanceBy(0);
    assert.equal(reconciler.isActive(), true);
    assert.equal(current.phase, 'DISCUSSION'); // Never advances locally!

    // Advance past the old 3s cutoff — must keep polling!
    await clock.advanceBy(4_000);
    assert.equal(reconciler.isActive(), true);
    assert.equal(current.phase, 'DISCUSSION');

    // Advance to 8s — catches the 6.5s server transition and stops cleanly
    await clock.advanceBy(4_000);
    assert.equal(current.phase, 'VOTING');
    assert.equal(reconciler.isActive(), false);
    assert.equal(clock.pendingTimers().length, 0);

    // Confirm backoff sequence matches DEFAULT_DEADLINE_RETRY_DELAYS_MS (0, 600, 1800, 3800, 7300)
    assert.deepEqual(callTimes, [0, 600, 1800, 3800, 7300]);
  });

  test('D-01 (3): Unrelated same-phase WS updates do not kill deadline reconciliation while WS is silent on transition', async () => {
    const clock = createFakeClock(1_000_000);
    let current = makeClientState({ phase: 'NIGHT_ACTIONS', phaseDeadlineAt: 1_000_000, revision: 30 });
    let calls = 0;

    const reconciler = new PhaseDeadlineReconciler({
      getCurrentState: () => current,
      refreshState: async () => {
        calls += 1;
        if (calls >= 3) {
          current = makeClientState({ phase: 'MORNING_ANNOUNCEMENT', phaseDeadlineAt: 1_015_000, revision: 35 });
        }
        return { ok: true, state: current };
      },
      nowFn: clock.now,
      setTimerFn: clock.setTimerFn,
      clearTimerFn: clock.clearTimerFn,
    });

    reconciler.start({ roomCode: 'ABCD12', phase: 'NIGHT_ACTIONS', deadlineAt: 1_000_000 });
    await clock.advanceBy(0);
    assert.equal(calls, 1);

    // Unrelated WS revision bump (e.g., player chat or disconnect notice) while still stuck at 00:00
    current = makeClientState({ phase: 'NIGHT_ACTIONS', phaseDeadlineAt: 1_000_000, revision: 31 });
    reconciler.onAuthoritativeState(current);
    assert.equal(reconciler.isActive(), true, 'Must keep polling on same-phase/same-deadline WS frame');

    await clock.advanceBy(2_500);
    assert.equal(calls, 3);
    assert.equal(current.phase, 'MORNING_ANNOUNCEMENT');
    assert.equal(reconciler.isActive(), false);
  });

  test('D-01 (4): Slow cellular request latency prevents overlapping requests and schedules backoff only after settle', async () => {
    const clock = createFakeClock(1_000_000);
    let current = makeClientState({ phase: 'NIGHT_ACTIONS', phaseDeadlineAt: 1_000_000, revision: 1 });
    let activeRequests = 0;
    let maxConcurrent = 0;
    let calls = 0;
    const deferreds: Array<ReturnType<typeof createDeferred<RefreshStateResult>>> = [];

    const reconciler = new PhaseDeadlineReconciler({
      getCurrentState: () => current,
      refreshState: () => {
        calls += 1;
        activeRequests += 1;
        maxConcurrent = Math.max(maxConcurrent, activeRequests);
        const d = createDeferred<RefreshStateResult>();
        deferreds.push(d);
        return d.promise.finally(() => {
          activeRequests -= 1;
        });
      },
      nowFn: clock.now,
      setTimerFn: clock.setTimerFn,
      clearTimerFn: clock.clearTimerFn,
    });

    reconciler.start({ roomCode: 'ABCD12', phase: 'NIGHT_ACTIONS', deadlineAt: 1_000_000 });
    await clock.advanceBy(0);
    assert.equal(calls, 1);
    assert.equal(reconciler.isInFlight(), true);

    // Simulate slow 5-second cellular RTT — zero overlapping timers or extra requests!
    await clock.advanceBy(5_000);
    assert.equal(calls, 1);
    assert.equal(maxConcurrent, 1);
    assert.equal(clock.pendingTimers().length, 0);

    // First response arrives still on NIGHT_ACTIONS
    deferreds[0].resolve({ ok: true, state: current });
    await flushMicrotasks();
    assert.equal(reconciler.isInFlight(), false);
    assert.equal(clock.pendingTimers().length, 1);
    assert.equal(clock.pendingTimers()[0].delayMs, DEFAULT_DEADLINE_RETRY_DELAYS_MS[0]);

    // Next attempt fires after 600ms and advances
    await clock.advanceBy(600);
    assert.equal(calls, 2);
    assert.equal(maxConcurrent, 1);
    current = makeClientState({ phase: 'MORNING_ANNOUNCEMENT', phaseDeadlineAt: 1_020_000, revision: 2 });
    deferreds[1].resolve({ ok: true, state: current });
    await flushMicrotasks();
    assert.equal(reconciler.isActive(), false);
  });

  test('D-01 (5): Failed refreshes recover on later success; session rejection (401/403/404) halts polling', async () => {
    const clock = createFakeClock(1_000_000);
    let current = makeClientState({ phase: 'DISCUSSION', phaseDeadlineAt: 1_000_000, revision: 1 });
    let calls = 0;

    const reconciler = new PhaseDeadlineReconciler({
      getCurrentState: () => current,
      refreshState: async () => {
        calls += 1;
        if (calls <= 2) {
          return { ok: false, state: current, rejected: false, error: new Error('Network unreachable') };
        }
        current = makeClientState({ phase: 'VOTING', phaseDeadlineAt: null, revision: 2 });
        return { ok: true, state: current, rejected: false };
      },
      nowFn: clock.now,
      setTimerFn: clock.setTimerFn,
      clearTimerFn: clock.clearTimerFn,
    });

    reconciler.start({ roomCode: 'ABCD12', phase: 'DISCUSSION', deadlineAt: 1_000_000 });
    await clock.advanceBy(2_500);
    assert.equal(calls, 3);
    assert.equal(current.phase, 'VOTING');
    assert.equal(reconciler.isActive(), false);

    // Rejected session stops immediately without further retries
    let rejectCalls = 0;
    const rejectedReconciler = new PhaseDeadlineReconciler({
      getCurrentState: () => makeClientState({ phase: 'DISCUSSION', phaseDeadlineAt: 1_000_000 }),
      refreshState: async () => {
        rejectCalls += 1;
        return { ok: false, state: null, rejected: true };
      },
      nowFn: clock.now,
      setTimerFn: clock.setTimerFn,
      clearTimerFn: clock.clearTimerFn,
    });
    rejectedReconciler.start({ roomCode: 'ABCD12', phase: 'DISCUSSION', deadlineAt: 1_000_000 });
    await clock.advanceBy(10_000);
    assert.equal(rejectCalls, 1);
    assert.equal(rejectedReconciler.isActive(), false);
  });

  test('D-01 (6): Multiple expiry notifications for the same deadline deduplicate with zero extra requests', async () => {
    const clock = createFakeClock(1_000_000);
    const current = makeClientState({ phase: 'NIGHT_ACTIONS', phaseDeadlineAt: 1_000_000 });
    let calls = 0;

    const reconciler = new PhaseDeadlineReconciler({
      getCurrentState: () => current,
      refreshState: async () => {
        calls += 1;
        return { ok: true, state: current };
      },
      nowFn: clock.now,
      setTimerFn: clock.setTimerFn,
      clearTimerFn: clock.clearTimerFn,
    });

    assert.equal(reconciler.start({ roomCode: 'ABCD12', phase: 'NIGHT_ACTIONS', deadlineAt: 1_000_000 }), true);
    assert.equal(reconciler.start({ roomCode: 'ABCD12', phase: 'NIGHT_ACTIONS', deadlineAt: 1_000_000 }), false);
    assert.equal(reconciler.start({ roomCode: 'ABCD12', phase: 'NIGHT_ACTIONS', deadlineAt: 1_000_000 }), false);
    await clock.advanceBy(0);
    assert.equal(calls, 1);
    assert.equal(clock.pendingTimers().length, 1);
    reconciler.stop();
  });

  test('D-01 (7): Stale old-phase response arriving after a newer authoritative phase is ignored and stops polling', async () => {
    const clock = createFakeClock(1_000_000);
    let current = makeClientState({ phase: 'NIGHT_ACTIONS', phaseDeadlineAt: 1_000_000, revision: 10 });
    const d = createDeferred<RefreshStateResult>();

    const reconciler = new PhaseDeadlineReconciler({
      getCurrentState: () => current,
      refreshState: () => d.promise,
      nowFn: clock.now,
      setTimerFn: clock.setTimerFn,
      clearTimerFn: clock.clearTimerFn,
    });

    reconciler.start({ roomCode: 'ABCD12', phase: 'NIGHT_ACTIONS', deadlineAt: 1_000_000 });
    await clock.advanceBy(0);

    // Meanwhile WebSocket pushes newer authoritative phase (revision 12)
    current = makeClientState({ phase: 'MORNING_ANNOUNCEMENT', phaseDeadlineAt: 1_020_000, revision: 12 });
    reconciler.onAuthoritativeState(current);
    assert.equal(reconciler.isActive(), false);

    // Old in-flight HTTP response finally arrives with stale revision 10 / NIGHT_ACTIONS
    d.resolve({
      ok: false,
      state: makeClientState({ phase: 'NIGHT_ACTIONS', phaseDeadlineAt: 1_000_000, revision: 10 }),
    });
    await flushMicrotasks();

    assert.equal(current.phase, 'MORNING_ANNOUNCEMENT');
    assert.equal(reconciler.isActive(), false);
    assert.equal(clock.pendingTimers().length, 0);
  });

  test('D-01 (8–9): Paused match, GAME_OVER, and LOBBY refuse start and cancel active recovery immediately', async () => {
    const clock = createFakeClock(1_000_000);
    let current = makeClientState({ phase: 'NIGHT_ACTIONS', phaseDeadlineAt: 1_000_000, isPaused: true });
    let calls = 0;

    const reconciler = new PhaseDeadlineReconciler({
      getCurrentState: () => current,
      refreshState: async () => {
        calls += 1;
        return { ok: true, state: current };
      },
      nowFn: clock.now,
      setTimerFn: clock.setTimerFn,
      clearTimerFn: clock.clearTimerFn,
    });

    assert.equal(reconciler.start({ roomCode: 'ABCD12', phase: 'NIGHT_ACTIONS', deadlineAt: 1_000_000 }), false);
    current = makeClientState({ phase: 'GAME_OVER', phaseDeadlineAt: 1_000_000 });
    assert.equal(reconciler.start({ roomCode: 'ABCD12', phase: 'GAME_OVER', deadlineAt: 1_000_000 }), false);
    current = makeClientState({ phase: 'LOBBY', phaseDeadlineAt: 1_000_000 });
    assert.equal(reconciler.start({ roomCode: 'ABCD12', phase: 'LOBBY', deadlineAt: 1_000_000 }), false);
    assert.equal(calls, 0);

    // Active recovery cancels cleanly when paused mid-flight
    current = makeClientState({ phase: 'NIGHT_ACTIONS', phaseDeadlineAt: 1_000_000, isPaused: false });
    assert.equal(reconciler.start({ roomCode: 'ABCD12', phase: 'NIGHT_ACTIONS', deadlineAt: 1_000_000 }), true);
    await clock.advanceBy(0);
    assert.equal(calls, 1);

    current = makeClientState({ phase: 'NIGHT_ACTIONS', phaseDeadlineAt: 1_000_000, isPaused: true });
    reconciler.onAuthoritativeState(current);
    assert.equal(reconciler.isActive(), false);
    await clock.advanceBy(10_000);
    assert.equal(calls, 1);

    // Active recovery also cancels cleanly on GAME_OVER
    current = makeClientState({ phase: 'DISCUSSION', phaseDeadlineAt: 1_000_000 });
    assert.equal(reconciler.start({ roomCode: 'ABCD12', phase: 'DISCUSSION', deadlineAt: 1_000_000 }), true);
    await clock.advanceBy(0);
    current = makeClientState({ phase: 'GAME_OVER', phaseDeadlineAt: null });
    reconciler.onAuthoritativeState(current);
    assert.equal(reconciler.isActive(), false);
    assert.equal(clock.pendingTimers().length, 0);
  });

  test('D-01 (10): Unmount dispose() cancels pending timers, ignores late response, and prevents restart', async () => {
    const clock = createFakeClock(1_000_000);
    const current = makeClientState({ phase: 'NIGHT_ACTIONS', phaseDeadlineAt: 1_000_000 });
    const d = createDeferred<RefreshStateResult>();
    let calls = 0;

    const reconciler = new PhaseDeadlineReconciler({
      getCurrentState: () => current,
      refreshState: () => {
        calls += 1;
        return d.promise;
      },
      nowFn: clock.now,
      setTimerFn: clock.setTimerFn,
      clearTimerFn: clock.clearTimerFn,
    });

    reconciler.start({ roomCode: 'ABCD12', phase: 'NIGHT_ACTIONS', deadlineAt: 1_000_000 });
    await clock.advanceBy(0);
    assert.equal(calls, 1);

    reconciler.dispose();
    assert.equal(reconciler.isActive(), false);

    d.resolve({ ok: true, state: current });
    await flushMicrotasks();
    await clock.advanceBy(30_000);

    assert.equal(calls, 1);
    assert.equal(clock.pendingTimers().length, 0);
    assert.equal(
      reconciler.start({ roomCode: 'ABCD12', phase: 'NIGHT_ACTIONS', deadlineAt: 1_000_000 }),
      false
    );
  });

  test('D-01 (11): Reconnect/wake newer phase stops polling; bounded ceiling prevents runaway retries', async () => {
    const clock = createFakeClock(1_000_000);
    let current = makeClientState({ phase: 'DISCUSSION', phaseDeadlineAt: 1_000_000 });
    let calls = 0;

    const reconciler = new PhaseDeadlineReconciler({
      getCurrentState: () => current,
      refreshState: async () => {
        calls += 1;
        return { ok: true, state: current };
      },
      nowFn: clock.now,
      setTimerFn: clock.setTimerFn,
      clearTimerFn: clock.clearTimerFn,
    });

    reconciler.start({ roomCode: 'ABCD12', phase: 'DISCUSSION', deadlineAt: 1_000_000 });
    await clock.advanceBy(0);
    // Simulate visibility wake / reconnect returning a newer deadline in VOTING
    current = makeClientState({ phase: 'VOTING', phaseDeadlineAt: null, revision: 99 });
    reconciler.onAuthoritativeState(current);
    assert.equal(reconciler.isActive(), false);
    assert.equal(calls, 1);

    // Bounded window / maxAttempts ceiling
    let ceilingCalls = 0;
    const stuckClock = createFakeClock(2_000_000);
    const stuckState = makeClientState({ phase: 'NIGHT_ACTIONS', phaseDeadlineAt: 2_000_000 });
    const bounded = new PhaseDeadlineReconciler({
      getCurrentState: () => stuckState,
      refreshState: async () => {
        ceilingCalls += 1;
        return { ok: false, state: stuckState };
      },
      nowFn: stuckClock.now,
      setTimerFn: stuckClock.setTimerFn,
      clearTimerFn: stuckClock.clearTimerFn,
    });
    bounded.start({ roomCode: 'ABCD12', phase: 'NIGHT_ACTIONS', deadlineAt: 2_000_000 });
    await stuckClock.advanceBy(DEFAULT_DEADLINE_MAX_WINDOW_MS + DEFAULT_DEADLINE_MAX_DELAY_MS + 10_000);
    assert.equal(bounded.isActive(), false);
    assert.ok(ceilingCalls > 4, 'Must continue well beyond the old 4-call / 3s cutoff');
    assert.ok(ceilingCalls <= DEFAULT_DEADLINE_MAX_ATTEMPTS, 'Must respect maxAttempts ceiling');
  });

  test('D-01 (12): App.tsx & CountdownTimer.tsx integration contracts preserve server authority and single-flight sync', () => {
    const appSrc = fs.readFileSync('src/App.tsx', 'utf8');
    assert.equal(appSrc.includes('PhaseDeadlineReconciler'), true);
    assert.equal(appSrc.includes('refreshInFlightRef'), true);
    assert.equal(appSrc.includes('activeRoomCodeRef'), true);
    assert.equal(appSrc.includes('expectedRoomCode'), true);
    assert.equal(appSrc.includes('onAuthoritativeState'), true);
    assert.equal(appSrc.includes('reconciler.dispose()'), true);
    // Ensure old 3s hard cutoff is gone
    assert.equal(appSrc.includes('[600, 1500, 3000]'), false);
    // Ensure CountdownTimer stays strictly single-fire and never mutates phase locally
    const timerSrc = fs.readFileSync('src/components/shared/CountdownTimer.tsx', 'utf8');
    assert.equal(timerSrc.includes('firedDeadlineRef'), true);
    assert.equal(timerSrc.includes('onExpire'), true);
    assert.equal(timerSrc.includes('setPhase'), false);
  });
}
