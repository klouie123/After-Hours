# AFTER HOURS — Accessibility, Privacy & Usability Audit

> **Stage:** Read-Only Baseline Audit + Design Guardrails (`PROPOSED` fixes only).  
> **Date:** 2026-12-25  
> **Status Tags:** `VERIFIED` (measured from code/WCAG formula), `NOT RUN` (requires browser/screen-reader/device).

---

## 1. Existing Accessibility & Contrast Baseline (`VERIFIED`)

Cross-referenced against `src/index.css` and `docs/ui-redesign/POST_REDESIGN_QA_REPORT.md`:

| Pairing | Computed Contrast | WCAG Rating | Notes |
| --- | --- | --- | --- |
| `#E8D9B7` on `#17191F` / `#292A31` | `12.58:1` / `10.23:1` | **AA-PASS (AAA on bg)** | Primary readable copy |
| `#F4ECDA` on `#292A31` / `#8F353B` | `12.15:1` / `6.52:1` | **AA-PASS** | Titles & crimson CTA |
| `#A9A9B1` on `#17191F` / `#292A31` / `#34343D` | `7.53:1` / `6.12:1` / `5.28:1` | **AA-PASS** | Secondary labels |
| `#D7B273` on `#17191F` / `#292A31` / `#101217` | `8.79:1` / `7.15:1` / `9.37:1` | **AA-PASS** | Brass highlights & active states |
| `#EE8C93` on `#292A31` / `#3B2226` / `#2B2126` | `5.99:1` / `6.10:1` / `6.53:1` | **AA-PASS** | Imposter warnings & low-time alerts |
| `#8ED0A6` on `#213329` / `#95BCE5` on `#222D3B` | `7.47:1` / `7.04:1` | **AA-PASS** | Success & info tags |
| `#94949F` on `#34343D` (`D-05`) | **`4.10:1`** | **AA-LARGE ONLY** | Guardrail: never place `--color-mp-dim` small text directly on `#34343D` skill/surface cards! |

- **Focus rings (`VERIFIED`):** Global `:focus-visible` (`2px solid #D7B273`, `outline-offset: 2px`) active in `src/index.css:89-92`.
- **Reduced motion (`VERIFIED`):** `@media (prefers-reduced-motion: reduce)` active in `src/index.css:250-258`.
- **Mobile iOS zoom protection (`VERIFIED`):** Chat & anonymous tip inputs use `text-base sm:text-sm` (`16px` on `< 640px`) preventing iOS Safari auto-zoom.

---

## 2. Accessibility Requirements for the Mobile Game Shell (`PROPOSED`)

### A. Touch Target Ergonomics (Closes `D-03`)
- Minimum **`44 × 44px`** touch target for ALL interactive controls on **both** portrait and touch-based landscape viewports (`@media (pointer: coarse)` overrides — remove `sm:min-h-[36px|38px]` shrinking on landscape phones!).
- Compact player cards for 13–20 players keep **`min-h-[48px]`** (never below `44px`) and scroll internally instead of shrinking tap zones.
- Audio deck range sliders (`D-03` & `D-04`): separate `<label>` elements for checkbox vs. slider so tapping near a slider NEVER accidentally toggles Mute/Enable; give sliders `min-h-[44px]` touch hit box.

### B. Drag-and-Drop Accessibility (WCAG 2.2 SC 2.5.7 Dragging Movements)
- **Strict Parity:** Every drag-and-drop skill card MUST offer an identical **single-pointer tap-to-select** AND **keyboard** workflow (`Tab` → `Enter`/`Space` on skill card → `Arrow`/Tab to player → `Enter`/`Space` → Confirm).
- **Non-color state cues:** Eligible targets use **both** border brightness **and** dashed/corner marker; locked/ineligible targets use `Lock` icon + reduced opacity; confirmed targets use `Check` icon; eliminated players use `Skull` + line-through.
- **Screen-reader announcements (`aria-live="polite"`):** Announce:
  - Card armed (`"Night Inquiry selected. Choose a living guest."`)
  - Target staged (`"Alex selected for Night Inquiry. Activate Confirm Action to record."`)
  - Action confirmed / updated / passed (`"Target updated to Alex"`, `"Night action passed — final for tonight"`)
  - Timer threshold cues (`"10 seconds remaining"` — once, not every tick!)
  - Phase changes (`"Nightfall"`, `"Voting open"`)

### C. Modal & Overlay Focus Management (Closes `D-06`)
- `ChatBottomSheet`, `PrivateRoleOverlay`, `PlayerDetailOverlay`, and `AudioMenuSheet`:
  - `role="dialog"` + `aria-modal="true"` + descriptive `aria-labelledby`.
  - Trap `Tab` focus inside open sheet; close on `Escape` or backdrop tap.
  - Restore focus to the triggering `BottomGameDock` / player card button upon close.
  - Background shell receives `inert` (or `aria-hidden="true"`) while a modal overlay is open.

### D. Privacy Safeguards (Non-Negotiable)
- `PrivateRoleOverlay` MUST reset `isRoleRevealed = false` on: close button, backdrop tap, `Escape`, phase transition (`VOTING`, `ROLE_BRIEFING`), and `document.hidden` (`visibilitychange`).
- While concealed, **zero** secret role text, faction, fellow Imposters, or Executioner mark may exist in the DOM (`PrivateRoleCard.tsx:243-252` pattern preserved).
- Shared Display Mode renders zero private overlays, prompts, or ally cues.

### E. Screen-Reader & Physical Device Testing Status
- VoiceOver (iOS Safari), TalkBack (Android Chrome), focus trap traversal, virtual keyboard overlap (`visualViewport`), and `44px` thumb-reach checks are **`NOT RUN`** (no browser/device automation available in this sandbox).
