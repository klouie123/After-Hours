import { useEffect, useRef } from 'react';
import { ShieldAlert, X } from 'lucide-react';
import type { PrivateRolePayload } from '../../../shared/types.ts';
import { PrivateRoleCard } from '../roles/PrivateRoleCard.tsx';
import { PixelPanel } from '../ui/PixelUI.tsx';

export function PrivateRoleOverlay({
  open,
  role,
  revealed,
  onToggleReveal,
  onClose,
  landscapeMode = false,
}: {
  open: boolean;
  role: PrivateRolePayload | null;
  revealed: boolean;
  onToggleReveal: (next: boolean) => void;
  onClose: () => void;
  landscapeMode?: boolean;
}) {
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  const handleDismiss = () => {
    onToggleReveal(false);
    onClose();
  };

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onToggleReveal(false);
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      previousFocusRef.current?.focus?.();
    };
  }, [open, onClose, onToggleReveal]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Private identity card"
      className={`${landscapeMode ? '' : 'md:hidden '}fixed inset-0 z-50 bg-[#101217]/88 flex flex-col justify-center items-center p-3 pt-safe pb-safe`}
      onClick={(e) => {
        if (e.target === e.currentTarget) handleDismiss();
      }}
    >
      <div className="w-full max-w-sm max-h-[92dvh] flex flex-col rounded-[2px] border-2 border-[#B58A4A] bg-[#17191F] shadow-[0_10px_0_rgba(10,11,15,0.75)] overflow-hidden">
        <div className="flex items-center justify-between gap-2 px-3.5 py-2 border-b-2 border-[#3C3D48] bg-[#101217] shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldAlert className="w-4 h-4 text-[#D7B273] shrink-0" aria-hidden="true" />
            <span className="font-pixel text-[10px] uppercase tracking-wider text-[#D7B273] truncate">
              Private Role Dossier
            </span>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={handleDismiss}
            aria-label="Hide and close role overlay"
            className="min-w-[44px] min-h-[44px] rounded-[2px] border-2 border-[#464652] bg-[#292A31] text-[#E8D9B7] flex items-center justify-center hover:border-[#B58A4A] shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3">
          {role ? (
            <PrivateRoleCard
              role={role}
              revealed={revealed}
              onToggleReveal={onToggleReveal}
            />
          ) : (
            <PixelPanel tone="slate" className="w-full p-6 text-center">
              <p className="text-sm text-[#A9A9B1]">No secret role is assigned yet.</p>
            </PixelPanel>
          )}
        </div>
      </div>
    </div>
  );
}
