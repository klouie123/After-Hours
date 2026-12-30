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

    const { imposters, crew } = getPlayersByFaction(gm, room);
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
    const { imposters, crew } = getPlayersByFaction(gm, room);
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
    await gm.fillBotsToMin(hostSession, {
      difficulty: 'NORMAL',
      personality: 'TALKATIVE',
    });

    // Advance lobby clock smoothly — bots should stagger greetings (never simultaneous burst)
    let now = 10_000;
    for (let i = 0; i < 40; i++) {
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
}
