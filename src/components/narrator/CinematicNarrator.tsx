import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { RotateCcw, FastForward, Volume2, VolumeX, Subtitles } from 'lucide-react';
import type { PublicNarratorEvent, TextSpeed } from '../../../shared/types.ts';
import { SceneBackdrop } from '../shared/SceneBackdrop.tsx';
import { formatDuration } from '../shared/CountdownTimer.tsx';

const SPEED_MS: Record<TextSpeed, number> = {
  slow: 42,
  normal: 22,
  instant: 0,
};

export function CinematicNarrator({
  event,
  remainingMs,
  isPaused,
  textSpeed,
  onChangeTextSpeed,
  muted,
  onToggleMute,
  captionsEnabled,
  onToggleCaptions,
  compact = false,
  isDisplayMode = false,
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
  compact?: boolean;
  isDisplayMode?: boolean;
  phaseLabel: string;
  dayNumber: number;
}) {
  const fullText = event.lines.join('\n');
  const [visibleChars, setVisibleChars] = useState(textSpeed === 'instant' ? fullText.length : 0);
  const [replayKey, setReplayKey] = useState(0);

  useEffect(() => {
    if (textSpeed === 'instant') {
      setVisibleChars(fullText.length);
      return;
    }
    setVisibleChars(0);
    const delay = SPEED_MS[textSpeed];
    const id = window.setInterval(() => {
      setVisibleChars((prev) => {
        if (prev >= fullText.length) {
          clearInterval(id);
          return prev;
        }
        return prev + 1;
      });
    }, delay);
    return () => clearInterval(id);
  }, [event.id, fullText, textSpeed, replayKey]);

  const renderedLines = fullText.slice(0, visibleChars).split('\n');
  const isTyping = visibleChars < fullText.length;

  return (
    <section
      className={`relative overflow-hidden rounded-2xl border border-white/10 ${
        isDisplayMode
          ? 'min-h-[60dvh] lg:min-h-[70dvh] flex flex-col justify-between p-6 sm:p-10 md:p-14 landscape-compact-card'
          : compact
          ? 'min-h-[200px] flex flex-col justify-between p-4 sm:p-6 landscape-compact-card'
          : 'min-h-[260px] sm:min-h-[310px] md:min-h-[340px] flex flex-col justify-between p-5 sm:p-7 md:p-9 landscape-compact-card'
      }`}
    >
      <SceneBackdrop scene={event.scene} overlayStrength={isDisplayMode ? 'soft' : 'medium'} />

      {/* Quiet unboxed metadata header */}
      <div className="relative z-10 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2 text-xs text-[#DFD0AE]/90 tracking-wide">
          <span>{dayNumber > 0 ? `Day ${dayNumber}` : 'Gathering'}</span>
          <span aria-hidden="true">·</span>
          <span>{phaseLabel}</span>
          {isPaused && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-[#C9A45C] font-medium">Paused</span>
            </>
          )}
        </div>

        {remainingMs !== null && (
          <div
            className={`font-mono tabular-nums text-sm md:text-base tracking-wider ${
              !isPaused && remainingMs <= 10000 ? 'text-[#E06C7C]' : 'text-[#F0EDE6]'
            }`}
            aria-label="Phase timer"
          >
            {isPaused ? `${formatDuration(remainingMs)} held` : formatDuration(remainingMs)}
          </div>
        )}
      </div>

      {/* Main animated story text */}
      <div className="relative z-10 my-6 max-w-2xl">
        <AnimatePresence mode="wait">
          <motion.div
            key={`${event.id}-${replayKey}`}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          >
            <h2
              className={`font-display font-semibold text-[#F0EDE6] leading-[1.08] tracking-tight mb-4 ${
                isDisplayMode ? 'text-4xl md:text-6xl' : compact ? 'text-2xl md:text-3xl' : 'text-3xl md:text-4xl'
              }`}
            >
              {event.title}
            </h2>

            {captionsEnabled && (
              <div
                className={`space-y-2 text-[#E5E0D5]/95 leading-relaxed ${
                  isDisplayMode ? 'text-lg md:text-2xl font-display italic' : 'text-sm md:text-base'
                }`}
              >
                {renderedLines.map((line, i) => (
                  <p key={i} className="min-h-[1.25em]">
                    {line}
                  </p>
                ))}
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Quiet controls strip */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-white/10">
        <div className="flex items-center gap-1">
          {(['slow', 'normal', 'instant'] as TextSpeed[]).map((spd) => (
            <button
              key={spd}
              type="button"
              onClick={() => onChangeTextSpeed(spd)}
              className={`px-2.5 py-1.5 min-h-[36px] text-xs rounded-md transition-colors whitespace-nowrap shrink-0 capitalize ${
                textSpeed === spd
                  ? 'bg-[#C9A45C]/20 text-[#DFD0AE]'
                  : 'text-[#9B968B] hover:text-[#F0EDE6]'
              }`}
            >
              {spd}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1">
          {isTyping && (
            <button
              type="button"
              onClick={() => setVisibleChars(fullText.length)}
              className="flex items-center gap-1.5 px-2.5 py-1.5 min-h-[36px] text-xs text-[#9B968B] hover:text-[#F0EDE6] transition-colors whitespace-nowrap shrink-0"
              title="Skip animation"
            >
              <FastForward className="w-3.5 h-3.5" />
              <span>Skip</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setReplayKey((k) => k + 1)}
            className="flex items-center gap-1.5 px-2.5 py-1.5 min-h-[36px] text-xs text-[#9B968B] hover:text-[#F0EDE6] transition-colors whitespace-nowrap shrink-0"
            title="Replay narration"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Replay</span>
          </button>
          <button
            type="button"
            onClick={onToggleCaptions}
            className={`p-2 min-w-[36px] min-h-[36px] rounded-md flex items-center justify-center transition-colors ${
              captionsEnabled ? 'text-[#DFD0AE]' : 'text-[#6F6B63]'
            }`}
            title={captionsEnabled ? 'Hide captions' : 'Show captions'}
            aria-label={captionsEnabled ? 'Hide captions' : 'Show captions'}
          >
            <Subtitles className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onToggleMute}
            className={`p-2 min-w-[36px] min-h-[36px] rounded-md flex items-center justify-center transition-colors ${
              muted ? 'text-[#6F6B63]' : 'text-[#DFD0AE]'
            }`}
            title={muted ? 'Unmute ambience' : 'Mute ambience'}
            aria-label={muted ? 'Unmute ambience' : 'Mute ambience'}
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
        </div>
      </div>
    </section>
  );
}
