# AFTER HOURS — Skill Card Interaction Matrix

> **Stage:** Architecture Specification — **PROPOSED** (Zero code changes made).  
> **Date:** 2026-12-25  
> **Core Rule:** Drag-and-drop and tap-to-select are **equal, interchangeable front-ends** to the exact same server-authoritative submission pathway (`App.tsx:onSubmitAction` / `onVote`). Not every card is draggable.

---

## 1. Card Archetypes & Required Display Fields

| Archetype | Visual Border / Accent (`Midnight Pixel`) | Drag-and-Drop? | Tap Interaction | Required Card Content |
| --- | --- | --- | --- | --- |
| **Reusable Active (Targeted)** | Brass `#B58A4A` (Crew/Indep) or Crimson `#8F353B` (Imposter) | **Yes** (drop onto eligible player card) | Tap card → highlight targets → tap player → Confirm | Name, short 1-line effect, target rule, availability badge, selected target name, locked/recharging/skipped state |
| **Limited-Use Active (Targeted)** | Brass `#B58A4A` + pip counter (`◆`) | **Yes** (while charges > 0 & unlocked) | Tap card → highlight targets → tap player → Confirm | Same as above + **remaining charges** (`1/1`, `0/1`) & consumption note |
| **Active (Self / No-Target)** | Brass `#B58A4A` + self icon | **No** (no target to drop on!) | Tap card → Confirm bar (`Confirm Action` / `Skip Tonight`) | Name, effect, remaining charges, availability, confirmed/used/passed state |
| **Passive Ability Indicator** | Steel `#5E86B0` (or Crimson `#8F353B` for Alibi) | **No** | Tap opens **info popover** only | Name, concise rule summary, `Passive` tag (never disabled-looking — clearly "Always Active") |
| **Conditional / Locked Card** | Muted `#464652` with lock/hourglass icon | **No** | Tap opens **info popover** explaining unlock condition | Name, effect, explicit reason locked (`Night 1 Truce`, `Recharging · 1 night`, `No fallen guests yet`, `0 uses left`) |
| **Objective / Progress Card** | Brass `#D7B273` dashed inset | **No** | Tap opens **role/objective sheet** | Short objective line, live status (`Active`, `Completed`, `Target: <name>`), `Night kills do not count` warning where relevant |
| **Skip / Pass Utility Card** | Slate `#34343D` + Ban icon | **No** | Tap → confirm **final** `Skip Tonight` (`skip: true`) | Label `Skip Tonight`, short finality notice (*cannot be undone tonight*) |
| **Daytime Vote Card (Optional)** | Crimson `#B0464E` during `VOTING` | **Yes** *(optional convenience)* or tap player | Tap player → `Seal Final Vote` (or tap `Abstain` chip) | `Untimed`, `Immutable`, vote weight badge (`2×` for Mayor), Imposter Ally warning if applicable |

---

## 2. Complete Card Matrix (All 15 Roles + Instinct Cards)

| Role / Card | Card Name | Archetype | Current / `PROPOSED` | Drag? | Tap? | Info-Only? | Target Filter |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Assassin | **Final Verdict** | Reusable Active (Targeted) | `VERIFIED` (+ N1 Truce badge `PROPOSED`) | Yes (Night 2+) | Yes | Night 1 if locked | `alive_other`, non-Imposter |
| Manipulator | **False Trail** | Reusable Active (Targeted) | `VERIFIED` | Yes | Yes | No | `alive_any` (includes self & allies) |
| Silencer | **Quiet Hour** | Reusable Active (Targeted) | `VERIFIED` | Yes | Yes | No | `alive_other` |
| Accomplice | **Alibi** | Passive Indicator | `VERIFIED` | **No** | Info only | **Yes** | None |
| Accomplice *(opt)* | *Cover Story* | Limited-Use Active (Targeted) | **`PROPOSED`** | Yes (if approved) | Yes | When 0 uses | Living Imposter / self (`TBD`) |
| Detective | **Night Inquiry** | Reusable Active (Targeted) | `VERIFIED` | Yes | Yes | No | `alive_other` |
| Sheriff | **Suspicion Check** | Conditional / Reusable (Cooldown) | `VERIFIED` | Yes (ready nights) | Yes | Recharge nights | `alive_other` |
| Doctor | **Emergency Care** | Reusable Active (No-Repeat) | `VERIFIED` | Yes | Yes | No | `alive_any` minus `lastProtectedTargetId` |
| Bodyguard | **Final Intercept** | Limited-Use Active (Targeted) | `VERIFIED` | Yes (while `1/1`) | Yes | When `0/1` | `alive_other` |
| Tracker | **Hallway Watch** | Reusable Active (Targeted) | `VERIFIED` | Yes | Yes | No | `alive_other` |
| Psychic | **Lingering Echo** | Conditional Limited-Use (Dead) | `VERIFIED` | Yes (dead exists & `1/1`) | Yes | Before death / `0/1` | `dead_any` |
| Mayor | **Decisive Ballot** | Passive Indicator (`2×`) | `VERIFIED` | **No** | Info only | **Yes** | None |
| Guest (`last_witness`) | **Last Witness** | Limited-Use (No-Target) | `VERIFIED` | **No** | Tap → Confirm | When Used | None (`skip: false`) |
| Guest (`self_defense`) | **Self Defense** | Limited-Use (Self) | `VERIFIED` | **No** | Tap → Confirm | When Used | None (`skip: false`) |
| Guest (`observation`) | **Observation** | Limited-Use (Targeted) | `VERIFIED` | Yes (while unused) | Yes | When Used | `alive_other` |
| Guest (`anonymous_tip`) | **Anonymous Tip** | Limited-Use (Targeted + Note) | `VERIFIED` | Yes → opens note input before Confirm | Yes → note input | When Used | `alive_other` + msg (≤180 chars) |
| Joker | **Last Laugh** | Objective Card | `VERIFIED` (card UX `PROPOSED`) | **No** | Info only | **Yes** | None |
| Survivor | **Self-Preservation** | Objective Card | `VERIFIED` (card UX `PROPOSED`) | **No** | Info only | **Yes** | None |
| Survivor *(opt)* | *Lock the Door* | Limited-Use (Self) | **`PROPOSED`** | **No** | Tap → Confirm | When `0/N` | Self (`TBD`) |
| Executioner | **Marked Name** | Objective Card | `VERIFIED` (badge `PROPOSED`) | **No** | Info only (highlights mark!) | **Yes** | Secret mark highlighted on roster |
| All Night Actors | **Skip Tonight** | Utility Action | `VERIFIED` | **No** | Tap → confirm final skip | No | None (`skip: true`) |
| All Living Voters | **Council Vote** | Daytime Ballot | `VERIFIED` | Optional | Yes (primary) | If voted/dead | `alive_other` (or `Abstain` = `null`) |

---

## 3. Card State Machine (Per Card Instance)

```text
  LOCKED (cooldown / Night 1 / no dead target / paused / expired)
  USED (usesRemaining === 0 / instinctCardUsed === true)
  SKIPPED (prompt.skipped === true — FINAL tonight!)
  READY ──(select/drag)──▶ TARGETING ──(drop/tap valid player)──▶ STAGED
    ▲                                                              │
    └────────────────────(cancel / deselect)───────────────────────┘
                                                                   │
                                               (confirm button — or drop-then-confirm!)
                                                                   ▼
                                                              SUBMITTING
                                                                   │
                                                ┌──────────────────┴──────────────────┐
                                                ▼                                     ▼
                                            CONFIRMED                         ERROR (restore STAGED;
                                    (can update target or                     refresh if stale/expired)
                                    Skip Tonight until deadline!)
```

### Mandatory UX Safety Rule: **No Accidental Instant-Send on Drop**
- Dropping a skill card onto a player card **STAGES** the selection (`selectedTargetId = player.id`) and opens/highlights the **Action Confirm Dock** (`Confirm Action` / `Update Target`).
- Exception allowed *only* if explicitly enabled later as a user preference; default MUST require one deliberate confirm tap (especially for `anonymous_tip` text input, `Skip Tonight` finality, and immutable `Seal Final Vote`) so mobile thumb slips never ruin a match!
