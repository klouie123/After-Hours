# AFTER HOURS — Security and Privacy Audit (Stage F)

## Security Controls
- **Secret Isolation:** Privileged secrets (`SUPABASE_SECRET_KEY`, service role keys) are restricted to backend environment variables (`server.ts`, persistence providers) and never exposed to client bundles or `VITE_*` variables.
- **Client Role Privacy:** `buildClientState` strictly strips secret roles and unvoted ballots for living players and display mode.
- **Vote Anonymity:** Individual per-voter rows are purged immediately after aggregate tallies are persisted. Ballots remain completely anonymous.
- **Rate Limiting:** `FixedWindowRateLimiter` secures API routes against brute-force or spam submissions.
