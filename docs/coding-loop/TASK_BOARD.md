# AFTER HOURS — Master Orchestration Task Board

---

## Stage A — Mobile Game Foundation (**COMPLETE — AWAITING CHK-A1 HUMAN GATE**)

| ID | Task | Owner | Dependencies | Status | Verification Criteria |
| --- | --- | --- | --- | --- | --- |
| **A0** | Initial inspection, baseline `npm test` (`101/101`), `tsc --noEmit`, `npm run build`, audio SHA-256 baseline (`32/32`), coordination docs setup | AGENT 00 / 10 | None | **COMPLETE** | All 7 files in `docs/coding-loop/` current; baseline green |
| **A1** | Build `GameViewportShell.tsx`, update `src/index.css` (`44px` touch helpers & short landscape split), and fit `PauseOverlay.tsx` inside fixed mobile viewport | AGENT 01 | A0 | **COMPLETE** | `h-[100dvh] overflow-hidden` on `< md` active play; landscape compact class clean; desktop & `isDisplayMode` unaffected |
| **A2** | Build `CompactGameHeader.tsx` & `BottomGameDock.tsx` (`Story`, `Role`, `Players`, `Chat`, badges, single countdown prop, safe-area padding) | AGENT 02 | A1 | **COMPLETE** | Single-line `>= 44px` targets, single `remainingMs` consumption, live action/unread cues |
| **A3** | Build `FixedNarratorStage.tsx` & add `fixedLayout` + overlay Audio Deck + `D-04` checkbox/range label fix in `CinematicNarrator.tsx` | AGENT 03 | A0 | **COMPLETE** | Reserved caption height (`data-reserved-caption`), modal audio drawer, zero changes to `audio.ts` / MP3s |
| **A4** | Build `PlayerRosterStage.tsx` & `PlayerDetailOverlay.tsx` supporting `6–20` players, internal scroll when dense, Imposter-only allies, host transfer | AGENT 04 | A0 | **COMPLETE** | `6–20` cards compact & tappable (`>= 44px`), `data-player-id` hooks present, zero secret role leaks |
| **A5** | Build `ChatBottomSheet.tsx` & `PrivateRoleOverlay.tsx` with dialog accessibility (`Escape`, backdrop) and mandatory role re-concealment; controlled `ChatPanel` props | AGENT 06 | A0 | **COMPLETE** | Unread chat badge & draft persistence, channel rules intact, role resets `revealed=false` on close/background |
| **A6** | Wire Stage A shell, narrator, roster, dock, and overlays in `GamePage.tsx`; add `tests/stageAMobileShell.test.ts`; run verification gate + Checker audit; update `CHK-A1` | AGENT 00 / 09 / 10 | A1–A5 | **COMPLETE** | `106/106` `npm test`, `0` `tsc` errors, `npm run build` clean, `32/32` audio SHA-256, `diff -rq` clean, zero Checker `FAIL` items |

---

## Stage B — Compact Pre-Game Layouts & Interactive Skill Deck (**COMPLETE — AWAITING CHK-B1 HUMAN GATE**)

| ID | Task | Owner | Dependencies | Status | Verification Criteria |
| --- | --- | --- | --- | --- | --- |
| **B0-1** | Compact mobile viewport-fit `HomePage.tsx` (`Play`, `How to Play`, `Roles`, `Archive` modal) preserving desktop `md+` | AGENT 01 | `CHK-A1` | **COMPLETE** | `h-[100dvh] md:h-auto`, zero document scroll on `< md`, preserved auth/stats/roles/desktop |
| **B0-2** | Compact consistent-height `CreateRoomPage.tsx` (`Host & Emblem` / `Room Rules` tabs + pinned `Open Private Room` CTA) | AGENT 02 | `CHK-A1` | **COMPLETE** | Fits compact mobile viewport cleanly; desktop card & single `#host-name`/`#min-players`/`#max-players` validation intact |
| **B0-3** | Compact fixed-height `LobbyPage.tsx` for Host & Guests (`Host Settings` + Bots vs read-only `Room Info`, internal `6–20` list scroll) | AGENT 04 | `CHK-A1` | **COMPLETE** | Zero host controls rendered to guests; `data-lobby-roster-scroll` inside `100dvh`; audio & `md:grid-cols-12` contracts intact |
| **B1-1** | Create `useCardDrag.ts` native Pointer Events hook (`>= 10px` drag threshold, `-28px` ghost offset, multi-touch & cancel/pause guards) | AGENT 05 | `CHK-A1` | **COMPLETE** | Zero extra npm packages; hit-testing via `data-player-drop-id`; drop never auto-submits |
| **B1-2** | Create `SkillCard.tsx`, `DragOverlayGhost.tsx`, `SkillDeck.tsx`, `ActionConfirmDock.tsx`, and update `PlayerRosterStage.tsx` target drop hooks | AGENT 05 / 04 | B1-1 | **COMPLETE** | `touch-none` strictly on draggable surfaces; explicit Confirm / Update Target / 1-step `Skip Tonight` |
| **B1-3** | Integrate Stage B1 slots (`mobileSkillDeckSlot`, `mobileConfirmDockSlot`, Private Notes modal) in `GamePage.tsx` + add `tests/stageBMobileSkillDeck.test.ts`; run verification gate + Checker audit + `CHK-B1` | AGENT 00 / 09 / 10 | B0-1..B1-2 | **COMPLETE** | `113/113` `npm test`, `0` `tsc` errors, `npm run build` clean, `32/32` audio SHA-256 + `diff -rq`, zero Checker `FAIL` |

---

## Stage C — Adaptive Skill Deck, Target Overlay & Role UX Refinement (**COMPLETE — AWAITING CHK-C1 HUMAN GATE**)

| ID | Task | Owner | Dependencies | Status | Verification Criteria |
| --- | --- | --- | --- | --- | --- |
| **C0** | Pre-edit inspection, Stage C baseline (`113/113` tests, `0` `tsc`, build, `32/32` audio SHA-256), Stage C ownership/decisions | AGENT 00 / 10 | `CHK-B1` | **COMPLETE** | All protected files & baseline checks green |
| **C1** | Create `roleUx.ts` (`deriveRoleUxState`, target locks/warnings across 15 roles, Assassin Night 1 Truce, Doctor lock, Sheriff cooldown note) | AGENT 08 / 05 | C0 | **COMPLETE** | Accurate zero-leak client derivation |
| **C2** | Upgrade `src/index.css`, `SkillCard.tsx`, & `SkillDeck.tsx` (collectible layered cards, viewport sizing, zero Stage B test regressions) | AGENT 05 | C1 | **COMPLETE** | Enlarged collectible cards; Stage B `touch-none` & exports intact |
| **C3** | Build `TargetSelectionOverlay.tsx` & `NoticeOverlayLayer.tsx` (`6/10/15/20` adaptive grid, floating draggable card, Ally/Lock tags, non-shifting `max 2` pills) | AGENT 04 / 05 / 01 | C1 | **COMPLETE** | Fits supported viewports without doc/grid scroll; explicit Confirm only |
| **C4** | Update `GameViewportShell.tsx`, `ActionConfirmDock.tsx`, `PrivateRoleCard.tsx`, & `GamePage.tsx` (remove `Open My Role` in `ROLE_ASSIGNMENT`, omit Story roster, wire overlays & drag-open) | AGENT 00 / 06 | C2, C3 | **COMPLETE** | Preserves `ROLE_BRIEFING`, `Players` dock, desktop panels, Display isolation |
| **C5** | Add `tests/stageCAdaptiveTargetUx.test.ts` (`tests/runAllTests.ts`), run full verification gate, audio diff, Checker audit, & update `CHK-C1` | AGENT 09 / 10 | C4 | **COMPLETE** | `118/118` `npm test`, `0` `tsc` errors, `npm run build` clean, `32/32` audio, zero Checker `FAIL` |

---

## Stage D — Role Architecture Audit, Discrepancies & Design Proposals (**COMPLETE — APPROVED BY OPERATOR**)

| ID | Task | Owner | Dependencies | Status | Verification Criteria |
| --- | --- | --- | --- | --- | --- |
| **D0** | Read-only inspection of engine, persistence, server, bots, pre-game, and mobile/desktop UI (`0` source edits) | AGENT 00 / 08 / 09 | `CHK-C1` | **COMPLETE** | All claims tagged `VERIFIED`/`INFERRED`/`PROPOSED` with exact file+line citations |
| **D1** | Author `ROLE_ARCHITECTURE_AUDIT.md` (15 roles × 16 dimensions) & `GAMEPLAY_DISCREPANCIES.md` (`A`–`J` + silenced charge burn) | AGENT 08 | D0 | **COMPLETE** | Dead `maybePromoteAssassin`, Executioner `0%`/dead-win, Psychic redundancy & Silencer bug documented |
| **D2** | Author `PLAYER_ELIMINATION_STATUS_PROPOSAL.md`, `ANONYMOUS_VOTING_RESULTS_PROPOSAL.md` (Option A), & `VOTING_PRIVACY_AUDIT.md` | AGENT 07 / 09 | D0 | **COMPLETE** | Existing `eliminationReason` & `countsByTarget` mapped cleanly; zero voter leaks; post-vote `votes` purge specified |
| **D3** | Author `ROLE_EXPANSION_PROPOSALS.md`, `BOT_COMPATIBILITY_AUDIT.md`, `STAGE_D_IMPLEMENTATION_PLAN.md`, & `CHK-D1_REPORT.md` | AGENT 00 / 08 | D1, D2 | **COMPLETE** | Clear Stage E recommendations, migration assessment, and human gate choices ready |
| **D4** | Sync `docs/coding-loop/*`, verify `118/118` `npm test`, `0` `tsc` errors, audio SHA-256 intact, `0` non-doc edits | AGENT 10 / 00 | D3 | **COMPLETE** | Strictly read-only repository preserved cleanly at `CHK-D1` |

---

## Stage E — Role Implementation & Engine Hardening (**COMPLETE & VERIFIED**)

| ID | Task | Owner | Dependencies | Status | Verification Criteria |
| --- | --- | --- | --- | --- | --- |
| **E1** | Elimination Status (ALIVE / KILLED / VOTED OUT) across roster, target overlay, and victory summary | AGENT 04 / 08 | `CHK-D1` | **COMPLETE** | Authoritative status rendered without leaking secret roles |
| **E2** | Anonymous Voting Results Modal (Option A) during `EXECUTION` | AGENT 07 / 01 | E1 | **COMPLETE** | Candidate vote totals displayed; zero voter identity exposure |
| **E3** | Multi-target Executioner & Migration 004 schema | AGENT 08 / 03 | `CHK-D1` | **COMPLETE** | DB migration and resolver support up to 3 targets |
| **E4** | Role logic fixes (Silencer charge preservation, Bodyguard charge intercept, Doctor shield confirmation) | AGENT 08 | `CHK-D1` | **COMPLETE** | All 120 tests green; zero balance regressions |

---

## Stage F — Final Release-Readiness Audit (**COMPLETE & VERIFIED**)

| ID | Task | Owner | Dependencies | Status | Verification Criteria |
| --- | --- | --- | --- | --- | --- |
| **F1** | Comprehensive read-only audit across roles, networking, UI, audio, and security | AGENT 00–10 | `CHK-E1` | **COMPLETE** | Verdict: READY FOR PUBLIC RELEASE (WITH LIMITATIONS); 9 reports authored |

---

## Stage RELEASE-PREP-1 — Release Preparation & Narrator Completion (**COMPLETE & VERIFIED**)

| ID | Task | Owner | Dependencies | Status | Verification Criteria |
| --- | --- | --- | --- | --- | --- |
| **RP1-1** | AI Charon voice archive integrity check & runtime mirroring (`public/audio-ai/`) | AGENT 03 | `CHK-F1` | **COMPLETE** | 8 original recordings verified bit-for-bit SHA-256 match |
| **RP1-2** | Player voice source settings (`voiceSource: 'human' \| 'ai'`) with Human default | AGENT 03 / 02 | RP1-1 | **COMPLETE** | In-game selection in `CinematicNarrator.tsx`; clean audio switching |
| **RP1-3** | Audio routing & caption fallback logic in `src/services/audio.ts` | AGENT 03 | RP1-2 | **COMPLETE** | Missing AI clips fall back to captions without cross-substituting human voice |
| **RP1-4** | Verification test suite (`tests/releasePrepNarrator.test.ts`) & 6 release reports | AGENT 09 / 10 | RP1-3 | **COMPLETE** | 127/127 tests pass; 0 lint errors; build clean; documentation complete |

---

## Stage NARRATOR-COMPLETE-2 — AI Narrator Generation & Quota Audit (**COMPLETE WITH LIMITATIONS**)

| ID | Task | Owner | Dependencies | Status | Verification Criteria |
| --- | --- | --- | --- | --- | --- |
| **NC2-1** | Inspect and recalculate actual audio inventory (23 keys × 2 langs = 46 recordings) | AGENT 03 / 00 | `RELEASE-PREP-1` | **COMPLETE** | Initial baseline: 8 ready, 38 pending |
| **NC2-2** | Generate missing AI Charon recordings within Gemini free-tier quota | AGENT 03 | NC2-1 | **COMPLETE** | 12 new recordings generated (20 total ready: 10 EN, 10 FIL) |
| **NC2-3** | Validate all generated MP3s (ffmpeg decoding, ffprobe 44.1kHz mono ~80kbps) | AGENT 03 / 09 | NC2-2 | **COMPLETE** | 20/20 files validated with zero errors |
| **NC2-4** | Deploy runtime copies & register in `AI_READY_AUDIO_KEYS` (`audioRegistry.ts`) | AGENT 03 / 02 | NC2-3 | **COMPLETE** | In-sync bit-for-bit mirroring to `public/audio-ai/` |
| **NC2-5** | Safe pause at quota ceiling (`night_whisper_4`), documentation & test update | AGENT 09 / 10 | NC2-4 | **COMPLETE** | 127/127 tests pass; `AI_NARRATOR_COMPLETION_AUDIT.md` authored |

---

## Quick Reliability Fix (**COMPLETE — VERIFIED LOCALLY**)

| ID | Task | Owner | Dependencies | Status | Verification Criteria |
| --- | --- | --- | --- | --- | --- |
| **QF-A** | Fix AI narrator on Vercel (`vercel.json` `/audio-ai/` exclusion, 8 missing mirrors restored, `audio.ts` readiness/volume/`AbortError`/`stopVoice` fixes, honest AI UI status) | AGENT 03 | `NARRATOR-COMPLETE-2` | **COMPLETE** | 20/20 AI MP3s in `public/audio-ai/` & `dist/audio-ai/`; Human default preserved |
| **QF-B** | Fix choppy background audio (equal-power crossfade loop, gentle limiter, node disconnect & failure cleanup) | AGENT 03 | QF-A | **COMPLETE** | Single ambient instance persists across phases; clean disconnect on stop |
| **QF-C** | Fix mobile chat keyboard closing (`ChatBottomSheet` `onCloseRef` + `[open]` deps, `ChatPanel` container scroll + flexible compact height, memoized `closeChatOverlay`) | AGENT 06 | None | **COMPLETE** | Rerenders never steal input focus; clean close & focus restore |
| **QF-D** | Fix Dawn phase too fast (`morningDurationSec: 12 → 20` in `roleRegistry.ts`, update `nightfallCountdown.test.ts`) | AGENT 08 | None | **COMPLETE** | Night/Discussion/Voting unchanged; server deadline/pause/reconnect preserved |
| **QF-V** | Add `tests/quickReliabilityFix.test.ts` (6 suites), run full build/test/audio checks, author `QUICK_FIX_REPORT.md` | AGENT 09 / 10 | QF-A..QF-D | **COMPLETE** | `139/139` tests pass, `0` lint errors, clean build, audio SHA-256 intact |
