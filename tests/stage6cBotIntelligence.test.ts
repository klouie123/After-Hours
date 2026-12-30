import assert from 'node:assert/strict';
import fs from 'node:fs';
import { AfterHoursGameManager } from '../server/gameManager.ts';
import { buildBotObservation } from '../server/bots/botObservation.ts';
import { buildBotSocialObservation } from '../server/bots/botSocialObservation.ts';
import {
  PERSONALITY_BEHAVIOR_TABLE,
  decideBotConversation,
  extractLegitimateEvidence,
  type BotSocialMemorySnapshot,
} from '../server/bots/botConversationEngine.ts';
import { decideBotAction } from '../server/bots/botEngine.ts';
import {
  BOT_DIFFICULTIES,
  BOT_PERSONALITIES,
} from '../shared/botConfig.ts';
import type {
  BotLanguage,
  BotPersonality,
  ChatChannel,
  ClientGameState,
} from '../shared/types.ts';

type TestFn = (name: string, fn: () => void | Promise<void>) => void;

function collectAllKeys(obj: unknown, out = new Set<string>()): Set<string> {
  if (!obj || typeof obj !== 'object') return out;
  if (Array.isArray(obj)) {
    for (const item of obj) collectAllKeys(item, out);
    return out;
  }
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    out.add(k);
    collectAllKeys(v, out);
  }
  return out;
}

function emptyMemory(): BotSocialMemorySnapshot {
  return {
    recentOwnBodies: [],
    messagesThisPhase: 0,
    phaseMessagesTotal: 0,
    lastSpokeAt: null,
    lastRepliedMessageId: null,
    botChainLength: 0,
    lastBotSenderId: null,
  };
}

function getPlayersByFaction(gm: AfterHoursGameManager, room: ReturnType<AfterHoursGameManager['createRoom']>['room']) {
  const imposters: string[] = [];
  const crew: string[] = [];
  for (const p of room.players.values()) {
    const rec = room.roles.get(p.id);
    if (!rec) continue;
    if (rec.roleId === 'assassin' || rec.roleId === 'silencer' || rec.roleId === 'manipulator' || rec.roleId === 'accomplice') {
      imposters.push(p.id);
    } else {
      crew.push(p.id);
    }
  }
  void gm;
  return { imposters, crew };
}

export function registerStage6cBotIntelligenceTests(test: TestFn): void {
  // 1. Privacy, strict allowlisting, channel isolation & deep immutability
  test('Stage 6C (1): BotSocialObservation enforces strict privacy, channel filtering, and immutability', async () => {
    const gm = new AfterHoursGameManager();
    const { room, sessionToken } = gm.createRoom({ hostName: 'Host', hostAvatar: 'lantern', preset: 6 });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    const filled = await gm.fillBotsToMin(hostSession, {
      difficulty: 'HARD',
      personality: 'ANALYTICAL',
    });
    assert.ok(filled.ok);
    gm.startMatch(hostSession, 10_000);
    room.phase = 'DISCUSSION';
    room.dayNumber = 1;
    room.phaseDeadlineAt = 90_000;

    let { imposters, crew } = getPlayersByFaction(gm, room);
    if (!imposters.some((id) => room.players.get(id)?.isBot)) {
      const impHumanId = imposters[0];
      const donorBotId = crew.find((id) => room.players.get(id)?.isBot)!;
      const impRec = room.roles.get(impHumanId)!;
      const donorRec = room.roles.get(donorBotId)!;
      room.roles.set(impHumanId, { ...donorRec, playerId: impHumanId });
      room.roles.set(donorBotId, { ...impRec, playerId: donorBotId });
      ({ imposters, crew } = getPlayersByFaction(gm, room));
    }
    const botImp = room.players.get(imposters.find((id) => room.players.get(id)?.isBot)!)!;
    const botCrew = room.players.get(crew.find((id) => room.players.get(id)?.isBot)!)!;
    const otherCrew = room.players.get(crew.find((id) => id !== botCrew.id)!)!;

    // Inject unauthorized private messages into each channel
    room.chat.public.push({
      id: 'm_pub',
      channel: 'public',
      senderId: otherCrew.id,
      senderName: otherCrew.name,
      senderAvatar: otherCrew.avatar,
      body: 'PUBLIC_HELLO',
      timestamp: 10_000,
    });
    room.chat.imposter.push({
      id: 'm_imp',
      channel: 'imposter',
      senderId: botImp.id,
      senderName: botImp.name,
      senderAvatar: botImp.avatar,
      body: 'IMPOSTER_SECRET_PLAN',
      timestamp: 10_100,
    });
    room.chat.ghost.push({
      id: 'm_ghost',
      channel: 'ghost',
      senderId: otherCrew.id,
      senderName: otherCrew.name,
      senderAvatar: otherCrew.avatar,
      body: 'GHOST_WHISPER',
      timestamp: 10_200,
    });

    // Inject a private event on OTHER crew player
    room.privateEvents.set(otherCrew.id, [
      {
        id: 'ev_other',
        type: 'investigation',
        title: 'Other',
        message: 'OTHER_PLAYER_SECRET_CLUE',
        nightNumber: 1,
        timestamp: 10_000,
      },
    ]);

    // Poison crew state with canary fields and hostBotConfig
    const crewBase = gm.buildClientState(room, botCrew, false, 11_000);
    assert.equal('hostBotConfig' in crewBase, false, 'Bots must never receive hostBotConfig in ClientGameState');
    const poisonedCrewState = {
      ...crewBase,
      hostBotConfig: { language: 'FILIPINO', bots: { other: { difficulty: 'HARD' } } },
      secretRoleMap: { hidden: 'assassin' },
      tokenHash: 'SECRET_TOKEN_HASH',
      rawVotes: { a: 'b' },
      players: crewBase.players.map((p) => ({ ...p, secretRole: 'assassin', canaryPlayer: 'NO' })),
    } as unknown as ClientGameState;

    const crewObs = buildBotSocialObservation({
      state: poisonedCrewState,
      allowedWriteChannels: ['public', 'imposter', 'ghost'], // Upstream bug simulation
      botConfig: { difficulty: 'NORMAL', personality: 'ANALYTICAL', language: 'ENGLISH' },
    });
    assert.ok(crewObs);
    assert.equal(Object.isFrozen(crewObs), true);
    assert.equal(Object.isFrozen(crewObs.players), true);
    assert.equal(Object.isFrozen(crewObs.publicMessages), true);
    assert.equal(Object.isFrozen(crewObs.imposterMessages), true);
    assert.equal(Object.isFrozen(crewObs.ghostMessages), true);
    assert.equal(crewObs.privateRole?.fellowImposters, undefined);
    assert.equal(crewObs.imposterMessages.length, 0, 'Non-Imposter must never read imposter chat');
    assert.equal(crewObs.ghostMessages.length, 0, 'Living bot must never read ghost chat');
    assert.equal(crewObs.allowedWriteChannels.includes('imposter'), false);
    assert.equal(crewObs.allowedWriteChannels.includes('ghost'), false);
    assert.equal(
      crewObs.privateEvents.some((e) => e.message.includes('OTHER_PLAYER_SECRET_CLUE')),
      false
    );
    const crewKeys = collectAllKeys(crewObs);
    for (const forbidden of ['hostBotConfig', 'secretRoleMap', 'tokenHash', 'rawVotes', 'secretRole', 'canaryPlayer']) {
      assert.equal(crewKeys.has(forbidden), false, `Forbidden key leaked: ${forbidden}`);
    }

    // Imposter bot sees ONLY authorized fellows & imposter chat, NOT ghost chat
    const impObs = buildBotSocialObservation({
      state: gm.buildClientState(room, botImp, false, 11_000),
      allowedWriteChannels: ['public', 'imposter'],
      botConfig: { difficulty: 'HARD', personality: 'MANIPULATIVE', language: 'ENGLISH' },
    });
    assert.ok(impObs);
    assert.equal(impObs.imposterMessages.length, 1);
    assert.equal(impObs.imposterMessages[0].body, 'IMPOSTER_SECRET_PLAN');
    assert.equal(impObs.ghostMessages.length, 0);
    assert.ok(Array.isArray(impObs.privateRole?.fellowImposters));

    // Eliminated ghost bot reads ghost chat, NOT imposter chat (if crew)
    botCrew.isAlive = false;
    const ghostObs = buildBotSocialObservation({
      state: gm.buildClientState(room, botCrew, false, 11_500),
      allowedWriteChannels: ['ghost', 'public', 'imposter'],
      botConfig: { difficulty: 'NORMAL', personality: 'QUIET', language: 'ENGLISH' },
    });
    assert.ok(ghostObs);
    assert.equal(ghostObs.ghostMessages.length, 1);
    assert.equal(ghostObs.ghostMessages[0].body, 'GHOST_WHISPER');
    assert.equal(ghostObs.imposterMessages.length, 0);
    assert.equal(ghostObs.allowedWriteChannels.includes('imposter'), false);

    // Display Mode must return null
    const displayObs = buildBotSocialObservation({
      state: gm.buildClientState(room, null, true, 11_500),
      allowedWriteChannels: ['public'],
      botConfig: { difficulty: 'NORMAL', personality: 'FRIENDLY', language: 'ENGLISH' },
    });
    assert.equal(displayObs, null);

    // Existing BotObservation still excludes chat
    const baseBotObs = buildBotObservation(gm.buildClientState(room, botImp, false, 11_500));
    assert.ok(baseBotObs);
    assert.equal(collectAllKeys(baseBotObs).has('imposterMessages'), false);
    assert.equal(collectAllKeys(baseBotObs).has('publicMessages'), false);
  });

  // 2. Chat authorization & human sendChatMessage rejection
  test('Stage 6C (2): Internal bot chat obeys phase, pause, role, and ghost permissions; human path rejects bots', async () => {
    const gm = new AfterHoursGameManager();
    const { room, host, sessionToken } = gm.createRoom({ hostName: 'Host', hostAvatar: 'lantern', preset: 6 });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    await gm.fillBotsToMin(hostSession, { difficulty: 'NORMAL', personality: 'TALKATIVE' });

    const anyBot = Array.from(room.players.values()).find((p) => p.isBot)!;

    // Human sendChatMessage MUST still reject bot players
    const rejectedHumanPath = gm.sendChatMessage(
      { room, player: anyBot, isDisplayMode: false },
      { channel: 'lobby', body: 'Trying human path' }
    );
    assert.equal(rejectedHumanPath.ok, false);
    assert.equal(rejectedHumanPath.status, 403);

    // Internal path rejects non-bot human
    const rejectedNonBot = gm.postInternalBotChat(room, host.id, 'lobby', 'Spoofed');
    assert.equal(rejectedNonBot.ok, false);
    assert.equal(rejectedNonBot.status, 403);

    // Bot CAN post to authorized lobby chat
    const lobbyOk = gm.postInternalBotChat(room, anyBot.id, 'lobby', 'Evening everyone!', 5000);
    assert.equal(lobbyOk.ok, true);
    if (lobbyOk.ok) {
      assert.equal(lobbyOk.message.senderId, anyBot.id);
      assert.equal(lobbyOk.message.senderName, anyBot.name);
      assert.equal(lobbyOk.message.senderAvatar, anyBot.avatar);
    }

    // Start match -> ROLE_ASSIGNMENT forbids public & imposter chat
    gm.startMatch(hostSession, 10_000);
    let { imposters, crew } = getPlayersByFaction(gm, room);
    if (!imposters.some((id) => room.players.get(id)?.isBot)) {
      const impHumanId = imposters[0];
      const donorBotId = crew.find((id) => room.players.get(id)?.isBot)!;
      const impRec = room.roles.get(impHumanId)!;
      const donorRec = room.roles.get(donorBotId)!;
      room.roles.set(impHumanId, { ...donorRec, playerId: impHumanId });
      room.roles.set(donorBotId, { ...impRec, playerId: donorBotId });
      ({ imposters, crew } = getPlayersByFaction(gm, room));
    }
    const botImp = room.players.get(imposters.find((id) => room.players.get(id)?.isBot)!)!;
    const botCrew = room.players.get(crew.find((id) => room.players.get(id)?.isBot)!)!;

    assert.equal(gm.postInternalBotChat(room, botImp.id, 'imposter', 'Too early').ok, false);
    assert.equal(gm.postInternalBotChat(room, botCrew.id, 'public', 'Too early').ok, false);

    // Move to DISCUSSION -> public allowed, crew imposter denied, living ghost denied
    room.phase = 'DISCUSSION';
    room.dayNumber = 1;
    room.phaseDeadlineAt = 60_000;
    assert.equal(gm.postInternalBotChat(room, botCrew.id, 'public', 'Let us discuss.').ok, true);
    assert.equal(gm.postInternalBotChat(room, botCrew.id, 'imposter', 'No access').ok, false);
    assert.equal(gm.postInternalBotChat(room, botCrew.id, 'ghost', 'Still alive').ok, false);
    assert.equal(gm.postInternalBotChat(room, botImp.id, 'imposter', 'Keep it subtle.').ok, true);

    // Paused match blocks bot chat
    const pauseRes = gm.pauseGame(hostSession, { now: 12_000 });
    assert.equal(pauseRes.ok, true);
    assert.equal(gm.postInternalBotChat(room, botCrew.id, 'public', 'While paused').ok, false);
    gm.resumeGame(hostSession, { now: 13_000 });

    // Eliminated bot can post to ghost ONLY (not public)
    botCrew.isAlive = false;
    assert.equal(gm.postInternalBotChat(room, botCrew.id, 'ghost', 'Watching from above.').ok, true);
    assert.equal(gm.postInternalBotChat(room, botCrew.id, 'public', 'Dead cannot talk public').ok, false);
  });

  // 3. Personality differentiation, EN/FIL separation & anti-repetition
  test('Stage 6C (3): All 8 personalities differ, Quiet < Talkative frequency, EN and FIL stay strictly separated', async () => {
    const gm = new AfterHoursGameManager();
    const { room, sessionToken } = gm.createRoom({ hostName: 'Host', hostAvatar: 'lantern', preset: 6 });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    await gm.fillBotsToMin(hostSession, { difficulty: 'NORMAL', personality: 'TALKATIVE' });
    gm.startMatch(hostSession, 10_000);
    room.phase = 'DISCUSSION';
    room.dayNumber = 1;
    room.phaseDeadlineAt = 120_000;

    const bot = Array.from(room.players.values()).find((p) => p.isBot)!;
    const baseState = gm.buildClientState(room, bot, false, 15_000);

    // Verify all 8 personalities have distinct parameter tuples
    const paramSignatures = new Set(
      BOT_PERSONALITIES.map((p) => JSON.stringify(PERSONALITY_BEHAVIOR_TABLE[p]))
    );
    assert.equal(paramSignatures.size, 8, 'Each of the 8 personalities must have distinct parameters');

    const countSpeaks = (personality: BotPersonality, language: BotLanguage, runs: number) => {
      const obs = buildBotSocialObservation({
        state: baseState,
        allowedWriteChannels: ['public'],
        botConfig: { difficulty: 'NORMAL', personality, language },
      })!;
      let spoke = 0;
      const bodies: string[] = [];
      let totalLen = 0;
      for (let seed = 1; seed <= runs; seed++) {
        const res = decideBotConversation(obs, emptyMemory(), seed * 7919, 15_000);
        if (res.kind === 'speak') {
          spoke += 1;
          bodies.push(res.body);
          totalLen += res.body.length;
        }
      }
      return { spoke, avgLen: spoke > 0 ? totalLen / spoke : 0, bodies };
    };

    const quietStats = countSpeaks('QUIET', 'ENGLISH', 250);
    const talkStats = countSpeaks('TALKATIVE', 'ENGLISH', 250);
    assert.ok(
      quietStats.spoke < talkStats.spoke,
      `Expected QUIET (${quietStats.spoke}) < TALKATIVE (${talkStats.spoke})`
    );
    assert.ok(
      quietStats.avgLen < talkStats.avgLen,
      `Expected QUIET concise (${quietStats.avgLen.toFixed(1)}) < TALKATIVE (${talkStats.avgLen.toFixed(1)})`
    );

    // Verify FILIPINO stays Filipino and ENGLISH stays English
    const enSample = countSpeaks('TALKATIVE', 'ENGLISH', 60);
    const filSample = countSpeaks('TALKATIVE', 'FILIPINO', 60);
    assert.ok(enSample.bodies.length > 0 && filSample.bodies.length > 0);
    const filMarkers = /\b(ninyo|kagabi|tayo|ngayon|bago|sino|parang|sandali|magandang|hindi|kayo|si|ni)\b/i;
    const enOnlyMarkers = /\b(what stood out|let us compare|anyone notice|something feels off|watching closely)\b/i;
    const filMatched = filSample.bodies.filter((b) => filMarkers.test(b)).length;
    assert.ok(filMatched >= filSample.bodies.length * 0.7, 'Filipino lines must be natural Filipino');
    assert.equal(
      enSample.bodies.some((b) => /\b(ninyo|kagabi|bantayan|magandang gabi)\b/i.test(b)),
      false,
      'English mode must never leak Filipino sentences'
    );
    assert.equal(
      filSample.bodies.some((b) => enOnlyMarkers.test(b)),
      false,
      'Filipino mode must never leak English templates'
    );

    // Anti-repetition: supplying all bodies as recentOwnBodies produces silence
    const obsEn = buildBotSocialObservation({
      state: baseState,
      allowedWriteChannels: ['public'],
      botConfig: { difficulty: 'NORMAL', personality: 'QUIET', language: 'ENGLISH' },
    })!;
    const quietAllBodies = countSpeaks('QUIET', 'ENGLISH', 80).bodies;
    const dedupMem: BotSocialMemorySnapshot = {
      ...emptyMemory(),
      recentOwnBodies: quietAllBodies,
    };
    const repeatCheck = decideBotConversation(obsEn, dedupMem, 42, 15_000);
    if (repeatCheck.kind === 'speak') {
      assert.equal(
        quietAllBodies.map((s) => s.toLowerCase()).includes(repeatCheck.body.toLowerCase()),
        false,
        'Must not repeat recent own message'
      );
    }
  });

  // 4. Natural conversation initiation, replies, staggering, chain cap & cancellation
  test('Stage 6C (4): Scheduler staggers speech, responds to humans, caps chains, and cancels on pause/phase/restart/removal', async () => {
    const gm = new AfterHoursGameManager();
    const { room, sessionToken } = gm.createRoom({ hostName: 'Alex', hostAvatar: 'lantern', preset: 6 });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    await gm.updateBotLanguage(hostSession, 'ENGLISH');
    await gm.addBots(hostSession, {
      count: 5,
      difficulty: 'NORMAL',
      personality: 'TALKATIVE',
      seeds: [101, 102, 103, 104, 105],
    });

    // Advance lobby clock smoothly — bots should stagger greetings (never simultaneous burst)
    let now = 10_000;
    for (let i = 0; i < 40 && room.chat.lobby.length === 0; i++) {
      gm.tick(now);
      now += 600;
    }
    // Tick briefly to confirm a second greeting honors the >= 1800ms gap without exhausting roomCap
    for (let i = 0; i < 6 && room.chat.lobby.length < 2; i++) {
      gm.tick(now);
      now += 600;
    }
    assert.ok(room.chat.lobby.length >= 1, 'Bots should initiate staggered lobby greetings');
    for (let i = 1; i < room.chat.lobby.length; i++) {
      const gap = room.chat.lobby[i].timestamp - room.chat.lobby[i - 1].timestamp;
      assert.ok(gap >= 1_800, `Expected staggered gap >= 1800ms, got ${gap}ms`);
    }

    // Human greets -> bot responds naturally
    const beforeHuman = room.chat.lobby.length;
    gm.sendChatMessage(hostSession, { channel: 'lobby', body: 'Hello everyone! Ready?', now });
    for (let i = 0; i < 30; i++) {
      now += 700;
      gm.tick(now);
    }
    assert.ok(room.chat.lobby.length > beforeHuman + 1, 'Bots should respond to human greeting');

    // Start match -> lobby pending speech cancelled cleanly; move to DISCUSSION
    gm.startMatch(hostSession, now);
    room.phase = 'DISCUSSION';
    room.dayNumber = 1;
    room.phaseDeadlineAt = now + 90_000;
    const discBefore = room.chat.public.length;

    // Pause freezes social scheduler completely
    gm.pauseGame(hostSession, { now });
    for (let i = 0; i < 30; i++) {
      now += 1_000;
      gm.tick(now);
    }
    assert.equal(room.chat.public.length, discBefore, 'Zero bot speech while paused');

    // Resume -> bots talk naturally in DISCUSSION
    gm.resumeGame(hostSession, { now });
    for (let i = 0; i < 45; i++) {
      now += 800;
      gm.tick(now);
    }
    assert.ok(room.chat.public.length > discBefore, 'Bots should converse during DISCUSSION');

    // Chain cap unit check: bot message at chainLength >= 2 must NOT trigger endless bot-to-bot reply
    const anyBot = Array.from(room.players.values()).find((p) => p.isBot)!;
    const otherBot = Array.from(room.players.values()).find((p) => p.isBot && p.id !== anyBot.id)!;
    room.chat.public.push({
      id: 'm_bot_chain',
      channel: 'public',
      senderId: otherBot.id,
      senderName: otherBot.name,
      senderAvatar: otherBot.avatar,
      body: 'What do we think?',
      timestamp: now,
    });
    const chainObs = buildBotSocialObservation({
      state: gm.buildClientState(room, anyBot, false, now + 100),
      allowedWriteChannels: ['public'],
      botConfig: { difficulty: 'NORMAL', personality: 'TALKATIVE', language: 'ENGLISH' },
    })!;
    const capped = decideBotConversation(
      chainObs,
      { ...emptyMemory(), botChainLength: 2 },
      42,
      now + 100,
      2
    );
    assert.notEqual(
      capped.kind === 'speak' ? capped.replyToMessageId : undefined,
      'm_bot_chain',
      'Bot-to-bot chain cap must block infinite bot reply loop'
    );

    // Restart to lobby clears schedules and bot removal cleans bot entry cleanly
    gm.restartToLobby(hostSession, now + 500);
    const remRes = await gm.removeBot(hostSession, otherBot.id);
    assert.equal(remRes.ok, true);
  });

  // 5. Voting & night-action intelligence + difficulty scaling
  test('Stage 6C (5): Difficulty scales evidence usage while obeying all role, self, dead, and pause invariants', async () => {
    const gm = new AfterHoursGameManager();
    const { room, sessionToken } = gm.createRoom({ hostName: 'Host', hostAvatar: 'lantern', preset: 6 });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    await gm.fillBotsToMin(hostSession, { difficulty: 'HARD', personality: 'ANALYTICAL' });
    gm.startMatch(hostSession, 10_000);
    room.phase = 'VOTING';
    room.dayNumber = 2;
    room.phaseDeadlineAt = 90_000;

    const { crew } = getPlayersByFaction(gm, room);
    const voter = room.players.get(crew.find((id) => room.players.get(id)?.isBot)!)!;
    const suspect = room.players.get(crew.find((id) => id !== voter.id)!)!;

    // Inject voter's OWN legitimate Detective report flagging suspect
    room.privateEvents.set(voter.id, [
      {
        id: 'det_ev',
        type: 'investigation',
        title: 'Detective Report',
        message: `Your inquiry indicates ${suspect.name} belongs to the Imposter faction.`,
        nightNumber: 1,
        timestamp: 10_500,
      },
    ]);

    const socialObs = buildBotSocialObservation({
      state: gm.buildClientState(room, voter, false, 12_000),
      allowedWriteChannels: ['public'],
      botConfig: { difficulty: 'HARD', personality: 'ANALYTICAL', language: 'ENGLISH' },
    })!;
    const evidence = extractLegitimateEvidence(socialObs);
    assert.ok(evidence.ownSuspectIds.includes(suspect.id));

    const voteObs = buildBotObservation(gm.buildClientState(room, voter, false, 12_000))!;
    let hardHits = 0;
    let easyHits = 0;
    for (let seed = 1; seed <= 120; seed++) {
      const hardRes = decideBotAction(voteObs, 'random', seed * 1009, 12_000, {
        difficulty: 'HARD',
        personality: 'ANALYTICAL',
        suspicionByPlayerId: evidence.suspicionByPlayerId,
        ownSuspectIds: evidence.ownSuspectIds,
        ownClearedIds: evidence.ownClearedIds,
      });
      const easyRes = decideBotAction(voteObs, 'random', seed * 1009, 12_000, {
        difficulty: 'EASY',
        personality: 'UNPREDICTABLE',
        suspicionByPlayerId: evidence.suspicionByPlayerId,
        ownSuspectIds: evidence.ownSuspectIds,
        ownClearedIds: evidence.ownClearedIds,
      });
      if (hardRes.decision.kind === 'vote') {
        assert.notEqual(hardRes.decision.targetId, voter.id);
        if (hardRes.decision.targetId === suspect.id) hardHits += 1;
      }
      if (easyRes.decision.kind === 'vote') {
        assert.notEqual(easyRes.decision.targetId, voter.id);
        if (easyRes.decision.targetId === suspect.id) easyHits += 1;
      }
    }
    assert.ok(
      hardHits > easyHits + 20,
      `HARD (${hardHits}) must meaningfully outperform EASY (${easyHits}) using legitimate own evidence`
    );

    // Pause blocks voting decision
    gm.pauseGame(hostSession, { now: 12_100 });
    const pausedObs = buildBotObservation(gm.buildClientState(room, voter, false, 12_200))!;
    assert.equal(decideBotAction(pausedObs, 'aggressive', 42, 12_200).decision.kind, 'none');

    // Verify all difficulty enum values exist cleanly
    assert.deepEqual([...BOT_DIFFICULTIES], ['EASY', 'NORMAL', 'HARD']);
  });

  // 6. Architectural purity: zero Three.js, zero external AI APIs, zero new HTTP bot chat endpoint
  test('Stage 6C (6): Bot modules stay free of Three.js, external AI APIs, and public bot chat endpoints', () => {
    const files = [
      'server/bots/botObservation.ts',
      'server/bots/botSocialObservation.ts',
      'server/bots/botEngine.ts',
      'server/bots/botConversationEngine.ts',
    ];
    for (const rel of files) {
      const src = fs.readFileSync(rel, 'utf8');
      assert.equal(/from ['"]three['"]|WebGLRenderer|PerspectiveCamera/.test(src), false, `${rel} must not import Three.js`);
      assert.equal(/openai|anthropic|@google\/genai|fetch\(|https?:\/\//.test(src), false, `${rel} must not call external AI/APIs`);
    }

    const serverSrc = fs.readFileSync('server.ts', 'utf8');
    assert.equal(serverSrc.includes('postInternalBotChat'), false, 'server.ts must NOT expose internal bot chat over HTTP/WS');

    const channels: ChatChannel[] = ['lobby', 'public', 'imposter', 'ghost'];
    assert.equal(channels.length, 4);
  });

  // Helper type for inspecting live ephemeral scheduler state during behavioral tests
  type SchedulerBotEntryView = {
    recentOwnBodies: string[];
    messagesThisPhase: number;
    lastSpokeAt: number | null;
    lastRepliedMessageId: string | null;
    pendingSpeak: { channel: ChatChannel; body: string; sendAt: number; phaseKey: string } | null;
    nextEvalAt: number;
  };
  type SchedulerStateView = {
    phaseKey: string;
    phaseMessagesTotal: number;
    lastBotMessageAt: number;
    botChainLengthByChannel: Record<ChatChannel, number>;
    lastObservedHumanMessageIdByChannel: Record<ChatChannel, string | null>;
    bots: Map<string, SchedulerBotEntryView>;
  };

  function getSocialState(gm: AfterHoursGameManager, roomId: string): SchedulerStateView | undefined {
    return (gm as unknown as { botSocialStates: Map<string, SchedulerStateView> }).botSocialStates.get(roomId);
  }

  function queuePendingSpeech(
    social: SchedulerStateView,
    botId: string,
    channel: ChatChannel,
    body: string,
    sendAt: number,
    phaseKey: string
  ): void {
    const existing = social.bots.get(botId);
    social.bots.set(botId, {
      recentOwnBodies: existing?.recentOwnBodies ?? [],
      messagesThisPhase: existing?.messagesThisPhase ?? 0,
      lastSpokeAt: existing?.lastSpokeAt ?? null,
      lastRepliedMessageId: existing?.lastRepliedMessageId ?? null,
      pendingSpeak: { channel, body, sendAt, phaseKey },
      nextEvalAt: sendAt + 99_000,
    });
  }

  // Stage 6C.1 (1): Public channel chain cap, human reset, bot non-reset & isolation
  test('Stage 6C.1 (1): Public channel tracks chain length independently, resets on human public message, ignores bot messages', async () => {
    const gm = new AfterHoursGameManager();
    const { room, sessionToken } = gm.createRoom({ hostName: 'HumanHost', hostAvatar: 'lantern', preset: 6 });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    await gm.fillBotsToMin(hostSession, { difficulty: 'NORMAL', personality: 'TALKATIVE' });
    gm.startMatch(hostSession, 10_000);
    room.phase = 'DISCUSSION';
    room.dayNumber = 1;
    room.phaseDeadlineAt = 180_000;

    // Seed scheduler with an initial tick
    let now = 11_000;
    gm.processBotSocial(room, now);
    const social = getSocialState(gm, room.id)!;
    assert.ok(social);

    const bots = Array.from(room.players.values()).filter((p) => p.isBot);
    const botA = bots[0];
    const botB = bots[1];

    // Push two scheduled bot messages on public, respecting 1,800ms gap
    queuePendingSpeech(social, botA.id, 'public', 'Bot one speaking.', now, 'DISCUSSION:1');
    gm.processBotSocial(room, now);
    assert.equal(social.botChainLengthByChannel.public, 1);
    assert.equal(social.botChainLengthByChannel.imposter, 0);
    assert.equal(social.botChainLengthByChannel.ghost, 0);
    assert.equal(social.botChainLengthByChannel.lobby, 0);

    // Second bot message reaches chain cap of 2
    now += 2_000;
    queuePendingSpeech(social, botB.id, 'public', 'Bot two replying.', now, 'DISCUSSION:1');
    gm.processBotSocial(room, now);
    assert.equal(social.botChainLengthByChannel.public, 2);

    // A new BOT public message must NOT reset the public chain
    now += 500;
    gm.postInternalBotChat(room, botA.id, 'public', 'Another bot line', now);
    gm.processBotSocial(room, now + 100);
    assert.equal(social.botChainLengthByChannel.public, 2, 'Bot message must never reset chain');

    // A new authorized HUMAN public message resets ONLY the public chain
    social.botChainLengthByChannel.imposter = 2;
    social.botChainLengthByChannel.ghost = 2;
    const humanMsg = gm.sendChatMessage(hostSession, { channel: 'public', body: 'Hold on everyone.', now: now + 200 });
    assert.equal(humanMsg.ok, true);
    gm.processBotSocial(room, now + 300);
    assert.equal(social.botChainLengthByChannel.public, 0, 'Human public message must reset public chain');
    assert.equal(social.botChainLengthByChannel.imposter, 2, 'Public message must not reset imposter chain');
    assert.equal(social.botChainLengthByChannel.ghost, 2, 'Public message must not reset ghost chain');
  });

  // Stage 6C.1 (2): Imposter channel chain cap, authorized reset & cross-channel isolation
  test('Stage 6C.1 (2): Imposter channel resets only on authorized human Imposter message and never resets public', async () => {
    const gm = new AfterHoursGameManager();
    const { room, host, sessionToken } = gm.createRoom({ hostName: 'Host', hostAvatar: 'lantern', preset: 8 });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    const crewJoin = gm.joinRoom({ roomCode: room.code, name: 'CrewGuest', avatar: 'mask' });
    assert.equal(crewJoin.ok, true);
    if (!crewJoin.ok) return;
    const crewSession = gm.authenticateToken(room.code, crewJoin.sessionToken)!;

    await gm.fillBotsToMin(hostSession, { difficulty: 'NORMAL', personality: 'TALKATIVE' });
    gm.startMatch(hostSession, 10_000);

    // Ensure host is an imposter and crewGuest is crew so both human roles exist deterministically
    const { imposters } = getPlayersByFaction(gm, room);
    const impBotIds = imposters.filter((id) => room.players.get(id)?.isBot);
    const humanImpId = imposters.find((id) => !room.players.get(id)?.isBot);
    let impHuman = humanImpId ? room.players.get(humanImpId)! : null;
    if (!impHuman) {
      const hostRec = room.roles.get(host.id)!;
      const swapId = impBotIds[0];
      const swapRec = room.roles.get(swapId)!;
      room.roles.set(host.id, { ...swapRec, playerId: host.id });
      room.roles.set(swapId, { ...hostRec, playerId: swapId });
      impHuman = host;
    }
    const ordinaryHuman = impHuman.id === crewJoin.player.id ? host : crewJoin.player;
    const ordinarySession = ordinaryHuman.id === crewJoin.player.id ? crewSession : hostSession;
    const impHumanSession = impHuman.id === host.id ? hostSession : crewSession;

    // Guarantee we have at least two bot imposters (swap roles with crew bots if needed)
    const botPlayers = Array.from(room.players.values()).filter((p) => p.isBot);
    while (
      Array.from(room.players.values()).filter((p) => {
        if (!p.isBot) return false;
        const r = room.roles.get(p.id);
        return r && (r.roleId === 'assassin' || r.roleId === 'silencer' || r.roleId === 'manipulator' || r.roleId === 'accomplice');
      }).length < 2
    ) {
      const donor = botPlayers.find((p) => {
        const r = room.roles.get(p.id);
        return r && (r.roleId === 'crew_member' || r.roleId === 'doctor' || r.roleId === 'detective');
      })!;
      room.roles.set(donor.id, { playerId: donor.id, roleId: 'accomplice', instinctCardUsed: false });
    }
    const twoImpBots = botPlayers.filter((p) => {
      const r = room.roles.get(p.id);
      return r && (r.roleId === 'assassin' || r.roleId === 'silencer' || r.roleId === 'manipulator' || r.roleId === 'accomplice');
    });
    assert.ok(twoImpBots.length >= 2);
    // Ensure ordinary human is strictly non-imposter
    room.roles.set(ordinaryHuman.id, { playerId: ordinaryHuman.id, roleId: 'crew_member', instinctCardUsed: false });

    room.phase = 'NIGHT_ACTIONS';
    room.dayNumber = 1;
    room.phaseDeadlineAt = 180_000;

    let now = 15_000;
    gm.processBotSocial(room, now);
    const social = getSocialState(gm, room.id)!;

    // Two authorized Imposter bot messages reach chain cap of 2
    queuePendingSpeech(social, twoImpBots[0].id, 'imposter', 'Stay quiet tonight.', now, 'NIGHT_ACTIONS:1');
    gm.processBotSocial(room, now);
    assert.equal(social.botChainLengthByChannel.imposter, 1);

    now += 2_000;
    queuePendingSpeech(social, twoImpBots[1].id, 'imposter', 'Agreed, keep low.', now, 'NIGHT_ACTIONS:1');
    gm.processBotSocial(room, now);
    assert.equal(social.botChainLengthByChannel.imposter, 2);

    // Pre-mark public chain at 2 to prove imposter activity never resets public
    social.botChainLengthByChannel.public = 2;

    // Ordinary player CANNOT send to imposter channel
    const blockedOrd = gm.sendChatMessage(ordinarySession, { channel: 'imposter', body: 'Let me in', now: now + 200 });
    assert.equal(blockedOrd.ok, false);
    assert.equal(blockedOrd.status, 403);

    // Even if an unauthorized ordinary-player message were injected into room.chat.imposter, scheduler ignores it
    room.chat.imposter.push({
      id: 'spoof_imp_ord',
      channel: 'imposter',
      senderId: ordinaryHuman.id,
      senderName: ordinaryHuman.name,
      senderAvatar: ordinaryHuman.avatar,
      body: 'Unauthorized spoof',
      timestamp: now + 250,
    });
    gm.processBotSocial(room, now + 300);
    assert.equal(social.botChainLengthByChannel.imposter, 2, 'Ordinary player message must not reset imposter chain');

    // Bot Imposter message must NOT reset imposter chain
    gm.postInternalBotChat(room, twoImpBots[0].id, 'imposter', 'Still coordinating.', now + 400);
    gm.processBotSocial(room, now + 500);
    assert.equal(social.botChainLengthByChannel.imposter, 2, 'Bot imposter message must not reset imposter chain');

    // Authorized human Imposter message resets ONLY imposter chain, NOT public
    const okImp = gm.sendChatMessage(impHumanSession, { channel: 'imposter', body: 'Copy that, let us split.', now: now + 600 });
    assert.equal(okImp.ok, true);
    gm.processBotSocial(room, now + 700);
    assert.equal(social.botChainLengthByChannel.imposter, 0, 'Authorized human Imposter message must reset imposter chain');
    assert.equal(social.botChainLengthByChannel.public, 2, 'Imposter message must not reset public chain');
  });

  // Stage 6C.1 (3): Ghost channel chain cap, eligible reset & cross-channel isolation
  test('Stage 6C.1 (3): Ghost channel resets only on eligible eliminated human Ghost message and never resets public', async () => {
    const gm = new AfterHoursGameManager();
    const { room, host, sessionToken } = gm.createRoom({ hostName: 'DeadHost', hostAvatar: 'lantern', preset: 6 });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    const livingJoin = gm.joinRoom({ roomCode: room.code, name: 'LivingGuest', avatar: 'mask' });
    assert.equal(livingJoin.ok, true);
    if (!livingJoin.ok) return;
    const livingSession = gm.authenticateToken(room.code, livingJoin.sessionToken)!;

    await gm.fillBotsToMin(hostSession, { difficulty: 'NORMAL', personality: 'TALKATIVE' });
    gm.startMatch(hostSession, 10_000);
    room.phase = 'DISCUSSION';
    room.dayNumber = 2;
    room.phaseDeadlineAt = 180_000;

    // Eliminate host + two bots; keep livingJoin alive
    const bots = Array.from(room.players.values()).filter((p) => p.isBot);
    const ghostBot1 = bots[0];
    const ghostBot2 = bots[1];
    host.isAlive = false;
    ghostBot1.isAlive = false;
    ghostBot2.isAlive = false;
    livingJoin.player.isAlive = true;

    let now = 20_000;
    gm.processBotSocial(room, now);
    const social = getSocialState(gm, room.id)!;

    // Two eligible ghost bot messages reach chain cap of 2
    queuePendingSpeech(social, ghostBot1.id, 'ghost', 'Watching from afar.', now, 'DISCUSSION:2');
    gm.processBotSocial(room, now);
    assert.equal(social.botChainLengthByChannel.ghost, 1);

    now += 2_000;
    queuePendingSpeech(social, ghostBot2.id, 'ghost', 'Quiet up here.', now, 'DISCUSSION:2');
    gm.processBotSocial(room, now);
    assert.equal(social.botChainLengthByChannel.ghost, 2);

    // Pre-mark public chain at 2 to prove ghost messages never reset public
    social.botChainLengthByChannel.public = 2;

    // Living player CANNOT send to ghost channel
    const blockedLiving = gm.sendChatMessage(livingSession, { channel: 'ghost', body: 'Can I read?', now: now + 100 });
    assert.equal(blockedLiving.ok, false);
    assert.equal(blockedLiving.status, 403);

    // Even if a living player's message were injected into room.chat.ghost, scheduler refuses to reset
    room.chat.ghost.push({
      id: 'spoof_ghost_living',
      channel: 'ghost',
      senderId: livingJoin.player.id,
      senderName: livingJoin.player.name,
      senderAvatar: livingJoin.player.avatar,
      body: 'Unauthorized living ghost',
      timestamp: now + 150,
    });
    gm.processBotSocial(room, now + 200);
    assert.equal(social.botChainLengthByChannel.ghost, 2, 'Living player message must not reset ghost chain');

    // Ghost bot message must NOT reset ghost chain
    gm.postInternalBotChat(room, ghostBot1.id, 'ghost', 'Still dead.', now + 300);
    gm.processBotSocial(room, now + 400);
    assert.equal(social.botChainLengthByChannel.ghost, 2, 'Ghost bot message must not reset ghost chain');

    // Eligible eliminated human ghost message resets ONLY ghost chain, NOT public
    const okGhost = gm.sendChatMessage(hostSession, { channel: 'ghost', body: 'Wow what a round.', now: now + 500 });
    assert.equal(okGhost.ok, true);
    gm.processBotSocial(room, now + 600);
    assert.equal(social.botChainLengthByChannel.ghost, 0, 'Eligible human ghost message must reset ghost chain');
    assert.equal(social.botChainLengthByChannel.public, 2, 'Ghost message must not reset public chain');
  });

  // Stage 6C.1 (4): Minimum room-wide gap, pause freeze, phase transition reset & Display Mode isolation
  test('Stage 6C.1 (4): Scheduler enforces 1,800ms gap, cancels on pause/phase transition, and isolates Display Mode', async () => {
    const gm = new AfterHoursGameManager();
    const { room, sessionToken } = gm.createRoom({ hostName: 'Host', hostAvatar: 'lantern', preset: 6 });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    await gm.fillBotsToMin(hostSession, { difficulty: 'NORMAL', personality: 'TALKATIVE' });
    gm.startMatch(hostSession, 10_000);
    room.phase = 'DISCUSSION';
    room.dayNumber = 1;
    room.phaseDeadlineAt = 180_000;

    let now = 30_000;
    gm.processBotSocial(room, now);
    const social = getSocialState(gm, room.id)!;
    const bots = Array.from(room.players.values()).filter((p) => p.isBot);

    queuePendingSpeech(social, bots[0].id, 'public', 'First line.', now, 'DISCUSSION:1');
    queuePendingSpeech(social, bots[1].id, 'public', 'Too-soon line.', now, 'DISCUSSION:1');

    // Only first message posts at `now`; second waits for 1,800ms gap
    gm.processBotSocial(room, now);
    assert.equal(room.chat.public.length, 1);
    gm.processBotSocial(room, now + 1_799);
    assert.equal(room.chat.public.length, 1, '1,800ms room-wide minimum gap must block premature flush');

    // Pause cancels pending speech cleanly
    gm.pauseGame(hostSession, { now: now + 1_800 });
    assert.equal(social.bots.get(bots[1].id)?.pendingSpeak, null, 'Pause must cancel pending bot speech');
    gm.resumeGame(hostSession, { now: now + 2_500 });

    // Phase transition resets all per-channel chain lengths & observed human IDs
    social.botChainLengthByChannel.public = 2;
    social.botChainLengthByChannel.imposter = 2;
    social.botChainLengthByChannel.ghost = 2;
    room.phase = 'VOTING';
    room.dayNumber = 1;
    gm.processBotSocial(room, now + 3_000);
    assert.deepEqual(social.botChainLengthByChannel, { lobby: 0, public: 0, imposter: 0, ghost: 0 });
    assert.deepEqual(social.lastObservedHumanMessageIdByChannel, { lobby: null, public: null, imposter: null, ghost: null });

    // Display Mode cannot post to any private or public channel
    const displayRes = gm.sendChatMessage({ room, player: null, isDisplayMode: true }, { channel: 'imposter', body: 'nope' });
    assert.equal(displayRes.ok, false);
    assert.equal(displayRes.status, 403);
  });

  // Stage 6C.2 (1): Injected Public message from living human during NIGHT_ACTIONS / NIGHT_INTRO cannot reset Public chain
  test('Stage 6C.2 (1): Injected Public message during NIGHT_ACTIONS or NIGHT_INTRO cannot reset Public chain', async () => {
    const gm = new AfterHoursGameManager();
    const { room, host, sessionToken } = gm.createRoom({ hostName: 'NightHost', hostAvatar: 'lantern', preset: 6 });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    await gm.fillBotsToMin(hostSession, { difficulty: 'NORMAL', personality: 'TALKATIVE' });
    gm.startMatch(hostSession, 10_000);

    host.isAlive = true;
    room.phase = 'NIGHT_ACTIONS';
    room.dayNumber = 1;
    room.phaseDeadlineAt = 180_000;

    let now = 20_000;
    gm.processBotSocial(room, now);
    const social = getSocialState(gm, room.id)!;
    social.botChainLengthByChannel.public = 2;
    social.lastObservedHumanMessageIdByChannel.public = 'prev_pub_msg';

    // Public write must also be blocked by authoritative sendChatMessage
    const blockedNightPub = gm.sendChatMessage(hostSession, { channel: 'public', body: 'Whispering at night', now: now + 50 });
    assert.equal(blockedNightPub.ok, false);
    assert.equal(blockedNightPub.status, 403);

    // Even if injected directly into room.chat.public, scheduler refuses to reset public chain
    room.chat.public.push({
      id: 'spoof_pub_night_actions',
      channel: 'public',
      senderId: host.id,
      senderName: host.name,
      senderAvatar: host.avatar,
      body: 'Unauthorized night public',
      timestamp: now + 100,
    });
    gm.processBotSocial(room, now + 200);
    assert.equal(social.botChainLengthByChannel.public, 2, 'NIGHT_ACTIONS injected public message must not reset public chain');
    assert.equal(social.lastObservedHumanMessageIdByChannel.public, 'prev_pub_msg');

    // Same check during NIGHT_INTRO (another phase where processBotSocial runs for imposter/ghost)
    room.phase = 'NIGHT_INTRO';
    room.dayNumber = 1;
    gm.processBotSocial(room, now + 300);
    social.botChainLengthByChannel.public = 2;
    social.lastObservedHumanMessageIdByChannel.public = 'prev_pub_intro';
    room.chat.public.push({
      id: 'spoof_pub_night_intro',
      channel: 'public',
      senderId: host.id,
      senderName: host.name,
      senderAvatar: host.avatar,
      body: 'Unauthorized intro public',
      timestamp: now + 350,
    });
    gm.processBotSocial(room, now + 400);
    assert.equal(social.botChainLengthByChannel.public, 2, 'NIGHT_INTRO injected public message must not reset public chain');
    assert.equal(social.lastObservedHumanMessageIdByChannel.public, 'prev_pub_intro');
  });

  // Stage 6C.2 (2): Injected Public message during ROLE_BRIEFING cannot reset Public chain
  test('Stage 6C.2 (2): Injected Public message during ROLE_BRIEFING cannot reset Public chain', async () => {
    const gm = new AfterHoursGameManager();
    const { room, host, sessionToken } = gm.createRoom({ hostName: 'BriefHost', hostAvatar: 'lantern', preset: 6 });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    await gm.fillBotsToMin(hostSession, { difficulty: 'NORMAL', personality: 'TALKATIVE' });
    gm.startMatch(hostSession, 10_000);

    // Seed social state during DISCUSSION with capped public chain
    host.isAlive = true;
    room.phase = 'DISCUSSION';
    room.dayNumber = 1;
    room.phaseDeadlineAt = 180_000;
    const now = 20_000;
    gm.processBotSocial(room, now);
    const social = getSocialState(gm, room.id)!;
    social.botChainLengthByChannel.public = 2;
    social.lastObservedHumanMessageIdByChannel.public = 'pre_brief_pub';

    // Move to ROLE_BRIEFING and attempt both real send and direct injection
    room.phase = 'ROLE_BRIEFING';
    const blockedBriefPub = gm.sendChatMessage(hostSession, { channel: 'public', body: 'Should fail', now: now + 50 });
    assert.equal(blockedBriefPub.ok, false);
    assert.equal(blockedBriefPub.status, 403);

    room.chat.public.push({
      id: 'spoof_pub_role_briefing',
      channel: 'public',
      senderId: host.id,
      senderName: host.name,
      senderAvatar: host.avatar,
      body: 'Injected during briefing',
      timestamp: now + 100,
    });
    gm.processBotSocial(room, now + 200);
    assert.equal(social.botChainLengthByChannel.public, 2, 'ROLE_BRIEFING injected public message must not reset public chain');
    assert.equal(social.lastObservedHumanMessageIdByChannel.public, 'pre_brief_pub');
  });

  // Stage 6C.2 (3): Injected Ghost message during GAME_OVER cannot reset Ghost chain
  test('Stage 6C.2 (3): Injected Ghost message during GAME_OVER cannot reset Ghost chain', async () => {
    const gm = new AfterHoursGameManager();
    const { room, host, sessionToken } = gm.createRoom({ hostName: 'OverHost', hostAvatar: 'lantern', preset: 6 });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    await gm.fillBotsToMin(hostSession, { difficulty: 'NORMAL', personality: 'TALKATIVE' });
    gm.startMatch(hostSession, 10_000);

    host.isAlive = false;
    room.phase = 'GAME_OVER';
    room.dayNumber = 2;
    room.phaseDeadlineAt = 0;

    const now = 25_000;
    gm.processBotSocial(room, now);
    const social = getSocialState(gm, room.id)!;
    social.botChainLengthByChannel.ghost = 2;
    social.lastObservedHumanMessageIdByChannel.ghost = 'prev_ghost_msg';

    const blockedGhostOver = gm.sendChatMessage(hostSession, { channel: 'ghost', body: 'Late ghost note', now: now + 50 });
    assert.equal(blockedGhostOver.ok, false);
    assert.equal(blockedGhostOver.status, 403);

    room.chat.ghost.push({
      id: 'spoof_ghost_game_over',
      channel: 'ghost',
      senderId: host.id,
      senderName: host.name,
      senderAvatar: host.avatar,
      body: 'Unauthorized game over ghost',
      timestamp: now + 100,
    });
    gm.processBotSocial(room, now + 200);
    assert.equal(social.botChainLengthByChannel.ghost, 2, 'GAME_OVER injected ghost message must not reset ghost chain');
    assert.equal(social.lastObservedHumanMessageIdByChannel.ghost, 'prev_ghost_msg');
  });

  // Stage 6C.2 (4): Legitimate Public, Ghost, Imposter resets remain strictly channel-isolated; bot/system rejected
  test('Stage 6C.2 (4): Legitimate Public/Ghost/Imposter resets stay isolated and bot/system senders are rejected', async () => {
    const gm = new AfterHoursGameManager();
    const { room, host, sessionToken } = gm.createRoom({ hostName: 'HostOne', hostAvatar: 'lantern', preset: 6 });
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    const secondJoin = gm.joinRoom({ roomCode: room.code, name: 'GhostTwo', avatar: 'mask' });
    assert.equal(secondJoin.ok, true);
    if (!secondJoin.ok) return;
    const ghostSession = gm.authenticateToken(room.code, secondJoin.sessionToken)!;

    await gm.fillBotsToMin(hostSession, { difficulty: 'NORMAL', personality: 'TALKATIVE' });
    gm.startMatch(hostSession, 10_000);

    const bots = Array.from(room.players.values()).filter((p) => p.isBot);
    host.isAlive = true;
    secondJoin.player.isAlive = false;
    room.roles.set(host.id, { playerId: host.id, roleId: 'assassin', instinctCardUsed: false });
    room.settings.imposterChatEnabled = true;

    // DISCUSSION: legitimate public message resets ONLY public; system & bot messages reset nothing
    room.phase = 'DISCUSSION';
    room.dayNumber = 1;
    room.phaseDeadlineAt = 180_000;
    let now = 30_000;
    gm.processBotSocial(room, now);
    const social = getSocialState(gm, room.id)!;

    social.botChainLengthByChannel = { lobby: 2, public: 2, imposter: 2, ghost: 2 };
    room.chat.public.push({
      id: 'sys_pub_msg',
      channel: 'public',
      senderId: 'system',
      senderName: 'System',
      senderAvatar: 'lantern',
      body: 'System announcement.',
      timestamp: now + 50,
      isSystem: true,
    });
    gm.postInternalBotChat(room, bots[0].id, 'public', 'Bot line.', now + 60);
    gm.processBotSocial(room, now + 100);
    assert.deepEqual(social.botChainLengthByChannel, { lobby: 2, public: 2, imposter: 2, ghost: 2 }, 'System and bot senders must not reset any chain');

    const okPub = gm.sendChatMessage(hostSession, { channel: 'public', body: 'Let us review the clues.', now: now + 150 });
    assert.equal(okPub.ok, true);
    gm.processBotSocial(room, now + 200);
    assert.deepEqual(social.botChainLengthByChannel, { lobby: 2, public: 0, imposter: 2, ghost: 2 }, 'Legitimate DISCUSSION public message must reset only public');

    // Active game: legitimate ghost message resets ONLY ghost
    social.botChainLengthByChannel = { lobby: 2, public: 2, imposter: 2, ghost: 2 };
    const okGhost = gm.sendChatMessage(ghostSession, { channel: 'ghost', body: 'Watching closely.', now: now + 250 });
    assert.equal(okGhost.ok, true);
    gm.processBotSocial(room, now + 300);
    assert.deepEqual(social.botChainLengthByChannel, { lobby: 2, public: 2, imposter: 2, ghost: 0 }, 'Legitimate active-game ghost message must reset only ghost');

    // NIGHT_ACTIONS: legitimate imposter message resets ONLY imposter; bot/system ghost/imposter messages reset nothing
    room.phase = 'NIGHT_ACTIONS';
    room.dayNumber = 1;
    gm.processBotSocial(room, now + 400);
    social.botChainLengthByChannel = { lobby: 2, public: 2, imposter: 2, ghost: 2 };
    room.chat.imposter.push({
      id: 'sys_imp_msg',
      channel: 'imposter',
      senderId: 'system',
      senderName: 'System',
      senderAvatar: 'lantern',
      body: 'System note.',
      timestamp: now + 420,
      isSystem: true,
    });
    gm.postInternalBotChat(room, bots[0].id, 'imposter', 'Bot whisper.', now + 440);
    gm.processBotSocial(room, now + 460);
    assert.deepEqual(social.botChainLengthByChannel, { lobby: 2, public: 2, imposter: 2, ghost: 2 });

    const okImp = gm.sendChatMessage(hostSession, { channel: 'imposter', body: 'Target confirmed.', now: now + 500 });
    assert.equal(okImp.ok, true);
    gm.processBotSocial(room, now + 550);
    assert.deepEqual(social.botChainLengthByChannel, { lobby: 2, public: 2, imposter: 0, ghost: 2 }, 'Legitimate NIGHT_ACTIONS imposter message must reset only imposter');
  });
}
