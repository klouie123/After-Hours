import { useState } from 'react';
import { Copy, Check, LogOut, Play, Settings, MessageSquare, Users } from 'lucide-react';
import type { ChatChannel, ClientGameState, RoomSettings } from '../../shared/types.ts';
import type { ConnectionStatus } from '../services/realtime.ts';
import { PlayerListPanel } from '../components/player/PlayerListPanel.tsx';
import { HostSettingsPanel } from '../components/lobby/HostSettingsDrawer.tsx';
import { ChatPanel } from '../components/chat/ChatPanel.tsx';

export function LobbyPage({
  state,
  connectionStatus,
  onToggleReady,
  onUpdateSettings,
  onTransferHost,
  onStartGame,
  onSendChat,
  onLeave,
}: {
  state: ClientGameState;
  connectionStatus: ConnectionStatus;
  onToggleReady: (ready: boolean) => Promise<void>;
  onUpdateSettings: (patch: Partial<RoomSettings>) => Promise<void>;
  onTransferHost: (playerId: string) => Promise<void>;
  onStartGame: () => Promise<void>;
  onSendChat: (channel: ChatChannel, body: string) => Promise<void>;
  onLeave: () => Promise<void>;
}) {
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [tab, setTab] = useState<'players' | 'settings' | 'chat'>('players');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isHost = Boolean(state.self?.isHost);
  const canStart = isHost && state.players.length >= state.settings.minPlayers;

  const shareUrl = `${window.location.origin}/?room=${state.roomCode}`;

  const copyText = async (text: string, which: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(text);
      if (which === 'code') {
        setCopiedCode(true);
        setTimeout(() => setCopiedCode(false), 1800);
      } else {
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 1800);
      }
    } catch {
      // Fallback ignored gracefully
    }
  };

  const handleAction = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0A0A0C] text-[#F0EDE6] flex flex-col">
      {/* Compact Sticky Header */}
      <header className="sticky top-0 z-30 h-16 px-4 md:px-8 bg-[#0A0A0C]/90 backdrop-blur-md border-b border-white/8 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <span className="font-display text-lg md:text-2xl tracking-wider whitespace-nowrap shrink-0">
            AFTER HOURS
          </span>
          <span className="text-[#6F6B63]" aria-hidden="true">·</span>
          <span className="font-mono text-xs md:text-sm tracking-[0.18em] text-[#C9A45C] whitespace-nowrap">
            {state.roomCode}
          </span>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <span className="hidden sm:inline text-xs text-[#9B968B] capitalize">
            {connectionStatus}
          </span>
          <button
            type="button"
            onClick={onLeave}
            className="min-h-[38px] px-3 py-1.5 rounded-lg text-xs text-[#9B968B] hover:text-[#F0EDE6] flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Leave</span>
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 md:px-8 py-6 md:py-10 space-y-6">
        {/* Room invitation banner */}
        <section className="flex flex-col md:flex-row md:items-end justify-between gap-5 pb-6 border-b border-white/10">
          <div className="space-y-2">
            <p className="text-xs text-[#C9A45C] tracking-wide tabular-nums">
              Lobby · {state.players.length} of {state.settings.maxPlayers} guests seated
            </p>
            <h1 className="font-display text-3xl md:text-5xl text-[#F0EDE6] leading-tight">
              Room {state.roomCode}
            </h1>
            <p className="text-xs md:text-sm text-[#9B968B]">
              Minimum {state.settings.minPlayers} players required to begin. Every guest plays privately on their own device.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => copyText(state.roomCode, 'code')}
              className="min-h-[44px] px-4 py-2 rounded-lg bg-[#18181D] border border-white/10 text-xs font-medium text-[#F0EDE6] flex items-center gap-2 hover:border-[#C9A45C]/40 transition-colors whitespace-nowrap"
            >
              {copiedCode ? <Check className="w-3.5 h-3.5 text-[#C9A45C]" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedCode ? 'Code Copied' : 'Copy Code'}</span>
            </button>

            <button
              type="button"
              onClick={() => copyText(shareUrl, 'link')}
              className="min-h-[44px] px-4 py-2 rounded-lg bg-[#18181D] border border-white/10 text-xs font-medium text-[#F0EDE6] flex items-center gap-2 hover:border-[#C9A45C]/40 transition-colors whitespace-nowrap"
            >
              {copiedLink ? <Check className="w-3.5 h-3.5 text-[#C9A45C]" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedLink ? 'Link Copied' : 'Copy Invite Link'}</span>
            </button>

            {!state.isDisplayMode && !isHost && state.self && (
              <button
                type="button"
                disabled={busy}
                onClick={() => handleAction(() => onToggleReady(!state.self!.isReady))}
                className={`min-h-[44px] px-5 py-2 rounded-lg font-semibold text-xs transition-colors whitespace-nowrap ${
                  state.self.isReady
                    ? 'bg-[#202027] text-[#DFD0AE] border border-[#C9A45C]/40'
                    : 'bg-[#C9A45C] text-[#0A0A0C] hover:bg-[#DFD0AE]'
                }`}
              >
                {state.self.isReady ? 'Ready' : 'Mark Ready'}
              </button>
            )}

            {isHost && (
              <button
                type="button"
                disabled={!canStart || busy}
                onClick={() => handleAction(onStartGame)}
                className="min-h-[44px] px-6 py-2 rounded-lg bg-[#C9A45C] text-[#0A0A0C] font-semibold text-xs flex items-center gap-2 hover:bg-[#DFD0AE] disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Start Match</span>
              </button>
            )}
          </div>
        </section>

        {error && (
          <div className="px-4 py-3 rounded-xl bg-[#8B2635]/20 border border-[#8B2635]/50 text-xs text-[#F0EDE6]">
            {error}
          </div>
        )}

        {/* Mobile/Tablet segmented navigation */}
        <div className="flex lg:hidden items-center gap-1 p-1 bg-[#18181D] rounded-lg w-fit">
          {[
            { id: 'players' as const, label: `Guests (${state.players.length})`, icon: Users },
            { id: 'settings' as const, label: 'Settings', icon: Settings },
            { id: 'chat' as const, label: 'Chat', icon: MessageSquare },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  active ? 'bg-[#C9A45C]/20 text-[#DFD0AE]' : 'text-[#9B968B]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Desktop 2-column balanced layout, mobile tab switch */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className={`lg:col-span-7 space-y-6 ${tab === 'players' ? 'block' : 'hidden lg:block'}`}>
            <div className="space-y-3">
              <h2 className="font-display text-2xl text-[#F0EDE6]">Seated Guests</h2>
              <PlayerListPanel
                players={state.players}
                self={state.self}
                isLobby={true}
                canTransferHost={isHost}
                onTransferHost={(id) => handleAction(() => onTransferHost(id))}
              />
            </div>

            <div className="hidden lg:block">
              <HostSettingsPanel
                settings={state.settings}
                isHost={isHost}
                onUpdate={(patch) => handleAction(() => onUpdateSettings(patch))}
                saving={busy}
              />
            </div>
          </div>

          <div className={`lg:col-span-5 ${tab === 'settings' ? 'block lg:hidden' : 'hidden'}`}>
            <HostSettingsPanel
              settings={state.settings}
              isHost={isHost}
              onUpdate={(patch) => handleAction(() => onUpdateSettings(patch))}
              saving={busy}
            />
          </div>

          <div className={`lg:col-span-5 space-y-3 ${tab === 'chat' ? 'block' : 'hidden lg:block'}`}>
            <h2 className="font-display text-2xl text-[#F0EDE6]">Lobby Chat</h2>
            <ChatPanel
              allowedChannels={state.allowedChatChannels}
              chat={state.chat}
              phase={state.phase}
              self={state.self}
              isPaused={false}
              isDisplayMode={state.isDisplayMode}
              onSend={onSendChat}
            />
          </div>
        </div>
      </main>
    </div>
  );
}
