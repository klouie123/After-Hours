-- AFTER HOURS — Migration 003: Security Hardening & Server-Authoritative Match Archives
-- Additive, idempotent, backward-compatible migration building on 001 & 002.
-- Preserves all existing match_archives, player_stats, profiles, and active game data.

-- ============================================================================
-- 1. Harden trigger function search_path
-- ============================================================================

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ============================================================================
-- 2. Bind newly archived matches to authoritative game_sessions & player seat
--    (Nullable columns keep all legacy archive rows intact and readable.)
-- ============================================================================

alter table public.match_archives
  add column if not exists session_id uuid references public.game_sessions(id) on delete set null,
  add column if not exists player_id uuid;

-- Prevent the same user from archiving the same completed match session twice
create unique index if not exists idx_match_archives_owner_session
  on public.match_archives(owner_id, session_id)
  where session_id is not null;

-- Prevent two different accounts from claiming the same player seat from one match
create unique index if not exists idx_match_archives_session_player
  on public.match_archives(session_id, player_id)
  where session_id is not null and player_id is not null;

-- ============================================================================
-- 3. Defense-in-depth RLS policies & explicit privilege revocations
--    Clients may read only their own match_archives and player_stats.
--    All writes and deletes go strictly through authenticated backend routes
--    running with service_role privileges.
-- ============================================================================

drop policy if exists "match_archives_delete_own" on public.match_archives;
drop policy if exists "match_archives_deny_client_delete" on public.match_archives;
create policy "match_archives_deny_client_delete" on public.match_archives
  for delete using (false);

drop policy if exists "player_stats_deny_client_delete" on public.player_stats;
create policy "player_stats_deny_client_delete" on public.player_stats
  for delete using (false);

revoke insert, update, delete on table public.player_stats from anon, authenticated;
revoke insert, update, delete on table public.match_archives from anon, authenticated;
revoke create on schema public from public, anon, authenticated;

-- Ensure legacy RPC remains strictly backend-only
revoke all on function public.archive_match_and_update_stats(
  uuid, text, text, text, integer, integer, text, text, text, text, boolean, text
) from public, anon, authenticated;

-- ============================================================================
-- 4. Server-authoritative archive + stats RPC (single PostgreSQL transaction)
--    - Serializes concurrent requests with transaction-scoped advisory locks
--    - Verifies session exists in public.game_sessions
--    - Verifies player seat belongs to that session's room in public.room_players
--    - Validates public.match_history.victory_summary.fullRoster is a JSON array
--    - Safely handles missing/invalid 'won' values and NULL/non-object role_counts
--    - Derives all outcome/role/faction columns directly from server records
--    - Executable strictly by service_role
-- ============================================================================

create or replace function public.archive_verified_match_and_update_stats(
  p_owner_id uuid,
  p_session_id uuid,
  p_player_id uuid,
  p_display_name text,
  p_preferred_avatar text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_room_id uuid;
  v_match record;
  v_roster_entry jsonb;
  v_inserted_id uuid;
  v_existing_owner uuid;
  v_room_code text;
  v_player_count integer;
  v_total_days integer;
  v_winning_faction text;
  v_reason text;
  v_role_id text;
  v_role_name text;
  v_faction text;
  v_did_win boolean;
  v_clean_role text;
begin
  if p_owner_id is null or p_session_id is null or p_player_id is null then
    raise exception 'Missing required verified match identifiers.';
  end if;

  -- Serialize concurrent archive attempts for the same seat and for the same account+session
  -- within this transaction so duplicates can never race or double-increment player_stats.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_session_id::text || ':' || p_player_id::text, 0)
  );
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_owner_id::text || ':' || p_session_id::text, 1)
  );

  -- Verify p_session_id exists and resolve its authoritative room_id
  select room_id into v_room_id
    from public.game_sessions
   where id = p_session_id
   limit 1;

  if not found or v_room_id is null then
    raise exception 'Authoritative game session not found.';
  end if;

  -- Verify p_player_id genuinely belongs to that session's room
  if not exists (
    select 1
      from public.room_players
     where id = p_player_id
       and room_id = v_room_id
  ) then
    raise exception 'Player seat does not belong to the specified game session.';
  end if;

  -- Prevent another account from claiming the same seat in this match
  select owner_id into v_existing_owner
    from public.match_archives
   where session_id = p_session_id
     and player_id = p_player_id
   limit 1;

  if v_existing_owner is not null then
    if v_existing_owner = p_owner_id then
      return jsonb_build_object('archived', false, 'conflict', null);
    else
      return jsonb_build_object('archived', false, 'conflict', 'seat_already_archived');
    end if;
  end if;

  -- Prevent duplicate archival of the same match session by the same account
  if exists (
    select 1
      from public.match_archives
     where owner_id = p_owner_id
       and session_id = p_session_id
  ) then
    return jsonb_build_object('archived', false, 'conflict', null);
  end if;

  -- Load authoritative completed match record written by the server at GAME_OVER
  select room_code, player_count, total_days, winning_faction, reason, victory_summary
    into v_match
    from public.match_history
   where session_id = p_session_id
   limit 1;

  if not found then
    raise exception 'Completed authoritative match record not found.';
  end if;

  -- Strictly validate victory_summary is a JSON object and fullRoster is a JSON array
  if v_match.victory_summary is null
     or jsonb_typeof(v_match.victory_summary) <> 'object'
     or jsonb_typeof(v_match.victory_summary -> 'fullRoster') <> 'array' then
    raise exception 'Completed match victory summary roster is missing or invalid.';
  end if;

  -- Locate the authenticated player's exact roster entry in the server victory summary
  select elem into v_roster_entry
    from jsonb_array_elements(v_match.victory_summary -> 'fullRoster') as elem
   where jsonb_typeof(elem) = 'object'
     and elem ->> 'playerId' = p_player_id::text
   limit 1;

  if v_roster_entry is null then
    raise exception 'Player seat not found in completed match roster.';
  end if;

  v_room_code := upper(left(trim(coalesce(v_match.room_code, '')), 8));
  if v_room_code !~ '^[A-Z0-9]{4,8}$' then
    raise exception 'Authoritative match room code is invalid.';
  end if;

  v_player_count := greatest(1, least(20, coalesce(v_match.player_count, 1)));
  v_total_days := greatest(0, least(100, coalesce(v_match.total_days, 0)));
  v_winning_faction := coalesce(v_match.winning_faction, 'none');
  if v_winning_faction not in ('crew', 'imposter', 'independent', 'none') then
    v_winning_faction := 'none';
  end if;

  v_reason := left(coalesce(nullif(trim(v_match.reason), ''), 'Match ended.'), 240);
  v_role_id := nullif(trim(coalesce(v_roster_entry ->> 'roleId', '')), '');
  v_role_name := left(coalesce(nullif(trim(v_roster_entry ->> 'roleName'), ''), 'Unknown Role'), 64);
  v_faction := coalesce(v_roster_entry ->> 'faction', '');

  if v_faction not in ('crew', 'imposter', 'independent') then
    raise exception 'Invalid authoritative player faction.';
  end if;

  -- Safely parse boolean 'won' without raising cast errors on missing/invalid JSON values
  v_did_win := case
    when jsonb_typeof(v_roster_entry -> 'won') = 'boolean'
      then (v_roster_entry ->> 'won')::boolean
    else false
  end;

  v_clean_role := coalesce(
    v_role_id,
    nullif(trim(both '_' from lower(regexp_replace(v_role_name, '[^a-zA-Z0-9]+', '_', 'g'))), ''),
    'unknown_role'
  );

  -- Insert archive row first; only update profile & stats if this transaction actually inserted it
  insert into public.match_archives (
    owner_id, session_id, player_id, room_code, player_count, total_days,
    winning_faction, my_role_id, my_role_name, my_faction, did_win, reason
  )
  values (
    p_owner_id, p_session_id, p_player_id, v_room_code, v_player_count, v_total_days,
    v_winning_faction, v_clean_role, v_role_name, v_faction, v_did_win, v_reason
  )
  on conflict do nothing
  returning id into v_inserted_id;

  if v_inserted_id is not null then
    insert into public.profiles (id, display_name, preferred_avatar)
    values (
      p_owner_id,
      left(coalesce(nullif(trim(p_display_name), ''), 'Guest'), 24),
      left(coalesce(nullif(trim(p_preferred_avatar), ''), 'lantern'), 24)
    )
    on conflict (id) do update
      set display_name = excluded.display_name,
          preferred_avatar = excluded.preferred_avatar,
          updated_at = now();

    insert into public.player_stats (
      user_id, matches_played, wins, crew_wins, imposter_wins,
      independent_wins, total_days_survived, role_counts
    )
    values (
      p_owner_id,
      1,
      case when v_did_win then 1 else 0 end,
      case when v_did_win and v_faction = 'crew' then 1 else 0 end,
      case when v_did_win and v_faction = 'imposter' then 1 else 0 end,
      case when v_did_win and v_faction = 'independent' then 1 else 0 end,
      v_total_days,
      jsonb_build_object(v_clean_role, 1)
    )
    on conflict (user_id) do update
      set matches_played = public.player_stats.matches_played + 1,
          wins = public.player_stats.wins + case when v_did_win then 1 else 0 end,
          crew_wins = public.player_stats.crew_wins + case when v_did_win and v_faction = 'crew' then 1 else 0 end,
          imposter_wins = public.player_stats.imposter_wins + case when v_did_win and v_faction = 'imposter' then 1 else 0 end,
          independent_wins = public.player_stats.independent_wins + case when v_did_win and v_faction = 'independent' then 1 else 0 end,
          total_days_survived = public.player_stats.total_days_survived + v_total_days,
          role_counts = jsonb_set(
            case
              when jsonb_typeof(public.player_stats.role_counts) = 'object'
                then public.player_stats.role_counts
              else '{}'::jsonb
            end,
            array[v_clean_role],
            to_jsonb(
              case
                when jsonb_typeof(public.player_stats.role_counts) = 'object'
                     and jsonb_typeof(public.player_stats.role_counts -> v_clean_role) = 'number'
                     and (public.player_stats.role_counts ->> v_clean_role) ~ '^[0-9]+$'
                  then (public.player_stats.role_counts ->> v_clean_role)::integer + 1
                else 1
              end
            ),
            true
          ),
          updated_at = now();

    return jsonb_build_object('archived', true, 'id', v_inserted_id, 'conflict', null);
  end if;

  -- Check if conflict was caused by another account owning this seat
  select owner_id into v_existing_owner
    from public.match_archives
   where session_id = p_session_id
     and player_id = p_player_id
   limit 1;

  if v_existing_owner is not null and v_existing_owner <> p_owner_id then
    return jsonb_build_object('archived', false, 'conflict', 'seat_already_archived');
  end if;

  return jsonb_build_object('archived', false, 'conflict', null);
end;
$$;

revoke all on function public.archive_verified_match_and_update_stats(
  uuid, uuid, uuid, text, text
) from public, anon, authenticated;
grant execute on function public.archive_verified_match_and_update_stats(
  uuid, uuid, uuid, text, text
) to service_role;

-- ============================================================================
-- 5. Atomic server-authoritative archive deletion + stats decrement RPC
--    - Runs entirely in one PostgreSQL transaction
--    - Uses the exact same advisory lock strategy as archive creation
--      (session_id + player_id lock seed 0, owner_id + session_id lock seed 1,
--       or archive id lock seed 2 for legacy archives without session/player)
--    - Locks player_stats FOR UPDATE; raises exception if statistics row is missing
--      to ensure atomic transaction rollback (including archive deletion)
--    - Safely decrements matches_played, wins, faction wins, total_days_survived,
--      and role_counts without allowing negative counters or NULL values
--    - Removes role_counts key when count reaches zero
--    - Executable strictly by service_role
-- ============================================================================

create or replace function public.delete_archived_match_and_update_stats(
  p_owner_id uuid,
  p_match_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_archived_row record;
  v_clean_role text;
  v_days integer;
  v_did_win boolean;
  v_faction text;
  v_current_stats jsonb;
  v_current_role_count integer;
  v_next_role_counts jsonb;
begin
  if p_owner_id is null or p_match_id is null then
    return jsonb_build_object('deleted', false, 'reason', 'not_found');
  end if;

  -- 1. Retrieve ownership and matching session/player identifiers before locking
  select owner_id, session_id, player_id, my_role_id, my_role_name, my_faction, did_win, total_days
    into v_archived_row
    from public.match_archives
   where id = p_match_id
   limit 1;

  if not found then
    return jsonb_build_object('deleted', false, 'reason', 'not_found');
  end if;

  if v_archived_row.owner_id <> p_owner_id then
    return jsonb_build_object('deleted', false, 'reason', 'forbidden');
  end if;

  -- 2. Acquire exact transaction-scoped advisory locks matching archive creation
  if v_archived_row.session_id is not null and v_archived_row.player_id is not null then
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended(v_archived_row.session_id::text || ':' || v_archived_row.player_id::text, 0)
    );
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended(v_archived_row.owner_id::text || ':' || v_archived_row.session_id::text, 1)
    );
  else
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended(p_match_id::text, 2)
    );
  end if;

  -- 3. Atomically delete the archive strictly scoped to verified owner
  delete from public.match_archives
   where id = p_match_id
     and owner_id = p_owner_id;

  if not found then
    return jsonb_build_object('deleted', false, 'reason', 'not_found');
  end if;

  v_days := greatest(0, coalesce(v_archived_row.total_days, 0));
  v_did_win := coalesce(v_archived_row.did_win, false);
  v_faction := coalesce(v_archived_row.my_faction, '');
  v_clean_role := coalesce(
    nullif(pg_catalog.btrim(coalesce(v_archived_row.my_role_id, '')), ''),
    nullif(
      pg_catalog.btrim(
        pg_catalog.lower(
          pg_catalog.regexp_replace(coalesce(v_archived_row.my_role_name, ''), '[^a-zA-Z0-9]+', '_', 'g')
        ),
        '_'
      ),
      ''
    ),
    'unknown_role'
  );

  -- 4. Lock player_stats row FOR UPDATE. If missing, raise exception to trigger transaction rollback.
  select role_counts into v_current_stats
    from public.player_stats
   where user_id = p_owner_id
   for update;

  if not found then
    raise exception 'Player statistics record not found for archive owner.';
  end if;

  if pg_catalog.jsonb_typeof(v_current_stats) = 'object' then
    v_next_role_counts := v_current_stats;
  else
    v_next_role_counts := '{}'::jsonb;
  end if;

  if pg_catalog.jsonb_typeof(v_next_role_counts -> v_clean_role) = 'number'
     and (v_next_role_counts ->> v_clean_role) ~ '^[0-9]+$' then
    v_current_role_count := (v_next_role_counts ->> v_clean_role)::integer;
  else
    v_current_role_count := 0;
  end if;

  if v_current_role_count <= 1 then
    v_next_role_counts := v_next_role_counts - v_clean_role;
  else
    v_next_role_counts := pg_catalog.jsonb_set(
      v_next_role_counts,
      array[v_clean_role],
      pg_catalog.to_jsonb(v_current_role_count - 1),
      true
    );
  end if;

  update public.player_stats
     set matches_played = greatest(0, matches_played - 1),
         wins = case
           when v_did_win then greatest(0, wins - 1)
           else greatest(0, wins)
         end,
         crew_wins = case
           when v_did_win and v_faction = 'crew' then greatest(0, crew_wins - 1)
           else greatest(0, crew_wins)
         end,
         imposter_wins = case
           when v_did_win and v_faction = 'imposter' then greatest(0, imposter_wins - 1)
           else greatest(0, imposter_wins)
         end,
         independent_wins = case
           when v_did_win and v_faction = 'independent' then greatest(0, independent_wins - 1)
           else greatest(0, independent_wins)
         end,
         total_days_survived = greatest(0, total_days_survived - v_days),
         role_counts = v_next_role_counts,
         updated_at = pg_catalog.now()
   where user_id = p_owner_id;

  return jsonb_build_object('deleted', true, 'reason', null);
end;
$$;

revoke all on function public.delete_archived_match_and_update_stats(
  uuid, uuid
) from public, anon, authenticated;
grant execute on function public.delete_archived_match_and_update_stats(
  uuid, uuid
) to service_role;
