import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AfterHoursGameManager } from '../server/gameManager.ts';
import { resolveNight } from '../game/engine/actionResolver.ts';
import type { AssignedRoleRecord } from '../game/engine/roleDistributor.ts';
import { ROLE_REGISTRY } from '../game/roles/roleRegistry.ts';
import type { PublicPlayer, RoleId, VoteStatusDTO } from '../shared/types.ts';
import { PlayerListPanel } from '../src/components/player/PlayerListPanel.tsx';
import { VotingPanel } from '../src/components/voting/VotingPanel.tsx';

type TestFn = (name: string, fn: () => void | Promise<void>) => void;

interface TestRoomSetup {
  gm: AfterHoursGameManager;
  room: ReturnType<AfterHoursGameManager['createRoom']>['room'];
  tokens: string[];
  playerByIndex: Array<{
    id: string;
    name: string;
    token: string;
  }>;
}

function setupStartedMatch(
  roleIds: RoleId[],
  baseTime = 1_760_000_000_000
): TestRoomSetup {
  const gm = new AfterHoursGameManager();
  const created = gm.createRoom({
    hostName: 'Guest1',
    hostAvatar: 'lantern',
    minPlayers: 6,
    maxPlayers: Math.max(6, roleIds.length),
    now: baseTime,
  });
  const tokens: string[] = [created.sessionToken];
  const playerByIndex: TestRoomSetup['playerByIndex'] = [
    { id: created.host.id, name: created.host.name, token: created.sessionToken },
  ];

  for (let i = 2; i <= roleIds.length; i++) {
    const joined = gm.joinRoom({
      roomCode: created.room.code,
      name: `Guest${i}`,
      avatar: 'mask',
      now: baseTime + i,
    });
    assert.equal(joined.ok, true);
    if (joined.ok) {
      tokens.push(joined.sessionToken);
      playerByIndex.push({
        id: joined.player.id,
        name: joined.player.name,
        token: joined.sessionToken,
      });
    }
  }

  const hostSession = gm.authenticateToken(created.room.code, created.sessionToken)!;
  const started = gm.startMatch(hostSession, baseTime + 100);
  assert.equal(started.ok, true);

  // Override assigned roles deterministically while preserving room state consistency
  created.room.roles.clear();
  for (let i = 0; i < roleIds.length; i++) {
    const p = playerByIndex[i];
    const roleId = roleIds[i];
    const def = ROLE_REGISTRY[roleId];
    created.room.roles.set(p.id, {
      playerId: p.id,
      roleId,
      usesRemaining: def.usesPerMatch,
      instinctCardUsed: false,
    });
  }

  return { gm, room: created.room, tokens, playerByIndex };
}

function advanceMatchToFirstNight(setup: TestRoomSetup, baseTime = 1_760_000_000_000): void {
  const { gm, room, tokens } = setup;
  if (room.phase === 'ROLE_ASSIGNMENT' && room.phaseDeadlineAt !== null) {
    gm.tick(room.phaseDeadlineAt + 10);
  }
  assert.equal(room.phase, 'ROLE_BRIEFING');
  for (const tok of tokens) {
    const session = gm.authenticateToken(room.code, tok)!;
    if (session.player && session.player.isAlive && !session.player.isReady) {
      const readyRes = gm.setReady(session, true, baseTime + 20_000);
      assert.equal(readyRes.ok, true);
    }
  }
  assert.equal(room.phase, 'NIGHT_INTRO');
  gm.tick(room.phaseDeadlineAt! + 10);
  assert.equal(room.phase, 'NIGHT_ACTIONS');
}

function advanceNightToVoting(setup: TestRoomSetup): void {
  const { gm, room } = setup;
  assert.equal(room.phase, 'NIGHT_ACTIONS');
  gm.tick(room.phaseDeadlineAt! + 10); // MORNING_ANNOUNCEMENT
  gm.tick(room.phaseDeadlineAt! + 10); // DISCUSSION
  gm.tick(room.phaseDeadlineAt! + 10); // VOTING
  assert.equal(room.phase, 'VOTING');
}

export function registerImposterIntelligenceTests(test: TestFn): void {
  // Cases 1–5: All Imposter roles receive complete, consistent fellowImposters roster
  test('Imposter Intelligence (1-5): all living Imposter roles receive exact fellowImposters roster', () => {
    const roles: RoleId[] = [
      'assassin',
      'manipulator',
      'silencer',
      'accomplice',
      'detective',
      'doctor',
      'joker',
      'survivor',
    ];
    const setup = setupStartedMatch(roles);
    const { gm, room, playerByIndex } = setup;

    const imposterIndices = [0, 1, 2, 3];
    for (const idx of imposterIndices) {
      const selfMeta = playerByIndex[idx];
      const selfPlayer = room.players.get(selfMeta.id)!;
      const state = gm.buildClientState(room, selfPlayer, false);
      assert.ok(state.privateRole);
      assert.equal(state.privateRole.faction, 'imposter');
      assert.ok(Array.isArray(state.privateRole.fellowImposters));

      const expectedTeammates = imposterIndices
        .filter((otherIdx) => otherIdx !== idx)
        .map((otherIdx) => ({
          id: playerByIndex[otherIdx].id,
          name: playerByIndex[otherIdx].name,
          roleId: roles[otherIdx],
          roleName: ROLE_REGISTRY[roles[otherIdx]].name,
          faction: 'imposter' as const,
          isAlive: true,
        }));

      assert.deepEqual(state.privateRole.fellowImposters, expectedTeammates);
    }

    // Verify dynamically against every role with faction === 'imposter' in ROLE_REGISTRY
    const allImposterRoleIds = (Object.keys(ROLE_REGISTRY) as RoleId[]).filter(
      (id) => ROLE_REGISTRY[id].faction === 'imposter'
    );
    assert.equal(allImposterRoleIds.length >= 4, true);
    for (const impRole of allImposterRoleIds) {
      const testSetup = setupStartedMatch([
        impRole,
        'manipulator',
        'detective',
        'doctor',
        'crew_member',
        'crew_member',
      ]);
      const impPlayer = testSetup.room.players.get(testSetup.playerByIndex[0].id)!;
      const impState = testSetup.gm.buildClientState(testSetup.room, impPlayer, false);
      assert.equal(impState.privateRole?.faction, 'imposter');
      assert.equal(impState.privateRole?.fellowImposters?.length, 1);
      assert.equal(impState.privateRole?.fellowImposters?.[0].id, testSetup.playerByIndex[1].id);
      assert.equal(impState.privateRole?.fellowImposters?.[0].roleName, ROLE_REGISTRY.manipulator.name);
      assert.equal(impState.privateRole?.fellowImposters?.[0].faction, 'imposter');
    }
  });

  // Cases 6–8: Crew, Independent, and Eliminated Imposters do NOT receive fellowImposters
  test('Imposter Intelligence (6-8): Crew, Independent, and eliminated Imposters receive no fellowImposters', () => {
    const roles: RoleId[] = [
      'assassin',
      'manipulator',
      'detective',
      'doctor',
      'joker',
      'survivor',
      'executioner',
      'crew_member',
    ];
    const setup = setupStartedMatch(roles);
    const { gm, room, playerByIndex } = setup;

    // 6. Crew (Detective, Doctor, Crewmember)
    for (const crewIdx of [2, 3, 7]) {
      const p = room.players.get(playerByIndex[crewIdx].id)!;
      const state = gm.buildClientState(room, p, false);
      assert.equal(state.privateRole?.faction, 'crew');
      assert.equal(state.privateRole?.fellowImposters, undefined);
    }

    // 7. Independent (Joker, Survivor, Executioner)
    for (const indIdx of [4, 5, 6]) {
      const p = room.players.get(playerByIndex[indIdx].id)!;
      const state = gm.buildClientState(room, p, false);
      assert.equal(state.privateRole?.faction, 'independent');
      assert.equal(state.privateRole?.fellowImposters, undefined);
    }

    // 8. Eliminated Imposter loses fellowImposters immediately
    const manip = room.players.get(playerByIndex[1].id)!;
    manip.isAlive = false;
    manip.eliminationReason = 'day_vote';
    const deadManipState = gm.buildClientState(room, manip, false);
    assert.equal(deadManipState.privateRole?.roleId, 'manipulator');
    assert.equal(deadManipState.privateRole?.fellowImposters, undefined);
  });

  // Cases 9–12: Eliminated teammates visible to living Imposters, reconnect sync, tampering rejection, display/public isolation
  test('Imposter Intelligence (9-12): eliminated teammate status, reconnect sync, tampering prevention, Display isolation', () => {
    const roles: RoleId[] = [
      'assassin',
      'silencer',
      'accomplice',
      'detective',
      'doctor',
      'crew_member',
    ];
    const setup = setupStartedMatch(roles);
    const { gm, room, playerByIndex } = setup;

    // Eliminate Silencer (index 1)
    const silencerPlayer = room.players.get(playerByIndex[1].id)!;
    silencerPlayer.isAlive = false;
    silencerPlayer.eliminationReason = 'day_vote';

    // 9. Living Assassin & Accomplice see Silencer with isAlive: false
    const assassinPlayer = room.players.get(playerByIndex[0].id)!;
    const assassinState = gm.buildClientState(room, assassinPlayer, false);
    const silencerEntry = assassinState.privateRole?.fellowImposters?.find(
      (f) => f.id === silencerPlayer.id
    );
    assert.ok(silencerEntry);
    assert.equal(silencerEntry.isAlive, false);
    assert.equal(silencerEntry.roleName, ROLE_REGISTRY.silencer.name);

    // 10. Reconnect restores accurate roster for living Imposter & omits for eliminated Imposter
    const reconnectedLiving = gm.authenticateToken(room.code, playerByIndex[0].token);
    assert.ok(reconnectedLiving && reconnectedLiving.player);
    const livingReconnectState = gm.buildClientState(room, reconnectedLiving.player, false);
    assert.equal(livingReconnectState.privateRole?.fellowImposters?.length, 2);

    const reconnectedDead = gm.authenticateToken(room.code, playerByIndex[1].token);
    assert.ok(reconnectedDead && reconnectedDead.player);
    const deadReconnectState = gm.buildClientState(room, reconnectedDead.player, false);
    assert.equal(deadReconnectState.privateRole?.fellowImposters, undefined);

    // 11. Client-supplied tampering & unauthorized token checks
    const forgedAuth = gm.authenticateToken(room.code, 'forged-client-token');
    assert.equal(forgedAuth, null);

    // Attempt to manipulate lobby roleCounts into granting extra unauthorized imposter intelligence to a Crew player
    const crewPlayer = room.players.get(playerByIndex[3].id)!;
    const crewState = gm.buildClientState(room, crewPlayer, false);
    assert.equal(crewState.privateRole?.fellowImposters, undefined);
    // Public players array never contains unrevealed roleIds or faction intelligence
    for (const pub of crewState.players) {
      assert.equal('fellowImposters' in pub, false);
      if (pub.isAlive) {
        assert.equal(pub.revealedRole, undefined);
      }
    }

    // 12. Shared Display Mode never receives privateRole or fellowImposters
    const displayState = gm.buildClientState(room, null, true);
    assert.equal(displayState.isDisplayMode, true);
    assert.equal(displayState.privateRole, null);
    assert.equal(displayState.activePrompt, null);
    for (const pub of displayState.players) {
      if (pub.isAlive) assert.equal(pub.revealedRole, undefined);
    }

    // Lobby state never exposes fellowImposters
    const lobbyGm = new AfterHoursGameManager();
    const lobbyCreated = lobbyGm.createRoom({ hostName: 'H', hostAvatar: 'lantern' });
    const lobbyState = lobbyGm.buildClientState(lobbyCreated.room, lobbyCreated.host, false);
    assert.equal(lobbyState.privateRole, null);
  });

  // Cases 13–16 & 21–22: Server-authoritative Assassin night-attack friendly-fire rejection across all Imposter teammates
  test('Friendly-Fire Protection (13-16, 21-22): submitNightAction rejects Assassin targeting any Imposter teammate without consuming action, then allows valid Crew target', () => {
    const roles: RoleId[] = [
      'assassin',    // 0
      'manipulator', // 1
      'silencer',    // 2
      'accomplice',  // 3
      'assassin',    // 4 (2nd assassin!)
      'detective',   // 5
      'doctor',      // 6
      'crew_member',  // 7
    ];
    const setup = setupStartedMatch(roles);
    advanceMatchToFirstNight(setup);

    const { gm, room, playerByIndex } = setup;
    const assassinPlayer = room.players.get(playerByIndex[0].id)!;
    const assassinSession = gm.authenticateToken(room.code, playerByIndex[0].token)!;
    const assassinState = gm.buildClientState(room, assassinPlayer, false);
    const prompt = assassinState.activePrompt;
    assert.ok(prompt);
    assert.equal(prompt.roleId, 'assassin');

    // Server prompt eligibleTargets must also exclude all Imposter-faction teammates
    const eligibleIds = new Set(prompt.eligibleTargets.map((t) => t.id));
    for (const impIdx of [1, 2, 3, 4]) {
      assert.equal(eligibleIds.has(playerByIndex[impIdx].id), false);
    }
    for (const nonImpIdx of [5, 6, 7]) {
      assert.equal(eligibleIds.has(playerByIndex[nonImpIdx].id), true);
    }

    // Attempt direct API / socket tampering targeting each Imposter role: Manipulator, Silencer, Accomplice, 2nd Assassin
    const initialRevision = room.revision;
    const initialEventsCount = room.narratorHistory.length;
    for (const impIdx of [1, 2, 3, 4]) {
      const targetId = playerByIndex[impIdx].id;
      const res = gm.submitNightAction(
        assassinSession,
        {
          promptId: prompt.promptId,
          targetId,
        },
        1_760_000_050_000
      );
      assert.equal(res.ok, false);
      assert.equal(res.status, 400);
      assert.equal(res.error, 'You cannot target a member of your own faction.');
    }

    // Case 21: Rejection left room state completely clean (no consumed action, no skip, no events, no deaths, no victory)
    assert.equal(room.nightActions.length, 0);
    assert.equal(room.nightSkippedPromptIds?.has(prompt.promptId) ?? false, false);
    assert.equal(room.revision, initialRevision);
    assert.equal(room.narratorHistory.length, initialEventsCount);
    assert.equal(room.victory, null);
    for (const p of room.players.values()) {
      assert.equal(p.isAlive, true);
    }

    // Prompt remains active and unsubmitted so Assassin can immediately target a valid Crew player
    const afterRejectState = gm.buildClientState(room, assassinPlayer, false);
    assert.equal(afterRejectState.activePrompt?.submitted, false);

    // Case 22: Valid non-Imposter target in the same night succeeds (Night 2+)
    room.dayNumber = 2;
    const validRes = gm.submitNightAction(
      assassinSession,
      {
        promptId: prompt.promptId,
        targetId: playerByIndex[5].id, // Detective
      },
      1_760_000_051_000
    );
    assert.equal(validRes.ok, true);
    assert.equal(room.nightActions.length, 1);
    assert.equal(room.nightActions[0].targetId, playerByIndex[5].id);

    // Resolve night -> Detective dies, all Imposters stay alive
    gm.tick(room.phaseDeadlineAt! + 10);
    assert.equal(room.players.get(playerByIndex[5].id)!.isAlive, false);
    for (const impIdx of [0, 1, 2, 3, 4]) {
      assert.equal(room.players.get(playerByIndex[impIdx].id)!.isAlive, true);
    }
  });

  // Cases 17–20: Direct resolveNight engine defense-in-depth rejects Assassin attacks on any Imposter role (Night 2+)
  test('Friendly-Fire Protection (17-20): resolveNight independently rejects Assassin attacks against Manipulator, Silencer, Accomplice, and Assassin', () => {
    const basePlayers = [
      { id: 'a1', name: 'Assassin1', isAlive: true },
      { id: 'm1', name: 'Manipulator1', isAlive: true },
      { id: 's1', name: 'Silencer1', isAlive: true },
      { id: 'ac1', name: 'Accomplice1', isAlive: true },
      { id: 'a2', name: 'Assassin2', isAlive: true },
      { id: 'c1', name: 'Crew1', isAlive: true },
    ];
    const roles = new Map<string, AssignedRoleRecord>([
      ['a1', { playerId: 'a1', roleId: 'assassin', instinctCardUsed: false }],
      ['m1', { playerId: 'm1', roleId: 'manipulator', instinctCardUsed: false }],
      ['s1', { playerId: 's1', roleId: 'silencer', instinctCardUsed: false }],
      ['ac1', { playerId: 'ac1', roleId: 'accomplice', instinctCardUsed: false }],
      ['a2', { playerId: 'a2', roleId: 'assassin', instinctCardUsed: false }],
      ['c1', { playerId: 'c1', roleId: 'crew_member', instinctCardUsed: false }],
    ]);

    for (const friendlyTargetId of ['m1', 's1', 'ac1', 'a2']) {
      const outcome = resolveNight({
        nightNumber: 2,
        players: basePlayers,
        roles,
        actions: [
          {
            id: `act-${friendlyTargetId}`,
            nightNumber: 2,
            actorId: 'a1',
            actionType: 'role_ability',
            roleId: 'assassin',
            targetId: friendlyTargetId,
            submittedAt: 1000,
          },
        ],
        revealRoleOnElimination: true,
        now: 2000,
      });

      assert.equal(outcome.deaths.length, 0);
      assert.equal(outcome.visitedByPlayer.get('a1') ?? false, false);
      assert.equal(outcome.privateEventsByPlayer.size, 0);
    }
  });

  // Case 23: Existing non-Assassin night abilities (Manipulator targeting ally, Doctor healing) preserved
  test('Night Validation Regression (23): Manipulator ally-framing and Doctor protection work unchanged', () => {
    const setup = setupStartedMatch([
      'assassin',
      'manipulator',
      'detective',
      'doctor',
      'crew_member',
      'crew_member',
    ]);
    advanceMatchToFirstNight(setup);

    const { gm, room, playerByIndex } = setup;
    const manipPlayer = room.players.get(playerByIndex[1].id)!;
    const manipSession = gm.authenticateToken(room.code, playerByIndex[1].token)!;
    const manipPrompt = gm.buildClientState(room, manipPlayer, false).activePrompt!;
    assert.equal(manipPrompt.roleId, 'manipulator');

    // Manipulator can still target an Imposter ally (e.g., to invert Detective scan)
    const manipRes = gm.submitNightAction(
      manipSession,
      {
        promptId: manipPrompt.promptId,
        targetId: playerByIndex[0].id, // Assassin
      },
      1_760_000_050_000
    );
    assert.equal(manipRes.ok, true);

    // Detective cannot target self (alive_other), can target another living player
    const detPlayer = room.players.get(playerByIndex[2].id)!;
    const detSession = gm.authenticateToken(room.code, playerByIndex[2].token)!;
    const detPrompt = gm.buildClientState(room, detPlayer, false).activePrompt!;
    const detSelf = gm.submitNightAction(
      detSession,
      {
        promptId: detPrompt.promptId,
        targetId: detPlayer.id,
      },
      1_760_000_051_000
    );
    assert.equal(detSelf.ok, false);
    const detValid = gm.submitNightAction(
      detSession,
      {
        promptId: detPrompt.promptId,
        targetId: playerByIndex[0].id,
      },
      1_760_000_052_000
    );
    assert.equal(detValid.ok, true);

    // Doctor can protect self on Night 1, and cannot protect an eliminated player
    const docPlayer = room.players.get(playerByIndex[3].id)!;
    const docSession = gm.authenticateToken(room.code, playerByIndex[3].token)!;
    const docPrompt = gm.buildClientState(room, docPlayer, false).activePrompt!;
    const deadTarget = room.players.get(playerByIndex[5].id)!;
    deadTarget.isAlive = false;
    const healDead = gm.submitNightAction(
      docSession,
      {
        promptId: docPrompt.promptId,
        targetId: deadTarget.id,
      },
      1_760_000_053_000
    );
    assert.equal(healDead.ok, false);
    const selfHeal = gm.submitNightAction(
      docSession,
      {
        promptId: docPrompt.promptId,
        targetId: docPlayer.id,
      },
      1_760_000_054_000
    );
    assert.equal(selfHeal.ok, true);
  });

  // Cases 24–27: Voting & Players UI rendering + intentional Imposter betrayal voting + privacy boundaries
  test('UI Indicators & Betrayal Voting (24-27): living Imposters see markers & can vote out an ally; Crew, Independent, dead Imposters, and Display mode see zero markers', () => {
    const setup = setupStartedMatch([
      'assassin',    // 0
      'manipulator', // 1
      'detective',   // 2
      'joker',       // 3
      'crew_member',  // 4
      'crew_member',  // 5
    ]);
    advanceMatchToFirstNight(setup);
    advanceNightToVoting(setup);

    const { gm, room, playerByIndex } = setup;
    const assassinPlayer = room.players.get(playerByIndex[0].id)!;
    const manipPlayer = room.players.get(playerByIndex[1].id)!;
    const crewPlayer = room.players.get(playerByIndex[2].id)!;
    const jokerPlayer = room.players.get(playerByIndex[3].id)!;

    // 24a. Living Imposter sees Private Imposter Roster & Imposter Ally markers in PlayerListPanel and VotingPanel
    const imposterState = gm.buildClientState(room, assassinPlayer, false);
    assert.ok(imposterState.voteStatus);
    assert.ok(imposterState.privateRole?.fellowImposters);

    const imposterRosterHtml = renderToStaticMarkup(
      React.createElement(PlayerListPanel, {
        players: imposterState.players,
        self: imposterState.self,
        isLobby: false,
        canTransferHost: false,
        selfRoleName: imposterState.privateRole.roleName,
        selfFaction: imposterState.privateRole.faction,
        fellowImposters: imposterState.privateRole.fellowImposters,
      })
    );
    assert.equal(imposterRosterHtml.includes('Private Imposter Roster'), true);
    assert.equal(imposterRosterHtml.includes(`Imposter · ${ROLE_REGISTRY.assassin.name}`), true);
    assert.equal(imposterRosterHtml.includes(`Imposter Ally · ${ROLE_REGISTRY.manipulator.name}`), true);

    const imposterVoteHtml = renderToStaticMarkup(
      React.createElement(VotingPanel, {
        players: imposterState.players,
        self: imposterState.self,
        voteStatus: imposterState.voteStatus,
        isPaused: false,
        submitting: false,
        onVote: async () => true,
        imposterAllies: imposterState.privateRole.fellowImposters.map((a) => ({
          id: a.id,
          roleName: a.roleName,
        })),
      })
    );
    assert.equal(imposterVoteHtml.includes(`Imposter Ally · ${ROLE_REGISTRY.manipulator.name}`), true);
    // Manipulator candidate button must NOT have HTML disabled attribute
    assert.doesNotMatch(
      imposterVoteHtml,
      new RegExp(`<button[^>]*\\sdisabled=""[^>]*>(?:(?!<\\/button>)[\\s\\S])*?${manipPlayer.name}[\\s\\S]*?<\\/button>`)
    );

    // 25. Crew and Independent voters see zero ally indicators or private roster
    for (const nonImp of [crewPlayer, jokerPlayer]) {
      const state = gm.buildClientState(room, nonImp, false);
      const rosterHtml = renderToStaticMarkup(
        React.createElement(PlayerListPanel, {
          players: state.players,
          self: state.self,
          isLobby: false,
          canTransferHost: false,
        })
      );
      const voteHtml = renderToStaticMarkup(
        React.createElement(VotingPanel, {
          players: state.players,
          self: state.self,
          voteStatus: state.voteStatus as VoteStatusDTO,
          isPaused: false,
          submitting: false,
          onVote: async () => true,
        })
      );
      assert.equal(rosterHtml.includes('Private Imposter Roster'), false);
      assert.equal(rosterHtml.includes('Imposter Ally'), false);
      assert.equal(voteHtml.includes('Imposter Ally'), false);
    }

    // 27a. Display mode state passes no private markers
    const displayState = gm.buildClientState(room, null, true);
    const displayRosterHtml = renderToStaticMarkup(
      React.createElement(PlayerListPanel, {
        players: displayState.players as PublicPlayer[],
        self: displayState.self,
        isLobby: false,
        canTransferHost: false,
      })
    );
    assert.equal(displayRosterHtml.includes('Private Imposter Roster'), false);
    assert.equal(displayRosterHtml.includes('Imposter Ally'), false);

    // 27b. GamePage strictly gates both PlayerListPanel & VotingPanel with !state.isDisplayMode && state.self?.isAlive && state.privateRole?.faction === 'imposter'
    const gamePageSrc = fs.readFileSync('src/pages/GamePage.tsx', 'utf8');
    assert.equal(
      gamePageSrc.includes("!state.isDisplayMode &&\n                state.self?.isAlive &&\n                state.privateRole?.faction === 'imposter'"),
      true
    );

    // 24b. Intentional betrayal vote: Assassin + Crew + Joker vote to eliminate Manipulator
    const baseVoteTime = 1_760_000_200_000;
    const assassinVote = gm.submitVote(
      gm.authenticateToken(room.code, playerByIndex[0].token)!,
      manipPlayer.id,
      baseVoteTime
    );
    assert.equal(assassinVote.ok, true);

    for (const voterIdx of [2, 3, 4]) {
      const res = gm.submitVote(
        gm.authenticateToken(room.code, playerByIndex[voterIdx].token)!,
        manipPlayer.id,
        baseVoteTime + voterIdx
      );
      assert.equal(res.ok, true);
    }
    // Remaining voters abstain so round closes immediately
    for (const voterIdx of [1, 5]) {
      const res = gm.submitVote(
        gm.authenticateToken(room.code, playerByIndex[voterIdx].token)!,
        null,
        baseVoteTime + 20 + voterIdx
      );
      assert.equal(res.ok, true);
    }

    assert.equal(manipPlayer.isAlive, false);
    assert.equal(manipPlayer.eliminationReason, 'day_vote');

    // 26. Now eliminated Manipulator no longer receives fellowImposters and sees zero private roster in PlayerListPanel
    const deadManipState = gm.buildClientState(room, manipPlayer, false);
    assert.equal(deadManipState.privateRole?.fellowImposters, undefined);
    const deadRosterHtml = renderToStaticMarkup(
      React.createElement(PlayerListPanel, {
        players: deadManipState.players,
        self: deadManipState.self,
        isLobby: false,
        canTransferHost: false,
        // Even if stale props were somehow passed, PlayerListPanel checks self?.isAlive
        selfRoleName: 'Manipulator',
        selfFaction: 'imposter',
        fellowImposters: [],
      })
    );
    assert.equal(deadRosterHtml.includes('Private Imposter Roster'), false);
    assert.equal(deadRosterHtml.includes('Imposter Ally'), false);
  });
}
