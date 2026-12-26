import { useEffect, useRef } from 'react';
import { MessageSquare, X } from 'lucide-react';
import type { ChatChannel, ChatMessageDTO, GamePhase, PublicPlayer } from '../../../shared/types.ts';
import { ChatPanel } from '../chat/ChatPanel.tsx';

export function ChatBottomSheet({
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
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev && prev.isConnected) {
        prev.focus();
      }
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Room chat channels"
      className="md:hidden fixed inset-0 z-50 bg-[#101217]/80 flex flex-col justify-end pt-safe"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-h-[84dvh] flex flex-col rounded-t-[2px] border-t-2 border-x-2 border-[#B58A4A] bg-[#17191F] shadow-[0_-6px_0_rgba(10,11,15,0.7)] pb-safe px-3 pt-2.5">
        {/* Sheet Handle + Header */}
        <div className="flex items-center justify-between gap-2 pb-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <MessageSquare className="w-4 h-4 text-[#D7B273] shrink-0" aria-hidden="true" />
            <h2 className="font-display text-xl text-[#F4ECDA] leading-none truncate">
              Room Channels
            </h2>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close chat"
            className="min-w-[44px] min-h-[44px] rounded-[2px] border-2 border-[#464652] bg-[#292A31] text-[#E8D9B7] flex items-center justify-center hover:border-[#B58A4A] shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Internally scrolling chat panel with preserved draft/channel */}
        <div className="min-h-0 flex-1 flex flex-col overflow-hidden pb-1">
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
            compact
          />
        </div>
      </div>
    </div>
  );
}
