import type { PointerEvent as ReactPointerEvent } from 'react';
import { ChevronUp, Layers, Sparkles, X } from 'lucide-react';
import type { ClientGameState } from '../../../shared/types.ts';
import type { SkillCardModel } from '../game/SkillCard.tsx';
import { renderSkillCardIcon } from '../game/SkillDeck.tsx';
import { NightCutoffClosedBanner } from './NightSkillCardFlight.tsx';

export interface LandscapeCardDeckProps {
  state: ClientGameState;
  cards: SkillCardModel[];
  expanded: boolean;
  onToggleExpanded: () => void;
  armedCardKey: string | null;
  draggingCardKey?: string | null;
  pendingSkipConfirm: boolean;
  pendingAbstainConfirm: boolean;
  submissionClosed: boolean;
  submitting: boolean;
  remainingMs: number | null;
  onPressCard: (card: SkillCardModel) => void;
  onCardPointerDown?: (card: SkillCardModel, e: ReactPointerEvent<HTMLButtonElement>) => void;
  onConfirmSkipTonight: () => Promise<boolean>;
  onCancelSkipConfirm: () => void;
  onConfirmAbstain: () => Promise<boolean>;
  onCancelAbstainConfirm: () => void;
  onConfirmSelfAction?: () => Promise<boolean>;
  onOpenRole?: () => void;
}

/**
 * Stage 8A/8B.2 Bottom-Right Interactive Card Deck for 3D Landscape HUD.
 * - Collapsed by default as a stacked dark-gothic brass-trimmed deck icon/button anchored in
 *   the bottom-right corner, completely clear of the bottom-left VirtualJoystick.
 * - Tapping spreads the player's available phase/skill cards leftwards into a compact fanned hand.
 * - Tapping a target-required card opens the TargetSelectionOverlay while non-target actions
 *   (Role dossier, Private Notes, Briefing Ready, Skip/Abstain confirm) resolve cleanly inline.
 */
export function LandscapeCardDeck({
  state,
  cards,
  expanded,
  onToggleExpanded,
  armedCardKey,
  draggingCardKey,
  pendingSkipConfirm,
  pendingAbstainConfirm,
  submissionClosed,
  submitting,
  remainingMs,
  onPressCard,
  onCardPointerDown,
  onConfirmSkipTonight,
  onCancelSkipConfirm,
  onConfirmAbstain,
  onCancelAbstainConfirm,
  onConfirmSelfAction,
}: LandscapeCardDeckProps) {
  if (cards.length === 0) return null;

  const hasActionWaiting = cards.some(
    (c) => (c.kind === 'primary' || c.kind === 'ready') && !c.disabled && !c.confirmed
  );
  const selfReadyActionCard = cards.find(
    (c) => c.kind === 'primary' && !c.requiresTarget && c.armed && !c.disabled
  );

  return (
    <div
      data-landscape-card-deck="true"
      data-deck-anchor="bottom-right"
      data-deck-expanded={expanded ? 'true' : 'false'}
      className="fixed bottom-2.5 right-3 z-30 pb-safe px-safe flex flex-col items-end gap-2 pointer-events-none"
    >
      {submissionClosed && state.phase === 'NIGHT_ACTIONS' && (
        <div className="pointer-events-auto">
          <NightCutoffClosedBanner
            remainingLabel={
              remainingMs !== null ? `${Math.max(0, Math.ceil(remainingMs / 1000))}s` : undefined
            }
          />
        </div>
      )}

      {/* Inline confirm strip for Skip Tonight, Abstain, or self-targeted night action */}
      {expanded && (pendingSkipConfirm || pendingAbstainConfirm || selfReadyActionCard) && (
        <div
          data-landscape-inline-confirm="true"
          className="pointer-events-auto rounded-[2px] border-2 border-[#B58A4A] bg-[#14161D]/96 px-3 py-2 flex items-center gap-2 shadow-[0_6px_0_rgba(10,11,15,0.75)] max-w-[90vw]"
        >
          {pendingSkipConfirm ? (
            <>
              <span className="text-xs text-[#F4ECDA]">Pass ability tonight?</span>
              <button
                type="button"
                disabled={submitting || state.pause.isPaused}
                onClick={() => void onConfirmSkipTonight()}
                className="min-h-[44px] px-3 rounded-[2px] border-2 border-[#8F353B] bg-[#8F353B] text-[#F4ECDA] font-pixel text-[10px] uppercase whitespace-nowrap disabled:opacity-55"
              >
                {submitting ? 'Saving...' : 'Confirm Skip'}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={onCancelSkipConfirm}
                className="min-h-[44px] min-w-[44px] px-2.5 rounded-[2px] border-2 border-[#464652] bg-[#292A31] text-[#E8D9B7] flex items-center justify-center"
                aria-label="Cancel skip"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </>
          ) : pendingAbstainConfirm ? (
            <>
              <span className="text-xs text-[#F4ECDA]">Seal abstention?</span>
              <button
                type="button"
                disabled={submitting || state.pause.isPaused}
                onClick={() => void onConfirmAbstain()}
                className="min-h-[44px] px-3 rounded-[2px] border-2 border-[#B58A4A] bg-[#292A31] text-[#F4ECDA] font-pixel text-[10px] uppercase whitespace-nowrap disabled:opacity-55"
              >
                {submitting ? 'Sealing...' : 'Confirm Abstain'}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={onCancelAbstainConfirm}
                className="min-h-[44px] min-w-[44px] px-2.5 rounded-[2px] border-2 border-[#464652] bg-[#292A31] text-[#E8D9B7] flex items-center justify-center"
                aria-label="Cancel abstain"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </>
          ) : selfReadyActionCard && onConfirmSelfAction ? (
            <>
              <span className="text-xs text-[#F4ECDA] truncate max-w-[10rem]">
                {selfReadyActionCard.title}
              </span>
              <button
                type="button"
                disabled={submitting || state.pause.isPaused}
                onClick={() => void onConfirmSelfAction()}
                className="min-h-[44px] px-3 rounded-[2px] border-2 border-[#D7B273] bg-[#B58A4A] text-[#17191F] font-pixel text-[10px] uppercase whitespace-nowrap disabled:opacity-55"
              >
                {submitting ? 'Saving...' : 'Confirm Action'}
              </button>
            </>
          ) : null}
        </div>
      )}

      {/* Spread / Fanned Deck Hand (expands leftwards from bottom-right deck, keeping joystick clear) */}
      {expanded && (
        <div
          data-landscape-deck-spread="true"
          role="region"
          aria-label="Expanded card hand"
          className="pointer-events-auto flex items-end justify-end gap-2 max-w-[calc(100vw-9.75rem)] overflow-x-auto overscroll-x-contain pb-1 pt-2 px-1 transition-transform duration-150 ease-out"
        >
          {cards.map((card, idx) => {
            const isArmed = armedCardKey === card.key || Boolean(card.armed);
            const isDragging = draggingCardKey === card.key;
            const tiltDeg = cards.length > 1 ? (idx - (cards.length - 1) / 2) * 1.4 : 0;
            const toneClass = card.confirmed
              ? 'border-[#5F9E78] bg-[#1F3128] text-[#F4ECDA]'
              : isArmed
                ? 'border-[#D7B273] bg-[#3A3022] text-[#F4ECDA] -translate-y-1.5'
                : card.tone === 'crimson'
                  ? 'border-[#8F353B] bg-[#2D2025] text-[#F4ECDA]'
                  : card.tone === 'brass'
                    ? 'border-[#B58A4A] bg-[#25232A] text-[#F4ECDA]'
                    : 'border-[#4D4E5B] bg-[#1E2027] text-[#E8D9B7]';

            return (
              <button
                key={card.key}
                type="button"
                data-skill-card={card.key}
                data-card-archetype={card.archetype}
                aria-pressed={isArmed}
                disabled={card.disabled}
                style={{
                  transform: isArmed || isDragging ? 'translateY(-6px)' : `rotate(${tiltDeg}deg)`,
                }}
                onClick={() => onPressCard(card)}
                onPointerDown={(e) => {
                  if (card.requiresTarget && !card.disabled && onCardPointerDown) {
                    onCardPointerDown(card, e);
                  }
                }}
                className={`min-h-[88px] w-[124px] shrink-0 rounded-[3px] border-2 px-2.5 py-2 text-left flex flex-col justify-between shadow-[0_5px_0_rgba(10,11,15,0.75)] transition-transform duration-150 ease-out focus-visible:outline-2 focus-visible:outline-[#D7B273] disabled:opacity-55 ${toneClass} ${
                  isDragging ? 'opacity-65' : ''
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="w-6 h-6 rounded-[2px] border border-[#464652] bg-[#101217] flex items-center justify-center shrink-0">
                    {renderSkillCardIcon(card, false)}
                  </span>
                  <span className="px-1.5 py-0.5 rounded-[2px] border border-[#464652] bg-[#101217] font-pixel text-[8px] uppercase tracking-wider text-[#D7B273] truncate">
                    {card.badgeText}
                  </span>
                </div>
                <div className="space-y-0.5 min-w-0">
                  <p className="font-display text-sm font-semibold leading-tight text-[#F4ECDA] line-clamp-2">
                    {card.title}
                  </p>
                  <p className="text-[10px] text-[#B8B4AC] leading-tight line-clamp-2">
                    {card.subtitle}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Collapsed Stacked Deck Trigger (Bottom-Right Anchor) */}
      <div className="pointer-events-auto relative">
        {/* Stacked card-back underlayer */}
        <span
          aria-hidden="true"
          className="absolute -top-1 left-1 right-1 bottom-1 rounded-[3px] border border-[#7C5F34] bg-[#181A22] pointer-events-none"
        />
        <button
          type="button"
          data-landscape-deck-trigger="true"
          aria-expanded={expanded}
          aria-label={expanded ? 'Collapse card deck' : `Open card deck (${cards.length} cards)`}
          onClick={onToggleExpanded}
          className={`relative min-h-[54px] min-w-[132px] px-3 py-2 rounded-[3px] border-2 flex items-center justify-between gap-2.5 shadow-[0_4px_0_rgba(10,11,15,0.75)] transition-colors ${
            expanded
              ? 'border-[#D7B273] bg-[#3A3022] text-[#F4ECDA]'
              : hasActionWaiting
                ? 'border-[#D7B273] bg-[#242029] text-[#F4ECDA]'
                : 'border-[#7C5F34] bg-[#17191F]/95 text-[#E8D9B7] hover:border-[#B58A4A]'
          }`}
        >
          <span className="flex items-center gap-2 min-w-0">
            <span className="w-8 h-8 rounded-[2px] border border-[#B58A4A] bg-[#101217] flex items-center justify-center shrink-0">
              {hasActionWaiting ? (
                <Sparkles className="w-4 h-4 text-[#D7B273]" aria-hidden="true" />
              ) : (
                <Layers className="w-4 h-4 text-[#D7B273]" aria-hidden="true" />
              )}
            </span>
            <span className="text-left min-w-0">
              <span className="block font-pixel text-[9px] uppercase tracking-wider text-[#D7B273]">
                {hasActionWaiting ? 'Action Ready' : 'Cards'}
              </span>
              <span className="block font-mono text-xs font-semibold text-[#F4ECDA] tabular-nums">
                {cards.length} {cards.length === 1 ? 'Card' : 'Cards'}
              </span>
            </span>
          </span>

          <ChevronUp
            className={`w-4 h-4 text-[#D7B273] shrink-0 transition-transform duration-150 ${
              expanded ? 'rotate-180' : ''
            }`}
            aria-hidden="true"
          />
        </button>
      </div>
    </div>
  );
}
