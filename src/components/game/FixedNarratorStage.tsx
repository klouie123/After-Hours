import type { PublicNarratorEvent, TextSpeed } from '../../../shared/types.ts';
import { CinematicNarrator } from '../narrator/CinematicNarrator.tsx';

export function FixedNarratorStage({
  event,
  remainingMs,
  isPaused,
  textSpeed,
  onChangeTextSpeed,
  muted,
  onToggleMute,
  captionsEnabled,
  onToggleCaptions,
  phaseLabel,
  dayNumber,
}: {
  event: PublicNarratorEvent;
  remainingMs: number | null;
  isPaused: boolean;
  textSpeed: TextSpeed;
  onChangeTextSpeed: (speed: TextSpeed) => void;
  muted: boolean;
  onToggleMute: () => void;
  captionsEnabled: boolean;
  onToggleCaptions: () => void;
  phaseLabel: string;
  dayNumber: number;
}) {
  return (
    <CinematicNarrator
      fixedLayout
      event={event}
      remainingMs={remainingMs}
      isPaused={isPaused}
      textSpeed={textSpeed}
      onChangeTextSpeed={onChangeTextSpeed}
      muted={muted}
      onToggleMute={onToggleMute}
      captionsEnabled={captionsEnabled}
      onToggleCaptions={onToggleCaptions}
      phaseLabel={phaseLabel}
      dayNumber={dayNumber}
    />
  );
}
