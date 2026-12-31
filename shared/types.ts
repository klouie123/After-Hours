import type { ForgottenEvidenceClientDTO } from './ghostEvidence.ts';

export type Faction = 'crew' | 'imposter' | 'independent';

export type RoleId =
  | 'assassin'
  | 'manipulator'
  | 'silencer'
  | 'accomplice'
  | 'detective'
  | 'doctor'
  | 'sheriff'
  | 'bodyguard'
  | 'tracker'
  | 'psychic'
  | 'mayor'
  | 'crew_member'
  | 'joker'
  | 'survivor'
  | 'executioner';

export type InstinctCardId =
  | 'last_witness'
  | 'self_defense'
  | 'observation'
  | 'anonymous_tip';

export type GamePhase =
  | 'LOBBY'
  | 'ROLE_ASSIGNMENT'
  | 'ROLE_BRIEFING'
  | 'NIGHT_INTRO'
  | 'NIGHT_ACTIONS'
  | 'NIGHT_RESOLUTION'
  | 'MORNING_ANNOUNCEMENT'
  | 'DISCUSSION'
  | 'VOTING'
  | 'EXECUTION'
  | 'VICTORY_CHECK'
  | 'GAME_OVER';

export type ChatChannel = 'lobby' | 'public' | 'imposter' | 'ghost';

export type TextSpeed = 'slow' | 'normal' | 'instant';

export type PresetKey = 6 | 8 | 10 | 12 | 15 | 20;

export type GameMode = '2d' | '3d';

export function normalizeGameMode(mode: unknown): GameMode {
  return mode === '3d' ? '3d' : '2d';
}

export type BotProfile = 'random' | 'defensive' | 'aggressive';

export type BotDifficulty = 'EASY' | 'NORMAL' | 'HARD';

export type BotPersonality =
  | 'QUIET'
  | 'TALKATIVE'
  | 'SUSPICIOUS'
  | 'DEFENSIVE'
  | 'ANALYTICAL'
  | 'MANIPULATIVE'
  | 'FRIENDLY'
  | 'UNPREDICTABLE';

export type BotLanguage = 'ENGLISH' | 'FILIPINO';

/** Host-only view of an individual bot guest's private configuration */
export interface HostBotGuestConfig {
  playerId: string;
  difficulty: BotDifficulty;
  personality: BotPersonality;
  profile: BotProfile;
}

/** Host-only bot configuration block — NEVER sent to guests, bots, or Display mode */
export interface HostBotConfigView {
  language: BotLanguage;
  bots: Record<string, HostBotGuestConfig>;
}

export type AvatarId =
  | 'lantern'
  | 'mask'
  | 'raven'
  | 'hourglass'
  | 'key'
  | 'quill'
  | 'mirror'
  | 'crown'
  | 'rose'
  | 'compass'
  | 'chalice'
  | 'candle'
  | 'moth'
  | 'dagger'
  | 'moon'
  | 'chess'
  | 'owl'
  | 'pocketwatch'
  | 'spectacles'
  | 'seal';

export interface RoleDefinition {
  id: RoleId;
  name: string;
  faction: Faction;
  summary: string;
  description: string;
  abilityName: string;
  abilityDescription: string;
  winCondition: string;
  specialInstructions: string;
  actsAtNight: boolean;
  nightPriority: number; // Lower runs earlier in sequential prompt queue
  leadershipPriority?: number; // For Imposter Assassin succession
  canTargetSelf: boolean;
  usesPerMatch?: number; // Undefined = unlimited
  cooldownNights?: number; // E.g. Sheriff every other night = 1
  noConsecutiveRepeat?: boolean; // E.g. Doctor cannot protect same target consecutively
  targetRequirement: 'alive_other' | 'alive_any' | 'dead_any' | 'none';
  voteWeight: number;
  appearsSuspiciousToSheriff: boolean;
  isMvpCore: boolean;
}

export interface InstinctCardDefinition {
  id: InstinctCardId;
  name: string;
  description: string;
  usageLimit: number;
  requiresTarget: boolean;
  targetRequirement: 'alive_other' | 'alive_any' | 'none';
}

export interface RoomSettings {
  gameMode: GameMode;
  minPlayers: number;
  maxPlayers: number;
  preset: PresetKey;
  enabledRoles: RoleId[];
  roleCounts: Partial<Record<RoleId, number>>;
  discussionDurationSec: number;
  votingDurationSec: number;
  nightActionDurationSec: number;
  morningDurationSec: number;
  executionDurationSec: number;
  roleRevealDurationSec: number;
  nightIntroDurationSec: number;
  narratorTextSpeed: TextSpeed;
  revealRoleOnElimination: boolean;
  tieEliminatesNobody: boolean;
  allowLateJoin: boolean;
  imposterChatEnabled: boolean;
  allowInstinctCards: boolean;
  audioEnabled: boolean;
  soundEffectsEnabled: boolean;
  captionsEnabled: boolean;
}

/** Public view of a player — NEVER contains secret role while alive */
export interface PublicPlayer {
  id: string;
  name: string;
  avatar: AvatarId;
  isHost: boolean;
  isReady: boolean;
  isAlive: boolean;
  isConnected: boolean;
  seatIndex: number;
  joinedAt: number;
  /** Revealed strictly upon elimination OR at GAME_OVER */
  revealedRole?: RoleId;
  revealedFaction?: Faction;
  eliminationReason?: 'night_attack' | 'day_vote' | 'bodyguard_sacrifice';
  eliminatedDay?: number;
  /** Explicit server-assigned indicator for Bot Guests (never inferred from name) */
  isBot?: boolean;
  /** True only when formally removed from the current voting round after disconnect grace expiry */
  votingAbandoned?: boolean;
  /** True when the player has explicitly confirmed ready during ROLE_BRIEFING */
  briefingReady?: boolean;
}

export interface PrivateRolePayload {
  roleId: RoleId;
  roleName: string;
  faction: Faction;
  description: string;
  abilityName: string;
  abilityDescription: string;
  winCondition: string;
  specialInstructions: string;
  instinctCard?: {
    id: InstinctCardId;
    name: string;
    description: string;
    used: boolean;
  };
  /** Executioner only */
  executionerTargetId?: string;
  executionerTargetName?: string;
  executionerQuota?: number;
  executionerCompletedCount?: number;
  executionerCompletedTargetIds?: string[];
  executionerTargets?: Array<{
    playerId: string;
    playerName: string;
    status: 'alive' | 'voted_out' | 'replaced' | 'eliminated';
  }>;
  /** Living imposters only — fellow imposters */
  fellowImposters?: Array<{
    id: string;
    name: string;
    roleId: RoleId;
    roleName: string;
    faction?: Faction;
    isAlive: boolean;
  }>;
  usesRemaining?: number;
  /** Authoritative server-computed recharge nights remaining (e.g. Sheriff cooldown) */
  cooldownRemainingNights?: number;
  lastProtectedTargetId?: string;
  /** If player is silenced this night */
  silencedThisNight?: boolean;
  /** Promoted to Assassin after previous Assassin died */
  promotedToAssassin?: boolean;
}

export interface PrivateActionPrompt {
  promptId: string;
  nightNumber: number;
  actionType: 'role_ability' | 'instinct_card';
  roleId?: RoleId;
  instinctCardId?: InstinctCardId;
  title: string;
  instruction: string;
  deadlineAt: number | null;
  eligibleTargets: Array<{ id: string; name: string; avatar: AvatarId }>;
  requiresTarget: boolean;
  allowsSkip: boolean;
  allowMessage?: boolean; // For anonymous_tip
  submitted: boolean;
  skipped?: boolean;
  submittedTargetId?: string | null;
  submittedMessage?: string;
}

export interface PublicNarratorEvent {
  id: string;
  type:
    | 'phase_change'
    | 'night_ambient'
    | 'morning_report'
    | 'vote_outcome'
    | 'elimination'
    | 'pause'
    | 'resume'
    | 'game_over'
    | 'system';
  title: string;
  lines: string[];
  scene: 'manor_night' | 'morning_fog' | 'voting_hall' | 'paused_hour' | 'game_over';
  timestamp: number;
  dayNumber: number;
  phase: GamePhase;
  /** Optional structured narration template metadata for localized captions & audio registry */
  templateKey?: string;
  templateParams?: Record<string, string | number | boolean>;
  audioKey?: string;
  /** Public neutral teaser flag set strictly by server when Assassin directly eliminates a significant Crew role */
  keyCrewLoss?: boolean;
}

export interface PrivateEvent {
  id: string;
  type:
    | 'investigation'
    | 'tracking'
    | 'psychic_clue'
    | 'protection'
    | 'blocked'
    | 'anonymous_tip'
    | 'instinct_result'
    | 'promotion'
    | 'victory_status'
    | 'info';
  title: string;
  message: string;
  nightNumber: number;
  timestamp: number;
}

export interface ChatMessageDTO {
  id: string;
  channel: ChatChannel;
  senderId: string;
  senderName: string;
  senderAvatar: AvatarId;
  body: string;
  timestamp: number;
  isSystem?: boolean;
}

export interface PauseStateDTO {
  isPaused: boolean;
  pausedByPlayerId: string | null;
  pausedByName: string | null;
  pausedAt: number | null;
  pausedFromPhase: GamePhase | null;
  pausedRemainingMs: number | null;
  pauseVersion: number;
  canResume: boolean;
  initiatorConnected: boolean;
}

export interface CandidateVoteResultDTO {
  playerId: string;
  playerName: string;
  avatar: AvatarId;
  seatIndex: number;
  votes: number;
  isEliminated: boolean;
}

export interface VoteStatusDTO {
  votingOpen: boolean;
  myVoteTargetId: string | null; // null = abstain or not voted
  hasVoted: boolean;
  votesCastCount: number;
  eligibleVotersCount: number;
  abandonedVotersCount?: number;
  voteWeight: number;
  /** Only populated after VOTING closes during EXECUTION/GAME_OVER */
  tallySummary?: {
    dayNumber?: number;
    eliminatedPlayerId: string | null;
    eliminatedPlayerName: string | null;
    revealedRoleName?: string;
    revealedFaction?: Faction;
    wasTie: boolean;
    totalVotes: number;
    abstainCount: number;
    candidateResults?: CandidateVoteResultDTO[];
  };
}

export interface VictorySummaryDTO {
  winningFaction: Faction | 'none';
  reason: string;
  independentWinners: Array<{
    playerId: string;
    playerName: string;
    roleId: RoleId;
    roleName: string;
    objective: string;
  }>;
  winners: Array<{
    playerId: string;
    playerName: string;
    roleId: RoleId;
    roleName: string;
    faction: Faction;
  }>;
  /** Revealed strictly at GAME_OVER */
  fullRoster: Array<{
    playerId: string;
    playerName: string;
    avatar: AvatarId;
    roleId: RoleId;
    roleName: string;
    faction: Faction;
    isAlive: boolean;
    won: boolean;
    eliminationReason?: 'night_attack' | 'day_vote' | 'bodyguard_sacrifice';
    eliminatedDay?: number;
  }>;
  endedAt: number;
  totalDays: number;
}

export type JudgmentStage = 'results' | 'exile';

export interface JudgmentStateDTO {
  eventId: string;
  stage: JudgmentStage;
  resultsStartedAt: number;
  resultsEndsAt: number;
  exileStartsAt: number | null;
  exileEndsAt: number | null;
  exileDurationMs: number;
  exilePlayerId: string | null;
}

/** Client-safe view returned by GET /api/game/state and per-socket WS pushes */
export interface ClientGameState {
  roomCode: string;
  roomId: string;
  phase: GamePhase;
  dayNumber: number;
  revision: number;
  serverTime: number;
  phaseStartedAt: number;
  phaseDeadlineAt: number | null;
  isDisplayMode: boolean;
  settings: RoomSettings;
  players: PublicPlayer[];
  self: PublicPlayer | null;
  pause: PauseStateDTO;
  narrator: PublicNarratorEvent;
  narratorHistory: PublicNarratorEvent[];
  /** Strictly null on Display mode, in Lobby, or when unauthorized */
  privateRole: PrivateRolePayload | null;
  /** Strictly null unless THIS player is the active night actor */
  activePrompt: PrivateActionPrompt | null;
  privateEvents: PrivateEvent[];
  voteStatus: VoteStatusDTO | null;
  /** Strictly public Stage 7D voting verdict & manor exile timeline state (3D rooms in EXECUTION) */
  judgment?: JudgmentStateDTO | null;
  /** Stage 7E-2 Forgotten Evidence projection (3D mode only; living/Display receive unlockedClues only) */
  forgottenEvidence?: ForgottenEvidenceClientDTO | null;
  allowedChatChannels: ChatChannel[];
  chat: Record<ChatChannel, ChatMessageDTO[]>;
  victory: VictorySummaryDTO | null;
  hasNightActionPending: boolean;
  /** Read-only server-managed latch indicating this room/session started a QA bot match */
  isQaBotMatch?: boolean;
  /** Strictly populated ONLY for the authorized human room host; omitted for guests, bots, and Display mode */
  hostBotConfig?: HostBotConfigView;
}

export interface ArchiveMatchSummary {
  id: string;
  roomCode: string;
  playedAt: number;
  playerCount: number;
  totalDays: number;
  winningFaction: Faction | 'none';
  myRoleId?: RoleId;
  myRoleName: string;
  myFaction: Faction;
  didWin: boolean;
  reason: string;
}

export interface PlayerStatsDTO {
  matchesPlayed: number;
  wins: number;
  crewWins: number;
  imposterWins: number;
  independentWins: number;
  totalDaysSurvived: number;
  roleCounts: Record<string, number>;
  favoriteRole: string | null;
}

export const AVATAR_OPTIONS: Array<{ id: AvatarId; label: string }> = [
  { id: 'lantern', label: 'Lantern' },
  { id: 'mask', label: 'Mask' },
  { id: 'raven', label: 'Raven' },
  { id: 'hourglass', label: 'Hourglass' },
  { id: 'key', label: 'Skeleton Key' },
  { id: 'quill', label: 'Quill' },
  { id: 'mirror', label: 'Mirror' },
  { id: 'crown', label: 'Crown' },
  { id: 'rose', label: 'Midnight Rose' },
  { id: 'compass', label: 'Compass' },
  { id: 'chalice', label: 'Chalice' },
  { id: 'candle', label: 'Candle' },
  { id: 'moth', label: 'Moth' },
  { id: 'dagger', label: 'Dagger' },
  { id: 'moon', label: 'Crescent' },
  { id: 'chess', label: 'Knight' },
  { id: 'owl', label: 'Owl' },
  { id: 'pocketwatch', label: 'Pocket Watch' },
  { id: 'spectacles', label: 'Spectacles' },
  { id: 'seal', label: 'Wax Seal' },
];
