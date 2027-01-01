import type { GamePhase, PublicNarratorEvent } from '../../shared/types.ts';
import type { NarratorLanguage } from './narrationLocalization.ts';
import {
  AI_READY_AUDIO_KEYS,
  AUDIO_ASSET_MANIFEST,
  getAudioManifestCounts,
  isAudioEntryReady,
  PHASE_ATMOSPHERE,
  type AudioManifestCounts,
} from './audioRegistry.ts';

function resolveStaticAssetUrl(rootRelativePath: string): string {
  const clean = rootRelativePath.startsWith('/') ? rootRelativePath : `/${rootRelativePath}`;
  const metaEnv = (import.meta as unknown as { env?: { BASE_URL?: string } } | undefined)?.env;
  const base = typeof metaEnv?.BASE_URL === 'string' ? metaEnv.BASE_URL : '/';
  if (!base || base === '/') return clean;
  const trimmedBase = base.endsWith('/') ? base.slice(0, -1) : base;
  return `${trimmedBase}${clean}`;
}

export type NarratorVoiceSource = 'human' | 'ai';

export interface AudioPreferences {
  language: NarratorLanguage;
  voiceSource: NarratorVoiceSource;
  voiceEnabled: boolean;
  ambienceEnabled: boolean;
  sfxEnabled: boolean;
  voiceVolume: number; // 0..1
  ambienceVolume: number; // 0..1
  sfxVolume: number; // 0..1
}

const PREFS_STORAGE_KEY = 'ah_audio_prefs_v1';

export const DEFAULT_AUDIO_PREFS: AudioPreferences = {
  language: 'en',
  voiceSource: 'human', // Human Narrator is DEFAULT
  voiceEnabled: true,
  ambienceEnabled: true,
  sfxEnabled: true,
  voiceVolume: 1.0,
  ambienceVolume: 0.35,
  sfxVolume: 0.8,
};

export const VOICE_DUCKING_MULTIPLIER = 0.35;
export const PAUSED_AMBIENCE_MULTIPLIER = 0.4;

export type AudioManifestSummary = AudioManifestCounts;

export function computeMixedLevels(params: {
  phase: GamePhase;
  isPaused: boolean;
  isVoiceActive: boolean;
  muted: boolean;
  prefs: AudioPreferences;
}): {
  voiceGain: number;
  droneGain: number;
  windGain: number;
  sfxBusGain: number;
} {
  const { phase, isPaused, isVoiceActive, muted, prefs } = params;
  if (muted) {
    return { voiceGain: 0, droneGain: 0, windGain: 0, sfxBusGain: 0 };
  }
  const spec = PHASE_ATMOSPHERE[phase] ?? PHASE_ATMOSPHERE.LOBBY;
  const pausedScale = isPaused ? PAUSED_AMBIENCE_MULTIPLIER : 1;
  const duckScale = isVoiceActive ? VOICE_DUCKING_MULTIPLIER : 1;
  return {
    voiceGain: prefs.voiceEnabled ? prefs.voiceVolume : 0,
    droneGain: prefs.ambienceEnabled
      ? spec.droneGain * prefs.ambienceVolume * pausedScale * duckScale
      : 0,
    windGain: prefs.ambienceEnabled
      ? spec.windGain * prefs.ambienceVolume * pausedScale * duckScale
      : 0,
    sfxBusGain: prefs.sfxEnabled ? prefs.sfxVolume : 0,
  };
}

function clamp01(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(1, value));
}

function loadPrefs(): AudioPreferences {
  if (typeof window === 'undefined') return { ...DEFAULT_AUDIO_PREFS };
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_AUDIO_PREFS };
    const parsed = JSON.parse(raw) as Partial<AudioPreferences>;
    return {
      language: parsed.language === 'fil' ? 'fil' : 'en',
      voiceSource: parsed.voiceSource === 'ai' ? 'ai' : 'human',
      voiceEnabled:
        typeof parsed.voiceEnabled === 'boolean'
          ? parsed.voiceEnabled
          : DEFAULT_AUDIO_PREFS.voiceEnabled,
      ambienceEnabled:
        typeof parsed.ambienceEnabled === 'boolean'
          ? parsed.ambienceEnabled
          : DEFAULT_AUDIO_PREFS.ambienceEnabled,
      sfxEnabled:
        typeof parsed.sfxEnabled === 'boolean'
          ? parsed.sfxEnabled
          : DEFAULT_AUDIO_PREFS.sfxEnabled,
      voiceVolume: clamp01(parsed.voiceVolume, DEFAULT_AUDIO_PREFS.voiceVolume),
      ambienceVolume: clamp01(parsed.ambienceVolume, DEFAULT_AUDIO_PREFS.ambienceVolume),
      sfxVolume: clamp01(parsed.sfxVolume, DEFAULT_AUDIO_PREFS.sfxVolume),
    };
  } catch {
    return { ...DEFAULT_AUDIO_PREFS };
  }
}

function savePrefs(prefs: AudioPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota/privacy mode failures
  }
}

/**
 * Hybrid Narrator & Adaptive Audio Manager.
 * - Three-bus mixer (Narrator, Ambience, SFX) routed through a soft master limiter
 *   so speech stays foregrounded, ambience stays warm on mobile speakers, and SFX never clips.
 * - Independent volume controls persisted per player.
 * - Duplicate playback protection via playedEventIds (seeded on join/reconnect),
 *   without permanently dropping the first event if blocked by mobile autoplay policy.
 * - Uses pre-recorded static assets under /audio/{en,fil}/.
 * - NO live AI voice generation, NO frontend API keys, NO robotic browser TTS fallback.
 * - Audio failures NEVER block, delay, or influence game-state transitions.
 * - Privacy guarantee: phase ambience & night cues are strictly neutral (never role-specific).
 */
export class AfterHoursAudioEngine {
  private ctx: AudioContext | null = null;
  private masterLimiter: DynamicsCompressorNode | null = null;
  private voiceBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private ambientSource: AudioBufferSourceNode | null = null;
  private ambientOsc: OscillatorNode | null = null;
  private ambientHarmonicOsc: OscillatorNode | null = null;
  private ambientOscFilter: BiquadFilterNode | null = null;
  private ambientWindGain: GainNode | null = null;
  private ambientWindFilter: BiquadFilterNode | null = null;
  private activeVoiceEl: HTMLAudioElement | null = null;
  private blockedVoiceEvent: PublicNarratorEvent | null = null;
  private mutedDeferredEvent: PublicNarratorEvent | null = null;
  private unlocked = false;
  private lastPlaybackDiagnostic: string | null = null;
  private prefs: AudioPreferences = loadPrefs();
  private muted = false;
  private documentHidden = false;
  private wasAmbienceRunningBeforeHidden = false;
  private currentPhase: GamePhase = 'LOBBY';
  private currentPaused = false;
  private playedEventIds = new Set<string>();
  private missingAssetPaths = new Set<string>();
  private pendingCueTimers = new Set<ReturnType<typeof setTimeout>>();
  private prefListeners = new Set<(prefs: AudioPreferences) => void>();

  private warnDiag(reason: string, detail?: string): void {
    const label = detail ? `${reason}: ${detail}` : reason;
    this.lastPlaybackDiagnostic = label;
    const isDev = Boolean((import.meta as { env?: { DEV?: boolean } }).env?.DEV);
    if (isDev && typeof console !== 'undefined' && typeof console.warn === 'function') {
      console.warn('[AudioDiag]', label);
    }
  }

  public getLastPlaybackDiagnostic(): string | null {
    return this.lastPlaybackDiagnostic;
  }

  public isGestureUnlockPending(): boolean {
    if (this.blockedVoiceEvent !== null) return true;
    if (!this.unlocked) return true;
    if (this.ctx && this.ctx.state === 'suspended') return true;
    return false;
  }

  public getPreferences(): AudioPreferences {
    return { ...this.prefs };
  }

  public getManifestSummary(): AudioManifestSummary {
    return getAudioManifestCounts(AUDIO_ASSET_MANIFEST);
  }

  public getAiManifestSummary(): AudioManifestSummary {
    const entries = Object.keys(AUDIO_ASSET_MANIFEST);
    let readyCount = 0;
    let enReadyCount = 0;
    let filReadyCount = 0;
    for (const key of entries) {
      const enReady = AI_READY_AUDIO_KEYS.en.has(key);
      const filReady = AI_READY_AUDIO_KEYS.fil.has(key);
      if (enReady) enReadyCount += 1;
      if (filReady) filReadyCount += 1;
      if (enReady && filReady) readyCount += 1;
    }
    const total = entries.length;
    const totalFiles = total * 2;
    const readyFilesCount = enReadyCount + filReadyCount;
    return {
      total,
      readyCount,
      pendingCount: total - readyCount,
      totalFiles,
      readyFilesCount,
      pendingFilesCount: totalFiles - readyFilesCount,
      enReadyCount,
      enTotalCount: total,
      filReadyCount,
      filTotalCount: total,
    };
  }

  private resolveVoicePath(
    audioKey: string,
    language: NarratorLanguage,
    voiceSource: NarratorVoiceSource = this.prefs.voiceSource
  ): string | null {
    const entry = AUDIO_ASSET_MANIFEST[audioKey];
    if (!entry) return null;
    if (voiceSource === 'ai') {
      if (!AI_READY_AUDIO_KEYS[language].has(audioKey)) return null;
      return resolveStaticAssetUrl(`/audio-ai/${language}/${audioKey}.mp3`);
    }
    if (!isAudioEntryReady(entry, language)) return null;
    const rawPath = entry.paths[language];
    return rawPath ? resolveStaticAssetUrl(rawPath) : null;
  }

  public getSampleVoiceKey(language: NarratorLanguage = this.prefs.language): string | null {
    const preferredPath = this.resolveVoicePath('lobby_welcome', language);
    if (preferredPath && !this.missingAssetPaths.has(preferredPath)) {
      return 'lobby_welcome';
    }
    for (const audioKey of Object.keys(AUDIO_ASSET_MANIFEST)) {
      const assetPath = this.resolveVoicePath(audioKey, language);
      if (assetPath && !this.missingAssetPaths.has(assetPath)) {
        return audioKey;
      }
    }
    return null;
  }

  public isVoiceAssetReady(
    audioKey: string | undefined,
    language: NarratorLanguage = this.prefs.language
  ): boolean {
    if (!audioKey) return false;
    const path = this.resolveVoicePath(audioKey, language);
    if (!path) return false;
    return !this.missingAssetPaths.has(path);
  }

  public isVoiceDucking(): boolean {
    return this.activeVoiceEl !== null;
  }

  public onPreferencesChange(listener: (prefs: AudioPreferences) => void): () => void {
    this.prefListeners.add(listener);
    return () => this.prefListeners.delete(listener);
  }

  public updatePreferences(patch: Partial<AudioPreferences>): AudioPreferences {
    const next: AudioPreferences = {
      language:
        patch.language === 'fil' ? 'fil' : patch.language === 'en' ? 'en' : this.prefs.language,
      voiceSource:
        patch.voiceSource === 'ai' ? 'ai' : patch.voiceSource === 'human' ? 'human' : this.prefs.voiceSource,
      voiceEnabled:
        typeof patch.voiceEnabled === 'boolean' ? patch.voiceEnabled : this.prefs.voiceEnabled,
      ambienceEnabled:
        typeof patch.ambienceEnabled === 'boolean'
          ? patch.ambienceEnabled
          : this.prefs.ambienceEnabled,
      sfxEnabled: typeof patch.sfxEnabled === 'boolean' ? patch.sfxEnabled : this.prefs.sfxEnabled,
      voiceVolume: clamp01(patch.voiceVolume, this.prefs.voiceVolume),
      ambienceVolume: clamp01(patch.ambienceVolume, this.prefs.ambienceVolume),
      sfxVolume: clamp01(patch.sfxVolume, this.prefs.sfxVolume),
    };
    this.prefs = next;
    savePrefs(next);
    if (!next.voiceEnabled) {
      this.stopVoice();
    } else {
      this.syncVoiceGain();
    }
    this.syncMixerLevels();
    for (const listener of this.prefListeners) {
      listener({ ...next });
    }
    return { ...next };
  }

  /** Seeds previously observed narrator event IDs so reconnections never replay history. */
  public seedPlayedEvents(events: Array<{ id: string }>): void {
    for (const ev of events) {
      if (ev?.id) this.playedEventIds.add(ev.id);
    }
  }

  public hasPlayedEvent(eventId: string): boolean {
    return this.playedEventIds.has(eventId);
  }

  public resetPlayedEvents(): void {
    this.playedEventIds.clear();
    this.blockedVoiceEvent = null;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    try {
      if (!this.ctx) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return null;
        const ctx = new AudioCtx();
        const limiter = ctx.createDynamicsCompressor();
        limiter.threshold.value = -3;
        limiter.knee.value = 6;
        limiter.ratio.value = 4;
        limiter.attack.value = 0.005;
        limiter.release.value = 0.1;
        limiter.connect(ctx.destination);

        const voiceBus = ctx.createGain();
        voiceBus.gain.value = this.muted || !this.prefs.voiceEnabled ? 0 : this.prefs.voiceVolume;
        voiceBus.connect(limiter);

        const sfxBus = ctx.createGain();
        sfxBus.gain.value = this.muted || !this.prefs.sfxEnabled ? 0 : this.prefs.sfxVolume;
        sfxBus.connect(limiter);

        this.ctx = ctx;
        this.masterLimiter = limiter;
        this.voiceBus = voiceBus;
        this.sfxBus = sfxBus;
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx
          .resume()
          .then(() => {
            if (this.ctx && this.ctx.state === 'running') {
              this.unlocked = true;
              this.syncAmbienceIfUnlocked();
            }
          })
          .catch(() => {});
      } else if (this.ctx.state === 'running') {
        this.unlocked = true;
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  private syncVoiceGain(): void {
    const level = this.muted || !this.prefs.voiceEnabled ? 0 : clamp01(this.prefs.voiceVolume, 1);
    if (this.voiceBus && this.ctx) {
      try {
        this.voiceBus.gain.setTargetAtTime(level, this.ctx.currentTime, 0.04);
      } catch {
        // ignore
      }
    }
    // HTMLAudioElement is not routed through voiceBus, so always sync its volume directly.
    if (this.activeVoiceEl) {
      try {
        this.activeVoiceEl.volume = level;
      } catch {
        // ignore
      }
    }
  }

  /** Legitimate user-interaction unlock hook for iOS Safari / Android Chrome autoplay policies. */
  public unlock(): void {
    const ctx = this.ensureContext();
    this.unlocked = !ctx || ctx.state !== 'suspended';
    if (this.prefs.ambienceEnabled && !this.muted) {
      this.startAmbience();
    }
    // Retry the latest blocked narration clip once if mobile autoplay blocked it before user gesture
    if (this.blockedVoiceEvent) {
      const retry = this.blockedVoiceEvent;
      this.blockedVoiceEvent = null;
      this.playNarratorEvent(retry, { forceReplay: true });
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) {
      this.clearPendingCues();
    }
    this.syncVoiceGain();
    this.syncMixerLevels();
  }

  /**
   * Replays the active phase's deferred narrator line when a player explicitly unmutes mid-phase.
   */
  public resumeDeferredNarratorAfterUnmute(): boolean {
    if (this.muted || this.documentHidden || !this.prefs.voiceEnabled) return false;
    const deferred = this.mutedDeferredEvent;
    if (!deferred) return false;
    this.mutedDeferredEvent = null;
    return this.playNarratorEvent(deferred, { forceReplay: true });
  }

  public setDocumentHidden(hidden: boolean): void {
    if (this.documentHidden === hidden) return;
    this.documentHidden = hidden;
    if (hidden) {
      this.clearPendingCues();
      this.stopVoice();
      this.wasAmbienceRunningBeforeHidden = this.ambientGain !== null;
      this.stopAmbience();
      if (this.ctx && this.ctx.state === 'running' && typeof this.ctx.suspend === 'function') {
        void this.ctx.suspend().catch(() => {});
      }
      return;
    }

    if (this.ctx && this.ctx.state === 'suspended' && !this.muted) {
      void this.ctx.resume().catch(() => {});
    }
    if (this.wasAmbienceRunningBeforeHidden && !this.muted && this.prefs.ambienceEnabled) {
      this.wasAmbienceRunningBeforeHidden = false;
      this.startAmbience();
    } else {
      this.wasAmbienceRunningBeforeHidden = false;
    }
  }

  public isDocumentHidden(): boolean {
    return this.documentHidden;
  }

  public hasActiveAmbience(): boolean {
    return this.ambientGain !== null;
  }

  public syncAmbienceIfUnlocked(): void {
    if (this.documentHidden || this.muted || !this.prefs.ambienceEnabled) return;
    if (this.ctx && this.ctx.state === 'running' && !this.ambientGain) {
      this.startAmbience();
    } else {
      this.syncMixerLevels();
    }
  }

  public clearPendingCues(): void {
    for (const timer of this.pendingCueTimers) {
      clearTimeout(timer);
    }
    this.pendingCueTimers.clear();
  }

  public dispose(): void {
    this.clearPendingCues();
    this.stopVoice();
    this.stopAmbience();
    this.documentHidden = false;
    this.wasAmbienceRunningBeforeHidden = false;
  }

  public setSfxEnabled(enabled: boolean): void {
    this.updatePreferences({ sfxEnabled: enabled });
  }

  private syncMixerLevels(): void {
    const mixed = computeMixedLevels({
      phase: this.currentPhase,
      isPaused: this.currentPaused,
      isVoiceActive: this.activeVoiceEl !== null,
      muted: this.muted,
      prefs: this.prefs,
    });
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    try {
      if (this.voiceBus) {
        this.voiceBus.gain.setTargetAtTime(mixed.voiceGain, t, 0.04);
      }
      if (this.sfxBus) {
        this.sfxBus.gain.setTargetAtTime(mixed.sfxBusGain, t, 0.04);
      }
      const spec = PHASE_ATMOSPHERE[this.currentPhase] ?? PHASE_ATMOSPHERE.LOBBY;
      if (this.ambientOsc) {
        this.ambientOsc.frequency.setTargetAtTime(spec.droneFreqHz, t, 0.7);
      }
      if (this.ambientHarmonicOsc) {
        this.ambientHarmonicOsc.frequency.setTargetAtTime(spec.droneFreqHz * 2, t, 0.7);
      }
      if (this.ambientWindFilter) {
        this.ambientWindFilter.frequency.setTargetAtTime(spec.windFreqHz, t, 0.7);
      }
      if (this.ambientGain) {
        this.ambientGain.gain.setTargetAtTime(mixed.droneGain, t, 0.45);
      }
      if (this.ambientWindGain) {
        this.ambientWindGain.gain.setTargetAtTime(mixed.windGain, t, 0.45);
      }
    } catch {
      // Audio failure must never interrupt gameplay
    }
  }

  public applyPhaseAtmosphere(phase: GamePhase, isPaused: boolean): void {
    this.currentPhase = phase;
    this.currentPaused = isPaused;
    this.syncMixerLevels();
  }

  public startAmbience(): void {
    if (this.documentHidden || this.muted || !this.prefs.ambienceEnabled) return;
    const ctx = this.ensureContext();
    const out = this.masterLimiter ?? ctx?.destination;
    if (!ctx || !out || this.ambientGain) {
      this.syncMixerLevels();
      return;
    }

    try {
      const spec = PHASE_ATMOSPHERE[this.currentPhase] ?? PHASE_ATMOSPHERE.LOBBY;

      const gain = ctx.createGain();
      gain.gain.value = 0.0;
      gain.connect(out);
      this.ambientGain = gain;

      // Fundamental warm low drone
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = spec.droneFreqHz;
      const oscLevel = ctx.createGain();
      oscLevel.gain.value = 0.75;

      // Second harmonic (2x freq) so small smartphone speakers reproduce the manor atmosphere clearly
      const harmonic = ctx.createOscillator();
      harmonic.type = 'triangle';
      harmonic.frequency.value = spec.droneFreqHz * 2;
      const harmonicLevel = ctx.createGain();
      harmonicLevel.gain.value = 0.32;

      const oscFilter = ctx.createBiquadFilter();
      oscFilter.type = 'lowpass';
      oscFilter.frequency.value = 260;

      osc.connect(oscLevel);
      harmonic.connect(harmonicLevel);
      oscLevel.connect(oscFilter);
      harmonicLevel.connect(oscFilter);
      oscFilter.connect(gain);

      osc.start();
      harmonic.start();
      this.ambientOsc = osc;
      this.ambientHarmonicOsc = harmonic;
      this.ambientOscFilter = oscFilter;

      // Subtle filtered brown-noise room air (10s seamlessly crossfaded loop — no audible dip)
      const bufferSize = Math.max(4096, ctx.sampleRate * 10);
      const crossfadeSamples = Math.min(ctx.sampleRate, Math.floor(bufferSize * 0.1));
      const totalSamples = bufferSize + crossfadeSamples;
      const raw = new Float32Array(totalSamples);
      let lastOut = 0;
      for (let i = 0; i < totalSamples; i++) {
        const white = Math.random() * 2 - 1;
        raw[i] = (lastOut + 0.02 * white) / 1.02;
        lastOut = raw[i];
      }
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = raw[i];
      }
      // Equal-power overlap-add crossfade from tail into head for a seamless continuous loop
      for (let i = 0; i < crossfadeSamples; i++) {
        const t = i / crossfadeSamples;
        const fadeIn = Math.sin(t * Math.PI * 0.5);
        const fadeOut = Math.cos(t * Math.PI * 0.5);
        data[i] = raw[i] * fadeIn + raw[bufferSize + i] * fadeOut;
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;
      noise.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = spec.windFreqHz;
      filter.Q.value = 0.65;
      const windGain = ctx.createGain();
      windGain.gain.value = 0.0;
      noise.connect(filter);
      filter.connect(windGain);
      windGain.connect(out);
      noise.start();
      this.ambientSource = noise;
      this.ambientWindFilter = filter;
      this.ambientWindGain = windGain;

      this.syncMixerLevels();
    } catch {
      // Tear down any partially initialized nodes so ambience can retry cleanly
      this.stopAmbience();
    }
  }

  public stopAmbience(): void {
    try {
      this.ambientSource?.stop();
    } catch {
      // ignore
    }
    try {
      this.ambientOsc?.stop();
    } catch {
      // ignore
    }
    try {
      this.ambientHarmonicOsc?.stop();
    } catch {
      // ignore
    }
    try {
      this.ambientSource?.disconnect();
      this.ambientOsc?.disconnect();
      this.ambientHarmonicOsc?.disconnect();
      this.ambientOscFilter?.disconnect();
      this.ambientGain?.disconnect();
      this.ambientWindFilter?.disconnect();
      this.ambientWindGain?.disconnect();
    } catch {
      // ignore
    }
    this.ambientSource = null;
    this.ambientOsc = null;
    this.ambientHarmonicOsc = null;
    this.ambientOscFilter = null;
    this.ambientGain = null;
    this.ambientWindGain = null;
    this.ambientWindFilter = null;
  }

  public stopVoice(): void {
    const el = this.activeVoiceEl;
    if (!el) return;
    this.activeVoiceEl = null;
    try {
      // Detach handlers BEFORE clearing src so stopping never triggers onerror and poisons missingAssetPaths.
      el.onerror = null;
      el.onended = null;
      el.pause();
      el.src = '';
    } catch {
      // ignore
    }
    this.syncMixerLevels();
  }

  /**
   * Attempts to play the pre-recorded narrator clip for `event` at most once.
   * Gracefully no-ops when the recording is absent (`pending_recording`).
   * If blocked by browser autoplay policy, schedules a single retry on next unlock().
   */
  public playNarratorEvent(event: PublicNarratorEvent, options?: { forceReplay?: boolean }): boolean {
    if (!event?.id) return false;
    if (!options?.forceReplay && this.playedEventIds.has(event.id)) {
      return false;
    }

    // Clear any stale blocked voice retry from a prior phase once a newer line takes over
    if (this.blockedVoiceEvent && this.blockedVoiceEvent.id !== event.id) {
      this.blockedVoiceEvent = null;
    }

    if (this.muted) {
      this.mutedDeferredEvent = event;
      this.playedEventIds.add(event.id);
      this.warnDiag('skipped-muted', event.audioKey ?? event.id);
      return false;
    }
    if (!this.prefs.voiceEnabled) {
      this.playedEventIds.add(event.id);
      this.warnDiag('skipped-voice-disabled', event.audioKey ?? event.id);
      return false;
    }
    if (this.documentHidden) {
      this.playedEventIds.add(event.id);
      this.warnDiag('skipped-hidden', event.audioKey ?? event.id);
      return false;
    }
    if (typeof window === 'undefined' || typeof Audio === 'undefined') {
      this.playedEventIds.add(event.id);
      return false;
    }
    const audioKey = event.audioKey;
    if (!audioKey) {
      this.playedEventIds.add(event.id);
      this.warnDiag('skipped-no-audioKey', event.id);
      return false;
    }
    const entry = AUDIO_ASSET_MANIFEST[audioKey];
    if (!entry) {
      this.playedEventIds.add(event.id);
      this.warnDiag('skipped-unknown-key', audioKey);
      return false;
    }

    const lang = this.prefs.language;
    const path = this.resolveVoicePath(audioKey, lang, this.prefs.voiceSource);
    if (!path) {
      this.playedEventIds.add(event.id);
      this.warnDiag('skipped-unready-asset', `${lang}/${this.prefs.voiceSource}/${audioKey}`);
      return false; // Missing recording (or AI clip unavailable) — stay silent with captions, never fall back to human audio
    }

    if (this.missingAssetPaths.has(path)) {
      this.playedEventIds.add(event.id);
      this.warnDiag('skipped-cached-missing', path);
      return false;
    }

    try {
      this.stopVoice();
      this.mutedDeferredEvent = null;
      const el = new Audio(path);
      el.preload = 'auto';
      el.volume = clamp01(this.prefs.voiceVolume, 1);
      this.ensureContext();

      el.onerror = () => {
        if (this.activeVoiceEl !== el) return;
        this.missingAssetPaths.add(path);
        this.activeVoiceEl = null;
        this.syncMixerLevels();
        this.warnDiag('audio-element-error', path);
      };
      el.onended = () => {
        if (this.activeVoiceEl !== el) return;
        this.activeVoiceEl = null;
        this.syncMixerLevels();
      };

      this.playedEventIds.add(event.id);
      this.activeVoiceEl = el;
      this.blockedVoiceEvent = null;
      this.syncMixerLevels();
      const playPromise = el.play();
      if (playPromise && typeof playPromise.then === 'function') {
        void playPromise
          .then(() => {
            if (this.activeVoiceEl === el) {
              this.unlocked = true;
              this.lastPlaybackDiagnostic = null;
            }
          })
          .catch((err: unknown) => {
            const isCurrent = this.activeVoiceEl === el;
            if (isCurrent) {
              this.activeVoiceEl = null;
              this.syncMixerLevels();
            }
            const name = (err as { name?: string } | null)?.name;
            if (name === 'AbortError' || !isCurrent) {
              // Interrupted by stopVoice() or a newer narration clip — do not poison missingAssetPaths.
              return;
            }
            if (name === 'NotAllowedError') {
              // Preserve for next user gesture instead of dropping the line silently.
              this.unlocked = false;
              this.playedEventIds.delete(event.id);
              this.blockedVoiceEvent = event;
              this.warnDiag('autoplay-blocked', path);
            } else {
              // Invalid/unsupported/missing media — cache failure to prevent repeated retry loops.
              this.missingAssetPaths.add(path);
              this.warnDiag('play-rejected', `${name ?? 'error'} (${path})`);
            }
          });
      }
      return true;
    } catch (err) {
      this.playedEventIds.add(event.id);
      this.warnDiag('play-threw', err instanceof Error ? err.message : String(err));
      return false;
    }
  }

  private scheduleTone(
    delayMs: number,
    freq: number,
    duration: number,
    baseGain: number,
    type: OscillatorType
  ): void {
    if (this.muted || this.documentHidden || !this.prefs.sfxEnabled || this.prefs.sfxVolume <= 0) {
      return;
    }
    const timer = setTimeout(() => {
      this.pendingCueTimers.delete(timer);
      if (this.muted || this.documentHidden || !this.prefs.sfxEnabled) return;
      this.playTone(freq, duration, baseGain, type);
    }, delayMs);
    this.pendingCueTimers.add(timer);
  }

  private playTone(freq: number, duration: number, baseGain = 0.8, type: OscillatorType = 'sine'): void {
    if (this.muted || this.documentHidden || !this.prefs.sfxEnabled || this.prefs.sfxVolume <= 0) return;
    const ctx = this.ensureContext();
    const out = this.sfxBus ?? ctx?.destination;
    if (!ctx || !out) return;

    try {
      const peak = Math.max(0.001, baseGain * (this.sfxBus ? 1 : this.prefs.sfxVolume) * 2.0);
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(peak, ctx.currentTime + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);
      osc.connect(gain);
      gain.connect(out);
      osc.start();
      osc.stop(ctx.currentTime + duration + 0.05);
    } catch {
      // Audio failure never disrupts gameplay
    }
  }

  /** Strictly neutral transition chime — safe for shared display and night turns */
  public playNeutralTransition(): void {
    this.playTone(196, 1.25, 0.24, 'sine');
    this.scheduleTone(160, 293.66, 1.5, 0.16, 'triangle');
  }

  public playPauseCue(): void {
    this.playTone(261.63, 0.85, 0.22, 'sine');
    this.scheduleTone(130, 220, 1.1, 0.18, 'sine');
  }

  public playRevealChord(): void {
    this.playTone(146.83, 1.7, 0.26, 'triangle');
    this.playTone(220, 1.7, 0.18, 'sine');
    this.scheduleTone(120, 261.63, 1.6, 0.16, 'sine');
  }

  public playExecutionImpact(): void {
    this.playTone(110, 0.85, 0.34, 'triangle');
    this.playTone(73.42, 1.1, 0.24, 'sine');
  }

  /** Subtle restrained suspense cue for role assignment and briefing (neutral, zero role info). */
  public playSuspenseCue(): void {
    this.playTone(146.83, 1.1, 0.18, 'sine');
    this.scheduleTone(190, 174.61, 1.25, 0.12, 'triangle');
  }

  /** Descending atmospheric cue for nightfall transitions (neutral, zero role info). */
  public playNightfallCue(): void {
    this.playTone(196, 1.2, 0.2, 'sine');
    this.scheduleTone(180, 146.83, 1.5, 0.16, 'sine');
  }

  /** Restrained tension cue when opening secret council ballots. */
  public playVotingTensionCue(): void {
    this.playTone(164.81, 0.9, 0.2, 'triangle');
    this.scheduleTone(200, 155.56, 1.15, 0.14, 'sine');
  }

  /** Dignified warm conclusion chord for GAME_OVER (distinct from Morning reveal, single phrase). */
  public playVictoryChord(): void {
    this.playTone(196, 1.8, 0.22, 'triangle');
    this.scheduleTone(110, 246.94, 1.8, 0.16, 'sine');
    this.scheduleTone(220, 293.66, 2.0, 0.16, 'sine');
  }

  /**
   * Public-only phase audio cue choreography.
   * Identical across all clients and Shared Display; never encodes secret roles/actions/targets.
   */
  public playPhaseCue(phase: GamePhase): void {
    switch (phase) {
      case 'ROLE_ASSIGNMENT':
      case 'ROLE_BRIEFING':
        this.playSuspenseCue();
        break;
      case 'NIGHT_INTRO':
        this.playNightfallCue();
        break;
      case 'MORNING_ANNOUNCEMENT':
        this.playRevealChord();
        break;
      case 'VOTING':
        this.playVotingTensionCue();
        break;
      case 'EXECUTION':
        this.playExecutionImpact();
        break;
      case 'GAME_OVER':
        this.playVictoryChord();
        break;
      case 'LOBBY':
      case 'DISCUSSION':
      case 'NIGHT_ACTIONS':
      case 'NIGHT_RESOLUTION':
      case 'VICTORY_CHECK':
      default:
        this.playNeutralTransition();
        break;
    }
  }

  public playTick(): void {
    this.playTone(880, 0.06, 0.11, 'sine');
  }

  public playCardFlip(): void {
    this.playTone(320, 0.16, 0.18, 'triangle');
  }

  /** Heavy gothic entrance oak doors unlatching and swinging open during exile. */
  public playDoorOpenCue(): void {
    this.playTone(98, 0.42, 0.2, 'triangle');
    this.scheduleTone(95, 130.81, 0.55, 0.14, 'sine');
  }

  /** Heavy gothic entrance oak doors booming shut after an exiled guest departs. */
  public playDoorCloseCue(): void {
    this.playTone(82.41, 0.55, 0.28, 'triangle');
    this.scheduleTone(50, 61.74, 0.72, 0.22, 'sine');
  }

  /** One-tap neutral chime so players can verify SFX & phone volume cleanly. */
  public playTestSfx(): void {
    this.unlock();
    this.playTone(329.63, 0.45, 0.26, 'triangle');
    this.scheduleTone(110, 440, 0.55, 0.2, 'sine');
  }

  /** One-tap narrator audition using a verified recording strictly in the active language. */
  public playSampleVoice(): boolean {
    this.unlock();
    const sampleKey = this.getSampleVoiceKey(this.prefs.language);
    if (!sampleKey) return false;
    return this.playNarratorEvent(
      {
        id: `sample-${this.prefs.language}-${Date.now()}`,
        type: 'system',
        title: 'After Hours',
        lines: [],
        scene: 'manor_night',
        timestamp: Date.now(),
        dayNumber: 0,
        phase: this.currentPhase,
        audioKey: sampleKey,
      },
      { forceReplay: true }
    );
  }
}

export const audioEngine = new AfterHoursAudioEngine();

export function seedNarratorHistorySafely(
  state: { narratorHistory?: Array<{ id: string }>; narrator?: { id: string } | null } | null | undefined,
  engine: Pick<AfterHoursAudioEngine, 'seedPlayedEvents'> = audioEngine
): void {
  if (!state) return;
  const history = Array.isArray(state.narratorHistory) ? state.narratorHistory : [];
  const events = state.narrator?.id ? [...history, state.narrator] : history;
  engine.seedPlayedEvents(events);
}
