import { useEffect, useRef } from 'react';
import { MessageSquare, X } from 'lucide-react';
import type { ChatChannel, ChatMessageDTO, GamePhase, PublicPlayer } from '../../../shared/types.ts';
import { ChatPanel } from '../chat/ChatPanel.tsx';

/**
 * Stage 8A Fixed Right-Edge Chat Drawer for 3D Landscape HUD.
 * - Closed by default; mounts only when opened so inactive channel text never clutters or leaks DOM.
 * - Internally scrollable message feed + bottom-pinned composer without resizing or scrolling outer viewport.
 * - Zero compositor blur filters, Escape dismissible, >= 44px touch targets.
 */
export function LandscapeChatDrawer({
  open,
  onClose,
  allowedChannels,
  chat,
  phase,
  self,
  isPaused,
  isDisplayMode,
  onSend,
  activeChannel,
  onActiveChannelChange,
  draft,
  onDraftChange,
}: {
  open: boolean;
  onClose: () => void;
  allowedChannels: ChatChannel[];
  chat: Record<ChatChannel, ChatMessageDTO[]>;
  phase: GamePhase;
  self: PublicPlayer | null;
  isPaused: boolean;
  isDisplayMode: boolean;
  onSend: (channel: ChatChannel, body: string) => Promise<void>;
  activeChannel?: ChatChannel;
  onActiveChannelChange?: (ch: ChatChannel) => void;
  draft?: string;
  onDraftChange?: (val: string) => void;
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
      data-landscape-chat-drawer="true"
      role="dialog"
      aria-modal="true"
      aria-label="Room chat"
      className="fixed inset-0 z-40 pointer-events-auto"
    >
      {/* Dimming scrim outside drawer */}
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 bg-[#0A0B0F]/55"
      />

      <aside className="fixed top-[3.35rem] right-0 bottom-0 w-[min(22rem,88vw)] pb-safe pr-safe border-l-2 border-t-2 border-[#B58A4A] bg-[#14161D] text-[#E8D9B7] shadow-[-8px_0_0_rgba(10,11,15,0.65)] flex flex-col overflow-hidden transition-transform duration-150 ease-out">
        <div className="shrink-0 flex items-center justify-between gap-2 px-3 py-2 border-b-2 border-[#3C3D48] bg-[#101217]">
          <div className="flex items-center gap-2 min-w-0">
            <MessageSquare className="w-4 h-4 text-[#D7B273] shrink-0" aria-hidden="true" />
            <h2 className="font-display text-lg text-[#F4ECDA] leading-none truncate">
              Room Channels
            </h2>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close chat drawer"
            className="min-w-[44px] min-h-[44px] rounded-[2px] border-2 border-[#464652] bg-[#292A31] text-[#E8D9B7] flex items-center justify-center hover:border-[#B58A4A] shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 min-h-0 flex flex-col overflow-hidden p-2">
          <ChatPanel
            allowedChannels={allowedChannels}
            chat={chat}
            phase={phase}
            self={self}
            isPaused={isPaused}
            isDisplayMode={isDisplayMode}
            onSend={onSend}
            activeChannel={activeChannel}
            onActiveChannelChange={onActiveChannelChange}
            draft={draft}
            onDraftChange={onDraftChange}
            sheet
          />
        </div>
      </aside>
    </div>
  );
}
