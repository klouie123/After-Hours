import type { AvatarId, ChatChannel, ClientGameState, RoomSettings } from '../../shared/types.ts';

// Session token held in JS memory ONLY (never stored in localStorage/sessionStorage).
// Refresh reconnection relies on the server-issued HttpOnly SameSite=None Partitioned cookie.
let memorySessionToken: string | null = null;

export function setMemorySessionToken(token: string | null): void {
  memorySessionToken = token;
}

export function getMemorySessionToken(): string | null {
  return memorySessionToken;
}

const apiOrigin = ((import.meta.env.VITE_API_ORIGIN as string | undefined) ?? '').replace(/\/$/, '');

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init?.headers as Record<string, string> | undefined),
  };
  if (memorySessionToken) {
    headers.Authorization = `Bearer ${memorySessionToken}`;
  }

  const res = await fetch(`${apiOrigin}${path}`, {
    ...init,
    credentials: 'include',
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`) as Error & {
      status?: number;
    };
    err.status = res.status;
    throw err;
  }
  return data as T;
}

export const gameApi = {
  async createRoom(params: {
    hostName: string;
    hostAvatar: AvatarId;
    preset?: 6 | 8 | 10 | 12 | 15 | 20;
  }): Promise<{ sessionToken: string; roomCode: string; state: ClientGameState }> {
    const res = await apiFetch<{ sessionToken: string; roomCode: string; state: ClientGameState }>(
      '/api/rooms/create',
      { method: 'POST', body: JSON.stringify(params) }
    );
    setMemorySessionToken(res.sessionToken);
    return res;
  },

  async joinRoom(params: {
    roomCode: string;
    name: string;
    avatar: AvatarId;
  }): Promise<{ sessionToken: string; roomCode: string; state: ClientGameState }> {
    const res = await apiFetch<{ sessionToken: string; roomCode: string; state: ClientGameState }>(
      '/api/rooms/join',
      { method: 'POST', body: JSON.stringify(params) }
    );
    setMemorySessionToken(res.sessionToken);
    return res;
  },

  async joinDisplay(roomCode: string): Promise<{ sessionToken: string; roomCode: string; state: ClientGameState }> {
    const res = await apiFetch<{ sessionToken: string; roomCode: string; state: ClientGameState }>(
      '/api/rooms/display',
      { method: 'POST', body: JSON.stringify({ roomCode }) }
    );
    setMemorySessionToken(res.sessionToken);
    return res;
  },

  async leaveRoom(): Promise<void> {
    await apiFetch('/api/rooms/leave', { method: 'POST' }).catch(() => {});
    setMemorySessionToken(null);
  },

  async reconnect(roomCode?: string): Promise<{ roomCode: string; state: ClientGameState }> {
    return apiFetch('/api/game/reconnect', {
      method: 'POST',
      body: JSON.stringify(roomCode ? { roomCode } : {}),
    });
  },

  async getState(): Promise<{ state: ClientGameState }> {
    return apiFetch('/api/game/state');
  },

  async setReady(ready: boolean): Promise<{ state: ClientGameState }> {
    return apiFetch('/api/rooms/ready', { method: 'POST', body: JSON.stringify({ ready }) });
  },

  async updateSettings(patch: Partial<RoomSettings>): Promise<{ state: ClientGameState }> {
    return apiFetch('/api/rooms/settings', { method: 'POST', body: JSON.stringify(patch) });
  },

  async transferHost(targetPlayerId: string): Promise<{ state: ClientGameState }> {
    return apiFetch('/api/rooms/transfer-host', {
      method: 'POST',
      body: JSON.stringify({ targetPlayerId }),
    });
  },

  async startGame(): Promise<{ state: ClientGameState }> {
    return apiFetch('/api/game/start', { method: 'POST' });
  },

  async restartToLobby(): Promise<{ state: ClientGameState }> {
    return apiFetch('/api/game/restart', { method: 'POST' });
  },

  async endGame(): Promise<{ state: ClientGameState }> {
    return apiFetch('/api/game/end', { method: 'POST' });
  },

  async submitAction(params: {
    promptId: string;
    targetId: string | null;
    message?: string;
    idempotencyKey?: string;
  }): Promise<{ state: ClientGameState }> {
    return apiFetch('/api/game/action', { method: 'POST', body: JSON.stringify(params) });
  },

  async submitVote(targetId: string | null): Promise<{ state: ClientGameState }> {
    return apiFetch('/api/game/vote', { method: 'POST', body: JSON.stringify({ targetId }) });
  },

  async pauseGame(expectedPauseVersion?: number): Promise<{ state: ClientGameState }> {
    return apiFetch('/api/game/pause', {
      method: 'POST',
      body: JSON.stringify({
        expectedPauseVersion,
        idempotencyKey: `pause-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      }),
    });
  },

  async resumeGame(expectedPauseVersion?: number): Promise<{ state: ClientGameState }> {
    return apiFetch('/api/game/resume', {
      method: 'POST',
      body: JSON.stringify({
        expectedPauseVersion,
        idempotencyKey: `resume-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      }),
    });
  },

  async requestAdvance(): Promise<{ state: ClientGameState }> {
    return apiFetch('/api/game/advance', { method: 'POST' });
  },

  async sendChat(channel: ChatChannel, body: string): Promise<void> {
    await apiFetch('/api/chat/send', { method: 'POST', body: JSON.stringify({ channel, body }) });
  },
};
