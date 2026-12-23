import { useState } from 'react';
import { motion } from 'framer-motion';
import { Play, MessageSquare, Users } from 'lucide-react';
import type { ChatChannel, ClientGameState } from '../../../shared/types.ts';
import { SceneBackdrop } from '../shared/SceneBackdrop.tsx';
import { formatDuration } from '../shared/CountdownTimer.tsx';
import { ChatPanel } from '../chat/ChatPanel.tsx';
import { AvatarGlyph } from '../shared/AvatarGlyph.tsx';

export function PauseOverlay({
  state,
  onResume,
  onSendChat,
  resuming,
}: {
  state: ClientGameState;
  onResume: () => Promise<void>;
  onSendChat: (channel: ChatChannel, body: string) => Promise<void>;
  resuming: boolean;
}) {
  const [panelTab, setPanelTab] = useState<'chat' | 'players'>('chat');
  const { pause, players } = state;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="relative overflow-hidden rounded-2xl border border-[#C9A45C]/30 bg-[#0A0A0C]"
    >
      <SceneBackdrop scene="paused_hour" overlayStrength="heavy" />

      <div className="relative z-10 p-6 md:p-8 space-y-6">
        <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-5 pb-6 border-b border-white/10">
          <div className="space-y-2 max-w-xl">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#C9A45C]">
              <span>Match Suspended</span>
              <span aria-hidden="true">·</span>
              <span>Paused by {pause.pausedByName ?? 'Guest'}</span>
              {pause.pausedAt && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums text-[#9B968B]">
                    {new Date(pause.pausedAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </>
              )}
              {pause.pausedRemainingMs !== null && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-[#DFD0AE]">
                    {formatDuration(pause.pausedRemainingMs)} held
                  </span>
                </>
              )}
            </div>
            <h2 className="font-display text-3xl md:text-5xl text-[#F0EDE6] leading-tight">
              The Story Can Wait.
            </h2>
            <p className="text-sm text-[#CFCAC0] leading-relaxed">
              The night is temporarily suspended. Gather your thoughts. The story will continue when everyone is ready.
            </p>
          </div>

          <div className="shrink-0">
            {pause.canResume ? (
              <button
                type="button"
                disabled={resuming}
                onClick={onResume}
                className="w-full md:w-auto min-h-[48px] px-7 py-3 rounded-lg bg-[#C9A45C] text-[#0A0A0C] font-semibold text-sm flex items-center justify-center gap-2 hover:bg-[#DFD0AE] disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>{resuming ? 'Resuming...' : 'Resume Match'}</span>
              </button>
            ) : (
              <div className="text-xs text-[#9B968B] leading-relaxed max-w-[260px]">
                Waiting for the host or <strong className="text-[#F0EDE6]">{pause.pausedByName}</strong> to resume.
              </div>
            )}
          </div>
        </div>

        {/* While paused, chat & player list remain 100% live */}
        <div className="space-y-4">
          <div className="flex lg:hidden items-center gap-1 p-1 bg-[#18181D] rounded-lg w-full sm:w-fit overflow-x-auto">
            <button
              type="button"
              onClick={() => setPanelTab('chat')}
              className={`flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                panelTab === 'chat' ? 'bg-[#C9A45C]/20 text-[#DFD0AE]' : 'text-[#9B968B] hover:text-[#F0EDE6]'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Chat</span>
            </button>
            <button
              type="button"
              onClick={() => setPanelTab('players')}
              className={`flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                panelTab === 'players' ? 'bg-[#C9A45C]/20 text-[#DFD0AE]' : 'text-[#9B968B] hover:text-[#F0EDE6]'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Players ({players.length})</span>
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className={`lg:col-span-7 ${panelTab === 'chat' ? 'block' : 'hidden lg:block'}`}>
              <ChatPanel
                allowedChannels={state.allowedChatChannels}
                chat={state.chat}
                phase={state.phase}
                self={state.self}
                isPaused={true}
                isDisplayMode={state.isDisplayMode}
                onSend={onSendChat}
                compact
              />
            </div>

            <div className={`lg:col-span-5 ${panelTab === 'players' ? 'block' : 'hidden lg:block'}`}>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2.5 max-h-[340px] overflow-y-auto pr-0.5">
                {players.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl bg-[#18181D]/90 border border-white/8"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-8 h-8 rounded-full bg-white/5 flex items-center justify-center text-[#DFD0AE] shrink-0">
                        <AvatarGlyph avatar={p.avatar} className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm text-[#F0EDE6] truncate">
                          {p.name}
                          {p.isHost ? ' · Host' : ''}
                        </p>
                        <p className="text-xs text-[#6F6B63]">
                          {p.isAlive ? 'Alive' : 'Eliminated'} ·{' '}
                          {p.isConnected ? 'Connected' : 'Reconnecting'}
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </motion.div>
  );
}
