import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Bell,
  Bookmark,
  Check,
  EyeOff,
  LogOut,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Skull,
  StopCircle,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import type { ChatChannel, ClientGameState, GamePhase, TextSpeed } from '../../shared/types.ts';
import type { ConnectionStatus } from '../services/realtime.ts';
import { audioEngine } from '../services/audio.ts';
import { buildPublicManorSceneInput } from '../3d/sceneInput.ts';
import type { ManorEngineStatusInfo } from '../3d/types.ts';
import {
  GothicManorCanvas,
  type MovementHandlerRegistrar,
} from '../components/three/GothicManorCanvas.tsx';
import { VirtualJoystick } from '../components/three/VirtualJoystick.tsx';
import { LandscapeOrientationGate } from '../components/three/LandscapeOrientationGate.tsx';
import {
  useLandscapeHudMode,
  type LandscapeHudLayoutOverride,
} from '../components/three/landscapeHudLayout.ts';
import { LandscapeTopBar } from '../components/three/LandscapeTopBar.tsx';
import { LandscapeNarratorBanner } from '../components/three/LandscapeNarratorBanner.tsx';
import { LandscapeCardDeck } from '../components/three/LandscapeCardDeck.tsx';
import { LandscapeChatDrawer } from '../components/three/LandscapeChatDrawer.tsx';
import { LandscapePlayersDrawer } from '../components/three/LandscapePlayersDrawer.tsx';
import { LandscapeSettingsDrawer } from '../components/three/LandscapeSettingsDrawer.tsx';
import {
  NightCutoffClosedBanner,
  NightSkillCardFlight,
  type SkillCardFlightState,
} from '../components/three/NightSkillCardFlight.tsx';
import { useHumanMovement, type SendMovementInputFn } from '../hooks/useHumanMovement.ts';
import { GhostEvidencePanel } from '../components/three/GhostEvidencePanel.tsx';
import type { GhostStationId } from '../../shared/ghostEvidence.ts';
import {
  NIGHT_ACTION_CUTOFF_MS,
  evaluateExileTimeline,
  isMovementAllowedInPhase,
} from '../../shared/manorMovement.ts';
import { CinematicNarrator } from '../components/narrator/CinematicNarrator.tsx';
import { PrivateRoleCard } from '../components/roles/PrivateRoleCard.tsx';
import { NightActionPanel } from '../components/player/NightActionPanel.tsx';
import { VotingPanel } from '../components/voting/VotingPanel.tsx';
import { VotingResultsModal } from '../components/voting/VotingResultsModal.tsx';
import { ChatPanel } from '../components/chat/ChatPanel.tsx';
import { PauseOverlay } from '../components/pause/PauseOverlay.tsx';
import { PlayerListPanel } from '../components/player/PlayerListPanel.tsx';
import { useServerCountdown } from '../components/shared/CountdownTimer.tsx';
import { GameViewportShell } from '../components/game/GameViewportShell.tsx';
import { CompactGameHeader } from '../components/game/CompactGameHeader.tsx';
import { BottomGameDock, type MobileDockFocus } from '../components/game/BottomGameDock.tsx';
import { FixedNarratorStage } from '../components/game/FixedNarratorStage.tsx';
import { PlayerRosterStage } from '../components/game/PlayerRosterStage.tsx';
import { PlayerDetailOverlay } from '../components/game/PlayerDetailOverlay.tsx';
import { ChatBottomSheet } from '../components/game/ChatBottomSheet.tsx';
import { PrivateRoleOverlay } from '../components/game/PrivateRoleOverlay.tsx';
import { SkillDeck, buildSkillDeckCards } from '../components/game/SkillDeck.tsx';
import type { SkillCardModel } from '../components/game/SkillCard.tsx';
import { ActionConfirmDock } from '../components/game/ActionConfirmDock.tsx';
import { DragOverlayGhost } from '../components/game/DragOverlayGhost.tsx';
import { TargetSelectionOverlay } from '../components/game/TargetSelectionOverlay.tsx';
import {
  NoticeOverlayLayer,
  type OverlayNoticeItem,
} from '../components/game/NoticeOverlayLayer.tsx';
import { deriveRoleUxState } from '../components/game/roleUx.ts';
import { useCardDrag } from '../hooks/useCardDrag.ts';
import {
  FactionBadge,
  PixelButton,
  PixelNotice,
  PixelPanel,
  StatusTag,
} from '../components/ui/PixelUI.tsx';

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

export function Game3DPage({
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
  isSignedIn = false,
  registerMovementHandler,
  onSendMovementInput,
  onSubmitGhostTask,
  layoutOverride,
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
  onSaveArchive?: () => Promise<boolean>;
  isSignedIn?: boolean;
  registerMovementHandler?: MovementHandlerRegistrar;
  onSendMovementInput?: SendMovementInputFn;
  onSubmitGhostTask?: (
    taskId: string,
    answer: number[]
  ) => Promise<{ ok: boolean; error?: string }>;
  layoutOverride?: LandscapeHudLayoutOverride;
}) {
  const isLandscapeHud = useLandscapeHudMode(layoutOverride);
  const [landscapePlayersOpen, setLandscapePlayersOpen] = useState(false);
  const [landscapeSettingsOpen, setLandscapeSettingsOpen] = useState(false);
  const [landscapeDeckExpanded, setLandscapeDeckExpanded] = useState(false);
  const [mobileFocus, setMobileFocus] = useState<MobileDockFocus>('story');
  const [roleOverlayOpen, setRoleOverlayOpen] = useState(false);
  const [chatOverlayOpen, setChatOverlayOpen] = useState(false);
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);
  const [mobileChatChannel, setMobileChatChannel] = useState<ChatChannel>(
    state.allowedChatChannels[0] ?? 'public'
  );
  const [mobileChatDraft, setMobileChatDraft] = useState('');
  const [sideTab, setSideTab] = useState<SidePanelTab>('chat');
  const [isRoleRevealed, setIsRoleRevealed] = useState(false);
  const [textSpeed, setTextSpeed] = useState<TextSpeed>(state.settings.narratorTextSpeed);
  const [muted, setMuted] = useState(!state.settings.audioEnabled);
  const [captionsEnabled, setCaptionsEnabled] = useState(state.settings.captionsEnabled);
  const [busyScopes, setBusyScopes] = useState<ReadonlySet<string>>(() => new Set());
  const [error, setError] = useState<string | null>(null);
  const [archivedSaved, setArchivedSaved] = useState(false);
  const [rendererStatus, setRendererStatus] = useState<ManorEngineStatusInfo>({ status: 'idle' });
  const [nearbyGhostStationId, setNearbyGhostStationId] = useState<GhostStationId | null>(null);

  const [armedCardKey, setArmedCardKey] = useState<string | null>(null);
  const [stagedNightTargetId, setStagedNightTargetId] = useState<string | null>(
    state.activePrompt?.submittedTargetId ?? null
  );
  const [mobileTipMessage, setMobileTipMessage] = useState<string>(
    state.activePrompt?.submittedMessage ?? ''
  );
  const [pendingSkipConfirm, setPendingSkipConfirm] = useState(false);
  const [stagedVoteTargetId, setStagedVoteTargetId] = useState<string | null>(
    state.voteStatus?.myVoteTargetId ?? null
  );
  const [pendingAbstainConfirm, setPendingAbstainConfirm] = useState(false);
  const [mobileFeedbackMessage, setMobileFeedbackMessage] = useState<string | null>(null);
  const [privateNotesOpen, setPrivateNotesOpen] = useState(false);
  const [targetOverlayOpen, setTargetOverlayOpen] = useState(false);
  const [dismissedNoticeIds, setDismissedNoticeIds] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const [skillFlight, setSkillFlight] = useState<SkillCardFlightState | null>(null);
  const [skillPulseTrigger, setSkillPulseTrigger] = useState<{
    seq: number;
    kind: 'primary' | 'skip';
  } | null>(null);
  const flightSeqRef = useRef(0);

  const sceneInput = useMemo(() => buildPublicManorSceneInput(state), [
    state.roomCode,
    state.phase,
    state.dayNumber,
    state.pause.isPaused,
    state.pause.pausedAt,
    state.serverTime,
    state.isDisplayMode,
    state.self?.id,
    state.judgment,
    state.players,
  ]);

  const [judgmentNowMs, setJudgmentNowMs] = useState<number>(() => state.serverTime);
  const serverClockOffsetRef = useRef<number>(state.serverTime - Date.now());
  const frozenJudgmentNowRef = useRef<number | null>(null);
  const doorAudioStateRef = useRef<{
    eventId: string | null;
    opened: boolean;
    closed: boolean;
  }>({ eventId: null, opened: false, closed: false });

  useEffect(() => {
    serverClockOffsetRef.current = state.serverTime - Date.now();
    if (!state.pause.isPaused) {
      frozenJudgmentNowRef.current = null;
      setJudgmentNowMs(state.serverTime);
    } else if (frozenJudgmentNowRef.current === null) {
      const refNow = state.pause.pausedAt ?? state.serverTime;
      frozenJudgmentNowRef.current = refNow;
      setJudgmentNowMs(refNow);
    }
  }, [state.serverTime, state.pause.isPaused, state.pause.pausedAt]);

  useEffect(() => {
    if (state.phase !== 'EXECUTION' || !state.judgment || state.pause.isPaused) {
      return;
    }
    setJudgmentNowMs(Date.now() + serverClockOffsetRef.current);
    const id = window.setInterval(() => {
      setJudgmentNowMs(Date.now() + serverClockOffsetRef.current);
    }, 100);
    return () => window.clearInterval(id);
  }, [state.phase, state.judgment?.eventId, state.judgment?.stage, state.pause.isPaused]);

  const showWebglFallback =
    rendererStatus.status === 'unavailable' || rendererStatus.status === 'context_lost';

  const totalAllowedMessages = state.allowedChatChannels.reduce(
    (sum, ch) => sum + (state.chat[ch]?.length ?? 0),
    0
  );
  const [seenChatCount, setSeenChatCount] = useState(totalAllowedMessages);

  const prevPhaseRef = useRef<GamePhase>(state.phase);
  const prevPausedRef = useRef<boolean>(state.pause.isPaused);
  const prevMutedRef = useRef<boolean>(muted);
  const prevPromptIdRef = useRef<string | null>(state.activePrompt?.promptId ?? null);
  const seededHistoryRef = useRef(false);

  useEffect(() => {
    if (chatOverlayOpen) {
      setSeenChatCount(totalAllowedMessages);
    }
  }, [chatOverlayOpen, totalAllowedMessages]);

  const unreadChatCount = chatOverlayOpen ? 0 : Math.max(0, totalAllowedMessages - seenChatCount);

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
    state.phase === 'NIGHT_ACTIONS' || state.phase === 'DISCUSSION' || state.phase === 'EXECUTION',
    (expiredAt) => {
      onPhaseDeadlineExpired?.(expiredAt, state.phase);
    }
  );

  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const judgmentState = state.phase === 'EXECUTION' ? (state.judgment ?? null) : null;
  const isResultsRevealOpen = Boolean(
    state.phase === 'EXECUTION' &&
      !state.pause.isPaused &&
      (!judgmentState || judgmentState.stage === 'results')
  );
  const resultsRevealRemainingMs =
    judgmentState && judgmentState.stage === 'results'
      ? Math.max(0, judgmentState.resultsEndsAt - judgmentNowMs)
      : null;

  const willExileJudgment = Boolean(
    judgmentState?.exilePlayerId && judgmentState.exileDurationMs > 0
  );
  const exiledPublicPlayer = useMemo(() => {
    if (!judgmentState?.exilePlayerId) return null;
    return state.players.find((p) => p.id === judgmentState.exilePlayerId) ?? null;
  }, [judgmentState?.exilePlayerId, state.players]);
  const exiledSeatSlot = useMemo(() => {
    if (!judgmentState?.exilePlayerId) return 0;
    const ordered = [...state.players].sort(
      (a, b) => a.seatIndex - b.seatIndex || a.id.localeCompare(b.id)
    );
    const idx = ordered.findIndex((p) => p.id === judgmentState.exilePlayerId);
    return idx >= 0 ? idx : 0;
  }, [judgmentState?.exilePlayerId, state.players]);

  const isExileCinemaActive = Boolean(
    state.phase === 'EXECUTION' &&
      !state.pause.isPaused &&
      judgmentState?.stage === 'exile' &&
      judgmentState.exilePlayerId &&
      judgmentState.exileStartsAt != null &&
      judgmentState.exileDurationMs > 0
  );

  const exileProgress =
    judgmentState?.stage === 'exile' &&
    judgmentState.exileStartsAt != null &&
    judgmentState.exileDurationMs > 0
      ? Math.max(
          0,
          Math.min(1, (judgmentNowMs - judgmentState.exileStartsAt) / judgmentState.exileDurationMs)
        )
      : 0;

  const exileFrame = useMemo(() => {
    if (!isExileCinemaActive || !judgmentState) return null;
    return evaluateExileTimeline(
      exileProgress,
      exiledSeatSlot,
      Math.max(1, state.players.length)
    );
  }, [isExileCinemaActive, judgmentState?.eventId, exiledSeatSlot, exileProgress, state.players.length]);

  const exileRemainingMs =
    judgmentState?.stage === 'exile' && judgmentState.exileEndsAt != null
      ? Math.max(0, judgmentState.exileEndsAt - judgmentNowMs)
      : null;

  useEffect(() => {
    if (state.phase !== 'EXECUTION' || !judgmentState || judgmentState.stage !== 'exile') {
      doorAudioStateRef.current = { eventId: null, opened: false, closed: false };
      return;
    }
    const rec = doorAudioStateRef.current;
    if (rec.eventId !== judgmentState.eventId) {
      // Seed past-cue flags on mid-exile reconnect so prior door SFX never replay retroactively
      rec.eventId = judgmentState.eventId;
      rec.opened = exileProgress > 0.65;
      rec.closed = exileProgress > 0.94;
      return;
    }
    if (state.pause.isPaused) return;
    if (!rec.opened && exileProgress >= 0.54) {
      rec.opened = true;
      audioEngine.playDoorOpenCue();
    }
    if (!rec.closed && exileProgress >= 0.88) {
      rec.closed = true;
      audioEngine.playDoorCloseCue();
    }
  }, [state.phase, state.pause.isPaused, judgmentState, exileProgress]);

  const showExileCutTransition = Boolean(
    isExileCinemaActive && exileFrame?.inCutTransition && !prefersReducedMotion
  );

  const exileVerdictBanner =
    isExileCinemaActive && judgmentState ? (
      <div
        role="status"
        aria-live="polite"
        data-exile-banner="true"
        className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-30 pointer-events-none w-[calc(100%-1.5rem)] max-w-md"
      >
        <div className="px-4 py-2.5 rounded-[2px] border-2 border-[#B58A4A] bg-[#14161D]/92 shadow-[0_6px_0_rgba(10,11,15,0.65)] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="font-pixel text-[10px] uppercase tracking-wider text-[#D7B273]">
              The Manor&apos;s Judgment
            </p>
            <p className="font-display text-base sm:text-lg text-[#F4ECDA] truncate">
              Exiling{' '}
              {exiledPublicPlayer?.name ??
                state.voteStatus?.tallySummary?.eliminatedPlayerName ??
                'Participant'}
            </p>
            {state.voteStatus?.tallySummary?.revealedRoleName && (
              <p className="font-mono text-[11px] text-[#E8D9B7] truncate">
                Revealed Role: {state.voteStatus.tallySummary.revealedRoleName}
              </p>
            )}
          </div>
          {exileRemainingMs !== null && (
            <StatusTag tone="crimson" className="shrink-0 tabular-nums">
              {Math.max(1, Math.ceil(exileRemainingMs / 1000))}s
            </StatusTag>
          )}
        </div>
      </div>
    ) : null;

  const nightCutoffClosed = Boolean(
    state.phase === 'NIGHT_ACTIONS' &&
      !state.pause.isPaused &&
      remainingMs !== null &&
      remainingMs <= NIGHT_ACTION_CUTOFF_MS
  );

  const isActiveExileTarget = Boolean(
    state.phase === 'EXECUTION' &&
      state.judgment?.exilePlayerId &&
      state.self &&
      state.judgment.exilePlayerId === state.self.id
  );
  const isGhostInGhostRealm = Boolean(
    !state.isDisplayMode &&
      state.self &&
      !state.self.isAlive &&
      !isActiveExileTarget &&
      state.phase !== 'LOBBY' &&
      state.phase !== 'GAME_OVER'
  );
  const movementActive = Boolean(
    !state.isDisplayMode &&
      state.self &&
      !state.pause.isPaused &&
      ((state.self.isAlive && isMovementAllowedInPhase(state.phase)) || isGhostInGhostRealm)
  );
  const { setJoystickVector, getIntentVector } = useHumanMovement({
    enabled: movementActive,
    onSendInput: onSendMovementInput,
  });

  const clearSkillFlight = useCallback((seq: number) => {
    setSkillFlight((prev) => (prev && prev.seq === seq ? null : prev));
  }, []);

  useEffect(() => {
    if (nightCutoffClosed) {
      setTargetOverlayOpen(false);
      setArmedCardKey(null);
      setPendingSkipConfirm(false);
    }
  }, [nightCutoffClosed]);

  useEffect(() => {
    if (state.phase !== 'NIGHT_ACTIONS') {
      setSkillFlight(null);
    }
  }, [state.phase]);

  useEffect(() => {
    const wasMuted = prevMutedRef.current;
    prevMutedRef.current = muted;
    audioEngine.setMuted(muted);
    if (wasMuted && !muted) {
      audioEngine.unlock();
      audioEngine.resumeDeferredNarratorAfterUnmute();
    }
  }, [muted]);

  useEffect(() => {
    audioEngine.setMuted(muted);
    audioEngine.playNarratorEvent(state.narrator);
  }, [state.narrator.id]);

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
    audioEngine.applyPhaseAtmosphere(state.phase, state.pause.isPaused);
    audioEngine.syncAmbienceIfUnlocked();
  }, [state.phase, state.pause.isPaused]);

  useEffect(() => {
    const pauseChanged = prevPausedRef.current !== state.pause.isPaused;
    const phaseChanged = prevPhaseRef.current !== state.phase;

    if (pauseChanged) {
      prevPausedRef.current = state.pause.isPaused;
      audioEngine.playPauseCue();
    }

    if (phaseChanged) {
      prevPhaseRef.current = state.phase;
      if (!pauseChanged) {
        audioEngine.playPhaseCue(state.phase);
      }
      // Privacy resets on VOTING and ROLE_BRIEFING must execute unconditionally,
      // even when an input or textarea currently holds focus.
      if (state.phase === 'VOTING' || state.phase === 'ROLE_BRIEFING') {
        setIsRoleRevealed(false);
        setRoleOverlayOpen(false);
        setChatOverlayOpen(false);
        setLandscapePlayersOpen(false);
        setLandscapeSettingsOpen(false);
        setLandscapeDeckExpanded(false);
        setSelectedPlayerId(null);
        setMobileFocus('story');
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
        setRoleOverlayOpen(false);
        setChatOverlayOpen(false);
        setSelectedPlayerId(null);
        setMobileFocus('story');
      }
    }
    prevPromptIdRef.current = nextPromptId;
  }, [state.activePrompt]);

  useEffect(() => {
    setStagedNightTargetId(state.activePrompt?.submittedTargetId ?? null);
    setMobileTipMessage(state.activePrompt?.submittedMessage ?? '');
    setPendingSkipConfirm(false);
    setMobileFeedbackMessage(null);
    if (!state.activePrompt || state.activePrompt.skipped) {
      setArmedCardKey((prev) => (prev?.startsWith('night:') ? null : prev));
    }
  }, [
    state.activePrompt?.promptId,
    state.activePrompt?.submittedTargetId,
    state.activePrompt?.submittedMessage,
    state.activePrompt?.skipped,
  ]);

  useEffect(() => {
    setStagedVoteTargetId(state.voteStatus?.myVoteTargetId ?? null);
    setPendingAbstainConfirm(false);
    if (!state.voteStatus?.votingOpen || state.voteStatus?.hasVoted) {
      setArmedCardKey((prev) => (prev?.startsWith('vote:') ? null : prev));
    }
  }, [
    state.voteStatus?.votingOpen,
    state.voteStatus?.hasVoted,
    state.voteStatus?.myVoteTargetId,
  ]);

  useEffect(() => {
    setDismissedNoticeIds(new Set());
  }, [state.phase, state.dayNumber, state.activePrompt?.promptId]);

  useEffect(() => {
    if (state.pause.isPaused) {
      setPendingSkipConfirm(false);
      setPendingAbstainConfirm(false);
      setArmedCardKey(null);
      setTargetOverlayOpen(false);
    }
  }, [state.pause.isPaused, state.phase]);

  const closeRoleOverlay = () => {
    setIsRoleRevealed(false);
    setRoleOverlayOpen(false);
  };

  const closeChatOverlay = useCallback(() => {
    setChatOverlayOpen(false);
  }, []);

  const selectMobileStory = () => {
    closeRoleOverlay();
    setChatOverlayOpen(false);
    setSelectedPlayerId(null);
    setMobileFocus('story');
  };

  const selectMobilePlayers = () => {
    closeRoleOverlay();
    setChatOverlayOpen(false);
    setSelectedPlayerId(null);
    setMobileFocus((prev) => (prev === 'players' ? 'story' : 'players'));
  };

  const toggleRoleOverlay = () => {
    setChatOverlayOpen(false);
    setLandscapePlayersOpen(false);
    setLandscapeSettingsOpen(false);
    setSelectedPlayerId(null);
    setRoleOverlayOpen((prev) => {
      if (prev) setIsRoleRevealed(false);
      return !prev;
    });
  };

  const toggleChatOverlay = () => {
    closeRoleOverlay();
    setLandscapePlayersOpen(false);
    setLandscapeSettingsOpen(false);
    setSelectedPlayerId(null);
    setChatOverlayOpen((prev) => !prev);
  };

  const toggleLandscapePlayers = () => {
    closeRoleOverlay();
    setChatOverlayOpen(false);
    setLandscapeSettingsOpen(false);
    setLandscapePlayersOpen((prev) => !prev);
  };

  const toggleLandscapeSettings = () => {
    closeRoleOverlay();
    setChatOverlayOpen(false);
    setLandscapePlayersOpen(false);
    setLandscapeSettingsOpen((prev) => !prev);
  };

  const switchSideTab = (next: SidePanelTab) => {
    if (next !== 'role') setIsRoleRevealed(false);
    setSideTab(next);
  };

  const openRoleView = () => {
    setChatOverlayOpen(false);
    setLandscapePlayersOpen(false);
    setLandscapeSettingsOpen(false);
    setSelectedPlayerId(null);
    setRoleOverlayOpen(true);
    setSideTab('role');
  };

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) setIsRoleRevealed(false);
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

  const isHost = Boolean(!state.isDisplayMode && state.self?.isHost);
  const canPause = !state.isDisplayMode && state.phase !== 'GAME_OVER' && !state.pause.isPaused;
  const canAdvance = Boolean(
    isHost &&
      !state.pause.isPaused &&
      (state.phase === 'DISCUSSION' ||
        state.phase === 'ROLE_ASSIGNMENT' ||
        state.phase === 'MORNING_ANNOUNCEMENT')
  );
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

  const submitNightActionWithFlight = async (
    promptId: string,
    title: string,
    targetId: string | null,
    message?: string,
    skip?: boolean
  ): Promise<boolean> => {
    if (nightCutoffClosed) {
      setMobileFeedbackMessage('Submissions closed for the final 10 seconds before dawn.');
      return false;
    }
    const seq = ++flightSeqRef.current;
    const kind: 'primary' | 'skip' = skip ? 'skip' : 'primary';
    setSkillFlight({ seq, title, kind, status: 'pending' });
    const ok = await runAction('nightAction', () =>
      onSubmitAction(promptId, targetId, message, skip)
    );
    if (ok) {
      setSkillFlight({ seq, title, kind, status: 'confirmed' });
      setSkillPulseTrigger({ seq, kind });
    } else {
      setSkillFlight({ seq, title, kind, status: 'rejected' });
    }
    return ok;
  };

  // --- Shared Display Mode (TV / Laptop / Tablet — strictly public, live 3D chamber!) ---
  if (state.isDisplayMode) {
    if (isLandscapeHud) {
      return (
        <div
          data-game-mode="3d"
          data-3d-stage="4"
          data-landscape-hud="true"
          className="fixed inset-0 h-[100dvh] w-full overflow-hidden bg-transparent text-[#E8D9B7]"
        >
          <GothicManorCanvas
            sceneInput={sceneInput}
            onStatusChange={setRendererStatus}
            registerMovementHandler={registerMovementHandler}
          />
          <LandscapeOrientationGate />
          <GhostEvidencePanel
            evidence={state.forgottenEvidence}
            isGhost={false}
            isDisplayMode={true}
            isPaused={state.pause.isPaused}
            nearbyStationId={null}
            serverTime={state.serverTime}
            landscapeMode={true}
            onSubmitTask={async () => ({ ok: false, error: 'Display mode is read-only.' })}
          />

          <LandscapeTopBar
            roomCode={state.roomCode}
            phaseLabel={PHASE_LABELS[state.phase]}
            dayNumber={state.dayNumber}
            remainingMs={remainingMs}
            isPaused={state.pause.isPaused}
            isDisplayMode={true}
            connectionStatus={connectionStatus}
            onRetryConnection={onRetryConnection}
            aliveCount={aliveCount}
            totalCount={state.players.length}
            settingsOpen={landscapeSettingsOpen}
            onToggleSettings={toggleLandscapeSettings}
            onExitDisplay={() => void onLeave()}
          />

          {showWebglFallback && (
            <div className="fixed top-[3.65rem] right-3 z-20 max-w-xs">
              <PixelNotice
                tone="brass"
                icon={<AlertTriangle className="w-4 h-4 shrink-0 text-[#D7B273]" aria-hidden="true" />}
              >
                3D scene unavailable ({rendererStatus.reason ?? 'WebGL unavailable'}).
              </PixelNotice>
            </div>
          )}

          {state.pause.isPaused ? (
            <main className="fixed inset-x-0 top-14 bottom-0 z-30 overflow-y-auto overscroll-contain px-safe pb-safe flex items-start justify-center p-3">
              <div className="w-full max-w-3xl my-auto">
                <PauseOverlay
                  state={state}
                  onResume={async () => {}}
                  onSendChat={async () => {}}
                  resuming={false}
                  transparentScene={true}
                />
              </div>
            </main>
          ) : !isExileCinemaActive ? (
            <LandscapeNarratorBanner
              event={state.narrator}
              captionsEnabled={captionsEnabled}
              isPaused={state.pause.isPaused}
            />
          ) : null}

          <LandscapeSettingsDrawer
            open={landscapeSettingsOpen}
            onClose={() => setLandscapeSettingsOpen(false)}
            isDisplayMode={true}
            isHost={false}
            canEndMatch={false}
            endingMatch={false}
            muted={muted}
            onToggleMute={() => setMuted((m) => !m)}
            captionsEnabled={captionsEnabled}
            onToggleCaptions={() => setCaptionsEnabled((c) => !c)}
            textSpeed={textSpeed}
            onChangeTextSpeed={setTextSpeed}
            onLeave={() => void onLeave()}
          />

          <VotingResultsModal
            open={isResultsRevealOpen}
            voteStatus={state.voteStatus}
            disableBackdropBlur={true}
            hideCloseButton={Boolean(judgmentState)}
            revealRemainingMs={resultsRevealRemainingMs}
            willExile={willExileJudgment}
          />
          {exileVerdictBanner}
          {showExileCutTransition && (
            <div
              aria-hidden="true"
              data-exile-cut-dissolve="true"
              className="fixed inset-0 z-20 pointer-events-none bg-[#0d0f15]"
            />
          )}
        </div>
      );
    }

    return (
      <div
        data-game-mode="3d"
        data-3d-stage="4"
        className="relative min-h-[100dvh] bg-transparent text-[#E8D9B7] flex flex-col"
      >
        <GothicManorCanvas
          sceneInput={sceneInput}
          onStatusChange={setRendererStatus}
          registerMovementHandler={registerMovementHandler}
        />
        <LandscapeOrientationGate />
        <GhostEvidencePanel
          evidence={state.forgottenEvidence}
          isGhost={false}
          isDisplayMode={true}
          isPaused={state.pause.isPaused}
          nearbyStationId={null}
          serverTime={state.serverTime}
          onSubmitTask={async () => ({ ok: false, error: 'Display mode is read-only.' })}
        />

        <div className="relative z-10 flex-1 flex flex-col pt-safe pb-safe px-safe py-4 md:p-8 lg:p-10 gap-5">
          <header className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b-2 border-[#3C3D48] bg-[#101217]/75 px-3 py-2.5 rounded-[2px]">
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
              <span className="font-pixel text-sm sm:text-base font-bold tracking-wider whitespace-nowrap">
                AFTER HOURS
              </span>
              <span className="text-[#94949F]" aria-hidden="true">/</span>
              <span className="font-mono text-xs sm:text-sm font-semibold tracking-[0.18em] text-[#D7B273]">
                {state.roomCode}
              </span>
              <StatusTag tone="brass">3D Manor</StatusTag>
              <StatusTag tone="info">Shared Display</StatusTag>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 text-xs text-[#A9A9B1]">
              {connectionStatus !== 'connected' && (
                <button
                  type="button"
                  onClick={() => void onRetryConnection?.()}
                  className="min-h-[38px] px-2.5 rounded-[2px] border-2 border-[#8F353B] bg-[#3B2226] text-[#EE8C93] flex items-center gap-1 capitalize hover:bg-[#4c2b30]"
                >
                  <RefreshCw className="w-3 h-3" aria-hidden="true" />
                  <span>{connectionStatus}</span>
                </button>
              )}
              <StatusTag tone="neutral" className="tabular-nums">
                {aliveCount} living · {state.players.length} total
              </StatusTag>
              <PixelButton variant="secondary" size="sm" onClick={() => void onLeave()} className="whitespace-nowrap">
                Exit Display
              </PixelButton>
            </div>
          </header>

          {showWebglFallback && (
            <PixelNotice
              tone="brass"
              icon={<AlertTriangle className="w-4 h-4 shrink-0 text-[#D7B273]" aria-hidden="true" />}
            >
              3D scene unavailable ({rendererStatus.reason ?? 'WebGL unavailable'}). Public narration and phase status remain active.
            </PixelNotice>
          )}

          <main className="flex-1 flex flex-col justify-center max-w-6xl w-full mx-auto">
            {state.pause.isPaused ? (
              <PauseOverlay
                state={state}
                onResume={async () => {}}
                onSendChat={async () => {}}
                resuming={false}
                transparentScene={true}
              />
            ) : isExileCinemaActive ? null : (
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
                transparentScene={true}
                phaseLabel={PHASE_LABELS[state.phase]}
                dayNumber={state.dayNumber}
              />
            )}
          </main>
        </div>

        <VotingResultsModal
          open={isResultsRevealOpen}
          voteStatus={state.voteStatus}
          disableBackdropBlur={true}
          hideCloseButton={Boolean(judgmentState)}
          revealRemainingMs={resultsRevealRemainingMs}
          willExile={willExileJudgment}
        />
        {exileVerdictBanner}
        {showExileCutTransition && (
          <div
            aria-hidden="true"
            data-exile-cut-dissolve="true"
            className="fixed inset-0 z-20 pointer-events-none bg-[#0d0f15]"
          />
        )}
      </div>
    );
  }

  const isLivingImposter = Boolean(
    !state.isDisplayMode &&
      state.self?.isAlive &&
      state.privateRole?.faction === 'imposter'
  );
  const selfImposterRoleName = isLivingImposter ? state.privateRole?.roleName : undefined;
  const selfImposterFaction = isLivingImposter ? state.privateRole?.faction : undefined;
  const fellowImposters =
    isLivingImposter && Array.isArray(state.privateRole?.fellowImposters)
      ? state.privateRole.fellowImposters
      : undefined;

  const activePromptNode = state.activePrompt
    ? (() => {
        const activePrompt = state.activePrompt;
        return (
          <NightActionPanel
            key={activePrompt.promptId}
            prompt={activePrompt}
            serverTime={state.serverTime}
            isPaused={state.pause.isPaused}
            sharedRemainingMs={remainingMs}
            submissionCutoffMs={NIGHT_ACTION_CUTOFF_MS}
            submitting={isBusy('nightAction')}
            onSubmit={(targetId, message, skip) =>
              submitNightActionWithFlight(
                activePrompt.promptId,
                activePrompt.title,
                targetId,
                message,
                skip
              )
            }
          />
        );
      })()
    : null;

  const votingNode =
    state.voteStatus && (state.phase === 'VOTING' || state.phase === 'EXECUTION')
      ? (() => {
          const voteStatus = state.voteStatus;
          return (
            <VotingPanel
              players={state.players}
              self={state.self}
              voteStatus={voteStatus}
              remainingMs={remainingMs}
              isPaused={state.pause.isPaused}
              submitting={isBusy('vote')}
              onVote={(targetId) => runAction('vote', () => onVote(targetId))}
              imposterAllies={
                !state.isDisplayMode &&
                state.self?.isAlive &&
                state.privateRole?.faction === 'imposter' &&
                state.privateRole.fellowImposters
                  ? state.privateRole.fellowImposters.map((ally) => ({
                      id: ally.id,
                      roleName: ally.roleName,
                    }))
                  : undefined
              }
            />
          );
        })()
      : null;

  const roleBriefingSection = (includeInlineDesktopCard: boolean) => {
    if (state.phase !== 'ROLE_BRIEFING' || !state.privateRole) return null;
    const eligibleHumans = state.players.filter((p) => p.isAlive && !p.isBot);
    const readyCount = eligibleHumans.filter((p) => p.briefingReady || p.isReady).length;
    const myReady = Boolean(state.self?.briefingReady || state.self?.isReady);
    return (
      <section className="space-y-3 sm:space-y-4">
        <PixelPanel tone="brass" className="p-3.5 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 bg-[#292A31]/88">
          <div className="space-y-1 min-w-0">
            <p className="font-pixel text-[11px] uppercase tracking-wider text-[#D7B273] tabular-nums">
              Private Role Briefing · {readyCount} of {eligibleHumans.length} ready
            </p>
            <p className="text-xs sm:text-sm text-[#E8D9B7] leading-relaxed">
              Review your role, ability, and objective carefully. The first night starts once every guest confirms ready.
            </p>
          </div>
          {state.self?.isAlive && (
            <PixelButton
              variant={myReady ? 'secondary' : 'primary'}
              size="lg"
              disabled={myReady || isBusy('briefingReady')}
              onClick={() => {
                audioEngine.unlock();
                if (onBriefingReady) {
                  void runAction('briefingReady', onBriefingReady);
                }
              }}
              className="whitespace-nowrap shrink-0"
            >
              {myReady ? (
                <>
                  <Check className="w-4 h-4 text-[#8ED0A6]" aria-hidden="true" />
                  <span>Ready — Waiting for Others</span>
                </>
              ) : isBusy('briefingReady') ? (
                <span>Confirming...</span>
              ) : (
                <span>I&apos;m Ready</span>
              )}
            </PixelButton>
          )}
        </PixelPanel>

        {includeInlineDesktopCard ? (
          <>
            <div className="hidden md:block">
              <PrivateRoleCard
                role={state.privateRole}
                revealed={true}
                onToggleReveal={setIsRoleRevealed}
                inlineMode={true}
              />
            </div>
            <div className="md:hidden">
              <PrivateRoleCard
                role={state.privateRole}
                revealed={isRoleRevealed}
                onToggleReveal={setIsRoleRevealed}
              />
            </div>
          </>
        ) : (
          <div className="flex flex-col gap-2">
            <PixelButton variant="secondary" size="md" fullWidth onClick={openRoleView}>
              Open Sealed Role Card
            </PixelButton>
          </div>
        )}
      </section>
    );
  };

  const roleAssignmentNotice =
    state.phase === 'ROLE_ASSIGNMENT' ? (
      <PixelPanel tone="brass" className="p-3.5 sm:p-5 bg-[#292A31]/88">
        <div className="space-y-1">
          <p className="text-sm font-semibold text-[#F4ECDA]">Your identity has been sealed</p>
          <p className="text-xs text-[#A9A9B1]">
            Role Briefing begins momentarily. Check My Role in the panel or the Role dock privately anytime.
          </p>
        </div>
      </PixelPanel>
    ) : null;

  const privateEventsSection =
    state.privateEvents.length > 0 ? (
      <section className="space-y-2.5 pt-0.5">
        <div className="flex items-center gap-2 font-pixel text-[10px] uppercase tracking-wider text-[#D7B273]">
          <Bell className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Private Notes · Visible only to you</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
          {[...state.privateEvents].reverse().slice(0, 6).map((ev) => (
            <PixelPanel key={ev.id} tone="deep" className="p-3 sm:p-4 space-y-1 bg-[#17191F]/88">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#F4ECDA]">{ev.title}</span>
                <span className="font-mono text-[#D7B273] shrink-0">Night {ev.nightNumber}</span>
              </div>
              <p className="text-xs sm:text-sm text-[#E8D9B7] leading-relaxed">{ev.message}</p>
            </PixelPanel>
          ))}
        </div>
      </section>
    ) : null;

  const pauseViewNode = state.pause.isPaused ? (
    <PauseOverlay
      state={state}
      onResume={async () => {
        await runAction('resume', onResume);
      }}
      onSendChat={onSendChat}
      resuming={isBusy('resume')}
      transparentScene={true}
    />
  ) : null;

  const victoryViewNode =
    state.phase === 'GAME_OVER' && state.victory ? (
      <section className="relative overflow-hidden rounded-[2px] border-2 border-[#B58A4A] bg-[#17191F]/82 p-4 sm:p-8 lg:p-10 space-y-5 sm:space-y-6 shadow-[0_6px_0_rgba(10,11,15,0.65)]">
        <div className="relative z-10 space-y-3 max-w-2xl">
          <StatusTag tone="brass" icon={<Trophy className="w-3 h-3 shrink-0" aria-hidden="true" />}>
            Match Concluded · {state.victory.totalDays} Days
          </StatusTag>
          <h1 className="font-display text-3xl sm:text-5xl lg:text-6xl text-[#F4ECDA] leading-tight">
            {state.victory.winningFaction === 'crew'
              ? 'Crew Victory'
              : state.victory.winningFaction === 'imposter'
              ? 'Imposter Victory'
              : 'Match Ended'}
          </h1>
          <p className="text-sm md:text-base text-[#E8D9B7] leading-relaxed">
            {state.victory.reason}
          </p>
        </div>

        {state.victory.independentWinners.length > 0 && (
          <div className="relative z-10 pt-4 border-t-2 border-dashed border-[#B58A4A]/50 space-y-2.5">
            <p className="font-pixel text-[11px] uppercase tracking-wider text-[#D7B273]">
              Independent Objectives Fulfilled
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {state.victory.independentWinners.map((w) => (
                <PixelPanel key={w.playerId} tone="brass" className="p-3.5 bg-[#292A31]/92">
                  <p className="text-sm font-semibold text-[#F4ECDA]">
                    {w.playerName} · {w.roleName}
                  </p>
                  <p className="text-xs text-[#A9A9B1] mt-1">{w.objective}</p>
                </PixelPanel>
              ))}
            </div>
          </div>
        )}

        <div className="relative z-10 pt-4 border-t-2 border-dashed border-[#464652] space-y-3">
          <p className="font-pixel text-[11px] uppercase tracking-wider text-[#E8D9B7]">
            Full Roster Revealed
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5">
            {state.victory.fullRoster.map((entry) => (
              <div
                key={entry.playerId}
                className={`px-3.5 py-3 rounded-[2px] border-2 flex items-center justify-between gap-2 ${
                  entry.won
                    ? 'bg-[#213329]/90 border-[#5F9E78]'
                    : 'bg-[#292A31]/92 border-[#464652]'
                }`}
              >
                <div className="min-w-0 space-y-1">
                  <p className="text-sm font-semibold text-[#F4ECDA] truncate">{entry.playerName}</p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs text-[#E8D9B7] truncate">{entry.roleName}</span>
                    <FactionBadge faction={entry.faction} />
                  </div>
                </div>
                <StatusTag tone={entry.won ? 'success' : 'muted'} className="shrink-0">
                  {entry.won ? 'Won' : 'Lost'}
                </StatusTag>
              </div>
            ))}
          </div>
        </div>

        <div className="relative z-10 flex flex-wrap items-center gap-3 pt-2">
          {isHost && (
            <PixelButton
              variant="primary"
              size="lg"
              disabled={isBusy('restart')}
              onClick={() => void runAction('restart', onRestart)}
              className="whitespace-nowrap"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              <span>Return to 3D Lobby</span>
            </PixelButton>
          )}

          {isSignedIn && state.isQaBotMatch ? (
            <StatusTag tone="brass">QA bot match · excluded from archives</StatusTag>
          ) : isSignedIn && onSaveArchive ? (
            <PixelButton
              variant="secondary"
              size="lg"
              disabled={archivedSaved || isBusy('archive')}
              onClick={() => {
                void runAction('archive', async () => {
                  const ok = await onSaveArchive();
                  if (ok) setArchivedSaved(true);
                });
              }}
              className="whitespace-nowrap"
            >
              {archivedSaved ? (
                <Check className="w-4 h-4 text-[#8ED0A6]" aria-hidden="true" />
              ) : (
                <Bookmark className="w-4 h-4 text-[#D7B273]" aria-hidden="true" />
              )}
              <span>{archivedSaved ? 'Saved to Archive' : 'Save to Archive'}</span>
            </PixelButton>
          ) : null}

          <PixelButton variant="ghost" size="lg" onClick={() => void onLeave()} className="whitespace-nowrap">
            <LogOut className="w-4 h-4" aria-hidden="true" />
            <span>Leave Room</span>
          </PixelButton>
        </div>
      </section>
    ) : null;

  const storyStage = (
    <div className="space-y-5">
      {showWebglFallback && (
        <PixelNotice
          tone="brass"
          icon={<AlertTriangle className="w-4 h-4 shrink-0 text-[#D7B273]" aria-hidden="true" />}
        >
          3D scene unavailable ({rendererStatus.reason ?? 'WebGL unavailable'}). Full gameplay HUD, prompts, voting, and chat remain active.
        </PixelNotice>
      )}

      {state.self && !state.self.isAlive && state.phase !== 'GAME_OVER' && (
        <PixelNotice tone="info" icon={<Skull className="w-4 h-4 text-[#95BCE5]" aria-hidden="true" />}>
          {isGhostInGhostRealm
            ? 'Inside the Ghost Realm sanctuary — roam freely and speak in Ghost chat.'
            : 'You have been eliminated and are now observing. Ghost chat is open in Chat.'}
        </PixelNotice>
      )}

      {pauseViewNode ?? victoryViewNode ?? (isExileCinemaActive ? null : (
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
            transparentScene={true}
            phaseLabel={PHASE_LABELS[state.phase]}
            dayNumber={state.dayNumber}
          />
          {activePromptNode}
          {votingNode}
          {roleBriefingSection(true)}
          {roleAssignmentNotice}
          {privateEventsSection}
        </>
      ))}
    </div>
  );

  const isNightTargetPrompt = Boolean(
    state.phase === 'NIGHT_ACTIONS' &&
      state.activePrompt &&
      !state.activePrompt.skipped &&
      state.activePrompt.requiresTarget &&
      !state.pause.isPaused
  );
  const isActiveMobileVote = Boolean(
    state.phase === 'VOTING' &&
      state.self?.isAlive &&
      state.voteStatus?.votingOpen &&
      !state.voteStatus.hasVoted &&
      !state.self?.votingAbandoned &&
      !state.pause.isPaused
  );
  const mobileTargetingActive = isNightTargetPrompt || isActiveMobileVote;

  const mobileEligibleTargetIds = useMemo(() => {
    if (isNightTargetPrompt && state.activePrompt) {
      return new Set(state.activePrompt.eligibleTargets.map((t) => t.id));
    }
    if (isActiveMobileVote) {
      return new Set(
        state.players
          .filter((p) => p.isAlive && p.id !== state.self?.id)
          .map((p) => p.id)
      );
    }
    return undefined;
  }, [
    isNightTargetPrompt,
    isActiveMobileVote,
    state.activePrompt,
    state.players,
    state.self?.id,
  ]);

  const roleUx = useMemo(() => deriveRoleUxState(state), [state]);

  const ineligibleReasonById = useMemo(() => {
    const map = new Map<string, string>();
    if (!mobileEligibleTargetIds) return map;
    for (const p of state.players) {
      if (mobileEligibleTargetIds.has(p.id)) continue;
      const restriction = roleUx.getTargetRestriction(p, mobileEligibleTargetIds);
      map.set(p.id, restriction.reason ?? `${p.name} cannot be targeted right now.`);
    }
    return map;
  }, [mobileEligibleTargetIds, state.players, roleUx]);

  const dragEnabled = Boolean(
    mobileTargetingActive &&
      mobileFocus === 'story' &&
      !roleOverlayOpen &&
      !chatOverlayOpen &&
      !privateNotesOpen &&
      !pauseViewNode &&
      !victoryViewNode
  );

  const { dragState, startCardPointerDown, consumeSuppressedClick } = useCardDrag({
    enabled: dragEnabled,
    eligibleTargetIds: mobileEligibleTargetIds ?? new Set<string>(),
    onStageTarget: (targetId, cardKey) => {
      setMobileFeedbackMessage(null);
      setPendingSkipConfirm(false);
      setPendingAbstainConfirm(false);
      setArmedCardKey(cardKey);
      if (isActiveMobileVote || cardKey === 'vote:ballot') {
        setStagedVoteTargetId(targetId);
      } else {
        setStagedNightTargetId(targetId);
      }
    },
    onInvalidDrop: (hoveredTargetId) => {
      if (hoveredTargetId) {
        setMobileFeedbackMessage(
          ineligibleReasonById.get(hoveredTargetId) ?? 'That guest cannot be selected.'
        );
      } else {
        setMobileFeedbackMessage('Dropped outside targets — previous choice kept.');
      }
    },
  });

  useEffect(() => {
    if (dragState?.isDragging && mobileTargetingActive && !targetOverlayOpen) {
      setTargetOverlayOpen(true);
    }
  }, [dragState?.isDragging, mobileTargetingActive, targetOverlayOpen]);

  useEffect(() => {
    if (
      targetOverlayOpen &&
      (!mobileTargetingActive ||
        mobileFocus !== 'story' ||
        roleOverlayOpen ||
        chatOverlayOpen ||
        privateNotesOpen ||
        state.pause.isPaused ||
        state.phase === 'GAME_OVER')
    ) {
      setTargetOverlayOpen(false);
    }
  }, [
    targetOverlayOpen,
    mobileTargetingActive,
    mobileFocus,
    roleOverlayOpen,
    chatOverlayOpen,
    privateNotesOpen,
    state.pause.isPaused,
    state.phase,
  ]);

  const mobileConfirmedTargetId =
    state.phase === 'NIGHT_ACTIONS' &&
    state.activePrompt?.submitted &&
    !state.activePrompt.skipped
      ? (state.activePrompt.submittedTargetId ?? null)
      : state.voteStatus?.hasVoted
      ? (state.voteStatus.myVoteTargetId ?? null)
      : null;

  const mobileSelectedTargetId = isActiveMobileVote
    ? stagedVoteTargetId
    : isNightTargetPrompt
    ? stagedNightTargetId
    : null;

  const mobileStagedTargetName = mobileSelectedTargetId
    ? state.players.find((p) => p.id === mobileSelectedTargetId)?.name ?? null
    : null;

  const hoveredDragPlayerName = dragState?.hoveredTargetId
    ? state.players.find((p) => p.id === dragState.hoveredTargetId)?.name ?? null
    : null;

  const nightAllyWarning = useMemo(() => {
    if (
      state.phase !== 'NIGHT_ACTIONS' ||
      !roleUx.isSilencerPrompt ||
      !stagedNightTargetId ||
      !mobileEligibleTargetIds?.has(stagedNightTargetId)
    ) {
      return null;
    }
    const targetPlayer = state.players.find((p) => p.id === stagedNightTargetId);
    if (!targetPlayer) return null;
    return roleUx.getTargetRestriction(targetPlayer, mobileEligibleTargetIds).warning ?? null;
  }, [state.phase, state.players, roleUx, stagedNightTargetId, mobileEligibleTargetIds]);

  const handleCloseTargetOverlay = () => {
    setTargetOverlayOpen(false);
    setArmedCardKey(null);
    setMobileFeedbackMessage(null);
    setStagedNightTargetId(state.activePrompt?.submittedTargetId ?? null);
    setStagedVoteTargetId(state.voteStatus?.myVoteTargetId ?? null);
  };

  const handlePressSkillCard = (card: SkillCardModel) => {
    if (consumeSuppressedClick()) return;
    setMobileFeedbackMessage(null);
    if (card.kind === 'skip') {
      setPendingAbstainConfirm(false);
      setPendingSkipConfirm((prev) => !prev);
      setArmedCardKey(null);
      return;
    }
    if (card.kind === 'abstain') {
      setPendingSkipConfirm(false);
      setPendingAbstainConfirm((prev) => !prev);
      setArmedCardKey(null);
      return;
    }
    if (card.kind === 'ready') {
      audioEngine.unlock();
      if (onBriefingReady) {
        void runAction('briefingReady', onBriefingReady);
      }
      return;
    }
    if (card.kind === 'role') {
      openRoleView();
      return;
    }
    if (card.kind === 'notes') {
      setPrivateNotesOpen(true);
      return;
    }
    if (card.kind === 'primary') {
      setPendingSkipConfirm(false);
      setPendingAbstainConfirm(false);
      if (card.requiresTarget) {
        setArmedCardKey(card.key);
        setTargetOverlayOpen(true);
        return;
      }
      setArmedCardKey((prev) => (prev === card.key ? null : card.key));
    }
  };

  const rawOverlayNotices: OverlayNoticeItem[] = [];
  if (state.self && !state.self.isAlive && state.phase !== 'GAME_OVER') {
    rawOverlayNotices.push({
      id: `eliminated:${state.phase}`,
      tone: 'info',
      text: isGhostInGhostRealm
        ? 'Ghost Realm — roam freely and use Ghost chat.'
        : 'Eliminated — Ghost chat is open in Chat.',
      dismissible: true,
    });
  }
  if (state.phase === 'ROLE_BRIEFING' && state.privateRole) {
    const eligibleHumans = state.players.filter((p) => p.isAlive && !p.isBot);
    const readyCount = eligibleHumans.filter((p) => p.briefingReady || p.isReady).length;
    rawOverlayNotices.push({
      id: `briefing:${state.dayNumber}`,
      tone: 'brass',
      text: `Role Briefing · ${readyCount} of ${eligibleHumans.length} ready — inspect role card and confirm below.`,
      dismissible: true,
    });
  } else if (state.phase === 'ROLE_ASSIGNMENT') {
    rawOverlayNotices.push({
      id: 'assignment',
      tone: 'brass',
      text: 'Identity sealed — Briefing opens momentarily (Role dock stays ready).',
      dismissible: true,
    });
  }
  if (mobileFeedbackMessage) {
    rawOverlayNotices.push({
      id: `feedback:${mobileFeedbackMessage}`,
      tone: 'crimson',
      text: mobileFeedbackMessage,
      dismissible: true,
    });
  } else if (
    roleUx.restrictionNotice &&
    (roleUx.nightOneTruceActive ||
      roleUx.sheriffRechargingTonight ||
      Boolean(roleUx.doctorBlockedTargetName && state.phase === 'NIGHT_ACTIONS') ||
      (state.phase === 'NIGHT_ACTIONS' && roleUx.statusBadge === 'Waiting Target'))
  ) {
    rawOverlayNotices.push({
      id: `role-ux:${state.phase}:${state.dayNumber}`,
      tone: roleUx.nightOneTruceActive ? 'crimson' : 'brass',
      text: roleUx.restrictionNotice,
      dismissible: true,
    });
  }

  const visibleOverlayNotices = rawOverlayNotices.filter(
    (n) => !dismissedNoticeIds.has(n.id)
  );
  const landscapeOverlayNotices = visibleOverlayNotices.filter(
    (n) => n.id !== 'assignment' && !n.id.startsWith('briefing:')
  );

  const mobileNoticeOverlaySlot =
    visibleOverlayNotices.length > 0 ? (
      <NoticeOverlayLayer
        notices={visibleOverlayNotices}
        onDismiss={(id) => {
          setDismissedNoticeIds((prev) => {
            const next = new Set(prev);
            next.add(id);
            return next;
          });
        }}
      />
    ) : undefined;

  const fullScreenMobileNode = pauseViewNode ?? victoryViewNode;

  const showMobileInteractiveDeck =
    !fullScreenMobileNode &&
    !isExileCinemaActive &&
    state.phase !== 'LOBBY' &&
    state.phase !== 'VICTORY_CHECK';

  const mobileDeckCards = showMobileInteractiveDeck
    ? buildSkillDeckCards(state, {
        armedCardKey,
        stagedTargetName: mobileStagedTargetName,
        pendingSkipConfirm,
        pendingAbstainConfirm,
        submissionClosed: nightCutoffClosed,
      })
    : [];

  const overlayActiveCard =
    mobileDeckCards.find((c) => c.requiresTarget && !c.disabled) ?? null;

  const mobileSkillDeckSlot = showMobileInteractiveDeck ? (
    <div className="space-y-1.5">
      {nightCutoffClosed && (
        <NightCutoffClosedBanner
          remainingLabel={
            remainingMs !== null ? `${Math.max(0, Math.ceil(remainingMs / 1000))}s` : undefined
          }
        />
      )}
      <SkillDeck
        state={state}
        armedCardKey={armedCardKey}
        stagedTargetName={mobileStagedTargetName}
        pendingSkipConfirm={pendingSkipConfirm}
        pendingAbstainConfirm={pendingAbstainConfirm}
        draggingCardKey={dragState?.isDragging ? dragState.cardKey : null}
        submissionClosed={nightCutoffClosed}
        layout="showcase"
        onPressCard={handlePressSkillCard}
        onCardPointerDown={(card, e) => startCardPointerDown(card.key, card.title, e)}
      />
    </div>
  ) : undefined;

  const mobileConfirmDockSlot =
    showMobileInteractiveDeck &&
    Boolean(
      (state.phase === 'NIGHT_ACTIONS' && state.activePrompt) ||
        (state.voteStatus && (state.phase === 'VOTING' || state.phase === 'EXECUTION')) ||
        mobileFeedbackMessage
    ) ? (
      <ActionConfirmDock
        prompt={state.phase === 'NIGHT_ACTIONS' ? state.activePrompt : null}
        stagedTargetId={stagedNightTargetId}
        tipMessage={mobileTipMessage}
        onChangeTipMessage={setMobileTipMessage}
        pendingSkipConfirm={pendingSkipConfirm}
        onRequestSkipConfirm={() => setPendingSkipConfirm(true)}
        onCancelSkipConfirm={() => setPendingSkipConfirm(false)}
        onConfirmNightAction={async (targetId, message) => {
          const prompt = state.activePrompt;
          if (!prompt) return false;
          const ok = await submitNightActionWithFlight(
            prompt.promptId,
            prompt.title,
            targetId,
            message,
            false
          );
          if (ok) {
            setArmedCardKey(null);
            setMobileFeedbackMessage(null);
            setTargetOverlayOpen(false);
          }
          return ok;
        }}
        onConfirmSkipTonight={async () => {
          const prompt = state.activePrompt;
          if (!prompt) return false;
          const ok = await submitNightActionWithFlight(
            prompt.promptId,
            'Skip Tonight',
            null,
            undefined,
            true
          );
          if (ok) {
            setPendingSkipConfirm(false);
            setArmedCardKey(null);
            setMobileFeedbackMessage(null);
            setTargetOverlayOpen(false);
          }
          return ok;
        }}
        voteStatus={
          state.phase === 'VOTING' || state.phase === 'EXECUTION' ? state.voteStatus : null
        }
        self={state.self}
        players={state.players}
        stagedVoteTargetId={stagedVoteTargetId}
        pendingAbstainConfirm={pendingAbstainConfirm}
        onRequestAbstainConfirm={() => setPendingAbstainConfirm(true)}
        onCancelAbstainConfirm={() => setPendingAbstainConfirm(false)}
        onConfirmVote={async (targetId) => {
          const ok = await runAction('vote', () => onVote(targetId));
          if (ok) {
            setPendingAbstainConfirm(false);
            setArmedCardKey(null);
            setMobileFeedbackMessage(null);
            setTargetOverlayOpen(false);
            if (targetId === null) setStagedVoteTargetId(null);
          }
          return ok;
        }}
        imposterAllies={fellowImposters?.map((ally) => ({
          id: ally.id,
          roleName: ally.roleName,
        }))}
        nightAllyWarning={nightAllyWarning}
        remainingMs={remainingMs}
        isPaused={state.pause.isPaused}
        submitting={isBusy('nightAction') || isBusy('vote')}
        feedbackMessage={mobileFeedbackMessage}
        submissionClosed={nightCutoffClosed}
      />
    ) : undefined;

  const rolePanelContent = (
    <div className="flex flex-col items-center">
      {state.privateRole ? (
        <PrivateRoleCard
          role={state.privateRole}
          revealed={isRoleRevealed}
          onToggleReveal={setIsRoleRevealed}
        />
      ) : (
        <PixelPanel tone="slate" className="w-full p-8 text-center bg-[#292A31]/88">
          <p className="text-sm text-[#A9A9B1]">No secret role is assigned yet.</p>
        </PixelPanel>
      )}
    </div>
  );

  const playersPanelContent = (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-2xl text-[#F4ECDA] tabular-nums">
          Guests ({aliveCount}/{state.players.length})
        </h2>
        <div className="flex items-center gap-2">
          {isHost && state.phase !== 'GAME_OVER' && (
            <PixelButton
              variant="danger"
              size="sm"
              disabled={isBusy('endMatch')}
              onClick={() => void runAction('endMatch', onEndMatch)}
              className="whitespace-nowrap"
            >
              <StopCircle className="w-3.5 h-3.5" aria-hidden="true" />
              <span>End Match</span>
            </PixelButton>
          )}
          <PixelButton
            variant="ghost"
            size="sm"
            onClick={() => void onLeave()}
            className="whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Leave</span>
          </PixelButton>
        </div>
      </div>

      <PlayerListPanel
        players={state.players}
        self={state.self}
        isLobby={false}
        canTransferHost={isHost}
        onTransferHost={async (id) => {
          await runAction('transferHost', () => onTransferHost(id));
        }}
        selfRoleName={selfImposterRoleName}
        selfFaction={selfImposterFaction}
        fellowImposters={fellowImposters}
      />
    </div>
  );

  const selectedPlayer = selectedPlayerId
    ? state.players.find((p) => p.id === selectedPlayerId) ?? null
    : null;
  const selectedAllyInfo =
    selectedPlayer && fellowImposters
      ? fellowImposters.find((a) => a.id === selectedPlayer.id)
      : undefined;

  const actionWaiting = Boolean(
    (state.activePrompt && !state.activePrompt.submitted) ||
      (state.phase === 'VOTING' &&
        state.self?.isAlive &&
        state.voteStatus?.votingOpen &&
        !state.voteStatus.hasVoted) ||
      (state.phase === 'ROLE_BRIEFING' &&
        state.self?.isAlive &&
        !(state.self.briefingReady || state.self.isReady))
  );

  if (isLandscapeHud) {
    return (
      <div
        data-game-mode="3d"
        data-3d-stage="4"
        data-landscape-hud="true"
        className="fixed inset-0 h-[100dvh] w-full overflow-hidden bg-transparent text-[#E8D9B7]"
      >
        <GothicManorCanvas
          sceneInput={sceneInput}
          onStatusChange={setRendererStatus}
          registerMovementHandler={registerMovementHandler}
          skillPulseTrigger={skillPulseTrigger}
          activeGhostStationIds={state.forgottenEvidence?.ghostProgress?.activeStationIds}
          onNearbyGhostStationChange={setNearbyGhostStationId}
          getMovementIntent={getIntentVector}
        />
        <NightSkillCardFlight flight={skillFlight} onClear={clearSkillFlight} />
        <LandscapeOrientationGate />

        <LandscapeTopBar
          roomCode={state.roomCode}
          phaseLabel={PHASE_LABELS[state.phase]}
          dayNumber={state.dayNumber}
          remainingMs={remainingMs}
          isPaused={state.pause.isPaused}
          isDisplayMode={false}
          connectionStatus={connectionStatus}
          onRetryConnection={onRetryConnection}
          aliveCount={aliveCount}
          totalCount={state.players.length}
          unreadChatCount={unreadChatCount}
          canPause={canPause}
          pausing={isBusy('pause')}
          onPause={() => void runAction('pause', onPause)}
          canAdvance={canAdvance}
          advancing={isBusy('advance')}
          onAdvance={() => void runAction('advance', onAdvance)}
          playersOpen={landscapePlayersOpen}
          chatOpen={chatOverlayOpen}
          settingsOpen={landscapeSettingsOpen}
          onTogglePlayers={toggleLandscapePlayers}
          onToggleChat={toggleChatOverlay}
          onToggleSettings={toggleLandscapeSettings}
        />

        <GhostEvidencePanel
          evidence={state.forgottenEvidence}
          isGhost={isGhostInGhostRealm}
          isDisplayMode={false}
          isPaused={state.pause.isPaused}
          nearbyStationId={nearbyGhostStationId}
          serverTime={state.serverTime}
          landscapeMode={true}
          onSubmitTask={
            onSubmitGhostTask ??
            (async () => ({ ok: false, error: 'Ghost shrine tasks unavailable.' }))
          }
        />

        <VirtualJoystick
          active={movementActive}
          onMove={setJoystickVector}
          bottomOffsetPx={16}
          allowWide={true}
        />

        {(fullScreenMobileNode || error || showWebglFallback) && (
          <div className="fixed inset-x-0 top-14 bottom-0 z-30 overflow-y-auto overscroll-contain px-safe pb-safe flex flex-col items-center pointer-events-none">
            <div className="w-full max-w-4xl py-2 space-y-2.5 pointer-events-auto">
              {error && (
                <PixelNotice tone="error" icon={<AlertCircle className="w-4 h-4 text-[#EE8C93]" aria-hidden="true" />}>
                  {error}
                </PixelNotice>
              )}
              {showWebglFallback && (
                <PixelNotice
                  tone="brass"
                  icon={<AlertTriangle className="w-4 h-4 shrink-0 text-[#D7B273]" aria-hidden="true" />}
                >
                  3D scene unavailable ({rendererStatus.reason ?? 'WebGL unavailable'}). Match controls continue normally.
                </PixelNotice>
              )}
              {fullScreenMobileNode}
            </div>
          </div>
        )}

        {!fullScreenMobileNode && !isExileCinemaActive && (
          <LandscapeNarratorBanner
            event={state.narrator}
            captionsEnabled={captionsEnabled}
            isPaused={state.pause.isPaused}
          />
        )}

        {!fullScreenMobileNode && !isExileCinemaActive && landscapeOverlayNotices.length > 0 && (() => {
          const notice = landscapeOverlayNotices[0];
          const toneClasses =
            notice.tone === 'crimson'
              ? 'bg-[#2B1B1F]/95 border-[#8F353B] text-[#F4ECDA]'
              : notice.tone === 'info'
                ? 'bg-[#19202B]/95 border-[#5E86B0] text-[#E8D9B7]'
                : 'bg-[#1F1C16]/95 border-[#B58A4A] text-[#F4ECDA]';
          return (
            <div
              data-landscape-notice-banner="true"
              aria-live="polite"
              className="fixed top-[6.85rem] left-1/2 -translate-x-1/2 z-20 max-w-sm w-[calc(100vw-2rem)] pointer-events-none flex justify-center"
            >
              <div
                className={`pointer-events-auto rounded-[2px] border-2 px-3 py-1.5 flex items-center justify-between gap-2 shadow-[0_3px_0_rgba(10,11,15,0.75)] ${toneClasses}`}
              >
                <p className="text-[11px] leading-snug line-clamp-2">{notice.text}</p>
                {notice.dismissible !== false && (
                  <button
                    type="button"
                    onClick={() => {
                      setDismissedNoticeIds((prev) => {
                        const next = new Set(prev);
                        next.add(notice.id);
                        return next;
                      });
                    }}
                    aria-label="Dismiss notice"
                    className="shrink-0 min-w-[44px] min-h-[44px] rounded-[2px] border border-[#464652] bg-[#101217]/80 text-[#A9A9B1] hover:text-[#F4ECDA] flex items-center justify-center"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          );
        })()}

        {showMobileInteractiveDeck && (
          <LandscapeCardDeck
            state={state}
            cards={mobileDeckCards}
            expanded={landscapeDeckExpanded}
            onToggleExpanded={() => setLandscapeDeckExpanded((v) => !v)}
            armedCardKey={armedCardKey}
            draggingCardKey={dragState?.isDragging ? dragState.cardKey : null}
            pendingSkipConfirm={pendingSkipConfirm}
            pendingAbstainConfirm={pendingAbstainConfirm}
            submissionClosed={nightCutoffClosed}
            submitting={isBusy('nightAction') || isBusy('vote') || isBusy('briefingReady')}
            remainingMs={remainingMs}
            onPressCard={(card) => {
              handlePressSkillCard(card);
              if (card.kind === 'role' || card.kind === 'notes' || card.kind === 'ready') {
                setLandscapeDeckExpanded(false);
              }
            }}
            onCardPointerDown={(card, e) => startCardPointerDown(card.key, card.title, e)}
            onConfirmSkipTonight={async () => {
              const prompt = state.activePrompt;
              if (!prompt) return false;
              const ok = await submitNightActionWithFlight(
                prompt.promptId,
                'Skip Tonight',
                null,
                undefined,
                true
              );
              if (ok) {
                setPendingSkipConfirm(false);
                setArmedCardKey(null);
                setLandscapeDeckExpanded(false);
              }
              return ok;
            }}
            onCancelSkipConfirm={() => setPendingSkipConfirm(false)}
            onConfirmAbstain={async () => {
              const ok = await runAction('vote', () => onVote(null));
              if (ok) {
                setPendingAbstainConfirm(false);
                setArmedCardKey(null);
                setStagedVoteTargetId(null);
                setLandscapeDeckExpanded(false);
              }
              return ok;
            }}
            onCancelAbstainConfirm={() => setPendingAbstainConfirm(false)}
            onConfirmSelfAction={async () => {
              const prompt = state.activePrompt;
              if (!prompt) return false;
              const ok = await submitNightActionWithFlight(
                prompt.promptId,
                prompt.title,
                null,
                undefined,
                false
              );
              if (ok) {
                setArmedCardKey(null);
                setLandscapeDeckExpanded(false);
              }
              return ok;
            }}
          />
        )}

        <LandscapeChatDrawer
          open={chatOverlayOpen}
          onClose={closeChatOverlay}
          allowedChannels={state.allowedChatChannels}
          chat={state.chat}
          phase={state.phase}
          self={state.self}
          isPaused={state.pause.isPaused}
          isDisplayMode={state.isDisplayMode}
          onSend={onSendChat}
          activeChannel={mobileChatChannel}
          onActiveChannelChange={setMobileChatChannel}
          draft={mobileChatDraft}
          onDraftChange={setMobileChatDraft}
        />

        <LandscapePlayersDrawer
          open={landscapePlayersOpen}
          onClose={() => setLandscapePlayersOpen(false)}
          players={state.players}
          self={state.self}
          aliveCount={aliveCount}
          isHost={isHost}
          isDisplayMode={state.isDisplayMode}
          onTransferHost={async (id) => {
            await runAction('transferHost', () => onTransferHost(id));
          }}
          selfRoleName={selfImposterRoleName}
          selfFaction={selfImposterFaction}
          fellowImposters={fellowImposters}
        />

        <LandscapeSettingsDrawer
          open={landscapeSettingsOpen}
          onClose={() => setLandscapeSettingsOpen(false)}
          isDisplayMode={false}
          isHost={isHost}
          canEndMatch={state.phase !== 'GAME_OVER'}
          endingMatch={isBusy('endMatch')}
          muted={muted}
          onToggleMute={() => setMuted((m) => !m)}
          captionsEnabled={captionsEnabled}
          onToggleCaptions={() => setCaptionsEnabled((c) => !c)}
          textSpeed={textSpeed}
          onChangeTextSpeed={setTextSpeed}
          onEndMatch={() => {
            setLandscapeSettingsOpen(false);
            void runAction('endMatch', onEndMatch);
          }}
          onLeave={() => void onLeave()}
        />

        <PrivateRoleOverlay
          open={roleOverlayOpen}
          role={state.privateRole}
          revealed={isRoleRevealed}
          onToggleReveal={setIsRoleRevealed}
          onClose={closeRoleOverlay}
          landscapeMode={true}
        />

        {privateNotesOpen && (
          <div
            className="fixed inset-0 z-50 bg-[#0A0B0F]/86 flex items-center justify-center p-3 pb-safe"
            role="dialog"
            aria-modal="true"
            aria-label="Private notes"
            onClick={(e) => {
              if (e.target === e.currentTarget) setPrivateNotesOpen(false);
            }}
          >
            <PixelPanel tone="brass" className="w-full max-w-md max-h-[82dvh] flex flex-col p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 pb-2 border-b-2 border-[#464652]">
                <div className="flex items-center gap-2 font-pixel text-[10px] uppercase tracking-wider text-[#D7B273]">
                  <Bell className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Private Notes · Visible only to you</span>
                </div>
                <button
                  type="button"
                  onClick={() => setPrivateNotesOpen(false)}
                  aria-label="Close private notes"
                  className="min-w-[44px] min-h-[44px] rounded-[2px] border-2 border-[#464652] bg-[#17191F] text-[#E8D9B7] flex items-center justify-center"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              <div className="overflow-y-auto overscroll-contain space-y-2 pr-0.5">
                {[...state.privateEvents].reverse().map((ev) => (
                  <PixelPanel key={ev.id} tone="deep" className="p-3 space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[#F4ECDA]">{ev.title}</span>
                      <span className="font-mono text-[#D7B273] shrink-0">Night {ev.nightNumber}</span>
                    </div>
                    <p className="text-xs text-[#E8D9B7] leading-relaxed">{ev.message}</p>
                  </PixelPanel>
                ))}
              </div>
            </PixelPanel>
          </div>
        )}

        <TargetSelectionOverlay
          open={targetOverlayOpen}
          state={state}
          activeCard={overlayActiveCard}
          prompt={state.phase === 'NIGHT_ACTIONS' ? state.activePrompt : null}
          voteStatus={state.phase === 'VOTING' ? state.voteStatus : null}
          eligibleTargetIds={mobileEligibleTargetIds ?? new Set<string>()}
          stagedTargetId={mobileSelectedTargetId}
          confirmedTargetId={mobileConfirmedTargetId}
          tipMessage={mobileTipMessage}
          onChangeTipMessage={setMobileTipMessage}
          dragState={dragState}
          remainingMs={remainingMs}
          isPaused={state.pause.isPaused}
          submitting={isBusy('nightAction') || isBusy('vote')}
          feedbackMessage={mobileFeedbackMessage}
          landscapeMode={true}
          onSelectTarget={(targetId) => {
            setMobileFeedbackMessage(null);
            setPendingSkipConfirm(false);
            setPendingAbstainConfirm(false);
            if (isActiveMobileVote) {
              setStagedVoteTargetId(targetId);
            } else {
              setStagedNightTargetId(targetId);
            }
          }}
          onCardPointerDown={(card, e) => startCardPointerDown(card.key, card.title, e)}
          onConfirmNightAction={async (targetId, message) => {
            const prompt = state.activePrompt;
            if (!prompt) return false;
            const ok = await submitNightActionWithFlight(
              prompt.promptId,
              prompt.title,
              targetId,
              message,
              false
            );
            if (ok) {
              setArmedCardKey(null);
              setMobileFeedbackMessage(null);
              setLandscapeDeckExpanded(false);
            }
            return ok;
          }}
          onConfirmSkipTonight={async () => {
            const prompt = state.activePrompt;
            if (!prompt) return false;
            const ok = await submitNightActionWithFlight(
              prompt.promptId,
              'Skip Tonight',
              null,
              undefined,
              true
            );
            if (ok) {
              setPendingSkipConfirm(false);
              setArmedCardKey(null);
              setMobileFeedbackMessage(null);
              setLandscapeDeckExpanded(false);
            }
            return ok;
          }}
          onConfirmVote={async (targetId) => {
            const ok = await runAction('vote', () => onVote(targetId));
            if (ok) {
              setPendingAbstainConfirm(false);
              setArmedCardKey(null);
              setMobileFeedbackMessage(null);
              setLandscapeDeckExpanded(false);
              if (targetId === null) setStagedVoteTargetId(null);
            }
            return ok;
          }}
          onInvalidTargetTap={(_player, reason) => {
            setMobileFeedbackMessage(reason ?? 'That guest cannot be selected.');
          }}
          onClose={handleCloseTargetOverlay}
        />

        <VotingResultsModal
          open={isResultsRevealOpen}
          voteStatus={state.voteStatus}
          disableBackdropBlur={true}
          hideCloseButton={Boolean(judgmentState)}
          revealRemainingMs={resultsRevealRemainingMs}
          willExile={willExileJudgment}
        />
        {exileVerdictBanner}
        {showExileCutTransition && (
          <div
            aria-hidden="true"
            data-exile-cut-dissolve="true"
            className="fixed inset-0 z-20 pointer-events-none bg-[#0d0f15]"
          />
        )}
        <DragOverlayGhost dragState={dragState} hoveredPlayerName={hoveredDragPlayerName} />
      </div>
    );
  }

  return (
    <div data-game-mode="3d" data-3d-stage="4" className="relative min-h-[100dvh] bg-transparent">
      <GothicManorCanvas
        sceneInput={sceneInput}
        onStatusChange={setRendererStatus}
        registerMovementHandler={registerMovementHandler}
        skillPulseTrigger={skillPulseTrigger}
        activeGhostStationIds={state.forgottenEvidence?.ghostProgress?.activeStationIds}
        onNearbyGhostStationChange={setNearbyGhostStationId}
        getMovementIntent={getIntentVector}
      />
      <NightSkillCardFlight flight={skillFlight} onClear={clearSkillFlight} />
      <LandscapeOrientationGate />
      <VirtualJoystick active={movementActive} onMove={setJoystickVector} />
      <GhostEvidencePanel
        evidence={state.forgottenEvidence}
        isGhost={isGhostInGhostRealm}
        isDisplayMode={false}
        isPaused={state.pause.isPaused}
        nearbyStationId={nearbyGhostStationId}
        serverTime={state.serverTime}
        onSubmitTask={
          onSubmitGhostTask ??
          (async () => ({ ok: false, error: 'Ghost shrine tasks unavailable.' }))
        }
      />

      <GameViewportShell
        transparentCanvas={true}
        header={
          <CompactGameHeader
            phaseLabel={PHASE_LABELS[state.phase]}
            dayNumber={state.dayNumber}
            roomCode={state.roomCode}
            modeBadge={
              <StatusTag tone="brass" className="hidden sm:inline-flex">
                3D Manor
              </StatusTag>
            }
            remainingMs={remainingMs}
            isPaused={state.pause.isPaused}
            connectionStatus={connectionStatus}
            onRetryConnection={onRetryConnection}
            canPause={canPause}
            pausing={isBusy('pause')}
            onPause={() => void runAction('pause', onPause)}
            canAdvance={canAdvance}
            advancing={isBusy('advance')}
            onAdvance={() => void runAction('advance', onAdvance)}
          />
        }
        errorBanner={
          error ? (
            <PixelNotice tone="error" icon={<AlertCircle className="w-4 h-4 text-[#EE8C93]" aria-hidden="true" />}>
              {error}
            </PixelNotice>
          ) : undefined
        }
        mobileNarratorSlot={
          <FixedNarratorStage
            event={state.narrator}
            remainingMs={remainingMs}
            isPaused={state.pause.isPaused}
            textSpeed={textSpeed}
            onChangeTextSpeed={setTextSpeed}
            muted={muted}
            onToggleMute={() => setMuted((m) => !m)}
            captionsEnabled={captionsEnabled}
            onToggleCaptions={() => setCaptionsEnabled((c) => !c)}
            transparentScene={true}
            phaseLabel={PHASE_LABELS[state.phase]}
            dayNumber={state.dayNumber}
          />
        }
        mobileRosterSlot={undefined}
        mobileStageActionSlot={undefined}
        mobileNoticeOverlaySlot={mobileNoticeOverlaySlot}
        mobileSkillDeckSlot={mobileSkillDeckSlot}
        mobileConfirmDockSlot={mobileConfirmDockSlot}
        mobileFullScreenSlot={fullScreenMobileNode}
        mobileFullRosterSlot={
          <div className="space-y-2.5">
            {showWebglFallback && (
              <PixelNotice
                tone="brass"
                icon={<AlertTriangle className="w-4 h-4 shrink-0 text-[#D7B273]" aria-hidden="true" />}
              >
                3D scene unavailable ({rendererStatus.reason ?? 'WebGL unavailable'}). Match controls continue normally.
              </PixelNotice>
            )}
            <PlayerRosterStage
              players={state.players}
              self={state.self}
              isDisplayMode={state.isDisplayMode}
              selfRoleName={selfImposterRoleName}
              selfFaction={selfImposterFaction}
              fellowImposters={fellowImposters}
              mode="expanded"
              isHost={isHost}
              showEndMatch={isHost && state.phase !== 'GAME_OVER'}
              endingMatch={isBusy('endMatch')}
              onEndMatch={() => void runAction('endMatch', onEndMatch)}
              onSelectPlayer={(p) => setSelectedPlayerId(p.id)}
            />
          </div>
        }
        mobileFocus={mobileFocus}
        hasFullScreenContent={Boolean(fullScreenMobileNode)}
        desktopMainSlot={storyStage}
        desktopSidebarSlot={
          <>
            <div
              className="grid grid-cols-3 gap-1 p-1 bg-[#101217]/90 border-2 border-[#464652] rounded-[2px]"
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
                    className={`min-h-[40px] px-2 py-2 rounded-[2px] border-2 font-pixel text-[10px] uppercase flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#3A3022] border-[#B58A4A] text-[#F4ECDA]'
                        : 'border-transparent text-[#A9A9B1] hover:text-[#F4ECDA]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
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
          </>
        }
        bottomDock={
          <BottomGameDock
            activeFocus={mobileFocus}
            roleOpen={roleOverlayOpen}
            chatOpen={chatOverlayOpen}
            hasRole={Boolean(state.privateRole)}
            actionWaiting={actionWaiting}
            unreadChatCount={unreadChatCount}
            aliveCount={aliveCount}
            onSelectStory={selectMobileStory}
            onToggleRole={toggleRoleOverlay}
            onSelectPlayers={selectMobilePlayers}
            onToggleChat={toggleChatOverlay}
          />
        }
        overlays={
          <>
            <VotingResultsModal
              open={isResultsRevealOpen}
              voteStatus={state.voteStatus}
              disableBackdropBlur={true}
              hideCloseButton={Boolean(judgmentState)}
              revealRemainingMs={resultsRevealRemainingMs}
              willExile={willExileJudgment}
            />
            {exileVerdictBanner}
            {showExileCutTransition && (
              <div
                aria-hidden="true"
                data-exile-cut-dissolve="true"
                className="fixed inset-0 z-20 pointer-events-none bg-[#0d0f15]"
              />
            )}

            <PrivateRoleOverlay
              open={roleOverlayOpen}
              role={state.privateRole}
              revealed={isRoleRevealed}
              onToggleReveal={setIsRoleRevealed}
              onClose={closeRoleOverlay}
            />

            <ChatBottomSheet
              open={chatOverlayOpen}
              onClose={closeChatOverlay}
              allowedChannels={state.allowedChatChannels}
              chat={state.chat}
              phase={state.phase}
              self={state.self}
              isPaused={state.pause.isPaused}
              isDisplayMode={state.isDisplayMode}
              onSend={onSendChat}
              activeChannel={mobileChatChannel}
              onActiveChannelChange={setMobileChatChannel}
              draft={mobileChatDraft}
              onDraftChange={setMobileChatDraft}
            />

            <PlayerDetailOverlay
              player={selectedPlayer}
              self={state.self}
              roomCode={state.roomCode}
              isDisplayMode={state.isDisplayMode}
              canTransferHost={isHost}
              transferring={isBusy('transferHost')}
              onTransferHost={async (id) => {
                await runAction('transferHost', () => onTransferHost(id));
              }}
              selfRoleName={selfImposterRoleName}
              allyInfo={selectedAllyInfo}
              onClose={() => setSelectedPlayerId(null)}
            />

            {privateNotesOpen && (
              <div
                className="md:hidden fixed inset-0 z-50 bg-[#0A0B0F]/86 flex items-end sm:items-center justify-center p-3 pb-safe"
                role="dialog"
                aria-modal="true"
                aria-label="Private notes"
                onClick={(e) => {
                  if (e.target === e.currentTarget) setPrivateNotesOpen(false);
                }}
              >
                <PixelPanel tone="brass" className="w-full max-w-md max-h-[75dvh] flex flex-col p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b-2 border-[#464652]">
                    <div className="flex items-center gap-2 font-pixel text-[10px] uppercase tracking-wider text-[#D7B273]">
                      <Bell className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Private Notes · Visible only to you</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPrivateNotesOpen(false)}
                      aria-label="Close private notes"
                      className="w-9 h-9 rounded-[2px] border-2 border-[#464652] bg-[#17191F] text-[#E8D9B7] flex items-center justify-center"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                  <div className="overflow-y-auto overscroll-contain space-y-2 pr-0.5">
                    {[...state.privateEvents].reverse().map((ev) => (
                      <PixelPanel key={ev.id} tone="deep" className="p-3 space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-[#F4ECDA]">{ev.title}</span>
                          <span className="font-mono text-[#D7B273] shrink-0">Night {ev.nightNumber}</span>
                        </div>
                        <p className="text-xs text-[#E8D9B7] leading-relaxed">{ev.message}</p>
                      </PixelPanel>
                    ))}
                  </div>
                </PixelPanel>
              </div>
            )}

            <TargetSelectionOverlay
              open={targetOverlayOpen}
              state={state}
              activeCard={overlayActiveCard}
              prompt={state.phase === 'NIGHT_ACTIONS' ? state.activePrompt : null}
              voteStatus={state.phase === 'VOTING' ? state.voteStatus : null}
              eligibleTargetIds={mobileEligibleTargetIds ?? new Set<string>()}
              stagedTargetId={mobileSelectedTargetId}
              confirmedTargetId={mobileConfirmedTargetId}
              tipMessage={mobileTipMessage}
              onChangeTipMessage={setMobileTipMessage}
              dragState={dragState}
              remainingMs={remainingMs}
              isPaused={state.pause.isPaused}
              submitting={isBusy('nightAction') || isBusy('vote')}
              feedbackMessage={mobileFeedbackMessage}
              onSelectTarget={(targetId) => {
                setMobileFeedbackMessage(null);
                setPendingSkipConfirm(false);
                setPendingAbstainConfirm(false);
                if (isActiveMobileVote) {
                  setStagedVoteTargetId(targetId);
                } else {
                  setStagedNightTargetId(targetId);
                }
              }}
              onCardPointerDown={(card, e) => startCardPointerDown(card.key, card.title, e)}
              onConfirmNightAction={async (targetId, message) => {
                const prompt = state.activePrompt;
                if (!prompt) return false;
                const ok = await submitNightActionWithFlight(
                  prompt.promptId,
                  prompt.title,
                  targetId,
                  message,
                  false
                );
                if (ok) {
                  setArmedCardKey(null);
                  setMobileFeedbackMessage(null);
                }
                return ok;
              }}
              onConfirmSkipTonight={async () => {
                const prompt = state.activePrompt;
                if (!prompt) return false;
                const ok = await submitNightActionWithFlight(
                  prompt.promptId,
                  'Skip Tonight',
                  null,
                  undefined,
                  true
                );
                if (ok) {
                  setPendingSkipConfirm(false);
                  setArmedCardKey(null);
                  setMobileFeedbackMessage(null);
                }
                return ok;
              }}
              onConfirmVote={async (targetId) => {
                const ok = await runAction('vote', () => onVote(targetId));
                if (ok) {
                  setPendingAbstainConfirm(false);
                  setArmedCardKey(null);
                  setMobileFeedbackMessage(null);
                  if (targetId === null) setStagedVoteTargetId(null);
                }
                return ok;
              }}
              onInvalidTargetTap={(_player, reason) => {
                setMobileFeedbackMessage(reason ?? 'That guest cannot be selected.');
              }}
              onClose={handleCloseTargetOverlay}
            />

            <DragOverlayGhost dragState={dragState} hoveredPlayerName={hoveredDragPlayerName} />
          </>
        }
      />
    </div>
  );
}

export default Game3DPage;
