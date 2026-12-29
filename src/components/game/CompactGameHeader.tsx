import type { ReactNode } from 'react';
import { AlertTriangle, Pause, RefreshCw, SkipForward } from 'lucide-react';
import type { ConnectionStatus } from '../../services/realtime.ts';
import { formatDuration } from '../shared/CountdownTimer.tsx';
import { FullscreenToggleButton } from './FullscreenToggleButton.tsx';
import type { UseFullscreenState } from '../../hooks/useFullscreen.ts';

export function CompactGameHeader({
  phaseLabel,
  dayNumber,
  roomCode,
  remainingMs,
  isPaused,
  connectionStatus,
  onRetryConnection,
  canPause,
  pausing,
  onPause,
  canAdvance,
  advancing,
  onAdvance,
  fullscreenStateOverride,
  modeBadge,
}: {
  phaseLabel: string;
  dayNumber: number;
  roomCode: string;
  remainingMs: number | null;
  isPaused: boolean;
  connectionStatus: ConnectionStatus;
  onRetryConnection?: () => Promise<void>;
  canPause: boolean;
  pausing: boolean;
  onPause: () => void;
  canAdvance: boolean;
  advancing: boolean;
  onAdvance: () => void;
  fullscreenStateOverride?: Partial<UseFullscreenState>;
  modeBadge?: ReactNode;
}) {
  const isLowTime = !isPaused && remainingMs !== null && remainingMs > 0 && remainingMs <= 10_000;

  return (
    <header className="shrink-0 z-30 pt-safe px-safe md:px-6 lg:px-8 bg-[#101217]/97 border-b-2 border-[#3C3D48]">
      <div className="h-11 md:h-14 max-w-7xl mx-auto flex items-center justify-between gap-2">
        {/* Left: Compact brand/day/phase readout */}
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          <span className="font-pixel text-[11px] sm:text-sm font-bold tracking-wider text-[#E8D9B7] whitespace-nowrap shrink-0 hidden sm:inline">
            AFTER HOURS
          </span>
          <span className="font-pixel text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded-[2px] border border-[#464652] bg-[#17191F] text-[#D7B273] whitespace-nowrap shrink-0 sm:hidden">
            {dayNumber > 0 ? `D${dayNumber}` : 'D0'}
          </span>
          <span className="text-[#94949F] hidden sm:inline" aria-hidden="true">/</span>
          <span className="font-mono text-[11px] sm:text-xs font-medium text-[#D7B273] md:text-[#D7B273] truncate">
            {phaseLabel}
          </span>
          <span className="text-[#94949F] hidden md:inline" aria-hidden="true">·</span>
          <span className="font-mono text-xs tracking-[0.16em] text-[#A9A9B1] hidden md:inline shrink-0">
            {roomCode}
          </span>
          {modeBadge}
        </div>

        {/* Right: Single-source timer badge (mobile), connection status, Pause, Host Next */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {remainingMs !== null && (
            <div
              className={`md:hidden inline-flex items-center gap-1 px-2 py-1 rounded-[2px] border font-mono tabular-nums text-[11px] font-semibold tracking-wider whitespace-nowrap ${
                isLowTime
                  ? 'bg-[#3B2226] border-[#8F353B] text-[#EE8C93]'
                  : 'bg-[#17191F] border-[#464652] text-[#F4ECDA]'
              }`}
              aria-label="Shared phase timer"
            >
              {isLowTime && <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />}
              <span>{isPaused ? `${formatDuration(remainingMs)} held` : formatDuration(remainingMs)}</span>
            </div>
          )}

          {connectionStatus !== 'connected' && (
            <button
              type="button"
              onClick={() => onRetryConnection?.()}
              className="min-h-[40px] sm:min-h-[36px] min-w-[40px] px-2 sm:px-2.5 rounded-[2px] border-2 border-[#8F353B] bg-[#3B2226] text-[11px] font-mono text-[#EE8C93] flex items-center justify-center gap-1 capitalize hover:bg-[#4c2b30] whitespace-nowrap"
              title="Retry connection"
              aria-label={`Connection ${connectionStatus}. Tap to retry`}
            >
              <RefreshCw
                className={`w-3.5 h-3.5 shrink-0 ${connectionStatus === 'reconnecting' ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span className="hidden min-[420px]:inline">{connectionStatus}</span>
            </button>
          )}

          {canPause && (
            <button
              type="button"
              disabled={pausing}
              onClick={onPause}
              className="min-h-[40px] sm:min-h-[36px] px-2.5 sm:px-3 py-1 rounded-[2px] bg-[#292A31] border-2 border-[#B58A4A] text-[#E8D9B7] font-mono text-xs font-medium flex items-center gap-1.5 hover:bg-[#3A3022] hover:text-[#F4ECDA] disabled:opacity-45 transition-colors whitespace-nowrap"
              aria-label="Pause match"
            >
              <Pause className="w-3.5 h-3.5 text-[#D7B273] shrink-0" aria-hidden="true" />
              <span className="hidden min-[380px]:inline">Pause</span>
            </button>
          )}

          {canAdvance && (
            <button
              type="button"
              disabled={advancing}
              onClick={onAdvance}
              className="min-h-[40px] sm:min-h-[36px] px-2.5 sm:px-3 py-1 rounded-[2px] border-2 border-[#555666] bg-[#34343D] text-[#E8D9B7] font-mono text-xs flex items-center gap-1 hover:border-[#B58A4A] hover:text-[#F4ECDA] disabled:opacity-45 transition-colors whitespace-nowrap"
              title="Advance to next phase"
              aria-label="Advance to next phase"
            >
              <SkipForward className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Next</span>
            </button>
          )}

          <FullscreenToggleButton stateOverride={fullscreenStateOverride} />
        </div>
      </div>
    </header>
  );
}
