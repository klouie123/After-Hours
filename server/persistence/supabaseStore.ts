import crypto from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  normalizeGameMode,
  type AvatarId,
  type BotDifficulty,
  type BotLanguage,
  type BotPersonality,
  type BotProfile,
  type ChatChannel,
  type ChatMessageDTO,
  type Faction,
  type GamePhase,
  type InstinctCardId,
  type PrivateEvent,
  type PublicNarratorEvent,
  type RoleId,
  type RoomSettings,
  type VictorySummaryDTO,
  type VoteStatusDTO,
} from '../../shared/types.ts';
import {
  defaultPersonalityForProfile,
  isValidBotDifficulty,
  isValidBotPersonality,
  normalizeBotLanguage,
} from '../../shared/botConfig.ts';
import { ROLE_REGISTRY } from '../../game/roles/roleRegistry.ts';
import {
  computeFavoriteRole,
  emptyStats,
  type ArchiveSaveInput,
  type ArchiveSaveResult,
  type DeleteArchiveResult,
  type PersistedNightQueueItem,
  type PersistedPlayer,
  type PersistedRoomSnapshot,
  type PersistenceRepository,
  type UserArchivePayload,
  type VerifiedAuthUser,
  type VerifiedCompletedMatch,
} from './repository.ts';

function toIso(ms: number | null | undefined): string | null {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return null;
  return new Date(ms).toISOString();
}

function toMs(val: string | null | undefined): number | null {
  if (!val) return null;
  const parsed = Date.parse(val);
  return Number.isFinite(parsed) ? parsed : null;
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

/** Deterministic UUID derived from a string key so non-UUID engine IDs upsert cleanly */
function stableUuid(seed: string): string {
  if (isUuid(seed)) return seed;
  const hash = crypto.createHash('sha256').update(seed).digest('hex');
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

/**
 * Production Supabase PostgreSQL persistence store.
 * Uses SUPABASE_SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY strictly on the Node.js server
 * — never exposed to browsers.
 */
export class SupabasePersistenceStore implements PersistenceRepository {
  public readonly mode = 'supabase' as const;
  private readonly client: SupabaseClient;

  constructor(supabaseUrl: string, serviceRoleKey: string) {
    this.client = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }

  public async saveRoomSnapshot(snapshot: PersistedRoomSnapshot): Promise<void> {
    const hostPlayer = snapshot.players.find((p) => p.isHost) ?? null;

    const hasBots = snapshot.players.some((p) => p.isBot);
    const persistedSettings: Record<string, unknown> = { ...(snapshot.settings as unknown as Record<string, unknown>) };
    delete persistedSettings.qa_bots;
    delete persistedSettings.qa_bot_match;
    delete persistedSettings.qa_bot_language;
    delete persistedSettings._ghost_realm_state;
    delete persistedSettings._ghost_evidence_state;
    if (
      snapshot.phase !== 'LOBBY' &&
      snapshot.ghostRealmState &&
      snapshot.ghostRealmState.ghostPlayerIds.length > 0
    ) {
      persistedSettings._ghost_realm_state = {
        matchId: snapshot.ghostRealmState.matchId,
        ghostPlayerIds: [...snapshot.ghostRealmState.ghostPlayerIds],
      };
    }
    if (snapshot.phase !== 'LOBBY' && snapshot.ghostEvidenceState) {
      persistedSettings._ghost_evidence_state = snapshot.ghostEvidenceState;
    }
    if (hasBots) {
      const qaBots: Record<
        string,
        {
          profile: BotProfile;
          difficulty: BotDifficulty;
          personality: BotPersonality;
          seed: number;
          rngState: number;
        }
      > = {};
      for (const p of snapshot.players) {
        if (!p.isBot) continue;
        const profile: BotProfile =
          p.botProfile === 'defensive' || p.botProfile === 'aggressive' || p.botProfile === 'random'
            ? p.botProfile
            : 'random';
        const difficulty: BotDifficulty = isValidBotDifficulty(p.botDifficulty)
          ? p.botDifficulty
          : 'NORMAL';
        const personality: BotPersonality = isValidBotPersonality(p.botPersonality)
          ? p.botPersonality
          : defaultPersonalityForProfile(profile);
        qaBots[p.id] = {
          profile,
          difficulty,
          personality,
          seed: typeof p.botSeed === 'number' ? p.botSeed : 1,
          rngState: typeof p.botRngState === 'number' ? p.botRngState : (typeof p.botSeed === 'number' ? p.botSeed : 1),
        };
      }
      persistedSettings.qa_bots = qaBots;
    }
    if (snapshot.botLanguage !== undefined || hasBots) {
      persistedSettings.qa_bot_language = normalizeBotLanguage(snapshot.botLanguage);
    }
    if (snapshot.isQaBotMatch) {
      persistedSettings.qa_bot_match = true;
    }

    // 1. Upsert room record
    const { error: roomErr } = await this.client.from('rooms').upsert(
      {
        id: snapshot.id,
        code: snapshot.code,
        status: snapshot.phase,
        host_player_id: hostPlayer?.id ?? null,
        settings: persistedSettings,
        created_at: toIso(snapshot.createdAt),
      },
      { onConflict: 'id' }
    );
    if (roomErr) throw new Error(`Supabase rooms upsert failed: ${roomErr.message}`);

    // 2. Upsert players (preserving hashed session tokens & elimination state)
    if (snapshot.players.length > 0) {
      const playerRows = snapshot.players.map((p) => ({
        id: p.id,
        room_id: snapshot.id,
        display_name: p.name.slice(0, 24),
        avatar: p.avatar,
        session_token_hash: p.tokenHash,
        seat_index: p.seatIndex,
        is_host: p.isHost,
        is_ready: p.isReady,
        is_alive: p.isAlive,
        is_connected: p.isConnected,
        joined_at: toIso(p.joinedAt),
        last_seen_at: toIso(p.lastSeenAt),
        revealed_role: p.revealedRole ?? null,
        revealed_faction: p.revealedFaction ?? null,
        elimination_reason: p.eliminationReason ?? null,
        eliminated_day: p.eliminatedDay ?? null,
      }));
      const { error: playerErr } = await this.client
        .from('room_players')
        .upsert(playerRows, { onConflict: 'id' });
      if (playerErr) throw new Error(`Supabase room_players upsert failed: ${playerErr.message}`);
    }

    // 3. Upsert shared display token hashes
    if (snapshot.displayTokenHashes.length > 0) {
      const dispRows = snapshot.displayTokenHashes.map((hash) => ({
        room_id: snapshot.id,
        token_hash: hash,
      }));
      const { error: dispErr } = await this.client
        .from('room_display_tokens')
        .upsert(dispRows, { onConflict: 'room_id,token_hash' });
      if (dispErr) {
        throw new Error(`Supabase room_display_tokens upsert failed: ${dispErr.message}`);
      }
    }

    // 4. Upsert authoritative game_sessions state (including full pause & recovery fields)
    const { error: sessErr } = await this.client.from('game_sessions').upsert(
      {
        id: snapshot.sessionId,
        room_id: snapshot.id,
        phase: snapshot.phase,
        day_number: snapshot.dayNumber,
        revision: snapshot.revision,
        recovery_lock_version: snapshot.recoveryLockVersion,
        phase_started_at: toIso(snapshot.phaseStartedAt),
        phase_deadline_at: toIso(snapshot.phaseDeadlineAt),
        came_from_morning: snapshot.cameFromMorning,
        is_paused: snapshot.pause.isPaused,
        paused_by_player_id: snapshot.pause.pausedByPlayerId,
        paused_at: toIso(snapshot.pause.pausedAt),
        paused_from_phase: snapshot.pause.pausedFromPhase,
        paused_remaining_ms: snapshot.pause.pausedRemainingMs,
        paused_night_remaining_ms: snapshot.pause.pausedNightRemainingMs,
        pause_version: snapshot.pause.pauseVersion,
        current_night_action_index: snapshot.nightQueueIndex,
        night_queue: snapshot.nightQueue,
        night_step_deadline_at: toIso(snapshot.nightStepDeadlineAt),
        night_pulse_counter: snapshot.nightPulseCounter,
        last_night_summary_clue: snapshot.lastNightSummaryClue,
        last_vote_summary: snapshot.lastVoteSummary ?? null,
        independent_winners: snapshot.independentWinners,
        victory_summary: snapshot.victory,
        winning_faction: snapshot.victory?.winningFaction ?? null,
        ended_at: toIso(snapshot.victory?.endedAt ?? null),
        host_disconnected_at: toIso(snapshot.hostDisconnectedAt),
        pending_advance_after_submit_at: toIso(snapshot.pendingAdvanceAfterSubmitTimer),
        idempotency_keys: snapshot.idempotencyKeys.slice(-250),
      },
      { onConflict: 'room_id' }
    );
    if (sessErr) throw new Error(`Supabase game_sessions upsert failed: ${sessErr.message}`);

    // 5. Upsert secret player_roles (RLS strictly default-deny!)
    if (snapshot.roles.length > 0) {
      const roleRows = snapshot.roles.map((r) => {
        const targetIds =
          r.executionerTargetIds && r.executionerTargetIds.length > 0
            ? r.executionerTargetIds
            : r.executionerTargetId
            ? [r.executionerTargetId]
            : [];
        const completedIds = r.executionerCompletedTargetIds ?? [];
        const primaryTarget = r.executionerTargetId ?? targetIds[0] ?? null;
        return {
          session_id: snapshot.sessionId,
          player_id: r.playerId,
          role_id: r.roleId,
          faction: ROLE_REGISTRY[r.roleId].faction,
          instinct_card_id: r.instinctCardId ?? null,
          instinct_card_used: r.instinctCardUsed,
          executioner_target_id: primaryTarget,
          executioner_target_ids: targetIds,
          executioner_eliminated_target_ids: completedIds,
          executioner_quota: r.executionerQuota ?? null,
          uses_remaining: r.usesRemaining ?? null,
          last_protected_target_id: r.lastProtectedTargetId ?? null,
          last_used_night: r.lastUsedNight ?? null,
          promoted_to_assassin: Boolean(r.promotedToAssassin),
        };
      });
      const { error: roleErr } = await this.client
        .from('player_roles')
        .upsert(roleRows, { onConflict: 'session_id,player_id' });
      if (roleErr) {
        if (
          roleErr.message.includes('executioner_eliminated_target_ids') ||
          roleErr.message.includes('executioner_target_ids') ||
          roleErr.message.includes('executioner_quota') ||
          roleErr.message.includes('schema cache')
        ) {
          console.warn('[Persistence] player_roles upsert encountered missing executioner columns; retrying with legacy schema subset:', roleErr.message);
          const legacyRoleRows = snapshot.roles.map((r) => ({
            session_id: snapshot.sessionId,
            player_id: r.playerId,
            role_id: r.roleId,
            faction: ROLE_REGISTRY[r.roleId].faction,
            instinct_card_id: r.instinctCardId ?? null,
            instinct_card_used: r.instinctCardUsed,
            executioner_target_id: r.executionerTargetId ?? r.executionerTargetIds?.[0] ?? null,
            uses_remaining: r.usesRemaining ?? null,
            last_protected_target_id: r.lastProtectedTargetId ?? null,
            last_used_night: r.lastUsedNight ?? null,
            promoted_to_assassin: Boolean(r.promotedToAssassin),
          }));
          const { error: legacyRoleErr } = await this.client
            .from('player_roles')
            .upsert(legacyRoleRows, { onConflict: 'session_id,player_id' });
          if (legacyRoleErr) {
            throw new Error(`Supabase player_roles upsert failed: ${legacyRoleErr.message}`);
          }
        } else {
          throw new Error(`Supabase player_roles upsert failed: ${roleErr.message}`);
        }
      }
    }

    // When a room returns to LOBBY, clear prior match roles/actions/effects/votes
    // so a subsequent match in the same room never resurrects stale rows on recovery.
    if (snapshot.phase === 'LOBBY') {
      await Promise.all([
        this.client.from('player_roles').delete().eq('session_id', snapshot.sessionId),
        this.client.from('player_actions').delete().eq('session_id', snapshot.sessionId),
        this.client.from('player_effects').delete().eq('session_id', snapshot.sessionId),
        this.client.from('votes').delete().eq('session_id', snapshot.sessionId),
      ]);
    }

    // 6. Sync submitted night actions (remove any prior pending rows cleared by a voluntary skip, then upsert)
    if (snapshot.phase === 'NIGHT_ACTIONS') {
      for (const q of snapshot.nightQueue) {
        if (!q.skipped) continue;
        const { error: skipDelErr } = await this.client
          .from('player_actions')
          .delete()
          .eq('session_id', snapshot.sessionId)
          .eq('night_number', snapshot.dayNumber)
          .eq('actor_id', q.actorId)
          .eq('action_type', q.actionType);
        if (skipDelErr) {
          throw new Error(`Supabase player_actions skip cleanup failed: ${skipDelErr.message}`);
        }
      }
    }

    if (snapshot.nightActions.length > 0) {
      const actionRows = snapshot.nightActions.map((a) => ({
        id: stableUuid(a.id),
        session_id: snapshot.sessionId,
        night_number: a.nightNumber,
        actor_id: a.actorId,
        action_type: a.actionType,
        role_id: a.roleId ?? null,
        instinct_card_id: a.instinctCardId ?? null,
        target_id: a.targetId && isUuid(a.targetId) ? a.targetId : null,
        message: a.message ?? null,
        submitted_at: toIso(a.submittedAt),
      }));
      const { error: actErr } = await this.client
        .from('player_actions')
        .upsert(actionRows, { onConflict: 'session_id,night_number,actor_id,action_type' });
      if (actErr) throw new Error(`Supabase player_actions upsert failed: ${actErr.message}`);
    }

    // 7. Sync current night silence effects cleanly
    const { error: effDelErr } = await this.client
      .from('player_effects')
      .delete()
      .eq('session_id', snapshot.sessionId)
      .eq('night_number', snapshot.dayNumber)
      .eq('effect_type', 'silenced');
    if (effDelErr) throw new Error(`Supabase player_effects delete failed: ${effDelErr.message}`);

    if (snapshot.nightSilenceIds.length > 0) {
      const effectRows = snapshot.nightSilenceIds.map((playerId) => ({
        session_id: snapshot.sessionId,
        night_number: snapshot.dayNumber,
        player_id: playerId,
        effect_type: 'silenced',
        metadata: {},
      }));
      const { error: effErr } = await this.client.from('player_effects').insert(effectRows);
      if (effErr) throw new Error(`Supabase player_effects insert failed: ${effErr.message}`);
    }

    // 8. Persist live votes during VOTING; once EXECUTION has committed aggregate
    // last_vote_summary above, purge raw per-voter rows for (session_id, day_number).
    if (snapshot.phase === 'EXECUTION' && snapshot.lastVoteSummary) {
      const purgeDay = snapshot.lastVoteSummary.dayNumber ?? snapshot.dayNumber;
      const { error: votePurgeErr } = await this.client
        .from('votes')
        .delete()
        .eq('session_id', snapshot.sessionId)
        .eq('day_number', purgeDay);
      if (votePurgeErr) {
        throw new Error(`Supabase votes purge failed: ${votePurgeErr.message}`);
      }
    } else if (snapshot.votes.length > 0) {
      const voteRows = snapshot.votes.map((v) => ({
        session_id: snapshot.sessionId,
        day_number: snapshot.dayNumber,
        voter_id: v.voterId,
        target_id: v.targetId,
        weight: v.weight,
      }));
      const { error: voteErr } = await this.client
        .from('votes')
        .upsert(voteRows, { onConflict: 'session_id,day_number,voter_id' });
      if (voteErr) throw new Error(`Supabase votes upsert failed: ${voteErr.message}`);
    }

    // 9. Upsert public narrator events (idempotent by event_uid)
    if (snapshot.narratorHistory.length > 0) {
      const narRows = snapshot.narratorHistory.map((ev) => ({
        session_id: snapshot.sessionId,
        event_uid: ev.id,
        day_number: ev.dayNumber,
        phase: ev.phase,
        event_type: ev.type,
        title: ev.title,
        lines: ev.lines,
        scene: ev.scene,
        created_at: toIso(ev.timestamp),
      }));
      const { error: narErr } = await this.client
        .from('game_events')
        .upsert(narRows, { onConflict: 'session_id,event_uid' });
      if (narErr) throw new Error(`Supabase game_events upsert failed: ${narErr.message}`);
    }

    // 10. Upsert private events (idempotent by event_uid)
    if (snapshot.privateEvents.length > 0) {
      const privRows = snapshot.privateEvents.map(({ playerId, event }) => ({
        session_id: snapshot.sessionId,
        event_uid: event.id,
        recipient_player_id: playerId,
        night_number: event.nightNumber,
        event_type: event.type,
        title: event.title,
        message: event.message,
        created_at: toIso(event.timestamp),
      }));
      const { error: privErr } = await this.client
        .from('private_events')
        .upsert(privRows, { onConflict: 'session_id,event_uid' });
      if (privErr) throw new Error(`Supabase private_events upsert failed: ${privErr.message}`);
    }

    // 11. Upsert isolated chat messages (idempotent by message_uid)
    const allChat: ChatMessageDTO[] = [
      ...snapshot.chat.lobby,
      ...snapshot.chat.public,
      ...snapshot.chat.imposter,
      ...snapshot.chat.ghost,
    ];
    if (allChat.length > 0) {
      const chatRows = allChat.map((m) => ({
        room_id: snapshot.id,
        message_uid: m.id,
        channel: m.channel,
        sender_id: m.senderId && isUuid(m.senderId) ? m.senderId : null,
        sender_name: m.senderName.slice(0, 24),
        sender_avatar: m.senderAvatar,
        body: m.body.slice(0, 400),
        is_system: Boolean(m.isSystem),
        created_at: toIso(m.timestamp),
      }));
      const { error: chatErr } = await this.client
        .from('chat_messages')
        .upsert(chatRows, { onConflict: 'room_id,message_uid' });
      if (chatErr) throw new Error(`Supabase chat_messages upsert failed: ${chatErr.message}`);
    }

    // 12. Record completed match summary in match_history atomically (duplicate-proof by session_id)
    // HARD ISOLATION: Never write QA bot matches into match_history.
    // Because archive_verified_match_and_update_stats requires a match_history row,
    // skipping this write also prevents QA bot matches from ever creating match_archives,
    // profiles, or player_stats records via any database RPC path.
    if (snapshot.phase === 'GAME_OVER' && snapshot.victory && !snapshot.isQaBotMatch) {
      const { error: mhErr } = await this.client.from('match_history').upsert(
        {
          session_id: snapshot.sessionId,
          room_code: snapshot.code,
          player_count: snapshot.players.length,
          total_days: snapshot.victory.totalDays,
          winning_faction: snapshot.victory.winningFaction,
          reason: snapshot.victory.reason,
          victory_summary: snapshot.victory,
          ended_at: toIso(snapshot.victory.endedAt),
        },
        { onConflict: 'session_id', ignoreDuplicates: true }
      );
      if (mhErr) throw new Error(`Supabase match_history upsert failed: ${mhErr.message}`);
    }
  }

  public async loadActiveRoomSnapshots(): Promise<PersistedRoomSnapshot[]> {
    const { data: roomRows, error: roomErr } = await this.client
      .from('rooms')
      .select('*')
      .neq('status', 'GAME_OVER')
      .order('created_at', { ascending: false })
      .limit(100);

    if (roomErr) throw new Error(`Supabase recovery failed reading rooms: ${roomErr.message}`);
    if (!roomRows || roomRows.length === 0) return [];

    const snapshots: PersistedRoomSnapshot[] = [];

    for (const r of roomRows) {
      const [
        playersRes,
        dispRes,
        sessionRes,
        chatRes,
      ] = await Promise.all([
        this.client.from('room_players').select('*').eq('room_id', r.id).order('seat_index', { ascending: true }),
        this.client.from('room_display_tokens').select('token_hash').eq('room_id', r.id),
        this.client.from('game_sessions').select('*').eq('room_id', r.id).maybeSingle(),
        this.client.from('chat_messages').select('*').eq('room_id', r.id).order('created_at', { ascending: true }).limit(400),
      ]);

      if (playersRes.error) throw new Error(`Supabase recovery failed reading room_players for ${r.code}: ${playersRes.error.message}`);
      if (dispRes.error) throw new Error(`Supabase recovery failed reading room_display_tokens for ${r.code}: ${dispRes.error.message}`);
      if (sessionRes.error) throw new Error(`Supabase recovery failed reading game_sessions for ${r.code}: ${sessionRes.error.message}`);
      if (chatRes.error) throw new Error(`Supabase recovery failed reading chat_messages for ${r.code}: ${chatRes.error.message}`);

      const sess = sessionRes.data;
      if (!sess) continue;

      const [rolesRes, actionsRes, effectsRes, votesRes, eventsRes, privRes] = await Promise.all([
        this.client.from('player_roles').select('*').eq('session_id', sess.id),
        this.client.from('player_actions').select('*').eq('session_id', sess.id).eq('night_number', sess.day_number),
        this.client.from('player_effects').select('*').eq('session_id', sess.id).eq('night_number', sess.day_number).eq('effect_type', 'silenced'),
        this.client.from('votes').select('*').eq('session_id', sess.id).eq('day_number', sess.day_number),
        this.client.from('game_events').select('*').eq('session_id', sess.id).order('created_at', { ascending: true }).limit(40),
        this.client.from('private_events').select('*').eq('session_id', sess.id).order('created_at', { ascending: true }).limit(200),
      ]);

      if (rolesRes.error) throw new Error(`Supabase recovery failed reading player_roles for ${r.code}: ${rolesRes.error.message}`);
      if (actionsRes.error) throw new Error(`Supabase recovery failed reading player_actions for ${r.code}: ${actionsRes.error.message}`);
      if (effectsRes.error) throw new Error(`Supabase recovery failed reading player_effects for ${r.code}: ${effectsRes.error.message}`);
      if (votesRes.error) throw new Error(`Supabase recovery failed reading votes for ${r.code}: ${votesRes.error.message}`);
      if (eventsRes.error) throw new Error(`Supabase recovery failed reading game_events for ${r.code}: ${eventsRes.error.message}`);
      if (privRes.error) throw new Error(`Supabase recovery failed reading private_events for ${r.code}: ${privRes.error.message}`);

      const rawSettings = (r.settings && typeof r.settings === 'object'
        ? (r.settings as Record<string, unknown>)
        : {}) as Record<string, unknown>;
      const rawQaBots =
        rawSettings.qa_bots && typeof rawSettings.qa_bots === 'object'
          ? (rawSettings.qa_bots as Record<
              string,
              {
                profile?: BotProfile;
                difficulty?: BotDifficulty;
                personality?: BotPersonality;
                seed?: number;
                rngState?: number;
              }
            >)
          : {};
      const botLanguage: BotLanguage = normalizeBotLanguage(rawSettings.qa_bot_language);
      const isQaBotMatch = Boolean(rawSettings.qa_bot_match);
      const rawGhostState =
        rawSettings._ghost_realm_state && typeof rawSettings._ghost_realm_state === 'object'
          ? (rawSettings._ghost_realm_state as { matchId?: unknown; ghostPlayerIds?: unknown })
          : null;
      const ghostRealmState =
        rawGhostState &&
        typeof rawGhostState.matchId === 'string' &&
        Array.isArray(rawGhostState.ghostPlayerIds)
          ? {
              matchId: rawGhostState.matchId,
              ghostPlayerIds: rawGhostState.ghostPlayerIds
                .filter((id): id is string => typeof id === 'string' && id.trim().length > 0),
            }
          : undefined;
      const rawGhostEvidence =
        rawSettings._ghost_evidence_state && typeof rawSettings._ghost_evidence_state === 'object'
          ? (rawSettings._ghost_evidence_state as PersistedRoomSnapshot['ghostEvidenceState'])
          : undefined;
      const cleanSettings: Record<string, unknown> = { ...rawSettings };
      delete cleanSettings.qa_bots;
      delete cleanSettings.qa_bot_match;
      delete cleanSettings.qa_bot_language;
      delete cleanSettings._ghost_realm_state;
      delete cleanSettings._ghost_evidence_state;
      cleanSettings.gameMode = normalizeGameMode(rawSettings.gameMode);

      const seenPlayerIds = new Set<string>();
      const players: PersistedPlayer[] = [];
      for (const p of playersRes.data ?? []) {
        const pid = String(p.id);
        if (seenPlayerIds.has(pid)) continue;
        seenPlayerIds.add(pid);
        const botMeta = Object.prototype.hasOwnProperty.call(rawQaBots, pid) ? rawQaBots[pid] : undefined;
        const isBot = Boolean(botMeta);
        const botSeed = typeof botMeta?.seed === 'number' ? botMeta.seed : undefined;
        const botRngState = typeof botMeta?.rngState === 'number' ? botMeta.rngState : botSeed;
        const botProfile: BotProfile | undefined =
          botMeta?.profile === 'defensive' || botMeta?.profile === 'aggressive' || botMeta?.profile === 'random'
            ? botMeta.profile
            : isBot
              ? 'random'
              : undefined;
        const botDifficulty: BotDifficulty | undefined = isBot
          ? isValidBotDifficulty(botMeta?.difficulty)
            ? botMeta.difficulty
            : 'NORMAL'
          : undefined;
        const botPersonality: BotPersonality | undefined = isBot
          ? isValidBotPersonality(botMeta?.personality)
            ? botMeta.personality
            : defaultPersonalityForProfile(botProfile ?? 'random')
          : undefined;
        players.push({
          id: pid,
          name: String(p.display_name),
          avatar: String(p.avatar) as AvatarId,
          tokenHash: String(p.session_token_hash),
          isHost: isBot ? false : Boolean(p.is_host),
          isReady: isBot ? true : Boolean(p.is_ready),
          isAlive: Boolean(p.is_alive),
          isConnected: isBot, // Bots have no WebSocket; human players wait for WS re-attach
          seatIndex: Number(p.seat_index),
          joinedAt: toMs(p.joined_at) ?? Date.now(),
          lastSeenAt: toMs(p.last_seen_at) ?? Date.now(),
          revealedRole: p.revealed_role ? (String(p.revealed_role) as RoleId) : undefined,
          revealedFaction: p.revealed_faction ? (String(p.revealed_faction) as Faction) : undefined,
          eliminationReason: p.elimination_reason ?? undefined,
          eliminatedDay: typeof p.eliminated_day === 'number' ? p.eliminated_day : undefined,
          ...(isBot ? { isBot: true, botProfile, botDifficulty, botPersonality, botSeed, botRngState } : {}),
        });
      }

      const narratorHistory: PublicNarratorEvent[] = (eventsRes.data ?? []).map((ev) => ({
        id: String(ev.event_uid || ev.id),
        type: String(ev.event_type) as PublicNarratorEvent['type'],
        title: String(ev.title),
        lines: Array.isArray(ev.lines) ? ev.lines.map(String) : [],
        scene: String(ev.scene || 'manor_night') as PublicNarratorEvent['scene'],
        timestamp: toMs(ev.created_at) ?? Date.now(),
        dayNumber: Number(ev.day_number),
        phase: String(ev.phase) as GamePhase,
      }));

      const latestNarrator =
        narratorHistory[narratorHistory.length - 1] ?? {
          id: `recovered-${sess.id}`,
          type: 'system',
          title: 'After Hours',
          lines: ['The session has been restored.'],
          scene: 'manor_night',
          timestamp: Date.now(),
          dayNumber: Number(sess.day_number),
          phase: String(sess.phase) as GamePhase,
        };

      const chat: Record<ChatChannel, ChatMessageDTO[]> = {
        lobby: [],
        public: [],
        imposter: [],
        ghost: [],
      };
      for (const m of chatRes.data ?? []) {
        const ch = String(m.channel) as ChatChannel;
        if (!(ch in chat)) continue;
        chat[ch].push({
          id: String(m.message_uid || m.id),
          channel: ch,
          senderId: m.sender_id ? String(m.sender_id) : 'system',
          senderName: String(m.sender_name),
          senderAvatar: String(m.sender_avatar || 'seal') as AvatarId,
          body: String(m.body),
          timestamp: toMs(m.created_at) ?? Date.now(),
          isSystem: Boolean(m.is_system),
        });
      }

      const privateEvents: Array<{ playerId: string; event: PrivateEvent }> = (privRes.data ?? []).map((ev) => ({
        playerId: String(ev.recipient_player_id),
        event: {
          id: String(ev.event_uid || ev.id),
          type: String(ev.event_type) as PrivateEvent['type'],
          title: String(ev.title),
          message: String(ev.message),
          nightNumber: Number(ev.night_number),
          timestamp: toMs(ev.created_at) ?? Date.now(),
        },
      }));

      snapshots.push({
        id: String(r.id),
        sessionId: String(sess.id),
        code: String(r.code),
        createdAt: toMs(r.created_at) ?? Date.now(),
        phase: String(sess.phase) as GamePhase,
        dayNumber: Number(sess.day_number),
        revision: Number(sess.revision),
        recoveryLockVersion: Number(sess.recovery_lock_version ?? 0),
        phaseStartedAt: toMs(sess.phase_started_at) ?? Date.now(),
        phaseDeadlineAt: toMs(sess.phase_deadline_at),
        cameFromMorning: Boolean(sess.came_from_morning),
        settings: cleanSettings as unknown as RoomSettings,
        isQaBotMatch,
        botLanguage,
        players,
        displayTokenHashes: (dispRes.data ?? []).map((d) => String(d.token_hash)),
        roles: (rolesRes.data ?? []).map((role) => {
          const targetIds = Array.isArray(role.executioner_target_ids)
            ? role.executioner_target_ids.map(String)
            : role.executioner_target_id
            ? [String(role.executioner_target_id)]
            : undefined;
          const completedIds = Array.isArray(role.executioner_eliminated_target_ids)
            ? role.executioner_eliminated_target_ids.map(String)
            : undefined;
          return {
            playerId: String(role.player_id),
            roleId: String(role.role_id) as RoleId,
            instinctCardId: role.instinct_card_id ?? undefined,
            instinctCardUsed: Boolean(role.instinct_card_used),
            executionerTargetId: role.executioner_target_id
              ? String(role.executioner_target_id)
              : targetIds?.[0],
            executionerTargetIds: targetIds,
            executionerCompletedTargetIds: completedIds,
            executionerQuota:
              typeof role.executioner_quota === 'number' ? role.executioner_quota : undefined,
            usesRemaining: typeof role.uses_remaining === 'number' ? role.uses_remaining : undefined,
            lastProtectedTargetId: role.last_protected_target_id
              ? String(role.last_protected_target_id)
              : undefined,
            lastUsedNight:
              typeof role.last_used_night === 'number' ? role.last_used_night : undefined,
            promotedToAssassin: Boolean(role.promoted_to_assassin),
          };
        }),
        pause: {
          isPaused: Boolean(sess.is_paused),
          pausedByPlayerId: sess.paused_by_player_id ? String(sess.paused_by_player_id) : null,
          pausedByName: sess.paused_by_player_id
            ? players.find((p) => p.id === String(sess.paused_by_player_id))?.name ?? 'Guest'
            : null,
          pausedAt: toMs(sess.paused_at),
          pausedFromPhase: sess.paused_from_phase ? (String(sess.paused_from_phase) as GamePhase) : null,
          pausedRemainingMs:
            typeof sess.paused_remaining_ms === 'number' ? sess.paused_remaining_ms : null,
          pausedNightRemainingMs:
            typeof sess.paused_night_remaining_ms === 'number'
              ? sess.paused_night_remaining_ms
              : null,
          pauseVersion: Number(sess.pause_version ?? 0),
        },
        narrator: latestNarrator,
        narratorHistory,
        privateEvents,
        nightQueue: Array.isArray(sess.night_queue)
          ? (sess.night_queue as PersistedNightQueueItem[])
          : [],
        nightQueueIndex: Number(sess.current_night_action_index ?? 0),
        nightStepDeadlineAt: toMs(sess.night_step_deadline_at),
        nightActions: (actionsRes.data ?? []).map((a) => ({
          id: String(a.id),
          nightNumber: Number(a.night_number),
          actorId: String(a.actor_id),
          actionType: String(a.action_type) as 'role_ability' | 'instinct_card',
          roleId: a.role_id ? (String(a.role_id) as RoleId) : undefined,
          instinctCardId: a.instinct_card_id ? (String(a.instinct_card_id) as InstinctCardId) : undefined,
          targetId: a.target_id ? String(a.target_id) : null,
          message: a.message ? String(a.message) : undefined,
          submittedAt: toMs(a.submitted_at) ?? Date.now(),
        })),
        nightPulseCounter: Number(sess.night_pulse_counter ?? 0),
        nightSilenceIds: (effectsRes.data ?? []).map((e) => String(e.player_id)),
        lastNightSummaryClue: String(sess.last_night_summary_clue || 'The gathering has only just begun.'),
        votes: (votesRes.data ?? []).map((v) => ({
          voterId: String(v.voter_id),
          targetId: v.target_id ? String(v.target_id) : null,
          weight: Number(v.weight ?? 1),
        })),
        lastVoteSummary: (sess.last_vote_summary as VoteStatusDTO['tallySummary']) ?? undefined,
        independentWinners: Array.isArray(sess.independent_winners)
          ? (sess.independent_winners as VictorySummaryDTO['independentWinners'])
          : [],
        victory: (sess.victory_summary as VictorySummaryDTO) ?? null,
        chat,
        idempotencyKeys: Array.isArray(sess.idempotency_keys)
          ? sess.idempotency_keys.map(String)
          : [],
        hostDisconnectedAt: toMs(sess.host_disconnected_at),
        pendingAdvanceAfterSubmitTimer: toMs(sess.pending_advance_after_submit_at),
        ...(ghostRealmState ? { ghostRealmState } : {}),
        ...(rawGhostEvidence ? { ghostEvidenceState: rawGhostEvidence } : {}),
      });
    }

    return snapshots;
  }

  public async deleteRoom(roomId: string): Promise<void> {
    const { error } = await this.client.from('rooms').delete().eq('id', roomId);
    if (error) throw new Error(`Supabase delete room failed: ${error.message}`);
  }

  public async verifyAuthToken(accessToken: string): Promise<VerifiedAuthUser | null> {
    if (!accessToken || accessToken.length < 20) return null;
    const { data, error } = await this.client.auth.getUser(accessToken);
    if (error || !data?.user) return null;
    return { id: data.user.id, email: data.user.email };
  }

  public async deleteLobbyPlayer(roomId: string, playerId: string): Promise<void> {
    const { error } = await this.client
      .from('room_players')
      .delete()
      .eq('room_id', roomId)
      .eq('id', playerId);
    if (error) throw new Error(`Supabase lobby player delete failed: ${error.message}`);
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
    const { data: roomRow, error: roomErr } = await this.client
      .from('rooms')
      .select('id, code, status, settings')
      .eq('code', normalized)
      .maybeSingle();
    if (roomErr) throw new Error(`Supabase rooms lookup failed: ${roomErr.message}`);
    if (!roomRow) return { status: 'not_found' };

    const rawSettings =
      roomRow.settings && typeof roomRow.settings === 'object'
        ? (roomRow.settings as Record<string, unknown>)
        : {};
    if (rawSettings.qa_bot_match === true) {
      return { status: 'qa_bot_forbidden' };
    }

    const { data: playerRow, error: playerErr } = await this.client
      .from('room_players')
      .select('id')
      .eq('room_id', roomRow.id)
      .eq('session_token_hash', tokenHash)
      .maybeSingle();
    if (playerErr) throw new Error(`Supabase room_players lookup failed: ${playerErr.message}`);
    if (!playerRow) return { status: 'not_found' };
    const qaBots =
      rawSettings.qa_bots && typeof rawSettings.qa_bots === 'object'
        ? (rawSettings.qa_bots as Record<string, unknown>)
        : {};
    if (Object.prototype.hasOwnProperty.call(qaBots, String(playerRow.id))) {
      return { status: 'not_found' };
    }

    const { data: sessionRow, error: sessErr } = await this.client
      .from('game_sessions')
      .select('id, phase')
      .eq('room_id', roomRow.id)
      .maybeSingle();
    if (sessErr) throw new Error(`Supabase game_sessions lookup failed: ${sessErr.message}`);
    if (!sessionRow) return { status: 'not_found' };

    if (String(sessionRow.phase) !== 'GAME_OVER') {
      return { status: 'in_progress' };
    }

    const { data: matchRow, error: mhErr } = await this.client
      .from('match_history')
      .select('room_code, player_count, total_days, winning_faction, reason, victory_summary')
      .eq('session_id', sessionRow.id)
      .maybeSingle();
    if (mhErr) throw new Error(`Supabase match_history lookup failed: ${mhErr.message}`);
    if (!matchRow || !matchRow.victory_summary) return { status: 'not_found' };

    const victory = matchRow.victory_summary as VictorySummaryDTO;
    const entry = Array.isArray(victory.fullRoster)
      ? victory.fullRoster.find((r) => r.playerId === String(playerRow.id))
      : undefined;
    if (!entry) return { status: 'not_found' };

    return {
      status: 'completed',
      match: {
        sessionId: String(sessionRow.id),
        roomCode: String(matchRow.room_code),
        playerId: String(playerRow.id),
        playerCount: Number(matchRow.player_count),
        totalDays: Number(matchRow.total_days),
        winningFaction: String(matchRow.winning_faction) as Faction | 'none',
        myRoleId: entry.roleId,
        myRoleName: entry.roleName,
        myFaction: entry.faction,
        didWin: Boolean(entry.won),
        reason: String(matchRow.reason),
      },
    };
  }

  public async saveMatchArchiveAndStats(
    userId: string,
    input: ArchiveSaveInput
  ): Promise<ArchiveSaveResult> {
    if (!input.sessionId || !input.playerId) {
      throw new Error('Verified sessionId and playerId are required to archive a match.');
    }
    const { data, error } = await this.client.rpc('archive_verified_match_and_update_stats', {
      p_owner_id: userId,
      p_session_id: input.sessionId,
      p_player_id: input.playerId,
      p_display_name: input.displayName,
      p_preferred_avatar: input.preferredAvatar,
    });
    if (error) throw new Error(`Supabase archive RPC failed: ${error.message}`);
    const payload = (data ?? {}) as { archived?: boolean; id?: string; conflict?: string | null };
    return {
      archived: Boolean(payload.archived),
      id: payload.id,
      conflict: payload.conflict === 'seat_already_archived' ? 'seat_already_archived' : undefined,
    };
  }

  public async loadUserArchive(userId: string): Promise<UserArchivePayload> {
    const [profileRes, statsRes, matchesRes] = await Promise.all([
      this.client.from('profiles').select('display_name, preferred_avatar').eq('id', userId).maybeSingle(),
      this.client.from('player_stats').select('*').eq('user_id', userId).maybeSingle(),
      this.client
        .from('match_archives')
        .select('*')
        .eq('owner_id', userId)
        .order('played_at', { ascending: false })
        .limit(30),
    ]);

    if (profileRes.error) throw new Error(`Supabase profiles read failed: ${profileRes.error.message}`);
    if (statsRes.error) throw new Error(`Supabase player_stats read failed: ${statsRes.error.message}`);
    if (matchesRes.error) throw new Error(`Supabase match_archives read failed: ${matchesRes.error.message}`);

    const rawCounts = (statsRes.data?.role_counts ?? {}) as Record<string, number>;
    const stats = statsRes.data
      ? {
          matchesPlayed: Number(statsRes.data.matches_played ?? 0),
          wins: Number(statsRes.data.wins ?? 0),
          crewWins: Number(statsRes.data.crew_wins ?? 0),
          imposterWins: Number(statsRes.data.imposter_wins ?? 0),
          independentWins: Number(statsRes.data.independent_wins ?? 0),
          totalDaysSurvived: Number(statsRes.data.total_days_survived ?? 0),
          roleCounts: rawCounts,
          favoriteRole: computeFavoriteRole(rawCounts),
        }
      : emptyStats();

    return {
      profile: profileRes.data
        ? {
            displayName: String(profileRes.data.display_name),
            preferredAvatar: String(profileRes.data.preferred_avatar) as AvatarId,
          }
        : null,
      stats,
      matches: (matchesRes.data ?? []).map((m) => ({
        id: String(m.id),
        roomCode: String(m.room_code),
        playedAt: toMs(m.played_at) ?? Date.now(),
        playerCount: Number(m.player_count),
        totalDays: Number(m.total_days),
        winningFaction: String(m.winning_faction) as Faction | 'none',
        myRoleId: m.my_role_id ? (String(m.my_role_id) as RoleId) : undefined,
        myRoleName: String(m.my_role_name),
        myFaction: String(m.my_faction) as Faction,
        didWin: Boolean(m.did_win),
        reason: String(m.reason),
      })),
    };
  }

  public async deleteArchivedMatch(userId: string, matchId: string): Promise<DeleteArchiveResult> {
    if (!isUuid(matchId)) return { deleted: false, reason: 'not_found' };
    const { data, error } = await this.client.rpc('delete_archived_match_and_update_stats', {
      p_owner_id: userId,
      p_match_id: matchId,
    });
    if (error) throw new Error(`Supabase archive delete RPC failed: ${error.message}`);
    const payload = (data ?? {}) as { deleted?: boolean; reason?: string | null };
    if (payload.deleted) {
      return { deleted: true };
    }
    return {
      deleted: false,
      reason: payload.reason === 'forbidden' ? 'forbidden' : 'not_found',
    };
  }
}
