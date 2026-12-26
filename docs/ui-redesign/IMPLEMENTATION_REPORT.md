# AFTER HOURS — Hybrid Retro UI Redesign Implementation Report (Phase 3–4)

> **Design System:** Midnight Pixel (Hybrid 16-bit gothic pixel-art + retro terminal)  
> **Scope:** Presentation layer only (`src/pages/`, `src/components/`, `src/index.css`, `index.html`, `src/services/assets.ts`, `src/assets/images/pixel_*.jpg`).  
> **Status:** Implementation complete; automated tests, TypeScript check, production build, and audio byte-integrity checks passed. Browser viewport automation and physical mobile device checks were **NOT RUN** (no headless browser installed in sandbox).

---

## 1. Visual System & Assets Delivered

- **Typography (`index.html`, `src/index.css`):**
  - Display font: `Silkscreen` (400, 700) with crisp monospace fallback, used strictly for short titles, phase headers, badges, and status tags (never body prose).
  - Body font: Readable sans-serif for role descriptions, chat, instructions, and settings.
  - Monospace font: `IBM Plex Mono` for room codes, timers (`tabular-nums`), and terminal metadata.
- **Midnight Pixel Color Tokens (`src/index.css`):**
  - Midnight background `#17191F`, Slate panel `#292A31`, Secondary surface `#34343D`.
  - Parchment text `#E8D9B7`, Muted text `#A9A9B1` (AA contrast verified in design spec against `#17191F`/`#292A31`/`#34343D`).
  - Brass accent `#B58A4A` (text highlight `#D7B273`), Crimson danger `#8F353B` (text `#EE8C93`), muted green success (`#5F9E78`/`#8ED0A6`), muted blue info (`#5E86B0`/`#95BCE5`).
- **Stepped Frame & Surface Utilities (`src/index.css`):**
  - Sharp 0–2px stepped panels (`.mp-panel*`, `.mp-btn-bevel`, `.mp-frame-notch`), crisp pixel rendering (`.pixel-art`), subtle non-blocking dither overlay (`.film-grain`), and global 2px brass `:focus-visible` outlines.
- **Pixel-Art Scene Assets (`src/assets/images/pixel_*.jpg`, wired in `src/services/assets.ts`):**
  - `pixel_manor_night_1798206995587.jpg` (16:9, 862K)
  - `pixel_morning_fog_1798206995340.jpg` (16:9, 797K)
  - `pixel_voting_hall_1798206995367.jpg` (16:9, 742K)
  - `pixel_paused_hour_1798206993819.jpg` (16:9, 634K)
  - `pixel_game_over_1798206998148.jpg` (16:9, 632K)
  - `pixel_card_back_1798206995574.jpg` (3:4, 548K — framed with `scale-[1.1]` inside inner `overflow-hidden` in `PrivateRoleCard.tsx` to cleanly crop the generated outer rim).
  - All 6 pixel assets were confirmed present in `dist/src/assets/images/` after `npm run build`.

---

## 2. Reusable Presentational Primitives (`src/components/ui/PixelUI.tsx`)

All primitives are strictly stateless presentation components with zero game, timer, audio, or network logic:
- `PixelPanel` (`slate | surface | deep | brass | crimson | info`)
- `PixelSectionHeader` (terminal kicker + display title + optional icon/right slot)
- `PixelButton` (`primary | secondary | danger | ghost`, `sm | md | lg`, `fullWidth`, tactile press bevel, `>= 44px` on `md`/`lg`)
- `StatusTag` (`neutral | brass | crimson | success | info | muted`, icon + text pairing)
- `FactionBadge` (`crew` Shield / `imposter` Flame / `independent` Compass)
- `TerminalReadout` (label + `tabular-nums` monospace value)
- `PixelNotice` (full hairline border + icon banner for info/error/brass/success states)
- `PixelDivider` (stepped hairline section rule)

---

## 3. Files Modified & Created

### New Files
- `src/components/ui/PixelUI.tsx`
- `src/assets/images/pixel_*.jpg` (6 pixel-art illustrations)
- `docs/ui-redesign/BASELINE.md`
- `docs/ui-redesign/UX_AUDIT.md`
- `docs/ui-redesign/DESIGN_SYSTEM.md`
- `docs/ui-redesign/COMPONENT_INVENTORY.md`
- `docs/ui-redesign/IMPLEMENTATION_REPORT.md`
- `docs/ui-redesign/REGRESSION_REPORT.md`

### Updated UI & Configuration Files
- `index.html` — Loaded `Silkscreen` (400, 700), updated `theme-color` and `<body>` base palette to `#17191F` / `#E8D9B7`.
- `src/index.css` — Midnight Pixel tokens, stepped borders, `:focus-visible` outline, pixel dither, preserved all safe-area / landscape / WebKit 3D contracts.
- `src/services/assets.ts` — Mapped `SCENE_IMAGES` to the 6 new pixel-art JPGs.
- `src/components/shared/SceneBackdrop.tsx` — `#17191F` scrim tuning, `pixel-art`, dither overlay, preserved fallback and `referrerPolicy="no-referrer"`.
- `src/components/shared/ErrorBoundary.tsx` — Midnight Pixel recovery frame.
- `src/pages/HomePage.tsx` — Pixel manor hero, 3 pillar panels, faction-filtered Role Registry with `FactionBadge`, accessible Archive modal (`role="dialog"`, `aria-modal="true"`, Escape & backdrop dismiss, `max-h-[85dvh]`).
- `src/pages/CreateRoomPage.tsx` — Framed manor form, 20-emblem square picker (`>= 44px`), AA contrast.
- `src/pages/JoinRoomPage.tsx` — Framed council hall join card, Player / Shared Display segmented tabs, bold terminal room-code input.
- `src/components/lobby/HostSettingsDrawer.tsx` — `HostSettingsPanel` with stepped framing, `44px` controls, `StatusTag` badges.
- `src/components/player/PlayerListPanel.tsx` — Square emblem wells, icon+text status tags (`Ready`/`Not ready`/`Alive`/`Eliminated`/`Host`/`Bot`/`Reconnecting`), `44px` mobile controls, preserved `Private Imposter Roster` & `Imposter Ally · <roleName>`.
- `src/pages/LobbyPage.tsx` — Stepped guest-count readiness meter (`Need X more` / `Ready to start`), `44px` action buttons, QA bot bar, preserved all audio/reconnect contracts.
- `src/components/roles/PrivateRoleCard.tsx` — Pixel tarot card back (edge-cropped), structured dossier layout, preserved WebKit 3D safety (`pointerEvents`, `visibility`, `aria-hidden`, inner `overflow-y-auto`, `inlineMode`, `landscape-compact-role`).
- `src/components/player/NightActionPanel.tsx` — Stepped target selection tiles, `AlertTriangle` low-time warning icon, preserved `Shared Night Countdown`, Confirm vs Skip semantics, and all source-contract strings.
- `src/components/chat/ChatPanel.tsx` — Retro terminal comms tabs and message bubbles, preserved `text-base sm:text-sm` and `enterKeyHint="send"`.
- `src/components/voting/VotingPanel.tsx` — Retro tribunal ballot board with `Untimed` badge, tight `!voteStatus.tallySummary` guard adjacent to sealed counter, `Seal Final Vote` vs `Abstain`, non-blocking `Imposter Ally` warning, framed verdict summary.
- `src/components/pause/PauseOverlay.tsx` — Frozen-clock pixel backdrop, Midnight Pixel `Resume Match`, preserved `lg:grid-cols-12`.
- `src/components/narrator/CinematicNarrator.tsx` — Framed adventure dialogue box, low-time warning icon, retro Audio Deck popover with `44px` controls and EN/FIL mixer, preserved `buildVoiceLibraryStatus`, `getSampleVoiceKey`, single-play audio triggers, and zero `speechSynthesis`/`GEMINI_API_KEY`.
- `src/pages/GamePage.tsx` — Mobile header now shows active phase label, Shared Display retro projection view, Victory dossier with `FactionBadge` & `Won`/`Lost` `StatusTag`, crisp bottom thumb bar with square brass action-waiting marker, preserved all test and lifecycle contracts.
- `src/App.tsx` — Surgical visual update limited strictly to lines 469–548 (boot screen, recovery screen, recovery banner). All WebSocket, auth, reconnect, and idempotency logic untouched.

---

## 4. Audit Findings Resolved

| Finding | Priority | Resolution |
| --- | --- | --- |
| Weak phase signposting on `< 640px` phones | P1 | Active phase label is now displayed in the `GamePage` mobile header with truncation. |
| Sub-44px mobile touch targets | P1 | Upgraded primary interactive buttons, controls, selects, avatar pickers, and Audio Deck actions to `>= 44px`. |
| Muted text contrast below WCAG AA | P1 | Standardized muted copy on `#A9A9B1` and secondary labels on high-contrast parchment/brass tokens over `#17191F`/`#292A31`/`#34343D`. |
| Color-only faction & status cues | P1 | Paired Crew/Imposter/Independent and Ready/Eliminated/Won/Lost states with geometric icons + explicit text labels (`FactionBadge`, `StatusTag`). |
| Missing keyboard focus visibility | P1 | Added global 2px brass `:focus-visible` outline in `src/index.css`. |
| Generic SaaS visual language | P2 | Replaced with 6 cohesive 16-bit gothic pixel-art scenes, `Silkscreen` + `IBM Plex Mono`, stepped borders, and subtle dither. |
| Lobby start readiness clarity | P2 | Added stepped guest-count meter with explicit `Need X more` / `Ready to start` readout. |
| Archive modal Escape/backdrop/dvh | P2 | Added `role="dialog"`, `aria-modal="true"`, Escape & backdrop click close, and `max-h-[85dvh]`. |
| Dense Narrator Audio popover | P2 | Rebuilt as a structured retro Audio Deck with clear Language, Mixer, and Voice Library Status zones and `44px` controls. |
| Mobile bottom nav indicator | P2 | Replaced rounded dot with crisp square brass pixel marker and accessible label. |
| Long Filipino string wrapping | P2 | Applied `flex-wrap`, `min-w-0`, and graceful wrapping across headers, action rows, and ballots. |
| Inconsistent panel borders/radii | P3 | Standardized on Midnight Pixel tokens and `PixelPanel` / `PixelDivider` stepped geometry. |
| Low-time urgency cue | P3 | Paired `<= 10s` countdowns with `AlertTriangle` icon + framed highlight (no flicker). |
| Role card visual hierarchy | P3 | Framed dossier sections (`FACTION`, `ABILITY`, `SPECIAL`, `OBJECTIVE`) with sealed pixel tarot back artwork. |

---

## 5. Non-Blocking Notes & Cleanup Opportunities

1. **Unreferenced legacy JPGs in `src/assets/images/`:** The 6 previous photorealistic JPGs (`hero_manor_night_*.jpg`, `card_back_emblem_*.jpg`, `scene_*.jpg`) remain untouched on disk (~4.6 MB combined). Because `vite.config.ts` copies `src/assets/` to `dist/src/assets/`, they are still copied into the build output even though `src/services/assets.ts` no longer references them. Safe to delete in a separate approved cleanup pass.
2. **Bundle chunk warning:** Vite reports the main JS bundle at `842.55 kB` (`gzip: 243.00 kB`), slightly above the baseline `827.80 kB` due to `PixelUI.tsx` and enhanced component markup. Code-splitting can be considered separately if needed.
3. **Vite `__dirname` notice:** Pre-existing warning from `vite.config.ts:81:40` (untouched per non-negotiable scope rule).
