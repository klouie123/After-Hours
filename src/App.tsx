import { useEffect, useRef, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import type {
  ArchiveMatchSummary,
  AvatarId,
  ChatChannel,
  ClientGameState,
  PlayerStatsDTO,
  PresetKey,
  RoomSettings,
} from '../shared/types.ts';
import { ErrorBoundary } from './components/shared/ErrorBoundary.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { CreateRoomPage } from './pages/CreateRoomPage.tsx';
import { JoinRoomPage } from './pages/JoinRoomPage.tsx';
import { LobbyPage } from './pages/LobbyPage.tsx';
import { GamePage } from './pages/GamePage.tsx';
import { gameApi } from './services/gameApi.ts';
import { subscribeToRoom, type ConnectionStatus } from './services/realtime.ts';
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

function AfterHoursApp() {
  const [screen, setScreen] = useState<Screen>('home');
  const [initialRoomCode, setInitialRoomCode] = useState('');
  const [gameState, setGameState] = useState<ClientGameState | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('connecting');
  const [bootChecked, setBootChecked] = useState(false);

  const [authUser, setAuthUser] = useState<User | null>(null);
  const [archive, setArchive] = useState<ArchiveMatchSummary[]>([]);
  const [stats, setStats] = useState<PlayerStatsDTO | null>(null);
  const [archiveLoading, setArchiveLoading] = useState(false);

  const subRef = useRef<{ close: () => void } | null>(null);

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
    if (codeParam) {
      setInitialRoomCode(codeParam.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8));
      setScreen(viewParam === 'display' ? 'display_join' : 'join');
    }

    gameApi
      .reconnect(codeParam ?? undefined)
      .then((res) => {
        setGameState(res.state);
      })
      .catch(() => {
        // No active cookie session; stay on home/join
      })
      .finally(() => setBootChecked(true));
  }, []);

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
        setGameState((prev) => {
          if (!prev || next.revision >= prev.revision) return next;
          return prev;
        });
      },
      onStatus: setConnectionStatus,
    });
    subRef.current = sub;
    return () => {
      sub.close();
      subRef.current = null;
    };
  }, [activeRoomCode]);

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
    }
  };

  const handleSaveArchive = async (): Promise<boolean> => {
    if (!authUser || !gameState?.victory || !gameState.self) return false;
    const myEntry = gameState.victory.fullRoster.find((r) => r.playerId === gameState.self!.id);
    if (!myEntry) return false;
    return saveCompletedMatchToArchive({
      roomCode: gameState.roomCode,
      playerCount: gameState.players.length,
      totalDays: gameState.victory.totalDays,
      winningFaction: gameState.victory.winningFaction,
      myRoleId: myEntry.roleId,
      myRoleName: myEntry.roleName,
      myFaction: myEntry.faction,
      didWin: myEntry.won,
      reason: gameState.victory.reason,
      displayName: gameState.self.name,
      preferredAvatar: gameState.self.avatar,
    });
  };

  const handleCreateRoom = async (params: {
    hostName: string;
    hostAvatar: AvatarId;
    preset: PresetKey;
  }) => {
    const res = await gameApi.createRoom(params);
    setGameState(res.state);
  };

  const handleJoinRoom = async (params: {
    roomCode: string;
    name: string;
    avatar: AvatarId;
  }) => {
    const res = await gameApi.joinRoom(params);
    setGameState(res.state);
  };

  const handleJoinDisplay = async (roomCode: string) => {
    const res = await gameApi.joinDisplay(roomCode);
    setGameState(res.state);
  };

  const handleLeave = async () => {
    await gameApi.leaveRoom();
    subRef.current?.close();
    subRef.current = null;
    setGameState(null);
    setScreen('home');
    if (window.location.search) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  };

  if (!bootChecked) {
    return (
      <div className="min-h-screen bg-[#0A0A0C] text-[#DFD0AE] flex items-center justify-center">
        <p className="font-display text-2xl tracking-wider">AFTER HOURS</p>
      </div>
    );
  }

  if (gameState) {
    if (gameState.phase === 'LOBBY') {
      return (
        <LobbyPage
          state={gameState}
          connectionStatus={connectionStatus}
          onToggleReady={async (ready) => {
            const res = await gameApi.setReady(ready);
            setGameState(res.state);
          }}
          onUpdateSettings={async (patch: Partial<RoomSettings>) => {
            const res = await gameApi.updateSettings(patch);
            setGameState(res.state);
          }}
          onTransferHost={async (targetPlayerId) => {
            const res = await gameApi.transferHost(targetPlayerId);
            setGameState(res.state);
          }}
          onStartGame={async () => {
            const res = await gameApi.startGame();
            setGameState(res.state);
          }}
          onSendChat={(channel: ChatChannel, body: string) => gameApi.sendChat(channel, body)}
          onLeave={handleLeave}
        />
      );
    }

    return (
      <GamePage
        state={gameState}
        connectionStatus={connectionStatus}
        onPause={async () => {
          const res = await gameApi.pauseGame(gameState.pause.pauseVersion);
          setGameState(res.state);
        }}
        onResume={async () => {
          const res = await gameApi.resumeGame(gameState.pause.pauseVersion);
          setGameState(res.state);
        }}
        onSubmitAction={async (promptId, targetId, message) => {
          const res = await gameApi.submitAction({ promptId, targetId, message });
          setGameState(res.state);
        }}
        onVote={async (targetId) => {
          const res = await gameApi.submitVote(targetId);
          setGameState(res.state);
        }}
        onSendChat={(channel, body) => gameApi.sendChat(channel, body)}
        onAdvance={async () => {
          const res = await gameApi.requestAdvance();
          setGameState(res.state);
        }}
        onRestart={async () => {
          const res = await gameApi.restartToLobby();
          setGameState(res.state);
        }}
        onEndMatch={async () => {
          const res = await gameApi.endGame();
          setGameState(res.state);
        }}
        onTransferHost={async (targetPlayerId) => {
          const res = await gameApi.transferHost(targetPlayerId);
          setGameState(res.state);
        }}
        onLeave={handleLeave}
        onSaveArchive={handleSaveArchive}
        isSignedIn={Boolean(authUser)}
      />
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
