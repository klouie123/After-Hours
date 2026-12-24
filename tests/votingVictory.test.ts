import assert from 'node:assert/strict';
import { AfterHoursGameManager } from '../server/gameManager.ts';
import { tallyVotes } from '../game/engine/actionResolver.ts';
import { evaluateVictory } from '../game/engine/victoryChecker.ts';
import { ROLE_REGISTRY } from '../game/roles/roleRegistry.ts';
import type { AssignedRoleRecord } from '../game/engine/roleDistributor.ts';
import type { RoleId } from '../shared/types.ts';
import { localizeNarratorEvent } from '../src/services/narrationLocalization.ts';
import { AfterHoursAudioEngine, seedNarratorHistorySafely } from '../src/services/audio.ts';

type TestFn = (name: string, fn: () => void | Promise<void>) => void;

function createRoomWithHumans(
  gm: AfterHoursGameManager,
  count: number,
  baseTime: number,
  options?: { preset?: 6 | 8 | 10 }
) {
  const created = gm.createRoom({
    hostName: 'Host',
    hostAvatar: 'lantern',
    preset: options?.preset ?? 6,
    now: baseTime,
  });
  const tokens: string[] = [created.sessionToken];
  for (let i = 2; i <= count; i++) {
    const joined = gm.joinRoom({
      roomCode: created.room.code,
      name: `P${i}`,
      avatar: 'mask',
      now: baseTime,
    });
    assert.equal(joined.ok, true);
    if (joined.ok) tokens.push(joined.sessionToken);
  }
  return { room: created.room, hostToken: created.sessionToken, tokens };
}

function advanceToVoting(
  gm: AfterHoursGameManager,
  room: ReturnType<AfterHoursGameManager['createRoom']>['room'],
  tokens: string[],
  startTime: number
) {
  gm.startMatch(gm.authenticateToken(room.code, tokens[0])!, startTime);
  gm.tick(room.phaseDeadlineAt! + 10); // ROLE_BRIEFING
  for (const tok of tokens) {
    const s = gm.authenticateToken(room.code, tok)!;
    if (s.player && s.player.isAlive && !s.player.isBot && !s.player.isReady) {
      assert.equal(gm.setReady(s, true, startTime + 10_000).ok, true);
    }
  }
  gm.tick(room.phaseDeadlineAt! + 10); // NIGHT_ACTIONS
  gm.tick(room.phaseDeadlineAt! + 10); // MORNING_ANNOUNCEMENT
  gm.tick(room.phaseDeadlineAt! + 10); // DISCUSSION
  gm.tick(room.phaseDeadlineAt! + 10); // VOTING
  assert.equal(room.phase, 'VOTING');
  assert.equal(room.phaseDeadlineAt, null);
}

function assignExactRoles(
  room: ReturnType<AfterHoursGameManager['createRoom']>['room'],
  roleOrder: RoleId[],
  options?: { executionerTargetIndex?: number }
) {
  const players = Array.from(room.players.values()).sort((a, b) => a.seatIndex - b.seatIndex);
  assert.equal(players.length, roleOrder.length);
  room.roles = new Map<string, AssignedRoleRecord>();
  players.forEach((p, idx) => {
    const roleId = roleOrder[idx];
    const rec: AssignedRoleRecord = {
      playerId: p.id,
      roleId,
      instinctCardUsed: false,
    };
    if (roleId === 'executioner' && options?.executionerTargetIndex !== undefined) {
      rec.executionerTargetId = players[options.executionerTargetIndex].id;
    }
    room.roles.set(p.id, rec);
  });
  return players;
}

export function registerVotingVictoryTests(test: TestFn): void {
  test('Voting Victory 1: Plurality winner below 50% is eliminated and abstentions never count against players', () => {
    const gm = new AfterHoursGameManager();
    const t0 = 50_000_000;
    const { room, tokens } = createRoomWithHumans(gm, 6, t0);
    advanceToVoting(gm, room, tokens, t0);

    // Ensure every voter has weight 1 so 2-of-6 (33.3%) is strictly below 50%
    const [p0, p1, p2, p3, p4, p5] = assignExactRoles(room, [
      'assassin',
      'accomplice',
      'detective',
      'doctor',
      'crew_member',
      'crew_member',
    ]);

    // p0, p1 vote for p2 (2 votes). p2 votes p3 (1). p3 votes p4 (1). p4, p5 abstain.
    assert.equal(gm.submitVote({ room, player: p0, isDisplayMode: false }, p2.id, t0 + 100).ok, true);
    assert.equal(gm.submitVote({ room, player: p1, isDisplayMode: false }, p2.id, t0 + 200).ok, true);
    assert.equal(gm.submitVote({ room, player: p2, isDisplayMode: false }, p3.id, t0 + 300).ok, true);
    assert.equal(gm.submitVote({ room, player: p3, isDisplayMode: false }, p4.id, t0 + 400).ok, true);
    assert.equal(gm.submitVote({ room, player: p4, isDisplayMode: false }, null, t0 + 500).ok, true);
    assert.equal(gm.submitVote({ room, player: p5, isDisplayMode: false }, null, t0 + 600).ok, true);

    assert.equal(room.phase, 'EXECUTION');
    assert.equal(p2.isAlive, false);
    assert.equal(p2.eliminationReason, 'day_vote');
    assert.equal(room.lastVoteSummary?.eliminatedPlayerId, p2.id);
    assert.equal(room.lastVoteSummary?.wasTie, false);
    assert.equal(room.lastVoteSummary?.abstainCount, 2);
    assert.equal(room.lastVoteSummary?.totalVotes, 6);
    assert.equal(room.players.has(p2.id), true, 'Eliminated player must stay in room roster');

    // Also verify tallyVotes ignores abstentions directly
    const direct = tallyVotes({
      votes: [
        { voterId: p0.id, targetId: p2.id, weight: 1 },
        { voterId: p1.id, targetId: null, weight: 1 },
        { voterId: p3.id, targetId: null, weight: 1 },
        { voterId: p4.id, targetId: null, weight: 1 },
      ],
      alivePlayerIds: new Set([p0.id, p1.id, p2.id, p3.id, p4.id]),
      tieEliminatesNobody: true,
    });
    assert.equal(direct.eliminatedPlayerId, p2.id);
    assert.equal(direct.countsByTarget.get(p2.id), 1);
    assert.equal(direct.abstainCount, 3);
  });

  test('Voting Victory 2: Ties always eliminate nobody, narrate tie once, and cannot be overridden by room settings', () => {
    const gm = new AfterHoursGameManager();
    const t0 = 51_000_000;
    const { room, hostToken, tokens } = createRoomWithHumans(gm, 6, t0);
    const hostSession = gm.authenticateToken(room.code, hostToken)!;

    // Attempting to disable tieEliminatesNobody must keep the approved tie rule active
    assert.equal(gm.updateSettings(hostSession, { tieEliminatesNobody: false }).ok, true);
    assert.equal(room.settings.tieEliminatesNobody, true);

    advanceToVoting(gm, room, tokens, t0);
    const [p0, p1, p2, p3, p4, p5] = assignExactRoles(room, [
      'assassin',
      'accomplice',
      'detective',
      'doctor',
      'crew_member',
      'crew_member',
    ]);

    const narBefore = room.narratorHistory.length;
    // 2 votes on p2, 2 votes on p3, 2 abstentions -> tie
    assert.equal(gm.submitVote({ room, player: p0, isDisplayMode: false }, p2.id, t0 + 100).ok, true);
    assert.equal(gm.submitVote({ room, player: p1, isDisplayMode: false }, p2.id, t0 + 200).ok, true);
    assert.equal(gm.submitVote({ room, player: p2, isDisplayMode: false }, p3.id, t0 + 300).ok, true);
    assert.equal(gm.submitVote({ room, player: p3, isDisplayMode: false }, p4.id, t0 + 400).ok, true);
    assert.equal(gm.submitVote({ room, player: p4, isDisplayMode: false }, p3.id, t0 + 500).ok, true);
    assert.equal(gm.submitVote({ room, player: p5, isDisplayMode: false }, null, t0 + 600).ok, true);

    assert.equal(room.phase, 'EXECUTION');
    assert.equal(room.lastVoteSummary?.wasTie, true);
    assert.equal(room.lastVoteSummary?.eliminatedPlayerId, null);
    for (const p of [p0, p1, p2, p3, p4, p5]) {
      assert.equal(p.isAlive, true, 'No player may be eliminated on a tie');
    }

    const tieEvents = room.narratorHistory
      .slice(narBefore)
      .filter((e) => e.templateKey === 'execution_tie');
    assert.equal(tieEvents.length, 1, 'Tie narration must be emitted exactly once');

    // Proceeding past EXECUTION advances cleanly to NIGHT_INTRO (no revote)
    gm.tick(room.phaseDeadlineAt! + 10);
    assert.equal(room.phase, 'NIGHT_INTRO');
    assert.equal(room.dayNumber, 2);
  });

  test('Voting Victory 3: All-abstain and zero-vote tallies eliminate nobody and advance safely', () => {
    const gm = new AfterHoursGameManager();
    const t0 = 52_000_000;
    const { room, tokens } = createRoomWithHumans(gm, 6, t0);
    advanceToVoting(gm, room, tokens, t0);
    const players = assignExactRoles(room, [
      'assassin',
      'accomplice',
      'detective',
      'doctor',
      'crew_member',
      'crew_member',
    ]);

    const narBefore = room.narratorHistory.length;
    for (const p of players) {
      assert.equal(gm.submitVote({ room, player: p, isDisplayMode: false }, null, t0 + 100).ok, true);
    }

    assert.equal(room.phase, 'EXECUTION');
    assert.equal(room.lastVoteSummary?.eliminatedPlayerId, null);
    assert.equal(room.lastVoteSummary?.wasTie, false);
    assert.equal(room.lastVoteSummary?.abstainCount, 6);
    assert.equal(players.every((p) => p.isAlive), true);

    const noneEvents = room.narratorHistory
      .slice(narBefore)
      .filter((e) => e.templateKey === 'execution_none');
    assert.equal(noneEvents.length, 1);

    gm.tick(room.phaseDeadlineAt! + 10);
    assert.equal(room.phase, 'NIGHT_INTRO');

    // Zero-vote safety check in tallyVotes
    const zero = tallyVotes({
      votes: [],
      alivePlayerIds: new Set(players.map((p) => p.id)),
      tieEliminatesNobody: true,
    });
    assert.equal(zero.eliminatedPlayerId, null);
    assert.equal(zero.wasTie, false);
    assert.equal(zero.totalVotes, 0);
  });

  test('Voting Victory 4: Dead players cannot vote, cannot submit night actions, and are excluded from future eligibility', () => {
    const gm = new AfterHoursGameManager();
    const t0 = 53_000_000;
    const { room, tokens } = createRoomWithHumans(gm, 6, t0);
    advanceToVoting(gm, room, tokens, t0);

    const [p0, p1, p2, p3, p4, p5] = assignExactRoles(room, [
      'assassin',
      'accomplice',
      'detective',
      'doctor',
      'crew_member',
      'crew_member',
    ]);

    // Day 1: eliminate Detective (p2)
    assert.equal(gm.submitVote({ room, player: p0, isDisplayMode: false }, p2.id, t0 + 100).ok, true);
    assert.equal(gm.submitVote({ room, player: p1, isDisplayMode: false }, p2.id, t0 + 100).ok, true);
    assert.equal(gm.submitVote({ room, player: p2, isDisplayMode: false }, p3.id, t0 + 100).ok, true);
    assert.equal(gm.submitVote({ room, player: p3, isDisplayMode: false }, p2.id, t0 + 100).ok, true);
    assert.equal(gm.submitVote({ room, player: p4, isDisplayMode: false }, null, t0 + 100).ok, true);
    assert.equal(gm.submitVote({ room, player: p5, isDisplayMode: false }, null, t0 + 100).ok, true);

    assert.equal(p2.isAlive, false);
    assert.equal(room.phase, 'EXECUTION');

    // Advance to Night 2 -> NIGHT_ACTIONS
    gm.tick(room.phaseDeadlineAt! + 10);
    assert.equal(room.phase, 'NIGHT_INTRO');
    gm.tick(room.phaseDeadlineAt! + 10);
    assert.equal(room.phase, 'NIGHT_ACTIONS');

    // Dead Detective cannot receive active prompt or submit a night action
    const deadNightState = gm.buildClientState(room, p2, false);
    assert.equal(deadNightState.activePrompt, null);
    const deadNightAct = gm.submitNightAction(
      { room, player: p2, isDisplayMode: false },
      { promptId: 'fake-prompt', targetId: p0.id, skip: false },
      t0 + 200_000
    );
    assert.equal(deadNightAct.ok, false);
    if (!deadNightAct.ok) assert.equal(deadNightAct.status, 403);

    // Advance to Day 2 VOTING
    gm.tick(room.phaseDeadlineAt! + 10); // MORNING_ANNOUNCEMENT
    gm.tick(room.phaseDeadlineAt! + 10); // DISCUSSION
    gm.tick(room.phaseDeadlineAt! + 10); // VOTING
    assert.equal(room.phase, 'VOTING');

    // Dead player cannot vote and is excluded from eligible voter count
    const deadVoteState = gm.buildClientState(room, p2, false);
    assert.equal(deadVoteState.voteStatus?.eligibleVotersCount, 5);
    const deadVote = gm.submitVote({ room, player: p2, isDisplayMode: false }, p0.id, t0 + 400_000);
    assert.equal(deadVote.ok, false);
    if (!deadVote.ok) assert.equal(deadVote.status, 403);

    // Living 5 players voting resolves VOTING even though dead p2 never voted
    for (const p of [p0, p1, p3, p4, p5]) {
      assert.equal(gm.submitVote({ room, player: p, isDisplayMode: false }, null, t0 + 400_100).ok, true);
    }
    assert.equal(room.phase, 'EXECUTION');
    assert.equal(room.lastVoteSummary?.totalVotes, 5);
  });

  test('Voting Victory 5: Eliminating Assassin immediately wins for Crew even with helpers alive, revealing role before victory narration', () => {
    const gm = new AfterHoursGameManager();
    const t0 = 54_000_000;
    const { room, tokens } = createRoomWithHumans(gm, 6, t0);
    advanceToVoting(gm, room, tokens, t0);

    const [assassin, manipulator, silencer, accomplice, det, doc] = assignExactRoles(room, [
      'assassin',
      'manipulator',
      'silencer',
      'accomplice',
      'detective',
      'doctor',
    ]);

    const narStart = room.narratorHistory.length;
    // Vote out the Assassin despite 3 living Imposter helpers (parity would otherwise favor Imposters!)
    for (const p of [manipulator, silencer, accomplice, det, doc]) {
      assert.equal(gm.submitVote({ room, player: p, isDisplayMode: false }, assassin.id, t0 + 100).ok, true);
    }
    assert.equal(gm.submitVote({ room, player: assassin, isDisplayMode: false }, det.id, t0 + 100).ok, true);

    assert.equal(room.phase, 'EXECUTION');
    assert.equal(assassin.isAlive, false);
    assert.equal(assassin.revealedRole, 'assassin');
    assert.equal(room.roles.get(manipulator.id)?.promotedToAssassin, undefined);
    assert.equal(room.roles.get(silencer.id)?.promotedToAssassin, undefined);
    assert.equal(room.roles.get(accomplice.id)?.promotedToAssassin, undefined);

    // Role reveal narration emitted in EXECUTION
    const execEvents = room.narratorHistory.slice(narStart);
    assert.equal(execEvents.length, 1);
    assert.equal(execEvents[0].templateKey, 'execution_eliminated');
    assert.equal(execEvents[0].phase, 'EXECUTION');
    assert.match(execEvents[0].lines.join(' '), /The Assassin/);

    // Verify Filipino localization keeps revealed role name and translates prefix
    const filExec = localizeNarratorEvent(execEvents[0], 'fil');
    assert.match(filExec.lines[1], /^Ibinunyag na pagkakakilanlan: The Assassin\.$/);

    // After EXECUTION expires -> VICTORY_CHECK -> GAME_OVER (Crew wins)
    const execDeadline = room.phaseDeadlineAt!;
    gm.tick(execDeadline + 10);
    assert.equal(room.phase, 'GAME_OVER');
    assert.equal(room.victory?.winningFaction, 'crew');
    assert.match(room.victory?.reason ?? '', /Assassin has been eliminated/i);

    const endEvents = room.narratorHistory.slice(narStart);
    assert.equal(endEvents.length, 2);
    assert.equal(endEvents[0].templateKey, 'execution_eliminated');
    assert.equal(endEvents[1].templateKey, 'game_over_crew');
    assert.equal(endEvents[1].phase, 'GAME_OVER');

    // Re-running tick during GAME_OVER must not duplicate victory narration or mutate winner
    gm.tick(execDeadline + 60_000);
    assert.equal(room.phase, 'GAME_OVER');
    assert.equal(
      room.narratorHistory.filter((e) => e.templateKey === 'game_over_crew').length,
      1
    );
  });

  test('Voting Victory 6: Eliminating an Imposter helper—or all helpers—keeps the match alive while the Assassin survives', () => {
    const gm = new AfterHoursGameManager();
    const t0 = 55_000_000;
    const { room, tokens } = createRoomWithHumans(gm, 6, t0);
    advanceToVoting(gm, room, tokens, t0);

    const [assassin, manipulator, accomplice, det, doc, crew] = assignExactRoles(room, [
      'assassin',
      'manipulator',
      'accomplice',
      'detective',
      'doctor',
      'crew_member',
    ]);

    // Day 1: eliminate Manipulator (helper #1)
    for (const p of [assassin, accomplice, det, doc, crew]) {
      assert.equal(gm.submitVote({ room, player: p, isDisplayMode: false }, manipulator.id, t0 + 100).ok, true);
    }
    assert.equal(gm.submitVote({ room, player: manipulator, isDisplayMode: false }, det.id, t0 + 100).ok, true);
    assert.equal(room.phase, 'EXECUTION');
    assert.equal(manipulator.isAlive, false);
    assert.equal(manipulator.revealedRole, 'manipulator');
    gm.tick(room.phaseDeadlineAt! + 10);
    assert.equal(room.phase, 'NIGHT_INTRO', 'Match must continue after helper #1 is eliminated');

    // Advance to Day 2 VOTING
    gm.tick(room.phaseDeadlineAt! + 10); // NIGHT_ACTIONS
    gm.tick(room.phaseDeadlineAt! + 10); // MORNING_ANNOUNCEMENT
    gm.tick(room.phaseDeadlineAt! + 10); // DISCUSSION
    gm.tick(room.phaseDeadlineAt! + 10); // VOTING
    assert.equal(room.phase, 'VOTING');

    // Day 2: eliminate Accomplice (last helper!)
    for (const p of [assassin, det, doc, crew]) {
      assert.equal(gm.submitVote({ room, player: p, isDisplayMode: false }, accomplice.id, t0 + 200_000).ok, true);
    }
    assert.equal(gm.submitVote({ room, player: accomplice, isDisplayMode: false }, det.id, t0 + 200_000).ok, true);
    assert.equal(room.phase, 'EXECUTION');
    assert.equal(accomplice.isAlive, false);
    assert.equal(accomplice.revealedRole, 'accomplice');
    gm.tick(room.phaseDeadlineAt! + 10);
    assert.equal(
      room.phase,
      'NIGHT_INTRO',
      'Assassin survives alone -> match must continue until Assassin is eliminated'
    );
    assert.equal(assassin.isAlive, true);
  });

  test('Voting Victory 7: Bot elimination and mixed human+bot voting follow identical rules and preserve disconnect grace', async () => {
    const gm = new AfterHoursGameManager(undefined, { playerDisconnectGraceMs: 60_000 });
    const t0 = 56_000_000;
    const created = gm.createRoom({ hostName: 'Host', hostAvatar: 'lantern', preset: 6, now: t0 });
    const hostSession = gm.authenticateToken(created.room.code, created.sessionToken)!;
    assert.equal((await gm.addBots(hostSession, { profile: 'aggressive', count: 5, now: t0 })).ok, true);

    gm.startMatch(hostSession, t0);
    const room = created.room;
    gm.tick(room.phaseDeadlineAt! + 10); // ROLE_BRIEFING
    assert.equal(gm.setReady(hostSession, true, t0 + 5_000).ok, true);
    gm.tick(room.phaseDeadlineAt! + 10); // NIGHT_ACTIONS
    gm.tick(room.phaseDeadlineAt! + 10); // MORNING_ANNOUNCEMENT
    gm.tick(room.phaseDeadlineAt! + 10); // DISCUSSION
    gm.tick(room.phaseDeadlineAt! + 10); // VOTING
    assert.equal(room.phase, 'VOTING');

    const players = Array.from(room.players.values());
    const human = players.find((p) => !p.isBot)!;
    const bots = players.filter((p) => p.isBot);
    assert.equal(bots.length, 5);

    // Ensure bot0 is the Assassin and all players have weight 1
    room.roles = new Map<string, AssignedRoleRecord>([
      [human.id, { playerId: human.id, roleId: 'detective', instinctCardUsed: false }],
      [bots[0].id, { playerId: bots[0].id, roleId: 'assassin', instinctCardUsed: false }],
      [bots[1].id, { playerId: bots[1].id, roleId: 'accomplice', instinctCardUsed: false }],
      [bots[2].id, { playerId: bots[2].id, roleId: 'doctor', instinctCardUsed: false }],
      [bots[3].id, { playerId: bots[3].id, roleId: 'crew_member', instinctCardUsed: false }],
      [bots[4].id, { playerId: bots[4].id, roleId: 'crew_member', instinctCardUsed: false }],
    ]);

    // Human votes Assassin bot, then casts duplicate (rejected with 409)
    assert.equal(gm.submitVote(hostSession, bots[0].id, t0 + 100_000).ok, true);
    const dup = gm.submitVote(hostSession, bots[1].id, t0 + 100_100);
    assert.equal(dup.ok, false);
    if (!dup.ok) assert.equal(dup.status, 409);

    // Bot voters eliminate the Assassin bot using identical server validation
    for (const bot of bots) {
      const target = bot.id === bots[0].id ? human.id : bots[0].id;
      assert.equal(gm.submitVote({ room, player: bot, isDisplayMode: false }, target, t0 + 100_200).ok, true);
    }

    assert.equal(room.phase, 'EXECUTION');
    assert.equal(bots[0].isAlive, false);
    assert.equal(bots[0].revealedRole, 'assassin');
    assert.equal(room.players.has(bots[0].id), true);

    gm.tick(room.phaseDeadlineAt! + 10);
    assert.equal(room.phase, 'GAME_OVER');
    assert.equal(room.victory?.winningFaction, 'crew');

    // Verify reconnect state preserves elimination & does not replay historical narration
    const audioEngine = new AfterHoursAudioEngine();
    const reconnectedState = gm.buildClientState(room, bots[0], false);
    assert.equal(reconnectedState.self?.isAlive, false);
    assert.equal(reconnectedState.phase, 'GAME_OVER');
    assert.equal(reconnectedState.voteStatus?.tallySummary?.eliminatedPlayerId, bots[0].id);
    seedNarratorHistorySafely(reconnectedState, audioEngine);
    assert.equal(audioEngine.hasPlayedEvent(reconnectedState.narrator!.id), true);

    // Verify 60s disconnect grace abandons disconnected living player and rejects late vote
    const gmGrace = new AfterHoursGameManager(undefined, { playerDisconnectGraceMs: 60_000 });
    const g0 = 57_000_000;
    const gRoom = createRoomWithHumans(gmGrace, 6, g0);
    advanceToVoting(gmGrace, gRoom.room, gRoom.tokens, g0);
    const gp = assignExactRoles(gRoom.room, [
      'assassin',
      'accomplice',
      'detective',
      'doctor',
      'crew_member',
      'crew_member',
    ]);
    const discSession = { room: gRoom.room, player: gp[5], isDisplayMode: false };
    gmGrace.markConnection(discSession, false, g0 + 50_000);
    gmGrace.tick(g0 + 50_000 + 59_999);
    assert.equal(Boolean(gRoom.room.abandonedVoterIds?.has(gp[5].id)), false);
    gmGrace.tick(g0 + 50_000 + 60_000);
    assert.equal(Boolean(gRoom.room.abandonedVoterIds?.has(gp[5].id)), true);

    const lateVote = gmGrace.submitVote(discSession, gp[0].id, g0 + 110_001);
    assert.equal(lateVote.ok, false);
    if (!lateVote.ok) assert.equal(lateVote.status, 403);
  });

  test('Voting Victory 8: Simultaneous conditions preserve priority (Assassin loss beats parity; Joker, Executioner, Survivor preserved)', () => {
    const roles = new Map<string, AssignedRoleRecord>([
      ['ass', { playerId: 'ass', roleId: 'assassin', instinctCardUsed: false }],
      ['help', { playerId: 'help', roleId: 'accomplice', instinctCardUsed: false }],
      ['exec', { playerId: 'exec', roleId: 'executioner', executionerTargetId: 'ass', instinctCardUsed: false }],
      ['surv', { playerId: 'surv', roleId: 'survivor', instinctCardUsed: false }],
      ['jok', { playerId: 'jok', roleId: 'joker', instinctCardUsed: false }],
      ['det', { playerId: 'det', roleId: 'detective', instinctCardUsed: false }],
    ]);

    // Sanity check faction metadata from ROLE_REGISTRY
    assert.equal(ROLE_REGISTRY.assassin.faction, 'imposter');
    assert.equal(ROLE_REGISTRY.accomplice.faction, 'imposter');

    // Case A: Assassin voted out while 1 helper remains alive and only 1 Crew member alive (would otherwise be parity if another wasn't there)
    // Plus Executioner's target IS the Assassin, and Survivor is still alive!
    const simultaneous = evaluateVictory({
      players: [
        { id: 'ass', name: 'Assassin', avatar: 'dagger', isAlive: false },
        { id: 'help', name: 'Accomplice', avatar: 'mask', isAlive: true },
        { id: 'exec', name: 'Executioner', avatar: 'raven', isAlive: false },
        { id: 'surv', name: 'Survivor', avatar: 'lantern', isAlive: true },
        { id: 'jok', name: 'Joker', avatar: 'mask', isAlive: false },
        { id: 'det', name: 'Detective', avatar: 'owl', isAlive: true },
      ],
      roles,
      votedOutPlayerId: 'ass',
    });
    assert.equal(simultaneous.isGameOver, true);
    assert.equal(simultaneous.winningFaction, 'crew');
    assert.equal(
      simultaneous.independentWinners.some((w) => w.playerId === 'exec' && w.roleId === 'executioner'),
      true
    );
    assert.equal(
      simultaneous.independentWinners.some((w) => w.playerId === 'surv' && w.roleId === 'survivor'),
      true
    );

    // Case B: Joker voted out while Assassin lives -> Joker wins independently, match continues
    const jokerRes = evaluateVictory({
      players: [
        { id: 'ass', name: 'Assassin', avatar: 'dagger', isAlive: true },
        { id: 'help', name: 'Accomplice', avatar: 'mask', isAlive: true },
        { id: 'exec', name: 'Executioner', avatar: 'raven', isAlive: true },
        { id: 'surv', name: 'Survivor', avatar: 'lantern', isAlive: true },
        { id: 'jok', name: 'Joker', avatar: 'mask', isAlive: false },
        { id: 'det', name: 'Detective', avatar: 'owl', isAlive: true },
      ],
      roles,
      votedOutPlayerId: 'jok',
    });
    assert.equal(jokerRes.isGameOver, false);
    assert.equal(jokerRes.jokerJustWonPlayerId, 'jok');
    assert.equal(
      jokerRes.independentWinners.some((w) => w.playerId === 'jok' && w.roleId === 'joker'),
      true
    );

    // Case C: Assassin alive and Imposters reach parity (2 vs 2) -> Imposter win, living Survivor also wins
    const parity = evaluateVictory({
      players: [
        { id: 'ass', name: 'Assassin', avatar: 'dagger', isAlive: true },
        { id: 'help', name: 'Accomplice', avatar: 'mask', isAlive: true },
        { id: 'exec', name: 'Executioner', avatar: 'raven', isAlive: false },
        { id: 'surv', name: 'Survivor', avatar: 'lantern', isAlive: true },
        { id: 'jok', name: 'Joker', avatar: 'mask', isAlive: false },
        { id: 'det', name: 'Detective', avatar: 'owl', isAlive: true },
      ],
      roles,
    });
    assert.equal(parity.isGameOver, true);
    assert.equal(parity.winningFaction, 'imposter');
    assert.equal(
      parity.independentWinners.some((w) => w.playerId === 'surv' && w.roleId === 'survivor'),
      true
    );
  });
}
