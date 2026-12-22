# AFTER HOURS — Deployment Guide (GitHub + Vercel + Railway/Render + Supabase)

## Hosting Architecture

Standard Vercel Serverless Functions **cannot** run the persistent Express + WebSocket (`ws`) backend or the continuous phase scheduler (`setInterval`). Use the split deployment architecture below:

| Layer | Host | Build / Start | Notes |
| --- | --- | --- | --- |
| **Frontend SPA** | Vercel (`vercel.json`) | `npm run build:frontend` → `dist/` | Serves static React + Vite app with SPA rewrites and security headers. |
| **Game Server** | Railway (`railway.json`) or Render (`render.yaml`) | `npm install && npm run build:backend` → `node server.js` | Single authoritative Node.js instance (`numInstances: 1`) serving REST API, `/ws` WebSockets, scheduler, and startup recovery. |
| **Database & Auth** | Supabase PostgreSQL (Vercel Marketplace) | SQL migrations `001` then `002` | Authoritative persistence with default-deny RLS on all 12 game tables and owner-isolated RLS on `profiles`, `match_archives`, and `player_stats`. |

> **Scaling note:** Keep **1 replica** of the Node.js game server so each room's WebSockets and scheduler share the same process. Adding multiple replicas requires Redis / Postgres `LISTEN/NOTIFY` pub-sub and sticky room routing.

---

## Exact Environment Variables

### Backend Host (Railway / Render) — Server-Only

| Variable | Required | Value / Notes |
| --- | --- | --- |
| `NODE_ENV` | Yes | `production` (causes startup to fail fast if Supabase creds are missing) |
| `SUPABASE_URL` | Yes | Your Supabase project URL (`https://<ref>.supabase.co`) |
| `SUPABASE_SECRET_KEY` | Yes* | Vercel Marketplace privileged key (`sb_secret_...`). **Never expose to the browser.** |
| `SUPABASE_SERVICE_ROLE_KEY` | Alt* | Legacy `service_role` JWT alias. Provide **either** `SUPABASE_SECRET_KEY` or `SUPABASE_SERVICE_ROLE_KEY`. |
| `ALLOWED_ORIGINS` | Yes | Comma-separated frontend origins with **no trailing slash**, e.g. `https://after-hours.vercel.app` |
| `PORT` | Auto | Injected automatically by Railway/Render (defaults to `3000`). |

### Frontend Host (Vercel) — Public Browser Only

| Variable | Required | Value / Notes |
| --- | --- | --- |
| `VITE_API_ORIGIN` | Yes | Exact backend origin with **no trailing slash and no `/api` suffix**, e.g. `https://after-hours-server.onrender.com`. Automatically converted to `wss://.../ws` for WebSockets. |
| `VITE_SUPABASE_URL` | Optional* | Public Supabase URL. Auto-mapped from `NEXT_PUBLIC_SUPABASE_URL` or `SUPABASE_URL` if provisioned via Vercel Marketplace. |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Optional* | Public publishable key (`sb_publishable_...`). Auto-mapped from `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` or `SUPABASE_PUBLISHABLE_KEY`. |
| `VITE_SUPABASE_ANON_KEY` | Alt* | Legacy anon key fallback. Auto-mapped from `NEXT_PUBLIC_SUPABASE_ANON_KEY`. |

*Do **not** set `SUPABASE_SECRET_KEY` or `SUPABASE_SERVICE_ROLE_KEY` in `VITE_*` variables or reference them in frontend code.*

> **Cross-site cookies note:** The server sets `HttpOnly; SameSite=None; Secure; Partitioned` cookies over HTTPS (`trust proxy` enabled) and sends `Access-Control-Allow-Credentials: true` for `ALLOWED_ORIGINS` only. In-tab play also authenticates via JS-memory `Authorization: Bearer` tokens. For the most reliable browser refresh reconnection across Safari/iOS and strict Chrome policies, attach custom subdomains on the same parent domain (e.g., `play.example.com` + `api.example.com`).

---

## Pre-Deploy & Post-Deploy Checklist

1. **Apply SQL migrations in order** on your fresh Supabase PostgreSQL project (SQL Editor or `supabase db push`):
   - `supabase/migrations/001_after_hours_schema.sql`
   - `supabase/migrations/002_persistence_and_archive.sql`
2. **Verify Supabase Auth** (only if enabling optional personal Match Archives):
   - Enable Email/Password and/or Google OAuth in Supabase Auth settings.
   - Add your Vercel production URL (and custom domain, if any) to **Authentication → URL Configuration → Redirect URLs**.
3. **Deploy Backend on Railway or Render** from your GitHub repo:
   - Confirm `numInstances: 1` / `numReplicas: 1`.
   - Set `NODE_ENV=production`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY` (or `SUPABASE_SERVICE_ROLE_KEY`), and `ALLOWED_ORIGINS`.
   - Note the HTTPS origin URL assigned by Railway/Render.
4. **Deploy Frontend on Vercel** from your GitHub repo:
   - `vercel.json` builds with `npm run build:frontend` and outputs `dist/`.
   - Set `VITE_API_ORIGIN` to the Railway/Render HTTPS origin (no `/api` suffix, no trailing slash).
   - Ensure Vercel Marketplace Supabase integration provides `SUPABASE_URL` + `SUPABASE_PUBLISHABLE_KEY` (or explicitly set `VITE_SUPABASE_URL` + `VITE_SUPABASE_PUBLISHABLE_KEY` / `VITE_SUPABASE_ANON_KEY`).
5. **Update `ALLOWED_ORIGINS` on Railway/Render** if Vercel generated a final production domain you didn't know yet, and redeploy the backend.
6. **Verify live backend health** (`GET https://<backend-origin>/api/health`):
   - Must return HTTP `200` with `"persistence": "supabase"`, `"persistenceProvider": "SupabasePersistenceStore"`, `"supabaseConfigured": true`, `"recoveryStatus": "ok"`, and `"hasPersistError": false`.
7. **Smoke-test live match persistence & recovery**:
   - Create a room from the Vercel frontend, join with 6+ tabs/devices, start a match, pause the game, and restart the Railway/Render service.
   - Confirm `/api/health` logs `recovered 1 active room(s), 1 paused` and clients reconnect seamlessly with timers still frozen.
