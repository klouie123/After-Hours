import type { Faction, GamePhase, PublicNarratorEvent } from '../../shared/types.ts';

function pick<T>(items: T[], seed: number): T {
  const index = Math.abs(seed) % items.length;
  return items[index];
}

const NIGHT_INTRO_LINES: string[][] = [
  [
    'The town falls silent.',
    'Night has arrived. The streets are empty.',
    'Behind closed doors, decisions are being made.',
  ],
  [
    'Lanterns dim along the cobblestone square.',
    'The heavy oak doors are drawn shut.',
    'Keep your eyes lowered. Listen only to your own breath.',
  ],
  [
    'A cold hush settles over the manor.',
    'Everyone claims to sleep beneath the same roof.',
    'Only the walls know what stirs after hours.',
  ],
];

/**
 * STRICT PRIVACY GUARANTEE:
 * Neutral night narration NEVER mentions any role name, player name,
 * queue index, or completion status.
 */
export const NEUTRAL_NIGHT_WHISPERS: string[][] = [
  [
    'A moment passes. Somewhere in the darkness, a decision is being made.',
    'Do not look around the room.',
  ],
  [
    'The night continues. No one knows what is happening beyond their own walls.',
    'Patience reveals what haste conceals.',
  ],
  [
    'Footsteps linger in the corridor, then vanish into silence.',
    'Wait quietly until dawn reaches the glass.',
  ],
  [
    'A candle flickers against an unseen draft.',
    'Trust no glance. Trust no whisper.',
  ],
  [
    'Minutes stretch like shadows across the hall.',
    'Someone is awake. Someone is waiting.',
  ],
];

export function createPublicNarratorEvent(params: {
  id: string;
  type: PublicNarratorEvent['type'];
  title: string;
  lines: string[];
  scene: PublicNarratorEvent['scene'];
  dayNumber: number;
  phase: GamePhase;
  timestamp?: number;
}): PublicNarratorEvent {
  return {
    id: params.id,
    type: params.type,
    title: params.title,
    lines: params.lines,
    scene: params.scene,
    dayNumber: params.dayNumber,
    phase: params.phase,
    timestamp: params.timestamp ?? Date.now(),
  };
}

export function buildLobbyNarration(id: string, roomCode: string): PublicNarratorEvent {
  return createPublicNarratorEvent({
    id,
    type: 'system',
    title: 'After Hours',
    lines: [
      `Room ${roomCode} is open for invited guests.`,
      'Take your seat, choose an emblem, and mark yourself ready.',
    ],
    scene: 'manor_night',
    dayNumber: 0,
    phase: 'LOBBY',
  });
}

export function buildRoleAssignmentNarration(id: string): PublicNarratorEvent {
  return createPublicNarratorEvent({
    id,
    type: 'phase_change',
    title: 'The Envelopes Are Sealed',
    lines: [
      'Every guest has received a private identity.',
      'Shield your screen before revealing your card. Hide it again when finished.',
    ],
    scene: 'manor_night',
    dayNumber: 1,
    phase: 'ROLE_ASSIGNMENT',
  });
}

export function buildNightIntroNarration(id: string, dayNumber: number): PublicNarratorEvent {
  return createPublicNarratorEvent({
    id,
    type: 'phase_change',
    title: dayNumber === 1 ? 'The Town Falls Silent' : `Night ${dayNumber} Descends`,
    lines: pick(NIGHT_INTRO_LINES, dayNumber),
    scene: 'manor_night',
    dayNumber,
    phase: 'NIGHT_INTRO',
  });
}

export function buildNeutralNightActionNarration(
  id: string,
  dayNumber: number,
  pulseSeed: number
): PublicNarratorEvent {
  return createPublicNarratorEvent({
    id,
    type: 'night_ambient',
    title: 'In the Darkness',
    lines: pick(NEUTRAL_NIGHT_WHISPERS, pulseSeed),
    scene: 'manor_night',
    dayNumber,
    phase: 'NIGHT_ACTIONS',
  });
}

export function buildMorningAnnouncementNarration(
  id: string,
  dayNumber: number,
  deaths: Array<{ name: string; revealedRoleName?: string; reason: 'night_attack' | 'bodyguard_sacrifice' }>
): PublicNarratorEvent {
  if (deaths.length === 0) {
    return createPublicNarratorEvent({
      id,
      type: 'morning_report',
      title: `Dawn of Day ${dayNumber}`,
      lines: [
        'The first light reaches the town.',
        'Remarkably, every guest answers the morning bell.',
        'Yet the danger has not passed.',
      ],
      scene: 'morning_fog',
      dayNumber,
      phase: 'MORNING_ANNOUNCEMENT',
    });
  }

  const lines: string[] = [
    'The first light reaches the town. But not everyone survived the night.',
  ];
  for (const d of deaths) {
    if (d.reason === 'bodyguard_sacrifice') {
      lines.push(
        d.revealedRoleName
          ? `${d.name} fell shielding another soul in the dark. Revealed identity: ${d.revealedRoleName}.`
          : `${d.name} fell shielding another soul in the dark.`
      );
    } else {
      lines.push(
        d.revealedRoleName
          ? `${d.name} did not wake. Revealed identity: ${d.revealedRoleName}.`
          : `${d.name} did not wake.`
      );
    }
  }
  return createPublicNarratorEvent({
    id,
    type: 'morning_report',
    title: `Dawn of Day ${dayNumber}`,
    lines,
    scene: 'morning_fog',
    dayNumber,
    phase: 'MORNING_ANNOUNCEMENT',
  });
}

export function buildDiscussionNarration(id: string, dayNumber: number): PublicNarratorEvent {
  return createPublicNarratorEvent({
    id,
    type: 'phase_change',
    title: 'The Council Gathers',
    lines: [
      'Share what you dare. Question every silence.',
      'When the bell sounds, every living guest will cast one secret ballot.',
    ],
    scene: 'morning_fog',
    dayNumber,
    phase: 'DISCUSSION',
  });
}

export function buildVotingNarration(id: string, dayNumber: number): PublicNarratorEvent {
  return createPublicNarratorEvent({
    id,
    type: 'phase_change',
    title: 'Cast Your Ballot',
    lines: [
      'The candles burn low across the council table.',
      'Votes are sealed in private. Only the final verdict will be announced.',
    ],
    scene: 'voting_hall',
    dayNumber,
    phase: 'VOTING',
  });
}

export function buildExecutionNarration(
  id: string,
  dayNumber: number,
  eliminated: { name: string; revealedRoleName?: string; revealedFaction?: Faction } | null,
  wasTie: boolean
): PublicNarratorEvent {
  if (!eliminated) {
    return createPublicNarratorEvent({
      id,
      type: 'vote_outcome',
      title: wasTie ? 'A Divided Council' : 'No Verdict Reached',
      lines: wasTie
        ? [
            'The ballots are counted. The council stands evenly divided.',
            'No one leaves the hall tonight.',
          ]
        : [
            'The ballots fall silent without a decisive condemnation.',
            'No one is eliminated today.',
          ],
      scene: 'voting_hall',
      dayNumber,
      phase: 'EXECUTION',
    });
  }

  return createPublicNarratorEvent({
    id,
    type: 'elimination',
    title: 'The Verdict Is Sealed',
    lines: eliminated.revealedRoleName
      ? [
          `The council has spoken. ${eliminated.name} is escorted from the hall.`,
          `Revealed identity: ${eliminated.revealedRoleName}.`,
        ]
      : [
          `The council has spoken. ${eliminated.name} is escorted from the hall.`,
          'Their true allegiance remains shrouded.',
        ],
    scene: 'voting_hall',
    dayNumber,
    phase: 'EXECUTION',
  });
}

export function buildPauseNarration(
  id: string,
  pausedByName: string,
  dayNumber: number,
  phase: GamePhase
): PublicNarratorEvent {
  return createPublicNarratorEvent({
    id,
    type: 'pause',
    title: 'The Story Can Wait.',
    lines: [
      'The night is temporarily suspended. Gather your thoughts. The story will continue when everyone is ready.',
      `Paused by ${pausedByName}.`,
    ],
    scene: 'paused_hour',
    dayNumber,
    phase,
  });
}

export function buildGameOverNarration(
  id: string,
  winningFaction: Faction | 'none',
  reason: string,
  dayNumber: number
): PublicNarratorEvent {
  const title =
    winningFaction === 'crew'
      ? 'Dawn Belongs to the Living'
      : winningFaction === 'imposter'
      ? 'The Shadows Claim the Manor'
      : 'The Iron Gates Open';
  return createPublicNarratorEvent({
    id,
    type: 'game_over',
    title,
    lines: [reason, 'The truth of every sealed envelope is now revealed.'],
    scene: 'game_over',
    dayNumber,
    phase: 'GAME_OVER',
  });
}
