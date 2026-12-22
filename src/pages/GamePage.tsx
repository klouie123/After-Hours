import { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  EyeOff,
  MessageSquare,
  Users,
  Pause,
  RotateCcw,
  Bookmark,
  Check,
  SkipForward,
  LogOut,
  StopCircle,
  Bell,
} from 'lucide-react';
import type { ChatChannel, ClientGameState, GamePhase, TextSpeed } from '../../shared/types.ts';
import type { ConnectionStatus } from '../services/realtime.ts';
import { audioEngine } from '../services/audio.ts';
import { CinematicNarrator } from '../components/narrator/CinematicNarrator.tsx';
import { PrivateRoleCard } from '../components/roles/PrivateRoleCard.tsx';
import { NightActionPanel } from '../components/player/NightActionPanel.tsx';
import { VotingPanel } from '../components/voting/VotingPanel.tsx';
import { ChatPanel } from '../components/chat/ChatPanel.tsx';
import { PauseOverlay } from '../components/pause/PauseOverlay.tsx';
import { PlayerListPanel } from '../components/player/PlayerListPanel.tsx';
import { useServerCountdown } from '../components/shared/CountdownTimer.tsx';
import { SceneBackdrop } from '../components/shared/SceneBackdrop.tsx';

type GameTab = 'story' | 'role' | 'chat' | 'players';

const PHASE_LABELS: Record<GamePhase, string> = {
  LOBBY: 'Lobby',
  ROLE_ASSIGNMENT: 'Identity Assignment',
  NIGHT_INTRO: 'Nightfall',
  NIGHT_ACTIONS: 'Night',
  NIGHT_RESOLUTION: 'Resolving Night',
  MORNING_ANNOUNCEMENT: 'Dawn',
  DISCUSSION: 'Discussion',
  VOTING: 'Voting',
  EXECUTION: 'Verdict',
  VICTORY_CHECK: 'Evaluating',
  GAME_OVER: 'Match Concluded',
};

export function GamePage({
  state,
  connectionStatus,
  onPause,
  onResume,
  onSubmitAction,
  onVote,
  onSendChat,
  onAdvance,
  onRestart,
  onEndMatch,
  onTransferHost,
  onLeave,
  onSaveArchive,
  isSignedIn,
}: {
  state: ClientGameState;
  connectionStatus: ConnectionStatus;
  onPause: () => Promise<void>;
  onResume: () => Promise<void>;
  onSubmitAction: (promptId: string, targetId: string | null, message?: string) => Promise<void>;
  onVote: (targetId: string | null) => Promise<void>;
  onSendChat: (channel: ChatChannel, body: string) => Promise<void>;
  onAdvance: () => Promise<void>;
  onRestart: () => Promise<void>;
  onEndMatch: () => Promise<void>;
  onTransferHost: (playerId: string) => Promise<void>;
  onLeave: () => Promise<void>;
  onSaveArchive: () => Promise<boolean>;
  isSignedIn: boolean;
}) {
  const [activeTab, setActiveTab] = useState<GameTab>('story');
  // Privacy rule: ALWAYS concealed by default, and reset to false whenever navigating away!
  const [isRoleRevealed, setIsRoleRevealed] = useState(false);
  const [textSpeed, setTextSpeed] = useState<TextSpeed>(state.settings.narratorTextSpeed);
  const [muted, setMuted] = useState(!state.settings.audioEnabled);
  const [captionsEnabled, setCaptionsEnabled] = useState(state.settings.captionsEnabled);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [archivedSaved, setArchivedSaved] = useState(false);

  const prevPhaseRef = useRef<GamePhase>(state.phase);
  const prevPausedRef = useRef<boolean>(state.pause.isPaused);

  const remainingMs = useServerCountdown(
    state.phaseDeadlineAt,
    state.serverTime,
    state.pause.isPaused,
    state.pause.pausedRemainingMs,
    state.phase === 'VOTING'
  );

  // Neutral audio feedback on phase / pause changes (never role-specific!)
  useEffect(() => {
    audioEngine.setMuted(muted);
  }, [muted]);

  useEffect(() => {
    if (prevPausedRef.current !== state.pause.isPaused) {
      prevPausedRef.current = state.pause.isPaused;
      audioEngine.playPauseCue();
    } else if (prevPhaseRef.current !== state.phase) {
      prevPhaseRef.current = state.phase;
      if (state.phase === 'GAME_OVER' || state.phase === 'MORNING_ANNOUNCEMENT') {
        audioEngine.playRevealChord();
      } else {
        audioEngine.playNeutralTransition();
      }
    }
  }, [state.phase, state.pause.isPaused]);

  // Mandatory privacy rule: re-conceal role card whenever switching away from Role tab or backgrounding page
  const switchTab = (next: GameTab) => {
    if (next !== 'role') {
      setIsRoleRevealed(false);
    }
    setActiveTab(next);
  };

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) setIsRoleRevealed(false);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  const isHost = Boolean(state.self?.isHost);
  const canPause = !state.isDisplayMode && state.phase !== 'GAME_OVER' && !state.pause.isPaused;
  const aliveCount = state.players.filter((p) => p.isAlive).length;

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

  // --- Shared Display Mode (TV / Projector — strictly public!) ---
  if (state.isDisplayMode) {
    return (
      <div className="min-h-screen bg-[#0A0A0C] text-[#F0EDE6] flex flex-col p-6 md:p-10 gap-6">
        <header className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="font-display text-2xl tracking-wider">AFTER HOURS</span>
            <span className="text-[#6F6B63]">·</span>
            <span className="font-mono text-sm tracking-[0.18em] text-[#C9A45C]">
              {state.roomCode}
            </span>
          </div>
          <div className="flex items-center gap-4 text-xs text-[#9B968B]">
            <span className="tabular-nums">{aliveCount} living · {state.players.length} total</span>
            <button type="button" onClick={onLeave} className="hover:text-[#F0EDE6]">
              Exit Display
            </button>
          </div>
        </header>

        <main className="flex-1 flex flex-col justify-center max-w-6xl w-full mx-auto">
          {state.pause.isPaused ? (
            <PauseOverlay
              state={state}
              onResume={async () => {}}
              onSendChat={async () => {}}
              resuming={false}
            />
          ) : (
            <CinematicNarrator
              event={state.narrator}
              remainingMs={remainingMs}
              isPaused={state.pause.isPaused}
              textSpeed={textSpeed}
              onChangeTextSpeed={setTextSpeed}
              muted={muted}
              onToggleMute={() => setMuted((m) => !m)}
              captionsEnabled={captionsEnabled}
              onToggleCaptions={() => setCaptionsEnabled((c) => !c)}
              isDisplayMode={true}
              phaseLabel={PHASE_LABELS[state.phase]}
              dayNumber={state.dayNumber}
            />
          )}
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0A0A0C] text-[#F0EDE6] flex flex-col pb-20 lg:pb-8">
      {/* Compact Sticky Top Bar (<= 15% mobile height cap) */}
      <header className="sticky top-0 z-30 h-14 px-4 md:px-8 bg-[#0A0A0C]/90 backdrop-blur-md border-b border-white/8 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="font-display text-lg tracking-wider whitespace-nowrap shrink-0">
            AFTER HOURS
          </span>
          <span className="text-[#6F6B63] hidden sm:inline">·</span>
          <span className="text-xs text-[#DFD0AE] truncate hidden sm:inline">
            {PHASE_LABELS[state.phase]}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {connectionStatus !== 'connected' && (
            <span className="text-[11px] text-[#E06C7C] capitalize">{connectionStatus}</span>
          )}

          {canPause && (
            <button
              type="button"
              disabled={busy}
              onClick={() => runAction(onPause)}
              className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#18181D] border border-[#C9A45C]/35 text-[#DFD0AE] text-xs font-medium flex items-center gap-1.5 hover:bg-[#C9A45C]/15 transition-colors whitespace-nowrap"
            >
              <Pause className="w-3.5 h-3.5" />
              <span>Pause</span>
            </button>
          )}

          {isHost &&
            !state.pause.isPaused &&
            (state.phase === 'DISCUSSION' ||
              state.phase === 'ROLE_ASSIGNMENT' ||
              state.phase === 'MORNING_ANNOUNCEMENT') && (
              <button
                type="button"
                disabled={busy}
                onClick={() => runAction(onAdvance)}
                className="hidden sm:flex min-h-[38px] px-3 py-1.5 rounded-lg border border-white/15 text-[#CFCAC0] text-xs items-center gap-1 hover:text-[#F0EDE6] transition-colors whitespace-nowrap"
                title="Advance to next phase"
              >
                <SkipForward className="w-3.5 h-3.5" />
                <span>Next</span>
              </button>
            )}
        </div>
      </header>

      {/* Desktop horizontal rail (mobile uses fixed bottom thumb bar) */}
      <nav className="hidden lg:flex max-w-6xl w-full mx-auto px-8 pt-6 pb-2 items-center justify-between border-b border-white/8">
        <div className="flex items-center gap-1">
          {[
            { id: 'story' as const, label: 'Story', icon: BookOpen },
            { id: 'role' as const, label: 'My Role', icon: EyeOff },
            { id: 'chat' as const, label: 'Chat', icon: MessageSquare },
            { id: 'players' as const, label: `Players (${aliveCount}/${state.players.length})`, icon: Users },
          ].map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => switchTab(item.id)}
                className={`px-4 py-2.5 text-sm font-medium flex items-center gap-2 border-b-2 transition-colors whitespace-nowrap ${
                  active
                    ? 'border-[#C9A45C] text-[#F0EDE6]'
                    : 'border-transparent text-[#9B968B] hover:text-[#F0EDE6]'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-4 text-xs text-[#9B968B]">
          <span className="font-mono tracking-widest text-[#C9A45C]">{state.roomCode}</span>
          {state.self && !state.self.isAlive && (
            <span className="text-[#E06C7C]">Eliminated · Spectator</span>
          )}
        </div>
      </nav>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 md:px-8 py-5 md:py-7 space-y-6">
        {error && (
          <div className="px-4 py-3 rounded-xl bg-[#8B2635]/20 border border-[#8B2635]/50 text-xs text-[#F0EDE6]">
            {error}
          </div>
        )}

        {/* Eliminated notice banner */}
        {state.self && !state.self.isAlive && state.phase !== 'GAME_OVER' && activeTab === 'story' && (
          <div className="px-4 py-3 rounded-xl bg-[#18181D] border border-white/10 text-xs text-[#9B968B]">
            You have been eliminated and are now observing. Ghost chat is open in the Chat tab.
          </div>
        )}

        {/* STORY TAB */}
        {activeTab === 'story' && (
          <div className="space-y-6">
            {state.pause.isPaused ? (
              <PauseOverlay
                state={state}
                onResume={() => runAction(onResume)}
                onSendChat={onSendChat}
                resuming={busy}
              />
            ) : state.phase === 'GAME_OVER' && state.victory ? (
              <section className="relative overflow-hidden rounded-2xl border border-[#C9A45C]/30 bg-[#121216] p-6 md:p-10 space-y-8">
                <SceneBackdrop scene="game_over" overlayStrength="heavy" />

                <div className="relative z-10 space-y-3 max-w-2xl">
                  <p className="text-xs text-[#C9A45C] tracking-wide">
                    Match Concluded · {state.victory.totalDays} Days
                  </p>
                  <h1 className="font-display text-4xl md:text-6xl text-[#F0EDE6] leading-tight">
                    {state.victory.winningFaction === 'crew'
                      ? 'Crew Victory'
                      : state.victory.winningFaction === 'imposter'
                      ? 'Imposter Victory'
                      : 'Match Ended'}
                  </h1>
                  <p className="text-sm md:text-base text-[#CFCAC0] leading-relaxed">
                    {state.victory.reason}
                  </p>
                </div>

                {state.victory.independentWinners.length > 0 && (
                  <div className="relative z-10 pt-5 border-t border-white/10 space-y-2">
                    <p className="text-xs font-medium text-[#C9A45C]">Independent Objectives Fulfilled</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {state.victory.independentWinners.map((w) => (
                        <div key={w.playerId} className="p-3.5 rounded-xl bg-[#18181D]/90 border border-[#C9A45C]/25">
                          <p className="text-sm font-medium text-[#F0EDE6]">
                            {w.playerName} · {w.roleName}
                          </p>
                          <p className="text-xs text-[#9B968B] mt-0.5">{w.objective}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="relative z-10 pt-5 border-t border-white/10 space-y-3">
                  <p className="text-xs font-medium text-[#DFD0AE]">Full Roster Revealed</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {state.victory.fullRoster.map((entry) => (
                      <div
                        key={entry.playerId}
                        className="px-3.5 py-2.5 rounded-xl bg-[#18181D]/90 border border-white/8 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-sm text-[#F0EDE6] truncate">{entry.playerName}</p>
                          <p className="text-xs text-[#9B968B]">
                            {entry.roleName} · {entry.faction}
                          </p>
                        </div>
                        <span className={`text-xs shrink-0 ${entry.won ? 'text-[#C9A45C]' : 'text-[#6F6B63]'}`}>
                          {entry.won ? 'Won' : 'Lost'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="relative z-10 flex flex-wrap items-center gap-3 pt-2">
                  {isHost && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => runAction(onRestart)}
                      className="min-h-[48px] px-6 py-3 rounded-lg bg-[#C9A45C] text-[#0A0A0C] font-semibold text-sm flex items-center gap-2 hover:bg-[#DFD0AE] transition-colors whitespace-nowrap"
                    >
                      <RotateCcw className="w-4 h-4" />
                      <span>Return to Lobby</span>
                    </button>
                  )}

                  {isSignedIn && (
                    <button
                      type="button"
                      disabled={archivedSaved || busy}
                      onClick={async () => {
                        const ok = await onSaveArchive();
                        if (ok) setArchivedSaved(true);
                      }}
                      className="min-h-[48px] px-5 py-3 rounded-lg border border-white/15 text-[#F0EDE6] text-sm flex items-center gap-2 hover:border-[#C9A45C]/50 disabled:opacity-60 transition-colors whitespace-nowrap"
                    >
                      {archivedSaved ? <Check className="w-4 h-4 text-[#C9A45C]" /> : <Bookmark className="w-4 h-4" />}
                      <span>{archivedSaved ? 'Saved to Archive' : 'Save to Archive'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={onLeave}
                    className="min-h-[48px] px-5 py-3 rounded-lg text-[#9B968B] hover:text-[#F0EDE6] text-sm flex items-center gap-2 transition-colors whitespace-nowrap"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>Leave Room</span>
                  </button>
                </div>
              </section>
            ) : (
              <>
                <CinematicNarrator
                  event={state.narrator}
                  remainingMs={remainingMs}
                  isPaused={state.pause.isPaused}
                  textSpeed={textSpeed}
                  onChangeTextSpeed={setTextSpeed}
                  muted={muted}
                  onToggleMute={() => setMuted((m) => !m)}
                  captionsEnabled={captionsEnabled}
                  onToggleCaptions={() => setCaptionsEnabled((c) => !c)}
                  phaseLabel={PHASE_LABELS[state.phase]}
                  dayNumber={state.dayNumber}
                />

                {/* Private active night prompt — strictly rendered ONLY for the active actor */}
                {state.activePrompt && (
                  <NightActionPanel
                    prompt={state.activePrompt}
                    serverTime={state.serverTime}
                    isPaused={state.pause.isPaused}
                    submitting={busy}
                    onSubmit={(targetId, message) =>
                      runAction(() => onSubmitAction(state.activePrompt!.promptId, targetId, message))
                    }
                  />
                )}

                {/* Voting Panel */}
                {state.voteStatus && (state.phase === 'VOTING' || state.phase === 'EXECUTION') && (
                  <VotingPanel
                    players={state.players}
                    self={state.self}
                    voteStatus={state.voteStatus}
                    remainingMs={remainingMs}
                    isPaused={state.pause.isPaused}
                    submitting={busy}
                    onVote={(targetId) => runAction(() => onVote(targetId))}
                  />
                )}

                {/* Quick reminder to check role card during ROLE_ASSIGNMENT */}
                {state.phase === 'ROLE_ASSIGNMENT' && (
                  <div className="bg-[#18181D] border border-[#C9A45C]/30 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <p className="text-sm font-medium text-[#F0EDE6]">Your identity card is waiting</p>
                      <p className="text-xs text-[#9B968B]">
                        Open My Role privately and shield your phone before revealing.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => switchTab('role')}
                      className="min-h-[44px] px-5 py-2.5 rounded-lg bg-[#C9A45C] text-[#0A0A0C] font-semibold text-xs hover:bg-[#DFD0AE] transition-colors whitespace-nowrap"
                    >
                      Open My Role
                    </button>
                  </div>
                )}

                {/* Private results / investigation notes delivered to THIS player only */}
                {state.privateEvents.length > 0 && (
                  <section className="space-y-3 pt-2">
                    <div className="flex items-center gap-2 text-xs text-[#C9A45C]">
                      <Bell className="w-3.5 h-3.5" />
                      <span>Private Notes · Visible only to you</span>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {[...state.privateEvents].reverse().slice(0, 6).map((ev) => (
                        <div
                          key={ev.id}
                          className="p-4 rounded-xl bg-[#18181D] border border-white/10 space-y-1"
                        >
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium text-[#DFD0AE]">{ev.title}</span>
                            <span className="text-[#6F6B63]">Night {ev.nightNumber}</span>
                          </div>
                          <p className="text-sm text-[#CFCAC0] leading-relaxed">{ev.message}</p>
                        </div>
                      ))}
                    </div>
                  </section>
                )}
              </>
            )}
          </div>
        )}

        {/* ROLE TAB — Concealed by default every single visit */}
        {activeTab === 'role' && (
          <div className="max-w-lg mx-auto">
            {state.privateRole ? (
              <PrivateRoleCard
                role={state.privateRole}
                revealed={isRoleRevealed}
                onToggleReveal={setIsRoleRevealed}
              />
            ) : (
              <div className="bg-[#18181D] border border-white/10 rounded-2xl p-8 text-center">
                <p className="text-sm text-[#9B968B]">
                  No secret role is assigned yet.
                </p>
              </div>
            )}
          </div>
        )}

        {/* CHAT TAB */}
        {activeTab === 'chat' && (
          <div className="max-w-3xl mx-auto space-y-3">
            <h2 className="font-display text-2xl text-[#F0EDE6]">Room Channels</h2>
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
        )}

        {/* PLAYERS TAB */}
        {activeTab === 'players' && (
          <div className="max-w-3xl mx-auto space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-2xl text-[#F0EDE6]">
                Guests ({aliveCount} living · {state.players.length} total)
              </h2>
              {isHost && state.phase !== 'GAME_OVER' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => runAction(onEndMatch)}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg border border-[#8B2635]/50 text-[#E06C7C] text-xs flex items-center gap-1.5 hover:bg-[#8B2635]/15 transition-colors whitespace-nowrap"
                >
                  <StopCircle className="w-3.5 h-3.5" />
                  <span>End Match</span>
                </button>
              )}
            </div>

            <PlayerListPanel
              players={state.players}
              self={state.self}
              isLobby={false}
              canTransferHost={isHost}
              onTransferHost={(id) => runAction(() => onTransferHost(id))}
            />
          </div>
        )}
      </main>

      {/* Mobile Fixed Bottom Tab Bar (Thumb Zone) */}
      <nav
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-16 pb-safe bg-[#0A0A0C]/95 backdrop-blur-md border-t border-white/10 grid grid-cols-4 items-center"
        aria-label="Primary game navigation"
      >
        {[
          { id: 'story' as const, label: 'Story', icon: BookOpen },
          { id: 'role' as const, label: 'Role', icon: EyeOff },
          { id: 'chat' as const, label: 'Chat', icon: MessageSquare },
          { id: 'players' as const, label: 'Players', icon: Users },
        ].map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => switchTab(item.id)}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-1 transition-colors ${
                active ? 'text-[#C9A45C]' : 'text-[#9B968B]'
              }`}
            >
              <Icon className="w-5 h-5" strokeWidth={active ? 2 : 1.6} />
              <span className="text-[10px] font-medium tracking-tight">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
