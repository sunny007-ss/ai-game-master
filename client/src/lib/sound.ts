const MUTE_STORAGE_KEY = "ai-game-master-muted";

class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private muted = false;
  private lastFootstepMs = 0;

  constructor() {
    if (typeof window !== "undefined") {
      try {
        this.muted = window.localStorage.getItem(MUTE_STORAGE_KEY) === "true";
      } catch {
        this.muted = false;
      }
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(nextMuted: boolean): void {
    this.muted = nextMuted;
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(MUTE_STORAGE_KEY, String(nextMuted));
      } catch {
        // Ignore storage errors
      }
    }
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        nextMuted ? 0 : 0.35,
        this.ctx.currentTime,
        0.02
      );
    }
  }

  public unlock(): void {
    if (typeof window === "undefined") return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.35;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
  }

  private getReady(): { ctx: AudioContext; out: GainNode } | null {
    if (this.muted) return null;
    if (!this.ctx || !this.masterGain) {
      this.unlock();
    }
    if (!this.ctx || !this.masterGain || this.ctx.state !== "running") {
      return null;
    }
    return { ctx: this.ctx, out: this.masterGain };
  }

  /** Soft filtered stone-tile footstep, rate-limited so movement sounds natural. */
  public playFootstep(): void {
    const nowMs = performance.now();
    if (nowMs - this.lastFootstepMs < 270) return;

    const ready = this.getReady();
    if (!ready) return;
    this.lastFootstepMs = nowMs;

    const { ctx, out } = ready;
    const t = ctx.currentTime;

    // Short filtered noise burst for shoe scuff
    const bufferSize = Math.floor(ctx.sampleRate * 0.045);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i += 1) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 260 + Math.random() * 140;
    filter.Q.value = 1.6;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.18, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.05);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    noise.start(t);
    noise.stop(t + 0.055);
  }

  /** Subtle retro blip when opening or submitting an interaction. */
  public playInteract(): void {
    const ready = this.getReady();
    if (!ready) return;

    const { ctx, out } = ready;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(440, t);
    osc.frequency.exponentialRampToValueAtTime(660, t + 0.07);

    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.22, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.12);

    osc.connect(gain);
    gain.connect(out);
    osc.start(t);
    osc.stop(t + 0.13);
  }

  /** Crystalline ascending chime when a new item/clue is unlocked. */
  public playItemFound(): void {
    const ready = this.getReady();
    if (!ready) return;

    const { ctx, out } = ready;
    const t = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5]; // C5, E5, G5, C6

    notes.forEach((freq, idx) => {
      const start = t + idx * 0.075;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.2, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.38);

      osc.connect(gain);
      gain.connect(out);
      osc.start(start);
      osc.stop(start + 0.4);
    });
  }

  /** Heavy latch release + warm chord when the Exit Door unlocks. */
  public playDoorUnlocked(): void {
    const ready = this.getReady();
    if (!ready) return;

    const { ctx, out } = ready;
    const t = ctx.currentTime;

    // Low mechanical slide/unlock sweep
    const low = ctx.createOscillator();
    const lowGain = ctx.createGain();
    low.type = "sawtooth";
    low.frequency.setValueAtTime(95, t);
    low.frequency.exponentialRampToValueAtTime(190, t + 0.28);

    const lowFilter = ctx.createBiquadFilter();
    lowFilter.type = "lowpass";
    lowFilter.frequency.value = 420;

    lowGain.gain.setValueAtTime(0.001, t);
    lowGain.gain.linearRampToValueAtTime(0.18, t + 0.03);
    lowGain.gain.exponentialRampToValueAtTime(0.001, t + 0.38);

    low.connect(lowFilter);
    lowFilter.connect(lowGain);
    lowGain.connect(out);
    low.start(t);
    low.stop(t + 0.4);

    // Warm celebratory major chord
    const chord = [261.63, 329.63, 392.0, 523.25, 659.25];
    chord.forEach((freq, idx) => {
      const start = t + 0.14 + idx * 0.045;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.16, start + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.95);

      osc.connect(gain);
      gain.connect(out);
      osc.start(start);
      osc.stop(start + 1.0);
    });
  }

  /** Soft atmospheric shimmer when a fresh mystery is generated. */
  public playNewMystery(): void {
    const ready = this.getReady();
    if (!ready) return;

    const { ctx, out } = ready;
    const t = ctx.currentTime;
    const notes = [392.0, 466.16, 587.33]; // G4, Bb4, D5 (mysterious minor)

    notes.forEach((freq, idx) => {
      const start = t + idx * 0.09;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.14, start + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.55);

      osc.connect(gain);
      gain.connect(out);
      osc.start(start);
      osc.stop(start + 0.58);
    });
  }
}

export const soundEngine = new SoundEngine();
