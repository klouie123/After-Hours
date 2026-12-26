import type { ClientGameState, GamePhase } from '../../shared/types.ts';

export interface DeadlineTarget {
  roomCode: string;
  phase: GamePhase;
  deadlineAt: number;
}

export interface RefreshStateResult {
  ok: boolean;
  state: ClientGameState | null;
  rejected?: boolean;
  error?: unknown;
}

export interface PhaseDeadlineReconcilerOptions {
  /** Returns the latest locally applied authoritative game state (or null if none). */
  getCurrentState: () => ClientGameState | null;
  /** Performs a coalesced, room-scoped GET /api/game/state refresh against the server. */
  refreshState: () => Promise<RefreshStateResult>;
  /** Backoff retry delays (ms) after the initial immediate refresh attempt. */
  retryDelaysMs?: number[];
  /** Delay (ms) used once retryDelaysMs is exhausted until maxWindowMs is reached. */
  maxDelayMs?: number;
  /** Maximum total wall-clock window (ms) to keep polling for a single expired deadline. */
  maxWindowMs?: number;
  /** Safety cap on total refresh attempts per expired deadline. */
  maxAttempts?: number;
  /** Injectable clock and timers for deterministic unit testing. */
  nowFn?: () => number;
  setTimerFn?: (fn: () => void, ms: number) => ReturnType<typeof globalThis.setTimeout>;
  clearTimerFn?: (id: ReturnType<typeof globalThis.setTimeout>) => void;
}

export const DEFAULT_DEADLINE_RETRY_DELAYS_MS = [600, 1200, 2000, 3500, 5000, 8000];
export const DEFAULT_DEADLINE_MAX_DELAY_MS = 8000;
export const DEFAULT_DEADLINE_MAX_WINDOW_MS = 90_000;
export const DEFAULT_DEADLINE_MAX_ATTEMPTS = 18;

export function isSameDeadlineTarget(a: DeadlineTarget | null, b: DeadlineTarget | null): boolean {
  if (!a || !b) return false;
  return a.roomCode === b.roomCode && a.phase === b.phase && a.deadlineAt === b.deadlineAt;
}

/**
 * Pure server-authoritative phase-deadline reconciliation controller.
 *
 * Reaching 00:00 locally NEVER advances the game phase. When a deadline expires,
 * this controller polls the server with bounded exponential backoff and strict
 * single-flight deduplication until one of the following occurs:
 * - The server returns a newer phase or a different phaseDeadlineAt.
 * - The match is paused, ends (GAME_OVER), or returns to LOBBY.
 * - The player leaves or switches rooms, or the session is rejected (401/403/404).
 * - The controller is disposed on unmount.
 * - The bounded retry window or max attempt ceiling is reached.
 */
export class PhaseDeadlineReconciler {
  private readonly getCurrentState: () => ClientGameState | null;
  private readonly refreshState: () => Promise<RefreshStateResult>;
  private readonly retryDelaysMs: number[];
  private readonly maxDelayMs: number;
  private readonly maxWindowMs: number;
  private readonly maxAttempts: number;
  private readonly nowFn: () => number;
  private readonly setTimerFn: (fn: () => void, ms: number) => ReturnType<typeof globalThis.setTimeout>;
  private readonly clearTimerFn: (id: ReturnType<typeof globalThis.setTimeout>) => void;

  private activeTarget: DeadlineTarget | null = null;
  private generation = 0;
  private startedAt = 0;
  private attempts = 0;
  private inFlight = false;
  private disposed = false;
  private timerId: ReturnType<typeof globalThis.setTimeout> | null = null;

  constructor(options: PhaseDeadlineReconcilerOptions) {
    this.getCurrentState = options.getCurrentState;
    this.refreshState = options.refreshState;
    this.retryDelaysMs = options.retryDelaysMs ?? DEFAULT_DEADLINE_RETRY_DELAYS_MS;
    this.maxDelayMs = options.maxDelayMs ?? DEFAULT_DEADLINE_MAX_DELAY_MS;
    this.maxWindowMs = options.maxWindowMs ?? DEFAULT_DEADLINE_MAX_WINDOW_MS;
    this.maxAttempts = options.maxAttempts ?? DEFAULT_DEADLINE_MAX_ATTEMPTS;
    this.nowFn = options.nowFn ?? (() => Date.now());
    this.setTimerFn =
      options.setTimerFn ?? ((fn, ms) => globalThis.setTimeout(fn, ms));
    this.clearTimerFn =
      options.clearTimerFn ?? ((id) => globalThis.clearTimeout(id));
  }

  public isActive(): boolean {
    return this.activeTarget !== null;
  }

  public getActiveTarget(): DeadlineTarget | null {
    return this.activeTarget ? { ...this.activeTarget } : null;
  }

  public getAttemptCount(): number {
    return this.attempts;
  }

  public isInFlight(): boolean {
    return this.inFlight;
  }

  private clearTimer(): void {
    if (this.timerId !== null) {
      this.clearTimerFn(this.timerId);
      this.timerId = null;
    }
  }

  private shouldStopForState(state: ClientGameState | null, target: DeadlineTarget): boolean {
    if (!state) return true;
    if (state.roomCode !== target.roomCode) return true;
    if (state.pause.isPaused) return true;
    if (state.phase === 'GAME_OVER' || state.phase === 'LOBBY') return true;
    if (state.phase !== target.phase) return true;
    if (state.phaseDeadlineAt !== target.deadlineAt) return true;
    return false;
  }

  private computeNextDelayMs(failedAttemptNumber: number): number | null {
    if (failedAttemptNumber >= this.maxAttempts) return null;
    const elapsedMs = Math.max(0, this.nowFn() - this.startedAt);
    const remainingMs = this.maxWindowMs - elapsedMs;
    if (remainingMs <= 0) return null;

    const index = Math.max(0, failedAttemptNumber - 1);
    const rawDelay =
      index < this.retryDelaysMs.length
        ? this.retryDelaysMs[index]
        : this.maxDelayMs;
    return Math.min(remainingMs, Math.max(0, rawDelay));
  }

  private scheduleNext(expectedGeneration: number): void {
    if (this.disposed || expectedGeneration !== this.generation || !this.activeTarget) {
      return;
    }
    const delayMs = this.computeNextDelayMs(this.attempts);
    if (delayMs === null) {
      this.stop();
      return;
    }
    this.clearTimer();
    this.timerId = this.setTimerFn(() => {
      this.timerId = null;
      if (this.disposed || expectedGeneration !== this.generation || !this.activeTarget) {
        return;
      }
      if (this.shouldStopForState(this.getCurrentState(), this.activeTarget)) {
        this.stop();
        return;
      }
      void this.runAttempt(expectedGeneration);
    }, delayMs);
  }

  private async runAttempt(expectedGeneration: number): Promise<void> {
    if (this.disposed || expectedGeneration !== this.generation || !this.activeTarget) {
      return;
    }
    if (this.inFlight) {
      return;
    }
    const target = this.activeTarget;
    if (this.shouldStopForState(this.getCurrentState(), target)) {
      this.stop();
      return;
    }

    this.inFlight = true;
    this.attempts += 1;

    let result: RefreshStateResult;
    try {
      result = await this.refreshState();
    } catch (error) {
      result = { ok: false, state: null, error };
    } finally {
      this.inFlight = false;
    }

    // Ignore late responses if stopped, unmounted, or superseded by a newer target/phase
    if (this.disposed || expectedGeneration !== this.generation || !this.activeTarget) {
      return;
    }
    if (result.rejected) {
      this.stop();
      return;
    }
    if (this.shouldStopForState(this.getCurrentState(), this.activeTarget)) {
      this.stop();
      return;
    }
    if (result.state && this.shouldStopForState(result.state, this.activeTarget)) {
      this.stop();
      return;
    }

    this.scheduleNext(expectedGeneration);
  }

  public start(target: DeadlineTarget): boolean {
    if (this.disposed) return false;
    if (target.phase === 'GAME_OVER' || target.phase === 'LOBBY') {
      return false;
    }
    if (!Number.isFinite(target.deadlineAt)) {
      return false;
    }

    const current = this.getCurrentState();
    if (this.shouldStopForState(current, target)) {
      return false;
    }

    // Deduplicate repeated expiry notifications for the exact same phase deadline.
    if (isSameDeadlineTarget(this.activeTarget, target)) {
      return false;
    }

    this.clearTimer();
    this.generation += 1;
    const expectedGeneration = this.generation;
    this.activeTarget = { ...target };
    this.startedAt = this.nowFn();
    this.attempts = 0;

    if (this.inFlight) {
      // A refresh is already running; schedule backoff check instead of overlapping requests.
      this.scheduleNext(expectedGeneration);
    } else {
      void this.runAttempt(expectedGeneration);
    }
    return true;
  }

  /**
   * Called whenever an authoritative state snapshot is evaluated or applied.
   * Stops reconciliation only if the room/phase/deadline changed, paused, or ended.
   * Keeps reconciliation alive across unrelated same-phase broadcasts (e.g., chat messages).
   */
  public onAuthoritativeState(state: ClientGameState | null): void {
    if (!this.activeTarget) return;
    if (this.shouldStopForState(state, this.activeTarget)) {
      this.stop();
    }
  }

  /** Immediately cancels any pending retry timer and invalidates in-flight responses. */
  public stop(): void {
    this.clearTimer();
    this.generation += 1;
    this.activeTarget = null;
  }

  /** Permanent cleanup on component unmount. */
  public dispose(): void {
    this.disposed = true;
    this.stop();
  }
}
