import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { GripVertical, Lock } from 'lucide-react';
import type { RoleId } from '../../../shared/types.ts';

export type SkillCardArchetype =
  | 'active_reusable'
  | 'active_limited'
  | 'active_self'
  | 'passive'
  | 'conditional_locked'
  | 'objective'
  | 'skip'
  | 'vote';

export interface SkillCardModel {
  key: string;
  archetype: SkillCardArchetype;
  title: string;
  subtitle: string;
  badgeText: string;
  requiresTarget: boolean;
  disabled: boolean;
  confirmed?: boolean;
  armed?: boolean;
  tone?: 'brass' | 'crimson' | 'emerald' | 'slate' | 'muted';
  kind?: 'primary' | 'skip' | 'abstain' | 'ready' | 'role' | 'notes' | 'info';
  abilityText?: string;
  restrictionText?: string | null;
  roleId?: RoleId;
}

export function isCardDraggableArchetype(
  archetype: SkillCardArchetype,
  disabled: boolean,
  requiresTarget: boolean
): boolean {
  if (disabled || !requiresTarget) return false;
  return archetype === 'active_reusable' || archetype === 'active_limited' || archetype === 'vote';
}

const TONE_MAP: Record<NonNullable<SkillCardModel['tone']>, string> = {
  brass: 'bg-[#2C251B] border-[#B58A4A] text-[#F4ECDA]',
  crimson: 'bg-[#361F23] border-[#8F353B] text-[#F4ECDA]',
  emerald: 'bg-[#1E3126] border-[#5F9E78] text-[#F4ECDA]',
  slate: 'bg-[#23252D] border-[#535464] text-[#E8D9B7]',
  muted: 'bg-[#17191F] border-[#3C3D48] text-[#A9A9B1]',
};

const CREST_BORDER_MAP: Record<NonNullable<SkillCardModel['tone']>, string> = {
  brass: 'border-[#7C5F34]',
  crimson: 'border-[#6D292F]',
  emerald: 'border-[#3E6D51]',
  slate: 'border-[#464652]',
  muted: 'border-[#2E3039]',
};

export function SkillCard({
  card,
  icon,
  isDragging = false,
  layout = 'compact',
  singleInDeck = false,
  onPress,
  onPointerDownCard,
}: {
  card: SkillCardModel;
  icon?: ReactNode;
  isDragging?: boolean;
  layout?: 'compact' | 'showcase';
  singleInDeck?: boolean;
  onPress: () => void;
  onPointerDownCard?: (e: ReactPointerEvent<HTMLButtonElement>) => void;
}) {
  const draggable = isCardDraggableArchetype(card.archetype, card.disabled, card.requiresTarget);
  const tone = card.tone ?? (card.disabled ? 'muted' : 'slate');
  const activeBorder = card.armed
    ? 'ring-2 ring-[#D7B273] border-[#D7B273] bg-[#3A3022] text-[#F4ECDA]'
    : card.confirmed
    ? 'border-[#5F9E78] bg-[#213329] text-[#F4ECDA]'
    : TONE_MAP[tone];
  const crestBorder = card.confirmed
    ? 'border-[#5F9E78]/65'
    : card.armed
    ? 'border-[#D7B273]/75'
    : CREST_BORDER_MAP[tone];

  if (layout === 'showcase') {
    const showcaseWidth = singleInDeck
      ? 'w-full max-w-[264px] mx-auto'
      : 'w-[clamp(160px,46vw,216px)] shrink-0 snap-start';

    return (
      <button
        type="button"
        data-skill-card-key={card.key}
        data-skill-archetype={card.archetype}
        data-skill-draggable={draggable ? 'true' : 'false'}
        data-skill-layout="showcase"
        disabled={card.disabled}
        aria-pressed={card.armed}
        onPointerDown={draggable ? onPointerDownCard : undefined}
        onClick={onPress}
        className={`mp-tcg-card mp-tcg-showcase ${showcaseWidth} p-2.5 border-2 text-left flex flex-col justify-between gap-1.5 select-none focus-visible:outline-2 focus-visible:outline-[#D7B273] disabled:opacity-60 disabled:cursor-not-allowed ${
          draggable ? 'touch-none cursor-grab active:cursor-grabbing' : 'touch-pan-x'
        } ${isDragging ? 'opacity-40 scale-[0.98]' : ''} ${activeBorder}`}
      >
        {/* Top Plate: Card Title & Status/Uses Rank Badge */}
        <div className="flex items-center justify-between gap-1.5 w-full min-w-0">
          <div className="flex items-center gap-1 min-w-0">
            {draggable ? (
              <GripVertical className="w-3.5 h-3.5 text-[#D7B273] shrink-0" aria-hidden="true" />
            ) : card.archetype === 'conditional_locked' ? (
              <Lock className="w-3 h-3 text-[#A9A9B1] shrink-0" aria-hidden="true" />
            ) : null}
            <span className="font-display text-sm sm:text-base font-bold tracking-tight truncate leading-tight">
              {card.title}
            </span>
          </div>
          <span
            className={`px-1.5 py-0.5 rounded-[2px] border font-pixel text-[9px] uppercase tracking-wider leading-none shrink-0 whitespace-nowrap ${
              card.confirmed
                ? 'bg-[#17281F] border-[#5F9E78] text-[#8ED0A6]'
                : card.archetype === 'skip'
                ? 'bg-[#3B2226] border-[#8F353B] text-[#EE8C93]'
                : card.armed
                ? 'bg-[#17191F] border-[#D7B273] text-[#D7B273]'
                : 'bg-[#17191F] border-[#464652] text-[#D7B273]'
            }`}
          >
            {card.badgeText}
          </span>
        </div>

        {/* Center Recessed Sigil / Artwork Chamber */}
        <div
          className={`mp-tcg-frame border ${crestBorder} px-2.5 py-2 flex items-center gap-2.5 min-h-[52px] flex-1`}
        >
          <div className="w-9 h-9 rounded-[2px] border border-[#B58A4A]/50 bg-[#17191F] flex items-center justify-center shrink-0">
            {icon}
          </div>
          <div className="min-w-0 flex-1 space-y-0.5">
            {card.abilityText ? (
              <p className="text-[11px] leading-snug text-[#E8D9B7] line-clamp-2">
                {card.abilityText}
              </p>
            ) : (
              <p className="text-[11px] leading-snug text-[#E8D9B7] line-clamp-2">
                {card.subtitle}
              </p>
            )}
          </div>
        </div>

        {/* Action Prompt & Persistent Restriction Footer */}
        <div className="space-y-1 w-full min-w-0">
          <div className="flex items-center justify-between gap-1.5">
            <span className="font-mono text-[10px] leading-tight text-[#D7B273] truncate">
              {card.subtitle}
            </span>
          </div>
          {card.restrictionText && (
            <div className="px-1.5 py-0.5 rounded-[2px] bg-[#101217]/90 border border-[#3C3D48] font-mono text-[9px] text-[#A9A9B1] truncate">
              {card.restrictionText}
            </div>
          )}
        </div>
      </button>
    );
  }

  // Compact layout (Floating mini card inside TargetSelectionOverlay or Stage B baseline layout)
  return (
    <button
      type="button"
      data-skill-card-key={card.key}
      data-skill-archetype={card.archetype}
      data-skill-draggable={draggable ? 'true' : 'false'}
      data-skill-layout="compact"
      disabled={card.disabled}
      aria-pressed={card.armed}
      onPointerDown={draggable ? onPointerDownCard : undefined}
      onClick={onPress}
      className={`mp-tcg-card min-h-[60px] min-w-[144px] max-w-[220px] shrink-0 snap-start px-2.5 py-2 border-2 text-left flex flex-col justify-between gap-1 select-none focus-visible:outline-2 focus-visible:outline-[#D7B273] disabled:opacity-55 disabled:cursor-not-allowed ${
        draggable ? 'touch-none cursor-grab active:cursor-grabbing' : 'touch-pan-x'
      } ${isDragging ? 'opacity-40' : ''} ${activeBorder}`}
    >
      <div className="flex items-center justify-between gap-1.5 w-full min-w-0">
        <div className="flex items-center gap-1.5 min-w-0">
          {draggable ? (
            <GripVertical className="w-3 h-3 text-[#D7B273] shrink-0" aria-hidden="true" />
          ) : card.archetype === 'conditional_locked' ? (
            <Lock className="w-3 h-3 text-[#A9A9B1] shrink-0" aria-hidden="true" />
          ) : null}
          {icon && <span className="shrink-0">{icon}</span>}
          <span className="text-xs font-semibold truncate">{card.title}</span>
        </div>
        <span
          className={`px-1.5 py-0.5 rounded-[2px] border font-mono text-[10px] leading-none shrink-0 whitespace-nowrap ${
            card.confirmed
              ? 'bg-[#17281F] border-[#5F9E78] text-[#8ED0A6]'
              : card.archetype === 'skip'
              ? 'bg-[#3B2226] border-[#8F353B] text-[#EE8C93]'
              : card.armed
              ? 'bg-[#17191F] border-[#D7B273] text-[#D7B273]'
              : 'bg-[#17191F] border-[#464652] text-[#D7B273]'
          }`}
        >
          {card.badgeText}
        </span>
      </div>
      <span className="font-mono text-[10px] leading-tight text-[#A9A9B1] truncate w-full">
        {card.subtitle}
      </span>
    </button>
  );
}
