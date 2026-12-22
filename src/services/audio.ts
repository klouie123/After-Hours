/**
 * Procedural Web Audio API noir sound engine.
 * Privacy guarantee: Night cues are strictly neutral — NEVER role-specific.
 */
class AfterHoursAudioEngine {
  private ctx: AudioContext | null = null;
  private ambientGain: GainNode | null = null;
  private ambientSource: AudioBufferSourceNode | null = null;
  private ambientOsc: OscillatorNode | null = null;
  private muted = false;
  private sfxEnabled = true;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ambientGain && this.ctx) {
      this.ambientGain.gain.setTargetAtTime(muted ? 0 : 0.06, this.ctx.currentTime, 0.35);
    }
  }

  public setSfxEnabled(enabled: boolean): void {
    this.sfxEnabled = enabled;
  }

  public startAmbience(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || this.ambientGain) return;

    const gain = ctx.createGain();
    gain.gain.value = 0.0;
    gain.connect(ctx.destination);
    this.ambientGain = gain;

    // Subtle low noir room drone
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = 55;
    const oscFilter = ctx.createBiquadFilter();
    oscFilter.type = 'lowpass';
    oscFilter.frequency.value = 110;
    const oscGain = ctx.createGain();
    oscGain.gain.value = 0.35;
    osc.connect(oscFilter);
    oscFilter.connect(oscGain);
    oscGain.connect(gain);
    osc.start();
    this.ambientOsc = osc;

    // Soft filtered wind noise bed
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
    filter.frequency.value = 260;
    filter.Q.value = 0.6;
    noise.connect(filter);
    filter.connect(gain);
    noise.start();
    this.ambientSource = noise;

    gain.gain.setTargetAtTime(0.06, ctx.currentTime, 1.2);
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
  }

  private playTone(freq: number, duration: number, volume = 0.05, type: OscillatorType = 'sine'): void {
    if (this.muted || !this.sfxEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(volume, ctx.currentTime + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + duration + 0.05);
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

  public playTick(): void {
    this.playTone(880, 0.05, 0.015, 'sine');
  }

  public playCardFlip(): void {
    this.playTone(320, 0.14, 0.025, 'triangle');
  }
}

export const audioEngine = new AfterHoursAudioEngine();
