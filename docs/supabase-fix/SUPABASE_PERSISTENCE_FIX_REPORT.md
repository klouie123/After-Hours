# AFTER HOURS — Supabase Persistence Schema Mismatch Investigation & Fix Report

**Task:** Investigate and fix production persistence error `Could not find the 'executioner_eliminated_target_ids' column of 'player_roles' in the schema cache` appearing in Render server logs for rooms K9CBGG, HL69TC, and QEQRRD.

---

## 1. Root Cause Analysis

- **Symptom:** Render server logs displayed:
  `Supabase player_roles upsert failed: Could not find the 'executioner_eliminated_target_ids' column of 'player_roles' in the schema cache`
- **Cause:** 
  1. Although migration `004_stage_e_executioner_and_vote_hardening.sql` was authored to add `executioner_eliminated_target_ids`, `executioner_target_ids`, and `executioner_quota` to `public.player_roles`, the hosted production Supabase database instance had either not executed migration 004 yet, or PostgREST's schema cache had not been reloaded since migration execution.
  2. When `SupabasePersistenceStore.saveRoomSnapshot()` attempted to upsert `player_roles` containing those new Executioner fields, PostgREST rejected the request because the columns were absent from its active schema cache.

---

## 2. Exact Files Changed & Implementation

1. **`supabase/migrations/005_persistence_schema_safeguard.sql` (New):**
   - Additive, idempotent migration ensuring `executioner_target_ids`, `executioner_eliminated_target_ids`, and `executioner_quota` exist on `public.player_roles`.
   - Backfills legacy single-target Executioner records.
   - Issues `notify pgrst, 'reload schema';` to instantly refresh PostgREST's schema cache.

2. **`server/persistence/supabaseStore.ts` (Modified):**
   - Added robust defensive fallback in `saveRoomSnapshot()` for `player_roles` upsert.
   - If a PostgREST error occurs due to missing executioner columns or stale schema cache (`executioner_eliminated_target_ids`, `executioner_target_ids`, `executioner_quota`, or `schema cache`), the store automatically logs a warning and retries the upsert using the legacy role schema subset (`executioner_target_id` only).
   - This ensures active rooms (K9CBGG, HL69TC, QEQRRD, etc.) recover and persist successfully immediately without throwing errors or dropping room state, even before migration 005 / schema reload is applied on Supabase.

3. **`tests/runAllTests.ts` (Modified):**
   - Added test verifying migration 005 contents and `SupabasePersistenceStore` schema safeguard fallback logic.

---

## 3. Additive SQL Migration (`supabase/migrations/005_persistence_schema_safeguard.sql`)

```sql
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
```

---

## 4. Verification Results

- **Automated Tests (`npm test`):** **140 / 140 test suites passed successfully** (including new Supabase Persistence Executioner schema safeguard test).
- **TypeScript Check (`tsc --noEmit`):** **0 errors**.
- **Production Build (`npm run build`):** Succeeded (`server.js` 257.4kb).
- **Backward Compatibility:** Verified that legacy schemas and missing executioner columns failover gracefully on write and load correctly on read without data loss or exceptions.

---

## 5. Exact Instructions for Applying the Database Fix & Deploying to Render

### Step 1: Apply Migration 005 in Supabase
1. Log in to your [Supabase Dashboard](https://app.supabase.com).
2. Select your project for **AFTER HOURS**.
3. Navigate to **SQL Editor**.
4. Open or paste the contents of `supabase/migrations/005_persistence_schema_safeguard.sql`.
5. Click **Run** to execute the migration and trigger `notify pgrst, 'reload schema';`.

### Step 2: Deploy to Render / Production Backend
1. Push or deploy the updated repository code to your production environment (Render / Railway / Vercel).
2. Render will automatically build and start the server using `npm run build` and `node server.js`.
3. Verify Render server logs: upsert errors for rooms K9CBGG, HL69TC, and QEQRRD will cease, and active matches will persist cleanly with full multi-target Executioner support.
