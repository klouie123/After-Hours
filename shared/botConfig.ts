import type {
  BotDifficulty,
  BotLanguage,
  BotPersonality,
  BotProfile,
} from './types.ts';

export const BOT_DIFFICULTIES: readonly BotDifficulty[] = Object.freeze([
  'EASY',
  'NORMAL',
  'HARD',
]);

export const BOT_PERSONALITIES: readonly BotPersonality[] = Object.freeze([
  'QUIET',
  'TALKATIVE',
  'SUSPICIOUS',
  'DEFENSIVE',
  'ANALYTICAL',
  'MANIPULATIVE',
  'FRIENDLY',
  'UNPREDICTABLE',
]);

export const BOT_LANGUAGES: readonly BotLanguage[] = Object.freeze([
  'ENGLISH',
  'FILIPINO',
]);

export const DEFAULT_BOT_DIFFICULTY: BotDifficulty = 'NORMAL';
export const DEFAULT_BOT_PERSONALITY: BotPersonality = 'UNPREDICTABLE';
export const DEFAULT_BOT_LANGUAGE: BotLanguage = 'ENGLISH';

/**
 * Controlled pool of atmospheric manor guest names for Bot Guests.
 * Sized to 20 unique entries so even a 20-player room with 19 bots never duplicates a name.
 */
export const BOT_NAME_POOL: readonly string[] = Object.freeze([
  'Victor',
  'Elena',
  'Marcus',
  'Isabella',
  'Adrian',
  'Evelyn',
  'Lucian',
  'Clara',
  'Sebastian',
  'Amelia',
  'Julian',
  'Celeste',
  'Dorian',
  'Nadia',
  'Arthur',
  'Vivienne',
  'Vincent',
  'Helena',
  'Theodore',
  'Beatrice',
]);

export const BOT_DIFFICULTY_LABELS: Record<BotDifficulty, string> = {
  EASY: 'Easy',
  NORMAL: 'Normal',
  HARD: 'Hard',
};

export const BOT_PERSONALITY_LABELS: Record<BotPersonality, string> = {
  QUIET: 'Quiet',
  TALKATIVE: 'Talkative',
  SUSPICIOUS: 'Suspicious',
  DEFENSIVE: 'Defensive',
  ANALYTICAL: 'Analytical',
  MANIPULATIVE: 'Manipulative',
  FRIENDLY: 'Friendly',
  UNPREDICTABLE: 'Unpredictable',
};

export const BOT_LANGUAGE_LABELS: Record<BotLanguage, string> = {
  ENGLISH: 'English',
  FILIPINO: 'Filipino',
};

export function isValidBotDifficulty(value: unknown): value is BotDifficulty {
  return value === 'EASY' || value === 'NORMAL' || value === 'HARD';
}

export function isValidBotPersonality(value: unknown): value is BotPersonality {
  return (
    value === 'QUIET' ||
    value === 'TALKATIVE' ||
    value === 'SUSPICIOUS' ||
    value === 'DEFENSIVE' ||
    value === 'ANALYTICAL' ||
    value === 'MANIPULATIVE' ||
    value === 'FRIENDLY' ||
    value === 'UNPREDICTABLE'
  );
}

export function isValidBotLanguage(value: unknown): value is BotLanguage {
  return value === 'ENGLISH' || value === 'FILIPINO';
}

export function normalizeBotDifficulty(value: unknown): BotDifficulty {
  return isValidBotDifficulty(value) ? value : DEFAULT_BOT_DIFFICULTY;
}

export function normalizeBotPersonality(value: unknown): BotPersonality {
  return isValidBotPersonality(value) ? value : DEFAULT_BOT_PERSONALITY;
}

export function normalizeBotLanguage(value: unknown): BotLanguage {
  return isValidBotLanguage(value) ? value : DEFAULT_BOT_LANGUAGE;
}

/**
 * Maps legacy BotProfile values to a default Stage 6B BotPersonality for backward compatibility.
 */
export function defaultPersonalityForProfile(profile: BotProfile): BotPersonality {
  if (profile === 'defensive') return 'DEFENSIVE';
  if (profile === 'aggressive') return 'SUSPICIOUS';
  return 'UNPREDICTABLE';
}

/**
 * Derives a legacy BotProfile for the existing Stage 1–5 decision engine
 * without altering night/voting intelligence.
 */
export function deriveProfileFromPersonality(personality: BotPersonality): BotProfile {
  if (personality === 'DEFENSIVE' || personality === 'QUIET' || personality === 'FRIENDLY') {
    return 'defensive';
  }
  if (personality === 'SUSPICIOUS' || personality === 'MANIPULATIVE') {
    return 'aggressive';
  }
  return 'random';
}

/**
 * Picks the next unused atmospheric manor name in a room (case-insensitive collision check).
 * Falls back to numbered "Guest N" names only if every name in the pool is already taken.
 */
export function pickNextBotName(existingNames: Iterable<string>): string {
  const used = new Set<string>();
  for (const name of existingNames) {
    if (typeof name === 'string') {
      used.add(name.trim().toLowerCase());
    }
  }
  for (const candidate of BOT_NAME_POOL) {
    if (!used.has(candidate.toLowerCase())) {
      return candidate;
    }
  }
  let n = 1;
  while (used.has(`bot guest ${n}`)) {
    n += 1;
  }
  return `Bot Guest ${n}`;
}
