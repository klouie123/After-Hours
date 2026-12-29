import {
  normalizeGameMode,
  type GameMode,
  type InstinctCardDefinition,
  type InstinctCardId,
  type PresetKey,
  type RoleDefinition,
  type RoleId,
  type RoomSettings,
} from '../../shared/types.ts';

export const ROLE_REGISTRY: Record<RoleId, RoleDefinition> = {
  assassin: {
    id: 'assassin',
    name: 'The Assassin',
    faction: 'imposter',
    summary: 'Commands the shadow syndicate and chooses the sole night target.',
    description:
      'You lead the Imposter faction. While the town sleeps, you alone decide who will not wake at dawn.',
    abilityName: 'Final Verdict',
    abilityDescription:
      'Choose one living player to eliminate during the night. Only one faction kill occurs per night.',
    winCondition:
      'Reach numerical parity between surviving Imposters and all other living players.',
    specialInstructions:
      'Coordinate quietly in Imposter chat. If you are eliminated, the Crew wins immediately even if your allies survive.',
    actsAtNight: true,
    nightPriority: 10,
    leadershipPriority: 100,
    canTargetSelf: false,
    targetRequirement: 'alive_other',
    voteWeight: 1,
    appearsSuspiciousToSheriff: true,
    isMvpCore: true,
  },
  manipulator: {
    id: 'manipulator',
    name: 'The Manipulator',
    faction: 'imposter',
    summary: 'Corrupts nighttime investigations to cast false suspicion.',
    description:
      'You thrive on broken evidence. You plant misleading traces so investigators chase shadows.',
    abilityName: 'False Trail',
    abilityDescription:
      'Select one living player. Any investigation targeting that player tonight returns inverted results.',
    winCondition:
      'Reach numerical parity between surviving Imposters and all other living players.',
    specialInstructions:
      'You do not have an independent kill. Support the Assassin and coordinate through Imposter chat.',
    actsAtNight: true,
    nightPriority: 20,
    leadershipPriority: 80,
    canTargetSelf: true,
    targetRequirement: 'alive_any',
    voteWeight: 1,
    appearsSuspiciousToSheriff: true,
    isMvpCore: false,
  },
  silencer: {
    id: 'silencer',
    name: 'The Silencer',
    faction: 'imposter',
    summary: 'Blocks a chosen player from executing their night ability.',
    description:
      'You cut the wires before the alarm sounds. One key witness loses their power for the night.',
    abilityName: 'Quiet Hour',
    abilityDescription:
      'Select one living player to block their nighttime ability for tonight.',
    winCondition:
      'Reach numerical parity between surviving Imposters and all other living players.',
    specialInstructions:
      'Targeting the right investigator or protector can turn the entire match.',
    actsAtNight: true,
    nightPriority: 30,
    leadershipPriority: 60,
    canTargetSelf: false,
    targetRequirement: 'alive_other',
    voteWeight: 1,
    appearsSuspiciousToSheriff: true,
    isMvpCore: false,
  },
  accomplice: {
    id: 'accomplice',
    name: 'The Accomplice',
    faction: 'imposter',
    summary: 'A concealed operative who appears innocent under scrutiny.',
    description:
      'You blend effortlessly among the guests. Even the Sheriff finds nothing out of place.',
    abilityName: 'Alibi',
    abilityDescription:
      'Passive concealment. You appear clean to the Sheriff. Protect the Assassin—if the Assassin falls, the Crew wins immediately.',
    winCondition:
      'Reach numerical parity between surviving Imposters and all other living players.',
    specialInstructions:
      'Steer daytime suspicion away from your allies without exposing your connection.',
    actsAtNight: false,
    nightPriority: 999,
    leadershipPriority: 40,
    canTargetSelf: false,
    targetRequirement: 'none',
    voteWeight: 1,
    appearsSuspiciousToSheriff: false,
    isMvpCore: false,
  },
  detective: {
    id: 'detective',
    name: 'The Detective',
    faction: 'crew',
    summary: 'Investigates one player each night to uncover their faction.',
    description:
      'You read what others hide. Each night, examine one guest and receive a private report.',
    abilityName: 'Night Inquiry',
    abilityDescription:
      'Investigate one living player to learn whether they belong to the Imposter faction or not.',
    winCondition: 'Eliminate every Imposter from the gathering.',
    specialInstructions:
      'Your results arrive privately at dawn. Be cautious—Manipulators can distort evidence.',
    actsAtNight: true,
    nightPriority: 40,
    canTargetSelf: false,
    targetRequirement: 'alive_other',
    voteWeight: 1,
    appearsSuspiciousToSheriff: false,
    isMvpCore: true,
  },
  sheriff: {
    id: 'sheriff',
    name: 'The Sheriff',
    faction: 'crew',
    summary: 'Checks whether a guest appears suspicious every other night.',
    description:
      'Trained to spot deceit, you periodically sweep the guest list for signs of guilt.',
    abilityName: 'Suspicion Check',
    abilityDescription:
      'Every other night, check whether a living player appears suspicious or clean.',
    winCondition: 'Eliminate every Imposter from the gathering.',
    specialInstructions:
      'Some concealed operatives can mask their aura from your check.',
    actsAtNight: true,
    nightPriority: 50,
    canTargetSelf: false,
    cooldownNights: 1,
    targetRequirement: 'alive_other',
    voteWeight: 1,
    appearsSuspiciousToSheriff: false,
    isMvpCore: false,
  },
  doctor: {
    id: 'doctor',
    name: 'The Doctor',
    faction: 'crew',
    summary: 'Shields one player each night from a lethal attack.',
    description:
      'When morning comes, your quiet intervention may be the only reason someone still breathes.',
    abilityName: 'Emergency Care',
    abilityDescription:
      'Protect one living player from tonight’s attack. You cannot protect the same player two nights in a row.',
    winCondition: 'Eliminate every Imposter from the gathering.',
    specialInstructions:
      'You may protect yourself once, then must choose someone else the following night.',
    actsAtNight: true,
    nightPriority: 60,
    canTargetSelf: true,
    noConsecutiveRepeat: true,
    targetRequirement: 'alive_any',
    voteWeight: 1,
    appearsSuspiciousToSheriff: false,
    isMvpCore: true,
  },
  bodyguard: {
    id: 'bodyguard',
    name: 'The Bodyguard',
    faction: 'crew',
    summary: 'Steps in front of a lethal attack once per match.',
    description:
      'Sworn to protect one guest at all costs, you take the blade meant for another.',
    abilityName: 'Final Intercept',
    abilityDescription:
      'Once per match, guard a player. If they are attacked tonight, you intercept the strike in their place.',
    winCondition: 'Eliminate every Imposter from the gathering.',
    specialInstructions:
      'Save your guard for a critical moment—it can only be used once.',
    actsAtNight: true,
    nightPriority: 70,
    canTargetSelf: false,
    usesPerMatch: 1,
    targetRequirement: 'alive_other',
    voteWeight: 1,
    appearsSuspiciousToSheriff: false,
    isMvpCore: false,
  },
  tracker: {
    id: 'tracker',
    name: 'The Tracker',
    faction: 'crew',
    summary: 'Observes whether a player left their room during the night.',
    description:
      'You watch the hallways and cobblestones for footsteps after midnight.',
    abilityName: 'Hallway Watch',
    abilityDescription:
      'Choose a player to learn whether they visited someone during the night.',
    winCondition: 'Eliminate every Imposter from the gathering.',
    specialInstructions:
      'You learn whether they acted—not necessarily who they visited or why.',
    actsAtNight: true,
    nightPriority: 80,
    canTargetSelf: false,
    targetRequirement: 'alive_other',
    voteWeight: 1,
    appearsSuspiciousToSheriff: false,
    isMvpCore: false,
  },
  psychic: {
    id: 'psychic',
    name: 'The Psychic',
    faction: 'crew',
    summary: 'Receives one private clue about an eliminated guest.',
    description:
      'When silence settles over the hall, faint echoes remain behind those who have fallen.',
    abilityName: 'Lingering Echo',
    abilityDescription:
      'Once per match, select an eliminated player to receive a private clue linked to their departure.',
    winCondition: 'Eliminate every Imposter from the gathering.',
    specialInstructions:
      'Available once at least one player has been eliminated.',
    actsAtNight: true,
    nightPriority: 90,
    canTargetSelf: false,
    usesPerMatch: 1,
    targetRequirement: 'dead_any',
    voteWeight: 1,
    appearsSuspiciousToSheriff: false,
    isMvpCore: false,
  },
  mayor: {
    id: 'mayor',
    name: 'The Mayor',
    faction: 'crew',
    summary: 'Wields double weight during every daytime elimination vote.',
    description:
      'Your standing carries uncommon authority. When the council gathers, your ballot counts twice.',
    abilityName: 'Decisive Ballot',
    abilityDescription:
      'Your secret daytime vote automatically counts as two votes.',
    winCondition: 'Eliminate every Imposter from the gathering.',
    specialInstructions:
      'Reveal your office carefully—influence invites danger after dark.',
    actsAtNight: false,
    nightPriority: 999,
    canTargetSelf: false,
    targetRequirement: 'none',
    voteWeight: 2,
    appearsSuspiciousToSheriff: false,
    isMvpCore: false,
  },
  crew_member: {
    id: 'crew_member',
    name: 'Guest',
    faction: 'crew',
    summary: 'Member of the Crew carrying one limited-use Instinct Card.',
    description:
      'No sworn office shields you tonight, yet your sharp instincts may tip the balance when it counts.',
    abilityName: 'Instinct Card',
    abilityDescription:
      'You are dealt one random single-use Instinct Card to deploy during a quiet hour.',
    winCondition: 'Eliminate every Imposter from the gathering.',
    specialInstructions:
      'Listen closely, challenge contradictions, and vote with discipline.',
    actsAtNight: true,
    nightPriority: 120,
    canTargetSelf: false,
    targetRequirement: 'none',
    voteWeight: 1,
    appearsSuspiciousToSheriff: false,
    isMvpCore: true,
  },
  joker: {
    id: 'joker',
    name: 'The Joker',
    faction: 'independent',
    summary: 'Wins independently if voted out during daytime execution.',
    description:
      'You care little for who governs the manor. You thrive only when the council condemns you by its own hand.',
    abilityName: 'Last Laugh',
    abilityDescription:
      'No night action. If the room votes you out during the day, you claim an independent victory.',
    winCondition:
      'Be eliminated by daytime vote. If killed at night, your objective fails.',
    specialInstructions:
      'Draw suspicion delicately without making yourself an obvious target for the Assassin.',
    actsAtNight: false,
    nightPriority: 999,
    canTargetSelf: false,
    targetRequirement: 'none',
    voteWeight: 1,
    appearsSuspiciousToSheriff: true,
    isMvpCore: true,
  },
  survivor: {
    id: 'survivor',
    name: 'The Survivor',
    faction: 'independent',
    summary: 'Wins independently simply by remaining alive when the match ends.',
    description:
      'Loyalties shift like fog. Your sole ambition is to step through the iron gate breathing when the night ends.',
    abilityName: 'Self-Preservation',
    abilityDescription:
      'Stay alive until the main conflict resolves between Crew and Imposters.',
    winCondition: 'Be alive when the match ends.',
    specialInstructions:
      'Avoid drawing attention from either side and align with whoever keeps you standing.',
    actsAtNight: false,
    nightPriority: 999,
    canTargetSelf: false,
    targetRequirement: 'none',
    voteWeight: 1,
    appearsSuspiciousToSheriff: false,
    isMvpCore: false,
  },
  executioner: {
    id: 'executioner',
    name: 'The Executioner',
    faction: 'independent',
    summary: 'Assigned a secret quota of marks; wins immediately while alive once voted out.',
    description:
      'Cold grudges bind you to specific guests in this room. Condemn your full quota in daylight while keeping yourself breathing.',
    abilityName: 'Marked Ledger',
    abilityDescription:
      'Your targets scale by room size (2 in 6–8, 3 in 9–15, 4 in 16–20). Only daytime vote eliminations advance your ledger.',
    winCondition:
      'Complete your assigned quota of daytime-voted marks while you remain alive.',
    specialInstructions:
      'If an active mark falls at night or via bodyguard sacrifice, a living replacement mark is assigned automatically.',
    actsAtNight: false,
    nightPriority: 999,
    canTargetSelf: false,
    targetRequirement: 'none',
    voteWeight: 1,
    appearsSuspiciousToSheriff: false,
    isMvpCore: false,
  },
};

export const INSTINCT_CARD_REGISTRY: Record<InstinctCardId, InstinctCardDefinition> = {
  last_witness: {
    id: 'last_witness',
    name: 'Last Witness',
    description: 'Receive a quiet clue about the previous night’s incident.',
    usageLimit: 1,
    requiresTarget: false,
    targetRequirement: 'none',
  },
  self_defense: {
    id: 'self_defense',
    name: 'Self Defense',
    description: 'Guard yourself for one night against a lethal attack.',
    usageLimit: 1,
    requiresTarget: false,
    targetRequirement: 'none',
  },
  observation: {
    id: 'observation',
    name: 'Observation',
    description: 'Check whether a living guest performed an action tonight.',
    usageLimit: 1,
    requiresTarget: true,
    targetRequirement: 'alive_other',
  },
  anonymous_tip: {
    id: 'anonymous_tip',
    name: 'Anonymous Tip',
    description: 'Deliver one unsigned note to a living guest at dawn.',
    usageLimit: 1,
    requiresTarget: true,
    targetRequirement: 'alive_other',
  },
};

export const ROLE_PRESETS: Record<
  PresetKey,
  {
    label: string;
    playerCount: number;
    description: string;
    roleCounts: Partial<Record<RoleId, number>>;
  }
> = {
  6: {
    label: '6 Players · Intimate',
    playerCount: 6,
    description: 'Fast parlor deduction with core MVP roles.',
    roleCounts: {
      assassin: 1,
      detective: 1,
      doctor: 1,
      joker: 1,
      crew_member: 2,
    },
  },
  8: {
    label: '8 Players · Classic',
    playerCount: 8,
    description: 'Two Imposters against a balanced Crew and Joker.',
    roleCounts: {
      assassin: 1,
      silencer: 1,
      detective: 1,
      doctor: 1,
      joker: 1,
      crew_member: 3,
    },
  },
  10: {
    label: '10 Players · Intrigue',
    playerCount: 10,
    description: 'Adds Manipulator, Sheriff, and deeper investigation mind games.',
    roleCounts: {
      assassin: 1,
      manipulator: 1,
      detective: 1,
      doctor: 1,
      sheriff: 1,
      joker: 1,
      crew_member: 4,
    },
  },
  12: {
    label: '12 Players · Council',
    playerCount: 12,
    description: 'Three Imposters with Bodyguard, Mayor, and Survivor.',
    roleCounts: {
      assassin: 1,
      manipulator: 1,
      silencer: 1,
      detective: 1,
      doctor: 1,
      bodyguard: 1,
      mayor: 1,
      survivor: 1,
      crew_member: 4,
    },
  },
  15: {
    label: '15 Players · Grand Gathering',
    playerCount: 15,
    description: 'Full social web with Tracker, Psychic, and competing agendas.',
    roleCounts: {
      assassin: 1,
      manipulator: 1,
      silencer: 1,
      detective: 1,
      doctor: 1,
      sheriff: 1,
      bodyguard: 1,
      tracker: 1,
      psychic: 1,
      joker: 1,
      survivor: 1,
      crew_member: 4,
    },
  },
  20: {
    label: '20 Players · After Hours',
    playerCount: 20,
    description: 'Experimental flagship distribution: 14 Crew, 4 Imposters, 2 Independent.',
    roleCounts: {
      assassin: 1,
      manipulator: 1,
      silencer: 1,
      accomplice: 1,
      detective: 1,
      doctor: 1,
      sheriff: 1,
      bodyguard: 1,
      joker: 1,
      survivor: 1,
      crew_member: 10,
    },
  },
};

export const SUPPORTED_MIN_PLAYERS = 6;
export const SUPPORTED_MAX_PLAYERS = 20;

export const BALANCED_ROLE_COMPOSITIONS: Record<number, Partial<Record<RoleId, number>>> = {
  6: {
    assassin: 1,
    detective: 1,
    doctor: 1,
    joker: 1,
    crew_member: 2,
  },
  7: {
    assassin: 1,
    detective: 1,
    doctor: 1,
    joker: 1,
    crew_member: 3,
  },
  8: {
    assassin: 1,
    silencer: 1,
    detective: 1,
    doctor: 1,
    joker: 1,
    crew_member: 3,
  },
  9: {
    assassin: 1,
    silencer: 1,
    detective: 1,
    doctor: 1,
    bodyguard: 1,
    joker: 1,
    crew_member: 3,
  },
  10: {
    assassin: 1,
    manipulator: 1,
    detective: 1,
    doctor: 1,
    sheriff: 1,
    joker: 1,
    crew_member: 4,
  },
  11: {
    assassin: 1,
    manipulator: 1,
    detective: 1,
    doctor: 1,
    sheriff: 1,
    bodyguard: 1,
    joker: 1,
    crew_member: 4,
  },
  12: {
    assassin: 1,
    manipulator: 1,
    silencer: 1,
    detective: 1,
    doctor: 1,
    bodyguard: 1,
    mayor: 1,
    survivor: 1,
    crew_member: 4,
  },
  13: {
    assassin: 1,
    manipulator: 1,
    silencer: 1,
    detective: 1,
    doctor: 1,
    sheriff: 1,
    bodyguard: 1,
    mayor: 1,
    survivor: 1,
    crew_member: 4,
  },
  14: {
    assassin: 1,
    manipulator: 1,
    silencer: 1,
    detective: 1,
    doctor: 1,
    sheriff: 1,
    bodyguard: 1,
    tracker: 1,
    joker: 1,
    crew_member: 5,
  },
  15: {
    assassin: 1,
    manipulator: 1,
    silencer: 1,
    detective: 1,
    doctor: 1,
    sheriff: 1,
    bodyguard: 1,
    tracker: 1,
    mayor: 1,
    joker: 1,
    survivor: 1,
    crew_member: 4,
  },
  16: {
    assassin: 1,
    manipulator: 1,
    silencer: 1,
    detective: 1,
    doctor: 1,
    sheriff: 1,
    bodyguard: 1,
    tracker: 1,
    psychic: 1,
    mayor: 1,
    joker: 1,
    survivor: 1,
    crew_member: 4,
  },
  17: {
    assassin: 1,
    manipulator: 1,
    silencer: 1,
    accomplice: 1,
    detective: 1,
    doctor: 1,
    sheriff: 1,
    bodyguard: 1,
    tracker: 1,
    mayor: 1,
    joker: 1,
    survivor: 1,
    crew_member: 5,
  },
  18: {
    assassin: 1,
    manipulator: 1,
    silencer: 1,
    accomplice: 1,
    detective: 1,
    doctor: 1,
    sheriff: 1,
    bodyguard: 1,
    tracker: 1,
    psychic: 1,
    mayor: 1,
    joker: 1,
    survivor: 1,
    crew_member: 5,
  },
  19: {
    assassin: 1,
    manipulator: 1,
    silencer: 1,
    accomplice: 1,
    detective: 1,
    doctor: 1,
    sheriff: 1,
    bodyguard: 1,
    tracker: 1,
    psychic: 1,
    mayor: 1,
    joker: 1,
    survivor: 1,
    crew_member: 6,
  },
  20: {
    assassin: 1,
    manipulator: 1,
    silencer: 1,
    accomplice: 1,
    detective: 1,
    doctor: 1,
    sheriff: 1,
    bodyguard: 1,
    tracker: 1,
    psychic: 1,
    mayor: 1,
    joker: 1,
    survivor: 1,
    crew_member: 7,
  },
};

/**
 * Deterministic, server-authoritative role distribution for every supported count (6..20).
 * Always includes exactly 1 Assassin, scales Imposters fairly below Crew,
 * respects investigative caps, and never duplicates unique roles.
 */
export function getBalancedRoleCounts(playerCount: number): Partial<Record<RoleId, number>> {
  const clamped = Math.max(
    SUPPORTED_MIN_PLAYERS,
    Math.min(SUPPORTED_MAX_PLAYERS, Math.floor(playerCount))
  );
  return { ...BALANCED_ROLE_COMPOSITIONS[clamped] };
}

export function summarizeRoleComposition(roleCounts: Partial<Record<RoleId, number>>): {
  total: number;
  crew: number;
  imposter: number;
  independent: number;
} {
  let total = 0;
  let crew = 0;
  let imposter = 0;
  let independent = 0;
  for (const [roleId, rawCount] of Object.entries(roleCounts)) {
    const count = rawCount ?? 0;
    if (count <= 0) continue;
    const def = ROLE_REGISTRY[roleId as RoleId];
    if (!def) continue;
    total += count;
    if (def.faction === 'crew') crew += count;
    else if (def.faction === 'imposter') imposter += count;
    else independent += count;
  }
  return { total, crew, imposter, independent };
}

export function createDefaultSettings(
  preset: PresetKey = 6,
  bounds?: { minPlayers?: number; maxPlayers?: number; gameMode?: GameMode }
): RoomSettings {
  const minPlayers = Math.max(
    SUPPORTED_MIN_PLAYERS,
    Math.min(SUPPORTED_MAX_PLAYERS, Math.round(bounds?.minPlayers ?? SUPPORTED_MIN_PLAYERS))
  );
  const maxPlayers = Math.max(
    minPlayers,
    Math.min(SUPPORTED_MAX_PLAYERS, Math.round(bounds?.maxPlayers ?? SUPPORTED_MAX_PLAYERS))
  );
  const balanced = getBalancedRoleCounts(minPlayers);
  const enabledRoles = Object.keys(balanced) as RoleId[];
  return {
    gameMode: normalizeGameMode(bounds?.gameMode),
    minPlayers,
    maxPlayers,
    preset,
    enabledRoles,
    roleCounts: balanced,
    discussionDurationSec: 120,
    votingDurationSec: 60,
    nightActionDurationSec: 30,
    morningDurationSec: 20,
    executionDurationSec: 12,
    roleRevealDurationSec: 18,
    nightIntroDurationSec: 15,
    narratorTextSpeed: 'normal',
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

export function validateRoleSetup(
  playerCount: number,
  roleCounts: Partial<Record<RoleId, number>>
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (playerCount < SUPPORTED_MIN_PLAYERS || playerCount > SUPPORTED_MAX_PLAYERS) {
    errors.push(`Player count must be between ${SUPPORTED_MIN_PLAYERS} and ${SUPPORTED_MAX_PLAYERS}.`);
  }

  let total = 0;
  let imposters = 0;
  let crew = 0;
  let assassins = 0;
  let investigative = 0;

  for (const [roleId, countRaw] of Object.entries(roleCounts)) {
    const count = countRaw ?? 0;
    if (count < 0) {
      errors.push(`Invalid negative count for ${roleId}.`);
      continue;
    }
    if (count === 0) continue;
    const def = ROLE_REGISTRY[roleId as RoleId];
    if (!def) {
      errors.push(`Unknown role: ${roleId}.`);
      continue;
    }
    if (roleId !== 'crew_member' && count > 1) {
      errors.push(`Unique role ${def.name} cannot appear more than once.`);
    }
    total += count;
    if (def.faction === 'imposter') imposters += count;
    if (def.faction === 'crew') crew += count;
    if (roleId === 'assassin') assassins += count;
    if (roleId === 'detective' || roleId === 'sheriff' || roleId === 'tracker' || roleId === 'psychic') {
      investigative += count;
    }
  }

  if (imposters < 1) {
    errors.push('At least 1 Imposter role is required.');
  }
  if (assassins < 1) {
    errors.push('The Assassin role must be included.');
  }
  if (assassins > 1) {
    errors.push('Only 1 Assassin may lead the Imposter faction.');
  }
  if (crew < 2) {
    errors.push('At least 2 Crew roles are required.');
  }
  if (imposters >= crew) {
    errors.push('Imposters cannot start equal to or outnumbering the Crew.');
  }
  if (total !== playerCount) {
    errors.push(`Configured role slots (${total}) do not match player count (${playerCount}).`);
  }
  if (investigative > Math.max(2, Math.floor(playerCount / 4))) {
    errors.push('Too many investigative roles may imbalance deduction.');
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Builds a validated, balanced role pool for any actual player count (6..20).
 * Uses preferredCounts only when it matches playerCount and passes validation;
 * otherwise deterministically derives the balanced composition for playerCount.
 */
export function buildBalancedRolePool(
  playerCount: number,
  preferredCounts?: Partial<Record<RoleId, number>>
): RoleId[] {
  const counts = preferredCounts ?? {};
  const exact = Object.values(counts).reduce((sum, n) => sum + (n ?? 0), 0);
  const chosen =
    exact === playerCount && validateRoleSetup(playerCount, counts).valid
      ? counts
      : getBalancedRoleCounts(playerCount);

  const pool: RoleId[] = [];
  for (const [roleId, count] of Object.entries(chosen)) {
    for (let i = 0; i < (count ?? 0); i++) {
      pool.push(roleId as RoleId);
    }
  }
  return pool;
}
