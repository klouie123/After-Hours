-- AFTER HOURS — Migration 004: Multi-Target Executioner (Option C) & Vote Tally Hardening
-- Additive, idempotent, backward-compatible migration building on 001, 002, and 003.
-- Preserves all existing match_archives, player_stats, profiles, player_roles, and votes data.
-- CRITICAL: Do NOT apply to production Supabase without explicit human authorization.

-- ============================================================================
-- 1. Extend public.player_roles for Multi-Target Executioner (Option C)
--    - Retains legacy executioner_target_id column for backward compatibility
--    - Adds executioner_target_ids (active + historical mark IDs)
--    - Adds executioner_eliminated_target_ids (marks eliminated by daytime vote)
--    - Adds executioner_quota (2 for 6-8p, 3 for 9-15p, 4 for 16-20p; 1 for legacy)
-- ============================================================================

alter table public.player_roles
  add column if not exists executioner_target_ids jsonb not null default '[]'::jsonb,
  add column if not exists executioner_eliminated_target_ids jsonb not null default '[]'::jsonb,
  add column if not exists executioner_quota integer;

-- Idempotently backfill legacy single-target Executioner rows if any exist
update public.player_roles
   set executioner_target_ids = jsonb_build_array(executioner_target_id::text),
       executioner_quota = coalesce(executioner_quota, 1)
 where executioner_target_id is not null
   and executioner_target_ids = '[]'::jsonb;

-- Validate array structure and quota bounds safely without failing reruns
do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'chk_player_roles_exec_targets_array'
       and conrelid = 'public.player_roles'::regclass
  ) then
    alter table public.player_roles
      add constraint chk_player_roles_exec_targets_array
      check (jsonb_typeof(executioner_target_ids) = 'array');
  end if;

  if not exists (
    select 1 from pg_constraint
     where conname = 'chk_player_roles_exec_elim_targets_array'
       and conrelid = 'public.player_roles'::regclass
  ) then
    alter table public.player_roles
      add constraint chk_player_roles_exec_elim_targets_array
      check (jsonb_typeof(executioner_eliminated_target_ids) = 'array');
  end if;

  if not exists (
    select 1 from pg_constraint
     where conname = 'chk_player_roles_exec_quota_valid'
       and conrelid = 'public.player_roles'::regclass
  ) then
    alter table public.player_roles
      add constraint chk_player_roles_exec_quota_valid
      check (executioner_quota is null or (executioner_quota >= 1 and executioner_quota <= 4));
  end if;
end $$;

-- ============================================================================
-- 2. Reinforce strict server-only confidentiality for roles and raw ballots
--    - public.player_roles and public.votes remain strictly default-deny for
--      anon/authenticated clients; aggregate candidateResults live strictly in
--      game_sessions.last_vote_summary without any voter->target mapping.
-- ============================================================================

alter table public.player_roles enable row level security;
alter table public.votes enable row level security;

revoke all on table public.player_roles from anon, authenticated;
revoke all on table public.votes from anon, authenticated;

-- ============================================================================
-- 3. ROLLBACK REFERENCE (Manual — execute only under explicit operator approval)
-- ============================================================================
-- alter table public.player_roles
--   drop constraint if exists chk_player_roles_exec_quota_valid,
--   drop constraint if exists chk_player_roles_exec_elim_targets_array,
--   drop constraint if exists chk_player_roles_exec_targets_array,
--   drop column if exists executioner_quota,
--   drop column if exists executioner_eliminated_target_ids,
--   drop column if exists executioner_target_ids;
