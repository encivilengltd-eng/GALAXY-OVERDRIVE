class SoundEngine {
  private ctx: AudioContext | null = null;
  public muted = false;

  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
  }

  private playOsc(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    delay = 0
  ): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freqStart), now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.01);
  }

  private playNoise(duration: number, filterFreq: number, volume: number, delay = 0): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime + delay;
    const bufSize = Math.max(1, Math.floor(this.ctx.sampleRate * duration));
    const buffer = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufSize, 1.7);
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(filterFreq, now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(80, filterFreq * 0.25), now + duration);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(now);
  }

  public shoot(variant: 'vanguard' | 'phantom' | 'aegis' | 'solaris' | 'tempest' | 'valkyrie', overdrive = false): void {
    if (variant === 'phantom') {
      this.playOsc(overdrive ? 1240 : 980, 240, 0.075, 'sawtooth', 0.045);
    } else if (variant === 'aegis') {
      this.playOsc(overdrive ? 520 : 420, 110, 0.1, 'triangle', 0.07);
    } else if (variant === 'solaris') {
      this.playOsc(overdrive ? 960 : 760, 300, 0.085, 'sine', 0.055);
    } else if (variant === 'tempest') {
      this.playOsc(overdrive ? 610 : 480, 140, 0.09, 'sawtooth', 0.05);
    } else if (variant === 'valkyrie') {
      this.playOsc(overdrive ? 1120 : 880, 360, 0.06, 'triangle', 0.045);
    } else {
      this.playOsc(overdrive ? 880 : 680, 190, 0.075, 'triangle', 0.055);
    }
  }

  public missile(): void {
    this.playOsc(320, 740, 0.14, 'sawtooth', 0.04);
    this.playNoise(0.12, 1600, 0.035);
  }

  public hitTick(): void {
    this.playOsc(1200, 520, 0.03, 'square', 0.025);
  }

  public explosion(size: 'small' | 'medium' | 'boss'): void {
    if (size === 'boss') {
      this.playNoise(0.75, 420, 0.28);
      this.playOsc(130, 28, 0.65, 'sine', 0.22);
      this.playNoise(0.45, 780, 0.16, 0.12);
    } else if (size === 'medium') {
      this.playNoise(0.32, 620, 0.17);
      this.playOsc(150, 40, 0.24, 'sine', 0.12);
    } else {
      this.playNoise(0.16, 860, 0.1);
      this.playOsc(200, 65, 0.12, 'triangle', 0.06);
    }
  }

  public dash(): void {
    this.playOsc(240, 960, 0.14, 'sine', 0.07);
    this.playNoise(0.12, 2200, 0.04);
  }

  public novaPulse(): void {
    this.playOsc(110, 480, 0.28, 'sawtooth', 0.1);
    this.playOsc(220, 38, 0.55, 'sine', 0.22);
    this.playNoise(0.42, 1400, 0.14);
  }

  public playerHit(shielded: boolean): void {
    if (shielded) {
      this.playOsc(540, 190, 0.18, 'sine', 0.12);
      this.playOsc(760, 320, 0.14, 'triangle', 0.07);
    } else {
      this.playOsc(190, 48, 0.24, 'sawtooth', 0.15);
      this.playNoise(0.2, 550, 0.13);
    }
  }

  public powerup(): void {
    this.playOsc(440, 660, 0.11, 'sine', 0.08);
    this.playOsc(660, 990, 0.16, 'sine', 0.08, 0.075);
  }

  public chargeTick(pitchOffset = 0): void {
    this.playOsc(380 + pitchOffset, 560 + pitchOffset, 0.09, 'sine', 0.045);
  }

  public chargeComplete(): void {
    this.playOsc(523.25, 783.99, 0.14, 'sine', 0.085, 0);
    this.playOsc(783.99, 1046.5, 0.2, 'triangle', 0.085, 0.09);
  }

  public credit(): void {
    this.playOsc(880, 1320, 0.065, 'sine', 0.045);
  }

  public bossWarning(): void {
    this.playOsc(210, 145, 0.24, 'sawtooth', 0.075, 0);
    this.playOsc(210, 145, 0.24, 'sawtooth', 0.075, 0.28);
    this.playOsc(210, 135, 0.32, 'sawtooth', 0.085, 0.56);
  }

  public specialTelegraph(): void {
    this.playOsc(340, 620, 0.18, 'triangle', 0.06, 0);
    this.playOsc(460, 820, 0.16, 'sine', 0.055, 0.16);
  }

  public laserBeam(): void {
    this.playOsc(160, 72, 0.42, 'sawtooth', 0.11, 0);
    this.playNoise(0.38, 1200, 0.11, 0);
  }

  public cryoBurst(): void {
    this.playOsc(980, 320, 0.22, 'sine', 0.08, 0);
    this.playNoise(0.18, 2600, 0.06, 0.04);
  }

  public mineDeploy(): void {
    this.playOsc(260, 170, 0.12, 'square', 0.05, 0);
  }

  public waveClear(): void {
    this.playOsc(392, 392, 0.14, 'triangle', 0.07, 0);
    this.playOsc(523.25, 523.25, 0.14, 'triangle', 0.07, 0.1);
    this.playOsc(659.25, 659.25, 0.22, 'triangle', 0.08, 0.2);
  }

  public uiClick(): void {
    this.playOsc(620, 440, 0.045, 'triangle', 0.04);
  }

  public purchase(): void {
    this.playOsc(523.25, 783.99, 0.12, 'triangle', 0.08, 0);
    this.playOsc(783.99, 1046.5, 0.18, 'sine', 0.08, 0.08);
  }

  public launchBoost(): void {
    this.playOsc(95, 420, 0.42, 'sawtooth', 0.075, 0);
    this.playOsc(180, 920, 0.36, 'triangle', 0.08, 0.08);
    this.playNoise(0.38, 1900, 0.11, 0.04);
  }
}

export const soundEngine = new SoundEngine();
