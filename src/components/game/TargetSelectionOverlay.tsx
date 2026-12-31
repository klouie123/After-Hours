import { useEffect, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Crosshair,
  Flame,
  Lock,
  Shield,
  Skull,
  X,
} from 'lucide-react';
import type {
  ClientGameState,
  PrivateActionPrompt,
  PublicPlayer,
  VoteStatusDTO,
} from '../../../shared/types.ts';
import type { CardDragState } from '../../hooks/useCardDrag.ts';
import { formatDuration } from '../shared/CountdownTimer.tsx';
import { resolveNightActionTargetId } from '../player/NightActionPanel.tsx';
import { PixelButton } from '../ui/PixelUI.tsx';
import { SkillCard, type SkillCardModel } from './SkillCard.tsx';
import { renderSkillCardIcon } from './SkillDeck.tsx';
import { resolveNightDockActionState } from './ActionConfirmDock.tsx';
import { deriveRoleUxState, getOverlayTargetPool } from './roleUx.ts';

export type AdaptiveGridDensity = 'spacious' | 'balanced' | 'compact' | 'dense';

export interface AdaptiveTargetGridLayout {
  columns: number;
  rows: number;
  density: AdaptiveGridDensity;
  estimatedTileHeightPx: number;
  requiresScrollFallback: boolean;
}

/**
 * Computes a CSS grid geometry guaranteeing all 6..20 players remain visible
 * inside supported viewports (320px..1280px portrait & landscape) without outer page scroll.
 * Falls back cleanly to internal grid scroll only on ultra-short constrained split-screens.
 */
export function computeAdaptiveTargetGrid({
  itemCount,
  viewportWidth,
  viewportHeight,
}: {
  itemCount: number;
  viewportWidth: number;
  viewportHeight: number;
}): AdaptiveTargetGridLayout {
  const safeCount = Math.max(1, itemCount);
  const isShortLandscape = viewportWidth > viewportHeight && viewportHeight <= 560;
  const isWide = viewportWidth >= 720;

  let columns = 2;
  if (isShortLandscape || isWide) {
    if (safeCount <= 4) columns = 2;
    else if (safeCount <= 6) columns = 3;
    else if (safeCount <= 8) columns = 4;
    else columns = 5;
  } else if (viewportWidth >= 480) {
    if (safeCount <= 6) columns = 2;
    else if (safeCount <= 15) columns = 3;
    else columns = 4;
  } else {
    // Portrait phone 320px..479px
    if (safeCount <= 6) columns = 2;
    else if (safeCount <= 10) columns = viewportHeight < 620 ? 3 : 2;
    else if (safeCount <= 15) columns = 3;
    else columns = 4;
  }

  const rows = Math.max(1, Math.ceil(safeCount / columns));
  const density: AdaptiveGridDensity =
    safeCount <= 6
      ? 'spacious'
      : safeCount <= 10
      ? 'balanced'
      : safeCount <= 15
      ? 'compact'
      : 'dense';

  const chromeOverheadPx = isShortLandscape ? 160 : viewportWidth <= 360 ? 228 : 236;
  const availableGridHeight = Math.max(96, viewportHeight - chromeOverheadPx);
  const totalGapY = Math.max(0, rows - 1) * 6;
  const estimatedTileHeightPx = Math.floor((availableGridHeight - totalGapY) / rows);
  const requiresScrollFallback = estimatedTileHeightPx < 44;

  return {
    columns,
    rows,
    density,
    estimatedTileHeightPx,
    requiresScrollFallback,
  };
}

function useViewportDimensions(): { width: number; height: number } {
  const [size, setSize] = useState<{ width: number; height: number }>(() =>
    typeof window !== 'undefined'
      ? { width: window.innerWidth, height: window.innerHeight }
      : { width: 390, height: 844 }
  );

  useEffect(() => {
    const onResize = () => {
      setSize({ width: window.innerWidth, height: window.innerHeight });
    };
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);

  return size;
}

export function TargetSelectionOverlay({
  open,
  state,
  activeCard,
  prompt,
  voteStatus,
  eligibleTargetIds,
  stagedTargetId,
  confirmedTargetId,
  tipMessage,
  onChangeTipMessage,
  dragState,
  remainingMs,
  isPaused,
  submitting,
  feedbackMessage,
  onSelectTarget,
  onCardPointerDown,
  onConfirmNightAction,
  onConfirmSkipTonight,
  onConfirmVote,
  onInvalidTargetTap,
  onClose,
  landscapeMode = false,
}: {
  open: boolean;
  state: ClientGameState;
  activeCard: SkillCardModel | null;
  prompt: PrivateActionPrompt | null;
  voteStatus: VoteStatusDTO | null;
  eligibleTargetIds: ReadonlySet<string>;
  stagedTargetId: string | null;
  confirmedTargetId: string | null;
  tipMessage: string;
  onChangeTipMessage: (val: string) => void;
  dragState: CardDragState | null;
  remainingMs: number | null;
  isPaused: boolean;
  submitting: boolean;
  feedbackMessage?: string | null;
  onSelectTarget: (targetId: string) => void;
  onCardPointerDown?: (card: SkillCardModel, e: ReactPointerEvent<HTMLButtonElement>) => void;
  onConfirmNightAction: (targetId: string | null, message?: string) => Promise<boolean>;
  onConfirmSkipTonight: () => Promise<boolean>;
  onConfirmVote: (targetId: string | null) => Promise<boolean>;
  onInvalidTargetTap: (player: PublicPlayer, reason?: string) => void;
  onClose: () => void;
  landscapeMode?: boolean;
}) {
  const viewport = useViewportDimensions();
  const [confirmSkipInline, setConfirmSkipInline] = useState(false);

  useEffect(() => {
    setConfirmSkipInline(false);
  }, [open, prompt?.promptId, voteStatus?.hasVoted]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || !activeCard) return null;

  const ux = deriveRoleUxState(state);
  const pool = getOverlayTargetPool(state, eligibleTargetIds);
  const grid = computeAdaptiveTargetGrid({
    itemCount: pool.length,
    viewportWidth: viewport.width,
    viewportHeight: viewport.height,
  });

  const isVoteMode = activeCard.archetype === 'vote' && Boolean(voteStatus);
  const stagedPlayer = stagedTargetId
    ? pool.find((p) => p.id === stagedTargetId) ?? null
    : null;
  const stagedRestriction = stagedPlayer
    ? ux.getTargetRestriction(stagedPlayer, eligibleTargetIds)
    : null;
  const confirmedPlayer = confirmedTargetId
    ? pool.find((p) => p.id === confirmedTargetId) ?? null
    : null;

  const isNightExpired = Boolean(!isPaused && prompt && remainingMs !== null && remainingMs <= 0);
  const nightGuard = prompt
    ? resolveNightDockActionState({
        prompt,
        stagedTargetId,
        tipMessage,
        submitting,
        isPaused,
        isExpired: isNightExpired,
      })
    : null;

  const canConfirmVote = Boolean(
    isVoteMode &&
      voteStatus &&
      voteStatus.votingOpen &&
      !voteStatus.hasVoted &&
      state.self?.isAlive &&
      !state.self?.votingAbandoned &&
      !isPaused &&
      !submitting &&
      stagedPlayer &&
      eligibleTargetIds.has(stagedPlayer.id)
  );

  const isDraggingOverlayCard = Boolean(dragState?.isDragging && dragState.cardKey === activeCard.key);
  const formattedTime = remainingMs !== null ? formatDuration(remainingMs) : null;
  const compactTileText = grid.density === 'dense' || grid.columns >= 4;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${activeCard.title} target selection`}
      data-target-overlay="true"
      data-grid-cols={grid.columns}
      data-grid-rows={grid.rows}
      data-grid-density={grid.density}
      className={`${landscapeMode ? '' : 'md:hidden '}fixed inset-0 z-40 bg-[#101217] text-[#E8D9B7] flex flex-col pt-safe pb-safe px-2.5 py-2 gap-1.5 overflow-hidden`}
    >
      {/* Top Overlay Header */}
      <header className="shrink-0 flex items-center justify-between gap-2 px-2 py-1.5 rounded-[2px] border-2 border-[#464652] bg-[#1C1E25]">
        <div className="min-w-0 flex items-center gap-2">
          <Crosshair className="w-4 h-4 text-[#D7B273] shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <p className="font-pixel text-[10px] uppercase tracking-wider text-[#D7B273] truncate">
              {isVoteMode ? 'Council Target Selection' : activeCard.title}
            </p>
            <p className="font-mono text-[10px] text-[#A9A9B1] truncate">
              {eligibleTargetIds.size} eligible · {pool.length} guests
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {formattedTime && (
            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-[2px] border border-[#464652] bg-[#101217] font-mono text-xs text-[#F4ECDA] tabular-nums">
              <Clock className="w-3 h-3 text-[#D7B273]" aria-hidden="true" />
              {formattedTime}
            </span>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Cancel target selection"
            className="min-h-[38px] min-w-[38px] px-2 rounded-[2px] border-2 border-[#464652] bg-[#23252C] text-[#E8D9B7] hover:border-[#B58A4A] flex items-center justify-center"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Role Restriction / Feedback Banner (reserved non-shifting strip) */}
      {(feedbackMessage || stagedRestriction?.warning || ux.nightOneTruceActive || ux.doctorBlockedTargetName) && (
        <div
          aria-live="polite"
          className={`shrink-0 px-2.5 py-1.5 rounded-[2px] border flex items-center gap-1.5 text-[11px] leading-tight ${
            feedbackMessage
              ? 'bg-[#3B2226] border-[#8F353B] text-[#EE8C93]'
              : stagedRestriction?.warning
              ? 'bg-[#3B2226] border-[#B58A4A] text-[#F4ECDA]'
              : 'bg-[#29241B] border-[#B58A4A]/80 text-[#F4ECDA]'
          }`}
        >
          {stagedRestriction?.warning || feedbackMessage ? (
            <AlertTriangle className="w-3.5 h-3.5 text-[#EE8C93] shrink-0" aria-hidden="true" />
          ) : (
            <Shield className="w-3.5 h-3.5 text-[#D7B273] shrink-0" aria-hidden="true" />
          )}
          <span className="truncate font-medium">
            {feedbackMessage ??
              stagedRestriction?.warning ??
              ux.restrictionNotice}
          </span>
        </div>
      )}

      {/* Adaptive Target CSS Grid */}
      <div
        data-target-grid-scroll={grid.requiresScrollFallback ? 'fallback' : 'fit'}
        style={{
          gridTemplateColumns: `repeat(${grid.columns}, minmax(0, 1fr))`,
          gridTemplateRows: grid.requiresScrollFallback
            ? `repeat(${grid.rows}, minmax(44px, auto))`
            : `repeat(${grid.rows}, minmax(0, 1fr))`,
        }}
        className={`flex-1 min-h-0 grid gap-1.5 ${
          grid.requiresScrollFallback ? 'overflow-y-auto overscroll-contain pr-0.5' : 'overflow-hidden'
        }`}
      >
        {pool.map((player) => {
          const restriction = ux.getTargetRestriction(player, eligibleTargetIds);
          const isStaged = stagedTargetId === player.id;
          const isConfirmed = confirmedTargetId === player.id;
          const isHovered = Boolean(dragState?.isDragging && dragState.hoveredTargetId === player.id);
          const isSelf = state.self?.id === player.id;

          const cardTone = !restriction.eligible
            ? 'border-[#333540] bg-[#15171D] text-[#8E8E98] opacity-75'
            : isHovered
            ? 'border-[#D7B273] bg-[#3A3022] text-[#F4ECDA] ring-2 ring-[#D7B273]'
            : isStaged
            ? isVoteMode
              ? 'border-[#EE8C93] bg-[#3B2226] text-[#F4ECDA] ring-1 ring-[#EE8C93]'
              : 'border-[#D7B273] bg-[#3A3022] text-[#F4ECDA] ring-1 ring-[#D7B273]'
            : isConfirmed
            ? 'border-[#5F9E78] bg-[#213329] text-[#F4ECDA]'
            : restriction.warning
            ? 'border-[#8F353B] bg-[#291F23] text-[#F4ECDA]'
            : 'border-[#4D4E5B] bg-[#23252C] text-[#F4ECDA] hover:border-[#B58A4A]';

          return (
            <button
              key={player.id}
              type="button"
              data-player-drop-id={player.id}
              data-target-eligible={restriction.eligible ? 'true' : 'false'}
              aria-pressed={isStaged}
              aria-disabled={!restriction.eligible}
              onClick={() => {
                if (!restriction.eligible) {
                  onInvalidTargetTap(player, restriction.reason);
                  return;
                }
                onSelectTarget(player.id);
              }}
              className={`min-h-[44px] w-full h-full px-2 py-1.5 rounded-[2px] border-2 text-left flex flex-col justify-between gap-0.5 transition-colors select-none focus-visible:outline-2 focus-visible:outline-[#D7B273] ${cardTone}`}
            >
              <div className="flex items-center justify-between gap-1 w-full min-w-0">
                <span
                  className={`font-semibold truncate leading-tight ${
                    compactTileText ? 'text-[11px]' : 'text-xs'
                  }`}
                >
                  {player.name}
                  {isSelf ? ' (You)' : ''}
                </span>
                {isStaged && restriction.warning ? (
                  <Flame className="w-3.5 h-3.5 text-[#EE8C93] shrink-0" aria-hidden="true" />
                ) : isConfirmed && !isStaged ? (
                  <Check className="w-3.5 h-3.5 text-[#8ED0A6] shrink-0" aria-hidden="true" />
                ) : isStaged ? (
                  <Crosshair className="w-3.5 h-3.5 text-[#D7B273] shrink-0" aria-hidden="true" />
                ) : !player.isAlive ? (
                  <Skull className="w-3 h-3 text-[#94949F] shrink-0" aria-hidden="true" />
                ) : !restriction.eligible ? (
                  <Lock className="w-3 h-3 text-[#94949F] shrink-0" aria-hidden="true" />
                ) : restriction.warning ? (
                  <Flame className="w-3 h-3 text-[#EE8C93] shrink-0" aria-hidden="true" />
                ) : null}
              </div>

              <div className="flex items-center justify-between gap-1 w-full min-w-0">
                <span
                  className={`font-mono leading-none truncate ${
                    compactTileText ? 'text-[9px]' : 'text-[10px]'
                  } ${
                    restriction.warning
                      ? 'text-[#EE8C93]'
                      : isStaged
                      ? 'text-[#D7B273]'
                      : isConfirmed
                      ? 'text-[#8ED0A6]'
                      : !restriction.eligible
                      ? 'text-[#8E8E98]'
                      : 'text-[#A9A9B1]'
                  }`}
                >
                  {isStaged
                    ? restriction.warning
                      ? 'Staged · Ally Caution'
                      : 'Staged'
                    : isConfirmed
                    ? 'Confirmed'
                    : restriction.tagLabel ?? (restriction.eligible ? 'Tap / Drop' : 'Locked')}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {grid.requiresScrollFallback && (
        <p className="shrink-0 font-mono text-[9px] text-[#A9A9B1] text-center">
          Compact height detected — scroll grid to reach remaining guests.
        </p>
      )}

      {/* Bottom Floating Draggable Skill Card + Explicit Confirm Bar */}
      <footer className="shrink-0 rounded-[2px] border-2 border-[#B58A4A] bg-[#1C1E25] p-2 space-y-1.5">
        {confirmSkipInline && (prompt?.allowsSkip || isVoteMode) ? (
          <div className="space-y-1.5">
            <p className="text-xs text-[#F4ECDA]">
              {isVoteMode
                ? 'Seal an abstention? Your ballot cannot be changed once cast.'
                : `Pass on ${prompt?.title ?? 'ability'} tonight? Passing is final until dawn.`}
            </p>
            <div className="flex items-center gap-2">
              <PixelButton
                variant={isVoteMode ? 'secondary' : 'danger'}
                size="sm"
                disabled={submitting || isPaused}
                onClick={() => {
                  if (isVoteMode) {
                    void onConfirmVote(null).then((ok) => {
                      if (ok) onClose();
                    });
                  } else {
                    void onConfirmSkipTonight().then((ok) => {
                      if (ok) onClose();
                    });
                  }
                }}
                className="flex-1 min-h-[42px]"
              >
                {submitting
                  ? 'Saving...'
                  : isVoteMode
                  ? 'Confirm Abstain'
                  : 'Confirm Skip Tonight'}
              </PixelButton>
              <PixelButton
                variant="ghost"
                size="sm"
                disabled={submitting}
                onClick={() => setConfirmSkipInline(false)}
                className="min-h-[42px]"
              >
                Back
              </PixelButton>
            </div>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2">
              <SkillCard
                card={{
                  ...activeCard,
                  armed: true,
                  subtitle: stagedPlayer
                    ? `Staged: ${stagedPlayer.name}`
                    : activeCard.subtitle,
                }}
                layout="compact"
                icon={renderSkillCardIcon(activeCard, false)}
                isDragging={isDraggingOverlayCard}
                onPress={() => {}}
                onPointerDownCard={
                  onCardPointerDown
                    ? (e) => onCardPointerDown(activeCard, e)
                    : undefined
                }
              />

              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-xs font-medium text-[#F4ECDA] truncate">
                  {stagedPlayer ? (
                    <>
                      Target:{' '}
                      <span className="text-[#D7B273]">{stagedPlayer.name}</span>
                    </>
                  ) : (
                    'Drag card onto a guest or tap a tile.'
                  )}
                </p>
                {confirmedPlayer && confirmedPlayer.id !== stagedPlayer?.id && (
                  <p className="font-mono text-[10px] text-[#8ED0A6] truncate">
                    Saved: {confirmedPlayer.name}
                  </p>
                )}
                {prompt?.allowMessage && (
                  <input
                    id="mobile-anonymous-tip"
                    type="text"
                    aria-label="Anonymous Note (max 180 characters)"
                    value={tipMessage}
                    disabled={nightGuard?.controlsDisabled}
                    onChange={(e) => onChangeTipMessage(e.target.value.slice(0, 180))}
                    placeholder="Optional note (180 chars)..."
                    className="w-full rounded-[2px] bg-[#101217] border border-[#464652] px-2 py-1 text-xs text-[#F4ECDA] placeholder:text-[#94949F] focus:border-[#D7B273]"
                  />
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <PixelButton
                variant="secondary"
                size="sm"
                onClick={onClose}
                disabled={submitting}
                className="min-h-[42px]"
              >
                Cancel
              </PixelButton>

              {isVoteMode ? (
                <>
                  <PixelButton
                    variant="secondary"
                    size="sm"
                    disabled={submitting || isPaused}
                    onClick={() => setConfirmSkipInline(true)}
                    className="min-h-[42px]"
                  >
                    Abstain
                  </PixelButton>
                  <PixelButton
                    variant="danger"
                    size="sm"
                    disabled={!canConfirmVote}
                    onClick={() => {
                      if (!canConfirmVote || !stagedPlayer) return;
                      void onConfirmVote(stagedPlayer.id).then((ok) => {
                        if (ok) onClose();
                      });
                    }}
                    className="flex-1 min-h-[42px]"
                  >
                    {submitting ? 'Sealing...' : 'Seal Final Vote'}
                  </PixelButton>
                </>
              ) : prompt && nightGuard ? (
                <>
                  {prompt.allowsSkip && (
                    <PixelButton
                      variant="secondary"
                      size="sm"
                      disabled={nightGuard.controlsDisabled}
                      onClick={() => setConfirmSkipInline(true)}
                      className="min-h-[42px]"
                    >
                      Skip
                    </PixelButton>
                  )}
                  <PixelButton
                    variant="primary"
                    size="sm"
                    disabled={!nightGuard.canConfirm}
                    onClick={() => {
                      if (!nightGuard.canConfirm) return;
                      void onConfirmNightAction(
                        resolveNightActionTargetId(prompt, stagedTargetId),
                        prompt.allowMessage ? tipMessage : undefined
                      ).then((ok) => {
                        if (ok) onClose();
                      });
                    }}
                    className="flex-1 min-h-[42px]"
                  >
                    {nightGuard.confirmLabel}
                  </PixelButton>
                </>
              ) : null}
            </div>
          </>
        )}
      </footer>
    </div>
  );
}
