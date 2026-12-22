import crypto from 'node:crypto';
import type { ArchiveMatchSummary, AvatarId, PlayerStatsDTO } from '../../shared/types.ts';
import {
  computeFavoriteRole,
  emptyStats,
  type ArchiveSaveInput,
  type PersistedRoomSnapshot,
  type PersistenceRepository,
  type UserArchivePayload,
  type VerifiedAuthUser,
} from './repository.ts';

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * In-memory persistence repository used strictly when Supabase environment
 * variables are not configured (e.g., local unit/recovery tests & preview).
 * Deep-clones snapshots on read/write to simulate a real external database boundary.
 */
export class InMemoryPersistenceStore implements PersistenceRepository {
  public readonly mode = 'memory' as const;
  private rooms = new Map<string, PersistedRoomSnapshot>();
  private profiles = new Map<string, { displayName: string; preferredAvatar: AvatarId }>();
  private archives = new Map<string, ArchiveMatchSummary[]>();
  private stats = new Map<string, PlayerStatsDTO>();
  private archiveKeys = new Set<string>();

  public async saveRoomSnapshot(snapshot: PersistedRoomSnapshot): Promise<void> {
    this.rooms.set(snapshot.id, clone(snapshot));
  }

  public async loadActiveRoomSnapshots(): Promise<PersistedRoomSnapshot[]> {
    const out: PersistedRoomSnapshot[] = [];
    for (const snap of this.rooms.values()) {
      if (snap.phase !== 'GAME_OVER') {
        out.push(clone(snap));
      }
    }
    return out;
  }

  public async deleteRoom(roomId: string): Promise<void> {
    this.rooms.delete(roomId);
  }

  public async verifyAuthToken(_accessToken: string): Promise<VerifiedAuthUser | null> {
    // Never accept unsigned tokens when Supabase Auth is not configured
    return null;
  }

  public async saveMatchArchiveAndStats(
    userId: string,
    input: ArchiveSaveInput
  ): Promise<{ archived: boolean; id?: string }> {
    this.profiles.set(userId, {
      displayName: input.displayName.trim().slice(0, 24) || 'Guest',
      preferredAvatar: input.preferredAvatar,
    });
    const dedupeKey = `${userId}:${input.roomCode.toUpperCase()}:${input.totalDays}:${input.winningFaction}`;
    if (this.archiveKeys.has(dedupeKey)) {
      return { archived: false };
    }
    this.archiveKeys.add(dedupeKey);

    const id = crypto.randomUUID();
    const list = this.archives.get(userId) ?? [];
    list.unshift({
      id,
      roomCode: input.roomCode.toUpperCase(),
      playedAt: Date.now(),
      playerCount: input.playerCount,
      totalDays: input.totalDays,
      winningFaction: input.winningFaction,
      myRoleId: input.myRoleId,
      myRoleName: input.myRoleName,
      myFaction: input.myFaction,
      didWin: input.didWin,
      reason: input.reason,
    });
    this.archives.set(userId, list);

    const current = this.stats.get(userId) ?? emptyStats();
    current.matchesPlayed += 1;
    if (input.didWin) {
      current.wins += 1;
      if (input.myFaction === 'crew') current.crewWins += 1;
      if (input.myFaction === 'imposter') current.imposterWins += 1;
      if (input.myFaction === 'independent') current.independentWins += 1;
    }
    current.totalDaysSurvived += Math.max(0, input.totalDays);
    const roleKey = input.myRoleId ?? input.myRoleName.toLowerCase().replace(/[^a-z0-9]+/g, '_');
    current.roleCounts[roleKey] = (current.roleCounts[roleKey] ?? 0) + 1;
    current.favoriteRole = computeFavoriteRole(current.roleCounts);
    this.stats.set(userId, current);

    return { archived: true, id };
  }

  public async loadUserArchive(userId: string): Promise<UserArchivePayload> {
    return {
      profile: this.profiles.get(userId) ?? null,
      stats: clone(this.stats.get(userId) ?? emptyStats()),
      matches: clone(this.archives.get(userId) ?? []),
    };
  }

  public async deleteArchivedMatch(userId: string, matchId: string): Promise<boolean> {
    const list = this.archives.get(userId) ?? [];
    const next = list.filter((m) => m.id !== matchId);
    if (next.length === list.length) return false;
    this.archives.set(userId, next);
    return true;
  }
}
