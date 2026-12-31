import express, { type Request, type Response } from 'express';
import http, { type IncomingMessage } from 'node:http';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { WebSocketServer, WebSocket } from 'ws';
import { z } from 'zod';
import 'dotenv/config';
import { AfterHoursGameManager, hashToken, type AuthSession } from './server/gameManager.ts';
import { SupabasePersistenceStore } from './server/persistence/supabaseStore.ts';
import { InMemoryPersistenceStore } from './server/persistence/inMemoryStore.ts';
import type {
  PersistenceRepository,
  VerifiedAuthUser,
  VerifiedCompletedMatch,
} from './server/persistence/repository.ts';
import {
  createDefaultRateLimitSuite,
  createRateLimitMiddleware,
  getClientIp,
} from './server/rateLimiter.ts';
import type { AvatarId, ChatChannel, PresetKey } from './shared/types.ts';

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
const rateLimits = createDefaultRateLimitSuite();
const healthCheckSecret = process.env.HEALTH_CHECK_SECRET?.trim() || '';

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '64kb' }));

const extraAllowedOrigins = new Set(
  (process.env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim().replace(/\/$/, ''))
    .filter(Boolean)
);

function isOriginValueAllowed(rawOrigin: string, headers: IncomingMessage['headers']): boolean {
  const normalized = rawOrigin.replace(/\/$/, '');
  if (extraAllowedOrigins.has(normalized)) return true;
  try {
    const originHost = new URL(rawOrigin).host;
    const expectedHost =
      (headers['x-forwarded-host'] as string | undefined)?.split(',')[0].trim() || headers.host;
    return originHost === expectedHost;
  } catch {
    return false;
  }
}

// Strict origin validation (same-origin OR explicit ALLOWED_ORIGINS allowlist; never wildcard *)
function isHeaderOriginAllowed(headers: IncomingMessage['headers']): boolean {
  const origin = headers.origin;
  if (!origin) return true;
  return isOriginValueAllowed(origin, headers);
}

function isOriginAllowed(req: Request): boolean {
  return isHeaderOriginAllowed(req.headers);
}

/**
 * Origin/CSRF protection for cookie-authenticated state-changing requests.
 * - Bearer-authenticated non-browser clients bypass browser Origin enforcement.
 * - If Origin is present, it must match same-origin or ALLOWED_ORIGINS.
 * - If Origin is absent, falls back to Referer origin validation.
 * - If BOTH Origin and Referer are absent on a request carrying a session cookie,
 *   the mutation is rejected to prevent cross-site form/no-referrer CSRF attacks.
 */
function isCookieMutationOriginAllowed(req: Request): boolean {
  if (extractBearer(req)) return true;
  const origin = req.headers.origin;
  if (origin) {
    return isOriginValueAllowed(origin, req.headers);
  }
  const referer = req.headers.referer;
  if (referer) {
    try {
      const refOrigin = new URL(referer).origin;
      return isOriginValueAllowed(refOrigin, req.headers);
    } catch {
      return false;
    }
  }
  const cookies = parseCookies(req.headers.cookie);
  if (cookies[SESSION_COOKIE]) {
    return false;
  }
  return true;
}

function safeSecretEqual(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// Reflect explicitly allowlisted origins only (supports split Vercel frontend + persistent Node host)
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && extraAllowedOrigins.has(origin.replace(/\/$/, ''))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Player-Session');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader('Vary', 'Origin');
  }
  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  next();
});

const rlRoomCreate = createRateLimitMiddleware({
  limiter: rateLimits.roomCreate,
  keyFn: getClientIp,
  message: 'Too many rooms created recently. Please wait a bit before creating another.',
});
const rlRoomJoin = createRateLimitMiddleware({
  limiter: rateLimits.roomJoin,
  keyFn: getClientIp,
  message: 'Too many join attempts. Please wait a moment and try again.',
});
const rlRoomDisplay = createRateLimitMiddleware({
  limiter: rateLimits.roomDisplay,
  keyFn: getClientIp,
  message: 'Too many display connection attempts. Please wait a moment and try again.',
});
const rlRoomLeave = createRateLimitMiddleware({
  limiter: rateLimits.roomLeave,
  keyFn: getClientIp,
});
const rlReconnect = createRateLimitMiddleware({
  limiter: rateLimits.reconnect,
  keyFn: getClientIp,
  message: 'Too many reconnect attempts. Please wait a moment before retrying.',
});
const rlGameState = createRateLimitMiddleware({
  limiter: rateLimits.gameState,
  keyFn: getClientIp,
});
const rlArchive = createRateLimitMiddleware({
  limiter: rateLimits.archive,
  keyFn: getClientIp,
  message: 'Too many archive requests. Please wait a moment and try again.',
});

function checkSessionRateLimit(
  res: Response,
  limiter: { check: (key: string) => { allowed: boolean; remaining: number; retryAfterSec: number } },
  key: string,
  message: string
): boolean {
  const result = limiter.check(key);
  res.setHeader('X-RateLimit-Remaining', String(result.remaining));
  if (!result.allowed) {
    res.setHeader('Retry-After', String(result.retryAfterSec));
    res.status(429).json({ error: message, retryAfterSec: result.retryAfterSec });
    return false;
  }
  return true;
}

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
  if (req.method !== 'GET' && !isCookieMutationOriginAllowed(req)) {
    res.status(403).json({ error: 'Cross-origin request rejected.' });
    return null;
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

const createRoomSchema = z
  .object({
    hostName: z.string().trim().min(1).max(24),
    hostAvatar: z.enum(AVATARS as [AvatarId, ...AvatarId[]]).default('lantern'),
    minPlayers: z.number().int().min(6).max(20).optional(),
    maxPlayers: z.number().int().min(6).max(20).optional(),
    gameMode: z.enum(['2d', '3d']).optional().default('2d'),
    preset: z
      .union([
        z.literal(6),
        z.literal(8),
        z.literal(10),
        z.literal(12),
        z.literal(15),
        z.literal(20),
      ])
      .optional(),
  })
  .refine(
    (data) => {
      const min = data.minPlayers ?? 6;
      const max = data.maxPlayers ?? 20;
      return min <= max;
    },
    { message: 'Minimum players cannot exceed maximum players.' }
  );

// Mutable lobby rules only; gameMode, enabledRoles, roleCounts, and allowLateJoin are locked server-side.
const updateSettingsSchema = z
  .object({
    preset: z
      .union([
        z.literal(6),
        z.literal(8),
        z.literal(10),
        z.literal(12),
        z.literal(15),
        z.literal(20),
      ])
      .optional(),
    minPlayers: z.number().optional(),
    maxPlayers: z.number().optional(),
    discussionDurationSec: z.number().optional(),
    votingDurationSec: z.number().optional(),
    nightActionDurationSec: z.number().optional(),
    morningDurationSec: z.number().optional(),
    executionDurationSec: z.number().optional(),
    roleRevealDurationSec: z.number().optional(),
    nightIntroDurationSec: z.number().optional(),
    narratorTextSpeed: z.enum(['slow', 'normal', 'instant']).optional(),
    revealRoleOnElimination: z.boolean().optional(),
    tieEliminatesNobody: z.boolean().optional(),
    imposterChatEnabled: z.boolean().optional(),
    allowInstinctCards: z.boolean().optional(),
    audioEnabled: z.boolean().optional(),
    soundEffectsEnabled: z.boolean().optional(),
    captionsEnabled: z.boolean().optional(),
  })
  .strip();

const joinRoomSchema = z.object({
  roomCode: z.string().trim().min(4).max(10),
  name: z.string().trim().min(1).max(24),
  avatar: z.enum(AVATARS as [AvatarId, ...AvatarId[]]).default('mask'),
});

// Server-authoritative archive schema: only non-outcome preferences are accepted.
// Any legacy/client-submitted outcome or role fields are stripped and never trusted.
const archiveSaveSchema = z
  .object({
    roomCode: z.string().trim().min(4).max(8).regex(/^[A-Za-z0-9]+$/),
    displayName: z.string().trim().min(1).max(24).optional(),
    preferredAvatar: z.enum(AVATARS as [AvatarId, ...AvatarId[]]).default('lantern'),
  })
  .strip();

async function resolveVerifiedCompletedMatch(
  roomCode: string,
  playerToken: string
): Promise<
  | { status: 'completed'; match: VerifiedCompletedMatch; playerName: string }
  | { status: 'display_forbidden' }
  | { status: 'qa_bot_forbidden' }
  | { status: 'in_progress' }
  | { status: 'not_found' }
> {
  const normalizedCode = roomCode.trim().toUpperCase();
  const liveSession = manager.authenticateToken(normalizedCode, playerToken);
  if (liveSession && liveSession.room.code.toUpperCase() === normalizedCode) {
    if (liveSession.isDisplayMode || !liveSession.player) {
      return { status: 'display_forbidden' };
    }
    if (liveSession.player.isBot) {
      return { status: 'not_found' };
    }
    if (liveSession.room.hasBotParticipants) {
      return { status: 'qa_bot_forbidden' };
    }
    if (liveSession.room.phase !== 'GAME_OVER' || !liveSession.room.victory) {
      return { status: 'in_progress' };
    }
    const entry = liveSession.room.victory.fullRoster.find(
      (r) => r.playerId === liveSession.player!.id
    );
    if (!entry) return { status: 'not_found' };
    return {
      status: 'completed',
      playerName: liveSession.player.name,
      match: {
        sessionId: liveSession.room.sessionId,
        roomCode: liveSession.room.code,
        playerId: liveSession.player.id,
        playerCount: liveSession.room.players.size,
        totalDays: liveSession.room.victory.totalDays,
        winningFaction: liveSession.room.victory.winningFaction,
        myRoleId: entry.roleId,
        myRoleName: entry.roleName,
        myFaction: entry.faction,
        didWin: entry.won,
        reason: liveSession.room.victory.reason,
      },
    };
  }

  const persisted = await persistence.loadCompletedMatchByPlayerSession(
    normalizedCode,
    hashToken(playerToken)
  );
  if (persisted.status !== 'completed') return persisted;
  return {
    status: 'completed',
    playerName: 'Guest',
    match: persisted.match,
  };
}

const movementInputSchema = z.object({
  type: z.literal('movement:input'),
  seq: z.number().int().min(0).max(1_000_000_000),
  dx: z.number().finite().min(-1).max(1),
  dz: z.number().finite().min(-1).max(1),
});

const ghostTaskPayloadSchema = z.object({
  taskId: z.string().min(1).max(128),
  answer: z.array(z.number().int().min(0).max(10)).min(1).max(8),
  idempotencyKey: z.string().max(128).optional(),
});

const MOVEMENT_INPUT_MIN_INTERVAL_MS = 38;

// Track connected WebSockets strictly scoped per room & session
interface SocketClient {
  ws: WebSocket;
  roomId: string;
  playerId: string | null;
  isDisplayMode: boolean;
  lastPongAt: number;
  lastMovementInputAt: number;
  lastMovementZoneKey: string;
}

const clients = new Set<SocketClient>();

function computeViewerMovementZoneKey(
  room: ReturnType<typeof manager.getRoomById>,
  playerId: string | null,
  isDisplayMode: boolean
): string {
  if (!room) return '';
  const player = playerId ? room.players.get(playerId) ?? null : null;
  const lifeTag = player ? (player.isAlive ? 'A' : 'D') : isDisplayMode ? 'DISP' : 'NONE';
  const exileTag =
    room.phase === 'EXECUTION' && playerId && room.judgment?.exilePlayerId === playerId
      ? 'EXILE'
      : 'STD';
  return `${room.matchId ?? 'm1'}:${room.phase}:${lifeTag}:${exileTag}`;
}

function pushStateToSocket(client: SocketClient): void {
  if (client.ws.readyState !== WebSocket.OPEN) return;
  const room = manager.getRoomById(client.roomId);
  if (!room) return;
  const player = client.playerId ? room.players.get(client.playerId) ?? null : null;
  const state = manager.buildClientState(room, player, client.isDisplayMode);
  client.ws.send(JSON.stringify({ type: 'state', payload: state }));
  if (room.settings.gameMode === '3d') {
    const nextZoneKey = computeViewerMovementZoneKey(room, client.playerId, client.isDisplayMode);
    if (nextZoneKey !== client.lastMovementZoneKey) {
      client.lastMovementZoneKey = nextZoneKey;
      const snapshot = manager.getMovementSnapshot(room, Date.now(), {
        playerId: client.playerId,
        isDisplayMode: client.isDisplayMode,
      });
      if (snapshot && client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(JSON.stringify(snapshot));
      }
    }
  }
}

manager.onRoomUpdate((room) => {
  for (const client of clients) {
    if (client.roomId === room.id) {
      pushStateToSocket(client);
    }
  }
});

const unsubscribeMovementUpdates = manager.onMovementUpdate((roomId, message) => {
  const room = manager.getRoomById(roomId);
  if (!room || room.settings.gameMode !== '3d') return;
  for (const client of clients) {
    if (client.roomId !== roomId || client.ws.readyState !== WebSocket.OPEN) continue;
    const filtered = manager.filterMovementMessageForViewer(
      room,
      message,
      client.playerId,
      client.isDisplayMode
    );
    if (filtered) {
      client.ws.send(JSON.stringify(filtered));
    }
  }
});

// --- Public Minimal Health Endpoint (Render healthCheckPath) ---
// Deliberately omits provider, DB configuration, recovery state, room counts, and uptime.
app.get('/api/health', (_req, res) => {
  const healthy = recoveryStatus !== 'degraded';
  res.status(healthy ? 200 : 503).json({
    ok: healthy,
    status: healthy ? 'ok' : 'degraded',
  });
});

// Optional secret-protected operational diagnostics endpoint (404 when secret is unset)
app.get('/api/health/details', (req, res) => {
  if (!healthCheckSecret) {
    return res.status(404).json({ error: 'Not found.' });
  }
  const provided =
    extractBearer(req) ||
    (typeof req.headers['x-health-token'] === 'string' ? req.headers['x-health-token'].trim() : '');
  if (!safeSecretEqual(provided, healthCheckSecret)) {
    return res.status(401).json({ error: 'Unauthorized.' });
  }
  const hasPersistError = Boolean(manager.getLastPersistError());
  const healthy = recoveryStatus !== 'degraded';
  return res.status(healthy ? 200 : 503).json({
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
app.get('/api/archive', rlArchive, async (req, res) => {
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

app.post('/api/archive/save', rlArchive, async (req, res) => {
  const user = await requireSupabaseUser(req, res);
  if (!user) return;
  if (
    !checkSessionRateLimit(
      res,
      rateLimits.archive,
      `archive:user:${user.id}`,
      'Too many archive save requests. Please wait a moment and try again.'
    )
  ) {
    return;
  }

  const parsed = archiveSaveSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid match archive payload.' });
  }

  // Require player room session token (header or HttpOnly cookie) to prove participation
  const cookies = parseCookies(req.headers.cookie);
  const headerToken =
    typeof req.headers['x-player-session'] === 'string'
      ? req.headers['x-player-session'].trim()
      : '';
  const playerToken = headerToken || cookies[SESSION_COOKIE] || '';
  if (!playerToken) {
    return res.status(401).json({
      error: 'A valid player session for that match is required to archive results.',
    });
  }

  try {
    const verified = await resolveVerifiedCompletedMatch(parsed.data.roomCode, playerToken);
    if (verified.status === 'display_forbidden') {
      return res.status(403).json({
        error: 'Shared display sessions cannot archive player match records.',
      });
    }
    if (verified.status === 'qa_bot_forbidden') {
      return res.status(403).json({
        error: 'QA matches with bot players cannot be archived or counted toward player statistics.',
      });
    }
    if (verified.status === 'in_progress') {
      return res.status(409).json({
        error: 'This match has not finished yet and cannot be archived.',
      });
    }
    if (verified.status === 'not_found') {
      return res.status(404).json({
        error: 'Completed match participation could not be verified.',
      });
    }

    const result = await persistence.saveMatchArchiveAndStats(user.id, {
      displayName: parsed.data.displayName || verified.playerName || 'Guest',
      preferredAvatar: parsed.data.preferredAvatar,
      sessionId: verified.match.sessionId,
      playerId: verified.match.playerId,
      roomCode: verified.match.roomCode,
      playerCount: verified.match.playerCount,
      totalDays: verified.match.totalDays,
      winningFaction: verified.match.winningFaction,
      myRoleId: verified.match.myRoleId,
      myRoleName: verified.match.myRoleName,
      myFaction: verified.match.myFaction,
      didWin: verified.match.didWin,
      reason: verified.match.reason,
    });

    if (result.conflict === 'seat_already_archived') {
      return res.status(409).json({
        error: 'This player result has already been archived by another account.',
      });
    }
    return res.status(result.archived ? 201 : 200).json({
      archived: result.archived,
      id: result.id,
    });
  } catch (err) {
    console.error('[Archive] Save failed:', err instanceof Error ? err.message : String(err));
    return res.status(500).json({ error: 'Unable to save match archive.' });
  }
});

app.delete('/api/archive/:id', rlArchive, async (req, res) => {
  const user = await requireSupabaseUser(req, res);
  if (!user) return;
  try {
    const result = await persistence.deleteArchivedMatch(user.id, req.params.id);
    if (result.deleted) {
      return res.status(200).json({ ok: true, deleted: true });
    }
    if (result.reason === 'forbidden') {
      return res.status(403).json({ error: 'You do not have permission to delete this archive.' });
    }
    return res.status(404).json({ error: 'Archived match not found.' });
  } catch (err) {
    console.error('[Archive] Delete failed:', err instanceof Error ? err.message : String(err));
    return res.status(500).json({ error: 'Unable to delete archived match.' });
  }
});

// --- Room & Game REST API Endpoints ---
app.post('/api/rooms/create', rlRoomCreate, (req, res) => {
  if (!isOriginAllowed(req)) {
    return res.status(403).json({ error: 'Cross-origin request rejected.' });
  }
  const parsed = createRoomSchema.safeParse(req.body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]?.message;
    const isModeError = parsed.error.issues.some((item) => item.path.includes('gameMode'));
    return res.status(400).json({
      error: isModeError
        ? 'Invalid game mode. Choose either 2d or 3d.'
        : issue && issue.includes('Minimum')
          ? issue
          : 'Please provide a valid display name, emblem, and player range (6–20).',
    });
  }
  const { room, host, sessionToken } = manager.createRoom({
    hostName: parsed.data.hostName,
    hostAvatar: parsed.data.hostAvatar,
    minPlayers: parsed.data.minPlayers,
    maxPlayers: parsed.data.maxPlayers,
    gameMode: parsed.data.gameMode,
    preset: parsed.data.preset as PresetKey | undefined,
  });
  setSessionCookies(req, res, sessionToken, room.code);
  return res.status(201).json({
    sessionToken,
    roomCode: room.code,
    state: manager.buildClientState(room, host, false),
  });
});

app.post('/api/rooms/join', rlRoomJoin, (req, res) => {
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

app.post('/api/rooms/display', rlRoomDisplay, (req, res) => {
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

app.post('/api/rooms/leave', rlRoomLeave, (req, res) => {
  if (!isCookieMutationOriginAllowed(req)) {
    return res.status(403).json({ error: 'Cross-origin request rejected.' });
  }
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
  if (
    !checkSessionRateLimit(
      res,
      rateLimits.gameMutation,
      `mut:${session.player?.id ?? getClientIp(req)}`,
      'Too many actions. Please wait a moment.'
    )
  ) {
    return;
  }
  const parsed = z.object({ ready: z.boolean() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid ready flag.' });
  const result = manager.setReady(session, parsed.data.ready);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.json({ state: manager.buildClientState(session.room, session.player, session.isDisplayMode) });
});

app.post('/api/rooms/settings', (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  if (
    !checkSessionRateLimit(
      res,
      rateLimits.gameMutation,
      `mut:${session.player?.id ?? getClientIp(req)}`,
      'Too many settings updates. Please wait a moment.'
    )
  ) {
    return;
  }
  const parsed = updateSettingsSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid room settings update.' });
  }
  const result = manager.updateSettings(session, parsed.data);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.json({ state: manager.buildClientState(session.room, session.player, session.isDisplayMode) });
});

app.post('/api/rooms/transfer-host', (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  if (
    !checkSessionRateLimit(
      res,
      rateLimits.gameMutation,
      `mut:${session.player?.id ?? getClientIp(req)}`,
      'Too many host requests. Please wait a moment.'
    )
  ) {
    return;
  }
  const parsed = z.object({ targetPlayerId: z.string().min(1).max(128) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid target player.' });
  const result = manager.transferHost(session, parsed.data.targetPlayerId);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.json({ state: manager.buildClientState(session.room, session.player, session.isDisplayMode) });
});

const botProfileSchema = z.enum(['random', 'defensive', 'aggressive']);
const botDifficultySchema = z.enum(['EASY', 'NORMAL', 'HARD']);
const botPersonalitySchema = z.enum([
  'QUIET',
  'TALKATIVE',
  'SUSPICIOUS',
  'DEFENSIVE',
  'ANALYTICAL',
  'MANIPULATIVE',
  'FRIENDLY',
  'UNPREDICTABLE',
]);
const botLanguageSchema = z.enum(['ENGLISH', 'FILIPINO']);

app.post('/api/rooms/bots/add', async (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  if (!session.player || session.isDisplayMode || session.player.isBot || !session.player.isHost) {
    return res.status(403).json({ error: 'Only the human room host can manage bot players.' });
  }
  if (
    !checkSessionRateLimit(
      res,
      rateLimits.gameMutation,
      `mut:${session.player.id}`,
      'Too many bot management requests. Please wait a moment.'
    )
  ) {
    return;
  }
  const parsed = z
    .object({
      profile: botProfileSchema.optional(),
      difficulty: botDifficultySchema.optional(),
      personality: botPersonalitySchema.optional(),
      count: z.number().int().min(1).max(20).optional(),
    })
    .safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: 'Invalid bot request.' });
  const result = await manager.addBots(session, parsed.data);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.status(201).json({
    addedBotIds: result.addedBotIds,
    state: manager.buildClientState(session.room, session.player, session.isDisplayMode),
  });
});

app.post('/api/rooms/bots/fill', async (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  if (!session.player || session.isDisplayMode || session.player.isBot || !session.player.isHost) {
    return res.status(403).json({ error: 'Only the human room host can manage bot players.' });
  }
  if (
    !checkSessionRateLimit(
      res,
      rateLimits.gameMutation,
      `mut:${session.player.id}`,
      'Too many bot management requests. Please wait a moment.'
    )
  ) {
    return;
  }
  const parsed = z
    .object({
      profile: botProfileSchema.optional(),
      difficulty: botDifficultySchema.optional(),
      personality: botPersonalitySchema.optional(),
    })
    .safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: 'Invalid bot configuration.' });
  const result = await manager.fillBotsToMin(session, parsed.data);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.status(200).json({
    addedBotIds: result.addedBotIds,
    state: manager.buildClientState(session.room, session.player, session.isDisplayMode),
  });
});

app.post('/api/rooms/bots/update', async (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  if (!session.player || session.isDisplayMode || session.player.isBot || !session.player.isHost) {
    return res.status(403).json({ error: 'Only the human room host can manage bot players.' });
  }
  if (
    !checkSessionRateLimit(
      res,
      rateLimits.gameMutation,
      `mut:${session.player.id}`,
      'Too many bot management requests. Please wait a moment.'
    )
  ) {
    return;
  }
  const parsed = z
    .object({
      playerId: z.string().min(1).max(128),
      profile: botProfileSchema.optional(),
      difficulty: botDifficultySchema.optional(),
      personality: botPersonalitySchema.optional(),
    })
    .refine(
      (data) =>
        data.profile !== undefined ||
        data.difficulty !== undefined ||
        data.personality !== undefined,
      { message: 'At least one bot setting is required.' }
    )
    .safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: 'Invalid bot update request.' });
  const result = await manager.updateBotConfig(session, parsed.data.playerId, {
    profile: parsed.data.profile,
    difficulty: parsed.data.difficulty,
    personality: parsed.data.personality,
  });
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.json({ state: manager.buildClientState(session.room, session.player, session.isDisplayMode) });
});

app.post('/api/rooms/bots/language', async (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  if (!session.player || session.isDisplayMode || session.player.isBot || !session.player.isHost) {
    return res.status(403).json({ error: 'Only the human room host can manage bot players.' });
  }
  if (
    !checkSessionRateLimit(
      res,
      rateLimits.gameMutation,
      `mut:${session.player.id}`,
      'Too many bot management requests. Please wait a moment.'
    )
  ) {
    return;
  }
  const parsed = z.object({ language: botLanguageSchema }).safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: 'Invalid bot language preference.' });
  const result = await manager.updateBotLanguage(session, parsed.data.language);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.json({ state: manager.buildClientState(session.room, session.player, session.isDisplayMode) });
});

app.post('/api/rooms/bots/remove', async (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  if (!session.player || session.isDisplayMode || session.player.isBot || !session.player.isHost) {
    return res.status(403).json({ error: 'Only the human room host can manage bot players.' });
  }
  if (
    !checkSessionRateLimit(
      res,
      rateLimits.gameMutation,
      `mut:${session.player.id}`,
      'Too many bot management requests. Please wait a moment.'
    )
  ) {
    return;
  }
  const parsed = z.object({ playerId: z.string().min(1).max(128) }).safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: 'Invalid bot removal request.' });
  const result = await manager.removeBot(session, parsed.data.playerId);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.json({ state: manager.buildClientState(session.room, session.player, session.isDisplayMode) });
});

app.post('/api/game/start', (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  if (
    !checkSessionRateLimit(
      res,
      rateLimits.gameMutation,
      `mut:${session.player?.id ?? getClientIp(req)}`,
      'Too many game commands. Please wait a moment.'
    )
  ) {
    return;
  }
  const result = manager.startMatch(session);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.json({ state: manager.buildClientState(session.room, session.player, session.isDisplayMode) });
});

app.post('/api/game/restart', (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  if (
    !checkSessionRateLimit(
      res,
      rateLimits.gameMutation,
      `mut:${session.player?.id ?? getClientIp(req)}`,
      'Too many game commands. Please wait a moment.'
    )
  ) {
    return;
  }
  const result = manager.restartToLobby(session);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.json({ state: manager.buildClientState(session.room, session.player, session.isDisplayMode) });
});

app.post('/api/game/end', (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  if (
    !checkSessionRateLimit(
      res,
      rateLimits.gameMutation,
      `mut:${session.player?.id ?? getClientIp(req)}`,
      'Too many game commands. Please wait a moment.'
    )
  ) {
    return;
  }
  const result = manager.endMatchByHost(session);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.json({ state: manager.buildClientState(session.room, session.player, session.isDisplayMode) });
});

app.get('/api/game/state', rlGameState, (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  return res.json({
    state: manager.buildClientState(session.room, session.player, session.isDisplayMode),
  });
});

app.post('/api/game/action', (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  if (
    !checkSessionRateLimit(
      res,
      rateLimits.gameAction,
      `action:${session.player?.id ?? getClientIp(req)}`,
      'Too many night action submissions. Please wait a moment.'
    )
  ) {
    return;
  }
  const schema = z.object({
    promptId: z.string().min(1).max(128),
    targetId: z.string().min(1).max(128).nullable(),
    message: z.string().max(180).optional(),
    skip: z.boolean().optional(),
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
  if (
    !checkSessionRateLimit(
      res,
      rateLimits.gameVote,
      `vote:${session.player?.id ?? getClientIp(req)}`,
      'Too many vote submissions. Please wait a moment.'
    )
  ) {
    return;
  }
  const parsed = z.object({ targetId: z.string().min(1).max(128).nullable() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid vote payload.' });

  const result = manager.submitVote(session, parsed.data.targetId);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.json({ state: manager.buildClientState(session.room, session.player, session.isDisplayMode) });
});

app.post('/api/game/ghost-task', (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  if (
    !checkSessionRateLimit(
      res,
      rateLimits.gameAction,
      `ghost:${session.player?.id ?? getClientIp(req)}`,
      'Too many ghost task submissions. Please wait a moment.'
    )
  ) {
    return;
  }
  const parsed = ghostTaskPayloadSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid ghost task payload.' });

  const result = manager.submitGhostTask(session, parsed.data);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.json({
    ok: true,
    alreadyProcessed: result.alreadyProcessed,
    clueUnlocked: result.clueUnlocked,
    state: manager.buildClientState(session.room, session.player, session.isDisplayMode),
  });
});

app.post('/api/game/pause', (req, res) => {
  const session = requireAuth(req, res);
  if (!session) return;
  if (
    !checkSessionRateLimit(
      res,
      rateLimits.gameMutation,
      `mut:${session.player?.id ?? getClientIp(req)}`,
      'Too many pause requests. Please wait a moment.'
    )
  ) {
    return;
  }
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
  if (
    !checkSessionRateLimit(
      res,
      rateLimits.gameMutation,
      `mut:${session.player?.id ?? getClientIp(req)}`,
      'Too many resume requests. Please wait a moment.'
    )
  ) {
    return;
  }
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
  if (
    !checkSessionRateLimit(
      res,
      rateLimits.gameMutation,
      `mut:${session.player?.id ?? getClientIp(req)}`,
      'Too many advance requests. Please wait a moment.'
    )
  ) {
    return;
  }
  const result = manager.requestAdvance(session);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  return res.json({ state: manager.buildClientState(session.room, session.player, session.isDisplayMode) });
});

app.post('/api/game/reconnect', rlReconnect, (req, res) => {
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
  const playerKey = `chat:p:${session.player?.id ?? getClientIp(req)}`;
  if (
    !checkSessionRateLimit(
      res,
      rateLimits.chatPerPlayer,
      playerKey,
      'You are sending messages too quickly. Please wait a moment.'
    )
  ) {
    return;
  }
  if (
    !checkSessionRateLimit(
      res,
      rateLimits.chatPerRoom,
      `chat:r:${session.room.id}`,
      'Room chat is busy right now. Please try again in a few seconds.'
    )
  ) {
    return;
  }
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
  unsubscribeMovementUpdates();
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
      activeClient.lastMovementZoneKey = computeViewerMovementZoneKey(
        session.room,
        nextPlayerId,
        session.isDisplayMode
      );
      pushStateToSocket(activeClient);
      if (session.room.settings.gameMode === '3d') {
        const snapshot = manager.getMovementSnapshot(session.room, Date.now(), {
          playerId: nextPlayerId,
          isDisplayMode: session.isDisplayMode,
        });
        if (snapshot && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify(snapshot));
        }
      }
      return;
    }

    if (activeClient) clients.delete(activeClient);

    activeClient = {
      ws,
      roomId: session.room.id,
      playerId: nextPlayerId,
      isDisplayMode: session.isDisplayMode,
      lastPongAt: Date.now(),
      lastMovementInputAt: 0,
      lastMovementZoneKey: computeViewerMovementZoneKey(
        session.room,
        nextPlayerId,
        session.isDisplayMode
      ),
    };
    clients.add(activeClient);
    manager.markConnection(session, true);
    pushStateToSocket(activeClient);
    if (session.room.settings.gameMode === '3d') {
      const snapshot = manager.getMovementSnapshot(session.room, Date.now(), {
        playerId: nextPlayerId,
        isDisplayMode: session.isDisplayMode,
      });
      if (snapshot && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(snapshot));
      }
    }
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
        if (activeClient) {
          activeClient.lastPongAt = Date.now();
          const room = manager.getRoomById(activeClient.roomId);
          ws.send(
            JSON.stringify({
              type: 'pong',
              serverTime: Date.now(),
              revision: room?.revision,
              phase: room?.phase,
            })
          );
        } else {
          ws.send(JSON.stringify({ type: 'pong', serverTime: Date.now() }));
        }
      } else if (msg.type === 'movement:input') {
        if (!activeClient || activeClient.isDisplayMode || !activeClient.playerId) return;
        const parsed = movementInputSchema.safeParse(msg);
        if (!parsed.success) return;
        const now = Date.now();
        // Always let zero-stop packets through immediately so key/touch release feels instant
        const isStopPacket = parsed.data.dx === 0 && parsed.data.dz === 0;
        if (!isStopPacket && now - activeClient.lastMovementInputAt < MOVEMENT_INPUT_MIN_INTERVAL_MS) {
          return;
        }
        activeClient.lastMovementInputAt = now;
        const room = manager.getRoomById(activeClient.roomId);
        const player = room?.players.get(activeClient.playerId);
        if (!room || !player || room.settings.gameMode !== '3d') return;
        manager.submitMovementInput(
          { room, player, isDisplayMode: false },
          parsed.data,
          now
        );
      } else if (msg.type === 'bedroom:request' || msg.type === 'bedroom:enter') {
        const rawBedroomId =
          typeof (msg as Record<string, unknown>).bedroomId === 'string'
            ? String((msg as Record<string, unknown>).bedroomId)
            : '';
        if (!activeClient || activeClient.isDisplayMode || !activeClient.playerId) {
          ws.send(JSON.stringify({ type: 'bedroom:denied', error: 'Unauthorized bedroom access.' }));
          return;
        }
        const room = manager.getRoomById(activeClient.roomId);
        if (!room || room.settings.gameMode !== '3d') {
          ws.send(JSON.stringify({ type: 'bedroom:denied', error: 'Bedrooms unavailable.' }));
          return;
        }
        const check = manager.getMovementManager().requestBedroomAccess(
          room,
          activeClient.playerId,
          rawBedroomId,
          false
        );
        if (!check.ok) {
          ws.send(JSON.stringify({ type: 'bedroom:denied', error: check.reason }));
          return;
        }
        const snap = manager.getMovementSnapshot(room, Date.now(), {
          playerId: activeClient.playerId,
          isDisplayMode: false,
        });
        if (snap && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify(snap));
        }
      } else if (msg.type === 'ghost:task_submit') {
        if (!activeClient || activeClient.isDisplayMode || !activeClient.playerId) {
          ws.send(JSON.stringify({ type: 'ghost:task_result', ok: false, error: 'Unauthorized ghost task submission.' }));
          return;
        }
        const parsed = ghostTaskPayloadSchema.safeParse(msg);
        if (!parsed.success) {
          ws.send(JSON.stringify({ type: 'ghost:task_result', ok: false, error: 'Invalid ghost task payload.' }));
          return;
        }
        const room = manager.getRoomById(activeClient.roomId);
        const player = room?.players.get(activeClient.playerId);
        if (!room || !player || room.settings.gameMode !== '3d') {
          ws.send(JSON.stringify({ type: 'ghost:task_result', ok: false, error: 'Ghost tasks unavailable.' }));
          return;
        }
        const result = manager.submitGhostTask({ room, player, isDisplayMode: false }, parsed.data);
        if (!result.ok) {
          ws.send(JSON.stringify({ type: 'ghost:task_result', ok: false, status: result.status, error: result.error }));
          return;
        }
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({
            type: 'ghost:task_result',
            ok: true,
            alreadyProcessed: result.alreadyProcessed,
            clueUnlocked: result.clueUnlocked,
          }));
        }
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
  unsubscribeMovementUpdates();
  rateLimits.disposeAll();
  manager.stopScheduler();
  manager.getMovementManager().dispose();
  await manager.flushPendingWrites();
  wss.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
}

process.on('SIGTERM', () => { void shutdown('SIGTERM'); });
process.on('SIGINT', () => { void shutdown('SIGINT'); });

boot().catch((err) => {
  console.error('Failed to boot AFTER HOURS server:', err);
  process.exit(1);
});
