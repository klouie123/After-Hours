import crypto from 'node:crypto';
import type { ArchiveMatchSummary, AvatarId, PlayerStatsDTO } from '../../shared/types.ts';
import {
  computeFavoriteRole,
  emptyStats,
  type ArchiveSaveInput,
  type ArchiveSaveResult,
  type DeleteArchiveResult,
  type PersistedRoomSnapshot,
  type PersistenceRepository,
  type UserArchivePayload,
  type VerifiedAuthUser,
  type VerifiedCompletedMatch,
} from './repository.ts';

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function safeTokenHashEqual(aHex: string, bHex: string): boolean {
  const aBuf = Buffer.from(aHex, 'hex');
  const bBuf = Buffer.from(bHex, 'hex');
  if (aBuf.length === 0 || aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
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
  private archiveSessionOwners = new Map<string, string>();
  private archiveMeta = new Map<
    string,
    { ownerId: string; dedupeKey: string; ownerSessionKey?: string; seatKey?: string }
  >();
  private failNextDelete = false;

  /** Test hook to simulate a transactional DB failure during archive deletion */
  public setFailNextDeleteForTest(shouldFail: boolean): void {
    this.failNextDelete = shouldFail;
  }

  public async saveRoomSnapshot(snapshot: PersistedRoomSnapshot): Promise<void> {
    const persisted = clone(snapshot);
    if (persisted.phase === 'EXECUTION' && persisted.lastVoteSummary) {
      persisted.votes = [];
    }
    this.rooms.set(snapshot.id, persisted);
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

  public async deleteLobbyPlayer(roomId: string, playerId: string): Promise<void> {
    const snap = this.rooms.get(roomId);
    if (!snap || snap.phase !== 'LOBBY') return;
    snap.players = snap.players.filter((p) => p.id !== playerId);
  }

  public async verifyAuthToken(_accessToken: string): Promise<VerifiedAuthUser | null> {
    // Never accept unsigned tokens when Supabase Auth is not configured
    return null;
  }

  public async loadCompletedMatchByPlayerSession(
    roomCode: string,
    tokenHash: string
  ): Promise<
    | { status: 'completed'; match: VerifiedCompletedMatch }
    | { status: 'in_progress' }
    | { status: 'qa_bot_forbidden' }
    | { status: 'not_found' }
  > {
    const normalized = roomCode.trim().toUpperCase();
    for (const snap of this.rooms.values()) {
      if (snap.code.toUpperCase() !== normalized) continue;
      if (snap.isQaBotMatch) return { status: 'qa_bot_forbidden' };
      const player = snap.players.find((p) => safeTokenHashEqual(p.tokenHash, tokenHash));
      if (!player) return { status: 'not_found' };
      if (player.isBot) return { status: 'not_found' };
      if (snap.phase !== 'GAME_OVER' || !snap.victory) {
        return { status: 'in_progress' };
      }
      const entry = snap.victory.fullRoster.find((r) => r.playerId === player.id);
      if (!entry) return { status: 'not_found' };
      return {
        status: 'completed',
        match: {
          sessionId: snap.sessionId,
          roomCode: snap.code,
          playerId: player.id,
          playerCount: snap.players.length,
          totalDays: snap.victory.totalDays,
          winningFaction: snap.victory.winningFaction,
          myRoleId: entry.roleId,
          myRoleName: entry.roleName,
          myFaction: entry.faction,
          didWin: entry.won,
          reason: snap.victory.reason,
        },
      };
    }
    return { status: 'not_found' };
  }

  public async saveMatchArchiveAndStats(
    userId: string,
    input: ArchiveSaveInput
  ): Promise<ArchiveSaveResult> {
    // Enforce seat-level ownership so two accounts cannot claim one player's match seat
    if (input.sessionId && input.playerId) {
      const seatKey = `${input.sessionId}:${input.playerId}`;
      const existingOwner = this.archiveSessionOwners.get(seatKey);
      if (existingOwner) {
        if (existingOwner === userId) {
          return { archived: false };
        }
        return { archived: false, conflict: 'seat_already_archived' };
      }
      const ownerSessionKey = `session:${userId}:${input.sessionId}`;
      if (this.archiveKeys.has(ownerSessionKey)) {
        return { archived: false };
      }
      this.archiveSessionOwners.set(seatKey, userId);
      this.archiveKeys.add(ownerSessionKey);
    }

    const dedupeKey = `${userId}:${input.roomCode.toUpperCase()}:${input.totalDays}:${input.winningFaction}`;
    if (this.archiveKeys.has(dedupeKey)) {
      return { archived: false };
    }
    this.archiveKeys.add(dedupeKey);

    this.profiles.set(userId, {
      displayName: input.displayName.trim().slice(0, 24) || 'Guest',
      preferredAvatar: input.preferredAvatar,
    });

    const id = crypto.randomUUID();
    this.archiveMeta.set(id, {
      ownerId: userId,
      dedupeKey,
      ownerSessionKey: input.sessionId ? `session:${userId}:${input.sessionId}` : undefined,
      seatKey: input.sessionId && input.playerId ? `${input.sessionId}:${input.playerId}` : undefined,
    });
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
    const roleKey =
      input.myRoleId?.trim() ||
      input.myRoleName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') ||
      'unknown_role';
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

  public async deleteArchivedMatch(userId: string, matchId: string): Promise<DeleteArchiveResult> {
    const list = this.archives.get(userId) ?? [];
    const idx = list.findIndex((m) => m.id === matchId);
    if (idx === -1) {
      const meta = this.archiveMeta.get(matchId);
      if (meta && meta.ownerId !== userId) {
        return { deleted: false, reason: 'forbidden' };
      }
      return { deleted: false, reason: 'not_found' };
    }

    // Snapshot before mutation so any failure rolls back both archive and stats atomically
    const prevList = clone(list);
    const prevStats = clone(this.stats.get(userId) ?? emptyStats());
    const meta = this.archiveMeta.get(matchId);
    const removed = list[idx];

    try {
      if (this.failNextDelete) {
        this.failNextDelete = false;
        throw new Error('Simulated archive deletion failure');
      }

      const nextList = list.filter((m) => m.id !== matchId);
      this.archives.set(userId, nextList);
      if (meta) {
        this.archiveKeys.delete(meta.dedupeKey);
        if (meta.ownerSessionKey) this.archiveKeys.delete(meta.ownerSessionKey);
        if (meta.seatKey) this.archiveSessionOwners.delete(meta.seatKey);
        this.archiveMeta.delete(matchId);
      }

      const nextStats = clone(prevStats);
      nextStats.matchesPlayed = Math.max(0, nextStats.matchesPlayed - 1);
      if (removed.didWin) {
        nextStats.wins = Math.max(0, nextStats.wins - 1);
        if (removed.myFaction === 'crew') nextStats.crewWins = Math.max(0, nextStats.crewWins - 1);
        if (removed.myFaction === 'imposter') {
          nextStats.imposterWins = Math.max(0, nextStats.imposterWins - 1);
        }
        if (removed.myFaction === 'independent') {
          nextStats.independentWins = Math.max(0, nextStats.independentWins - 1);
        }
      }
      nextStats.totalDaysSurvived = Math.max(
        0,
        nextStats.totalDaysSurvived - Math.max(0, removed.totalDays)
      );
      const roleKey =
        removed.myRoleId?.trim() ||
        removed.myRoleName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') ||
        'unknown_role';
      const currentRoleCount = Number(nextStats.roleCounts[roleKey] ?? 0);
      if (currentRoleCount <= 1) {
        delete nextStats.roleCounts[roleKey];
      } else {
        nextStats.roleCounts[roleKey] = currentRoleCount - 1;
      }
      nextStats.favoriteRole = computeFavoriteRole(nextStats.roleCounts);
      this.stats.set(userId, nextStats);

      return { deleted: true };
    } catch (err) {
      // Atomic rollback on failure
      this.archives.set(userId, prevList);
      this.stats.set(userId, prevStats);
      if (meta) {
        this.archiveKeys.add(meta.dedupeKey);
        if (meta.ownerSessionKey) this.archiveKeys.add(meta.ownerSessionKey);
        if (meta.seatKey) this.archiveSessionOwners.set(meta.seatKey, userId);
        this.archiveMeta.set(matchId, meta);
      }
      throw err;
    }
  }
}
