# AFTER HOURS — Project Coding-Loop Instructions

This file is the project-level entry point for AI coding sessions working on **AFTER HOURS**.

> **Environment Note (Google AI Studio Build):** Google AI Studio Build does **not** support installing or auto-loading custom formal `SKILL.md` packages into its platform-managed `/skills/system_skills/` directory. This repository uses project-level Markdown documentation under `docs/coding-loop/` as the reliable, explicit alternative. Read these files at the start of each session using `view_file`.

## Read First (Every Session)
1. `docs/coding-loop/README.md` — Workflow stages, Google AI Studio compatibility assessment, verification gates, and stop conditions.
2. `docs/coding-loop/STATE.md` — Current phase status, active scope, locked invariants, latest verified checks, and open non-blocking risks.
3. `docs/coding-loop/CHECKLISTS.md` — Maker checklist, independent read-only Checker rubric, and Phase Completion Gate rubric.
4. `docs/coding-loop/ATTRIBUTION.md` — Source attribution and license status for the adapted Loop Engineering concepts.

## Non-Negotiable Repository Invariants
- Never modify `VICTORY_CHECK` transitions (`game/engine/stateMachine.ts`, `server/gameManager.ts`) unless explicitly requested.
- Preserve Confirm vs. Skip night-action semantics (`skip: false` vs. `skip: true`), server-side validation, and `rolesForResolution` non-mutation of `room.roles`.
- Preserve secret ballot privacy (`buildClientState`), inclusive voting/night deadlines (`now >= deadline`), and stale-prompt refresh behavior.
- Never put privileged secrets (`SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY`) in client code or `VITE_*` variables.
- Never push, deploy, run production migrations, or alter production data without explicit human approval.
- Do not start the next phase until the current phase's human gate is approved.

## Verification Gates (Run Before Any Phase Report)
- `npm test` (`tsx tests/runAllTests.ts`)
- `npm run lint` (`tsc --noEmit`)
- `npm run build` (`vite build` + `esbuild server.ts` → `server.js`) — required whenever `src/`, `server/`, `server.ts`, `game/`, or `shared/` changes.
