# Human Narrator Recording Inbox (`recordings/human-inbox/`)

This workspace is the staging inbox for human-recorded **AFTER HOURS** narration in **English (`en`)** and **Filipino (`fil`)**. It lives outside `public/` and is never served directly to game clients or bundled into `dist/`.

See `recordings/human-inbox/CHECKLIST.md` for the full 46-clip tracking matrix and `docs/audio/HUMAN_ACTIVATION_AND_NARRATOR_SELECTOR.md` for the future promotion and narrator-selector design.

---

## Directory Layout & Exact Expected Filenames

Place locale deliveries in:
- `recordings/human-inbox/en/<audioKey>.mp3`
- `recordings/human-inbox/fil/<audioKey>.mp3`

Every filename **must** match one of the **23 exact manifest keys** from `AUDIO_ASSET_MANIFEST` in `src/services/audioRegistry.ts` (46 total clips across `en` and `fil`). Do not invent extra keys or include variable player names/room codes inside recordings.

1. `lobby_welcome.mp3`
2. `role_assignment.mp3`
3. `role_briefing.mp3`
4. `night_intro_0.mp3`
5. `night_intro_1.mp3`
6. `night_intro_2.mp3`
7. `night_whisper_0.mp3`
8. `night_whisper_1.mp3`
9. `night_whisper_2.mp3`
10. `night_whisper_3.mp3`
11. `night_whisper_4.mp3`
12. `morning_peaceful.mp3`
13. `morning_deaths.mp3`
14. `morning_key_crew_loss.mp3`
15. `discussion_start.mp3`
16. `voting_start.mp3`
17. `execution_tie.mp3`
18. `execution_none.mp3`
19. `execution_eliminated.mp3`
20. `pause_cue.mp3`
21. `game_over_crew.mp3`
22. `game_over_imposter.mp3`
23. `game_over_none.mp3`

*(Spoken scripts for each key are documented in `docs/audio/AUDIO_MANIFEST.md` and `src/services/narrationLocalization.ts`.)*

---

## Audio Format, Mastering & Loudness Specifications

- **Supported Raw Intake Formats (before mastering):** Uncompressed `WAV` (preferred, 24-bit, `44.1 kHz` or `48 kHz`), `FLAC`, `AIFF`, or lossless/high-bitrate `M4A`.
- **Preferred Delivery Format (for inbox staging & promotion):**
  - **Codec / Container:** Mono `MP3`
  - **Sample Rate:** `44.1 kHz` (`44100 Hz`)
  - **Bitrate:** `80–128 kbps` CBR (matches mobile download budget; `80 kbps` matches the existing baseline)
- **Preferred Loudness & True Peak Targets:**
  - **Integrated Loudness:** `-16 LUFS`
  - **True Peak:** `<= -1.0 dBTP` (no digital clipping)
  - **Trim Silence:** Leading/trailing dead air trimmed cleanly (`< 80 ms`) so phase transitions stay tight.
  - **Minimum Valid Size:** Exceeds `2,048` bytes (`MIN_VALID_AUDIO_BYTES`).
- **Dry Voice Only (No Background Music or Ambience):**
  - Record clean voice only with **no background music, drones, wind, or sound effects** baked into the file.
  - The in-game Web Audio 3-bus mixer (`src/services/audio.ts`) dynamically layers phase-appropriate ambience and SFX and automatically ducks ambience (`0.35×`) while voice plays.
- **Preserve Unprocessed Raw Recordings:**
  - Retain the original unprocessed raw recordings (e.g., studio WAV takes outside `public/`) until mastering QA and final human approval are complete.

---

## Narrator & Language Rules

- **Separate EN and FIL Recordings:** Record English (`en`) and Filipino (`fil`) lines as separate files in their respective folders (`en/` and `fil/`). Never reuse one language clip for the other locale.
- **Consistent Single Human Narrator Identity:** Both English and Filipino clips should be performed by **one consistent human narrator** so the voice persona remains unified across languages (calm, mature, close-mic psychological thriller tone — never theatrical trailer shouting).
- **Strict Role Neutrality:** Night ambience/whisper clips (`night_whisper_0` through `night_whisper_4`) must remain completely role-neutral.
- **No Auto-Ready Assumption:** Placing a file in `recordings/human-inbox/` does **not** make it live or ready. Clips remain `RECEIVED` / `QA_PENDING` until explicitly `APPROVED`, promoted to `public/audio/`, and marked ready in `src/services/audioRegistry.ts`.
- **Missing Clip Fallback Rule:** Unrecorded or unapproved clips remain silent and fall back cleanly to synchronized EN/FIL captions with ambience and SFX — never automatically falling back to archived Gemini Charon clips.
