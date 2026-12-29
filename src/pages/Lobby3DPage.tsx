import { useState } from 'react';
import {
  Bot,
  Check,
  Copy,
  Info,
  LogOut,
  Play,
  RefreshCw,
  Users,
} from 'lucide-react';
import type {
  BotProfile,
  ChatChannel,
  ClientGameState,
  RoomSettings,
} from '../../shared/types.ts';
import type { ConnectionStatus } from '../services/realtime.ts';
import { ChatPanel } from '../components/chat/ChatPanel.tsx';
import { PixelButton, PixelNotice, PixelPanel, StatusTag } from '../components/ui/PixelUI.tsx';

export function Lobby3DPage({
  state,
  connectionStatus,
  onRetryConnection,
  onToggleReady,
  onStartGame,
  onSendChat,
  onLeave,
}: {
  state: ClientGameState;
  connectionStatus: ConnectionStatus;
  onRetryConnection?: () => Promise<void>;
  onToggleReady: (ready: boolean) => Promise<void>;
  onUpdateSettings: (patch: Partial<RoomSettings>) => Promise<void>;
  onTransferHost: (playerId: string) => Promise<void>;
  onStartGame: () => Promise<void>;
  onSendChat: (channel: ChatChannel, body: string) => Promise<void>;
  onLeave: () => Promise<void>;
  onAddBot?: (profile: BotProfile) => Promise<void>;
  onFillBotsToMin?: (profile: BotProfile) => Promise<void>;
  onUpdateBotProfile?: (playerId: string, profile: BotProfile) => Promise<void>;
  onRemoveBot?: (playerId: string) => Promise<void>;
}) {
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isHost = Boolean(state.self?.isHost);
  const readyCount = state.players.filter((p) => p.isReady).length;
  const canStart =
    isHost &&
    state.players.length >= state.settings.minPlayers &&
    state.players.length <= state.settings.maxPlayers;

  const copyInvite = async () => {
    const invite = `${window.location.origin}/?room=${state.roomCode}`;
    try {
      await navigator.clipboard.writeText(invite);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const runAction = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update lobby.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      data-game-mode="3d"
      data-3d-placeholder="lobby"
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
          </div>

          <div className="flex items-center gap-2 shrink-0">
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
            <PixelButton variant="secondary" size="sm" onClick={() => void copyInvite()}>
              {copied ? <Check className="w-3.5 h-3.5 text-[#8ED0A6]" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
              <span className="hidden sm:inline">{copied ? 'Copied' : 'Copy Invite'}</span>
            </PixelButton>
            <PixelButton variant="ghost" size="sm" onClick={() => void onLeave()}>
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Leave</span>
            </PixelButton>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-safe md:px-8 py-5 space-y-5">
        {error && <PixelNotice tone="error">{error}</PixelNotice>}

        <PixelPanel tone="brass" className="p-5 sm:p-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-pixel text-[10px] sm:text-[11px] uppercase tracking-wider text-[#D7B273]">
              3D Mode Placeholder · Room Locked to 3D
            </p>
            <span className="font-mono text-xs text-[#A9A9B1] tabular-nums">
              {state.players.length}/{state.settings.maxPlayers} Guests · {readyCount} Ready
            </span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl text-[#F4ECDA]">
            3D Manor Lobby Not Yet Rendered
          </h1>
          <p className="text-sm text-[#A9A9B1] leading-relaxed">
            This room was created in authoritative 3D mode, which is locked for all guests and shared displays. The Three.js 3D manor stage, seated avatars, and host 3D lobby controls are scheduled for Stages 3–4 and are not implemented in this Stage 2 foundation shell.
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-1 text-xs font-mono text-[#E8D9B7]">
            <span>Range {state.settings.minPlayers}–{state.settings.maxPlayers}</span>
            <span aria-hidden="true">·</span>
            <span>Discussion {state.settings.discussionDurationSec}s</span>
            <span aria-hidden="true">·</span>
            <span>Night {state.settings.nightActionDurationSec}s</span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-2">
            {!state.isDisplayMode && state.self && (
              <PixelButton
                variant={state.self.isReady ? 'secondary' : 'primary'}
                size="md"
                disabled={busy}
                onClick={() => void runAction(() => onToggleReady(!state.self?.isReady))}
              >
                {state.self.isReady ? 'Ready (Tap to Unready)' : 'Mark Ready'}
              </PixelButton>
            )}

            {isHost && (
              <PixelButton
                variant="primary"
                size="md"
                disabled={busy || !canStart}
                onClick={() => void runAction(onStartGame)}
              >
                <Play className="w-4 h-4" aria-hidden="true" />
                <span>
                  {state.players.length < state.settings.minPlayers
                    ? `Need ${state.settings.minPlayers - state.players.length} More to Start`
                    : 'Start Match'}
                </span>
              </PixelButton>
            )}
          </div>
        </PixelPanel>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <PixelPanel tone="slate" className="lg:col-span-6 p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-[#D7B273]" aria-hidden="true" />
                <h2 className="font-display text-xl text-[#F4ECDA]">Seated Guests</h2>
              </div>
              <span className="font-mono text-xs text-[#A9A9B1] tabular-nums">
                {state.players.length} joined
              </span>
            </div>

            <div className="space-y-2 max-h-[320px] overflow-y-auto pr-1">
              {state.players.map((p) => (
                <div
                  key={p.id}
                  data-player-id={p.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-[2px] bg-[#17191F] border border-[#464652] text-sm"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-medium text-[#F4ECDA] truncate">{p.name}</span>
                    {p.isHost && <StatusTag tone="brass">Host</StatusTag>}
                    {p.isBot && (
                      <StatusTag tone="muted" icon={<Bot className="w-3 h-3" aria-hidden="true" />}>
                        Bot
                      </StatusTag>
                    )}
                  </div>
                  <StatusTag tone={p.isReady ? 'success' : 'muted'}>
                    {p.isReady ? 'Ready' : 'Waiting'}
                  </StatusTag>
                </div>
              ))}
            </div>

            <PixelNotice tone="info" icon={<Info className="w-4 h-4 shrink-0" aria-hidden="true" />}>
              Host settings editing and QA bot controls for 3D lobbies will open inside the Stage 3–4 3D HUD. Room mode remains locked to 3D.
            </PixelNotice>
          </PixelPanel>

          <div className="lg:col-span-6">
            <ChatPanel
              allowedChannels={state.allowedChatChannels}
              chat={state.chat}
              phase={state.phase}
              self={state.self}
              isPaused={state.pause.isPaused}
              isDisplayMode={state.isDisplayMode}
              onSend={onSendChat}
            />
          </div>
        </div>
      </main>
    </div>
  );
}

export default Lobby3DPage;
