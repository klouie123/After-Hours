-- AFTER HOURS — Reference Supabase PostgreSQL Schema & RLS Policies
-- Use this migration when deploying the serverless backend against Supabase PostgreSQL.

create extension if not exists "pgcrypto";

create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  code varchar(8) unique not null,
  status text not null default 'LOBBY',
  host_player_id uuid,
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.room_players (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  display_name varchar(24) not null,
  avatar text not null,
  session_token_hash text not null,
  seat_index integer not null,
  is_host boolean not null default false,
  is_ready boolean not null default false,
  is_alive boolean not null default true,
  is_connected boolean not null default true,
  joined_at timestamptz not null default now(),
  unique (room_id, seat_index),
  unique (room_id, display_name)
);

create table if not exists public.game_sessions (
  id uuid primary key default gen_random_uuid(),
  room_id uuid unique not null references public.rooms(id) on delete cascade,
  phase text not null default 'LOBBY',
  day_number integer not null default 0,
  revision integer not null default 1,
  phase_started_at timestamptz not null default now(),
  phase_deadline_at timestamptz,
  is_paused boolean not null default false,
  paused_by_player_id uuid references public.room_players(id),
  paused_at timestamptz,
  paused_from_phase text,
  paused_remaining_ms integer,
  pause_version integer not null default 0,
  current_night_action_index integer not null default 0,
  winning_faction text,
  ended_at timestamptz
);

create table if not exists public.player_roles (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.game_sessions(id) on delete cascade,
  player_id uuid not null references public.room_players(id) on delete cascade,
  role_id text not null,
  faction text not null,
  instinct_card_id text,
  instinct_card_used boolean not null default false,
  executioner_target_id uuid references public.room_players(id),
  uses_remaining integer,
  last_protected_target_id uuid references public.room_players(id),
  unique (session_id, player_id)
);

create table if not exists public.player_actions (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.game_sessions(id) on delete cascade,
  night_number integer not null,
  actor_id uuid not null references public.room_players(id) on delete cascade,
  action_type text not null,
  target_id uuid references public.room_players(id),
  message text,
  submitted_at timestamptz not null default now(),
  unique (session_id, night_number, actor_id, action_type)
);

create table if not exists public.player_effects (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.game_sessions(id) on delete cascade,
  night_number integer not null,
  player_id uuid not null references public.room_players(id) on delete cascade,
  effect_type text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.votes (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.game_sessions(id) on delete cascade,
  day_number integer not null,
  voter_id uuid not null references public.room_players(id) on delete cascade,
  target_id uuid references public.room_players(id),
  weight integer not null default 1,
  cast_at timestamptz not null default now(),
  unique (session_id, day_number, voter_id)
);

create table if not exists public.game_events (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.game_sessions(id) on delete cascade,
  day_number integer not null,
  phase text not null,
  event_type text not null,
  title text not null,
  lines jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.private_events (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.game_sessions(id) on delete cascade,
  recipient_player_id uuid not null references public.room_players(id) on delete cascade,
  night_number integer not null,
  event_type text not null,
  title text not null,
  message text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  channel text not null check (channel in ('lobby', 'public', 'imposter', 'ghost')),
  sender_id uuid references public.room_players(id) on delete set null,
  sender_name varchar(24) not null,
  body varchar(400) not null,
  created_at timestamptz not null default now()
);

create table if not exists public.match_history (
  id uuid primary key default gen_random_uuid(),
  room_code varchar(8) not null,
  player_count integer not null,
  total_days integer not null,
  winning_faction text not null,
  reason text not null,
  ended_at timestamptz not null default now()
);

-- Enable Row Level Security on every table (default-deny for anon/public clients!)
alter table public.rooms enable row level security;
alter table public.room_players enable row level security;
alter table public.game_sessions enable row level security;
alter table public.player_roles enable row level security;
alter table public.player_actions enable row level security;
alter table public.player_effects enable row level security;
alter table public.votes enable row level security;
alter table public.game_events enable row level security;
alter table public.private_events enable row level security;
alter table public.chat_messages enable row level security;
alter table public.match_history enable row level security;

-- Authoritative mutations and secret reads run exclusively through service-role RPCs / server routes.
create policy "deny_public_player_roles" on public.player_roles for all using (false);
create policy "deny_public_player_actions" on public.player_actions for all using (false);
create policy "deny_public_votes" on public.votes for all using (false);
create policy "deny_public_private_events" on public.private_events for all using (false);
create policy "deny_public_chat_messages" on public.chat_messages for all using (false);
create policy "deny_public_game_sessions_writes" on public.game_sessions for insert with check (false);
create policy "deny_public_game_sessions_updates" on public.game_sessions for update using (false);

create index if not exists idx_room_players_room on public.room_players(room_id);
create index if not exists idx_player_actions_session_night on public.player_actions(session_id, night_number);
create index if not exists idx_votes_session_day on public.votes(session_id, day_number);
create index if not exists idx_chat_messages_room_channel on public.chat_messages(room_id, channel, created_at);
create index if not exists idx_private_events_recipient on public.private_events(session_id, recipient_player_id);
