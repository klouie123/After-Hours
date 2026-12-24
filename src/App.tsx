import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, Home } from 'lucide-react';
import type { User } from '@supabase/supabase-js';
import type {
  ArchiveMatchSummary,
  AvatarId,
  ChatChannel,
  ClientGameState,
  PlayerStatsDTO,
  RoomSettings,
} from '../shared/types.ts';
import { ErrorBoundary } from './components/shared/ErrorBoundary.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { CreateRoomPage } from './pages/CreateRoomPage.tsx';
import { JoinRoomPage } from './pages/JoinRoomPage.tsx';
import { LobbyPage } from './pages/LobbyPage.tsx';
import { GamePage } from './pages/GamePage.tsx';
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

function AfterHoursApp() {
  const [screen, setScreen] = useState<Screen>('home');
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
  const wakeRetryAbortRef = useRef<AbortController | null>(null);
  const nightActionKeyTrackerRef = useRef<NightActionDraftKeyTracker>(new NightActionDraftKeyTracker());
  const activePromptId = gameState?.activePrompt?.promptId ?? null;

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
    (next: ClientGameState) => {
      cancelWakeRetry();
      setLastRoomHint(next.roomCode);
      setRecoveryNotice(null);
      setGameState((prev) => {
        if (!prev || prev.roomCode !== next.roomCode) return next;
        if (next.revision >= prev.revision) return next;
        return prev;
      });
    },
    [cancelWakeRetry]
  );

  const refreshAuthoritativeState = useCallback(async () => {
    try {
      const res = await gameApi.getState();
      applyAuthoritativeState(res.state);
    } catch {
      // Preserve existing state and allow caller to surface the action error
    }
  }, [applyAuthoritativeState]);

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

  const deadlineReconcileTimersRef = useRef<number[]>([]);
  const clearDeadlineReconcile = useCallback(() => {
    for (const id of deadlineReconcileTimersRef.current) {
      window.clearTimeout(id);
    }
    deadlineReconcileTimersRef.current = [];
  }, []);
  useEffect(() => () => clearDeadlineReconcile(), [clearDeadlineReconcile]);

  const handlePhaseDeadlineExpired = useCallback(
    (_deadlineAt: number, expiredPhase: ClientGameState['phase']) => {
      clearDeadlineReconcile();
      const attemptSync = () => {
        const cur = gameStateRef.current;
        if (!cur || cur.pause.isPaused || cur.phase !== expiredPhase) {
          clearDeadlineReconcile();
          return;
        }
        void refreshAuthoritativeState();
      };
      // Immediate check + bounded backoff retries only if server hasn't moved phase yet
      attemptSync();
      for (const delay of [600, 1500, 3000]) {
        const id = window.setTimeout(attemptSync, delay);
        deadlineReconcileTimersRef.current.push(id);
      }
    },
    [clearDeadlineReconcile, refreshAuthoritativeState]
  );

  // Attach authoritative WebSocket subscription scoped strictly to active roomCode
  const activeRoomCode = gameState?.roomCode ?? null;
  useEffect(() => {
    if (!activeRoomCode) {
      subRef.current?.close();
      subRef.current = null;
      return;
    }

    const sub = subscribeToRoom({
      roomCode: activeRoomCode,
      onState: (next) => {
        clearDeadlineReconcile();
        applyAuthoritativeState(next);
      },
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
      clearDeadlineReconcile();
      sub.close();
      subRef.current = null;
    };
  }, [
    activeRoomCode,
    applyAuthoritativeState,
    attemptReconnect,
    clearDeadlineReconcile,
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
  }) => {
    const res = await gameApi.createRoom(params);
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
    const leavingCode = gameStateRef.current?.roomCode ?? recoveryNotice?.roomCode;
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
      <div className="min-h-[100dvh] bg-[#0A0A0C] text-[#DFD0AE] flex flex-col items-center justify-center gap-3 px-6 pt-safe pb-safe">
        <p className="font-display text-2xl sm:text-3xl tracking-wider">AFTER HOURS</p>
        <p className="text-xs text-[#9B968B]">Checking active session...</p>
      </div>
    );
  }

  // Informative recovery screen when returning to a known room after transient error or dropped cookie
  if (!gameState && recoveryNotice) {
    return (
      <div className="min-h-[100dvh] bg-[#0A0A0C] text-[#F0EDE6] flex items-center justify-center px-5 py-8 pt-safe pb-safe">
        <div className="w-full max-w-md bg-[#121216] border border-[#C9A45C]/30 rounded-2xl p-6 sm:p-8 space-y-5 text-center">
          <div className="space-y-1.5">
            <p className="text-xs text-[#C9A45C] tracking-wide font-mono">
              {recoveryNotice.roomCode ? `ROOM ${recoveryNotice.roomCode}` : 'SESSION RECOVERY'}
            </p>
            <h1 className="font-display text-3xl text-[#F0EDE6]">
              {recoveryNotice.expired ? 'Session Could Not Restore' : 'Reconnecting to Your Room'}
            </h1>
            <p className="text-sm text-[#9B968B] leading-relaxed">{recoveryNotice.message}</p>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => void handleManualRetry()}
              className="flex-1 min-h-[48px] px-5 py-3 rounded-lg bg-[#C9A45C] text-[#0A0A0C] font-semibold text-sm flex items-center justify-center gap-2 hover:bg-[#DFD0AE] transition-colors"
            >
              <RefreshCw className={`w-4 h-4 ${recoveryNotice.retrying ? 'animate-spin' : ''}`} />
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
              className="flex-1 min-h-[48px] px-5 py-3 rounded-lg border border-white/15 text-[#CFCAC0] text-sm font-medium flex items-center justify-center gap-2 hover:text-[#F0EDE6] hover:border-white/30 transition-colors"
            >
              <Home className="w-4 h-4" />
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
      <div className="sticky top-0 z-50 px-4 py-2.5 pt-safe bg-[#1C1710] border-b border-[#C9A45C]/40 flex flex-wrap items-center justify-between gap-2 text-xs text-[#DFD0AE]">
        <span className="min-w-0 truncate">{recoveryNotice.message}</span>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleManualRetry()}
            className="px-3 py-1.5 min-h-[34px] rounded-md bg-[#C9A45C] text-[#0A0A0C] font-semibold hover:bg-[#DFD0AE]"
          >
            {recoveryNotice.retrying ? 'Retry Now' : 'Retry'}
          </button>
          <button
            type="button"
            onClick={() => void handleLeave()}
            className="px-2.5 py-1.5 min-h-[34px] rounded-md border border-white/15 text-[#CFCAC0] hover:text-[#F0EDE6]"
          >
            Leave
          </button>
        </div>
      </div>
    ) : null;

    if (gameState.phase === 'LOBBY') {
      return (
        <>
          {recoveryBanner}
          <LobbyPage
            state={gameState}
            connectionStatus={connectionStatus}
            onRetryConnection={handleManualRetry}
            onToggleReady={async (ready) => {
              const res = await gameApi.setReady(ready);
              applyAuthoritativeState(res.state);
            }}
            onUpdateSettings={async (patch: Partial<RoomSettings>) => {
              const res = await gameApi.updateSettings(patch);
              applyAuthoritativeState(res.state);
            }}
            onTransferHost={async (targetPlayerId) => {
              const res = await gameApi.transferHost(targetPlayerId);
              applyAuthoritativeState(res.state);
            }}
            onStartGame={async () => {
              const res = await gameApi.startGame();
              applyAuthoritativeState(res.state);
            }}
            onSendChat={(channel: ChatChannel, body: string) => gameApi.sendChat(channel, body)}
            onLeave={handleLeave}
            onAddBot={async (profile) => {
              const res = await gameApi.addBots(profile, 1);
              applyAuthoritativeState(res.state);
            }}
            onFillBotsToMin={async (profile) => {
              const res = await gameApi.fillBotsToMin(profile);
              applyAuthoritativeState(res.state);
            }}
            onUpdateBotProfile={async (playerId, profile) => {
              const res = await gameApi.updateBotProfile(playerId, profile);
              applyAuthoritativeState(res.state);
            }}
            onRemoveBot={async (playerId) => {
              const res = await gameApi.removeBot(playerId);
              applyAuthoritativeState(res.state);
            }}
          />
        </>
      );
    }

    return (
      <>
        {recoveryBanner}
        <GamePage
          state={gameState}
          connectionStatus={connectionStatus}
          onRetryConnection={handleManualRetry}
          onPhaseDeadlineExpired={handlePhaseDeadlineExpired}
          onPause={async () => {
            const res = await gameApi.pauseGame(gameState.pause.pauseVersion);
            applyAuthoritativeState(res.state);
          }}
          onResume={async () => {
            const res = await gameApi.resumeGame(gameState.pause.pauseVersion);
            applyAuthoritativeState(res.state);
          }}
          onSubmitAction={async (promptId, targetId, message, skip) => {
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
          }}
          onVote={async (targetId) => {
            try {
              const res = await gameApi.submitVote(targetId);
              applyAuthoritativeState(res.state);
            } catch (err) {
              if (isVotingClosedError(err)) {
                await refreshAuthoritativeState();
              }
              throw err;
            }
          }}
          onBriefingReady={async () => {
            const res = await gameApi.setReady(true);
            applyAuthoritativeState(res.state);
          }}
          onSendChat={(channel, body) => gameApi.sendChat(channel, body)}
          onAdvance={async () => {
            const res = await gameApi.requestAdvance();
            applyAuthoritativeState(res.state);
          }}
          onRestart={async () => {
            const res = await gameApi.restartToLobby();
            applyAuthoritativeState(res.state);
          }}
          onEndMatch={async () => {
            const res = await gameApi.endGame();
            applyAuthoritativeState(res.state);
          }}
          onTransferHost={async (targetPlayerId) => {
            const res = await gameApi.transferHost(targetPlayerId);
            applyAuthoritativeState(res.state);
          }}
          onLeave={handleLeave}
          onSaveArchive={handleSaveArchive}
          isSignedIn={Boolean(authUser)}
        />
      </>
    );
  }

  if (screen === 'create') {
    return (
      <CreateRoomPage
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
      onGoCreate={() => setScreen('create')}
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
