import type { GamePhase, PublicNarratorEvent } from '../../shared/types.ts';
import type { NarratorLanguage } from './narrationLocalization.ts';
import { AUDIO_ASSET_MANIFEST, PHASE_ATMOSPHERE } from './audioRegistry.ts';

export interface AudioPreferences {
  language: NarratorLanguage;
  voiceEnabled: boolean;
  ambienceEnabled: boolean;
  sfxEnabled: boolean;
  voiceVolume: number; // 0..1
  ambienceVolume: number; // 0..1
  sfxVolume: number; // 0..1
}

const PREFS_STORAGE_KEY = 'ah_audio_prefs_v1';

const DEFAULT_PREFS: AudioPreferences = {
  language: 'en',
  voiceEnabled: true,
  ambienceEnabled: true,
  sfxEnabled: true,
  voiceVolume: 0.9,
  ambienceVolume: 0.55,
  sfxVolume: 0.65,
};

function clamp01(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(1, value));
}

function loadPrefs(): AudioPreferences {
  if (typeof window === 'undefined') return { ...DEFAULT_PREFS };
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<AudioPreferences>;
    return {
      language: parsed.language === 'fil' ? 'fil' : 'en',
      voiceEnabled: typeof parsed.voiceEnabled === 'boolean' ? parsed.voiceEnabled : DEFAULT_PREFS.voiceEnabled,
      ambienceEnabled:
        typeof parsed.ambienceEnabled === 'boolean' ? parsed.ambienceEnabled : DEFAULT_PREFS.ambienceEnabled,
      sfxEnabled: typeof parsed.sfxEnabled === 'boolean' ? parsed.sfxEnabled : DEFAULT_PREFS.sfxEnabled,
      voiceVolume: clamp01(parsed.voiceVolume, DEFAULT_PREFS.voiceVolume),
      ambienceVolume: clamp01(parsed.ambienceVolume, DEFAULT_PREFS.ambienceVolume),
      sfxVolume: clamp01(parsed.sfxVolume, DEFAULT_PREFS.sfxVolume),
    };
  } catch {
    return { ...DEFAULT_PREFS };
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
 * - Independent voice, ambience, and SFX controls persisted per player.
 * - Duplicate playback protection via playedEventIds (seeded on join/reconnect).
 * - Uses pre-recorded / reviewed static assets under /audio/{en,fil}/.
 * - NO live AI voice generation, NO frontend API keys, NO robotic browser TTS fallback.
 * - Audio failures NEVER block, delay, or influence game-state transitions.
 * - Privacy guarantee: phase ambience & night cues are strictly neutral (never role-specific).
 */
export class AfterHoursAudioEngine {
  private ctx: AudioContext | null = null;
  private ambientGain: GainNode | null = null;
  private ambientSource: AudioBufferSourceNode | null = null;
  private ambientOsc: OscillatorNode | null = null;
  private ambientWindGain: GainNode | null = null;
  private ambientWindFilter: BiquadFilterNode | null = null;
  private activeVoiceEl: HTMLAudioElement | null = null;
  private prefs: AudioPreferences = loadPrefs();
  private muted = false;
  private currentPhase: GamePhase = 'LOBBY';
  private currentPaused = false;
  private playedEventIds = new Set<string>();
  private missingAssetPaths = new Set<string>();
  private prefListeners = new Set<(prefs: AudioPreferences) => void>();

  public getPreferences(): AudioPreferences {
    return { ...this.prefs };
  }

  public onPreferencesChange(listener: (prefs: AudioPreferences) => void): () => void {
    this.prefListeners.add(listener);
    return () => this.prefListeners.delete(listener);
  }

  public updatePreferences(patch: Partial<AudioPreferences>): AudioPreferences {
    const next: AudioPreferences = {
      language: patch.language === 'fil' ? 'fil' : patch.language === 'en' ? 'en' : this.prefs.language,
      voiceEnabled: typeof patch.voiceEnabled === 'boolean' ? patch.voiceEnabled : this.prefs.voiceEnabled,
      ambienceEnabled:
        typeof patch.ambienceEnabled === 'boolean' ? patch.ambienceEnabled : this.prefs.ambienceEnabled,
      sfxEnabled: typeof patch.sfxEnabled === 'boolean' ? patch.sfxEnabled : this.prefs.sfxEnabled,
      voiceVolume: clamp01(patch.voiceVolume, this.prefs.voiceVolume),
      ambienceVolume: clamp01(patch.ambienceVolume, this.prefs.ambienceVolume),
      sfxVolume: clamp01(patch.sfxVolume, this.prefs.sfxVolume),
    };
    this.prefs = next;
    savePrefs(next);
    if (!next.voiceEnabled) {
      this.stopVoice();
    } else if (this.activeVoiceEl) {
      this.activeVoiceEl.volume = this.muted ? 0 : next.voiceVolume;
    }
    this.syncAmbienceLevel();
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
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    try {
      if (!this.ctx) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  /** Legitimate user-interaction unlock hook for iOS Safari / Android Chrome autoplay policies. */
  public unlock(): void {
    this.ensureContext();
    if (this.prefs.ambienceEnabled && !this.muted) {
      this.startAmbience();
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.activeVoiceEl) {
      this.activeVoiceEl.volume = muted ? 0 : this.prefs.voiceVolume;
    }
    this.syncAmbienceLevel();
  }

  public setSfxEnabled(enabled: boolean): void {
    this.updatePreferences({ sfxEnabled: enabled });
  }

  private syncAmbienceLevel(): void {
    if (!this.ctx || !this.ambientGain || !this.ambientOsc || !this.ambientWindGain || !this.ambientWindFilter) {
      return;
    }
    const spec = PHASE_ATMOSPHERE[this.currentPhase] ?? PHASE_ATMOSPHERE.LOBBY;
    const pausedScale = this.currentPaused ? 0.35 : 1;
    const active = !this.muted && this.prefs.ambienceEnabled;
    const t = this.ctx.currentTime;
    try {
      this.ambientOsc.frequency.setTargetAtTime(spec.droneFreqHz, t, 0.8);
      this.ambientWindFilter.frequency.setTargetAtTime(spec.windFreqHz, t, 0.8);
      this.ambientGain.gain.setTargetAtTime(
        active ? spec.droneGain * this.prefs.ambienceVolume * pausedScale : 0,
        t,
        0.55
      );
      this.ambientWindGain.gain.setTargetAtTime(
        active ? spec.windGain * this.prefs.ambienceVolume * pausedScale : 0,
        t,
        0.55
      );
    } catch {
      // Audio failure must never interrupt gameplay
    }
  }

  public applyPhaseAtmosphere(phase: GamePhase, isPaused: boolean): void {
    this.currentPhase = phase;
    this.currentPaused = isPaused;
    this.syncAmbienceLevel();
  }

  public startAmbience(): void {
    if (this.muted || !this.prefs.ambienceEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx || this.ambientGain) {
      this.syncAmbienceLevel();
      return;
    }

    try {
      const gain = ctx.createGain();
      gain.gain.value = 0.0;
      gain.connect(ctx.destination);
      this.ambientGain = gain;

      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = 52;
      const oscFilter = ctx.createBiquadFilter();
      oscFilter.type = 'lowpass';
      oscFilter.frequency.value = 110;
      const oscGain = ctx.createGain();
      oscGain.gain.value = 0.55;
      osc.connect(oscFilter);
      oscFilter.connect(oscGain);
      oscGain.connect(gain);
      osc.start();
      this.ambientOsc = osc;

      const bufferSize = ctx.sampleRate * 3;
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        data[i] = (lastOut + 0.02 * white) / 1.02;
        lastOut = data[i];
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;
      noise.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 240;
      filter.Q.value = 0.6;
      const windGain = ctx.createGain();
      windGain.gain.value = 0.0;
      noise.connect(filter);
      filter.connect(windGain);
      windGain.connect(ctx.destination);
      noise.start();
      this.ambientSource = noise;
      this.ambientWindFilter = filter;
      this.ambientWindGain = windGain;

      this.syncAmbienceLevel();
    } catch {
      // Graceful fallback to silence
    }
  }

  public stopAmbience(): void {
    try {
      this.ambientSource?.stop();
      this.ambientOsc?.stop();
    } catch {
      // ignore
    }
    this.ambientSource = null;
    this.ambientOsc = null;
    this.ambientGain = null;
    this.ambientWindGain = null;
    this.ambientWindFilter = null;
  }

  public stopVoice(): void {
    if (!this.activeVoiceEl) return;
    try {
      this.activeVoiceEl.pause();
      this.activeVoiceEl.src = '';
    } catch {
      // ignore
    }
    this.activeVoiceEl = null;
  }

  /**
   * Attempts to play the pre-recorded narrator clip for `event` at most once.
   * Gracefully no-ops when the recording is absent or browser autoplay is blocked.
   * Returns true if playback was initiated, false if deduplicated/skipped/unavailable.
   */
  public playNarratorEvent(event: PublicNarratorEvent, options?: { forceReplay?: boolean }): boolean {
    if (!event?.id) return false;
    if (!options?.forceReplay && this.playedEventIds.has(event.id)) {
      return false;
    }
    this.playedEventIds.add(event.id);

    if (this.muted || !this.prefs.voiceEnabled) return false;
    if (typeof window === 'undefined' || typeof Audio === 'undefined') return false;
    const audioKey = event.audioKey;
    if (!audioKey) return false;
    const entry = AUDIO_ASSET_MANIFEST[audioKey];
    if (!entry) return false;

    const path = entry.paths[this.prefs.language] ?? entry.paths.en;
    if (entry.status !== 'ready' || this.missingAssetPaths.has(path)) {
      // Asset not yet supplied — stay silent with synchronized captions rather than triggering 404 console spam or robotic TTS.
      return false;
    }

    try {
      this.stopVoice();
      const el = new Audio(path);
      el.preload = 'none';
      el.volume = this.prefs.voiceVolume;
      el.onerror = () => {
        this.missingAssetPaths.add(path);
        if (this.activeVoiceEl === el) this.activeVoiceEl = null;
      };
      el.onended = () => {
        if (this.activeVoiceEl === el) this.activeVoiceEl = null;
      };
      this.activeVoiceEl = el;
      void el.play().catch(() => {
        // Blocked by autoplay or unavailable — silent fallback to text captions
        if (this.activeVoiceEl === el) this.activeVoiceEl = null;
      });
      return true;
    } catch {
      return false;
    }
  }

  private playTone(freq: number, duration: number, volume = 0.05, type: OscillatorType = 'sine'): void {
    if (this.muted || !this.prefs.sfxEnabled || this.prefs.sfxVolume <= 0) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    try {
      const scaled = Math.max(0.0002, volume * this.prefs.sfxVolume);
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(scaled, ctx.currentTime + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + duration + 0.05);
    } catch {
      // Audio failure never disrupts gameplay
    }
  }

  /** Strictly neutral transition chime — safe for shared display and night turns */
  public playNeutralTransition(): void {
    this.playTone(196, 1.4, 0.04, 'sine');
    setTimeout(() => this.playTone(293.66, 1.8, 0.025, 'triangle'), 180);
  }

  public playPauseCue(): void {
    this.playTone(261.63, 0.9, 0.04, 'sine');
    setTimeout(() => this.playTone(220, 1.2, 0.035, 'sine'), 140);
  }

  public playRevealChord(): void {
    this.playTone(146.83, 1.9, 0.045, 'triangle');
    this.playTone(220, 1.9, 0.03, 'sine');
    setTimeout(() => this.playTone(261.63, 1.8, 0.025, 'sine'), 120);
  }

  public playExecutionImpact(): void {
    this.playTone(92, 0.85, 0.06, 'triangle');
    this.playTone(65.41, 1.1, 0.04, 'sine');
  }

  public playTick(): void {
    this.playTone(880, 0.05, 0.015, 'sine');
  }

  public playCardFlip(): void {
    this.playTone(320, 0.14, 0.025, 'triangle');
  }
}

export const audioEngine = new AfterHoursAudioEngine();
