# AFTER HOURS — AI Narrator Completion Audit (Phase 2)

## 1. Executive Summary & Inventory Recalculation

This audit establishes the empirical status of the AI Charon narrator voice library following Phase 2 generation.

- **Total Planned AI Audio Recordings:** 46 files (23 narration keys × 2 languages: English and Filipino).
- **Previous Baseline (RELEASE-PREP-1):** 8 files completed (4 EN, 4 FIL), 38 pending.
- **After NARRATOR-COMPLETE-2:** 20 files completed (10 EN, 10 FIL), 26 pending.
- **Newly Generated & Technically Validated in Phase 2:** **13 files** (7 EN, 6 FIL).
- **Current Total Completed & Archived:** **33 files** (17 EN, 16 FIL).
- **Current Total Remaining:** **13 files** (6 EN, 7 FIL).
- **Gemini Free-Tier Quota Status:** Rate limit reached on `fil/execution_tie` (`429 Rate limit exceeded for model gemini-3.8-flash-tts (limit: 10 requests per day on Free Tier). Please retry in 23h31m19s or upgrade your tier at https://aistudio.google.com/rate-limit`). Stopped safely with zero retries and zero corrupted files.
- **Project Integrity:** All 20 previously archived AI recordings and all 32 protected human MP3 files (`public/audio/{en,fil}/`) remain untouched and intact.
- **Runtime Registration:** All 33 completed files are registered in `AI_READY_AUDIO_KEYS` under `src/services/audioRegistry.ts` and mirrored bit-for-bit to `public/audio-ai/`.
- **QA Disclosure:** All 33 AI clips passed automated `ffprobe` container/codec checks (MP3, 44,100 Hz, mono, 80 kbps), full `ffmpeg` decode checks, loudness/headroom checks (`volumedetect`), and archive-to-runtime SHA-256 parity checks. Direct human listening and speech-to-text transcript verification remain recommended before final perceptual sign-off.

---

## 2. Comprehensive 46-File Audit Table

| Language | Narration key | Generated | Archived | Runtime registered | Tech Validated | Status |
| :--- | :--- | :---: | :---: | :---: | :---: | :--- |
| **en** | `lobby_welcome` | YES | YES | YES | YES | Ready (78,151 B, 7.78s) |
| **fil** | `lobby_welcome` | YES | YES | YES | YES | Ready (120,470 B, 12.02s) |
| **en** | `role_assignment` | YES | YES | YES | YES | Ready (91,212 B, 9.09s) |
| **fil** | `role_assignment` | YES | YES | YES | YES | Ready (118,902 B, 11.86s) |
| **en** | `role_briefing` | YES | YES | YES | YES | Ready (102,706 B, 10.24s) |
| **fil** | `role_briefing` | YES | YES | YES | YES | Ready (114,200 B, 11.39s) |
| **en** | `night_intro_0` | YES | YES | YES | YES | Ready (119,425 B, 11.91s) |
| **fil** | `night_intro_0` | YES | YES | YES | YES | Ready (170,625 B, 17.03s) |
| **en** | `night_intro_1` | YES | YES | YES | YES | Ready (133,531 B, 13.32s) |
| **fil** | `night_intro_1` | YES | YES | YES | YES | Ready (123,604 B, 12.33s) |
| **en** | `night_intro_2` | YES | YES | YES | YES | Ready (111,065 B, 11.08s) |
| **fil** | `night_intro_2` | YES | YES | YES | YES | Ready (165,661 B, 16.54s) |
| **en** | `night_whisper_0` | YES | YES | YES | YES | Ready (93,825 B, 9.35s) |
| **fil** | `night_whisper_0` | YES | YES | YES | YES | Ready (95,392 B, 9.51s) |
| **en** | `night_whisper_1` | YES | YES | YES | YES | Ready (107,147 B, 10.68s) |
| **fil** | `night_whisper_1` | YES | YES | YES | YES | Ready (110,021 B, 10.97s) |
| **en** | `night_whisper_2` | YES | YES | YES | YES | Ready (117,596 B, 11.73s) |
| **fil** | `night_whisper_2` | YES | YES | YES | YES | Ready (119,425 B, 11.91s) |
| **en** | `night_whisper_3` | YES | YES | YES | YES | Ready (77,106 B, 7.68s) |
| **fil** | `night_whisper_3` | YES | YES | YES | YES | Ready (86,510 B, 8.62s) |
| **en** | `night_whisper_4` | YES | YES | YES | YES | Ready (86,249 B, 8.59s) — Phase 2 |
| **fil** | `night_whisper_4` | YES | YES | YES | YES | Ready (97,482 B, 9.72s) — Phase 2 |
| **en** | `morning_peaceful` | YES | YES | YES | YES | Ready (103,751 B, 10.34s) — Phase 2 |
| **fil** | `morning_peaceful` | YES | YES | YES | YES | Ready (111,065 B, 11.08s) — Phase 2 |
| **en** | `morning_deaths` | YES | YES | YES | YES | Ready (65,612 B, 6.53s) — Phase 2 |
| **fil** | `morning_deaths` | YES | YES | YES | YES | Ready (57,514 B, 5.72s) — Phase 2 |
| **en** | `morning_key_crew_loss` | YES | YES | YES | YES | Ready (131,180 B, 13.09s) — Phase 2 |
| **fil** | `morning_key_crew_loss` | YES | YES | YES | YES | Ready (137,972 B, 13.77s) — Phase 2 |
| **en** | `discussion_start` | YES | YES | YES | YES | Ready (111,065 B, 11.08s) — Phase 2 |
| **fil** | `discussion_start` | YES | YES | YES | YES | Ready (134,576 B, 13.43s) — Phase 2 |
| **en** | `voting_start` | YES | YES | YES | YES | Ready (114,200 B, 11.39s) — Phase 2 |
| **fil** | `voting_start` | YES | YES | YES | YES | Ready (125,172 B, 12.49s) — Phase 2 |
| **en** | `execution_tie` | YES | YES | YES | YES | Ready (78,674 B, 7.84s) — Phase 2 |
| **fil** | `execution_tie` | NO | NO | NO | NO | Pending Quota |
| **en** | `execution_none` | NO | NO | NO | NO | Pending Quota |
| **fil** | `execution_none` | NO | NO | NO | NO | Pending Quota |
| **en** | `execution_eliminated` | NO | NO | NO | NO | Pending Quota |
| **fil** | `execution_eliminated` | NO | NO | NO | NO | Pending Quota |
| **en** | `pause_cue` | NO | NO | NO | NO | Pending Quota |
| **fil** | `pause_cue` | NO | NO | NO | NO | Pending Quota |
| **en** | `game_over_crew` | NO | NO | NO | NO | Pending Quota |
| **fil** | `game_over_crew` | NO | NO | NO | NO | Pending Quota |
| **en** | `game_over_imposter` | NO | NO | NO | NO | Pending Quota |
| **fil** | `game_over_imposter` | NO | NO | NO | NO | Pending Quota |
| **en** | `game_over_none` | NO | NO | NO | NO | Pending Quota |
| **fil** | `game_over_none` | NO | NO | NO | NO | Pending Quota |

---

## 3. Detailed File Metrics & SHA-256 Verification Results

All 33 archived files under `archive/narrator/ai-charon/` and runtime copies under `public/audio-ai/` passed `ffprobe`, `ffmpeg` decode, `volumedetect` (`mean -19.8 dB` to `-17.5 dB`, `max -1.9 dB` to `-0.8 dB`), and bit-for-bit SHA-256 checks.

### English (en-US) — 17 Files
| File | Size (Bytes) | Duration | Bitrate | Sample Rate | Channels | SHA-256 Checksum |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `lobby_welcome.mp3` | 78,151 | 7.78s | 80 kbps | 44,100 Hz | 1 (Mono) | `74500167f9eba12a1b53fa70dc40f4495f4805a7730b8cef06f87abda6f96dee` |
| `role_assignment.mp3` | 91,212 | 9.09s | 80 kbps | 44,100 Hz | 1 (Mono) | `45ee03276dfbbb7fb65966672f730d5554cc397085f3b59e67c550ff2011a62f` |
| `role_briefing.mp3` | 102,706 | 10.24s | 80 kbps | 44,100 Hz | 1 (Mono) | `07aa669061498b84363682591f68457f18ecb927ac80d60ee3c7a790c455ae60` |
| `night_intro_0.mp3` | 119,425 | 11.91s | 80 kbps | 44,100 Hz | 1 (Mono) | `695f23b7ed0f8b0822ada23b8eb0ae76b422849e52b4ac5bbbf5a5e8feb22a35` |
| `night_intro_1.mp3` | 133,531 | 13.32s | 80 kbps | 44,100 Hz | 1 (Mono) | `0dab12e9728feb3eee3a89207f032c0503df29e71f9a317421088d7dd45a82ea` |
| `night_intro_2.mp3` | 111,065 | 11.08s | 80 kbps | 44,100 Hz | 1 (Mono) | `de54c92d52c814ced9a211885bce183939f340de2833b4ffe5b7eaac17b6cb25` |
| `night_whisper_0.mp3` | 93,825 | 9.35s | 80 kbps | 44,100 Hz | 1 (Mono) | `a14f260f221c7516dae7f3d3d2fab0e30a7b91a7869b060d1039be1b3111d1f4` |
| `night_whisper_1.mp3` | 107,147 | 10.68s | 80 kbps | 44,100 Hz | 1 (Mono) | `88815f401328e191ec58c5f8c12fdacbc3af31ebf1015a7fa2c1e3136900d998` |
| `night_whisper_2.mp3` | 117,596 | 11.73s | 80 kbps | 44,100 Hz | 1 (Mono) | `8271c7ff76a601f2a738b1cf7e11a97c7803e609b7394c7d43d126c7976ba233` |
| `night_whisper_3.mp3` | 77,106 | 7.68s | 80 kbps | 44,100 Hz | 1 (Mono) | `c1d171135af355d303877a04700b9e42bd760a7220888324eb359a617222b718` |
| `night_whisper_4.mp3` | 86,249 | 8.59s | 80 kbps | 44,100 Hz | 1 (Mono) | `eed4ce3c2022b0d92ff33482b9a07cf908a5e559734853103476ebbea08eddb8` |
| `morning_peaceful.mp3` | 103,751 | 10.34s | 80 kbps | 44,100 Hz | 1 (Mono) | `71900f9a1fca30df8f2eeef48168a34685c6b1eef3cf907028d9c41743e1285f` |
| `morning_deaths.mp3` | 65,612 | 6.53s | 80 kbps | 44,100 Hz | 1 (Mono) | `0d3bddd674dc9bac5768164486c53bfbca3b573116c51c7ebe4fa02f12a802e2` |
| `morning_key_crew_loss.mp3` | 131,180 | 13.09s | 80 kbps | 44,100 Hz | 1 (Mono) | `0ca88a0f89528b7a77865822c881666e544b6b498d9335fae527f7df26099f3a` |
| `discussion_start.mp3` | 111,065 | 11.08s | 80 kbps | 44,100 Hz | 1 (Mono) | `0164a3ebb9122acb001933882c977a1108d31d13319da9d05693fab5456d57b2` |
| `voting_start.mp3` | 114,200 | 11.39s | 80 kbps | 44,100 Hz | 1 (Mono) | `a5cf5d6303de36cb87336a2e2cb6bcc2dec4776df4e7ab13e951300a2412d5eb` |
| `execution_tie.mp3` | 78,674 | 7.84s | 80 kbps | 44,100 Hz | 1 (Mono) | `97053fce38d7c092280c0865d01ffa75cc0df4c021f5a8cd15e729824174e34b` |

### Filipino (fil-PH) — 16 Files
| File | Size (Bytes) | Duration | Bitrate | Sample Rate | Channels | SHA-256 Checksum |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `lobby_welcome.mp3` | 120,470 | 12.02s | 80 kbps | 44,100 Hz | 1 (Mono) | `e9234587d4eab19993bebdcba6e62fb7e863a7dab1b669828952c0fd734427ce` |
| `role_assignment.mp3` | 118,902 | 11.86s | 80 kbps | 44,100 Hz | 1 (Mono) | `66caec5c152a0ae3c582f75fce19f28856b9537fad00e3af808dce638b68aaaa` |
| `role_briefing.mp3` | 114,200 | 11.39s | 80 kbps | 44,100 Hz | 1 (Mono) | `8dc200502392248bbc73fe8722082fc4929aec7f422500f3b00c753ddbb2ef5f` |
| `night_intro_0.mp3` | 170,625 | 17.03s | 80 kbps | 44,100 Hz | 1 (Mono) | `403ebc43f3d6d06367a6a19bd698f983ce354c21ece9dd727e5ef98bc3cb765b` |
| `night_intro_1.mp3` | 123,604 | 12.33s | 80 kbps | 44,100 Hz | 1 (Mono) | `05189ccb596adac9c9c005e3a2814f99d26997fb98904140d4e8d1960e838298` |
| `night_intro_2.mp3` | 165,661 | 16.54s | 80 kbps | 44,100 Hz | 1 (Mono) | `882cc2db71b3c73797e1c6cd3e47703e975704fa0adf2ddb0638fb9935a22e25` |
| `night_whisper_0.mp3` | 95,392 | 9.51s | 80 kbps | 44,100 Hz | 1 (Mono) | `097fbb95e9194dd392545efea9895dc306fda29475a267c07f001154cb36ea66` |
| `night_whisper_1.mp3` | 110,021 | 10.97s | 80 kbps | 44,100 Hz | 1 (Mono) | `0fc31e07c8d933ac0786612a6566ef14254aac80fb61c7b67ecf3e94acc82c6c` |
| `night_whisper_2.mp3` | 119,425 | 11.91s | 80 kbps | 44,100 Hz | 1 (Mono) | `c5019a76b0980a348e187779daa9ccc0e28b05d14ae112f729e4244bb349d809` |
| `night_whisper_3.mp3` | 86,510 | 8.62s | 80 kbps | 44,100 Hz | 1 (Mono) | `6c99bfcd7d882abd92e000eac6572bf486fe6ea4bacec17f2a19bc6c9a2fa627` |
| `night_whisper_4.mp3` | 97,482 | 9.72s | 80 kbps | 44,100 Hz | 1 (Mono) | `8fd9027f0264809a478c44c0505f133e2691cc68cb02a180b4206feeb1d58837` |
| `morning_peaceful.mp3` | 111,065 | 11.08s | 80 kbps | 44,100 Hz | 1 (Mono) | `7c047b58d3dc10ec917ef69d2508f784bfa0ef5e7c9ae64ec9516b6c9639bb26` |
| `morning_deaths.mp3` | 57,514 | 5.72s | 80 kbps | 44,100 Hz | 1 (Mono) | `099611b5ba0a35359549ccdf4fa837301672c62550c79062a92ed9e8af2ce355` |
| `morning_key_crew_loss.mp3` | 137,972 | 13.77s | 80 kbps | 44,100 Hz | 1 (Mono) | `d99d87ad5acc58a09fe0b5fd081a011660b34bbdaafbd0e9cce2e818e52af95c` |
| `discussion_start.mp3` | 134,576 | 13.43s | 80 kbps | 44,100 Hz | 1 (Mono) | `a8c2ffa40391a1266f72e9a3a35daf38f4545a84d2f243a739111b46ac271641` |
| `voting_start.mp3` | 125,172 | 12.49s | 80 kbps | 44,100 Hz | 1 (Mono) | `6805f91a925921d4328784a64c54bd22e67a7fdea2b61f5986cd81144c56ada0` |

---

## 4. Quota Limitations & Exact Missing Filenames

### Remaining Missing Files (13 total: 6 EN, 7 FIL)
Blocked by the Gemini API free-tier quota ceiling (10 requests/day on `gemini-3.8-flash-tts`):
- **EN missing (6):** `execution_none.mp3`, `execution_eliminated.mp3`, `pause_cue.mp3`, `game_over_crew.mp3`, `game_over_imposter.mp3`, `game_over_none.mp3`.
- **FIL missing (7):** `execution_tie.mp3`, `execution_none.mp3`, `execution_eliminated.mp3`, `pause_cue.mp3`, `game_over_crew.mp3`, `game_over_imposter.mp3`, `game_over_none.mp3`.

### Safe Resume Point
When quota resets or a higher-tier key is attached, run without `--force`:
```bash
npx tsx scripts/generateNarratorAudio.ts --only execution_tie
```
Then run:
```bash
npx tsx scripts/generateNarratorAudio.ts
```

---

## 5. Playability & Test Voice Audit
- **Lobby through Council Voting (`lobby_welcome` → `voting_start`):** **100% covered in both EN and FIL** with AI Charon.
- **Execution (`execution_tie`):** EN ready; FIL falls back cleanly to synchronized captions.
- **Remaining Execution Outcomes, Pause & Endings:** Clean synchronized caption fallback; zero cross-voice or cross-language leakage.
- **Test Voice Button (`CinematicNarrator.tsx` → `audioEngine.playSampleVoice()`):** Audited and confirmed working strictly in the active language and voice source (`lobby_welcome` is ready in both EN/FIL for both Human and AI Charon), with clear user-facing notices when muted or disabled.
- **Audio Routing Invariants:**
  1. Default remains **Human Narrator** for all players.
  2. Selecting AI Narrator never plays human recordings.
  3. Selecting English never plays Filipino recordings and vice-versa.
  4. Missing AI recordings fall back cleanly to captions without throwing errors or locking gameplay.
