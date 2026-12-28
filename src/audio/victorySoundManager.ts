/**
 * VictorySoundManager — Synchronized 6-Sound Cinematic Victory Audio + Music Engine
 *
 * Implements all 6 required victory sounds using 100% original procedural Web Audio
 * synthesis (zero external file dependencies, instant offline playback):
 *  1. Card Rising       (0.3–0.5s soft magical whoosh)
 *  2. Energy Buildup    (0.5–0.8s rising electronic swell)
 *  3. Golden Explosion  (deep cinematic impact + low-frequency sub-bass drop)
 *  4. Victory Text      (1–2s triumphant musical sting)
 *  5. Crown Appearing   (royal bell / elegant chime — Level 3 only)
 *  6. Fireworks         (short sparkling burst crackles — Level 3)
 *
 * Includes separate SFX and Music controls, browser autoplay compliance, master
 * dynamics compression to prevent overlapping volume spikes, duplicate-cue guard,
 * and full cleanup of active nodes/timers.
 */

export interface AudioSettings {
  masterMuted: boolean;
  sfxEnabled: boolean;
  sfxVolume: number; // 0..1
  musicEnabled: boolean;
  musicVolume: number; // 0..1
}

type AudioListener = (settings: AudioSettings) => void;

class VictorySoundManager {
  private ctx: AudioContext | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;

  private settings: AudioSettings = {
    masterMuted: false,
    sfxEnabled: true,
    sfxVolume: 0.85,
    musicEnabled: false, // Off until user enables (strictly respects browser autoplay)
    musicVolume: 0.32,
  };

  private userUnlocked = false;
  private listeners = new Set<AudioListener>();
  private activeNodes = new Set<AudioScheduledSourceNode>();
  private scheduledTimers: number[] = [];
  private playedCueKeys = new Set<string>();

  // Ambient casino lounge music scheduler
  private musicTimer: number | null = null;
  private musicStep = 0;

  constructor() {
    if (typeof window !== 'undefined') {
      const unlock = () => {
        this.userUnlocked = true;
        if (this.ctx && this.ctx.state === 'suspended') {
          void this.ctx.resume();
        }
        if (this.settings.musicEnabled && !this.settings.masterMuted) {
          this.startMusicLoop();
        }
      };
      window.addEventListener('pointerdown', unlock, { passive: true });
      window.addEventListener('keydown', unlock, { passive: true });
    }
  }

  public getSettings(): AudioSettings {
    return { ...this.settings };
  }

  public subscribe(listener: AudioListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitSettings(): void {
    const snap = this.getSettings();
    this.listeners.forEach((fn) => fn(snap));
  }

  private ensureGraph(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.userUnlocked) return null;

    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -14;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 6;
      this.compressor.attack.value = 0.005;
      this.compressor.release.value = 0.16;
      this.compressor.connect(this.ctx.destination);

      this.sfxBus = this.ctx.createGain();
      this.sfxBus.connect(this.compressor);

      this.musicBus = this.ctx.createGain();
      this.musicBus.connect(this.compressor);

      this.applyBusGains();
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }

    return this.ctx;
  }

  private applyBusGains(): void {
    if (!this.ctx || !this.sfxBus || !this.musicBus) return;
    const now = this.ctx.currentTime;
    const sfxTarget =
      this.settings.masterMuted || !this.settings.sfxEnabled
        ? 0
        : this.settings.sfxVolume;
    const musicTarget =
      this.settings.masterMuted || !this.settings.musicEnabled
        ? 0
        : this.settings.musicVolume;

    this.sfxBus.gain.setTargetAtTime(sfxTarget, now, 0.02);
    this.musicBus.gain.setTargetAtTime(musicTarget, now, 0.08);
  }

  public markUserGesture(): void {
    this.userUnlocked = true;
  }

  public setMasterMuted(muted: boolean): void {
    this.settings.masterMuted = muted;
    this.applyBusGains();
    if (muted) {
      this.stopCelebrationAudio();
      this.stopMusicLoop();
    } else if (this.settings.musicEnabled) {
      this.startMusicLoop();
    }
    this.emitSettings();
  }

  public setSfxEnabled(enabled: boolean): void {
    this.userUnlocked = true;
    this.settings.sfxEnabled = enabled;
    this.applyBusGains();
    if (!enabled) {
      this.stopCelebrationAudio();
    }
    this.emitSettings();
  }

  public setSfxVolume(volume: number): void {
    this.userUnlocked = true;
    this.settings.sfxVolume = Math.max(0, Math.min(1, volume));
    this.applyBusGains();
    this.emitSettings();
  }

  public setMusicEnabled(enabled: boolean): void {
    this.userUnlocked = true;
    this.settings.musicEnabled = enabled;
    this.applyBusGains();
    if (enabled && !this.settings.masterMuted) {
      this.startMusicLoop();
    } else {
      this.stopMusicLoop();
    }
    this.emitSettings();
  }

  public setMusicVolume(volume: number): void {
    this.userUnlocked = true;
    this.settings.musicVolume = Math.max(0, Math.min(1, volume));
    this.applyBusGains();
    this.emitSettings();
  }

  private canPlaySfx(): AudioContext | null {
    if (this.settings.masterMuted || !this.settings.sfxEnabled) return null;
    if (this.settings.sfxVolume <= 0.001) return null;
    return this.ensureGraph();
  }

  private trackNode<T extends AudioScheduledSourceNode>(node: T): T {
    this.activeNodes.add(node);
    node.onended = () => {
      this.activeNodes.delete(node);
      try {
        node.disconnect();
      } catch {
        // Ignore already disconnected node
      }
    };
    return node;
  }

  /**
   * Stops any in-flight celebration timers & audio nodes cleanly (on Skip/Continue/unmount).
   */
  public stopCelebrationAudio(): void {
    for (const id of this.scheduledTimers) {
      window.clearTimeout(id);
    }
    this.scheduledTimers = [];

    this.activeNodes.forEach((node) => {
      try {
        node.stop();
      } catch {
        // Node may already have stopped
      }
      try {
        node.disconnect();
      } catch {
        // Ignore
      }
    });
    this.activeNodes.clear();
  }

  public resetSessionCues(): void {
    this.playedCueKeys.clear();
  }

  /**
   * Schedules a named celebration sound cue while preventing duplicate playback
   * for the same celebration session.
   */
  public scheduleCue(
    cueKey: string,
    delayMs: number,
    playFn: () => void
  ): void {
    if (this.playedCueKeys.has(cueKey)) return;
    const id = window.setTimeout(() => {
      if (this.playedCueKeys.has(cueKey)) return;
      this.playedCueKeys.add(cueKey);
      playFn();
    }, Math.max(0, delayMs));
    this.scheduledTimers.push(id);
  }

  // =========================================================================
  // SOUND 1: CARD RISING (~0.42s soft magical whoosh)
  // =========================================================================
  public playCardRising(): void {
    const ctx = this.canPlaySfx();
    if (!ctx || !this.sfxBus) return;
    const now = ctx.currentTime;
    const dur = 0.42;

    // Silky upward filtered air sweep
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      const t = i / data.length;
      const env = Math.sin(t * Math.PI) * Math.pow(1 - t, 0.55);
      data[i] = (Math.random() * 2 - 1) * env;
    }
    const noise = this.trackNode(ctx.createBufferSource());
    noise.buffer = buf;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 3.2;
    filter.frequency.setValueAtTime(340, now);
    filter.frequency.exponentialRampToValueAtTime(1650, now + dur);

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.18, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.sfxBus);
    noise.start(now);
    noise.stop(now + dur + 0.02);

    // Subtle magical shimmer arpeggio
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      const osc = this.trackNode(ctx.createOscillator());
      const g = ctx.createGain();
      const t = now + i * 0.065;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.055, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc.connect(g);
      g.connect(this.sfxBus!);
      osc.start(t);
      osc.stop(t + 0.24);
    });
  }

  // =========================================================================
  // SOUND 2: ENERGY BUILDUP (~0.68s rising electronic energy swell)
  // =========================================================================
  public playEnergyBuildup(): void {
    const ctx = this.canPlaySfx();
    if (!ctx || !this.sfxBus) return;
    const now = ctx.currentTime;
    const dur = 0.68;

    const osc1 = this.trackNode(ctx.createOscillator());
    const osc2 = this.trackNode(ctx.createOscillator());
    const lfo = this.trackNode(ctx.createOscillator());
    const lfoGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc1.type = 'sawtooth';
    osc2.type = 'triangle';
    osc1.frequency.setValueAtTime(165, now);
    osc1.frequency.exponentialRampToValueAtTime(740, now + dur);
    osc2.frequency.setValueAtTime(247, now);
    osc2.frequency.exponentialRampToValueAtTime(1110, now + dur);

    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(9, now);
    lfo.frequency.linearRampToValueAtTime(24, now + dur);
    lfoGain.gain.setValueAtTime(18, now);
    lfo.connect(lfoGain);
    lfoGain.connect(osc1.frequency);

    filter.type = 'lowpass';
    filter.Q.value = 4.5;
    filter.frequency.setValueAtTime(320, now);
    filter.frequency.exponentialRampToValueAtTime(3400, now + dur);

    gain.gain.setValueAtTime(0.01, now);
    gain.gain.exponentialRampToValueAtTime(0.18, now + dur * 0.9);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur + 0.04);

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxBus);

    osc1.start(now);
    osc2.start(now);
    lfo.start(now);
    osc1.stop(now + dur + 0.05);
    osc2.stop(now + dur + 0.05);
    lfo.stop(now + dur + 0.05);
  }

  // =========================================================================
  // SOUND 3: GOLDEN EXPLOSION (deep cinematic impact + low-frequency sub drop)
  // =========================================================================
  public playGoldenExplosion(): void {
    const ctx = this.canPlaySfx();
    if (!ctx || !this.sfxBus) return;
    const now = ctx.currentTime;

    // Deep sub-bass cinematic punch
    const sub = this.trackNode(ctx.createOscillator());
    const subGain = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(130, now);
    sub.frequency.exponentialRampToValueAtTime(36, now + 0.36);
    subGain.gain.setValueAtTime(0.42, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
    sub.connect(subGain);
    subGain.connect(this.sfxBus);
    sub.start(now);
    sub.stop(now + 0.5);

    // Golden shimmer burst noise
    const dur = 0.62;
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / data.length, 2.2);
    }
    const noise = this.trackNode(ctx.createBufferSource());
    noise.buffer = buf;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(3200, now);
    filter.frequency.exponentialRampToValueAtTime(240, now + dur);

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.28, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.sfxBus);
    noise.start(now);
    noise.stop(now + dur + 0.02);

    // Metallic golden bloom chord
    [261.63, 392.0, 523.25].forEach((freq) => {
      const osc = this.trackNode(ctx.createOscillator());
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      g.gain.setValueAtTime(0.09, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.58);
      osc.connect(g);
      g.connect(this.sfxBus!);
      osc.start(now);
      osc.stop(now + 0.6);
    });
  }

  // =========================================================================
  // SOUND 4: VICTORY TEXT (1.2–1.8s triumphant musical sting)
  // =========================================================================
  public playVictoryText(epic = false): void {
    const ctx = this.canPlaySfx();
    if (!ctx || !this.sfxBus) return;
    const now = ctx.currentTime;

    const notes = epic
      ? [
          { f: 523.25, t: 0, d: 0.22 }, // C5
          { f: 659.25, t: 0.12, d: 0.22 }, // E5
          { f: 783.99, t: 0.24, d: 0.26 }, // G5
          { f: 1046.5, t: 0.38, d: 1.25 }, // C6
          { f: 1318.5, t: 0.44, d: 1.18 }, // E6
          { f: 1567.98, t: 0.5, d: 1.12 }, // G6
        ]
      : [
          { f: 523.25, t: 0, d: 0.18 }, // C5
          { f: 659.25, t: 0.11, d: 0.18 }, // E5
          { f: 783.99, t: 0.22, d: 0.22 }, // G5
          { f: 1046.5, t: 0.34, d: 0.92 }, // C6
        ];

    notes.forEach(({ f, t, d }) => {
      const start = now + t;
      const osc = this.trackNode(ctx.createOscillator());
      const sub = this.trackNode(ctx.createOscillator());
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      osc.type = 'sawtooth';
      sub.type = 'triangle';
      osc.frequency.setValueAtTime(f, start);
      sub.frequency.setValueAtTime(f * 0.5, start);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(2600, start);
      filter.frequency.exponentialRampToValueAtTime(1100, start + d);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(epic ? 0.11 : 0.095, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, start + d);

      osc.connect(filter);
      sub.connect(filter);
      filter.connect(gain);
      gain.connect(this.sfxBus!);

      osc.start(start);
      sub.start(start);
      osc.stop(start + d + 0.04);
      sub.stop(start + d + 0.04);
    });
  }

  // =========================================================================
  // SOUND 5: CROWN APPEARING (Royal bell / chime — Level 3 only)
  // =========================================================================
  public playCrownAppearing(): void {
    const ctx = this.canPlaySfx();
    if (!ctx || !this.sfxBus) return;
    const now = ctx.currentTime;

    // Regal bell partials (fundamental + metallic harmonics)
    const partials = [
      { freq: 880, gain: 0.14, dur: 1.05 },
      { freq: 1318.5, gain: 0.09, dur: 0.85 },
      { freq: 1760, gain: 0.075, dur: 0.72 },
      { freq: 2637, gain: 0.045, dur: 0.55 },
      { freq: 3520, gain: 0.03, dur: 0.38 },
    ];

    partials.forEach((p) => {
      const osc = this.trackNode(ctx.createOscillator());
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(p.freq, now);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(p.gain, now + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0008, now + p.dur);
      osc.connect(g);
      g.connect(this.sfxBus!);
      osc.start(now);
      osc.stop(now + p.dur + 0.03);
    });
  }

  // =========================================================================
  // SOUND 6: FIREWORKS (Short sparkling burst crackles — Level 3)
  // =========================================================================
  public playFireworks(): void {
    const ctx = this.canPlaySfx();
    if (!ctx || !this.sfxBus) return;
    const now = ctx.currentTime;

    // Crisp firework burst pop
    const pop = this.trackNode(ctx.createOscillator());
    const popGain = ctx.createGain();
    pop.type = 'triangle';
    pop.frequency.setValueAtTime(220, now);
    pop.frequency.exponentialRampToValueAtTime(68, now + 0.09);
    popGain.gain.setValueAtTime(0.22, now);
    popGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    pop.connect(popGain);
    popGain.connect(this.sfxBus);
    pop.start(now);
    pop.stop(now + 0.13);

    // High sparkling crackle cascade
    const dur = 0.34;
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      const t = i / data.length;
      const crackle = Math.random() > 0.86 ? 1 : 0.25;
      data[i] = (Math.random() * 2 - 1) * crackle * Math.pow(1 - t, 1.5);
    }
    const noise = this.trackNode(ctx.createBufferSource());
    noise.buffer = buf;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(2400, now);

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.2, now + 0.02);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    noise.connect(hp);
    hp.connect(nGain);
    nGain.connect(this.sfxBus);
    noise.start(now + 0.02);
    noise.stop(now + dur + 0.03);

    // Subtle sparkle ping
    [1975.5, 2637].forEach((freq, i) => {
      const s = this.trackNode(ctx.createOscillator());
      const sg = ctx.createGain();
      const st = now + 0.04 + i * 0.06;
      s.type = 'sine';
      s.frequency.setValueAtTime(freq, st);
      sg.gain.setValueAtTime(0.04, st);
      sg.gain.exponentialRampToValueAtTime(0.001, st + 0.14);
      s.connect(sg);
      sg.connect(this.sfxBus!);
      s.start(st);
      s.stop(st + 0.15);
    });
  }

  // =========================================================================
  // 2× WIN: GOD OF WEALTH (財神) — Gong + Festive Drum + Coin Shower
  // =========================================================================
  public playGodOfWealthIntro(roundKey: string): void {
    const playGongAndDrums = () => {
      const ctx = this.canPlaySfx();
      if (!ctx || !this.sfxBus) return;
      const now = ctx.currentTime;

      // 1. Resonant Traditional Brass Gong (inharmonic metallic shimmer + warm low body)
      const gongPartials = [
        { freq: 118, gain: 0.24, dur: 1.55, type: 'sine' as OscillatorType },
        { freq: 176, gain: 0.15, dur: 1.35, type: 'triangle' as OscillatorType },
        { freq: 294, gain: 0.1, dur: 1.15, type: 'sine' as OscillatorType },
        { freq: 421, gain: 0.075, dur: 0.95, type: 'sine' as OscillatorType },
        { freq: 638, gain: 0.05, dur: 0.72, type: 'sine' as OscillatorType },
        { freq: 912, gain: 0.032, dur: 0.52, type: 'sine' as OscillatorType },
      ];
      gongPartials.forEach((p) => {
        const osc = this.trackNode(ctx.createOscillator());
        const g = ctx.createGain();
        osc.type = p.type;
        osc.frequency.setValueAtTime(p.freq, now);
        osc.frequency.exponentialRampToValueAtTime(p.freq * 0.985, now + p.dur);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(p.gain, now + 0.018);
        g.gain.exponentialRampToValueAtTime(0.0008, now + p.dur);
        osc.connect(g);
        g.connect(this.sfxBus!);
        osc.start(now);
        osc.stop(now + p.dur + 0.04);
      });

      // Gong shimmer wash
      const shimmerDur = 0.85;
      const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * shimmerDur), ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        const t = i / data.length;
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 1.8);
      }
      const noise = this.trackNode(ctx.createBufferSource());
      noise.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1450, now);
      bp.Q.value = 1.6;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.16, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + shimmerDur);
      noise.connect(bp);
      bp.connect(ng);
      ng.connect(this.sfxBus);
      noise.start(now);
      noise.stop(now + shimmerDur + 0.02);

      // 2. Festive Chinese Drum Pattern (boom — boom — boom-boom!)
      const drumHits = [0.06, 0.34, 0.56, 0.72, 0.94];
      drumHits.forEach((offset, idx) => {
        const t = now + offset;
        const osc = this.trackNode(ctx.createOscillator());
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(idx === 4 ? 148 : 132, t);
        osc.frequency.exponentialRampToValueAtTime(48, t + 0.16);
        g.gain.setValueAtTime(idx === 4 ? 0.34 : 0.25, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
        osc.connect(g);
        g.connect(this.sfxBus!);
        osc.start(t);
        osc.stop(t + 0.22);
      });
    };

    const playCoinShower = () => {
      const ctx = this.canPlaySfx();
      if (!ctx || !this.sfxBus) return;
      const now = ctx.currentTime;
      const coinFreqs = [2349, 2793, 3136, 3520, 4186, 3136, 3951, 4698, 3520, 4186, 5274, 3951];
      coinFreqs.forEach((freq, i) => {
        const t = now + i * 0.072;
        const osc = this.trackNode(ctx.createOscillator());
        const harm = this.trackNode(ctx.createOscillator());
        const g = ctx.createGain();
        osc.type = 'sine';
        harm.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t);
        harm.frequency.setValueAtTime(freq * 1.498, t);
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.068, t + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0008, t + 0.19);
        osc.connect(g);
        harm.connect(g);
        g.connect(this.sfxBus!);
        osc.start(t);
        harm.start(t);
        osc.stop(t + 0.21);
        harm.stop(t + 0.21);
      });
    };

    this.scheduleCue(`${roundKey}:caishen:gong`, 20, playGongAndDrums);
    this.scheduleCue(`${roundKey}:caishen:coins`, 320, playCoinShower);
  }

  // =========================================================================
  // 3× WIN: GOD OF GAMBLERS (賭神) — Orchestral Hit + Card Whoosh + Coin Explosion
  // =========================================================================
  public playGodOfGamblersIntro(roundKey: string): void {
    const playOrchestralHit = () => {
      const ctx = this.canPlaySfx();
      if (!ctx || !this.sfxBus) return;
      const now = ctx.currentTime;

      // Sub-bass timpani slam
      const sub = this.trackNode(ctx.createOscillator());
      const subG = ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(110, now);
      sub.frequency.exponentialRampToValueAtTime(34, now + 0.55);
      subG.gain.setValueAtTime(0.42, now);
      subG.gain.exponentialRampToValueAtTime(0.001, now + 0.72);
      sub.connect(subG);
      subG.connect(this.sfxBus);
      sub.start(now);
      sub.stop(now + 0.75);

      // Cinematic brass & strings dramatic chord (D minor / heroic fifths)
      const chord = [146.83, 220.0, 293.66, 349.23, 440.0, 587.33];
      chord.forEach((freq) => {
        const osc = this.trackNode(ctx.createOscillator());
        const filt = ctx.createBiquadFilter();
        const g = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, now);
        filt.type = 'lowpass';
        filt.frequency.setValueAtTime(2800, now);
        filt.frequency.exponentialRampToValueAtTime(750, now + 0.85);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.075, now + 0.025);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.92);
        osc.connect(filt);
        filt.connect(g);
        g.connect(this.sfxBus!);
        osc.start(now);
        osc.stop(now + 0.95);
      });
    };

    const playCardWhoosh = () => {
      const ctx = this.canPlaySfx();
      if (!ctx || !this.sfxBus) return;
      const now = ctx.currentTime;
      const dur = 0.54;

      const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        const t = i / data.length;
        const flutter = 0.65 + 0.35 * Math.sin(t * Math.PI * 14);
        data[i] = (Math.random() * 2 - 1) * Math.sin(t * Math.PI) * flutter;
      }
      const noise = this.trackNode(ctx.createBufferSource());
      noise.buffer = buf;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 2.6;
      bp.frequency.setValueAtTime(420, now);
      bp.frequency.exponentialRampToValueAtTime(2800, now + dur * 0.72);
      bp.frequency.exponentialRampToValueAtTime(900, now + dur);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.01, now);
      g.gain.linearRampToValueAtTime(0.28, now + dur * 0.55);
      g.gain.exponentialRampToValueAtTime(0.001, now + dur);

      noise.connect(bp);
      bp.connect(g);
      g.connect(this.sfxBus);
      noise.start(now);
      noise.stop(now + dur + 0.02);
    };

    const playCoinExplosion = () => {
      this.playGoldenExplosion();
      const ctx = this.canPlaySfx();
      if (!ctx || !this.sfxBus) return;
      const now = ctx.currentTime;
      const freqs = [2637, 3136, 3520, 4186, 4698, 5274, 3951, 3136, 4698, 5587, 4186, 3520, 5274, 6272];
      freqs.forEach((f, idx) => {
        const t = now + 0.03 + idx * 0.055;
        const osc = this.trackNode(ctx.createOscillator());
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, t);
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.075, t + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0008, t + 0.22);
        osc.connect(g);
        g.connect(this.sfxBus!);
        osc.start(t);
        osc.stop(t + 0.24);
      });
    };

    this.scheduleCue(`${roundKey}:dushen:orch`, 20, playOrchestralHit);
    this.scheduleCue(`${roundKey}:dushen:whoosh`, 460, playCardWhoosh);
    this.scheduleCue(`${roundKey}:dushen:explosion`, 1040, playCoinExplosion);
  }

  // =========================================================================
  // BANKER 2×/3× LOSS: Low Dramatic Drum (No Character Celebration)
  // =========================================================================
  public playBankerMultiplierLossDrum(): void {
    const ctx = this.canPlaySfx();
    if (!ctx || !this.sfxBus) return;
    const now = ctx.currentTime;

    // Deep low drum thud
    const drum = this.trackNode(ctx.createOscillator());
    const drumGain = ctx.createGain();
    drum.type = 'sine';
    drum.frequency.setValueAtTime(92, now);
    drum.frequency.exponentialRampToValueAtTime(36, now + 0.48);
    drumGain.gain.setValueAtTime(0.38, now);
    drumGain.gain.exponentialRampToValueAtTime(0.001, now + 0.68);
    drum.connect(drumGain);
    drumGain.connect(this.sfxBus);
    drum.start(now);
    drum.stop(now + 0.7);

    // Subtle dark low-pass skin thump
    const dur = 0.22;
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / data.length, 2.6);
    }
    const noise = this.trackNode(ctx.createBufferSource());
    noise.buffer = buf;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(220, now);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.18, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + dur);
    noise.connect(lp);
    lp.connect(ng);
    ng.connect(this.sfxBus);
    noise.start(now);
    noise.stop(now + dur + 0.02);
  }

  // =========================================================================
  // OPTIONAL AMBIENT CASINO LOUNGE MUSIC (Independent Music Toggle + Volume)
  // =========================================================================
  private startMusicLoop(): void {
    if (this.musicTimer !== null) return;
    if (!this.userUnlocked || this.settings.masterMuted || !this.settings.musicEnabled) {
      return;
    }

    const chords = [
      [261.63, 329.63, 392.0, 493.88], // Cmaj7
      [220.0, 261.63, 329.63, 392.0], // Am7
      [174.61, 220.0, 261.63, 329.63], // Fmaj7
      [196.0, 246.94, 293.66, 349.23], // G7
    ];

    const playPadBar = () => {
      const ctx = this.ensureGraph();
      if (!ctx || !this.musicBus || !this.settings.musicEnabled || this.settings.masterMuted) {
        return;
      }
      const now = ctx.currentTime;
      const chord = chords[this.musicStep % chords.length];
      this.musicStep += 1;

      chord.forEach((freq) => {
        const osc = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now);
        filter.type = 'lowpass';
        filter.frequency.value = 720;

        gain.gain.setValueAtTime(0.0005, now);
        gain.gain.linearRampToValueAtTime(0.045, now + 0.6);
        gain.gain.exponentialRampToValueAtTime(0.0008, now + 2.75);

        osc.connect(filter);
        filter.connect(gain);
        gain.connect(this.musicBus!);
        osc.start(now);
        osc.stop(now + 2.8);
      });
    };

    playPadBar();
    this.musicTimer = window.setInterval(playPadBar, 2800);
  }

  private stopMusicLoop(): void {
    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }
}

export const victorySoundManager = new VictorySoundManager();
