import { Maximize2, Minimize2 } from 'lucide-react';
import { useFullscreen, type UseFullscreenState } from '../../hooks/useFullscreen.ts';

export interface FullscreenToggleButtonProps {
  stateOverride?: Partial<UseFullscreenState>;
  minTouchTarget?: boolean;
}

export function FullscreenToggleButton({ stateOverride, minTouchTarget = false }: FullscreenToggleButtonProps) {
  const hookState = useFullscreen();
  const isSupported = stateOverride?.isSupported ?? hookState.isSupported;
  const isFullscreen = stateOverride?.isFullscreen ?? hookState.isFullscreen;
  const isPending = stateOverride?.isPending ?? hookState.isPending;
  const errorMessage =
    stateOverride && 'errorMessage' in stateOverride ? (stateOverride.errorMessage ?? null) : hookState.errorMessage;
  const toggleFullscreen = stateOverride?.toggleFullscreen ?? hookState.toggleFullscreen;

  const baseLabel = isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen';
  const titleText = !isSupported
    ? 'Fullscreen is not supported in this browser.'
    : errorMessage
      ? `${baseLabel} — ${errorMessage}`
      : baseLabel;
  const ariaLabel = !isSupported
    ? 'Enter fullscreen (not supported in this browser)'
    : errorMessage
      ? `${baseLabel}. ${errorMessage}`
      : baseLabel;

  return (
    <button
      type="button"
      disabled={!isSupported || isPending}
      aria-label={ariaLabel}
      aria-pressed={isFullscreen}
      title={titleText}
      data-fullscreen-toggle="true"
      data-fullscreen-state={isFullscreen ? 'active' : 'inactive'}
      data-fullscreen-supported={isSupported ? 'true' : 'false'}
      data-fullscreen-error={errorMessage ? 'true' : 'false'}
      onClick={() => {
        void toggleFullscreen();
      }}
      className={`${
        minTouchTarget ? 'min-h-[44px] min-w-[44px]' : 'min-h-[40px] min-w-[40px] sm:min-h-[36px] sm:min-w-[36px]'
      } p-1.5 rounded-[2px] border-2 flex items-center justify-center shrink-0 transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
        isFullscreen
          ? 'border-[#B58A4A] bg-[#292A31] text-[#F4ECDA] hover:bg-[#3A3022]'
          : 'border-[#464652] bg-[#17191F] text-[#D7B273] hover:border-[#B58A4A] hover:bg-[#292A31] hover:text-[#F4ECDA]'
      }`}
    >
      {isFullscreen ? (
        <Minimize2 className="w-4 h-4 shrink-0" aria-hidden="true" />
      ) : (
        <Maximize2 className="w-4 h-4 shrink-0" aria-hidden="true" />
      )}
    </button>
  );
}
