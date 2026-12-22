import type { ClientGameState } from '../../shared/types.ts';
import { getMemorySessionToken } from './gameApi.ts';

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'offline';

export interface RealtimeSubscription {
  close: () => void;
}

export function subscribeToRoom(params: {
  roomCode: string;
  onState: (state: ClientGameState) => void;
  onStatus: (status: ConnectionStatus) => void;
}): RealtimeSubscription {
  let closed = false;
  let ws: WebSocket | null = null;
  let retryTimer: number | null = null;
  let pingTimer: number | null = null;
  let attempt = 0;

  const connect = () => {
    if (closed) return;
    params.onStatus(attempt === 0 ? 'connecting' : 'reconnecting');

    const rawApiOrigin = ((import.meta.env.VITE_API_ORIGIN as string | undefined) ?? '').trim().replace(/\/$/, '');
    let wsBase: string;
    if (rawApiOrigin) {
      wsBase = rawApiOrigin.replace(/^http/i, 'ws');
    } else {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      wsBase = `${protocol}//${window.location.host}`;
    }
    const url = `${wsBase}/ws`;

    try {
      ws = new WebSocket(url);
    } catch {
      scheduleReconnect();
      return;
    }

    ws.onopen = () => {
      attempt = 0;
      params.onStatus('connected');
      const token = getMemorySessionToken();
      ws?.send(
        JSON.stringify({
          type: 'auth',
          token: token ?? undefined,
          roomCode: params.roomCode,
        })
      );

      pingTimer = window.setInterval(() => {
        if (ws?.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'ping' }));
        }
      }, 20000);
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as { type?: string; payload?: ClientGameState };
        if (msg.type === 'state' && msg.payload) {
          params.onState(msg.payload);
        }
      } catch {
        // Ignore malformed messages
      }
    };

    ws.onclose = () => {
      if (pingTimer !== null) {
        clearInterval(pingTimer);
        pingTimer = null;
      }
      if (!closed) {
        scheduleReconnect();
      }
    };

    ws.onerror = () => {
      ws?.close();
    };
  };

  const scheduleReconnect = () => {
    if (closed) return;
    attempt += 1;
    params.onStatus(attempt > 4 ? 'offline' : 'reconnecting');
    const delay = Math.min(8000, 600 * Math.pow(1.6, attempt));
    retryTimer = window.setTimeout(connect, delay);
  };

  connect();

  return {
    close: () => {
      closed = true;
      if (retryTimer !== null) clearTimeout(retryTimer);
      if (pingTimer !== null) clearInterval(pingTimer);
      ws?.close();
    },
  };
}
