# AFTER HOURS — Release Preparation Checkpoint (RELEASE-PREP-1)

## Checkpoint Metadata
- **Milestone:** RELEASE-PREP-1
- **Status:** COMPLETED
- **Verdict:** **RELEASE PREPARATION COMPLETE WITH LIMITATIONS**

---

## Completed Deliverables
1. **Multiplayer Staging QA:** Verified room creation, auto-balanced role pools (6–20 players), simultaneous night actions, untimed anonymous voting, and multi-target Executioner mechanics.
2. **AI Narrator Preservation:** 8 original Gemini TTS Charon recordings archived in `archive/narrator/ai-charon/` with bit-for-bit runtime copies in `public/audio-ai/`.
3. **Player Voice Line Settings:** Player-selectable narration preference ("Human Narrator" vs "AI Charon") implemented in `CinematicNarrator.tsx` and `audio.ts`. Human Narrator is the enforced default for all new and existing players.
4. **Playback Isolation:** Audio engine prevents cross-voice leakage. If an AI line is pending, captions display cleanly without substituting human voice.
5. **Automated Testing:** 127/127 automated test suites passing. Clean `tsc --noEmit` and production build.

---

## Limitations & Remaining Work
1. **Narrator Generation Coverage:**
   - **Human Narrator:** 32 / 46 files ready (70% coverage, captions fallback for remainder).
   - **AI Charon Narrator:** 8 / 46 files ready (17% coverage, captions fallback for remainder).
   - 38 AI lines remain pending generation via `scripts/generateNarratorAudio.ts` subject to user API quota.
2. **Physical Device QA:** Headless testing verified responsive layouts and contracts; physical testing on iOS Safari (WebKit gesture audio unlock) and Android Chrome is recommended via `MANUAL_DEVICE_QA_CHECKLIST.md`.

---

## Safe Generation Command
To resume AI narration generation without overwriting completed recordings:
```bash
GEMINI_API_KEY="<YOUR_KEY>" npx tsx scripts/generateNarratorAudio.ts
```
