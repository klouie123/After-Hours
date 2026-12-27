import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  attachFullscreenListeners,
  createFullscreenController,
  isDocumentFullscreen,
  isFullscreenSupported,
  type FullscreenDocumentLike,
} from '../src/hooks/useFullscreen.ts';
import { FullscreenToggleButton } from '../src/components/game/FullscreenToggleButton.tsx';
import { CompactGameHeader } from '../src/components/game/CompactGameHeader.tsx';
import { HomePage } from '../src/pages/HomePage.tsx';

function createMockFullscreenDocument(options?: {
  fullscreenEnabled?: boolean;
  hasRequest?: boolean;
  hasExit?: boolean;
  rejectRequest?: boolean | 'sync';
  rejectExit?: boolean;
}) {
  const listeners = new Map<string, Set<EventListenerOrEventListenerObject>>();
  let requestCalls = 0;
  let exitCalls = 0;

  const doc: FullscreenDocumentLike = {
    fullscreenElement: null,
    fullscreenEnabled: options?.fullscreenEnabled ?? true,
    documentElement:
      options?.hasRequest === false
        ? {}
        : {
            requestFullscreen: () => {
              requestCalls += 1;
              if (options?.rejectRequest === 'sync') {
                throw new Error('Blocked synchronously');
              }
              if (options?.rejectRequest) {
                return Promise.reject(new Error('Permission denied'));
              }
              doc.fullscreenElement = {} as Element;
              dispatch('fullscreenchange');
              return Promise.resolve();
            },
          },
    exitFullscreen:
      options?.hasExit === false
        ? undefined
        : () => {
            exitCalls += 1;
            if (options?.rejectExit) {
              return Promise.reject(new Error('Exit rejected'));
            }
            doc.fullscreenElement = null;
            dispatch('fullscreenchange');
            return Promise.resolve();
          },
    addEventListener: (type: string, listener: EventListenerOrEventListenerObject) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(listener);
    },
    removeEventListener: (type: string, listener: EventListenerOrEventListenerObject) => {
      listeners.get(type)?.delete(listener);
    },
  };

  function dispatch(type: string) {
    for (const listener of Array.from(listeners.get(type) ?? [])) {
      if (typeof listener === 'function') {
        listener({ type } as Event);
      } else {
        listener.handleEvent({ type } as Event);
      }
    }
  }

  return {
    doc,
    dispatch,
    getRequestCalls: () => requestCalls,
    getExitCalls: () => exitCalls,
    getListenerCount: (type: string) => listeners.get(type)?.size ?? 0,
  };
}

export function registerHeaderFullscreenToggleTests(
  test: (name: string, fn: () => void | Promise<void>) => void
): void {
  test('Fullscreen Toggle 1: enters and exits fullscreen using the same controller toggle', async () => {
    const mock = createMockFullscreenDocument();
    const controller = createFullscreenController(() => mock.doc);

    assert.equal(controller.isSupported(), true);
    assert.equal(controller.isFullscreen(), false);

    const enterRes = await controller.toggle();
    assert.equal(enterRes.ok, true);
    assert.equal(enterRes.isFullscreen, true);
    assert.equal(mock.getRequestCalls(), 1);
    assert.equal(mock.getExitCalls(), 0);
    assert.equal(controller.isFullscreen(), true);

    const exitRes = await controller.toggle();
    assert.equal(exitRes.ok, true);
    assert.equal(exitRes.isFullscreen, false);
    assert.equal(mock.getRequestCalls(), 1);
    assert.equal(mock.getExitCalls(), 1);
    assert.equal(controller.isFullscreen(), false);
  });

  test('Fullscreen Toggle 2: syncs state after Escape or external fullscreenchange exit', async () => {
    const mock = createMockFullscreenDocument();
    let observedFullscreen = false;
    const cleanup = attachFullscreenListeners(mock.doc, () => {
      observedFullscreen = isDocumentFullscreen(mock.doc);
    });

    const controller = createFullscreenController(() => mock.doc);
    await controller.toggle();
    assert.equal(observedFullscreen, true);

    // Simulate browser Escape / system gesture exiting fullscreen externally
    mock.doc.fullscreenElement = null;
    mock.dispatch('fullscreenchange');
    assert.equal(observedFullscreen, false);
    assert.equal(controller.isFullscreen(), false);

    cleanup();
  });

  test('Fullscreen Toggle 3: handles unsupported Fullscreen API and fullscreenEnabled=false safely', async () => {
    assert.equal(isFullscreenSupported(null), false);

    const noRequest = createMockFullscreenDocument({ hasRequest: false });
    assert.equal(isFullscreenSupported(noRequest.doc), false);

    const noExit = createMockFullscreenDocument({ hasExit: false });
    assert.equal(isFullscreenSupported(noExit.doc), false);

    const disabledByPolicy = createMockFullscreenDocument({ fullscreenEnabled: false });
    assert.equal(isFullscreenSupported(disabledByPolicy.doc), false);

    const controller = createFullscreenController(() => disabledByPolicy.doc);
    const res = await controller.toggle();
    assert.equal(res.ok, false);
    assert.equal(res.isFullscreen, false);
    assert.equal(res.reason, 'unsupported');
    assert.equal(disabledByPolicy.getRequestCalls(), 0);

    const unsupportedHtml = renderToStaticMarkup(
      React.createElement(FullscreenToggleButton, {
        stateOverride: {
          isSupported: false,
          isFullscreen: false,
          isPending: false,
          errorMessage: null,
        },
      })
    );
    assert.equal(unsupportedHtml.includes('disabled=""'), true);
    assert.equal(unsupportedHtml.includes('data-fullscreen-supported="false"'), true);
    assert.equal(unsupportedHtml.includes('Fullscreen is not supported in this browser.'), true);
  });

  test('Fullscreen Toggle 4: handles rejected and synchronously throwing fullscreen requests without false state', async () => {
    const rejectedAsync = createMockFullscreenDocument({ rejectRequest: true });
    const asyncCtrl = createFullscreenController(() => rejectedAsync.doc);
    const asyncRes = await asyncCtrl.toggle();
    assert.equal(asyncRes.ok, false);
    assert.equal(asyncRes.isFullscreen, false);
    assert.equal(asyncRes.reason, 'rejected');
    assert.equal(asyncCtrl.isFullscreen(), false);

    const rejectedSync = createMockFullscreenDocument({ rejectRequest: 'sync' });
    const syncCtrl = createFullscreenController(() => rejectedSync.doc);
    const syncRes = await syncCtrl.toggle();
    assert.equal(syncRes.ok, false);
    assert.equal(syncRes.isFullscreen, false);
    assert.equal(syncRes.reason, 'rejected');
    assert.equal(syncCtrl.isFullscreen(), false);

    const rejectedHtml = renderToStaticMarkup(
      React.createElement(FullscreenToggleButton, {
        stateOverride: {
          isSupported: true,
          isFullscreen: false,
          isPending: false,
          errorMessage: 'Fullscreen was blocked by the browser.',
        },
      })
    );
    assert.equal(rejectedHtml.includes('data-fullscreen-state="inactive"'), true);
    assert.equal(rejectedHtml.includes('data-fullscreen-error="true"'), true);
    assert.equal(rejectedHtml.includes('aria-pressed="false"'), true);
    assert.equal(rejectedHtml.includes('Fullscreen was blocked by the browser.'), true);
  });

  test('Fullscreen Toggle 5: cleans up fullscreenchange and fullscreenerror listeners on unmount', () => {
    const mock = createMockFullscreenDocument();
    let syncCalls = 0;
    let errorCalls = 0;

    const cleanup = attachFullscreenListeners(
      mock.doc,
      () => {
        syncCalls += 1;
      },
      () => {
        errorCalls += 1;
      }
    );

    assert.equal(mock.getListenerCount('fullscreenchange'), 1);
    assert.equal(mock.getListenerCount('fullscreenerror'), 1);

    mock.dispatch('fullscreenchange');
    mock.dispatch('fullscreenerror');
    assert.equal(syncCalls, 1);
    assert.equal(errorCalls, 1);

    cleanup();
    assert.equal(mock.getListenerCount('fullscreenchange'), 0);
    assert.equal(mock.getListenerCount('fullscreenerror'), 0);

    mock.dispatch('fullscreenchange');
    mock.dispatch('fullscreenerror');
    assert.equal(syncCalls, 1);
    assert.equal(errorCalls, 1);
  });

  test('Fullscreen Toggle 6: renders ONE accessible toggle inside CompactGameHeader without changing height or controls', () => {
    const inactiveHeader = renderToStaticMarkup(
      React.createElement(CompactGameHeader, {
        phaseLabel: 'Nightfall',
        dayNumber: 1,
        roomCode: 'AB12CD',
        remainingMs: 15_000,
        isPaused: false,
        connectionStatus: 'connected',
        canPause: true,
        pausing: false,
        onPause: () => {},
        canAdvance: true,
        advancing: false,
        onAdvance: () => {},
        fullscreenStateOverride: {
          isSupported: true,
          isFullscreen: false,
          isPending: false,
          errorMessage: null,
        },
      })
    );

    const toggleMatches = inactiveHeader.match(/data-fullscreen-toggle="true"/g) ?? [];
    assert.equal(toggleMatches.length, 1, 'Header must contain exactly ONE fullscreen toggle button');
    assert.equal(inactiveHeader.includes('h-11 md:h-14'), true);
    assert.equal(inactiveHeader.includes('aria-label="Enter fullscreen"'), true);
    assert.equal(inactiveHeader.includes('title="Enter fullscreen"'), true);
    assert.equal(inactiveHeader.includes('aria-pressed="false"'), true);
    assert.equal(inactiveHeader.includes('Pause'), true);
    assert.equal(inactiveHeader.includes('Next'), true);
    assert.equal(inactiveHeader.includes('00:15'), true);

    const activeHeader = renderToStaticMarkup(
      React.createElement(CompactGameHeader, {
        phaseLabel: 'Nightfall',
        dayNumber: 1,
        roomCode: 'AB12CD',
        remainingMs: 15_000,
        isPaused: false,
        connectionStatus: 'connected',
        canPause: true,
        pausing: false,
        onPause: () => {},
        canAdvance: true,
        advancing: false,
        onAdvance: () => {},
        fullscreenStateOverride: {
          isSupported: true,
          isFullscreen: true,
          isPending: false,
          errorMessage: null,
        },
      })
    );

    const activeMatches = activeHeader.match(/data-fullscreen-toggle="true"/g) ?? [];
    assert.equal(activeMatches.length, 1, 'Active state must still render exactly ONE toggle button');
    assert.equal(activeHeader.includes('aria-label="Exit fullscreen"'), true);
    assert.equal(activeHeader.includes('title="Exit fullscreen"'), true);
    assert.equal(activeHeader.includes('aria-pressed="true"'), true);
    assert.equal(activeHeader.includes('data-fullscreen-state="active"'), true);

    // Confirm zero orientation locking and zero auto-fullscreen in hook/button/header
    const hookSrc = fs.readFileSync('src/hooks/useFullscreen.ts', 'utf8');
    const gamePageSrc = fs.readFileSync('src/pages/GamePage.tsx', 'utf8');
    assert.equal(hookSrc.includes('orientation.lock'), false);
    assert.equal(gamePageSrc.includes('requestFullscreen'), false);
  });

  test('Fullscreen Toggle 7: renders mobile-only fullscreen toggle button inside HomePage header', () => {
    const homeMarkup = renderToStaticMarkup(
      React.createElement(HomePage, {
        onGoCreate: () => {},
        onGoJoin: () => {},
        onGoDisplay: () => {},
        authUser: null,
        authConfigured: false,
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

    assert.equal(homeMarkup.includes('data-fullscreen-toggle="true"'), true);
    assert.equal(homeMarkup.includes('md:hidden'), true);
  });
}

