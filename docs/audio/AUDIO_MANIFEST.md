# AFTER HOURS — Narrator Recording Script, Audio Asset Checklist & Production Spec

**Production Status:** **8 of 46** narrator clips are now generated, mastered (`-16 LUFS`, `≤ -1.5 dBTP`, mono `44.1 kHz`, `80 kbps` MP3), and wired as ready in `src/services/audioRegistry.ts` using **Gemini 3.8 Flash TTS (`gemini-3.8-flash-tts`, voice `Charon`)** with the unified **AFTER HOURS** mature baritone persona:
- **Complete EN + FIL pairs (3 keys / 6 files):** `lobby_welcome`, `role_assignment`, `night_intro_0`.
- **Single-language generated (2 files):** `en/role_briefing.mp3`, `fil/night_intro_1.mp3`.
- **Remaining pending (38 files):** paused after hitting the Free Tier daily cap (`10 requests/day` on `gemini-3.8-flash-tts`). Re-run `npx tsx scripts/generateNarratorAudio.ts` (or `--fast` with a paid key) to generate the remaining 38 clips with the exact same voice persona, skipping already-completed MP3s automatically.
- All ungenerated entries/locales remain honestly pending and fall back cleanly to synchronized EN/FIL captions with calibrated ambience and SFX.

## Voice Direction & Recording Rules
- **Personality:** Psychological thriller — calm, controlled, confident, cinematic, unsettling delivery.
- **Voice Profile:** **One consistent deep, mature, masculine narrator** across both English and Filipino.
- **Localization:** Natural Filipino (Tagalog), matching `src/services/narrationLocalization.ts` — never literal word-for-word translation.
- **Prohibited:** No live AI voice generation during matches, no frontend API keys/secrets, no robotic browser `speechSynthesis` TTS fallback.
- **Audio Mixing (Implemented in `src/services/audio.ts`):**
  - 3-bus Web Audio mixer (`voiceBus`, `ambientGain`/`ambientWindGain`, `sfxBus`) feeding a shared master `DynamicsCompressorNode` soft limiter (`threshold -12 dB`, `knee 18`, `ratio 6:1`) to prevent clipping.
  - Default independent levels: **Narrator 95%**, **Ambience 35%**, **SFX 55%**.
  - Automatic ambience ducking (`0.35×`) while narrator voice playback is active, plus gentle pause attenuation (`0.40×`).
  - Mobile-speaker harmonic drone (`fundamental` + subtle `2×` triangle harmonic) so subtle atmosphere remains audible on small phone speakers.

## Target File Format & Directory Structure
- Container/codec: Mono MP3 (`64–96 kbps`, `44.1 kHz`) or Opus/WebM (`32–48 kbps`).
- Loudness normalization: **`-16 LUFS`** integrated, true peak **`≤ -1.0 dBTP`**.
- Trim leading/trailing silence to `< 80 ms` so phase transitions feel tight.
- Target size: under `~120 KB` per clip for rapid mobile loading.
- Directory layout (relative to project root):
  - `public/audio/en/<audioKey>.mp3`
  - `public/audio/fil/<audioKey>.mp3`

---

## Complete Recording Script & Asset Checklist (23 Keys / 46 Files)

> Dynamic player names, room codes, and revealed identities are rendered in synchronized captions. Voice lines intentionally avoid variable names so one reusable recording fits every match cleanly.

### Tier 1 — Human-Recorded Signature Narration (`human_signature` — 11 keys / 22 files)

| # | `audioKey` | Max | Voice Direction | EN File | FIL File |
|---|---|---:|---|---|---|
| 1 | `lobby_welcome` | 8s | Deep, mature, masculine; calm and welcoming. | `public/audio/en/lobby_welcome.mp3` | `public/audio/fil/lobby_welcome.mp3` |
| 2 | `role_assignment` | 7s | Hushed, deliberate, unsettling intimacy. | `public/audio/en/role_assignment.mp3` | `public/audio/fil/role_assignment.mp3` |
| 3 | `role_briefing` | 8s | Low, measured, close-mic reassurance. | `public/audio/en/role_briefing.mp3` | `public/audio/fil/role_briefing.mp3` |
| 4 | `night_intro_0` | 10s | Calm, controlled dread; unhurried pauses. | `public/audio/en/night_intro_0.mp3` | `public/audio/fil/night_intro_0.mp3` |
| 5 | `morning_peaceful` | 9s | Controlled relief with lingering unease. | `public/audio/en/morning_peaceful.mp3` | `public/audio/fil/morning_peaceful.mp3` |
| 6 | `morning_deaths` | 8s | Somber, flat, composed. | `public/audio/en/morning_deaths.mp3` | `public/audio/fil/morning_deaths.mp3` |
| 7 | `morning_key_crew_loss` | 11s | Heavy, understated gravity — never leaks exact role. | `public/audio/en/morning_key_crew_loss.mp3` | `public/audio/fil/morning_key_crew_loss.mp3` |
| 8 | `voting_start` | 9s | Focused, taut, unmistakable finality. | `public/audio/en/voting_start.mp3` | `public/audio/fil/voting_start.mp3` |
| 9 | `execution_eliminated` | 7s | Final, calm, sober. | `public/audio/en/execution_eliminated.mp3` | `public/audio/fil/execution_eliminated.mp3` |
| 10 | `game_over_crew` | 9s | Measured closure, faint warmth. | `public/audio/en/game_over_crew.mp3` | `public/audio/fil/game_over_crew.mp3` |
| 11 | `game_over_imposter` | 9s | Cold, dark satisfaction, restrained. | `public/audio/en/game_over_imposter.mp3` | `public/audio/fil/game_over_imposter.mp3` |

**Tier 1 Exact Spoken Scripts:**

1. **`lobby_welcome`**
   - **EN:** "The room is open for invited guests. Take your seat, choose an emblem, and mark yourself ready."
   - **FIL:** "Bukas na ang silid para sa mga inimbitahang panauhin. Pumuwesto na, pumili ng sagisag, at maghanda bago dumilim."
2. **`role_assignment`**
   - **EN:** "Every guest has received a private identity. Shield your screen before revealing your card. Hide it again when finished."
   - **FIL:** "Bawat isa ay may sariling lihim na katauhan. Takpan ang iyong screen bago silipin ang baraha. Itago ito agad pagkatapos."
3. **`role_briefing`**
   - **EN:** "Review your secret identity, ability, and objective in private. When every guest confirms they are ready, the first night begins."
   - **FIL:** "Basahin nang tahimik ang iyong papel, kakayahan, at layunin. Kapag handa na ang lahat, sisimulan natin ang unang gabi."
4. **`night_intro_0`**
   - **EN:** "The town falls silent. Night has arrived. The streets are empty. Behind closed doors, decisions are being made."
   - **FIL:** "Bumaba na ang gabi. Walang katao-tao sa labas. Sa likod ng mga saradong pinto, may mga desisyong hindi na mababawi."
5. **`morning_peaceful`**
   - **EN:** "The first light reaches the town. Remarkably, every guest answers the morning bell. Yet the danger has not passed."
   - **FIL:** "Sumapit na ang unang liwanag. Laking gulat ng lahat — buo pa rin ang grupo sa umagang ito. Pero hindi pa tapos ang panganib."
6. **`morning_deaths`**
   - **EN:** "The first light reaches the town. But not everyone survived the night."
   - **FIL:** "Dumating na ang umaga… pero hindi lahat ay nagising."
7. **`morning_key_crew_loss`**
   - **EN:** "The first light reaches the town. But not everyone survived the night. A key member of the crew has been assassinated. Their absence may change everything."
   - **FIL:** "Dumating na ang umaga… pero hindi lahat ay nagising. Isang mahalagang kasapi ng crew ang pinaslang kagabi. Malaki ang mawawala sa inyo."
8. **`voting_start`**
   - **EN:** "The candles burn low across the council table. Your ballot is final and sealed in private. Only the verdict will be announced."
   - **FIL:** "Umiigting ang katahimikan sa hapag ng konseho. Lihim at hindi na mababago ang iyong boto. Ang pasya lamang ang ihahayag."
9. **`execution_eliminated`**
   - **EN:** "The council has spoken. The verdict is sealed."
   - **FIL:** "Nagpasya na ang konseho. Selyado na ang hatol."
10. **`game_over_crew`**
    - **EN:** "Dawn belongs to the living. The truth of every sealed envelope is now revealed."
    - **FIL:** "Sa mga buhay ang umaga. Tapos na ang laro. Nabuksan na ang lahat ng lihim na sobre."
11. **`game_over_imposter`**
    - **EN:** "The shadows claim the manor. The truth of every sealed envelope is now revealed."
    - **FIL:** "Inangkin ng dilim ang bahay. Tapos na ang laro. Nabuksan na ang lahat ng lihim na sobre."

---

### Tier 2 — Reviewed Pre-Generated or Supporting Recordings (`pregenerated_supporting` — 12 keys / 24 files)

| # | `audioKey` | Max | Voice Direction | EN File | FIL File |
|---|---|---:|---|---|---|
| 12 | `night_intro_1` | 9s | Consistent deep voice; measured cadence. | `public/audio/en/night_intro_1.mp3` | `public/audio/fil/night_intro_1.mp3` |
| 13 | `night_intro_2` | 9s | Consistent deep voice; cold stillness. | `public/audio/en/night_intro_2.mp3` | `public/audio/fil/night_intro_2.mp3` |
| 14 | `night_whisper_0` | 7s | Soft, neutral; never leaks roles. | `public/audio/en/night_whisper_0.mp3` | `public/audio/fil/night_whisper_0.mp3` |
| 15 | `night_whisper_1` | 7s | Soft, neutral; patient pacing. | `public/audio/en/night_whisper_1.mp3` | `public/audio/fil/night_whisper_1.mp3` |
| 16 | `night_whisper_2` | 7s | Soft, neutral; subtle tension. | `public/audio/en/night_whisper_2.mp3` | `public/audio/fil/night_whisper_2.mp3` |
| 17 | `night_whisper_3` | 7s | Soft, neutral; restrained warning. | `public/audio/en/night_whisper_3.mp3` | `public/audio/fil/night_whisper_3.mp3` |
| 18 | `night_whisper_4` | 7s | Soft, neutral; echoing stillness. | `public/audio/en/night_whisper_4.mp3` | `public/audio/fil/night_whisper_4.mp3` |
| 19 | `discussion_start` | 8s | Cool, observant invitation. | `public/audio/en/discussion_start.mp3` | `public/audio/fil/discussion_start.mp3` |
| 20 | `execution_tie` | 8s | Dry, lingering ambiguity. | `public/audio/en/execution_tie.mp3` | `public/audio/fil/execution_tie.mp3` |
| 21 | `execution_none` | 8s | Quiet, restrained. | `public/audio/en/execution_none.mp3` | `public/audio/fil/execution_none.mp3` |
| 22 | `pause_cue` | 6s | Warm, calm, neutral suspension. | `public/audio/en/pause_cue.mp3` | `public/audio/fil/pause_cue.mp3` |
| 23 | `game_over_none` | 8s | Neutral, solemn closure. | `public/audio/en/game_over_none.mp3` | `public/audio/fil/game_over_none.mp3` |

**Tier 2 Exact Spoken Scripts:**

12. **`night_intro_1`**
    - **EN:** "Lanterns dim along the cobblestone square. The heavy oak doors are drawn shut. Keep your eyes lowered. Listen only to your own breath."
    - **FIL:** "Humina muli ang mga ilaw sa pasilyo. Manatiling tahimik. Ang dilim lamang ang nakaaalam ng totoo."
13. **`night_intro_2`**
    - **EN:** "A cold hush settles over the manor. Everyone claims to sleep beneath the same roof. Only the walls know what stirs after hours."
    - **FIL:** "Humina muli ang mga ilaw sa pasilyo. Manatiling tahimik. Ang dilim lamang ang nakaaalam ng totoo." *(alternate take recommended for variation)*
14. **`night_whisper_0`**
    - **EN:** "A moment passes. Somewhere in the darkness, a decision is being made. Do not look around the room."
    - **FIL:** "Isang sandali ang lumipas. Sa hindi mo nakikita, may kumikilos. Huwag lumingon sa katabi mo."
15. **`night_whisper_1`**
    - **EN:** "The night continues. No one knows what is happening beyond their own walls. Patience reveals what haste conceals."
    - **FIL:** "Nagpapatuloy ang gabi. Walang nakakaalam sa nangyayari sa kabilang pinto. Ang pasensya ang naglalantad sa pilit itinatago."
16. **`night_whisper_2`**
    - **EN:** "Footsteps linger in the corridor, then vanish into silence. Wait quietly until dawn reaches the glass."
    - **FIL:** "May mga yabag na tumigil sa pasilyo… saka nawala. Maghintay nang tahimik hanggang sumikat ang araw."
17. **`night_whisper_3`**
    - **EN:** "A candle flickers against an unseen draft. Trust no glance. Trust no whisper."
    - **FIL:** "Kumukurap ang kandila kahit walang hangin. Huwag magtiwala sa sulyap. Huwag magtiwala sa bulong."
18. **`night_whisper_4`**
    - **EN:** "Minutes stretch like shadows across the hall. Someone is awake. Someone is waiting."
    - **FIL:** "Tila humahaba ang bawat minuto sa anino ng bahay. May gising pa. May naghihintay pa."
19. **`discussion_start`**
    - **EN:** "Share what you dare. Question every silence. When the bell sounds, every living guest will cast one secret ballot."
    - **FIL:** "Sabihin ang kaya mong ibahagi. Pagdudahan ang bawat pananahimik. Kapag tumunog ang kampana, isang lihim at pinal na boto ang ihahain ng bawat isa."
20. **`execution_tie`**
    - **EN:** "The ballots are counted. The council stands evenly divided. No one leaves the hall tonight."
    - **FIL:** "Pantay ang naging bilangan ng mga boto. Walang aalis sa bulwagan ngayong gabi."
21. **`execution_none`**
    - **EN:** "The ballots fall silent without a decisive condemnation. No one is eliminated today."
    - **FIL:** "Walang malinaw na hatol mula sa konseho. Walang mapapaalis ngayong araw."
22. **`pause_cue`**
    - **EN:** "The story can wait. The night is temporarily suspended. Gather your thoughts. The story will continue when everyone is ready."
    - **FIL:** "Itinigil muna ang kuwento. Magpahinga sandali bago tayo magpatuloy."
23. **`game_over_none`**
    - **EN:** "The iron gates open. The truth of every sealed envelope is now revealed."
    - **FIL:** "Bumukas na ang bakal na tarangkahan. Tapos na ang laro. Nabuksan na ang lahat ng lihim na sobre."

---

## Licensing & QA Checklist (Before Flipping Any Entry to `status: 'ready'`)
- [ ] Written commercial/distribution license or talent buyout signed for human narrator (EN & FIL).
- [ ] Voice consent & terms verified for any reviewed pre-generated supporting lines.
- [ ] Filipino scripts reviewed by a native speaker for natural phrasing, cadence, and tone.
- [ ] All 5 `night_whisper_*` recordings confirmed strictly role-neutral.
- [ ] All 46 files encoded, loudness-normalized (`-16 LUFS`, true peak `≤ -1.0 dBTP`), placed in `public/audio/{en,fil}/`.
- [ ] Each supplied key flipped from `'pending_recording'` to `'ready'` in `src/services/audioRegistry.ts`.
- [ ] Verified on both iOS Safari and Android Chrome (unlocked playback, ducking, Replay, mute toggle, EN/FIL switch).
