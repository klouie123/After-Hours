# AFTER HOURS — Release Preparation QA Report (RELEASE-PREP-1)

## 1. Executive Summary
This document provides the release-preparation quality assurance audit for AFTER HOURS following the completion of Stages A–F. Testing was conducted using the local staging test environment, in-memory persistence harness, automated integration suites, and responsive headless rendering.

### Verification Baseline
- **Automated Tests:** 127/127 test suites passing cleanly (`tsx tests/runAllTests.ts`).
- **Static Analysis & Typecheck:** 0 errors (`tsc --noEmit`).
- **Production Build:** Vite client bundle + esbuild backend bundle (`npm run build`) succeeded.
- **Audio Integrity:** All 32 protected human MP3 assets and 8 archived AI audio files verified with SHA-256 matching runtime copies.

---

## 2. Multiplayer Match & Lifecycle Validation
### Room Creation, Joining & Capacity (6–20 Players)
- **Host Controls:** Host assignment, room code generation (6 alphanumeric characters), avatar selection, and host transfer verified.
- **Capacity Bounds:** Min 6, Max 20 enforced. 21st player join is strictly rejected with a 400 error.
- **Auto-Balanced Role Distribution:** Verified across all player counts 6..20. The server authoritatively calculates role composition on match start, ignoring client-side role counts.

### Night Actions & Simultaneous Turn Execution
- **Shared Countdown:** 30-second server-authoritative night action countdown shared across all roles without early auto-submission or turn leakage.
- **Multi-Step Targets:** In-place target updating with idempotency keys preserves uses and correctly rejects illegal switches.
- **Skip Semantics:** Explicit Skip (`skip: true`) finality locks the card, prevents resource burn, and advances cleanly.
- **Silencer Block Protection:** Silenced players cannot execute abilities, but do not suffer lost resources or unwarranted cooldown penalties.
- **Bodyguard Interception:** Bodyguard charge is preserved unless an actual attack is intercepted.
- **Doctor Repeat Protection:** Consecutive-night protection on the same guest is blocked with clear UI feedback; private "Shield Held" notice dispatched without revealing attacker identity.
- **Assassin Night 1 Truce:** Attacks on Night 1 are invalidated with private "First Night Truce" explanation; friendly fire on Imposter allies is rejected upfront.

### Daytime Council & Voting Privacy
- **Untimed Council Ballot:** Untimed voting requires explicit player sealing or manual Abstain.
- **Option A Voting Results:** Among Us-style results popup displayed during the 12-second `EXECUTION` window showing all alive candidate vote tallies and abstain counts without disclosing who voted for whom.
- **Elimination Status Consistency:** Consistent `ALIVE`, `KILLED`, and `VOTED OUT` tags across Player Roster, Dossier overlays, and Victory Summary.

### Multi-Target Executioner & Objectives
- **Dynamic Quota:** 6–8 players: 2 targets; 9–15 players: 3 targets; 16–20 players: 4 targets.
- **Progress & Replacement:** Only daytime vote eliminations advance the quota. If a marked target dies at night, they are automatically replaced with a living non-self candidate (preferring Crew). Executioner must be alive (`isAlive === true`) at quota fulfillment to win.

---

## 3. Resilience, Reconnection & Security Audit
- **Crash Recovery:** Server restart simulation preserves tokens, active match state, night queues, and isolated chat histories.
- **Stale Night Actions:** Expired prompts are rejected with HTTP 409 and client reconciliation cleanly refreshes state.
- **Secret Separation:** No privileged Supabase service role keys or `GEMINI_API_KEY` credentials in browser bundles or `VITE_*` variables.
- **Rate Limiting:** `FixedWindowRateLimiter` actively prevents brute force attempts on join and action endpoints.

---

## 4. Environment Testing Limitations
- **Physical Mobile Devices:** Testing in this headless environment used programmatic viewport simulations and SSR rendering. Physical testing on actual iOS Safari (WebKit audio policies) and Android Chrome (background socket wake) remains recommended via the Manual Device QA Checklist.
- **Live Production Database:** In adherence to safety guidelines, tests were run against local in-memory and staging harness; no production database migrations were executed.
