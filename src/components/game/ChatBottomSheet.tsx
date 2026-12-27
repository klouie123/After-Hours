import { useEffect, useRef, useState } from 'react';
import { MessageSquare, X } from 'lucide-react';
import type { ChatChannel, ChatMessageDTO, GamePhase, PublicPlayer } from '../../../shared/types.ts';
import { ChatPanel } from '../chat/ChatPanel.tsx';

export interface VisualViewportMetrics {
  height: number;
  offsetTop: number;
  keyboardOpen: boolean;
}

/**
 * Computes the visible mobile viewport frame using `visualViewport` so the
 * chat sheet and text input rise cleanly above the virtual keyboard on iOS
 * Safari and Android browsers where `position: fixed; inset: 0` otherwise
 * stays behind the keyboard.
 */
export function computeVisualViewportBounds(params: {
  innerHeight: number;
  viewportHeight?: number | null;
  viewportOffsetTop?: number | null;
}): VisualViewportMetrics {
  const layoutHeight = Math.max(0, params.innerHeight);
  const visibleHeight =
    typeof params.viewportHeight === 'number' && params.viewportHeight > 0
      ? Math.round(params.viewportHeight)
      : layoutHeight;
  const offsetTop =
    typeof params.viewportOffsetTop === 'number' && params.viewportOffsetTop >= 0
      ? Math.round(params.viewportOffsetTop)
      : 0;
  const keyboardOpen = layoutHeight > 0 && layoutHeight - visibleHeight > 120;
  return {
    height: visibleHeight,
    offsetTop,
    keyboardOpen,
  };
}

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

  const [viewportMetrics, setViewportMetrics] = useState<VisualViewportMetrics | null>(null);

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();

    const prevBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      window.removeEventListener('keydown', onKeyDown);
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev && prev.isConnected) {
        prev.focus();
      }
    };
  }, [open]);

  useEffect(() => {
    if (!open) {
      setViewportMetrics(null);
      return;
    }

    const syncViewport = () => {
      const vv = window.visualViewport;
      setViewportMetrics(
        computeVisualViewportBounds({
          innerHeight: window.innerHeight,
          viewportHeight: vv?.height,
          viewportOffsetTop: vv?.offsetTop,
        })
      );
    };

    syncViewport();
    const vv = window.visualViewport;
    window.addEventListener('resize', syncViewport);
    vv?.addEventListener('resize', syncViewport);
    vv?.addEventListener('scroll', syncViewport);
    return () => {
      window.removeEventListener('resize', syncViewport);
      vv?.removeEventListener('resize', syncViewport);
      vv?.removeEventListener('scroll', syncViewport);
    };
  }, [open]);

  if (!open) return null;

  const keyboardOpen = viewportMetrics?.keyboardOpen ?? false;
  const overlayPositionStyle = viewportMetrics
    ? {
        top: `${viewportMetrics.offsetTop}px`,
        height: `${viewportMetrics.height}px`,
        bottom: 'auto',
      }
    : undefined;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Room chat channels"
      data-chat-sheet-open="true"
      data-keyboard-open={keyboardOpen ? 'true' : 'false'}
      style={overlayPositionStyle}
      className={`md:hidden fixed inset-x-0 z-[60] bg-[#101217]/84 flex flex-col justify-end ${
        viewportMetrics ? '' : 'inset-y-0'
      } ${keyboardOpen ? 'pt-0' : 'pt-safe'}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full flex flex-col bg-[#17191F] border-x-2 border-[#B58A4A] shadow-[0_-8px_0_rgba(10,11,15,0.75)] px-3 ${
          keyboardOpen
            ? 'h-full border-t-0 rounded-none pt-2 pb-1'
            : 'h-[92%] max-h-[92dvh] border-t-2 rounded-t-[2px] pt-2.5 pb-safe'
        }`}
      >
        {/* Sheet Header */}
        <div
          className={`flex items-center justify-between gap-2 shrink-0 ${
            keyboardOpen ? 'pb-1.5' : 'pb-2.5'
          }`}
        >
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

        {/* Full-height internally scrolling chat panel pinned above the keyboard */}
        <div className="min-h-0 flex-1 flex flex-col overflow-hidden">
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
      </div>
    </div>
  );
}
