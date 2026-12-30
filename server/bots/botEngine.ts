import type {
  BotDifficulty,
  BotPersonality,
  BotProfile,
  InstinctCardId,
  RoleId,
} from '../../shared/types.ts';
import type { BotObservation } from './botObservation.ts';

export interface BotReasoningContext {
  readonly difficulty?: BotDifficulty;
  readonly personality?: BotPersonality;
  /** Strictly legitimate suspicion scores derived from one bot's own BotSocialObservation. */
  readonly suspicionByPlayerId?: Readonly<Record<string, number>>;
  /** Player IDs flagged suspicious by this bot's OWN legitimate privateEvents. */
  readonly ownSuspectIds?: readonly string[];
  /** Player IDs cleared by this bot's OWN legitimate privateEvents. */
  readonly ownClearedIds?: readonly string[];
}

export type BotDecision =
  | {
      kind: 'night_action';
      payload: {
        promptId: string;
        targetId: string | null;
        skip: boolean;
        message?: string;
      };
    }
  | {
      kind: 'vote';
      targetId: string | null;
    }
  | {
      kind: 'none';
    };

export interface BotDecisionResult {
  decision: BotDecision;
  nextRngState: number;
}

const ANONYMOUS_TIP_TEMPLATES: readonly string[] = Object.freeze([
  'Suspicious movement spotted after midnight.',
  'A quiet presence lingered near the hall.',
  'Keep an eye on unusual tonight activity.',
]);

const PROTECTIVE_OR_INFO_ROLES = new Set<RoleId>([
  'doctor',
  'bodyguard',
  'detective',
  'sheriff',
  'tracker',
  'psychic',
]);

const OFFENSIVE_OR_DISRUPTION_ROLES = new Set<RoleId>([
  'assassin',
  'manipulator',
  'silencer',
  'accomplice',
]);

/**
 * Pure advancing Mulberry32 PRNG step.
 * Always returns both a float in [0, 1) and the updated 32-bit state
 * so callers never reset back to the original seed.
 */
export function nextRng(state: number): { value: number; nextState: number } {
  const nextState = (state + 0x6d2b79f5) | 0;
  let t = nextState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return { value, nextState };
}

function drawIndex(state: number, length: number): { index: number; nextState: number } {
  if (length <= 1) {
    const step = nextRng(state);
    return { index: 0, nextState: step.nextState };
  }
  const step = nextRng(state);
  return {
    index: Math.floor(step.value * length) % length,
    nextState: step.nextState,
  };
}

function getKnownImposterIds(observation: BotObservation): Set<string> {
  const ids = new Set<string>();
  if (observation.privateRole?.faction === 'imposter') {
    ids.add(observation.selfId);
    for (const fellow of observation.privateRole.fellowImposters ?? []) {
      ids.add(fellow.id);
    }
  }
  return ids;
}

/**
 * Inspects only the bot's OWN privateEvents for suspicious/imposter text mentions.
 * Uses strictly player IDs matched from the public roster only when unambiguous —
 * wait: BotObservationPlayer intentionally omits player names, so match by explicit
 * non-public fields? None exist! Therefore defensive/aggressive bots never scrape
 * untrusted free text to cheat; they rely solely on structured own observations
 * (fellowImposters for imposters, executionerTargetId for Executioner, alive state).
 */
function pickTargetAvoiding(
  candidates: readonly string[],
  avoidIds: Set<string>,
  rngState: number
): { targetId: string | null; nextRngState: number } {
  if (candidates.length === 0) {
    return { targetId: null, nextRngState: rngState };
  }
  const preferred = candidates.filter((id) => !avoidIds.has(id));
  const pool = preferred.length > 0 ? preferred : candidates;
  const pick = drawIndex(rngState, pool.length);
  return { targetId: pool[pick.index] ?? null, nextRngState: pick.nextState };
}

function pickWeightedTarget(
  candidates: readonly string[],
  avoidIds: Set<string>,
  scoreFn: (id: string) => number,
  difficulty: BotDifficulty,
  rngState: number
): { targetId: string | null; nextRngState: number } {
  if (candidates.length === 0) {
    return { targetId: null, nextRngState: rngState };
  }
  const preferred = candidates.filter((id) => !avoidIds.has(id));
  const pool = preferred.length > 0 ? preferred : candidates;

  if (difficulty === 'EASY' || pool.length === 1) {
    const pick = drawIndex(rngState, pool.length);
    return { targetId: pool[pick.index] ?? null, nextRngState: pick.nextState };
  }

  const scored = pool.map((id) => ({ id, score: scoreFn(id) }));
  scored.sort((a, b) => b.score - a.score);
  const topScore = scored[0].score;
  const minScore = scored[scored.length - 1].score;

  // If no signal differentiates players, fall back to deterministic RNG draw
  if (topScore <= 0 && minScore >= 0) {
    const pick = drawIndex(rngState, pool.length);
    return { targetId: pool[pick.index] ?? null, nextRngState: pick.nextState };
  }

  if (difficulty === 'HARD') {
    const topBand = scored.filter((s) => s.score >= topScore - 0.15);
    const pick = drawIndex(rngState, topBand.length);
    return { targetId: topBand[pick.index]?.id ?? scored[0].id, nextRngState: pick.nextState };
  }

  // NORMAL: weighted toward positive-score candidates while keeping natural variety
  const shifted = scored.map((s) => Math.max(0.25, s.score - minScore + 0.5));
  const total = shifted.reduce((sum, w) => sum + w, 0);
  const roll = nextRng(rngState);
  let acc = roll.value * total;
  for (let i = 0; i < scored.length; i++) {
    acc -= shifted[i];
    if (acc <= 0) {
      return { targetId: scored[i].id, nextRngState: roll.nextState };
    }
  }
  return { targetId: scored[0].id, nextRngState: roll.nextState };
}

function pickAnonymousTip(rngState: number): { message: string; nextRngState: number } {
  const pick = drawIndex(rngState, ANONYMOUS_TIP_TEMPLATES.length);
  return {
    message: ANONYMOUS_TIP_TEMPLATES[pick.index] ?? ANONYMOUS_TIP_TEMPLATES[0],
    nextRngState: pick.nextState,
  };
}

function decideInstinctCard(
  observation: BotObservation,
  profile: BotProfile,
  rngState: number
): BotDecisionResult {
  const prompt = observation.activePrompt;
  if (!prompt || prompt.actionType !== 'instinct_card' || !prompt.instinctCardId) {
    return { decision: { kind: 'none' }, nextRngState: rngState };
  }

  const cardId: InstinctCardId = prompt.instinctCardId;
  const targets = prompt.eligibleTargetIds;

  // Roll skip preference per profile
  const skipRoll = nextRng(rngState);
  let state = skipRoll.nextState;

  let skipChance = 0.25; // random
  if (profile === 'defensive') {
    skipChance = cardId === 'self_defense' || cardId === 'last_witness' ? 0.0 : cardId === 'observation' ? 0.1 : 0.45;
  } else if (profile === 'aggressive') {
    skipChance = 0.0;
  }

  if (prompt.allowsSkip && skipRoll.value < skipChance) {
    return {
      decision: {
        kind: 'night_action',
        payload: {
          promptId: prompt.promptId,
          targetId: null,
          skip: true,
        },
      },
      nextRngState: state,
    };
  }

  // No-target instinct cards: MUST explicitly send skip: false to confirm activation
  if (!prompt.requiresTarget) {
    return {
      decision: {
        kind: 'night_action',
        payload: {
          promptId: prompt.promptId,
          targetId: null,
          skip: false,
        },
      },
      nextRngState: state,
    };
  }

  // Target-required instinct cards (observation, anonymous_tip)
  if (targets.length === 0) {
    if (prompt.allowsSkip) {
      return {
        decision: {
          kind: 'night_action',
          payload: {
            promptId: prompt.promptId,
            targetId: null,
            skip: true,
          },
        },
        nextRngState: state,
      };
    }
    return { decision: { kind: 'none' }, nextRngState: state };
  }

  const avoid = getKnownImposterIds(observation);
  const chosen = pickTargetAvoiding(targets, avoid, state);
  state = chosen.nextRngState;
  if (!chosen.targetId) {
    return { decision: { kind: 'none' }, nextRngState: state };
  }

  let message: string | undefined;
  if (prompt.allowMessage && cardId === 'anonymous_tip') {
    const tip = pickAnonymousTip(state);
    message = tip.message;
    state = tip.nextRngState;
  }

  return {
    decision: {
      kind: 'night_action',
      payload: {
        promptId: prompt.promptId,
        targetId: chosen.targetId,
        skip: false,
        ...(message ? { message } : {}),
      },
    },
    nextRngState: state,
  };
}

function decideRoleAbility(
  observation: BotObservation,
  profile: BotProfile,
  rngState: number,
  context?: BotReasoningContext
): BotDecisionResult {
  const prompt = observation.activePrompt;
  if (!prompt || prompt.actionType !== 'role_ability') {
    return { decision: { kind: 'none' }, nextRngState: rngState };
  }

  const roleId = prompt.roleId ?? observation.privateRole?.roleId;
  const targets = prompt.eligibleTargetIds;

  // Respect First Night Truce: Assassin cleanly skips on Night 1 instead of triggering 400
  if (roleId === 'assassin' && prompt.nightNumber === 1 && prompt.allowsSkip) {
    return {
      decision: {
        kind: 'night_action',
        payload: {
          promptId: prompt.promptId,
          targetId: null,
          skip: true,
        },
      },
      nextRngState: rngState,
    };
  }

  const skipRoll = nextRng(rngState);
  let state = skipRoll.nextState;

  let skipChance = 0.15; // random
  if (profile === 'defensive') {
    if (roleId && PROTECTIVE_OR_INFO_ROLES.has(roleId)) {
      skipChance = 0.0;
    } else if (roleId && OFFENSIVE_OR_DISRUPTION_ROLES.has(roleId)) {
      skipChance = 0.15;
    } else {
      skipChance = 0.25;
    }
  } else if (profile === 'aggressive') {
    skipChance = 0.0;
  }

  if (prompt.allowsSkip && (skipRoll.value < skipChance || (prompt.requiresTarget && targets.length === 0))) {
    return {
      decision: {
        kind: 'night_action',
        payload: {
          promptId: prompt.promptId,
          targetId: null,
          skip: true,
        },
      },
      nextRngState: state,
    };
  }

  if (!prompt.requiresTarget) {
    return {
      decision: {
        kind: 'night_action',
        payload: {
          promptId: prompt.promptId,
          targetId: null,
          skip: false,
        },
      },
      nextRngState: state,
    };
  }

  const avoid = new Set<string>();
  const knownImposters = getKnownImposterIds(observation);
  if (roleId && OFFENSIVE_OR_DISRUPTION_ROLES.has(roleId)) {
    for (const id of knownImposters) avoid.add(id);
  }
  if (observation.privateRole?.lastProtectedTargetId) {
    avoid.add(observation.privateRole.lastProtectedTargetId);
  }

  // Defensive self-protection preference when Doctor/Bodyguard can target self
  if (
    profile === 'defensive' &&
    roleId === 'doctor' &&
    targets.includes(observation.selfId) &&
    observation.privateRole?.lastProtectedTargetId !== observation.selfId
  ) {
    const selfRoll = nextRng(state);
    state = selfRoll.nextState;
    if (selfRoll.value < 0.35) {
      return {
        decision: {
          kind: 'night_action',
          payload: {
            promptId: prompt.promptId,
            targetId: observation.selfId,
            skip: false,
          },
        },
        nextRngState: state,
      };
    }
  }

  // Aggressive Executioner prefers targeting their assigned objective if legal
  if (
    profile === 'aggressive' &&
    observation.privateRole?.executionerTargetId &&
    targets.includes(observation.privateRole.executionerTargetId)
  ) {
    return {
      decision: {
        kind: 'night_action',
        payload: {
          promptId: prompt.promptId,
          targetId: observation.privateRole.executionerTargetId,
          skip: false,
        },
      },
      nextRngState: state,
    };
  }

  const difficulty: BotDifficulty = context?.difficulty ?? 'NORMAL';
  const ownSuspects = new Set(context?.ownSuspectIds ?? []);
  const ownCleared = new Set(context?.ownClearedIds ?? []);
  const suspicion = context?.suspicionByPlayerId ?? {};

  // Investigative roles prefer players not yet investigated/cleared or suspects needing confirmation
  let chosen: { targetId: string | null; nextRngState: number };
  if (roleId === 'detective' || roleId === 'sheriff' || roleId === 'tracker') {
    const avoidChecked = new Set(avoid);
    if (difficulty !== 'EASY') {
      for (const id of ownCleared) avoidChecked.add(id);
      for (const id of ownSuspects) avoidChecked.add(id);
    }
    chosen = pickWeightedTarget(
      targets,
      avoidChecked,
      (id) => (suspicion[id] ?? 0) * 0.8 + (ownCleared.has(id) ? -2 : 0),
      difficulty,
      state
    );
  } else if (roleId === 'doctor' || roleId === 'bodyguard') {
    // Protective roles prefer non-suspect living players on NORMAL/HARD
    chosen = pickWeightedTarget(
      targets,
      avoid,
      (id) => (ownCleared.has(id) ? 2.5 : 0) - Math.max(0, suspicion[id] ?? 0) * 0.4,
      difficulty,
      state
    );
  } else if (roleId && OFFENSIVE_OR_DISRUPTION_ROLES.has(roleId)) {
    // Imposter offensive roles target vocal/suspicious non-fellows on NORMAL/HARD
    chosen = pickWeightedTarget(
      targets,
      avoid,
      (id) => Math.max(0, suspicion[id] ?? 0) * 0.35 + (ownCleared.has(id) ? 0.5 : 0),
      difficulty,
      state
    );
  } else {
    chosen = pickTargetAvoiding(targets, avoid, state);
  }
  state = chosen.nextRngState;
  if (!chosen.targetId) {
    if (prompt.allowsSkip) {
      return {
        decision: {
          kind: 'night_action',
          payload: {
            promptId: prompt.promptId,
            targetId: null,
            skip: true,
          },
        },
        nextRngState: state,
      };
    }
    return { decision: { kind: 'none' }, nextRngState: state };
  }

  return {
    decision: {
      kind: 'night_action',
      payload: {
        promptId: prompt.promptId,
        targetId: chosen.targetId,
        skip: false,
      },
    },
    nextRngState: state,
  };
}

function decideVote(
  observation: BotObservation,
  profile: BotProfile,
  rngState: number,
  context?: BotReasoningContext
): BotDecisionResult {
  if (!observation.voteStatus?.votingOpen || observation.voteStatus.hasVoted) {
    return { decision: { kind: 'none' }, nextRngState: rngState };
  }

  const eligible = observation.players
    .filter((p) => p.isAlive && p.id !== observation.selfId)
    .map((p) => p.id);

  const difficulty: BotDifficulty = context?.difficulty ?? 'NORMAL';
  const personality: BotPersonality | undefined = context?.personality;
  const suspicion = context?.suspicionByPlayerId ?? {};
  const ownSuspects = new Set(context?.ownSuspectIds ?? []);
  const ownCleared = new Set(context?.ownClearedIds ?? []);

  const abstainRoll = nextRng(rngState);
  let state = abstainRoll.nextState;

  let abstainChance = 1 / (eligible.length + 1); // uniform incl. abstain for random
  if (profile === 'defensive') {
    abstainChance = observation.dayNumber <= 1 ? 0.55 : 0.3;
  } else if (profile === 'aggressive') {
    abstainChance = 0.05;
  }

  // Personality & difficulty adjustments (only when Stage 6C context is supplied)
  if (personality === 'QUIET') abstainChance = Math.min(0.6, abstainChance + 0.12);
  else if (personality === 'FRIENDLY') abstainChance = Math.min(0.55, abstainChance + 0.08);
  else if (personality === 'SUSPICIOUS' || personality === 'MANIPULATIVE') {
    abstainChance = Math.max(0.03, abstainChance - 0.12);
  } else if (personality === 'ANALYTICAL') {
    const hasStrongEvidence = eligible.some(
      (id) => ownSuspects.has(id) || (suspicion[id] ?? 0) >= 1.2
    );
    abstainChance = hasStrongEvidence ? 0.03 : Math.min(0.5, abstainChance + 0.1);
  }
  if (difficulty === 'HARD' && eligible.some((id) => ownSuspects.has(id) || (suspicion[id] ?? 0) >= 1.5)) {
    abstainChance = Math.min(abstainChance, 0.05);
  } else if (difficulty === 'EASY') {
    abstainChance = Math.min(0.65, abstainChance + 0.1);
  }

  if (eligible.length === 0 || abstainRoll.value < abstainChance) {
    return {
      decision: { kind: 'vote', targetId: null },
      nextRngState: state,
    };
  }

  // Executioner prioritizes any active living mark on their contract
  const completedSet = new Set(observation.privateRole?.executionerCompletedTargetIds ?? []);
  const activeExecTargets =
    observation.privateRole?.executionerTargetIds &&
    observation.privateRole.executionerTargetIds.length > 0
      ? observation.privateRole.executionerTargetIds.filter(
          (id) => !completedSet.has(id) && eligible.includes(id)
        )
      : observation.privateRole?.executionerTargetId &&
        eligible.includes(observation.privateRole.executionerTargetId)
      ? [observation.privateRole.executionerTargetId]
      : [];
  if (activeExecTargets.length > 0 && (profile !== 'random' || difficulty === 'HARD')) {
    const execChance = difficulty === 'EASY' ? 0.45 : difficulty === 'NORMAL' ? 0.8 : 1.0;
    const execRoll = nextRng(state);
    state = execRoll.nextState;
    if (execRoll.value < execChance) {
      const execPick = drawIndex(state, activeExecTargets.length);
      return {
        decision: { kind: 'vote', targetId: activeExecTargets[execPick.index] ?? activeExecTargets[0] },
        nextRngState: execPick.nextState,
      };
    }
  }

  // Imposter bots avoid voting fellow imposters when other legal targets exist
  const avoid = getKnownImposterIds(observation);
  const isImposter = observation.privateRole?.faction === 'imposter';

  // Use legitimate suspicion & own private event clues when not EASY
  if (!context) {
    const chosen = pickTargetAvoiding(eligible, avoid, state);
    return {
      decision: { kind: 'vote', targetId: chosen.targetId },
      nextRngState: chosen.nextRngState,
    };
  }

  const chosen = pickWeightedTarget(
    eligible,
    avoid,
    (id) => {
      if (isImposter) {
        // Imposters steer votes toward non-fellow targets drawing public pressure
        return Math.max(0, suspicion[id] ?? 0) * 1.1;
      }
      let score = suspicion[id] ?? 0;
      if (ownSuspects.has(id)) score += difficulty === 'HARD' ? 6.0 : 3.0;
      if (ownCleared.has(id)) score -= difficulty === 'HARD' ? 6.0 : 2.5;
      return score;
    },
    difficulty,
    state
  );
  return {
    decision: { kind: 'vote', targetId: chosen.targetId },
    nextRngState: chosen.nextRngState,
  };
}

/**
 * Pure, stateless bot decision engine driven strictly by BotObservation, optional
 * legitimate BotReasoningContext, and advancing RNG state.
 * Never imports GameManager, ServerRoom, persistence, chat, or external AI APIs.
 */
export function decideBotAction(
  observation: BotObservation,
  profile: BotProfile,
  rngState: number,
  now: number,
  context?: BotReasoningContext
): BotDecisionResult {
  if (!observation.selfIsAlive || observation.isPaused) {
    return { decision: { kind: 'none' }, nextRngState: rngState };
  }

  if (observation.phase === 'NIGHT_ACTIONS') {
    const prompt = observation.activePrompt;
    if (!prompt || prompt.submitted) {
      return { decision: { kind: 'none' }, nextRngState: rngState };
    }
    if (prompt.deadlineAt !== null && now >= prompt.deadlineAt) {
      return { decision: { kind: 'none' }, nextRngState: rngState };
    }
    if (prompt.actionType === 'instinct_card') {
      return decideInstinctCard(observation, profile, rngState);
    }
    return decideRoleAbility(observation, profile, rngState, context);
  }

  if (observation.phase === 'VOTING') {
    if (observation.phaseDeadlineAt !== null && now >= observation.phaseDeadlineAt) {
      return { decision: { kind: 'none' }, nextRngState: rngState };
    }
    return decideVote(observation, profile, rngState, context);
  }

  return { decision: { kind: 'none' }, nextRngState: rngState };
}

/**
 * Draws a bounded think delay in ms using the bot's advancing RNG state.
 * Keeps delays strictly reproducible under seeded tests.
 */
export function drawBotThinkDelayMs(
  rngState: number,
  minMs: number,
  maxMs: number
): { delayMs: number; nextRngState: number } {
  const step = nextRng(rngState);
  const span = Math.max(0, maxMs - minMs);
  return {
    delayMs: minMs + Math.floor(step.value * (span + 1)),
    nextRngState: step.nextState,
  };
}
