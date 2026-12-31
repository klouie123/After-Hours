import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AfterHoursGameManager } from '../server/gameManager.ts';
import {
  FixedWindowRateLimiter,
  GHOST_TASK_RATE_LIMIT_MESSAGE,
  buildGhostTaskRateLimitKey,
  createDefaultRateLimitSuite,
} from '../server/rateLimiter.ts';
import {
  ensureGhostEvidenceState,
  ensureGhostTasksAssigned,
  processGhostTaskWsSubmission,
  submitGhostTaskAction,
  synthesizeTruthfulClue,
  type GhostEvidenceRoomLike,
} from '../server/ghostEvidenceManager.ts';
import {
  GHOST_OBSERVE_REPEEK_COOLDOWN_MS,
  GHOST_STATION_BY_ID,
  doesGhostTaskRequireRecall,
  formatGhostPatternStepLabels,
  generateGhostTaskChallenge,
  getGhostObservationDurationMs,
  type GhostTaskCategory,
  type GhostTaskClientDTO,
} from '../shared/ghostEvidence.ts';
import { GhostTaskModalContent } from '../src/components/three/GhostEvidencePanel.tsx';
import type { GamePhase } from '../shared/types.ts';

type TestRegistrar = (name: string, fn: () => void | Promise<void>) => void;

function makeSyntheticRoom(params: {
  phase: GamePhase;
  totalPlayers: number;
  aliveCount: number;
}): GhostEvidenceRoomLike {
  const players = new Map<
    string,
    {
      id: string;
      name: string;
      isAlive: boolean;
      isBot?: boolean;
      eliminationReason?: 'night_attack' | 'day_vote' | 'bodyguard_sacrifice';
      revealedRole?: string;
      revealedFaction?: string;
    }
  >();
  for (let i = 0; i < params.totalPlayers; i++) {
    const alive = i < params.aliveCount;
    players.set(`p-${i}`, {
      id: `p-${i}`,
      name: `SecretGuestName${i}`,
      isAlive: alive,
      eliminationReason: alive ? undefined : 'day_vote',
      revealedRole: alive ? undefined : 'investigator',
      revealedFaction: alive ? undefined : 'guests',
    });
  }
  return {
    id: `room-${params.totalPlayers}-${params.phase}`,
    matchId: `match-${params.totalPlayers}-${params.phase}`,
    phase: params.phase,
    dayNumber: 2,
    settings: {
      gameMode: '3d',
      revealRoleOnElimination: true,
    },
    players,
    roles: new Map(),
    pause: { isPaused: false },
    judgment: null,
    ghostEvidence: null,
  };
}

function makeSampleTaskDTO(category: GhostTaskCategory): GhostTaskClientDTO {
  const stationMap = {
    restore: 'station_manuscript',
    manuscript: 'station_sigil',
    symbols: 'station_reliquary',
    memories: 'station_memory',
    puzzles: 'station_lantern',
  } as const;
  const stationId = stationMap[category];
  const spec = GHOST_STATION_BY_ID[stationId];
  const generated = generateGhostTaskChallenge(`seed-7f1-${category}`, category);
  return {
    taskId: `task-${category}`,
    stationId,
    category,
    stationLabel: spec.shortLabel,
    title: spec.taskTitle,
    instruction: spec.instruction,
    status: 'assigned',
    challenge: generated.challenge,
    minReadyAt: 0,
  };
}

export function registerStage7f1GhostEvidenceReliabilityTests(test: TestRegistrar): void {
  // --- Objective 1: WebSocket Ghost Task Rate Limiting ---

  test('Stage 7F.1 Obj1: valid WS ghost task submission succeeds immediately and invokes submitGhostTask', () => {
    const gm = new AfterHoursGameManager();
    const { room, host } = gm.createRoom({
      hostName: 'Host7F1',
      hostAvatar: 'lantern',
      preset: 6,
      gameMode: '3d',
    });
    const hostSession = { room, player: host, isDisplayMode: false };
    gm.fillBotsToMin(hostSession);
    const now = Date.now();
    const started = gm.startMatch(hostSession, now);
    assert.equal(started.ok, true);

    host.isAlive = false;
    host.eliminationReason = 'day_vote';
    const ev = ensureGhostEvidenceState(room)!;
    const assigned = ensureGhostTasksAssigned(room, host.id, now);
    assert.ok(assigned.length > 0);
    const task = assigned[0];
    const station = GHOST_STATION_BY_ID[task.stationId];

    let nowClock = now + 10_000;
    const limiter = new FixedWindowRateLimiter({
      windowMs: 10_000,
      max: 8,
      nowFn: () => nowClock,
      cleanupIntervalMs: 0,
    });
    let submitCalls = 0;

    const res = processGhostTaskWsSubmission({
      client: { roomId: room.id, playerId: host.id, isDisplayMode: false },
      rawMessage: {
        type: 'ghost:task_submit',
        taskId: task.taskId,
        answer: task.solution.slice(),
        idempotencyKey: 'ws-valid-1',
      },
      limiter,
      resolveRoomAndPlayer: (rid, pid) => {
        const r = gm.getRoomById(rid);
        const p = r?.players.get(pid);
        return r && p ? { room: r, player: p } : null;
      },
      submitGhostTask: (r, p, payload) => {
        submitCalls += 1;
        const result = submitGhostTaskAction(r, p, {
          ...payload,
          actorPosition: { x: station.anchorX, z: station.anchorZ, zone: 'ghost_realm' },
          isDisplayMode: false,
          now: nowClock,
        });
        if (!result.ok) return result;
        return {
          ok: true,
          alreadyProcessed: result.alreadyProcessed,
          clueUnlocked: Boolean(result.newlyUnlockedClue),
        };
      },
    });

    assert.equal(res.ok, true);
    assert.equal(submitCalls, 1);
    assert.equal(ev.completedUnits, 1);
    limiter.dispose();
  });

  test('Stage 7F.1 Obj1: rapid repeated and invalid WS submissions are throttled per authenticated (roomId, playerId)', () => {
    let nowClock = 1_000_000;
    const limiter = new FixedWindowRateLimiter({
      windowMs: 10_000,
      max: 3,
      nowFn: () => nowClock,
      cleanupIntervalMs: 0,
    });

    let submitCalls = 0;
    const invoke = (
      client: { roomId: string; playerId: string | null; isDisplayMode: boolean },
      rawMessage: unknown
    ) =>
      processGhostTaskWsSubmission({
        client,
        rawMessage,
        limiter,
        resolveRoomAndPlayer: (rid, pid) => ({
          room: makeSyntheticRoom({ phase: 'DISCUSSION', totalPlayers: 6, aliveCount: 5 }),
          player: { id: pid, isAlive: false, isBot: false },
        }),
        submitGhostTask: () => {
          submitCalls += 1;
          return { ok: false, status: 400, error: 'Wrong answer.' };
        },
      });

    // 1) Invalid schema payload counts toward bucket without calling submitGhostTask
    const bad1 = invoke(
      { roomId: 'roomA', playerId: 'p1', isDisplayMode: false },
      { type: 'ghost:task_submit', taskId: '', answer: 'not-array', playerId: 'spoofed' }
    );
    assert.equal(bad1.ok, false);
    if (!bad1.ok) assert.equal(bad1.status, 400);
    assert.equal(submitCalls, 0);

    // 2) Wrong answers on a second simultaneous socket for the SAME player share the bucket
    const bad2 = invoke(
      { roomId: 'roomA', playerId: 'p1', isDisplayMode: false },
      { type: 'ghost:task_submit', taskId: 't1', answer: [0, 0, 0], playerId: 'other-player' }
    );
    assert.equal(bad2.ok, false);
    assert.equal(submitCalls, 1);

    // 3) Reconnect / new socket still shares the same bucket
    const bad3 = invoke(
      { roomId: 'roomA', playerId: 'p1', isDisplayMode: false },
      { type: 'ghost:task_submit', taskId: 't1', answer: [1, 1, 1], roomId: 'spoofed-room' }
    );
    assert.equal(bad3.ok, false);
    assert.equal(submitCalls, 2);

    // 4) 4th attempt within window is throttled with 429 and NEVER calls submitGhostTask
    const blocked = invoke(
      { roomId: 'roomA', playerId: 'p1', isDisplayMode: false },
      { type: 'ghost:task_submit', taskId: 't1', answer: [2, 2, 2] }
    );
    assert.equal(blocked.ok, false);
    if (!blocked.ok) {
      assert.equal(blocked.status, 429);
      assert.equal(blocked.error, GHOST_TASK_RATE_LIMIT_MESSAGE);
      assert.ok((blocked.retryAfterSec ?? 0) >= 1);
    }
    assert.equal(submitCalls, 2);

    // 5) Different player in the SAME room is completely independent
    const otherPlayer = invoke(
      { roomId: 'roomA', playerId: 'p2', isDisplayMode: false },
      { type: 'ghost:task_submit', taskId: 't2', answer: [0, 1, 2] }
    );
    assert.equal(otherPlayer.ok, false);
    if (!otherPlayer.ok) assert.equal(otherPlayer.status, 400);
    assert.equal(submitCalls, 3);

    // 6) Same playerId in a DIFFERENT room is independent
    const otherRoom = invoke(
      { roomId: 'roomB', playerId: 'p1', isDisplayMode: false },
      { type: 'ghost:task_submit', taskId: 't3', answer: [0, 1, 2] }
    );
    assert.equal(otherRoom.ok, false);
    if (!otherRoom.ok) assert.equal(otherRoom.status, 400);
    assert.equal(submitCalls, 4);

    // 7) Display Mode rejected with 401 before touching rate limiter or submitGhostTask
    const displayRes = invoke(
      { roomId: 'roomA', playerId: 'p1', isDisplayMode: true },
      { type: 'ghost:task_submit', taskId: 't1', answer: [0, 1, 2] }
    );
    assert.equal(displayRes.ok, false);
    if (!displayRes.ok) assert.equal(displayRes.status, 401);
    assert.equal(submitCalls, 4);

    // 8) After window expires, p1 can submit again cleanly
    nowClock += 10_001;
    const recovered = invoke(
      { roomId: 'roomA', playerId: 'p1', isDisplayMode: false },
      { type: 'ghost:task_submit', taskId: 't1', answer: [0, 1, 2] }
    );
    assert.equal(recovered.ok, false);
    if (!recovered.ok) assert.equal(recovered.status, 400);
    assert.equal(submitCalls, 5);

    limiter.dispose();
  });

  test('Stage 7F.1 Obj1: limiter state is bounded, cleanly pruned by expiry/room prefix, and shared between HTTP and WS', () => {
    let nowClock = 50_000;
    const limiter = new FixedWindowRateLimiter({
      windowMs: 5_000,
      max: 2,
      maxEntries: 100,
      nowFn: () => nowClock,
      cleanupIntervalMs: 0,
    });

    for (let i = 0; i < 120; i++) {
      limiter.check(buildGhostTaskRateLimitKey(`r${i % 3}`, `p${i}`));
    }
    assert.ok(limiter.size() <= 100);

    const removed = limiter.deleteByPrefix('ghost:r0:');
    assert.ok(removed > 0);
    assert.equal(limiter.deleteByPrefix('ghost:r0:'), 0);

    nowClock += 6_000;
    limiter.pruneExpired();
    assert.equal(limiter.size(), 0);
    limiter.dispose();

    const suite = createDefaultRateLimitSuite();
    assert.ok(suite.ghostTask instanceof FixedWindowRateLimiter);
    suite.disposeAll();

    // Confirm server.ts wires BOTH HTTP and WS to the same rateLimits.ghostTask + key builder + schema
    const serverSrc = fs.readFileSync('server.ts', 'utf8');
    assert.equal(serverSrc.includes('rateLimits.ghostTask'), true);
    assert.equal(serverSrc.includes('buildGhostTaskRateLimitKey(session.room.id, session.player.id)'), true);
    assert.equal(serverSrc.includes('processGhostTaskWsSubmission({'), true);
    assert.equal(serverSrc.includes('ghostTaskPayloadSchema.safeParse(req.body)'), true);
  });

  // --- Objective 2: Living Assembly Census Clue Correction ---

  test('Stage 7F.1 Obj2: Living Assembly Census clue is truthful and phase-independent across phases and player counts', () => {
    const phases: GamePhase[] = [
      'MORNING_ANNOUNCEMENT',
      'NIGHT_INTRO',
      'NIGHT_ACTIONS',
      'DISCUSSION',
      'VOTING',
      'EXECUTION',
    ];
    const counts = [
      { total: 6, alive: 5 },
      { total: 10, alive: 7 },
      { total: 20, alive: 14 },
      { total: 6, alive: 1 },
    ];

    for (const phase of phases) {
      for (const { total, alive } of counts) {
        const room = makeSyntheticRoom({ phase, totalPlayers: total, aliveCount: alive });
        const ev = ensureGhostEvidenceState(room)!;
        // Walk through deduplicated clues naturally until Living Assembly Census is unlocked
        let censusClue = null;
        for (let step = 0; step < 5; step++) {
          const candidate = synthesizeTruthfulClue(room, ev, ((step % 3) + 1) as 1 | 2 | 3, 2000 + step);
          assert.equal(/seated|Council Chamber/i.test(candidate.text), false);
          ev.unlockedClues.push(candidate);
          if (candidate.title === 'Living Assembly Census') {
            censusClue = candidate;
            break;
          }
        }
        assert.ok(censusClue, `Expected Living Assembly Census clue for phase=${phase} alive=${alive}`);
        const expected =
          alive === 1
            ? '1 living guest remains in the manor.'
            : `${alive} living guests remain in the manor.`;
        assert.equal(censusClue.text, expected);

        // Zero untrue location claims or private leaks
        assert.equal(/seated|Council Chamber/i.test(censusClue.text), false);
        assert.equal(/SecretGuestName|investigator|guests\b.*faction|bedroom|\bx=|\bz=/i.test(censusClue.text), false);
      }
    }
  });

  // --- Objective 3: Observe-and-Recall Ghost Puzzles ---

  test('Stage 7F.1 Obj3: recall helper metadata is accurate for all 5 shrine categories', () => {
    const categories: GhostTaskCategory[] = ['restore', 'manuscript', 'symbols', 'memories', 'puzzles'];
    for (const category of categories) {
      const task = makeSampleTaskDTO(category);
      if (category === 'restore') {
        assert.equal(doesGhostTaskRequireRecall(category), false);
        assert.equal(getGhostObservationDurationMs(task.challenge), 0);
        assert.deepEqual(formatGhostPatternStepLabels(task.challenge), []);
      } else {
        assert.equal(doesGhostTaskRequireRecall(category), true);
        const dur = getGhostObservationDurationMs(task.challenge);
        assert.ok(dur >= 5000 && dur <= 8000);
        const labels = formatGhostPatternStepLabels(task.challenge);
        assert.equal(labels.length, task.challenge.expectedLength);
      }
    }
    assert.ok(GHOST_OBSERVE_REPEEK_COOLDOWN_MS >= 3000 && GHOST_OBSERVE_REPEEK_COOLDOWN_MS <= 6000);
  });

  test('Stage 7F.1 Obj3: Observe and Recall stages strictly separate pattern display from input controls', () => {
    const noop = () => undefined;
    const recallCategories: GhostTaskCategory[] = ['manuscript', 'puzzles', 'symbols', 'memories'];

    for (const category of recallCategories) {
      const task = makeSampleTaskDTO(category);
      const stepLabels = formatGhostPatternStepLabels(task.challenge);
      const observeHtml = renderToStaticMarkup(
        React.createElement(GhostTaskModalContent, {
          task,
          stage: 'observe',
          draft: [],
          nearbyStationId: task.stationId,
          isPaused: false,
          submitting: false,
          cooldownSec: 0,
          taskDwellSec: 0,
          observeSec: 5,
          repeekCooldownSec: 0,
          feedback: null,
          onStartRecall: noop,
          onRepeek: noop,
          onToggleSequenceValue: noop,
          onCycleDial: noop,
          onReset: noop,
          onSubmit: noop,
        })
      );
      assert.equal(observeHtml.includes('data-ghost-pattern-observe="true"'), true);
      assert.equal(observeHtml.includes('data-ghost-start-recall="true"'), true);
      assert.equal(observeHtml.includes('data-submit-ghost-task="true"'), false);
      assert.equal(observeHtml.includes('data-ghost-recall-controls='), false);
      for (const label of stepLabels) {
        assert.equal(observeHtml.includes(label), true);
      }

      const recallHtml = renderToStaticMarkup(
        React.createElement(GhostTaskModalContent, {
          task,
          stage: 'recall',
          draft: category === 'manuscript' || category === 'puzzles'
            ? Array.from({ length: task.challenge.expectedLength }, () => 0)
            : [],
          nearbyStationId: task.stationId,
          isPaused: false,
          submitting: false,
          cooldownSec: 0,
          taskDwellSec: 0,
          observeSec: 0,
          repeekCooldownSec: 3,
          feedback: null,
          onStartRecall: noop,
          onRepeek: noop,
          onToggleSequenceValue: noop,
          onCycleDial: noop,
          onReset: noop,
          onSubmit: noop,
        })
      );
      assert.equal(recallHtml.includes('data-ghost-pattern-observe="true"'), false);
      assert.equal(recallHtml.includes('data-ghost-recall-controls='), true);
      assert.equal(recallHtml.includes('data-ghost-repeek="true"'), true);
      assert.equal(recallHtml.includes('View Pattern Again (3s)'), true);
      assert.equal(recallHtml.includes('data-submit-ghost-task="true"'), true);
      // Must NOT leak inline "Reference:" or "Sequence:" answer hints beside input controls
      assert.equal(recallHtml.includes('Reference:'), false);
      assert.equal(recallHtml.includes('Sequence:'), false);
      assert.equal(recallHtml.includes('min-h-[44px]'), true);
    }

    // Restore category stays directly interactive with shuffled parchment fragments
    const restoreTask = makeSampleTaskDTO('restore');
    const restoreHtml = renderToStaticMarkup(
      React.createElement(GhostTaskModalContent, {
        task: restoreTask,
        stage: 'recall',
        draft: [],
        nearbyStationId: restoreTask.stationId,
        isPaused: false,
        submitting: false,
        cooldownSec: 0,
        taskDwellSec: 0,
        observeSec: 0,
        repeekCooldownSec: 0,
        feedback: null,
        onStartRecall: noop,
        onRepeek: noop,
        onToggleSequenceValue: noop,
        onCycleDial: noop,
        onReset: noop,
        onSubmit: noop,
      })
    );
    assert.equal(restoreHtml.includes('data-ghost-recall-controls="restore"'), true);
    assert.equal(restoreHtml.includes('data-ghost-pattern-observe="true"'), false);
    assert.equal(restoreHtml.includes('data-ghost-repeek="true"'), false);
    assert.equal(restoreHtml.includes('Reference:'), false);

    // Zero blur filters or continuous motion animations in GhostEvidencePanel
    const panelSrc = fs.readFileSync('src/components/three/GhostEvidencePanel.tsx', 'utf8');
    assert.equal(/backdrop-blur|backdrop-filter/.test(panelSrc), false);
    assert.equal(/animate-pulse|animate-bounce|animate-spin/.test(panelSrc), false);
  });

  test('Stage 7F.1 Obj3: server remains strictly authoritative and rejects forged/wrong answers', () => {
    const gm = new AfterHoursGameManager();
    const { room, host } = gm.createRoom({
      hostName: 'AuthHost',
      hostAvatar: 'mask',
      preset: 6,
      gameMode: '3d',
    });
    const hostSession = { room, player: host, isDisplayMode: false };
    gm.fillBotsToMin(hostSession);
    const now = Date.now();
    assert.equal(gm.startMatch(hostSession, now).ok, true);

    host.isAlive = false;
    host.eliminationReason = 'day_vote';
    const task = ensureGhostTasksAssigned(room, host.id, now)[0];
    const station = GHOST_STATION_BY_ID[task.stationId];
    const wrong = task.solution.map((v) => (v + 1) % (task.challenge.maxValue + 1));
    const res = submitGhostTaskAction(room, host, {
      taskId: task.taskId,
      answer: wrong,
      actorPosition: { x: station.anchorX, z: station.anchorZ, zone: 'ghost_realm' },
      isDisplayMode: false,
      now: now + 10_000,
    });
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.status, 400);
  });
}
