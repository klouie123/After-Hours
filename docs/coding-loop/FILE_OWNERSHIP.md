# AFTER HOURS — File Ownership & Modification Boundaries (Stage D)

> **Stage D Rule (`CHK-D1`):** Stage D is strictly **READ-ONLY** for all application code, tests, stylesheets, schemas, and assets.  
> **Stage E remains LOCKED** until explicit human approval of `docs/stage-d/CHK-D1_REPORT.md` Section 12.

---

## Stage D Write Ownership Matrix (Documentation Only)

| File Path | Action | Owner | Rationale |
| --- | --- | --- | --- |
| `docs/stage-d/*` | Create (9 audit & proposal docs) | AGENT 00 / 07 / 08 / 09 | Full Stage D role architecture, discrepancies (`A`–`J`), elimination status, Option A tally, privacy, bots, Stage E plan, & `CHK-D1_REPORT.md` |
| `docs/coding-loop/*` | Update | AGENT 00 | Synchronize `STATE.md`, `TASK_BOARD.md`, `CHECKPOINTS.md`, `DECISION_LOG.md`, `REGRESSION_LEDGER.md`, `FILE_OWNERSHIP.md` for `CHK-D1` |

---

## Strictly Protected Read-Only Files (ZERO Edits in Stage D)

- **All Source, Server, Engine, Test, DB & Config Files:** `src/**`, `game/**`, `server/**`, `server.ts`, `shared/**`, `tests/**`, `supabase/**`, `public/**`, `package.json`, `package-lock.json`, `vite.config.ts`, `vercel.json`, `.env*`, `src/assets/images/*.jpg`
- **All Audio & Localization:** `src/services/audio.ts`, `src/services/audioRegistry.ts`, `src/services/narrationLocalization.ts`, `public/audio/**` (`32/32` MP3 SHA-256 intact)
- **Archived Stage C Ownership:** Stage C (`CHK-C1`) modified `src/index.css`, `src/components/game/{roleUx.ts,SkillCard.tsx,SkillDeck.tsx,TargetSelectionOverlay.tsx,NoticeOverlayLayer.tsx,ActionConfirmDock.tsx,GameViewportShell.tsx}`, `src/components/roles/PrivateRoleCard.tsx`, `src/pages/GamePage.tsx`, `tests/stageCAdaptiveTargetUx.test.ts`, `tests/runAllTests.ts`. All remain read-only during Stage D.
