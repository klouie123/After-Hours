# AFTER HOURS — Coding-Loop Workflow Guide

This guide adapts **Loop Engineering** principles into a practical, honest, repeatable workflow for **AFTER HOURS** inside Google AI Studio Build (and compatible editors/CLI agents).

---

## 1. Compatibility Assessment (Google AI Studio Build)

| Loop Engineering Primitive | Formal Skill / CLI Support | Status in Google AI Studio Build | Supported Alternative Used Here |
| --- | --- | --- | --- |
| **Formal `SKILL.md` auto-loading** | Drop-in `~/.claude/skills/` or repo plugin loader | **Not supported** — `/skills/system_skills/` is platform-managed and read-only (inaccessible from the shell sandbox) | `AGENTS.md` + `docs/coding-loop/*.md` read explicitly with `view_file` at session start |
| **External CLI (`npx @cobusgreyling/loop`)** | `init` / `doctor` / `audit` | **Not used / not installed** — avoids adding unnecessary dependencies or external daemons | Machine-checkable repo scripts (`npm test`, `npm run lint`, `npm run build`) + `CHECKLISTS.md` |
| **Scheduled triggers (`/loop`, `/schedule`, cron)** | Autonomous recurring heartbeat | **Not supported** — sessions are turn-based and human-triggered | Explicit phase-by-phase execution triggered by the developer |
| **Parallel `git worktree` isolation** | Concurrent branch isolation | **Not available in sandbox** — `/app/applet` has no `.git` metadata | Single-branch, narrowly scoped edits with explicit diff/file reporting |
| **External memory (`STATE.md`)** | Persistent file outside model context | **Supported** | `docs/coding-loop/STATE.md` updated at phase boundaries |
| **Maker / Checker split** | Separate subagent or second model (e.g., Codex) | **Partially supported** — single agent per turn, no external judge daemon | Dedicated **read-only Checker pass** (separate turn/session with no file writes) before declaring completion |
| **Verification Gate** | Tests, type checks, build checks | **Supported** | `npm test`, `npm run lint`, `npm run build` |
| **Human Gate** | Final approval before push/deploy | **Supported (mandatory)** | Stop and report after each phase; wait for explicit approval |

**Bottom line:** No formal `loop-engineering` skill is installed in this environment, and this documentation does not claim otherwise. The supported alternative provides the core benefits—persistent state, scoped implementation, objective verification gates, read-only audits, and hard stop conditions—without unsupported tooling or hidden dependencies.

---

## 2. The Five-Stage Coding Loop

Every task or phase follows these stages in order:

### Stage 1 — Inspect & Re-hydrate State (Read-Only)
- Read `AGENTS.md` and `docs/coding-loop/STATE.md`.
- Inspect only the files relevant to the requested task (`view_file`, `list_dir`, `grep`).
- Do **not** assume a feature, column, error message, or test exists without reading the code.

### Stage 2 — Contract & Honesty Check
- Confirm the task has **machine-checkable acceptance criteria** (unit/integration tests, type checks, build checks, or exact static checks).
- State the **exact scope**, **non-goals**, **files expected to change**, and **stop condition**.
- If a requirement is ambiguous or conflicts with existing invariants in `STATE.md`, stop and ask before editing.

### Stage 3 — Implement (Maker Pass)
- Make the smallest surgical edits that satisfy the contract.
- Do not mix unrelated refactors, UI redesigns, dependency additions, or future-phase work.
- Add or update regression tests in `tests/runAllTests.ts` covering both the happy path and failure/edge cases.

### Stage 4 — Machine Verification Gate
Run the objective gates (never skip or soften a failing test):
1. `npm test` — executes `tsx tests/runAllTests.ts`.
2. `npm run lint` — executes `tsc --noEmit`.
3. `npm run build` — executes `vite build` (`dist/`) and `esbuild server.ts` (`server.js`) whenever runtime source changes.

**Failure ceiling (stop condition):** If the same failure persists after **3 focused fix attempts**, stop editing, restore or isolate the failing state clearly, record it in `STATE.md`, and escalate to the human gate.

### Stage 5 — Independent Read-Only Audit (Checker Pass) & Human Gate
- Never let the Maker pass silently rubber-stamp itself.
- Run a **strictly read-only** audit pass using `docs/coding-loop/CHECKLISTS.md` (ideally in a dedicated follow-up prompt or separate review session/model):
  - Zero file modifications, zero builds/writes during audit.
  - Report `PASS` / `FAIL` / `NEEDS REVIEW` per section with exact file/line references.
  - List remaining risks and distinguish verified local checks from unverified production behavior.
- Update `docs/coding-loop/STATE.md` only when explicitly concluding a phase (never during a read-only audit).
- **Stop and wait for human approval** before starting the next phase, pushing, deploying, or touching production data.

---

## 3. Standard Session Start Prompt (Copy/Paste)

To start any future session (such as Phase 2) cleanly in Google AI Studio:

> Read `AGENTS.md`, `docs/coding-loop/README.md`, `docs/coding-loop/STATE.md`, and `docs/coding-loop/CHECKLISTS.md` first. Follow the 5-stage coding-loop workflow strictly. Stay within the requested phase scope, run all verification gates before reporting, do not push/deploy/modify production data, and stop for human approval when done.

---

## 4. Safety & Default Rules
- **Report-only by default** for audits and reviews.
- **No silent auto-pushes, auto-deploys, or live DB mutations.**
- **No fabricated verification:** if a command or baseline diff was not run in the current environment (for example, `git diff` when `.git` is absent), label it explicitly as unavailable or previously reported.
- **No secret exposure:** never read, print, commit, or embed production secrets or put privileged keys under `VITE_*`.
