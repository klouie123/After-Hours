# AFTER HOURS — Voice Line Settings Report (RELEASE-PREP-1)

## 1. Feature Specification
Players can now select their preferred narration voice source under the in-game Audio & Language controls:
1. **Human Narrator (Default):** Human studio voice actor recordings.
2. **AI Narrator (Charon):** Gemini TTS Charon recordings.

---

## 2. Default Voice Source Policy
- **Human Narrator is DEFAULT:** New players, unconfigured sessions, and existing players updating to this version automatically default to `voiceSource: 'human'`.
- **Opt-In AI Narrator:** The AI Narrator plays **only** when a player explicitly toggles the setting to "AI Charon".

---

## 3. Storage & Isolation
- **Storage Key:** Saved locally under `ah_audio_prefs_v1` in `window.localStorage`.
- **Per-Player Isolation:** Each player's choice is client-local:
  - Changing voice source affects only the local client.
  - Does not affect other players in the room.
  - Does not affect Shared Display Mode.
  - The host has no mechanism to force a narrator choice on participants.

---

## 4. UI Implementation
- Integrated directly into `src/components/narrator/CinematicNarrator.tsx` within the Audio & Language Deck.
- Includes responsive touch-friendly buttons with clear state indications:
  - `Human (Default)`
  - `AI Charon`
- Fully accessible with `aria-pressed` states and high-contrast retro brass/slate styling matching the Hybrid Retro Midnight Pixel aesthetic.
