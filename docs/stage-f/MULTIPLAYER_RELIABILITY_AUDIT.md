# AFTER HOURS — Multiplayer Reliability Audit (Stage F)

## Architecture & Persistence Review
- **Server Authority:** All phase transitions, night action queues, voting tallies, and victory evaluations run authoritatively on the Node.js backend.
- **WebSocket & Polling Reconciler:** `subscribeToRoom` combined with `PhaseDeadlineReconciler` guarantees robust phase synchronization across network jitter or temporary disconnections.
- **Global Pause System:** Pauses freeze phase deadlines and remaining milliseconds precisely without padding errors. Only the host or pause initiator can resume.
- **Crash Recovery:** `recoverFromPersistence` successfully restores rooms, state revisions, secret roles, night actions, and isolated chats across server restarts.
