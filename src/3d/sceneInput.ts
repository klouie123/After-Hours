import type { ClientGameState } from '../../shared/types.ts';
import type { ManorSceneInput, ManorScenePlayer } from './types.ts';

/**
 * Projects ClientGameState down to strictly public fields for 3D rendering.
 * Private fields (privateRole, activePrompt, privateEvents, voteStatus, revealedRole,
 * revealedFaction, chat, etc.) are intentionally never copied or inspected.
 */
export function buildPublicManorSceneInput(state: ClientGameState): ManorSceneInput {
  const players: ManorScenePlayer[] = [...state.players]
    .sort((a, b) => a.seatIndex - b.seatIndex || a.id.localeCompare(b.id))
    .map((p) => ({
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      seatIndex: p.seatIndex,
      isAlive: Boolean(p.isAlive),
      isConnected: Boolean(p.isConnected),
      isHost: Boolean(p.isHost),
      isReady: Boolean(p.isReady),
    }));

  return {
    roomCode: state.roomCode,
    phase: state.phase,
    dayNumber: state.dayNumber,
    isPaused: Boolean(state.pause?.isPaused),
    pausedAt: state.pause?.pausedAt ?? null,
    serverTime: state.serverTime,
    isDisplayMode: Boolean(state.isDisplayMode),
    localPlayerId: state.self?.id ?? null,
    judgment: state.phase === 'EXECUTION' ? (state.judgment ?? null) : null,
    players,
  };
}
