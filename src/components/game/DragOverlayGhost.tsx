import { Check, Crosshair, Lock } from 'lucide-react';
import { GHOST_VERTICAL_OFFSET_PX, type CardDragState } from '../../hooks/useCardDrag.ts';

export function computeGhostPosition(clientX: number, clientY: number): { x: number; y: number } {
  return {
    x: clientX,
    y: clientY - GHOST_VERTICAL_OFFSET_PX,
  };
}

export function DragOverlayGhost({
  dragState,
  hoveredPlayerName,
}: {
  dragState: CardDragState | null;
  hoveredPlayerName?: string | null;
}) {
  if (!dragState || !dragState.isDragging) return null;

  const { x, y } = computeGhostPosition(dragState.currentX, dragState.currentY);
  const validHover = Boolean(dragState.hoveredTargetId && dragState.hoveredIsEligible && hoveredPlayerName);
  const lockedHover = Boolean(dragState.hoveredTargetId && !dragState.hoveredIsEligible);

  return (
    <div
      className="fixed inset-0 z-50 pointer-events-none select-none"
      aria-hidden="true"
      data-drag-ghost="true"
    >
      <div
        style={{
          transform: `translate3d(${x}px, ${y}px, 0) translate(-50%, -100%)`,
          willChange: 'transform',
        }}
        className={`w-44 px-3 py-2 rounded-[2px] border-2 shadow-[0_6px_0_rgba(10,11,15,0.8)] transition-colors ${
          validHover
            ? 'bg-[#213329]/95 border-[#5F9E78] text-[#F4ECDA]'
            : lockedHover
            ? 'bg-[#3B2226]/95 border-[#8F353B] text-[#EE8C93]'
            : 'bg-[#3A3022]/95 border-[#D7B273] text-[#F4ECDA]'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="font-pixel text-[10px] uppercase tracking-wider truncate">
            {dragState.cardLabel}
          </span>
          {validHover ? (
            <Check className="w-3.5 h-3.5 text-[#8ED0A6] shrink-0" />
          ) : lockedHover ? (
            <Lock className="w-3.5 h-3.5 text-[#EE8C93] shrink-0" />
          ) : (
            <Crosshair className="w-3.5 h-3.5 text-[#D7B273] shrink-0" />
          )}
        </div>
        <p className="font-mono text-[11px] leading-tight mt-1 truncate">
          {validHover
            ? `Stage: ${hoveredPlayerName}`
            : lockedHover
            ? `${hoveredPlayerName ?? 'Guest'} ineligible`
            : 'Drop onto highlighted guest'}
        </p>
      </div>
    </div>
  );
}
