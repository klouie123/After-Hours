import assert from 'node:assert/strict';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { JSDOM } from 'jsdom';
import type { AvatarId, ClientGameState, GamePhase, PublicPlayer } from '../shared/types.ts';
import { createDefaultSettings } from '../game/roles/roleRegistry.ts';
import { Game3DPage } from '../src/pages/Game3DPage.tsx';

type TestFn = (name: string, fn: () => void | Promise<void>) => void;

const AVATARS: AvatarId[] = ['lantern', 'mask', 'raven', 'hourglass', 'key', 'quill'];

function makePlayers(count = 6): PublicPlayer[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `p-${idx + 1}`,
    name: `Guest ${idx + 1}`,
    avatar: AVATARS[idx % AVATARS.length],
    isHost: idx === 0,
    isReady: false,
    briefingReady: false,
    isAlive: true,
    isConnected: true,
    seatIndex: idx,
    joinedAt: 1_000 + idx,
  }));
}

function makeState(overrides: Partial<ClientGameState> = {}): ClientGameState {
  const players = overrides.players ?? makePlayers(6);
  return {
    roomCode: 'P3D404',
    roomId: 'room-privacy-3d',
    phase: 'DISCUSSION',
    dayNumber: 1,
    revision: 1,
    serverTime: 100_000,
    phaseStartedAt: 95_000,
    phaseDeadlineAt: null,
    isDisplayMode: false,
    settings: {
      ...createDefaultSettings(6, { gameMode: '3d' }),
      audioEnabled: false,
      narratorTextSpeed: 'instant',
    },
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
      id: 'nar-priv-1',
      type: 'system',
      dayNumber: 1,
      phase: overrides.phase ?? 'DISCUSSION',
      title: 'Council Chamber',
      lines: ['Keep your identity hidden.'],
      scene: 'manor_night',
      timestamp: 99_000,
    },
    narratorHistory: [],
    privateRole: {
      roleId: 'detective',
      roleName: 'SECRET_ROLE_DETECTIVE',
      faction: 'crew',
      description: 'SECRET_DESC_INSPECT_GUESTS',
      abilityName: 'SECRET_ABILITY_INVESTIGATE',
      abilityDescription: 'SECRET_ABILITY_DESC_REVEAL_FACTION',
      winCondition: 'SECRET_WIN_ELIMINATE_IMPOSTERS',
      specialInstructions: 'SECRET_INSTR_ONE_TARGET',
    },
    activePrompt: null,
    privateEvents: [],
    voteStatus: null,
    allowedChatChannels: ['public'],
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

function makeProps(
  state: ClientGameState,
  overrides: Partial<React.ComponentProps<typeof Game3DPage>> = {}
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
    onSaveArchive: async () => true,
    isSignedIn: false,
    ...overrides,
  };
}

async function withMountedDom(
  fn: (ctx: {
    dom: JSDOM;
    container: HTMLDivElement;
    root: Root;
    render: (props: React.ComponentProps<typeof Game3DPage>) => Promise<void>;
    click: (el: Element | null) => Promise<void>;
    setHidden: (hidden: boolean) => Promise<void>;
  }) => Promise<void>
): Promise<void> {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', {
    url: 'http://localhost:3000/',
    pretendToBeVisual: true,
  });
  const win = dom.window;

  // Stub browser APIs not implemented in jsdom
  Object.defineProperty(win, 'matchMedia', {
    configurable: true,
    value: () => ({
      matches: false,
      media: '',
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
  class MockResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  (win as unknown as { ResizeObserver: typeof MockResizeObserver }).ResizeObserver = MockResizeObserver;
  win.HTMLElement.prototype.scrollIntoView = () => {};
  win.HTMLCanvasElement.prototype.getContext = () => null;
  let hiddenValue = false;
  Object.defineProperty(win.document, 'hidden', {
    configurable: true,
    get: () => hiddenValue,
  });
  // React 19 checks `'oninput' in document` for modern input event support (avoids legacy IE attachEvent fallback)
  if (!('oninput' in win.document)) {
    Object.defineProperty(win.document, 'oninput', {
      configurable: true,
      writable: true,
      value: null,
    });
  }

  const saved = new Map<string, PropertyDescriptor | undefined>();
  const globalsToPatch: Array<[string, unknown]> = [
    ['IS_REACT_ACT_ENVIRONMENT', true],
    ['window', win],
    ['document', win.document],
    ['navigator', win.navigator],
    ['HTMLElement', win.HTMLElement],
    ['HTMLInputElement', win.HTMLInputElement],
    ['HTMLTextAreaElement', win.HTMLTextAreaElement],
    ['HTMLCanvasElement', win.HTMLCanvasElement],
    ['Element', win.Element],
    ['Node', win.Node],
    ['Event', win.Event],
    ['MouseEvent', win.MouseEvent],
    ['KeyboardEvent', win.KeyboardEvent],
    ['FocusEvent', win.FocusEvent],
    ['CustomEvent', win.CustomEvent],
    ['ResizeObserver', MockResizeObserver],
    ['requestAnimationFrame', win.requestAnimationFrame.bind(win)],
    ['cancelAnimationFrame', win.cancelAnimationFrame.bind(win)],
  ];
  for (const [key, value] of globalsToPatch) {
    saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value,
    });
  }

  const container = win.document.createElement('div');
  win.document.body.appendChild(container);
  const root = createRoot(container);

  try {
    await fn({
      dom,
      container,
      root,
      render: async (props) => {
        await act(async () => {
          root.render(React.createElement(Game3DPage, props));
        });
      },
      click: async (el) => {
        assert.ok(el, 'Expected clickable element to exist');
        await act(async () => {
          el.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
        });
      },
      setHidden: async (hidden) => {
        hiddenValue = hidden;
        await act(async () => {
          win.document.dispatchEvent(new win.Event('visibilitychange'));
        });
      },
    });
  } finally {
    await act(async () => {
      root.unmount();
    });
    dom.window.close();
    for (const [key, desc] of saved.entries()) {
      if (desc) {
        Object.defineProperty(globalThis, key, desc);
      } else {
        delete (globalThis as Record<string, unknown>)[key];
      }
    }
  }
}

function findButtonByText(root: ParentNode, text: string): HTMLButtonElement | null {
  const buttons = Array.from(root.querySelectorAll('button'));
  return buttons.find((b) => b.textContent?.trim().includes(text)) ?? null;
}

function findMobileDockButton(root: ParentNode, label: string): HTMLButtonElement | null {
  const nav = root.querySelector('nav[aria-label="Primary game navigation"]');
  if (!nav) return null;
  return findButtonByText(nav, label);
}

export function registerStage4PrivacyLifecycleTests(test: TestFn): void {
  test('Stage 4 Privacy (1): Revealed role conceals when document.hidden becomes true (visibilitychange)', async () => {
    await withMountedDom(async ({ container, render, click, setHidden }) => {
      await render(makeProps(makeState({ phase: 'NIGHT_ACTIONS' })));

      // Concealed by default before any interaction
      assert.equal(container.textContent?.includes('SECRET_ROLE_DETECTIVE'), false);

      // Open desktop My Role tab and reveal
      await click(findButtonByText(container, 'My Role'));
      assert.equal(container.textContent?.includes('SECRET_ROLE_DETECTIVE'), false);
      await click(findButtonByText(container, 'Reveal My Role'));
      assert.equal(container.textContent?.includes('SECRET_ROLE_DETECTIVE'), true);
      assert.equal(container.textContent?.includes('SECRET_DESC_INSPECT_GUESTS'), true);

      // Backgrounding the document must conceal the revealed role immediately
      await setHidden(true);
      assert.equal(container.textContent?.includes('SECRET_ROLE_DETECTIVE'), false);
      assert.equal(container.textContent?.includes('SECRET_DESC_INSPECT_GUESTS'), false);
      assert.ok(findButtonByText(container, 'Reveal My Role'));
    });
  });

  test('Stage 4 Privacy (2): Transitioning to VOTING conceals revealed role and closes all private overlays', async () => {
    await withMountedDom(async ({ container, render, click }) => {
      await render(makeProps(makeState({ phase: 'DISCUSSION' })));

      // Reveal role via mobile Role overlay (shares isRoleRevealed with desktop My Role)
      await click(findMobileDockButton(container, 'Role'));
      assert.ok(container.querySelector('[role="dialog"][aria-label="Private identity card"]'));
      await click(findButtonByText(container, 'Reveal My Role'));
      assert.equal(container.textContent?.includes('SECRET_ROLE_DETECTIVE'), true);

      // Transition DISCUSSION -> VOTING
      await render(
        makeProps(
          makeState({
            phase: 'VOTING',
            voteStatus: {
              votingOpen: true,
              myVoteTargetId: null,
              hasVoted: false,
              votesCastCount: 0,
              eligibleVotersCount: 6,
              voteWeight: 1,
            },
          })
        )
      );

      assert.equal(container.querySelector('[role="dialog"][aria-label="Private identity card"]'), null);
      assert.equal(container.querySelector('[data-chat-sheet-open="true"]'), null);
      assert.equal(container.querySelector('[role="dialog"][aria-label^="Guest dossier:"]'), null);
      assert.equal(container.textContent?.includes('SECRET_ROLE_DETECTIVE'), false);
      assert.equal(findMobileDockButton(container, 'Story')?.getAttribute('aria-current'), 'page');
    });
  });

  test('Stage 4 Privacy (3): Transitioning to VOTING still conceals role and closes chat/player/role overlays when an input has focus', async () => {
    await withMountedDom(async ({ dom, container, render, click }) => {
      await render(makeProps(makeState({ phase: 'DISCUSSION' })));

      // 1) Reveal role in desktop My Role tab
      await click(findButtonByText(container, 'My Role'));
      await click(findButtonByText(container, 'Reveal My Role'));
      assert.equal(container.textContent?.includes('SECRET_ROLE_DETECTIVE'), true);

      // 2) Open mobile Chat overlay and focus its text input so isTyping would be TRUE
      await click(findMobileDockButton(container, 'Chat'));
      const chatSheetBefore = container.querySelector('[data-chat-sheet-open="true"]');
      assert.ok(chatSheetBefore, 'Expected mobile ChatBottomSheet to be open');
      const chatInput = chatSheetBefore.querySelector('input, textarea') as HTMLInputElement | HTMLTextAreaElement | null;
      assert.ok(chatInput, 'Expected text input inside ChatBottomSheet');
      await act(async () => {
        chatInput.focus();
      });
      assert.equal(dom.window.document.activeElement, chatInput);

      // 3) Re-render with phase VOTING while chat input retains focus
      await render(
        makeProps(
          makeState({
            phase: 'VOTING',
            voteStatus: {
              votingOpen: true,
              myVoteTargetId: null,
              hasVoted: false,
              votesCastCount: 0,
              eligibleVotersCount: 6,
              voteWeight: 1,
            },
          })
        )
      );

      // Every privacy reset must have executed regardless of focused input
      assert.equal(container.querySelector('[data-chat-sheet-open="true"]'), null);
      assert.equal(container.querySelector('[role="dialog"][aria-label="Private identity card"]'), null);
      assert.equal(container.querySelector('[role="dialog"][aria-label^="Guest dossier:"]'), null);
      assert.equal(container.textContent?.includes('SECRET_ROLE_DETECTIVE'), false);
      assert.equal(findMobileDockButton(container, 'Story')?.getAttribute('aria-current'), 'page');
    });
  });

  test('Stage 4 Privacy (4): Transitioning to ROLE_BRIEFING with focused textarea (and simultaneous pause change) resets flip card and overlays while keeping desktop inline briefing visible', async () => {
    await withMountedDom(async ({ dom, container, render, click }) => {
      await render(
        makeProps(
          makeState({
            phase: 'ROLE_ASSIGNMENT',
            dayNumber: 0,
            pause: {
              isPaused: true,
              pausedAt: 100_000,
              pausedByPlayerId: 'p-1',
              pausedByName: 'Guest 1',
              pausedFromPhase: 'ROLE_ASSIGNMENT',
              pausedRemainingMs: 10_000,
              pauseVersion: 1,
              canResume: true,
              initiatorConnected: true,
            },
          })
        )
      );

      // Reveal role on desktop My Role card and open Players tab + mobile PlayerDetailOverlay
      await click(findButtonByText(container, 'My Role'));
      await click(findButtonByText(container, 'Reveal My Role'));
      assert.equal(container.textContent?.includes('SECRET_ROLE_DETECTIVE'), true);

      await click(findMobileDockButton(container, 'Players'));
      assert.equal(findMobileDockButton(container, 'Players')?.getAttribute('aria-current'), 'page');

      // Attach and focus an explicit textarea to simulate typing in any textarea during transition
      const textarea = dom.window.document.createElement('textarea');
      dom.window.document.body.appendChild(textarea);
      await act(async () => {
        textarea.focus();
      });
      assert.equal(dom.window.document.activeElement instanceof dom.window.HTMLTextAreaElement, true);

      // Simultaneously change pause (true -> false) AND phase (ROLE_ASSIGNMENT -> ROLE_BRIEFING)
      await render(
        makeProps(
          makeState({
            phase: 'ROLE_BRIEFING',
            dayNumber: 0,
            pause: {
              isPaused: false,
              pausedAt: null,
              pausedByPlayerId: null,
              pausedByName: null,
              pausedFromPhase: null,
              pausedRemainingMs: null,
              pauseVersion: 2,
              canResume: false,
              initiatorConnected: false,
            },
          })
        )
      );

      textarea.remove();

      // Mobile dock returns to Story and overlays are closed
      assert.equal(findMobileDockButton(container, 'Story')?.getAttribute('aria-current'), 'page');
      assert.equal(container.querySelector('[role="dialog"][aria-label="Private identity card"]'), null);
      assert.equal(container.querySelector('[data-chat-sheet-open="true"]'), null);
      assert.equal(container.querySelector('[role="dialog"][aria-label^="Guest dossier:"]'), null);

      // Flip card inside desktop My Role sidebar is concealed again
      const sidebar = container.querySelector('aside');
      assert.ok(sidebar, 'Expected desktop sidebar');
      assert.equal(sidebar.textContent?.includes('SECRET_ROLE_DETECTIVE'), false);
      assert.ok(findButtonByText(sidebar, 'Reveal My Role'));

      // Mobile briefing flip card starts concealed (Reveal My Role shown, secret absent)
      const mobileBriefingFlip = container.querySelector('.md\\:hidden');
      assert.ok(mobileBriefingFlip, 'Expected mobile briefing container');
      assert.equal(mobileBriefingFlip.textContent?.includes('SECRET_ROLE_DETECTIVE'), false);

      // Authorized desktop inline ROLE_BRIEFING card IS visible with I'm Ready button
      const inlineDesktopBriefing = container.querySelector('.hidden.md\\:block');
      assert.ok(inlineDesktopBriefing, 'Expected desktop inline ROLE_BRIEFING card');
      assert.equal(inlineDesktopBriefing.textContent?.includes('SECRET_ROLE_DETECTIVE'), true);
      assert.ok(findButtonByText(container, "I'm Ready"));
    });
  });

  test('Stage 4 Privacy (5): PlayerDetailOverlay closes on VOTING even when an input is focused and never reveals another player role', async () => {
    await withMountedDom(async ({ dom, container, render, click }) => {
      await render(makeProps(makeState({ phase: 'DISCUSSION' })));

      // Open mobile Players tab and open Guest 2's dossier overlay
      await click(findMobileDockButton(container, 'Players'));
      await click(findButtonByText(container, 'Guest 2'));
      const dossier = container.querySelector('[role="dialog"][aria-label="Guest dossier: Guest 2"]');
      assert.ok(dossier, 'Expected Guest 2 dossier overlay to open');
      // Must never leak self's secret role or another player's secret role
      assert.equal(dossier.textContent?.includes('SECRET_ROLE_DETECTIVE'), false);

      // Focus an input to verify typing does NOT suppress clearing selectedPlayerId / closing overlay
      const input = dom.window.document.createElement('input');
      dom.window.document.body.appendChild(input);
      await act(async () => {
        input.focus();
      });
      assert.equal(dom.window.document.activeElement instanceof dom.window.HTMLInputElement, true);

      await render(
        makeProps(
          makeState({
            phase: 'VOTING' as GamePhase,
            voteStatus: {
              votingOpen: true,
              myVoteTargetId: null,
              hasVoted: false,
              votesCastCount: 0,
              eligibleVotersCount: 6,
              voteWeight: 1,
            },
          })
        )
      );

      input.remove();

      assert.equal(container.querySelector('[role="dialog"][aria-label="Guest dossier: Guest 2"]'), null);
      assert.equal(findMobileDockButton(container, 'Story')?.getAttribute('aria-current'), 'page');
    });
  });

  test('Stage 4 Privacy (6): Authorized ROLE_BRIEFING I\'m Ready callback fires and My Role stays concealed after leaving briefing', async () => {
    let readyCalls = 0;
    await withMountedDom(async ({ container, render, click }) => {
      await render(
        makeProps(
          makeState({ phase: 'ROLE_BRIEFING', dayNumber: 0 }),
          {
            onBriefingReady: async () => {
              readyCalls += 1;
            },
          }
        )
      );

      // Desktop inline briefing card displays owning player's role and Ready button works
      const inlineDesktopBriefing = container.querySelector('.hidden.md\\:block');
      assert.ok(inlineDesktopBriefing?.textContent?.includes('SECRET_ROLE_DETECTIVE'));
      await click(findButtonByText(container, "I'm Ready"));
      assert.equal(readyCalls, 1);

      // Transition out of ROLE_BRIEFING to NIGHT_ACTIONS: normal My Role stays concealed by default
      await render(makeProps(makeState({ phase: 'NIGHT_ACTIONS', dayNumber: 1 })));
      await click(findButtonByText(container, 'My Role'));
      assert.equal(container.textContent?.includes('SECRET_ROLE_DETECTIVE'), false);
      assert.ok(findButtonByText(container, 'Reveal My Role'));
    });
  });
}
