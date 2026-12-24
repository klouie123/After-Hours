# AFTER HOURS — Narrator Audio Asset Manifest & Production Notes

**Honesty Status:** Zero voice recordings are currently bundled in `public/audio/`. Every entry in `src/services/audioRegistry.ts` is marked `status: 'pending_recording'`. The runtime `AfterHoursAudioEngine` gracefully falls back to synchronized English/Filipino text captions with adaptive procedural Web Audio ambience and restrained SFX until verified recordings are supplied and flipped to `status: 'ready'`.

## Voice Direction
- **Personality:** Psychological thriller — calm, controlled, confident, unsettling delivery.
- **Voice Profile:** One consistent deep, mature, masculine narrator across both English and Filipino.
- **Localization:** Natural Filipino (Tagalog), not literal word-for-word translation.
- **Prohibited:** No live AI voice generation during matches, no frontend API keys/secrets, no robotic browser `speechSynthesis` TTS fallback.

## Target File Format & Mobile Optimization
- Container/codec: Mono MP3 (`64–96 kbps`, `44.1 kHz`) or Opus/WebM (`32–48 kbps`) normalized to `-16 LUFS` integrated loudness.
- Directory layout:
  - `public/audio/en/<audioKey>.mp3`
  - `public/audio/fil/<audioKey>.mp3`
- Target file size: keep clips under ~120 KB each for rapid mobile loading.

## Recording Tiers & Required Assets

### Tier 1 — Human-Recorded Signature Narration (`human_signature`)
1. `lobby_welcome` (max 8s) — Opening line when guests enter.
2. `role_assignment` (max 7s) — Played as envelopes seal.
3. `role_briefing` (max 8s) — Low, measured reassurance entering Role Briefing.
4. `night_intro_0` (max 10s) — Signature Night 1 opener.
5. `morning_peaceful` (max 9s) — Zero deaths overnight.
6. `morning_deaths` (max 8s) — Standard night casualty announcement.
7. `morning_key_crew_loss` (max 11s) — Direct Assassin kill of significant Crew role (never leaks exact role).
8. `voting_start` (max 9s) — Opens untimed immutable ballot.
9. `execution_eliminated` (max 7s) — Player removed by council vote.
10. `game_over_crew` (max 9s) — Crew victory ending.
11. `game_over_imposter` (max 9s) — Imposter victory ending.

### Tier 2 — Reviewed Pre-Generated Supporting Recordings (`pregenerated_supporting`)
1. `night_intro_1`, `night_intro_2` (max 9s each) — Alternate night intro variants.
2. `night_whisper_0` .. `night_whisper_4` (max 7s each) — Neutral night whispers (must never leak roles or queue info).
3. `discussion_start` (max 8s) — Opens timed council discussion.
4. `execution_tie`, `execution_none` (max 8s each) — Non-elimination verdicts.
5. `pause_cue` (max 6s) — Match paused.
6. `game_over_none` (max 8s) — Host-ended or draw conclusion.

## Phase Atmosphere Matrix (Implemented in `PHASE_ATMOSPHERE`)
- **Lobby:** Nearly silent welcoming bed.
- **Role Briefing:** Quiet and intimate.
- **Night:** Deep atmospheric neutral drone.
- **Morning:** Ambience fades down as light returns.
- **Discussion:** Nearly silent so voices lead the table.
- **Voting:** Subtle tension builds without a countdown rush.
- **Execution:** Short restrained impact and stillness.
- **Victory / Defeat:** Distinct ending atmosphere.

## Licensing & Review Checklist (Before Flipping to `ready`)
- [ ] Written commercial/distribution license or talent buyout signed for human narrator (EN & FIL).
- [ ] Voice consent & terms verified for any reviewed pre-generated supporting lines.
- [ ] Filipino scripts reviewed by a native speaker for natural phrasing and tone.
- [ ] All night whisper recordings verified role-neutral.
- [ ] Files encoded, loudness-normalized (`-16 LUFS`), placed in `public/audio/{en,fil}/`, and updated to `status: 'ready'` in `src/services/audioRegistry.ts`.
