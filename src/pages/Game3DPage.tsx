import { useState } from 'react';
import {
  Info,
  LogOut,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Square,
} from 'lucide-react';
import type {
  ChatChannel,
  ClientGameState,
  GamePhase,
} from '../../shared/types.ts';
import type { ConnectionStatus } from '../services/realtime.ts';
import { formatDuration, useServerCountdown } from '../components/shared/CountdownTimer.tsx';
import { PixelButton, PixelNotice, PixelPanel, StatusTag } from '../components/ui/PixelUI.tsx';

const PHASE_LABELS: Record<GamePhase, string> = {
  LOBBY: 'Gathering Lobby',
  ROLE_ASSIGNMENT: 'Dealing Roles',
  ROLE_BRIEFING: 'Role Briefing',
  NIGHT_INTRO: 'Nightfall',
  NIGHT_ACTIONS: 'Silent Night',
  NIGHT_RESOLUTION: 'Resolving Night',
  MORNING_ANNOUNCEMENT: 'Dawn Report',
  DISCUSSION: 'Discussion',
  VOTING: 'Secret Vote',
  EXECUTION: 'Verdict',
  VICTORY_CHECK: 'Checking Fate',
  GAME_OVER: 'Final Curtain',
};

export function Game3DPage({
  state,
  connectionStatus,
  onRetryConnection,
  onPhaseDeadlineExpired,
  onPause,
  onResume,
  onRestart,
  onEndMatch,
  onLeave,
}: {
  state: ClientGameState;
  connectionStatus: ConnectionStatus;
  onRetryConnection?: () => Promise<void>;
  onPhaseDeadlineExpired?: (deadlineAt: number, expiredPhase: ClientGameState['phase']) => void;
  onPause: () => Promise<void>;
  onResume: () => Promise<void>;
  onSubmitAction: (
    promptId: string,
    targetId: string | null,
    message?: string,
    skip?: boolean
  ) => Promise<void>;
  onVote: (targetId: string | null) => Promise<void>;
  onBriefingReady: () => Promise<void>;
  onSendChat: (channel: ChatChannel, body: string) => Promise<void>;
  onAdvance: () => Promise<void>;
  onRestart: () => Promise<void>;
  onEndMatch: () => Promise<void>;
  onTransferHost: (targetPlayerId: string) => Promise<void>;
  onLeave: () => Promise<void>;
  onSaveArchive?: () => Promise<boolean>;
  isSignedIn?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const remainingMs = useServerCountdown(
    state.phaseDeadlineAt,
    state.serverTime,
    state.pause.isPaused,
    state.pause.pausedRemainingMs,
    false,
    (deadlineAt) => onPhaseDeadlineExpired?.(deadlineAt, state.phase)
  );

  const isHost = Boolean(!state.isDisplayMode && state.self?.isHost);
  const aliveCount = state.players.filter((p) => p.isAlive).length;
  const canPause = !state.isDisplayMode && state.phase !== 'GAME_OVER' && !state.pause.isPaused;
  const canResume = !state.isDisplayMode && state.pause.isPaused && state.pause.canResume;

  const runAction = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete action.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      data-game-mode="3d"
      data-3d-placeholder="game"
      className="min-h-[100dvh] bg-[#17191F] text-[#E8D9B7] flex flex-col"
    >
      <header className="shrink-0 bg-[#101217]/95 border-b-2 border-[#3C3D48] pt-safe px-safe md:px-8">
        <div className="h-14 max-w-6xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="font-pixel text-xs sm:text-sm font-bold tracking-wider text-[#F4ECDA] whitespace-nowrap">
              AFTER HOURS
            </span>
            <span className="text-[#94949F]" aria-hidden="true">/</span>
            <span className="font-mono text-xs sm:text-sm font-semibold tracking-[0.18em] text-[#D7B273] whitespace-nowrap">
              {state.roomCode}
            </span>
            <StatusTag tone="brass">3D Preview Shell</StatusTag>
            {state.isDisplayMode && <StatusTag tone="info">Shared Display</StatusTag>}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {remainingMs !== null && (
              <span className="font-mono text-xs font-semibold tabular-nums px-2 py-1 rounded-[2px] bg-[#17191F] border border-[#464652] text-[#F4ECDA]">
                {state.pause.isPaused ? `${formatDuration(remainingMs)} held` : formatDuration(remainingMs)}
              </span>
            )}
            {connectionStatus !== 'connected' && (
              <button
                type="button"
                onClick={() => void onRetryConnection?.()}
                className="min-h-[38px] px-2.5 rounded-[2px] border-2 border-[#8F353B] bg-[#3B2226] text-xs font-mono text-[#EE8C93] flex items-center gap-1 capitalize"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{connectionStatus}</span>
              </button>
            )}
            <PixelButton variant="ghost" size="sm" onClick={() => void onLeave()}>
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{state.isDisplayMode ? 'Exit Display' : 'Leave'}</span>
            </PixelButton>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-safe md:px-8 py-6 space-y-5">
        {error && <PixelNotice tone="error">{error}</PixelNotice>}

        <PixelPanel tone="brass" className="p-5 sm:p-7 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-pixel text-[10px] sm:text-[11px] uppercase tracking-wider text-[#D7B273]">
              Day {state.dayNumber} · {PHASE_LABELS[state.phase]}
            </p>
            <span className="font-mono text-xs text-[#A9A9B1] tabular-nums">
              {aliveCount} living · {state.players.length} total
            </span>
          </div>

          <h1 className="font-display text-2xl sm:text-4xl text-[#F4ECDA]">
            3D Match Renderer Pending (Stage 3–4)
          </h1>

          <p className="text-sm text-[#A9A9B1] leading-relaxed">
            This session is running authoritatively in 3D mode with strict server privacy preserved. Interactive 3D scene rendering, role card overlays, silent night ability targeting, voting ballots, and in-match chat HUD overlays are not yet implemented in this Stage 2 placeholder.
          </p>

          <PixelNotice tone="info" icon={<Info className="w-4 h-4 shrink-0" aria-hidden="true" />}>
            No secret role identities, night targets, or private chats are rendered in this placeholder shell.
          </PixelNotice>

          <div className="p-4 rounded-[2px] bg-[#17191F] border border-[#464652] space-y-1.5">
            <p className="font-pixel text-[10px] uppercase tracking-wider text-[#D7B273]">
              Public Narrator Feed · {state.narrator.title}
            </p>
            {state.narrator.lines.map((line, idx) => (
              <p key={idx} className="text-sm text-[#E8D9B7] leading-relaxed">
                {line}
              </p>
            ))}
          </div>

          {state.phase === 'GAME_OVER' && state.victory && (
            <div className="p-4 rounded-[2px] bg-[#202229] border border-[#B58A4A] space-y-1">
              <p className="font-pixel text-[10px] uppercase tracking-wider text-[#D7B273]">
                Match Outcome · {state.victory.winningFaction.toUpperCase()}
              </p>
              <p className="text-sm text-[#F4ECDA]">{state.victory.reason}</p>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5 pt-2">
            {canPause && (
              <PixelButton
                variant="secondary"
                size="md"
                disabled={busy}
                onClick={() => void runAction(onPause)}
              >
                <Pause className="w-4 h-4" aria-hidden="true" />
                <span>Pause Match</span>
              </PixelButton>
            )}

            {canResume && (
              <PixelButton
                variant="primary"
                size="md"
                disabled={busy}
                onClick={() => void runAction(onResume)}
              >
                <Play className="w-4 h-4" aria-hidden="true" />
                <span>Resume Match</span>
              </PixelButton>
            )}

            {isHost && state.phase !== 'GAME_OVER' && (
              <PixelButton
                variant="danger"
                size="md"
                disabled={busy}
                onClick={() => void runAction(onEndMatch)}
              >
                <Square className="w-4 h-4" aria-hidden="true" />
                <span>End Match</span>
              </PixelButton>
            )}

            {isHost && (
              <PixelButton
                variant="secondary"
                size="md"
                disabled={busy}
                onClick={() => void runAction(onRestart)}
              >
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                <span>Return to 3D Lobby</span>
              </PixelButton>
            )}
          </div>
        </PixelPanel>
      </main>
    </div>
  );
}

export default Game3DPage;
