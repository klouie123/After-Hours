import type { Faction, GamePhase, PublicNarratorEvent, RoleId } from '../../shared/types.ts';

function pick<T>(items: T[], seed: number): T {
  const index = Math.abs(seed) % items.length;
  return items[index];
}

/**
 * Explicit server-side allowlist of significant Crew roles.
 * Deliberately excludes crew_member, all Imposter roles, and all Independent roles.
 */
export const SIGNIFICANT_CREW_ROLES: ReadonlySet<RoleId> = new Set<RoleId>([
  'detective',
  'doctor',
  'sheriff',
  'bodyguard',
  'tracker',
  'psychic',
  'mayor',
]);

export function isSignificantCrewRole(roleId: RoleId | undefined): boolean {
  return Boolean(roleId && SIGNIFICANT_CREW_ROLES.has(roleId));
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
  templateKey?: string;
  templateParams?: Record<string, string | number | boolean>;
  audioKey?: string;
  keyCrewLoss?: boolean;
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
    ...(params.templateKey ? { templateKey: params.templateKey } : {}),
    ...(params.templateParams ? { templateParams: params.templateParams } : {}),
    ...(params.audioKey ? { audioKey: params.audioKey } : {}),
    ...(params.keyCrewLoss ? { keyCrewLoss: true } : {}),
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
    templateKey: 'lobby_open',
    templateParams: { roomCode },
    audioKey: 'lobby_welcome',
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
    templateKey: 'role_assignment',
    audioKey: 'role_assignment',
  });
}

export function buildRoleBriefingNarration(id: string): PublicNarratorEvent {
  return createPublicNarratorEvent({
    id,
    type: 'phase_change',
    title: 'Role Briefing',
    lines: [
      'Review your secret identity, ability, and objective in private.',
      'When every guest confirms they are ready, the first night begins.',
    ],
    scene: 'manor_night',
    dayNumber: 1,
    phase: 'ROLE_BRIEFING',
    templateKey: 'role_briefing',
    audioKey: 'role_briefing',
  });
}

export function getNightIntroVariantIndex(dayNumber: number): number {
  const safeDay = Number.isFinite(dayNumber) && dayNumber >= 1 ? Math.floor(dayNumber) : 1;
  return (safeDay - 1) % NIGHT_INTRO_LINES.length;
}

export function buildNightIntroNarration(id: string, dayNumber: number): PublicNarratorEvent {
  const variant = getNightIntroVariantIndex(dayNumber);
  return createPublicNarratorEvent({
    id,
    type: 'phase_change',
    title: dayNumber === 1 ? 'The Town Falls Silent' : `Night ${dayNumber} Descends`,
    lines: NIGHT_INTRO_LINES[variant],
    scene: 'manor_night',
    dayNumber,
    phase: 'NIGHT_INTRO',
    templateKey: dayNumber === 1 ? 'night_intro_first' : 'night_intro_repeat',
    templateParams: { dayNumber, variant },
    audioKey: `night_intro_${variant}`,
  });
}

export function buildNeutralNightActionNarration(
  id: string,
  dayNumber: number,
  pulseSeed: number
): PublicNarratorEvent {
  const variant = Math.abs(pulseSeed) % NEUTRAL_NIGHT_WHISPERS.length;
  return createPublicNarratorEvent({
    id,
    type: 'night_ambient',
    title: 'In the Darkness',
    lines: NEUTRAL_NIGHT_WHISPERS[variant],
    scene: 'manor_night',
    dayNumber,
    phase: 'NIGHT_ACTIONS',
    templateKey: 'night_whisper',
    templateParams: { dayNumber, variant },
    audioKey: `night_whisper_${variant}`,
  });
}

export function buildMorningAnnouncementNarration(
  id: string,
  dayNumber: number,
  deaths: Array<{
    name: string;
    revealedRoleName?: string;
    reason: 'night_attack' | 'bodyguard_sacrifice';
    significance?: 'standard' | 'key_crew_loss';
  }>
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
      templateKey: 'morning_peaceful',
      templateParams: { dayNumber },
      audioKey: 'morning_peaceful',
    });
  }

  const lines: string[] = [
    'The first light reaches the town. But not everyone survived the night.',
  ];
  let hasKeyCrewLoss = false;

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
      if (d.significance === 'key_crew_loss') {
        hasKeyCrewLoss = true;
      }
    }
  }

  if (hasKeyCrewLoss) {
    lines.push('A key member of the crew has been assassinated. Their absence may change everything.');
  }

  return createPublicNarratorEvent({
    id,
    type: 'morning_report',
    title: `Dawn of Day ${dayNumber}`,
    lines,
    scene: 'morning_fog',
    dayNumber,
    phase: 'MORNING_ANNOUNCEMENT',
    templateKey: hasKeyCrewLoss ? 'morning_key_crew_loss' : 'morning_deaths',
    templateParams: { dayNumber, deathCount: deaths.length, keyCrewLoss: hasKeyCrewLoss },
    audioKey: hasKeyCrewLoss ? 'morning_key_crew_loss' : 'morning_deaths',
    keyCrewLoss: hasKeyCrewLoss,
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
    templateKey: 'discussion_start',
    templateParams: { dayNumber },
    audioKey: 'discussion_start',
  });
}

export function buildVotingNarration(id: string, dayNumber: number): PublicNarratorEvent {
  return createPublicNarratorEvent({
    id,
    type: 'phase_change',
    title: 'Cast Your Ballot',
    lines: [
      'The candles burn low across the council table.',
      'Your ballot is final and sealed in private. Only the verdict will be announced.',
    ],
    scene: 'voting_hall',
    dayNumber,
    phase: 'VOTING',
    templateKey: 'voting_start',
    templateParams: { dayNumber },
    audioKey: 'voting_start',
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
      templateKey: wasTie ? 'execution_tie' : 'execution_none',
      templateParams: { dayNumber },
      audioKey: wasTie ? 'execution_tie' : 'execution_none',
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
    templateKey: 'execution_eliminated',
    templateParams: { dayNumber, name: eliminated.name },
    audioKey: 'execution_eliminated',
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
    templateKey: 'pause',
    templateParams: { pausedByName },
    audioKey: 'pause_cue',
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
    templateKey:
      winningFaction === 'crew'
        ? 'game_over_crew'
        : winningFaction === 'imposter'
        ? 'game_over_imposter'
        : 'game_over_none',
    templateParams: { dayNumber, winningFaction },
    audioKey:
      winningFaction === 'crew'
        ? 'game_over_crew'
        : winningFaction === 'imposter'
        ? 'game_over_imposter'
        : 'game_over_none',
  });
}
