import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  Copy,
  Info,
  LogOut,
  MessageSquare,
  Play,
  RefreshCw,
  Settings,
  Users,
} from 'lucide-react';
import type {
  BotDifficulty,
  BotLanguage,
  BotPersonality,
  BotProfile,
  ChatChannel,
  ClientGameState,
  RoleId,
  RoomSettings,
} from '../../shared/types.ts';
import {
  DEFAULT_BOT_DIFFICULTY,
  DEFAULT_BOT_LANGUAGE,
  DEFAULT_BOT_PERSONALITY,
} from '../../shared/botConfig.ts';
import type { ConnectionStatus } from '../services/realtime.ts';
import { audioEngine } from '../services/audio.ts';
import {
  getBalancedRoleCounts,
  ROLE_REGISTRY,
  summarizeRoleComposition,
} from '../../game/roles/roleRegistry.ts';
import { buildPublicManorSceneInput } from '../3d/sceneInput.ts';
import type { ManorEngineStatusInfo } from '../3d/types.ts';
import {
  GothicManorCanvas,
  type MovementHandlerRegistrar,
} from '../components/three/GothicManorCanvas.tsx';
import { VirtualJoystick } from '../components/three/VirtualJoystick.tsx';
import { LandscapeOrientationGate } from '../components/three/LandscapeOrientationGate.tsx';
import { useHumanMovement, type SendMovementInputFn } from '../hooks/useHumanMovement.ts';
import { isMovementAllowedInPhase } from '../../shared/manorMovement.ts';
import { PlayerListPanel } from '../components/player/PlayerListPanel.tsx';
import { HostSettingsPanel } from '../components/lobby/HostSettingsDrawer.tsx';
import { BotGuestsPanel } from '../components/lobby/BotGuestsPanel.tsx';
import { ChatPanel } from '../components/chat/ChatPanel.tsx';
import { PixelButton, PixelDivider, PixelNotice, PixelPanel, StatusTag } from '../components/ui/PixelUI.tsx';

function GuestRoomInfoCard3D({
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
    <PixelPanel tone="slate" className="p-4 sm:p-5 space-y-4 bg-[#292A31]/88">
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

export function Lobby3DPage({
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
  onUpdateBotConfig,
  onUpdateBotLanguage,
  onUpdateBotProfile,
  onRemoveBot,
  registerMovementHandler,
  onSendMovementInput,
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
  onAddBot?: (config: {
    profile?: BotProfile;
    difficulty?: BotDifficulty;
    personality?: BotPersonality;
  }) => Promise<void>;
  onFillBotsToMin?: (config: {
    profile?: BotProfile;
    difficulty?: BotDifficulty;
    personality?: BotPersonality;
  }) => Promise<void>;
  onUpdateBotConfig?: (
    playerId: string,
    patch: { profile?: BotProfile; difficulty?: BotDifficulty; personality?: BotPersonality }
  ) => Promise<void>;
  onUpdateBotLanguage?: (language: BotLanguage) => Promise<void>;
  onUpdateBotProfile?: (playerId: string, profile: BotProfile) => Promise<void>;
  onRemoveBot?: (playerId: string) => Promise<void>;
  registerMovementHandler?: MovementHandlerRegistrar;
  onSendMovementInput?: SendMovementInputFn;
}) {
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [tab, setTab] = useState<'players' | 'settings' | 'chat'>('players');
  const [botDifficulty, setBotDifficulty] = useState<BotDifficulty>(DEFAULT_BOT_DIFFICULTY);
  const [botPersonality, setBotPersonality] = useState<BotPersonality>(DEFAULT_BOT_PERSONALITY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rendererStatus, setRendererStatus] = useState<ManorEngineStatusInfo>({ status: 'idle' });
  const botLanguage: BotLanguage = state.hostBotConfig?.language ?? DEFAULT_BOT_LANGUAGE;

  useEffect(() => {
    audioEngine.setMuted(!state.settings.audioEnabled);
  }, [state.settings.audioEnabled]);

  useEffect(() => {
    audioEngine.applyPhaseAtmosphere('LOBBY', false);
    audioEngine.syncAmbienceIfUnlocked();
  }, []);

  useEffect(() => {
    const unlockOnGesture = () => {
      if (audioEngine.isGestureUnlockPending() || !audioEngine.hasActiveAmbience()) {
        audioEngine.unlock();
      }
    };
    window.addEventListener('pointerdown', unlockOnGesture, { passive: true });
    window.addEventListener('touchend', unlockOnGesture, { passive: true });
    window.addEventListener('click', unlockOnGesture, { passive: true });
    window.addEventListener('keydown', unlockOnGesture, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlockOnGesture);
      window.removeEventListener('touchend', unlockOnGesture);
      window.removeEventListener('click', unlockOnGesture);
      window.removeEventListener('keydown', unlockOnGesture);
    };
  }, []);

  useEffect(() => {
    const onVisibility = () => {
      audioEngine.setDocumentHidden(document.hidden);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  useEffect(() => {
    return () => {
      audioEngine.stopVoice();
      audioEngine.stopAmbience();
      audioEngine.clearPendingCues();
      audioEngine.setDocumentHidden(false);
    };
  }, []);

  useEffect(() => {
    audioEngine.setMuted(!state.settings.audioEnabled);
    audioEngine.playNarratorEvent(state.narrator);
  }, [state.narrator.id, state.settings.audioEnabled]);

  const sceneInput = useMemo(() => buildPublicManorSceneInput(state), [
    state.roomCode,
    state.phase,
    state.dayNumber,
    state.pause.isPaused,
    state.isDisplayMode,
    state.self?.id,
    state.players,
  ]);

  const movementActive = Boolean(
    !state.isDisplayMode &&
      state.self &&
      state.self.isAlive &&
      !state.pause.isPaused &&
      isMovementAllowedInPhase(state.phase)
  );
  const { setJoystickVector, getIntentVector } = useHumanMovement({
    enabled: movementActive,
    onSendInput: onSendMovementInput,
  });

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
        window.setTimeout(() => setCopiedCode(false), 1800);
      } else {
        setCopiedLink(true);
        window.setTimeout(() => setCopiedLink(false), 1800);
      }
    } catch {
      // Clipboard API unavailable in non-secure / headless contexts
    }
  };

  const handleAction = async (fn: () => Promise<void>) => {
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

  const showWebglFallback =
    rendererStatus.status === 'unavailable' || rendererStatus.status === 'context_lost';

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
    <div
      data-game-mode="3d"
      data-3d-stage="4"
      className="relative h-[100dvh] md:h-auto md:min-h-[100dvh] overflow-hidden md:overflow-visible bg-transparent text-[#E8D9B7] flex flex-col pb-safe"
    >
      <GothicManorCanvas
        sceneInput={sceneInput}
        onStatusChange={setRendererStatus}
        registerMovementHandler={registerMovementHandler}
        getMovementIntent={getIntentVector}
      />
      <LandscapeOrientationGate />
      <VirtualJoystick active={movementActive} onMove={setJoystickVector} />

      <header className="relative shrink-0 md:sticky top-0 z-30 pt-safe px-safe md:px-6 lg:px-8 bg-[#101217]/88 border-b-2 border-[#3C3D48]">
        <div className="h-12 md:h-16 max-w-7xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <span className="font-pixel text-xs sm:text-sm md:text-base font-bold tracking-wider text-[#E8D9B7] whitespace-nowrap shrink-0">
              AFTER HOURS
            </span>
            <span className="text-[#94949F]" aria-hidden="true">/</span>
            <span className="font-mono text-xs sm:text-sm font-semibold tracking-[0.18em] text-[#D7B273] whitespace-nowrap">
              {state.roomCode}
            </span>
            <StatusTag tone="brass">3D Manor</StatusTag>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {connectionStatus !== 'connected' ? (
              <button
                type="button"
                onClick={() => void onRetryConnection?.()}
                className="min-h-[40px] sm:min-h-[38px] px-2.5 rounded-[2px] border-2 border-[#8F353B] bg-[#3B2226] text-xs font-mono text-[#EE8C93] flex items-center gap-1.5 capitalize hover:bg-[#4c2b30] whitespace-nowrap"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${connectionStatus === 'reconnecting' ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span className="hidden sm:inline">{connectionStatus}</span>
              </button>
            ) : (
              <StatusTag tone="success" className="hidden sm:inline-flex">
                Connected
              </StatusTag>
            )}
            <PixelButton variant="ghost" size="sm" onClick={() => void onLeave()} className="whitespace-nowrap">
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Leave</span>
            </PixelButton>
          </div>
        </div>
      </header>

      <main className="relative z-10 flex-1 min-h-0 flex flex-col md:block max-w-7xl w-full mx-auto px-safe md:px-6 lg:px-8 py-2.5 md:py-7 gap-2.5 md:space-y-5 overflow-hidden md:overflow-visible">
        {showWebglFallback && (
          <div className="shrink-0">
            <PixelNotice
              tone="brass"
              icon={<AlertTriangle className="w-4 h-4 shrink-0 text-[#D7B273]" aria-hidden="true" />}
            >
              3D scene unavailable ({rendererStatus.reason ?? 'WebGL unavailable'}). All lobby controls, host settings, bots, and chat remain fully active.
            </PixelNotice>
          </div>
        )}

        {/* Compact Room Invitation & Primary CTA Banner */}
        <PixelPanel tone="brass" className="shrink-0 p-3 sm:p-4 md:p-6 space-y-2.5 md:space-y-4 bg-[#292A31]/86">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-2.5 md:gap-5">
            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                <span className="font-pixel text-[10px] md:text-[11px] uppercase tracking-wider text-[#D7B273]">
                  {isHost ? 'Host Lobby · 3D Chamber' : 'Waiting Lobby · 3D Chamber'}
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

              <h1 className="hidden md:block font-display text-4xl lg:text-5xl text-[#F4ECDA] leading-tight">
                3D Manor Council Lobby <span className="font-mono tracking-[0.12em] text-[#D7B273]">{state.roomCode}</span>
              </h1>

              <p className="hidden md:block text-sm text-[#A9A9B1] leading-relaxed max-w-2xl">
                Start anytime between{' '}
                <span className="font-mono text-[#F4ECDA] tabular-nums">{state.settings.minPlayers}</span> and{' '}
                <span className="font-mono text-[#F4ECDA] tabular-nums">{state.settings.maxPlayers}</span>{' '}
                players — roles auto-balance around the 3D council table when the match begins.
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
                onClick={() => void copyText(state.roomCode, 'code')}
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
                onClick={() => void copyText(shareUrl, 'link')}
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
                  onClick={() => void handleAction(() => onToggleReady(!state.self!.isReady))}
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
                  onClick={() => void handleAction(onStartGame)}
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

        {/* Mobile segmented navigation scoped by Host vs Guest permission */}
        <div
          className="flex md:hidden shrink-0 items-center gap-1 p-1 bg-[#101217]/90 border-2 border-[#464652] rounded-[2px] w-full overflow-x-auto"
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

        {/* Fixed-height internal-scroll workspace on mobile; balanced 12-column grid on desktop */}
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

              {/* Host-only Bot Guests Management */}
              {isHost && !state.isDisplayMode && onAddBot && onFillBotsToMin && (
                <BotGuestsPanel
                  playerCount={state.players.length}
                  minPlayers={state.settings.minPlayers}
                  maxPlayers={state.settings.maxPlayers}
                  busy={busy}
                  difficulty={botDifficulty}
                  personality={botPersonality}
                  language={botLanguage}
                  onDifficultyChange={setBotDifficulty}
                  onPersonalityChange={setBotPersonality}
                  onLanguageChange={(lang) => {
                    if (onUpdateBotLanguage) {
                      void handleAction(() => onUpdateBotLanguage(lang));
                    }
                  }}
                  onAddBot={() =>
                    void handleAction(() =>
                      onAddBot({ difficulty: botDifficulty, personality: botPersonality })
                    )
                  }
                  onFillBotsToMin={() =>
                    void handleAction(() =>
                      onFillBotsToMin({ difficulty: botDifficulty, personality: botPersonality })
                    )
                  }
                  panelClassName="bg-[#17191F]/88"
                />
              )}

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
                  hostBotConfig={isHost ? state.hostBotConfig : undefined}
                  onUpdateBotConfig={
                    isHost && onUpdateBotConfig
                      ? (id, patch) => handleAction(() => onUpdateBotConfig(id, patch))
                      : undefined
                  }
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
                <GuestRoomInfoCard3D settings={state.settings} playerCount={state.players.length} />
              )}
            </div>
          </div>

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
              <GuestRoomInfoCard3D settings={state.settings} playerCount={state.players.length} />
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

export default Lobby3DPage;
