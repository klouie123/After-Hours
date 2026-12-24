# Human Narrator Activation Workflow & Future Alternate Narrator Architecture

**Status:** Documentation only (preparation phase). No runtime audio, UI, or `src/services/audioRegistry.ts` changes are implemented here.

---

## Part 1 — Future Human Narrator Activation Workflow

When human narrator recordings arrive in `recordings/human-inbox/{en,fil}/`, follow these 8 steps before making any clip active in production:

1. **Verify Exact Key & Locale Match**
   - Confirm the staged file path is `recordings/human-inbox/<locale>/<audioKey>.mp3` where `<locale>` is strictly `en` or `fil` and `<audioKey>` exists in `AUDIO_ASSET_MANIFEST` (`src/services/audioRegistry.ts`).
   - Reject invented keys, cross-language reuse, or combined multi-line files.
   - Update checklist status from `NOT_RECORDED` to `RECEIVED`.

2. **Verify Valid Audio File**
   - Confirm file size exceeds `MIN_VALID_AUDIO_BYTES` (`2048` bytes in `src/services/audioRegistry.ts`).
   - Inspect stream headers (`ffprobe`) to confirm valid MPEG-1 Layer III (`mp3`), `44.1 kHz`, `1` channel (mono), `80–128 kbps`, and clean playback in browser/desktop audio decoders.
   - Confirm original unprocessed raw studio takes are archived safely before any mastering pass.
   - Move checklist status to `QA_PENDING`.

3. **Validate Audio Quality, Timing & Loudness**
   - **Duration:** Check against `maxRecommendedSec` for the key in `AUDIO_ASSET_MANIFEST` (review explicitly if slightly longer so phase transitions remain tight).
   - **No Clipping:** Inspect waveform and peak telemetry to confirm zero digital clipping.
   - **Clean Trim & Dry Signal:** Confirm leading/trailing dead air is `< 80 ms` and no background music/ambience/SFX is baked into the recording.
   - **Loudness & True Peak:** Verify integrated loudness targets `-16 LUFS` and true peak `<= -1.0 dBTP`.
   - **Content & Privacy Check:** Verify spoken EN/FIL line matches the canonical script (`src/services/narrationLocalization.ts` / `docs/audio/AUDIO_MANIFEST.md`) and that `night_whisper_*` lines leak zero role information.

4. **Record Human Approval**
   - Record duration, file size, and QA review notes in `recordings/human-inbox/CHECKLIST.md`.
   - Set **Approval Status** to `APPROVED` (or `REJECTED` with specific retake notes if any QA check fails).
   - Only `APPROVED` clips may proceed past this gate.

5. **Confirm Archived AI Backup Before Replacement**
   - If the matching `(locale, audioKey)` currently has an active Gemini Charon file in `public/audio/`, confirm the identical byte-for-byte copy is already preserved in `archive/narrator/ai-charon/{en,fil}/<audioKey>.mp3` and matches its documented SHA-256 hash.

6. **Promote Approved Clip to Active Public Audio**
   - Copy the `APPROVED` mastered file from `recordings/human-inbox/<locale>/<audioKey>.mp3` to `public/audio/<locale>/<audioKey>.mp3`.
   - Do **not** promote `RECEIVED`, `QA_PENDING`, or `REJECTED` clips into `public/audio/`.

7. **Update `src/services/audioRegistry.ts` Readiness**
   - Update `readyLanguages[locale]` (and `status`) for the promoted `<audioKey>` in `AUDIO_ASSET_MANIFEST` **only after** Steps 1–6 pass verification.
   - Keep unrecorded or unapproved `(locale, audioKey)` pairs marked pending (`false` / `'pending_recording'`).

8. **Build & Verify Runtime Output**
   - Run `npm test`, `npm run lint`, and `npm run build` (`vite build` + `esbuild`).
   - Verify `dist/audio/{en,fil}/` contains only promoted active assets and zero files from `archive/` or `recordings/`.
   - Manually audition EN and FIL playback, ambience ducking (`0.35×`), replay dedup, and mute controls on desktop, iOS Safari, and Android Chrome.

### Strict Missing-Clip Fallback Policy
- Any missing, unapproved, or pending human clip **must continue falling back cleanly to synchronized EN/FIL captions + adaptive Web Audio ambience + SFX** (as already enforced by `isAudioEntryReady` in `src/services/audio.ts`).
- The runtime must **never** silently or automatically fall back to archived AI Charon recordings in `archive/narrator/ai-charon/` when a human clip is missing.

---

## Part 2 — Future Alternate Narrator Selector Design (Documentation Only)

> **Not implemented yet.** This section documents the planned opt-in narrator selector for a future implementation phase once human recordings are ready.

### User-Facing Selector Options
- **`Human narrator`** (**Default**) — Uses the human-recorded voice lines under `/audio/{en,fil}/<audioKey>.mp3`. Unrecorded keys fall back to synchronized captions + ambience/SFX.
- **`Gemini Charon`** (**Optional archived alternate**) — Opt-in alternate voice using the preserved `gemini-3.8-flash-tts` (`Charon`) recordings.

### Planned Technical Design (Future Phase)
1. **Preference State (`src/services/audio.ts`):**
   - Extend `AudioPreferences` (persisted in `ah_audio_prefs_v1`) with `narratorVoice: 'human' | 'ai_charon'` defaulting to `'human'`.
2. **Explicit Static Asset Isolation:**
   - Keep `archive/narrator/ai-charon/` strictly non-public as the archival source of truth.
   - Only if the `Gemini Charon` alternate option is later enabled in production, publish its opted-in playable copies under a separate public subdirectory (e.g., `public/audio/ai-charon/{en,fil}/<audioKey>.mp3`) while keeping `public/audio/{en,fil}/<audioKey>.mp3` dedicated to the default `Human narrator`.
3. **Separate Per-Voice Readiness Manifest (`src/services/audioRegistry.ts`):**
   - Track readiness independently per `(narratorVoice, language, audioKey)` so selecting `Human narrator` never falls back to `Gemini Charon`, and selecting `Gemini Charon` plays only clips ready in that voice profile (currently 8/46) and falls back to captions otherwise.
4. **UI Control Placement:**
   - Add a segmented narrator-voice toggle (`Human narrator` | `Gemini Charon`) inside the existing Audio Settings panel alongside Language (`EN` / `FIL`), keeping `Human narrator` selected by default.
   - Re-evaluate sample audition (`playSampleVoice`) and caption fallback strictly for the active `(narratorVoice, language)` pair.
