# AFTER HOURS — Narrator Completion Report (NARRATOR-COMPLETE-2)

## 1. Overview of Narrator Infrastructure
AFTER HOURS features a dual-narrator architecture:
1. **Human Narrator (Default):** Pre-recorded high-fidelity human studio performances.
2. **AI Narrator (Charon):** Gemini TTS voice model (`gemini-3.8-flash-tts`), configured with the "Charon" voice anchor (mature male baritone, calm psychological thriller delivery).

Captions always serve as the visual baseline and synchronized fallback for any pending voice line.

---

## 2. Voice Lines Inventory & Progress

### Summary Matrix
| Category | Total Scripted Keys | English (EN) | Filipino (FIL) | Total Audio Clips | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Human Narrator** | 23 | 16 / 23 | 16 / 23 | 32 / 46 | 32 Ready (70% coverage) |
| **AI Charon Narrator** | 23 | 10 / 23 | 10 / 23 | 20 / 46 | 20 Ready (Archive & Runtime Verified) |

### AI Narrator Ready vs. Pending Status
#### Completed & Archived (20 clips)
- **English (10):** `lobby_welcome`, `night_intro_0`, `night_intro_1`, `night_intro_2`, `night_whisper_0`, `night_whisper_1`, `night_whisper_2`, `night_whisper_3`, `role_assignment`, `role_briefing`.
- **Filipino (10):** `lobby_welcome`, `night_intro_0`, `night_intro_1`, `night_intro_2`, `night_whisper_0`, `night_whisper_1`, `night_whisper_2`, `night_whisper_3`, `role_assignment`, `role_briefing`.

#### Pending Generation (26 clips)
- **English (13):** `night_whisper_4`, `morning_peaceful`, `morning_deaths`, `morning_key_crew_loss`, `discussion_start`, `voting_start`, `execution_tie`, `execution_none`, `execution_eliminated`, `pause_cue`, `game_over_crew`, `game_over_imposter`, `game_over_none`.
- **Filipino (13):** `night_whisper_4`, `morning_peaceful`, `morning_deaths`, `morning_key_crew_loss`, `discussion_start`, `voting_start`, `execution_tie`, `execution_none`, `execution_eliminated`, `pause_cue`, `game_over_crew`, `game_over_imposter`, `game_over_none`.

---

## 3. Playback & Fallback Mechanics
- **No Cross-Voice Leaks:** Selecting AI Narrator will **never** silently play Human Narrator recordings if an AI line is missing.
- **Graceful Captions Fallback:** When a line is not yet recorded for the chosen voice source and language, the audio engine stays silent and allows synchronized captions to guide the player.
- **Language Purity:** English requests route exclusively to English assets; Filipino requests route exclusively to Filipino assets.

---

## 4. Safe Generation Resume Instructions
To continue generating the remaining AI voice lines without overwriting existing files, run:
```bash
npx tsx scripts/generateNarratorAudio.ts --only night_whisper_4
```
Followed by:
```bash
npx tsx scripts/generateNarratorAudio.ts
```
The script automatically detects existing MP3 files in `archive/narrator/ai-charon/` and skips them (`[skip existing]`). It mirrors new recordings to `public/audio-ai/`, validates their decoding/specs with `ffprobe`, and sleeps 15 seconds between calls to respect rate limits.

