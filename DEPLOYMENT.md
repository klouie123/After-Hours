# AFTER HOURS — Deployment & Hosting Architecture

## Can Vercel Serverless Functions run the current Express + WebSocket backend?

**No.** Standard Vercel Serverless Functions are stateless, short-lived HTTP handlers that terminate connections after responding and **cannot** maintain:
- Persistent WebSocket (`ws`) connections on `/ws`.
- A continuous server-side phase scheduler (`setInterval` tick loop).
- In-memory room coordination across concurrent requests.

Do not deploy `server.js` as a Vercel Serverless Function expecting WebSockets to stay open.

---

## Recommended Hosting Architecture

### Option A — Split Deployment (Recommended, zero refactor required)

| Layer | Host | Purpose |
| --- | --- | --- |
| **Frontend SPA** | Vercel (or same Node host) | Serves static Vite bundle (`dist/`). Configure `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, and `VITE_API_ORIGIN`. |
| **Game Server** | Railway / Render / Fly.io / Google Cloud Run (`min-instances=1`, WebSocket-enabled) | Runs persistent `node server.js` (Express REST API, `/ws` WebSocket hub, authoritative phase scheduler, startup crash recovery). Configure `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `ALLOWED_ORIGINS`. |
| **Database & Auth** | Supabase PostgreSQL | Single persistent store for active rooms, secret roles, actions, votes, effects, pause state, chats, profiles, match archives, and player stats. |

> **Scaling note:** Run a **single authoritative instance** (or add Redis/Postgres LISTEN/NOTIFY pub-sub + sticky room routing before scaling to multiple Node replicas) so one room's WebSocket sockets and scheduler live on the same process.

### Option B — Full Vercel Serverless (Future Refactor)

If you want **100% Vercel-only hosting** with no persistent Node process:
1. Replace raw `ws` with **Supabase Realtime** private Broadcast/Presence channels (signed via short-lived server-issued channel tokens).
2. Replace `setInterval` ticks with transactional database-backed lazy phase catch-up (`advance_if_due` RPC invoked on reads/writes) plus a scheduled `pg_cron` or external cron trigger.
3. Keep all mutations in Vercel API routes using `SUPABASE_SERVICE_ROLE_KEY`.

---

## Setup Checklist (Existing Supabase Project)

1. Apply both migrations in order against your Supabase PostgreSQL project:
   - `supabase/migrations/001_after_hours_schema.sql`
   - `supabase/migrations/002_persistence_and_archive.sql`
2. Set environment variables on your server host (never expose `SUPABASE_SERVICE_ROLE_KEY` to the browser):
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `ALLOWED_ORIGINS` (comma-separated frontend origins when hosted separately, e.g., `https://afterhours.vercel.app`)
3. Set public environment variables on your frontend host:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - `VITE_API_ORIGIN` (only needed if frontend and Node server run on different domains)
4. Verify `GET /api/health` returns `{ "ok": true, "persistence": "supabase", ... }`.
