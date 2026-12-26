import { victorySoundManager } from './victorySoundManager';

/**
 * Procedural Web Audio API sound effects for the casino card table.
 * Generates crisp card deals, shuffles, felt taps, and button clicks directly
 * in the browser with zero external audio file dependencies.
 */

class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (typeof window === 'undefined') return null;

    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }

    return this.ctx;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  /**
   * Short crisp paper-sliding flick when a card is dealt from the deck.
   */
  public playCardDeal(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const duration = 0.085;
    const bufferSize = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    for (let i = 0; i < bufferSize; i++) {
      const progress = i / bufferSize;
      const envelope = Math.sin(progress * Math.PI) * Math.pow(1 - progress, 1.4);
      data[i] = (Math.random() * 2 - 1) * envelope;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2400, now);
    filter.frequency.exponentialRampToValueAtTime(1100, now + duration);
    filter.Q.value = 1.4;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    noise.start(now);
    noise.stop(now + duration);
  }

  /**
   * Soft felt thump + paper snap when placing a card onto the table.
   */
  public playCardPlace(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;

    // Subtle low felt thump
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(155, now);
    osc.frequency.exponentialRampToValueAtTime(58, now + 0.075);

    oscGain.gain.setValueAtTime(0.14, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);

    osc.connect(oscGain);
    oscGain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.085);

    // Crisp card edge snap
    const snapDuration = 0.055;
    const bufferSize = Math.floor(ctx.sampleRate * snapDuration);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      const env = Math.pow(1 - i / bufferSize, 2.2);
      data[i] = (Math.random() * 2 - 1) * env;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 1500;

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.11, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + snapDuration);

    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + snapDuration);
  }

  /**
   * Crisp table slam ("甩牌") impact sound using Web Audio API.
   * `strong` adds extra low-end punch and shimmer for special hands / fast flicks.
   */
  public playCardSlam(strong = false): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;

    // Low felt thud
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(strong ? 150 : 125, now);
    osc.frequency.exponentialRampToValueAtTime(strong ? 36 : 44, now + (strong ? 0.14 : 0.1));

    oscGain.gain.setValueAtTime(strong ? 0.34 : 0.22, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + (strong ? 0.15 : 0.11));

    osc.connect(oscGain);
    oscGain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + (strong ? 0.16 : 0.12));

    // Crisp card slap noise burst
    const slapDur = strong ? 0.075 : 0.055;
    const bufferSize = Math.floor(ctx.sampleRate * slapDur);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      const env = Math.pow(1 - i / bufferSize, 2.4);
      data[i] = (Math.random() * 2 - 1) * env;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(strong ? 1900 : 1650, now);
    filter.Q.value = 1.1;

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(strong ? 0.28 : 0.18, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + slapDur);

    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + slapDur);

    // Subtle golden chime accent for dramatic slams
    if (strong) {
      const chime = ctx.createOscillator();
      const chimeGain = ctx.createGain();
      chime.type = 'triangle';
      chime.frequency.setValueAtTime(880, now + 0.015);
      chime.frequency.exponentialRampToValueAtTime(1320, now + 0.14);
      chimeGain.gain.setValueAtTime(0.07, now + 0.015);
      chimeGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      chime.connect(chimeGain);
      chimeGain.connect(ctx.destination);
      chime.start(now + 0.015);
      chime.stop(now + 0.19);
    }
  }

  private lastPeelGrainAt = 0;

  /**
   * Subtle paper/card-stock bending friction sound while peeling ("捽牌").
   * Volume and frequency scale smoothly with drag speed and peel progress.
   */
  public playCardPeelGrain(speedNormalized: number, progress: number): void {
    const perfNow = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (perfNow - this.lastPeelGrainAt < 55) return;
    this.lastPeelGrainAt = perfNow;

    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const clampedSpeed = Math.max(0.05, Math.min(1, speedNormalized));
    const clampedProg = Math.max(0, Math.min(1, progress));
    const dur = 0.048;
    const bufferSize = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    let last = 0;
    for (let i = 0; i < bufferSize; i++) {
      const t = i / bufferSize;
      const env = Math.sin(t * Math.PI);
      const white = Math.random() * 2 - 1;
      last = last * 0.55 + white * 0.45;
      data[i] = last * env;
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(950 + clampedProg * 1500 + clampedSpeed * 450, now);
    filter.Q.value = 1.6;

    const gain = ctx.createGain();
    const vol = 0.025 + clampedSpeed * 0.11;
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
    src.stop(now + dur + 0.01);
  }

  /**
   * Crisp card-stock flick/snap sound when a peeled card snaps fully open past 60%.
   */
  public playCardSnap(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const dur = 0.065;
    const bufferSize = Math.floor(ctx.sampleRate * dur);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      const env = Math.pow(1 - i / bufferSize, 3.2);
      data[i] = (Math.random() * 2 - 1) * env;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(2400, now);
    hp.Q.value = 0.9;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    noise.connect(hp);
    hp.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + dur + 0.01);

    const pop = ctx.createOscillator();
    const popGain = ctx.createGain();
    pop.type = 'triangle';
    pop.frequency.setValueAtTime(260, now);
    pop.frequency.exponentialRampToValueAtTime(95, now + 0.055);
    popGain.gain.setValueAtTime(0.14, now);
    popGain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    pop.connect(popGain);
    popGain.connect(ctx.destination);
    pop.start(now);
    pop.stop(now + 0.065);
  }

  /**
   * Soft papery pat when a partially peeled card (<60%) springs back face-down.
   */
  public playPeelSpringBack(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const dur = 0.09;
    const bufferSize = Math.floor(ctx.sampleRate * dur);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      const t = i / bufferSize;
      const env = Math.sin(t * Math.PI) * (1 - t * 0.5);
      data[i] = (Math.random() * 2 - 1) * env;
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(920, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(lp);
    lp.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
    src.stop(now + dur + 0.01);
  }

  /**
   * Rapid riffle-shuffle flutter played when starting or restarting a game.
   */
  public playShuffle(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const clicks = 8;
    for (let i = 0; i < clicks; i++) {
      const delayMs = i * 32;
      window.setTimeout(() => {
        if (!this.muted) {
          this.playShuffleTick(0.09 + (i / clicks) * 0.04);
        }
      }, delayMs);
    }
  }

  private playShuffleTick(volume: number): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const duration = 0.032;
    const bufferSize = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    for (let i = 0; i < bufferSize; i++) {
      const env = Math.pow(1 - i / bufferSize, 2.5);
      data[i] = (Math.random() * 2 - 1) * env;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1800 + Math.random() * 700;
    filter.Q.value = 1.8;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + duration);
  }

  /**
   * Subtle tactile casino button / chip click.
   */
  public playButtonClick(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(640, now);
    osc.frequency.exponentialRampToValueAtTime(320, now + 0.045);

    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  /**
   * Warm harmonic chord chime for showdown reveal / winning a round.
   */
  public playShowdownCue(isPositive: boolean): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const notes = isPositive ? [523.25, 659.25, 783.99] : [392.0, 329.63];

    notes.forEach((freq, idx) => {
      const start = now + idx * 0.065;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.085, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.28);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.3);
    });
  }

  /**
   * Crisp clay/ceramic casino chip clink when selecting a bet chip.
   */
  public playChipClick(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    [2250, 3420].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.012);
      gain.gain.setValueAtTime(0.055, now + i * 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.012 + 0.055);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.012);
      osc.stop(now + i * 0.012 + 0.06);
    });
  }

  /**
   * 6-Layer Synchronized Ultimate Throw Attack Sound Design:
   * 1. Launch sound
   * 2. Flying sound
   * 3. Pre-impact anticipation sound
   * 4. Powerful impact sound
   * 5. Funny reaction sound
   * 6. Particle / debris sound
   *
   * Respects master mute, SFX toggle, and SFX volume slider via a compressor bus.
   */
  public playThrowReaction(kind: 'cake' | 'poop' | 'banana'): void {
    const audioSettings = victorySoundManager.getSettings();
    if (this.muted || audioSettings.masterMuted || !audioSettings.sfxEnabled) {
      return;
    }
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const vol = Math.max(0, Math.min(1, audioSettings.sfxVolume));

    // Master limiter + volume bus so 6 layered sounds stay punchy without clipping
    const bus = ctx.createGain();
    bus.gain.setValueAtTime(0.82 * vol, now);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.setValueAtTime(-14, now);
    comp.ratio.setValueAtTime(6, now);
    bus.connect(comp);
    comp.connect(ctx.destination);

    const playNoiseBurst = (
      start: number,
      dur: number,
      freqStart: number,
      freqEnd: number,
      q: number,
      gainPeak: number,
      filterType: BiquadFilterType = 'bandpass'
    ) => {
      const buf = ctx.createBuffer(
        1,
        Math.max(1, Math.floor(ctx.sampleRate * dur)),
        ctx.sampleRate
      );
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        const p = i / data.length;
        data[i] = (Math.random() * 2 - 1) * Math.sin(p * Math.PI);
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const flt = ctx.createBiquadFilter();
      flt.type = filterType;
      flt.Q.setValueAtTime(q, start);
      flt.frequency.setValueAtTime(freqStart, start);
      flt.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), start + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, start);
      g.gain.linearRampToValueAtTime(gainPeak, start + Math.min(0.03, dur * 0.2));
      g.gain.exponentialRampToValueAtTime(0.001, start + dur);
      src.connect(flt);
      flt.connect(g);
      g.connect(bus);
      src.start(start);
      src.stop(start + dur + 0.02);
    };

    if (kind === 'banana') {
      // Phase 1 (0.0s): 1. Launch strong cartoon whoosh
      playNoiseBurst(now, 0.36, 420, 1850, 2.4, 0.24);
      const launchOsc = ctx.createOscillator();
      const launchG = ctx.createGain();
      launchOsc.type = 'sine';
      launchOsc.frequency.setValueAtTime(280, now);
      launchOsc.frequency.exponentialRampToValueAtTime(760, now + 0.28);
      launchG.gain.setValueAtTime(0.11, now);
      launchG.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      launchOsc.connect(launchG);
      launchG.connect(bus);
      launchOsc.start(now);
      launchOsc.stop(now + 0.32);

      // Phase 2 (0.35s): 2. Rapid spinning tornado flying warble
      const spin = ctx.createOscillator();
      const lfo = ctx.createOscillator();
      const lfoG = ctx.createGain();
      const spinG = ctx.createGain();
      spin.type = 'sine';
      spin.frequency.setValueAtTime(520, now + 0.32);
      spin.frequency.exponentialRampToValueAtTime(980, now + 0.88);
      lfo.frequency.setValueAtTime(18, now + 0.32);
      lfoG.gain.setValueAtTime(145, now + 0.32);
      lfo.connect(lfoG);
      lfoG.connect(spin.frequency);
      spinG.gain.setValueAtTime(0.08, now + 0.32);
      spinG.gain.exponentialRampToValueAtTime(0.001, now + 0.9);
      spin.connect(spinG);
      spinG.connect(bus);
      spin.start(now + 0.32);
      lfo.start(now + 0.32);
      spin.stop(now + 0.92);
      lfo.stop(now + 0.92);

      // Phase 2.5 (0.85s): 3. Pre-impact slow-motion anticipation dip
      const pre = ctx.createOscillator();
      const preG = ctx.createGain();
      pre.type = 'triangle';
      pre.frequency.setValueAtTime(520, now + 0.84);
      pre.frequency.exponentialRampToValueAtTime(220, now + 0.99);
      preG.gain.setValueAtTime(0.09, now + 0.84);
      preG.gain.exponentialRampToValueAtTime(0.001, now + 1.0);
      pre.connect(preG);
      preG.connect(bus);
      pre.start(now + 0.84);
      pre.stop(now + 1.01);

      // Phase 3 (1.00s): 4. Powerful yellow explosion + comic BONK impact
      const hit = now + 1.0;
      playNoiseBurst(hit, 0.3, 1600, 180, 1.8, 0.34);
      const bonk = ctx.createOscillator();
      const bonkG = ctx.createGain();
      bonk.type = 'triangle';
      bonk.frequency.setValueAtTime(260, hit);
      bonk.frequency.exponentialRampToValueAtTime(58, hit + 0.18);
      bonkG.gain.setValueAtTime(0.32, hit);
      bonkG.gain.exponentialRampToValueAtTime(0.001, hit + 0.2);
      bonk.connect(bonkG);
      bonkG.connect(bus);
      bonk.start(hit);
      bonk.stop(hit + 0.21);

      // Phase 3.5 (1.12s): 6. Scattering banana peel debris chimes
      [880, 1175, 1397, 1760].forEach((freq, idx) => {
        const t = hit + 0.1 + idx * 0.055;
        const d = ctx.createOscillator();
        const dg = ctx.createGain();
        d.type = 'sine';
        d.frequency.setValueAtTime(freq, t);
        d.frequency.exponentialRampToValueAtTime(freq * 0.72, t + 0.11);
        dg.gain.setValueAtTime(0.06, t);
        dg.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
        d.connect(dg);
        dg.connect(bus);
        d.start(t);
        d.stop(t + 0.13);
      });

      // Phase 4 (1.42s): 5. Funny cartoon banana-slip reaction sound
      const react = now + 1.42;
      const slip = ctx.createOscillator();
      const slipG = ctx.createGain();
      slip.type = 'sine';
      slip.frequency.setValueAtTime(420, react);
      slip.frequency.exponentialRampToValueAtTime(1640, react + 0.15);
      slip.frequency.exponentialRampToValueAtTime(260, react + 0.34);
      slipG.gain.setValueAtTime(0.16, react);
      slipG.gain.exponentialRampToValueAtTime(0.001, react + 0.36);
      slip.connect(slipG);
      slipG.connect(bus);
      slip.start(react);
      slip.stop(react + 0.38);
    } else if (kind === 'cake') {
      // Phase 1 (0.0s): 1. Rocket-style launch whoosh
      playNoiseBurst(now, 0.42, 320, 2200, 2.0, 0.26);
      const rocket = ctx.createOscillator();
      const rocketG = ctx.createGain();
      rocket.type = 'sawtooth';
      const rFlt = ctx.createBiquadFilter();
      rFlt.type = 'lowpass';
      rFlt.frequency.setValueAtTime(900, now);
      rocket.frequency.setValueAtTime(190, now);
      rocket.frequency.exponentialRampToValueAtTime(640, now + 0.38);
      rocketG.gain.setValueAtTime(0.075, now);
      rocketG.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
      rocket.connect(rFlt);
      rFlt.connect(rocketG);
      rocketG.connect(bus);
      rocket.start(now);
      rocket.stop(now + 0.42);

      // Phase 2 (0.38s): 2. High-speed spinning approach hum
      playNoiseBurst(now + 0.38, 0.44, 1400, 700, 2.6, 0.15);

      // Phase 2.5 (0.82s): 3. Pre-impact slow-motion dramatic drop
      const slow = ctx.createOscillator();
      const slowG = ctx.createGain();
      slow.type = 'sine';
      slow.frequency.setValueAtTime(420, now + 0.82);
      slow.frequency.exponentialRampToValueAtTime(125, now + 1.1);
      slowG.gain.setValueAtTime(0.11, now + 0.82);
      slowG.gain.exponentialRampToValueAtTime(0.001, now + 1.11);
      slow.connect(slowG);
      slowG.connect(bus);
      slow.start(now + 0.82);
      slow.stop(now + 1.12);

      // Phase 3 (1.12s): 4. Massive creamy Cake Bomb explosion!
      const hit = now + 1.12;
      playNoiseBurst(hit, 0.38, 1750, 160, 2.1, 0.38);
      const boom = ctx.createOscillator();
      const boomG = ctx.createGain();
      boom.type = 'triangle';
      boom.frequency.setValueAtTime(175, hit);
      boom.frequency.exponentialRampToValueAtTime(42, hit + 0.22);
      boomG.gain.setValueAtTime(0.32, hit);
      boomG.gain.exponentialRampToValueAtTime(0.001, hit + 0.24);
      boom.connect(boomG);
      boomG.connect(bus);
      boom.start(hit);
      boom.stop(hit + 0.25);

      // Phase 3.5 (1.22s): 6. Sprinkles & cherries popping debris
      [1046, 1318, 1568, 2093].forEach((freq, idx) => {
        const t = hit + 0.09 + idx * 0.05;
        const sp = ctx.createOscillator();
        const spG = ctx.createGain();
        sp.type = 'triangle';
        sp.frequency.setValueAtTime(freq, t);
        spG.gain.setValueAtTime(0.055, t);
        spG.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
        sp.connect(spG);
        spG.connect(bus);
        sp.start(t);
        sp.stop(t + 0.12);
      });

      // Phase 4 (1.55s): 5. Cartoon laughter chuckle ("ha-ha-ha-ha-ha")
      [640, 580, 520, 460, 410].forEach((freq, idx) => {
        const t = now + 1.55 + idx * 0.12;
        const osc = ctx.createOscillator();
        const f = ctx.createBiquadFilter();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t);
        osc.frequency.exponentialRampToValueAtTime(freq * 0.78, t + 0.09);
        f.type = 'bandpass';
        f.frequency.setValueAtTime(1180, t);
        f.Q.setValueAtTime(2.6, t);
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.13, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
        osc.connect(f);
        f.connect(g);
        g.connect(bus);
        osc.start(t);
        osc.stop(t + 0.11);
      });
    } else {
      // POO APOCALYPSE (~3.5s)
      // Phase 1 (0.0s): 1. Funny fart launch + cartoon boing
      const launchFart = ctx.createOscillator();
      const lLfo = ctx.createOscillator();
      const lLfoG = ctx.createGain();
      const lFlt = ctx.createBiquadFilter();
      const lG = ctx.createGain();
      launchFart.type = 'sawtooth';
      launchFart.frequency.setValueAtTime(135, now);
      launchFart.frequency.exponentialRampToValueAtTime(72, now + 0.34);
      lLfo.frequency.setValueAtTime(26, now);
      lLfoG.gain.setValueAtTime(34, now);
      lLfo.connect(lLfoG);
      lLfoG.connect(launchFart.frequency);
      lFlt.type = 'lowpass';
      lFlt.frequency.setValueAtTime(640, now);
      lG.gain.setValueAtTime(0.2, now);
      lG.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
      launchFart.connect(lFlt);
      lFlt.connect(lG);
      lG.connect(bus);
      launchFart.start(now);
      lLfo.start(now);
      launchFart.stop(now + 0.37);
      lLfo.stop(now + 0.37);

      // Phase 2 (0.42s): 2. Wobbling flying boing whoosh
      const wob = ctx.createOscillator();
      const wobLfo = ctx.createOscillator();
      const wobLfoG = ctx.createGain();
      const wobG = ctx.createGain();
      wob.type = 'sine';
      wob.frequency.setValueAtTime(240, now + 0.42);
      wob.frequency.exponentialRampToValueAtTime(460, now + 0.88);
      wobLfo.frequency.setValueAtTime(14, now + 0.42);
      wobLfoG.gain.setValueAtTime(85, now + 0.42);
      wobLfo.connect(wobLfoG);
      wobLfoG.connect(wob.frequency);
      wobG.gain.setValueAtTime(0.11, now + 0.42);
      wobG.gain.exponentialRampToValueAtTime(0.001, now + 0.94);
      wob.connect(wobG);
      wobG.connect(bus);
      wob.start(now + 0.42);
      wobLfo.start(now + 0.42);
      wob.stop(now + 0.96);
      wobLfo.stop(now + 0.96);

      // Phase 2.5 (0.96s): 3. Pre-impact slow-motion shadow drop
      const shadow = ctx.createOscillator();
      const shadowG = ctx.createGain();
      shadow.type = 'sine';
      shadow.frequency.setValueAtTime(360, now + 0.96);
      shadow.frequency.exponentialRampToValueAtTime(95, now + 1.24);
      shadowG.gain.setValueAtTime(0.1, now + 0.96);
      shadowG.gain.exponentialRampToValueAtTime(0.001, now + 1.25);
      shadow.connect(shadowG);
      shadowG.connect(bus);
      shadow.start(now + 0.96);
      shadow.stop(now + 1.26);

      // Phase 3 (1.26s): 4. Giant Poo Apocalypse impact + thunderous raspberry splat
      const hit = now + 1.26;
      playNoiseBurst(hit, 0.36, 980, 140, 2.8, 0.34);
      const sub = ctx.createOscillator();
      const subG = ctx.createGain();
      sub.type = 'triangle';
      sub.frequency.setValueAtTime(140, hit);
      sub.frequency.exponentialRampToValueAtTime(38, hit + 0.26);
      subG.gain.setValueAtTime(0.32, hit);
      subG.gain.exponentialRampToValueAtTime(0.001, hit + 0.28);
      sub.connect(subG);
      subG.connect(bus);
      sub.start(hit);
      sub.stop(hit + 0.29);

      // Phase 3.5 (1.42s): 6. Bouncing poo particles plop-plop-plop
      [320, 440, 280, 390].forEach((freq, idx) => {
        const t = hit + 0.16 + idx * 0.095;
        const plop = ctx.createOscillator();
        const pG = ctx.createGain();
        plop.type = 'sine';
        plop.frequency.setValueAtTime(freq, t);
        plop.frequency.exponentialRampToValueAtTime(freq * 1.45, t + 0.07);
        pG.gain.setValueAtTime(0.08, t);
        pG.gain.exponentialRampToValueAtTime(0.001, t + 0.085);
        plop.connect(pG);
        pG.connect(bus);
        plop.start(t);
        plop.stop(t + 0.09);
      });

      // Phase 4 (1.85s): 5. Funny wet squish + comedic "eww" reaction boing
      const react = now + 1.85;
      playNoiseBurst(react, 0.28, 1050, 260, 4.4, 0.24);
      const eww = ctx.createOscillator();
      const ewwG = ctx.createGain();
      eww.type = 'sine';
      eww.frequency.setValueAtTime(160, react + 0.1);
      eww.frequency.exponentialRampToValueAtTime(350, react + 0.34);
      ewwG.gain.setValueAtTime(0.13, react + 0.1);
      ewwG.gain.exponentialRampToValueAtTime(0.001, react + 0.38);
      eww.connect(ewwG);
      ewwG.connect(bus);
      eww.start(react + 0.1);
      eww.stop(react + 0.4);
    }
  }

  /** Soft two-note chime for incoming private chat (私聊) message */
  public playChatNotification(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    [784, 1046.5].forEach((freq, idx) => {
      const t = now + idx * 0.065;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.08, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.15);
    });
  }
}

export const soundEngine = new SoundEngine();
