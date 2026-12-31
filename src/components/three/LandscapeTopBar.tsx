import {
  Clock,
  LogOut,
  MessageSquare,
  Pause,
  Play,
  RefreshCw,
  Settings,
  Users,
} from 'lucide-react';
import type { ConnectionStatus } from '../../services/realtime.ts';
import { formatDuration } from '../shared/CountdownTimer.tsx';

export interface LandscapeTopBarProps {
  roomCode: string;
  phaseLabel: string;
  dayNumber: number;
  remainingMs: number | null;
  isPaused: boolean;
  isDisplayMode?: boolean;
  connectionStatus: ConnectionStatus;
  onRetryConnection?: () => Promise<void>;
  aliveCount: number;
  totalCount: number;
  unreadChatCount?: number;
  canPause?: boolean;
  pausing?: boolean;
  onPause?: () => void;
  canAdvance?: boolean;
  advancing?: boolean;
  onAdvance?: () => void;
  playersOpen?: boolean;
  chatOpen?: boolean;
  settingsOpen?: boolean;
  onTogglePlayers?: () => void;
  onToggleChat?: () => void;
  onToggleSettings?: () => void;
  onExitDisplay?: () => void;
}

/**
 * Compact 44px fixed dark-gothic brass-trimmed game top bar for 3D Landscape HUD.
 * - Zero compositor blur filters, zero pulse loops, minimum 44px touch hitboxes.
 * - Strictly isolates Display Mode (no private actions, chat, pause, or host advance).
 */
export function LandscapeTopBar({
  roomCode,
  phaseLabel,
  dayNumber,
  remainingMs,
  isPaused,
  isDisplayMode = false,
  connectionStatus,
  onRetryConnection,
  aliveCount,
  totalCount,
  unreadChatCount = 0,
  canPause = false,
  pausing = false,
  onPause,
  canAdvance = false,
  advancing = false,
  onAdvance,
  playersOpen = false,
  chatOpen = false,
  settingsOpen = false,
  onTogglePlayers,
  onToggleChat,
  onToggleSettings,
  onExitDisplay,
}: LandscapeTopBarProps) {
  const timerLabel = isPaused
    ? 'PAUSED'
    : remainingMs !== null
      ? formatDuration(remainingMs)
      : '--:--';
  const isUrgent = !isPaused && remainingMs !== null && remainingMs > 0 && remainingMs <= 10_000;

  return (
    <header
      data-landscape-top-bar="true"
      data-landscape-display-bar={isDisplayMode ? 'true' : undefined}
      className="fixed top-0 inset-x-0 z-30 pt-safe px-safe pointer-events-none"
    >
      <div className="mt-1.5 mx-auto flex items-center justify-between gap-2 px-2 py-1 rounded-[2px] border-2 border-[#464652] bg-[#101217]/94 text-[#E8D9B7] shadow-[0_4px_0_rgba(10,11,15,0.65)] pointer-events-auto">
        {/* Left: Compact Phase + Day + Single Shared Timer */}
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="hidden sm:inline font-pixel text-[10px] tracking-wider text-[#D7B273] whitespace-nowrap">
            {roomCode}
          </span>
          <span className="px-2 py-1 rounded-[2px] border border-[#7C5F34] bg-[#1E2027] font-pixel text-[10px] uppercase tracking-wider text-[#F4ECDA] truncate max-w-[11rem]">
            {phaseLabel}
          </span>
          <span className="font-mono text-[11px] font-semibold text-[#D7B273] tabular-nums whitespace-nowrap">
            Day {dayNumber}
          </span>
          <span
            aria-label="Phase timer"
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-[2px] border font-mono text-xs font-semibold tabular-nums whitespace-nowrap ${
              isUrgent
                ? 'border-[#8F353B] bg-[#3B2226] text-[#EE8C93]'
                : isPaused
                  ? 'border-[#B58A4A] bg-[#3A3022] text-[#D7B273]'
                  : 'border-[#464652] bg-[#17191F] text-[#F4ECDA]'
            }`}
          >
            <Clock className="w-3 h-3 text-[#D7B273] shrink-0" aria-hidden="true" />
            <span>{timerLabel}</span>
          </span>

          {connectionStatus !== 'connected' && (
            <button
              type="button"
              onClick={() => void onRetryConnection?.()}
              aria-label={`Reconnect (${connectionStatus})`}
              className="min-h-[44px] min-w-[44px] px-2.5 rounded-[2px] border-2 border-[#8F353B] bg-[#3B2226] text-[#EE8C93] font-mono text-[11px] flex items-center gap-1 capitalize whitespace-nowrap"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 shrink-0 ${
                  connectionStatus === 'reconnecting' ? 'animate-spin' : ''
                }`}
                aria-hidden="true"
              />
              <span className="hidden md:inline">{connectionStatus}</span>
            </button>
          )}
        </div>

        {/* Right: Quick Action / Drawer Triggers */}
        {isDisplayMode ? (
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="px-2 py-1 rounded-[2px] border border-[#5E86B0] bg-[#1E2632] font-pixel text-[9px] uppercase tracking-wider text-[#95BCE5] whitespace-nowrap">
              Shared Display
            </span>
            <span className="hidden sm:inline font-mono text-xs text-[#E8D9B7] tabular-nums whitespace-nowrap">
              {aliveCount} living · {totalCount} total
            </span>
            <button
              type="button"
              data-landscape-settings-trigger="true"
              aria-expanded={settingsOpen}
              aria-label="Open display settings"
              onClick={onToggleSettings}
              className={`min-h-[44px] min-w-[44px] px-2.5 rounded-[2px] border-2 flex items-center justify-center gap-1.5 font-pixel text-[10px] uppercase transition-colors ${
                settingsOpen
                  ? 'border-[#D7B273] bg-[#3A3022] text-[#F4ECDA]'
                  : 'border-[#464652] bg-[#1E2027] text-[#E8D9B7] hover:border-[#B58A4A]'
              }`}
            >
              <Settings className="w-4 h-4 shrink-0" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onExitDisplay}
              className="min-h-[44px] px-3 rounded-[2px] border-2 border-[#464652] bg-[#292A31] text-[#F4ECDA] hover:border-[#B58A4A] font-pixel text-[10px] uppercase flex items-center gap-1.5 whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Exit Display</span>
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-1.5 shrink-0">
            {canAdvance && onAdvance && (
              <button
                type="button"
                disabled={advancing}
                onClick={onAdvance}
                aria-label="Advance phase"
                className="min-h-[44px] px-2.5 rounded-[2px] border-2 border-[#D7B273] bg-[#B58A4A] text-[#17191F] font-pixel text-[10px] uppercase flex items-center gap-1 whitespace-nowrap disabled:opacity-55"
              >
                <Play className="w-3.5 h-3.5 fill-current shrink-0" aria-hidden="true" />
                <span>Next</span>
              </button>
            )}

            {canPause && onPause && (
              <button
                type="button"
                disabled={pausing}
                onClick={onPause}
                aria-label="Pause match"
                className="min-h-[44px] min-w-[44px] px-2.5 rounded-[2px] border-2 border-[#464652] bg-[#292A31] text-[#E8D9B7] hover:border-[#B58A4A] font-pixel text-[10px] uppercase flex items-center justify-center gap-1 whitespace-nowrap disabled:opacity-55"
              >
                <Pause className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden lg:inline">Pause</span>
              </button>
            )}

            <button
              type="button"
              data-landscape-players-trigger="true"
              aria-expanded={playersOpen}
              aria-label={`Players (${aliveCount} of ${totalCount} living)`}
              onClick={onTogglePlayers}
              className={`min-h-[44px] min-w-[44px] px-2.5 rounded-[2px] border-2 font-mono text-xs tabular-nums flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${
                playersOpen
                  ? 'border-[#D7B273] bg-[#3A3022] text-[#F4ECDA]'
                  : 'border-[#464652] bg-[#1E2027] text-[#E8D9B7] hover:border-[#B58A4A]'
              }`}
            >
              <Users className="w-4 h-4 text-[#D7B273] shrink-0" aria-hidden="true" />
              <span>
                {aliveCount}/{totalCount}
              </span>
            </button>

            <button
              type="button"
              data-landscape-chat-trigger="true"
              aria-expanded={chatOpen}
              aria-label={unreadChatCount > 0 ? `Chat (${unreadChatCount} unread)` : 'Open chat'}
              onClick={onToggleChat}
              className={`relative min-h-[44px] min-w-[44px] px-2.5 rounded-[2px] border-2 font-pixel text-[10px] uppercase flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${
                chatOpen
                  ? 'border-[#D7B273] bg-[#3A3022] text-[#F4ECDA]'
                  : 'border-[#464652] bg-[#1E2027] text-[#E8D9B7] hover:border-[#B58A4A]'
              }`}
            >
              <MessageSquare className="w-4 h-4 text-[#D7B273] shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Chat</span>
              {unreadChatCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-[2px] bg-[#8F353B] border border-[#EE8C93] text-[#F4ECDA] font-mono text-[10px] leading-none tabular-nums">
                  {unreadChatCount}
                </span>
              )}
            </button>

            <button
              type="button"
              data-landscape-settings-trigger="true"
              aria-expanded={settingsOpen}
              aria-label="Open match settings"
              onClick={onToggleSettings}
              className={`min-h-[44px] min-w-[44px] px-2.5 rounded-[2px] border-2 flex items-center justify-center transition-colors ${
                settingsOpen
                  ? 'border-[#D7B273] bg-[#3A3022] text-[#F4ECDA]'
                  : 'border-[#464652] bg-[#1E2027] text-[#E8D9B7] hover:border-[#B58A4A]'
              }`}
            >
              <Settings className="w-4 h-4 shrink-0" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
