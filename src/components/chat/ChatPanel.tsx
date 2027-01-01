import { useEffect, useRef, useState } from 'react';
import { Send, Lock } from 'lucide-react';
import type { ChatChannel, ChatMessageDTO, GamePhase, PublicPlayer } from '../../../shared/types.ts';
import { AvatarGlyph } from '../shared/AvatarGlyph.tsx';
import { PixelButton, PixelNotice, PixelPanel } from '../ui/PixelUI.tsx';

export const CHANNEL_LABELS: Record<ChatChannel, string> = {
  lobby: 'Lobby',
  public: 'Room',
  imposter: 'Imposters',
  ghost: 'Ghosts',
};

export function ChatPanel({
  allowedChannels,
  chat,
  phase,
  self,
  isPaused,
  isDisplayMode,
  onSend,
  compact = false,
  fillHeight = false,
  sheet = false,
  hideChannelTabs = false,
  activeChannel: controlledChannel,
  onActiveChannelChange,
  draft: controlledDraft,
  onDraftChange,
}: {
  allowedChannels: ChatChannel[];
  chat: Record<ChatChannel, ChatMessageDTO[]>;
  phase: GamePhase;
  self: PublicPlayer | null;
  isPaused: boolean;
  isDisplayMode: boolean;
  onSend: (channel: ChatChannel, body: string) => Promise<void>;
  compact?: boolean;
  fillHeight?: boolean;
  sheet?: boolean;
  hideChannelTabs?: boolean;
  activeChannel?: ChatChannel;
  onActiveChannelChange?: (channel: ChatChannel) => void;
  draft?: string;
  onDraftChange?: (draft: string) => void;
}) {
  const [uncontrolledChannel, setUncontrolledChannel] = useState<ChatChannel>(
    allowedChannels[0] ?? 'public'
  );
  const [uncontrolledDraft, setUncontrolledDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const activeChannel =
    controlledChannel !== undefined && allowedChannels.includes(controlledChannel)
      ? controlledChannel
      : allowedChannels.includes(uncontrolledChannel)
      ? uncontrolledChannel
      : allowedChannels[0] ?? 'public';

  const setActiveChannel = (next: ChatChannel) => {
    setUncontrolledChannel(next);
    onActiveChannelChange?.(next);
  };

  const draft = controlledDraft !== undefined ? controlledDraft : uncontrolledDraft;
  const setDraft = (next: string) => {
    setUncontrolledDraft(next);
    onDraftChange?.(next);
  };

  useEffect(() => {
    if (!allowedChannels.includes(activeChannel)) {
      setActiveChannel(allowedChannels[0] ?? 'public');
    }
  }, [allowedChannels, activeChannel]);

  const messages = chat[activeChannel] ?? [];

  const scrollMessagesToBottom = () => {
    const container = messagesContainerRef.current;
    if (!container) return;
    container.scrollTop = container.scrollHeight;
  };

  useEffect(() => {
    scrollMessagesToBottom();
  }, [messages.length, activeChannel]);

  const canPostInChannel = (() => {
    if (isDisplayMode || !self) return false;
    if (activeChannel === 'lobby') return phase === 'LOBBY' || phase === 'GAME_OVER';
    if (activeChannel === 'ghost') return !self.isAlive;
    if (activeChannel === 'imposter') return self.isAlive;
    if (activeChannel === 'public') {
      if (!self.isAlive) return false;
      return (
        isPaused ||
        phase === 'DISCUSSION' ||
        phase === 'VOTING' ||
        phase === 'MORNING_ANNOUNCEMENT' ||
        phase === 'EXECUTION' ||
        phase === 'GAME_OVER'
      );
    }
    return false;
  })();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || !canPostInChannel || sending) return;
    setSending(true);
    setError(null);
    try {
      await onSend(activeChannel, text);
      setDraft('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send message.');
    } finally {
      setSending(false);
    }
  };

  return (
    <PixelPanel
      tone="deep"
      className={`flex flex-col overflow-hidden ${
        sheet
          ? 'flex-1 h-full min-h-0'
          : fillHeight
          ? 'h-[calc(100dvh-11rem)] min-h-[420px] max-h-[780px]'
          : compact
          ? 'flex-1 min-h-[260px] max-h-[420px]'
          : 'h-[calc(100dvh-14rem)] min-h-[360px] max-h-[620px] md:h-[520px]'
      }`}
    >
      {/* Segmented interactive channel tabs (optional when parent header integrates tabs) */}
      {!hideChannelTabs && (
        <div
          className="flex items-center gap-1 p-1.5 border-b-2 border-[#3C3D48] bg-[#292A31] overflow-x-auto shrink-0"
          role="tablist"
          aria-label="Chat channels"
        >
          {allowedChannels.map((channel) => {
            const active = channel === activeChannel;
            const isPrivate = channel === 'imposter' || channel === 'ghost';
            return (
              <button
                key={channel}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveChannel(channel)}
                className={`flex items-center gap-1.5 px-3 py-2 ${sheet ? 'min-h-[44px]' : 'min-h-[44px] sm:min-h-[38px]'} rounded-[2px] border-2 font-pixel text-[10px] uppercase transition-colors whitespace-nowrap shrink-0 ${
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
              </button>
            );
          })}
        </div>
      )}

      {/* Messages feed */}
      <div
        ref={messagesContainerRef}
        className={`flex-1 min-h-0 overflow-y-auto overscroll-contain bg-[#17191F] ${
          sheet ? 'p-2.5 sm:p-3 space-y-2' : 'p-3.5 sm:p-4 space-y-3'
        }`}
      >
        {messages.length === 0 ? (
          <div className="h-full flex items-center justify-center text-center px-6">
            <p className="text-xs text-[#A9A9B1] leading-relaxed">
              {activeChannel === 'imposter'
                ? 'Private channel visible only to living Imposters.'
                : activeChannel === 'ghost'
                ? 'Isolated channel for eliminated guests.'
                : activeChannel === 'lobby'
                ? 'No messages yet. Say hello to your fellow guests.'
                : 'Quiet for now. Use room chat during discussion or pause.'}
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const isMine = self?.id === msg.senderId;
            if (msg.isSystem) {
              return (
                <div key={msg.id} className="text-center py-1">
                  <span className="font-mono text-xs text-[#A9A9B1] italic">{msg.body}</span>
                </div>
              );
            }
            return (
              <div key={msg.id} className={`flex gap-2.5 ${isMine ? 'flex-row-reverse' : ''}`}>
                <span className="w-7 h-7 rounded-[2px] bg-[#292A31] border border-[#464652] flex items-center justify-center shrink-0 text-[#D7B273] mt-0.5">
                  <AvatarGlyph avatar={msg.senderAvatar} className="w-3.5 h-3.5" />
                </span>
                <div className={`max-w-[78%] space-y-0.5 ${isMine ? 'items-end flex flex-col' : ''}`}>
                  <div className="flex items-center gap-2 text-[11px] text-[#A9A9B1]">
                    <span className="font-semibold text-[#E8D9B7]">{msg.senderName}</span>
                    <span className="font-mono tabular-nums text-[#94949F]">
                      {new Date(msg.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <div
                    className={`rounded-[2px] px-3 py-2 text-sm leading-relaxed break-words border-2 ${
                      isMine
                        ? 'bg-[#342C20] text-[#F4ECDA] border-[#B58A4A]/70'
                        : activeChannel === 'imposter'
                        ? 'bg-[#352126] text-[#F4ECDA] border-[#8F353B]/75'
                        : 'bg-[#292A31] text-[#E8D9B7] border-[#464652]'
                    }`}
                  >
                    {msg.body}
                  </div>
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {/* Input (16px on mobile prevents iOS Safari auto-zoom on focus) */}
      <form
        onSubmit={handleSubmit}
        className={`${sheet ? 'p-2' : 'p-2.5'} border-t-2 border-[#3C3D48] bg-[#292A31] shrink-0 space-y-1.5`}
      >
        {error && <PixelNotice tone="error">{error}</PixelNotice>}
        <div className="flex items-center gap-2">
          <input
            type="text"
            enterKeyHint="send"
            autoComplete="off"
            value={draft}
            disabled={!canPostInChannel || sending}
            onFocus={() => {
              // Wait briefly for soft keyboard resize, then keep latest messages visible inside the container only.
              window.setTimeout(scrollMessagesToBottom, 160);
            }}
            onChange={(e) => setDraft(e.target.value.slice(0, 400))}
            placeholder={
              canPostInChannel
                ? `Message ${CHANNEL_LABELS[activeChannel]}...`
                : isDisplayMode
                ? 'Display mode is read-only'
                : activeChannel === 'public' && phase === 'NIGHT_ACTIONS' && !isPaused
                ? 'Public chat sleeps during night'
                : 'Read-only in this channel'
            }
            className="flex-1 min-w-0 min-h-[44px] rounded-[2px] bg-[#17191F] border-2 border-[#464652] px-3 text-base sm:text-sm text-[#F4ECDA] placeholder:text-[#94949F] focus:border-[#D7B273] disabled:opacity-50"
          />
          <PixelButton
            type="submit"
            variant="primary"
            size="md"
            disabled={!canPostInChannel || !draft.trim() || sending}
            className="min-w-[44px] px-3 shrink-0"
            aria-label="Send message"
          >
            <Send className="w-4 h-4" aria-hidden="true" />
          </PixelButton>
        </div>
      </form>
    </PixelPanel>
  );
}
