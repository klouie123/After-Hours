# AFTER HOURS — Reusable Loop Checklists

Use these checklists in Stages 3–5 of `docs/coding-loop/README.md`.

---

## A. Maker Checklist (Before Requesting Review)

- [ ] Read `AGENTS.md`, `docs/coding-loop/README.md`, and `docs/coding-loop/STATE.md` first.
- [ ] Confirmed exact files and functions responsible before editing (no assumed schema/fields).
- [ ] Scope is minimal and strictly limited to the approved phase (no unrelated refactors, no new dependencies unless requested).
- [ ] Server remains authoritative (no client-only security, validation, or state transitions).
- [ ] Tests added/updated in `tests/runAllTests.ts` covering happy path, invalid input, deadline/race boundaries, and privacy/recovery if applicable.
- [ ] No privileged secrets placed in `src/` or `VITE_*` variables.
- [ ] No production data, env vars, or deployment configs modified unless explicitly requested.
- [ ] Verification gates executed on final state:
  - [ ] `npm test` passed (report exact suite count).
  - [ ] `npm run lint` (`tsc --noEmit`) passed with 0 errors.
  - [ ] `npm run build` passed (`dist/` and `server.js` rebuilt if runtime code changed).

---

## B. Independent Read-Only Checker Rubric (Audit Pass)

Rules: **Strictly read-only.** Do not edit, create, delete, format, regenerate, commit, push, or deploy.

Report `PASS` / `FAIL` / `NEEDS REVIEW` with exact file/line references for each item:

1. **Scope & Diff Integrity**
   - Only files required by the phase were changed.
   - If `.git` is unavailable locally, state clearly that `git diff` could not be run.
2. **Authorization & Server Validation**
   - Authenticated session, alive/eligibility, phase, active actor, prompt ID, deadline, duplicate protection, and target validity are enforced server-side.
   - Malformed or contradictory payloads are rejected cleanly without mutating state.
3. **Concurrency, Timers & Recovery**
   - Duplicate/concurrent requests cannot corrupt state or double-apply transitions.
   - Timers clear correctly on transition/pause/restart/end and recover cleanly without stalling rooms.
4. **Privacy & Security**
   - Shared Display mode never leaks private roles, prompts, events, or restricted chats.
   - Voting ballots remain secret (`buildClientState` exposes only own vote, counts, weight, and post-voting `tallySummary`).
   - No privileged keys referenced in `src/` or `VITE_*`.
5. **UI & Action Guards**
   - Disabled/expired controls match server deadlines and pause state.
   - In-flight guards release in `finally` and do not silently drop unrelated controls.
6. **Build Artifact Consistency**
   - If backend/frontend source changed, `server.js` and `dist/` timestamps are newer than source and contain the expected changes.
7. **System Preservation**
   - `VICTORY_CHECK` transitions intact.
   - Confirm vs. Skip night-action semantics and `rolesForResolution` non-mutation intact.
   - Voting deadline/refresh behavior intact.
   - Roles, victory conditions, migrations, dependencies, and deployment configs unchanged unless explicitly scoped.
8. **Verification Honesty**
   - Distinguish freshly executed checks from previously reported checks.
   - Never claim live production verification from local tests.

---

## C. Phase Completion Gate (Stop Condition)

A phase is ready for human approval **only when**:
- All Maker Checklist items are satisfied (or exceptions explicitly documented).
- A read-only Checker report has returned no blocking `FAIL` items.
- Any remaining non-blocking risks are listed with file/line references.
- Exact changed files and verification results are reported.
- Execution stops without pushing, deploying, or starting the next phase.
