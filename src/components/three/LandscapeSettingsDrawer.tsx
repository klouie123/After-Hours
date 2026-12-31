import { useEffect, useRef } from 'react';
import {
  Captions,
  LogOut,
  Settings,
  StopCircle,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { TextSpeed } from '../../../shared/types.ts';
import { FullscreenToggleButton } from '../game/FullscreenToggleButton.tsx';

/**
 * Stage 8A Compact Settings & Match Actions Drawer for 3D Landscape HUD.
 * Consolidates Audio Mute, Captions, Narrator Text Speed, Fullscreen, and Host End Match / Leave
 * so main viewport stays open and clutter-free.
 */
export function LandscapeSettingsDrawer({
  open,
  onClose,
  isDisplayMode,
  isHost,
  canEndMatch,
  endingMatch,
  muted,
  onToggleMute,
  captionsEnabled,
  onToggleCaptions,
  textSpeed,
  onChangeTextSpeed,
  onEndMatch,
  onLeave,
}: {
  open: boolean;
  onClose: () => void;
  isDisplayMode: boolean;
  isHost: boolean;
  canEndMatch: boolean;
  endingMatch: boolean;
  muted: boolean;
  onToggleMute: () => void;
  captionsEnabled: boolean;
  onToggleCaptions: () => void;
  textSpeed: TextSpeed;
  onChangeTextSpeed: (speed: TextSpeed) => void;
  onEndMatch?: () => void;
  onLeave: () => void;
}) {
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    closeButtonRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!open) return null;

  return (
    <div
      data-landscape-settings-drawer="true"
      role="dialog"
      aria-modal="true"
      aria-label="Match settings"
      className="fixed inset-0 z-40 pointer-events-auto"
    >
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 bg-[#0A0B0F]/55"
      />

      <aside className="fixed top-[3.35rem] right-0 bottom-0 w-[min(20rem,86vw)] pb-safe pr-safe border-l-2 border-t-2 border-[#B58A4A] bg-[#14161D] text-[#E8D9B7] shadow-[-8px_0_0_rgba(10,11,15,0.65)] flex flex-col overflow-hidden">
        <div className="shrink-0 flex items-center justify-between gap-2 px-3 py-2 border-b-2 border-[#3C3D48] bg-[#101217]">
          <div className="flex items-center gap-2 min-w-0">
            <Settings className="w-4 h-4 text-[#D7B273] shrink-0" aria-hidden="true" />
            <h2 className="font-display text-lg text-[#F4ECDA] leading-none truncate">
              Settings
            </h2>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close settings drawer"
            className="min-w-[44px] min-h-[44px] rounded-[2px] border-2 border-[#464652] bg-[#292A31] text-[#E8D9B7] flex items-center justify-center hover:border-[#B58A4A] shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 space-y-3">
          <div className="space-y-2">
            <p className="font-pixel text-[10px] uppercase tracking-wider text-[#D7B273]">
              Audio &amp; Presentation
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onToggleMute}
                aria-pressed={!muted}
                className="min-h-[44px] px-3 rounded-[2px] border-2 border-[#464652] bg-[#1E2027] text-[#E8D9B7] hover:border-[#B58A4A] text-xs font-medium flex items-center justify-center gap-1.5"
              >
                {muted ? (
                  <VolumeX className="w-4 h-4 text-[#EE8C93]" aria-hidden="true" />
                ) : (
                  <Volume2 className="w-4 h-4 text-[#8ED0A6]" aria-hidden="true" />
                )}
                <span>{muted ? 'Sound Off' : 'Sound On'}</span>
              </button>

              <button
                type="button"
                onClick={onToggleCaptions}
                aria-pressed={captionsEnabled}
                className="min-h-[44px] px-3 rounded-[2px] border-2 border-[#464652] bg-[#1E2027] text-[#E8D9B7] hover:border-[#B58A4A] text-xs font-medium flex items-center justify-center gap-1.5"
              >
                <Captions
                  className={`w-4 h-4 ${captionsEnabled ? 'text-[#D7B273]' : 'text-[#94949F]'}`}
                  aria-hidden="true"
                />
                <span>{captionsEnabled ? 'Subtitles On' : 'Subtitles Off'}</span>
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-[2px] border border-[#464652] bg-[#1E2027]">
              <span className="text-xs text-[#E8D9B7]">Fullscreen</span>
              <FullscreenToggleButton minTouchTarget />
            </div>

            <div className="space-y-1.5">
              <p className="font-mono text-[11px] text-[#A9A9B1]">Narrator Speed</p>
              <div className="grid grid-cols-3 gap-1.5">
                {(['slow', 'normal', 'instant'] as const).map((speed) => (
                  <button
                    key={speed}
                    type="button"
                    aria-pressed={textSpeed === speed}
                    onClick={() => onChangeTextSpeed(speed)}
                    className={`min-h-[44px] px-2 rounded-[2px] border-2 font-pixel text-[9px] uppercase ${
                      textSpeed === speed
                        ? 'border-[#D7B273] bg-[#3A3022] text-[#F4ECDA]'
                        : 'border-[#464652] bg-[#1E2027] text-[#A9A9B7]'
                    }`}
                  >
                    {speed}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="pt-2 border-t border-[#3C3D48] space-y-2">
            <p className="font-pixel text-[10px] uppercase tracking-wider text-[#D7B273]">
              Room Controls
            </p>
            {!isDisplayMode && isHost && canEndMatch && onEndMatch && (
              <button
                type="button"
                disabled={endingMatch}
                onClick={onEndMatch}
                className="w-full min-h-[44px] px-3 rounded-[2px] border-2 border-[#8F353B] bg-[#3B2226] text-[#F4ECDA] font-pixel text-[10px] uppercase flex items-center justify-center gap-2 disabled:opacity-55"
              >
                <StopCircle className="w-4 h-4 text-[#EE8C93]" aria-hidden="true" />
                <span>End Match</span>
              </button>
            )}

            <button
              type="button"
              onClick={onLeave}
              className="w-full min-h-[44px] px-3 rounded-[2px] border-2 border-[#464652] bg-[#292A31] text-[#E8D9B7] hover:border-[#B58A4A] font-pixel text-[10px] uppercase flex items-center justify-center gap-2"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
              <span>{isDisplayMode ? 'Exit Display' : 'Leave Room'}</span>
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
}
