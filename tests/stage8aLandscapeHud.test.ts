import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { JSDOM } from 'jsdom';
import type { AvatarId, ClientGameState, GamePhase, PublicPlayer } from '../shared/types.ts';
import { createDefaultSettings, ROLE_REGISTRY } from '../game/roles/roleRegistry.ts';
import { detectLandscapeHudMode } from '../src/components/three/landscapeHudLayout.ts';
import { LandscapeTopBar } from '../src/components/three/LandscapeTopBar.tsx';
import { LandscapeNarratorBanner } from '../src/components/three/LandscapeNarratorBanner.tsx';
import { LandscapeCardDeck } from '../src/components/three/LandscapeCardDeck.tsx';
import { LandscapeChatDrawer } from '../src/components/three/LandscapeChatDrawer.tsx';
import { LandscapePlayersDrawer } from '../src/components/three/LandscapePlayersDrawer.tsx';
import { LandscapeSettingsDrawer } from '../src/components/three/LandscapeSettingsDrawer.tsx';
import { VirtualJoystick } from '../src/components/three/VirtualJoystick.tsx';
import { Game3DPage } from '../src/pages/Game3DPage.tsx';

type TestFn = (name: string, fn: () => void | Promise<void>) => void;

const AVATARS: AvatarId[] = ['lantern', 'mask', 'raven', 'hourglass', 'key', 'quill', 'mirror', 'crown'];

function makePlayers(count: number): PublicPlayer[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `p-${idx + 1}`,
    name: `Guest ${idx + 1}`,
    avatar: AVATARS[idx % AVATARS.length],
    isHost: idx === 0,
    isReady: idx % 2 === 0,
    isAlive: idx !== count - 1,
    isConnected: true,
    seatIndex: idx,
    joinedAt: 1_000 + idx,
  }));
}

function make3DState(overrides: Partial<ClientGameState> = {}): ClientGameState {
  const players = overrides.players ?? makePlayers(8);
  return {
    roomCode: 'M8AHUD',
    roomId: 'room-stage8a-1',
    phase: 'NIGHT_ACTIONS',
    dayNumber: 2,
    revision: 7,
    serverTime: 200_000,
    phaseStartedAt: 190_000,
    phaseDeadlineAt: 245_000,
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
      id: 'nar-8a',
      type: 'system',
      dayNumber: 2,
      phase: 'NIGHT_ACTIONS',
      title: 'Night Falls on the Manor',
      lines: [
        'Footsteps echo along the upper gallery while lanterns dim.',
        'Choose your midnight action before the bell strikes dawn.',
      ],
      scene: 'manor_night',
      timestamp: 199_000,
    },
    narratorHistory: [],
    privateRole: {
      roleId: 'detective',
      roleName: ROLE_REGISTRY.detective.name,
      faction: 'crew',
      description: ROLE_REGISTRY.detective.description,
      abilityName: ROLE_REGISTRY.detective.abilityName,
      abilityDescription: ROLE_REGISTRY.detective.abilityDescription,
      winCondition: ROLE_REGISTRY.detective.winCondition,
      specialInstructions: ROLE_REGISTRY.detective.specialInstructions,
    },
    activePrompt: {
      promptId: 'prompt-8a',
      nightNumber: 2,
      actionType: 'role_ability',
      roleId: 'detective',
      title: 'Investigate Guest',
      instruction: 'Select a living guest to inspect tonight.',
      deadlineAt: 245_000,
      eligibleTargets: players.slice(1, 5).map((p) => ({
        id: p.id,
        name: p.name,
        avatar: p.avatar,
      })),
      requiresTarget: true,
      allowsSkip: true,
      submitted: false,
    },
    privateEvents: [
      {
        id: 'ev-8a',
        type: 'investigation',
        title: 'Night 1 Ledger',
        message: 'Guest 3 was seen near the East Corridor.',
        timestamp: 150_000,
        nightNumber: 1,
      },
    ],
    voteStatus: null,
    allowedChatChannels: ['public'],
    chat: {
      lobby: [],
      public: [
        {
          id: 'm-pub-1',
          channel: 'public',
          senderId: 'p-2',
          senderName: 'Guest 2',
          senderAvatar: 'mask',
          body: 'Did anyone inspect the conservatory?',
          timestamp: 195_000,
        },
      ],
      imposter: [],
      ghost: [],
    },
    victory: null,
    isQaBotMatch: false,
    hasNightActionPending: true,
    ...overrides,
  };
}

function makeGameProps(
  state: ClientGameState,
  extra: Partial<React.ComponentProps<typeof Game3DPage>> = {}
): React.ComponentProps<typeof Game3DPage> {
  return {
    state,
    connectionStatus: 'connected',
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
    layoutOverride: 'landscape',
    ...extra,
  };
}

function assertMin44pxButtons(html: string, label: string): void {
  const buttons = html.match(/<button\b[^>]*>/g) ?? [];
  assert.ok(buttons.length > 0, `${label}: expected at least one button`);
  for (const tag of buttons) {
    if (tag.includes('data-card-drag="true"')) continue;
    const pxMatch = tag.match(/(?:min-h|h)-\[(\d+)px\]/);
    const pxHeight = pxMatch ? Number.parseInt(pxMatch[1], 10) : 0;
    const ok =
      pxHeight >= 44 ||
      tag.includes('h-11') ||
      tag.includes('min-h-11') ||
      tag.includes('h-12') ||
      tag.includes('min-h-12');
    assert.equal(ok, true, `${label}: button missing >=44px touch height -> ${tag}`);
  }
}

export function registerStage8aLandscapeHudTests(test: TestFn): void {
  test('Stage 8A: Landscape HUD detection across phone 20:9/16:9, tablet 4:3, portrait, desktop, and SSR', () => {
    assert.equal(detectLandscapeHudMode({ width: 0, height: 0, coarsePointer: true }), false);
    assert.equal(detectLandscapeHudMode({ width: 844, height: 390, coarsePointer: true }), true);
    assert.equal(detectLandscapeHudMode({ width: 640, height: 360, coarsePointer: false }), true);
    assert.equal(detectLandscapeHudMode({ width: 915, height: 412, coarsePointer: true }), true);
    assert.equal(detectLandscapeHudMode({ width: 1024, height: 768, coarsePointer: true }), true);
    assert.equal(detectLandscapeHudMode({ width: 390, height: 844, coarsePointer: true }), false);
    assert.equal(detectLandscapeHudMode({ width: 768, height: 1024, coarsePointer: true }), false);
    assert.equal(detectLandscapeHudMode({ width: 1280, height: 720, coarsePointer: false }), false);
    assert.equal(detectLandscapeHudMode({ width: 1280, height: 720, coarsePointer: false, layoutOverride: 'landscape' }), true);
    assert.equal(detectLandscapeHudMode({ width: 844, height: 390, coarsePointer: true, layoutOverride: 'desktop' }), false);
  });

  test('Stage 8A: Landscape HUD shell uses fixed 100dvh overflow-hidden, top bar, collapsed deck, and joystick clearance', () => {
    const state = make3DState();
    const html = renderToStaticMarkup(React.createElement(Game3DPage, makeGameProps(state)));

    assert.equal(html.includes('data-landscape-hud="true"'), true);
    assert.equal(html.includes('h-[100dvh] w-full overflow-hidden'), true);
    assert.equal(html.includes('data-landscape-top-bar="true"'), true);
    assert.equal(html.includes('data-landscape-narrator-bar="true"'), true);
    assert.equal(html.includes('data-landscape-deck-trigger="true"'), true);
    assert.equal(html.includes('data-landscape-deck-spread="true"'), false);
    assert.equal(html.includes('data-landscape-chat-drawer="true"'), false);
    assert.equal(html.includes('data-landscape-players-drawer="true"'), false);
    assert.equal(html.includes('data-landscape-settings-drawer="true"'), false);

    // During active walking phases (e.g., NIGHT_INTRO), joystick sits cleanly at bottom-left while deck moves to bottom-right
    const walkState = make3DState({ phase: 'NIGHT_INTRO', activePrompt: null, hasNightActionPending: false });
    const walkHtml = renderToStaticMarkup(React.createElement(Game3DPage, makeGameProps(walkState)));
    assert.equal(walkHtml.includes('data-joystick-bottom="16"'), true);
    assert.equal(walkHtml.includes('data-landscape-deck-trigger="true"'), true);
    assertMin44pxButtons(html, 'Game3DPage landscape HUD');
    assertMin44pxButtons(walkHtml, 'Game3DPage walking landscape HUD');
  });

  test('Stage 8A: LandscapeTopBar & NarratorBanner touch targets, timers, host controls, and multi-line toggle', () => {
    const topHtml = renderToStaticMarkup(
      React.createElement(LandscapeTopBar, {
        roomCode: 'TOP8A',
        phaseLabel: 'Voting',
        dayNumber: 3,
        remainingMs: 32_000,
        isPaused: false,
        isDisplayMode: false,
        connectionStatus: 'connected',
        canAdvance: true,
        advancing: false,
        onAdvance: () => {},
        canPause: true,
        onPause: () => {},
        aliveCount: 7,
        totalCount: 8,
        playersOpen: false,
        onTogglePlayers: () => {},
        chatOpen: false,
        unreadChatCount: 3,
        onToggleChat: () => {},
        settingsOpen: false,
        onToggleSettings: () => {},
      })
    );
    assert.equal(topHtml.includes('Voting'), true);
    assert.equal(topHtml.includes('Day 3'), true);
    assert.equal(topHtml.includes('0:32'), true);
    assert.equal(topHtml.includes('7/8'), true);
    assert.equal(topHtml.includes('Next'), true);
    assert.equal(topHtml.includes('3'), true);
    assertMin44pxButtons(topHtml, 'LandscapeTopBar');

    const narHtml = renderToStaticMarkup(
      React.createElement(LandscapeNarratorBanner, {
        event: make3DState().narrator,
        captionsEnabled: true,
        isPaused: false,
      })
    );
    assert.equal(narHtml.includes('Night Falls on the Manor'), true);
    assert.equal(narHtml.includes('Footsteps echo along the upper gallery'), true);
    assertMin44pxButtons(narHtml, 'LandscapeNarratorBanner');
  });

  test('Stage 8A: LandscapeCardDeck supports collapsed trigger, spread hand, non-target Confirm, and Vote Abstain', () => {
    const state = make3DState();
    const collapsedHtml = renderToStaticMarkup(
      React.createElement(LandscapeCardDeck, {
        state,
        expanded: false,
        onToggleExpanded: () => {},
        cards: [
          {
            key: 'role:detective',
            archetype: 'active_reusable',
            kind: 'primary',
            title: 'Investigate Guest',
            subtitle: 'Check affiliation',
            badgeText: 'Target',
            requiresTarget: true,
            disabled: false,
            armed: false,
            confirmed: false,
          },
          {
            key: 'utility:notes',
            archetype: 'objective',
            kind: 'notes',
            title: 'Notes',
            subtitle: '1 log',
            badgeText: 'Log',
            requiresTarget: false,
            disabled: false,
            armed: false,
            confirmed: false,
          },
        ],
        armedCardKey: null,
        pendingSkipConfirm: false,
        pendingAbstainConfirm: false,
        submissionClosed: false,
        submitting: false,
        remainingMs: 40_000,
        onPressCard: () => {},
        onConfirmSkipTonight: async () => true,
        onCancelSkipConfirm: () => {},
        onConfirmAbstain: async () => true,
        onCancelAbstainConfirm: () => {},
      })
    );
    assert.equal(collapsedHtml.includes('data-landscape-deck-trigger="true"'), true);
    assert.equal(collapsedHtml.includes('2 Cards'), true);
    assert.equal(collapsedHtml.includes('Action Ready'), true);

    const spreadHtml = renderToStaticMarkup(
      React.createElement(LandscapeCardDeck, {
        state: make3DState({ phase: 'VOTING' }),
        expanded: true,
        onToggleExpanded: () => {},
        cards: [
          {
            key: 'abstain',
            archetype: 'vote',
            kind: 'abstain',
            title: 'Abstain',
            subtitle: 'Hold ballot',
            badgeText: 'No Target',
            requiresTarget: false,
            disabled: false,
            armed: true,
            confirmed: false,
          },
          {
            key: 'skip',
            archetype: 'skip',
            kind: 'skip',
            title: 'Skip Night',
            subtitle: 'Rest safely',
            badgeText: 'Optional',
            requiresTarget: false,
            disabled: false,
            armed: false,
            confirmed: false,
          },
        ],
        armedCardKey: 'abstain',
        pendingSkipConfirm: false,
        pendingAbstainConfirm: true,
        submissionClosed: false,
        submitting: false,
        remainingMs: null,
        onPressCard: () => {},
        onConfirmSkipTonight: async () => true,
        onCancelSkipConfirm: () => {},
        onConfirmAbstain: async () => true,
        onCancelAbstainConfirm: () => {},
      })
    );
    assert.equal(spreadHtml.includes('data-landscape-deck-spread="true"'), true);
    assert.equal(spreadHtml.includes('data-landscape-inline-confirm="true"'), true);
    assert.equal(spreadHtml.includes('Confirm Abstain'), true);
    assert.equal(spreadHtml.includes('Seal abstention?'), true);
    assertMin44pxButtons(spreadHtml, 'LandscapeCardDeck');
  });

  test('Stage 8A: LandscapeDrawers preserve privacy, internal scroll, and >=44px controls', () => {
    const state = make3DState();
    const chatHtml = renderToStaticMarkup(
      React.createElement(LandscapeChatDrawer, {
        open: true,
        onClose: () => {},
        allowedChannels: ['public'],
        chat: state.chat,
        phase: state.phase,
        self: state.self,
        isPaused: false,
        isDisplayMode: false,
        onSend: async () => {},
      })
    );
    assert.equal(chatHtml.includes('data-landscape-chat-drawer="true"'), true);
    assert.equal(chatHtml.includes('Did anyone inspect the conservatory?'), true);
    assert.equal(chatHtml.includes('Imposter'), false);
    assertMin44pxButtons(chatHtml, 'LandscapeChatDrawer');

    const playersHtml = renderToStaticMarkup(
      React.createElement(LandscapePlayersDrawer, {
        open: true,
        onClose: () => {},
        players: state.players,
        self: state.self,
        aliveCount: 7,
        isHost: true,
        isDisplayMode: false,
        onTransferHost: async () => {},
      })
    );
    assert.equal(playersHtml.includes('data-landscape-players-drawer="true"'), true);
    assert.equal(playersHtml.includes('Guest 1'), true);
    assert.equal(playersHtml.includes('overflow-y-auto'), true);
    assertMin44pxButtons(playersHtml, 'LandscapePlayersDrawer');

    const settingsHtml = renderToStaticMarkup(
      React.createElement(LandscapeSettingsDrawer, {
        open: true,
        onClose: () => {},
        isDisplayMode: false,
        isHost: true,
        canEndMatch: true,
        endingMatch: false,
        muted: false,
        onToggleMute: () => {},
        captionsEnabled: true,
        onToggleCaptions: () => {},
        textSpeed: 'normal',
        onChangeTextSpeed: () => {},
        onEndMatch: () => {},
        onLeave: () => {},
      })
    );
    assert.equal(settingsHtml.includes('data-landscape-settings-drawer="true"'), true);
    assert.equal(settingsHtml.includes('End Match'), true);
    assert.equal(settingsHtml.includes('Leave'), true);
    assertMin44pxButtons(settingsHtml, 'LandscapeSettingsDrawer');
  });

  test('Stage 8A: Display Mode landscape isolation removes private cards, chat, players, target modals, and joystick', () => {
    const dispState = make3DState({
      isDisplayMode: true,
      self: null,
      privateRole: null,
      activePrompt: null,
      privateEvents: [],
      allowedChatChannels: ['public'],
    });
    const html = renderToStaticMarkup(React.createElement(Game3DPage, makeGameProps(dispState)));

    assert.equal(html.includes('data-landscape-display-bar="true"'), true);
    assert.equal(html.includes('Exit Display'), true);
    assert.equal(html.includes('data-landscape-deck-trigger="true"'), false);
    assert.equal(html.includes('data-landscape-chat-drawer="true"'), false);
    assert.equal(html.includes('data-landscape-players-drawer="true"'), false);
    assert.equal(html.includes('data-virtual-joystick="true"'), false);
    assert.equal(html.includes('Investigate Guest'), false);
    assertMin44pxButtons(html, 'Display Mode landscape HUD');
  });

  test('Stage 8A: Interactive JSDOM mount toggles spread deck, right-edge drawers, Role/Notes overlays, and Submit action', async () => {
    const dom = new JSDOM('<!doctype html><html><body><div id="app"></div></body></html>', {
      url: 'http://localhost/',
    });
    const prevWindow = globalThis.window;
    const prevDocument = globalThis.document;
    const prevMatchMedia = globalThis.window?.matchMedia;
    const prevActEnv = (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT;
    const prevRaf = (globalThis as { requestAnimationFrame?: typeof requestAnimationFrame }).requestAnimationFrame;
    const prevCancelRaf = (globalThis as { cancelAnimationFrame?: typeof cancelAnimationFrame }).cancelAnimationFrame;

    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    (globalThis as unknown as Record<string, unknown>).window = dom.window;
    (globalThis as unknown as Record<string, unknown>).document = dom.window.document;
    (globalThis as unknown as Record<string, unknown>).requestAnimationFrame = (cb: FrameRequestCallback) =>
      setTimeout(() => cb(Date.now()), 0) as unknown as number;
    (globalThis as unknown as Record<string, unknown>).cancelAnimationFrame = (id: number) =>
      clearTimeout(id as unknown as ReturnType<typeof setTimeout>);
    Object.defineProperty(dom.window, 'innerWidth', { value: 932, configurable: true });
    Object.defineProperty(dom.window, 'innerHeight', { value: 430, configurable: true });
    (dom.window as unknown as { matchMedia: (q: string) => unknown }).matchMedia = (q: string) => ({
      matches: q.includes('pointer: coarse'),
      media: q,
      addEventListener: () => {},
      removeEventListener: () => {},
    });

    const mount = dom.window.document.getElementById('app')!;
    const root = createRoot(mount);
    const submitted: Array<{ promptId: string; targetId: string | null; skip?: boolean }> = [];
    const state = make3DState();

    try {
      await act(async () => {
        root.render(
          React.createElement(
            Game3DPage,
            makeGameProps(state, {
              layoutOverride: undefined, // Test real coarse-pointer landscape detection!
              onSubmitAction: async (promptId, targetId, _msg, skip) => {
                submitted.push({ promptId, targetId, skip });
              },
            })
          )
        );
      });

      assert.ok(mount.querySelector('[data-landscape-hud="true"]'), 'Must auto-detect phone landscape HUD');
      assert.ok(mount.querySelector('[data-landscape-deck-trigger="true"]'), 'Deck starts collapsed');
      assert.equal(mount.querySelector('[data-landscape-deck-spread="true"]'), null);

      // 1. Expand deck
      const trigger = mount.querySelector('[data-landscape-deck-trigger="true"]') as HTMLButtonElement;
      await act(async () => {
        trigger.click();
      });
      assert.ok(mount.querySelector('[data-landscape-deck-spread="true"]'), 'Deck spreads open on tap');

      // 2. Toggle Chat drawer -> opens right-edge drawer; opening Players drawer closes Chat mutually exclusively
      const buttons = Array.from(mount.querySelectorAll('button'));
      const chatBtn = buttons.find((b) => b.textContent?.includes('Chat'))!;
      await act(async () => {
        chatBtn.click();
      });
      assert.ok(mount.querySelector('[data-landscape-chat-drawer="true"]'), 'Chat drawer opened');
      assert.equal(mount.querySelector('[data-landscape-players-drawer="true"]'), null);

      const playersBtn = mount.querySelector('[data-landscape-players-trigger="true"]') as HTMLButtonElement;
      assert.ok(playersBtn, 'Players trigger button exists');
      await act(async () => {
        playersBtn.click();
      });
      assert.ok(mount.querySelector('[data-landscape-players-drawer="true"]'), 'Players drawer opened');
      assert.equal(mount.querySelector('[data-landscape-chat-drawer="true"]'), null, 'Chat closed when Players opened');

      // 3. Ensure deck is expanded and click Skip Tonight -> inline confirm -> submits action
      if (!mount.querySelector('[data-landscape-deck-spread="true"]')) {
        await act(async () => {
          (mount.querySelector('[data-landscape-deck-trigger="true"]') as HTMLButtonElement).click();
        });
      }
      const skipCardBtn = Array.from(mount.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Skip Tonight')
      )!;
      assert.ok(skipCardBtn, 'Skip Tonight card exists inside spread deck');
      await act(async () => {
        skipCardBtn.click();
      });
      assert.ok(mount.querySelector('[data-landscape-inline-confirm="true"]'), 'Inline skip confirm appears');
      const confirmSkipBtn = Array.from(mount.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Confirm Skip')
      )!;
      await act(async () => {
        confirmSkipBtn.click();
      });
      assert.equal(submitted.length, 1);
      assert.equal(submitted[0].skip, true);

      // 4. Unmount cleanly
      await act(async () => {
        root.unmount();
      });
    } finally {
      if (prevActEnv !== undefined) {
        (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = prevActEnv;
      } else {
        delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT;
      }
      if (prevRaf !== undefined) {
        (globalThis as unknown as Record<string, unknown>).requestAnimationFrame = prevRaf;
      } else {
        delete (globalThis as unknown as Record<string, unknown>).requestAnimationFrame;
      }
      if (prevCancelRaf !== undefined) {
        (globalThis as unknown as Record<string, unknown>).cancelAnimationFrame = prevCancelRaf;
      } else {
        delete (globalThis as unknown as Record<string, unknown>).cancelAnimationFrame;
      }
      if (prevWindow !== undefined) {
        (globalThis as unknown as Record<string, unknown>).window = prevWindow;
      } else {
        delete (globalThis as unknown as Record<string, unknown>).window;
      }
      if (prevDocument !== undefined) {
        (globalThis as unknown as Record<string, unknown>).document = prevDocument;
      } else {
        delete (globalThis as unknown as Record<string, unknown>).document;
      }
      if (prevMatchMedia && prevWindow) {
        prevWindow.matchMedia = prevMatchMedia;
      }
      dom.window.close();
    }
  });

  test('Stage 8A: Zero backdrop-blur, zero animate-pulse, VirtualJoystick bottom offset, and 2D mode untouched', () => {
    const stage8aFiles = [
      'src/components/three/landscapeHudLayout.ts',
      'src/components/three/LandscapeTopBar.tsx',
      'src/components/three/LandscapeNarratorBanner.tsx',
      'src/components/three/LandscapeCardDeck.tsx',
      'src/components/three/LandscapeChatDrawer.tsx',
      'src/components/three/LandscapePlayersDrawer.tsx',
      'src/components/three/LandscapeSettingsDrawer.tsx',
      'src/components/three/LandscapeOrientationGate.tsx',
    ];
    for (const file of stage8aFiles) {
      const src = fs.readFileSync(file, 'utf8');
      assert.equal(src.includes('backdrop-blur'), false, `${file} must not use backdrop-blur`);
      assert.equal(src.includes('backdrop-filter'), false, `${file} must not use backdrop-filter`);
      assert.equal(src.includes('animate-pulse'), false, `${file} must not use animate-pulse`);
    }

    const joyHtml = renderToStaticMarkup(
      React.createElement(VirtualJoystick, {
        active: true,
        onMove: () => {},
        bottomOffsetPx: 104,
        allowWide: true,
      })
    );
    assert.equal(joyHtml.includes('data-virtual-joystick="true"'), true);
    assert.equal(joyHtml.includes('data-joystick-bottom="104"'), true);
    assert.equal(joyHtml.includes('lg:hidden'), false);

    // 2D pages never import 3D Stage 8A HUD components
    const game2d = fs.readFileSync('src/pages/GamePage.tsx', 'utf8');
    const lobby2d = fs.readFileSync('src/pages/LobbyPage.tsx', 'utf8');
    assert.equal(game2d.includes('LandscapeTopBar'), false);
    assert.equal(game2d.includes('LandscapeCardDeck'), false);
    assert.equal(lobby2d.includes('LandscapeTopBar'), false);
  });
}
