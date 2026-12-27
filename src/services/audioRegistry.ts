import type { GamePhase } from '../../shared/types.ts';
import type { NarratorLanguage } from './narrationLocalization.ts';

export type AudioAssetTier = 'human_signature' | 'pregenerated_supporting';
export type AudioAssetStatus = 'pending_recording' | 'ready';

export interface AudioAssetEntry {
  audioKey: string;
  tier: AudioAssetTier;
  status: AudioAssetStatus;
  /** Optional per-language readiness when only one locale has been recorded/generated so far. */
  readyLanguages?: Partial<Record<NarratorLanguage, boolean>>;
  /** Relative path under public/ (e.g., /audio/en/night_intro_0.mp3) */
  paths: Record<NarratorLanguage, string>;
  voiceDirection: string;
  maxRecommendedSec: number;
  notes: string;
}

export const MIN_VALID_AUDIO_BYTES = 2048;

export interface AudioManifestCounts {
  total: number;
  readyCount: number;
  pendingCount: number;
  totalFiles: number;
  readyFilesCount: number;
  pendingFilesCount: number;
  enReadyCount: number;
  enTotalCount: number;
  filReadyCount: number;
  filTotalCount: number;
}

export function isAudioEntryReady(entry: AudioAssetEntry | undefined, language: NarratorLanguage): boolean {
  if (!entry) return false;
  const assetPath = entry.paths?.[language];
  if (!assetPath || typeof assetPath !== 'string') return false;
  if (entry.readyLanguages) {
    return Boolean(entry.readyLanguages[language]);
  }
  return entry.status === 'ready';
}

export function getAudioManifestCounts(
  manifest: Record<string, AudioAssetEntry> = AUDIO_ASSET_MANIFEST
): AudioManifestCounts {
  const entries = Object.values(manifest);
  let readyCount = 0;
  let enReadyCount = 0;
  let filReadyCount = 0;
  for (const entry of entries) {
    const enReady = isAudioEntryReady(entry, 'en');
    const filReady = isAudioEntryReady(entry, 'fil');
    if (enReady) enReadyCount += 1;
    if (filReady) filReadyCount += 1;
    if (enReady && filReady) readyCount += 1;
  }
  const total = entries.length;
  const totalFiles = total * 2;
  const readyFilesCount = enReadyCount + filReadyCount;
  return {
    total,
    readyCount,
    pendingCount: total - readyCount,
    totalFiles,
    readyFilesCount,
    pendingFilesCount: totalFiles - readyFilesCount,
    enReadyCount,
    enTotalCount: total,
    filReadyCount,
    filTotalCount: total,
  };
}

export interface PhaseAtmosphereSpec {
  droneGain: number;
  droneFreqHz: number;
  windGain: number;
  windFreqHz: number;
  description: string;
}

/**
 * Approved adaptive phase atmosphere matrix.
 * Privacy guarantee: identical across all living players regardless of secret role.
 */
export const PHASE_ATMOSPHERE: Record<GamePhase, PhaseAtmosphereSpec> = {
  LOBBY: {
    droneGain: 0.045,
    droneFreqHz: 82.41,
    windGain: 0.03,
    windFreqHz: 260,
    description: 'Subtle welcoming manor room bed.',
  },
  ROLE_ASSIGNMENT: {
    droneGain: 0.09,
    droneFreqHz: 77.78,
    windGain: 0.055,
    windFreqHz: 280,
    description: 'Quiet, intimate envelope reveal.',
  },
  ROLE_BRIEFING: {
    droneGain: 0.075,
    droneFreqHz: 77.78,
    windGain: 0.045,
    windFreqHz: 260,
    description: 'Quiet and intimate while players read secretly.',
  },
  NIGHT_INTRO: {
    droneGain: 0.19,
    droneFreqHz: 73.42,
    windGain: 0.12,
    windFreqHz: 320,
    description: 'Deep atmospheric drone settles in.',
  },
  NIGHT_ACTIONS: {
    droneGain: 0.21,
    droneFreqHz: 69.3,
    windGain: 0.135,
    windFreqHz: 340,
    description: 'Deep sustained neutral night drone.',
  },
  NIGHT_RESOLUTION: {
    droneGain: 0.16,
    droneFreqHz: 73.42,
    windGain: 0.095,
    windFreqHz: 300,
    description: 'Suspense held before dawn.',
  },
  MORNING_ANNOUNCEMENT: {
    droneGain: 0.07,
    droneFreqHz: 92.5,
    windGain: 0.05,
    windFreqHz: 380,
    description: 'Ambience softens as light returns.',
  },
  DISCUSSION: {
    droneGain: 0.035,
    droneFreqHz: 87.31,
    windGain: 0.025,
    windFreqHz: 280,
    description: 'Very soft bed so player voices lead the table.',
  },
  VOTING: {
    droneGain: 0.15,
    droneFreqHz: 77.78,
    windGain: 0.085,
    windFreqHz: 330,
    description: 'Subtle tension builds with no countdown rush.',
  },
  EXECUTION: {
    droneGain: 0.13,
    droneFreqHz: 65.41,
    windGain: 0.07,
    windFreqHz: 240,
    description: 'Short restrained impact and stillness.',
  },
  VICTORY_CHECK: {
    droneGain: 0.1,
    droneFreqHz: 73.42,
    windGain: 0.05,
    windFreqHz: 280,
    description: 'Brief suspended breath.',
  },
  GAME_OVER: {
    droneGain: 0.12,
    droneFreqHz: 98.0,
    windGain: 0.06,
    windFreqHz: 360,
    description: 'Distinct ending atmosphere.',
  },
};

const makeEntry = (
  audioKey: string,
  tier: AudioAssetTier,
  maxRecommendedSec: number,
  voiceDirection: string,
  notes: string,
  readyLanguages?: Partial<Record<NarratorLanguage, boolean>>
): AudioAssetEntry => {
  const anyReady = Boolean(readyLanguages && (readyLanguages.en || readyLanguages.fil));
  return {
    audioKey,
    tier,
    status: anyReady ? 'ready' : 'pending_recording',
    ...(readyLanguages ? { readyLanguages } : {}),
    paths: {
      en: `/audio/en/${audioKey}.mp3`,
      fil: `/audio/fil/${audioKey}.mp3`,
    },
    voiceDirection,
    maxRecommendedSec,
    notes,
  };
};

/**
 * Authoritative manifest of narrator voice assets.
 * HONESTY NOTE: 32 of 46 locale clips (16 EN + 16 FIL) are bundled under public/audio/{en,fil}/.
 * Unrecorded entries/locales remain pending_recording and fall back cleanly to synchronized captions.
 */
export const AUDIO_ASSET_MANIFEST: Record<string, AudioAssetEntry> = {
  lobby_welcome: makeEntry(
    'lobby_welcome',
    'human_signature',
    9,
    'Deep, mature, masculine baritone; calm and welcoming.',
    'Signature opening line when guests enter (EN + FIL ready).',
    { en: true, fil: true }
  ),
  role_assignment: makeEntry(
    'role_assignment',
    'human_signature',
    12,
    'Hushed, deliberate, unsettling intimacy.',
    'Played as envelopes seal (EN + FIL ready).',
    { en: true, fil: true }
  ),
  role_briefing: makeEntry(
    'role_briefing',
    'human_signature',
    11,
    'Low, measured, close-mic reassurance.',
    'Played entering private Role Briefing (EN + FIL ready).',
    { en: true, fil: true }
  ),
  night_intro_0: makeEntry(
    'night_intro_0',
    'human_signature',
    18,
    'Calm, controlled dread; unhurried pauses.',
    'Signature Night 1 opener (EN + FIL ready).',
    { en: true, fil: true }
  ),
  night_intro_1: makeEntry(
    'night_intro_1',
    'pregenerated_supporting',
    13,
    'Consistent deep baritone; measured cadence.',
    'Alternate night intro variant (EN + FIL ready).',
    { en: true, fil: true }
  ),
  night_intro_2: makeEntry(
    'night_intro_2',
    'pregenerated_supporting',
    12,
    'Consistent deep baritone; cold stillness.',
    'Alternate night intro variant (EN + FIL ready).',
    { en: true, fil: true }
  ),
  night_whisper_0: makeEntry(
    'night_whisper_0',
    'pregenerated_supporting',
    7,
    'Soft, neutral; never leaks roles.',
    'Neutral night ambient whisper (EN + FIL ready).',
    { en: true, fil: true }
  ),
  night_whisper_1: makeEntry(
    'night_whisper_1',
    'pregenerated_supporting',
    7,
    'Soft, neutral; patient pacing.',
    'Neutral night ambient whisper (EN + FIL ready).',
    { en: true, fil: true }
  ),
  night_whisper_2: makeEntry(
    'night_whisper_2',
    'pregenerated_supporting',
    7,
    'Soft, neutral; subtle tension.',
    'Neutral night ambient whisper (EN + FIL ready).',
    { en: true, fil: true }
  ),
  night_whisper_3: makeEntry(
    'night_whisper_3',
    'pregenerated_supporting',
    7,
    'Soft, neutral; restrained warning.',
    'Neutral night ambient whisper.'
  ),
  night_whisper_4: makeEntry(
    'night_whisper_4',
    'pregenerated_supporting',
    7,
    'Soft, neutral; echoing stillness.',
    'Neutral night ambient whisper.'
  ),
  morning_peaceful: makeEntry(
    'morning_peaceful',
    'human_signature',
    9,
    'Controlled relief with lingering unease.',
    'Zero deaths overnight (EN + FIL ready).',
    { en: true, fil: true }
  ),
  morning_deaths: makeEntry(
    'morning_deaths',
    'human_signature',
    8,
    'Somber, flat, composed.',
    'Standard night casualty announcement (EN + FIL ready).',
    { en: true, fil: true }
  ),
  morning_key_crew_loss: makeEntry(
    'morning_key_crew_loss',
    'human_signature',
    11,
    'Heavy, understated gravity — never reveals exact role.',
    'Direct Assassin kill of a significant Crew role (EN + FIL ready).',
    { en: true, fil: true }
  ),
  discussion_start: makeEntry(
    'discussion_start',
    'pregenerated_supporting',
    8,
    'Cool, observant invitation.',
    'Opens timed council discussion.'
  ),
  voting_start: makeEntry(
    'voting_start',
    'human_signature',
    9,
    'Focused, taut, unmistakable finality.',
    'Opens untimed immutable ballot (EN + FIL ready).',
    { en: true, fil: true }
  ),
  execution_tie: makeEntry(
    'execution_tie',
    'pregenerated_supporting',
    8,
    'Dry, lingering ambiguity.',
    'Tied council vote.'
  ),
  execution_none: makeEntry(
    'execution_none',
    'pregenerated_supporting',
    8,
    'Quiet, restrained.',
    'No elimination.'
  ),
  execution_eliminated: makeEntry(
    'execution_eliminated',
    'human_signature',
    7,
    'Final, calm, sober.',
    'Player removed by council vote (EN + FIL ready).',
    { en: true, fil: true }
  ),
  pause_cue: makeEntry(
    'pause_cue',
    'pregenerated_supporting',
    6,
    'Warm, calm, neutral suspension.',
    'Match paused.'
  ),
  game_over_crew: makeEntry(
    'game_over_crew',
    'human_signature',
    9,
    'Measured closure, faint warmth.',
    'Crew victory ending (EN + FIL ready).',
    { en: true, fil: true }
  ),
  game_over_imposter: makeEntry(
    'game_over_imposter',
    'human_signature',
    9,
    'Cold, dark satisfaction, restrained.',
    'Imposter victory ending (EN + FIL ready).',
    { en: true, fil: true }
  ),
  game_over_none: makeEntry(
    'game_over_none',
    'pregenerated_supporting',
    8,
    'Neutral, solemn closure.',
    'Host-ended or draw conclusion.'
  ),
};

/**
 * Authoritative set of verified AI Charon recordings deployed in public/audio-ai/.
 * Missing lines stay silent with synchronized text captions.
 */
export const AI_READY_AUDIO_KEYS: Record<NarratorLanguage, ReadonlySet<string>> = {
  en: new Set([
    'lobby_welcome',
    'role_assignment',
    'role_briefing',
    'night_intro_0',
    'night_intro_1',
    'night_intro_2',
    'night_whisper_0',
    'night_whisper_1',
    'night_whisper_2',
    'night_whisper_3',
    'night_whisper_4',
    'morning_peaceful',
    'morning_deaths',
    'morning_key_crew_loss',
    'discussion_start',
    'voting_start',
    'execution_tie',
  ]),
  fil: new Set([
    'lobby_welcome',
    'role_assignment',
    'role_briefing',
    'night_intro_0',
    'night_intro_1',
    'night_intro_2',
    'night_whisper_0',
    'night_whisper_1',
    'night_whisper_2',
    'night_whisper_3',
    'night_whisper_4',
    'morning_peaceful',
    'morning_deaths',
    'morning_key_crew_loss',
    'discussion_start',
    'voting_start',
  ]),
};

