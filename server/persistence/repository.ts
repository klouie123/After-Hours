import type {
  ArchiveMatchSummary,
  AvatarId,
  ChatChannel,
  ChatMessageDTO,
  Faction,
  GamePhase,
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
}

export interface PersistedNightQueueItem {
  actorId: string;
  actionType: 'role_ability' | 'instinct_card';
  priority: number;
  promptId: string;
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
}

export interface UserArchivePayload {
  profile: {
    displayName: string;
    preferredAvatar: AvatarId;
  } | null;
  stats: PlayerStatsDTO;
  matches: ArchiveMatchSummary[];
}

export interface PersistenceRepository {
  readonly mode: 'supabase' | 'memory';
  saveRoomSnapshot(snapshot: PersistedRoomSnapshot): Promise<void>;
  loadActiveRoomSnapshots(): Promise<PersistedRoomSnapshot[]>;
  deleteRoom(roomId: string): Promise<void>;
  verifyAuthToken(accessToken: string): Promise<VerifiedAuthUser | null>;
  saveMatchArchiveAndStats(
    userId: string,
    input: ArchiveSaveInput
  ): Promise<{ archived: boolean; id?: string }>;
  loadUserArchive(userId: string): Promise<UserArchivePayload>;
  deleteArchivedMatch(userId: string, matchId: string): Promise<boolean>;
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
