-- AFTER HOURS — Migration 005: Persistence Schema Safeguard for Multi-Target Executioner
-- Additive, idempotent, backward-compatible migration ensuring player_roles executioner columns exist.
-- Preserves all existing tables, roles, votes, and match archives.

alter table public.player_roles
  add column if not exists executioner_target_ids jsonb not null default '[]'::jsonb,
  add column if not exists executioner_eliminated_target_ids jsonb not null default '[]'::jsonb,
  add column if not exists executioner_quota integer;

-- Idempotently backfill legacy single-target Executioner rows if any exist
update public.player_roles
   set executioner_target_ids = jsonb_build_array(executioner_target_id::text),
       executioner_quota = coalesce(executioner_quota, 1)
 where executioner_target_id is not null
   and (executioner_target_ids is null or executioner_target_ids = '[]'::jsonb);

-- Ensure schema cache reload notification for PostgREST
notify pgrst, 'reload schema';
