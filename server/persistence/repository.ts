import type {
  ArchiveMatchSummary,
  AvatarId,
  BotDifficulty,
  BotLanguage,
  BotPersonality,
  BotProfile,
  ChatChannel,
  ChatMessageDTO,
  Faction,
  GamePhase,
  JudgmentStateDTO,
  PlayerStatsDTO,
  PrivateEvent,
  PublicNarratorEvent,
  RoleId,
  RoomSettings,
  VictorySummaryDTO,
  VoteStatusDTO,
} from '../../shared/types.ts';
import type { SubmittedNightAction, VoteRecord } from '../../game/engine/actionResolver.ts';
import type { PauseRecord } from '../../game/engine/pauseManager.ts';
import type { AssignedRoleRecord } from '../../game/engine/roleDistributor.ts';
import type { PersistedGhostEvidenceState } from '../../shared/ghostEvidence.ts';

export interface PersistedPlayer {
  id: string;
  name: string;
  avatar: AvatarId;
  tokenHash: string;
  isHost: boolean;
  isReady: boolean;
  isAlive: boolean;
  isConnected: boolean;
  seatIndex: number;
  joinedAt: number;
  lastSeenAt: number;
  revealedRole?: RoleId;
  revealedFaction?: Faction;
  eliminationReason?: 'night_attack' | 'day_vote' | 'bodyguard_sacrifice';
  eliminatedDay?: number;
  isBot?: boolean;
  botProfile?: BotProfile;
  botDifficulty?: BotDifficulty;
  botPersonality?: BotPersonality;
  botSeed?: number;
  botRngState?: number;
}

export interface PersistedNightQueueItem {
  actorId: string;
  actionType: 'role_ability' | 'instinct_card';
  priority: number;
  promptId: string;
  skipped?: boolean;
}

export interface PersistedRoomSnapshot {
  id: string;
  sessionId: string;
  code: string;
  createdAt: number;
  phase: GamePhase;
  dayNumber: number;
  revision: number;
  recoveryLockVersion: number;
  phaseStartedAt: number;
  phaseDeadlineAt: number | null;
  cameFromMorning: boolean;
  settings: RoomSettings;
  players: PersistedPlayer[];
  displayTokenHashes: string[];
  roles: AssignedRoleRecord[];
  pause: PauseRecord;
  narrator: PublicNarratorEvent;
  narratorHistory: PublicNarratorEvent[];
  privateEvents: Array<{ playerId: string; event: PrivateEvent }>;
  nightQueue: PersistedNightQueueItem[];
  nightQueueIndex: number;
  nightStepDeadlineAt: number | null;
  nightActions: SubmittedNightAction[];
  nightPulseCounter: number;
  nightSilenceIds: string[];
  lastNightSummaryClue: string;
  votes: VoteRecord[];
  lastVoteSummary?: VoteStatusDTO['tallySummary'];
  independentWinners: VictorySummaryDTO['independentWinners'];
  victory: VictorySummaryDTO | null;
  chat: Record<ChatChannel, ChatMessageDTO[]>;
  idempotencyKeys: string[];
  hostDisconnectedAt: number | null;
  pendingAdvanceAfterSubmitTimer: number | null;
  judgment?: JudgmentStateDTO | null;
  ghostRealmState?: { matchId: string; ghostPlayerIds: string[] };
  ghostEvidenceState?: PersistedGhostEvidenceState;
  isQaBotMatch?: boolean;
  botLanguage?: BotLanguage;
}

export interface VerifiedAuthUser {
  id: string;
  email?: string;
}

export interface ArchiveSaveInput {
  displayName: string;
  preferredAvatar: AvatarId;
  roomCode: string;
  playerCount: number;
  totalDays: number;
  winningFaction: Faction | 'none';
  myRoleId?: RoleId;
  myRoleName: string;
  myFaction: Faction;
  didWin: boolean;
  reason: string;
  sessionId?: string;
  playerId?: string;
}

export interface ArchiveSaveResult {
  archived: boolean;
  id?: string;
  conflict?: 'seat_already_archived';
}

export interface VerifiedCompletedMatch {
  sessionId: string;
  roomCode: string;
  playerId: string;
  playerCount: number;
  totalDays: number;
  winningFaction: Faction | 'none';
  myRoleId?: RoleId;
  myRoleName: string;
  myFaction: Faction;
  didWin: boolean;
  reason: string;
}

export interface UserArchivePayload {
  profile: {
    displayName: string;
    preferredAvatar: AvatarId;
  } | null;
  stats: PlayerStatsDTO;
  matches: ArchiveMatchSummary[];
}

export interface DeleteArchiveResult {
  deleted: boolean;
  reason?: 'not_found' | 'forbidden';
}

export interface PersistenceRepository {
  readonly mode: 'supabase' | 'memory';
  saveRoomSnapshot(snapshot: PersistedRoomSnapshot): Promise<void>;
  loadActiveRoomSnapshots(): Promise<PersistedRoomSnapshot[]>;
  deleteRoom(roomId: string): Promise<void>;
  deleteLobbyPlayer(roomId: string, playerId: string): Promise<void>;
  verifyAuthToken(accessToken: string): Promise<VerifiedAuthUser | null>;
  loadCompletedMatchByPlayerSession(
    roomCode: string,
    tokenHash: string
  ): Promise<
    | { status: 'completed'; match: VerifiedCompletedMatch }
    | { status: 'in_progress' }
    | { status: 'qa_bot_forbidden' }
    | { status: 'not_found' }
  >;
  saveMatchArchiveAndStats(
    userId: string,
    input: ArchiveSaveInput
  ): Promise<ArchiveSaveResult>;
  loadUserArchive(userId: string): Promise<UserArchivePayload>;
  deleteArchivedMatch(userId: string, matchId: string): Promise<DeleteArchiveResult>;
}

export function computeFavoriteRole(roleCounts: Record<string, number>): string | null {
  let bestRole: string | null = null;
  let bestCount = 0;
  for (const [role, count] of Object.entries(roleCounts)) {
    if (typeof count === 'number' && count > bestCount) {
      bestCount = count;
      bestRole = role;
    }
  }
  return bestRole;
}

export function emptyStats(): PlayerStatsDTO {
  return {
    matchesPlayed: 0,
    wins: 0,
    crewWins: 0,
    imposterWins: 0,
    independentWins: 0,
    totalDaysSurvived: 0,
    roleCounts: {},
    favoriteRole: null,
  };
}
