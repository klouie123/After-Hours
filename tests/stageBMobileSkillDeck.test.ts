import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type {
  ClientGameState,
  PrivateActionPrompt,
  PrivateRolePayload,
  PublicPlayer,
  RoomSettings,
  VoteStatusDTO,
} from '../shared/types.ts';
import { HomePage } from '../src/pages/HomePage.tsx';
import { CreateRoomPage } from '../src/pages/CreateRoomPage.tsx';
import { LobbyPage } from '../src/pages/LobbyPage.tsx';
import { SkillCard, isCardDraggableArchetype } from '../src/components/game/SkillCard.tsx';
import { DragOverlayGhost, computeGhostPosition } from '../src/components/game/DragOverlayGhost.tsx';
import { SkillDeck, buildSkillDeckCards } from '../src/components/game/SkillDeck.tsx';
import {
  ActionConfirmDock,
  resolveNightDockActionState,
} from '../src/components/game/ActionConfirmDock.tsx';
import {
  PlayerRosterStage,
  resolveRosterPlayerCardState,
} from '../src/components/game/PlayerRosterStage.tsx';
import {
  DRAG_THRESHOLD_PX,
  GHOST_VERTICAL_OFFSET_PX,
  computeDragDistance,
  exceedsDragThreshold,
  findDropTargetIdFromElements,
  resolveCardDropOutcome,
} from '../src/hooks/useCardDrag.ts';

function makeSettings(): RoomSettings {
  return {
    gameMode: '2d',
    minPlayers: 6,
    maxPlayers: 20,
    preset: 10,
    enabledRoles: ['assassin', 'detective', 'doctor', 'sheriff', 'crew_member'],
    roleCounts: { assassin: 2, detective: 1, doctor: 1, sheriff: 1, crew_member: 5 },
    discussionDurationSec: 120,
    votingDurationSec: 60,
    nightActionDurationSec: 30,
    morningDurationSec: 10,
    executionDurationSec: 10,
    roleRevealDurationSec: 10,
    nightIntroDurationSec: 15,
    narratorTextSpeed: 'instant',
    revealRoleOnElimination: true,
    tieEliminatesNobody: true,
    allowLateJoin: false,
    imposterChatEnabled: true,
    allowInstinctCards: true,
    audioEnabled: true,
    soundEffectsEnabled: true,
    captionsEnabled: true,
  };
}

function makePlayers(count: number): PublicPlayer[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `p-${idx + 1}`,
    name: `Guest ${idx + 1}`,
    avatar: 'lantern',
    isHost: idx === 0,
    isReady: true,
    isAlive: idx !== count - 1,
    isConnected: true,
    seatIndex: idx,
    joinedAt: 1000 + idx,
    revealedRole: idx === count - 1 ? 'detective' : undefined,
  }));
}

function makeBaseState(overrides: Partial<ClientGameState> = {}): ClientGameState {
  const players = makePlayers(10);
  const role: PrivateRolePayload = {
    roleId: 'detective',
    roleName: 'Detective',
    faction: 'crew',
    description: 'Inspect clues left behind in the dark.',
    abilityName: 'Case File Check',
    abilityDescription: 'Inspect one living guest each night.',
    winCondition: 'Identify all Imposters.',
    specialInstructions: 'Watch voting patterns carefully.',
  };

  return {
    roomCode: 'MANOR9',
    roomId: 'room-1',
    phase: 'NIGHT_ACTIONS',
    dayNumber: 1,
    revision: 5,
    serverTime: 10_000,
    phaseStartedAt: 5_000,
    phaseDeadlineAt: 35_000,
    isDisplayMode: false,
    settings: makeSettings(),
    players,
    self: players[0],
    pause: {
      isPaused: false,
      pausedByPlayerId: null,
      pausedByName: null,
      pausedAt: null,
      pausedFromPhase: null,
      pausedRemainingMs: null,
      pauseVersion: 1,
      canResume: false,
      initiatorConnected: true,
    },
    narrator: {
      id: 'narr-1',
      type: 'night_ambient',
      dayNumber: 1,
      phase: 'NIGHT_ACTIONS',
      scene: 'manor_night',
      title: 'Midnight Hour',
      lines: ['Shadows stir along the east gallery.'],
      timestamp: 9_500,
    },
    narratorHistory: [],
    privateRole: role,
    activePrompt: null,
    privateEvents: [],
    voteStatus: null,
    allowedChatChannels: ['public'],
    chat: { lobby: [], public: [], imposter: [], ghost: [] },
    victory: null,
    hasNightActionPending: false,
    ...overrides,
  };
}

export function registerStageBMobileSkillDeckTests(
  test: (name: string, fn: () => void | Promise<void>) => void
): void {
  test('Stage B0 HomePage & CreateRoomPage render compact fixed mobile layouts while preserving desktop workflows', () => {
    const homeHtml = renderToStaticMarkup(
      React.createElement(HomePage, {
        onGoCreate: () => {},
        onGoJoin: () => {},
        onGoDisplay: () => {},
        authUser: null,
        authConfigured: true,
        onSignInGoogle: async () => {},
        onSignInEmail: async () => {},
        onSignUpEmail: async () => {},
        onSignOut: async () => {},
        archive: [],
        stats: null,
        archiveLoading: false,
        onLoadArchive: async () => {},
        onDeleteArchive: async () => {},
      })
    );

    assert.equal(homeHtml.includes('h-[100dvh]'), true);
    assert.equal(homeHtml.includes('Create Private Room'), true);
    assert.equal(homeHtml.includes('Join with Code'), true);
    assert.equal(homeHtml.includes('Display'), true);
    assert.equal(homeHtml.includes('Roles'), true);
    assert.equal(homeHtml.includes('Sign In'), true);
    assert.equal(homeHtml.includes('How to Play'), true);
    assert.equal(homeHtml.includes('Archive'), true);

    const createHtml = renderToStaticMarkup(
      React.createElement(CreateRoomPage, {
        onBack: () => {},
        onCreate: async () => {},
      })
    );
    assert.equal(createHtml.includes('h-[100dvh]'), true);
    assert.equal(createHtml.includes('Host &amp; Emblem'), true);
    assert.equal(createHtml.includes('Room Rules'), true);
    assert.equal(createHtml.includes('Open Private Room'), true);
    assert.equal((createHtml.match(/id="host-name"/g) ?? []).length, 1);
  });

  test('Stage B0 LobbyPage enforces strict Host vs Guest control separation, 20-player internal scroll, and audio invariants', () => {
    const players20 = makePlayers(20);
    const hostLobbyState = makeBaseState({
      phase: 'LOBBY',
      players: players20,
      self: players20[0], // isHost: true
      privateRole: null,
      settings: makeSettings(),
    });
    const hostHtml = renderToStaticMarkup(
      React.createElement(LobbyPage, {
        state: hostLobbyState,
        connectionStatus: 'connected',
        onToggleReady: async () => {},
        onUpdateSettings: async () => {},
        onStartGame: async () => {},
        onTransferHost: async () => {},
        onAddBot: async () => {},
        onFillBotsToMin: async () => {},
        onUpdateBotProfile: async () => {},
        onRemoveBot: async () => {},
        onSendChat: async () => {},
        onLeave: async () => {},
      })
    );
    assert.equal(hostHtml.includes('Host Settings'), true);
    assert.equal(hostHtml.includes('QA Bot Players'), true);
    assert.equal(hostHtml.includes('Start Match'), true);
    assert.equal(hostHtml.includes('data-lobby-roster-scroll="true"'), true);

    const guestLobbyState = makeBaseState({
      phase: 'LOBBY',
      players: players20,
      self: players20[1], // isHost: false
      privateRole: null,
      settings: makeSettings(),
    });
    const guestHtml = renderToStaticMarkup(
      React.createElement(LobbyPage, {
        state: guestLobbyState,
        connectionStatus: 'connected',
        onToggleReady: async () => {},
        onUpdateSettings: async () => {},
        onStartGame: async () => {},
        onTransferHost: async () => {},
        onAddBot: async () => {},
        onFillBotsToMin: async () => {},
        onUpdateBotProfile: async () => {},
        onRemoveBot: async () => {},
        onSendChat: async () => {},
        onLeave: async () => {},
      })
    );
    assert.equal(guestHtml.includes('Room Info'), true);
    assert.equal(guestHtml.includes('Match Overview'), true);
    assert.equal(guestHtml.includes('Host Settings'), false, 'Guest must never render Host Settings');
    assert.equal(guestHtml.includes('QA Bot Players'), false, 'Guest must never render QA Bot controls');
    assert.equal(guestHtml.includes('Start Match'), false, 'Guest must never render Start Match');
  });

  test('Stage B1 useCardDrag enforces 10px threshold, -28px ghost offset, hit-testing, and zero auto-submit drop rules', () => {
    assert.equal(DRAG_THRESHOLD_PX, 10);
    assert.equal(GHOST_VERTICAL_OFFSET_PX, 28);
    assert.equal(computeDragDistance(100, 100, 106, 107) < DRAG_THRESHOLD_PX, true);
    assert.equal(exceedsDragThreshold(100, 100, 105, 105), false);
    assert.equal(exceedsDragThreshold(100, 100, 110, 100), true);

    const ghostPos = computeGhostPosition(200, 300);
    assert.deepEqual(ghostPos, { x: 200, y: 272 });

    const fakeElements = [
      { getAttribute: () => null, closest: () => null },
      { getAttribute: (name: string) => (name === 'data-player-drop-id' ? 'p-4' : null) },
    ] as unknown as Element[];
    assert.equal(findDropTargetIdFromElements(fakeElements), 'p-4');

    const eligible = new Set(['p-2', 'p-3']);
    assert.deepEqual(
      resolveCardDropOutcome({ hoveredTargetId: 'p-2', eligibleTargetIds: eligible }),
      { accepted: true, stagedTargetId: 'p-2' }
    );
    assert.deepEqual(
      resolveCardDropOutcome({ hoveredTargetId: 'p-9', eligibleTargetIds: eligible }),
      { accepted: false, stagedTargetId: null }
    );
    assert.deepEqual(
      resolveCardDropOutcome({ hoveredTargetId: null, eligibleTargetIds: eligible }),
      { accepted: false, stagedTargetId: null }
    );

    const dragHookSrc = fs.readFileSync('src/hooks/useCardDrag.ts', 'utf8');
    assert.equal(dragHookSrc.includes("addEventListener('pointercancel'"), true);
    assert.equal(dragHookSrc.includes("addEventListener('blur'"), true);
    assert.equal(dragHookSrc.includes("addEventListener('visibilitychange'"), true);
    assert.equal(dragHookSrc.includes('ev.pointerId !== current.pointerId'), true);
    assert.equal(dragHookSrc.includes('if (dragRef.current !== null) return;'), true);
  });

  test('Stage B1 SkillCard & DragOverlayGhost scope touch-none strictly to draggable active cards and render ghost offset', () => {
    assert.equal(isCardDraggableArchetype('active_reusable', false, true), true);
    assert.equal(isCardDraggableArchetype('active_limited', false, true), true);
    assert.equal(isCardDraggableArchetype('vote', false, true), true);
    assert.equal(isCardDraggableArchetype('passive', false, false), false);
    assert.equal(isCardDraggableArchetype('skip', false, false), false);
    assert.equal(isCardDraggableArchetype('conditional_locked', false, false), false);
    assert.equal(isCardDraggableArchetype('active_reusable', true, true), false);

    const activeCardHtml = renderToStaticMarkup(
      React.createElement(SkillCard, {
        card: {
          key: 'night:p1',
          archetype: 'active_reusable',
          title: 'Case File Check',
          subtitle: 'Drag to guest or tap',
          badgeText: 'Night',
          requiresTarget: true,
          disabled: false,
          armed: true,
        },
        onPress: () => {},
      })
    );
    assert.equal(activeCardHtml.includes('touch-none'), true);
    assert.equal(activeCardHtml.includes('data-skill-draggable="true"'), true);
    assert.equal(activeCardHtml.includes('aria-pressed="true"'), true);

    const passiveCardHtml = renderToStaticMarkup(
      React.createElement(SkillCard, {
        card: {
          key: 'role:mayor',
          archetype: 'passive',
          title: 'Decisive Ballot',
          subtitle: 'Council ballot counts 2x',
          badgeText: '2x Vote',
          requiresTarget: false,
          disabled: false,
        },
        onPress: () => {},
      })
    );
    assert.equal(passiveCardHtml.includes('touch-none'), false, 'Passive card must NOT lock touch-action');
    assert.equal(passiveCardHtml.includes('data-skill-draggable="false"'), true);

    const ghostHtml = renderToStaticMarkup(
      React.createElement(DragOverlayGhost, {
        dragState: {
          pointerId: 1,
          cardKey: 'night:p1',
          cardLabel: 'Case File Check',
          startX: 100,
          startY: 500,
          currentX: 150,
          currentY: 320,
          isDragging: true,
          hoveredTargetId: 'p-3',
          hoveredIsEligible: true,
        },
        hoveredPlayerName: 'Guest 3',
      })
    );
    assert.equal(ghostHtml.includes('data-drag-ghost="true"'), true);
    assert.equal(ghostHtml.includes('translate3d(150px, 292px, 0)'), true);
    assert.equal(ghostHtml.includes('Stage: Guest 3'), true);
  });

  test('Stage B1 SkillDeck builds single-prompt active + skip cards, passive fallback cards, passed lock, and voting cards', () => {
    const prompt: PrivateActionPrompt = {
      promptId: 'pr-night-1',
      nightNumber: 1,
      actionType: 'role_ability',
      roleId: 'detective',
      title: 'Case File Check',
      instruction: 'Inspect one living guest.',
      deadlineAt: 35_000,
      eligibleTargets: [{ id: 'p-2', name: 'Guest 2', avatar: 'lantern' }],
      requiresTarget: true,
      allowsSkip: true,
      submitted: false,
    };

    const activeState = makeBaseState({ activePrompt: prompt });
    const activeCards = buildSkillDeckCards(activeState, {
      armedCardKey: null,
      stagedTargetName: 'Guest 2',
    });
    assert.equal(activeCards.length, 2);
    assert.equal(activeCards[0].archetype, 'active_reusable');
    assert.equal(activeCards[0].subtitle, 'Staged: Guest 2');
    assert.equal(activeCards[1].key, 'night:pr-night-1:skip');
    assert.equal(activeCards[1].archetype, 'skip');

    const skippedState = makeBaseState({
      activePrompt: { ...prompt, submitted: true, skipped: true },
    });
    const skippedCards = buildSkillDeckCards(skippedState, { armedCardKey: null });
    assert.equal(skippedCards.length, 1);
    assert.equal(skippedCards[0].title, 'Night Action Passed');
    assert.equal(skippedCards[0].disabled, true);

    const mayorStandbyState = makeBaseState({
      activePrompt: null,
      privateRole: {
        roleId: 'mayor',
        roleName: 'Mayor',
        faction: 'crew',
        description: 'Lead council debates.',
        abilityName: 'Decisive Ballot',
        abilityDescription: 'Vote counts twice.',
        winCondition: 'Eliminate all Imposters.',
        specialInstructions: 'Reveal carefully.',
      },
    });
    const mayorDeckHtml = renderToStaticMarkup(
      React.createElement(SkillDeck, {
        state: mayorStandbyState,
        armedCardKey: null,
        onPressCard: () => {},
      })
    );
    assert.equal(mayorDeckHtml.includes('Decisive Ballot'), true);
    assert.equal(mayorDeckHtml.includes('2x Vote'), true);

    const votingState = makeBaseState({
      phase: 'VOTING',
      activePrompt: null,
      voteStatus: {
        votingOpen: true,
        myVoteTargetId: null,
        hasVoted: false,
        votesCastCount: 1,
        eligibleVotersCount: 9,
        voteWeight: 2,
      },
    });
    const votingCards = buildSkillDeckCards(votingState, { armedCardKey: null });
    assert.equal(votingCards[0].archetype, 'vote');
    assert.equal(votingCards[0].badgeText, '2x Vote');
    assert.equal(votingCards[1].key, 'vote:abstain');
  });

  test('Stage B1 ActionConfirmDock requires explicit confirm, handles Skip finality, anonymous_tip, and preserves confirmed choice on invalid changes', () => {
    const prompt: PrivateActionPrompt = {
      promptId: 'pr-night-2',
      nightNumber: 2,
      actionType: 'instinct_card',
      instinctCardId: 'anonymous_tip',
      title: 'Anonymous Tip',
      instruction: 'Deliver an unsigned clue to a living guest.',
      deadlineAt: 35_000,
      eligibleTargets: [
        { id: 'p-2', name: 'Guest 2', avatar: 'lantern' },
        { id: 'p-3', name: 'Guest 3', avatar: 'mask' },
      ],
      requiresTarget: true,
      allowsSkip: true,
      allowMessage: true,
      submitted: true,
      skipped: false,
      submittedTargetId: 'p-2',
      submittedMessage: 'Watch guest 4',
    };

    const sameAsConfirmed = resolveNightDockActionState({
      prompt,
      stagedTargetId: 'p-2',
      tipMessage: 'Watch guest 4',
      submitting: false,
      isPaused: false,
      isExpired: false,
    });
    assert.equal(sameAsConfirmed.matchesSavedChoice, true);
    assert.equal(sameAsConfirmed.canConfirm, false);

    const updatedDraft = resolveNightDockActionState({
      prompt,
      stagedTargetId: 'p-3',
      tipMessage: 'Watch guest 4',
      submitting: false,
      isPaused: false,
      isExpired: false,
    });
    assert.equal(updatedDraft.matchesSavedChoice, false);
    assert.equal(updatedDraft.canConfirm, true);
    assert.equal(updatedDraft.confirmLabel, 'Update Target');

    const updateDockHtml = renderToStaticMarkup(
      React.createElement(ActionConfirmDock, {
        prompt,
        stagedTargetId: 'p-3',
        tipMessage: 'Watch guest 4',
        onChangeTipMessage: () => {},
        pendingSkipConfirm: false,
        onRequestSkipConfirm: () => {},
        onCancelSkipConfirm: () => {},
        onConfirmNightAction: async () => true,
        onConfirmSkipTonight: async () => true,
        voteStatus: null,
        self: makePlayers(6)[0],
        players: makePlayers(6),
        stagedVoteTargetId: null,
        pendingAbstainConfirm: false,
        onRequestAbstainConfirm: () => {},
        onCancelAbstainConfirm: () => {},
        onConfirmVote: async () => true,
        remainingMs: 20_000,
        isPaused: false,
        submitting: false,
        feedbackMessage: 'Guest 6 is eliminated.',
      })
    );
    assert.equal(updateDockHtml.includes('Confirmed: Guest 2 -&gt; Staged: Guest 3'), true);
    assert.equal(updateDockHtml.includes('Update Target'), true);
    assert.equal(updateDockHtml.includes('id="mobile-anonymous-tip"'), true);
    assert.equal(updateDockHtml.includes('Guest 6 is eliminated.'), true);

    const skipConfirmHtml = renderToStaticMarkup(
      React.createElement(ActionConfirmDock, {
        prompt,
        stagedTargetId: 'p-2',
        tipMessage: '',
        onChangeTipMessage: () => {},
        pendingSkipConfirm: true,
        onRequestSkipConfirm: () => {},
        onCancelSkipConfirm: () => {},
        onConfirmNightAction: async () => true,
        onConfirmSkipTonight: async () => true,
        voteStatus: null,
        self: makePlayers(6)[0],
        players: makePlayers(6),
        stagedVoteTargetId: null,
        pendingAbstainConfirm: false,
        onRequestAbstainConfirm: () => {},
        onCancelAbstainConfirm: () => {},
        onConfirmVote: async () => true,
        remainingMs: 20_000,
        isPaused: false,
        submitting: false,
      })
    );
    assert.equal(skipConfirmHtml.includes('Confirm Skip Tonight'), true);
    assert.equal(skipConfirmHtml.includes('Passing is final until dawn.'), true);

    const players = makePlayers(6);
    const voteStatus: VoteStatusDTO = {
      votingOpen: true,
      myVoteTargetId: null,
      hasVoted: false,
      votesCastCount: 0,
      eligibleVotersCount: 5,
      voteWeight: 1,
    };
    const allyVoteHtml = renderToStaticMarkup(
      React.createElement(ActionConfirmDock, {
        prompt: null,
        stagedTargetId: null,
        tipMessage: '',
        onChangeTipMessage: () => {},
        pendingSkipConfirm: false,
        onRequestSkipConfirm: () => {},
        onCancelSkipConfirm: () => {},
        onConfirmNightAction: async () => true,
        onConfirmSkipTonight: async () => true,
        voteStatus,
        self: players[0],
        players,
        stagedVoteTargetId: 'p-2',
        pendingAbstainConfirm: false,
        onRequestAbstainConfirm: () => {},
        onCancelAbstainConfirm: () => {},
        onConfirmVote: async () => true,
        imposterAllies: [{ id: 'p-2', roleName: 'Silencer' }],
        remainingMs: null,
        isPaused: false,
        submitting: false,
      })
    );
    assert.equal(allyVoteHtml.includes('Guest 2 is an Imposter ally (Silencer).'), true);
    assert.equal(allyVoteHtml.includes('Seal Final Vote'), true);
  });

  test('Stage B1 PlayerRosterStage renders drop targets, confirmed green states, locked ineligible visuals, and preserves GamePage desktop/Display invariants', () => {
    const players = makePlayers(6);
    const cardState = resolveRosterPlayerCardState({
      player: players[1],
      isSelectedTarget: true,
      confirmedTargetId: 'p-2',
      eligibleTargetIds: new Set(['p-2', 'p-3']),
      targetingActive: true,
      dragActive: true,
      hoveredTargetId: 'p-2',
    });
    assert.equal(cardState.isConfirmedTarget, true);
    assert.equal(cardState.isEligibleTarget, true);
    assert.equal(cardState.isHoveredDrop, true);

    const rosterHtml = renderToStaticMarkup(
      React.createElement(PlayerRosterStage, {
        players,
        self: players[0],
        isDisplayMode: false,
        eligibleTargetIds: new Set(['p-2', 'p-3']),
        selectedTargetId: 'p-3',
        confirmedTargetId: 'p-2',
        targetingActive: true,
        dragActive: true,
        hoveredTargetId: 'p-3',
        onSelectPlayer: () => {},
      })
    );
    assert.equal(rosterHtml.includes('data-player-drop-id="p-2"'), true);
    assert.equal(rosterHtml.includes('data-target-eligible="true"'), true);
    assert.equal(rosterHtml.includes('data-target-eligible="false"'), true);
    assert.equal(rosterHtml.includes('Confirmed'), true);
    assert.equal(rosterHtml.includes('Staged'), true);

    const gamePageSrc = fs.readFileSync('src/pages/GamePage.tsx', 'utf8');
    assert.equal(gamePageSrc.includes('mobileSkillDeckSlot={mobileSkillDeckSlot}'), true);
    assert.equal(gamePageSrc.includes('mobileConfirmDockSlot={mobileConfirmDockSlot}'), true);
    assert.equal(gamePageSrc.includes('<DragOverlayGhost'), true);
    assert.equal(
      gamePageSrc.includes(
        "!state.isDisplayMode &&\n                state.self?.isAlive &&\n                state.privateRole?.faction === 'imposter'"
      ),
      true,
      'Imposter ally secrecy guard must remain intact in GamePage.tsx'
    );
  });
}
