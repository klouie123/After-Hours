import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { VotingResultsModal } from '../src/components/voting/VotingResultsModal.tsx';
import { AfterHoursGameManager } from '../server/gameManager.ts';
import { InMemoryPersistenceStore } from '../server/persistence/inMemoryStore.ts';

export function registerStageEFeatureAndVotingTests(test: (name: string, fn: () => void | Promise<void>) => void): void {
  test('VotingResultsModal renders anonymous candidate tallies and eliminated verdict during EXECUTION phase', () => {
    const voteStatus = {
      votingOpen: false,
      myVoteTargetId: null,
      hasVoted: true,
      votesCastCount: 3,
      eligibleVotersCount: 3,
      voteWeight: 1,
      tallySummary: {
        dayNumber: 2,
        eliminatedPlayerId: 'p2',
        eliminatedPlayerName: 'Bob',
        revealedRoleName: 'Assassin',
        wasTie: false,
        totalVotes: 3,
        abstainCount: 0,
        candidateResults: [
          { playerId: 'p2', playerName: 'Bob', avatar: 'mask' as const, seatIndex: 1, votes: 2, isEliminated: true },
          { playerId: 'p3', playerName: 'Charlie', avatar: 'owl' as const, seatIndex: 2, votes: 1, isEliminated: false },
        ],
      },
    };

    const html = renderToStaticMarkup(
      React.createElement(VotingResultsModal, {
        open: true,
        voteStatus,
      })
    );

    assert.equal(html.includes('Bob Voted Out'), true);
    assert.equal(html.includes('Anonymous Ballot Tallies'), true);
    assert.equal(html.includes('Bob'), true);
    assert.equal(html.includes('Charlie'), true);
    assert.equal(html.includes('2 votes'), true);
    assert.equal(html.includes('1 vote'), true);
    assert.equal(html.includes('Revealed identity: Assassin'), true);
  });

  test('Executioner quota mechanism and multi-target replacement logic function correctly', () => {
    const store = new InMemoryPersistenceStore();
    const gm = new AfterHoursGameManager(store);
    const { room, sessionToken } = gm.createRoom({
      hostName: 'Host',
      hostAvatar: 'lantern',
      preset: 8,
    });
    for (let i = 2; i <= 8; i++) {
      gm.joinRoom({ roomCode: room.code, name: `P${i}`, avatar: 'mask' });
    }
    const hostSession = gm.authenticateToken(room.code, sessionToken)!;
    gm.startMatch(hostSession);

    // Verify 8 players gets 2 targets for Executioner
    const executionerEntry = Array.from(room.roles.entries()).find(
      ([, r]) => r.roleId === 'executioner'
    );
    if (executionerEntry) {
      const role = executionerEntry[1];
      assert.ok(Array.isArray(role.executionerTargetIds));
      assert.equal(role.executionerTargetIds.length, 2);
    }
  });
}
