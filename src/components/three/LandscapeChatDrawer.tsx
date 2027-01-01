import { useEffect, useRef, useState } from 'react';
import { Lock, MessageSquare, X } from 'lucide-react';
import type { ChatChannel, ChatMessageDTO, GamePhase, PublicPlayer } from '../../../shared/types.ts';
import { CHANNEL_LABELS, ChatPanel } from '../chat/ChatPanel.tsx';

/**
 * Stage 8A/8B.2 Fixed Right-Edge Chat Drawer for 3D Landscape HUD.
 * - Unifies channel tabs + Close control into a single compact top header so the scrollable
 *   message feed occupies >=65% of vertical height even on compact mobile landscape viewports.
 * - Closed by default; mounts only when opened so inactive channel text never clutters or leaks DOM.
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

  const [uncontrolledChannel, setUncontrolledChannel] = useState<ChatChannel>(
    allowedChannels[0] ?? 'public'
  );
  const resolvedChannel =
    activeChannel !== undefined && allowedChannels.includes(activeChannel)
      ? activeChannel
      : allowedChannels.includes(uncontrolledChannel)
        ? uncontrolledChannel
        : allowedChannels[0] ?? 'public';

  const selectChannel = (next: ChatChannel) => {
    setUncontrolledChannel(next);
    onActiveChannelChange?.(next);
  };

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

      <aside className="fixed top-[3.1rem] right-0 bottom-0 w-[min(23rem,90vw)] pb-safe pr-safe border-l-2 border-t-2 border-[#B58A4A] bg-[#14161D] text-[#E8D9B7] shadow-[-8px_0_0_rgba(10,11,15,0.65)] flex flex-col overflow-hidden transition-transform duration-150 ease-out">
        {/* Compact unified header: single-row channel tabs + 44px Close button */}
        <div
          data-landscape-chat-header="true"
          className="shrink-0 flex items-center justify-between gap-1.5 px-2 py-1 border-b-2 border-[#3C3D48] bg-[#101217]"
        >
          <div
            className="flex items-center gap-1 min-w-0 flex-1 overflow-x-auto"
            role="tablist"
            aria-label="Chat channels"
          >
            <MessageSquare className="w-3.5 h-3.5 text-[#D7B273] shrink-0 mx-0.5" aria-hidden="true" />
            {allowedChannels.map((channel) => {
              const active = channel === resolvedChannel;
              const isPrivate = channel === 'imposter' || channel === 'ghost';
              const count = chat[channel]?.length ?? 0;
              return (
                <button
                  key={channel}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => selectChannel(channel)}
                  className={`min-h-[44px] px-2.5 py-1.5 rounded-[2px] border-2 font-pixel text-[10px] uppercase flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? channel === 'imposter'
                        ? 'bg-[#3B2226] border-[#8F353B] text-[#F4ECDA]'
                        : channel === 'ghost'
                          ? 'bg-[#34343D] border-[#636373] text-[#F4ECDA]'
                          : 'bg-[#3A3022] border-[#B58A4A] text-[#F4ECDA]'
                      : 'border-transparent text-[#A9A9B1] hover:text-[#F4ECDA]'
                  }`}
                >
                  {isPrivate && <Lock className="w-3 h-3 shrink-0" aria-hidden="true" />}
                  <span>{CHANNEL_LABELS[channel]}</span>
                  {count > 0 && (
                    <span className="font-mono text-[10px] text-[#D7B273] tabular-nums">
                      ({count})
                    </span>
                  )}
                </button>
              );
            })}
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

        <div
          data-landscape-chat-body="true"
          className="flex-1 min-h-0 flex flex-col overflow-hidden p-1.5"
        >
          <ChatPanel
            allowedChannels={allowedChannels}
            chat={chat}
            phase={phase}
            self={self}
            isPaused={isPaused}
            isDisplayMode={isDisplayMode}
            onSend={onSend}
            activeChannel={resolvedChannel}
            onActiveChannelChange={selectChannel}
            draft={draft}
            onDraftChange={onDraftChange}
            sheet
            hideChannelTabs
          />
        </div>
      </aside>
    </div>
  );
}
