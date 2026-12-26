import { useEffect, useState } from 'react';
import {
  Copy,
  Check,
  LogOut,
  Play,
  Settings,
  Info,
  MessageSquare,
  Users,
  RefreshCw,
  Bot,
  UserPlus,
  AlertCircle,
} from 'lucide-react';
import type { BotProfile, ChatChannel, ClientGameState, RoleId, RoomSettings } from '../../shared/types.ts';
import type { ConnectionStatus } from '../services/realtime.ts';
import { audioEngine } from '../services/audio.ts';
import {
  getBalancedRoleCounts,
  ROLE_REGISTRY,
  summarizeRoleComposition,
} from '../../game/roles/roleRegistry.ts';
import { PlayerListPanel } from '../components/player/PlayerListPanel.tsx';
import { HostSettingsPanel } from '../components/lobby/HostSettingsDrawer.tsx';
import { ChatPanel } from '../components/chat/ChatPanel.tsx';
import { PixelButton, PixelDivider, PixelNotice, PixelPanel, StatusTag } from '../components/ui/PixelUI.tsx';

function GuestRoomInfoCard({
  settings,
  playerCount,
}: {
  settings: RoomSettings;
  playerCount: number;
}) {
  const effectiveCount = Math.max(settings.minPlayers, Math.min(settings.maxPlayers, playerCount));
  const previewCounts = getBalancedRoleCounts(effectiveCount);
  const summary = summarizeRoleComposition(previewCounts);

  return (
    <PixelPanel tone="slate" className="p-4 sm:p-5 space-y-4">
      <div className="space-y-1">
        <p className="font-pixel text-[11px] uppercase tracking-wider text-[#D7B273]">
          Room Information
        </p>
        <h3 className="font-display text-2xl text-[#F4ECDA]">Match Overview</h3>
        <p className="text-xs text-[#A9A9B1] leading-relaxed">
          Managed by the room host. Roles balance automatically from seated guests on start.
        </p>
      </div>

      <div className="grid grid-cols-3 gap-2 text-xs">
        <div className="p-2.5 rounded-[2px] bg-[#17191F] border border-[#464652]">
          <p className="font-pixel text-[9px] uppercase text-[#A9A9B1]">Players</p>
          <p className="font-mono text-sm text-[#F4ECDA] tabular-nums mt-0.5">
            {settings.minPlayers}–{settings.maxPlayers}
          </p>
        </div>
        <div className="p-2.5 rounded-[2px] bg-[#17191F] border border-[#464652]">
          <p className="font-pixel text-[9px] uppercase text-[#A9A9B1]">Discussion</p>
          <p className="font-mono text-sm text-[#D7B273] tabular-nums mt-0.5">
            {settings.discussionDurationSec}s
          </p>
        </div>
        <div className="p-2.5 rounded-[2px] bg-[#17191F] border border-[#464652]">
          <p className="font-pixel text-[9px] uppercase text-[#A9A9B1]">Night</p>
          <p className="font-mono text-sm text-[#D7B273] tabular-nums mt-0.5">
            {settings.nightActionDurationSec}s
          </p>
        </div>
      </div>

      <div className="p-3 bg-[#17191F] border border-[#464652] rounded-[2px] space-y-1.5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[#E8D9B7]">
          <span className="font-mono tabular-nums">
            Role Mix ({effectiveCount} guests)
          </span>
          <span className="font-mono text-[11px] text-[#D7B273] tabular-nums">
            {summary.crew} Crew · {summary.imposter} Imposter{summary.imposter === 1 ? '' : 's'}
            {summary.independent > 0 ? ` · ${summary.independent} Indep` : ''}
          </span>
        </div>
        <p className="text-[#A9A9B1] leading-relaxed">
          {Object.entries(previewCounts)
            .filter(([, count]) => (count ?? 0) > 0)
            .map(([roleId, count]) => `${count}× ${ROLE_REGISTRY[roleId as RoleId]?.name ?? roleId}`)
            .join(' · ')}
        </p>
      </div>

      <PixelDivider />

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
        {[
          { label: 'Reveal role on elimination', val: settings.revealRoleOnElimination },
          { label: 'Tie votes spare all', val: settings.tieEliminatesNobody },
          { label: 'Private Imposter chat', val: settings.imposterChatEnabled },
          { label: 'Crew Instinct Cards', val: settings.allowInstinctCards },
        ].map((rule) => (
          <div
            key={rule.label}
            className="flex items-center justify-between gap-2 px-3 py-2 rounded-[2px] bg-[#17191F] border border-[#464652]"
          >
            <span className="text-[#E8D9B7]">{rule.label}</span>
            <StatusTag tone={rule.val ? 'success' : 'muted'} className="shrink-0">
              {rule.val ? 'On' : 'Off'}
            </StatusTag>
          </div>
        ))}
      </div>
    </PixelPanel>
  );
}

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
  const neededToStart = Math.max(0, state.settings.minPlayers - state.players.length);
  const canStart =
    isHost &&
    state.players.length >= state.settings.minPlayers &&
    state.players.length <= state.settings.maxPlayers;

  const seatedPct = Math.min(
    100,
    Math.round((state.players.length / Math.max(1, state.settings.minPlayers)) * 100)
  );
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const shareUrl = `${origin}/?room=${state.roomCode}`;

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

  const mobileTabs = isHost
    ? ([
        { id: 'players' as const, label: `Guests (${state.players.length})`, icon: Users },
        { id: 'settings' as const, label: 'Host Settings', icon: Settings },
        { id: 'chat' as const, label: 'Chat', icon: MessageSquare },
      ] as const)
    : ([
        { id: 'players' as const, label: `Guests (${state.players.length})`, icon: Users },
        { id: 'settings' as const, label: 'Room Info', icon: Info },
        { id: 'chat' as const, label: 'Chat', icon: MessageSquare },
      ] as const);

  return (
    <div className="h-[100dvh] md:h-auto md:min-h-[100dvh] overflow-hidden md:overflow-visible bg-[#17191F] text-[#E8D9B7] flex flex-col pb-safe">
      {/* Compact Sticky Header with Safe Area */}
      <header className="shrink-0 md:sticky top-0 z-30 pt-safe px-safe md:px-6 lg:px-8 bg-[#101217]/95 border-b-2 border-[#3C3D48]">
        <div className="h-12 md:h-16 max-w-7xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <span className="font-pixel text-xs sm:text-sm md:text-base font-bold tracking-wider text-[#E8D9B7] whitespace-nowrap shrink-0">
              AFTER HOURS
            </span>
            <span className="text-[#94949F]" aria-hidden="true">/</span>
            <span className="font-mono text-xs sm:text-sm font-semibold tracking-[0.18em] text-[#D7B273] whitespace-nowrap">
              {state.roomCode}
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {connectionStatus !== 'connected' ? (
              <button
                type="button"
                onClick={() => onRetryConnection?.()}
                className="min-h-[40px] sm:min-h-[38px] px-2.5 rounded-[2px] border-2 border-[#8F353B] bg-[#3B2226] text-xs font-mono text-[#EE8C93] flex items-center gap-1.5 capitalize hover:bg-[#4c2b30] whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${connectionStatus === 'reconnecting' ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span className="hidden sm:inline">{connectionStatus}</span>
              </button>
            ) : (
              <StatusTag tone="success" className="hidden sm:inline-flex">
                Connected
              </StatusTag>
            )}
            <PixelButton variant="ghost" size="sm" onClick={onLeave} className="whitespace-nowrap">
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Leave</span>
            </PixelButton>
          </div>
        </div>
      </header>

      <main className="flex-1 min-h-0 flex flex-col md:block max-w-7xl w-full mx-auto px-safe md:px-6 lg:px-8 py-2.5 md:py-7 gap-2.5 md:space-y-5 overflow-hidden md:overflow-visible">
        {/* Compact Room Invitation & Primary CTA Banner */}
        <PixelPanel tone="brass" className="shrink-0 p-3 sm:p-4 md:p-6 space-y-2.5 md:space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-2.5 md:gap-5">
            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <span className="font-pixel text-[10px] md:text-[11px] uppercase tracking-wider text-[#D7B273]">
                    {isHost ? 'Host Lobby' : 'Waiting Lobby'}
                  </span>
                  <span className="text-[#94949F]" aria-hidden="true">·</span>
                  <span className="font-mono text-xs text-[#E8D9B7] tabular-nums">
                    {state.players.length}/{state.settings.maxPlayers} seated
                  </span>
                  {neededToStart > 0 ? (
                    <StatusTag tone="brass">Need {neededToStart} more</StatusTag>
                  ) : (
                    <StatusTag tone="success">Ready to start</StatusTag>
                  )}
                </div>
              </div>

              <h1 className="hidden md:block font-display text-4xl lg:text-5xl text-[#F4ECDA] leading-tight">
                Room <span className="font-mono tracking-[0.12em] text-[#D7B273]">{state.roomCode}</span>
              </h1>

              <p className="hidden md:block text-sm text-[#A9A9B1] leading-relaxed max-w-2xl">
                Start anytime between{' '}
                <span className="font-mono text-[#F4ECDA] tabular-nums">{state.settings.minPlayers}</span> and{' '}
                <span className="font-mono text-[#F4ECDA] tabular-nums">{state.settings.maxPlayers}</span>{' '}
                players — roles auto-balance from the actual seated count when the match begins.
              </p>

              {/* Stepped guest-readiness bar */}
              <div className="pt-0.5 max-w-sm space-y-1">
                <div className="flex items-center justify-between font-mono text-[10px] md:text-[11px] text-[#A9A9B1] tabular-nums">
                  <span>Seated toward minimum</span>
                  <span>
                    {Math.min(state.players.length, state.settings.minPlayers)} / {state.settings.minPlayers}
                  </span>
                </div>
                <div
                  className="h-2 bg-[#17191F] border border-[#464652] rounded-[2px] overflow-hidden"
                  role="progressbar"
                  aria-valuenow={state.players.length}
                  aria-valuemin={0}
                  aria-valuemax={state.settings.minPlayers}
                  aria-label="Seated players toward minimum"
                >
                  <div
                    className={`h-full transition-all duration-300 ${
                      neededToStart === 0 ? 'bg-[#5F9E78]' : 'bg-[#B58A4A]'
                    }`}
                    style={{ width: `${seatedPct}%` }}
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2.5 shrink-0">
              <PixelButton
                variant="secondary"
                size="sm"
                onClick={() => copyText(state.roomCode, 'code')}
                className="whitespace-nowrap md:min-h-[44px] md:px-4"
              >
                {copiedCode ? (
                  <Check className="w-3.5 h-3.5 text-[#8ED0A6]" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-[#D7B273]" aria-hidden="true" />
                )}
                <span>{copiedCode ? 'Copied' : 'Code'}</span>
              </PixelButton>

              <PixelButton
                variant="secondary"
                size="sm"
                onClick={() => copyText(shareUrl, 'link')}
                className="whitespace-nowrap md:min-h-[44px] md:px-4"
              >
                {copiedLink ? (
                  <Check className="w-3.5 h-3.5 text-[#8ED0A6]" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-[#D7B273]" aria-hidden="true" />
                )}
                <span>{copiedLink ? 'Link Copied' : 'Invite'}</span>
              </PixelButton>

              {!state.isDisplayMode && !isHost && state.self && (
                <PixelButton
                  variant={state.self.isReady ? 'secondary' : 'primary'}
                  size="sm"
                  disabled={busy}
                  onClick={() => handleAction(() => onToggleReady(!state.self!.isReady))}
                  className="whitespace-nowrap ml-auto md:ml-0 md:min-h-[44px] md:px-5"
                >
                  {state.self.isReady ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#8ED0A6]" aria-hidden="true" />
                      <span>Ready</span>
                    </>
                  ) : (
                    <span>Mark Ready</span>
                  )}
                </PixelButton>
              )}

              {isHost && (
                <PixelButton
                  variant="primary"
                  size="sm"
                  disabled={!canStart || busy}
                  onClick={() => handleAction(onStartGame)}
                  className="whitespace-nowrap ml-auto md:ml-0 md:min-h-[44px] md:px-5"
                >
                  <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                  <span>Start Match</span>
                </PixelButton>
              )}
            </div>
          </div>
        </PixelPanel>

        {error && (
          <div className="shrink-0">
            <PixelNotice tone="error" icon={<AlertCircle className="w-4 h-4 text-[#EE8C93]" aria-hidden="true" />}>
              {error}
            </PixelNotice>
          </div>
        )}

        {/* Mobile segmented navigation (strictly scoped by Host vs Guest permission!) */}
        <div
          className="flex md:hidden shrink-0 items-center gap-1 p-1 bg-[#101217] border-2 border-[#464652] rounded-[2px] w-full overflow-x-auto"
          role="tablist"
          aria-label="Lobby sections"
        >
          {mobileTabs.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(item.id)}
                className={`flex-1 flex items-center justify-center gap-1.5 px-2.5 py-2 min-h-[42px] font-pixel text-[9px] sm:text-[10px] uppercase rounded-[2px] border-2 transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#3A3022] border-[#B58A4A] text-[#F4ECDA]'
                    : 'border-transparent text-[#A9A9B1] hover:text-[#F4ECDA]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Fixed-height internal-scroll workspace on mobile; preserved 2-column grid on desktop */}
        <div className="flex-1 min-h-0 flex flex-col md:grid md:grid-cols-12 md:gap-5 lg:gap-7 md:items-start overflow-hidden md:overflow-visible">
          <div
            className={`md:col-span-7 min-w-0 ${
              tab === 'players'
                ? 'flex-1 min-h-0 flex flex-col overflow-hidden md:block md:overflow-visible md:space-y-5'
                : 'hidden md:block md:space-y-5'
            }`}
          >
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden md:block md:overflow-visible space-y-2.5 md:space-y-3">
              <div className="shrink-0 flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-xl md:text-2xl text-[#F4ECDA]">Seated Guests</h2>
                {state.isQaBotMatch && (
                  <StatusTag tone="brass">QA room · no archive</StatusTag>
                )}
              </div>

              {/* Host-only QA Bot Management */}
              {isHost && !state.isDisplayMode && onAddBot && onFillBotsToMin && (
                <PixelPanel tone="deep" className="shrink-0 p-2.5 sm:p-4 flex flex-wrap items-center justify-between gap-2.5">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-1.5 font-pixel text-[10px] uppercase tracking-wider text-[#D7B273]">
                      <Bot className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>QA Bot Players</span>
                    </div>
                    <p className="text-[11px] sm:text-xs text-[#A9A9B1] hidden sm:block">
                      Bot matches are QA-only and cannot be archived or counted toward player stats.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 shrink-0">
                    <select
                      aria-label="Default bot profile"
                      disabled={busy}
                      value={botProfile}
                      onChange={(e) => setBotProfile(e.target.value as BotProfile)}
                      className="min-h-[40px] sm:min-h-[38px] px-2 py-1 rounded-[2px] bg-[#17191F] border-2 border-[#464652] text-xs text-[#F4ECDA] focus:border-[#D7B273] disabled:opacity-50"
                    >
                      <option value="random">Random</option>
                      <option value="defensive">Defensive</option>
                      <option value="aggressive">Aggressive</option>
                    </select>
                    <PixelButton
                      variant="secondary"
                      size="sm"
                      disabled={busy || state.players.length >= state.settings.maxPlayers}
                      onClick={() => handleAction(() => onAddBot(botProfile))}
                      className="whitespace-nowrap"
                    >
                      <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Add Bot</span>
                    </PixelButton>
                    {state.players.length < state.settings.minPlayers && (
                      <PixelButton
                        variant="primary"
                        size="sm"
                        disabled={busy}
                        onClick={() => handleAction(() => onFillBotsToMin(botProfile))}
                        className="whitespace-nowrap"
                      >
                        Fill to {Math.min(state.settings.minPlayers, state.settings.maxPlayers)}
                      </PixelButton>
                    )}
                  </div>
                </PixelPanel>
              )}

              {/* Large player rosters (up to 20) scroll internally inside fixed shell */}
              <div
                data-lobby-roster-scroll="true"
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain md:max-h-[440px] pr-0.5"
              >
                <PlayerListPanel
                  players={state.players}
                  self={state.self}
                  isLobby={true}
                  canTransferHost={isHost}
                  onTransferHost={(id) => handleAction(() => onTransferHost(id))}
                  canManageBots={isHost && !state.isDisplayMode}
                  onUpdateBotProfile={
                    isHost && onUpdateBotProfile
                      ? (id, profile) => handleAction(() => onUpdateBotProfile(id, profile))
                      : undefined
                  }
                  onRemoveBot={
                    isHost && onRemoveBot ? (id) => handleAction(() => onRemoveBot(id)) : undefined
                  }
                  busy={busy}
                />
              </div>
            </div>

            {/* Desktop Settings / Read-Only Guest Room Info */}
            <div className="hidden md:block">
              {isHost ? (
                <HostSettingsPanel
                  settings={state.settings}
                  playerCount={state.players.length}
                  isHost={true}
                  onUpdate={(patch) => handleAction(() => onUpdateSettings(patch))}
                  saving={busy}
                />
              ) : (
                <GuestRoomInfoCard settings={state.settings} playerCount={state.players.length} />
              )}
            </div>
          </div>

          {/* Mobile Host Settings vs Read-Only Guest Room Info tab */}
          <div
            className={`md:hidden ${
              tab === 'settings'
                ? 'flex-1 min-h-0 overflow-y-auto overscroll-contain pr-0.5'
                : 'hidden'
            }`}
          >
            {isHost ? (
              <HostSettingsPanel
                settings={state.settings}
                playerCount={state.players.length}
                isHost={true}
                onUpdate={(patch) => handleAction(() => onUpdateSettings(patch))}
                saving={busy}
              />
            ) : (
              <GuestRoomInfoCard settings={state.settings} playerCount={state.players.length} />
            )}
          </div>

          <div
            className={`md:col-span-5 md:sticky md:top-[5.25rem] min-w-0 ${
              tab === 'chat'
                ? 'flex-1 min-h-0 flex flex-col overflow-hidden gap-2 md:block md:space-y-3'
                : 'hidden md:block md:space-y-3'
            }`}
          >
            <h2 className="hidden md:block font-display text-2xl text-[#F4ECDA]">Lobby Chat</h2>
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden md:block">
              <ChatPanel
                allowedChannels={state.allowedChatChannels}
                chat={state.chat}
                phase={state.phase}
                self={state.self}
                isPaused={false}
                isDisplayMode={state.isDisplayMode}
                onSend={onSendChat}
                compact
                fillHeight
              />
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
