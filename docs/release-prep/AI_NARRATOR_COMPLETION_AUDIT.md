# AFTER HOURS — AI Narrator Completion Audit (NARRATOR-COMPLETE-2)

## 1. Executive Summary & Inventory Recalculation

This audit establishes the empirical status of the AI Charon narrator voice library following the execution of `NARRATOR-COMPLETE-2`.

- **Total Planned AI Audio Recordings:** 46 files (23 narration keys × 2 languages: English and Filipino).
- **Previous Baseline (from RELEASE-PREP-1):** 8 files completed (4 EN, 4 FIL), 38 pending.
- **Newly Generated & Validated in this Session:** 12 files (6 EN, 6 FIL).
- **Current Total Completed & Archived:** **20 files** (10 EN, 10 FIL).
- **Current Total Remaining:** **26 files** (13 EN, 13 FIL).
- **Gemini Free-Tier Quota Status:** Rate limit reached at `night_whisper_4` (`429 Rate limit exceeded for model gemini-3.8-flash-tts (limit: 10 requests per day on Free Tier)`).
- **Project Integrity:** All 8 original baseline AI recordings preserved bit-for-bit with matching SHA-256 hashes. All 32 human MP3 files preserved untouched.
- **Runtime Registration:** All 20 completed files are registered in `AI_READY_AUDIO_KEYS` under `src/services/audioRegistry.ts` and mirrored bit-for-bit to `public/audio-ai/`.

---

## 2. Comprehensive 46-File Audit Table

| Language | Narration key | Generated | Archived | Runtime registered | Validated | Status |
| :--- | :--- | :---: | :---: | :---: | :---: | :--- |
| **en** | `lobby_welcome` | YES | YES | YES | YES | Ready (76 KB, 7.78s) |
| **fil** | `lobby_welcome` | YES | YES | YES | YES | Ready (118 KB, 12.02s) |
| **en** | `role_assignment` | YES | YES | YES | YES | Ready (89 KB, 9.09s) |
| **fil** | `role_assignment` | YES | YES | YES | YES | Ready (116 KB, 11.86s) |
| **en** | `role_briefing` | YES | YES | YES | YES | Ready (100 KB, 10.24s) |
| **fil** | `role_briefing` | YES | YES | YES | YES | Ready (112 KB, 11.39s) |
| **en** | `night_intro_0` | YES | YES | YES | YES | Ready (117 KB, 11.91s) |
| **fil** | `night_intro_0` | YES | YES | YES | YES | Ready (167 KB, 17.03s) |
| **en** | `night_intro_1` | YES | YES | YES | YES | Ready (130 KB, 13.32s) |
| **fil** | `night_intro_1` | YES | YES | YES | YES | Ready (121 KB, 12.33s) |
| **en** | `night_intro_2` | YES | YES | YES | YES | Ready (108 KB, 11.08s) |
| **fil** | `night_intro_2` | YES | YES | YES | YES | Ready (162 KB, 16.54s) |
| **en** | `night_whisper_0` | YES | YES | YES | YES | Ready (92 KB, 9.35s) |
| **fil** | `night_whisper_0` | YES | YES | YES | YES | Ready (93 KB, 9.51s) |
| **en** | `night_whisper_1` | YES | YES | YES | YES | Ready (105 KB, 10.68s) |
| **fil** | `night_whisper_1` | YES | YES | YES | YES | Ready (107 KB, 10.97s) |
| **en** | `night_whisper_2` | YES | YES | YES | YES | Ready (115 KB, 11.73s) |
| **fil** | `night_whisper_2` | YES | YES | YES | YES | Ready (117 KB, 11.91s) |
| **en** | `night_whisper_3` | YES | YES | YES | YES | Ready (75 KB, 7.68s) |
| **fil** | `night_whisper_3` | YES | YES | YES | YES | Ready (84 KB, 8.62s) |
| **en** | `night_whisper_4` | NO | NO | NO | NO | Pending Quota |
| **fil** | `night_whisper_4` | NO | NO | NO | NO | Pending Quota |
| **en** | `morning_peaceful` | NO | NO | NO | NO | Pending Quota |
| **fil** | `morning_peaceful` | NO | NO | NO | NO | Pending Quota |
| **en** | `morning_deaths` | NO | NO | NO | NO | Pending Quota |
| **fil** | `morning_deaths` | NO | NO | NO | NO | Pending Quota |
| **en** | `morning_key_crew_loss` | NO | NO | NO | NO | Pending Quota |
| **fil** | `morning_key_crew_loss` | NO | NO | NO | NO | Pending Quota |
| **en** | `discussion_start` | NO | NO | NO | NO | Pending Quota |
| **fil** | `discussion_start` | NO | NO | NO | NO | Pending Quota |
| **en** | `voting_start` | NO | NO | NO | NO | Pending Quota |
| **fil** | `voting_start` | NO | NO | NO | NO | Pending Quota |
| **en** | `execution_tie` | NO | NO | NO | NO | Pending Quota |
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

All 20 archived files under `archive/narrator/ai-charon/` and runtime copies under `public/audio-ai/` were independently audited and verified with `ffprobe` and `sha256sum`.

### English (en-US)
| File | Size (Bytes) | Duration | Bitrate | Sample Rate | Channels | SHA-256 Checksum |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `lobby_welcome.mp3` | 78,151 | 7.78s | 80 kbps | 44,100 Hz | 1 (Mono) | `74500167f9eba12a1b53fa70dc40f4495f4805a7730b8cef06f87abda6f96dee` |
| `night_intro_0.mp3` | 119,425 | 11.91s | 80 kbps | 44,100 Hz | 1 (Mono) | `695f23b7ed0f8b0822ada23b8eb0ae76b422849e52b4ac5bbbf5a5e8feb22a35` |
| `night_intro_1.mp3` | 133,531 | 13.32s | 80 kbps | 44,100 Hz | 1 (Mono) | `0dab12e9728feb3eee3a89207f032c0503df29e71f9a317421088d7dd45a82ea` |
| `night_intro_2.mp3` | 111,065 | 11.08s | 80 kbps | 44,100 Hz | 1 (Mono) | `de54c92d52c814ced9a211885bce183939f340de2833b4ffe5b7eaac17b6cb25` |
| `night_whisper_0.mp3` | 93,825 | 9.35s | 80 kbps | 44,100 Hz | 1 (Mono) | `a14f260f221c7516dae7f3d3d2fab0e30a7b91a7869b060d1039be1b3111d1f4` |
| `night_whisper_1.mp3` | 107,147 | 10.68s | 80 kbps | 44,100 Hz | 1 (Mono) | `88815f401328e191ec58c5f8c12fdacbc3af31ebf1015a7fa2c1e3136900d998` |
| `night_whisper_2.mp3` | 117,596 | 11.73s | 80 kbps | 44,100 Hz | 1 (Mono) | `8271c7ff76a601f2a738b1cf7e11a97c7803e609b7394c7d43d126c7976ba233` |
| `night_whisper_3.mp3` | 77,106 | 7.68s | 80 kbps | 44,100 Hz | 1 (Mono) | `c1d171135af355d303877a04700b9e42bd760a7220888324eb359a617222b718` |
| `role_assignment.mp3` | 91,212 | 9.09s | 80 kbps | 44,100 Hz | 1 (Mono) | `45ee03276dfbbb7fb65966672f730d5554cc397085f3b59e67c550ff2011a62f` |
| `role_briefing.mp3` | 102,706 | 10.24s | 80 kbps | 44,100 Hz | 1 (Mono) | `07aa669061498b84363682591f68457f18ecb927ac80d60ee3c7a790c455ae60` |

### Filipino (fil-PH)
| File | Size (Bytes) | Duration | Bitrate | Sample Rate | Channels | SHA-256 Checksum |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `lobby_welcome.mp3` | 120,470 | 12.02s | 80 kbps | 44,100 Hz | 1 (Mono) | `e9234587d4eab19993bebdcba6e62fb7e863a7dab1b669828952c0fd734427ce` |
| `night_intro_0.mp3` | 170,625 | 17.03s | 80 kbps | 44,100 Hz | 1 (Mono) | `403ebc43f3d6d06367a6a19bd698f983ce354c21ece9dd727e5ef98bc3cb765b` |
| `night_intro_1.mp3` | 123,604 | 12.33s | 80 kbps | 44,100 Hz | 1 (Mono) | `05189ccb596adac9c9c005e3a2814f99d26997fb98904140d4e8d1960e838298` |
| `night_intro_2.mp3` | 165,661 | 16.54s | 80 kbps | 44,100 Hz | 1 (Mono) | `882cc2db71b3c73797e1c6cd3e47703e975704fa0adf2ddb0638fb9935a22e25` |
| `night_whisper_0.mp3` | 95,392 | 9.51s | 80 kbps | 44,100 Hz | 1 (Mono) | `097fbb95e9194dd392545efea9895dc306fda29475a267c07f001154cb36ea66` |
| `night_whisper_1.mp3` | 110,021 | 10.97s | 80 kbps | 44,100 Hz | 1 (Mono) | `0fc31e07c8d933ac0786612a6566ef14254aac80fb61c7b67ecf3e94acc82c6c` |
| `night_whisper_2.mp3` | 119,425 | 11.91s | 80 kbps | 44,100 Hz | 1 (Mono) | `c5019a76b0980a348e187779daa9ccc0e28b05d14ae112f729e4244bb349d809` |
| `night_whisper_3.mp3` | 86,510 | 8.62s | 80 kbps | 44,100 Hz | 1 (Mono) | `6c99bfcd7d882abd92e000eac6572bf486fe6ea4bacec17f2a19bc6c9a2fa627` |
| `role_assignment.mp3` | 118,902 | 11.86s | 80 kbps | 44,100 Hz | 1 (Mono) | `66caec5c152a0ae3c582f75fce19f28856b9537fad00e3af808dce638b68aaaa` |
| `role_briefing.mp3` | 114,200 | 11.39s | 80 kbps | 44,100 Hz | 1 (Mono) | `8dc200502392248bbc73fe8722082fc4929aec7f422500f3b00c753ddbb2ef5f` |

---

## 4. Quota Limitations & Exact Missing Filenames

### Remaining Missing Files (26 total: 13 EN, 13 FIL)
The following 13 audio keys remain ungenerated across both languages due to the Gemini API free-tier quota ceiling (10 requests/day limit on `gemini-3.8-flash-tts`):
1. `night_whisper_4.mp3` (`en/night_whisper_4.mp3`, `fil/night_whisper_4.mp3`)
2. `morning_peaceful.mp3` (`en/morning_peaceful.mp3`, `fil/morning_peaceful.mp3`)
3. `morning_deaths.mp3` (`en/morning_deaths.mp3`, `fil/morning_deaths.mp3`)
4. `morning_key_crew_loss.mp3` (`en/morning_key_crew_loss.mp3`, `fil/morning_key_crew_loss.mp3`)
5. `discussion_start.mp3` (`en/discussion_start.mp3`, `fil/discussion_start.mp3`)
6. `voting_start.mp3` (`en/voting_start.mp3`, `fil/voting_start.mp3`)
7. `execution_tie.mp3` (`en/execution_tie.mp3`, `fil/execution_tie.mp3`)
8. `execution_none.mp3` (`en/execution_none.mp3`, `fil/execution_none.mp3`)
9. `execution_eliminated.mp3` (`en/execution_eliminated.mp3`, `fil/execution_eliminated.mp3`)
10. `pause_cue.mp3` (`en/pause_cue.mp3`, `fil/pause_cue.mp3`)
11. `game_over_crew.mp3` (`en/game_over_crew.mp3`, `fil/game_over_crew.mp3`)
12. `game_over_imposter.mp3` (`en/game_over_imposter.mp3`, `fil/game_over_imposter.mp3`)
13. `game_over_none.mp3` (`en/game_over_none.mp3`, `fil/game_over_none.mp3`)

### Generation Command Used
```bash
npx tsx scripts/generateNarratorAudio.ts
```
Or for targeted single-key execution:
```bash
npx tsx scripts/generateNarratorAudio.ts --only <audioKey>
```

### Resume Point
Generation is cleanly paused and safely resumable. When the quota resets or a billing-enabled key is attached, run:
```bash
npx tsx scripts/generateNarratorAudio.ts --only night_whisper_4
```
Followed by running `npx tsx scripts/generateNarratorAudio.ts` to process the remaining keys.

---

## 5. Playability Assessment

### Is AI Narration Genuinely Playable?
- **From Match Start through Night Phase (Lobby, Envelopes, Private Briefing, Night 1–3 Invocations, and Night Whispers 0–3):** **YES.** Full audio immersion is achieved in both English and Filipino with the authentic Charon baritone delivery.
- **From Morning Light through Execution and Victory:** **PARTIAL / FALLBACK.** For the remaining 13 cues, the system cleanly and synchronously defaults to displayed cinematic captions without audio playback.
- **Audio Routing Invariants:**
  1. Default remains **Human Narrator** for all players.
  2. Selecting AI Narrator never plays human recordings.
  3. Selecting English never plays Filipino recordings and vice-versa.
  4. Missing AI recordings fall back cleanly to captions without throwing errors or locking gameplay.

---

## 6. Verification Summary
- **Unit & Integration Tests:** 127/127 test suites passed (`npx tsx tests/runAllTests.ts`).
- **TypeScript & Linting:** 0 errors (`npm run lint` / `tsc --noEmit`).
- **Production Build:** Succeeded (`npm run build`).
- **Protected Human Assets:** All 32 human studio MP3 files verified untouched and intact.
