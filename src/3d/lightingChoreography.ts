import type { GamePhase } from '../../shared/types.ts';
import type { ActiveSceneZone } from '../../shared/manorMovement.ts';

export interface ManorLightingPreset {
  phase: GamePhase;
  moodLabel: string;
  hemiSkyColor: number;
  hemiGroundColor: number;
  hemiIntensity: number;
  keyColor: number;
  keyIntensity: number;
  rimColor: number;
  rimIntensity: number;
  candelabraColor: number;
  candelabraIntensity: number;
  chandelierColor: number;
  chandelierIntensity: number;
  windowEmissiveColor: number;
  windowEmissiveIntensity: number;
  flameColor: number;
  backgroundColor: number;
  fogDensity: number;
  /** Exponential damping lambda (higher = snappier, lower = slower cinematic drift). */
  dampLambda: number;
  /** Subtle flame breath multiplier (0..1.25; never strobing). */
  flameBreathAmplitude: number;
}

/**
 * Pure, strictly public lighting choreography matrix for every game phase.
 * Uses only the existing 5-light gothic manor rig + window emissive + fog/background.
 * Privacy guarantee: identical across all clients and Shared Display regardless of secret roles.
 */
const BASE_LIGHTING_PRESETS: Record<GamePhase, ManorLightingPreset> = {
  LOBBY: {
    phase: 'LOBBY',
    moodLabel: 'warm_subdued',
    hemiSkyColor: 0x5c6d8e,
    hemiGroundColor: 0x1d1616,
    hemiIntensity: 0.64,
    keyColor: 0xffd296,
    keyIntensity: 1.38,
    rimColor: 0x6b88bb,
    rimIntensity: 0.72,
    candelabraColor: 0xffae56,
    candelabraIntensity: 2.38,
    chandelierColor: 0xe8b874,
    chandelierIntensity: 1.32,
    windowEmissiveColor: 0x263b5d,
    windowEmissiveIntensity: 0.85,
    flameColor: 0xffc86f,
    backgroundColor: 0x0f1118,
    fogDensity: 0.035,
    dampLambda: 2.2,
    flameBreathAmplitude: 0.07,
  },
  ROLE_ASSIGNMENT: {
    phase: 'ROLE_ASSIGNMENT',
    moodLabel: 'hushed_suspense',
    hemiSkyColor: 0x4b5c80,
    hemiGroundColor: 0x151116,
    hemiIntensity: 0.52,
    keyColor: 0xf4c283,
    keyIntensity: 1.12,
    rimColor: 0x6684ba,
    rimIntensity: 0.84,
    candelabraColor: 0xffa64d,
    candelabraIntensity: 2.48,
    chandelierColor: 0xd2a15e,
    chandelierIntensity: 0.96,
    windowEmissiveColor: 0x203356,
    windowEmissiveIntensity: 0.78,
    flameColor: 0xffc166,
    backgroundColor: 0x0d0f17,
    fogDensity: 0.04,
    dampLambda: 1.9,
    flameBreathAmplitude: 0.065,
  },
  ROLE_BRIEFING: {
    phase: 'ROLE_BRIEFING',
    moodLabel: 'intimate_briefing',
    hemiSkyColor: 0x4e5f82,
    hemiGroundColor: 0x171216,
    hemiIntensity: 0.54,
    keyColor: 0xf7c688,
    keyIntensity: 1.16,
    rimColor: 0x6483b8,
    rimIntensity: 0.8,
    candelabraColor: 0xffaa52,
    candelabraIntensity: 2.45,
    chandelierColor: 0xd6a663,
    chandelierIntensity: 1.0,
    windowEmissiveColor: 0x213659,
    windowEmissiveIntensity: 0.8,
    flameColor: 0xffc469,
    backgroundColor: 0x0d1017,
    fogDensity: 0.039,
    dampLambda: 2.0,
    flameBreathAmplitude: 0.065,
  },
  NIGHT_INTRO: {
    phase: 'NIGHT_INTRO',
    moodLabel: 'descending_night',
    hemiSkyColor: 0x3b4e78,
    hemiGroundColor: 0x100f18,
    hemiIntensity: 0.46,
    keyColor: 0xb7c2d6,
    keyIntensity: 0.96,
    rimColor: 0x7a9cd4,
    rimIntensity: 0.96,
    candelabraColor: 0xff9f45,
    candelabraIntensity: 2.6,
    chandelierColor: 0xb0906a,
    chandelierIntensity: 0.84,
    windowEmissiveColor: 0x284370,
    windowEmissiveIntensity: 1.05,
    flameColor: 0xffbc5d,
    backgroundColor: 0x0a0d16,
    fogDensity: 0.043,
    dampLambda: 1.5,
    flameBreathAmplitude: 0.08,
  },
  NIGHT_ACTIONS: {
    phase: 'NIGHT_ACTIONS',
    moodLabel: 'deep_night',
    hemiSkyColor: 0x344770,
    hemiGroundColor: 0x0e0d15,
    hemiIntensity: 0.42,
    keyColor: 0xaab8d1,
    keyIntensity: 0.88,
    rimColor: 0x82a6de,
    rimIntensity: 1.02,
    candelabraColor: 0xff9c42,
    candelabraIntensity: 2.68,
    chandelierColor: 0x9c8262,
    chandelierIntensity: 0.78,
    windowEmissiveColor: 0x2d4a7a,
    windowEmissiveIntensity: 1.12,
    flameColor: 0xffb858,
    backgroundColor: 0x080b13,
    fogDensity: 0.045,
    dampLambda: 1.6,
    flameBreathAmplitude: 0.085,
  },
  NIGHT_RESOLUTION: {
    phase: 'NIGHT_RESOLUTION',
    moodLabel: 'midnight_stillness',
    hemiSkyColor: 0x3c4f78,
    hemiGroundColor: 0x111018,
    hemiIntensity: 0.48,
    keyColor: 0xc2c8d4,
    keyIntensity: 1.0,
    rimColor: 0x7c9fd6,
    rimIntensity: 0.94,
    candelabraColor: 0xffa44a,
    candelabraIntensity: 2.52,
    chandelierColor: 0xb6956c,
    chandelierIntensity: 0.9,
    windowEmissiveColor: 0x2c4772,
    windowEmissiveIntensity: 1.0,
    flameColor: 0xffbf60,
    backgroundColor: 0x0a0d16,
    fogDensity: 0.042,
    dampLambda: 1.7,
    flameBreathAmplitude: 0.07,
  },
  MORNING_ANNOUNCEMENT: {
    phase: 'MORNING_ANNOUNCEMENT',
    moodLabel: 'warming_dawn',
    hemiSkyColor: 0x7e94b8,
    hemiGroundColor: 0x271e1a,
    hemiIntensity: 0.72,
    keyColor: 0xffe0b2,
    keyIntensity: 1.52,
    rimColor: 0x8eaad4,
    rimIntensity: 0.76,
    candelabraColor: 0xffc070,
    candelabraIntensity: 2.02,
    chandelierColor: 0xf2ca88,
    chandelierIntensity: 1.48,
    windowEmissiveColor: 0x5c7aa3,
    windowEmissiveIntensity: 1.18,
    flameColor: 0xffd58b,
    backgroundColor: 0x151923,
    fogDensity: 0.029,
    dampLambda: 1.25,
    flameBreathAmplitude: 0.055,
  },
  DISCUSSION: {
    phase: 'DISCUSSION',
    moodLabel: 'clear_council',
    hemiSkyColor: 0x7689ab,
    hemiGroundColor: 0x241b19,
    hemiIntensity: 0.7,
    keyColor: 0xffddb0,
    keyIntensity: 1.48,
    rimColor: 0x7a97c7,
    rimIntensity: 0.68,
    candelabraColor: 0xffbc69,
    candelabraIntensity: 2.12,
    chandelierColor: 0xefC582,
    chandelierIntensity: 1.5,
    windowEmissiveColor: 0x4d6b94,
    windowEmissiveIntensity: 1.05,
    flameColor: 0xffd184,
    backgroundColor: 0x131620,
    fogDensity: 0.031,
    dampLambda: 1.8,
    flameBreathAmplitude: 0.055,
  },
  VOTING: {
    phase: 'VOTING',
    moodLabel: 'restrained_tension',
    hemiSkyColor: 0x516080,
    hemiGroundColor: 0x241417,
    hemiIntensity: 0.56,
    keyColor: 0xffc478,
    keyIntensity: 1.32,
    rimColor: 0x6c82b0,
    rimIntensity: 0.66,
    candelabraColor: 0xffa04a,
    candelabraIntensity: 2.52,
    chandelierColor: 0xdca45d,
    chandelierIntensity: 1.24,
    windowEmissiveColor: 0x2c3c5c,
    windowEmissiveIntensity: 0.78,
    flameColor: 0xffbd5e,
    backgroundColor: 0x0f1017,
    fogDensity: 0.039,
    dampLambda: 2.1,
    flameBreathAmplitude: 0.075,
  },
  EXECUTION: {
    phase: 'EXECUTION',
    moodLabel: 'solemn_verdict',
    hemiSkyColor: 0x4a536b,
    hemiGroundColor: 0x291316,
    hemiIntensity: 0.5,
    keyColor: 0xf4b66c,
    keyIntensity: 1.22,
    rimColor: 0x7a6d87,
    rimIntensity: 0.62,
    candelabraColor: 0xf29542,
    candelabraIntensity: 2.42,
    chandelierColor: 0xc98d52,
    chandelierIntensity: 1.05,
    windowEmissiveColor: 0x3b2c42,
    windowEmissiveIntensity: 0.72,
    flameColor: 0xffb354,
    backgroundColor: 0x0e0c13,
    fogDensity: 0.041,
    dampLambda: 2.4,
    flameBreathAmplitude: 0.06,
  },
  VICTORY_CHECK: {
    phase: 'VICTORY_CHECK',
    moodLabel: 'suspended_poise',
    hemiSkyColor: 0x526485,
    hemiGroundColor: 0x1b1518,
    hemiIntensity: 0.56,
    keyColor: 0xf5cb90,
    keyIntensity: 1.25,
    rimColor: 0x7490bf,
    rimIntensity: 0.74,
    candelabraColor: 0xffb35c,
    candelabraIntensity: 2.28,
    chandelierColor: 0xdfb16e,
    chandelierIntensity: 1.18,
    windowEmissiveColor: 0x314a70,
    windowEmissiveIntensity: 0.88,
    flameColor: 0xffc66c,
    backgroundColor: 0x0f1119,
    fogDensity: 0.036,
    dampLambda: 2.0,
    flameBreathAmplitude: 0.06,
  },
  GAME_OVER: {
    phase: 'GAME_OVER',
    moodLabel: 'golden_conclusion',
    hemiSkyColor: 0x808fad,
    hemiGroundColor: 0x2c2018,
    hemiIntensity: 0.76,
    keyColor: 0xffe2a3,
    keyIntensity: 1.6,
    rimColor: 0x9aaed1,
    rimIntensity: 0.8,
    candelabraColor: 0xffca72,
    candelabraIntensity: 2.45,
    chandelierColor: 0xf7ca72,
    chandelierIntensity: 1.62,
    windowEmissiveColor: 0x6b6752,
    windowEmissiveIntensity: 1.12,
    flameColor: 0xffda91,
    backgroundColor: 0x16171d,
    fogDensity: 0.028,
    dampLambda: 1.5,
    flameBreathAmplitude: 0.05,
  },
};

export const PAUSED_LIGHTING_SCALE = 0.84;

export function resolveManorLightingPreset(
  phase: GamePhase,
  isPaused: boolean
): ManorLightingPreset {
  const base = BASE_LIGHTING_PRESETS[phase] ?? BASE_LIGHTING_PRESETS.LOBBY;
  if (!isPaused) return base;
  return {
    ...base,
    moodLabel: `${base.moodLabel}_paused`,
    hemiIntensity: base.hemiIntensity * 0.9,
    keyIntensity: base.keyIntensity * PAUSED_LIGHTING_SCALE,
    rimIntensity: base.rimIntensity * 0.88,
    candelabraIntensity: base.candelabraIntensity * 0.86,
    chandelierIntensity: base.chandelierIntensity * 0.8,
    windowEmissiveIntensity: base.windowEmissiveIntensity * 0.82,
    fogDensity: Math.min(0.05, base.fogDensity + 0.004),
    flameBreathAmplitude: 0,
  };
}

export function resolveZoneLightingPreset(
  zone: ActiveSceneZone,
  phase: GamePhase,
  isPaused: boolean
): ManorLightingPreset {
  if (zone !== 'ghost_realm') {
    return resolveManorLightingPreset(phase, isPaused);
  }
  const base: ManorLightingPreset = {
    phase,
    moodLabel: 'ghost_realm_sanctuary',
    hemiSkyColor: 0x4c6896,
    hemiGroundColor: 0x0f1422,
    hemiIntensity: 0.66,
    keyColor: 0x9ec4f0,
    keyIntensity: 1.15,
    rimColor: 0x6e98cf,
    rimIntensity: 0.82,
    candelabraColor: 0x76b2f0,
    candelabraIntensity: 1.9,
    chandelierColor: 0x80a8d8,
    chandelierIntensity: 0.9,
    windowEmissiveColor: 0x2c4b75,
    windowEmissiveIntensity: 0.95,
    flameColor: 0x9bd0ff,
    backgroundColor: 0x070b14,
    fogDensity: 0.044,
    dampLambda: 2.0,
    flameBreathAmplitude: 0.06,
  };
  if (!isPaused) return base;
  return {
    ...base,
    moodLabel: 'ghost_realm_sanctuary_paused',
    hemiIntensity: base.hemiIntensity * 0.88,
    keyIntensity: base.keyIntensity * PAUSED_LIGHTING_SCALE,
    candelabraIntensity: base.candelabraIntensity * 0.85,
    fogDensity: Math.min(0.052, base.fogDensity + 0.004),
    flameBreathAmplitude: 0,
  };
}

/**
 * Restrained single-dip dramatic envelope for EXECUTION phase entry.
 * Duration: 1.8s, strictly non-flashing (single gentle smooth curve >= 0.74x).
 * Disabled completely under reduced motion.
 */
export function computeExecutionAccentMultiplier(
  elapsedSec: number | null,
  reducedMotion: boolean
): number {
  if (reducedMotion || elapsedSec === null || elapsedSec < 0 || elapsedSec >= 1.8) {
    return 1;
  }
  const progress = elapsedSec / 1.8;
  // Single smooth cosine arch: 1.0 -> 0.74 at 0.35s -> settles smoothly back to 1.0
  const envelope = Math.sin(progress * Math.PI);
  const eased = envelope * (1 - 0.15 * progress);
  return 1 - 0.26 * eased;
}
