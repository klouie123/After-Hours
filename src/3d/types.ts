import type { AvatarId, GamePhase, JudgmentStateDTO } from '../../shared/types.ts';

export type ManorQualityTier = 'desktop' | 'mobile_conservative' | 'software_safe';

export interface ManorQualityProfile {
  tier: ManorQualityTier;
  isSoftwareGl: boolean;
  isMobileViewport: boolean;
  antialias: boolean;
  shadowsEnabled: boolean;
  shadowMapSize: 512 | 1024;
  maxPixelRatio: number;
  targetFps: number;
  useEnvironmentMap: boolean;
}

export type ManorRendererStatus =
  | 'idle'
  | 'ready'
  | 'unavailable'
  | 'context_lost';

export interface ManorEngineStatusInfo {
  status: ManorRendererStatus;
  reason?: string;
  qualityTier?: ManorQualityTier;
}

/**
 * Strictly public player descriptor passed to the 3D scene.
 * NEVER carries secret roles, factions, targets, or votes.
 */
export interface ManorScenePlayer {
  id: string;
  name: string;
  avatar: AvatarId;
  seatIndex: number;
  isAlive: boolean;
  isConnected: boolean;
  isHost: boolean;
  isReady: boolean;
}

/**
 * Strictly public room descriptor passed to the 3D diorama.
 */
export interface ManorSceneInput {
  roomCode: string;
  phase: GamePhase;
  dayNumber: number;
  isPaused: boolean;
  pausedAt?: number | null;
  serverTime?: number;
  isDisplayMode: boolean;
  localPlayerId?: string | null;
  judgment?: JudgmentStateDTO | null;
  players: readonly ManorScenePlayer[];
}

export interface SeatTransform {
  playerId: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  seatRadius: number;
}
