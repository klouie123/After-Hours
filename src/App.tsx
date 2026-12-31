import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, Home } from 'lucide-react';
import type { User } from '@supabase/supabase-js';
import {
  normalizeGameMode,
  type ArchiveMatchSummary,
  type AvatarId,
  type ChatChannel,
  type ClientGameState,
  type GameMode,
  type PlayerStatsDTO,
  type RoomSettings,
} from '../shared/types.ts';
import type {
  MovementInputMessage,
  MovementServerMessage,
  MovementSnapshotMessage,
} from '../shared/manorMovement.ts';
import { mergeMovementMessageIntoSnapshot } from './services/movementCache.ts';
import { ErrorBoundary } from './components/shared/ErrorBoundary.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { CreateRoomPage } from './pages/CreateRoomPage.tsx';
import { JoinRoomPage } from './pages/JoinRoomPage.tsx';
import { LobbyPage } from './pages/LobbyPage.tsx';
import { GamePage } from './pages/GamePage.tsx';

const LazyLobby3DPage = lazy(() => import('./pages/Lobby3DPage.tsx'));
const LazyGame3DPage = lazy(() => import('./pages/Game3DPage.tsx'));
import {
  gameApi,
  getLastRoomHint,
  isSessionRejectedError,
  isStaleNightActionError,
  isTransientNetworkError,
  isVotingClosedError,
  NightActionDraftKeyTracker,
  reconnectWithWakeRetry,
  setLastRoomHint,
} from './services/gameApi.ts';
import {
  subscribeToRoom,
  type ConnectionStatus,
  type RealtimeSubscription,
} from './services/realtime.ts';
import {
  PhaseDeadlineReconciler,
  type RefreshStateResult,
} from './services/phaseDeadlineReconciler.ts';
import { seedNarratorHistorySafely } from './services/audio.ts';
import {
  isSupabaseAuthConfigured,
  signInWithSupabaseEmail,
  signInWithSupabaseGoogle,
  signOutSupabase,
  signUpWithSupabaseEmail,
  supabase,
} from './services/supabaseAuth.ts';
import {
  deleteArchivedMatch,
  loadMyArchivedMatches,
  saveCompletedMatchToArchive,
} from './services/matchArchive.ts';

type Screen = 'home' | 'create' | 'join' | 'display_join';

interface RecoveryNotice {
  roomCode?: string;
  message: string;
  expired: boolean;
  retrying: boolean;
  attempt?: number;
  elapsedSec?: number;
}

function Mode3DLoadingShell({
  roomCode,
  onLeave,
}: {
  roomCode: string;
  onLeave: () => Promise<void>;
}) {
  return (
    <div className="min-h-[100dvh] bg-[#17191F] text-[#E8D9B7] flex flex-col items-center justify-center gap-4 px-6 pt-safe pb-safe text-center">
      <p className="font-pixel text-xl sm:text-2xl tracking-wider text-[#F4ECDA]">AFTER HOURS</p>
      <p className="font-mono text-xs text-[#D7B273]">Loading 3D room {roomCode}...</p>
      <button
        type="button"
        onClick={() => void onLeave()}
        className="min-h-[40px] px-4 py-2 rounded-[2px] border-2 border-[#555666] bg-[#34343D] text-xs text-[#E8D9B7] hover:border-[#B58A4A]"
      >
        Leave Room
      </button>
    </div>
  );
}

function AfterHoursApp() {
  const [screen, setScreen] = useState<Screen>('home');
  const [createMode, setCreateMode] = useState<GameMode>('2d');
  const [initialRoomCode, setInitialRoomCode] = useState('');
  const [gameState, setGameState] = useState<ClientGameState | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('connecting');
  const [bootChecked, setBootChecked] = useState(false);
  const [recoveryNotice, setRecoveryNotice] = useState<RecoveryNotice | null>(null);

  const [authUser, setAuthUser] = useState<User | null>(null);
  const [archive, setArchive] = useState<ArchiveMatchSummary[]>([]);
  const [stats, setStats] = useState<PlayerStatsDTO | null>(null);
  const [archiveLoading, setArchiveLoading] = useState(false);

  const subRef = useRef<RealtimeSubscription | null>(null);
  const gameStateRef = useRef<ClientGameState | null>(null);
  gameStateRef.current = gameState;
  const activeRoomCodeRef = useRef<string | null>(gameState?.roomCode ?? null);
  activeRoomCodeRef.current = gameState?.roomCode ?? null;
  const refreshInFlightRef = useRef<{
    roomCode: string;
    promise: Promise<RefreshStateResult>;
  } | null>(null);
  const deadlineReconcilerRef = useRef<PhaseDeadlineReconciler | null>(null);
  const wakeRetryAbortRef = useRef<AbortController | null>(null);
  const nightActionKeyTrackerRef = useRef<NightActionDraftKeyTracker>(new NightActionDraftKeyTracker());
  const movementHandlerRef = useRef<((message: MovementServerMessage) => void) | null>(null);
  const latestMovementSnapshotRef = useRef<{
    roomCode: string;
    snapshot: MovementSnapshotMessage;
  } | null>(null);
  const activePromptId = gameState?.activePrompt?.promptId ?? null;

  const registerMovementHandler = useCallback(
    (handler: ((message: MovementServerMessage) => void) | null) => {
      movementHandlerRef.current = handler;
      if (
        handler &&
        latestMovementSnapshotRef.current &&
        latestMovementSnapshotRef.current.roomCode === activeRoomCodeRef.current
      ) {
        handler(latestMovementSnapshotRef.current.snapshot);
      }
    },
    []
  );

  const sendMovementInput = useCallback((input: MovementInputMessage) => {
    subRef.current?.sendMovementInput(input);
  }, []);

  useEffect(() => {
    nightActionKeyTrackerRef.current.reset();
  }, [activePromptId]);

  const cancelWakeRetry = useCallback(() => {
    if (wakeRetryAbortRef.current) {
      wakeRetryAbortRef.current.abort();
      wakeRetryAbortRef.current = null;
    }
  }, []);

  useEffect(() => () => cancelWakeRetry(), [cancelWakeRetry]);

  const applyAuthoritativeState = useCallback(
    (next: ClientGameState, opts?: { expectedRoomCode?: string | null }): boolean => {
      if (opts && opts.expectedRoomCode !== undefined) {
        if (!opts.expectedRoomCode || activeRoomCodeRef.current !== opts.expectedRoomCode) {
          return false;
        }
        if (next.roomCode !== opts.expectedRoomCode) {
          return false;
        }
      }
      const current = gameStateRef.current;
      if (current && current.roomCode === next.roomCode && next.revision < current.revision) {
        deadlineReconcilerRef.current?.onAuthoritativeState(current);
        return false;
      }
      cancelWakeRetry();
      activeRoomCodeRef.current = next.roomCode;
      gameStateRef.current = next;
      const inGhostRealm = Boolean(
        !next.isDisplayMode &&
          next.self &&
          !next.self.isAlive &&
          next.phase !== 'LOBBY' &&
          next.phase !== 'GAME_OVER' &&
          !(next.phase === 'EXECUTION' && next.judgment?.exilePlayerId === next.self.id)
      );
      if (
        latestMovementSnapshotRef.current &&
        latestMovementSnapshotRef.current.roomCode === next.roomCode
      ) {
        const cachedZone = latestMovementSnapshotRef.current.snapshot.zone;
        if (
          (inGhostRealm && cachedZone !== 'ghost_realm') ||
          (!inGhostRealm && cachedZone === 'ghost_realm')
        ) {
          latestMovementSnapshotRef.current = null;
        }
      }
      setLastRoomHint(next.roomCode);
      setRecoveryNotice(null);
      setGameState((prev) => {
        if (!prev || prev.roomCode !== next.roomCode) return next;
        if (next.revision >= prev.revision) return next;
        return prev;
      });
      deadlineReconcilerRef.current?.onAuthoritativeState(next);
      return true;
    },
    [cancelWakeRetry]
  );

  const refreshAuthoritativeState = useCallback((): Promise<RefreshStateResult> => {
    const expectedRoomCode = activeRoomCodeRef.current;
    if (!expectedRoomCode) {
      return Promise.resolve({ ok: false, state: null, rejected: false });
    }
    if (refreshInFlightRef.current && refreshInFlightRef.current.roomCode === expectedRoomCode) {
      return refreshInFlightRef.current.promise;
    }

    const promise: Promise<RefreshStateResult> = gameApi
      .getState()
      .then((res) => {
        const applied = applyAuthoritativeState(res.state, { expectedRoomCode });
        return {
          ok: applied,
          state: gameStateRef.current,
          rejected: false,
        };
      })
      .catch((err) => ({
        ok: false,
        state: gameStateRef.current,
        rejected: isSessionRejectedError(err),
        error: err,
      }))
      .finally(() => {
        if (refreshInFlightRef.current?.promise === promise) {
          refreshInFlightRef.current = null;
        }
      });

    refreshInFlightRef.current = { roomCode: expectedRoomCode, promise };
    return promise;
  }, [applyAuthoritativeState]);

  useEffect(() => {
    const reconciler = new PhaseDeadlineReconciler({
      getCurrentState: () => gameStateRef.current,
      refreshState: () => refreshAuthoritativeState(),
    });
    deadlineReconcilerRef.current = reconciler;
    return () => {
      reconciler.dispose();
      if (deadlineReconcilerRef.current === reconciler) {
        deadlineReconcilerRef.current = null;
      }
    };
  }, [refreshAuthoritativeState]);

  const startWakeRetryLoop = useCallback(
    (targetCode?: string) => {
      if (wakeRetryAbortRef.current) return;
      const controller = new AbortController();
      wakeRetryAbortRef.current = controller;

      void reconnectWithWakeRetry({
        attemptFn: () => gameApi.reconnect(targetCode),
        signal: controller.signal,
        onProgress: ({ attempt, elapsedMs, nextRetryInMs }) => {
          if (controller.signal.aborted) return;
          const elapsedSec = Math.round(elapsedMs / 1000);
          const waitSec = nextRetryInMs !== null ? Math.max(1, Math.round(nextRetryInMs / 1000)) : 0;
          setRecoveryNotice((prev) => ({
            roomCode: targetCode ?? prev?.roomCode,
            expired: false,
            retrying: nextRetryInMs !== null,
            attempt,
            elapsedSec,
            message:
              nextRetryInMs !== null
                ? `Game server is waking up (attempt ${attempt}, ${elapsedSec}s elapsed). Retrying in ${waitSec}s — your session is safe.`
                : 'The game server is taking longer than usual to wake up. Your session is still preserved—tap Retry Connection to try again.',
          }));
        },
      })
        .then((res) => {
          if (controller.signal.aborted) return;
          // Prevent replaying historical announcements (including the latest pre-reconnect event) on cold-start wake recovery.
          seedNarratorHistorySafely(res.state);
          applyAuthoritativeState(res.state);
          subRef.current?.ensureConnected();
        })
        .catch((err) => {
          if (controller.signal.aborted) return;
          const rejected = isSessionRejectedError(err);
          const message =
            err instanceof Error ? err.message : 'Unable to restore your room right now.';
          setRecoveryNotice((prev) => ({
            roomCode: targetCode ?? prev?.roomCode,
            expired: rejected,
            retrying: false,
            attempt: prev?.attempt,
            elapsedSec: prev?.elapsedSec,
            message: rejected
              ? 'Your previous session for this room expired or could not be restored automatically. You can retry or rejoin with the room code.'
              : message,
          }));
        })
        .finally(() => {
          if (wakeRetryAbortRef.current === controller) {
            wakeRetryAbortRef.current = null;
          }
        });
    },
    [applyAuthoritativeState]
  );

  const attemptReconnect = useCallback(
    async (roomCodeHint?: string, opts?: { isInitialBoot?: boolean; manual?: boolean }) => {
      const targetCode =
        roomCodeHint?.trim().toUpperCase() ||
        gameStateRef.current?.roomCode ||
        getLastRoomHint()?.roomCode;

      if (opts?.manual) {
        cancelWakeRetry();
      }

      setRecoveryNotice((prev) =>
        prev ? { ...prev, retrying: true } : prev
      );

      try {
        const res = await gameApi.reconnect(targetCode);
        // Prevent replaying historical announcements (including the latest pre-reconnect event) on reconnect/refresh.
        seedNarratorHistorySafely(res.state);
        applyAuthoritativeState(res.state);
        subRef.current?.ensureConnected();
        return true;
      } catch (err) {
        const rejected = isSessionRejectedError(err);
        const transient = isTransientNetworkError(err);
        const message =
          err instanceof Error
            ? err.message
            : 'Unable to restore your room right now.';

        if (gameStateRef.current) {
          // NEVER silently drop an active player back to the homepage on transient or wake failure.
          setRecoveryNotice({
            roomCode: gameStateRef.current.roomCode,
            message: rejected
              ? 'Your session could not be verified automatically. Retry to reconnect or return home.'
              : message,
            expired: rejected,
            retrying: false,
          });
          if (!rejected && transient && !opts?.manual) {
            startWakeRetryLoop(gameStateRef.current.roomCode);
          }
        } else if (opts?.isInitialBoot) {
          const hint = getLastRoomHint();
          if (hint && !rejected) {
            // Render cold start or temporary network outage while returning to a known room:
            // keep session hint intact, show informative Recovery screen, and keep retrying automatically.
            setRecoveryNotice({
              roomCode: hint.roomCode,
              message,
              expired: false,
              retrying: true,
              attempt: 1,
            });
            startWakeRetryLoop(hint.roomCode);
          } else if (hint && rejected) {
            // Known recent room cookie was dropped/expired — inform clearly with retry & home options
            setRecoveryNotice({
              roomCode: hint.roomCode,
              message:
                'Your previous session for this room expired or could not be restored automatically. You can retry or rejoin with the room code.',
              expired: true,
              retrying: false,
            });
          } else {
            // Fresh visitor with no active session
            setLastRoomHint(null);
            setRecoveryNotice(null);
          }
        } else {
          setRecoveryNotice({
            roomCode: targetCode,
            message,
            expired: rejected,
            retrying: false,
          });
          if (!rejected && transient && !opts?.manual) {
            startWakeRetryLoop(targetCode);
          }
        }
        return false;
      } finally {
        if (opts?.isInitialBoot) {
          setBootChecked(true);
        }
      }
    },
    [applyAuthoritativeState, cancelWakeRetry, startWakeRetryLoop]
  );

  // Track optional Supabase Auth session (for match history archive & player stats)
  useEffect(() => {
    if (!supabase) return;
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setAuthUser(data.session?.user ?? null);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setAuthUser(session?.user ?? null);
      if (!session?.user) {
        setArchive([]);
        setStats(null);
      }
    });
    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  // Attempt seamless reconnect on refresh via HttpOnly session cookie + inspect ?room= invite param
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const codeParam = params.get('room');
    const viewParam = params.get('view');
    const cleanParam = codeParam
      ? codeParam.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8)
      : undefined;

    if (cleanParam) {
      setInitialRoomCode(cleanParam);
      setScreen(viewParam === 'display' ? 'display_join' : 'join');
    }

    void attemptReconnect(cleanParam, { isInitialBoot: true });
  }, [attemptReconnect]);

  const handlePhaseDeadlineExpired = useCallback(
    (deadlineAt: number, expiredPhase: ClientGameState['phase']) => {
      const cur = gameStateRef.current;
      if (!cur) return;
      deadlineReconcilerRef.current?.start({
        roomCode: cur.roomCode,
        phase: expiredPhase,
        deadlineAt,
      });
    },
    []
  );

  // Attach authoritative WebSocket subscription scoped strictly to active roomCode
  const activeRoomCode = gameState?.roomCode ?? null;
  const activeRoomMode: GameMode = normalizeGameMode(gameState?.settings.gameMode);
  useEffect(() => {
    if (!activeRoomCode) {
      latestMovementSnapshotRef.current = null;
      movementHandlerRef.current = null;
      deadlineReconcilerRef.current?.stop();
      subRef.current?.close();
      subRef.current = null;
      return;
    }

    if (
      latestMovementSnapshotRef.current &&
      latestMovementSnapshotRef.current.roomCode !== activeRoomCode
    ) {
      latestMovementSnapshotRef.current = null;
    }

    const sub = subscribeToRoom({
      roomCode: activeRoomCode,
      onState: (next) => {
        applyAuthoritativeState(next, { expectedRoomCode: activeRoomCode });
      },
      onMovement:
        activeRoomMode === '3d'
          ? (message) => {
              if (activeRoomCodeRef.current !== activeRoomCode) return;
              const nextSnapshot = mergeMovementMessageIntoSnapshot(
                latestMovementSnapshotRef.current?.roomCode === activeRoomCode
                  ? latestMovementSnapshotRef.current.snapshot
                  : null,
                message
              );
              if (nextSnapshot) {
                latestMovementSnapshotRef.current = {
                  roomCode: activeRoomCode,
                  snapshot: nextSnapshot,
                };
              }
              movementHandlerRef.current?.(message);
            }
          : undefined,
      onStatus: setConnectionStatus,
      onAuthError: () => {
        void attemptReconnect(activeRoomCode);
      },
      onResume: () => {
        void attemptReconnect(activeRoomCode);
      },
      getLocalRevision: () => gameStateRef.current?.revision ?? 0,
      onRevisionMismatch: () => {
        void refreshAuthoritativeState();
      },
      onFallbackPoll: () => {
        void refreshAuthoritativeState();
      },
    });
    subRef.current = sub;
    return () => {
      deadlineReconcilerRef.current?.stop();
      sub.close();
      subRef.current = null;
    };
  }, [
    activeRoomCode,
    activeRoomMode,
    applyAuthoritativeState,
    attemptReconnect,
    refreshAuthoritativeState,
  ]);

  const handleLoadArchive = async () => {
    if (!authUser) return;
    setArchiveLoading(true);
    try {
      const payload = await loadMyArchivedMatches();
      setArchive(payload.matches);
      setStats(payload.stats);
    } catch {
      // Errors surfaced gracefully without interrupting gameplay
    } finally {
      setArchiveLoading(false);
    }
  };

  const handleDeleteArchive = async (matchId: string) => {
    if (!authUser) return;
    const deleted = await deleteArchivedMatch(matchId);
    if (deleted) {
      setArchive((prev) => prev.filter((m) => m.id !== matchId));
      await handleLoadArchive();
    }
  };

  const handleSaveArchive = async (): Promise<boolean> => {
    if (!authUser || !gameState?.victory || !gameState.self) return false;
    return saveCompletedMatchToArchive({
      roomCode: gameState.roomCode,
      displayName: gameState.self.name,
      preferredAvatar: gameState.self.avatar,
    });
  };

  const handleCreateRoom = async (params: {
    hostName: string;
    hostAvatar: AvatarId;
    minPlayers: number;
    maxPlayers: number;
    gameMode?: GameMode;
  }) => {
    const res = await gameApi.createRoom({
      ...params,
      gameMode: normalizeGameMode(params.gameMode),
    });
    applyAuthoritativeState(res.state);
  };

  const handleJoinRoom = async (params: {
    roomCode: string;
    name: string;
    avatar: AvatarId;
  }) => {
    const res = await gameApi.joinRoom(params);
    applyAuthoritativeState(res.state);
  };

  const handleJoinDisplay = async (roomCode: string) => {
    const res = await gameApi.joinDisplay(roomCode);
    applyAuthoritativeState(res.state);
  };

  const handleLeave = async () => {
    cancelWakeRetry();
    deadlineReconcilerRef.current?.stop();
    const leavingCode = gameStateRef.current?.roomCode ?? recoveryNotice?.roomCode;
    activeRoomCodeRef.current = null;
    gameStateRef.current = null;
    refreshInFlightRef.current = null;
    latestMovementSnapshotRef.current = null;
    movementHandlerRef.current = null;
    await gameApi.leaveRoom(leavingCode);
    subRef.current?.close();
    subRef.current = null;
    setGameState(null);
    setRecoveryNotice(null);
    setScreen('home');
    if (window.location.search) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  };

  const handleManualRetry = async () => {
    const ok = await attemptReconnect(
      gameStateRef.current?.roomCode ?? recoveryNotice?.roomCode,
      { manual: true }
    );
    if (ok) {
      subRef.current?.reconnectNow();
    }
  };

  const handleDismissRecoveryToHome = () => {
    cancelWakeRetry();
    deadlineReconcilerRef.current?.stop();
    activeRoomCodeRef.current = null;
    gameStateRef.current = null;
    refreshInFlightRef.current = null;
    latestMovementSnapshotRef.current = null;
    movementHandlerRef.current = null;
    setLastRoomHint(null);
    setRecoveryNotice(null);
    setGameState(null);
    if (initialRoomCode) {
      setScreen('join');
    } else {
      setScreen('home');
    }
  };

  if (!bootChecked) {
    return (
      <div className="min-h-[100dvh] bg-[#17191F] text-[#E8D9B7] flex flex-col items-center justify-center gap-3 px-6 pt-safe pb-safe">
        <p className="font-pixel text-xl sm:text-2xl tracking-wider text-[#F4ECDA]">AFTER HOURS</p>
        <p className="font-mono text-xs text-[#A9A9B1]">Checking active session...</p>
      </div>
    );
  }

  // Informative recovery screen when returning to a known room after transient error or dropped cookie
  if (!gameState && recoveryNotice) {
    return (
      <div className="min-h-[100dvh] bg-[#17191F] text-[#E8D9B7] flex items-center justify-center px-5 py-8 pt-safe pb-safe">
        <div className="mp-panel-brass w-full max-w-md p-6 sm:p-8 space-y-5 text-center">
          <div className="space-y-2">
            <p className="font-pixel text-[11px] uppercase tracking-wider text-[#D7B273]">
              {recoveryNotice.roomCode ? `ROOM ${recoveryNotice.roomCode}` : 'SESSION RECOVERY'}
            </p>
            <h1 className="font-display text-3xl text-[#F4ECDA]">
              {recoveryNotice.expired ? 'Session Could Not Restore' : 'Reconnecting to Your Room'}
            </h1>
            <p className="text-sm text-[#A9A9B1] leading-relaxed">{recoveryNotice.message}</p>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => void handleManualRetry()}
              className="flex-1 min-h-[48px] px-5 py-3 mp-btn-bevel border-2 border-[#D7B273] bg-[#B58A4A] text-[#101217] font-semibold text-sm flex items-center justify-center gap-2 hover:bg-[#D7B273]"
            >
              <RefreshCw className={`w-4 h-4 ${recoveryNotice.retrying ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>{recoveryNotice.retrying ? 'Retry Now' : 'Retry Connection'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (recoveryNotice.roomCode && recoveryNotice.expired) {
                  setInitialRoomCode(recoveryNotice.roomCode);
                  setLastRoomHint(null);
                  setRecoveryNotice(null);
                  setScreen('join');
                } else {
                  handleDismissRecoveryToHome();
                }
              }}
              className="flex-1 min-h-[48px] px-5 py-3 mp-btn-bevel border-2 border-[#555666] bg-[#34343D] text-[#E8D9B7] text-sm font-medium flex items-center justify-center gap-2 hover:border-[#B58A4A] hover:text-[#F4ECDA]"
            >
              <Home className="w-4 h-4" aria-hidden="true" />
              <span>
                {recoveryNotice.roomCode && recoveryNotice.expired ? 'Rejoin Room' : 'Return Home'}
              </span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (gameState) {
    const recoveryBanner = recoveryNotice ? (
      <div className="sticky top-0 z-50 px-4 py-2.5 pt-safe bg-[#2E271E] border-b-2 border-[#B58A4A] flex flex-wrap items-center justify-between gap-2 text-xs text-[#E8D9B7]">
        <span className="min-w-0 font-mono">{recoveryNotice.message}</span>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleManualRetry()}
            className="px-3 py-1.5 min-h-[40px] sm:min-h-[34px] mp-btn-bevel border-2 border-[#D7B273] bg-[#B58A4A] text-[#101217] font-semibold hover:bg-[#D7B273]"
          >
            {recoveryNotice.retrying ? 'Retry Now' : 'Retry'}
          </button>
          <button
            type="button"
            onClick={() => void handleLeave()}
            className="px-2.5 py-1.5 min-h-[40px] sm:min-h-[34px] rounded-[2px] border-2 border-[#555666] bg-[#34343D] text-[#E8D9B7] hover:border-[#B58A4A]"
          >
            Leave
          </button>
        </div>
      </div>
    ) : null;

    const activeGameMode = normalizeGameMode(gameState.settings?.gameMode);

    if (gameState.phase === 'LOBBY') {
      const lobbyProps = {
        state: gameState,
        connectionStatus,
        onRetryConnection: handleManualRetry,
        onToggleReady: async (ready: boolean) => {
          const res = await gameApi.setReady(ready);
          applyAuthoritativeState(res.state);
        },
        onUpdateSettings: async (patch: Partial<RoomSettings>) => {
          const res = await gameApi.updateSettings(patch);
          applyAuthoritativeState(res.state);
        },
        onTransferHost: async (targetPlayerId: string) => {
          const res = await gameApi.transferHost(targetPlayerId);
          applyAuthoritativeState(res.state);
        },
        onStartGame: async () => {
          const res = await gameApi.startGame();
          applyAuthoritativeState(res.state);
        },
        onSendChat: (channel: ChatChannel, body: string) => gameApi.sendChat(channel, body),
        onLeave: handleLeave,
        onAddBot: async (config: {
          profile?: 'random' | 'defensive' | 'aggressive';
          difficulty?: 'EASY' | 'NORMAL' | 'HARD';
          personality?:
            | 'QUIET'
            | 'TALKATIVE'
            | 'SUSPICIOUS'
            | 'DEFENSIVE'
            | 'ANALYTICAL'
            | 'MANIPULATIVE'
            | 'FRIENDLY'
            | 'UNPREDICTABLE';
        }) => {
          const res = await gameApi.addBots(config, 1);
          applyAuthoritativeState(res.state);
        },
        onFillBotsToMin: async (config: {
          profile?: 'random' | 'defensive' | 'aggressive';
          difficulty?: 'EASY' | 'NORMAL' | 'HARD';
          personality?:
            | 'QUIET'
            | 'TALKATIVE'
            | 'SUSPICIOUS'
            | 'DEFENSIVE'
            | 'ANALYTICAL'
            | 'MANIPULATIVE'
            | 'FRIENDLY'
            | 'UNPREDICTABLE';
        }) => {
          const res = await gameApi.fillBotsToMin(config);
          applyAuthoritativeState(res.state);
        },
        onUpdateBotConfig: async (
          playerId: string,
          patch: {
            profile?: 'random' | 'defensive' | 'aggressive';
            difficulty?: 'EASY' | 'NORMAL' | 'HARD';
            personality?:
              | 'QUIET'
              | 'TALKATIVE'
              | 'SUSPICIOUS'
              | 'DEFENSIVE'
              | 'ANALYTICAL'
              | 'MANIPULATIVE'
              | 'FRIENDLY'
              | 'UNPREDICTABLE';
          }
        ) => {
          const res = await gameApi.updateBotConfig(playerId, patch);
          applyAuthoritativeState(res.state);
        },
        onUpdateBotLanguage: async (language: 'ENGLISH' | 'FILIPINO') => {
          const res = await gameApi.updateBotLanguage(language);
          applyAuthoritativeState(res.state);
        },
        onUpdateBotProfile: async (playerId: string, profile: 'random' | 'defensive' | 'aggressive') => {
          const res = await gameApi.updateBotProfile(playerId, profile);
          applyAuthoritativeState(res.state);
        },
        onRemoveBot: async (playerId: string) => {
          const res = await gameApi.removeBot(playerId);
          applyAuthoritativeState(res.state);
        },
      };

      return (
        <>
          {recoveryBanner}
          {activeGameMode === '3d' ? (
            <ErrorBoundary key={`${gameState.roomCode}-3d-lobby`}>
              <Suspense fallback={<Mode3DLoadingShell roomCode={gameState.roomCode} onLeave={handleLeave} />}>
                <LazyLobby3DPage
                  {...lobbyProps}
                  registerMovementHandler={registerMovementHandler}
                  onSendMovementInput={sendMovementInput}
                />
              </Suspense>
            </ErrorBoundary>
          ) : (
            <LobbyPage {...lobbyProps} />
          )}
        </>
      );
    }

    const matchProps = {
      state: gameState,
      connectionStatus,
      onRetryConnection: handleManualRetry,
      onPhaseDeadlineExpired: handlePhaseDeadlineExpired,
      onPause: async () => {
        const res = await gameApi.pauseGame(gameState.pause.pauseVersion);
        applyAuthoritativeState(res.state);
      },
      onResume: async () => {
        const res = await gameApi.resumeGame(gameState.pause.pauseVersion);
        applyAuthoritativeState(res.state);
      },
      onSubmitAction: async (
        promptId: string,
        targetId: string | null,
        message?: string,
        skip?: boolean
      ) => {
        const idempotencyKey = nightActionKeyTrackerRef.current.getKeyForSubmission({
          promptId,
          targetId,
          message,
          skip,
        });
        try {
          const res = await gameApi.submitAction({
            promptId,
            targetId,
            message,
            skip,
            idempotencyKey,
          });
          nightActionKeyTrackerRef.current.markSettled(true);
          applyAuthoritativeState(res.state);
        } catch (err) {
          if (isStaleNightActionError(err)) {
            nightActionKeyTrackerRef.current.reset();
            await refreshAuthoritativeState();
            throw new Error('This night action has expired or is no longer available.');
          }
          nightActionKeyTrackerRef.current.markSettled(false);
          throw err;
        }
      },
      onVote: async (targetId: string | null) => {
        try {
          const res = await gameApi.submitVote(targetId);
          applyAuthoritativeState(res.state);
        } catch (err) {
          if (isVotingClosedError(err)) {
            await refreshAuthoritativeState();
          }
          throw err;
        }
      },
      onBriefingReady: async () => {
        const res = await gameApi.setReady(true);
        applyAuthoritativeState(res.state);
      },
      onSendChat: (channel: ChatChannel, body: string) => gameApi.sendChat(channel, body),
      onAdvance: async () => {
        const res = await gameApi.requestAdvance();
        applyAuthoritativeState(res.state);
      },
      onRestart: async () => {
        const res = await gameApi.restartToLobby();
        applyAuthoritativeState(res.state);
      },
      onEndMatch: async () => {
        const res = await gameApi.endGame();
        applyAuthoritativeState(res.state);
      },
      onTransferHost: async (targetPlayerId: string) => {
        const res = await gameApi.transferHost(targetPlayerId);
        applyAuthoritativeState(res.state);
      },
      onLeave: handleLeave,
      onSaveArchive: handleSaveArchive,
      isSignedIn: Boolean(authUser),
    };

    return (
      <>
        {recoveryBanner}
        {activeGameMode === '3d' ? (
          <ErrorBoundary key={`${gameState.roomCode}-3d-game`}>
            <Suspense fallback={<Mode3DLoadingShell roomCode={gameState.roomCode} onLeave={handleLeave} />}>
              <LazyGame3DPage
                {...matchProps}
                registerMovementHandler={registerMovementHandler}
                onSendMovementInput={sendMovementInput}
                onSubmitGhostTask={async (taskId, answer) => {
                  try {
                    const res = await gameApi.submitGhostTask({ taskId, answer });
                    if (res.state) applyAuthoritativeState(res.state);
                    return { ok: Boolean(res.ok) };
                  } catch (err) {
                    return {
                      ok: false,
                      error: err instanceof Error ? err.message : 'Unable to complete shrine task.',
                    };
                  }
                }}
              />
            </Suspense>
          </ErrorBoundary>
        ) : (
          <GamePage {...matchProps} />
        )}
      </>
    );
  }

  if (screen === 'create') {
    return (
      <CreateRoomPage
        key={createMode}
        initialMode={createMode}
        onBack={() => setScreen('home')}
        onCreate={handleCreateRoom}
      />
    );
  }

  if (screen === 'join' || screen === 'display_join') {
    return (
      <JoinRoomPage
        initialCode={initialRoomCode}
        initialMode={screen === 'display_join' ? 'display' : 'player'}
        onBack={() => setScreen('home')}
        onJoin={handleJoinRoom}
        onJoinDisplay={handleJoinDisplay}
      />
    );
  }

  return (
    <HomePage
      onGoCreate={(mode) => {
        setCreateMode(normalizeGameMode(mode));
        setScreen('create');
      }}
      onGoJoin={() => setScreen('join')}
      onGoDisplay={() => setScreen('display_join')}
      authUser={authUser}
      authConfigured={isSupabaseAuthConfigured}
      onSignInGoogle={async () => {
        await signInWithSupabaseGoogle();
      }}
      onSignInEmail={async (email, password) => {
        await signInWithSupabaseEmail(email, password);
      }}
      onSignUpEmail={async (email, password) => {
        await signUpWithSupabaseEmail(email, password);
      }}
      onSignOut={async () => {
        await signOutSupabase();
      }}
      archive={archive}
      stats={stats}
      archiveLoading={archiveLoading}
      onLoadArchive={handleLoadArchive}
      onDeleteArchive={handleDeleteArchive}
    />
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AfterHoursApp />
    </ErrorBoundary>
  );
}
