import { useState } from 'react';
import { motion } from 'framer-motion';
import { Play, MessageSquare, Users, PauseCircle } from 'lucide-react';
import type { ChatChannel, ClientGameState } from '../../../shared/types.ts';
import { SceneBackdrop } from '../shared/SceneBackdrop.tsx';
import { formatDuration } from '../shared/CountdownTimer.tsx';
import { ChatPanel } from '../chat/ChatPanel.tsx';
import { AvatarGlyph } from '../shared/AvatarGlyph.tsx';
import { PixelButton, PixelDivider, StatusTag } from '../ui/PixelUI.tsx';

export function PauseOverlay({
  state,
  onResume,
  onSendChat,
  resuming,
  transparentScene = false,
}: {
  state: ClientGameState;
  onResume: () => Promise<void>;
  onSendChat: (channel: ChatChannel, body: string) => Promise<void>;
  resuming: boolean;
  transparentScene?: boolean;
}) {
  const [panelTab, setPanelTab] = useState<'chat' | 'players'>('chat');
  const { pause, players } = state;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.25 }}
      className={`relative overflow-hidden rounded-[2px] border-2 border-[#B58A4A] ${
        transparentScene ? 'bg-[#17191F]/80' : 'bg-[#17191F]'
      } shadow-[0_6px_0_rgba(10,11,15,0.65)]`}
    >
      {!transparentScene && <SceneBackdrop scene="paused_hour" overlayStrength="heavy" />}

      <div className="relative z-10 p-3.5 sm:p-6 md:p-8 space-y-3.5 sm:space-y-6">
        <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-3.5 sm:gap-5">
          <div className="space-y-2 max-w-xl">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <StatusTag tone="brass" icon={<PauseCircle className="w-3 h-3 shrink-0" aria-hidden="true" />}>
                Match Suspended
              </StatusTag>
              <span className="font-mono text-[#E8D9B7]">
                Paused by {pause.pausedByName ?? 'Guest'}
              </span>
              {pause.pausedAt && (
                <span className="font-mono tabular-nums text-[#A9A9B1]">
                  {new Date(pause.pausedAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              )}
              {pause.pausedRemainingMs !== null && (
                <StatusTag tone="info">
                  {formatDuration(pause.pausedRemainingMs)} held
                </StatusTag>
              )}
            </div>
            <h2 className="font-display text-3xl md:text-5xl text-[#F4ECDA] leading-tight">
              The Story Can Wait.
            </h2>
            <p className="text-sm text-[#E8D9B7]/90 leading-relaxed">
              The night is temporarily suspended. Gather your thoughts. The story will continue when everyone is ready.
            </p>
          </div>

          <div className="shrink-0">
            {pause.canResume ? (
              <PixelButton
                variant="primary"
                size="lg"
                disabled={resuming}
                onClick={onResume}
                className="w-full md:w-auto whitespace-nowrap"
              >
                <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                <span>{resuming ? 'Resuming...' : 'Resume Match'}</span>
              </PixelButton>
            ) : (
              <div className="p-3 bg-[#17191F]/90 border-2 border-[#464652] rounded-[2px] text-xs text-[#A9A9B1] leading-relaxed max-w-[260px]">
                Waiting for the host or <strong className="text-[#F4ECDA]">{pause.pausedByName}</strong> to resume.
              </div>
            )}
          </div>
        </div>

        <PixelDivider tone="brass" />

        {/* While paused, chat & player list remain 100% live */}
        <div className="space-y-4">
          <div className="flex lg:hidden items-center gap-1 p-1 bg-[#101217] border-2 border-[#464652] rounded-[2px] w-full sm:w-fit overflow-x-auto">
            <button
              type="button"
              onClick={() => setPanelTab('chat')}
              className={`flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[44px] sm:min-h-[38px] rounded-[2px] border-2 font-pixel text-[10px] uppercase transition-colors whitespace-nowrap shrink-0 ${
                panelTab === 'chat'
                  ? 'bg-[#3A3022] border-[#B58A4A] text-[#F4ECDA]'
                  : 'border-transparent text-[#A9A9B1] hover:text-[#F4ECDA]'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Chat</span>
            </button>
            <button
              type="button"
              onClick={() => setPanelTab('players')}
              className={`flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[44px] sm:min-h-[38px] rounded-[2px] border-2 font-pixel text-[10px] uppercase transition-colors whitespace-nowrap shrink-0 ${
                panelTab === 'players'
                  ? 'bg-[#3A3022] border-[#B58A4A] text-[#F4ECDA]'
                  : 'border-transparent text-[#A9A9B1] hover:text-[#F4ECDA]'
              }`}
            >
              <Users className="w-3.5 h-3.5" aria-hidden="true" />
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
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2 max-h-[340px] overflow-y-auto pr-0.5">
                {players.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-[2px] bg-[#292A31]/95 border-2 border-[#464652]"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-8 h-8 rounded-[2px] bg-[#17191F] border border-[#464652] flex items-center justify-center text-[#D7B273] shrink-0">
                        <AvatarGlyph avatar={p.avatar} className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#F4ECDA] truncate">
                          {p.name}
                          {p.isHost ? ' · Host' : ''}
                        </p>
                        <p className="font-mono text-[11px] text-[#A9A9B1]">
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
