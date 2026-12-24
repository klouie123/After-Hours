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
  RefreshCw,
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

type MobileTab = 'story' | 'role' | 'chat' | 'players';
type SidePanelTab = 'chat' | 'players' | 'role';

const PHASE_LABELS: Record<GamePhase, string> = {
  LOBBY: 'Lobby',
  ROLE_ASSIGNMENT: 'Identity Assignment',
  ROLE_BRIEFING: 'Role Briefing',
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
  onRetryConnection,
  onPhaseDeadlineExpired,
  onPause,
  onResume,
  onSubmitAction,
  onVote,
  onBriefingReady,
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
  onRetryConnection?: () => Promise<void>;
  onPhaseDeadlineExpired?: (deadlineAt: number, phase: GamePhase) => void;
  onPause: () => Promise<void>;
  onResume: () => Promise<void>;
  onSubmitAction: (
    promptId: string,
    targetId: string | null,
    message?: string,
    skip?: boolean
  ) => Promise<void>;
  onVote: (targetId: string | null) => Promise<void>;
  onBriefingReady?: () => Promise<void>;
  onSendChat: (channel: ChatChannel, body: string) => Promise<void>;
  onAdvance: () => Promise<void>;
  onRestart: () => Promise<void>;
  onEndMatch: () => Promise<void>;
  onTransferHost: (playerId: string) => Promise<void>;
  onLeave: () => Promise<void>;
  onSaveArchive: () => Promise<boolean>;
  isSignedIn: boolean;
}) {
  const [mobileTab, setMobileTab] = useState<MobileTab>('story');
  const [sideTab, setSideTab] = useState<SidePanelTab>('chat');
  // Privacy rule: ALWAYS concealed by default, and reset to false whenever navigating away!
  const [isRoleRevealed, setIsRoleRevealed] = useState(false);
  const [textSpeed, setTextSpeed] = useState<TextSpeed>(state.settings.narratorTextSpeed);
  const [muted, setMuted] = useState(!state.settings.audioEnabled);
  const [captionsEnabled, setCaptionsEnabled] = useState(state.settings.captionsEnabled);
  const [busyScopes, setBusyScopes] = useState<ReadonlySet<string>>(() => new Set());
  const [error, setError] = useState<string | null>(null);
  const [archivedSaved, setArchivedSaved] = useState(false);

  const prevPhaseRef = useRef<GamePhase>(state.phase);
  const prevPausedRef = useRef<boolean>(state.pause.isPaused);
  const prevPromptIdRef = useRef<string | null>(state.activePrompt?.promptId ?? null);
  const seededHistoryRef = useRef(false);

  // Seed historical narrator event IDs once on mount/reconnect so past lines never replay audio.
  useEffect(() => {
    if (seededHistoryRef.current) return;
    seededHistoryRef.current = true;
    const prior = state.narratorHistory.filter((ev) => ev.id !== state.narrator.id);
    audioEngine.seedPlayedEvents(prior);
  }, [state.narratorHistory, state.narrator.id]);

  const remainingMs = useServerCountdown(
    state.phaseDeadlineAt,
    state.serverTime,
    state.pause.isPaused,
    state.pause.pausedRemainingMs,
    state.phase === 'NIGHT_ACTIONS' || state.phase === 'DISCUSSION',
    (expiredAt) => {
      onPhaseDeadlineExpired?.(expiredAt, state.phase);
    }
  );

  // Neutral audio feedback & adaptive atmosphere on phase / pause changes (never role-specific!)
  useEffect(() => {
    audioEngine.setMuted(muted);
  }, [muted]);

  useEffect(() => {
    const unlockOnce = () => {
      audioEngine.unlock();
    };
    window.addEventListener('pointerdown', unlockOnce, { once: true, passive: true });
    return () => window.removeEventListener('pointerdown', unlockOnce);
  }, []);

  useEffect(() => {
    audioEngine.applyPhaseAtmosphere(state.phase, state.pause.isPaused);
  }, [state.phase, state.pause.isPaused]);

  useEffect(() => {
    if (prevPausedRef.current !== state.pause.isPaused) {
      prevPausedRef.current = state.pause.isPaused;
      audioEngine.playPauseCue();
    } else if (prevPhaseRef.current !== state.phase) {
      prevPhaseRef.current = state.phase;
      if (state.phase === 'GAME_OVER' || state.phase === 'MORNING_ANNOUNCEMENT') {
        audioEngine.playRevealChord();
      } else if (state.phase === 'EXECUTION') {
        audioEngine.playExecutionImpact();
      } else {
        audioEngine.playNeutralTransition();
      }
      // Gently bring mobile players back to Story when VOTING or ROLE_BRIEFING opens (unless typing)
      if (state.phase === 'VOTING' || state.phase === 'ROLE_BRIEFING') {
        const activeEl = document.activeElement;
        const isTyping =
          activeEl instanceof HTMLInputElement || activeEl instanceof HTMLTextAreaElement;
        if (!isTyping) {
          setIsRoleRevealed(false);
          setMobileTab('story');
        }
      }
    }
  }, [state.phase, state.pause.isPaused]);

  useEffect(() => {
    const nextPromptId = state.activePrompt && !state.activePrompt.submitted
      ? state.activePrompt.promptId
      : null;
    if (nextPromptId && nextPromptId !== prevPromptIdRef.current) {
      const activeEl = document.activeElement;
      const isTyping =
        activeEl instanceof HTMLInputElement || activeEl instanceof HTMLTextAreaElement;
      if (!isTyping) {
        setMobileTab('story');
      }
    }
    prevPromptIdRef.current = nextPromptId;
  }, [state.activePrompt]);

  // Mandatory privacy rule: re-conceal role card whenever switching away from Role view or backgrounding page
  const switchMobileTab = (next: MobileTab) => {
    if (next !== 'role') setIsRoleRevealed(false);
    setMobileTab(next);
  };

  const switchSideTab = (next: SidePanelTab) => {
    if (next !== 'role') setIsRoleRevealed(false);
    setSideTab(next);
  };

  const openRoleView = () => {
    setMobileTab('role');
    setSideTab('role');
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

  const inFlightActionsRef = useRef<Set<string>>(new Set());
  const isBusy = (scope: string): boolean => busyScopes.has(scope);
  const runAction = async (scope: string, fn: () => Promise<void>): Promise<boolean> => {
    if (inFlightActionsRef.current.has(scope)) return false;
    inFlightActionsRef.current.add(scope);
    setBusyScopes(new Set(inFlightActionsRef.current));
    setError(null);
    try {
      await fn();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete action.');
      return false;
    } finally {
      inFlightActionsRef.current.delete(scope);
      setBusyScopes(new Set(inFlightActionsRef.current));
    }
  };

  // --- Shared Display Mode (TV / Laptop / Tablet / Phone — strictly public!) ---
  if (state.isDisplayMode) {
    return (
      <div className="min-h-[100dvh] bg-[#0A0A0C] text-[#F0EDE6] flex flex-col pt-safe pb-safe px-safe py-4 md:p-8 lg:p-10 gap-5">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <span className="font-display text-xl sm:text-2xl tracking-wider whitespace-nowrap">
              AFTER HOURS
            </span>
            <span className="text-[#6F6B63]">·</span>
            <span className="font-mono text-xs sm:text-sm tracking-[0.18em] text-[#C9A45C]">
              {state.roomCode}
            </span>
          </div>
          <div className="flex items-center gap-3 sm:gap-4 text-xs text-[#9B968B]">
            {connectionStatus !== 'connected' && (
              <button
                type="button"
                onClick={() => onRetryConnection?.()}
                className="text-[#E06C7C] flex items-center gap-1 capitalize hover:text-[#F0EDE6]"
              >
                <RefreshCw className="w-3 h-3" />
                <span>{connectionStatus}</span>
              </button>
            )}
            <span className="tabular-nums whitespace-nowrap">
              {aliveCount} living · {state.players.length} total
            </span>
            <button
              type="button"
              onClick={onLeave}
              className="min-h-[38px] px-2.5 rounded-lg border border-white/10 hover:text-[#F0EDE6] hover:border-white/25 transition-colors whitespace-nowrap"
            >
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

  // Reusable center stage content (Narrator + Active Night Prompt + Voting + Victory + Private Notes)
  const storyStage = (
    <div className="space-y-5 md:space-y-6">
      {state.self && !state.self.isAlive && state.phase !== 'GAME_OVER' && (
        <div className="px-4 py-3 rounded-xl bg-[#18181D] border border-white/10 text-xs text-[#9B968B]">
          You have been eliminated and are now observing. Ghost chat is open in Chat.
        </div>
      )}

      {state.pause.isPaused ? (
        <PauseOverlay
          state={state}
          onResume={async () => {
            await runAction('resume', onResume);
          }}
          onSendChat={onSendChat}
          resuming={isBusy('resume')}
        />
      ) : state.phase === 'GAME_OVER' && state.victory ? (
        <section className="relative overflow-hidden rounded-2xl border border-[#C9A45C]/30 bg-[#121216] p-5 sm:p-8 lg:p-10 space-y-7">
          <SceneBackdrop scene="game_over" overlayStrength="heavy" />

          <div className="relative z-10 space-y-3 max-w-2xl">
            <p className="text-xs text-[#C9A45C] tracking-wide">
              Match Concluded · {state.victory.totalDays} Days
            </p>
            <h1 className="font-display text-3xl sm:text-5xl lg:text-6xl text-[#F0EDE6] leading-tight">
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
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5">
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
                disabled={isBusy('restart')}
                onClick={() => runAction('restart', onRestart)}
                className="min-h-[48px] px-6 py-3 rounded-lg bg-[#C9A45C] text-[#0A0A0C] font-semibold text-sm flex items-center gap-2 hover:bg-[#DFD0AE] transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Return to Lobby</span>
              </button>
            )}

            {isSignedIn && state.isQaBotMatch ? (
              <span className="text-xs text-[#9B968B]">
                QA bot match · excluded from archives and stats
              </span>
            ) : isSignedIn ? (
              <button
                type="button"
                disabled={archivedSaved || isBusy('archive')}
                onClick={async () => {
                  const ok = await onSaveArchive();
                  if (ok) setArchivedSaved(true);
                }}
                className="min-h-[48px] px-5 py-3 rounded-lg border border-white/15 text-[#F0EDE6] text-sm flex items-center gap-2 hover:border-[#C9A45C]/50 disabled:opacity-60 transition-colors whitespace-nowrap"
              >
                {archivedSaved ? <Check className="w-4 h-4 text-[#C9A45C]" /> : <Bookmark className="w-4 h-4" />}
                <span>{archivedSaved ? 'Saved to Archive' : 'Save to Archive'}</span>
              </button>
            ) : null}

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
          {state.activePrompt && (() => {
            const activePrompt = state.activePrompt;
            return (
              <NightActionPanel
                key={activePrompt.promptId}
                prompt={activePrompt}
                serverTime={state.serverTime}
                isPaused={state.pause.isPaused}
                sharedRemainingMs={remainingMs}
                submitting={isBusy('nightAction')}
                onSubmit={(targetId, message, skip) =>
                  runAction('nightAction', () =>
                    onSubmitAction(activePrompt.promptId, targetId, message, skip)
                  )
                }
              />
            );
          })()}

          {/* Voting Panel */}
          {state.voteStatus && (state.phase === 'VOTING' || state.phase === 'EXECUTION') && (
            <VotingPanel
              players={state.players}
              self={state.self}
              voteStatus={state.voteStatus}
              remainingMs={remainingMs}
              isPaused={state.pause.isPaused}
              submitting={isBusy('vote')}
              onVote={(targetId) => runAction('vote', () => onVote(targetId))}
              imposterAllies={
                !state.isDisplayMode &&
                state.self?.isAlive &&
                state.privateRole?.faction === 'imposter' &&
                Array.isArray(state.privateRole.fellowImposters)
                  ? state.privateRole.fellowImposters.map((ally) => ({
                      id: ally.id,
                      roleName: ally.roleName,
                    }))
                  : undefined
              }
            />
          )}

          {/* Dedicated ROLE_BRIEFING view: desktop inline (no flip needed), mobile sealed flip card */}
          {state.phase === 'ROLE_BRIEFING' && state.privateRole && (() => {
            const eligibleHumans = state.players.filter((p) => p.isAlive && !p.isBot);
            const readyCount = eligibleHumans.filter((p) => p.briefingReady || p.isReady).length;
            const myReady = Boolean(state.self?.briefingReady || state.self?.isReady);
            return (
              <section className="space-y-4">
                <div className="bg-[#18181D] border border-[#C9A45C]/35 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-[#F0EDE6]">
                      Private Role Briefing · {readyCount} of {eligibleHumans.length} guests ready
                    </p>
                    <p className="text-xs text-[#9B968B]">
                      Review your role, ability, and objective carefully. The first night starts once every guest confirms ready.
                    </p>
                  </div>
                  {state.self?.isAlive && (
                    <button
                      type="button"
                      disabled={myReady || isBusy('briefingReady')}
                      onClick={() => {
                        audioEngine.unlock();
                        if (onBriefingReady) {
                          void runAction('briefingReady', onBriefingReady);
                        }
                      }}
                      className={`min-h-[46px] px-5 py-2.5 rounded-lg font-semibold text-xs whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5 transition-colors ${
                        myReady
                          ? 'bg-[#C9A45C]/20 text-[#DFD0AE] border border-[#C9A45C]/40 cursor-default'
                          : 'bg-[#C9A45C] text-[#0A0A0C] hover:bg-[#DFD0AE]'
                      }`}
                    >
                      {myReady ? (
                        <>
                          <Check className="w-4 h-4" />
                          <span>Ready — Waiting for Others</span>
                        </>
                      ) : isBusy('briefingReady') ? (
                        <span>Confirming...</span>
                      ) : (
                        <span>I&apos;m Ready</span>
                      )}
                    </button>
                  )}
                </div>

                {/* Desktop: accessible unified panel without flipping */}
                <div className="hidden md:block">
                  <PrivateRoleCard
                    role={state.privateRole}
                    revealed={true}
                    onToggleReveal={setIsRoleRevealed}
                    inlineMode={true}
                  />
                </div>

                {/* Mobile: sealed tap-to-reveal card */}
                <div className="md:hidden">
                  <PrivateRoleCard
                    role={state.privateRole}
                    revealed={isRoleRevealed}
                    onToggleReveal={setIsRoleRevealed}
                  />
                </div>
              </section>
            );
          })()}

          {/* Quick reminder to check role card during ROLE_ASSIGNMENT */}
          {state.phase === 'ROLE_ASSIGNMENT' && (
            <div className="bg-[#18181D] border border-[#C9A45C]/30 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="text-sm font-medium text-[#F0EDE6]">Your identity card is waiting</p>
                <p className="text-xs text-[#9B968B]">
                  Open My Role privately and shield your screen before revealing.
                </p>
              </div>
              <button
                type="button"
                onClick={openRoleView}
                className="min-h-[44px] px-5 py-2.5 rounded-lg bg-[#C9A45C] text-[#0A0A0C] font-semibold text-xs hover:bg-[#DFD0AE] transition-colors whitespace-nowrap shrink-0"
              >
                Open My Role
              </button>
            </div>
          )}

          {/* Private results / investigation notes delivered to THIS player only */}
          {state.privateEvents.length > 0 && (
            <section className="space-y-3 pt-1">
              <div className="flex items-center gap-2 text-xs text-[#C9A45C]">
                <Bell className="w-3.5 h-3.5" />
                <span>Private Notes · Visible only to you</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
  );

  const rolePanelContent = (
    <div className="flex flex-col items-center">
      {state.privateRole ? (
        <PrivateRoleCard
          role={state.privateRole}
          revealed={isRoleRevealed}
          onToggleReveal={setIsRoleRevealed}
        />
      ) : (
        <div className="w-full bg-[#18181D] border border-white/10 rounded-2xl p-8 text-center">
          <p className="text-sm text-[#9B968B]">No secret role is assigned yet.</p>
        </div>
      )}
    </div>
  );

  const playersPanelContent = (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-2xl text-[#F0EDE6]">
          Guests ({aliveCount}/{state.players.length})
        </h2>
        {isHost && state.phase !== 'GAME_OVER' && (
          <button
            type="button"
            disabled={isBusy('endMatch')}
            onClick={() => runAction('endMatch', onEndMatch)}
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
        onTransferHost={async (id) => {
          await runAction('transferHost', () => onTransferHost(id));
        }}
        selfRoleName={
          !state.isDisplayMode &&
          state.self?.isAlive &&
          state.privateRole?.faction === 'imposter'
            ? state.privateRole.roleName
            : undefined
        }
        selfFaction={
          !state.isDisplayMode &&
          state.self?.isAlive &&
          state.privateRole?.faction === 'imposter'
            ? state.privateRole.faction
            : undefined
        }
        fellowImposters={
          !state.isDisplayMode &&
          state.self?.isAlive &&
          state.privateRole?.faction === 'imposter' &&
          Array.isArray(state.privateRole.fellowImposters)
            ? state.privateRole.fellowImposters
            : undefined
        }
      />
    </div>
  );

  return (
    <div className="min-h-[100dvh] bg-[#0A0A0C] text-[#F0EDE6] flex flex-col pb-mobile-nav md:pb-8">
      {/* Compact Sticky Top Bar with Safe Area */}
      <header className="sticky top-0 z-30 pt-safe px-safe md:px-6 lg:px-8 bg-[#0A0A0C]/92 backdrop-blur-md border-b border-white/8">
        <div className="h-12 md:h-14 max-w-7xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            <span className="font-display text-base sm:text-lg md:text-xl tracking-wider whitespace-nowrap shrink-0">
              AFTER HOURS
            </span>
            <span className="text-[#6F6B63] hidden sm:inline">·</span>
            <span className="text-xs text-[#DFD0AE] truncate hidden sm:inline">
              {PHASE_LABELS[state.phase]}
            </span>
            <span className="text-[#6F6B63] hidden md:inline">·</span>
            <span className="font-mono text-xs tracking-[0.16em] text-[#C9A45C] hidden md:inline">
              {state.roomCode}
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {connectionStatus !== 'connected' && (
              <button
                type="button"
                onClick={() => onRetryConnection?.()}
                className="min-h-[34px] px-2.5 rounded-md border border-[#E06C7C]/40 text-[11px] text-[#E06C7C] flex items-center gap-1 capitalize hover:bg-[#E06C7C]/10 whitespace-nowrap"
                title="Retry connection"
              >
                <RefreshCw className={`w-3 h-3 ${connectionStatus === 'reconnecting' ? 'animate-spin' : ''}`} />
                <span className="hidden min-[380px]:inline">{connectionStatus}</span>
              </button>
            )}

            {canPause && (
              <button
                type="button"
                disabled={isBusy('pause')}
                onClick={() => runAction('pause', onPause)}
                className="min-h-[38px] px-3 sm:px-3.5 py-1.5 rounded-lg bg-[#18181D] border border-[#C9A45C]/35 text-[#DFD0AE] text-xs font-medium flex items-center gap-1.5 hover:bg-[#C9A45C]/15 transition-colors whitespace-nowrap"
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
                  disabled={isBusy('advance')}
                  onClick={() => runAction('advance', onAdvance)}
                  className="hidden sm:flex min-h-[38px] px-3 py-1.5 rounded-lg border border-white/15 text-[#CFCAC0] text-xs items-center gap-1 hover:text-[#F0EDE6] transition-colors whitespace-nowrap"
                  title="Advance to next phase"
                >
                  <SkipForward className="w-3.5 h-3.5" />
                  <span>Next</span>
                </button>
              )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-safe md:px-6 lg:px-8 py-4 md:py-6 space-y-4">
        {error && (
          <div className="px-4 py-3 rounded-xl bg-[#8B2635]/20 border border-[#8B2635]/50 text-xs text-[#F0EDE6]">
            {error}
          </div>
        )}

        {/* MOBILE (< md): Single-column focused tabs + bottom thumb bar */}
        <div className="md:hidden">
          {mobileTab === 'story' && storyStage}
          {mobileTab === 'role' && <div className="max-w-md mx-auto">{rolePanelContent}</div>}
          {mobileTab === 'chat' && (
            <div className="space-y-3">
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
          {mobileTab === 'players' && playersPanelContent}
        </div>

        {/* TABLET (md–lg) & DESKTOP (lg+): Balanced two-column workspace with sticky side panel */}
        <div className="hidden md:grid md:grid-cols-12 gap-5 lg:gap-7 items-start">
          <div className="md:col-span-7 xl:col-span-8 min-w-0">
            {storyStage}
          </div>

          <aside className="md:col-span-5 xl:col-span-4 sticky top-[4.75rem] space-y-4 min-w-0">
            <div
              className="grid grid-cols-3 gap-1 p-1 bg-[#18181D] border border-white/10 rounded-xl"
              role="tablist"
              aria-label="Game side panel"
            >
              {[
                { id: 'chat' as const, label: 'Chat', icon: MessageSquare },
                { id: 'players' as const, label: `Guests (${aliveCount})`, icon: Users },
                { id: 'role' as const, label: 'My Role', icon: EyeOff },
              ].map((item) => {
                const Icon = item.icon;
                const active = sideTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => switchSideTab(item.id)}
                    className={`min-h-[40px] px-2 py-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#C9A45C]/20 text-[#DFD0AE]'
                        : 'text-[#9B968B] hover:text-[#F0EDE6]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>

            {sideTab === 'chat' && (
              <ChatPanel
                allowedChannels={state.allowedChatChannels}
                chat={state.chat}
                phase={state.phase}
                self={state.self}
                isPaused={state.pause.isPaused}
                isDisplayMode={state.isDisplayMode}
                onSend={onSendChat}
                fillHeight
              />
            )}

            {sideTab === 'players' && (
              <div className="max-h-[calc(100dvh-11rem)] overflow-y-auto pr-0.5">
                {playersPanelContent}
              </div>
            )}

            {sideTab === 'role' && (
              <div className="max-h-[calc(100dvh-11rem)] overflow-y-auto pb-2">
                {rolePanelContent}
              </div>
            )}
          </aside>
        </div>
      </main>

      {/* Mobile Fixed Bottom Tab Bar (Thumb Zone with iOS/Android safe-area inset) */}
      <nav
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 min-h-16 pb-safe bg-[#0A0A0C]/95 backdrop-blur-md border-t border-white/10 grid grid-cols-4 items-center px-safe"
        aria-label="Primary game navigation"
      >
        {[
          {
            id: 'story' as const,
            label: 'Story',
            icon: BookOpen,
            badge: Boolean(
              (state.activePrompt && !state.activePrompt.submitted) ||
                (state.phase === 'VOTING' &&
                  state.self?.isAlive &&
                  state.voteStatus?.votingOpen &&
                  !state.voteStatus.hasVoted) ||
                (state.phase === 'ROLE_BRIEFING' &&
                  state.self?.isAlive &&
                  !(state.self.briefingReady || state.self.isReady))
            ),
          },
          { id: 'role' as const, label: 'Role', icon: EyeOff, badge: false },
          { id: 'chat' as const, label: 'Chat', icon: MessageSquare, badge: false },
          { id: 'players' as const, label: 'Players', icon: Users, badge: false },
        ].map((item) => {
          const Icon = item.icon;
          const active = mobileTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => switchMobileTab(item.id)}
              className={`relative min-h-[48px] flex flex-col items-center justify-center gap-1 transition-colors ${
                active ? 'text-[#C9A45C]' : 'text-[#9B968B]'
              }`}
            >
              <span className="relative">
                <Icon className="w-5 h-5" strokeWidth={active ? 2 : 1.6} />
                {item.badge && (
                  <span
                    className="absolute -top-0.5 -right-1 w-2 h-2 rounded-full bg-[#C9A45C]"
                    aria-label="Action waiting"
                  />
                )}
              </span>
              <span className="text-[10px] font-medium tracking-tight">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
