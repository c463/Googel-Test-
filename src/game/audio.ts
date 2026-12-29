/**
 * Procedural Web Audio synthesizer for aircraft engine, airflow, stall horn,
 * landing gear, flaps, touchdown chirp, and checkpoint chime. Zero external files.
 */
export class FlightAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private muted = false;
  private stallCooldown = 0;
  private initialized = false;
  private voiceCooldowns = new Map<string, number>();

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.4, this.ctx.currentTime, 0.05);
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public unlock(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.4;
      this.masterGain.connect(this.ctx.destination);

      // Engine harmonic synth
      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0.0;
      const engineFilter = this.ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 340;
      this.engineGain.connect(engineFilter);
      engineFilter.connect(this.masterGain);

      this.engineOsc1 = this.ctx.createOscillator();
      this.engineOsc1.type = 'sawtooth';
      this.engineOsc1.frequency.value = 55;
      this.engineOsc1.connect(this.engineGain);
      this.engineOsc1.start();

      this.engineOsc2 = this.ctx.createOscillator();
      this.engineOsc2.type = 'triangle';
      this.engineOsc2.frequency.value = 110;
      const osc2Gain = this.ctx.createGain();
      osc2Gain.gain.value = 0.5;
      this.engineOsc2.connect(osc2Gain);
      osc2Gain.connect(this.engineGain);
      this.engineOsc2.start();

      // White noise buffer for airflow / jet hiss
      const bufSize = this.ctx.sampleRate * 2;
      const noiseBuf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      const noiseSrc = this.ctx.createBufferSource();
      noiseSrc.buffer = noiseBuf;
      noiseSrc.loop = true;

      this.windFilter = this.ctx.createBiquadFilter();
      this.windFilter.type = 'bandpass';
      this.windFilter.frequency.value = 450;
      this.windFilter.Q.value = 0.8;

      this.windGain = this.ctx.createGain();
      this.windGain.gain.value = 0;

      noiseSrc.connect(this.windFilter);
      this.windFilter.connect(this.windGain);
      this.windGain.connect(this.masterGain);
      noiseSrc.start();

      this.initialized = true;
    } catch {
      // Audio unavailable (e.g. restricted headless browser)
    }
  }

  public updateContinuous(
    rpm: number,
    iasMs: number,
    stallWarning: boolean,
    isJet: boolean,
    active: boolean,
    dt: number
  ): void {
    if (!this.ctx || !this.engineGain || !this.engineOsc1 || !this.engineOsc2 || !this.windGain || !this.windFilter) {
      return;
    }
    const now = this.ctx.currentTime;
    if (!active || this.muted) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      this.windGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }

    const baseFreq = isJet ? 120 + rpm * 240 : 42 + rpm * 95;
    this.engineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.05);
    this.engineOsc2.frequency.setTargetAtTime(isJet ? baseFreq * 1.5 : baseFreq * 2.0, now, 0.05);
    this.engineGain.gain.setTargetAtTime(isJet ? 0.05 + rpm * 0.08 : 0.06 + rpm * 0.14, now, 0.06);

    const windVol = Math.min(0.28, (iasMs / 95) * (isJet ? 0.26 : 0.14) + (isJet ? rpm * 0.1 : 0));
    this.windFilter.frequency.setTargetAtTime(280 + iasMs * 9, now, 0.06);
    this.windGain.gain.setTargetAtTime(windVol, now, 0.08);

    if (stallWarning) {
      this.stallCooldown -= dt;
      if (this.stallCooldown <= 0) {
        this.playTone(960, 0.14, 'square', 0.14);
        this.stallCooldown = 0.34;
      }
    } else {
      this.stallCooldown = 0;
    }
  }

  public playTone(
    freq: number,
    duration: number,
    type: OscillatorType = 'sine',
    volume = 0.18,
    endFreq?: number
  ): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }
    g.gain.setValueAtTime(volume, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public playCheckpoint(): void {
    this.playTone(587.33, 0.14, 'triangle', 0.2);
    setTimeout(() => this.playTone(880, 0.22, 'triangle', 0.22), 90);
  }

  public playGearToggle(down: boolean): void {
    this.playTone(down ? 160 : 120, 0.26, 'sawtooth', 0.14, down ? 85 : 210);
  }

  public playFlap(): void {
    this.playTone(300, 0.16, 'sine', 0.1, 360);
  }

  public playTouchdown(intensity: number): void {
    const vol = Math.min(0.32, 0.12 + intensity * 0.03);
    this.playTone(135, 0.12, 'sawtooth', vol, 48);
  }

  public playCrash(): void {
    this.playTone(120, 0.55, 'sawtooth', 0.35, 28);
    this.playTone(70, 0.65, 'square', 0.22, 22);
  }

  public playSabotageLaunch(): void {
    this.playTone(520, 0.09, 'square', 0.14, 240);
    setTimeout(() => this.playTone(780, 0.12, 'sawtooth', 0.12, 310), 75);
  }

  public playSabotageHit(): void {
    this.playTone(880, 0.16, 'square', 0.18, 420);
    setTimeout(() => this.playTone(660, 0.16, 'square', 0.18, 310), 150);
    setTimeout(() => this.playTone(990, 0.22, 'sawtooth', 0.16, 440), 300);
  }

  public playFlareDeploy(): void {
    this.playTone(180, 0.14, 'sawtooth', 0.2, 65);
    setTimeout(() => this.playTone(1200, 0.18, 'triangle', 0.12, 380), 40);
  }

  public playPoliceSiren(): void {
    this.playTone(670, 0.18, 'square', 0.14);
    setTimeout(() => this.playTone(910, 0.18, 'square', 0.14), 190);
  }

  public playShieldImpact(): void {
    this.playTone(340, 0.12, 'triangle', 0.22, 860);
    setTimeout(() => this.playTone(190, 0.16, 'sawtooth', 0.14, 95), 60);
  }

  public playViolationAlert(): void {
    this.playTone(440, 0.12, 'sawtooth', 0.2);
    setTimeout(() => this.playTone(330, 0.18, 'sawtooth', 0.2), 140);
  }

  public playClearanceChime(): void {
    this.playTone(660, 0.11, 'sine', 0.16);
    setTimeout(() => this.playTone(880, 0.15, 'sine', 0.18), 110);
  }

  /**
   * Spoken cockpit/GPWS/ATC callout using Web Speech API (respects mute and per-key cooldown).
   */
  public speakCallout(text: string, key: string, cooldownSec = 5.5, urgent = false): void {
    if (this.muted) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const now = performance.now();
    const last = this.voiceCooldowns.get(key) ?? 0;
    if (now - last < cooldownSec * 1000) return;
    this.voiceCooldowns.set(key, now);

    try {
      const synth = window.speechSynthesis;
      if (urgent) {
        synth.cancel();
      } else if (synth.speaking) {
        return;
      }
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'de-DE';
      utter.rate = urgent ? 1.15 : 1.04;
      utter.pitch = urgent ? 1.08 : 1.0;
      utter.volume = 0.85;
      synth.speak(utter);
    } catch {
      // ignore speech synthesis restrictions in headless browsers
    }
  }

  public dispose(): void {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
