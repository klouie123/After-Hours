import { useEffect, useMemo, useState } from 'react';
import { BookOpen, Check, Compass, Eye, Lock, RotateCcw, Sparkles, X } from 'lucide-react';
import {
  GHOST_OBSERVE_REPEEK_COOLDOWN_MS,
  doesGhostTaskRequireRecall,
  formatGhostPatternStepLabels,
  getGhostObservationDurationMs,
  type ForgottenEvidenceClientDTO,
  type GhostStationId,
  type GhostTaskClientDTO,
} from '../../../shared/ghostEvidence.ts';

interface GhostEvidencePanelProps {
  evidence: ForgottenEvidenceClientDTO | null | undefined;
  isGhost: boolean;
  isDisplayMode: boolean;
  isPaused: boolean;
  nearbyStationId: GhostStationId | null;
  serverTime: number;
  onSubmitTask: (
    taskId: string,
    answer: number[]
  ) => Promise<{ ok: boolean; error?: string }>;
  landscapeMode?: boolean;
}

const DIAL_LABELS = ['I', 'II', 'III', 'IV'] as const;

export type GhostPuzzleStage = 'observe' | 'recall';

function getRemainingSec(targetMs: number, nowMs: number): number {
  return Math.max(0, Math.ceil((targetMs - nowMs) / 1000));
}

function buildInitialDraft(task: GhostTaskClientDTO): number[] {
  if (task.category === 'restore' || task.category === 'symbols' || task.category === 'memories') {
    return [];
  }
  return Array.from({ length: task.challenge.expectedLength }, () => 0);
}

export interface GhostTaskModalContentProps {
  task: GhostTaskClientDTO;
  stage: GhostPuzzleStage;
  draft: number[];
  nearbyStationId: GhostStationId | null;
  isPaused: boolean;
  submitting: boolean;
  cooldownSec: number;
  taskDwellSec: number;
  observeSec: number;
  repeekCooldownSec: number;
  feedback: { tone: 'error' | 'success'; text: string } | null;
  onStartRecall: () => void;
  onRepeek: () => void;
  onToggleSequenceValue: (value: number, maxLen: number) => void;
  onCycleDial: (idx: number, maxVal: number) => void;
  onReset: () => void;
  onSubmit: () => void;
}

/**
 * Pure interactive body for Ghost Realm shrine tasks.
 * - `restore` shows shuffled parchment fragments for chronological ordering (never reveals solution).
 * - `manuscript`, `puzzles`, `symbols`, and `memories` separate Observe and Recall stages so the
 *   reference pattern is never rendered beside the input controls.
 */
export function GhostTaskModalContent({
  task,
  stage,
  draft,
  nearbyStationId,
  isPaused,
  submitting,
  cooldownSec,
  taskDwellSec,
  observeSec,
  repeekCooldownSec,
  feedback,
  onStartRecall,
  onRepeek,
  onToggleSequenceValue,
  onCycleDial,
  onReset,
  onSubmit,
}: GhostTaskModalContentProps) {
  const requiresRecall = doesGhostTaskRequireRecall(task.category);
  const inObserveStage = requiresRecall && stage === 'observe';
  const patternLabels = requiresRecall ? formatGhostPatternStepLabels(task.challenge) : [];
  const canSubmitNow =
    !inObserveStage &&
    !isPaused &&
    !submitting &&
    nearbyStationId === task.stationId &&
    draft.length === task.challenge.expectedLength &&
    cooldownSec === 0 &&
    taskDwellSec === 0;

  return (
    <div className="p-4 space-y-4">
      <p className="text-xs sm:text-sm text-[#C6D4E8] leading-relaxed">
        {task.instruction}
      </p>

      {nearbyStationId !== task.stationId && (
        <div className="p-2.5 rounded-[2px] border border-[#8E6F3A] bg-[#2B2316] text-xs text-[#F0D7A6]">
          Move closer to {task.stationLabel} inside the Ghost Realm to seal this task.
        </div>
      )}

      {inObserveStage ? (
        <div
          data-ghost-pattern-observe="true"
          className="space-y-4"
        >
          <div className="p-3 rounded-[2px] border-2 border-[#6E96C7] bg-[#152034] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-pixel text-[10px] uppercase tracking-wider text-[#9BD0FF] flex items-center gap-1.5">
                <Eye className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Memorize Shrine Pattern</span>
              </span>
              <span
                aria-live="polite"
                className="font-mono text-xs text-[#DCE8FA] tabular-nums shrink-0"
              >
                {isPaused ? 'Paused' : `${observeSec}s`}
              </span>
            </div>

            <ol className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {patternLabels.map((label, idx) => (
                <li
                  key={`${idx}-${label}`}
                  className="min-h-[44px] px-3 py-2 rounded-[2px] border border-[#4E6C96] bg-[#101829] text-[#F2F7FF] font-mono text-sm flex items-center gap-2"
                >
                  <span className="text-[#9BD0FF] tabular-nums shrink-0">{idx + 1}.</span>
                  <span>{label}</span>
                </li>
              ))}
            </ol>

            <p className="text-[11px] text-[#A8BAD3] leading-relaxed">
              The inscription fades when the timer ends so you can enter it from memory.
            </p>
          </div>

          <button
            type="button"
            data-ghost-start-recall="true"
            disabled={isPaused}
            onClick={onStartRecall}
            className="w-full min-h-[44px] px-4 rounded-[2px] border-2 border-[#9BD0FF] bg-[#213B5C] text-[#F1F7FF] font-pixel text-[10px] uppercase tracking-wider hover:bg-[#294970] disabled:opacity-50"
          >
            I&apos;m Ready — Enter Pattern
          </button>
        </div>
      ) : (
        <>
          {/* Category-specific recall / ordering controls (reference pattern hidden) */}
          {task.category === 'restore' && (
            <div className="space-y-3" data-ghost-recall-controls="restore">
              <div className="grid grid-cols-1 gap-2">
                {task.challenge.tokens.map((tok, idx) => {
                  const pickedOrder = draft.indexOf(idx);
                  const isPicked = pickedOrder >= 0;
                  return (
                    <button
                      key={tok}
                      type="button"
                      disabled={isPicked}
                      onClick={() => onToggleSequenceValue(idx, task.challenge.expectedLength)}
                      className={`min-h-[44px] px-3 py-2 rounded-[2px] border-2 text-left text-xs font-mono flex items-center justify-between ${
                        isPicked
                          ? 'border-[#5F9E78] bg-[#182B22] text-[#B9E8CA]'
                          : 'border-[#405574] bg-[#162033] text-[#E4EEFC] hover:bg-[#1E2B44]'
                      }`}
                    >
                      <span>{tok}</span>
                      {isPicked && <span>#{pickedOrder + 1}</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {(task.category === 'manuscript' || task.category === 'puzzles') && (
            <div className="space-y-3" data-ghost-recall-controls={task.category}>
              <p className="text-[11px] font-mono text-[#A8BAD3]">
                Set each dial from memory, then seal the shrine.
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {task.challenge.tokens.map((tok, idx) => (
                  <button
                    key={tok}
                    type="button"
                    onClick={() => onCycleDial(idx, task.challenge.maxValue)}
                    className="min-h-[56px] px-3 py-2 rounded-[2px] border-2 border-[#4B6386] bg-[#162033] text-[#E4EEFC] flex flex-col items-center justify-center gap-0.5 hover:bg-[#1E2B44]"
                  >
                    <span className="text-[10px] font-pixel uppercase text-[#9BD0FF]">
                      {tok}
                    </span>
                    <span className="font-mono text-base text-[#F4F8FF]">
                      {DIAL_LABELS[draft[idx] ?? 0] ?? draft[idx] ?? 0}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {(task.category === 'symbols' || task.category === 'memories') && (
            <div className="space-y-3" data-ghost-recall-controls={task.category}>
              <p className="text-[11px] font-mono text-[#A8BAD3]">
                Tap the {task.challenge.expectedLength}-step sequence from memory.
              </p>
              <p className="text-[11px] font-mono text-[#C6D4E8] min-h-[1rem]">
                Entered:{' '}
                {draft.length === 0
                  ? '—'
                  : draft
                      .map((idx) => task.challenge.tokens[idx] ?? String(idx))
                      .join(' → ')}
              </p>
              <div className="grid grid-cols-2 gap-2">
                {task.challenge.tokens.map((tok, idx) => (
                  <button
                    key={tok}
                    type="button"
                    onClick={() =>
                      onToggleSequenceValue(idx, task.challenge.expectedLength)
                    }
                    className="min-h-[48px] px-3 py-2 rounded-[2px] border-2 border-[#4B6386] bg-[#162033] text-[#E4EEFC] font-pixel text-[11px] uppercase hover:bg-[#1E2B44]"
                  >
                    {tok}
                  </button>
                ))}
              </div>
            </div>
          )}

          {requiresRecall && (
            <button
              type="button"
              data-ghost-repeek="true"
              disabled={isPaused || repeekCooldownSec > 0}
              onClick={onRepeek}
              className="w-full min-h-[44px] px-3 rounded-[2px] border-2 border-[#455C7E] bg-[#141D2E] text-[#C6D9F2] font-pixel text-[10px] uppercase tracking-wider flex items-center justify-center gap-2 hover:bg-[#1B2740] disabled:opacity-55"
            >
              <Eye className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>
                {repeekCooldownSec > 0
                  ? `View Pattern Again (${repeekCooldownSec}s)`
                  : 'View Pattern Again (Clears Entry)'}
              </span>
            </button>
          )}

          {feedback && (
            <div
              role="status"
              aria-live="polite"
              className={`p-2.5 rounded-[2px] border-2 text-xs ${
                feedback.tone === 'success'
                  ? 'border-[#5F9E78] bg-[#192D23] text-[#BCE8CC]'
                  : 'border-[#8F353B] bg-[#311B1F] text-[#F2A7AC]'
              }`}
            >
              {feedback.text}
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={onReset}
              className="min-h-[44px] px-3 rounded-[2px] border-2 border-[#3C4D68] bg-[#172033] text-[#C6D4E8] font-pixel text-[10px] uppercase flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Reset</span>
            </button>
            <button
              type="button"
              data-submit-ghost-task="true"
              disabled={!canSubmitNow}
              onClick={onSubmit}
              className="min-h-[44px] px-4 rounded-[2px] border-2 border-[#9BD0FF] bg-[#213B5C] text-[#F1F7FF] font-pixel text-[10px] uppercase flex items-center gap-1.5 disabled:opacity-50"
            >
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {submitting
                  ? 'Sealing...'
                  : cooldownSec > 0
                    ? `Wait ${cooldownSec}s`
                    : taskDwellSec > 0
                      ? `Hold ${taskDwellSec}s`
                      : 'Seal Shrine'}
              </span>
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/**
 * Stage 7E-3 / 7F.1: Compact 3D-only Ghost Evidence HUD & Interactive Shrine Tasks.
 * - Strictly zero blur filters over the WebGL canvas.
 * - Touch targets >= 44px; Escape-dismissible; honors `prefers-reduced-motion`.
 * - Living & Display viewers see ONLY unlocked public clues (zero ghost metrics/tasks/positions).
 */
export function GhostEvidencePanel({
  evidence,
  isGhost,
  isDisplayMode,
  isPaused,
  nearbyStationId,
  serverTime,
  onSubmitTask,
  landscapeMode = false,
}: GhostEvidencePanelProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [cluesOpen, setCluesOpen] = useState(false);
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [draft, setDraft] = useState<number[]>([]);
  const [puzzleStage, setPuzzleStage] = useState<GhostPuzzleStage>('recall');
  const [observeEndsAt, setObserveEndsAt] = useState(0);
  const [repeekReadyAt, setRepeekReadyAt] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const [nowMs, setNowMs] = useState(() => serverTime);

  const clockRefOffset = useMemo(() => serverTime - Date.now(), [serverTime]);

  const unlockedClues = evidence?.unlockedClues ?? [];
  const ghostProgress = isGhost && !isDisplayMode ? evidence?.ghostProgress ?? null : null;

  const activeTask = useMemo(() => {
    if (!ghostProgress || !activeTaskId) return null;
    return ghostProgress.activeTasks.find((t) => t.taskId === activeTaskId) ?? null;
  }, [ghostProgress, activeTaskId]);

  const nearbyTask = useMemo(() => {
    if (!ghostProgress || !nearbyStationId) return null;
    return ghostProgress.activeTasks.find((t) => t.stationId === nearbyStationId) ?? null;
  }, [ghostProgress, nearbyStationId]);

  useEffect(() => {
    setNowMs(serverTime);
  }, [serverTime]);

  // Lightweight countdown ticker only while a ghost task modal or drawer is open
  useEffect(() => {
    if (!ghostProgress || isPaused || (!drawerOpen && !activeTaskId)) return;
    const id = window.setInterval(() => {
      setNowMs(Date.now() + clockRefOffset);
    }, 350);
    return () => window.clearInterval(id);
  }, [ghostProgress, isPaused, drawerOpen, activeTaskId, clockRefOffset]);

  // Automatically transition from Observe -> Recall once the calm reading window completes
  useEffect(() => {
    if (
      !activeTask ||
      !doesGhostTaskRequireRecall(activeTask.category) ||
      puzzleStage !== 'observe' ||
      isPaused ||
      observeEndsAt <= 0
    ) {
      return;
    }
    if (nowMs >= observeEndsAt) {
      setPuzzleStage('recall');
      setObserveEndsAt(0);
      setRepeekReadyAt(nowMs + GHOST_OBSERVE_REPEEK_COOLDOWN_MS);
    }
  }, [activeTask, puzzleStage, isPaused, observeEndsAt, nowMs]);

  // Escape closes dialogs cleanly
  useEffect(() => {
    if (!drawerOpen && !cluesOpen && !activeTaskId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (activeTaskId) {
          setActiveTaskId(null);
          setFeedback(null);
        } else {
          setDrawerOpen(false);
          setCluesOpen(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawerOpen, cluesOpen, activeTaskId]);

  // Clear stale task modal if task completes or disappears
  useEffect(() => {
    if (activeTaskId && !activeTask) {
      setActiveTaskId(null);
      setDraft([]);
      setPuzzleStage('recall');
      setObserveEndsAt(0);
      setRepeekReadyAt(0);
    }
  }, [activeTaskId, activeTask]);

  if (!evidence?.enabled) return null;

  // --- Living / Display Viewer: STRICTLY unlocked public clues only ---
  if (!ghostProgress) {
    if (unlockedClues.length === 0) return null;
    return (
      <>
        <button
          type="button"
          data-evidence-public-toggle="true"
          onClick={() => setCluesOpen((v) => !v)}
          className={`fixed ${landscapeMode ? 'top-14' : 'top-[4.25rem]'} left-3 z-20 min-h-[44px] px-3 py-2 rounded-[2px] border-2 border-[#7A94B8] bg-[#101622]/92 text-[#DDE9FA] font-pixel text-[10px] uppercase tracking-wider flex items-center gap-2 hover:bg-[#192336]`}
        >
          <Sparkles className="w-3.5 h-3.5 text-[#9BD0FF] shrink-0" aria-hidden="true" />
          <span>Evidence ({unlockedClues.length}/3)</span>
        </button>

        {cluesOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Unlocked Forgotten Evidence"
            data-evidence-public-dialog="true"
            className="fixed inset-0 z-50 bg-[#0A0B0F]/82 flex items-center justify-center p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget) setCluesOpen(false);
            }}
          >
            <div className="w-full max-w-md max-h-[80dvh] flex flex-col rounded-[2px] border-2 border-[#7A94B8] bg-[#111724] text-[#E6EEF9] shadow-[0_6px_0_rgba(5,8,14,0.75)]">
              <div className="flex items-center justify-between gap-2 px-4 py-3 border-b-2 border-[#2D3B52]">
                <div className="flex items-center gap-2 font-pixel text-xs uppercase tracking-wider text-[#9BD0FF]">
                  <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Forgotten Evidence</span>
                </div>
                <button
                  type="button"
                  onClick={() => setCluesOpen(false)}
                  aria-label="Close Forgotten Evidence"
                  className="min-w-[44px] min-h-[44px] rounded-[2px] border-2 border-[#3C4D68] bg-[#172033] text-[#E6EEF9] flex items-center justify-center"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              <div className="overflow-y-auto p-4 space-y-3">
                {unlockedClues.map((clue) => (
                  <article
                    key={clue.clueId}
                    className="p-3 rounded-[2px] border-2 border-[#3A4C66] bg-[#161E2E] space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[#F1F6FF]">
                        Seal {clue.tier} · {clue.title}
                      </span>
                      <span className="font-mono text-[11px] text-[#9BD0FF] shrink-0">
                        Day {clue.unlockedDay}
                      </span>
                    </div>
                    <p className="text-xs sm:text-sm text-[#CDD9EA] leading-relaxed">{clue.text}</p>
                  </article>
                ))}
              </div>
            </div>
          </div>
        )}
      </>
    );
  }

  // --- Ghost Realm Viewer ---
  const currentNowMs = () => Date.now() + clockRefOffset;

  const openTask = (task: GhostTaskClientDTO) => {
    const now = currentNowMs();
    setNowMs(now);
    setFeedback(null);
    setActiveTaskId(task.taskId);
    setDraft(buildInitialDraft(task));
    if (doesGhostTaskRequireRecall(task.category)) {
      setPuzzleStage('observe');
      setObserveEndsAt(now + getGhostObservationDurationMs(task.challenge));
      setRepeekReadyAt(0);
    } else {
      setPuzzleStage('recall');
      setObserveEndsAt(0);
      setRepeekReadyAt(0);
    }
    setDrawerOpen(false);
  };

  const handleStartRecall = () => {
    if (!activeTask || isPaused) return;
    const now = currentNowMs();
    setNowMs(now);
    setPuzzleStage('recall');
    setObserveEndsAt(0);
    setRepeekReadyAt(now + GHOST_OBSERVE_REPEEK_COOLDOWN_MS);
  };

  const handleRepeekPattern = () => {
    if (!activeTask || isPaused) return;
    const now = currentNowMs();
    if (now < repeekReadyAt) return;
    setNowMs(now);
    setFeedback(null);
    setDraft(buildInitialDraft(activeTask));
    setPuzzleStage('observe');
    setObserveEndsAt(now + getGhostObservationDurationMs(activeTask.challenge));
  };

  const handleToggleSequenceValue = (value: number, maxLen: number) => {
    setFeedback(null);
    setDraft((prev) => {
      if (prev.length >= maxLen) return prev;
      return [...prev, value];
    });
  };

  const handleCycleDial = (idx: number, maxVal: number) => {
    setFeedback(null);
    setDraft((prev) => {
      const next = prev.slice();
      next[idx] = ((next[idx] ?? 0) + 1) % (maxVal + 1);
      return next;
    });
  };

  const handleSubmitActiveTask = async () => {
    if (!activeTask || submitting || isPaused) return;
    if (doesGhostTaskRequireRecall(activeTask.category) && puzzleStage === 'observe') return;
    if (draft.length !== activeTask.challenge.expectedLength) {
      setFeedback({ tone: 'error', text: 'Complete every step before sealing this shrine.' });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await onSubmitTask(activeTask.taskId, draft);
      if (res.ok) {
        setFeedback({ tone: 'success', text: 'Shrine restored — evidence seal progressed.' });
        setActiveTaskId(null);
        setDraft([]);
        setPuzzleStage('recall');
        setObserveEndsAt(0);
        setRepeekReadyAt(0);
      } else {
        setFeedback({ tone: 'error', text: res.error ?? 'Could not complete shrine task.' });
      }
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Could not complete shrine task.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const sharedPct =
    ghostProgress.maxUnits > 0
      ? Math.min(100, Math.round((ghostProgress.sharedCompletedUnits / ghostProgress.maxUnits) * 100))
      : 0;
  const cooldownSec = getRemainingSec(ghostProgress.cooldownReadyAt, nowMs);
  const taskDwellSec = activeTask ? getRemainingSec(activeTask.minReadyAt, nowMs) : 0;
  const observeSec = observeEndsAt > 0 ? getRemainingSec(observeEndsAt, nowMs) : 0;
  const repeekCooldownSec = repeekReadyAt > 0 ? getRemainingSec(repeekReadyAt, nowMs) : 0;

  return (
    <>
      {/* Compact corner progress bar (never covers center 3D sanctuary or joystick) */}
      <div
        data-ghost-evidence-hud="true"
        className={`fixed ${landscapeMode ? 'top-14' : 'top-[4.25rem]'} left-3 z-20 flex flex-col gap-2 max-w-[16rem]`}
      >
        <button
          type="button"
          onClick={() => setDrawerOpen((v) => !v)}
          className="min-h-[44px] px-3 py-2 rounded-[2px] border-2 border-[#6C89AE] bg-[#0F1521]/92 text-[#E4EEFC] text-left space-y-1.5 hover:bg-[#172135]"
        >
          <div className="flex items-center justify-between gap-2 font-pixel text-[10px] uppercase tracking-wider">
            <span className="text-[#9BD0FF]">Forgotten Evidence</span>
            <span className="tabular-nums text-[#E4EEFC]">
              {ghostProgress.cluesUnlockedCount}/{ghostProgress.maxClues}
            </span>
          </div>
          <div className="w-full h-1.5 bg-[#1D283D] border border-[#3B5070] overflow-hidden">
            <div
              className="h-full bg-[#7FB8F0]"
              style={{ width: `${sharedPct}%` }}
            />
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-[#BAC9DE] tabular-nums">
            <span>
              Seal {ghostProgress.sharedCompletedUnits}/{ghostProgress.maxUnits}
            </span>
            <span>
              Tasks {ghostProgress.personalCompletedCount}/{ghostProgress.personalCap}
            </span>
          </div>
        </button>

        {/* Proximity Shrine Prompt when standing next to an assigned shrine */}
        {nearbyTask && !activeTaskId && !drawerOpen && (
          <button
            type="button"
            data-nearby-shrine-prompt="true"
            disabled={isPaused}
            onClick={() => openTask(nearbyTask)}
            className="min-h-[44px] px-3 py-2 rounded-[2px] border-2 border-[#9BD0FF] bg-[#16263D]/95 text-[#F0F7FF] font-pixel text-[10px] uppercase tracking-wider flex items-center gap-2 disabled:opacity-60"
          >
            <Compass className="w-4 h-4 text-[#9BD0FF] shrink-0" aria-hidden="true" />
            <span className="truncate">Inspect {nearbyTask.stationLabel}</span>
          </button>
        )}
      </div>

      {/* Expandable Ghost Task & Clues Drawer */}
      {drawerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Ghost Realm Tasks and Evidence"
          data-ghost-evidence-drawer="true"
          className="fixed inset-0 z-50 bg-[#0A0B0F]/80 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDrawerOpen(false);
          }}
        >
          <div className="w-full max-w-md max-h-[82dvh] flex flex-col rounded-[2px] border-2 border-[#6C89AE] bg-[#101624] text-[#E4EEFC] shadow-[0_6px_0_rgba(5,8,14,0.75)]">
            <div className="flex items-center justify-between gap-2 px-4 py-3 border-b-2 border-[#2A3950]">
              <div className="flex items-center gap-2 font-pixel text-xs uppercase tracking-wider text-[#9BD0FF]">
                <BookOpen className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Ghost Sanctuary Tasks</span>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close Ghost Tasks"
                className="min-w-[44px] min-h-[44px] rounded-[2px] border-2 border-[#3C4D68] bg-[#172033] text-[#E4EEFC] flex items-center justify-center"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="overflow-y-auto p-4 space-y-4">
              {feedback && (
                <div
                  className={`p-2.5 rounded-[2px] border-2 text-xs ${
                    feedback.tone === 'success'
                      ? 'border-[#5F9E78] bg-[#192D23] text-[#BCE8CC]'
                      : 'border-[#8F353B] bg-[#311B1F] text-[#F2A7AC]'
                  }`}
                >
                  {feedback.text}
                </div>
              )}

              <div className="p-3 rounded-[2px] border border-[#2F415B] bg-[#151E2E] space-y-1 text-xs text-[#C6D4E8]">
                <p className="font-mono tabular-nums">
                  Shared progress: {ghostProgress.sharedCompletedUnits} / {ghostProgress.maxUnits} units
                  {ghostProgress.nextThresholdUnits !== null
                    ? ` (next seal at ${ghostProgress.nextThresholdUnits})`
                    : ' (all 3 seals unlocked)'}
                </p>
                <p className="text-[11px] text-[#9DB0CA]">
                  Your contribution: {ghostProgress.personalCompletedCount} / {ghostProgress.personalCap} tasks.
                  {cooldownSec > 0 ? ` Rest ${cooldownSec}s before next task.` : ''}
                </p>
              </div>

              <section className="space-y-2">
                <h3 className="font-pixel text-[10px] uppercase tracking-wider text-[#9BD0FF]">
                  Assigned Shrines ({ghostProgress.activeTasks.length})
                </h3>
                {ghostProgress.activeTasks.length === 0 ? (
                  <p className="text-xs text-[#9DB0CA] p-3 rounded-[2px] border border-[#2A3950] bg-[#141C2B]">
                    {ghostProgress.sharedCompletedUnits >= ghostProgress.maxUnits
                      ? 'All three Forgotten Evidence seals have been restored.'
                      : 'You have completed your share of sanctuary shrines.'}
                  </p>
                ) : (
                  ghostProgress.activeTasks.map((task) => {
                    const isNear = nearbyStationId === task.stationId;
                    return (
                      <div
                        key={task.taskId}
                        className="p-3 rounded-[2px] border-2 border-[#364964] bg-[#151E2E] flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <p className="text-xs font-semibold text-[#F1F6FF] truncate">
                            {task.title}
                          </p>
                          <p className="text-[11px] text-[#A8BAD3] truncate">
                            {isNear ? `At ${task.stationLabel} — ready` : `Walk to ${task.stationLabel}`}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => openTask(task)}
                          className={`min-h-[44px] px-3 rounded-[2px] border-2 font-pixel text-[10px] uppercase shrink-0 ${
                            isNear
                              ? 'border-[#9BD0FF] bg-[#213B5C] text-[#F1F7FF]'
                              : 'border-[#3F5370] bg-[#1A2538] text-[#BACBE0]'
                          }`}
                        >
                          {isNear ? 'Open' : 'View'}
                        </button>
                      </div>
                    );
                  })
                )}
              </section>

              <section className="space-y-2">
                <h3 className="font-pixel text-[10px] uppercase tracking-wider text-[#9BD0FF]">
                  Unlocked Evidence ({unlockedClues.length}/3)
                </h3>
                {unlockedClues.length === 0 ? (
                  <p className="text-xs text-[#9DB0CA] flex items-center gap-2 p-2.5 rounded-[2px] border border-[#2A3950] bg-[#141C2B]">
                    <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>No seals revealed yet.</span>
                  </p>
                ) : (
                  unlockedClues.map((clue) => (
                    <article
                      key={clue.clueId}
                      className="p-3 rounded-[2px] border-2 border-[#3A4C66] bg-[#161E2E] space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-[#F1F6FF]">
                          Seal {clue.tier} · {clue.title}
                        </span>
                        <span className="font-mono text-[11px] text-[#9BD0FF]">
                          Day {clue.unlockedDay}
                        </span>
                      </div>
                      <p className="text-xs text-[#CDD9EA] leading-relaxed">{clue.text}</p>
                    </article>
                  ))
                )}
              </section>
            </div>
          </div>
        </div>
      )}

      {/* Interactive Shrine Task Modal */}
      {activeTask && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={activeTask.title}
          data-ghost-task-modal="true"
          className="fixed inset-0 z-50 bg-[#0A0B0F]/84 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setActiveTaskId(null);
              setFeedback(null);
            }
          }}
        >
          <div className="w-full max-w-md rounded-[2px] border-2 border-[#7DA8D8] bg-[#101624] text-[#E4EEFC] shadow-[0_6px_0_rgba(5,8,14,0.8)] flex flex-col">
            <div className="flex items-center justify-between gap-2 px-4 py-3 border-b-2 border-[#2A3950]">
              <div className="min-w-0">
                <p className="font-pixel text-[10px] uppercase tracking-wider text-[#9BD0FF]">
                  {activeTask.stationLabel}
                </p>
                <h3 className="font-display text-lg text-[#F4F8FF] truncate">
                  {activeTask.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setActiveTaskId(null);
                  setFeedback(null);
                }}
                aria-label="Close shrine task"
                className="min-w-[44px] min-h-[44px] rounded-[2px] border-2 border-[#3C4D68] bg-[#172033] text-[#E4EEFC] flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <GhostTaskModalContent
              task={activeTask}
              stage={puzzleStage}
              draft={draft}
              nearbyStationId={nearbyStationId}
              isPaused={isPaused}
              submitting={submitting}
              cooldownSec={cooldownSec}
              taskDwellSec={taskDwellSec}
              observeSec={observeSec}
              repeekCooldownSec={repeekCooldownSec}
              feedback={feedback}
              onStartRecall={handleStartRecall}
              onRepeek={handleRepeekPattern}
              onToggleSequenceValue={handleToggleSequenceValue}
              onCycleDial={handleCycleDial}
              onReset={() => {
                setDraft(buildInitialDraft(activeTask));
                setFeedback(null);
              }}
              onSubmit={() => void handleSubmitActiveTask()}
            />
          </div>
        </div>
      )}
    </>
  );
}
