import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import type { RoleId } from '../../../shared/types.ts';
import {
  ENCYCLOPEDIA_CATEGORIES,
  ROLE_ENCYCLOPEDIA,
  filterRoleEncyclopedia,
  getCategoryCounts,
  type EncyclopediaCategoryId,
  type RoleEncyclopediaEntry,
} from '../../data/roleEncyclopedia.ts';
import { InstinctCardIcon, RoleIconBadge } from './RoleIcon.tsx';
import { PixelButton, PixelDivider, PixelPanel } from '../ui/PixelUI.tsx';

function getFactionLabelTone(faction: RoleEncyclopediaEntry['definition']['faction']): string {
  if (faction === 'imposter') return 'text-[#EE8C93]';
  if (faction === 'independent') return 'text-[#D7B273]';
  return 'text-[#95BCE5]';
}

function getCardHoverBorder(faction: RoleEncyclopediaEntry['definition']['faction']): string {
  if (faction === 'imposter') return 'hover:border-[#8F353B]';
  if (faction === 'independent') return 'hover:border-[#B58A4A]';
  return 'hover:border-[#5E86B0]';
}

function getModalTone(faction: RoleEncyclopediaEntry['definition']['faction']): 'crimson' | 'brass' | 'info' {
  if (faction === 'imposter') return 'crimson';
  if (faction === 'independent') return 'brass';
  return 'info';
}

function DetailAccordionSection({
  title,
  isOpen,
  onToggle,
  children,
}: {
  title: string;
  isOpen: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const contentId = useId();
  return (
    <section className="border-t-2 border-dashed border-[#464652] pt-4">
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={contentId}
        onClick={onToggle}
        className="w-full min-h-[44px] flex items-center justify-between gap-3 text-left group py-1 rounded-[2px]"
      >
        <h3 className="font-display text-xl sm:text-2xl text-[#F4ECDA] group-hover:text-[#D7B273] transition-colors">
          {title}
        </h3>
        <span className="text-[#A9A9B1] group-hover:text-[#F4ECDA] transition-colors shrink-0">
          {isOpen ? (
            <ChevronUp className="w-5 h-5" aria-hidden="true" />
          ) : (
            <ChevronDown className="w-5 h-5" aria-hidden="true" />
          )}
        </span>
      </button>
      {isOpen && (
        <div id={contentId} className="pt-3 space-y-3 text-sm text-[#E8D9B7]/90 leading-relaxed">
          {children}
        </div>
      )}
    </section>
  );
}

export type DetailSectionKey = 'objective' | 'ability' | 'strategy' | 'interactions' | 'winLoss';

const DEFAULT_OPEN_SECTIONS: Record<DetailSectionKey, boolean> = {
  objective: true,
  ability: true,
  strategy: true,
  interactions: true,
  winLoss: true,
};

export function RoleDetailModal({
  entry,
  onClose,
  onSelectRole,
  navigationPool,
}: {
  entry: RoleEncyclopediaEntry;
  onClose: () => void;
  onSelectRole: (roleId: RoleId) => void;
  navigationPool: readonly RoleEncyclopediaEntry[];
}) {
  const titleId = useId();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const [openSections, setOpenSections] = useState<Record<DetailSectionKey, boolean>>(DEFAULT_OPEN_SECTIONS);

  useEffect(() => {
    setOpenSections(DEFAULT_OPEN_SECTIONS);
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
  }, [entry.id]);

  useEffect(() => {
    closeButtonRef.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  const pool = navigationPool.length > 0 ? navigationPool : ROLE_ENCYCLOPEDIA;
  const currentIndex = pool.findIndex((item) => item.id === entry.id);
  const hasMultiple = pool.length > 1 && currentIndex !== -1;
  const prevRole = hasMultiple ? pool[(currentIndex - 1 + pool.length) % pool.length] : null;
  const nextRole = hasMultiple ? pool[(currentIndex + 1) % pool.length] : null;

  const toggleSection = (key: DetailSectionKey) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
      className="fixed inset-0 z-50 bg-[#0D0F14]/88 flex items-end sm:items-center justify-center p-0 sm:p-6 pt-safe sm:pt-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-role-detail-modal={entry.id}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <motion.div
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 12 }}
        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
        className="w-full sm:max-w-3xl max-h-[92dvh] sm:max-h-[88dvh] flex flex-col"
      >
        <PixelPanel
          tone={getModalTone(entry.definition.faction)}
          className="flex flex-col max-h-[92dvh] sm:max-h-[88dvh] overflow-hidden"
        >
          {/* Sticky top bar inside dialog */}
          <div className="shrink-0 flex items-center justify-between gap-3 px-4 sm:px-6 py-3 bg-[#101217]/95 border-b-2 border-[#464652]">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-2 -ml-2 inline-flex items-center gap-1.5 text-xs font-medium text-[#A9A9B1] hover:text-[#F4ECDA] transition-colors whitespace-nowrap"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>All Roles</span>
            </button>

            <span className="font-mono text-[11px] text-[#A9A9B1] tabular-nums truncate">
              {currentIndex !== -1 ? `${currentIndex + 1} / ${pool.length}` : entry.classificationLabel}
            </span>

            <button
              ref={closeButtonRef}
              type="button"
              onClick={onClose}
              aria-label="Close role details"
              className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-[2px] border-2 border-[#464652] bg-[#17191F] text-[#E8D9B7] hover:border-[#D7B273] hover:text-[#F4ECDA] transition-colors shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Single comfortable scrollable content body */}
          <div
            ref={scrollRef}
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-6 py-5 sm:py-6 pb-safe space-y-5"
          >
            {/* A. Role Identity */}
            <header className="space-y-4">
              <div className="flex items-start gap-4">
                <RoleIconBadge
                  roleId={entry.id}
                  faction={entry.definition.faction}
                  size="lg"
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className={`font-mono text-xs font-medium ${getFactionLabelTone(entry.definition.faction)}`}>
                    {entry.classificationLabel}
                  </p>
                  <h2
                    id={titleId}
                    className="font-display text-3xl sm:text-4xl font-semibold text-[#F4ECDA] leading-[1.06]"
                  >
                    {entry.definition.name}
                  </h2>
                  <p className="text-sm text-[#A9A9B1] leading-snug">
                    {entry.tagline}
                  </p>
                </div>
              </div>

              <p className="font-mono text-xs text-[#E8D9B7]/85 leading-relaxed">
                {entry.quickFacts.join(' · ')}
              </p>

              <p className="text-sm sm:text-[15px] text-[#E8D9B7]/92 leading-relaxed">
                {entry.purpose}
              </p>
            </header>

            {/* B. Main Objective */}
            <DetailAccordionSection
              title="Main Objective"
              isOpen={openSections.objective}
              onToggle={() => toggleSection('objective')}
            >
              <p className="text-[#F4ECDA] font-medium">{entry.objective.summary}</p>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div className="p-3 bg-[#17191F] border border-[#464652] rounded-[2px] space-y-1">
                  <dt className="font-mono text-[11px] text-[#D7B273]">Victory Type</dt>
                  <dd className="text-sm text-[#F4ECDA]">{entry.objective.winType}</dd>
                </div>
                <div className="p-3 bg-[#17191F] border border-[#464652] rounded-[2px] space-y-1">
                  <dt className="font-mono text-[11px] text-[#D7B273]">Survival Required</dt>
                  <dd className="text-sm text-[#F4ECDA]">{entry.objective.survivalRequired}</dd>
                </div>
              </dl>
              <ul className="space-y-1.5 list-disc pl-5 text-[#E8D9B7]/88">
                {entry.objective.details.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </DetailAccordionSection>

            {/* C. Abilities & Mechanics */}
            <DetailAccordionSection
              title="Abilities & Mechanics"
              isOpen={openSections.ability}
              onToggle={() => toggleSection('ability')}
            >
              <div className="space-y-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h4 className="font-display text-xl text-[#D7B273]">{entry.ability.name}</h4>
                  <span className="font-mono text-xs text-[#A9A9B1]">{entry.ability.usageLimit}</span>
                </div>
                <p className="text-[#F4ECDA]">{entry.ability.effect}</p>

                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 pt-1 text-sm">
                  <div className="space-y-0.5">
                    <dt className="font-mono text-[11px] text-[#A9A9B1]">When to use</dt>
                    <dd className="text-[#E8D9B7]">{entry.ability.timing}</dd>
                  </div>
                  <div className="space-y-0.5">
                    <dt className="font-mono text-[11px] text-[#A9A9B1]">How to activate</dt>
                    <dd className="text-[#E8D9B7]">{entry.ability.activation}</dd>
                  </div>
                </dl>

                <div className="space-y-1.5 pt-1">
                  <h5 className="font-mono text-xs text-[#D7B273]">Restrictions & Limitations</h5>
                  <ul className="space-y-1.5 list-disc pl-5 text-[#E8D9B7]/88">
                    {entry.ability.restrictions.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>

                <div className="space-y-1 pt-1">
                  <h5 className="font-mono text-xs text-[#D7B273]">After Resolution</h5>
                  <p className="text-[#E8D9B7]/90">{entry.ability.outcomes}</p>
                </div>

                {/* Special reference table for Executioner multi-target quota */}
                {entry.executionerQuotaTable && (
                  <div className="pt-2 space-y-2">
                    <h5 className="font-mono text-xs text-[#D7B273]">Quota Scaling by Starting Room Size</h5>
                    <div className="overflow-x-auto border border-[#464652] rounded-[2px] bg-[#17191F]">
                      <table className="w-full text-left text-sm">
                        <thead className="border-b border-[#464652] bg-[#101217] font-mono text-[11px] text-[#A9A9B1]">
                          <tr>
                            <th className="px-3.5 py-2 font-medium">Starting Players</th>
                            <th className="px-3.5 py-2 font-medium">Required Daytime-Voted Marks</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#34343D] font-mono text-xs tabular-nums">
                          {entry.executionerQuotaTable.map((row) => (
                            <tr key={row.playerRange}>
                              <td className="px-3.5 py-2.5 text-[#E8D9B7]">{row.playerRange}</td>
                              <td className="px-3.5 py-2.5 text-[#F4ECDA]">
                                {row.quota} targets
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Special reference list for Guest Instinct Cards */}
                {entry.instinctCards && (
                  <div className="pt-2 space-y-2.5">
                    <h5 className="font-mono text-xs text-[#D7B273]">
                      Possible Single-Use Instinct Cards
                    </h5>
                    <div className="divide-y divide-[#3C3D48] border border-[#464652] rounded-[2px] bg-[#17191F]">
                      {entry.instinctCards.map((card) => (
                        <div key={card.id} className="p-3.5 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <InstinctCardIcon cardId={card.id} />
                              <span className="font-display text-lg text-[#F4ECDA] truncate">
                                {card.name}
                              </span>
                            </div>
                            <span className="font-mono text-[11px] text-[#A9A9B1] shrink-0">
                              {card.usageLimit} use · {card.targeting}
                            </span>
                          </div>
                          <p className="text-xs text-[#E8D9B7]/88 leading-relaxed">{card.note}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </DetailAccordionSection>

            {/* D. Gameplay Strategy */}
            <DetailAccordionSection
              title="Gameplay Strategy"
              isOpen={openSections.strategy}
              onToggle={() => toggleSection('strategy')}
            >
              <p className="text-[#F4ECDA]">{entry.strategy.playstyle}</p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                <div className="space-y-1.5">
                  <h5 className="font-mono text-xs text-[#D7B273]">Key Decisions</h5>
                  <ul className="space-y-1.5 list-disc pl-5 text-[#E8D9B7]/88">
                    {entry.strategy.keyDecisions.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>

                <div className="space-y-1.5">
                  <h5 className="font-mono text-xs text-[#EE8C93]">Common Mistakes to Avoid</h5>
                  <ul className="space-y-1.5 list-disc pl-5 text-[#E8D9B7]/88">
                    {entry.strategy.commonMistakes.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="space-y-1.5 pt-1">
                <h5 className="font-mono text-xs text-[#95BCE5]">Tactical Tips</h5>
                <ul className="space-y-1.5 list-disc pl-5 text-[#E8D9B7]/88">
                  {entry.strategy.tacticalTips.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            </DetailAccordionSection>

            {/* E. Important Interactions */}
            <DetailAccordionSection
              title="Important Interactions"
              isOpen={openSections.interactions}
              onToggle={() => toggleSection('interactions')}
            >
              <ul className="space-y-2 list-disc pl-5 text-[#E8D9B7]/90">
                {entry.interactions.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </DetailAccordionSection>

            {/* F. Winning & Losing */}
            <DetailAccordionSection
              title="Winning & Losing"
              isOpen={openSections.winLoss}
              onToggle={() => toggleSection('winLoss')}
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-3.5 bg-[#1B2620] border border-[#5F9E78]/60 rounded-[2px] space-y-1.5">
                  <h5 className="font-mono text-xs text-[#8ED0A6]">How You Win</h5>
                  <ul className="space-y-1.5 list-disc pl-5 text-sm text-[#E8D9B7]">
                    {entry.winLoss.howToWin.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
                <div className="p-3.5 bg-[#2A1E22] border border-[#8F353B]/70 rounded-[2px] space-y-1.5">
                  <h5 className="font-mono text-xs text-[#EE8C93]">How You Lose</h5>
                  <ul className="space-y-1.5 list-disc pl-5 text-sm text-[#E8D9B7]">
                    {entry.winLoss.howToLose.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
              </div>
              {entry.winLoss.specialConditions && entry.winLoss.specialConditions.length > 0 && (
                <div className="space-y-1 pt-1">
                  <h5 className="font-mono text-xs text-[#D7B273]">Special Notes</h5>
                  <ul className="space-y-1.5 list-disc pl-5 text-[#E8D9B7]/88">
                    {entry.winLoss.specialConditions.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}
            </DetailAccordionSection>

            <PixelDivider />

            {/* Previous / Next role navigation */}
            {hasMultiple && prevRole && nextRole && (
              <nav
                aria-label="Browse adjacent roles"
                className="flex flex-wrap items-center justify-between gap-2 pt-1"
              >
                <PixelButton
                  variant="secondary"
                  size="sm"
                  onClick={() => onSelectRole(prevRole.id)}
                  className="whitespace-nowrap max-w-[48%]"
                >
                  <ChevronLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{prevRole.definition.name}</span>
                </PixelButton>
                <PixelButton
                  variant="secondary"
                  size="sm"
                  onClick={() => onSelectRole(nextRole.id)}
                  className="whitespace-nowrap max-w-[48%]"
                >
                  <span className="truncate">{nextRole.definition.name}</span>
                  <ChevronRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                </PixelButton>
              </nav>
            )}
          </div>
        </PixelPanel>
      </motion.div>
    </motion.div>
  );
}

export function RoleEncyclopedia({
  variant,
  initialSelectedRoleId = null,
}: {
  variant: 'desktop' | 'mobile';
  initialSelectedRoleId?: RoleId | null;
}) {
  const [category, setCategory] = useState<EncyclopediaCategoryId>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedRoleId, setSelectedRoleId] = useState<RoleId | null>(initialSelectedRoleId);

  const searchInputId = useId();
  const categoryCounts = useMemo(() => getCategoryCounts(), []);
  const visibleRoles = useMemo(
    () => filterRoleEncyclopedia(category, searchQuery),
    [category, searchQuery]
  );

  const selectedEntry = useMemo(
    () =>
      selectedRoleId
        ? ROLE_ENCYCLOPEDIA.find((entry) => entry.id === selectedRoleId) ?? null
        : null,
    [selectedRoleId]
  );

  const activeCategoryMeta = useMemo(
    () => ENCYCLOPEDIA_CATEGORIES.find((cat) => cat.id === category) ?? ENCYCLOPEDIA_CATEGORIES[0],
    [category]
  );

  const resetFilters = () => {
    setCategory('all');
    setSearchQuery('');
  };

  const hasActiveFilter = category !== 'all' || searchQuery.trim().length > 0;

  if (variant === 'mobile') {
    return (
      <section
        aria-label="Role encyclopedia"
        className="flex-1 min-h-0 flex flex-col overflow-hidden px-safe pt-2.5 pb-2 gap-2.5"
      >
        {/* Fixed compact mobile controls */}
        <div className="shrink-0 space-y-2">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="font-display text-2xl text-[#F4ECDA] leading-none">
              Role Encyclopedia
            </h2>
            <span className="font-mono text-[11px] text-[#D7B273] tabular-nums whitespace-nowrap">
              {visibleRoles.length} of {ROLE_ENCYCLOPEDIA.length}
            </span>
          </div>

          {/* Search input */}
          <div className="relative">
            <label htmlFor={searchInputId} className="sr-only">
              Search roles
            </label>
            <Search
              className="w-4 h-4 text-[#A9A9B1] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id={searchInputId}
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search role, ability, or keyword..."
              className="w-full min-h-[44px] pl-9 pr-10 rounded-[2px] bg-[#101217] border-2 border-[#464652] text-sm text-[#F4ECDA] placeholder:text-[#94949F] focus:border-[#D7B273]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear role search"
                className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[38px] min-h-[38px] flex items-center justify-center text-[#A9A9B1] hover:text-[#F4ECDA]"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Horizontally scrollable category filter tabs */}
          <div
            className="flex items-center gap-1 overflow-x-auto pb-0.5 -mx-0.5 px-0.5"
            role="tablist"
            aria-label="Filter mobile roles by category"
          >
            {ENCYCLOPEDIA_CATEGORIES.map((cat) => {
              const active = category === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setCategory(cat.id)}
                  className={`min-h-[40px] px-3 py-1.5 rounded-[2px] border-2 text-xs font-medium whitespace-nowrap shrink-0 transition-colors tabular-nums ${
                    active
                      ? 'bg-[#3A3022] border-[#B58A4A] text-[#F4ECDA]'
                      : 'bg-[#101217] border-[#464652] text-[#A9A9B1] hover:text-[#F4ECDA]'
                  }`}
                >
                  {cat.shortLabel} ({categoryCounts[cat.id]})
                </button>
              );
            })}
          </div>
        </div>

        {/* Single comfortable scrollable role list */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-2.5 pr-0.5">
          {visibleRoles.length === 0 ? (
            <div className="p-6 text-center bg-[#101217] border-2 border-[#464652] rounded-[2px] space-y-3">
              <p className="text-sm text-[#E8D9B7]">No roles match your current filter.</p>
              <PixelButton variant="secondary" size="sm" onClick={resetFilters}>
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Reset Filters</span>
              </PixelButton>
            </div>
          ) : (
            visibleRoles.map((entry) => (
              <article
                key={entry.id}
                className={`mp-panel-deep p-3.5 space-y-2.5 transition-colors ${getCardHoverBorder(entry.definition.faction)}`}
              >
                <div className="flex items-start gap-3">
                  <RoleIconBadge
                    roleId={entry.id}
                    faction={entry.definition.faction}
                    size="sm"
                  />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className={`font-mono text-[11px] ${getFactionLabelTone(entry.definition.faction)}`}>
                      {entry.classificationLabel}
                    </p>
                    <h3 className="font-display text-xl text-[#F4ECDA] leading-tight">
                      {entry.definition.name}
                    </h3>
                  </div>
                </div>
                <p className="text-xs text-[#A9A9B1] leading-relaxed">{entry.tagline}</p>
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="font-mono text-[11px] text-[#E8D9B7]/75 truncate">
                    {entry.quickFacts.slice(0, 2).join(' · ')}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedRoleId(entry.id)}
                    className="min-h-[40px] px-3 inline-flex items-center gap-1 rounded-[2px] border border-[#555666] bg-[#292A31] text-xs font-medium text-[#F4ECDA] hover:border-[#D7B273] whitespace-nowrap shrink-0 transition-colors"
                  >
                    <span>View Details</span>
                    <ChevronRight className="w-3.5 h-3.5 text-[#D7B273]" aria-hidden="true" />
                  </button>
                </div>
              </article>
            ))
          )}
        </div>

        <AnimatePresence>
          {selectedEntry && (
            <RoleDetailModal
              entry={selectedEntry}
              onClose={() => setSelectedRoleId(null)}
              onSelectRole={(id) => setSelectedRoleId(id)}
              navigationPool={visibleRoles}
            />
          )}
        </AnimatePresence>
      </section>
    );
  }

  return (
    <section
      id="roles"
      aria-label="Role encyclopedia"
      className="max-w-6xl mx-auto w-full px-10 py-20 border-t-2 border-dashed border-[#464652] space-y-8"
    >
      {/* Editorial header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
          <p className="font-pixel text-[11px] uppercase tracking-wider text-[#D7B273]">
            Role Encyclopedia
          </p>
          <h2 className="font-display text-5xl text-[#F4ECDA] leading-tight">
            Fifteen identities across three agendas.
          </h2>
          <p className="text-sm sm:text-base text-[#A9A9B1] leading-relaxed">
            Study every role’s ability, cooldowns, interactions, strategy, and exact win conditions before stepping into the manor. All entries reflect live game rules without exposing active match secrets.
          </p>
        </div>

        {/* Search input */}
        <div className="w-full lg:w-80 shrink-0 relative">
          <label htmlFor={searchInputId} className="sr-only">
            Search roles
          </label>
          <Search
            className="w-4 h-4 text-[#A9A9B1] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            id={searchInputId}
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search role, ability, or mechanic..."
            className="w-full min-h-[44px] pl-10 pr-10 rounded-[2px] bg-[#101217] border-2 border-[#464652] text-sm text-[#F4ECDA] placeholder:text-[#94949F] focus:border-[#D7B273]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear role search"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] flex items-center justify-center text-[#A9A9B1] hover:text-[#F4ECDA]"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Category Filter Bar */}
      <div className="space-y-2.5">
        <div
          className="flex flex-wrap items-center gap-1.5 p-1.5 bg-[#101217] border-2 border-[#464652] rounded-[2px] w-fit max-w-full"
          role="tablist"
          aria-label="Filter roles by category"
        >
          {ENCYCLOPEDIA_CATEGORIES.map((cat) => {
            const active = category === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setCategory(cat.id)}
                className={`px-3.5 py-2 min-h-[40px] text-xs font-medium rounded-[2px] border-2 transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                  active
                    ? 'bg-[#3A3022] border-[#B58A4A] text-[#F4ECDA]'
                    : 'border-transparent text-[#A9A9B1] hover:text-[#F4ECDA]'
                }`}
              >
                {cat.shortLabel} ({categoryCounts[cat.id]})
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[#A9A9B1]">
          <p>{activeCategoryMeta.description}</p>
          <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums">
            <span>
              Showing {visibleRoles.length} of {ROLE_ENCYCLOPEDIA.length}
            </span>
            {hasActiveFilter && (
              <button
                type="button"
                onClick={resetFilters}
                className="text-[#D7B273] hover:text-[#F4ECDA] underline underline-offset-4 inline-flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                <span>Show all</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Role Cards Grid */}
      {visibleRoles.length === 0 ? (
        <PixelPanel tone="deep" className="p-10 text-center space-y-4">
          <h3 className="font-display text-2xl text-[#F4ECDA]">No matching roles found</h3>
          <p className="text-sm text-[#A9A9B1] max-w-md mx-auto">
            Try searching for a role name, ability, or keyword like “cooldown,” “protect,” “quota,” or “instinct.”
          </p>
          <PixelButton variant="secondary" size="md" onClick={resetFilters}>
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            <span>Reset Filters</span>
          </PixelButton>
        </PixelPanel>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-5">
          {visibleRoles.map((entry) => (
            <article
              key={entry.id}
              className={`mp-panel-deep p-5 flex flex-col gap-3.5 transition-colors ${getCardHoverBorder(entry.definition.faction)}`}
            >
              <div className="flex items-start gap-3.5">
                <RoleIconBadge
                  roleId={entry.id}
                  faction={entry.definition.faction}
                  size="md"
                />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className={`font-mono text-[11px] font-medium ${getFactionLabelTone(entry.definition.faction)}`}>
                    {entry.classificationLabel}
                  </p>
                  <h3 className="font-display text-2xl text-[#F4ECDA] leading-snug">
                    {entry.definition.name}
                  </h3>
                </div>
              </div>

              <p className="text-sm text-[#A9A9B1] leading-relaxed flex-1">
                {entry.tagline}
              </p>

              <p className="font-mono text-[11px] text-[#E8D9B7]/78 leading-relaxed">
                {entry.quickFacts.slice(0, 2).join(' · ')}
              </p>

              <div className="pt-2 border-t border-dashed border-[#3C3D48] flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] text-[#A9A9B1] truncate">
                  {entry.ability.name}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedRoleId(entry.id)}
                  className="min-h-[38px] px-3 inline-flex items-center gap-1 rounded-[2px] border border-[#555666] bg-[#292A31] text-xs font-medium text-[#F4ECDA] hover:border-[#D7B273] hover:text-[#D7B273] whitespace-nowrap shrink-0 transition-colors"
                >
                  <span>View Details</span>
                  <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Detail Modal */}
      <AnimatePresence>
        {selectedEntry && (
          <RoleDetailModal
            entry={selectedEntry}
            onClose={() => setSelectedRoleId(null)}
            onSelectRole={(id) => setSelectedRoleId(id)}
            navigationPool={visibleRoles}
          />
        )}
      </AnimatePresence>
    </section>
  );
}
