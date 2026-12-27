import type { Faction, InstinctCardId, RoleDefinition, RoleId } from '../../shared/types.ts';
import {
  INSTINCT_CARD_REGISTRY,
  ROLE_REGISTRY,
} from '../../game/roles/roleRegistry.ts';
import { getExecutionerQuota } from '../../game/engine/roleDistributor.ts';

export type EncyclopediaCategoryId =
  | 'all'
  | 'investigative'
  | 'protective'
  | 'support'
  | 'imposter'
  | 'independent';

export type RoleCategoryId = Exclude<EncyclopediaCategoryId, 'all'>;

export interface EncyclopediaCategoryMeta {
  id: EncyclopediaCategoryId;
  label: string;
  shortLabel: string;
  description: string;
}

export const ENCYCLOPEDIA_CATEGORIES: readonly EncyclopediaCategoryMeta[] = [
  {
    id: 'all',
    label: 'All Roles',
    shortLabel: 'All',
    description: 'Every playable identity across Crew, Imposter, and Independent factions.',
  },
  {
    id: 'investigative',
    label: 'Crew · Investigative',
    shortLabel: 'Investigative',
    description: 'Gather private clues at night to uncover hidden alignments and movement.',
  },
  {
    id: 'protective',
    label: 'Crew · Protective',
    shortLabel: 'Protective',
    description: 'Intercept or ward off lethal night attacks to keep key guests alive.',
  },
  {
    id: 'support',
    label: 'Crew · Support',
    shortLabel: 'Support',
    description: 'Anchor council voting power or deploy one-time Instinct Cards.',
  },
  {
    id: 'imposter',
    label: 'Imposters',
    shortLabel: 'Imposters',
    description: 'Coordinate in secret to reach parity while keeping the Assassin alive.',
  },
  {
    id: 'independent',
    label: 'Independent',
    shortLabel: 'Independent',
    description: 'Pursue personal victory conditions separate from Crew and Imposter teams.',
  },
] as const;

export interface RoleAbilityDetail {
  name: string;
  activation: string;
  timing: string;
  effect: string;
  restrictions: string[];
  usageLimit: string;
  outcomes: string;
}

export interface RoleEncyclopediaEntry {
  id: RoleId;
  /** Live reference to authoritative ROLE_REGISTRY entry */
  definition: RoleDefinition;
  category: RoleCategoryId;
  /** Display alignment/category label without brackets or clutter */
  classificationLabel: string;
  /** Short 1-line subtitle for the role card */
  tagline: string;
  /** Clear explanation of the role's purpose in the match */
  purpose: string;
  /** Exact objective and victory style */
  objective: {
    summary: string;
    winType: 'Team Victory (Crew)' | 'Team Victory (Imposter)' | 'Independent Victory';
    survivalRequired: string;
    details: string[];
  };
  /** Structured ability & mechanics grounded in actionResolver & gameManager */
  ability: RoleAbilityDetail;
  /** Beginner-friendly strategy guidance */
  strategy: {
    playstyle: string;
    keyDecisions: string[];
    commonMistakes: string[];
    tacticalTips: string[];
  };
  /** Verified interactions with other roles & core rules */
  interactions: string[];
  /** Explicit win and loss conditions */
  winLoss: {
    howToWin: string[];
    howToLose: string[];
    specialConditions?: string[];
  };
  /** Optional structured reference tables for complex roles */
  executionerQuotaTable?: Array<{ playerRange: string; quota: number }>;
  instinctCards?: Array<{
    id: InstinctCardId;
    name: string;
    description: string;
    usageLimit: number;
    targeting: string;
    note: string;
  }>;
  /** Quick unboxed facts derived from authoritative engine settings */
  quickFacts: string[];
  /** Extra keywords to improve client-side search */
  searchKeywords: string[];
}

export const ROLE_ORDER: readonly RoleId[] = [
  'assassin',
  'manipulator',
  'silencer',
  'accomplice',
  'detective',
  'sheriff',
  'tracker',
  'psychic',
  'doctor',
  'bodyguard',
  'mayor',
  'crew_member',
  'joker',
  'survivor',
  'executioner',
] as const;

function buildQuickFacts(def: RoleDefinition, extra?: string[]): string[] {
  const facts: string[] = [];
  facts.push(def.actsAtNight ? 'Acts at night' : 'Passive / daytime');
  if (def.usesPerMatch !== undefined) {
    facts.push(
      def.id === 'bodyguard'
        ? `${def.usesPerMatch} intercept charge`
        : `${def.usesPerMatch} use per match`
    );
  }
  if (def.cooldownNights) {
    facts.push(`${def.cooldownNights}-night cooldown`);
  }
  if (def.noConsecutiveRepeat) {
    facts.push('No repeat nights');
  }
  if (def.voteWeight > 1) {
    facts.push(`${def.voteWeight}x vote weight`);
  }
  if (def.faction === 'imposter' && !def.appearsSuspiciousToSheriff) {
    facts.push('Appears clean to Sheriff');
  } else if (def.faction !== 'imposter' && def.appearsSuspiciousToSheriff) {
    facts.push('Appears suspicious to Sheriff');
  }
  if (def.canTargetSelf) {
    facts.push('Can self-target');
  }
  if (extra) facts.push(...extra);
  return facts;
}

const INSTINCT_CARD_NOTES: Record<InstinctCardId, { targeting: string; note: string }> = {
  last_witness: {
    targeting: 'No target required',
    note: 'Reports a brief summary clue about whether a night attack occurred, was prevented, or passed quietly.',
  },
  self_defense: {
    targeting: 'No target required (self)',
    note: 'Protects only you against a lethal Assassin attack for that single night. Does not prevent daytime voting elimination.',
  },
  observation: {
    targeting: 'One other living guest',
    note: 'Checks whether that guest performed a role action or used an Instinct Card tonight. Can be inverted by the Manipulator.',
  },
  anonymous_tip: {
    targeting: 'One other living guest',
    note: 'Slips an unsigned private message (up to 180 characters) under the target’s door at dawn without revealing your name.',
  },
};

const ROLE_ENCYCLOPEDIA_MAP: Record<RoleId, RoleEncyclopediaEntry> = {
  assassin: {
    id: 'assassin',
    definition: ROLE_REGISTRY.assassin,
    category: 'imposter',
    classificationLabel: 'Imposter · Killing',
    tagline: 'Commands the Imposter faction and performs the sole night elimination.',
    purpose:
      'The Assassin is the centerpiece and leader of the Imposter faction. You choose which non-Imposter guest falls each night from Night 2 onward, while directing your allies through deception during the day. Your survival is mandatory for your team.',
    objective: {
      summary: ROLE_REGISTRY.assassin.winCondition,
      winType: 'Team Victory (Imposter)',
      survivalRequired: 'Yes — if the Assassin is eliminated, the Crew wins immediately.',
      details: [
        'Surviving Imposters must reach numerical parity with (equal or outnumber) all other living players (Crew and Independents combined).',
        'You are the only role on your team capable of executing a night elimination.',
      ],
    },
    ability: {
      name: ROLE_REGISTRY.assassin.abilityName,
      activation: 'During the Night Actions phase, choose one eligible living guest outside your faction and confirm your selection. You may also change your target before the night timer expires or choose to Skip.',
      timing: 'Night 2 onward (First Night Truce blocks eliminations on Night 1).',
      effect:
        'Attempts to eliminate the chosen guest during night resolution. Only one faction attack resolves per night.',
      restrictions: [
        'First Night Truce: Assassin attacks are forbidden and rejected on Night 1.',
        'Cannot target yourself or any fellow Imposter ally at night.',
        'Cannot target eliminated players.',
        'Silencer’s Quiet Hour can block your night command if directed at you.',
      ],
      usageLimit: 'Unlimited (once per night starting Night 2).',
      outcomes:
        'If unprotected and unsilenced, the target is eliminated at dawn. If the target is shielded by the Doctor or Self Defense, they survive and receive a narrow-escape notice while the Doctor receives a Shield Held alert (without naming you). If guarded by the Bodyguard, the Bodyguard intercepts the strike instead.',
    },
    strategy: {
      playstyle:
        'Patient, deceptive, and disciplined. Because your elimination immediately ends the game in a Crew victory, staying credible in daytime discussion matters even more than picking the flashiest target.',
      keyDecisions: [
        'Use Night 1 (during the truce) to coordinate cover stories with your allies in Imposter chat.',
        'Prioritize confirmed investigative or protective roles when you can identify them without exposing your own reasoning.',
        'Avoid aggressively defending a caught ally at the risk of drawing votes onto yourself.',
      ],
      commonMistakes: [
        'Revealing too much knowledge about who was silenced or framed.',
        'Tunneling onto one outspoken player when they are likely guarded by a Doctor.',
        'Forgetting that voting out the Joker hands them an independent win and costs the day without reducing your threat.',
      ],
      tacticalTips: [
        'Let your Manipulator or Accomplice steer bold accusations while you keep a measured, helpful Crew tone.',
        'Remember you can freely vote for any living player during the day — including an ally if distancing is needed to survive.',
      ],
    },
    interactions: [
      'No Helper Promotion: If the Assassin falls, the Crew wins immediately even if the Manipulator, Silencer, or Accomplice are still alive.',
      'Doctor & Self Defense: Fully negate your night attack; the target wakes up with a private escape clue and the protecting Doctor is notified that their shield held.',
      'Bodyguard: If your target is unprotected and guarded by the Bodyguard, the Bodyguard takes the strike and falls (unless a Doctor also protected the Bodyguard directly).',
      'Silencer: If silenced (even accidentally by an ally), your kill does not resolve that night.',
      'Detective & Sheriff: You register as Imposter to the Detective and Suspicious to the Sheriff unless inverted by the Manipulator.',
      'Tracker & Observation: Your night attack counts as leaving your room / acting at night.',
      'Executioner: If you eliminate an Executioner’s active mark at night, the mark does not count for the Executioner and is automatically replaced with another living guest.',
      'Joker: If you kill the Joker at night, the Joker fails their daytime-vote objective.',
    ],
    winLoss: {
      howToWin: [
        'Remain alive while surviving Imposters equal or outnumber all other living players (Crew plus living Independents).',
      ],
      howToLose: [
        'You are eliminated by daytime vote (immediate Crew victory).',
        'Every Imposter is eliminated.',
      ],
      specialConditions: [
        'Exactly one Assassin is present in every valid room setup (6–20 players).',
        'Living Imposters share private Imposter chat when enabled in room settings and can see fellow living Imposters.',
      ],
    },
    quickFacts: buildQuickFacts(ROLE_REGISTRY.assassin, ['Night 1 Truce', 'No helper promotion']),
    searchKeywords: ['killer', 'murder', 'leader', 'syndicate', 'mafia', 'truce', 'imposter'],
  },

  manipulator: {
    id: 'manipulator',
    definition: ROLE_REGISTRY.manipulator,
    category: 'imposter',
    classificationLabel: 'Imposter · Deception',
    tagline: 'Inverts nighttime investigation and tracking reports on a chosen guest.',
    purpose:
      'The Manipulator turns the Crew’s own evidence against them. By distorting readings on an ally or an innocent guest, you create conflicting testimonies that stall daytime consensus and buy precious nights for the Assassin.',
    objective: {
      summary: ROLE_REGISTRY.manipulator.winCondition,
      winType: 'Team Victory (Imposter)',
      survivalRequired: 'No — you win with the Imposter faction if they reach parity, even if eliminated earlier, as long as the Assassin survives.',
      details: [
        'Support the Assassin and help Imposters reach numerical parity with all non-Imposter living guests.',
        'You do not have an independent kill ability.',
      ],
    },
    ability: {
      name: ROLE_REGISTRY.manipulator.abilityName,
      activation: 'During Night Actions, select any living guest (including yourself) and confirm. You may change your choice before the deadline or Skip.',
      timing: 'Every night (including Night 1).',
      effect:
        'Applies a false trail to your target for that night. Any Detective, Sheriff, Tracker, or Observation check targeting that player tonight returns the inverted result.',
      restrictions: [
        'Can only target living players (yourself or others).',
        'Does not affect the Psychic’s Lingering Echo because the Psychic only inspects eliminated players.',
        'Blocked completely if silenced by the Silencer.',
      ],
      usageLimit: 'Unlimited (once per night).',
      outcomes:
        'If an investigator examines your target tonight, they receive a convincing opposite report (e.g., an Imposter reads clean/not Imposter, a Crew guest reads suspicious/Imposter, a quiet guest looks active, or an active guest looks quiet). If nobody checks your target, the trail passes unnoticed.',
    },
    strategy: {
      playstyle:
        'Analytical and disruptive. Think like the Crew’s investigators: predict who they will check tonight and invert that person to shatter trust.',
      keyDecisions: [
        'Use False Trail on the Assassin or yourself on nights when investigators are likely to check you.',
        'Target a vocal, trusted Crew guest to potentially bait an investigator into calling them suspicious.',
        'Coordinate with the Silencer so you do not waste False Trail on someone who is already locked out of acting.',
      ],
      commonMistakes: [
        'Targeting the same player the Assassin kills, wasting your trail before it can confuse the room.',
        'Forgetting that Tracker checks also invert — framing a passive guest as having left their room can backfire if they claim Guest with no night action.',
      ],
      tacticalTips: [
        'You can target yourself because False Trail permits self-targeting.',
        'If an investigator exposes a fake-sounding report, calmly question their credibility rather than loudly defending the framed player.',
      ],
    },
    interactions: [
      'Detective: Flips the reported faction check (Imposter ↔ not Imposter).',
      'Sheriff: Flips the suspicion result (suspicious ↔ clean), including on the Accomplice or Joker.',
      'Tracker: Flips hallway watch (left their room ↔ remained inside all night).',
      'Observation (Instinct Card): Flips activity detection (noticed activity ↔ appeared quiet).',
      'Psychic: No effect — Lingering Echo inspects only eliminated guests and always reads their true faction.',
      'Silencer: If silenced, your False Trail does not apply that night.',
      'Tracker / Observation on you: Using False Trail counts as leaving your room / acting tonight.',
      'Assassin Death: If the Assassin falls, the Crew wins immediately even if you are alive.',
    ],
    winLoss: {
      howToWin: [
        'Surviving Imposters reach numerical parity with all other living guests while the Assassin remains alive.',
      ],
      howToLose: [
        'The Assassin is eliminated (instant Crew victory).',
        'All Imposters are eliminated.',
      ],
    },
    quickFacts: buildQuickFacts(ROLE_REGISTRY.manipulator, ['Inverts 4 checks', 'No kill']),
    searchKeywords: ['framer', 'invert', 'corrupt', 'deception', 'fake', 'investigation', 'imposter'],
  },

  silencer: {
    id: 'silencer',
    definition: ROLE_REGISTRY.silencer,
    category: 'imposter',
    classificationLabel: 'Imposter · Control',
    tagline: 'Blocks one other living guest from completing their night ability.',
    purpose:
      'The Silencer disrupts the Crew’s tempo by cutting off key protective, investigative, or Instinct Card actions before they resolve. A well-timed Quiet Hour can open a safe attack window for the Assassin or silence an emerging lead.',
    objective: {
      summary: ROLE_REGISTRY.silencer.winCondition,
      winType: 'Team Victory (Imposter)',
      survivalRequired: 'No — you win with your faction if Imposters reach parity with the Assassin alive.',
      details: [
        'Neutralize critical Crew powers at night and support the Assassin in daytime votes.',
        'You have no independent night kill.',
      ],
    },
    ability: {
      name: ROLE_REGISTRY.silencer.abilityName,
      activation: 'During Night Actions, choose one other living guest and confirm. You may change targets before the night deadline or Skip.',
      timing: 'Every night (including Night 1).',
      effect:
        'Prevents the target’s night ability AND any Instinct Card action they attempt from resolving that night. The target receives a private “An Unseen Interference” notice at dawn.',
      restrictions: [
        'Cannot target yourself or eliminated guests.',
        'Can technically target fellow Imposters (the UI warns you with Ally Caution), so take care not to block the Assassin or Manipulator.',
        'Does not stop daytime voting or chat.',
      ],
      usageLimit: 'Unlimited (once per night).',
      outcomes:
        'The blocked player’s action does not execute. Importantly, silenced players do NOT lose single-use charges (Bodyguard, Psychic, Instinct Cards), do NOT trigger Sheriff cooldown, and do NOT update the Doctor’s consecutive-protection lock.',
    },
    strategy: {
      playstyle:
        'Tactical denial. Target whoever poses the greatest immediate threat to the Assassin’s attack or cover story.',
      keyDecisions: [
        'Silence a suspected Doctor on the same night the Assassin strikes a high-value target.',
        'Block a suspected Detective or Sheriff to delay exposure by another full cycle.',
        'Remember you can silence someone twice in a row if they are the biggest obstacle.',
      ],
      commonMistakes: [
        'Accidentally selecting a fellow Imposter ally and canceling the Assassin’s night strike.',
        'Assuming silencing a Psychic or Bodyguard permanently burns their single-use charge — it only delays it by one night.',
      ],
      tacticalTips: [
        'Pay attention to dawn claims: if a player announces they were blocked by unseen interference, keep your reaction neutral.',
        'Night 1 is great for testing who claims an active role at dawn without tipping off the Assassin’s later plans.',
      ],
    },
    interactions: [
      'Resource Preservation: Silenced players never lose limited-use charges, Instinct Cards, cooldowns, or consecutive-protection availability.',
      'Assassin: If you mistakenly silence your own Assassin, their kill is blocked with an “Order Interrupted” notice.',
      'Doctor & Self Defense: If silenced, their protection fails, leaving their target vulnerable.',
      'Bodyguard: If silenced, they cannot intercept an attack that night and keep their charge.',
      'Detective / Sheriff / Tracker / Psychic: Receive no report if silenced.',
      'Tracker & Observation: Quiet Hour counts as leaving your room / acting at night.',
      'Assassin Death: Crew wins immediately if the Assassin is eliminated.',
    ],
    winLoss: {
      howToWin: [
        'Surviving Imposters equal or outnumber all other living guests while the Assassin remains alive.',
      ],
      howToLose: [
        'The Assassin is eliminated (instant Crew victory).',
        'All Imposters are eliminated.',
      ],
    },
    quickFacts: buildQuickFacts(ROLE_REGISTRY.silencer, ['Blocks Instinct Cards', 'Preserves target charges']),
    searchKeywords: ['roleblock', 'mute', 'block', 'interrupt', 'quiet', 'control', 'imposter'],
  },

  accomplice: {
    id: 'accomplice',
    definition: ROLE_REGISTRY.accomplice,
    category: 'imposter',
    classificationLabel: 'Imposter · Stealth',
    tagline: 'A concealed Imposter operative who appears clean to the Sheriff.',
    purpose:
      'The Accomplice is the Imposter faction’s ultimate infiltrator. Because you have no active night action and pass the Sheriff’s suspicion check cleanly, you can earn high trust in the circle and shield your Assassin during decisive daytime votes.',
    objective: {
      summary: ROLE_REGISTRY.accomplice.winCondition,
      winType: 'Team Victory (Imposter)',
      survivalRequired: 'No — your faction wins as long as Imposters reach parity while the Assassin stays alive.',
      details: [
        'Protect the Assassin’s cover and help swing daytime discussions and ballots.',
        'Appear clean under Sheriff scrutiny and leave no nighttime footsteps.',
      ],
    },
    ability: {
      name: ROLE_REGISTRY.accomplice.abilityName,
      activation: 'Passive — always active automatically with no button or night prompt.',
      timing: 'Continuous throughout the match.',
      effect:
        'Your aura appears clean to the Sheriff’s Suspicion Check, and because you never act at night, Tracker and Observation see you staying inside all night.',
      restrictions: [
        'No night action and no kill ability.',
        'The Detective still identifies you as belonging to the Imposter faction (unless the Manipulator inverts that check).',
        'The Psychic still senses your true Imposter faction if you are eliminated and examined.',
      ],
      usageLimit: 'Always active (passive).',
      outcomes:
        'If checked by an unmanipulated Sheriff, the Sheriff receives a clean report. You participate fully in Imposter chat (when enabled) and daytime voting.',
    },
    strategy: {
      playstyle:
        'Social anchor and body-shield in debate. Your greatest weapon is appearing completely ordinary while steering the room subtly.',
      keyDecisions: [
        'Act as a cooperative, level-headed Crew guest so investigators vouch for you.',
        'When the Assassin draws heat, offer plausible alternative suspects rather than jumping blindly to their defense.',
        'If a Detective targets you, ask the Manipulator for False Trail cover or pivot focus toward contradicting reports.',
      ],
      commonMistakes: [
        'Claiming you are invincible against all investigations — the Detective still catches you!',
        'Over-coordinating with the Assassin in public chat so your deaths or votes visibly mirror each other.',
      ],
      tacticalTips: [
        'A clean Sheriff report on you is gold — use that earned credibility to break late-game ties in your faction’s favor.',
        'Because you never leave your room at night, Tracker reports will back up a low-profile alibi like Guest or Mayor.',
      ],
    },
    interactions: [
      'Sheriff: Appears clean (`appearsSuspiciousToSheriff = false`). If the Manipulator targets you, you ironically flip to appearing suspicious!',
      'Detective: Still shows as belonging to the Imposter faction unless the Manipulator applies False Trail.',
      'Tracker & Observation: Always reads as remaining inside / quiet because you have no night action.',
      'Psychic: If eliminated, Lingering Echo reads your true Imposter faction.',
      'Assassin Death: Crew wins immediately if the Assassin falls, even if you remain alive.',
    ],
    winLoss: {
      howToWin: [
        'Surviving Imposters reach numerical parity with all other living guests while the Assassin stays alive.',
      ],
      howToLose: [
        'The Assassin is eliminated (instant Crew victory).',
        'Every Imposter is eliminated.',
      ],
    },
    quickFacts: buildQuickFacts(ROLE_REGISTRY.accomplice, ['Detected by Detective', 'No footsteps']),
    searchKeywords: ['stealth', 'godfather', 'alibi', 'clean', 'infiltrator', 'passive', 'imposter'],
  },

  detective: {
    id: 'detective',
    definition: ROLE_REGISTRY.detective,
    category: 'investigative',
    classificationLabel: 'Crew · Investigative',
    tagline: 'Examines one living guest every night to learn if they belong to the Imposter faction.',
    purpose:
      'The Detective is the Crew’s primary source of reliable faction truth. Unlike the Sheriff, your inquiry pierces through the Accomplice’s alibi and does not trigger on the Joker — making your dawn reports the backbone of town deduction.',
    objective: {
      summary: ROLE_REGISTRY.detective.winCondition,
      winType: 'Team Victory (Crew)',
      survivalRequired: 'No — if the Crew eliminates the Assassin or all Imposters after you fall, you still win with your team.',
      details: [
        'Identify Imposters (especially the Assassin) through nightly checks and guide the council toward accurate daytime votes.',
      ],
    },
    ability: {
      name: ROLE_REGISTRY.detective.abilityName,
      activation: 'During Night Actions, select one other living guest and confirm. You may change your choice before the deadline or Skip.',
      timing: 'Every night (including Night 1) with no cooldown.',
      effect:
        'Privately tells you at dawn whether the target belongs to the Imposter faction or does not belong to the Imposter faction.',
      restrictions: [
        'Cannot target yourself or eliminated players.',
        'Does not distinguish between Crew and Independent roles — both report as “does not belong to the Imposter faction.”',
        'Can be inverted by the Manipulator’s False Trail or blocked by the Silencer.',
      ],
      usageLimit: 'Unlimited (once per night).',
      outcomes:
        'You receive a private Detective Report at dawn. If silenced, you receive an interference notice instead of a report.',
    },
    strategy: {
      playstyle:
        'Discreet early, decisive late. Gather at least one or two solid readings before announcing your role so the Doctor and Bodyguard can respond or the Assassin cannot cut you off too early.',
      keyDecisions: [
        'Night 1 is safe to gather info because the Assassin cannot kill on Night 1.',
        'Share cleared names carefully so Imposters do not immediately target confirmed Crew.',
        'Cross-reference surprising results with the Tracker, Sheriff, or Psychic to spot possible Manipulator inversion.',
      ],
      commonMistakes: [
        'Revealing yourself on Day 1 with zero leads, painting a target on your back before gaining value.',
        'Treating a “not Imposter” report as proof of Crew — Independents (Joker, Survivor, Executioner) also return not Imposter.',
        'Assuming one inverted reading guarantees guilt without checking if a Manipulator is in play.',
      ],
      tacticalTips: [
        'If you hit an Imposter result on a quiet guest, remember you pierce the Accomplice’s clean aura!',
        'Ask a suspected Doctor or Bodyguard to protect you only after deciding the public reveal is worth the risk.',
      ],
    },
    interactions: [
      'Accomplice: Still detected as belonging to the Imposter faction (unlike the Sheriff check).',
      'Joker, Survivor & Executioner: All report as NOT belonging to the Imposter faction.',
      'Manipulator: False Trail inverts your report (Imposter ↔ not Imposter) if applied to your target that night.',
      'Silencer: Blocks your inquiry for that night and gives you a private interference notice.',
      'Tracker & Observation: Using Night Inquiry counts as leaving your room / acting at night.',
    ],
    winLoss: {
      howToWin: [
        'Eliminate the Assassin (instant Crew victory).',
        'Eliminate every Imposter from the gathering.',
      ],
      howToLose: [
        'Surviving Imposters reach numerical parity with all other living guests.',
      ],
    },
    quickFacts: buildQuickFacts(ROLE_REGISTRY.detective, ['Pierces Accomplice', 'Independents read non-Imposter']),
    searchKeywords: ['investigator', 'inquiry', 'cop', 'clues', 'faction', 'crew', 'town'],
  },

  sheriff: {
    id: 'sheriff',
    definition: ROLE_REGISTRY.sheriff,
    category: 'investigative',
    classificationLabel: 'Crew · Investigative',
    tagline: 'Sweeps one guest every other night to see if they appear suspicious or clean.',
    purpose:
      'The Sheriff provides supplementary suspicion checks to verify claims and pressure elusive suspects. Because your check runs on a 1-night recharge cycle and can be fooled by the Accomplice or triggered by the Joker, pairing your notes with other Crew leads is vital.',
    objective: {
      summary: ROLE_REGISTRY.sheriff.winCondition,
      winType: 'Team Victory (Crew)',
      survivalRequired: 'No — you win with the Crew even if eliminated before victory is reached.',
      details: [
        'Support the Crew by testing suspicious guests on active nights and carefully evaluating who may be concealed or framed.',
      ],
    },
    ability: {
      name: ROLE_REGISTRY.sheriff.abilityName,
      activation: 'On active nights, choose one other living guest and confirm. You may change targets before the deadline or Skip.',
      timing: 'Every other night (1-night cooldown after a successful non-silenced check).',
      effect:
        'Privately tells you at dawn whether the chosen guest appears “suspicious” or “clean.”',
      restrictions: [
        '1-night recharge after each completed (non-silenced) check — you are skipped in the prompt queue on recharging nights.',
        'Cannot target yourself or eliminated players.',
        'Accomplice appears clean despite being an Imposter.',
        'Joker appears suspicious despite being Independent.',
        'Manipulator’s False Trail inverts the result; Silencer blocks the check (without starting the cooldown).',
      ],
      usageLimit: 'Unlimited across the match, usable every other night (cooldown: 1 night).',
      outcomes:
        'You receive a private Sheriff Check at dawn. If silenced, you do NOT trigger the 1-night cooldown and remain eligible next night.',
    },
    strategy: {
      playstyle:
        'Deliberate and collaborative. Since every check costs two nights of waiting, pick high-impact guests whose alignment unlocks voting decisions for the whole room.',
      keyDecisions: [
        'Save your active night for players shaping the vote rather than inactive guests.',
        'When you get a “suspicious” reading, remember it could be an Imposter, the Joker fishing for exile, or a Manipulator-framed guest.',
      ],
      commonMistakes: [
        'Blindly insisting a “suspicious” target must be voted out immediately — you might hand the Joker a victory.',
        'Assuming a “clean” target cannot be an Imposter — the Accomplice passes your check cleanly.',
      ],
      tacticalTips: [
        'If the Detective is alive, compare notes subtly: Detective saying “not Imposter” plus Sheriff saying “suspicious” strongly points to Joker or Manipulator interference.',
        'Skip or pause before revealing if you are unsure; recharging nights are safer when the Assassin does not know you are the Sheriff.',
      ],
    },
    interactions: [
      'Accomplice: Appears clean to your check (`appearsSuspiciousToSheriff = false`).',
      'Joker: Appears suspicious to your check (`appearsSuspiciousToSheriff = true`).',
      'Assassin, Manipulator & Silencer: Appear suspicious (unless inverted by Manipulator).',
      'Survivor, Executioner & all Crew roles: Appear clean (unless inverted by Manipulator).',
      'Manipulator: False Trail flips suspicious ↔ clean on your target that night.',
      'Silencer: Blocks your check that night; crucially, your 1-night cooldown does NOT start when silenced.',
      'Tracker & Observation: Performing a check counts as leaving your room / acting at night.',
    ],
    winLoss: {
      howToWin: [
        'Eliminate the Assassin (instant Crew victory).',
        'Eliminate every Imposter from the gathering.',
      ],
      howToLose: [
        'Surviving Imposters reach numerical parity with all other living guests.',
      ],
    },
    quickFacts: buildQuickFacts(ROLE_REGISTRY.sheriff, ['Accomplice reads clean', 'Joker reads suspicious']),
    searchKeywords: ['suspicion', 'cooldown', 'check', 'law', 'clean', 'crew', 'town'],
  },

  tracker: {
    id: 'tracker',
    definition: ROLE_REGISTRY.tracker,
    category: 'investigative',
    classificationLabel: 'Crew · Investigative',
    tagline: 'Watches whether a chosen guest left their room during the night.',
    purpose:
      'The Tracker exposes inconsistencies between who players claim to be and whether they actually acted after dark. Passive roles like Mayor, Accomplice, Survivor, Joker, and Executioner never leave their rooms — catching someone moving is a strong clue.',
    objective: {
      summary: ROLE_REGISTRY.tracker.winCondition,
      winType: 'Team Victory (Crew)',
      survivalRequired: 'No — you win with the Crew even if eliminated.',
      details: [
        'Verify night-action claims and expose guests lying about staying inside.',
      ],
    },
    ability: {
      name: ROLE_REGISTRY.tracker.abilityName,
      activation: 'During Night Actions, select one other living guest and confirm. You may change targets before the deadline or Skip.',
      timing: 'Every night (no cooldown).',
      effect:
        'Privately tells you at dawn whether your target “left their room during the night” or “remained inside all night.”',
      restrictions: [
        'Does NOT reveal whom the target visited or which ability they used.',
        'Cannot target yourself or eliminated players.',
        'Only tracks non-silenced role abilities targeting someone — does NOT detect Instinct Card uses alone or passive roles.',
        'Inverted by Manipulator’s False Trail; blocked by Silencer.',
      ],
      usageLimit: 'Unlimited (once per night).',
      outcomes:
        'You receive a private Hallway Watch report at dawn. If your target was silenced that night, their visit never resolves so they appear to have remained inside (unless Manipulator inverted it).',
    },
    strategy: {
      playstyle:
        'Lie-detector. You shine brightest when players start claiming roles during daytime discussion.',
      keyDecisions: [
        'Track players who claim passive roles (Mayor, Guest, Survivor) — seeing them leave their room exposes a lie.',
        'Note that silenced players do not complete their role action and therefore do not register as visiting.',
      ],
      commonMistakes: [
        'Assuming “left their room” automatically means Imposter — Detective, Sheriff, Doctor, Bodyguard, and Psychic all leave their rooms when acting.',
        'Revealing a tracked Doctor or Bodyguard unnecessarily, handing the Assassin a priority target.',
      ],
      tacticalTips: [
        'Remember: Night 1 still sees Manipulator, Silencer, Detective, Sheriff, Doctor, and Bodyguard leaving their rooms even though the Assassin cannot kill yet.',
        'Cross-check your movement reports against dawn block notices and Manipulator possibilities.',
      ],
    },
    interactions: [
      'Role Visits Tracked: Assassin (Night 2+), Manipulator, Silencer, Detective, Sheriff, Doctor, Bodyguard, Tracker, and Psychic count as leaving their room when not silenced.',
      'Passive / Non-Visit Roles: Accomplice, Mayor, Joker, Survivor, and Executioner always remain inside. Guest Instinct Cards are not counted in Hallway Watch.',
      'Manipulator: False Trail inverts your report (left room ↔ remained inside).',
      'Silencer on Target: A silenced player’s ability never resolves, so they do not register as visiting.',
      'Silencer on You: Blocks your Hallway Watch report for the night.',
    ],
    winLoss: {
      howToWin: [
        'Eliminate the Assassin (instant Crew victory).',
        'Eliminate every Imposter from the gathering.',
      ],
      howToLose: [
        'Surviving Imposters reach numerical parity with all other living guests.',
      ],
    },
    quickFacts: buildQuickFacts(ROLE_REGISTRY.tracker, ['Tracks role visits', 'No target identity']),
    searchKeywords: ['footsteps', 'watch', 'movement', 'visit', 'hallway', 'crew', 'town'],
  },

  psychic: {
    id: 'psychic',
    definition: ROLE_REGISTRY.psychic,
    category: 'investigative',
    classificationLabel: 'Crew · Investigative',
    tagline: 'Receives one guaranteed faction clue about an eliminated guest.',
    purpose:
      'The Psychic delivers incorruptible truth from beyond the grave. Especially valuable when roles are hidden on elimination (`revealRoleOnElimination` off) or when verifying whether a fallen guest was Crew, Imposter, or Independent.',
    objective: {
      summary: ROLE_REGISTRY.psychic.winCondition,
      winType: 'Team Victory (Crew)',
      survivalRequired: 'No — you win with the Crew even if eliminated.',
      details: [
        'Spend your single Lingering Echo wisely to clarify a key elimination and steer the remaining Crew.',
      ],
    },
    ability: {
      name: ROLE_REGISTRY.psychic.abilityName,
      activation: 'Once at least one player has been eliminated, select any eliminated guest during Night Actions and confirm. You may change targets before the deadline or Skip to save it for a later night.',
      timing: 'Any night after at least one player has been eliminated (locked until then).',
      effect:
        'Privately tells you the eliminated guest’s true faction: “stood with the guests” (Crew), “moved among shadows” (Imposter), or “served only themselves” (Independent).',
      restrictions: [
        'Single use per match (usesRemaining: 1).',
        'Targets eliminated players ONLY — cannot target living players.',
        'Unavailable until at least one elimination has occurred.',
        'Blocked if silenced by the Silencer, though your single charge is NOT spent when silenced.',
      ],
      usageLimit: '1 use per match.',
      outcomes:
        'At dawn, you receive a Lingering Echo report naming the fallen guest’s true faction. Skipping preserves the charge for future nights.',
    },
    strategy: {
      playstyle:
        'Measured mid-to-late-game verifier. Save your echo for an elimination whose alignment genuinely unlocks the rest of the match.',
      keyDecisions: [
        'Wait for a controversial daytime vote or an unexpected night death where knowing the victim’s faction resolves two competing stories.',
        'Remember: if the room already reveals roles on elimination, your echo can confirm nothing — wait until your group plays with hidden reveals or use it to read any ambiguous departure.',
      ],
      commonMistakes: [
        'Spending your single charge prematurely on someone whose faction was already publicly revealed.',
        'Forgetting that Manipulator CANNOT corrupt dead targets — your Lingering Echo always reflects true faction.',
      ],
      tacticalTips: [
        'Your reading clearly separates all three factions (Crew vs. Imposter vs. Independent), unlike the Detective who groups Crew and Independent together.',
        'Because your ability targets only dead players, even being checked by the Sheriff reads clean.',
      ],
    },
    interactions: [
      'Manipulator Immune: Manipulator can only target living players, so Lingering Echo cannot be inverted.',
      'Accomplice: Reads honestly as “moved among shadows” (Imposter).',
      'Joker, Survivor & Executioner: All read as “served only themselves” (Independent).',
      'Silencer: If silenced on the night you use Lingering Echo, no clue is delivered and your 1 charge is preserved.',
      'Tracker & Observation: Using Lingering Echo counts as leaving your room / acting tonight.',
    ],
    winLoss: {
      howToWin: [
        'Eliminate the Assassin (instant Crew victory).',
        'Eliminate every Imposter from the gathering.',
      ],
      howToLose: [
        'Surviving Imposters reach numerical parity with all other living guests.',
      ],
    },
    quickFacts: buildQuickFacts(ROLE_REGISTRY.psychic, ['Dead targets only', 'Immune to Manipulator']),
    searchKeywords: ['medium', 'dead', 'spirit', 'echo', 'grave', 'faction', 'crew', 'town'],
  },

  doctor: {
    id: 'doctor',
    definition: ROLE_REGISTRY.doctor,
    category: 'protective',
    classificationLabel: 'Crew · Protective',
    tagline: 'Shields one living guest each night from a lethal Assassin attack.',
    purpose:
      'The Doctor is the Crew’s recurring defensive pillar. By anticipating the Assassin’s next target, you can deny an entire night of Imposter progress — and privately confirm that your medical shield actually stopped a strike.',
    objective: {
      summary: ROLE_REGISTRY.doctor.winCondition,
      winType: 'Team Victory (Crew)',
      survivalRequired: 'No — you win with the Crew even if eliminated.',
      details: [
        'Keep crucial investigative, voting, or confirmed Crew players alive long enough to expose the Assassin.',
      ],
    },
    ability: {
      name: ROLE_REGISTRY.doctor.abilityName,
      activation: 'During Night Actions, select any living guest (including yourself) except whoever you protected last night, and confirm. You may change targets before the deadline or Skip.',
      timing: 'Every night (including Night 1).',
      effect:
        'Protects the chosen living player from a lethal night attack that night. If the Assassin strikes your protected target, the attack fails, your target receives “A Narrow Escape,” and you receive a private “Shield Held” notice.',
      restrictions: [
        'No consecutive repeat: you CANNOT protect the same player two nights in a row (including yourself).',
        'Does NOT prevent daytime vote elimination.',
        'Does NOT block Silencer interference or Manipulator framing.',
        'Blocked if silenced by the Silencer (and silencing does NOT lock out that target for the next night).',
      ],
      usageLimit: 'Unlimited (once per night, rotating targets).',
      outcomes:
        'If your target is attacked and you are not silenced, they survive and you get private confirmation that your shield held (without naming the attacker). If nobody attacks them, nothing is announced.',
    },
    strategy: {
      playstyle:
        'Anticipation and bluffing. Try to think one night ahead of the Assassin rather than reacting predictably.',
      keyDecisions: [
        'Alternate protection between yourself and a revealed Detective, Mayor, or trusted Crew voice.',
        'Be cautious on Night 1: the Assassin cannot kill on Night 1, so picking yourself on Night 1 locks you out of protecting yourself on Night 2 when kills actually start!',
      ],
      commonMistakes: [
        'Self-protecting on Night 1 during the First Night Truce — that leaves you unable to self-protect on Night 2.',
        'Broadcasting exactly whom you will protect tonight in public chat, letting the Assassin strike someone else.',
      ],
      tacticalTips: [
        'You can also save the Bodyguard if you protect the Bodyguard directly on the night they intercept an attack!',
        'If you get a Shield Held notice, think carefully before revealing it — knowing who was targeted confirms someone the Assassin wanted dead.',
      ],
    },
    interactions: [
      'Bodyguard Priority: If both Doctor and Bodyguard guard the attacked player, the Doctor’s shield resolves first — the target lives, the Bodyguard does NOT die, and the Bodyguard keeps their intercept charge.',
      'Saving the Bodyguard: If the Doctor protects the Bodyguard directly while the Bodyguard intercepts an attack on another guest, BOTH survive — the Bodyguard’s duty is fulfilled and their charge is spent.',
      'Assassin: Negates the Assassin’s night strike; Doctor receives “Shield Held” and target receives “A Narrow Escape.”',
      'Silencer: If silenced, your shield does not apply and your consecutive-protection target lock is NOT updated.',
      'Tracker & Observation: Protecting someone counts as leaving your room / acting at night.',
      'Self Defense Instinct Card: Stacks safely with the same resolution step; either prevents death.',
    ],
    winLoss: {
      howToWin: [
        'Eliminate the Assassin (instant Crew victory).',
        'Eliminate every Imposter from the gathering.',
      ],
      howToLose: [
        'Surviving Imposters reach numerical parity with all other living guests.',
      ],
    },
    quickFacts: buildQuickFacts(ROLE_REGISTRY.doctor, ['Shield Held alert', 'Can save Bodyguard']),
    searchKeywords: ['heal', 'save', 'protect', 'shield', 'medic', 'ward', 'crew', 'town'],
  },

  bodyguard: {
    id: 'bodyguard',
    definition: ROLE_REGISTRY.bodyguard,
    category: 'protective',
    classificationLabel: 'Crew · Protective',
    tagline: 'Intercepts one lethal night attack meant for another living guest.',
    purpose:
      'The Bodyguard is the Crew’s sworn insurance policy for decisive nights. You step in front of a lethal strike meant for a critical ally — and crucially, your single intercept charge is only consumed when an attack actually happens.',
    objective: {
      summary: ROLE_REGISTRY.bodyguard.winCondition,
      winType: 'Team Victory (Crew)',
      survivalRequired: 'No — sacrificing yourself to save a key ally can still lead to a Crew victory.',
      details: [
        'Protect an indispensable Crew member (like a revealed Detective or Mayor) at the moment the Assassin is most likely to strike.',
      ],
    },
    ability: {
      name: ROLE_REGISTRY.bodyguard.abilityName,
      activation: 'During Night Actions, select one other living guest and confirm. You may change targets before the deadline or Skip.',
      timing: 'Every night while your intercept charge remains (1 actual intercept per match).',
      effect:
        'If your guarded guest is attacked tonight (and not already saved by Doctor or Self Defense), you intercept the strike in their place. Your ward survives with a private “Shielded in the Dark” notice, and you fall as a bodyguard sacrifice.',
      restrictions: [
        'Cannot guard yourself or eliminated guests.',
        'One actual interception per match (charge is spent ONLY when an intercept occurs).',
        'Does NOT block daytime vote elimination.',
        'Blocked if silenced by the Silencer (charge is preserved).',
      ],
      usageLimit: '1 successful intercept per match (reusable until triggered).',
      outcomes:
        'If your ward is NOT attacked, or if the Doctor / Self Defense already saved your ward, you keep your charge for future nights. If you intercept an unprotected strike, your charge is spent and you die — unless the Doctor directly protected YOU that night, in which case you survive!',
    },
    strategy: {
      playstyle:
        'Protective commitment. Use your knowledge that the charge stays intact until triggered to guard high-value targets confidently.',
      keyDecisions: [
        'Guard a revealed Detective, Mayor, or verified Crew leader on critical nights (Night 2+ once kills begin).',
        'Keep your identity quiet when possible so Imposters do not silence you before striking your ward.',
      ],
      commonMistakes: [
        'Refusing to use your guard because you assume picking the wrong person wastes it — it only spends when an actual intercept resolves.',
        'Assuming you can guard yourself — Final Intercept targets other living guests only.',
      ],
      tacticalTips: [
        'Coordinate implicitly with the Doctor: if the Doctor knows who you are, they can shield you directly while you intercept an attack on a third player.',
        'If you die via bodyguard sacrifice while marked by an Executioner, you do NOT advance their daytime-vote quota — they receive a replacement mark instead.',
      ],
    },
    interactions: [
      'Charge Preservation: Your single charge is NOT spent if no attack hits your target, if Doctor/Self Defense shielded your target first, or if you were silenced.',
      'Doctor on Your Target: Doctor’s shield resolves first. Your target survives, you stay alive, and your charge stays intact.',
      'Doctor on You: If the Doctor protects YOU on the night you intercept an unprotected attack on your ward, you survive the interception, fulfill your duty, and spend your charge.',
      'Assassin: Intercepts the sole night kill and saves the target.',
      'Silencer: Blocks your interception for that night without spending your charge.',
      'Tracker & Observation: Standing guard counts as leaving your room / acting at night.',
      'Executioner: Dying by bodyguard sacrifice counts as a non-vote death and triggers an automatic replacement mark for any living Executioner targeting you.',
    ],
    winLoss: {
      howToWin: [
        'Eliminate the Assassin (instant Crew victory).',
        'Eliminate every Imposter from the gathering.',
      ],
      howToLose: [
        'Surviving Imposters reach numerical parity with all other living guests.',
      ],
    },
    quickFacts: buildQuickFacts(ROLE_REGISTRY.bodyguard, ['Charge spent only on intercept', 'Cannot self-guard']),
    searchKeywords: ['guard', 'sacrifice', 'intercept', 'shield', 'protect', 'tank', 'crew', 'town'],
  },

  mayor: {
    id: 'mayor',
    definition: ROLE_REGISTRY.mayor,
    category: 'support',
    classificationLabel: 'Crew · Support',
    tagline: 'Daytime secret ballot automatically counts as two votes.',
    purpose:
      'The Mayor wields quiet institutional authority when the council decides who to banish. Your doubled ballot breaks close contests, swings late-game votes, and stays completely secret inside the anonymous vote tally.',
    objective: {
      summary: ROLE_REGISTRY.mayor.winCondition,
      winType: 'Team Victory (Crew)',
      survivalRequired: 'No — you win with the Crew even if eliminated.',
      details: [
        'Use your double-weighted daytime ballot wisely to eliminate Imposters without prematurely painting a target on yourself.',
      ],
    },
    ability: {
      name: ROLE_REGISTRY.mayor.abilityName,
      activation: 'Passive — automatically applied to every daytime vote you cast (including Abstain).',
      timing: 'Every Voting phase while alive.',
      effect:
        'Your secret daytime vote counts with a weight of 2 instead of 1 in the council tally. Ties still eliminate nobody.',
      restrictions: [
        'No active night ability.',
        'Vote weight applies only while alive.',
        'Individual ballots remain secret — only anonymous candidate totals are shown during Execution, though attentive players may notice the total vote count exceeds the living player count by 1.',
      ],
      usageLimit: 'Always active while alive.',
      outcomes:
        'Whichever candidate you vote for (or Abstain) receives +2 vote weight instead of +1.',
    },
    strategy: {
      playstyle:
        'Steady leadership and smart timing. A living Mayor in the final rounds exerts enormous mathematical leverage over Imposters.',
      keyDecisions: [
        'Stay quiet early so the Assassin focuses elsewhere; reveal only when uniting votes against a strong Imposter lead.',
        'Remember abstaining also counts as 2 abstains — vote deliberately when the numbers are tight.',
      ],
      commonMistakes: [
        'Claiming Mayor on Day 1 without Doctor or Bodyguard support.',
        'Assuming a vote with +1 extra total automatically hides that a Mayor exists — clever players count total votes in the anonymous tally.',
      ],
      tacticalTips: [
        'Because you never act at night, Tracker reports verify you stayed inside all night.',
        'You appear clean to the Sheriff unless inverted by the Manipulator.',
      ],
    },
    interactions: [
      'Secret Ballot & Tally: Your 2× weight is added anonymously to your chosen candidate (or abstain count). Individual voters are never revealed.',
      'Ties: Even with double weight, a tie during voting eliminates nobody.',
      'Sheriff: Appears clean (unless inverted by Manipulator).',
      'Tracker & Observation: Always reads as remaining inside / quiet because you have no night ability.',
      'Silencer: Has no effect on your daytime vote weight.',
    ],
    winLoss: {
      howToWin: [
        'Eliminate the Assassin (instant Crew victory).',
        'Eliminate every Imposter from the gathering.',
      ],
      howToLose: [
        'Surviving Imposters reach numerical parity with all other living guests.',
      ],
    },
    quickFacts: buildQuickFacts(ROLE_REGISTRY.mayor, ['Anonymous ballot', 'No night action']),
    searchKeywords: ['double', 'ballot', 'vote', 'weight', 'council', 'leader', 'crew', 'town'],
  },

  crew_member: {
    id: 'crew_member',
    definition: ROLE_REGISTRY.crew_member,
    category: 'support',
    classificationLabel: 'Crew · Support',
    tagline: 'Core Crew guest carrying one random single-use Instinct Card (when enabled).',
    purpose:
      'Guests form the backbone of the manor’s deduction and voting power. It is the only role that can appear multiple times in a match. When Instinct Cards are enabled by the host, every Guest receives one secret single-use tool to swing a critical night.',
    objective: {
      summary: ROLE_REGISTRY.crew_member.winCondition,
      winType: 'Team Victory (Crew)',
      survivalRequired: 'No — you win with the Crew even if eliminated.',
      details: [
        'Listen closely, track contradictions in discussion, vote with discipline, and deploy your Instinct Card at the right hour.',
      ],
    },
    ability: {
      name: ROLE_REGISTRY.crew_member.abilityName,
      activation: 'During Night Actions, if you hold an unused Instinct Card (and room settings allow Instinct Cards), trigger it or Skip to keep it for a later night.',
      timing: 'Any night while alive and your card remains unused.',
      effect:
        'Deploys one random single-use card assigned at match start: Last Witness, Self Defense, Observation, or Anonymous Tip.',
      restrictions: [
        'Limited to 1 Instinct Card per match (only dealt if the host enables Instinct Cards).',
        'Once spent, you have no further night action.',
        'If silenced on the night you play your card, the card fails to resolve and is NOT consumed.',
        'Observation and Anonymous Tip require choosing another living guest.',
      ],
      usageLimit: '1 use per match (single-use card).',
      outcomes:
        'Effect resolves at dawn depending on which card you were dealt. Skipping saves the card for a later night.',
    },
    strategy: {
      playstyle:
        'Sharp observer and fearless voter. Without a recurring role to protect, you can take bold stands and draw heat away from the Detective or Doctor.',
      keyDecisions: [
        'Save Self Defense for Night 2+ (since the Assassin cannot kill on Night 1).',
        'Use Observation on a disputed suspect to see whether they acted at night.',
        'Use Anonymous Tip to pass a warning or lead secretly without revealing your identity.',
      ],
      commonMistakes: [
        'Burning Self Defense on Night 1 during the First Night Truce.',
        'Revealing your exact Instinct Card too early when you can use it to bait Imposters into sloppy claims.',
      ],
      tacticalTips: [
        'Notice that Tracker’s Hallway Watch tracks role actions only — playing an Instinct Card appears to Observation, not to the Tracker.',
        'Multiple Guests exist in most room setups, making it harder for Imposters to tell who holds key active offices.',
      ],
    },
    interactions: [
      'Manipulator & Observation: If you play Observation on a Manipulator-targeted guest, your activity reading is inverted.',
      'Silencer: Blocks any Instinct Card used that night, but preserves the card so you can try again on a future night.',
      'Self Defense & Doctor: Both prevent lethal night attacks from the Assassin.',
      'Anonymous Tip: Delivers an unsigned note (up to 180 characters) directly to the target’s private feed at dawn.',
      'Last Witness: Summarizes whether the previous night saw a fatality, a prevented strike, or quiet.',
    ],
    instinctCards: (['last_witness', 'self_defense', 'observation', 'anonymous_tip'] as InstinctCardId[]).map(
      (id) => ({
        id,
        name: INSTINCT_CARD_REGISTRY[id].name,
        description: INSTINCT_CARD_REGISTRY[id].description,
        usageLimit: INSTINCT_CARD_REGISTRY[id].usageLimit,
        targeting: INSTINCT_CARD_NOTES[id].targeting,
        note: INSTINCT_CARD_NOTES[id].note,
      })
    ),
    winLoss: {
      howToWin: [
        'Eliminate the Assassin (instant Crew victory).',
        'Eliminate every Imposter from the gathering.',
      ],
      howToLose: [
        'Surviving Imposters reach numerical parity with all other living guests.',
      ],
    },
    quickFacts: buildQuickFacts(ROLE_REGISTRY.crew_member, ['Only repeatable role', '4 possible Instinct Cards']),
    searchKeywords: ['guest', 'villager', 'crew', 'town', 'instinct', 'witness', 'tip', 'observation', 'self defense'],
  },

  joker: {
    id: 'joker',
    definition: ROLE_REGISTRY.joker,
    category: 'independent',
    classificationLabel: 'Independent · Solo',
    tagline: 'Wins independently if the council votes you out during the day.',
    purpose:
      'The Joker thrives on controlled chaos. You do not care whether Crew or Imposters win the manor — your sole triumph is persuading the room to banish you by daytime ballot without drawing a fatal night visit from the Assassin.',
    objective: {
      summary: ROLE_REGISTRY.joker.winCondition,
      winType: 'Independent Victory',
      survivalRequired: 'No — you specifically need to be eliminated by daytime vote (NOT killed at night).',
      details: [
        'Be selected as the eliminated player during a daytime Execution tally.',
        'Your win is recorded immediately and independently; the main Crew vs. Imposter match continues unless that vote also fulfills a faction win condition.',
      ],
    },
    ability: {
      name: ROLE_REGISTRY.joker.abilityName,
      activation: 'Passive — triggered automatically if you are voted out during daytime Execution.',
      timing: 'Daytime Voting / Execution phase.',
      effect:
        'Immediately grants you an Independent Victory (`Last Laugh Achieved`). Also registers as suspicious to the Sheriff.',
      restrictions: [
        'No night action.',
        'If killed by the Assassin at night, your objective fails.',
        'If the match ends while you are still alive, you do NOT win.',
      ],
      usageLimit: 'One-time victory trigger upon daytime exile.',
      outcomes:
        'If voted out, you are added to the match’s independent winners and keep that win regardless of which faction finishes the game.',
    },
    strategy: {
      playstyle:
        'Subtle provocation. Make yourself look just suspicious enough to win a vote — never so absurd that everyone recognizes a Joker ploy or the Assassin kills you at night.',
      keyDecisions: [
        'Plant mild contradictions, hesitant defenses, or awkward voting choices that mimic a nervous Imposter.',
        'Remember that you appear suspicious to the Sheriff — getting checked by a Sheriff is one of your strongest win paths.',
      ],
      commonMistakes: [
        'Acting wildly obvious on Day 1 — smart tables ignore obvious Jokers, and cautious Assassins eliminate them at night.',
        'Forgetting that getting checked by the Detective still shows you as “not Imposter,” which can accidentally clear you.',
      ],
      tacticalTips: [
        'Wait until a close Day 2 or Day 3 tie where a frustrated council wants an easy exile.',
        'Since you have no night action, Tracker reports show you stayed inside — claim a low-profile role and slip slightly on details.',
      ],
    },
    interactions: [
      'Sheriff: Appears suspicious (`appearsSuspiciousToSheriff = true`), even though you are Independent!',
      'Detective: Reports that you do NOT belong to the Imposter faction.',
      'Psychic: If eliminated and examined, reads “served only themselves” (Independent).',
      'Manipulator: False Trail flips your Sheriff reading to clean or Detective reading to Imposter.',
      'Parity Count: While alive, you count as a non-Imposter toward Imposter numerical parity.',
      'Non-Ending Win: Winning as Joker does NOT stop the main match unless voting you out simultaneously triggers a Crew or Imposter ending.',
    ],
    winLoss: {
      howToWin: [
        'Be eliminated by daytime council vote during Execution.',
      ],
      howToLose: [
        'Be eliminated by the Assassin at night.',
        'Remain alive when Crew or Imposters end the match.',
      ],
      specialConditions: [
        'Independent victory is preserved even after the main match resolves for the remaining factions.',
      ],
    },
    quickFacts: buildQuickFacts(ROLE_REGISTRY.joker, ['Win by daytime vote', 'Non-ending win']),
    searchKeywords: ['jester', 'fool', 'chaos', 'exile', 'vote out', 'independent', 'neutral'],
  },

  survivor: {
    id: 'survivor',
    definition: ROLE_REGISTRY.survivor,
    category: 'independent',
    classificationLabel: 'Independent · Solo',
    tagline: 'Wins independently simply by remaining alive when the match ends.',
    purpose:
      'The Survivor answers to no flag. Whether Crew triumphs or Imposters seize the hall, you win alongside the ending as long as you are still breathing when the final verdict arrives.',
    objective: {
      summary: ROLE_REGISTRY.survivor.winCondition,
      winType: 'Independent Victory',
      survivalRequired: 'Yes — you must be alive when Crew or Imposters trigger game over.',
      details: [
        'Stay alive until either Crew eliminates the Assassin/all Imposters OR Imposters reach parity with remaining non-Imposters.',
        'You win alongside the winning faction without needing to belong to it.',
      ],
    },
    ability: {
      name: ROLE_REGISTRY.survivor.abilityName,
      activation: 'Passive — evaluated automatically when the main match ends.',
      timing: 'Continuous survival until Game Over.',
      effect:
        'Grants an Independent Victory at Game Over if you are alive.',
      restrictions: [
        'No active night action and no built-in shield or vest.',
        'Counts as a non-Imposter toward Imposter parity while alive.',
      ],
      usageLimit: 'Passive survival condition.',
      outcomes:
        'If alive at Game Over, you are added to the match’s independent winners. If eliminated at any point beforehand, you lose.',
    },
    strategy: {
      playstyle:
        'Diplomacy and low profile. Make yourself useful to whoever currently holds the knife without ever becoming the biggest threat.',
      keyDecisions: [
        'Claim honestly only if the table respects Survivors; otherwise stay modest and avoid starting fights.',
        'Avoid drawing the Assassin’s attention as a suspected Detective or Doctor.',
      ],
      commonMistakes: [
        'Acting overly aggressive in early votes, painting a target on your back for both factions.',
        'Forgetting you have no built-in night protection — you rely purely on social positioning.',
      ],
      tacticalTips: [
        'Because you never leave your room, Tracker reports will back up your passive alibi.',
        'You appear clean to the Sheriff and non-Imposter to the Detective.',
      ],
    },
    interactions: [
      'Sheriff: Appears clean (unless inverted by Manipulator).',
      'Detective: Reports that you do NOT belong to the Imposter faction.',
      'Psychic: If eliminated and examined, reads “served only themselves” (Independent).',
      'Tracker & Observation: Always reads as remaining inside / quiet because you have no night action.',
      'Parity Count: While alive, you count among non-Imposters (`aliveOthers`) for Imposter parity.',
    ],
    winLoss: {
      howToWin: [
        'Be alive when the match ends under either a Crew victory or an Imposter victory.',
      ],
      howToLose: [
        'Be eliminated by daytime vote or night attack before the match ends.',
      ],
    },
    quickFacts: buildQuickFacts(ROLE_REGISTRY.survivor, ['Must survive to end', 'No built-in shield']),
    searchKeywords: ['neutral', 'independent', 'live', 'survive', 'solo', 'passive'],
  },

  executioner: {
    id: 'executioner',
    definition: ROLE_REGISTRY.executioner,
    category: 'independent',
    classificationLabel: 'Independent · Solo',
    tagline: 'Assigned a secret multi-target quota; wins while alive once marks are voted out.',
    purpose:
      'The Executioner pursues a cold personal ledger inside the gathering. Rather than targeting a single guest, your contract scales with the size of the room — and every mark must fall by daytime council vote while you remain alive.',
    objective: {
      summary: ROLE_REGISTRY.executioner.winCondition,
      winType: 'Independent Victory',
      survivalRequired: 'Yes — you must remain alive when each mark is voted out to advance and claim victory.',
      details: [
        'Your assigned marks are secret to everyone except you (selected Crew-first, distinct, and never yourself).',
        'Only daytime Execution votes advance your ledger.',
        'Completing your quota grants an immediate independent victory; the main Crew vs. Imposter match continues.',
      ],
    },
    ability: {
      name: ROLE_REGISTRY.executioner.abilityName,
      activation: 'Passive ledger tracked automatically by the server. Influence daytime discussions and voting to banish your marked targets.',
      timing: 'Tracked continuously; advances strictly during daytime Execution.',
      effect:
        'Assigns a secret quota of marks scaled by starting player count (2 for 6–8, 3 for 9–15, 4 for 16–20). Replaces any uncompleted mark killed outside daytime voting automatically.',
      restrictions: [
        'No night action.',
        'Night attacks and Bodyguard sacrifices do NOT count toward your quota — fallen active marks are automatically replaced with another living guest.',
        'If you are eliminated before reaching your quota, you can no longer complete remaining marks or claim victory.',
      ],
      usageLimit: 'Quota-based: 2, 3, or 4 daytime-voted eliminations depending on starting room size.',
      outcomes:
        'Each time an active mark is voted out while you are alive, you receive a private progress update (e.g., “Mark Eliminated (1/3)”). Reaching the full quota triggers “Contract Fulfilled” and locks in your independent win.',
    },
    strategy: {
      playstyle:
        'Patient manipulator of daytime votes. Pushing too loudly for multiple specific guests in a row will expose your agenda — pace your pressure across days.',
      keyDecisions: [
        'Piggyback on real Crew suspicions targeting your marks instead of inventing flimsy accusations yourself.',
        'Stay alive first: an early elimination ends your contract even if your marks are later voted out.',
        'Monitor which marks are likely night-kill targets so you focus daytime pressure before the Assassin removes them and resets a slot.',
      ],
      commonMistakes: [
        'Tunneling hard onto one mark on Day 1 and looking like an Imposter yourself.',
        'Assuming night deaths count toward your ledger — they trigger an automatic living replacement mark instead.',
        'Forgetting you must still be alive when the final mark is voted out.',
      ],
      tacticalTips: [
        'Initial and replacement marks prioritize living Crew guests first (falling back to non-Executioner others only if needed).',
        'Because you have no night action and appear clean to the Sheriff, you can comfortably blend in as a helpful Guest while steering votes.',
      ],
    },
    interactions: [
      'Automatic Replacement: If an active mark dies at night (Assassin attack) or by Bodyguard sacrifice while you are alive and below quota, the server immediately replaces that mark with a new living guest (Crew-first, never yourself or an already marked/completed target).',
      'Sheriff: Appears clean (`appearsSuspiciousToSheriff = false`).',
      'Detective: Reports that you do NOT belong to the Imposter faction.',
      'Psychic: If eliminated and examined, reads “served only themselves” (Independent).',
      'Tracker & Observation: Always reads as remaining inside / quiet because you have no night action.',
      'Non-Ending Victory: Fulfilling your contract grants an immediate independent win without stopping the main Crew vs. Imposter match.',
      'Parity Count: While alive, you count among non-Imposters (`aliveOthers`) for Imposter parity.',
    ],
    executionerQuotaTable: [
      { playerRange: '6–8 players', quota: getExecutionerQuota(6) },
      { playerRange: '9–15 players', quota: getExecutionerQuota(9) },
      { playerRange: '16–20 players', quota: getExecutionerQuota(16) },
    ],
    winLoss: {
      howToWin: [
        'Remain alive while completing your full quota of active marks eliminated via daytime council vote.',
      ],
      howToLose: [
        'Be eliminated before completing your quota.',
        'The main match ends before your quota is reached.',
      ],
      specialConditions: [
        'Quota scales strictly by starting room size: 2 marks (6–8 players), 3 marks (9–15 players), 4 marks (16–20 players).',
        'Active targets and progress are kept strictly private to you during gameplay.',
      ],
    },
    quickFacts: buildQuickFacts(ROLE_REGISTRY.executioner, [
      `Quota ${getExecutionerQuota(6)}–${getExecutionerQuota(16)} marks`,
      'Auto-replaces night deaths',
    ]),
    searchKeywords: ['ledger', 'mark', 'target', 'quota', 'replacement', 'vote', 'independent', 'neutral'],
  },
};

export const ROLE_ENCYCLOPEDIA: readonly RoleEncyclopediaEntry[] = ROLE_ORDER.map(
  (id) => ROLE_ENCYCLOPEDIA_MAP[id]
);

export function getRoleEncyclopediaEntry(roleId: RoleId): RoleEncyclopediaEntry {
  return ROLE_ENCYCLOPEDIA_MAP[roleId];
}

export function getCategoryCounts(): Record<EncyclopediaCategoryId, number> {
  const counts: Record<EncyclopediaCategoryId, number> = {
    all: ROLE_ENCYCLOPEDIA.length,
    investigative: 0,
    protective: 0,
    support: 0,
    imposter: 0,
    independent: 0,
  };
  for (const entry of ROLE_ENCYCLOPEDIA) {
    counts[entry.category] += 1;
  }
  return counts;
}

export function filterRoleEncyclopedia(
  category: EncyclopediaCategoryId,
  rawQuery: string
): RoleEncyclopediaEntry[] {
  const query = rawQuery.trim().toLowerCase();
  return ROLE_ENCYCLOPEDIA.filter((entry) => {
    if (category !== 'all' && entry.category !== category) {
      return false;
    }
    if (!query) return true;

    const haystack = [
      entry.definition.name,
      entry.definition.faction,
      entry.classificationLabel,
      entry.tagline,
      entry.definition.summary,
      entry.definition.abilityName,
      entry.definition.abilityDescription,
      entry.purpose,
      entry.objective.summary,
      ...entry.quickFacts,
      ...entry.searchKeywords,
    ]
      .join(' ')
      .toLowerCase();

    return haystack.includes(query);
  });
}

export function getFactionAccentLabel(faction: Faction): string {
  if (faction === 'imposter') return 'Imposter';
  if (faction === 'independent') return 'Independent';
  return 'Crew';
}
