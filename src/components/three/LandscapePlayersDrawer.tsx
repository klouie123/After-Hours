import { useEffect, useRef } from 'react';
import { Users, X } from 'lucide-react';
import type { Faction, PublicPlayer, RoleId } from '../../../shared/types.ts';
import { PlayerListPanel } from '../player/PlayerListPanel.tsx';

/**
 * Stage 8A Contextual Players Drawer for 3D Landscape HUD.
 * - Closed by default; slides over the right edge without shifting 3D scene or scrolling page.
 * - Preserves living/eliminated tags, host transfer, and Living Imposter fellow-ally privacy.
 */
export function LandscapePlayersDrawer({
  open,
  onClose,
  players,
  self,
  aliveCount,
  isHost,
  isDisplayMode,
  onTransferHost,
  selfRoleName,
  selfFaction,
  fellowImposters,
}: {
  open: boolean;
  onClose: () => void;
  players: PublicPlayer[];
  self: PublicPlayer | null;
  aliveCount: number;
  isHost: boolean;
  isDisplayMode: boolean;
  onTransferHost: (playerId: string) => Promise<void>;
  selfRoleName?: string;
  selfFaction?: Faction;
  fellowImposters?: Array<{
    id: string;
    name: string;
    roleId: RoleId;
    roleName: string;
    faction?: Faction;
    isAlive: boolean;
  }>;
}) {
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open || isDisplayMode) return;
    closeButtonRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, isDisplayMode]);

  if (!open || isDisplayMode) return null;

  return (
    <div
      data-landscape-players-drawer="true"
      role="dialog"
      aria-modal="true"
      aria-label="Room players"
      className="fixed inset-0 z-40 pointer-events-auto"
    >
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 bg-[#0A0B0F]/55"
      />

      <aside className="fixed top-[3.35rem] right-0 bottom-0 w-[min(22rem,88vw)] pb-safe pr-safe border-l-2 border-t-2 border-[#B58A4A] bg-[#14161D] text-[#E8D9B7] shadow-[-8px_0_0_rgba(10,11,15,0.65)] flex flex-col overflow-hidden transition-transform duration-150 ease-out">
        <div className="shrink-0 flex items-center justify-between gap-2 px-3 py-2 border-b-2 border-[#3C3D48] bg-[#101217]">
          <div className="flex items-center gap-2 min-w-0">
            <Users className="w-4 h-4 text-[#D7B273] shrink-0" aria-hidden="true" />
            <h2 className="font-display text-lg text-[#F4ECDA] leading-none truncate tabular-nums">
              Guests ({aliveCount}/{players.length})
            </h2>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close players drawer"
            className="min-w-[44px] min-h-[44px] rounded-[2px] border-2 border-[#464652] bg-[#292A31] text-[#E8D9B7] flex items-center justify-center hover:border-[#B58A4A] shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3">
          <PlayerListPanel
            players={players}
            self={self}
            isLobby={false}
            canTransferHost={isHost}
            onTransferHost={onTransferHost}
            selfRoleName={selfRoleName}
            selfFaction={selfFaction}
            fellowImposters={fellowImposters}
          />
        </div>
      </aside>
    </div>
  );
}
