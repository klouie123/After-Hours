-- AFTER HOURS — Migration 002: Active Game Recovery, Profiles, Match Archives, Player Stats & Hardened RLS
-- Builds idempotently on 001_after_hours_schema.sql.

-- ============================================================================
-- 1. Extend existing game tables for complete server restart recovery
-- ============================================================================

alter table public.room_players
  add column if not exists last_seen_at timestamptz not null default now(),
  add column if not exists revealed_role text,
  add column if not exists revealed_faction text,
  add column if not exists elimination_reason text check (elimination_reason in ('night_attack', 'day_vote', 'bodyguard_sacrifice')),
  add column if not exists eliminated_day integer;

create table if not exists public.room_display_tokens (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  token_hash text not null,
  created_at timestamptz not null default now(),
  unique (room_id, token_hash)
);

alter table public.game_sessions
  add column if not exists came_from_morning boolean not null default false,
  add column if not exists night_queue jsonb not null default '[]'::jsonb,
  add column if not exists night_step_deadline_at timestamptz,
  add column if not exists paused_night_remaining_ms integer,
  add column if not exists night_pulse_counter integer not null default 0,
  add column if not exists last_night_summary_clue text not null default 'The gathering has only just begun.',
  add column if not exists last_vote_summary jsonb,
  add column if not exists independent_winners jsonb not null default '[]'::jsonb,
  add column if not exists victory_summary jsonb,
  add column if not exists host_disconnected_at timestamptz,
  add column if not exists pending_advance_after_submit_at timestamptz,
  add column if not exists idempotency_keys jsonb not null default '[]'::jsonb,
  add column if not exists recovery_lock_version integer not null default 0,
  add column if not exists updated_at timestamptz not null default now();

alter table public.player_roles
  add column if not exists last_used_night integer,
  add column if not exists promoted_to_assassin boolean not null default false;

alter table public.player_actions
  add column if not exists role_id text,
  add column if not exists instinct_card_id text;

alter table public.player_effects
  add column if not exists metadata jsonb not null default '{}'::jsonb;

alter table public.game_events
  add column if not exists event_uid text,
  add column if not exists scene text not null default 'manor_night';

drop index if exists public.idx_game_events_session_uid;
create unique index if not exists idx_game_events_session_uid
  on public.game_events(session_id, event_uid);

alter table public.private_events
  add column if not exists event_uid text;

drop index if exists public.idx_private_events_session_uid;
create unique index if not exists idx_private_events_session_uid
  on public.private_events(session_id, event_uid);

alter table public.chat_messages
  add column if not exists message_uid text,
  add column if not exists sender_avatar text not null default 'seal',
  add column if not exists is_system boolean not null default false;

drop index if exists public.idx_chat_messages_room_uid;
create unique index if not exists idx_chat_messages_room_uid
  on public.chat_messages(room_id, message_uid);

alter table public.match_history
  add column if not exists session_id uuid references public.game_sessions(id) on delete set null,
  add column if not exists victory_summary jsonb;

create unique index if not exists idx_match_history_session_id
  on public.match_history(session_id);

-- ============================================================================
-- 2. Persistent player records, match archives & player statistics
--    (Replaces Firebase Firestore /users/{uid} and /users/{uid}/match_history)
-- ============================================================================

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name varchar(24) not null check (char_length(display_name) between 1 and 24),
  preferred_avatar varchar(24) not null default 'lantern' check (char_length(preferred_avatar) between 1 and 24),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.match_archives (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  room_code varchar(8) not null check (room_code ~ '^[A-Z0-9]{4,8}$'),
  player_count integer not null check (player_count between 1 and 20),
  total_days integer not null check (total_days between 0 and 100),
  winning_faction text not null check (winning_faction in ('crew', 'imposter', 'independent', 'none')),
  my_role_id text,
  my_role_name varchar(64) not null check (char_length(my_role_name) between 1 and 64),
  my_faction text not null check (my_faction in ('crew', 'imposter', 'independent')),
  did_win boolean not null,
  reason varchar(240) not null,
  played_at timestamptz not null default now(),
  -- Prevent duplicate archival of the exact same room match by the same player
  unique (owner_id, room_code, total_days, winning_faction)
);

create table if not exists public.player_stats (
  user_id uuid primary key references auth.users(id) on delete cascade,
  matches_played integer not null default 0 check (matches_played >= 0),
  wins integer not null default 0 check (wins >= 0),
  crew_wins integer not null default 0 check (crew_wins >= 0),
  imposter_wins integer not null default 0 check (imposter_wins >= 0),
  independent_wins integer not null default 0 check (independent_wins >= 0),
  total_days_survived integer not null default 0 check (total_days_survived >= 0),
  role_counts jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- ============================================================================
-- 3. Performance indexes for active game startup recovery & lookups
-- ============================================================================

create index if not exists idx_rooms_active on public.rooms(status) where status <> 'GAME_OVER';
create index if not exists idx_game_sessions_active on public.game_sessions(phase) where phase <> 'GAME_OVER';
create index if not exists idx_room_display_tokens_room on public.room_display_tokens(room_id);
create index if not exists idx_match_archives_owner_played on public.match_archives(owner_id, played_at desc);

-- ============================================================================
-- 4. Atomic timestamps & player stats RPC
-- ============================================================================

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_rooms_updated_at on public.rooms;
create trigger trg_rooms_updated_at
  before update on public.rooms
  for each row execute function public.set_updated_at();

drop trigger if exists trg_game_sessions_updated_at on public.game_sessions;
create trigger trg_game_sessions_updated_at
  before update on public.game_sessions
  for each row execute function public.set_updated_at();

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

drop trigger if exists trg_player_stats_updated_at on public.player_stats;
create trigger trg_player_stats_updated_at
  before update on public.player_stats
  for each row execute function public.set_updated_at();

-- Atomic archive + stats increment RPC (callable strictly via service_role on backend)
create or replace function public.archive_match_and_update_stats(
  p_owner_id uuid,
  p_display_name text,
  p_preferred_avatar text,
  p_room_code text,
  p_player_count integer,
  p_total_days integer,
  p_winning_faction text,
  p_my_role_id text,
  p_my_role_name text,
  p_my_faction text,
  p_did_win boolean,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inserted_id uuid;
  v_clean_role text := coalesce(nullif(trim(p_my_role_id), ''), lower(regexp_replace(p_my_role_name, '[^a-zA-Z0-9]+', '_', 'g')));
begin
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

  insert into public.match_archives (
    owner_id, room_code, player_count, total_days, winning_faction,
    my_role_id, my_role_name, my_faction, did_win, reason
  )
  values (
    p_owner_id, upper(left(p_room_code, 8)), greatest(1, least(20, p_player_count)),
    greatest(0, least(100, p_total_days)), p_winning_faction,
    v_clean_role, left(p_my_role_name, 64), p_my_faction, p_did_win, left(p_reason, 240)
  )
  on conflict (owner_id, room_code, total_days, winning_faction) do nothing
  returning id into v_inserted_id;

  if v_inserted_id is not null then
    insert into public.player_stats (
      user_id, matches_played, wins, crew_wins, imposter_wins,
      independent_wins, total_days_survived, role_counts
    )
    values (
      p_owner_id,
      1,
      case when p_did_win then 1 else 0 end,
      case when p_did_win and p_my_faction = 'crew' then 1 else 0 end,
      case when p_did_win and p_my_faction = 'imposter' then 1 else 0 end,
      case when p_did_win and p_my_faction = 'independent' then 1 else 0 end,
      greatest(0, p_total_days),
      jsonb_build_object(v_clean_role, 1)
    )
    on conflict (user_id) do update
      set matches_played = public.player_stats.matches_played + 1,
          wins = public.player_stats.wins + case when p_did_win then 1 else 0 end,
          crew_wins = public.player_stats.crew_wins + case when p_did_win and p_my_faction = 'crew' then 1 else 0 end,
          imposter_wins = public.player_stats.imposter_wins + case when p_did_win and p_my_faction = 'imposter' then 1 else 0 end,
          independent_wins = public.player_stats.independent_wins + case when p_did_win and p_my_faction = 'independent' then 1 else 0 end,
          total_days_survived = public.player_stats.total_days_survived + greatest(0, p_total_days),
          role_counts = jsonb_set(
            public.player_stats.role_counts,
            array[v_clean_role],
            to_jsonb(coalesce((public.player_stats.role_counts ->> v_clean_role)::integer, 0) + 1),
            true
          ),
          updated_at = now();
  end if;

  return jsonb_build_object('archived', v_inserted_id is not null, 'id', v_inserted_id);
end;
$$;

revoke all on function public.archive_match_and_update_stats(
  uuid, text, text, text, integer, integer, text, text, text, text, boolean, text
) from public, anon, authenticated;
grant execute on function public.archive_match_and_update_stats(
  uuid, text, text, text, integer, integer, text, text, text, text, boolean, text
) to service_role;

-- ============================================================================
-- 5. Hardened Row Level Security (Default-Deny on ALL Authoritative Game Tables)
-- ============================================================================

alter table public.room_display_tokens enable row level security;
alter table public.profiles enable row level security;
alter table public.match_archives enable row level security;
alter table public.player_stats enable row level security;

-- Lock down authoritative game tables completely from anon/authenticated clients.
-- Only the trusted Node.js server (using service_role) may read/write them.
drop policy if exists "deny_public_rooms" on public.rooms;
create policy "deny_public_rooms" on public.rooms for all using (false) with check (false);

drop policy if exists "deny_public_room_players" on public.room_players;
create policy "deny_public_room_players" on public.room_players for all using (false) with check (false);

drop policy if exists "deny_public_room_display_tokens" on public.room_display_tokens;
create policy "deny_public_room_display_tokens" on public.room_display_tokens for all using (false) with check (false);

drop policy if exists "deny_public_game_sessions_all" on public.game_sessions;
drop policy if exists "deny_public_game_sessions_writes" on public.game_sessions;
drop policy if exists "deny_public_game_sessions_updates" on public.game_sessions;
create policy "deny_public_game_sessions_all" on public.game_sessions for all using (false) with check (false);

drop policy if exists "deny_public_player_roles" on public.player_roles;
create policy "deny_public_player_roles" on public.player_roles for all using (false) with check (false);

drop policy if exists "deny_public_player_actions" on public.player_actions;
create policy "deny_public_player_actions" on public.player_actions for all using (false) with check (false);

drop policy if exists "deny_public_player_effects" on public.player_effects;
create policy "deny_public_player_effects" on public.player_effects for all using (false) with check (false);

drop policy if exists "deny_public_votes" on public.votes;
create policy "deny_public_votes" on public.votes for all using (false) with check (false);

drop policy if exists "deny_public_game_events" on public.game_events;
create policy "deny_public_game_events" on public.game_events for all using (false) with check (false);

drop policy if exists "deny_public_private_events" on public.private_events;
create policy "deny_public_private_events" on public.private_events for all using (false) with check (false);

drop policy if exists "deny_public_chat_messages" on public.chat_messages;
create policy "deny_public_chat_messages" on public.chat_messages for all using (false) with check (false);

drop policy if exists "deny_public_match_history" on public.match_history;
create policy "deny_public_match_history" on public.match_history for all using (false) with check (false);

-- Defense-in-depth privilege revocation on all server-only game tables
revoke all on table
  public.rooms,
  public.room_players,
  public.room_display_tokens,
  public.game_sessions,
  public.player_roles,
  public.player_actions,
  public.player_effects,
  public.votes,
  public.game_events,
  public.private_events,
  public.chat_messages,
  public.match_history
from anon, authenticated;

-- Owner-isolated RLS for signed-in player profiles, match archives & player stats
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select using (auth.uid() = id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
  for insert with check (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update using (auth.uid() = id) with check (auth.uid() = id);

drop policy if exists "profiles_delete_own" on public.profiles;
create policy "profiles_delete_own" on public.profiles
  for delete using (auth.uid() = id);

drop policy if exists "match_archives_select_own" on public.match_archives;
create policy "match_archives_select_own" on public.match_archives
  for select using (auth.uid() = owner_id);

drop policy if exists "match_archives_delete_own" on public.match_archives;
create policy "match_archives_delete_own" on public.match_archives
  for delete using (auth.uid() = owner_id);

-- Prevent direct client forgery of match archives or stats (writes go through verified backend RPC)
drop policy if exists "match_archives_deny_client_insert" on public.match_archives;
create policy "match_archives_deny_client_insert" on public.match_archives
  for insert with check (false);

drop policy if exists "match_archives_deny_client_update" on public.match_archives;
create policy "match_archives_deny_client_update" on public.match_archives
  for update using (false);

drop policy if exists "player_stats_select_own" on public.player_stats;
create policy "player_stats_select_own" on public.player_stats
  for select using (auth.uid() = user_id);

drop policy if exists "player_stats_deny_client_writes" on public.player_stats;
create policy "player_stats_deny_client_writes" on public.player_stats
  for insert with check (false);

drop policy if exists "player_stats_deny_client_updates" on public.player_stats;
create policy "player_stats_deny_client_updates" on public.player_stats
  for update using (false);
