import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { AvatarId, ClientGameState, GamePhase, PublicPlayer } from '../shared/types.ts';
import { createDefaultSettings, ROLE_REGISTRY } from '../game/roles/roleRegistry.ts';
import { AfterHoursGameManager } from '../server/gameManager.ts';
import { buildPublicManorSceneInput } from '../src/3d/sceneInput.ts';
import { Lobby3DPage } from '../src/pages/Lobby3DPage.tsx';
import { Game3DPage } from '../src/pages/Game3DPage.tsx';

type TestFn = (name: string, fn: () => void | Promise<void>) => void;

const AVATARS: AvatarId[] = [
  'lantern',
  'mask',
  'raven',
  'hourglass',
  'key',
  'quill',
  'mirror',
  'crown',
  'rose',
  'compass',
  'chalice',
  'candle',
  'moth',
  'dagger',
  'moon',
  'chess',
  'owl',
  'pocketwatch',
  'spectacles',
  'seal',
];

function makePlayers(count: number): PublicPlayer[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `p-${idx + 1}`,
    name: `Guest ${idx + 1}`,
    avatar: AVATARS[idx % AVATARS.length],
    isHost: idx === 0,
    isReady: idx % 2 === 0,
    isAlive: true,
    isConnected: true,
    seatIndex: idx,
    joinedAt: 1_000 + idx,
  }));
}

function make3DState(overrides: Partial<ClientGameState> = {}): ClientGameState {
  const players = overrides.players ?? makePlayers(8);
  return {
    roomCode: 'M3D400',
    roomId: 'room-stage4-1',
    phase: 'LOBBY',
    dayNumber: 0,
    revision: 1,
    serverTime: 100_000,
    phaseStartedAt: 95_000,
    phaseDeadlineAt: null,
    isDisplayMode: false,
    settings: createDefaultSettings(8, { gameMode: '3d' }),
    players,
    self: players[0],
    pause: {
      isPaused: false,
      pausedAt: null,
      pausedByPlayerId: null,
      pausedByName: null,
      pausedFromPhase: null,
      pausedRemainingMs: null,
      pauseVersion: 0,
      canResume: false,
      initiatorConnected: false,
    },
    narrator: {
      id: 'nar-s4',
      type: 'system',
      dayNumber: 0,
      phase: 'LOBBY',
      title: 'Council Hall Lit',
      lines: ['Guests gather beneath vaulted oak arches.'],
      scene: 'manor_night',
      timestamp: 99_000,
    },
    narratorHistory: [],
    privateRole: null,
    activePrompt: null,
    privateEvents: [],
    voteStatus: null,
    allowedChatChannels: ['lobby'],
    chat: {
      lobby: [],
      public: [],
      imposter: [],
      ghost: [],
    },
    victory: null,
    isQaBotMatch: false,
    hasNightActionPending: false,
    ...overrides,
  };
}

function makeGameProps(state: ClientGameState, extra: Partial<React.ComponentProps<typeof Game3DPage>> = {}) {
  return {
    state,
    connectionStatus: 'connected' as const,
    onPause: async () => {},
    onResume: async () => {},
    onSubmitAction: async () => {},
    onVote: async () => {},
    onBriefingReady: async () => {},
    onSendChat: async () => {},
    onAdvance: async () => {},
    onRestart: async () => {},
    onEndMatch: async () => {},
    onTransferHost: async () => {},
    onLeave: async () => {},
    onSaveArchive: async () => true,
    isSignedIn: false,
    ...extra,
  };
}

function makeLobbyProps(state: ClientGameState, extra: Partial<React.ComponentProps<typeof Lobby3DPage>> = {}) {
  return {
    state,
    connectionStatus: 'connected' as const,
    onToggleReady: async () => {},
    onUpdateSettings: async () => {},
    onTransferHost: async () => {},
    onStartGame: async () => {},
    onSendChat: async () => {},
    onLeave: async () => {},
    onAddBot: async () => {},
    onFillBotsToMin: async () => {},
    onUpdateBotProfile: async () => {},
    onRemoveBot: async () => {},
    ...extra,
  };
}

export function registerStage4ThreeGameplayHudTests(test: TestFn): void {
  test('Stage 4 (1): Lobby3DPage renders full 2D host/guest/bot/chat parity over GothicManorCanvas without backdrop-blur', () => {
    const hostLobbyState = make3DState({
      isQaBotMatch: true,
      players: [
        ...makePlayers(3),
        {
          id: 'bot-1',
          name: 'Victor',
          avatar: 'owl',
          isHost: false,
          isReady: true,
          isAlive: true,
          isConnected: true,
          isBot: true,
          seatIndex: 3,
          joinedAt: 2_000,
        },
      ],
      hostBotConfig: {
        language: 'ENGLISH',
        bots: {
          'bot-1': {
            playerId: 'bot-1',
            difficulty: 'NORMAL',
            personality: 'DEFENSIVE',
            profile: 'defensive',
          },
        },
      },
      chat: {
        lobby: [
          {
            id: 'c1',
            channel: 'lobby',
            senderId: 'p-1',
            senderName: 'Guest 1',
            senderAvatar: 'lantern',
            body: 'Ready in 3D manor',
            timestamp: 99_500,
            isSystem: false,
          },
        ],
        public: [],
        imposter: [],
        ghost: [],
      },
    });

    const hostHtml = renderToStaticMarkup(React.createElement(Lobby3DPage, makeLobbyProps(hostLobbyState)));
    assert.equal(hostHtml.includes('data-game-mode="3d"'), true);
    assert.equal(hostHtml.includes('data-3d-stage="4"'), true);
    assert.equal(hostHtml.includes('data-3d-canvas-host="true"'), true);
    assert.equal(hostHtml.includes('backdrop-blur'), false);
    assert.equal(hostHtml.includes('Host Lobby · 3D Chamber'), true);
    assert.equal(hostHtml.includes('Match Configuration'), true);
    assert.equal(hostHtml.includes('Bot Guests'), true);
    assert.equal(hostHtml.includes('Add Bot Guest'), true);
    assert.equal(hostHtml.includes('QA Bot Players'), false);
    assert.equal(hostHtml.includes('Fill to'), true);
    assert.equal(hostHtml.includes('Make Host'), true);
    assert.equal(hostHtml.includes('Start Match'), true);
    assert.equal(hostHtml.includes('Ready in 3D manor'), true);

    // Non-host guest sees read-only Room Information instead of HostSettingsPanel or Start Match
    const guestPlayers = makePlayers(6);
    const guestLobbyState = make3DState({
      players: guestPlayers,
      self: guestPlayers[1],
    });
    const guestHtml = renderToStaticMarkup(React.createElement(Lobby3DPage, makeLobbyProps(guestLobbyState)));
    assert.equal(guestHtml.includes('Waiting Lobby · 3D Chamber'), true);
    assert.equal(guestHtml.includes('Match Overview'), true);
    assert.equal(guestHtml.includes('Mark Ready'), true);
    assert.equal(guestHtml.includes('Match Configuration'), false);
    assert.equal(guestHtml.includes('Bot Guests'), false);
    assert.equal(guestHtml.includes('QA Bot Players'), false);
    assert.equal(guestHtml.includes('Start Match'), false);
    assert.equal(guestHtml.includes('Make Host'), false);
  });

  test('Stage 4 (2): ROLE_ASSIGNMENT and ROLE_BRIEFING show readiness controls, sealed role card privacy, and briefing count', () => {
    const assignmentHtml = renderToStaticMarkup(
      React.createElement(
        Game3DPage,
        makeGameProps(make3DState({ phase: 'ROLE_ASSIGNMENT', dayNumber: 0 }))
      )
    );
    assert.equal(assignmentHtml.includes('Your identity has been sealed'), true);

    const players = makePlayers(6).map((p, idx) => ({
      ...p,
      isReady: idx === 0,
      briefingReady: idx === 0,
    }));
    const briefingState = make3DState({
      phase: 'ROLE_BRIEFING',
      dayNumber: 0,
      players,
      self: players[0],
      privateRole: {
        roleId: 'detective',
        roleName: 'Detective',
        faction: 'crew',
        description: 'Inspect guests at midnight.',
        abilityName: 'Investigate',
        abilityDescription: 'Reveal whether a guest belongs to the Imposter faction.',
        winCondition: 'Eliminate all Imposters.',
        specialInstructions: 'Inspect one guest during Night Actions.',
      },
    });
    const briefingHtml = renderToStaticMarkup(
      React.createElement(Game3DPage, makeGameProps(briefingState))
    );
    assert.equal(briefingHtml.includes('Private Role Briefing · 1 of 6 ready'), true);
    assert.equal(briefingHtml.includes('Ready — Waiting for Others'), true);
    // Desktop inlineMode in ROLE_BRIEFING renders role info for the owning player only
    assert.equal(briefingHtml.includes('Detective'), true);

    // In NIGHT_ACTIONS, role card starts concealed in My Role / mobile card (never leaks secret role in DOM)
    const nightConcealedState = make3DState({
      phase: 'NIGHT_ACTIONS',
      dayNumber: 1,
      privateRole: {
        roleId: 'assassin',
        roleName: 'SECRET_CONCEALED_ASSASSIN',
        faction: 'imposter',
        description: 'SECRET_DESC',
        abilityName: 'Eliminate',
        abilityDescription: 'Eliminate one guest.',
        winCondition: 'Reach parity.',
        specialInstructions: 'Night 1 truce applies.',
      },
    });
    const nightConcealedHtml = renderToStaticMarkup(
      React.createElement(Game3DPage, makeGameProps(nightConcealedState))
    );
    assert.equal(nightConcealedHtml.includes('SECRET_CONCEALED_ASSASSIN'), false);
    assert.equal(nightConcealedHtml.includes('SECRET_DESC'), false);
  });

  test('Stage 4 (3): NIGHT_ACTIONS renders desktop NightActionPanel, mobile SkillDeck, Imposter allies, and private events securely', () => {
    const players = makePlayers(6);
    const state = make3DState({
      phase: 'NIGHT_ACTIONS',
      dayNumber: 2,
      phaseDeadlineAt: 130_000,
      players,
      self: players[0],
      allowedChatChannels: ['public', 'imposter'],
      privateRole: {
        roleId: 'assassin',
        roleName: 'Assassin',
        faction: 'imposter',
        description: 'Lead the Imposter faction.',
        abilityName: 'Eliminate',
        abilityDescription: 'Choose one guest to strike.',
        winCondition: 'Outnumber the Crew.',
        specialInstructions: 'Eliminate key crew guests.',
        fellowImposters: [
          {
            id: 'p-2',
            name: 'Guest 2',
            roleId: 'silencer',
            roleName: 'Silencer',
            faction: 'imposter',
            isAlive: true,
          },
        ],
      },
      activePrompt: {
        promptId: 'prompt-n2',
        nightNumber: 2,
        actionType: 'role_ability',
        roleId: 'assassin',
        title: 'Choose Midnight Strike',
        instruction: 'Select a living target to eliminate tonight.',
        deadlineAt: 130_000,
        eligibleTargets: [players[2], players[3], players[4]].map((p) => ({
          id: p.id,
          name: p.name,
          avatar: p.avatar,
          seatIndex: p.seatIndex,
        })),
        requiresTarget: true,
        allowsSkip: true,
        submittedTargetId: null,
        submitted: false,
      },
      privateEvents: [
        {
          id: 'pe-dawn',
          type: 'info',
          title: 'Clue Recorded',
          message: 'Private dawn observation text.',
          nightNumber: 1,
          timestamp: 99_500,
        },
      ],
      chat: {
        lobby: [],
        public: [],
        imposter: [
          {
            id: 'imp-msg-1',
            channel: 'imposter',
            senderId: 'p-2',
            senderName: 'Guest 2',
            senderAvatar: 'mask',
            body: 'IMPOSTER_WHISPER_OK',
            timestamp: 99_600,
            isSystem: false,
          },
        ],
        ghost: [
          {
            id: 'ghost-msg-1',
            channel: 'ghost',
            senderId: 'p-6',
            senderName: 'Guest 6',
            senderAvatar: 'owl',
            body: 'UNAUTHORIZED_GHOST_MUST_STAY_HIDDEN',
            timestamp: 99_700,
            isSystem: false,
          },
        ],
      },
    });

    const html = renderToStaticMarkup(React.createElement(Game3DPage, makeGameProps(state)));
    assert.equal(html.includes('Choose Midnight Strike'), true);
    assert.equal(html.includes('Skip Tonight'), true);
    assert.equal(html.includes('Confirm Action'), true);
    assert.equal(html.includes('Clue Recorded'), true);
    assert.equal(html.includes('Private dawn observation text.'), true);
    assert.equal(html.includes('data-skill-deck="true"'), true);
    assert.equal(html.includes('data-confirm-dock="night-action"'), true);
    assert.equal(html.includes('UNAUTHORIZED_GHOST_MUST_STAY_HIDDEN'), false);
    assert.equal(html.includes('backdrop-blur'), false);
  });

  test('Stage 4 (4): VOTING and EXECUTION render secret voting, anonymous tallies without backdrop-blur, and VOTED OUT/KILLED status', () => {
    const players = makePlayers(6);
    players[4].isAlive = false;
    players[4].eliminationReason = 'night_attack';
    players[4].eliminatedDay = 1;
    players[5].isAlive = false;
    players[5].eliminationReason = 'day_vote';
    players[5].eliminatedDay = 1;
    players[5].revealedRole = 'bodyguard';

    const votingHtml = renderToStaticMarkup(
      React.createElement(
        Game3DPage,
        makeGameProps(
          make3DState({
            phase: 'VOTING',
            dayNumber: 1,
            players,
            self: players[0],
            allowedChatChannels: ['public'],
            voteStatus: {
              votingOpen: true,
              myVoteTargetId: null,
              hasVoted: false,
              votesCastCount: 2,
              eligibleVotersCount: 4,
              voteWeight: 2,
            },
          })
        )
      )
    );
    assert.equal(votingHtml.includes('Cast Your Vote'), true);
    assert.equal(votingHtml.includes('Seal Final Vote'), true);
    assert.equal(votingHtml.includes('Abstain'), true);
    assert.equal(votingHtml.includes('Mayor'), true);
    assert.equal(votingHtml.includes('2x Vote'), true);

    const execHtml = renderToStaticMarkup(
      React.createElement(
        Game3DPage,
        makeGameProps(
          make3DState({
            phase: 'EXECUTION',
            dayNumber: 1,
            players,
            self: players[4], // Dead player observing Ghost chat
            allowedChatChannels: ['public', 'ghost'],
            voteStatus: {
              votingOpen: false,
              myVoteTargetId: 'p-6',
              hasVoted: true,
              votesCastCount: 4,
              eligibleVotersCount: 4,
              voteWeight: 1,
              tallySummary: {
                dayNumber: 1,
                totalVotes: 4,
                abstainCount: 1,
                eliminatedPlayerId: 'p-6',
                eliminatedPlayerName: 'Guest 6',
                revealedRoleName: 'Bodyguard',
                wasTie: false,
                candidateResults: [
                  {
                    playerId: 'p-6',
                    playerName: 'Guest 6',
                    avatar: 'quill',
                    seatIndex: 5,
                    votes: 3,
                    isEliminated: true,
                  },
                ],
              },
            },
            chat: {
              lobby: [],
              public: [],
              imposter: [],
              ghost: [
                {
                  id: 'gh-ok',
                  channel: 'ghost',
                  senderId: 'p-5',
                  senderName: 'Guest 5',
                  senderAvatar: 'key',
                  body: 'ELIMINATED_GHOST_CHAT_VISIBLE',
                  timestamp: 99_900,
                  isSystem: false,
                },
              ],
            },
          })
        )
      )
    );
    assert.equal(execHtml.includes('Voting Results Verdict'), true);
    assert.equal(execHtml.includes('Guest 6 Voted Out'), true);
    assert.equal(execHtml.includes('Anonymous Ballot Tallies (Voter Identities Hidden)'), true);
    assert.equal(execHtml.includes('Revealed identity: Bodyguard'), true);
    // Stage 7E-1: already-eliminated 3D participants reside in the Ghost Realm rather than observing living zones
    assert.equal(execHtml.includes('Inside the Ghost Realm sanctuary — roam freely and speak in Ghost chat.'), true);
    assert.equal(execHtml.includes('backdrop-blur'), false);
  });

  test('Stage 4 (5): PauseOverlay enforces canResume permission, GAME_OVER renders archive/restart controls, and Display Mode isolates all secrets', () => {
    const pausedNoPermHtml = renderToStaticMarkup(
      React.createElement(
        Game3DPage,
        makeGameProps(
          make3DState({
            phase: 'DISCUSSION',
            dayNumber: 1,
            allowedChatChannels: ['public'],
            pause: {
              isPaused: true,
              pausedAt: 100_000,
              pausedByPlayerId: 'p-2',
              pausedByName: 'Guest 2',
              pausedFromPhase: 'DISCUSSION',
              pausedRemainingMs: 42_000,
              pauseVersion: 1,
              canResume: false,
              initiatorConnected: true,
            },
          })
        )
      )
    );
    assert.equal(pausedNoPermHtml.includes('The Story Can Wait.'), true);
    assert.equal(pausedNoPermHtml.includes('Paused by Guest 2'), true);
    assert.equal(pausedNoPermHtml.includes('Resume Match'), false);

    const pausedCanResumeHtml = renderToStaticMarkup(
      React.createElement(
        Game3DPage,
        makeGameProps(
          make3DState({
            phase: 'DISCUSSION',
            dayNumber: 1,
            allowedChatChannels: ['public'],
            pause: {
              isPaused: true,
              pausedAt: 100_000,
              pausedByPlayerId: 'p-1',
              pausedByName: 'Guest 1',
              pausedFromPhase: 'DISCUSSION',
              pausedRemainingMs: 42_000,
              pauseVersion: 1,
              canResume: true,
              initiatorConnected: true,
            },
          })
        )
      )
    );
    assert.equal(pausedCanResumeHtml.includes('Resume Match'), true);

    const players = makePlayers(6);
    const victoryHtml = renderToStaticMarkup(
      React.createElement(
        Game3DPage,
        makeGameProps(
          make3DState({
            phase: 'GAME_OVER',
            dayNumber: 3,
            players,
            self: players[0],
            victory: {
              winningFaction: 'crew',
              reason: 'All Imposters were uncovered.',
              totalDays: 3,
              endedAt: 150_000,
              winners: players
                .filter((_, i) => i !== 1)
                .map((p, i) => ({
                  playerId: p.id,
                  playerName: p.name,
                  roleId: i === 3 ? 'joker' : 'detective',
                  roleName: i === 3 ? 'Joker' : 'Detective',
                  faction: i === 3 ? 'independent' : 'crew',
                })),
              independentWinners: [
                {
                  playerId: 'p-4',
                  playerName: 'Guest 4',
                  roleId: 'joker',
                  roleName: 'Joker',
                  objective: 'Get voted out by the council.',
                },
              ],
              fullRoster: players.map((p, i) => ({
                playerId: p.id,
                playerName: p.name,
                avatar: p.avatar,
                roleId: i === 1 ? 'assassin' : i === 3 ? 'joker' : 'detective',
                roleName: i === 1 ? 'Assassin' : i === 3 ? 'Joker' : 'Detective',
                faction: i === 1 ? 'imposter' : i === 3 ? 'independent' : 'crew',
                isAlive: p.isAlive,
                won: i !== 1,
              })),
            },
          }),
          { isSignedIn: true }
        )
      )
    );
    assert.equal(victoryHtml.includes('Crew Victory'), true);
    assert.equal(victoryHtml.includes('Independent Objectives Fulfilled'), true);
    assert.equal(victoryHtml.includes('Full Roster Revealed'), true);
    assert.equal(victoryHtml.includes('Return to 3D Lobby'), true);
    assert.equal(victoryHtml.includes('Save to Archive'), true);
    assert.equal(victoryHtml.includes('Leave Room'), true);

    // QA bot match hides Save to Archive
    const qaVictoryHtml = renderToStaticMarkup(
      React.createElement(
        Game3DPage,
        makeGameProps(
          make3DState({
            phase: 'GAME_OVER',
            dayNumber: 2,
            isQaBotMatch: true,
            players,
            self: players[0],
            victory: {
              winningFaction: 'imposter',
              reason: 'Imposters reached parity.',
              totalDays: 2,
              endedAt: 160_000,
              winners: [],
              independentWinners: [],
              fullRoster: [],
            },
          }),
          { isSignedIn: true }
        )
      )
    );
    assert.equal(qaVictoryHtml.includes('QA bot match · excluded from archives'), true);
    assert.equal(qaVictoryHtml.includes('Save to Archive'), false);

    // Shared Display Mode must strip ALL private/host/action controls even if non-null secrets exist
    const displayHtml = renderToStaticMarkup(
      React.createElement(
        Game3DPage,
        makeGameProps(
          make3DState({
            phase: 'NIGHT_ACTIONS',
            dayNumber: 2,
            isDisplayMode: true,
            self: null,
            privateRole: {
              roleId: 'assassin',
              roleName: 'DISPLAY_LEAK_ROLE',
              faction: 'imposter',
              description: 'DISPLAY_LEAK_DESC',
              abilityName: 'DISPLAY_LEAK_ABILITY',
              abilityDescription: 'DISPLAY_LEAK_ABILITY_DESC',
              winCondition: 'DISPLAY_LEAK_WIN',
              specialInstructions: 'DISPLAY_LEAK_INSTR',
            },
            activePrompt: {
              promptId: 'disp-prompt',
              nightNumber: 2,
              actionType: 'role_ability',
              roleId: 'assassin',
              title: 'DISPLAY_LEAK_PROMPT',
              instruction: 'DISPLAY_LEAK_INSTR',
              deadlineAt: 130_000,
              eligibleTargets: [],
              requiresTarget: true,
              allowsSkip: true,
              submittedTargetId: null,
              submitted: false,
            },
            privateEvents: [
              {
                id: 'disp-ev',
                type: 'investigation',
                title: 'DISPLAY_LEAK_EVENT',
                message: 'DISPLAY_LEAK_EVENT_BODY',
                nightNumber: 1,
                timestamp: 99_000,
              },
            ],
            voteStatus: {
              votingOpen: true,
              myVoteTargetId: 'p-3',
              hasVoted: false,
              votesCastCount: 1,
              eligibleVotersCount: 6,
              voteWeight: 1,
            },
          })
        )
      )
    );
    assert.equal(displayHtml.includes('data-3d-canvas-host="true"'), true);
    assert.equal(displayHtml.includes('Shared Display'), true);
    assert.equal(displayHtml.includes('Exit Display'), true);
    assert.equal(displayHtml.includes('DISPLAY_LEAK_'), false);
    assert.equal(displayHtml.includes('Seal Final Vote'), false);
    assert.equal(displayHtml.includes('Pause'), false);
    assert.equal(displayHtml.includes('End Match'), false);
  });

  test('Stage 4 (6): End-to-end 3D room lifecycle & scale (6 and 20 players) preserve mode lock, HUD rendering, and privacy parity', () => {
    const gm = new AfterHoursGameManager();
    const t0 = 10_000_000;
    const { room, host, sessionToken: hostToken } = gm.createRoom({
      hostName: 'ManorHost',
      hostAvatar: 'lantern',
      preset: 6,
      gameMode: '3d',
      now: t0,
    });
    const tokens: string[] = [hostToken];
    for (let i = 2; i <= 6; i++) {
      const joined = gm.joinRoom({
        roomCode: room.code,
        name: `Guest${i}`,
        avatar: AVATARS[i],
        now: t0 + i * 10,
      });
      assert.equal(joined.ok, true);
      if (joined.ok) tokens.push(joined.sessionToken);
    }

    assert.equal(room.settings.gameMode, '3d');
    const hostLobbyClient = gm.buildClientState(room, host, false);
    const lobbyHtml = renderToStaticMarkup(React.createElement(Lobby3DPage, makeLobbyProps(hostLobbyClient)));
    assert.equal(lobbyHtml.includes('ManorHost'), true);
    assert.equal(lobbyHtml.includes('3D Manor'), true);

    const hostSession = gm.authenticateToken(room.code, hostToken)!;
    const started = gm.startMatch(hostSession, t0 + 100);
    assert.equal(started.ok, true);
    assert.equal(room.phase, 'ROLE_ASSIGNMENT');

    gm.tick(room.phaseDeadlineAt! + 10);
    assert.equal(room.phase, 'ROLE_BRIEFING');
    const briefingHostState = gm.buildClientState(room, host, false);
    const briefingHtml = renderToStaticMarkup(
      React.createElement(Game3DPage, makeGameProps(briefingHostState))
    );
    assert.equal(briefingHtml.includes('Private Role Briefing'), true);
    assert.equal(briefingHtml.includes('I&#x27;m Ready') || briefingHtml.includes("I'm Ready"), true);

    for (const p of Array.from(room.players.values())) {
      if (room.phase !== 'ROLE_BRIEFING') break;
      if (p.isAlive && !p.isBot && !p.isReady) {
        gm.setReady({ room, player: p, isDisplayMode: false }, true, t0 + 5_000);
      }
    }
    assert.equal(room.phase, 'NIGHT_INTRO');
    gm.tick(room.phaseDeadlineAt! + 10);
    assert.equal(room.phase, 'NIGHT_ACTIONS');

    // Submit all prompts cleanly
    for (const step of room.nightQueue) {
      const actor = room.players.get(step.actorId)!;
      const roleRec = room.roles.get(step.actorId)!;
      const target = Array.from(room.players.values()).find((p) => p.id !== actor.id && p.isAlive)!;
      const skip = ROLE_REGISTRY[roleRec.roleId]?.id === 'assassin';
      gm.submitNightAction(
        { room, player: actor, isDisplayMode: false },
        { promptId: step.promptId, targetId: skip ? null : target.id, skip },
        t0 + 10_000
      );
    }

    const nightClient = gm.buildClientState(room, host, false);
    const nightScene = buildPublicManorSceneInput(nightClient);
    assert.equal(JSON.stringify(nightScene).includes('assassin'), false);

    gm.tick(room.phaseDeadlineAt! + 10);
    assert.equal(room.phase, 'MORNING_ANNOUNCEMENT');
    gm.tick(room.phaseDeadlineAt! + 10);
    assert.equal(room.phase, 'DISCUSSION');
    gm.tick(room.phaseDeadlineAt! + 10);
    assert.equal(room.phase, 'VOTING');

    // Cast abstain votes to advance to EXECUTION cleanly
    for (const p of Array.from(room.players.values())) {
      if (room.phase !== 'VOTING') break;
      if (p.isAlive) {
        gm.submitVote({ room, player: p, isDisplayMode: false }, null, t0 + 25_000);
      }
    }
    assert.equal(room.phase, 'EXECUTION');
    const execState = gm.buildClientState(room, host, false);
    const execHtml = renderToStaticMarkup(React.createElement(Game3DPage, makeGameProps(execState)));
    assert.equal(execHtml.includes('Council Verdict'), true);

    // Host restarts back to 3D Lobby -> preserves '3d' gameMode
    const restarted = gm.restartToLobby(hostSession, t0 + 30_000);
    assert.equal(restarted.ok, true);
    assert.equal(room.phase, 'LOBBY');
    assert.equal(room.settings.gameMode, '3d');

    // 20-player scale renders in 3D Lobby & Game HUD without error
    const twentyLobbyState = make3DState({
      phase: 'LOBBY' as GamePhase,
      dayNumber: 0,
      settings: createDefaultSettings(20, { gameMode: '3d' }),
      players: makePlayers(20),
    });
    const twentyLobbyHtml = renderToStaticMarkup(React.createElement(Lobby3DPage, makeLobbyProps(twentyLobbyState)));
    assert.equal(twentyLobbyHtml.includes('20/20'), true);
    assert.equal(twentyLobbyHtml.includes('backdrop-blur'), false);

    const twentyState = make3DState({
      phase: 'DISCUSSION' as GamePhase,
      dayNumber: 2,
      settings: createDefaultSettings(20, { gameMode: '3d' }),
      players: makePlayers(20),
    });
    const twentyHtml = renderToStaticMarkup(React.createElement(Game3DPage, makeGameProps(twentyState)));
    assert.equal(twentyHtml.includes('Guests (20)'), true);
    assert.equal(twentyHtml.includes('backdrop-blur'), false);

    // Verify 2D LobbyPage & GamePage remain completely untouched from src/3d imports
    const lobby2d = fs.readFileSync('src/pages/LobbyPage.tsx', 'utf8');
    const game2d = fs.readFileSync('src/pages/GamePage.tsx', 'utf8');
    assert.equal(lobby2d.includes('3d/'), false);
    assert.equal(game2d.includes('3d/'), false);
  });
}
