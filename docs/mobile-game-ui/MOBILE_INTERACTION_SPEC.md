# AFTER HOURS — Mobile Interaction Spec (Drag-and-Drop & Tap-to-Select)

> **Stage:** Architecture Specification — **PROPOSED** (No implementation authorized).  
> **Date:** 2026-12-25  
> **Dependencies:** Zero new npm packages required. Uses standard browser Pointer Events (`PointerEvent`) with graceful fallback to tap-to-select on every touch, mouse, and keyboard device.

---

## 1. Dual-Pathway Architecture (Single Source of Truth)

Both **Drag-and-Drop** and **Tap-to-Select** manipulate the exact same local staging state (`{ activeCardKey, stagedTargetId, tipMessage }`) and submit through the **exact same authoritative callback** (`onSubmitAction(promptId, targetId, message, skip)` in `src/App.tsx:671-697`, or `onVote(targetId)` at `src/App.tsx:698-708`).

```text
  [Drag-and-Drop Pointer Pipeline] ──┐
                                     ├─▶ stageSelection(card, targetId) ─▶ ActionConfirmDock
  [Tap-to-Select / Keyboard Path]  ──┘                                          │
                                                                    (Confirm / Update Target /
                                                                     Skip Tonight / Seal Vote)
                                                                                ▼
                                                       App.tsx onSubmitAction / onVote
                                                       (NightActionDraftKeyTracker + Server Validation)
```

---

## 2. Pathway A: Pointer-Based Drag-and-Drop (Mobile Touch + Desktop)

### Why Pointer Events (Not HTML5 Drag API)
- HTML5 `draggable` / `dragstart` fails inconsistently on **Android Chrome** and **iOS Safari** and prevents custom floating card positioning.
- Native **Pointer Events** unify touch, stylus, and mouse with one clean listener model and zero third-party dependency overhead.

### Exact Gesture Lifecycle
1. **Activation (`onPointerDown`):**
   - Only attached to **eligible draggable active cards** (`isDraggable && !controlsDisabled`).
   - Card sets `touch-action: none` (while passive/non-draggable cards keep `touch-action: pan-x` / `auto` so horizontal deck scrolling works smoothly!).
   - Record `{ pointerId, startX, startY, startTime }`. Call `setPointerCapture(e.pointerId)` **only after** drag threshold is exceeded (`> 10px` movement **or** `> 180ms` hold) so quick taps immediately resolve as Tap-to-Select!
2. **Lift & Movement (`onPointerMove`):**
   - Ignore any `pointerId !== activeDrag.pointerId` (prevents multi-touch confusion on Android/iOS).
   - Once lifted, mount `DragOverlayGhost` in a fixed `pointer-events-none z-50` layer translated via `transform: translate3d(x, y - 28px, 0) scale(1.06)` (the `-28px` vertical finger offset keeps the hovered player card visible above the thumb on mobile!).
   - Highlight **all eligible target cards** (`eligibleTargets.has(id)`) with a brass/crimson pulsing outline (`2px solid #D7B273`); dim ineligible cards (`opacity-45`) with a subtle lock/forbidden indicator.
   - Hit-test under `(e.clientX, e.clientY)` using `document.elementsFromPoint(x, y)` (matching `[data-player-drop-id]`). Track `hoveredTargetId` and elevate hovered eligible card (`translateY(-2px)` + crisp `#F4ECDA` frame).
3. **Drop Detection (`onPointerUp`):**
   - If `hoveredTargetId` is in `activePrompt.eligibleTargets`:
     - Set `stagedTargetId = hoveredTargetId`, clear drag ghost, trigger subtle haptic/SFX cue (respecting `audioPrefs.sfxEnabled` — optional `navigator.vibrate?.(12)`).
     - **Do NOT auto-submit.** Reveal/focus `ActionConfirmDock` with `Confirm Action` / `Update Target` (or `anonymous_tip` textarea if `allowMessage === true`).
   - If dropped outside an eligible target (or onto a locked/ineligible card):
     - Snap ghost back (brief `140ms` spring or instant under `prefers-reduced-motion`), keep prior `stagedTargetId` intact, never trigger an error network request.
4. **Cancellation (`onPointerCancel`, `blur`, `visibilitychange`, `isPaused`, `phase change`, `prompt === null`):**
   - Immediately clear `activeDrag` and unmount `DragOverlayGhost` so a ghost card can **never** get stuck on screen after a notification pull-down, incoming call, pause, or phase timeout!

---

## 3. Pathway B: Tap-to-Select (Primary Accessible & Fast Path)

1. Tap an active skill card in `SkillDeck` (toggles `targetingCardKey`).
   - If there is only **1** eligible action card (current live 1-prompt-per-player rule!), tapping a valid player **directly stages** that player without requiring a redundant extra tap to select the card first!
2. Eligible players highlight immediately on `PlayerRosterStage` (`aria-disabled="false"`, crisp brass/crimson border).
3. Tap any eligible player card:
   - Sets `stagedTargetId = player.id`.
   - If the player has an active Imposter Ally warning (`VotingPanel` or `PROPOSED` Silencer warning), display non-blocking notice inside `ActionConfirmDock`.
   - If `prompt.allowMessage` (`anonymous_tip`), focus-reveal the compact note input inside `ActionConfirmDock` (no auto-zoom: `font-size: 16px` on mobile!).
4. Tap **`Confirm Action`** / **`Update Target`** (or **`Skip Tonight`** / **`Seal Final Vote`** / **`Abstain`**).
5. Tapping an **ineligible player** while targeting opens their **Player Detail Overlay** (or shows a brief inline reason toast such as `"Guarded last night"`, `"Imposter ally — cannot target"`, or `"Must choose an eliminated guest"` for Psychic).

---

## 4. Handling Edge Cases & Server Authority

| Scenario | Client Behavior | Server Protection (`VERIFIED`) |
| --- | --- | --- |
| Double-tap Confirm during lag | `inFlightActionsRef` scope lock disables Confirm immediately | `NightActionDraftKeyTracker` + server idempotency lock |
| Target dies/phase ends mid-drag | `onPointerCancel`/effect clears drag ghost when `activePrompt` changes or expires | `408`/`403`/`400` triggers `refreshAuthoritativeState()` |
| Pause occurs while dragging | Immediately cancels drag & closes ghost; `ActionConfirmDock` disabled | `409 The match is paused.` |
| User taps `Skip Tonight` | Opens explicit 1-step confirm (`Skip Tonight — Final for Tonight`) to prevent accidental lock | `skip: true` clears pending choice, preserves charges/cooldown, blocks later changes (`409`) |
| User updates target before `00:00` | Allowed freely; label reads `Update Target`; confirmed badge moves only after server returns OK | Replaces existing pending action; charges committed **only** at Night Resolution |
| Keyboard-only navigation | `Tab`/`Arrow` focuses cards & players; `Enter`/`Space` selects; `Escape` cancels targeting | Identical submission path |
| `prefers-reduced-motion: reduce` | Ghost tracks without scale/bounce; no snap-back animation | No functional difference |
| Soft keyboard opens (`anonymous_tip` / Chat) | Bottom sheet shifts using `visualViewport` height (fallback `100dvh`) | Zero loss of draft text |
