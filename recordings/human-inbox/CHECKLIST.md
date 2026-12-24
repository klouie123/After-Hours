# Human Narrator 46-Clip Recording Checklist

Derived directly from `AUDIO_ASSET_MANIFEST` in `src/services/audioRegistry.ts` (**23 manifest keys × 2 locales = 46 clips**).

## Status & Approval Rules
- **Valid Tracking States:** `NOT_RECORDED`, `RECEIVED`, `QA_PENDING`, `APPROVED`, `REJECTED`
- **Baseline State:** All **46** human recording entries begin at **`NOT_RECORDED`**. Do **not** mark any human clip `APPROVED` or ready merely because a filename exists or because an archived AI clip is currently active in `public/audio/`.
- **Active AI Reference Column:** The `Active AI Baseline (public/audio)` column records whether an archived Gemini Charon MP3 currently sits in `public/audio/` (`8/46`). That column is informational only and does **not** affect human recording status.
- **Summary:**
  - Total human clips tracked: **46** (`23` EN, `23` FIL)
  - `NOT_RECORDED`: **46** | `RECEIVED`: **0** | `QA_PENDING`: **0** | `APPROVED`: **0** | `REJECTED`: **0**

---

## Master 46-Clip Checklist

| # | Audio Key | Locale | Expected Filename | Recording Status | Duration | File Size | QA Notes | Approval Status | Active AI Baseline (`public/audio`) |
|---:|---|---|---|---|---|---|---|---|---|
| 1 | `lobby_welcome` | `en` | `recordings/human-inbox/en/lobby_welcome.mp3` | `NOT_RECORDED` | — | — | Max 9s (`human_signature`) · Deep, mature, masculine baritone; calm and welcoming. | `NOT_RECORDED` | AI Charon active (`7.78s`, 78,151 B) |
| 2 | `lobby_welcome` | `fil` | `recordings/human-inbox/fil/lobby_welcome.mp3` | `NOT_RECORDED` | — | — | Max 9s (`human_signature`) · Deep, mature, masculine baritone; calm and welcoming. | `NOT_RECORDED` | AI Charon active (`12.02s`, 120,470 B) |
| 3 | `role_assignment` | `en` | `recordings/human-inbox/en/role_assignment.mp3` | `NOT_RECORDED` | — | — | Max 12s (`human_signature`) · Hushed, deliberate, unsettling intimacy. | `NOT_RECORDED` | AI Charon active (`9.09s`, 91,212 B) |
| 4 | `role_assignment` | `fil` | `recordings/human-inbox/fil/role_assignment.mp3` | `NOT_RECORDED` | — | — | Max 12s (`human_signature`) · Hushed, deliberate, unsettling intimacy. | `NOT_RECORDED` | AI Charon active (`11.86s`, 118,902 B) |
| 5 | `role_briefing` | `en` | `recordings/human-inbox/en/role_briefing.mp3` | `NOT_RECORDED` | — | — | Max 11s (`human_signature`) · Low, measured, close-mic reassurance. | `NOT_RECORDED` | AI Charon active (`10.24s`, 102,706 B) |
| 6 | `role_briefing` | `fil` | `recordings/human-inbox/fil/role_briefing.mp3` | `NOT_RECORDED` | — | — | Max 11s (`human_signature`) · Low, measured, close-mic reassurance. | `NOT_RECORDED` | None (captions fallback) |
| 7 | `night_intro_0` | `en` | `recordings/human-inbox/en/night_intro_0.mp3` | `NOT_RECORDED` | — | — | Max 18s (`human_signature`) · Calm, controlled dread; unhurried pauses. | `NOT_RECORDED` | AI Charon active (`11.91s`, 119,425 B) |
| 8 | `night_intro_0` | `fil` | `recordings/human-inbox/fil/night_intro_0.mp3` | `NOT_RECORDED` | — | — | Max 18s (`human_signature`) · Calm, controlled dread; unhurried pauses. | `NOT_RECORDED` | AI Charon active (`17.03s`, 170,625 B) |
| 9 | `night_intro_1` | `en` | `recordings/human-inbox/en/night_intro_1.mp3` | `NOT_RECORDED` | — | — | Max 13s (`pregenerated_supporting`) · Consistent deep baritone; measured cadence. | `NOT_RECORDED` | None (captions fallback) |
| 10 | `night_intro_1` | `fil` | `recordings/human-inbox/fil/night_intro_1.mp3` | `NOT_RECORDED` | — | — | Max 13s (`pregenerated_supporting`) · Consistent deep baritone; measured cadence. | `NOT_RECORDED` | AI Charon active (`12.33s`, 123,604 B) |
| 11 | `night_intro_2` | `en` | `recordings/human-inbox/en/night_intro_2.mp3` | `NOT_RECORDED` | — | — | Max 12s (`pregenerated_supporting`) · Consistent deep baritone; cold stillness. | `NOT_RECORDED` | None (captions fallback) |
| 12 | `night_intro_2` | `fil` | `recordings/human-inbox/fil/night_intro_2.mp3` | `NOT_RECORDED` | — | — | Max 12s (`pregenerated_supporting`) · Consistent deep baritone; cold stillness. | `NOT_RECORDED` | None (captions fallback) |
| 13 | `night_whisper_0` | `en` | `recordings/human-inbox/en/night_whisper_0.mp3` | `NOT_RECORDED` | — | — | Max 7s (`pregenerated_supporting`) · Soft, neutral; never leaks roles. | `NOT_RECORDED` | None (captions fallback) |
| 14 | `night_whisper_0` | `fil` | `recordings/human-inbox/fil/night_whisper_0.mp3` | `NOT_RECORDED` | — | — | Max 7s (`pregenerated_supporting`) · Soft, neutral; never leaks roles. | `NOT_RECORDED` | None (captions fallback) |
| 15 | `night_whisper_1` | `en` | `recordings/human-inbox/en/night_whisper_1.mp3` | `NOT_RECORDED` | — | — | Max 7s (`pregenerated_supporting`) · Soft, neutral; patient pacing. | `NOT_RECORDED` | None (captions fallback) |
| 16 | `night_whisper_1` | `fil` | `recordings/human-inbox/fil/night_whisper_1.mp3` | `NOT_RECORDED` | — | — | Max 7s (`pregenerated_supporting`) · Soft, neutral; patient pacing. | `NOT_RECORDED` | None (captions fallback) |
| 17 | `night_whisper_2` | `en` | `recordings/human-inbox/en/night_whisper_2.mp3` | `NOT_RECORDED` | — | — | Max 7s (`pregenerated_supporting`) · Soft, neutral; subtle tension. | `NOT_RECORDED` | None (captions fallback) |
| 18 | `night_whisper_2` | `fil` | `recordings/human-inbox/fil/night_whisper_2.mp3` | `NOT_RECORDED` | — | — | Max 7s (`pregenerated_supporting`) · Soft, neutral; subtle tension. | `NOT_RECORDED` | None (captions fallback) |
| 19 | `night_whisper_3` | `en` | `recordings/human-inbox/en/night_whisper_3.mp3` | `NOT_RECORDED` | — | — | Max 7s (`pregenerated_supporting`) · Soft, neutral; restrained warning. | `NOT_RECORDED` | None (captions fallback) |
| 20 | `night_whisper_3` | `fil` | `recordings/human-inbox/fil/night_whisper_3.mp3` | `NOT_RECORDED` | — | — | Max 7s (`pregenerated_supporting`) · Soft, neutral; restrained warning. | `NOT_RECORDED` | None (captions fallback) |
| 21 | `night_whisper_4` | `en` | `recordings/human-inbox/en/night_whisper_4.mp3` | `NOT_RECORDED` | — | — | Max 7s (`pregenerated_supporting`) · Soft, neutral; echoing stillness. | `NOT_RECORDED` | None (captions fallback) |
| 22 | `night_whisper_4` | `fil` | `recordings/human-inbox/fil/night_whisper_4.mp3` | `NOT_RECORDED` | — | — | Max 7s (`pregenerated_supporting`) · Soft, neutral; echoing stillness. | `NOT_RECORDED` | None (captions fallback) |
| 23 | `morning_peaceful` | `en` | `recordings/human-inbox/en/morning_peaceful.mp3` | `NOT_RECORDED` | — | — | Max 9s (`human_signature`) · Controlled relief with lingering unease. | `NOT_RECORDED` | None (captions fallback) |
| 24 | `morning_peaceful` | `fil` | `recordings/human-inbox/fil/morning_peaceful.mp3` | `NOT_RECORDED` | — | — | Max 9s (`human_signature`) · Controlled relief with lingering unease. | `NOT_RECORDED` | None (captions fallback) |
| 25 | `morning_deaths` | `en` | `recordings/human-inbox/en/morning_deaths.mp3` | `NOT_RECORDED` | — | — | Max 8s (`human_signature`) · Somber, flat, composed. | `NOT_RECORDED` | None (captions fallback) |
| 26 | `morning_deaths` | `fil` | `recordings/human-inbox/fil/morning_deaths.mp3` | `NOT_RECORDED` | — | — | Max 8s (`human_signature`) · Somber, flat, composed. | `NOT_RECORDED` | None (captions fallback) |
| 27 | `morning_key_crew_loss` | `en` | `recordings/human-inbox/en/morning_key_crew_loss.mp3` | `NOT_RECORDED` | — | — | Max 11s (`human_signature`) · Heavy, understated gravity — never reveals exact role. | `NOT_RECORDED` | None (captions fallback) |
| 28 | `morning_key_crew_loss` | `fil` | `recordings/human-inbox/fil/morning_key_crew_loss.mp3` | `NOT_RECORDED` | — | — | Max 11s (`human_signature`) · Heavy, understated gravity — never reveals exact role. | `NOT_RECORDED` | None (captions fallback) |
| 29 | `discussion_start` | `en` | `recordings/human-inbox/en/discussion_start.mp3` | `NOT_RECORDED` | — | — | Max 8s (`pregenerated_supporting`) · Cool, observant invitation. | `NOT_RECORDED` | None (captions fallback) |
| 30 | `discussion_start` | `fil` | `recordings/human-inbox/fil/discussion_start.mp3` | `NOT_RECORDED` | — | — | Max 8s (`pregenerated_supporting`) · Cool, observant invitation. | `NOT_RECORDED` | None (captions fallback) |
| 31 | `voting_start` | `en` | `recordings/human-inbox/en/voting_start.mp3` | `NOT_RECORDED` | — | — | Max 9s (`human_signature`) · Focused, taut, unmistakable finality. | `NOT_RECORDED` | None (captions fallback) |
| 32 | `voting_start` | `fil` | `recordings/human-inbox/fil/voting_start.mp3` | `NOT_RECORDED` | — | — | Max 9s (`human_signature`) · Focused, taut, unmistakable finality. | `NOT_RECORDED` | None (captions fallback) |
| 33 | `execution_tie` | `en` | `recordings/human-inbox/en/execution_tie.mp3` | `NOT_RECORDED` | — | — | Max 8s (`pregenerated_supporting`) · Dry, lingering ambiguity. | `NOT_RECORDED` | None (captions fallback) |
| 34 | `execution_tie` | `fil` | `recordings/human-inbox/fil/execution_tie.mp3` | `NOT_RECORDED` | — | — | Max 8s (`pregenerated_supporting`) · Dry, lingering ambiguity. | `NOT_RECORDED` | None (captions fallback) |
| 35 | `execution_none` | `en` | `recordings/human-inbox/en/execution_none.mp3` | `NOT_RECORDED` | — | — | Max 8s (`pregenerated_supporting`) · Quiet, restrained. | `NOT_RECORDED` | None (captions fallback) |
| 36 | `execution_none` | `fil` | `recordings/human-inbox/fil/execution_none.mp3` | `NOT_RECORDED` | — | — | Max 8s (`pregenerated_supporting`) · Quiet, restrained. | `NOT_RECORDED` | None (captions fallback) |
| 37 | `execution_eliminated` | `en` | `recordings/human-inbox/en/execution_eliminated.mp3` | `NOT_RECORDED` | — | — | Max 7s (`human_signature`) · Final, calm, sober. | `NOT_RECORDED` | None (captions fallback) |
| 38 | `execution_eliminated` | `fil` | `recordings/human-inbox/fil/execution_eliminated.mp3` | `NOT_RECORDED` | — | — | Max 7s (`human_signature`) · Final, calm, sober. | `NOT_RECORDED` | None (captions fallback) |
| 39 | `pause_cue` | `en` | `recordings/human-inbox/en/pause_cue.mp3` | `NOT_RECORDED` | — | — | Max 6s (`pregenerated_supporting`) · Warm, calm, neutral suspension. | `NOT_RECORDED` | None (captions fallback) |
| 40 | `pause_cue` | `fil` | `recordings/human-inbox/fil/pause_cue.mp3` | `NOT_RECORDED` | — | — | Max 6s (`pregenerated_supporting`) · Warm, calm, neutral suspension. | `NOT_RECORDED` | None (captions fallback) |
| 41 | `game_over_crew` | `en` | `recordings/human-inbox/en/game_over_crew.mp3` | `NOT_RECORDED` | — | — | Max 9s (`human_signature`) · Measured closure, faint warmth. | `NOT_RECORDED` | None (captions fallback) |
| 42 | `game_over_crew` | `fil` | `recordings/human-inbox/fil/game_over_crew.mp3` | `NOT_RECORDED` | — | — | Max 9s (`human_signature`) · Measured closure, faint warmth. | `NOT_RECORDED` | None (captions fallback) |
| 43 | `game_over_imposter` | `en` | `recordings/human-inbox/en/game_over_imposter.mp3` | `NOT_RECORDED` | — | — | Max 9s (`human_signature`) · Cold, dark satisfaction, restrained. | `NOT_RECORDED` | None (captions fallback) |
| 44 | `game_over_imposter` | `fil` | `recordings/human-inbox/fil/game_over_imposter.mp3` | `NOT_RECORDED` | — | — | Max 9s (`human_signature`) · Cold, dark satisfaction, restrained. | `NOT_RECORDED` | None (captions fallback) |
| 45 | `game_over_none` | `en` | `recordings/human-inbox/en/game_over_none.mp3` | `NOT_RECORDED` | — | — | Max 8s (`pregenerated_supporting`) · Neutral, solemn closure. | `NOT_RECORDED` | None (captions fallback) |
| 46 | `game_over_none` | `fil` | `recordings/human-inbox/fil/game_over_none.mp3` | `NOT_RECORDED` | — | — | Max 8s (`pregenerated_supporting`) · Neutral, solemn closure. | `NOT_RECORDED` | None (captions fallback) |
