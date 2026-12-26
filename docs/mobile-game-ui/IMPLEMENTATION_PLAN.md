# AFTER HOURS — Phased Implementation Plan (Zero Code Written Yet)

> **Stage:** Planning Only — **Do NOT begin implementation until each phase gate is approved.**  
> **Date:** 2026-12-25  
> **Guiding Principle:** Strictly decouple the **Mobile Game UI Shell** (no gameplay/balance changes) from **Role Ability Expansions** (separate server/balance approval required).

---

## Phase Separation Overview

```text
Stage A: Mobile Game Shell & Overlays     (UI-only; 0 server/role/balance changes)
Stage B: Skill-Card Deck & Dual Input     (UI-only; wraps existing onSubmitAction / onVote)
Stage C: Role UX Clarity Refinements      (Small additive DTO metadata; 0 balance changes)
Stage D: Role Ability Design Decisions    (Human approval gate — pick which PROPOSED abilities move forward)
Stage E: Approved Role Engine Expansion   (Server/engine/test changes + faction-balance verification)
Stage F: Full Regression & Device QA      (Automated + Android Chrome / iOS Safari manual checklist)
```

---

## Strictly Protected Files (Never Modify Without Explicit Separate Approval)
- `src/services/audio.ts`, `src/services/audioRegistry.ts`, `src/services/narrationLocalization.ts`, `public/audio/*`
- `src/components/shared/CountdownTimer.tsx` (preserve single-fire `firedDeadlineRef` & single source of truth)
- `src/services/phaseDeadlineReconciler.ts` (D-01 fix)
- `src/services/realtime.ts`, `src/services/gameApi.ts` (preserve idempotency, wake retry, stale error helpers)
- `supabase/migrations/001_after_hours_schema.sql`, deployment configs, `.env*`, legacy unused JPGs in `src/assets/images/`
- `game/engine/stateMachine.ts` (`VICTORY_CHECK` invariants)

**External Dependencies Required:** **None** (native Pointer Events, existing `framer-motion`, `lucide-react`, Tailwind v4).

---

## Stage A — Mobile Interface Architecture (UI-Only Shell)
- **Objective:** Replace vertical mobile scrolling with the fixed `h-[100dvh] overflow-hidden` shell, always-visible compact player roster, fixed-height narrator + reserved caption box, chat bottom sheet, private role overlay, player detail overlay, and bottom action dock.
- **Exact Files Proposed:**
  - *Create:* `src/components/game/GameViewportShell.tsx`, `CompactGameHeader.tsx`, `FixedNarratorStage.tsx`, `PlayerRosterStage.tsx`, `PlayerDetailOverlay.tsx`, `ChatBottomSheet.tsx`, `PrivateRoleOverlay.tsx`, `BottomGameDock.tsx`.
  - *Modify:* `src/pages/GamePage.tsx` (preserve `isDisplayMode` & all callback props), `src/components/narrator/CinematicNarrator.tsx` (add compact fixed-height prop mode + fix `D-04` label separation), `src/components/pause/PauseOverlay.tsx` (fit fixed viewport), `src/index.css` (pointer-coarse `44px` helpers + landscape split helpers; avoid breaking existing tokens).
- **Rollback Checkpoint:** Keep old mobile layout behind a clean component boundary or single revert point; run `npm test`, `npm run lint`, `npm run build` + audio SHA-256 check before proceeding.

## Stage B — Skill-Card Deck & Dual Input (UI-Only)
- **Objective:** Introduce unified `SkillCard`, `SkillDeck`, `DragOverlayGhost`, and `ActionConfirmDock` supporting Pointer Event drag-and-drop AND tap-to-select AND keyboard navigation, routed exclusively through existing `onSubmitAction` & `onVote`.
- **Exact Files Proposed:**
  - *Create:* `src/components/game/SkillCard.tsx`, `SkillDeck.tsx`, `DragOverlayGhost.tsx`, `ActionConfirmDock.tsx`, `src/hooks/useCardDrag.ts`.
  - *Modify:* `src/pages/GamePage.tsx` (mount deck/dock in active match). *Keep `NightActionPanel.tsx` and `VotingPanel.tsx` intact or re-export required test contract strings until test updates are approved.*
- **Rollback Checkpoint:** Verify `tests/runAllTests.ts` source-string contracts (`Update Target`, `Night Action Passed`, `Shared Night Countdown`, `const ok = await onVote(null);`, `isVotingClosedError(err)`) remain green.

## Stage C — Role Clarity Refinements (Low-Risk Additive Metadata)
- **Objective:** Fix zero-balance-impact UX gaps discovered in `ROLE_ABILITY_AUDIT.md`:
  - Expose neutral `cooldownRemainingNights` (Sheriff recharge card state) and `nightOneTruceActive` (Assassin Night 1 lock state) on `PrivateRolePayload`.
  - Render `lastProtectedTargetId` lock badge on Doctor's roster cards and Executioner's `executionerTargetId` private mark badge on roster/voting cards.
  - Non-blocking `Imposter Ally` warning when Silencer targets an ally.
- **Exact Files Proposed:** `shared/types.ts` (optional additive fields only), `server/gameManager.ts` (`buildClientState`), `src/components/game/SkillCard.tsx`, `PlayerRosterStage.tsx`, `src/components/roles/PrivateRoleCard.tsx`.
- **Rollback Checkpoint:** Re-run full automated suite + add targeted DTO/privacy tests ensuring zero leaks to other players or Display Mode.

## Stage D — Human Approval Gate: Role Ability Design Decisions
Before touching any role mechanics, obtain explicit yes/no decisions on each item from `ROLE_ABILITY_PROPOSALS.md`:
1. **Bodyguard:** Keep consume-on-use charge OR refund charge when ward is not attacked?
2. **Psychic:** Replace faction-only clue (redundant when `revealRoleOnElimination: true`) with non-identifying night trace?
3. **Accomplice:** Add `PROPOSED` *Cover Story* (limited-use) or *Clean Break* (conditional), or keep passive?
4. **Survivor:** Add `PROPOSED` *Lock the Door* self-shield (and approve charge count)?
5. **Mayor:** Add optional conditional daytime *Declare Office* reveal?
6. **Executioner:** Fix/confirm `p.isAlive` win guard, choose night-death fallback (Joker vs. Survivor vs. contract-failed notice), decide preset inclusion (`13–20`?).
7. **Dead code cleanup:** Keep or remove inactive `maybePromoteAssassin` / `leadershipPriority`?
8. **Tuning values:** Approve exact charges/cooldowns only after simulation results in Stage E.

## Stage E — Approved Role Engine Expansion (Only Approved Items)
- **Exact Files (Scoped to Approved Items Only):** `game/roles/roleRegistry.ts`, `game/engine/actionResolver.ts`, `game/engine/victoryChecker.ts`, `game/engine/roleDistributor.ts`, `server/gameManager.ts`, `server/bots/botEngine.ts` (keep bots compatible with any new card/cooldown!), `shared/types.ts` (only if `activePrompts[]` needed for multi-prompt roles).
- **Note on DB Migrations:** Current `supabase/migrations/001_after_hours_schema.sql` stores `settings` as `jsonb` and role state columns — check whether any newly approved persistent field requires a migration before editing; if so, **stop and request separate approval**.

## Stage F — Regression, Balance & Real-Device QA
- Execute full `REGRESSION_PLAN.md` (automated tests, simulated win-rate balance check across 6–20 players for any approved new abilities, accessibility audit, audio SHA-256 verification, and Android Chrome / iOS Safari physical device checklist).
