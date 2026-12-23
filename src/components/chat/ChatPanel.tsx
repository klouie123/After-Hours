import { useEffect, useRef, useState } from 'react';
import { Send, Lock } from 'lucide-react';
import type { ChatChannel, ChatMessageDTO, GamePhase, PublicPlayer } from '../../../shared/types.ts';
import { AvatarGlyph } from '../shared/AvatarGlyph.tsx';

const CHANNEL_LABELS: Record<ChatChannel, string> = {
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
}) {
  const [activeChannel, setActiveChannel] = useState<ChatChannel>(allowedChannels[0] ?? 'public');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!allowedChannels.includes(activeChannel)) {
      setActiveChannel(allowedChannels[0] ?? 'public');
    }
  }, [allowedChannels, activeChannel]);

  const messages = chat[activeChannel] ?? [];

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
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
    <div
      className={`flex flex-col bg-[#121216] border border-white/10 rounded-2xl overflow-hidden ${
        fillHeight
          ? 'h-[calc(100dvh-14rem)] min-h-[340px] max-h-[680px]'
          : compact
          ? 'h-[300px] sm:h-[340px]'
          : 'h-[calc(100dvh-16rem)] min-h-[320px] max-h-[540px] md:h-[480px]'
      }`}
    >
      {/* Segmented interactive channel tabs */}
      <div className="flex items-center gap-1 p-2 border-b border-white/10 bg-[#18181D] overflow-x-auto">
        {allowedChannels.map((channel) => {
          const active = channel === activeChannel;
          const isPrivate = channel === 'imposter' || channel === 'ghost';
          return (
            <button
              key={channel}
              type="button"
              onClick={() => setActiveChannel(channel)}
              className={`flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? channel === 'imposter'
                    ? 'bg-[#8B2635]/30 text-[#F0EDE6]'
                    : channel === 'ghost'
                    ? 'bg-white/10 text-[#F0EDE6]'
                    : 'bg-[#C9A45C]/20 text-[#DFD0AE]'
                  : 'text-[#9B968B] hover:text-[#F0EDE6]'
              }`}
            >
              {isPrivate && <Lock className="w-3 h-3" />}
              <span>{CHANNEL_LABELS[channel]}</span>
            </button>
          );
        })}
      </div>

      {/* Messages feed */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {messages.length === 0 ? (
          <div className="h-full flex items-center justify-center text-center px-6">
            <p className="text-xs text-[#6F6B63] leading-relaxed">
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
                  <span className="text-xs text-[#6F6B63] italic">{msg.body}</span>
                </div>
              );
            }
            return (
              <div key={msg.id} className={`flex gap-2.5 ${isMine ? 'flex-row-reverse' : ''}`}>
                <span className="w-7 h-7 rounded-full bg-white/5 border border-white/10 flex items-center justify-center shrink-0 text-[#DFD0AE] mt-0.5">
                  <AvatarGlyph avatar={msg.senderAvatar} className="w-3.5 h-3.5" />
                </span>
                <div className={`max-w-[78%] space-y-0.5 ${isMine ? 'items-end flex flex-col' : ''}`}>
                  <div className="flex items-center gap-2 text-[11px] text-[#9B968B]">
                    <span className="font-medium text-[#CFCAC0]">{msg.senderName}</span>
                    <span className="tabular-nums text-[#6F6B63]">
                      {new Date(msg.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <div
                    className={`rounded-xl px-3.5 py-2 text-sm leading-relaxed break-words ${
                      isMine
                        ? 'bg-[#C9A45C]/18 text-[#F0EDE6] border border-[#C9A45C]/25'
                        : activeChannel === 'imposter'
                        ? 'bg-[#8B2635]/20 text-[#F0EDE6] border border-[#8B2635]/30'
                        : 'bg-[#18181D] text-[#E5E0D5] border border-white/8'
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
      <form onSubmit={handleSubmit} className="p-2.5 border-t border-white/10 bg-[#18181D] shrink-0">
        {error && <p className="text-xs text-[#E06C7C] mb-1.5 px-1">{error}</p>}
        <div className="flex items-center gap-2">
          <input
            type="text"
            enterKeyHint="send"
            autoComplete="off"
            value={draft}
            disabled={!canPostInChannel || sending}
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
            className="flex-1 min-w-0 min-h-[44px] rounded-lg bg-[#121216] border border-white/10 px-3 text-base sm:text-sm text-[#F0EDE6] placeholder:text-[#6F6B63] focus:outline-none focus:border-[#C9A45C] disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={!canPostInChannel || !draft.trim() || sending}
            className="min-w-[44px] min-h-[44px] px-3 rounded-lg bg-[#C9A45C] text-[#0A0A0C] flex items-center justify-center hover:bg-[#DFD0AE] disabled:opacity-40 disabled:cursor-not-allowed transition-colors shrink-0"
            aria-label="Send message"
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
      </form>
    </div>
  );
}
