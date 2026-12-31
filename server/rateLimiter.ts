import type { Request, Response, NextFunction } from 'express';

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
  resetAt: number;
}

export interface RateLimiterOptions {
  windowMs: number;
  max: number;
  maxEntries?: number;
  nowFn?: () => number;
  cleanupIntervalMs?: number;
}

interface BucketEntry {
  count: number;
  resetAt: number;
}

/**
 * Bounded-memory fixed-window rate limiter with automatic expiration cleanup.
 * Zero external dependencies and deterministic clock injection for unit tests.
 */
export class FixedWindowRateLimiter {
  private readonly windowMs: number;
  private readonly max: number;
  private readonly maxEntries: number;
  private readonly nowFn: () => number;
  private readonly buckets = new Map<string, BucketEntry>();
  private cleanupTimer: ReturnType<typeof setInterval> | null = null;

  constructor(options: RateLimiterOptions) {
    this.windowMs = Math.max(100, options.windowMs);
    this.max = Math.max(1, options.max);
    this.maxEntries = Math.max(100, options.maxEntries ?? 10_000);
    this.nowFn = options.nowFn ?? (() => Date.now());

    const cleanupIntervalMs = options.cleanupIntervalMs ?? 60_000;
    if (cleanupIntervalMs > 0) {
      this.cleanupTimer = setInterval(() => this.pruneExpired(), cleanupIntervalMs);
      this.cleanupTimer.unref?.();
    }
  }

  public check(key: string): RateLimitResult {
    const now = this.nowFn();
    const safeKey = key || 'unknown';
    const existing = this.buckets.get(safeKey);

    if (!existing || now >= existing.resetAt) {
      if (!existing && this.buckets.size >= this.maxEntries) {
        this.pruneExpired(now);
        if (this.buckets.size >= this.maxEntries) {
          const oldestKey = this.buckets.keys().next().value;
          if (oldestKey !== undefined) {
            this.buckets.delete(oldestKey);
          }
        }
      }
      const resetAt = now + this.windowMs;
      this.buckets.set(safeKey, { count: 1, resetAt });
      return {
        allowed: true,
        remaining: Math.max(0, this.max - 1),
        retryAfterSec: 0,
        resetAt,
      };
    }

    if (existing.count >= this.max) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      return {
        allowed: false,
        remaining: 0,
        retryAfterSec,
        resetAt: existing.resetAt,
      };
    }

    existing.count += 1;
    // Refresh insertion order so active keys aren't evicted before stale ones
    this.buckets.delete(safeKey);
    this.buckets.set(safeKey, existing);

    return {
      allowed: true,
      remaining: Math.max(0, this.max - existing.count),
      retryAfterSec: 0,
      resetAt: existing.resetAt,
    };
  }

  public pruneExpired(now = this.nowFn()): void {
    for (const [k, entry] of this.buckets.entries()) {
      if (now >= entry.resetAt) {
        this.buckets.delete(k);
      }
    }
  }

  public deleteByPrefix(prefix: string): number {
    if (!prefix) return 0;
    let deleted = 0;
    for (const k of this.buckets.keys()) {
      if (k.startsWith(prefix)) {
        this.buckets.delete(k);
        deleted += 1;
      }
    }
    return deleted;
  }

  public size(): number {
    return this.buckets.size;
  }

  public dispose(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
    this.buckets.clear();
  }
}

/**
 * Safe client IP extraction relying on Express's configured `trust proxy` depth
 * (e.g., `app.set('trust proxy', 1)` on Render) rather than blindly parsing
 * caller-spoofable X-Forwarded-For chains.
 */
export function getClientIp(req: Request): string {
  const ip = typeof req.ip === 'string' && req.ip.trim() ? req.ip.trim() : '';
  if (ip) return ip;
  const remote = req.socket?.remoteAddress;
  return typeof remote === 'string' && remote.trim() ? remote.trim() : 'unknown';
}

export function createRateLimitMiddleware(params: {
  limiter: FixedWindowRateLimiter;
  keyFn: (req: Request) => string;
  message?: string;
}) {
  const message = params.message ?? 'Too many requests. Please slow down and try again.';
  return (req: Request, res: Response, next: NextFunction): void => {
    const result = params.limiter.check(params.keyFn(req));
    res.setHeader('X-RateLimit-Remaining', String(result.remaining));
    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSec));
      res.status(429).json({
        error: message,
        retryAfterSec: result.retryAfterSec,
      });
      return;
    }
    next();
  };
}

export const GHOST_TASK_RATE_LIMIT_MESSAGE =
  'Too many ghost task submissions. Please wait a moment.';

export function buildGhostTaskRateLimitKey(roomId: string, playerId: string): string {
  return `ghost:${roomId}:${playerId}`;
}

export interface RateLimitSuite {
  roomCreate: FixedWindowRateLimiter;
  roomJoin: FixedWindowRateLimiter;
  roomDisplay: FixedWindowRateLimiter;
  roomLeave: FixedWindowRateLimiter;
  reconnect: FixedWindowRateLimiter;
  chatPerPlayer: FixedWindowRateLimiter;
  chatPerRoom: FixedWindowRateLimiter;
  gameAction: FixedWindowRateLimiter;
  gameVote: FixedWindowRateLimiter;
  gameMutation: FixedWindowRateLimiter;
  gameState: FixedWindowRateLimiter;
  ghostTask: FixedWindowRateLimiter;
  archive: FixedWindowRateLimiter;
  disposeAll: () => void;
}

/**
 * Route-level limits tuned for real-world 20-player party rooms sharing one Wi-Fi IP
 * and simultaneous Render cold-start wake retries, while blocking spam & brute force.
 */
export function createDefaultRateLimitSuite(): RateLimitSuite {
  const roomCreate = new FixedWindowRateLimiter({ windowMs: 15 * 60_000, max: 20 });
  const roomJoin = new FixedWindowRateLimiter({ windowMs: 5 * 60_000, max: 60 });
  const roomDisplay = new FixedWindowRateLimiter({ windowMs: 5 * 60_000, max: 30 });
  const roomLeave = new FixedWindowRateLimiter({ windowMs: 60_000, max: 30 });
  const reconnect = new FixedWindowRateLimiter({ windowMs: 5 * 60_000, max: 120 });
  const chatPerPlayer = new FixedWindowRateLimiter({ windowMs: 10_000, max: 10 });
  const chatPerRoom = new FixedWindowRateLimiter({ windowMs: 10_000, max: 80 });
  const gameAction = new FixedWindowRateLimiter({ windowMs: 10_000, max: 20 });
  const gameVote = new FixedWindowRateLimiter({ windowMs: 10_000, max: 20 });
  const gameMutation = new FixedWindowRateLimiter({ windowMs: 30_000, max: 30 });
  const gameState = new FixedWindowRateLimiter({ windowMs: 60_000, max: 120 });
  // Shared HTTP + WebSocket per-(roomId, playerId) throttle for Ghost Realm task submissions
  const ghostTask = new FixedWindowRateLimiter({ windowMs: 10_000, max: 8 });
  const archive = new FixedWindowRateLimiter({ windowMs: 5 * 60_000, max: 30 });

  return {
    roomCreate,
    roomJoin,
    roomDisplay,
    roomLeave,
    reconnect,
    chatPerPlayer,
    chatPerRoom,
    gameAction,
    gameVote,
    gameMutation,
    gameState,
    ghostTask,
    archive,
    disposeAll: () => {
      roomCreate.dispose();
      roomJoin.dispose();
      roomDisplay.dispose();
      roomLeave.dispose();
      reconnect.dispose();
      chatPerPlayer.dispose();
      chatPerRoom.dispose();
      gameAction.dispose();
      gameVote.dispose();
      gameMutation.dispose();
      gameState.dispose();
      ghostTask.dispose();
      archive.dispose();
    },
  };
}
