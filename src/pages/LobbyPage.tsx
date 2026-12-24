import { useEffect, useState } from 'react';
import { Copy, Check, LogOut, Play, Settings, MessageSquare, Users, RefreshCw, Bot, UserPlus } from 'lucide-react';
import type { BotProfile, ChatChannel, ClientGameState, RoomSettings } from '../../shared/types.ts';
import type { ConnectionStatus } from '../services/realtime.ts';
import { audioEngine } from '../services/audio.ts';
import { PlayerListPanel } from '../components/player/PlayerListPanel.tsx';
import { HostSettingsPanel } from '../components/lobby/HostSettingsDrawer.tsx';
import { ChatPanel } from '../components/chat/ChatPanel.tsx';

export function LobbyPage({
  state,
  connectionStatus,
  onRetryConnection,
  onToggleReady,
  onUpdateSettings,
  onTransferHost,
  onStartGame,
  onSendChat,
  onLeave,
  onAddBot,
  onFillBotsToMin,
  onUpdateBotProfile,
  onRemoveBot,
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
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [tab, setTab] = useState<'players' | 'settings' | 'chat'>('players');
  const [botProfile, setBotProfile] = useState<BotProfile>('random');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    audioEngine.setMuted(!state.settings.audioEnabled);
  }, [state.settings.audioEnabled]);

  useEffect(() => {
    const unlockOnce = () => {
      audioEngine.unlock();
    };
    window.addEventListener('pointerdown', unlockOnce, { once: true, passive: true });
    return () => window.removeEventListener('pointerdown', unlockOnce);
  }, []);

  useEffect(() => {
    // Play lobby_welcome at most once per unique event ID using the existing audio engine.
    audioEngine.playNarratorEvent(state.narrator);
  }, [state.narrator.id]);

  const isHost = Boolean(state.self?.isHost);
  const canStart =
    isHost &&
    state.players.length >= state.settings.minPlayers &&
    state.players.length <= state.settings.maxPlayers;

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
    <div className="min-h-[100dvh] bg-[#0A0A0C] text-[#F0EDE6] flex flex-col pb-safe">
      {/* Compact Sticky Header with Safe Area */}
      <header className="sticky top-0 z-30 pt-safe px-safe md:px-6 lg:px-8 bg-[#0A0A0C]/92 backdrop-blur-md border-b border-white/8">
        <div className="h-14 md:h-16 max-w-7xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <span className="font-display text-lg md:text-2xl tracking-wider whitespace-nowrap shrink-0">
              AFTER HOURS
            </span>
            <span className="text-[#6F6B63]" aria-hidden="true">·</span>
            <span className="font-mono text-xs md:text-sm tracking-[0.18em] text-[#C9A45C] whitespace-nowrap">
              {state.roomCode}
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {connectionStatus !== 'connected' ? (
              <button
                type="button"
                onClick={() => onRetryConnection?.()}
                className="min-h-[34px] px-2.5 rounded-md border border-[#E06C7C]/40 text-[11px] text-[#E06C7C] flex items-center gap-1 capitalize hover:bg-[#E06C7C]/10 whitespace-nowrap"
              >
                <RefreshCw className={`w-3 h-3 ${connectionStatus === 'reconnecting' ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">{connectionStatus}</span>
              </button>
            ) : (
              <span className="hidden sm:inline text-xs text-[#9B968B] capitalize">
                {connectionStatus}
              </span>
            )}
            <button
              type="button"
              onClick={onLeave}
              className="min-h-[38px] px-2.5 sm:px-3 py-1.5 rounded-lg text-xs text-[#9B968B] hover:text-[#F0EDE6] flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Leave</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-safe md:px-6 lg:px-8 py-5 md:py-8 space-y-6">
        {/* Room invitation banner */}
        <section className="flex flex-col md:flex-row md:items-end justify-between gap-5 pb-5 border-b border-white/10">
          <div className="space-y-1.5 min-w-0">
            <p className="text-xs text-[#C9A45C] tracking-wide tabular-nums">
              Lobby · {state.players.length} of {state.settings.maxPlayers} guests seated
            </p>
            <h1 className="font-display text-3xl sm:text-4xl lg:text-5xl text-[#F0EDE6] leading-tight">
              Room {state.roomCode}
            </h1>
            <p className="text-xs md:text-sm text-[#9B968B]">
              Start anytime between{' '}
              <span className="text-[#CFCAC0] tabular-nums">{state.settings.minPlayers}</span> and{' '}
              <span className="text-[#CFCAC0] tabular-nums">{state.settings.maxPlayers}</span>{' '}
              players — roles auto-balance from the actual seated count when the match begins.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
            <button
              type="button"
              onClick={() => copyText(state.roomCode, 'code')}
              className="min-h-[44px] px-3.5 sm:px-4 py-2 rounded-lg bg-[#18181D] border border-white/10 text-xs font-medium text-[#F0EDE6] flex items-center gap-2 hover:border-[#C9A45C]/40 transition-colors whitespace-nowrap"
            >
              {copiedCode ? <Check className="w-3.5 h-3.5 text-[#C9A45C]" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedCode ? 'Code Copied' : 'Copy Code'}</span>
            </button>

            <button
              type="button"
              onClick={() => copyText(shareUrl, 'link')}
              className="min-h-[44px] px-3.5 sm:px-4 py-2 rounded-lg bg-[#18181D] border border-white/10 text-xs font-medium text-[#F0EDE6] flex items-center gap-2 hover:border-[#C9A45C]/40 transition-colors whitespace-nowrap"
            >
              {copiedLink ? <Check className="w-3.5 h-3.5 text-[#C9A45C]" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedLink ? 'Link Copied' : 'Invite Link'}</span>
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
                className="min-h-[44px] px-5 sm:px-6 py-2 rounded-lg bg-[#C9A45C] text-[#0A0A0C] font-semibold text-xs flex items-center gap-2 hover:bg-[#DFD0AE] disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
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

        {/* Mobile segmented navigation (full-width scrollable to prevent 320px overflow) */}
        <div className="flex md:hidden items-center gap-1 p-1 bg-[#18181D] rounded-xl w-full overflow-x-auto">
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
                className={`flex-1 flex items-center justify-center gap-1.5 px-3 py-2 min-h-[42px] text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  active ? 'bg-[#C9A45C]/20 text-[#DFD0AE]' : 'text-[#9B968B]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Balanced 2-column layout on Tablet (md) and Desktop (lg+) */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-5 lg:gap-7 items-start">
          <div className={`md:col-span-7 space-y-6 min-w-0 ${tab === 'players' ? 'block' : 'hidden md:block'}`}>
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-2xl text-[#F0EDE6]">Seated Guests</h2>
                {state.isQaBotMatch && (
                  <span className="text-xs text-[#9B968B]">
                    QA room · excluded from archives &amp; stats
                  </span>
                )}
              </div>

              {isHost && !state.isDisplayMode && onAddBot && onFillBotsToMin && (
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#18181D] border border-white/8">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-[#DFD0AE]">
                      <Bot className="w-3.5 h-3.5 text-[#C9A45C]" aria-hidden="true" />
                      <span>QA Bot Players</span>
                    </div>
                    <p className="text-[11px] text-[#9B968B]">
                      Bot matches are QA-only and cannot be archived or counted toward player stats.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <select
                      aria-label="Default bot profile"
                      disabled={busy}
                      value={botProfile}
                      onChange={(e) => setBotProfile(e.target.value as BotProfile)}
                      className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[#121216] border border-white/10 text-xs text-[#F0EDE6] focus:border-[#C9A45C]/50 focus:outline-none disabled:opacity-50"
                    >
                      <option value="random">Random</option>
                      <option value="defensive">Defensive</option>
                      <option value="aggressive">Aggressive</option>
                    </select>
                    <button
                      type="button"
                      disabled={busy || state.players.length >= state.settings.maxPlayers}
                      onClick={() => handleAction(() => onAddBot(botProfile))}
                      className="min-h-[38px] px-3 py-1.5 rounded-lg border border-white/12 text-xs text-[#F0EDE6] hover:border-[#C9A45C]/45 flex items-center gap-1.5 disabled:opacity-40 transition-colors whitespace-nowrap"
                    >
                      <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Add Bot</span>
                    </button>
                    {state.players.length < state.settings.minPlayers && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleAction(() => onFillBotsToMin(botProfile))}
                        className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#C9A45C]/15 border border-[#C9A45C]/35 text-xs text-[#DFD0AE] hover:bg-[#C9A45C]/25 disabled:opacity-40 transition-colors whitespace-nowrap"
                      >
                        Fill to {Math.min(state.settings.minPlayers, state.settings.maxPlayers)}
                      </button>
                    )}
                  </div>
                </div>
              )}

              <PlayerListPanel
                players={state.players}
                self={state.self}
                isLobby={true}
                canTransferHost={isHost}
                onTransferHost={(id) => handleAction(() => onTransferHost(id))}
                canManageBots={isHost && !state.isDisplayMode}
                onUpdateBotProfile={
                  onUpdateBotProfile
                    ? (id, profile) => handleAction(() => onUpdateBotProfile(id, profile))
                    : undefined
                }
                onRemoveBot={
                  onRemoveBot ? (id) => handleAction(() => onRemoveBot(id)) : undefined
                }
                busy={busy}
              />
            </div>

            <div className="hidden md:block">
              <HostSettingsPanel
                settings={state.settings}
                playerCount={state.players.length}
                isHost={isHost}
                onUpdate={(patch) => handleAction(() => onUpdateSettings(patch))}
                saving={busy}
              />
            </div>
          </div>

          <div className={`md:hidden ${tab === 'settings' ? 'block' : 'hidden'}`}>
            <HostSettingsPanel
              settings={state.settings}
              playerCount={state.players.length}
              isHost={isHost}
              onUpdate={(patch) => handleAction(() => onUpdateSettings(patch))}
              saving={busy}
            />
          </div>

          <div className={`md:col-span-5 md:sticky md:top-[5.25rem] space-y-3 min-w-0 ${tab === 'chat' ? 'block' : 'hidden md:block'}`}>
            <h2 className="font-display text-2xl text-[#F0EDE6]">Lobby Chat</h2>
            <ChatPanel
              allowedChannels={state.allowedChatChannels}
              chat={state.chat}
              phase={state.phase}
              self={state.self}
              isPaused={false}
              isDisplayMode={state.isDisplayMode}
              onSend={onSendChat}
              fillHeight
            />
          </div>
        </div>
      </main>
    </div>
  );
}
