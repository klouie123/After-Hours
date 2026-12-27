# AFTER HOURS — Narrator Completion Report (Phase 2)

## 1. Overview of Narrator Infrastructure
AFTER HOURS features a dual-narrator architecture:
1. **Human Narrator (Default):** Pre-recorded human studio performances (`public/audio/{en,fil}/`).
2. **AI Narrator (Charon):** Gemini TTS voice model (`gemini-3.8-flash-tts`), configured with the `Charon` voice anchor (mature male baritone, calm psychological thriller delivery).

Captions always serve as the visual baseline and synchronized fallback for any pending voice line.

---

## 2. Voice Lines Inventory & Progress

### Summary Matrix
| Category | Total Scripted Keys | English (EN) | Filipino (FIL) | Total Audio Clips | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Human Narrator** | 23 | 16 / 23 | 16 / 23 | 32 / 46 | 32 Ready (Untouched) |
| **AI Charon Narrator** | 23 | 17 / 23 | 16 / 23 | 33 / 46 | 33 Ready (Archive & Runtime Verified), 13 Pending Quota |

### AI Narrator Ready vs. Pending Status
#### Completed & Archived (33 clips — 13 added in Phase 2)
- **English (17):** `lobby_welcome`, `role_assignment`, `role_briefing`, `night_intro_0`, `night_intro_1`, `night_intro_2`, `night_whisper_0`, `night_whisper_1`, `night_whisper_2`, `night_whisper_3`, `night_whisper_4`, `morning_peaceful`, `morning_deaths`, `morning_key_crew_loss`, `discussion_start`, `voting_start`, `execution_tie`.
- **Filipino (16):** `lobby_welcome`, `role_assignment`, `role_briefing`, `night_intro_0`, `night_intro_1`, `night_intro_2`, `night_whisper_0`, `night_whisper_1`, `night_whisper_2`, `night_whisper_3`, `night_whisper_4`, `morning_peaceful`, `morning_deaths`, `morning_key_crew_loss`, `discussion_start`, `voting_start`.

#### Pending Generation (13 clips — blocked by Gemini Free-Tier daily quota)
- **English (6):** `execution_none`, `execution_eliminated`, `pause_cue`, `game_over_crew`, `game_over_imposter`, `game_over_none`.
- **Filipino (7):** `execution_tie`, `execution_none`, `execution_eliminated`, `pause_cue`, `game_over_crew`, `game_over_imposter`, `game_over_none`.

---

## 3. Playback, Test Voice & QA Notes
- **No Cross-Voice Leaks:** Selecting AI Narrator will **never** silently play Human Narrator recordings if an AI line is missing.
- **Graceful Captions Fallback:** When a line is pending for the chosen voice source and language, the audio engine stays silent and displays synchronized captions.
- **Language Purity:** English requests route exclusively to English assets; Filipino requests route exclusively to Filipino assets.
- **Test Voice Preview:** `CinematicNarrator.tsx` calls `audioEngine.playSampleVoice()`, which resolves `lobby_welcome` strictly in the selected language and voice source.
- **QA Disclosure:** Technical checks (`ffprobe`, full `ffmpeg` decode, `volumedetect`, SHA-256 mirror parity) passed for all 33 AI clips. Direct human listening and speech-to-text transcript review remain open before final perceptual sign-off.

---

## 4. Safe Generation Resume Instructions
Generation paused cleanly on `fil/execution_tie` after hitting the Gemini Free-Tier quota (`429`, limit: 10 requests/day on `gemini-3.8-flash-tts`, retry in ~23h31m or upgrade at `https://aistudio.google.com/rate-limit`).

Once quota resets or tier is upgraded, resume without `--force`:
```bash
npx tsx scripts/generateNarratorAudio.ts --only execution_tie
npx tsx scripts/generateNarratorAudio.ts
```
The script skips existing MP3 files in `archive/narrator/ai-charon/`, mirrors new recordings to `public/audio-ai/`, and validates outputs with `ffprobe`.
