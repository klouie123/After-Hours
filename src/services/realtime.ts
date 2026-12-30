import type { ClientGameState } from '../../shared/types.ts';
import type {
  MovementInputMessage,
  MovementServerMessage,
} from '../../shared/manorMovement.ts';
import { getMemorySessionToken } from './gameApi.ts';
import { buildWsUrl } from './apiConfig.ts';

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'offline';

export interface RealtimeSubscription {
  close: () => void;
  reconnectNow: () => void;
  ensureConnected: () => void;
  sendMovementInput: (input: MovementInputMessage) => void;
}

const PING_INTERVAL_MS = 18_000;
const PONG_STALE_TIMEOUT_MS = 42_000;
const VISIBILITY_STALE_CHECK_MS = 20_000;
const DISCONNECTED_POLL_INTERVAL_MS = 4_500;

export function subscribeToRoom(params: {
  roomCode: string;
  onState: (state: ClientGameState) => void;
  onMovement?: (message: MovementServerMessage) => void;
  onStatus: (status: ConnectionStatus) => void;
  onAuthError?: () => void;
  onResume?: () => void;
  getLocalRevision?: () => number;
  onRevisionMismatch?: () => void;
  onFallbackPoll?: () => void;
}): RealtimeSubscription {
  let closed = false;
  let authFailed = false;
  let ws: WebSocket | null = null;
  let retryTimer: number | null = null;
  let pingTimer: number | null = null;
  let fallbackPollTimer: number | null = null;
  let attempt = 0;
  let lastActivityAt = Date.now();
  let currentStatus: ConnectionStatus = 'connecting';

  const stopFallbackPoll = () => {
    if (fallbackPollTimer !== null) {
      window.clearInterval(fallbackPollTimer);
      fallbackPollTimer = null;
    }
  };

  const startFallbackPoll = () => {
    if (closed || !params.onFallbackPoll || fallbackPollTimer !== null) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    fallbackPollTimer = window.setInterval(() => {
      if (closed || currentStatus === 'connected') {
        stopFallbackPoll();
        return;
      }
      if (typeof document !== 'undefined' && document.hidden) return;
      params.onFallbackPoll?.();
    }, DISCONNECTED_POLL_INTERVAL_MS);
  };

  const setStatus = (status: ConnectionStatus) => {
    currentStatus = status;
    params.onStatus(status);
    if (status === 'connected') {
      stopFallbackPoll();
    } else if (status === 'reconnecting' || status === 'connecting') {
      startFallbackPoll();
    } else {
      stopFallbackPoll();
    }
  };

  const clearTimers = () => {
    if (retryTimer !== null) {
      window.clearTimeout(retryTimer);
      retryTimer = null;
    }
    if (pingTimer !== null) {
      window.clearInterval(pingTimer);
      pingTimer = null;
    }
    stopFallbackPoll();
  };

  const cleanupSocket = (socket: WebSocket | null) => {
    if (!socket) return;
    socket.onopen = null;
    socket.onmessage = null;
    socket.onclose = null;
    socket.onerror = null;
    try {
      if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
        socket.close(1000, 'Reconnecting');
      }
    } catch {
      // Ignore already-closed socket
    }
  };

  const scheduleReconnect = () => {
    if (closed || authFailed) return;
    if (retryTimer !== null) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setStatus('offline');
      return;
    }
    attempt += 1;
    setStatus(attempt > 5 ? 'offline' : 'reconnecting');
    const delay = Math.min(8000, 600 * Math.pow(1.55, attempt));
    retryTimer = window.setTimeout(() => {
      retryTimer = null;
      connect();
    }, delay);
  };

  const connect = (force = false) => {
    if (closed) return;
    if (force) {
      authFailed = false;
      attempt = 0;
    }
    if (authFailed) return;

    if (ws && !force && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    clearTimers();
    if (ws) {
      const old = ws;
      ws = null;
      cleanupSocket(old);
    }

    setStatus(attempt === 0 ? 'connecting' : 'reconnecting');
    const url = buildWsUrl('/ws');

    let socket: WebSocket;
    try {
      socket = new WebSocket(url);
    } catch {
      scheduleReconnect();
      return;
    }
    ws = socket;

    socket.onopen = () => {
      if (closed || socket !== ws) return;
      attempt = 0;
      lastActivityAt = Date.now();
      setStatus('connected');

      const token = getMemorySessionToken();
      try {
        socket.send(
          JSON.stringify({
            type: 'auth',
            token: token ?? undefined,
            roomCode: params.roomCode,
          })
        );
      } catch {
        socket.close();
        return;
      }

      pingTimer = window.setInterval(() => {
        if (closed || socket !== ws) return;
        if (Date.now() - lastActivityAt > PONG_STALE_TIMEOUT_MS) {
          // Stale half-open socket (common after mobile browser background throttling)
          socket.close();
          return;
        }
        if (socket.readyState === WebSocket.OPEN) {
          try {
            socket.send(JSON.stringify({ type: 'ping' }));
          } catch {
            socket.close();
          }
        }
      }, PING_INTERVAL_MS);
    };

    socket.onmessage = (event) => {
      if (closed || socket !== ws) return;
      lastActivityAt = Date.now();
      try {
        const msg = JSON.parse(String(event.data)) as {
          type?: string;
          payload?: ClientGameState;
          revision?: number;
        };
        if (msg.type === 'state' && msg.payload) {
          params.onState(msg.payload);
        } else if (
          (msg.type === 'movement:snapshot' || msg.type === 'movement:delta') &&
          params.onMovement
        ) {
          params.onMovement(msg as unknown as MovementServerMessage);
        } else if (
          msg.type === 'pong' &&
          typeof msg.revision === 'number' &&
          params.getLocalRevision
        ) {
          if (msg.revision > params.getLocalRevision()) {
            params.onRevisionMismatch?.();
          }
        }
      } catch {
        // Ignore malformed frames
      }
    };

    socket.onclose = (event) => {
      if (socket !== ws) return;
      ws = null;
      if (pingTimer !== null) {
        window.clearInterval(pingTimer);
        pingTimer = null;
      }
      if (closed) return;

      if (event.code === 4401) {
        authFailed = true;
        setStatus('offline');
        params.onAuthError?.();
        return;
      }
      scheduleReconnect();
    };

    socket.onerror = () => {
      if (socket !== ws) return;
      try {
        socket.close();
      } catch {
        // Ignore
      }
    };
  };

  const ensureLiveAfterWake = () => {
    if (closed) return;
    const stale = Date.now() - lastActivityAt > VISIBILITY_STALE_CHECK_MS;
    const notOpen = !ws || ws.readyState !== WebSocket.OPEN;
    if (notOpen || stale) {
      connect(true);
    } else {
      try {
        ws?.send(JSON.stringify({ type: 'ping' }));
      } catch {
        connect(true);
      }
    }
    params.onResume?.();
  };

  const onVisibilityChange = () => {
    if (!document.hidden) {
      ensureLiveAfterWake();
    }
  };

  const onPageShow = () => {
    // Handles iOS/Android bfcache restore and tab wake reliably without stranding retries
    if (!ws || ws.readyState !== WebSocket.OPEN || retryTimer === null) {
      ensureLiveAfterWake();
    }
  };

  const onPageHide = () => {
    // Backgrounding/bfcache entry is NOT leaving the room; only pause active timers
    if (retryTimer !== null) {
      window.clearTimeout(retryTimer);
      retryTimer = null;
    }
    stopFallbackPoll();
  };

  const onOnline = () => {
    ensureLiveAfterWake();
  };

  const onOffline = () => {
    if (!closed) setStatus('offline');
  };

  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('pageshow', onPageShow);
  window.addEventListener('pagehide', onPageHide);
  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);

  connect();

  return {
    reconnectNow: () => connect(true),
    ensureConnected: () => {
      if (closed) return;
      if (authFailed || !ws || (ws.readyState !== WebSocket.OPEN && ws.readyState !== WebSocket.CONNECTING)) {
        connect(true);
      }
    },
    sendMovementInput: (input: MovementInputMessage) => {
      if (closed || !ws || ws.readyState !== WebSocket.OPEN) return;
      try {
        ws.send(
          JSON.stringify({
            type: 'movement:input',
            seq: input.seq,
            dx: input.dx,
            dz: input.dz,
          })
        );
      } catch {
        // Ignore transient write failures; reconnect handles recovery
      }
    },
    close: () => {
      closed = true;
      clearTimers();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      const old = ws;
      ws = null;
      cleanupSocket(old);
    },
  };
}
