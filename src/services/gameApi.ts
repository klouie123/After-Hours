import type {
  AvatarId,
  BotDifficulty,
  BotLanguage,
  BotPersonality,
  BotProfile,
  ChatChannel,
  ClientGameState,
  GameMode,
  RoomSettings,
} from '../../shared/types.ts';
import { buildApiUrl } from './apiConfig.ts';

// Session token held in JS memory ONLY (never stored in localStorage/sessionStorage).
// Refresh reconnection relies on the server-issued HttpOnly SameSite=None Partitioned cookie.
let memorySessionToken: string | null = null;

// Non-secret room code hint stored only in sessionStorage so transient cold-start/network
// errors during reload can show an informative Recovery screen instead of silently
// dropping the player onto the homepage. Never stores tokens, roles, or private data.
const LAST_ROOM_HINT_KEY = 'ah_last_room';
const LAST_ROOM_TTL_MS = 1000 * 60 * 60 * 12;

export const DEFAULT_RECONNECT_TIMEOUT_MS = 25_000;
export const MAX_WAKE_RETRY_WINDOW_MS = 90_000;
export const RECONNECT_BACKOFF_BASE_MS = 2_000;
export const RECONNECT_BACKOFF_MAX_MS = 8_000;

export interface LastRoomHint {
  roomCode: string;
  savedAt: number;
}

export function setMemorySessionToken(token: string | null): void {
  memorySessionToken = token;
}

export function getMemorySessionToken(): string | null {
  return memorySessionToken;
}

export function setLastRoomHint(roomCode: string | null): void {
  try {
    if (!roomCode) {
      window.sessionStorage.removeItem(LAST_ROOM_HINT_KEY);
      return;
    }
    const clean = roomCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    if (!clean) return;
    const payload: LastRoomHint = { roomCode: clean, savedAt: Date.now() };
    window.sessionStorage.setItem(LAST_ROOM_HINT_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage errors in restricted browsing modes
  }
}

export function getLastRoomHint(): LastRoomHint | null {
  try {
    const raw = window.sessionStorage.getItem(LAST_ROOM_HINT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LastRoomHint>;
    if (
      typeof parsed.roomCode !== 'string' ||
      !/^[A-Z0-9]{4,8}$/.test(parsed.roomCode) ||
      typeof parsed.savedAt !== 'number'
    ) {
      return null;
    }
    if (Date.now() - parsed.savedAt > LAST_ROOM_TTL_MS) {
      window.sessionStorage.removeItem(LAST_ROOM_HINT_KEY);
      return null;
    }
    return { roomCode: parsed.roomCode, savedAt: parsed.savedAt };
  } catch {
    return null;
  }
}

export interface ApiError extends Error {
  status?: number;
  isTransient?: boolean;
  isTimeout?: boolean;
}

export function isSessionRejectedError(err: unknown): boolean {
  const status = (err as ApiError | null)?.status;
  return status === 401 || status === 403 || status === 404;
}

export function isTransientNetworkError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const apiErr = err as ApiError;
  if (apiErr.isTransient || apiErr.isTimeout) return true;
  if (typeof apiErr.status === 'number') {
    return apiErr.status === 408 || apiErr.status === 429 || apiErr.status >= 500;
  }
  return true;
}

export const STALE_NIGHT_ACTION_ERROR = 'No active night action is assigned to you right now.';
export const NIGHT_ACTIONS_CLOSED_ERROR = 'Night actions are not currently open.';
export const NIGHT_ACTION_EXPIRED_ERROR = 'The window for this action has expired.';
export const VOTING_CLOSED_PHASE_ERROR = 'Voting is not currently open.';
export const VOTING_DEADLINE_EXPIRED_ERROR = 'Voting has closed.';

export function isStaleNightActionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const apiErr = err as ApiError;
  const msg = typeof apiErr.message === 'string' ? apiErr.message : '';
  return (
    (apiErr.status === 403 && msg === STALE_NIGHT_ACTION_ERROR) ||
    (apiErr.status === 408 && msg === NIGHT_ACTION_EXPIRED_ERROR) ||
    (apiErr.status === 400 && msg === NIGHT_ACTIONS_CLOSED_ERROR)
  );
}

export function isVotingClosedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const apiErr = err as ApiError;
  const msg = typeof apiErr.message === 'string' ? apiErr.message : '';
  return (
    apiErr.status === 408 ||
    (apiErr.status === 400 && msg === VOTING_CLOSED_PHASE_ERROR)
  );
}

export function createIdempotencyKey(prefix = 'night'): string {
  const randomUuid = globalThis.crypto?.randomUUID?.();
  if (randomUuid) {
    return `${prefix}-${randomUuid}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function buildNightActionSignature(params: {
  promptId: string;
  targetId: string | null;
  message?: string;
  skip?: boolean;
}): string {
  const mode = params.skip === true ? 'skip' : params.skip === false ? 'confirm' : 'auto';
  return `${params.promptId}|${mode}|${params.targetId ?? ''}|${params.message ?? ''}`;
}

/**
 * Maintains a stable idempotencyKey per logical night-action draft so manual or network
 * retries of the exact same choice reuse the same key, while any change to target,
 * message, Skip vs. Confirm, or promptId creates a new key.
 */
export class NightActionDraftKeyTracker {
  private pending: { signature: string; idempotencyKey: string } | null = null;

  public getKeyForSubmission(params: {
    promptId: string;
    targetId: string | null;
    message?: string;
    skip?: boolean;
  }): string {
    const signature = buildNightActionSignature(params);
    if (this.pending && this.pending.signature === signature) {
      return this.pending.idempotencyKey;
    }
    const idempotencyKey = createIdempotencyKey('night');
    this.pending = { signature, idempotencyKey };
    return idempotencyKey;
  }

  public markSettled(success: boolean): void {
    if (success) {
      this.pending = null;
    }
  }

  public reset(): void {
    this.pending = null;
  }
}

export interface WakeRetryProgress {
  attempt: number;
  elapsedMs: number;
  nextRetryInMs: number | null;
  lastError: Error | null;
}

export async function reconnectWithWakeRetry<T>(params: {
  attemptFn: () => Promise<T>;
  maxWindowMs?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  signal?: AbortSignal;
  onProgress?: (progress: WakeRetryProgress) => void;
  nowFn?: () => number;
  sleepFn?: (ms: number, signal?: AbortSignal) => Promise<void>;
}): Promise<T> {
  const maxWindowMs = params.maxWindowMs ?? MAX_WAKE_RETRY_WINDOW_MS;
  const baseDelayMs = params.baseDelayMs ?? RECONNECT_BACKOFF_BASE_MS;
  const maxDelayMs = params.maxDelayMs ?? RECONNECT_BACKOFF_MAX_MS;
  const nowFn = params.nowFn ?? (() => Date.now());
  const sleepFn =
    params.sleepFn ??
    ((ms: number, signal?: AbortSignal) =>
      new Promise<void>((resolve, reject) => {
        if (signal?.aborted) {
          reject(new DOMException('Cancelled', 'AbortError'));
          return;
        }
        const id = window.setTimeout(() => {
          signal?.removeEventListener('abort', onAbort);
          resolve();
        }, ms);
        const onAbort = () => {
          window.clearTimeout(id);
          reject(new DOMException('Cancelled', 'AbortError'));
        };
        signal?.addEventListener('abort', onAbort, { once: true });
      }));

  const startedAt = nowFn();
  let attempt = 0;

  while (true) {
    if (params.signal?.aborted) {
      throw new DOMException('Cancelled', 'AbortError');
    }
    attempt += 1;
    try {
      return await params.attemptFn();
    } catch (err) {
      // Never retry explicit session rejections (401/403/404) or caller cancellations
      if (params.signal?.aborted || isSessionRejectedError(err) || !isTransientNetworkError(err)) {
        throw err;
      }

      const elapsedMs = Math.max(0, nowFn() - startedAt);
      const remainingMs = maxWindowMs - elapsedMs;
      if (remainingMs <= 0) {
        params.onProgress?.({
          attempt,
          elapsedMs,
          nextRetryInMs: null,
          lastError: err instanceof Error ? err : new Error(String(err)),
        });
        throw err;
      }

      const nextRetryInMs = Math.min(
        remainingMs,
        maxDelayMs,
        Math.round(baseDelayMs * Math.pow(1.6, Math.max(0, attempt - 1)))
      );
      params.onProgress?.({
        attempt,
        elapsedMs,
        nextRetryInMs,
        lastError: err instanceof Error ? err : new Error(String(err)),
      });

      await sleepFn(nextRetryInMs, params.signal);
    }
  }
}

async function apiFetch<T>(
  path: string,
  init?: RequestInit & { timeoutMs?: number }
): Promise<T> {
  const timeoutMs = init?.timeoutMs ?? 15_000;
  const controller = new AbortController();
  const timeoutId = globalThis.setTimeout(() => controller.abort(), timeoutMs);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init?.headers as Record<string, string> | undefined),
  };
  if (memorySessionToken) {
    headers.Authorization = `Bearer ${memorySessionToken}`;
  }

  let res: Response;
  try {
    res = await fetch(buildApiUrl(path), {
      ...init,
      signal: controller.signal,
      credentials: 'include',
      headers,
    });
  } catch (err) {
    const isAbort =
      (typeof DOMException !== 'undefined' &&
        err instanceof DOMException &&
        err.name === 'AbortError') ||
      (err instanceof Error && err.name === 'AbortError');
    const wrapped = new Error(
      isAbort
        ? 'The game server took too long to respond. It may be waking up—your session is still safe.'
        : 'Unable to reach the game server. Check your connection and retry.'
    ) as ApiError;
    wrapped.isTransient = true;
    wrapped.isTimeout = isAbort;
    throw wrapped;
  } finally {
    globalThis.clearTimeout(timeoutId);
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`) as ApiError;
    err.status = res.status;
    err.isTransient = res.status === 408 || res.status === 429 || res.status >= 500;
    throw err;
  }
  return data as T;
}

// Single in-flight promise deduplicates concurrent reconnect requests from
// mount, visibilitychange, pageshow, online, and WebSocket auth recovery.
let reconnectInFlight: {
  key: string;
  promise: Promise<{ roomCode: string; state: ClientGameState }>;
} | null = null;

export const gameApi = {
  async createRoom(params: {
    hostName: string;
    hostAvatar: AvatarId;
    minPlayers?: number;
    maxPlayers?: number;
    gameMode?: GameMode;
    preset?: 6 | 8 | 10 | 12 | 15 | 20;
  }): Promise<{ sessionToken: string; roomCode: string; state: ClientGameState }> {
    const res = await apiFetch<{ sessionToken: string; roomCode: string; state: ClientGameState }>(
      '/api/rooms/create',
      { method: 'POST', body: JSON.stringify(params) }
    );
    setMemorySessionToken(res.sessionToken);
    setLastRoomHint(res.roomCode);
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
    setLastRoomHint(res.roomCode);
    return res;
  },

  async joinDisplay(roomCode: string): Promise<{ sessionToken: string; roomCode: string; state: ClientGameState }> {
    const res = await apiFetch<{ sessionToken: string; roomCode: string; state: ClientGameState }>(
      '/api/rooms/display',
      { method: 'POST', body: JSON.stringify({ roomCode }) }
    );
    setMemorySessionToken(res.sessionToken);
    setLastRoomHint(res.roomCode);
    return res;
  },

  async leaveRoom(roomCode?: string): Promise<void> {
    await apiFetch('/api/rooms/leave', {
      method: 'POST',
      body: JSON.stringify(roomCode ? { roomCode } : {}),
      timeoutMs: 8_000,
    }).catch(() => {});
    setMemorySessionToken(null);
    setLastRoomHint(null);
    reconnectInFlight = null;
  },

  async reconnect(
    roomCode?: string,
    opts?: { timeoutMs?: number }
  ): Promise<{ roomCode: string; state: ClientGameState }> {
    const normalized = roomCode?.trim().toUpperCase() || '';
    // Coalesce concurrent reconnects for the same room OR when either caller omitted the room code
    // (prevents parallel /api/game/reconnect requests during boot + manual Retry / visibility wake).
    if (
      reconnectInFlight &&
      (reconnectInFlight.key === normalized || !normalized || !reconnectInFlight.key)
    ) {
      return reconnectInFlight.promise;
    }

    const promise = apiFetch<{ roomCode: string; state: ClientGameState }>('/api/game/reconnect', {
      method: 'POST',
      body: JSON.stringify(normalized ? { roomCode: normalized } : {}),
      timeoutMs: opts?.timeoutMs ?? DEFAULT_RECONNECT_TIMEOUT_MS,
    })
      .then((res) => {
        setLastRoomHint(res.roomCode);
        return res;
      })
      .finally(() => {
        if (reconnectInFlight?.promise === promise) {
          reconnectInFlight = null;
        }
      });

    reconnectInFlight = { key: normalized, promise };
    return promise;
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

  async addBots(
    config:
      | BotProfile
      | { profile?: BotProfile; difficulty?: BotDifficulty; personality?: BotPersonality },
    count = 1
  ): Promise<{ state: ClientGameState; addedBotIds: string[] }> {
    const body = typeof config === 'string' ? { profile: config, count } : { ...config, count };
    return apiFetch('/api/rooms/bots/add', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  async fillBotsToMin(
    config:
      | BotProfile
      | { profile?: BotProfile; difficulty?: BotDifficulty; personality?: BotPersonality }
  ): Promise<{ state: ClientGameState; addedBotIds: string[] }> {
    const body = typeof config === 'string' ? { profile: config } : config;
    return apiFetch('/api/rooms/bots/fill', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  async updateBotConfig(
    playerId: string,
    patch: { profile?: BotProfile; difficulty?: BotDifficulty; personality?: BotPersonality }
  ): Promise<{ state: ClientGameState }> {
    return apiFetch('/api/rooms/bots/update', {
      method: 'POST',
      body: JSON.stringify({ playerId, ...patch }),
    });
  },

  async updateBotProfile(
    playerId: string,
    profile: BotProfile
  ): Promise<{ state: ClientGameState }> {
    return apiFetch('/api/rooms/bots/update', {
      method: 'POST',
      body: JSON.stringify({ playerId, profile }),
    });
  },

  async updateBotLanguage(language: BotLanguage): Promise<{ state: ClientGameState }> {
    return apiFetch('/api/rooms/bots/language', {
      method: 'POST',
      body: JSON.stringify({ language }),
    });
  },

  async removeBot(playerId: string): Promise<{ state: ClientGameState }> {
    return apiFetch('/api/rooms/bots/remove', {
      method: 'POST',
      body: JSON.stringify({ playerId }),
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

  async submitAction(
    params: {
      promptId: string;
      targetId: string | null;
      message?: string;
      skip?: boolean;
      idempotencyKey?: string;
    },
    options?: { maxRetries?: number; retryDelayMs?: number }
  ): Promise<{ state: ClientGameState }> {
    const idempotencyKey =
      typeof params.idempotencyKey === 'string' && params.idempotencyKey.trim().length > 0
        ? params.idempotencyKey.trim()
        : createIdempotencyKey('night');
    const payload = {
      ...params,
      idempotencyKey,
    };
    const maxRetries = Math.max(0, options?.maxRetries ?? 2);
    const baseDelayMs = Math.max(0, options?.retryDelayMs ?? 250);

    let lastError: unknown;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        return await apiFetch('/api/game/action', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      } catch (err) {
        lastError = err;
        const canRetry =
          attempt < maxRetries && isTransientNetworkError(err) && !isStaleNightActionError(err);
        if (!canRetry) {
          throw err;
        }
        const delayMs = baseDelayMs * (attempt + 1);
        if (delayMs > 0) {
          await new Promise((resolve) => globalThis.setTimeout(resolve, delayMs));
        }
      }
    }
    throw lastError;
  },

  async submitVote(targetId: string | null): Promise<{ state: ClientGameState }> {
    return apiFetch('/api/game/vote', { method: 'POST', body: JSON.stringify({ targetId }) });
  },

  async submitGhostTask(params: {
    taskId: string;
    answer: number[];
    idempotencyKey?: string;
  }): Promise<{ ok: boolean; alreadyProcessed?: boolean; clueUnlocked?: boolean; state: ClientGameState }> {
    const idempotencyKey =
      typeof params.idempotencyKey === 'string' && params.idempotencyKey.trim().length > 0
        ? params.idempotencyKey.trim()
        : createIdempotencyKey('gt');
    return apiFetch('/api/game/ghost-task', {
      method: 'POST',
      body: JSON.stringify({
        taskId: params.taskId,
        answer: params.answer,
        idempotencyKey,
      }),
    });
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
