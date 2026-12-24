import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AfterHoursGameManager } from '../server/gameManager.ts';
import { InMemoryPersistenceStore } from '../server/persistence/inMemoryStore.ts';
import { ROLE_REGISTRY } from '../game/roles/roleRegistry.ts';
import { applyPause, applyResume, createInitialPauseRecord } from '../game/engine/pauseManager.ts';
import type { PrivateActionPrompt, RoleId } from '../shared/types.ts';
import { NightActionPanel } from '../src/components/player/NightActionPanel.tsx';
import {
  gameApi,
  NIGHT_ACTION_EXPIRED_ERROR,
  NightActionDraftKeyTracker,
} from '../src/services/gameApi.ts';

type TestFn = (name: string, fn: () => void | Promise<void>) => void;

interface FlexibleRoomSetup {
  gm: AfterHoursGameManager;
  store?: InMemoryPersistenceStore;
  room: ReturnType<AfterHoursGameManager['createRoom']>['room'];
  tokens: string[];
  players: Array<{ id: string; name: string; token: string }>;
}

function setupNightRoom(
  roleIds: RoleId[],
  options: { withStore?: boolean; nightDurationSeconds?: number; baseTime?: number } = {}
): FlexibleRoomSetup {
  const baseTime = options.baseTime ?? 1_820_000_000_000;
  const store = options.withStore ? new InMemoryPersistenceStore() : undefined;
  const gm = new AfterHoursGameManager(store);
  const created = gm.createRoom({
    hostName: 'P1',
    hostAvatar: 'lantern',
    minPlayers: 6,
    maxPlayers: Math.max(6, roleIds.length),
    now: baseTime,
  });

  if (options.nightDurationSeconds) {
    gm.updateSettings(
      { room: created.room, player: created.host, isDisplayMode: false },
      { nightActionDurationSec: options.nightDurationSeconds }
    );
  }

  const tokens: string[] = [created.sessionToken];
  const players = [{ id: created.host.id, name: created.host.name, token: created.sessionToken }];
  for (let i = 2; i <= roleIds.length; i++) {
    const joined = gm.joinRoom({
      roomCode: created.room.code,
      name: `P${i}`,
      avatar: 'mask',
      now: baseTime + i,
    });
    assert.equal(joined.ok, true);
    if (joined.ok) {
      tokens.push(joined.sessionToken);
      players.push({ id: joined.player.id, name: joined.player.name, token: joined.sessionToken });
    }
  }

  const hostSession = gm.authenticateToken(created.room.code, created.sessionToken)!;
  assert.equal(gm.startMatch(hostSession, baseTime + 50).ok, true);

  created.room.roles.clear();
  for (let i = 0; i < players.length; i++) {
    const pId = players[i].id;
    const roleId = roleIds[i];
    const def = ROLE_REGISTRY[roleId];
    created.room.roles.set(pId, {
      playerId: pId,
      roleId,
      usesRemaining: def.usesPerMatch,
      instinctCardId: roleId === 'crew_member' ? 'observation' : undefined,
      instinctCardUsed: false,
    });
  }

  if (created.room.phase === 'ROLE_ASSIGNMENT' && created.room.phaseDeadlineAt !== null) {
    gm.tick(created.room.phaseDeadlineAt + 10);
  }
  assert.equal(created.room.phase, 'ROLE_BRIEFING');

  for (const t of tokens) {
    const session = gm.authenticateToken(created.room.code, t)!;
    if (session.player && session.player.isAlive && !session.player.isReady) {
      gm.setReady(session, true, baseTime + 20_000);
    }
  }
  assert.equal(created.room.phase, 'NIGHT_INTRO');
  gm.tick(created.room.phaseDeadlineAt! + 10);
  assert.equal(created.room.phase, 'NIGHT_ACTIONS');
  created.room.dayNumber = 2;

  return { gm, store, room: created.room, tokens, players };
}

function getPrompt(gm: AfterHoursGameManager, room: FlexibleRoomSetup['room'], playerId: string) {
  const player = room.players.get(playerId)!;
  return gm.buildClientState(room, player, false).activePrompt;
}

export function registerFlexibleNightActionsTests(test: TestFn) {
  test('Flexible Night Actions 1-3: Single shared Night Countdown across all roles & Instinct cards with zero early lock or auto-submit', () => {
    const { gm, room, players } = setupNightRoom(
      ['assassin', 'detective', 'doctor', 'bodyguard', 'crew_member', 'manipulator'],
      { nightDurationSeconds: 45 }
    );
    const sharedDeadline = room.phaseDeadlineAt!;
    assert.equal(room.nightStepDeadlineAt, null);

    // Every night actor and instinct card shares the exact same room phaseDeadlineAt
    const prompts = players
      .map((p) => getPrompt(gm, room, p.id))
      .filter((p): p is PrivateActionPrompt => Boolean(p));
    assert.ok(prompts.length >= 5);
    for (const p of prompts) {
      assert.equal(p.deadlineAt, sharedDeadline);
    }

    // Halfway through the shared countdown, nobody times out or auto-submits
    gm.tick(sharedDeadline - 20_000);
    assert.equal(room.phase, 'NIGHT_ACTIONS');
    assert.equal(room.phaseDeadlineAt, sharedDeadline);
    assert.equal(room.nightActions.length, 0);

    // Even when 100% of active prompts submit early, night stays open until sharedDeadline
    const targetCrew = room.players.get(players[4].id)!;
    for (const p of prompts) {
      const actor = room.players.get(room.nightQueue.find((q) => q.promptId === p.promptId)!.actorId)!;
      const targetId = p.requiresTarget
        ? p.eligibleTargets.find((t) => t.id !== actor.id)?.id ?? targetCrew.id
        : null;
      const res = gm.submitNightAction(
        { room, player: actor, isDisplayMode: false },
        { promptId: p.promptId, targetId, skip: false },
        sharedDeadline - 19_000
      );
      assert.equal(res.ok, true);
    }
    assert.equal(room.phase, 'NIGHT_ACTIONS');
    assert.equal(room.phaseDeadlineAt, sharedDeadline);
    assert.equal(room.nightStepDeadlineAt, null);
  });

  test('Flexible Night Actions 4-7: Multi-step target changes replace in-place, preserve uses, and reject invalid switches safely', () => {
    const { gm, room, players } = setupNightRoom([
      'assassin', // 0
      'detective', // 1
      'doctor', // 2
      'bodyguard', // 3 (limited usesPerMatch = 1)
      'crew_member', // 4 (Observation instinct card, uses once)
      'crew_member', // 5
    ]);
    const deadCrew = room.players.get(players[5].id)!;
    deadCrew.isAlive = false;
    room.dayNumber = 2;
    room.phaseStartedAt += 1000;
    room.phaseDeadlineAt = room.phaseStartedAt + 45_000;
    room.nightQueue = [
      { actorId: players[0].id, actionType: 'role_ability', priority: 20, promptId: 'p-assn' },
      { actorId: players[1].id, actionType: 'role_ability', priority: 30, promptId: 'p-det' },
      { actorId: players[3].id, actionType: 'role_ability', priority: 70, promptId: 'p-bg' },
      { actorId: players[4].id, actionType: 'instinct_card', priority: 100, promptId: 'p-obs' },
    ];
    room.nightActions = [];

    const assassin = room.players.get(players[0].id)!;
    const detective = room.players.get(players[1].id)!;
    const doctor = room.players.get(players[2].id)!;
    const bodyguard = room.players.get(players[3].id)!;
    const observer = room.players.get(players[4].id)!;

    // 4 & 5: Assassin switches target A -> B -> C -> D; only D resolves!
    const targets = [detective.id, doctor.id, bodyguard.id, observer.id];
    targets.forEach((tId, idx) => {
      const r = gm.submitNightAction(
        { room, player: assassin, isDisplayMode: false },
        { promptId: 'p-assn', targetId: tId, skip: false },
        room.phaseStartedAt + 100 + idx * 50
      );
      assert.equal(r.ok, true);
    });
    assert.equal(room.nightActions.filter((a) => a.actorId === assassin.id).length, 1);
    assert.equal(room.nightActions.find((a) => a.actorId === assassin.id)?.targetId, observer.id);

    // 6: Limited-use role ability (Bodyguard usesPerMatch=1) & Observation card change targets repeatedly without double-consuming
    assert.equal(
      gm.submitNightAction({ room, player: bodyguard, isDisplayMode: false }, { promptId: 'p-bg', targetId: detective.id, skip: false }, room.phaseStartedAt + 350).ok,
      true
    );
    assert.equal(
      gm.submitNightAction({ room, player: bodyguard, isDisplayMode: false }, { promptId: 'p-bg', targetId: doctor.id, skip: false }, room.phaseStartedAt + 380).ok,
      true
    );
    assert.equal(room.roles.get(bodyguard.id)?.usesRemaining, 1);

    assert.equal(
      gm.submitNightAction({ room, player: observer, isDisplayMode: false }, { promptId: 'p-obs', targetId: detective.id, skip: false }, room.phaseStartedAt + 400).ok,
      true
    );
    assert.equal(
      gm.submitNightAction({ room, player: observer, isDisplayMode: false }, { promptId: 'p-obs', targetId: doctor.id, skip: false }, room.phaseStartedAt + 450).ok,
      true
    );
    assert.equal(
      gm.submitNightAction({ room, player: observer, isDisplayMode: false }, { promptId: 'p-obs', targetId: bodyguard.id, skip: false }, room.phaseStartedAt + 500).ok,
      true
    );
    assert.equal(room.roles.get(observer.id)?.instinctCardUsed, false);

    // 7: Invalid replacement (dead target) rejected 400 and preserves observer's valid target (`bodyguard.id`)
    const invalidReplace = gm.submitNightAction(
      { room, player: observer, isDisplayMode: false },
      { promptId: 'p-obs', targetId: deadCrew.id, skip: false },
      room.phaseStartedAt + 550
    );
    assert.equal(invalidReplace.ok, false);
    if (!invalidReplace.ok) assert.equal(invalidReplace.status, 400);
    assert.equal(room.nightActions.find((a) => a.actorId === observer.id)?.targetId, bodyguard.id);

    // Detective picks Assassin, Bodyguard guarded Doctor, Observer died as Assassin's ONLY final target!
    assert.equal(
      gm.submitNightAction({ room, player: detective, isDisplayMode: false }, { promptId: 'p-det', targetId: assassin.id, skip: false }, room.phaseStartedAt + 600).ok,
      true
    );

    gm.tick(room.phaseDeadlineAt!);
    assert.equal(room.phase, 'MORNING_ANNOUNCEMENT');
    assert.equal(detective.isAlive, true, 'Intermediate target A must not be killed');
    assert.equal(doctor.isAlive, true, 'Intermediate target B must not be killed');
    assert.equal(bodyguard.isAlive, true, 'Intermediate target C must not be killed');
    assert.equal(observer.isAlive, false, 'Only final Assassin target D must be killed');
    assert.equal(room.roles.get(observer.id)?.instinctCardUsed, true);
    assert.equal(room.roles.get(bodyguard.id)?.usesRemaining, 0);
  });

  test('Flexible Night Actions 8-11: Deadline rejection, unsubmitted expiration no-op, and final Skip/Pass semantics', () => {
    const { gm, room, players } = setupNightRoom([
      'assassin', // 0
      'detective', // 1
      'doctor', // 2
      'crew_member', // 3
      'crew_member', // 4
      'crew_member', // 5
    ]);

    const assassin = room.players.get(players[0].id)!;
    const detective = room.players.get(players[1].id)!;
    const doctor = room.players.get(players[2].id)!;
    const crew3 = room.players.get(players[3].id)!;
    const crew4 = room.players.get(players[4].id)!;

    const assnPrompt = getPrompt(gm, room, assassin.id)!;
    const detPrompt = getPrompt(gm, room, detective.id)!;
    const docPrompt = getPrompt(gm, room, doctor.id)!;

    // Doctor initially chooses crew3, then decides to Skip Tonight
    assert.equal(
      gm.submitNightAction(
        { room, player: doctor, isDisplayMode: false },
        { promptId: docPrompt.promptId, targetId: crew3.id, skip: false },
        room.phaseStartedAt + 500
      ).ok,
      true
    );
    assert.equal(room.nightActions.some((a) => a.actorId === doctor.id), true);

    const skipDoc = gm.submitNightAction(
      { room, player: doctor, isDisplayMode: false },
      { promptId: docPrompt.promptId, targetId: null, skip: true },
      room.phaseStartedAt + 600
    );
    assert.equal(skipDoc.ok, true);
    assert.equal(room.nightActions.some((a) => a.actorId === doctor.id), false);
    assert.equal(room.phase, 'NIGHT_ACTIONS');

    const docStateAfterSkip = getPrompt(gm, room, doctor.id)!;
    assert.equal(docStateAfterSkip.submitted, true);
    assert.equal(docStateAfterSkip.skipped, true);
    assert.equal(docStateAfterSkip.submittedTargetId, null);

    // 11: Attempting to act or change selection after Skip returns 409
    const afterSkip = gm.submitNightAction(
      { room, player: doctor, isDisplayMode: false },
      { promptId: docPrompt.promptId, targetId: crew4.id, skip: false },
      room.phaseStartedAt + 700
    );
    assert.equal(afterSkip.ok, false);
    if (!afterSkip.ok) assert.equal(afterSkip.status, 409);

    // Detective leaves prompt unsubmitted until deadline (scenario 9)
    assert.equal(getPrompt(gm, room, detective.id)!.submitted, false);

    // Assassin picks crew3 before deadline
    assert.equal(
      gm.submitNightAction(
        { room, player: assassin, isDisplayMode: false },
        { promptId: assnPrompt.promptId, targetId: crew3.id, skip: false },
        room.phaseStartedAt + 800
      ).ok,
      true
    );

    // 8: Attempting to change selection at/after shared deadline is rejected with 408
    const lateSwitch = gm.submitNightAction(
      { room, player: assassin, isDisplayMode: false },
      { promptId: assnPrompt.promptId, targetId: crew4.id, skip: false },
      room.phaseDeadlineAt!
    );
    assert.equal(lateSwitch.ok, false);
    if (!lateSwitch.ok) assert.equal(lateSwitch.status, 408);

    // Resolve night at shared deadline
    gm.tick(room.phaseDeadlineAt!);
    assert.equal(room.phase, 'MORNING_ANNOUNCEMENT');
    // Doctor skipped so crew3 was NOT protected and died; crew4 was NOT attacked; Detective got 0 events
    assert.equal(crew3.isAlive, false);
    assert.equal(crew4.isAlive, true);
    assert.equal((room.privateEvents.get(detective.id) ?? []).length, 0);
    assert.equal(detPrompt.actionType, 'role_ability');
  });

  test('Flexible Night Actions 12-13 & 19: Assassin friendly-fire lock & Doctor consecutive-protection anti-abuse across target switches', () => {
    const { gm, room, players } = setupNightRoom([
      'assassin', // 0
      'manipulator', // 1 (Imposter ally!)
      'doctor', // 2
      'crew_member', // 3
      'crew_member', // 4
      'crew_member', // 5
    ]);
    const assassin = room.players.get(players[0].id)!;
    const manipulator = room.players.get(players[1].id)!;
    const doctor = room.players.get(players[2].id)!;
    const crew3 = room.players.get(players[3].id)!;
    const crew4 = room.players.get(players[4].id)!;
    const crew5 = room.players.get(players[5].id)!;

    // 19: Living Imposter roster remains intact before and during night switches
    assert.equal(
      gm.buildClientState(room, assassin, false).privateRole?.fellowImposters?.some((a) => a.id === manipulator.id),
      true
    );

    const assnPrompt = getPrompt(gm, room, assassin.id)!;
    const docPrompt = getPrompt(gm, room, doctor.id)!;

    // Assassin picks valid target crew5, then tries switching to Imposter ally Manipulator -> rejected 400, keeps crew5
    assert.equal(
      gm.submitNightAction(
        { room, player: assassin, isDisplayMode: false },
        { promptId: assnPrompt.promptId, targetId: crew5.id, skip: false },
        room.phaseStartedAt + 100
      ).ok,
      true
    );
    const friendlyFireSwitch = gm.submitNightAction(
      { room, player: assassin, isDisplayMode: false },
      { promptId: assnPrompt.promptId, targetId: manipulator.id, skip: false },
      room.phaseStartedAt + 150
    );
    assert.equal(friendlyFireSwitch.ok, false);
    if (!friendlyFireSwitch.ok) {
      assert.equal(friendlyFireSwitch.status, 400);
      assert.equal(friendlyFireSwitch.error, 'You cannot target a member of your own faction.');
    }
    assert.equal(room.nightActions.find((a) => a.actorId === assassin.id)?.targetId, crew5.id);

    // 13 (Night 1): Doctor switches crew3 -> crew4 -> crew3 within the SAME night (must succeed; didn't protect crew3 previous night)
    assert.equal(
      gm.submitNightAction(
        { room, player: doctor, isDisplayMode: false },
        { promptId: docPrompt.promptId, targetId: crew3.id, skip: false },
        room.phaseStartedAt + 200
      ).ok,
      true
    );
    assert.equal(
      gm.submitNightAction(
        { room, player: doctor, isDisplayMode: false },
        { promptId: docPrompt.promptId, targetId: crew4.id, skip: false },
        room.phaseStartedAt + 250
      ).ok,
      true
    );
    const switchBackSameNight = gm.submitNightAction(
      { room, player: doctor, isDisplayMode: false },
      { promptId: docPrompt.promptId, targetId: crew3.id, skip: false },
      room.phaseStartedAt + 300
    );
    assert.equal(switchBackSameNight.ok, true);

    gm.tick(room.phaseDeadlineAt!);
    assert.equal(room.phase, 'MORNING_ANNOUNCEMENT');
    assert.equal(room.roles.get(doctor.id)?.lastProtectedTargetId, crew3.id);
    assert.equal(crew5.isAlive, false);

    // Advance cleanly to Night 2: Doctor picks valid crew4, then tries switching to crew3 (protected Night 1) -> rejected 400, keeps crew4!
    gm.tick(room.phaseDeadlineAt! + 10); // DISCUSSION
    gm.tick(room.phaseDeadlineAt! + 10); // VOTING
    assert.equal(room.phase, 'VOTING');
    for (const p of room.players.values()) {
      if (p.isAlive) {
        gm.submitVote({ room, player: p, isDisplayMode: false }, null, room.phaseStartedAt + 10);
      }
    }
    gm.tick(room.phaseDeadlineAt! + 10); // EXECUTION -> VICTORY_CHECK -> NIGHT_INTRO
    gm.tick(room.phaseDeadlineAt! + 10); // NIGHT_ACTIONS
    assert.equal(room.phase, 'NIGHT_ACTIONS');

    const docPromptN2 = getPrompt(gm, room, doctor.id)!;
    assert.equal(
      gm.submitNightAction(
        { room, player: doctor, isDisplayMode: false },
        { promptId: docPromptN2.promptId, targetId: crew4.id, skip: false },
        room.phaseStartedAt + 100
      ).ok,
      true
    );
    const repeatProtectedSwitch = gm.submitNightAction(
      { room, player: doctor, isDisplayMode: false },
      { promptId: docPromptN2.promptId, targetId: crew3.id, skip: false },
      room.phaseStartedAt + 150
    );
    assert.equal(repeatProtectedSwitch.ok, false);
    if (!repeatProtectedSwitch.ok) assert.equal(repeatProtectedSwitch.status, 400);
    assert.equal(room.nightActions.find((a) => a.actorId === doctor.id)?.targetId, crew4.id);
  });

  test('Flexible Night Actions 14-16 & 18: Concurrent target switches, persistence/reconnect recovery, privacy isolation, and duplicate safety', async () => {
    const { gm, store, room, players } = setupNightRoom(
      ['assassin', 'detective', 'doctor', 'bodyguard', 'crew_member', 'crew_member'],
      { withStore: true }
    );
    const assassin = room.players.get(players[0].id)!;
    const detective = room.players.get(players[1].id)!;
    const doctor = room.players.get(players[2].id)!;
    const bodyguard = room.players.get(players[3].id)!;
    const crew4 = room.players.get(players[4].id)!;
    const crew5 = room.players.get(players[5].id)!;

    const assnPrompt = getPrompt(gm, room, assassin.id)!;
    const detPrompt = getPrompt(gm, room, detective.id)!;
    const docPrompt = getPrompt(gm, room, doctor.id)!;
    const bgPrompt = getPrompt(gm, room, bodyguard.id)!;

    // 14: Concurrent switches + 18: repeated idempotencyKey never duplicates action/resolution
    assert.equal(
      gm.submitNightAction(
        { room, player: assassin, isDisplayMode: false },
        { promptId: assnPrompt.promptId, targetId: crew4.id, skip: false, idempotencyKey: 'k-a1' },
        room.phaseStartedAt + 100
      ).ok,
      true
    );
    assert.equal(
      gm.submitNightAction(
        { room, player: assassin, isDisplayMode: false },
        { promptId: assnPrompt.promptId, targetId: crew5.id, skip: false, idempotencyKey: 'k-a1' },
        room.phaseStartedAt + 110
      ).ok,
      true
    ); // Duplicate idempotencyKey -> ignored safely, keeps crew4
    assert.equal(room.nightActions.find((a) => a.actorId === assassin.id)?.targetId, crew4.id);

    assert.equal(
      gm.submitNightAction(
        { room, player: assassin, isDisplayMode: false },
        { promptId: assnPrompt.promptId, targetId: crew5.id, skip: false, idempotencyKey: 'k-a2' },
        room.phaseStartedAt + 120
      ).ok,
      true
    );
    assert.equal(
      gm.submitNightAction(
        { room, player: doctor, isDisplayMode: false },
        { promptId: docPrompt.promptId, targetId: crew4.id, skip: false },
        room.phaseStartedAt + 130
      ).ok,
      true
    );
    assert.equal(
      gm.submitNightAction(
        { room, player: doctor, isDisplayMode: false },
        { promptId: docPrompt.promptId, targetId: crew5.id, skip: false },
        room.phaseStartedAt + 140
      ).ok,
      true
    );
    assert.equal(
      gm.submitNightAction(
        { room, player: detective, isDisplayMode: false },
        { promptId: detPrompt.promptId, targetId: assassin.id, skip: false },
        room.phaseStartedAt + 150
      ).ok,
      true
    );
    // Bodyguard passes voluntarily
    assert.equal(
      gm.submitNightAction(
        { room, player: bodyguard, isDisplayMode: false },
        { promptId: bgPrompt.promptId, targetId: null, skip: true },
        room.phaseStartedAt + 160
      ).ok,
      true
    );

    // 16: Display mode & other players NEVER see another player's pending target
    const displayState = gm.buildClientState(room, null, true);
    assert.equal(displayState.activePrompt, null);
    const bystanderPrompt = gm.buildClientState(room, crew4, false).activePrompt;
    assert.equal(bystanderPrompt?.submittedTargetId ?? null, null);
    const doctorView = gm.buildClientState(room, doctor, false).activePrompt!;
    assert.equal(doctorView.submitted, true);
    assert.equal(doctorView.skipped, false);
    assert.equal(doctorView.submittedTargetId, crew5.id);

    // 15: Persistence + reconnect recovery preserves current confirmed selection AND final skip state
    await gm.flushPendingWrites();
    const gm2 = new AfterHoursGameManager(store);
    await gm2.recoverFromPersistence(room.phaseStartedAt + 200);
    const r2 = gm2.getRoomByCode(room.code)!;
    const assn2 = r2.players.get(assassin.id)!;
    const doc2 = r2.players.get(doctor.id)!;
    const bg2 = r2.players.get(bodyguard.id)!;

    assert.equal(gm2.buildClientState(r2, doc2, false).activePrompt?.submittedTargetId, crew5.id);
    assert.equal(gm2.buildClientState(r2, bg2, false).activePrompt?.skipped, true);

    // Bodyguard still locked 409 after recovery
    const bgRetry = gm2.submitNightAction(
      { room: r2, player: bg2, isDisplayMode: false },
      { promptId: bgPrompt.promptId, targetId: crew4.id, skip: false },
      room.phaseStartedAt + 300
    );
    assert.equal(bgRetry.ok, false);
    if (!bgRetry.ok) assert.equal(bgRetry.status, 409);

    // Assassin can still change target after reconnect before deadline!
    assert.equal(
      gm2.submitNightAction(
        { room: r2, player: assn2, isDisplayMode: false },
        { promptId: assnPrompt.promptId, targetId: crew4.id, skip: false },
        room.phaseStartedAt + 350
      ).ok,
      true
    );

    gm2.tick(r2.phaseDeadlineAt!);
    assert.equal(r2.phase, 'MORNING_ANNOUNCEMENT');
    // Assassin finally targeted crew4, Doctor finalized crew5 -> crew4 died, crew5 lived, zero duplicate deaths
    assert.equal(r2.players.get(crew4.id)!.isAlive, false);
    assert.equal(r2.players.get(crew5.id)!.isAlive, true);
    assert.equal(r2.players.get(bodyguard.id)!.isAlive, true);
  });

  test('Flexible Night Actions 17 & 20: Shared UI states (Update Target, Night Action Passed, single countdown) and Pause/Resume preservation', () => {
    const { gm, room, players } = setupNightRoom([
      'assassin',
      'detective',
      'doctor',
      'crew_member',
      'crew_member',
      'crew_member',
    ]);
    const assassin = room.players.get(players[0].id)!;
    const host = room.players.get(players[0].id)!;
    const targetA = room.players.get(players[3].id)!;
    const targetB = room.players.get(players[4].id)!;
    const prompt = getPrompt(gm, room, assassin.id)!;

    // 20: Pause freezes shared Night Countdown & preserves ability to switch after Resume
    assert.equal(
      gm.submitNightAction(
        { room, player: assassin, isDisplayMode: false },
        { promptId: prompt.promptId, targetId: targetA.id, skip: false },
        room.phaseStartedAt + 500
      ).ok,
      true
    );
    const pauseRes = gm.pauseGame(
      { room, player: host, isDisplayMode: false },
      { expectedPauseVersion: room.pause.pauseVersion, now: room.phaseStartedAt + 1000 }
    );
    assert.equal(pauseRes.ok, true);
    assert.equal(room.pause.isPaused, true);
    assert.equal(room.phaseDeadlineAt, null);
    assert.ok((room.pause.pausedRemainingMs ?? 0) > 10_000);

    const resumeRes = gm.resumeGame(
      { room, player: host, isDisplayMode: false },
      { expectedPauseVersion: room.pause.pauseVersion, now: room.phaseStartedAt + 30_000 }
    );
    assert.equal(resumeRes.ok, true);
    assert.equal(room.pause.isPaused, false);
    assert.ok(room.phaseDeadlineAt! > room.phaseStartedAt + 40_000);

    assert.equal(
      gm.submitNightAction(
        { room, player: assassin, isDisplayMode: false },
        { promptId: prompt.promptId, targetId: targetB.id, skip: false },
        room.phaseStartedAt + 31_000
      ).ok,
      true
    );
    const updatedPrompt = getPrompt(gm, room, assassin.id)!;
    assert.equal(updatedPrompt.submitted, true);
    assert.equal(updatedPrompt.skipped, false);
    assert.equal(updatedPrompt.submittedTargetId, targetB.id);

    // 17: UI renders Shared Night Countdown, confirmed target + Update Target (not sealed!), and locked Night Action Passed after skip
    const pendingHtml = renderToStaticMarkup(
      React.createElement(NightActionPanel, {
        prompt: updatedPrompt,
        serverTime: room.phaseStartedAt + 31_000,
        isPaused: false,
        sharedRemainingMs: 14_000,
        submitting: false,
        onSubmit: async () => true,
      })
    );
    assert.equal(pendingHtml.includes('Shared Night Countdown'), true);
    assert.equal(pendingHtml.includes('Decision Sealed'), false);
    assert.equal(pendingHtml.includes(`Current Confirmed Target: ${targetB.name}`), true);
    assert.equal(pendingHtml.includes('Update Target'), true);
    assert.equal(pendingHtml.includes('Skip Tonight'), true);

    const skippedHtml = renderToStaticMarkup(
      React.createElement(NightActionPanel, {
        prompt: { ...updatedPrompt, submitted: true, skipped: true, submittedTargetId: null },
        serverTime: room.phaseStartedAt + 31_000,
        isPaused: false,
        sharedRemainingMs: 12_000,
        submitting: false,
        onSubmit: async () => true,
      })
    );
    assert.equal(skippedHtml.includes('Night Action Passed'), true);
    assert.equal(skippedHtml.includes('Shared Night Countdown'), true);
    assert.equal(skippedHtml.includes('Update Target'), false);
    assert.equal(skippedHtml.includes('Confirm Action'), false);

    // GamePage passes sharedRemainingMs into NightActionPanel so zero second countdown runs
    const gamePageSrc = fs.readFileSync('src/pages/GamePage.tsx', 'utf8');
    assert.equal(gamePageSrc.includes('sharedRemainingMs={remainingMs}'), true);
  });

  test('Flexible Night Actions 21 (DEFECT-1): Stale skipped actions never execute, preserve all resources, and isolate multiple action types', () => {
    const { gm, room, players } = setupNightRoom([
      'assassin', // 0
      'detective', // 1
      'doctor', // 2
      'sheriff', // 3 (cooldownNights = 1)
      'bodyguard', // 4 (usesPerMatch = 1)
      'crew_member', // 5 (observation instinct card)
    ]);

    const assassin = room.players.get(players[0].id)!;
    const detective = room.players.get(players[1].id)!;
    const doctor = room.players.get(players[2].id)!;
    const sheriff = room.players.get(players[3].id)!;
    const bodyguard = room.players.get(players[4].id)!;
    const crewMember = room.players.get(players[5].id)!;

    // Also equip Sheriff with an Observation instinct card & queue item to verify per-(actorId, actionType) isolation
    const sheriffRole = room.roles.get(sheriff.id)!;
    sheriffRole.instinctCardId = 'observation';
    sheriffRole.instinctCardUsed = false;
    room.nightQueue.push({
      actorId: sheriff.id,
      actionType: 'instinct_card',
      priority: 120,
      promptId: 'prm-sheriff-instinct',
    });

    const assnPrompt = getPrompt(gm, room, assassin.id)!;
    const detPrompt = getPrompt(gm, room, detective.id)!;
    const docPrompt = getPrompt(gm, room, doctor.id)!;
    const bgPrompt = getPrompt(gm, room, bodyguard.id)!;
    const crewPrompt = getPrompt(gm, room, crewMember.id)!;
    const sheriffRoleQueue = room.nightQueue.find(
      (q) => q.actorId === sheriff.id && q.actionType === 'role_ability'
    )!;

    // Every actor submits a valid pending action first
    assert.equal(
      gm.submitNightAction(
        { room, player: assassin, isDisplayMode: false },
        { promptId: assnPrompt.promptId, targetId: crewMember.id, skip: false },
        room.phaseStartedAt + 100
      ).ok,
      true
    );
    assert.equal(
      gm.submitNightAction(
        { room, player: detective, isDisplayMode: false },
        { promptId: detPrompt.promptId, targetId: assassin.id, skip: false },
        room.phaseStartedAt + 110
      ).ok,
      true
    );
    assert.equal(
      gm.submitNightAction(
        { room, player: doctor, isDisplayMode: false },
        { promptId: docPrompt.promptId, targetId: detective.id, skip: false },
        room.phaseStartedAt + 120
      ).ok,
      true
    );
    assert.equal(
      gm.submitNightAction(
        { room, player: sheriff, isDisplayMode: false },
        { promptId: sheriffRoleQueue.promptId, targetId: assassin.id, skip: false },
        room.phaseStartedAt + 130
      ).ok,
      true
    );
    assert.equal(
      gm.submitNightAction(
        { room, player: sheriff, isDisplayMode: false },
        { promptId: 'prm-sheriff-instinct', targetId: detective.id, skip: false },
        room.phaseStartedAt + 140
      ).ok,
      true
    );
    assert.equal(
      gm.submitNightAction(
        { room, player: bodyguard, isDisplayMode: false },
        { promptId: bgPrompt.promptId, targetId: detective.id, skip: false },
        room.phaseStartedAt + 150
      ).ok,
      true
    );
    assert.equal(
      gm.submitNightAction(
        { room, player: crewMember, isDisplayMode: false },
        { promptId: crewPrompt.promptId, targetId: assassin.id, skip: false },
        room.phaseStartedAt + 160
      ).ok,
      true
    );

    // Reproduce exact stale-action defect state:
    // Mark Assassin, Doctor, Bodyguard, Crew Member queue items as skipped: true,
    // and mark Sheriff's role_ability promptId in nightSkippedPromptIds ONLY,
    // while leaving ALL stale SubmittedNightAction records intact in room.nightActions!
    for (const q of room.nightQueue) {
      if (
        q.actorId === assassin.id ||
        q.actorId === doctor.id ||
        q.actorId === bodyguard.id ||
        q.actorId === crewMember.id
      ) {
        q.skipped = true;
      }
    }
    if (!room.nightSkippedPromptIds) room.nightSkippedPromptIds = new Set();
    room.nightSkippedPromptIds.add(sheriffRoleQueue.promptId);

    // Verify stale actions are still sitting in room.nightActions before resolution
    assert.equal(room.nightActions.length, 7);

    // Resolve night at shared deadline
    gm.tick(room.phaseDeadlineAt!);
    assert.equal(room.phase, 'MORNING_ANNOUNCEMENT');

    // 1. Stale skipped Assassin kill must NOT execute
    assert.equal(crewMember.isAlive, true, 'Stale skipped Assassin action must never kill target');

    // 2. Resource protection: skipped roles/cards consume zero uses, cooldowns, protection state, or Instinct cards
    assert.equal(room.roles.get(bodyguard.id)?.usesRemaining, 1, 'Bodyguard use must remain unconsumed');
    assert.equal(room.roles.get(doctor.id)?.lastProtectedTargetId, undefined, 'Doctor lastProtectedTargetId must remain unset');
    assert.equal(room.roles.get(sheriff.id)?.lastUsedNight, undefined, 'Sheriff cooldown lastUsedNight must remain unset');
    assert.equal(room.roles.get(crewMember.id)?.instinctCardUsed, false, 'Skipped Instinct card must remain unused');
    assert.equal((room.privateEvents.get(crewMember.id) ?? []).length, 0);

    // 4 & 5. Mixed actions & non-skipped control: Detective's valid action resolves normally
    const detEvents = room.privateEvents.get(detective.id) ?? [];
    assert.equal(detEvents.some((e) => e.title === 'Detective Report'), true);

    // 6. Multiple action types: skipping Sheriff's role_ability must NOT suppress Sheriff's independent instinct_card
    const sheriffEvents = room.privateEvents.get(sheriff.id) ?? [];
    assert.equal(sheriffEvents.some((e) => e.title === 'Sheriff Check'), false);
    assert.equal(sheriffEvents.some((e) => e.title === 'Observation Note'), true);
    assert.equal(room.roles.get(sheriff.id)?.instinctCardUsed, true);
  });

  test('Flexible Night Actions 22 (DEFECT-1): Split-brain persistence recovery normalizes stale skipped actions and preserves non-skipped actions idempotently', async () => {
    const { gm, store, room, players } = setupNightRoom(
      ['assassin', 'detective', 'doctor', 'bodyguard', 'crew_member', 'crew_member'],
      { withStore: true }
    );
    assert.ok(store);

    const assassin = room.players.get(players[0].id)!;
    const detective = room.players.get(players[1].id)!;
    const bodyguard = room.players.get(players[3].id)!;
    const crew4 = room.players.get(players[4].id)!;
    const crew5 = room.players.get(players[5].id)!;

    const assnPrompt = getPrompt(gm, room, assassin.id)!;
    const detPrompt = getPrompt(gm, room, detective.id)!;
    const bgPrompt = getPrompt(gm, room, bodyguard.id)!;

    // Submit valid pending actions for Assassin, Detective, and Bodyguard, then flush to store
    assert.equal(
      gm.submitNightAction(
        { room, player: assassin, isDisplayMode: false },
        { promptId: assnPrompt.promptId, targetId: crew4.id, skip: false },
        room.phaseStartedAt + 100
      ).ok,
      true
    );
    assert.equal(
      gm.submitNightAction(
        { room, player: detective, isDisplayMode: false },
        { promptId: detPrompt.promptId, targetId: assassin.id, skip: false },
        room.phaseStartedAt + 120
      ).ok,
      true
    );
    assert.equal(
      gm.submitNightAction(
        { room, player: bodyguard, isDisplayMode: false },
        { promptId: bgPrompt.promptId, targetId: crew5.id, skip: false },
        room.phaseStartedAt + 140
      ).ok,
      true
    );
    await gm.flushPendingWrites();

    // Simulate partial persistence failure: nightQueue persisted skipped: true for Assassin,
    // while stale player_actions row for Assassin survived alongside Detective & Bodyguard actions
    const [persisted] = await store.loadActiveRoomSnapshots();
    assert.ok(persisted);
    const assnQueue = persisted.nightQueue.find((q) => q.actorId === assassin.id)!;
    assnQueue.skipped = true;
    assert.equal(persisted.nightActions.some((a) => a.actorId === assassin.id), true);
    await store.saveRoomSnapshot(persisted);

    // Recover into a fresh GameManager instance
    const gmRecovered = new AfterHoursGameManager(store);
    await gmRecovered.recoverFromPersistence(room.phaseStartedAt + 300);
    const recoveredRoom = gmRecovered.getRoomByCode(room.code)!;

    // Hydration defense clears the stale skipped action while preserving valid non-skipped actions
    assert.equal(
      recoveredRoom.nightActions.some((a) => a.actorId === assassin.id),
      false,
      'Hydration must strip stale actions matching a skipped queue item'
    );
    assert.equal(recoveredRoom.nightActions.some((a) => a.actorId === detective.id), true);
    assert.equal(recoveredRoom.nightActions.some((a) => a.actorId === bodyguard.id), true);
    assert.equal(
      gmRecovered.buildClientState(recoveredRoom, recoveredRoom.players.get(assassin.id)!, false).activePrompt?.skipped,
      true
    );

    // Also inject a stale Assassin action directly into recoveredRoom.nightActions to verify
    // enterNightResolution() pre-filtering independently of hydration normalization
    recoveredRoom.nightActions.push({
      id: 'act-stale-recovered',
      nightNumber: recoveredRoom.dayNumber,
      actorId: assassin.id,
      actionType: 'role_ability',
      roleId: 'assassin',
      targetId: crew4.id,
      submittedAt: room.phaseStartedAt + 350,
    });

    // Resolve night at shared deadline
    gmRecovered.tick(recoveredRoom.phaseDeadlineAt!);
    assert.equal(recoveredRoom.phase, 'MORNING_ANNOUNCEMENT');
    assert.equal(recoveredRoom.players.get(crew4.id)!.isAlive, true, 'Stale skipped Assassin action must not execute after recovery');
    assert.equal(
      (recoveredRoom.privateEvents.get(detective.id) ?? []).some((e) => e.title === 'Detective Report'),
      true,
      'Non-skipped Detective control action must resolve normally after recovery'
    );
    assert.equal(recoveredRoom.roles.get(bodyguard.id)?.usesRemaining, 0);

    // 7. Idempotency: repeated recovery / resolution checks must never execute stale action or duplicate results
    const detCountBefore = (recoveredRoom.privateEvents.get(detective.id) ?? []).length;
    await gmRecovered.flushPendingWrites();
    await gmRecovered.recoverFromPersistence(recoveredRoom.phaseStartedAt + 500);
    const gmThird = new AfterHoursGameManager(store);
    await gmThird.recoverFromPersistence(recoveredRoom.phaseStartedAt + 700);
    const thirdRoom = gmThird.getRoomByCode(room.code)!;
    assert.equal(thirdRoom.phase, 'MORNING_ANNOUNCEMENT');
    assert.equal(thirdRoom.players.get(crew4.id)!.isAlive, true);
    assert.equal((thirdRoom.privateEvents.get(detective.id) ?? []).length, detCountBefore);
  });

  test('Flexible Night Actions 23 (DEFECT-2 Server): Validation precedes key commit; replays, concurrency, skips, pause/expiry, and stale retries behave safely', async () => {
    const { gm, store, room, players } = setupNightRoom(
      ['assassin', 'detective', 'doctor', 'bodyguard', 'crew_member', 'crew_member'],
      { withStore: true }
    );
    const assassin = room.players.get(players[0].id)!;
    const detective = room.players.get(players[1].id)!;
    const doctor = room.players.get(players[2].id)!;
    const bodyguard = room.players.get(players[3].id)!;
    const crew4 = room.players.get(players[4].id)!;
    const crew5 = room.players.get(players[5].id)!;

    // Equip detective with anonymous_tip so message-only update semantics are also tested cleanly
    const detRole = room.roles.get(detective.id)!;
    detRole.instinctCardId = 'anonymous_tip';
    detRole.instinctCardUsed = false;
    room.nightQueue.push({
      actorId: detective.id,
      actionType: 'instinct_card',
      priority: 120,
      promptId: 'prm-det-tip',
    });

    const assnPrompt = getPrompt(gm, room, assassin.id)!;
    const docPrompt = getPrompt(gm, room, doctor.id)!;
    const bgPrompt = getPrompt(gm, room, bodyguard.id)!;

    // 1. Rejected requests MUST NOT consume idempotency keys
    // 1a. Non-existent target (400)
    const badMissingTarget = gm.submitNightAction(
      { room, player: assassin, isDisplayMode: false },
      { promptId: assnPrompt.promptId, targetId: 'no-such-player', skip: false, idempotencyKey: 'k-reuse-1' },
      room.phaseStartedAt + 100
    );
    assert.equal(badMissingTarget.ok, false);
    if (!badMissingTarget.ok) assert.equal(badMissingTarget.status, 400);
    assert.equal(room.idempotencyKeys.has('k-reuse-1'), false);

    // 1b. Self-target where forbidden / Assassin friendly-fire (400)
    const badSelfTarget = gm.submitNightAction(
      { room, player: bodyguard, isDisplayMode: false },
      { promptId: bgPrompt.promptId, targetId: bodyguard.id, skip: false, idempotencyKey: 'k-bg-self' },
      room.phaseStartedAt + 105
    );
    assert.equal(badSelfTarget.ok, false);
    assert.equal(room.idempotencyKeys.has('k-bg-self'), false);

    const badPrompt = gm.submitNightAction(
      { room, player: doctor, isDisplayMode: false },
      { promptId: assnPrompt.promptId, targetId: crew4.id, skip: false, idempotencyKey: 'k-wrong-prompt' },
      room.phaseStartedAt + 108
    );
    assert.equal(badPrompt.ok, false);
    if (!badPrompt.ok) assert.equal(badPrompt.status, 403);
    assert.equal(room.idempotencyKeys.has('k-wrong-prompt'), false);

    // 2. Retrying corrected valid target with the SAME key now succeeds & commits the key
    const fixedRetry = gm.submitNightAction(
      { room, player: assassin, isDisplayMode: false },
      { promptId: assnPrompt.promptId, targetId: crew4.id, skip: false, idempotencyKey: 'k-reuse-1' },
      room.phaseStartedAt + 110
    );
    assert.equal(fixedRetry.ok, true);
    assert.equal(room.idempotencyKeys.has('k-reuse-1'), true);
    assert.equal(room.nightActions.filter((a) => a.actorId === assassin.id).length, 1);
    assert.equal(room.nightActions.find((a) => a.actorId === assassin.id)?.targetId, crew4.id);

    // 3. Repeating the exact same accepted request is safely idempotent (does not duplicate or mutate)
    const revBefore = room.revision;
    const dupAccepted = gm.submitNightAction(
      { room, player: assassin, isDisplayMode: false },
      { promptId: assnPrompt.promptId, targetId: crew4.id, skip: false, idempotencyKey: 'k-reuse-1' },
      room.phaseStartedAt + 120
    );
    assert.equal(dupAccepted.ok, true);
    assert.equal(room.revision, revBefore);
    assert.equal(room.nightActions.filter((a) => a.actorId === assassin.id).length, 1);

    // 11 & 4. Switching target with a NEW key updates selection; stale retry of old key CANNOT overwrite newer choice
    const switchTarget = gm.submitNightAction(
      { room, player: assassin, isDisplayMode: false },
      { promptId: assnPrompt.promptId, targetId: crew5.id, skip: false, idempotencyKey: 'k-assn-2' },
      room.phaseStartedAt + 130
    );
    assert.equal(switchTarget.ok, true);
    assert.equal(room.nightActions.find((a) => a.actorId === assassin.id)?.targetId, crew5.id);

    const staleRetry = gm.submitNightAction(
      { room, player: assassin, isDisplayMode: false },
      { promptId: assnPrompt.promptId, targetId: crew4.id, skip: false, idempotencyKey: 'k-reuse-1' },
      room.phaseStartedAt + 140
    );
    assert.equal(staleRetry.ok, true);
    assert.equal(
      room.nightActions.find((a) => a.actorId === assassin.id)?.targetId,
      crew5.id,
      'Stale retry must never overwrite a newer confirmed selection'
    );

    // Message-only instinct card update (same targetId, updated message) with a distinct new key replaces pending message
    const tip1 = gm.submitNightAction(
      { room, player: detective, isDisplayMode: false },
      { promptId: 'prm-det-tip', targetId: crew4.id, message: 'First clue', skip: false, idempotencyKey: 'k-tip-1' },
      room.phaseStartedAt + 145
    );
    assert.equal(tip1.ok, true);
    const tip2 = gm.submitNightAction(
      { room, player: detective, isDisplayMode: false },
      { promptId: 'prm-det-tip', targetId: crew4.id, message: 'Updated clue', skip: false, idempotencyKey: 'k-tip-2' },
      room.phaseStartedAt + 148
    );
    assert.equal(tip2.ok, true);
    assert.equal(
      room.nightActions.find((a) => a.actorId === detective.id && a.actionType === 'instinct_card')?.message,
      'Updated clue'
    );

    // 5. Two concurrent requests with the SAME key execute at most once (single action, single use on resolution)
    const revBeforeConc = room.revision;
    const [conc1, conc2] = await Promise.all([
      Promise.resolve().then(() =>
        gm.submitNightAction(
          { room, player: bodyguard, isDisplayMode: false },
          { promptId: bgPrompt.promptId, targetId: crew4.id, skip: false, idempotencyKey: 'k-bg-conc' },
          room.phaseStartedAt + 150
        )
      ),
      Promise.resolve().then(() =>
        gm.submitNightAction(
          { room, player: bodyguard, isDisplayMode: false },
          { promptId: bgPrompt.promptId, targetId: crew4.id, skip: false, idempotencyKey: 'k-bg-conc' },
          room.phaseStartedAt + 150
        )
      ),
    ]);
    assert.equal(conc1.ok, true);
    assert.equal(conc2.ok, true);
    assert.equal(room.revision, revBeforeConc + 1);
    assert.equal(room.nightActions.filter((a) => a.actorId === bodyguard.id).length, 1);

    // 10a. Paused requests reject (409) and do NOT consume their idempotency key; after resume, same key succeeds!
    assert.equal(
      gm.pauseGame(
        { room, player: assassin, isDisplayMode: false },
        { expectedPauseVersion: room.pause.pauseVersion, idempotencyKey: 'k-pause-1', now: room.phaseStartedAt + 200 }
      ).ok,
      true
    );
    const pausedSubmit = gm.submitNightAction(
      { room, player: doctor, isDisplayMode: false },
      { promptId: docPrompt.promptId, targetId: crew5.id, skip: false, idempotencyKey: 'k-doc-paused' },
      room.phaseStartedAt + 210
    );
    assert.equal(pausedSubmit.ok, false);
    if (!pausedSubmit.ok) assert.equal(pausedSubmit.status, 409);
    assert.equal(room.idempotencyKeys.has('k-doc-paused'), false);

    // 12. Existing pause/resume idempotency remains preserved
    const pauseReplay = gm.pauseGame(
      { room, player: assassin, isDisplayMode: false },
      { expectedPauseVersion: room.pause.pauseVersion + 99, idempotencyKey: 'k-pause-1', now: room.phaseStartedAt + 215 }
    );
    assert.equal(pauseReplay.ok, true);

    assert.equal(
      gm.resumeGame(
        { room, player: assassin, isDisplayMode: false },
        { expectedPauseVersion: room.pause.pauseVersion, idempotencyKey: 'k-resume-1', now: room.phaseStartedAt + 500 }
      ).ok,
      true
    );
    const docAfterResume = gm.submitNightAction(
      { room, player: doctor, isDisplayMode: false },
      { promptId: docPrompt.promptId, targetId: crew5.id, skip: false, idempotencyKey: 'k-doc-paused' },
      room.phaseStartedAt + 510
    );
    assert.equal(docAfterResume.ok, true);
    assert.equal(room.idempotencyKeys.has('k-doc-paused'), true);

    // 8 & 9. Duplicate Skip Tonight with same key returns idempotent success; distinct new key after Skip returns 409
    const skipFirst = gm.submitNightAction(
      { room, player: doctor, isDisplayMode: false },
      { promptId: docPrompt.promptId, targetId: null, skip: true, idempotencyKey: 'k-doc-skip' },
      room.phaseStartedAt + 520
    );
    assert.equal(skipFirst.ok, true);
    const skipDup = gm.submitNightAction(
      { room, player: doctor, isDisplayMode: false },
      { promptId: docPrompt.promptId, targetId: null, skip: true, idempotencyKey: 'k-doc-skip' },
      room.phaseStartedAt + 525
    );
    assert.equal(skipDup.ok, true, 'Duplicate Skip Tonight with same idempotencyKey must succeed idempotently');
    const postSkipDistinct = gm.submitNightAction(
      { room, player: doctor, isDisplayMode: false },
      { promptId: docPrompt.promptId, targetId: crew4.id, skip: false, idempotencyKey: 'k-doc-after-skip' },
      room.phaseStartedAt + 530
    );
    assert.equal(postSkipDistinct.ok, false);
    if (!postSkipDistinct.ok) assert.equal(postSkipDistinct.status, 409);
    assert.equal(room.idempotencyKeys.has('k-doc-after-skip'), false);

    // 10b. Expired request (408) does NOT consume its idempotency key
    const expiredSubmit = gm.submitNightAction(
      { room, player: assassin, isDisplayMode: false },
      { promptId: assnPrompt.promptId, targetId: crew4.id, skip: false, idempotencyKey: 'k-expired-key' },
      room.phaseDeadlineAt!
    );
    assert.equal(expiredSubmit.ok, false);
    if (!expiredSubmit.ok) assert.equal(expiredSubmit.status, 408);
    assert.equal(room.idempotencyKeys.has('k-expired-key'), false);

    // Resolution executes cleanly and Bodyguard usesRemaining decrements exactly once despite concurrent duplicates
    await gm.flushPendingWrites();
    gm.tick(room.phaseDeadlineAt!);
    assert.equal(room.phase, 'MORNING_ANNOUNCEMENT');
    assert.equal(room.roles.get(bodyguard.id)?.usesRemaining, 0);
    // crew5 was targeted by Assassin after Doctor skipped -> crew5 died, crew4 survived
    assert.equal(room.players.get(crew5.id)!.isAlive, false);
    assert.equal(room.players.get(crew4.id)!.isAlive, true);
    assert.ok(store);
  });

  test('Flexible Night Actions 24 (DEFECT-2 Client): gameApi retries reuse the exact same key while logical changes receive fresh keys', async () => {
    const originalFetch = globalThis.fetch;
    const sentBodies: Array<{ idempotencyKey?: string; targetId?: string | null; skip?: boolean }> = [];
    let attempt = 0;

    try {
      // Case 1: Network failure + 503 transient failure + 200 success reuse one identical idempotencyKey
      globalThis.fetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
        attempt += 1;
        const parsed = JSON.parse(String(init?.body ?? '{}'));
        sentBodies.push(parsed);
        if (attempt === 1) {
          throw new TypeError('Network connection lost');
        }
        if (attempt === 2) {
          return new Response(JSON.stringify({ error: 'Upstream unavailable' }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ state: { roomCode: 'TEST01' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }) as typeof fetch;

      await gameApi.submitAction(
        { promptId: 'prm-client-1', targetId: 'p2', skip: false },
        { maxRetries: 2, retryDelayMs: 0 }
      );
      assert.equal(sentBodies.length, 3);
      assert.ok(sentBodies[0].idempotencyKey && sentBodies[0].idempotencyKey.length > 0);
      assert.equal(sentBodies[1].idempotencyKey, sentBodies[0].idempotencyKey);
      assert.equal(sentBodies[2].idempotencyKey, sentBodies[0].idempotencyKey);

      // Case 2: Non-transient 400 and stale 408 NIGHT_ACTION_EXPIRED_ERROR do NOT perform extra retries
      sentBodies.length = 0;
      globalThis.fetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
        sentBodies.push(JSON.parse(String(init?.body ?? '{}')));
        return new Response(JSON.stringify({ error: 'Selected target does not exist.' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        });
      }) as typeof fetch;

      await assert.rejects(
        () =>
          gameApi.submitAction(
            { promptId: 'prm-client-1', targetId: 'bad', skip: false },
            { maxRetries: 2, retryDelayMs: 0 }
          ),
        /Selected target does not exist/
      );
      assert.equal(sentBodies.length, 1);

      sentBodies.length = 0;
      globalThis.fetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
        sentBodies.push(JSON.parse(String(init?.body ?? '{}')));
        return new Response(JSON.stringify({ error: NIGHT_ACTION_EXPIRED_ERROR }), {
          status: 408,
          headers: { 'Content-Type': 'application/json' },
        });
      }) as typeof fetch;

      await assert.rejects(
        () =>
          gameApi.submitAction(
            { promptId: 'prm-client-1', targetId: 'p2', skip: false },
            { maxRetries: 2, retryDelayMs: 0 }
          ),
        /expired/
      );
      assert.equal(sentBodies.length, 1);
    } finally {
      globalThis.fetch = originalFetch;
    }

    // Case 3: NightActionDraftKeyTracker preserves key on failed same-choice retry and issues fresh keys for distinct logical changes
    const tracker = new NightActionDraftKeyTracker();
    const keyTargetAFirst = tracker.getKeyForSubmission({
      promptId: 'prm-1',
      targetId: 'p2',
      message: 'watch out',
      skip: false,
    });
    // Failed submission keeps the same logical key
    tracker.markSettled(false);
    const keyTargetARetry = tracker.getKeyForSubmission({
      promptId: 'prm-1',
      targetId: 'p2',
      message: 'watch out',
      skip: false,
    });
    assert.equal(keyTargetARetry, keyTargetAFirst);

    // Changing only target generates a new key
    const keyTargetB = tracker.getKeyForSubmission({
      promptId: 'prm-1',
      targetId: 'p3',
      message: 'watch out',
      skip: false,
    });
    assert.notEqual(keyTargetB, keyTargetAFirst);

    // Changing only message generates a new key
    const keyEditedMsg = tracker.getKeyForSubmission({
      promptId: 'prm-1',
      targetId: 'p3',
      message: 'actually check p3',
      skip: false,
    });
    assert.notEqual(keyEditedMsg, keyTargetB);

    // Skip Tonight generates its own distinct key
    const keySkip = tracker.getKeyForSubmission({
      promptId: 'prm-1',
      targetId: null,
      skip: true,
    });
    assert.notEqual(keySkip, keyEditedMsg);

    // Settling cleanly clears pending key so a future submission generates a brand-new key
    tracker.markSettled(true);
    const keyAfterSettled = tracker.getKeyForSubmission({
      promptId: 'prm-1',
      targetId: 'p2',
      message: 'watch out',
      skip: false,
    });
    assert.notEqual(keyAfterSettled, keyTargetAFirst);
  });

  test('Flexible Night Actions 25 (DEFECT-3 Pause/Resume): Preserves exact sub-second and zero remaining milliseconds without adding 1000ms padding', () => {
    const baseNow = 2_000_000_000_000;

    // 1. Sub-second 200ms unit test
    const pause200 = applyPause({
      current: createInitialPauseRecord(),
      phase: 'NIGHT_ACTIONS',
      phaseDeadlineAt: baseNow + 200,
      nightStepDeadlineAt: null,
      actorPlayerId: 'p1',
      actorName: 'Host',
      now: baseNow,
    });
    assert.equal(pause200.ok, true);
    if (pause200.ok) {
      assert.equal(pause200.next.pausedRemainingMs, 200);
      const res200 = applyResume({
        current: pause200.next,
        actorPlayerId: 'p1',
        actorIsHost: true,
        now: baseNow + 30_000,
      });
      assert.equal(res200.ok, true);
      if (res200.ok) {
        assert.equal(res200.restoredPhaseDeadlineAt, baseNow + 30_200);
      }
    }

    // 2. Sub-second 50ms unit test
    const pause50 = applyPause({
      current: createInitialPauseRecord(),
      phase: 'DISCUSSION',
      phaseDeadlineAt: baseNow + 50,
      nightStepDeadlineAt: baseNow + 50,
      actorPlayerId: 'p1',
      actorName: 'Host',
      now: baseNow,
    });
    assert.equal(pause50.ok, true);
    if (pause50.ok) {
      assert.equal(pause50.next.pausedRemainingMs, 50);
      assert.equal(pause50.next.pausedNightRemainingMs, 50);
      const res50 = applyResume({
        current: pause50.next,
        actorPlayerId: 'p1',
        actorIsHost: true,
        now: baseNow + 12_345,
      });
      assert.equal(res50.ok, true);
      if (res50.ok) {
        assert.equal(res50.restoredPhaseDeadlineAt, baseNow + 12_395);
        assert.equal(res50.restoredNightStepDeadlineAt, baseNow + 12_395);
      }
    }

    // 3. Above 1000ms (1500ms) remains exact 1500ms
    const pause1500 = applyPause({
      current: createInitialPauseRecord(),
      phase: 'NIGHT_ACTIONS',
      phaseDeadlineAt: baseNow + 1500,
      nightStepDeadlineAt: null,
      actorPlayerId: 'p1',
      actorName: 'Host',
      now: baseNow,
    });
    assert.equal(pause1500.ok, true);
    if (pause1500.ok) {
      assert.equal(pause1500.next.pausedRemainingMs, 1500);
      const res1500 = applyResume({
        current: pause1500.next,
        actorPlayerId: 'p1',
        actorIsHost: true,
        now: baseNow + 5_000,
      });
      assert.equal(res1500.ok, true);
      if (res1500.ok) {
        assert.equal(res1500.restoredPhaseDeadlineAt, baseNow + 6_500);
      }
    }

    // 4. Past-deadline (<= 0ms) clamps strictly to 0, never negative, never +1000ms
    const pauseExpired = applyPause({
      current: createInitialPauseRecord(),
      phase: 'NIGHT_ACTIONS',
      phaseDeadlineAt: baseNow - 250,
      nightStepDeadlineAt: baseNow - 10,
      actorPlayerId: 'p1',
      actorName: 'Host',
      now: baseNow,
    });
    assert.equal(pauseExpired.ok, true);
    if (pauseExpired.ok) {
      assert.equal(pauseExpired.next.pausedRemainingMs, 0);
      assert.equal(pauseExpired.next.pausedNightRemainingMs, 0);
      const resExpired = applyResume({
        current: pauseExpired.next,
        actorPlayerId: 'p1',
        actorIsHost: true,
        now: baseNow + 9_000,
      });
      assert.equal(resExpired.ok, true);
      if (resExpired.ok) {
        assert.equal(resExpired.restoredPhaseDeadlineAt, baseNow + 9_000);
        assert.equal(resExpired.restoredNightStepDeadlineAt, baseNow + 9_000);
      }
    }

    // 5, 6, 7 & 8. Full GameManager integration: repeated sub-second pause/resume cycles preserve
    // exact remaining ms, paused duration adds zero drift, and 0ms resume transitions cleanly on tick
    const setupA = setupNightRoom([
      'assassin',
      'detective',
      'doctor',
      'crew_member',
      'crew_member',
      'crew_member',
    ]);
    const gm = setupA.gm;
    const room = setupA.room;
    const host = room.players.get(setupA.players[0].id)!;
    const nonHostPauser = room.players.get(setupA.players[1].id)!;
    const bystander = room.players.get(setupA.players[2].id)!;

    const initialDeadline = room.phaseDeadlineAt!;
    // Non-host pauses when 200ms remain; bystander cannot resume (403); host or pauser can
    const p1Now = initialDeadline - 200;
    assert.equal(
      gm.pauseGame(
        { room, player: nonHostPauser, isDisplayMode: false },
        { expectedPauseVersion: room.pause.pauseVersion, now: p1Now }
      ).ok,
      true
    );
    assert.equal(room.pause.pausedRemainingMs, 200);

    // 8. Unauthorized bystander cannot resume (403)
    const unauthResume = gm.resumeGame(
      { room, player: bystander, isDisplayMode: false },
      { expectedPauseVersion: room.pause.pauseVersion, now: p1Now + 10_000 }
    );
    assert.equal(unauthResume.ok, false);
    if (!unauthResume.ok) assert.equal(unauthResume.status, 403);

    // 6. Paused for 120 seconds does not shrink remaining countdown
    const r1Now = p1Now + 120_000;
    assert.equal(
      gm.resumeGame(
        { room, player: host, isDisplayMode: false },
        { expectedPauseVersion: room.pause.pauseVersion, now: r1Now }
      ).ok,
      true
    );
    assert.equal(room.phaseDeadlineAt, r1Now + 200);

    // Advance 150ms -> 50ms remaining; pause & resume again
    const p2Now = r1Now + 150;
    assert.equal(
      gm.pauseGame(
        { room, player: host, isDisplayMode: false },
        { expectedPauseVersion: room.pause.pauseVersion, now: p2Now }
      ).ok,
      true
    );
    assert.equal(room.pause.pausedRemainingMs, 50);

    const r2Now = p2Now + 40_000;
    assert.equal(
      gm.resumeGame(
        { room, player: host, isDisplayMode: false },
        { expectedPauseVersion: room.pause.pauseVersion, now: r2Now }
      ).ok,
      true
    );
    assert.equal(room.phaseDeadlineAt, r2Now + 50);

    // Before exact remaining 50ms expires, NIGHT_ACTIONS stays open
    gm.tick(r2Now + 49);
    assert.equal(room.phase, 'NIGHT_ACTIONS');

    // At exact 50ms mark, NIGHT_ACTIONS resolves cleanly without any 1000ms lag
    gm.tick(r2Now + 50);
    assert.equal(room.phase, 'MORNING_ANNOUNCEMENT');

    // 7b. Verify resuming with 0ms remaining immediately expires on next tick
    const setupZero = setupNightRoom([
      'assassin',
      'detective',
      'doctor',
      'crew_member',
      'crew_member',
      'crew_member',
    ]);
    const zeroRoom = setupZero.room;
    const zeroHost = zeroRoom.players.get(setupZero.players[0].id)!;
    const exactDeadline = zeroRoom.phaseDeadlineAt!;
    assert.equal(
      setupZero.gm.pauseGame(
        { room: zeroRoom, player: zeroHost, isDisplayMode: false },
        { expectedPauseVersion: zeroRoom.pause.pauseVersion, now: exactDeadline }
      ).ok,
      true
    );
    assert.equal(zeroRoom.pause.pausedRemainingMs, 0);

    const zeroResumeNow = exactDeadline + 15_000;
    assert.equal(
      setupZero.gm.resumeGame(
        { room: zeroRoom, player: zeroHost, isDisplayMode: false },
        { expectedPauseVersion: zeroRoom.pause.pauseVersion, now: zeroResumeNow }
      ).ok,
      true
    );
    assert.equal(zeroRoom.phaseDeadlineAt, zeroResumeNow);
    setupZero.gm.tick(zeroResumeNow);
    assert.equal(zeroRoom.phase, 'MORNING_ANNOUNCEMENT');
  });
}
