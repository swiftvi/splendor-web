/**
 * 100% Organic Acoustic Renaissance Tabletop Sound Engine.
 * Combines genuine studio-recorded CC0 physical casino chip & solid metal coin foley
 * (`/audio/sfx/*.wav`, round-robin + pitch randomization + zero-latency PCM playback)
 * with physical acoustic modeling of rosewood plaques, linen cards, and Renaissance lute/harp.
 */

const SFX_SAMPLE_URLS = {
  chipCollide: [
    'chip-collide-1.m4a',
    'chip-collide-2.m4a',
    'chip-collide-3.m4a',
    'chip-collide-4.m4a',
    'chip-stack-1.m4a',
    'chip-stack-2.m4a',
    'chip-stack-5.m4a',
    'chip-stack-6.m4a',
  ],
  chipHover: ['chip-lay-1.m4a', 'chip-lay-2.m4a'],
  chipHandle: ['chip-handle-6.m4a'],
  coinSingle: ['coin-clink-1.m4a', 'coin-clink-2.m4a'],
  coinsPair: ['coins-pair.m4a'],
  coinsHandful: ['coins-handful.m4a'],
} as const;

type SampleGroup = keyof typeof SFX_SAMPLE_URLS;

const ALL_SAMPLE_FILES: readonly string[] = [
  ...SFX_SAMPLE_URLS.chipCollide,
  ...SFX_SAMPLE_URLS.chipHover,
  ...SFX_SAMPLE_URLS.chipHandle,
  ...SFX_SAMPLE_URLS.coinSingle,
  ...SFX_SAMPLE_URLS.coinsPair,
  ...SFX_SAMPLE_URLS.coinsHandful,
];

class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private masterOut: AudioNode | null = null;
  private muted = false;
  private sfxVolume = 0.8;
  private unlockListenersAttached = false;
  private lastCardHoverAt = 0;
  private lastChipHoverAt = 0;
  private lastNobleHoverAt = 0;
  private noiseBuffer: AudioBuffer | null = null;

  // Real recorded M4A sample caches (fetched lazily on idle or immediately on first user gesture)
  private rawSamplePromises = new Map<string, Promise<ArrayBuffer | null>>();
  private decodedSamples = new Map<string, AudioBuffer>();
  private decodingStarted = false;
  private idlePrefetchScheduled = false;
  private lastSampleIndex = new Map<SampleGroup, number>();

  constructor() {
    this.attachGestureUnlock();
    this.scheduleIdlePrefetch();
  }

  private getSampleUrl(filename: string): string {
    const base = import.meta.env.BASE_URL || '/';
    return `${base}audio/sfx/${filename}`;
  }

  /**
   * Defer background SFX sample prefetch until after initial board textures
   * have finished loading so audio requests never compete with 3D wood PBR
   * and card AVIF artwork on bandwidth-constrained connections.
   * Any user pointer/key gesture triggers immediate prefetch via decodeAllSamples().
   */
  private scheduleIdlePrefetch(): void {
    if (this.idlePrefetchScheduled || typeof window === 'undefined') return;
    this.idlePrefetchScheduled = true;

    const triggerWhenIdle = () => {
      window.setTimeout(() => {
        if (this.rawSamplePromises.size >= ALL_SAMPLE_FILES.length) return;
        const ric = (
          window as unknown as {
            requestIdleCallback?: (
              cb: () => void,
              opts?: { timeout: number },
            ) => number;
          }
        ).requestIdleCallback;
        if (typeof ric === 'function') {
          ric(() => this.prefetchRawSamples(), { timeout: 1500 });
        } else {
          this.prefetchRawSamples();
        }
      }, 2200);
    };

    if (document.readyState === 'complete') {
      triggerWhenIdle();
    } else {
      window.addEventListener('load', triggerWhenIdle, { once: true });
    }
  }

  /** Fetch compact CC0 M4A samples into memory so tactile SFX decode instantaneously */
  private prefetchRawSamples(): void {
    if (typeof window === 'undefined' || typeof fetch !== 'function') return;
    for (const file of ALL_SAMPLE_FILES) {
      if (this.rawSamplePromises.has(file)) continue;
      const p = fetch(this.getSampleUrl(file))
        .then((res) => (res.ok ? res.arrayBuffer() : null))
        .catch(() => null);
      this.rawSamplePromises.set(file, p);
    }
  }

  /** Decode prefetched M4A samples incrementally so first click never bursts 15 decodes at once */
  private decodeAllSamples(ctx: AudioContext): void {
    if (this.decodingStarted) return;
    this.decodingStarted = true;
    this.prefetchRawSamples();

    let idx = 0;
    const decodeNext = () => {
      if (idx >= ALL_SAMPLE_FILES.length) return;
      const file = ALL_SAMPLE_FILES[idx++];
      const rawPromise = this.rawSamplePromises.get(file);
      if (rawPromise) {
        void rawPromise.then(async (arr) => {
          if (!arr || this.decodedSamples.has(file)) return;
          try {
            // Slice copy so AudioContext.decodeAudioData never detaches cached buffer
            const decoded = await ctx.decodeAudioData(arr.slice(0));
            this.decodedSamples.set(file, decoded);
          } catch {
            // Gracefully skip if browser rejects decode in headless/restricted environment
          }
        });
      }
      if (idx < ALL_SAMPLE_FILES.length && typeof window !== 'undefined') {
        window.setTimeout(decodeNext, 35);
      }
    };
    if (typeof window !== 'undefined') {
      window.setTimeout(decodeNext, 45);
    }
  }

  isContextReady(): boolean {
    return this.ctx !== null && this.ctx.state === 'running';
  }

  /**
   * Warms the AudioContext cleanly after a high-priority visual transition (e.g. first camera glide)
   * settles so cold OS audio device initialization never stalls frame 1 of an animation.
   */
  scheduleWarmAfterTransition(delayMs = 780): void {
    if (this.ctx || typeof window === 'undefined') return;
    window.setTimeout(() => {
      if (this.ctx) return;
      const ctx = this.createContext();
      if (ctx && ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
    }, delayMs);
  }

  /** Non-repeating round-robin picker across real sample variations */
  private pickDecodedSample(group: SampleGroup): AudioBuffer | null {
    const files = SFX_SAMPLE_URLS[group];
    const ready: { idx: number; buf: AudioBuffer }[] = [];
    for (let i = 0; i < files.length; i++) {
      const buf = this.decodedSamples.get(files[i]);
      if (buf) ready.push({ idx: i, buf });
    }
    if (ready.length === 0) return null;
    if (ready.length === 1) return ready[0].buf;

    const lastIdx = this.lastSampleIndex.get(group) ?? -1;
    const candidates = ready.filter((r) => r.idx !== lastIdx);
    const chosen =
      candidates[Math.floor(Math.random() * candidates.length)] ?? ready[0];
    this.lastSampleIndex.set(group, chosen.idx);
    return chosen.buf;
  }

  /** Zero-latency real AudioBuffer playback routed through Master SFX Bus & optional warm filter */
  private playDecodedSample(
    ctx: AudioContext,
    buffer: AudioBuffer,
    startTime: number,
    gainLevel: number,
    playbackRate = 1.0,
    lowpassHz?: number,
  ): void {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.setValueAtTime(
      Math.max(0.65, Math.min(1.45, playbackRate)),
      startTime,
    );

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(Math.max(0.0002, gainLevel), startTime);

    if (lowpassHz) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(lowpassHz, startTime);
      lp.Q.setValueAtTime(0.65, startTime);
      src.connect(lp);
      lp.connect(gain);
    } else {
      src.connect(gain);
    }

    gain.connect(this.getOutputNode(ctx));
    src.start(startTime);
  }

  private computeBusGain(): number {
    if (this.muted) return 0;
    const level = Math.max(0, Math.min(1, this.sfxVolume));
    if (level <= 0.001) return 0;
    // Perceptual audio taper (power ~1.35) where default 0.8 maps to ~2.5x punchy bus gain,
    // and 1.0 reaches 3.35x for extra headroom on quiet laptop speakers.
    return Math.pow(level, 1.35) * 3.35;
  }

  private syncBusGain(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(this.computeBusGain(), now, 0.015);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.syncBusGain();
  }

  setSfxVolume(volume: number): void {
    this.sfxVolume = Math.max(0, Math.min(1, volume));
    this.syncBusGain();
  }

  isMuted(): boolean {
    return this.muted;
  }

  /**
   * Lazily unlock Web Audio on the user's first pointer/key gesture anywhere on
   * the page so tactile hover & deal SFX work immediately after interaction
   * without ever triggering pre-gesture browser autoplay warnings.
   */
  private attachGestureUnlock(): void {
    if (this.unlockListenersAttached || typeof window === 'undefined') return;
    this.unlockListenersAttached = true;

    const removeListeners = () => {
      window.removeEventListener('pointerdown', unlock, true);
      window.removeEventListener('keydown', unlock, true);
    };

    const unlock = (e: Event) => {
      // Never block the opening frame of a camera preset switch on cold OS AudioContext init (~70-250ms)
      const target = e.target as HTMLElement | null;
      if (!this.ctx && target?.closest?.('button[aria-label^="切换视角"]')) {
        return;
      }
      const ctx = this.createContext();
      if (!ctx) {
        removeListeners();
        return;
      }
      if (ctx.state === 'running') {
        removeListeners();
      } else {
        void ctx
          .resume()
          .then(() => {
            if (this.ctx?.state === 'running') {
              removeListeners();
            }
          })
          .catch(() => {
            // Keep listener active until a valid activation gesture succeeds
          });
      }
    };

    window.addEventListener('pointerdown', unlock, { capture: true, passive: true });
    window.addEventListener('keydown', unlock, { capture: true, passive: true });
  }

  private createContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      const ctx = new AudioCtx();

      // Master SFX bus with warm gain staging + transparent soft-knee limiter
      // so every acoustic tap, chip clink, and lute chord reads clearly over BGM with zero clipping.
      const masterGain = ctx.createGain();
      masterGain.gain.value = this.computeBusGain();

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -9;
      compressor.knee.value = 14;
      compressor.ratio.value = 6;
      compressor.attack.value = 0.003;
      compressor.release.value = 0.14;

      const outputGain = ctx.createGain();
      outputGain.gain.value = 1.18;

      masterGain.connect(compressor);
      compressor.connect(outputGain);
      outputGain.connect(ctx.destination);

      this.ctx = ctx;
      this.masterGain = masterGain;
      this.masterOut = masterGain;
      this.decodeAllSamples(ctx);
    }
    return this.ctx;
  }

  private getOutputNode(ctx: AudioContext): AudioNode {
    return this.masterOut ?? ctx.destination;
  }

  private ensureContext(): AudioContext | null {
    if (this.muted || this.sfxVolume <= 0.001) {
      return null;
    }
    const ctx = this.createContext();
    if (!ctx) return null;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {
        // Ignore autoplay rejection outside user gesture
      });
    }
    return ctx;
  }

  /** Only returns an already-running context so hover/load SFX never trip autoplay policies. */
  private ensureHoverContext(): AudioContext | null {
    if (
      this.muted ||
      this.sfxVolume <= 0.001 ||
      !this.ctx ||
      this.ctx.state !== 'running'
    ) {
      return null;
    }
    return this.ctx;
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const length = Math.max(1, Math.floor(ctx.sampleRate * 0.45));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  private nowMs(): number {
    return typeof performance !== 'undefined' ? performance.now() : Date.now();
  }

  /**
   * Acoustic body-resonance modeling: excites tightly tuned bandpass formants
   * (Q = 8..14) with a tiny ~3.5ms filtered organic noise burst to produce
   * genuine hollow rosewood, carved-ivory, clay-ceramic, or brass resonances —
   * ZERO oscillator buzz or digital synth beep!
   */
  private playWoodFormantImpulse(
    ctx: AudioContext,
    startTime: number,
    freqs: readonly number[],
    gainPeak: number,
    decaySec: number,
    qRange: readonly [number, number] = [9.5, 13.2],
  ): void {
    if (freqs.length === 0 || gainPeak <= 0) return;

    const safeDecay = Math.max(0.014, decaySec);
    const buffer = this.getNoiseBuffer(ctx);
    const liveDur = Math.min(buffer.duration - 0.02, safeDecay + 0.022);
    const maxOffset = Math.max(0, buffer.duration - liveDur - 0.005);

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    // Tiny ~5.5ms organic strike impulse (silenced immediately so formants ring freely)
    const excGain = ctx.createGain();
    excGain.gain.setValueAtTime(0.0001, startTime);
    excGain.gain.linearRampToValueAtTime(1.0, startTime + 0.0005);
    excGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.0056);
    excGain.gain.setValueAtTime(0, startTime + 0.0064);

    // Pre-warmth low-pass tames high digital fizz before exciting resonant modes
    const maxFreq = Math.max(...freqs);
    const preFilter = ctx.createBiquadFilter();
    preFilter.type = 'lowpass';
    preFilter.frequency.setValueAtTime(
      Math.min(ctx.sampleRate * 0.42, Math.max(2200, maxFreq * 1.85)),
      startTime,
    );
    preFilter.Q.setValueAtTime(0.7, startTime);

    noise.connect(excGain);
    excGain.connect(preFilter);

    // Master acoustic decay envelope
    const outGain = ctx.createGain();
    outGain.gain.setValueAtTime(0.0001, startTime);
    outGain.gain.linearRampToValueAtTime(Math.max(0.0002, gainPeak), startTime + 0.002);
    outGain.gain.exponentialRampToValueAtTime(0.0001, startTime + safeDecay);
    outGain.connect(this.getOutputNode(ctx));

    const nyquist = ctx.sampleRate * 0.5;
    const rawWeights = freqs.map((_, idx) =>
      idx === 0 ? 1.0 : idx === 1 ? 0.68 : 0.44,
    );
    const weightSum = rawWeights.reduce((a, b) => a + b, 0) || 1;
    const [qMin, qMax] = qRange;

    freqs.forEach((rawFreq, idx) => {
      const f = Math.max(85, Math.min(nyquist * 0.86, rawFreq));
      const t = freqs.length > 1 ? idx / (freqs.length - 1) : 0.5;
      const q = Math.max(8, Math.min(14, qMin + (qMax - qMin) * t));

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(f, startTime);
      bp.Q.setValueAtTime(q, startTime);

      // Compensate narrow-band energy attenuation so impulsive wooden/ceramic hits match melodic SFX loudness
      const bwRatio = Math.max(0.0004, f / q / nyquist);
      const comp = Math.min(34, 2.15 / Math.sqrt(bwRatio));

      const modeGain = ctx.createGain();
      modeGain.gain.setValueAtTime((rawWeights[idx] / weightSum) * comp, startTime);

      preFilter.connect(bp);
      bp.connect(modeGain);
      modeGain.connect(outGain);
    });

    noise.start(startTime, Math.random() * maxOffset, liveDur);
  }

  /**
   * Authentic Renaissance wooden lute / gut-string harp acoustic pluck.
   * Combines a ~10ms finger-on-gut pluck transient around freq*2.2 with
   * fundamental + gentle 2nd (0.38x) + soft 3rd (0.14x) harmonics routed through
   * a rapidly closing resonant low-pass filter (min(3200, freq*5.2) -> freq*1.35
   * over 130ms) and a warm hollow lute soundboard body boost.
   */
  private playPluckedLuteNote(
    ctx: AudioContext,
    freq: number,
    startTime: number,
    duration: number,
    gainPeak: number,
  ): void {
    const dur = Math.max(0.18, duration);
    const peak = Math.max(0.0002, gainPeak);

    // Rapidly closing resonant low-pass filter emulating gut-string brightness decay
    const stringFilter = ctx.createBiquadFilter();
    stringFilter.type = 'lowpass';
    const openFreq = Math.min(3200, freq * 5.2);
    const closedFreq = Math.max(175, Math.min(openFreq * 0.85, freq * 1.35));
    stringFilter.frequency.setValueAtTime(openFreq, startTime);
    stringFilter.frequency.exponentialRampToValueAtTime(closedFreq, startTime + 0.13);
    stringFilter.Q.setValueAtTime(1.45, startTime);

    // Warm pear-wood lute body resonance
    const bodyRes = ctx.createBiquadFilter();
    bodyRes.type = 'peaking';
    bodyRes.frequency.setValueAtTime(295, startTime);
    bodyRes.Q.setValueAtTime(1.3, startTime);
    bodyRes.gain.setValueAtTime(3.2, startTime);

    // Plucked string amplitude contour
    const noteGain = ctx.createGain();
    noteGain.gain.setValueAtTime(0.0001, startTime);
    noteGain.gain.linearRampToValueAtTime(peak, startTime + 0.005);
    noteGain.gain.exponentialRampToValueAtTime(
      Math.max(0.0002, peak * 0.42),
      startTime + Math.min(0.14, dur * 0.32),
    );
    noteGain.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);

    stringFilter.connect(bodyRes);
    bodyRes.connect(noteGain);
    noteGain.connect(this.getOutputNode(ctx));

    // Natural gut-string harmonic series: fundamental (1.0), 2nd (0.38), 3rd (0.14)
    const partials: readonly [number, number, number][] = [
      [1, 1.0, 1.0],
      [2, 0.38, 0.62],
      [3, 0.14, 0.36],
    ];
    const norm = 1 / 1.52;

    for (const [mult, weight, decayScale] of partials) {
      const f = freq * mult;
      if (f > ctx.sampleRate * 0.42) continue;

      const osc = ctx.createOscillator();
      osc.type = 'sine';
      // Subtle physical finger-pluck tension release
      osc.frequency.setValueAtTime(f * 1.0022, startTime);
      osc.frequency.exponentialRampToValueAtTime(f, startTime + 0.016);

      const pGain = ctx.createGain();
      const startLevel = weight * norm;
      pGain.gain.setValueAtTime(startLevel, startTime);
      if (decayScale < 1) {
        pGain.gain.exponentialRampToValueAtTime(
          Math.max(0.001, startLevel * 0.09),
          startTime + dur * decayScale,
        );
      }

      osc.connect(pGain);
      pGain.connect(stringFilter);
      osc.start(startTime);
      osc.stop(startTime + dur + 0.025);
    }

    // Soft finger-on-gut pluck transient (~10ms warm bandpass noise around freq * 2.2)
    const buffer = this.getNoiseBuffer(ctx);
    const pluckNoise = ctx.createBufferSource();
    pluckNoise.buffer = buffer;

    const pluckBp = ctx.createBiquadFilter();
    pluckBp.type = 'bandpass';
    pluckBp.frequency.setValueAtTime(
      Math.max(420, Math.min(3400, freq * 2.2)),
      startTime,
    );
    pluckBp.Q.setValueAtTime(2.2, startTime);

    const pluckGain = ctx.createGain();
    pluckGain.gain.setValueAtTime(0.0001, startTime);
    pluckGain.gain.linearRampToValueAtTime(peak * 0.36, startTime + 0.0018);
    pluckGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.011);

    pluckNoise.connect(pluckBp);
    pluckBp.connect(pluckGain);
    pluckGain.connect(bodyRes);
    const maxOffset = Math.max(0, buffer.duration - 0.025);
    pluckNoise.start(startTime, Math.random() * maxOffset, 0.016);
  }

  /** Soft filtered noise glide for linen cardstock, wool baize, and felt contact */
  private playFilteredBrush(
    ctx: AudioContext,
    startTime: number,
    freqStart: number,
    freqMid: number,
    freqEnd: number,
    q: number,
    durationSec: number,
    gainPeak: number,
  ): void {
    const dur = Math.max(0.014, durationSec);
    const buffer = this.getNoiseBuffer(ctx);
    const liveDur = Math.min(buffer.duration - 0.02, dur + 0.012);
    const maxOffset = Math.max(0, buffer.duration - liveDur - 0.005);

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.setValueAtTime(q, startTime);
    filter.frequency.setValueAtTime(freqStart, startTime);
    if (freqMid !== freqStart) {
      filter.frequency.exponentialRampToValueAtTime(freqMid, startTime + dur * 0.42);
    }
    if (freqEnd !== freqMid) {
      filter.frequency.exponentialRampToValueAtTime(freqEnd, startTime + dur);
    }

    // Compensate bandpass filter energy loss so cardstock/baize brushes stay crisp and audible
    const bwComp = Math.min(4.0, Math.sqrt(Math.max(0.85, q)) * 2.15);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(
      Math.max(0.0002, gainPeak * bwComp),
      startTime + Math.min(0.018, dur * 0.25),
    );
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.getOutputNode(ctx));
    noise.start(startTime, Math.random() * maxOffset, liveDur);
  }

  /**
   * Heavy Solid Bronze / Brass Medallion Collision Synthesizer.
   * Deliberately hits the exact acoustic sweet spot between "woody" and "shrill":
   *  - ZERO wood-formant noise (eliminates all hollow wood/clay block coloration).
   *  - Warm heavy-metal fundamental in 1350–1750Hz (an octave below piercing thin-tin coins!),
   *    placing primary inharmonic circular-plate Bessel modes cleanly in 1.4–3.4kHz.
   *  - Smooth low-pass ceiling at 5.2kHz + gentle 4.4kHz comfort dip so it is 100% solid metal
   *    with genuine singing metallic ring (170–220ms) and ZERO ear-piercing ice-pick harshness.
   */
  private playBronzeMetalChipStrike(
    ctx: AudioContext,
    startTime: number,
    baseFreq: number,
    gainPeak: number,
    ringDecaySec: number,
    options: { withImpactWeight?: boolean; dualCoin?: boolean } = {},
  ): void {
    const { withImpactWeight = true, dualCoin = true } = options;
    const peak = Math.max(0.0002, gainPeak);
    const ringDur = Math.max(0.065, ringDecaySec);
    const nyquist = ctx.sampleRate * 0.5;

    // Warm antique-brass tone shaper: silky roll-off above 5.2kHz + gentle comfort dip at 4.4kHz
    const lpCeiling = ctx.createBiquadFilter();
    lpCeiling.type = 'lowpass';
    lpCeiling.frequency.setValueAtTime(Math.min(nyquist * 0.72, 5200), startTime);
    lpCeiling.Q.setValueAtTime(0.65, startTime);

    const comfortDip = ctx.createBiquadFilter();
    comfortDip.type = 'peaking';
    comfortDip.frequency.setValueAtTime(4400, startTime);
    comfortDip.Q.setValueAtTime(1.15, startTime);
    comfortDip.gain.setValueAtTime(-3.2, startTime);

    const metalBus = ctx.createGain();
    metalBus.gain.setValueAtTime(1.0, startTime);
    metalBus.connect(comfortDip);
    comfortDip.connect(lpCeiling);
    lpCeiling.connect(this.getOutputNode(ctx));

    // 1. Warm heavy-brass FM collision transient (~11ms): unmistakable "KLINK" of thick solid metal edges
    const fmDur = Math.min(0.015, ringDur * 0.16);
    const carrierFreq = baseFreq * 1.28; // ~1950Hz warm brass clang (never shrill 4.5kHz!)
    const modFreq = baseFreq * 2.07;     // irrational metallic ratio ~3150Hz

    const fmMod = ctx.createOscillator();
    fmMod.type = 'sine';
    fmMod.frequency.setValueAtTime(modFreq, startTime);

    const fmDepth = ctx.createGain();
    fmDepth.gain.setValueAtTime(baseFreq * 0.82, startTime);
    fmDepth.gain.exponentialRampToValueAtTime(8, startTime + fmDur);

    const fmCarrier = ctx.createOscillator();
    fmCarrier.type = 'sine';
    fmCarrier.frequency.setValueAtTime(carrierFreq, startTime);

    const fmAmp = ctx.createGain();
    fmAmp.gain.setValueAtTime(0.0001, startTime);
    fmAmp.gain.linearRampToValueAtTime(peak * 0.42, startTime + 0.0005);
    fmAmp.gain.exponentialRampToValueAtTime(0.0001, startTime + fmDur);

    fmMod.connect(fmDepth);
    fmDepth.connect(fmCarrier.frequency);
    fmCarrier.connect(fmAmp);
    fmAmp.connect(metalBus);
    fmMod.start(startTime);
    fmCarrier.start(startTime);
    fmMod.stop(startTime + fmDur + 0.01);
    fmCarrier.stop(startTime + fmDur + 0.01);

    // 2. Dual colliding thick bronze-disc Bessel eigenmodes (1.4kHz–4.2kHz core metallic ring)
    // Pure inharmonic ratios tell the human ear "100% SOLID METAL" immediately, while keeping
    // the spectral centroid warm and weighty rather than thin or shrill.
    const discModes: readonly [number, number, number][] = [
      [1.0, 1.0, 1.0],      // ~1520 Hz heavy solid bronze fundamental
      [1.0085, 0.46, 0.94], // ~1533 Hz natural cast-coin shimmer beating
      [1.588, 0.72, 0.76],  // ~2414 Hz warm thick-brass body
      [2.136, 0.48, 0.56],  // ~3247 Hz crisp metallic clarity
      [2.756, 0.22, 0.34],  // ~4189 Hz subtle upper brass sheen (short, non-piercing)
      [3.38, 0.09, 0.16],   // ~5138 Hz tiny initial contact glint (30ms)
    ];

    const discs = dualCoin
      ? [
          { freq: baseFreq, gainScale: 1.0, durScale: 1.0 },
          { freq: baseFreq * 1.118, gainScale: 0.68, durScale: 0.88 },
        ]
      : [{ freq: baseFreq, gainScale: 1.0, durScale: 1.0 }];

    const norm = 1 / (dualCoin ? 4.35 : 2.95);

    for (const disc of discs) {
      for (const [ratio, weight, decayScale] of discModes) {
        const f = disc.freq * ratio;
        if (f >= nyquist * 0.82) continue;

        const dur = Math.max(0.028, ringDur * disc.durScale * decayScale);
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f * 1.003, startTime);
        osc.frequency.exponentialRampToValueAtTime(f, startTime + 0.0025);

        const mGain = ctx.createGain();
        const modePeak = peak * weight * disc.gainScale * norm;
        mGain.gain.setValueAtTime(0.0001, startTime);
        mGain.gain.linearRampToValueAtTime(modePeak, startTime + 0.0006);
        mGain.gain.exponentialRampToValueAtTime(
          Math.max(0.0002, modePeak * 0.36),
          startTime + Math.min(0.042, dur * 0.24),
        );
        mGain.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);

        osc.connect(mGain);
        mGain.connect(metalBus);
        osc.start(startTime);
        osc.stop(startTime + dur + 0.016);
      }
    }

    // 3. Crisp ~3ms metallic contact click (warm 2.8kHz–4.2kHz band, zero high-frequency hiss)
    const buffer = this.getNoiseBuffer(ctx);
    const tick = ctx.createBufferSource();
    tick.buffer = buffer;

    const tickBp = ctx.createBiquadFilter();
    tickBp.type = 'bandpass';
    tickBp.frequency.setValueAtTime(3250, startTime);
    tickBp.Q.setValueAtTime(1.8, startTime);

    const tickGain = ctx.createGain();
    tickGain.gain.setValueAtTime(0.0001, startTime);
    tickGain.gain.linearRampToValueAtTime(peak * 0.45, startTime + 0.0004);
    tickGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.0036);

    tick.connect(tickBp);
    tickBp.connect(tickGain);
    tickGain.connect(metalBus);
    const maxOffset = Math.max(0, buffer.duration - 0.015);
    tick.start(startTime, Math.random() * maxOffset, 0.008);

    // 4. Clean non-woody physical mass inertia pulse (tight 14ms pitch-drop thump for 14g weight)
    if (withImpactWeight) {
      const weightOsc = ctx.createOscillator();
      weightOsc.type = 'sine';
      weightOsc.frequency.setValueAtTime(360, startTime);
      weightOsc.frequency.exponentialRampToValueAtTime(145, startTime + 0.014);

      const wGain = ctx.createGain();
      wGain.gain.setValueAtTime(0.0001, startTime);
      wGain.gain.linearRampToValueAtTime(peak * 0.24, startTime + 0.0008);
      wGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.018);

      weightOsc.connect(wGain);
      wGain.connect(this.getOutputNode(ctx));
      weightOsc.start(startTime);
      weightOsc.stop(startTime + 0.025);
    }
  }

  /** Tactile linen cardstock velvet brush + parchment tick on hover */
  playCardHover(): void {
    const t = this.nowMs();
    if (t - this.lastCardHoverAt < 55) return;

    const ctx = this.ensureHoverContext();
    if (!ctx) return;
    this.lastCardHoverAt = t;

    const now = ctx.currentTime;
    const pitch = 0.95 + Math.random() * 0.1;

    // Fine linen cardstock slide on wool baize (~28ms)
    this.playFilteredBrush(
      ctx,
      now,
      1680 * pitch,
      1820 * pitch,
      1420 * pitch,
      1.3,
      0.028,
      0.052,
    );

    // Light parchment-card body micro-flick (zero raw oscillator)
    this.playWoodFormantImpulse(
      ctx,
      now + 0.002,
      [560 * pitch, 1020 * pitch],
      0.046,
      0.024,
      [8.5, 11.0],
    );
  }

  /** Subtle real physical poker chip touch when hovering token stacks */
  playChipHover(): void {
    const t = this.nowMs();
    if (t - this.lastChipHoverAt < 60) return;

    const ctx = this.ensureHoverContext();
    if (!ctx) return;
    this.lastChipHoverAt = t;

    const now = ctx.currentTime;
    const pitch = 0.96 + Math.random() * 0.08;

    const hoverBuf =
      this.pickDecodedSample('chipHover') ??
      this.pickDecodedSample('chipCollide');
    if (hoverBuf) {
      this.playDecodedSample(ctx, hoverBuf, now, 0.14, pitch, 6200);
      return;
    }

    // Fallback while WAV buffers finish initial decode
    this.playBronzeMetalChipStrike(ctx, now, 1880 * pitch, 0.042, 0.085, {
      withImpactWeight: false,
      dualCoin: false,
    });
  }

  /**
   * Heavy gilded wooden/ivory heraldic plaque brushing wool baize on Noble hover.
   * ZERO oscillators / ZERO electronic chime — deep, dignified, 100% organic tabletop sound.
   */
  playNobleHover(): void {
    const t = this.nowMs();
    if (t - this.lastNobleHoverAt < 85) return;

    const ctx = this.ensureHoverContext();
    if (!ctx) return;
    this.lastNobleHoverAt = t;

    const now = ctx.currentTime;
    const pitch = 0.96 + Math.random() * 0.08;

    // 1. Silky warm wool/linen slide
    this.playFilteredBrush(
      ctx,
      now,
      640 * pitch,
      640 * pitch,
      580 * pitch,
      0.85,
      0.036,
      0.056,
    );

    // 2. Warm solid-rosewood / ivory plaque micro-resonance (360Hz, 615Hz, 40ms decay)
    this.playWoodFormantImpulse(
      ctx,
      now + 0.003,
      [360 * pitch, 615 * pitch],
      0.072,
      0.04,
      [10.0, 12.8],
    );
  }

  /** Weighty carved antique-wood plaque knock + soft felt settle when inspecting a Noble tile */
  playNobleTap(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const pitch = 0.97 + Math.random() * 0.06;

    // Solid carved rosewood/ivory plaque knock
    this.playWoodFormantImpulse(
      ctx,
      now,
      [290 * pitch, 520 * pitch, 880 * pitch],
      0.185,
      0.058,
      [9.5, 13.0],
    );

    // Soft wool-felt landing breath
    this.playFilteredBrush(
      ctx,
      now + 0.006,
      520 * pitch,
      460 * pitch,
      360 * pitch,
      0.9,
      0.044,
      0.058,
    );
  }

  /** Crisp cardstock glide + oak-under-baize settle for card dealing cascades */
  playCardDeal(delaySec = 0): void {
    const ctx = this.ensureHoverContext();
    if (!ctx) return;

    const start = ctx.currentTime + Math.max(0, delaySec);
    const pitch = 0.96 + Math.random() * 0.08;

    // Bandpass-filtered linen cardstock swoosh (~84ms sweeping 1050Hz -> 2250Hz -> 900Hz)
    this.playFilteredBrush(
      ctx,
      start,
      1050 * pitch,
      2250 * pitch,
      900 * pitch,
      1.45,
      0.084,
      0.082,
    );

    // Warm wool-cushioned oak tabletop landing settle (zero oscillator)
    this.playWoodFormantImpulse(
      ctx,
      start + 0.055,
      [195 * pitch, 355 * pitch],
      0.09,
      0.046,
      [8.5, 11.0],
    );
  }

  /**
   * Real studio-recorded physical casino poker chip clack layered seamlessly with
   * a real recorded metal coin clink — genuine weight + authentic solid metal sheen!
   */
  playChipClink(pitchMultiplier = 1, delaySec = 0): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + Math.max(0, delaySec);
    const jitter = 0.96 + Math.random() * 0.08;
    const rate = Math.max(0.82, Math.min(1.22, pitchMultiplier * jitter));

    const chipBuf = this.pickDecodedSample('chipCollide');
    const coinBuf = this.pickDecodedSample('coinSingle');

    if (chipBuf || coinBuf) {
      if (chipBuf) {
        this.playDecodedSample(ctx, chipBuf, now, 0.38, rate);
      }
      if (coinBuf) {
        // Real recorded solid metal coin clink slightly warmer & tucked right into the chip strike
        this.playDecodedSample(ctx, coinBuf, now + 0.004, 0.34, rate * 0.96, 8500);
      }
      return;
    }

    // Graceful fallback only if triggered in the first few milliseconds before WAV decode finishes
    const baseFreq = Math.max(1220, Math.min(2050, 1540 * rate));
    this.playBronzeMetalChipStrike(ctx, now, baseFreq, 0.25, 0.21, {
      withImpactWeight: true,
      dualCoin: true,
    });
  }

  /** Real studio-recorded cascading poker chip & metal coin sweep when taking 1–3 tokens */
  playChipsTake(count: number): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const n = Math.max(1, Math.min(4, count));
    const offsets = [0, 0.068, 0.132, 0.194];
    const pitches = [0.95, 1.02, 1.08, 1.14];

    const chipBuf = this.pickDecodedSample('chipCollide');
    const coinsPair = this.pickDecodedSample('coinsPair');
    const handleBuf = this.pickDecodedSample('chipHandle');

    if (chipBuf || coinsPair) {
      for (let i = 0; i < n; i++) {
        this.playChipClink(pitches[i], offsets[i]);
      }
      // Lush real recorded metal-coin pair + poker-chip sweep tail for multi-token grabs
      if (n >= 2) {
        const now = ctx.currentTime;
        if (coinsPair) {
          this.playDecodedSample(
            ctx,
            coinsPair,
            now + offsets[n - 1] + 0.032,
            0.3,
            0.94 + Math.random() * 0.08,
            8200,
          );
        }
        if (handleBuf && n >= 3) {
          this.playDecodedSample(
            ctx,
            handleBuf,
            now + 0.04,
            0.22,
            0.96 + Math.random() * 0.06,
          );
        }
      }
      return;
    }

    // Fallback path
    for (let i = 0; i < n; i++) {
      this.playChipClink(pitches[i], offsets[i]);
    }
  }

  /** Tactile linen card touch / wooden tabletop click */
  playCardTap(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const pitch = 0.96 + Math.random() * 0.08;

    this.playWoodFormantImpulse(
      ctx,
      now,
      [420 * pitch, 810 * pitch],
      0.135,
      0.038,
      [9.0, 11.8],
    );
    this.playFilteredBrush(
      ctx,
      now,
      1520 * pitch,
      1420 * pitch,
      1080 * pitch,
      1.3,
      0.026,
      0.048,
    );
  }

  /** Warm ceramic settle + Renaissance lute arpeggio + synchronized card-tuck arrival chime */
  playCardPurchase(points: number): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // 1. Lift-off: physical ceramic chip payment + gilded cardstock lift
    this.playChipClink(0.92, 0);
    this.playFilteredBrush(ctx, now + 0.02, 920, 1980, 1180, 1.4, 0.088, 0.075);
    this.playWoodFormantImpulse(ctx, now + 0.026, [340, 620], 0.115, 0.044);

    // 2. Warm gut-string Renaissance lute chord during card lift & glide
    const notes =
      points >= 3
        ? [293.66, 369.99, 440.0, 587.33, 739.99]
        : points >= 1
          ? [293.66, 369.99, 440.0, 587.33]
          : [261.63, 329.63, 392.0];

    notes.forEach((freq, idx) => {
      const start = now + 0.055 + idx * 0.058;
      const gain = points >= 3 ? 0.165 : points >= 1 ? 0.145 : 0.125;
      const dur = points >= 3 ? 0.72 + idx * 0.05 : 0.54 + idx * 0.04;
      this.playPluckedLuteNote(ctx, freq, start, dur, gain);
    });

    // 3. Synchronized dock landing settle (~580ms, matching 3D card arrival into PlayerDock)
    const landAt = now + 0.58;
    this.playWoodFormantImpulse(
      ctx,
      landAt,
      [250, 480, 890],
      0.135,
      0.048,
      [9.2, 12.2],
    );
    if (points > 0) {
      this.playPluckedLuteNote(
        ctx,
        points >= 3 ? 880.0 : 587.33,
        landAt + 0.015,
        0.58,
        0.12,
      );
    }
  }

  /** Heavy cardstock reserve slide + weighted antique Florentine brass coin clink */
  playReserve(withGold: boolean): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const jitter = 0.97 + Math.random() * 0.06;

    // Heavy physical linen card slide + wooden table settle
    this.playFilteredBrush(
      ctx,
      now,
      780 * jitter,
      1320 * jitter,
      620 * jitter,
      1.2,
      0.078,
      0.092,
    );
    this.playWoodFormantImpulse(
      ctx,
      now + 0.046,
      [305 * jitter, 570 * jitter],
      0.13,
      0.044,
      [9.2, 12.0],
    );

    if (!withGold) return;

    // Real recorded heavy solid-gold Florentine coin clink (pitched slightly deeper for 24k bullion heft)
    const coinAt = now + 0.055;
    const goldPair = this.pickDecodedSample('coinsPair');
    const goldStack = this.pickDecodedSample('chipCollide');
    if (goldPair) {
      this.playDecodedSample(ctx, goldPair, coinAt, 0.44, 0.88 * jitter, 7800);
      if (goldStack) {
        this.playDecodedSample(ctx, goldStack, coinAt, 0.26, 0.9 * jitter);
      }
      return;
    }

    this.playBronzeMetalChipStrike(ctx, coinAt, 1340 * jitter, 0.27, 0.32, {
      withImpactWeight: true,
      dualCoin: true,
    });
  }

  /** Weighty heraldic plaque ascent + courtly Renaissance harp coronation + synchronized shield arrival */
  playNobleVisit(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // 1. Regal departure wooden plaque resonance on top row
    this.playWoodFormantImpulse(ctx, now, [275, 495, 835], 0.175, 0.06, [9.5, 12.8]);

    // 2. Rolled courtly gut-harp / lute G-major coronation arpeggio during ascent
    const notes = [196.0, 293.66, 392.0, 493.88, 587.33, 783.99];
    notes.forEach((freq, i) => {
      const start = now + 0.045 + i * 0.082;
      this.playPluckedLuteNote(ctx, freq, start, 0.92 + i * 0.07, 0.165);
    });

    // 3. Center-stage apex golden resonance chord (~0.62s)
    const apexAt = now + 0.62;
    this.playPluckedLuteNote(ctx, 587.33, apexAt, 0.96, 0.13);
    this.playPluckedLuteNote(ctx, 783.99, apexAt + 0.05, 1.05, 0.14);

    // 4. Synchronized ceremonial lock-in onto Prestige Shield (~1.84s)
    const lockAt = now + 1.84;
    this.playWoodFormantImpulse(
      ctx,
      lockAt,
      [210, 420, 780],
      0.185,
      0.068,
      [9.5, 13.0],
    );
    this.playPluckedLuteNote(ctx, 392.0, lockAt + 0.02, 0.78, 0.13);
    this.playPluckedLuteNote(ctx, 783.99, lockAt + 0.055, 0.92, 0.145);
  }

  /** Grand courtly Renaissance lute & gut-harp celebratory victory chord */
  playVictory(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // 1. Ceremonial oak-table double accent announcing the coronation
    this.playWoodFormantImpulse(ctx, now, [240, 430], 0.145, 0.052);
    this.playWoodFormantImpulse(ctx, now + 0.14, [295, 540], 0.138, 0.056);

    // 2. Rich rolled bass-to-treble Renaissance harp/lute chord (G3 -> G5)
    const chord = [196.0, 246.94, 293.66, 392.0, 493.88, 587.33, 783.99];
    chord.forEach((freq, i) => {
      const start = now + 0.04 + i * 0.082;
      this.playPluckedLuteNote(ctx, freq, start, 1.15 + i * 0.08, 0.16);
    });

    // 3. Crown-landing sunlit upper-octave shimmer arpeggio (~0.66s)
    const crownBloom = [587.33, 783.99, 987.77, 1174.66, 1567.98];
    crownBloom.forEach((freq, i) => {
      const start = now + 0.66 + i * 0.068;
      this.playPluckedLuteNote(ctx, freq, start, 1.35 + i * 0.09, 0.115);
    });
  }

  /**
   * Warm, luminous two-note Renaissance salon chime + soft gut-harp open fifth (E5 -> B5)
   * signaling the start of the local player's turn. Clear even from a background tab, yet never shrill.
   */
  playYourTurn(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const out = this.getOutputNode(ctx);

    const playBellNote = (freq: number, startTime: number, dur: number, peak: number) => {
      // Soft parlor bell low-pass warmth so upper harmonics gleam without harshness
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(5200, startTime);
      lp.frequency.exponentialRampToValueAtTime(2100, startTime + dur);
      lp.Q.setValueAtTime(0.7, startTime);
      lp.connect(out);

      const partials: readonly [number, number, number][] = [
        [1.0, 1.0, 1.0],
        [2.0, 0.28, 0.56],
        [3.0, 0.1, 0.28],
      ];

      for (const [ratio, weight, decayScale] of partials) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq * ratio, startTime);

        const g = ctx.createGain();
        const noteDur = dur * decayScale;
        g.gain.setValueAtTime(0.0001, startTime);
        g.gain.linearRampToValueAtTime(peak * weight, startTime + 0.0045);
        g.gain.exponentialRampToValueAtTime(0.0001, startTime + noteDur);

        osc.connect(g);
        g.connect(lp);
        osc.start(startTime);
        osc.stop(startTime + noteDur + 0.03);
      }
    };

    // Subtle wooden-table felt tap anchoring the chime in the physical parlor
    this.playWoodFormantImpulse(ctx, now, [290, 520], 0.065, 0.032, [8.5, 11.0]);

    // Rising crystalline open-fifth salon chime (E5 -> B5) + warm gut-lute octave undertone
    playBellNote(659.25, now + 0.01, 0.48, 0.155);
    this.playPluckedLuteNote(ctx, 329.63, now + 0.01, 0.44, 0.095);

    playBellNote(987.77, now + 0.125, 0.68, 0.175);
    this.playPluckedLuteNote(ctx, 493.88, now + 0.125, 0.62, 0.11);
  }

  /**
   * Subtle antique brass pocket-watch escapement tick for the final 5 seconds of your turn.
   * Gently steps pitch upward as the final seconds count down without ever feeling shrill.
   */
  playTimerTick(secondsLeft: number): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const out = this.getOutputNode(ctx);

    const urgency = Math.max(0, Math.min(4, 5 - secondsLeft));
    const pitch = 1 + urgency * 0.045;
    const peak = 0.085 + urgency * 0.016;

    // 1. Crisp 18ms wood-brass escapement click
    this.playWoodFormantImpulse(
      ctx,
      now,
      [940 * pitch, 1780 * pitch],
      peak * 1.15,
      0.022,
      [11.0, 14.0],
    );

    // 2. Tiny crystalline brass watch-spring glint
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1480 * pitch, now);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(peak * 0.65, now + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
    osc.connect(g);
    g.connect(out);
    osc.start(now);
    osc.stop(now + 0.068);
  }

  /** Warm bronze double-tap signaling that a turn timer expired and auto-resolved */
  playTurnTimeout(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    this.playWoodFormantImpulse(ctx, now, [220, 410], 0.16, 0.055, [8.5, 11.0]);
    this.playPluckedLuteNote(ctx, 392.0, now + 0.005, 0.36, 0.115);
    this.playPluckedLuteNote(ctx, 329.63, now + 0.12, 0.48, 0.125);
  }

  /** Polite muffled hollow-oak double thud for blocked/invalid action */
  playError(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    this.playWoodFormantImpulse(ctx, now, [155, 278], 0.175, 0.054, [8.2, 10.2]);
    this.playWoodFormantImpulse(ctx, now + 0.065, [132, 238], 0.125, 0.05, [8.2, 10.0]);
  }
}

export const soundEngine = new SoundEngine();
