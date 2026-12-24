import type { GamePhase } from '../../shared/types.ts';
import type { NarratorLanguage } from './narrationLocalization.ts';

export type AudioAssetTier = 'human_signature' | 'pregenerated_supporting';
export type AudioAssetStatus = 'pending_recording' | 'ready';

export interface AudioAssetEntry {
  audioKey: string;
  tier: AudioAssetTier;
  status: AudioAssetStatus;
  /** Relative path under public/ (e.g., /audio/en/night_intro_0.mp3) */
  paths: Record<NarratorLanguage, string>;
  voiceDirection: string;
  maxRecommendedSec: number;
  notes: string;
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
    droneGain: 0.008,
    droneFreqHz: 52,
    windGain: 0.004,
    windFreqHz: 200,
    description: 'Nearly silent welcoming room bed.',
  },
  ROLE_ASSIGNMENT: {
    droneGain: 0.02,
    droneFreqHz: 55,
    windGain: 0.012,
    windFreqHz: 220,
    description: 'Quiet, intimate envelope reveal.',
  },
  ROLE_BRIEFING: {
    droneGain: 0.018,
    droneFreqHz: 55,
    windGain: 0.01,
    windFreqHz: 220,
    description: 'Quiet and intimate while players read secretly.',
  },
  NIGHT_INTRO: {
    droneGain: 0.055,
    droneFreqHz: 49,
    windGain: 0.032,
    windFreqHz: 240,
    description: 'Deep atmospheric drone settles in.',
  },
  NIGHT_ACTIONS: {
    droneGain: 0.06,
    droneFreqHz: 46,
    windGain: 0.035,
    windFreqHz: 260,
    description: 'Deep sustained neutral night drone.',
  },
  NIGHT_RESOLUTION: {
    droneGain: 0.045,
    droneFreqHz: 48,
    windGain: 0.025,
    windFreqHz: 230,
    description: 'Suspense held before dawn.',
  },
  MORNING_ANNOUNCEMENT: {
    droneGain: 0.015,
    droneFreqHz: 62,
    windGain: 0.012,
    windFreqHz: 320,
    description: 'Ambience fades down as light returns.',
  },
  DISCUSSION: {
    droneGain: 0.006,
    droneFreqHz: 58,
    windGain: 0.004,
    windFreqHz: 240,
    description: 'Nearly silent so voices lead the table.',
  },
  VOTING: {
    droneGain: 0.04,
    droneFreqHz: 52,
    windGain: 0.022,
    windFreqHz: 280,
    description: 'Subtle tension builds with no countdown rush.',
  },
  EXECUTION: {
    droneGain: 0.03,
    droneFreqHz: 44,
    windGain: 0.015,
    windFreqHz: 190,
    description: 'Short restrained impact and stillness.',
  },
  VICTORY_CHECK: {
    droneGain: 0.025,
    droneFreqHz: 50,
    windGain: 0.012,
    windFreqHz: 220,
    description: 'Brief suspended breath.',
  },
  GAME_OVER: {
    droneGain: 0.028,
    droneFreqHz: 65,
    windGain: 0.014,
    windFreqHz: 300,
    description: 'Distinct ending atmosphere.',
  },
};

const makeEntry = (
  audioKey: string,
  tier: AudioAssetTier,
  maxRecommendedSec: number,
  voiceDirection: string,
  notes: string
): AudioAssetEntry => ({
  audioKey,
  tier,
  status: 'pending_recording',
  paths: {
    en: `/audio/en/${audioKey}.mp3`,
    fil: `/audio/fil/${audioKey}.mp3`,
  },
  voiceDirection,
  maxRecommendedSec,
  notes,
});

/**
 * Authoritative manifest of narrator voice assets.
 * HONESTY NOTE: Zero recordings are bundled yet — all entries remain 'pending_recording'.
 * The AudioManager gracefully falls back to synchronized text captions when files return 404.
 */
export const AUDIO_ASSET_MANIFEST: Record<string, AudioAssetEntry> = {
  lobby_welcome: makeEntry(
    'lobby_welcome',
    'human_signature',
    8,
    'Deep, mature, masculine; calm and welcoming.',
    'Signature opening line when guests enter.'
  ),
  role_assignment: makeEntry(
    'role_assignment',
    'human_signature',
    7,
    'Hushed, deliberate, unsettling intimacy.',
    'Played as envelopes seal.'
  ),
  role_briefing: makeEntry(
    'role_briefing',
    'human_signature',
    8,
    'Low, measured, close-mic reassurance.',
    'Played entering private Role Briefing.'
  ),
  night_intro_0: makeEntry(
    'night_intro_0',
    'human_signature',
    10,
    'Calm, controlled dread; unhurried pauses.',
    'Signature Night 1 opener.'
  ),
  night_intro_1: makeEntry(
    'night_intro_1',
    'pregenerated_supporting',
    9,
    'Consistent deep voice; measured cadence.',
    'Alternate night intro variant.'
  ),
  night_intro_2: makeEntry(
    'night_intro_2',
    'pregenerated_supporting',
    9,
    'Consistent deep voice; cold stillness.',
    'Alternate night intro variant.'
  ),
  night_whisper_0: makeEntry(
    'night_whisper_0',
    'pregenerated_supporting',
    7,
    'Soft, neutral; never leaks roles.',
    'Neutral night ambient whisper.'
  ),
  night_whisper_1: makeEntry(
    'night_whisper_1',
    'pregenerated_supporting',
    7,
    'Soft, neutral; patient pacing.',
    'Neutral night ambient whisper.'
  ),
  night_whisper_2: makeEntry(
    'night_whisper_2',
    'pregenerated_supporting',
    7,
    'Soft, neutral; subtle tension.',
    'Neutral night ambient whisper.'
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
    'Zero deaths overnight.'
  ),
  morning_deaths: makeEntry(
    'morning_deaths',
    'human_signature',
    8,
    'Somber, flat, composed.',
    'Standard night casualty announcement.'
  ),
  morning_key_crew_loss: makeEntry(
    'morning_key_crew_loss',
    'human_signature',
    11,
    'Heavy, understated gravity — never reveals exact role.',
    'Direct Assassin kill of a significant Crew role.'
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
    'Opens untimed immutable ballot.'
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
    'Player removed by council vote.'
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
    'Crew victory ending.'
  ),
  game_over_imposter: makeEntry(
    'game_over_imposter',
    'human_signature',
    9,
    'Cold, dark satisfaction, restrained.',
    'Imposter victory ending.'
  ),
  game_over_none: makeEntry(
    'game_over_none',
    'pregenerated_supporting',
    8,
    'Neutral, solemn closure.',
    'Host-ended or draw conclusion.'
  ),
};
