# AFTER HOURS — Multi-Agent Orchestration Registry

> **Execution Model:** `[VERIFIED]` Google AI Studio Build does **not** run background subagents or `git worktree`. Specialist agent boundaries (`AGENT 00`–`AGENT 10`) are enforced sequentially through strict single-owner file scoping (`docs/coding-loop/FILE_OWNERSHIP.md`), contract-first interfaces, Orchestrator integration review, and an independent read-only Checker pass (`docs/coding-loop/CHECKLISTS.md`).

---

## Agent Roster & Stage B Activation (`CHK-A1` Approved)

| Agent ID | Specialist Role | Stage B Status | Primary Scope | Prohibited Scope |
| --- | --- | --- | --- | --- |
| **AGENT 00** | Master Orchestrator & Integration Architect | **ACTIVE** | Coordination docs (`docs/coding-loop/*`), `GamePage.tsx` Stage B1 integration, `tests/stageBMobileSkillDeck.test.ts` + `runAllTests.ts` | Rewriting game/server/engine mechanics or starting Stage C+ |
| **AGENT 01** | Mobile Viewport & Landing Layout Specialist | **ACTIVE** | `src/pages/HomePage.tsx` (`Stage B0` fixed-height compact mobile hub while preserving `md+` desktop & auth/archive/roles) | Removing auth/archive features or altering desktop layout |
| **AGENT 02** | Room Creation & Settings Specialist | **ACTIVE** | `src/pages/CreateRoomPage.tsx` (`Stage B0` compact viewport-fit mobile setup with persistent Create CTA & validation preserved) | Altering player bounds (`roleRegistry.ts`) or breaking validation |
| **AGENT 03** | Narrator Stage & Audio Preservation | **STANDBY (Protected)** | Preserves `CinematicNarrator`, `FixedNarratorStage`, and zero edits to audio assets | Any edit to `audio.ts`, `audioRegistry.ts`, `narrationLocalization.ts`, or MP3s |
| **AGENT 04** | Lobby & Player Roster Specialist | **ACTIVE** | `src/pages/LobbyPage.tsx` (`Stage B0` compact Host/Guest waiting lobby + permission boundary + large-roster internal scroll) & `PlayerRosterStage.tsx` (`Stage B1` `[data-player-drop-id]` & target/confirmed state visuals) | Exposing host settings/actions to guests or leaking secret roles |
| **AGENT 05** | Skill Card, Deck & Pointer Drag Specialist | **ACTIVE** | `src/hooks/useCardDrag.ts`, `src/components/game/SkillCard.tsx`, `SkillDeck.tsx`, `DragOverlayGhost.tsx`, `ActionConfirmDock.tsx` | Adding external DnD dependencies or auto-submitting on drop |
| **AGENT 06** | Overlays & Private Role Sheet Specialist | **STANDBY (Stage A Preserved)** | Preserves Stage A dialog focus/concealment contracts cleanly | Breaking `PrivateRoleOverlay` / `ChatBottomSheet` contracts |
| **AGENT 07** | Role UX Clarity & DTO Designer | **LOCKED (Stage C)** | *Deferred until CHK-B1 human approval* | Any `shared/types.ts` or new DTO field additions in Stage B |
| **AGENT 08** | Role Engine & Server Authoritative Lead | **LOCKED (Stage E)** | *Deferred until Stage D human approval + Stage E* | Any `game/*`, `server/*`, `server.ts`, or `supabase/*` edits in Stage B |
| **AGENT 09** | Security, Privacy & Game-Invariant Auditor | **ACTIVE (Read-Only Gate)** | Read-only audit across `CHECKLISTS.md` Section B: host/guest boundaries, Imposter/Display isolation, idempotency & no-auto-submit checks | Writing feature code during audit |
| **AGENT 10** | Verification, Build & Audio QA Runner | **ACTIVE (Gate Runner)** | `npm test`, `npm run lint`, `npm run build`, `32/32` audio SHA-256 baseline + `diff -rq public/audio dist/audio` | Modifying MP3 files or claiming unrun physical device tests |
