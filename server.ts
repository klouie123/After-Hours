import express, { type Request, type Response } from 'express';
import http, { type IncomingMessage } from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { WebSocketServer, WebSocket } from 'ws';
import { z } from 'zod';
import 'dotenv/config';
import { AfterHoursGameManager, type AuthSession } from './server/gameManager.ts';
import { SupabasePersistenceStore } from './server/persistence/supabaseStore.ts';
import { InMemoryPersistenceStore } from './server/persistence/inMemoryStore.ts';
import type { PersistenceRepository, VerifiedAuthUser } from './server/persistence/repository.ts';
import type { AvatarId, ChatChannel, Faction, PresetKey, RoleId } from './shared/types.ts';

const PORT = Number(process.env.PORT ?? 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const SESSION_COOKIE = 'ah_session';
const ROOM_COOKIE = 'ah_room';
const BOOT_TIME = Date.now();

const supabaseUrl = process.env.SUPABASE_URL?.trim();
// Support both Vercel Marketplace Supabase key (SUPABASE_SECRET_KEY) and legacy alias (SUPABASE_SERVICE_ROLE_KEY)
const supabaseServerKey =
  process.env.SUPABASE_SECRET_KEY?.trim() ||
  process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

const allowInMemoryInProd = process.env.ALLOW_IN_MEMORY_PERSISTENCE === 'true';

if (IS_PROD && (!supabaseUrl || !supabaseServerKey) && !allowInMemoryInProd) {
  console.error(
    '[Startup] Refusing to start in production without SUPABASE_URL and SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY). ' +
      'Set these server environment variables to enable SupabasePersistenceStore.'
  );
  process.exit(1);
}

const persistence: PersistenceRepository =
  supabaseUrl && supabaseServerKey
    ? new SupabasePersistenceStore(supabaseUrl, supabaseServerKey)
    : new InMemoryPersistenceStore();

const persistenceProvider =
  persistence.mode === 'supabase' ? 'SupabasePersistenceStore' : 'InMemoryPersistenceStore';

let recoveryStatus: 'ok' | 'degraded' | 'memory' =
  persistence.mode === 'supabase' ? 'ok' : 'memory';

const manager = new AfterHoursGameManager(persistence);

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '64kb' }));

const extraAllowedOrigins = new Set(
  (process.env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim().replace(/\/$/, ''))
    .filter(Boolean)
);

// Strict origin validation (same-origin OR explicit ALLOWED_ORIGINS allowlist; never wildcard *)
function isHeaderOriginAllowed(headers: IncomingMessage['headers']): boolean {
  const origin = headers.origin;
  if (!origin) return true;
  const normalized = origin.replace(/\/$/, '');
  if (extraAllowedOrigins.has(normalized)) return true;
  try {
    const originHost = new URL(origin).host;
    const expectedHost =
      (headers['x-forwarded-host'] as string | undefined)?.split(',')[0].trim() || headers.host;
    return originHost === expectedHost;
  } catch {
    return false;
  }
}

function isOriginAllowed(req: Request): boolean {
  return isHeaderOriginAllowed(req.headers);
}

// Reflect explicitly allowlisted origins only (supports split Vercel frontend + persistent Node host)
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && extraAllowedOrigins.has(origin.replace(/\/$/, ''))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader('Vary', 'Origin');
  }
  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  next();
});

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

function setSessionCookies(req: Request, res: Response, token: string, roomCode: string): void {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const attrs = [
    'HttpOnly',
    'Path=/',
    `Max-Age=${60 * 60 * 12}`,
    isHttps ? 'SameSite=None' : 'SameSite=Lax',
    ...(isHttps ? ['Secure', 'Partitioned'] : []),
  ];
  res.setHeader('Set-Cookie', [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}; ${attrs.join('; ')}`,
    `${ROOM_COOKIE}=${encodeURIComponent(roomCode)}; ${attrs.join('; ')}`,
  ]);
}

function clearSessionCookies(req: Request, res: Response): void {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const attrs = [
    'HttpOnly',
    'Path=/',
    'Max-Age=0',
    isHttps ? 'SameSite=None' : 'SameSite=Lax',
    ...(isHttps ? ['Secure', 'Partitioned'] : []),
  ];
  res.setHeader('Set-Cookie', [
    `${SESSION_COOKIE}=; ${attrs.join('; ')}`,
    `${ROOM_COOKIE}=; ${attrs.join('; ')}`,
  ]);
}

function extractBearer(req: Request): string | undefined {
  const authHeader = req.headers.authorization;
  return authHeader && authHeader.startsWith('Bearer ')
    ? authHeader.slice(7).trim()
    : undefined;
}

function extractAuth(req: Request, explicitRoomCode?: string): AuthSession | null {
  const cookies = parseCookies(req.headers.cookie);
  const bearerToken = extractBearer(req);
  const token = bearerToken || cookies[SESSION_COOKIE];
  const roomHint =
    explicitRoomCode || cookies[ROOM_COOKIE] || (req.query.roomCode as string | undefined);
  return manager.authenticateToken(roomHint, token);
}

function requireAuth(req: Request, res: Response, roomCodeHint?: string): AuthSession | null {
  if (req.method !== 'GET' && !req.headers.authorization) {
    if (!isOriginAllowed(req)) {
      res.status(403).json({ error: 'Cross-origin request rejected.' });
      return null;
    }
  }
  const session = extractAuth(req, roomCodeHint);
  if (!session) {
    res.status(401).json({ error: 'Invalid or expired player session.' });
    return null;
  }
  return session;
}

async function requireSupabaseUser(req: Request, res: Response): Promise<VerifiedAuthUser | null> {
  if (!isOriginAllowed(req)) {
    res.status(403).json({ error: 'Cross-origin request rejected.' });
    return null;
  }
  const token = extractBearer(req);
  if (!token) {
    res.status(401).json({ error: 'Sign in required to access your archive.' });
    return null;
  }
  const user = await persistence.verifyAuthToken(token);
  if (!user) {
    res.status(401).json({ error: 'Invalid or expired account session.' });
    return null;
  }
  return user;
}

const AVATARS: AvatarId[] = [
  'lantern', 'mask', 'raven', 'hourglass', 'key', 'quill', 'mirror', 'crown',
  'rose', 'compass', 'chalice', 'candle', 'moth', 'dagger', 'moon', 'chess',
  'owl', 'pocketwatch', 'spectacles', 'seal',
];

const createRoomSchema = z.object({
  hostName: z.string().trim().min(1).max(24),
  hostAvatar: z.enum(AVATARS as [AvatarId, ...AvatarId[]]).default('lantern'),
  preset: z.union([
    z.literal(6), z.literal(8), z.literal(10),
    z.literal(12), z.literal(15), z.literal(20),
  ]).optional(),
});

const joinRoomSchema = z.object({
  roomCode: z.string().trim().min(4).max(10),
  name: z.string().trim().min(1).max(24),
  avatar: z.enum(AVATARS as [AvatarId, ...AvatarId[]]).default('mask'),
});

const archiveSaveSchema = z.object({
  displayName: z.string().trim().min(1).max(24),
  preferredAvatar: z.enum(AVATARS as [AvatarId, ...AvatarId[]]).default('lantern'),
  roomCode: z.string().trim().min(4).max(8).regex(/^[A-Za-z0-9]+$/),
  playerCount: z.number().int().min(1).max(20),
  totalDays: z.number().int().min(0).max(100),
  winningFaction: z.enum(['crew', 'imposter', 'independent', 'none']),
  myRoleId: z.string().max(32).optional(),
  myRoleName: z.string().trim().min(1).max(64),
  myFaction: z.enum(['crew', 'imposter', 'independent']),
  didWin: z.boolean(),
  reason: z.string().max(240),
});

// Track connected WebSockets strictly scoped per room & session
interface SocketClient {
  ws: WebSocket;
  roomId: string;
  playerId: string | null;
  isDisplayMode: boolean;
  lastPongAt: number;
}

const clients = new Set<SocketClient>();

function pushStateToSocket(client: SocketClient): void {
  if (client.ws.readyState !== WebSocket.OPEN) return;
  const room = manager.getRoomById(client.roomId);
  if (!room) return;
  const player = client.playerId ? room.players.get(client.playerId) ?? null : null;
  const state = manager.buildClientState(room, player, client.isDisplayMode);
  client.ws.send(JSON.stringify({ type: 'state', payload: state }));
}

manager.onRoomUpdate((room) => {
  for (const client of clients) {
    if (client.roomId === room.id) {
      pushStateToSocket(client);
    }
  }
});

// --- Health & Status Endpoint ---
app.get('/api/health', (_req, res) => {
  const hasPersistError = Boolean(manager.getLastPersistError());
  const healthy = recoveryStatus !== 'degraded';
  res.status(healthy ? 200 : 503).json({
    ok: healthy,
    persistence: manager.getPersistenceMode(),
    persistenceProvider,
    supabaseConfigured: Boolean(supabaseUrl && supabaseServerKey),
    recoveryStatus,
    hasPersistError,
    activeRooms: manager.getActiveRoomCount(),
    uptimeSec: Math.floor((Date.now() - BOOT_TIME) / 1000),
  });
});

// --- Supabase Auth-Verified Profile, Archive & Stats Endpoints ---
app.get('/api/archive', async (req, res) => {
  const user = await requireSupabaseUser(req, res);
  if (!user) return;
  try {
    const data = await persistence.loadUserArchive(user.id);
    return res.json(data);
  } catch (err) {
    console.error('[Archive] Load failed:', err instanceof Error ? err.message : String(err));
    return res.status(500).json({ error: 'Unable to load match archive.' });
  }
});

app.post('/api/archive/save', async (req, res) => {
  const user = await requireSupabaseUser(req, res);
  if (!user) return;
  const parsed = archiveSaveSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid match archive payload.' });
  }
  try {
    const result = await persistence.saveMatchArchiveAndStats(user.id, {
      displayName: parsed.data.displayName,
      preferredAvatar: parsed.data.preferredAvatar,
      roomCode: parsed.data.roomCode.toUpperCase(),
      playerCount: parsed.data.playerCount,
      totalDays: parsed.data.totalDays,
      winningFaction: parsed.data.winningFaction as Faction | 'none',
      myRoleId: parsed.data.myRoleId as RoleId | undefined,
      myRoleName: parsed.data.myRoleName,
      myFaction: parsed.data.myFaction as Faction,
      didWin: parsed.data.didWin,
      reason: parsed.data.reason,
    });
    return res.status(result.archived ? 201 : 200).json(result);
  } catch (err) {
    console.error('[Archive] Save failed:', err instanceof Error ? err.message : String(err));
    return res.status(500).json({ error: 'Unable to save match archive.' });
  }
});

app.delete('/api/archive/:id', async (req, res) => {
  const user = await requireSupabaseUser(req, res);
  if (!user) return;
  try {
    const ok = await persistence.deleteArchivedMatch(user.id, req.params.id);
    return res.json({ ok });
  } catch (err) {
    console.error('[Archive] Delete failed:', err instanceof Error ? err.message : String(err));
    return res.status(500).json({ error: 'Unable to delete archived match.' });
  }
});

// --- Room & Game REST API Endpoints ---
app.post('/api/rooms/create', (req, res) => {
  if (!isOriginAllowed(req)) {
    return res.status(403).json({ error: 'Cross-origin request rejected.' });
  }
  const parsed = createRoomSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Please provide a valid display name and avatar.' });
  }
  const { room, host, sessionToken } = manager.createRoom({
    hostName: parsed.data.hostName,
    hostAvatar: parsed.data.hostAvatar,
    preset: parsed.data.preset as PresetKey | undefined,
  });
  setSessionCookies(req, res, sessionToken, room.code);
  return res.status(201).json({
    sessionToken,
    roomCode: room.code,
    state: manager.buildClientState(room, host, false),
  });
});

app.post('/api/rooms/join', (req, res) => {
  if (!isOriginAllowed(req)) {
    return res.status(403).json({ error: 'Cross-origin request rejected.' });
  }
  const parsed = joinRoomSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Please enter a valid room code and display name.' });
  }
  const result = manager.joinRoom({
    roomCode: parsed.data.roomCode,
    name: parsed.data.name,
    avatar: parsed.data.avatar,
  });
  if (!result.ok) {
    return res.status(result.status).json({ error: result.error });
  }
  setSessionCookies(req, res, result.sessionToken, result.room.code);
  return res.status(201).json({
    sessionToken: result.sessionToken,
    roomCode: result.room.code,
    state: manager.buildClientState(result.room, result.player, false),
  });
});

app.post('/api/rooms/display', (req, res) => {
  if (!isOriginAllowed(req)) {
    return res.status(403).json({ error: 'Cross-origin request rejected.' });
  }
  const schema = z.object({ roomCode: z.string().trim().min(4).max(10) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Enter a valid room code.' });
  }
  const result = manager.joinDisplay(parsed.data.roomCode);
  if (!result.ok) {
    return res.status(result.status).json({ error: result.error });
  }
  setSessionCookies(req, res, result.displayToken, result.room.code);
  return res.json({
    sessionToken: result.displayToken,
    roomCode: result.room.code,
    state: manager.buildClientState(result.room, null, true),
  });
});

app.post('/api/rooms/leave', (req, res) => {
  const session = extractAuth(req, req.body?.roomCode);
  if (session?.player) {
    const leavingRoomId = session.room.id;
    const leavingPlayerId = session.player.id;
    manager.leaveRoom(session);
    for (const client of Array.from(clients)) {
      if (client.roomId === leavingRoomId && client.playerId === leavingPlayerId) {
        clients.delete(client);
        try {
          client.ws.close(1000, 'Left room');
        } catch {
          // Ignore already-closed socket
        }
      }
    }
  }
  clearSessionCookies(req, res);
  return res.json({ ok: true });
});

app.post('/api/rooms/ready', (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  const parsed = z.object({ ready: z.boolean() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid ready flag.' });
  const result = manager.setReady(session, parsed.data.ready);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.json({ state: manager.buildClientState(session.room, session.player, session.isDisplayMode) });
});

app.post('/api/rooms/settings', (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  const result = manager.updateSettings(session, req.body ?? {});
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.json({ state: manager.buildClientState(session.room, session.player, session.isDisplayMode) });
});

app.post('/api/rooms/transfer-host', (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  const parsed = z.object({ targetPlayerId: z.string().min(1).max(128) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid target player.' });
  const result = manager.transferHost(session, parsed.data.targetPlayerId);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.json({ state: manager.buildClientState(session.room, session.player, session.isDisplayMode) });
});

app.post('/api/game/start', (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  const result = manager.startMatch(session);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.json({ state: manager.buildClientState(session.room, session.player, session.isDisplayMode) });
});

app.post('/api/game/restart', (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  const result = manager.restartToLobby(session);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.json({ state: manager.buildClientState(session.room, session.player, session.isDisplayMode) });
});

app.post('/api/game/end', (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  const result = manager.endMatchByHost(session);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.json({ state: manager.buildClientState(session.room, session.player, session.isDisplayMode) });
});

app.get('/api/game/state', (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  return res.json({
    state: manager.buildClientState(session.room, session.player, session.isDisplayMode),
  });
});

app.post('/api/game/action', (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  const schema = z.object({
    promptId: z.string().min(1).max(128),
    targetId: z.string().min(1).max(128).nullable(),
    message: z.string().max(180).optional(),
    idempotencyKey: z.string().max(128).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid action payload.' });

  const result = manager.submitNightAction(session, parsed.data);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.json({ state: manager.buildClientState(session.room, session.player, session.isDisplayMode) });
});

app.post('/api/game/vote', (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  const parsed = z.object({ targetId: z.string().min(1).max(128).nullable() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid vote payload.' });

  const result = manager.submitVote(session, parsed.data.targetId);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.json({ state: manager.buildClientState(session.room, session.player, session.isDisplayMode) });
});

app.post('/api/game/pause', (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  const parsed = z
    .object({
      expectedPauseVersion: z.number().int().min(0).optional(),
      idempotencyKey: z.string().max(128).optional(),
    })
    .safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: 'Invalid pause payload.' });

  const result = manager.pauseGame(session, parsed.data);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.json({ state: manager.buildClientState(session.room, session.player, session.isDisplayMode) });
});

app.post('/api/game/resume', (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  const parsed = z
    .object({
      expectedPauseVersion: z.number().int().min(0).optional(),
      idempotencyKey: z.string().max(128).optional(),
    })
    .safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: 'Invalid resume payload.' });

  const result = manager.resumeGame(session, parsed.data);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.json({ state: manager.buildClientState(session.room, session.player, session.isDisplayMode) });
});

app.post('/api/game/advance', (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  const result = manager.requestAdvance(session);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.json({ state: manager.buildClientState(session.room, session.player, session.isDisplayMode) });
});

app.post('/api/game/reconnect', (req, res) => {
  const requestedCode =
    typeof req.body?.roomCode === 'string' ? req.body.roomCode.trim().toUpperCase() : undefined;
  const session = requireAuth(req, res, requestedCode);
  if (!session) return;
  manager.markConnection(session, true);
  // Refresh cookie sliding window without logging or echoing raw credentials
  const cookies = parseCookies(req.headers.cookie);
  const activeToken = extractBearer(req) || cookies[SESSION_COOKIE];
  if (activeToken) {
    setSessionCookies(req, res, activeToken, session.room.code);
  }
  return res.json({
    roomCode: session.room.code,
    state: manager.buildClientState(session.room, session.player, session.isDisplayMode),
  });
});

app.post('/api/chat/send', (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  const schema = z.object({
    channel: z.enum(['lobby', 'public', 'imposter', 'ghost']),
    body: z.string().trim().min(1).max(400),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Please enter a valid message.' });

  const result = manager.sendChatMessage(session, {
    channel: parsed.data.channel as ChatChannel,
    body: parsed.data.body,
  });
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.status(201).json({ message: result.message });
});

// --- HTTP + WebSocket Server ---
const server = http.createServer(app);
const wss = new WebSocketServer({
  server,
  path: '/ws',
  verifyClient: ({ req }, done) => {
    if (!isHeaderOriginAllowed(req.headers)) {
      return done(false, 403, 'Cross-origin WebSocket rejected.');
    }
    return done(true);
  },
});

const WS_HEARTBEAT_INTERVAL_MS = 25_000;
const WS_STALE_TIMEOUT_MS = 75_000;

const wsHeartbeatHandle = setInterval(() => {
  const now = Date.now();
  for (const client of Array.from(clients)) {
    if (client.ws.readyState !== WebSocket.OPEN) {
      clients.delete(client);
      continue;
    }
    if (now - client.lastPongAt > WS_STALE_TIMEOUT_MS) {
      try {
        client.ws.terminate();
      } catch {
        // Ignore already-closed socket
      }
      continue;
    }
    try {
      client.ws.ping();
    } catch {
      // Termination handled on next sweep or close event
    }
  }
}, WS_HEARTBEAT_INTERVAL_MS);
wsHeartbeatHandle.unref?.();

wss.on('close', () => {
  clearInterval(wsHeartbeatHandle);
});

wss.on('connection', (ws, req) => {
  const cookies = parseCookies(req.headers.cookie);
  let activeClient: SocketClient | null = null;

  const attachSession = (rawToken: string | undefined, roomHint?: string) => {
    const session = manager.authenticateToken(
      roomHint || cookies[ROOM_COOKIE],
      rawToken || cookies[SESSION_COOKIE]
    );
    if (!session) {
      ws.send(JSON.stringify({ type: 'error', error: 'Unauthorized session.' }));
      ws.close(4401, 'Unauthorized');
      return;
    }

    const nextPlayerId = session.player?.id ?? null;
    // Avoid double markConnection/emit when cookie auth already attached this exact socket
    if (
      activeClient &&
      activeClient.roomId === session.room.id &&
      activeClient.playerId === nextPlayerId &&
      activeClient.isDisplayMode === session.isDisplayMode
    ) {
      activeClient.lastPongAt = Date.now();
      pushStateToSocket(activeClient);
      return;
    }

    if (activeClient) clients.delete(activeClient);

    activeClient = {
      ws,
      roomId: session.room.id,
      playerId: nextPlayerId,
      isDisplayMode: session.isDisplayMode,
      lastPongAt: Date.now(),
    };
    clients.add(activeClient);
    manager.markConnection(session, true);
    pushStateToSocket(activeClient);
  };

  ws.on('pong', () => {
    if (activeClient) activeClient.lastPongAt = Date.now();
  });

  if (cookies[SESSION_COOKIE]) {
    attachSession(cookies[SESSION_COOKIE], cookies[ROOM_COOKIE]);
  }

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(String(raw)) as { type?: string; token?: string; roomCode?: string };
      if (msg.type === 'auth') {
        attachSession(msg.token, msg.roomCode);
      } else if (msg.type === 'ping') {
        if (activeClient) activeClient.lastPongAt = Date.now();
        ws.send(JSON.stringify({ type: 'pong', serverTime: Date.now() }));
      }
    } catch {
      // Ignore malformed client frames
    }
  });

  ws.on('close', () => {
    if (!activeClient) return;
    const closed = activeClient;
    clients.delete(closed);

    if (closed.playerId) {
      const hasOtherSocket = Array.from(clients).some(
        (c) => c.roomId === closed.roomId && c.playerId === closed.playerId
      );
      if (!hasOtherSocket) {
        const room = manager.getRoomById(closed.roomId);
        const player = room?.players.get(closed.playerId);
        if (room && player) {
          manager.markConnection({ room, player, isDisplayMode: false }, false);
        }
      }
    }
  });
});

// --- Boot: Recover Active Rooms from Persistence FIRST, then Listen ---
async function boot() {
  try {
    const recovery = await manager.recoverFromPersistence();
    if (persistence.mode === 'supabase') {
      recoveryStatus = 'ok';
      console.log(
        `AFTER HOURS persistence: ${persistenceProvider} (recovered ${recovery.recoveredRooms} active room(s), ${recovery.pausedRooms} paused, ${recovery.advancedRooms} advanced)`
      );
    } else {
      recoveryStatus = 'memory';
      console.log(
        `AFTER HOURS persistence: ${persistenceProvider} (dev fallback — set SUPABASE_URL and SUPABASE_SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY for PostgreSQL durability)`
      );
    }
  } catch (err) {
    if (persistence.mode === 'supabase') {
      recoveryStatus = 'degraded';
    }
    console.error('[Recovery] Error recovering active rooms on startup:', err);
  }

  manager.startScheduler();

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    const indexFile = path.join(distPath, 'index.html');
    if (fs.existsSync(indexFile)) {
      app.use(express.static(distPath));
      app.get('*', (req, res) => {
        if (req.path.startsWith('/api/')) {
          return res.status(404).json({ error: 'Not found.' });
        }
        res.sendFile(indexFile);
      });
    } else {
      // Standalone API + WebSocket deployment (e.g., Railway / Render) where frontend is hosted on Vercel
      app.get('/', (_req, res) => {
        res.json({
          service: 'after-hours-server',
          ok: recoveryStatus !== 'degraded',
          persistence: manager.getPersistenceMode(),
          persistenceProvider,
        });
      });
    }
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`AFTER HOURS server listening on port ${PORT}`);
  });
}

// Graceful shutdown flushes all queued Supabase snapshot writes
async function shutdown(signal: string) {
  console.log(`Received ${signal}, flushing persistence queue...`);
  clearInterval(wsHeartbeatHandle);
  manager.stopScheduler();
  await manager.flushPendingWrites();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
}

process.on('SIGTERM', () => { void shutdown('SIGTERM'); });
process.on('SIGINT', () => { void shutdown('SIGINT'); });

boot().catch((err) => {
  console.error('Failed to boot AFTER HOURS server:', err);
  process.exit(1);
});
