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
  RoleId,
} from '../shared/types.ts';
import { ROLE_REGISTRY } from '../game/roles/roleRegistry.ts';
import { GameViewportShell } from '../src/components/game/GameViewportShell.tsx';
import { SkillDeck, buildSkillDeckCards } from '../src/components/game/SkillDeck.tsx';
import { SkillCard } from '../src/components/game/SkillCard.tsx';
import {
  TargetSelectionOverlay,
  computeAdaptiveTargetGrid,
} from '../src/components/game/TargetSelectionOverlay.tsx';
import { NoticeOverlayLayer } from '../src/components/game/NoticeOverlayLayer.tsx';
import { PrivateRoleCard } from '../src/components/roles/PrivateRoleCard.tsx';
import { deriveRoleUxState } from '../src/components/game/roleUx.ts';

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

function makePlayers(count: number, deadCount = 0): PublicPlayer[] {
  return Array.from({ length: count }, (_, idx) => {
    const alive = idx < count - deadCount;
    return {
      id: `p-${idx + 1}`,
      name: `Guest ${idx + 1}`,
      avatar: 'lantern',
      isHost: idx === 0,
      isReady: true,
      isAlive: alive,
      isConnected: true,
      seatIndex: idx,
      joinedAt: 1000 + idx,
      revealedRole: alive ? undefined : 'crew_member',
    };
  });
}

function makeRole(roleId: RoleId, extra: Partial<PrivateRolePayload> = {}): PrivateRolePayload {
  const def = ROLE_REGISTRY[roleId];
  return {
    roleId,
    roleName: def.name,
    faction: def.faction,
    description: def.description,
    abilityName: def.abilityName,
    abilityDescription: def.abilityDescription,
    winCondition: def.winCondition,
    specialInstructions: def.specialInstructions,
    ...extra,
  };
}

function makeState(overrides: Partial<ClientGameState> = {}): ClientGameState {
  const players = overrides.players ?? makePlayers(10);
  return {
    roomCode: 'STAGEC',
    roomId: 'room-stage-c',
    phase: 'NIGHT_ACTIONS',
    dayNumber: 1,
    revision: 8,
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
      id: 'narr-c-1',
      type: 'night_ambient',
      dayNumber: 1,
      phase: 'NIGHT_ACTIONS',
      scene: 'manor_night',
      title: 'Midnight Watch',
      lines: ['Rain taps steadily on the leaded windows.'],
      timestamp: 9_800,
    },
    narratorHistory: [],
    privateRole: makeRole('doctor', { lastProtectedTargetId: 'p-2' }),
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

export function registerStageCAdaptiveTargetUxTests(
  test: (name: string, fn: () => void | Promise<void>) => void
): void {
  test('Stage C computeAdaptiveTargetGrid fits 6, 10, 15, and 20 players without outer scroll across supported mobile/tablet/desktop viewports', () => {
    const viewports = [
      { width: 320, height: 568, label: '320px compact portrait' },
      { width: 360, height: 740, label: '360px portrait' },
      { width: 390, height: 844, label: '390px portrait' },
      { width: 412, height: 915, label: '412px portrait' },
      { width: 768, height: 1024, label: '768px tablet' },
      { width: 1280, height: 800, label: '1280px desktop' },
      { width: 667, height: 375, label: '667x375 short landscape' },
    ];
    const counts = [6, 10, 15, 20];

    for (const vp of viewports) {
      for (const count of counts) {
        const layout = computeAdaptiveTargetGrid({
          itemCount: count,
          viewportWidth: vp.width,
          viewportHeight: vp.height,
        });
        assert.equal(
          layout.columns * layout.rows >= count,
          true,
          `${vp.label} / ${count}p capacity short`
        );
        assert.equal(
          layout.requiresScrollFallback,
          false,
          `${vp.label} / ${count}p unexpectedly fell back to scroll (${layout.estimatedTileHeightPx}px)`
        );
        assert.equal(
          layout.estimatedTileHeightPx >= 44,
          true,
          `${vp.label} / ${count}p tile below 44px (${layout.estimatedTileHeightPx}px)`
        );
      }
    }

    const tinySplitScreen = computeAdaptiveTargetGrid({
      itemCount: 20,
      viewportWidth: 320,
      viewportHeight: 380,
    });
    assert.equal(tinySplitScreen.requiresScrollFallback, true);
  });

  test('Stage C TargetSelectionOverlay renders 20-player grid, Doctor repeat lock, Assassin Night 1 Truce, Silencer Ally warning, and floating draggable card', () => {
    const players20 = makePlayers(20, 1);
    const docPrompt: PrivateActionPrompt = {
      promptId: 'pr-doc-20',
      nightNumber: 2,
      actionType: 'role_ability',
      roleId: 'doctor',
      title: 'Emergency Care',
      instruction: 'Shield one living guest tonight.',
      deadlineAt: 35_000,
      eligibleTargets: players20
        .filter((p) => p.isAlive && p.id !== 'p-2')
        .map((p) => ({ id: p.id, name: p.name, avatar: p.avatar })),
      requiresTarget: true,
      allowsSkip: true,
      submitted: false,
    };
    const docState = makeState({
      dayNumber: 2,
      players: players20,
      self: players20[0],
      privateRole: makeRole('doctor', { lastProtectedTargetId: 'p-2' }),
      activePrompt: docPrompt,
    });
    const docEligible = new Set(docPrompt.eligibleTargets.map((t) => t.id));
    const docCards = buildSkillDeckCards(docState, { armedCardKey: 'night:pr-doc-20' });

    const docOverlayHtml = renderToStaticMarkup(
      React.createElement(TargetSelectionOverlay, {
        open: true,
        state: docState,
        activeCard: docCards[0],
        prompt: docPrompt,
        voteStatus: null,
        eligibleTargetIds: docEligible,
        stagedTargetId: 'p-3',
        confirmedTargetId: null,
        tipMessage: '',
        onChangeTipMessage: () => {},
        dragState: null,
        remainingMs: 18_000,
        isPaused: false,
        submitting: false,
        onSelectTarget: () => {},
        onConfirmNightAction: async () => true,
        onConfirmSkipTonight: async () => true,
        onConfirmVote: async () => true,
        onInvalidTargetTap: () => {},
        onClose: () => {},
      })
    );

    assert.equal(docOverlayHtml.includes('data-target-overlay="true"'), true);
    assert.equal(docOverlayHtml.includes('data-grid-density="dense"'), true);
    assert.equal((docOverlayHtml.match(/data-player-drop-id=/g) ?? []).length, 20);
    assert.equal(docOverlayHtml.includes('Protected Last Night'), true);
    assert.equal(docOverlayHtml.includes('Eliminated'), true);
    assert.equal(docOverlayHtml.includes('data-skill-draggable="true"'), true);
    assert.equal(docOverlayHtml.includes('Confirm Action'), true);
    assert.equal(docOverlayHtml.includes('00:18'), true);

    // Silencer ally caution check (non-blocking warning when staging living Imposter ally)
    const players6 = makePlayers(6);
    const silencerPrompt: PrivateActionPrompt = {
      promptId: 'pr-sil-1',
      nightNumber: 1,
      actionType: 'role_ability',
      roleId: 'silencer',
      title: 'Quiet Hour',
      instruction: 'Block one living guest tonight.',
      deadlineAt: 35_000,
      eligibleTargets: players6
        .filter((p) => p.id !== 'p-1')
        .map((p) => ({ id: p.id, name: p.name, avatar: p.avatar })),
      requiresTarget: true,
      allowsSkip: true,
      submitted: false,
    };
    const silencerState = makeState({
      players: players6,
      self: players6[0],
      privateRole: makeRole('silencer', {
        fellowImposters: [
          { id: 'p-2', name: 'Guest 2', roleId: 'assassin', roleName: 'The Assassin', isAlive: true },
        ],
      }),
      activePrompt: silencerPrompt,
    });
    const silCards = buildSkillDeckCards(silencerState, { armedCardKey: 'night:pr-sil-1' });
    const silOverlayHtml = renderToStaticMarkup(
      React.createElement(TargetSelectionOverlay, {
        open: true,
        state: silencerState,
        activeCard: silCards[0],
        prompt: silencerPrompt,
        voteStatus: null,
        eligibleTargetIds: new Set(silencerPrompt.eligibleTargets.map((t) => t.id)),
        stagedTargetId: 'p-2',
        confirmedTargetId: null,
        tipMessage: '',
        onChangeTipMessage: () => {},
        dragState: null,
        remainingMs: 22_000,
        isPaused: false,
        submitting: false,
        onSelectTarget: () => {},
        onConfirmNightAction: async () => true,
        onConfirmSkipTonight: async () => true,
        onConfirmVote: async () => true,
        onInvalidTargetTap: () => {},
        onClose: () => {},
      })
    );
    assert.equal(silOverlayHtml.includes('Ally Caution'), true);
    assert.equal(silOverlayHtml.includes('Imposter ally (The Assassin)'), true);
  });

  test('Stage C NoticeOverlayLayer renders non-layout-shifting capped stack with dismissal support', () => {
    const html = renderToStaticMarkup(
      React.createElement(NoticeOverlayLayer, {
        notices: [
          { id: 'n1', tone: 'brass', text: 'First notice pill', dismissible: true },
          { id: 'n2', tone: 'info', text: 'Second notice pill', dismissible: true },
          { id: 'n3', tone: 'crimson', text: 'Third overflow notice', dismissible: true },
        ],
        onDismiss: () => {},
      })
    );

    assert.equal(html.includes('data-notice-overlay-layer="true"'), true);
    assert.equal(html.includes('pointer-events-none'), true);
    assert.equal(html.includes('absolute inset-x-1 top-1'), true);
    assert.equal(html.includes('First notice pill'), true);
    assert.equal(html.includes('Second notice pill'), true);
    assert.equal(html.includes('Third overflow notice'), false);
    assert.equal((html.match(/aria-label="Dismiss notice"/g) ?? []).length, 2);
  });

  test('Stage C deriveRoleUxState covers all 15 roles and PrivateRoleCard surfaces clear rules without secret leaks', () => {
    const players6 = makePlayers(6);
    const allRoleIds = Object.keys(ROLE_REGISTRY) as RoleId[];
    assert.equal(allRoleIds.length, 15);

    for (const roleId of allRoleIds) {
      const state = makeState({
        players: players6,
        self: players6[0],
        phase: 'NIGHT_ACTIONS',
        dayNumber: 1,
        privateRole: makeRole(roleId, {
          executionerTargetName: roleId === 'executioner' ? 'Guest 4' : undefined,
          lastProtectedTargetId: roleId === 'doctor' ? 'p-2' : undefined,
          usesRemaining: roleId === 'bodyguard' || roleId === 'psychic' ? 1 : undefined,
          instinctCard:
            roleId === 'crew_member'
              ? {
                  id: 'observation',
                  name: 'Observation',
                  description: 'Check night visit.',
                  used: false,
                }
              : undefined,
        }),
      });
      const ux = deriveRoleUxState(state);
      assert.equal(ux.roleId, roleId);
      assert.ok(ux.shortRestrictionTag && ux.shortRestrictionTag.length > 0, `Missing tag for ${roleId}`);
      assert.ok(ux.restrictionNotice && ux.restrictionNotice.length > 0, `Missing notice for ${roleId}`);
    }

    // Specific edge checks
    const sheriffCooldown = deriveRoleUxState(
      makeState({
        phase: 'NIGHT_ACTIONS',
        dayNumber: 2,
        privateRole: makeRole('sheriff'),
        activePrompt: null,
      })
    );
    assert.equal(sheriffCooldown.statusBadge, 'Recharging');
    assert.equal(sheriffCooldown.sheriffRechargingTonight, true);

    const assassinNight1 = deriveRoleUxState(
      makeState({
        phase: 'NIGHT_ACTIONS',
        dayNumber: 1,
        privateRole: makeRole('assassin'),
      })
    );
    assert.equal(assassinNight1.statusBadge, 'Truce');
    assert.equal(assassinNight1.nightOneTruceActive, true);

    // Concealed PrivateRoleCard stays DOM-empty; revealed surfaces Stage C rules
    const concealedHtml = renderToStaticMarkup(
      React.createElement(PrivateRoleCard, {
        role: makeRole('sheriff'),
        revealed: false,
        onToggleReveal: () => {},
      })
    );
    assert.equal(concealedHtml.includes('Recharges for 1 night'), false);

    const revealedSheriffHtml = renderToStaticMarkup(
      React.createElement(PrivateRoleCard, {
        role: makeRole('sheriff'),
        revealed: true,
        onToggleReveal: () => {},
      })
    );
    assert.equal(revealedSheriffHtml.includes('Recharges for 1 night'), true);
  });

  test('Stage C Collectible SkillCard showcase layout, GameViewportShell centerpiece, and removal of redundant ROLE_ASSIGNMENT Open My Role button', () => {
    const showcaseHtml = renderToStaticMarkup(
      React.createElement(SkillCard, {
        card: {
          key: 'night:doc-1',
          archetype: 'active_reusable',
          title: 'Emergency Care',
          subtitle: 'Tap or drag to target',
          badgeText: 'Night',
          requiresTarget: true,
          disabled: false,
          abilityText: 'Protect one living guest tonight.',
          restrictionText: 'Locked: Guest 2',
          roleId: 'doctor',
        },
        layout: 'showcase',
        singleInDeck: true,
        onPress: () => {},
      })
    );
    assert.equal(showcaseHtml.includes('data-skill-layout="showcase"'), true);
    assert.equal(showcaseHtml.includes('mp-tcg-card'), true);
    assert.equal(showcaseHtml.includes('Locked: Guest 2'), true);

    // Verify SkillDeck showcase preserves Night Action & Skip rendering
    const players6 = makePlayers(6);
    const deckHtml = renderToStaticMarkup(
      React.createElement(SkillDeck, {
        state: makeState({
          players: players6,
          self: players6[0],
          privateRole: makeRole('assassin'),
          dayNumber: 1,
        }),
        armedCardKey: null,
        onPressCard: () => {},
      })
    );
    assert.equal(deckHtml.includes('Night 1 Truce'), true);

    // Verify GameViewportShell works cleanly without mobileRosterSlot
    const shellHtml = renderToStaticMarkup(
      React.createElement(GameViewportShell, {
        header: React.createElement('div', null, 'HEADER'),
        mobileNarratorSlot: React.createElement('div', null, 'NARRATOR'),
        mobileNoticeOverlaySlot: React.createElement(NoticeOverlayLayer, {
          notices: [{ id: 'a1', tone: 'brass', text: 'Overlay notice' }],
        }),
        mobileSkillDeckSlot: React.createElement('div', null, 'CENTER_DECK'),
        mobileFullRosterSlot: React.createElement('div', null, 'FULL_ROSTER'),
        mobileFocus: 'story',
        hasFullScreenContent: false,
        desktopMainSlot: React.createElement('div', null, 'DESKTOP_MAIN'),
        desktopSidebarSlot: React.createElement('div', null, 'DESKTOP_SIDEBAR'),
        bottomDock: React.createElement('div', null, 'DOCK'),
      })
    );
    assert.equal(shellHtml.includes('CENTER_DECK'), true);
    assert.equal(shellHtml.includes('data-notice-overlay-layer="true"'), true);

    // GamePage.tsx Stage C wiring + removed Open My Role button in ROLE_ASSIGNMENT + preserved invariants
    const gamePageSrc = fs.readFileSync('src/pages/GamePage.tsx', 'utf8');
    assert.equal(gamePageSrc.includes('Open My Role'), false, 'Redundant ROLE_ASSIGNMENT button must be removed');
    assert.equal(gamePageSrc.includes('Open Sealed Role Card'), true, 'ROLE_BRIEFING card flow must remain intact');
    assert.equal(gamePageSrc.includes('mobileRosterSlot={undefined}'), true);
    assert.equal(gamePageSrc.includes('mobileNoticeOverlaySlot={mobileNoticeOverlaySlot}'), true);
    assert.equal(gamePageSrc.includes('<TargetSelectionOverlay'), true);
  });
}
