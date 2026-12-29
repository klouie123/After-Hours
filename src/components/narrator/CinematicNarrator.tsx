import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  RotateCcw,
  FastForward,
  Volume2,
  VolumeX,
  Subtitles,
  SlidersHorizontal,
  AlertTriangle,
  PauseCircle,
  X,
} from 'lucide-react';
import type { PublicNarratorEvent, TextSpeed } from '../../../shared/types.ts';
import { SceneBackdrop } from '../shared/SceneBackdrop.tsx';
import { formatDuration } from '../shared/CountdownTimer.tsx';
import {
  audioEngine,
  type AudioManifestSummary,
  type AudioPreferences,
  type NarratorVoiceSource,
} from '../../services/audio.ts';
import { localizeNarratorEvent, type NarratorLanguage } from '../../services/narrationLocalization.ts';
import { PixelButton } from '../ui/PixelUI.tsx';

export function buildVoiceLibraryStatus(
  summary: AudioManifestSummary,
  language: NarratorLanguage,
  currentClipReady: boolean,
  voiceSource: NarratorVoiceSource = 'human'
): {
  headline: string;
  enLine: string;
  filLine: string;
  remainingLine: string;
  currentNote: string;
  localeReadyCount: number;
  languageLabel: string;
} {
  const languageLabel = language === 'fil' ? 'Filipino' : 'English';
  const localeReadyCount = language === 'fil' ? summary.filReadyCount : summary.enReadyCount;
  const currentNote =
    summary.readyFilesCount === 0
      ? voiceSource === 'ai'
        ? 'AI Charon voice recordings are still being prepared — captions, ambience, and SFX are active.'
        : 'Voice recordings are still being prepared — captions, ambience, and SFX are active.'
      : localeReadyCount === 0
      ? voiceSource === 'ai'
        ? `${languageLabel} AI Charon voice recordings are still being prepared — captions, ambience, and SFX are active.`
        : `${languageLabel} voice recordings are still being prepared — captions, ambience, and SFX are active.`
      : currentClipReady
      ? voiceSource === 'ai'
        ? `${languageLabel} AI Charon narrator audio is active for this line.`
        : `${languageLabel} narrator audio is active for this line.`
      : voiceSource === 'ai'
      ? `This line has no ${languageLabel} AI Charon recording yet — synchronized captions remain active (never substituted with Human voice).`
      : `This line is awaiting a ${languageLabel} recording — synchronized captions are active.`;
  return {
    headline:
      voiceSource === 'ai'
        ? `AI Charon library: ${summary.readyFilesCount} / ${summary.totalFiles} recordings ready`
        : `Voice library: ${summary.readyFilesCount} / ${summary.totalFiles} recordings ready`,
    enLine: `English recordings available: ${summary.enReadyCount} / ${summary.enTotalCount}`,
    filLine: `Filipino recordings available: ${summary.filReadyCount} / ${summary.filTotalCount}`,
    remainingLine: `Remaining recordings: ${summary.pendingFilesCount} pending`,
    currentNote,
    localeReadyCount,
    languageLabel,
  };
}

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
  fixedLayout = false,
  isDisplayMode = false,
  transparentScene = false,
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
  fixedLayout?: boolean;
  isDisplayMode?: boolean;
  transparentScene?: boolean;
  phaseLabel: string;
  dayNumber: number;
}) {
  const [audioPrefs, setAudioPrefs] = useState<AudioPreferences>(() => audioEngine.getPreferences());
  const [showAudioMenu, setShowAudioMenu] = useState(false);
  const [sampleNotice, setSampleNotice] = useState<string | null>(null);

  useEffect(() => audioEngine.onPreferencesChange(setAudioPrefs), []);
  useEffect(() => {
    setSampleNotice(null);
  }, [audioPrefs.language, audioPrefs.voiceSource, audioPrefs.voiceEnabled, muted]);
  useEffect(() => {
    if (!fixedLayout || !showAudioMenu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowAudioMenu(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fixedLayout, showAudioMenu]);

  const localized = localizeNarratorEvent(event, audioPrefs.language);
  const fullText = localized.lines.join('\n');
  const [visibleChars, setVisibleChars] = useState(textSpeed === 'instant' ? fullText.length : 0);
  const [replayKey, setReplayKey] = useState(0);

  useEffect(() => {
    // Attempt voice playback at most once per unique event ID (never replays history on reconnect)
    audioEngine.playNarratorEvent(event);
  }, [event.id]);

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
  const isLowTime = !isPaused && remainingMs !== null && remainingMs <= 10000;

  const handleUnlockAndToggleMute = () => {
    audioEngine.unlock();
    onToggleMute();
  };

  const audioSettingsPanel = showAudioMenu
    ? (() => {
        const activeVoiceSource: NarratorVoiceSource = audioPrefs.voiceSource ?? 'human';
        const summary =
          activeVoiceSource === 'ai'
            ? audioEngine.getAiManifestSummary()
            : audioEngine.getManifestSummary();
        const currentClipReady = audioEngine.isVoiceAssetReady(event.audioKey);
        const sampleKey = audioEngine.getSampleVoiceKey(audioPrefs.language);
        const libraryStatus = buildVoiceLibraryStatus(
          summary,
          audioPrefs.language,
          currentClipReady,
          activeVoiceSource
        );
        return (
          <div className="p-3.5 sm:p-4 rounded-[2px] bg-[#101217]/97 border-2 border-[#B58A4A] space-y-4 text-xs shadow-[0_8px_0_rgba(10,11,15,0.65)]">
            {fixedLayout && (
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#3C3D48]">
                <span className="font-pixel text-[10px] uppercase tracking-wider text-[#D7B273]">
                  Audio & Language Deck
                </span>
                <button
                  type="button"
                  onClick={() => setShowAudioMenu(false)}
                  aria-label="Close audio controls"
                  className="min-w-[40px] min-h-[40px] rounded-[2px] border border-[#464652] bg-[#17191F] text-[#E8D9B7] flex items-center justify-center hover:border-[#B58A4A]"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3.5 pb-3 border-b border-[#3C3D48]">
              <div className="space-y-2 sm:col-span-2">
                <span className="font-pixel text-[10px] uppercase tracking-wider text-[#D7B273] block">
                  Language
                </span>
                <div className="flex gap-1.5">
                  {(['en', 'fil'] as const).map((lang) => (
                    <button
                      key={lang}
                      type="button"
                      aria-pressed={audioPrefs.language === lang}
                      onClick={() => {
                        audioEngine.unlock();
                        audioEngine.updatePreferences({ language: lang });
                      }}
                      className={`flex-1 min-h-[44px] sm:min-h-[38px] px-3 py-1 rounded-[2px] border-2 font-pixel text-[11px] uppercase transition-colors ${
                        audioPrefs.language === lang
                          ? 'bg-[#3A3022] border-[#D7B273] text-[#F4ECDA]'
                          : 'bg-[#17191F] border-[#464652] text-[#A9A9B1] hover:text-[#F4ECDA]'
                      }`}
                    >
                      {lang === 'en' ? 'EN' : 'FIL'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2 sm:col-span-2">
                <span className="font-pixel text-[10px] uppercase tracking-wider text-[#D7B273] block">
                  Voice Source (Default: Human)
                </span>
                <div className="flex gap-1.5">
                  {(['human', 'ai'] as const).map((src) => (
                    <button
                      key={src}
                      type="button"
                      aria-pressed={(audioPrefs.voiceSource ?? 'human') === src}
                      onClick={() => {
                        audioEngine.unlock();
                        audioEngine.updatePreferences({ voiceSource: src });
                      }}
                      className={`flex-1 min-h-[44px] sm:min-h-[38px] px-3 py-1 rounded-[2px] border-2 font-pixel text-[11px] uppercase transition-colors ${
                        (audioPrefs.voiceSource ?? 'human') === src
                          ? 'bg-[#3A3022] border-[#D7B273] text-[#F4ECDA]'
                          : 'bg-[#17191F] border-[#464652] text-[#A9A9B1] hover:text-[#F4ECDA]'
                      }`}
                    >
                      {src === 'human' ? 'Human (Default)' : 'AI Charon'}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              {/* D-04 fix: separate checkbox label from volume range input */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[#E8D9B7] gap-2">
                  <label htmlFor="audio-narrator-toggle" className="font-pixel text-[10px] uppercase tracking-wider cursor-pointer">
                    Narrator
                  </label>
                  <span className="flex items-center gap-2">
                    <span className="font-mono tabular-nums text-[11px] text-[#D7B273]">
                      {Math.round(audioPrefs.voiceVolume * 100)}%
                    </span>
                    <input
                      id="audio-narrator-toggle"
                      type="checkbox"
                      className="w-5 h-5 accent-[#B58A4A] cursor-pointer"
                      checked={audioPrefs.voiceEnabled}
                      onChange={(e) => {
                        audioEngine.unlock();
                        audioEngine.updatePreferences({ voiceEnabled: e.target.checked });
                      }}
                    />
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Narrator volume"
                  min={0}
                  max={100}
                  value={Math.round(audioPrefs.voiceVolume * 100)}
                  onChange={(e) => {
                    audioEngine.unlock();
                    audioEngine.updatePreferences({ voiceVolume: Number(e.target.value) / 100 });
                  }}
                  className="w-full min-h-[32px]"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-[#E8D9B7] gap-2">
                  <label htmlFor="audio-ambience-toggle" className="font-pixel text-[10px] uppercase tracking-wider cursor-pointer">
                    Ambience
                  </label>
                  <span className="flex items-center gap-2">
                    <span className="font-mono tabular-nums text-[11px] text-[#D7B273]">
                      {Math.round(audioPrefs.ambienceVolume * 100)}%
                    </span>
                    <input
                      id="audio-ambience-toggle"
                      type="checkbox"
                      className="w-5 h-5 accent-[#B58A4A] cursor-pointer"
                      checked={audioPrefs.ambienceEnabled}
                      onChange={(e) => {
                        audioEngine.unlock();
                        audioEngine.updatePreferences({ ambienceEnabled: e.target.checked });
                      }}
                    />
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Ambience volume"
                  min={0}
                  max={100}
                  value={Math.round(audioPrefs.ambienceVolume * 100)}
                  onChange={(e) => {
                    audioEngine.unlock();
                    audioEngine.updatePreferences({
                      ambienceVolume: Number(e.target.value) / 100,
                    });
                  }}
                  className="w-full min-h-[32px]"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-[#E8D9B7] gap-2">
                  <label htmlFor="audio-sfx-toggle" className="font-pixel text-[10px] uppercase tracking-wider cursor-pointer">
                    SFX
                  </label>
                  <span className="flex items-center gap-2">
                    <span className="font-mono tabular-nums text-[11px] text-[#D7B273]">
                      {Math.round(audioPrefs.sfxVolume * 100)}%
                    </span>
                    <input
                      id="audio-sfx-toggle"
                      type="checkbox"
                      className="w-5 h-5 accent-[#B58A4A] cursor-pointer"
                      checked={audioPrefs.sfxEnabled}
                      onChange={(e) => {
                        audioEngine.unlock();
                        audioEngine.updatePreferences({ sfxEnabled: e.target.checked });
                      }}
                    />
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="SFX volume"
                  min={0}
                  max={100}
                  value={Math.round(audioPrefs.sfxVolume * 100)}
                  onChange={(e) => {
                    audioEngine.unlock();
                    audioEngine.updatePreferences({ sfxVolume: Number(e.target.value) / 100 });
                  }}
                  className="w-full min-h-[32px]"
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pt-3 border-t-2 border-dashed border-[#464652] text-[11px] text-[#A9A9B1]">
              <div className="space-y-1 min-w-0">
                <p className="font-mono text-[#D7B273] font-semibold">{libraryStatus.headline}</p>
                <p className="flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[#E8D9B7] tabular-nums">
                  <span>{libraryStatus.enLine}</span>
                  <span>{libraryStatus.filLine}</span>
                  <span>{libraryStatus.remainingLine}</span>
                </p>
                <p className="text-[#A9A9B1]">
                  {sampleNotice ?? libraryStatus.currentNote}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <PixelButton
                  variant="primary"
                  size="sm"
                  disabled={!sampleKey}
                  onClick={() => {
                    if (!sampleKey) {
                      setSampleNotice(
                        `${libraryStatus.languageLabel} voice recordings are still being prepared.`
                      );
                      return;
                    }
                    if (muted || !audioPrefs.voiceEnabled) {
                      setSampleNotice('Enable Narrator and unmute audio to preview the voice.');
                      return;
                    }
                    const ok = audioEngine.playSampleVoice();
                    setSampleNotice(
                      ok
                        ? null
                        : `${libraryStatus.languageLabel} voice recordings are still being prepared or unavailable right now.`
                    );
                  }}
                  className="whitespace-nowrap"
                  title={
                    sampleKey
                      ? `Preview ${libraryStatus.languageLabel} narrator`
                      : `${libraryStatus.languageLabel} voice recordings are still being prepared`
                  }
                >
                  Test Voice
                </PixelButton>
                <PixelButton
                  variant="secondary"
                  size="sm"
                  onClick={() => audioEngine.playTestSfx()}
                  className="whitespace-nowrap"
                >
                  Test SFX
                </PixelButton>
              </div>
            </div>
          </div>
        );
      })()
    : null;

  return (
    <section
      className={`relative overflow-hidden rounded-[2px] border-2 border-[#464652] ${
        transparentScene ? 'bg-[#17191F]/76' : 'bg-[#17191F]'
      } shadow-[0_6px_0_rgba(10,11,15,0.55)] mp-frame-notch ${
        isDisplayMode
          ? 'min-h-[60dvh] lg:min-h-[70dvh] flex flex-col justify-between p-5 sm:p-10 md:p-14 landscape-compact-card'
          : fixedLayout
          ? 'h-[192px] sm:h-[214px] flex flex-col justify-between p-3 sm:p-4 landscape-compact-card'
          : compact
          ? 'min-h-[200px] flex flex-col justify-between p-4 sm:p-6 landscape-compact-card'
          : 'min-h-[260px] sm:min-h-[310px] md:min-h-[340px] flex flex-col justify-between p-4 sm:p-7 md:p-8 landscape-compact-card'
      }`}
    >
      {!transparentScene && (
        <SceneBackdrop scene={event.scene} overlayStrength={isDisplayMode ? 'soft' : 'medium'} />
      )}

      {/* Terminal metadata header */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex flex-wrap items-center gap-1.5 sm:gap-2 px-2 py-0.5 sm:px-2.5 sm:py-1 bg-[#101217]/85 border border-[#464652] rounded-[2px] font-pixel text-[10px] uppercase tracking-wider text-[#D7B273]">
          <span>{dayNumber > 0 ? `Day ${dayNumber}` : 'Gathering'}</span>
          <span aria-hidden="true" className="text-[#94949F]">/</span>
          <span className="text-[#F4ECDA]">{phaseLabel}</span>
          {isPaused && (
            <>
              <span aria-hidden="true" className="text-[#94949F]">/</span>
              <span className="inline-flex items-center gap-1 text-[#D7B273]">
                <PauseCircle className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>Paused</span>
              </span>
            </>
          )}
        </div>

        {remainingMs !== null && !fixedLayout && (
          <div
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[2px] border-2 font-mono tabular-nums text-sm md:text-base font-semibold tracking-wider ${
              isLowTime
                ? 'bg-[#3B2226]/95 border-[#8F353B] text-[#EE8C93]'
                : 'bg-[#101217]/85 border-[#464652] text-[#F4ECDA]'
            }`}
            aria-label="Phase timer"
          >
            {isLowTime && <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
            <span>{isPaused ? `${formatDuration(remainingMs)} held` : formatDuration(remainingMs)}</span>
          </div>
        )}
      </div>

      {/* Main animated story dialogue box */}
      <div className={`relative z-10 ${fixedLayout ? 'my-1.5 min-h-0 flex-1 flex flex-col justify-center' : 'my-5 sm:my-6 max-w-2xl'}`}>
        <AnimatePresence mode="wait">
          <motion.div
            key={`${event.id}-${audioPrefs.language}-${replayKey}`}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            className={fixedLayout ? 'space-y-1.5' : 'space-y-3'}
          >
            <h2
              className={`font-display font-semibold text-[#F4ECDA] leading-[1.08] tracking-tight drop-shadow-[0_2px_0_rgba(16,18,23,0.9)] ${
                isDisplayMode
                  ? 'text-4xl md:text-6xl'
                  : fixedLayout
                  ? 'text-xl sm:text-2xl truncate'
                  : compact
                  ? 'text-2xl md:text-3xl'
                  : 'text-3xl md:text-4xl'
              }`}
            >
              {localized.title}
            </h2>

            {fixedLayout ? (
              <div
                data-reserved-caption="true"
                className="h-[62px] sm:h-[68px] overflow-y-auto overscroll-contain text-xs sm:text-sm text-[#E8D9B7] leading-snug bg-[#101217]/72 border border-[#464652]/85 rounded-[2px] px-2.5 py-1.5 space-y-1"
              >
                {captionsEnabled ? (
                  renderedLines.map((line, i) => (
                    <p key={i} className="min-h-[1.2em] break-words">
                      {line}
                    </p>
                  ))
                ) : (
                  <p className="font-mono text-[11px] text-[#94949F] italic">
                    Captions hidden · Voice & ambience remain active.
                  </p>
                )}
              </div>
            ) : (
              captionsEnabled && (
                <div
                  className={`space-y-2 text-[#E8D9B7] leading-relaxed bg-[#101217]/68 border border-[#464652]/80 rounded-[2px] px-3.5 py-3 ${
                    isDisplayMode ? 'text-lg md:text-2xl font-display italic' : 'text-sm md:text-base'
                  }`}
                >
                  {renderedLines.map((line, i) => (
                    <p key={i} className="min-h-[1.25em] break-words">
                      {line}
                    </p>
                  ))}
                </div>
              )
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Contained Audio Deck Modal in fixedLayout mode */}
      {fixedLayout && showAudioMenu && audioSettingsPanel && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Audio and language settings"
          className="fixed inset-0 z-50 bg-[#101217]/80 flex items-center justify-center p-4 pt-safe pb-safe"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowAudioMenu(false);
          }}
        >
          <div className="w-full max-w-md max-h-[85dvh] overflow-y-auto overscroll-contain">
            {audioSettingsPanel}
          </div>
        </div>
      )}

      {/* Retro Audio Deck & Controls */}
      <div className={`relative z-10 border-t-2 border-dashed border-[#464652]/90 ${fixedLayout ? 'pt-2 space-y-2' : 'pt-3.5 space-y-3'}`}>
        {!fixedLayout && audioSettingsPanel}

        <div className={`flex items-center justify-between gap-1.5 ${fixedLayout ? 'flex-nowrap overflow-x-auto' : 'flex-wrap gap-2'}`}>
          <div className="flex items-center gap-0.5 sm:gap-1 p-0.5 bg-[#101217]/85 border border-[#464652] rounded-[2px] shrink-0">
            {(['slow', 'normal', 'instant'] as TextSpeed[]).map((spd) => (
              <button
                key={spd}
                type="button"
                aria-pressed={textSpeed === spd}
                onClick={() => onChangeTextSpeed(spd)}
                className={`${fixedLayout ? 'px-2 py-1 min-h-[36px]' : 'px-2.5 py-1.5 min-h-[40px] sm:min-h-[34px]'} font-pixel text-[9px] sm:text-[10px] uppercase rounded-[2px] border transition-colors whitespace-nowrap shrink-0 ${
                  textSpeed === spd
                    ? 'bg-[#3A3022] border-[#B58A4A] text-[#F4ECDA]'
                    : 'border-transparent text-[#A9A9B1] hover:text-[#F4ECDA]'
                }`}
              >
                {spd}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {isTyping && (
              <button
                type="button"
                onClick={() => setVisibleChars(fullText.length)}
                className="flex items-center gap-1 px-2 py-1 min-w-[40px] min-h-[40px] sm:min-h-[36px] justify-center rounded-[2px] border border-[#464652] bg-[#101217]/85 font-mono text-xs text-[#E8D9B7] hover:border-[#B58A4A] transition-colors whitespace-nowrap shrink-0"
                title="Skip animation"
                aria-label="Skip animation"
              >
                <FastForward className="w-3.5 h-3.5" aria-hidden="true" />
                {!fixedLayout && <span>Skip</span>}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                audioEngine.unlock();
                setReplayKey((k) => k + 1);
                audioEngine.playNarratorEvent(event, { forceReplay: true });
              }}
              className="flex items-center gap-1 px-2.5 py-1.5 min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] justify-center rounded-[2px] border border-[#464652] bg-[#101217]/85 font-mono text-xs text-[#E8D9B7] hover:border-[#B58A4A] transition-colors whitespace-nowrap shrink-0"
              title="Replay narration"
              aria-label="Replay narration"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Replay</span>
            </button>
            <button
              type="button"
              onClick={() => setShowAudioMenu((s) => !s)}
              aria-expanded={showAudioMenu}
              className={`min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] rounded-[2px] border flex items-center justify-center transition-colors ${
                showAudioMenu
                  ? 'bg-[#3A3022] border-[#D7B273] text-[#F4ECDA]'
                  : 'bg-[#101217]/85 border-[#464652] text-[#E8D9B7] hover:border-[#B58A4A]'
              }`}
              title="Audio & language controls"
              aria-label="Audio and language controls"
            >
              <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onToggleCaptions}
              aria-pressed={captionsEnabled}
              className={`min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] rounded-[2px] border flex items-center justify-center transition-colors ${
                captionsEnabled
                  ? 'bg-[#101217]/85 border-[#B58A4A]/70 text-[#E8D9B7]'
                  : 'bg-[#101217]/85 border-[#464652] text-[#94949F]'
              }`}
              title={captionsEnabled ? 'Hide captions' : 'Show captions'}
              aria-label={captionsEnabled ? 'Hide captions' : 'Show captions'}
            >
              <Subtitles className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={handleUnlockAndToggleMute}
              aria-pressed={muted}
              className={`min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] rounded-[2px] border flex items-center justify-center transition-colors ${
                muted
                  ? 'bg-[#3B2226] border-[#8F353B] text-[#EE8C93]'
                  : 'bg-[#101217]/85 border-[#464652] text-[#E8D9B7] hover:border-[#B58A4A]'
              }`}
              title={muted ? 'Unmute audio' : 'Mute audio'}
              aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            >
              {muted ? <VolumeX className="w-4 h-4" aria-hidden="true" /> : <Volume2 className="w-4 h-4" aria-hidden="true" />}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
