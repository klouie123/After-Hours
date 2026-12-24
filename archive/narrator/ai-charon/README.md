# Archived Narrator — Gemini Charon (`ai-charon`)

This directory stores a **byte-for-byte archival copy** of the initial 8 narrator audio clips generated with Google Gemini TTS and originally placed under `public/audio/`.

## Provenance & Audio Specifications
- **TTS Model:** `gemini-3.8-flash-tts` (`scripts/generateNarratorAudio.ts`)
- **Voice Anchor:** `Charon`
- **Original Generation Date:** `2026-12-24` (`09:24–09:26 UTC`)
- **Original Active Location:** `public/audio/{en,fil}/<audioKey>.mp3`
- **Verified Container & Stream Specs (`ffprobe`):**
  - **Codec:** MPEG-1 Audio Layer III (`mp3`, ID3v2.4.0)
  - **Sample Rate:** `44,100 Hz` (`44.1 kHz`)
  - **Channels:** `1` (Mono)
  - **Bitrate:** `80 kbps` CBR (`80,000 bps` stream nominal)
  - **Mastering Filter Chain:** `silenceremove` trim + `highpass=f=65` + `equalizer=f=145:t=q:w=1.2:g=1.5` + `loudnorm=I=-16:TP=-1.5:LRA=11`
- **Inventory Scope:** **8 of 46** clips exist (`4` English, `4` Filipino). The remaining 38 locale clips were never generated and remain pending.

## Non-Public Archive & Fallback Policy
- `archive/narrator/ai-charon/` is intentionally located **outside `public/`**. Vite (`publicDir: 'public'`) and `server.ts` do **not** serve `archive/` as public static assets, and these files are **not** bundled into `dist/`.
- Files here were copied byte-for-byte (`cp -p`) without re-encoding, normalization, or renaming.
- **No Auto-Fallback:** As human recordings are introduced in the future, unrecorded or unapproved human clips must fall back to synchronized captions + ambience/SFX — never silently to archived AI Charon clips.
- `scripts/generateNarratorAudio.ts` (including its skip-existing safeguard) and the currently active `public/audio/` files remain untouched until human-recorded replacements are QA-approved and explicitly promoted.

## Archived File Inventory (8 Files)

| Locale | Audio Key | Archived Path | Original Active Path | Size (Bytes) | Duration (`ffprobe`) | SHA-256 |
|---|---|---|---|---:|---:|---|
| `en` | `lobby_welcome` | `archive/narrator/ai-charon/en/lobby_welcome.mp3` | `public/audio/en/lobby_welcome.mp3` | 78,151 | 7.78s (`7.784490s`) | `74500167f9eba12a1b53fa70dc40f4495f4805a7730b8cef06f87abda6f96dee` |
| `en` | `night_intro_0` | `archive/narrator/ai-charon/en/night_intro_0.mp3` | `public/audio/en/night_intro_0.mp3` | 119,425 | 11.91s (`11.911837s`) | `695f23b7ed0f8b0822ada23b8eb0ae76b422849e52b4ac5bbbf5a5e8feb22a35` |
| `en` | `role_assignment` | `archive/narrator/ai-charon/en/role_assignment.mp3` | `public/audio/en/role_assignment.mp3` | 91,212 | 9.09s (`9.090612s`) | `45ee03276dfbbb7fb65966672f730d5554cc397085f3b59e67c550ff2011a62f` |
| `en` | `role_briefing` | `archive/narrator/ai-charon/en/role_briefing.mp3` | `public/audio/en/role_briefing.mp3` | 102,706 | 10.24s (`10.240000s`) | `07aa669061498b84363682591f68457f18ecb927ac80d60ee3c7a790c455ae60` |
| `fil` | `lobby_welcome` | `archive/narrator/ai-charon/fil/lobby_welcome.mp3` | `public/audio/fil/lobby_welcome.mp3` | 120,470 | 12.02s (`12.016327s`) | `e9234587d4eab19993bebdcba6e62fb7e863a7dab1b669828952c0fd734427ce` |
| `fil` | `night_intro_0` | `archive/narrator/ai-charon/fil/night_intro_0.mp3` | `public/audio/fil/night_intro_0.mp3` | 170,625 | 17.03s (`17.031837s`) | `403ebc43f3d6d06367a6a19bd698f983ce354c21ece9dd727e5ef98bc3cb765b` |
| `fil` | `night_intro_1` | `archive/narrator/ai-charon/fil/night_intro_1.mp3` | `public/audio/fil/night_intro_1.mp3` | 123,604 | 12.33s (`12.329796s`) | `05189ccb596adac9c9c005e3a2814f99d26997fb98904140d4e8d1960e838298` |
| `fil` | `role_assignment` | `archive/narrator/ai-charon/fil/role_assignment.mp3` | `public/audio/fil/role_assignment.mp3` | 118,902 | 11.86s (`11.859592s`) | `66caec5c152a0ae3c582f75fce19f28856b9537fad00e3af808dce638b68aaaa` |
