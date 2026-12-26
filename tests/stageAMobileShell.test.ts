import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { PrivateRolePayload, PublicNarratorEvent, PublicPlayer } from '../shared/types.ts';
import { GameViewportShell } from '../src/components/game/GameViewportShell.tsx';
import { CompactGameHeader } from '../src/components/game/CompactGameHeader.tsx';
import { BottomGameDock } from '../src/components/game/BottomGameDock.tsx';
import { FixedNarratorStage } from '../src/components/game/FixedNarratorStage.tsx';
import { PlayerRosterStage } from '../src/components/game/PlayerRosterStage.tsx';
import { PlayerDetailOverlay } from '../src/components/game/PlayerDetailOverlay.tsx';
import { ChatBottomSheet } from '../src/components/game/ChatBottomSheet.tsx';
import { PrivateRoleOverlay } from '../src/components/game/PrivateRoleOverlay.tsx';

function makePlayers(count: number): PublicPlayer[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `p-${idx + 1}`,
    name: `Guest ${idx + 1}`,
    avatar: 'lantern',
    isHost: idx === 0,
    isReady: true,
    isAlive: idx !== count - 1,
    isConnected: idx !== 1,
    seatIndex: idx,
    joinedAt: 1000 + idx,
    revealedRole: idx === count - 1 ? 'detective' : undefined,
  }));
}

const SAMPLE_EVENT: PublicNarratorEvent = {
  id: 'ev-stage-a-1',
  type: 'phase_change',
  dayNumber: 1,
  phase: 'NIGHT_INTRO',
  scene: 'manor_night',
  title: 'Night Falls on the Manor',
  lines: ['Lanterns flicker down the hall.', 'Keep your counsel until dawn.'],
  timestamp: 1000,
  audioKey: 'night_intro_0',
};

const SAMPLE_ROLE: PrivateRolePayload = {
  roleId: 'assassin',
  roleName: 'Assassin',
  faction: 'imposter',
  description: 'Strike unseen under cover of night.',
  abilityName: 'Night Strike',
  abilityDescription: 'Eliminate one living guest each night after Night 1.',
  winCondition: 'Reach parity with living Crew.',
  specialInstructions: 'Coordinate privately with allies.',
  fellowImposters: [{ id: 'p-2', name: 'Guest 2', roleId: 'silencer', roleName: 'Silencer', isAlive: true }],
};

export function registerStageAMobileShellTests(
  test: (name: string, fn: () => void | Promise<void>) => void
): void {
  test('Stage A Shell, CompactHeader & BottomDock enforce fixed 100dvh mobile canvas and desktop coexistence', () => {
    const html = renderToStaticMarkup(
      React.createElement(GameViewportShell, {
        header: React.createElement(CompactGameHeader, {
          phaseLabel: 'Nightfall',
          dayNumber: 1,
          roomCode: 'AB12CD',
          remainingMs: 15_000,
          isPaused: false,
          connectionStatus: 'reconnecting',
          canPause: true,
          pausing: false,
          onPause: () => {},
          canAdvance: true,
          advancing: false,
          onAdvance: () => {},
        }),
        mobileNarratorSlot: React.createElement('div', null, 'NARRATOR'),
        mobileRosterSlot: React.createElement('div', null, 'ROSTER'),
        mobileFullRosterSlot: React.createElement('div', null, 'FULL_ROSTER'),
        mobileFocus: 'story',
        hasFullScreenContent: false,
        desktopMainSlot: React.createElement('div', null, 'DESKTOP_MAIN'),
        desktopSidebarSlot: React.createElement('div', null, 'DESKTOP_SIDEBAR'),
        bottomDock: React.createElement(BottomGameDock, {
          activeFocus: 'story',
          roleOpen: false,
          chatOpen: false,
          hasRole: true,
          actionWaiting: true,
          unreadChatCount: 3,
          aliveCount: 7,
          onSelectStory: () => {},
          onToggleRole: () => {},
          onSelectPlayers: () => {},
          onToggleChat: () => {},
        }),
      })
    );

    assert.equal(html.includes('h-[100dvh]'), true);
    assert.equal(html.includes('overflow-hidden'), true);
    assert.equal(html.includes('mp-landscape-shell-grid'), true);
    assert.equal(html.includes('grid-cols-12'), true);
    assert.equal(html.includes('00:15'), true);
    assert.equal(html.includes('reconnecting'), true);
    assert.equal(html.includes('Action waiting'), true);
    assert.equal(html.includes('>3<'), true);
    for (const label of ['Story', 'Role', 'Players', 'Chat']) {
      assert.equal(html.includes(label), true, `Missing dock label: ${label}`);
    }
  });

  test('Stage A FixedNarratorStage reserves constant caption height and fixes D-04 checkbox/slider label separation', () => {
    const withCaptions = renderToStaticMarkup(
      React.createElement(FixedNarratorStage, {
        event: SAMPLE_EVENT,
        remainingMs: 15_000,
        isPaused: false,
        textSpeed: 'instant',
        onChangeTextSpeed: () => {},
        muted: false,
        onToggleMute: () => {},
        captionsEnabled: true,
        onToggleCaptions: () => {},
        phaseLabel: 'Nightfall',
        dayNumber: 1,
      })
    );
    const hiddenCaptions = renderToStaticMarkup(
      React.createElement(FixedNarratorStage, {
        event: SAMPLE_EVENT,
        remainingMs: 15_000,
        isPaused: false,
        textSpeed: 'instant',
        onChangeTextSpeed: () => {},
        muted: false,
        onToggleMute: () => {},
        captionsEnabled: false,
        onToggleCaptions: () => {},
        phaseLabel: 'Nightfall',
        dayNumber: 1,
      })
    );

    assert.equal(withCaptions.includes('h-[192px]'), true);
    assert.equal(withCaptions.includes('data-reserved-caption="true"'), true);
    assert.equal(hiddenCaptions.includes('data-reserved-caption="true"'), true);
    assert.equal(hiddenCaptions.includes('Captions hidden'), true);

    const narratorSrc = fs.readFileSync('src/components/narrator/CinematicNarrator.tsx', 'utf8');
    assert.equal(narratorSrc.includes('htmlFor="audio-narrator-toggle"'), true);
    assert.equal(narratorSrc.includes('htmlFor="audio-ambience-toggle"'), true);
    assert.equal(narratorSrc.includes('htmlFor="audio-sfx-toggle"'), true);
    assert.equal(narratorSrc.includes('aria-label="Narrator volume"'), true);
    assert.equal(narratorSrc.includes('aria-label="Ambience volume"'), true);
    assert.equal(narratorSrc.includes('aria-label="SFX volume"'), true);
  });

  test('Stage A PlayerRosterStage supports 6-20 players cleanly and enforces strict Imposter/Display privacy isolation', () => {
    const players20 = makePlayers(20);
    const selfLiving = players20[0];

    const imposterRosterHtml = renderToStaticMarkup(
      React.createElement(PlayerRosterStage, {
        players: players20,
        self: selfLiving,
        isDisplayMode: false,
        selfRoleName: 'Assassin',
        selfFaction: 'imposter',
        fellowImposters: SAMPLE_ROLE.fellowImposters,
        onSelectPlayer: () => {},
      })
    );
    for (const p of players20) {
      assert.equal(imposterRosterHtml.includes(`data-player-id="${p.id}"`), true);
    }
    assert.equal(imposterRosterHtml.includes('19/20 alive'), true);
    assert.equal(imposterRosterHtml.includes('Allies'), true);
    assert.equal(imposterRosterHtml.includes('Detective'), true); // eliminated revealed role

    const displayRosterHtml = renderToStaticMarkup(
      React.createElement(PlayerRosterStage, {
        players: players20,
        self: null,
        isDisplayMode: true,
        selfRoleName: 'Assassin',
        selfFaction: 'imposter',
        fellowImposters: SAMPLE_ROLE.fellowImposters,
        onSelectPlayer: () => {},
      })
    );
    assert.equal(displayRosterHtml.includes('Allies'), false);

    const detailHtml = renderToStaticMarkup(
      React.createElement(PlayerDetailOverlay, {
        player: players20[1],
        self: selfLiving,
        roomCode: 'AB12CD',
        isDisplayMode: false,
        canTransferHost: true,
        transferring: false,
        onTransferHost: async () => {},
        allyInfo: SAMPLE_ROLE.fellowImposters![0],
        onClose: () => {},
      })
    );
    assert.equal(detailHtml.includes('role="dialog"'), true);
    assert.equal(detailHtml.includes('Imposter Ally'), true);
    assert.equal(detailHtml.includes('Make Guest 2 Host'), true);
  });

  test('Stage A PrivateRoleOverlay and ChatBottomSheet enforce DOM concealment, channel permissions, and dismiss behavior', () => {
    const closedRole = renderToStaticMarkup(
      React.createElement(PrivateRoleOverlay, {
        open: false,
        role: SAMPLE_ROLE,
        revealed: true,
        onToggleReveal: () => {},
        onClose: () => {},
      })
    );
    assert.equal(closedRole, '');

    const sealedOpenRole = renderToStaticMarkup(
      React.createElement(PrivateRoleOverlay, {
        open: true,
        role: SAMPLE_ROLE,
        revealed: false,
        onToggleReveal: () => {},
        onClose: () => {},
      })
    );
    assert.equal(sealedOpenRole.includes('role="dialog"'), true);
    assert.equal(sealedOpenRole.includes('Sealed Identity'), true);
    assert.equal(sealedOpenRole.includes('Night Strike'), false);
    assert.equal(sealedOpenRole.includes('Strike unseen under cover of night.'), false);

    const revealedOpenRole = renderToStaticMarkup(
      React.createElement(PrivateRoleOverlay, {
        open: true,
        role: SAMPLE_ROLE,
        revealed: true,
        onToggleReveal: () => {},
        onClose: () => {},
      })
    );
    assert.equal(revealedOpenRole.includes('Night Strike'), true);
    assert.equal(revealedOpenRole.includes('Reach parity with living Crew.'), true);

    const players6 = makePlayers(6);
    const chatHtml = renderToStaticMarkup(
      React.createElement(ChatBottomSheet, {
        open: true,
        onClose: () => {},
        allowedChannels: ['public', 'imposter'],
        chat: { lobby: [], public: [], imposter: [], ghost: [] },
        phase: 'NIGHT_ACTIONS',
        self: players6[0],
        isPaused: false,
        isDisplayMode: false,
        onSend: async () => {},
      })
    );
    assert.equal(chatHtml.includes('role="dialog"'), true);
    assert.equal(chatHtml.includes('Room'), true);
    assert.equal(chatHtml.includes('Imposters'), true);
    assert.equal(chatHtml.includes('Ghosts'), false);
    assert.equal(chatHtml.includes('Public chat sleeps during night'), true);
  });

  test('Stage A preserves single useServerCountdown source and Display Mode in GamePage.tsx', () => {
    const gamePageSrc = fs.readFileSync('src/pages/GamePage.tsx', 'utf8');
    const countdownMatches = gamePageSrc.match(/useServerCountdown\(/g) ?? [];
    assert.equal(countdownMatches.length, 1, 'GamePage must keep a single useServerCountdown call');
    assert.equal(gamePageSrc.includes('sharedRemainingMs={remainingMs}'), true);
    assert.equal(gamePageSrc.includes('if (state.isDisplayMode)'), true);
    assert.equal(gamePageSrc.includes('onClose={closeRoleOverlay}'), true);
  });
}
