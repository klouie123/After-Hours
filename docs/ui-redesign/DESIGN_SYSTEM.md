# AFTER HOURS — Midnight Pixel Design System (Phase 2)

> Balanced Hybrid Pixel-Art + Retro Terminal aesthetic for a dark 2D gothic mystery social deduction game. Mobile-first, high-contrast, readable, and respectful of reduced motion.

---

## 1. Visual Direction & Principles
- **Identity:** Dark gothic manor mystery told through crisp 16-bit pixel-art scene backdrops and restrained vintage terminal UI framing.
- **Retro Intensity:** **Balanced** — pixel-art scenes, stepped/beveled panel corners, monospace terminal metadata, and pixel headings for *short* titles only; crisp modern sans-serif for all readable body prose, descriptions, chat, and player names.
- **Explicit Restraint (Anti-Clutter):**
  - No heavy CRT scanlines, phosphor blur, chromatic aberration, or screen flicker.
  - No neon magenta/cyan glow or generic glassmorphism.
  - No rounded-2xl SaaS card soup or thick left-border accent strips (`border-l-4`).
  - No decorative pulsing dots or emoji-as-UI-icons.
  - Color is never the sole indicator of faction, status, selection, or error.

---

## 2. Color Tokens (WCAG AA Checked on Dark Surfaces)

| Token | CSS Variable | Hex | Role & Contrast Note |
| --- | --- | --- | --- |
| **Midnight Canvas** | `--color-mp-bg` | `#17191F` | Primary page background (60% canvas). Deep gothic charcoal-blue. |
| **Midnight Deep** | `--color-mp-bg-deep` | `#101217` | Header/footer wells, recessed inputs, backdrop scrim anchors. |
| **Slate Panel** | `--color-mp-panel` | `#292A31` | Primary structural cards/panels (30% surfaces). |
| **Secondary Surface** | `--color-mp-surface` | `#34343D` | Interactive tiles, hover states, nested wells, segmented bars. |
| **Stepped Border** | `--color-mp-border` | `#464652` | Hairline outer frame (`1px solid`), clear edge separation. |
| **Border Strong** | `--color-mp-border-strong` | `#636373` | Hover / emphasized neutral border. |
| **Parchment Text** | `--color-mp-text` | `#E8D9B7` | Primary readable text & headings. ~10.8:1 on `#17191F`, ~8.6:1 on `#292A31`. |
| **Warm Ivory** | `--color-mp-ivory` | `#F4ECDA` | High-emphasis titles & active input text. ~12.9:1 on `#17191F`. |
| **Muted Text** | `--color-mp-muted` | `#A9A9B1` | Secondary labels, descriptions, inactive tabs. ~7.5:1 on `#17191F`, ~5.8:1 on `#292A31`, ~4.9:1 on `#34343D`. |
| **Dim Text** | `--color-mp-dim` | `#94949F` | Tertiary metadata, timestamps, placeholders (adjusted above AA threshold on `#17191F`/`#292A31` — ~5.8:1 / ~4.6:1). |
| **Brass Accent** | `--color-mp-brass` | `#B58A4A` | Primary action fill, active borders, stepped highlights (10% accent). |
| **Brass Bright** | `--color-mp-brass-bright` | `#D7B273` | Brass text/icons on dark slate (~7.1:1 on `#292A31`). Dark `#101217` text on `#B58A4A` fill (~6.0:1). |
| **Crimson Danger** | `--color-mp-crimson` | `#8F353B` | Destructive CTA fill, Imposter faction borders, sealed vote confirm. |
| **Crimson Text** | `--color-mp-crimson-text` | `#EE8C93` | Readable crimson text on dark surfaces (~5.9:1 on `#292A31`, ~7.4:1 on `#17191F`). |
| **Success Green** | `--color-mp-success` | `#5F9E78` | Ready / connected / confirmed accent border. Text variant `--color-mp-success-text`: `#8ED0A6` (~7.8:1 on `#292A31`). |
| **Info Blue** | `--color-mp-info` | `#5E86B0` | Informational / Crew / untimed cues. Text variant `--color-mp-info-text`: `#95BCE5` (~6.8:1 on `#292A31`). |

---

## 3. Typography (3-Role System)

1. **Pixel Display (`--font-pixel`)**: `"Silkscreen", "Press Start 2P", ui-monospace, monospace`
   - **Used strictly for:** Brand wordmark (`AFTER HOURS`), short phase labels, small terminal headers, compact status tags, and short button/section kickers.
   - **Never used for:** Paragraphs, role descriptions, chat messages, player names, or long localized captions.
2. **Narrative Serif / Classic Adventure Heading (`--font-serif`)**: `"Cormorant Garamond", Georgia, serif`
   - **Used selectively for:** Dramatic hero tagline, narrator chapter title, and victory/execution titles so the gothic mystery tone stays sharp and atmospheric.
3. **Readable Body (`--font-sans`)**: `"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif`
   - **Used for:** Player names, role descriptions, ability instructions, chat feed, settings descriptions, and form inputs (`16px` on mobile inputs to prevent iOS auto-zoom).
4. **Terminal Monospace (`--font-mono`)**: `"IBM Plex Mono", ui-monospace, SFMono-Regular, monospace`
   - **Used for:** Room codes, countdown timers (`tabular-nums`), counts (`6/20`), timestamps, audio library tallies, and metadata labels.

*Font loading note:* `Silkscreen` (weights 400, 700) is lightweight and added to the existing Google Fonts link in `index.html` alongside `Cormorant Garamond`, `Plus Jakarta Sans`, and `IBM Plex Mono`, with crisp local monospace fallbacks so offline/blocked environments degrade gracefully.

---

## 4. Pixel Framing, Borders & Depth Primitives
- **Corner Radius:** Crisp retro geometry (`2px` default, `4px` on larger outer stage frames). No pill capsules (`rounded-full` restricted strictly to tiny icon circles where appropriate or eliminated in favor of square framed emblem tiles).
- **Stepped Panel (`mp-panel` / `mp-panel-brass` / `mp-panel-crimson` / `mp-panel-deep`):**
  - Solid `#292A31` (or `#34343D`) surface with crisp `2px` outer border and subtle `inset` top highlight + bottom shadow (`box-shadow: inset 0 2px 0 rgba(232,217,183,0.06), inset 0 -2px 0 rgba(16,18,23,0.45), 0 4px 0 rgba(10,11,15,0.45)`) for tactile 2D adventure-game cartridge depth without heavy blur.
- **Stepped Button (`mp-btn-*`):**
  - Tactile 2px bottom bevel shadow that translates `1px` down on `:active` (compositor-only `transform`).
  - Minimum `44px` height on mobile touch targets.
- **Subtle Pixel Grain / Vignette (Non-Obstructive):**
  - Light `4px × 4px` dither grid at `2.5%` opacity over scene images only—never over body text.
  - Pixel artwork rendered with `image-rendering: pixelated` on low-res accents or crisp `object-cover` on high-res pixel illustrations.
- **Focus Ring:**
  - Global `:focus-visible` outline: `2px solid #D7B273; outline-offset: 2px;`.

---

## 5. Motion & Reduced Motion
- Routine feedback (`hover`, `active`, selection): `<= 160ms`.
- Phase & narrator entrance transitions: `<= 300ms` compositor-only (`transform`, `opacity`).
- `@media (prefers-reduced-motion: reduce)` collapses all durations/animations to `0.01ms`.
- Zero flashing, flickering, or animation timers substituting for game-state deadlines.

---

## 6. Responsive Layout Rules
- **Minimum Width:** `320px` with zero horizontal scrolling.
- **Primary Mobile Target:** `320px`, `360px`, `390px`, `412px` (portrait + short landscape `max-height: 520px`).
- **Tablet & Desktop:** `768px` (2-col grid `md:grid-cols-12`) and `1280px+` (wide game stage `xl:col-span-8` + sticky side rail `xl:col-span-4`).
- **Safe Areas:** `env(safe-area-inset-top/bottom/left/right)` preserved on header, bottom bar, modals, and pages.
- **Sticky Chrome Budget:** Compact top header + mobile bottom nav kept streamlined so the active story/action area dominates the viewport.
- **Touch Targets:** `>= 44×44 CSS px` for all primary and interactive controls on mobile.
