import { isOverBridgeDeck } from '../world/mapLayout';

/**
 * WorldSfx — procedural interaction / object / race SFX layer.
 *
 * Owns everything that is NOT the player's engine/ambience:
 *  - Collision punches (front / rear / side voice), wall-scrape metallic hiss + sparks
 *  - Destructible prop hits (hollow PVC cone/delineator, cardboard box, wood crate,
 *    metal bin/bollard, sheet-metal sign, banner/fence rip, lamp pole crash)
 *  - Suspension thumps, bridge expansion joints & timber boardwalk plank seam "toc-toc"
 *  - Tire squeal / rubber scrub reinforcement, off-road gravel rattle
 *  - Race chimes (start lights, lap / best lap / final lap / position change / finish line)
 *  - Rival pass-by whoosh + muffled engine voices (max 4 voices, no worklet)
 *  - Nitro ignition burst + sustain + blow-off on release
 *
 * All synthesis is procedural (shared noise buffer + oscillators + biquads), no assets,
 * no per-frame allocations in update(), short envelopes and a fixed one-shot voice budget.
 */

export interface WorldSfxRival {
  id: number;
  posX: number;
  posY: number;
  posZ: number;
  vx: number;
  vz: number;
  rpm: number;
  throttle: number;
}

export interface WorldSfxListener {
  posX: number;
  posY: number;
  posZ: number;
  fwdX: number;
  fwdY: number;
  fwdZ: number;
  vx: number;
  vy: number;
  vz: number;
}

export interface WorldSfxState {
  speedMs: number;
  rpm: number;
  throttle: number;
  tireSlip: number;
  latAccel: number;
  handbrake: boolean;
  curbBlend: number;
  offRoadBlend: number;
  wallScrape: number;
  nitroActive: boolean;
  isInteriorCamera: boolean;
  hasPose: boolean;
  playerX: number;
  playerZ: number;
  rivals?: readonly WorldSfxRival[];
  listener?: WorldSfxListener;
}

export function createWorldSfxState(): WorldSfxState {
  return {
    speedMs: 0,
    rpm: 840,
    throttle: 0,
    tireSlip: 0,
    latAccel: 0,
    handbrake: false,
    curbBlend: 0,
    offRoadBlend: 0,
    wallScrape: 0,
    nitroActive: false,
    isInteriorCamera: false,
    hasPose: false,
    playerX: 0,
    playerZ: 0,
    rivals: undefined,
    listener: undefined,
  };
}

export type WorldPropHitKind =
  | 'cone'
  | 'delineator'
  | 'cardboard'
  | 'crate'
  | 'bin'
  | 'bollard'
  | 'sign'
  | 'chevron'
  | 'distBoard'
  | 'banner'
  | 'flag'
  | 'pole'
  | 'lamp';

export type WorldLapEventKind =
  | 'lap'
  | 'best'
  | 'final'
  | 'positionGain'
  | 'positionLoss'
  | 'finish'
  | 'finishLine';

const MAX_ONE_SHOTS = 24;
const MAX_RIVALS = 4;
const NOISE_SECONDS = 3.0;
const TIMBER_X = 240;
const TIMBER_Z = 526;
const TIMBER_HALF_X = 8.5;
const TIMBER_HALF_Z = 4.6;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function finiteOr(v: number, fallback: number): number {
  return Number.isFinite(v) ? v : fallback;
}

interface RivalSlot {
  id: number;
  src: WorldSfxRival | null;
  osc1: OscillatorNode;
  osc2: OscillatorNode;
  osc2Gain: GainNode;
  lp: BiquadFilterNode;
  eGain: GainNode;
  noise: AudioBufferSourceNode;
  wBp: BiquadFilterNode;
  wGain: GainNode;
  pan: StereoPannerNode | null;
  timbrePitch: number;
  timbreCut: number;
  kind: number;
  dist: number;
  lastDist: number;
  lastPassAt: number;
}

export class WorldSfx {
  private readonly ctx: BaseAudioContext;
  private readonly master: GainNode;
  private noiseBuf: AudioBuffer | null = null;
  private ready = false;
  private disposed = false;

  // ---- continuous voices ----
  private scrapeSrc: AudioBufferSourceNode | null = null;
  private scrapeBand: BiquadFilterNode | null = null;
  private scrapeRing: BiquadFilterNode | null = null;
  private scrapeSpark: BiquadFilterNode | null = null;
  private scrapeBandGain: GainNode | null = null;
  private scrapeRingGain: GainNode | null = null;
  private scrapeSparkGain: GainNode | null = null;
  private scrapeOut: GainNode | null = null;

  private squealOsc: OscillatorNode | null = null;
  private squealTone: OscillatorNode | null = null;
  private squealBand: BiquadFilterNode | null = null;
  private squealAmp: GainNode | null = null;
  private squealLfo: OscillatorNode | null = null;
  private squealLfoDepth: GainNode | null = null;
  private scrubSrc: AudioBufferSourceNode | null = null;
  private scrubLp: BiquadFilterNode | null = null;
  private scrubGain: GainNode | null = null;

  private gravelSrc: AudioBufferSourceNode | null = null;
  private gravelBand: BiquadFilterNode | null = null;
  private gravelAmp: GainNode | null = null;
  private gravelLfo: OscillatorNode | null = null;
  private gravelLfoDepth: GainNode | null = null;

  private nitroSrc: AudioBufferSourceNode | null = null;
  private nitroBand: BiquadFilterNode | null = null;
  private nitroAmp: GainNode | null = null;
  private nitroLowOsc: OscillatorNode | null = null;
  private nitroLowGain: GainNode | null = null;

  private rivalSlots: RivalSlot[] = [];

  // ---- bookkeeping (no allocations in update) ----
  private activeOneShots = 0;
  public eventCount = 0;
  public lastEvent = '';
  private lastAt = new Map<string, number>();

  private flickerPhase = 0;
  private prevNitro = false;
  private prevAbsSpeed = 0;
  private prevCurb = 0;
  private seamPhase = 0;
  private seamFlip = 0;
  private zone = 0;
  private zoneTimer = 0;
  private candSrc: (WorldSfxRival | null)[] = [null, null, null, null];
  private candDist: number[] = [0, 0, 0, 0];

  constructor(ctx: BaseAudioContext, destination: AudioNode) {
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.9;

    let noise: AudioBuffer | null = null;
    try {
      const len = Math.max(1, Math.floor(ctx.sampleRate * NOISE_SECONDS));
      noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
    } catch {
      noise = null;
    }
    this.noiseBuf = noise;

    try {
      this.master.connect(destination);
    } catch {
      // ignore connection errors on torn-down contexts
    }

    if (noise) {
      try {
        this.buildContinuousVoices();
        this.buildRivalVoices();
      } catch {
        // keep partial graph; events check node presence
      }
      this.ready = true;
    }
  }

  // ===========================================================================
  // Graph construction
  // ===========================================================================

  private buildContinuousVoices(): void {
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const startNoise = (loop = true): AudioBufferSourceNode => {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      src.loop = loop;
      return src;
    };

    // --- wall scrape: broad metallic band + narrow ring + spark crackle ---
    this.scrapeSrc = startNoise();
    this.scrapeBand = ctx.createBiquadFilter();
    this.scrapeBand.type = 'bandpass';
    this.scrapeBand.frequency.value = 1700;
    this.scrapeBand.Q.value = 1.35;
    this.scrapeBandGain = ctx.createGain();
    this.scrapeBandGain.gain.value = 0.72;

    this.scrapeRing = ctx.createBiquadFilter();
    this.scrapeRing.type = 'bandpass';
    this.scrapeRing.frequency.value = 2650;
    this.scrapeRing.Q.value = 5.5;
    this.scrapeRingGain = ctx.createGain();
    this.scrapeRingGain.gain.value = 0.34;

    this.scrapeSpark = ctx.createBiquadFilter();
    this.scrapeSpark.type = 'highpass';
    this.scrapeSpark.frequency.value = 4200;
    this.scrapeSpark.Q.value = 0.7;
    this.scrapeSparkGain = ctx.createGain();
    this.scrapeSparkGain.gain.value = 0;

    this.scrapeOut = ctx.createGain();
    this.scrapeOut.gain.value = 0;

    this.scrapeSrc.connect(this.scrapeBand);
    this.scrapeBand.connect(this.scrapeBandGain);
    this.scrapeBandGain.connect(this.scrapeOut);
    this.scrapeSrc.connect(this.scrapeRing);
    this.scrapeRing.connect(this.scrapeRingGain);
    this.scrapeRingGain.connect(this.scrapeOut);
    this.scrapeSrc.connect(this.scrapeSpark);
    this.scrapeSpark.connect(this.scrapeSparkGain);
    this.scrapeSparkGain.connect(this.scrapeOut);
    this.scrapeOut.connect(this.master);
    this.scrapeSrc.start(t);

    // --- rubber squeal reinforcement: saw + detuned tone through narrow band, AM stick-slip ---
    this.squealOsc = ctx.createOscillator();
    this.squealOsc.type = 'sawtooth';
    this.squealOsc.frequency.value = 540;
    this.squealTone = ctx.createOscillator();
    this.squealTone.type = 'triangle';
    this.squealTone.frequency.value = 812;
    this.squealBand = ctx.createBiquadFilter();
    this.squealBand.type = 'bandpass';
    this.squealBand.frequency.value = 1180;
    this.squealBand.Q.value = 5.0;
    this.squealAmp = ctx.createGain();
    this.squealAmp.gain.value = 0;
    this.squealLfo = ctx.createOscillator();
    this.squealLfo.type = 'square';
    this.squealLfo.frequency.value = 26;
    this.squealLfoDepth = ctx.createGain();
    this.squealLfoDepth.gain.value = 0;
    const toneMix = ctx.createGain();
    toneMix.gain.value = 0.55;
    this.squealOsc.connect(this.squealBand);
    this.squealTone.connect(toneMix);
    toneMix.connect(this.squealBand);
    this.squealBand.connect(this.squealAmp);
    this.squealAmp.connect(this.master);
    this.squealLfo.connect(this.squealLfoDepth);
    this.squealLfoDepth.connect(this.squealAmp.gain);
    this.squealOsc.start(t);
    this.squealTone.start(t);
    this.squealLfo.start(t);

    this.scrubSrc = startNoise();
    this.scrubLp = ctx.createBiquadFilter();
    this.scrubLp.type = 'lowpass';
    this.scrubLp.frequency.value = 380;
    this.scrubLp.Q.value = 0.9;
    this.scrubGain = ctx.createGain();
    this.scrubGain.gain.value = 0;
    this.scrubSrc.connect(this.scrubLp);
    this.scrubLp.connect(this.scrubGain);
    this.scrubGain.connect(this.master);
    this.scrubSrc.start(t);

    // --- gravel / dirt rattle: chopped band noise ---
    this.gravelSrc = startNoise();
    this.gravelBand = ctx.createBiquadFilter();
    this.gravelBand.type = 'bandpass';
    this.gravelBand.frequency.value = 2300;
    this.gravelBand.Q.value = 0.85;
    this.gravelAmp = ctx.createGain();
    this.gravelAmp.gain.value = 0;
    this.gravelLfo = ctx.createOscillator();
    this.gravelLfo.type = 'square';
    this.gravelLfo.frequency.value = 20;
    this.gravelLfoDepth = ctx.createGain();
    this.gravelLfoDepth.gain.value = 0;
    this.gravelSrc.connect(this.gravelBand);
    this.gravelBand.connect(this.gravelAmp);
    this.gravelAmp.connect(this.master);
    this.gravelLfo.connect(this.gravelLfoDepth);
    this.gravelLfoDepth.connect(this.gravelAmp.gain);
    this.gravelSrc.start(t);
    this.gravelLfo.start(t);

    // --- nitro sustain: jet noise + low rumble ---
    this.nitroSrc = startNoise();
    this.nitroBand = ctx.createBiquadFilter();
    this.nitroBand.type = 'bandpass';
    this.nitroBand.frequency.value = 1500;
    this.nitroBand.Q.value = 0.65;
    this.nitroAmp = ctx.createGain();
    this.nitroAmp.gain.value = 0;
    this.nitroLowOsc = ctx.createOscillator();
    this.nitroLowOsc.type = 'sine';
    this.nitroLowOsc.frequency.value = 60;
    this.nitroLowGain = ctx.createGain();
    this.nitroLowGain.gain.value = 0;
    this.nitroSrc.connect(this.nitroBand);
    this.nitroBand.connect(this.nitroAmp);
    this.nitroAmp.connect(this.master);
    this.nitroLowOsc.connect(this.nitroLowGain);
    this.nitroLowGain.connect(this.master);
    this.nitroSrc.start(t);
    this.nitroLowOsc.start(t);
  }

  private buildRivalVoices(): void {
    const ctx = this.ctx;
    const t = ctx.currentTime;
    for (let i = 0; i < MAX_RIVALS; i++) {
      const osc1 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc1.frequency.value = 70;
      const osc2 = ctx.createOscillator();
      osc2.type = 'square';
      osc2.frequency.value = 141;
      const osc2Gain = ctx.createGain();
      osc2Gain.gain.value = 0.35;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 600;
      lp.Q.value = 0.8;
      const eGain = ctx.createGain();
      eGain.gain.value = 0;

      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuf;
      noise.loop = true;
      const wBp = ctx.createBiquadFilter();
      wBp.type = 'bandpass';
      wBp.frequency.value = 900;
      wBp.Q.value = 1.2;
      const wGain = ctx.createGain();
      wGain.gain.value = 0;

      osc1.connect(lp);
      osc2.connect(osc2Gain);
      osc2Gain.connect(lp);
      lp.connect(eGain);
      noise.connect(wBp);
      wBp.connect(wGain);

      let pan: StereoPannerNode | null = null;
      if (typeof ctx.createStereoPanner === 'function') {
        pan = ctx.createStereoPanner();
        pan.pan.value = 0;
        eGain.connect(pan);
        wGain.connect(pan);
        pan.connect(this.master);
      } else {
        eGain.connect(this.master);
        wGain.connect(this.master);
      }

      osc1.start(t);
      osc2.start(t);
      noise.start(t, (i * 0.61) % NOISE_SECONDS);

      const idHash = (i * 37 + 11) % 7;
      this.rivalSlots.push({
        id: -1,
        src: null,
        osc1,
        osc2,
        osc2Gain,
        lp,
        eGain,
        noise,
        wBp,
        wGain,
        pan,
        timbrePitch: 0.86 + (idHash % 4) * 0.075,
        timbreCut: 0.8 + ((idHash * 3) % 5) * 0.1,
        kind: i,
        dist: 999,
        lastDist: 999,
        lastPassAt: -10,
      });
    }
    this.candSrc = [null, null, null, null];
    this.candDist = [0, 0, 0, 0];
  }

  // ===========================================================================
  // One-shot primitives
  // ===========================================================================

  private allow(key: string, minIntervalSec: number): boolean {
    const t = this.ctx.currentTime;
    const last = this.lastAt.get(key);
    if (last !== undefined && t - last < minIntervalSec) return false;
    this.lastAt.set(key, t);
    return true;
  }

  private runEvent(
    pan: number,
    label: string,
    build: (out: AudioNode) => AudioScheduledSourceNode | null,
  ): void {
    if (!this.ready || this.disposed || this.activeOneShots >= MAX_ONE_SHOTS) return;
    const ctx = this.ctx;
    let temp: StereoPannerNode | null = null;
    try {
      let out: AudioNode = this.master;
      if (typeof ctx.createStereoPanner === 'function') {
        temp = ctx.createStereoPanner();
        temp.pan.value = clamp(pan, -1, 1);
        temp.connect(this.master);
        out = temp;
      }
      const last = build(out);
      if (!last) {
        if (temp) {
          try {
            temp.disconnect();
          } catch {
            // ignore
          }
        }
        return;
      }
      this.activeOneShots++;
      this.eventCount++;
      this.lastEvent = label;
      const pannerRef = temp;
      last.onended = () => {
        this.activeOneShots = Math.max(0, this.activeOneShots - 1);
        if (pannerRef) {
          try {
            pannerRef.disconnect();
          } catch {
            // ignore
          }
        }
      };
    } catch {
      if (temp) {
        try {
          temp.disconnect();
        } catch {
          // ignore
        }
      }
    }
  }

  private addTone(
    out: AudioNode,
    type: OscillatorType,
    f0: number,
    f1: number,
    t0: number,
    attack: number,
    decay: number,
    peak: number,
  ): OscillatorNode {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = type;
    const a = Math.max(0.0006, attack);
    osc.frequency.setValueAtTime(Math.max(8, f0), t0);
    if (f1 !== f0) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(8, f1), t0 + a + decay);
    }
    const g = ctx.createGain();
    const p = Math.max(0.0003, peak);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(p, t0 + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + a + decay);
    osc.connect(g);
    g.connect(out);
    osc.start(t0);
    osc.stop(t0 + a + decay + 0.03);
    return osc;
  }

  private addNoise(
    out: AudioNode,
    filterType: BiquadFilterType,
    freq: number,
    freqEnd: number,
    q: number,
    t0: number,
    attack: number,
    decay: number,
    peak: number,
    rate = 1,
  ): AudioBufferSourceNode | null {
    if (!this.noiseBuf) return null;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const a = Math.max(0.0006, attack);
    const total = a + decay + 0.03;
    try {
      src.playbackRate.setValueAtTime(clamp(rate, 0.4, 2.5), t0);
    } catch {
      // ignore
    }
    const bufDur = this.noiseBuf.duration;
    const maxOff = Math.max(0, bufDur - total * clamp(rate, 0.4, 2.5) - 0.05);
    const off = Math.random() * maxOff;
    const f = ctx.createBiquadFilter();
    f.type = filterType;
    f.frequency.setValueAtTime(Math.max(20, freq), t0);
    if (freqEnd !== freq) {
      f.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + a + decay);
    }
    f.Q.value = q;
    const g = ctx.createGain();
    const p = Math.max(0.0003, peak);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(p, t0 + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + a + decay);
    src.connect(f);
    f.connect(g);
    g.connect(out);
    src.start(t0, off, Math.min(total, bufDur));
    src.stop(t0 + total + 0.01);
    return src;
  }

  private now(): number {
    return this.ctx.currentTime + 0.006;
  }

  // ===========================================================================
  // Public triggers — collisions & scrape
  // ===========================================================================

  /** Dry heavy punch; variant: 0 = front, 1 = rear, 2 = side. strength 0..1. */
  public triggerImpact(strength: number, pan = 0, variant = 0): void {
    if (!this.ready || this.disposed) return;
    const s = clamp(finiteOr(strength, 0.3), 0.05, 1);
    if (!this.allow('impact', 0.07)) return;
    const t0 = this.now();
    const v = variant === 1 ? 1 : variant === 2 ? 2 : 0;
    const f0 = v === 1 ? 92 : v === 2 ? 128 : 110;
    const f1 = v === 1 ? 30 : v === 2 ? 46 : 40;
    const bodyHz = v === 1 ? 250 : v === 2 ? 640 : 430;
    this.runEvent(pan, 'impact', (out) => {
      this.addNoise(out, 'bandpass', bodyHz, bodyHz * 0.55, 0.85, t0, 0.003, 0.055 + 0.09 * s, 0.13 + 0.22 * s, 1.0);
      if (s > 0.35) {
        this.addNoise(out, 'highpass', 2500, 2500, 0.7, t0, 0.002, 0.03 + 0.03 * s, 0.05 + 0.12 * s, 1.1);
      }
      if (s > 0.55) {
        this.addNoise(out, 'bandpass', 1050, 620, 2.4, t0 + 0.01, 0.004, 0.09 + 0.1 * s, 0.04 + 0.09 * s, 0.9);
      }
      return this.addTone(out, 'sine', f0, f1, t0, 0.004, 0.15 + 0.12 * s, 0.26 + 0.3 * s);
    });
  }

  /** Destructible prop hit; distinct short voice per material. strength 0..1. */
  public triggerPropHit(kind: WorldPropHitKind, strength: number, pan = 0): void {
    if (!this.ready || this.disposed) return;
    const s = clamp(finiteOr(strength, 0.3), 0.08, 1);
    if (!this.allow('prop', 0.045)) return;
    const t0 = this.now();
    const varPitch = 1 + (Math.random() - 0.5) * 0.14;

    switch (kind) {
      case 'cone':
      case 'delineator': {
        // Hollow PVC: soft "pock", resonant tube honk and a flex squeak
        const f = 255 * varPitch;
        this.runEvent(pan, 'prop:' + kind, (out) => {
          this.addTone(out, 'triangle', f * 1.1, f * 0.62, t0, 0.003, 0.075, 0.16 + 0.12 * s);
          this.addTone(out, 'triangle', f * 2.6, f * 1.7, t0 + 0.008, 0.004, 0.045, 0.05 + 0.05 * s);
          this.addNoise(out, 'bandpass', 470 * varPitch, 400 * varPitch, 7.5, t0, 0.002, 0.1, 0.14 + 0.1 * s, 1.0);
          return this.addTone(out, 'sine', f * 0.6, f * 0.4, t0 + 0.08, 0.004, 0.12, 0.08);
        });
        break;
      }
      case 'cardboard': {
        this.runEvent(pan, 'prop:cardboard', (out) => {
          this.addNoise(out, 'lowpass', 760 * varPitch, 300, 0.9, t0, 0.004, 0.085, 0.14 + 0.12 * s, 0.9);
          this.addNoise(out, 'bandpass', 1900, 900, 1.5, t0 + 0.006, 0.003, 0.05, 0.04 + 0.05 * s, 1.1);
          return this.addTone(out, 'sine', 98 * varPitch, 58, t0, 0.004, 0.1, 0.16 + 0.14 * s);
        });
        break;
      }
      case 'crate': {
        this.runEvent(pan, 'prop:crate', (out) => {
          this.addNoise(out, 'highpass', 1500, 1500, 0.8, t0, 0.002, 0.02, 0.1 + 0.08 * s, 1.1);
          this.addNoise(out, 'bandpass', 400 * varPitch, 320, 1.7, t0, 0.003, 0.065, 0.14 + 0.13 * s, 1.0);
          this.addTone(out, 'triangle', 182 * varPitch, 122, t0, 0.003, 0.08, 0.16 + 0.12 * s);
          this.addNoise(out, 'bandpass', 360 * varPitch, 300, 1.7, t0 + 0.058, 0.003, 0.05, 0.09 + 0.08 * s, 1.0);
          return this.addTone(out, 'triangle', 158 * varPitch, 108, t0 + 0.058, 0.003, 0.095, 0.12 + 0.1 * s);
        });
        break;
      }
      case 'bin':
      case 'bollard': {
        // Inharmonic metal clang
        const f = 310 * varPitch;
        this.runEvent(pan, 'prop:bin', (out) => {
          this.addNoise(out, 'bandpass', 1500, 760, 2.0, t0, 0.002, 0.03, 0.1 + 0.09 * s, 1.0);
          this.addTone(out, 'sine', 118, 58, t0, 0.004, 0.09, 0.12 + 0.12 * s);
          this.addTone(out, 'triangle', f * 3.62, f * 3.58, t0, 0.002, 0.09, (0.03 + 0.04 * s) * s);
          this.addTone(out, 'triangle', f * 2.38, f * 2.34, t0, 0.002, 0.15, (0.05 + 0.06 * s) * s);
          this.addTone(out, 'triangle', f * 1.52, f * 1.48, t0, 0.002, 0.22, 0.07 + 0.07 * s);
          return this.addTone(out, 'triangle', f, f * 0.985, t0, 0.002, 0.34, 0.1 + 0.1 * s);
        });
        break;
      }
      case 'sign':
      case 'chevron':
      case 'distBoard': {
        // Sheet-metal panel clatter + post knock
        this.runEvent(pan, 'prop:sign', (out) => {
          this.addNoise(out, 'bandpass', 1180 * varPitch, 880, 1.3, t0, 0.002, 0.065, 0.13 + 0.12 * s, 1.0);
          this.addNoise(out, 'highpass', 2600, 2600, 0.8, t0, 0.002, 0.028, 0.07 + 0.07 * s, 1.1);
          this.addTone(out, 'triangle', 372 * varPitch, 298, t0, 0.003, 0.055, 0.11 + 0.1 * s);
          this.addNoise(out, 'bandpass', 900 * varPitch, 720, 1.8, t0 + 0.05, 0.003, 0.05, 0.06 + 0.07 * s, 1.0);
          this.addTone(out, 'triangle', 320 * varPitch, 262, t0 + 0.05, 0.003, 0.06, 0.07 + 0.07 * s);
          return this.addNoise(out, 'bandpass', 1320, 1000, 1.4, t0 + 0.086, 0.003, 0.085, 0.05 + 0.06 * s, 0.95);
        });
        break;
      }
      case 'banner':
      case 'flag': {
        // Fabric rip + whip + wooden stake snap
        this.runEvent(pan, 'prop:banner', (out) => {
          this.addNoise(out, 'bandpass', 2600 * varPitch, 780, 1.35, t0, 0.006, 0.22, 0.13 + 0.1 * s, 1.0);
          this.addNoise(out, 'bandpass', 1500, 620, 2.0, t0 + 0.03, 0.008, 0.15, 0.06 + 0.07 * s, 1.15);
          this.addNoise(out, 'highpass', 1800, 1800, 0.8, t0, 0.002, 0.024, 0.09 + 0.08 * s, 1.1);
          this.addTone(out, 'sine', 165 * varPitch, 92, t0, 0.004, 0.08, 0.1 + 0.1 * s);
          return this.addNoise(out, 'bandpass', 1100, 460, 1.6, t0 + 0.07, 0.006, 0.16, 0.05 + 0.06 * s, 0.9);
        });
        break;
      }
      case 'pole':
      case 'lamp':
      default: {
        const f = 148 * varPitch;
        this.runEvent(pan, 'prop:pole', (out) => {
          this.addNoise(out, 'bandpass', 760, 260, 1.1, t0, 0.003, 0.13, 0.14 + 0.14 * s, 0.95);
          this.addNoise(out, 'highpass', 3000, 3000, 0.7, t0, 0.002, 0.05, 0.05 + 0.07 * s, 1.1);
          this.addTone(out, 'sine', f, 46, t0, 0.004, 0.3, 0.2 + 0.2 * s);
          this.addTone(out, 'triangle', f * 2.62, f * 2.55, t0, 0.002, 0.14, 0.05 + 0.06 * s);
          this.addTone(out, 'triangle', f * 1.64, f * 1.6, t0, 0.002, 0.24, 0.07 + 0.07 * s);
          return this.addTone(out, 'triangle', f * 1.01, f * 0.99, t0, 0.002, 0.38, 0.09 + 0.09 * s);
        });
        break;
      }
    }
  }

  /** Short low suspension thump for speed bumps / ditch / hard landings. */
  public triggerSuspensionThump(strength: number, pan = 0): void {
    if (!this.ready || this.disposed) return;
    const s = clamp(finiteOr(strength, 0.4), 0.08, 1);
    if (!this.allow('susp', 0.11)) return;
    const t0 = this.now();
    this.runEvent(pan, 'suspension', (out) => {
      this.addNoise(out, 'lowpass', 220, 120, 1.0, t0, 0.004, 0.055, 0.08 + 0.14 * s, 0.85);
      if (s > 0.6) {
        this.addNoise(out, 'bandpass', 1150, 700, 1.6, t0 + 0.008, 0.004, 0.05, 0.05 * s, 1.0);
      }
      return this.addTone(out, 'sine', 74, 36, t0, 0.004, 0.11 + 0.05 * s, 0.18 + 0.24 * s);
    });
  }

  // ===========================================================================
  // Public triggers — race chimes
  // ===========================================================================

  /** Start light beep (red) or long higher green tone. */
  public triggerStartLight(isGreen: boolean): void {
    if (!this.ready || this.disposed) return;
    if (!this.allow('startLight', 0.09)) return;
    const t0 = this.now();
    if (isGreen) {
      this.runEvent(0, 'startGreen', (out) => {
        this.addTone(out, 'sine', 987.8, 987.8, t0, 0.01, 0.52, 0.24);
        return this.addTone(out, 'triangle', 1975.5, 1975.5, t0, 0.012, 0.44, 0.09);
      });
    } else {
      this.runEvent(0, 'startBeep', (out) => {
        this.addTone(out, 'sine', 659.3, 659.3, t0, 0.006, 0.115, 0.2);
        return this.addTone(out, 'triangle', 1318.5, 1318.5, t0, 0.008, 0.095, 0.07);
      });
    }
  }

  /** Motorsport chime for lap-completed / victory samples (layered under playLapChime). */
  public triggerLapChime(isVictory: boolean): void {
    if (!this.ready || this.disposed) return;
    if (!this.allow('lapChime', 0.35)) return;
    const t0 = this.now();
    if (isVictory) {
      this.runEvent(0, 'chime:victory', (out) => {
        this.addTone(out, 'sine', 880, 880, t0, 0.008, 0.22, 0.13);
        this.addTone(out, 'sine', 1108.7, 1108.7, t0 + 0.09, 0.008, 0.22, 0.13);
        this.addTone(out, 'sine', 1318.5, 1318.5, t0 + 0.18, 0.008, 0.24, 0.13);
        this.addTone(out, 'sine', 1760, 1760, t0 + 0.27, 0.008, 0.32, 0.15);
        return this.addTone(out, 'sine', 2637, 2637, t0 + 0.36, 0.01, 0.36, 0.06);
      });
    } else {
      this.runEvent(0, 'chime:lap', (out) => {
        this.addTone(out, 'sine', 783.99, 783.99, t0, 0.006, 0.13, 0.12);
        return this.addTone(out, 'sine', 1046.5, 1046.5, t0 + 0.1, 0.006, 0.18, 0.13);
      });
    }
  }

  public triggerLapEvent(kind: WorldLapEventKind): void {
    if (!this.ready || this.disposed) return;
    if (kind === 'lap') {
      if (!this.allow('lapChime', 0.35)) return;
    } else if (!this.allow('lapEvent', 0.22)) {
      return;
    }
    const t0 = this.now();
    switch (kind) {
      case 'best':
        this.runEvent(0, 'chime:best', (out) => {
          this.addTone(out, 'sine', 880, 880, t0, 0.006, 0.16, 0.12);
          this.addTone(out, 'sine', 1174.7, 1174.7, t0 + 0.085, 0.006, 0.16, 0.12);
          this.addTone(out, 'sine', 1568, 1568, t0 + 0.17, 0.006, 0.2, 0.13);
          return this.addTone(out, 'sine', 2349.3, 2349.3, t0 + 0.255, 0.008, 0.3, 0.06);
        });
        break;
      case 'final':
        this.runEvent(0, 'chime:final', (out) => {
          this.addTone(out, 'triangle', 261.6, 261.6, t0, 0.008, 0.24, 0.1);
          this.addTone(out, 'sine', 659.3, 659.3, t0 + 0.1, 0.006, 0.15, 0.13);
          this.addTone(out, 'sine', 659.3, 659.3, t0 + 0.25, 0.006, 0.15, 0.13);
          return this.addTone(out, 'sine', 880, 880, t0 + 0.4, 0.006, 0.28, 0.14);
        });
        break;
      case 'positionGain':
        this.runEvent(0, 'chime:pos+', (out) => {
          this.addTone(out, 'triangle', 740, 740, t0, 0.004, 0.09, 0.12);
          return this.addTone(out, 'triangle', 987.8, 987.8, t0 + 0.085, 0.004, 0.15, 0.14);
        });
        break;
      case 'positionLoss':
        this.runEvent(0, 'chime:pos-', (out) => {
          this.addTone(out, 'triangle', 698.5, 698.5, t0, 0.004, 0.1, 0.11);
          return this.addTone(out, 'triangle', 523.3, 523.3, t0 + 0.085, 0.004, 0.16, 0.12);
        });
        break;
      case 'finish':
        this.runEvent(0, 'chime:finish', (out) => {
          this.addTone(out, 'sine', 523.3, 523.3, t0, 0.008, 0.3, 0.12);
          this.addTone(out, 'sine', 659.3, 659.3, t0 + 0.09, 0.008, 0.3, 0.12);
          this.addTone(out, 'sine', 784, 784, t0 + 0.18, 0.008, 0.32, 0.13);
          this.addTone(out, 'sine', 1046.5, 1046.5, t0 + 0.27, 0.008, 0.36, 0.14);
          return this.addTone(out, 'sine', 1568, 1568, t0 + 0.38, 0.01, 0.48, 0.08);
        });
        break;
      case 'finishLine':
        this.runEvent(0, 'finishLine', (out) => {
          this.addNoise(out, 'bandpass', 2100, 600, 1.2, t0, 0.01, 0.12, 0.09, 1.0);
          this.addTone(out, 'sine', 1174.7, 1174.7, t0 + 0.04, 0.006, 0.16, 0.12);
          return this.addTone(out, 'sine', 1568, 1568, t0 + 0.12, 0.006, 0.24, 0.13);
        });
        break;
      case 'lap':
      default:
        this.runEvent(0, 'chime:lap', (out) => {
          this.addTone(out, 'sine', 783.99, 783.99, t0, 0.006, 0.13, 0.12);
          return this.addTone(out, 'sine', 1046.5, 1046.5, t0 + 0.1, 0.006, 0.18, 0.13);
        });
        break;
    }
  }

  // ===========================================================================
  // Public triggers — nitro
  // ===========================================================================

  public triggerNitroStart(): void {
    if (!this.ready || this.disposed) return;
    if (!this.allow('nitroStart', 0.25)) return;
    const t0 = this.now();
    this.runEvent(0, 'nitroStart', (out) => {
      this.addNoise(out, 'bandpass', 280, 2600, 0.9, t0, 0.022, 0.3, 0.32, 1.0);
      this.addNoise(out, 'highpass', 3200, 3200, 0.7, t0 + 0.01, 0.02, 0.28, 0.1, 1.1);
      this.addTone(out, 'sine', 56, 92, t0, 0.02, 0.26, 0.27);
      this.addTone(out, 'sawtooth', 64, 128, t0, 0.02, 0.2, 0.035);
      return this.addNoise(out, 'bandpass', 1400, 3200, 0.8, t0 + 0.05, 0.02, 0.34, 0.1, 1.0);
    });
  }

  public triggerBlowOff(): void {
    if (!this.ready || this.disposed) return;
    if (!this.allow('nitroOff', 0.2)) return;
    const t0 = this.now();
    this.runEvent(0, 'blowOff', (out) => {
      this.addNoise(out, 'highpass', 1500, 1500, 0.75, t0, 0.008, 0.32, 0.17, 1.15);
      this.addNoise(out, 'bandpass', 950, 1400, 2.0, t0 + 0.01, 0.01, 0.18, 0.1, 1.0);
      this.addTone(out, 'sine', 460, 190, t0, 0.008, 0.09, 0.035);
      return this.addNoise(out, 'bandpass', 2400, 4600, 1.4, t0 + 0.04, 0.02, 0.26, 0.07, 1.0);
    });
  }

  // ===========================================================================
  // Bridge joints / timber plank seams
  // ===========================================================================

  private triggerSeam(zone: number, intensity: number, pan = 0): void {
    if (!this.ready || this.disposed) return;
    if (!this.allow('seam', 0.05)) return;
    const s = clamp(intensity, 0.15, 1);
    const t0 = this.now();
    this.seamFlip = this.seamFlip ? 0 : 1;
    const flip = this.seamFlip ? 1.0 : 0.9;
    if (zone === 2) {
      // Timber boardwalk planks: woody "toc-toc"
      const f = (zone === 2 ? 205 : 205) * flip;
      this.runEvent(pan, 'seam:timber', (out) => {
        this.addNoise(out, 'bandpass', 820 * flip, 640, 2.0, t0, 0.003, 0.026, 0.05 + 0.07 * s, 1.0);
        this.addTone(out, 'triangle', f, f * 0.68, t0, 0.003, 0.05, 0.08 + 0.1 * s);
        this.addNoise(out, 'bandpass', 760, 600, 2.0, t0 + 0.032, 0.003, 0.024, 0.04 + 0.06 * s, 1.0);
        return this.addTone(out, 'triangle', f * 0.88, f * 0.6, t0 + 0.032, 0.003, 0.07, 0.07 + 0.09 * s);
      });
    } else {
      // Concrete / steel expansion joint: sharp "clack-clack"
      const f = 128 * flip;
      this.runEvent(pan, 'seam:joint', (out) => {
        this.addNoise(out, 'bandpass', 540, 380, 1.5, t0, 0.002, 0.03, 0.06 + 0.08 * s, 1.0);
        this.addTone(out, 'sine', f, f * 0.5, t0, 0.003, 0.05, 0.1 + 0.11 * s);
        this.addNoise(out, 'bandpass', 500, 360, 1.5, t0 + 0.028, 0.002, 0.03, 0.05 + 0.07 * s, 1.0);
        return this.addTone(out, 'sine', f * 0.86, f * 0.45, t0 + 0.028, 0.003, 0.075, 0.08 + 0.1 * s);
      });
    }
  }

  // ===========================================================================
  // Rival pass-by voices
  // ===========================================================================

  private triggerRivalPass(kind: number, pan: number, strength: number): void {
    if (!this.ready || this.disposed) return;
    if (!this.allow('rivalPass', 0.22)) return;
    const s = clamp(strength, 0.25, 1);
    const t0 = this.now();
    switch (kind % 4) {
      case 0:
        // tire chirp
        this.runEvent(pan, 'rival:chirp', (out) => {
          this.addNoise(out, 'bandpass', 1600, 950, 3.2, t0, 0.012, 0.13, 0.05 + 0.06 * s, 1.0);
          return this.addTone(out, 'triangle', 1240, 1010, t0, 0.012, 0.1, 0.02 + 0.03 * s);
        });
        break;
      case 1:
        // turbo blow-off hiss
        this.runEvent(pan, 'rival:bov', (out) => {
          this.addNoise(out, 'bandpass', 1000, 2600, 1.6, t0, 0.01, 0.12, 0.04 + 0.05 * s, 1.0);
          return this.addNoise(out, 'highpass', 2000, 2000, 1.0, t0, 0.012, 0.22, 0.05 + 0.06 * s, 1.1);
        });
        break;
      case 2:
        // exhaust crackle pop
        this.runEvent(pan, 'rival:pop', (out) => {
          this.addNoise(out, 'bandpass', 320, 180, 1.1, t0, 0.002, 0.06, 0.09 + 0.1 * s, 1.0);
          return this.addTone(out, 'sine', 94, 52, t0, 0.003, 0.085, 0.1 + 0.1 * s);
        });
        break;
      default:
        // raspy straight-cut exhaust flutter
        this.runEvent(pan, 'rival:rasp', (out) => {
          this.addNoise(out, 'bandpass', 640, 520, 1.8, t0, 0.006, 0.1, 0.07 + 0.08 * s, 1.0);
          this.addNoise(out, 'bandpass', 600, 500, 1.8, t0 + 0.045, 0.006, 0.09, 0.05 + 0.06 * s, 1.0);
          return this.addTone(out, 'sawtooth', 138, 112, t0, 0.008, 0.11, 0.035 + 0.03 * s);
        });
        break;
    }
  }

  private updateRivals(s: WorldSfxState, now: number): void {
    const rivals = s.rivals;
    const l = s.listener;
    const slots = this.rivalSlots;
    if (!rivals || rivals.length === 0 || !l || slots.length === 0) {
      for (let i = 0; i < slots.length; i++) {
        const slot = slots[i];
        if (slot.id !== -1) {
          slot.id = -1;
          slot.src = null;
          slot.eGain.gain.setTargetAtTime(0, now, 0.06);
          slot.wGain.gain.setTargetAtTime(0, now, 0.06);
        }
      }
      return;
    }

    // pick up to MAX_RIVALS nearest rivals (insertion into tiny fixed arrays, no alloc)
    let candCount = 0;
    for (let i = 0; i < rivals.length; i++) {
      const r = rivals[i];
      if (!r || !Number.isFinite(r.posX) || !Number.isFinite(r.posZ)) continue;
      const dx = r.posX - l.posX;
      const dy = r.posY - l.posY;
      const dz = r.posZ - l.posZ;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > 80 * 80) continue;
      const d = Math.sqrt(d2);
      if (candCount < MAX_RIVALS) {
        this.candSrc[candCount] = r;
        this.candDist[candCount] = d;
        candCount++;
        // keep sorted ascending by distance
        for (let k = candCount - 1; k > 0; k--) {
          if (this.candDist[k] < this.candDist[k - 1]) {
            const td = this.candDist[k];
            this.candDist[k] = this.candDist[k - 1];
            this.candDist[k - 1] = td;
            const tr = this.candSrc[k];
            this.candSrc[k] = this.candSrc[k - 1];
            this.candSrc[k - 1] = tr;
          } else break;
        }
      } else if (d < this.candDist[MAX_RIVALS - 1]) {
        let pos = MAX_RIVALS - 1;
        while (pos > 0 && d < this.candDist[pos - 1]) {
          this.candDist[pos] = this.candDist[pos - 1];
          this.candSrc[pos] = this.candSrc[pos - 1];
          pos--;
        }
        this.candDist[pos] = d;
        this.candSrc[pos] = r;
      }
    }

    // drop slots whose rival is no longer among the nearest
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      if (slot.id === -1) continue;
      let still = false;
      for (let c = 0; c < candCount; c++) {
        const r = this.candSrc[c];
        if (r && r.id === slot.id) {
          still = true;
          break;
        }
      }
      if (!still) {
        slot.id = -1;
        slot.src = null;
        slot.dist = 999;
        slot.lastDist = 999;
      }
    }

    // assign free slots to nearest unassigned candidates (steal farthest if needed)
    for (let c = 0; c < candCount; c++) {
      const r = this.candSrc[c];
      if (!r) continue;
      let assigned = false;
      for (let i = 0; i < slots.length; i++) {
        if (slots[i].id === r.id) {
          assigned = true;
          break;
        }
      }
      if (assigned) continue;
      let target = -1;
      for (let i = 0; i < slots.length; i++) {
        if (slots[i].id === -1) {
          target = i;
          break;
        }
      }
      if (target === -1) {
        let worst = -1;
        let worstDist = -1;
        for (let i = 0; i < slots.length; i++) {
          if (slots[i].dist > worstDist) {
            worstDist = slots[i].dist;
            worst = i;
          }
        }
        if (worst >= 0 && worstDist > this.candDist[c]) {
          target = worst;
        }
      }
      if (target >= 0) {
        const slot = slots[target];
        slot.id = r.id;
        slot.src = r;
        slot.kind = Math.abs(Math.floor(r.id)) % 4;
        slot.timbrePitch = 0.86 + ((Math.abs(Math.floor(r.id)) * 7) % 4) * 0.075;
        slot.timbreCut = 0.8 + ((Math.abs(Math.floor(r.id)) * 11) % 5) * 0.1;
        slot.dist = 999;
        slot.lastDist = 999;
        slot.lastPassAt = -10;
      }
    }

    const rgtX = l.fwdZ;
    const rgtZ = -l.fwdX;
    const interiorScale = s.isInteriorCamera ? 0.62 : 1.0;

    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      const r = slot.src;
      if (!r) {
        slot.eGain.gain.setTargetAtTime(0, now, 0.06);
        slot.wGain.gain.setTargetAtTime(0, now, 0.06);
        continue;
      }
      const dx = r.posX - l.posX;
      const dy = r.posY - l.posY;
      const dz = r.posZ - l.posZ;
      const dist = Math.max(0.4, Math.sqrt(dx * dx + dy * dy + dz * dz));
      const inv = 1 / dist;
      const ux = dx * inv;
      const uy = dy * inv;
      const uz = dz * inv;
      const vClose = (l.vx - r.vx) * ux + l.vy * uy + (l.vz - r.vz) * uz;
      const clampedV = clamp(vClose, -80, 80);
      const dop = clamp(343 / (343 - clampedV), 0.74, 1.36);
      const atten = 1 / (1 + (dist / 6.5) * (dist / 6.5));
      const thr = clamp(finiteOr(r.throttle, 0.3), 0, 1);
      const rpm = clamp(finiteOr(r.rpm, 1500), 650, 7200);

      const baseHz = clamp((46 + rpm * 0.078) * slot.timbrePitch * dop, 32, 720);
      slot.osc1.frequency.setTargetAtTime(baseHz, now, 0.05);
      slot.osc2.frequency.setTargetAtTime(baseHz * 2.02, now, 0.05);
      slot.osc2Gain.gain.setTargetAtTime(0.22 + 0.2 * thr, now, 0.08);
      const lpHz = (240 + 1450 * atten) * slot.timbreCut * (0.55 + 0.45 * thr) * dop * (0.7 + 0.3 * interiorScale);
      slot.lp.frequency.setTargetAtTime(clamp(lpHz, 180, 5200), now, 0.06);
      if (slot.pan) {
        const lateral = clamp(((dx * rgtX + dz * rgtZ) * inv) * 1.35, -1, 1);
        slot.pan.pan.setTargetAtTime(lateral * clamp(atten * 2.2, 0, 1), now, 0.05);
      }
      const closeBoost = dist < 11 ? 1.5 : 1.0;
      const eVol = atten * (0.07 + thr * 0.12) * closeBoost * interiorScale;
      slot.eGain.gain.setTargetAtTime(clamp(eVol, 0, 0.3), now, 0.06);

      const closingAbs = Math.abs(vClose);
      const nearWhoosh = dist < 9 ? 0.07 * (1 - dist / 9) : 0;
      const whooshVol =
        atten * (clamp(closingAbs / 18, 0, 1) * (dist < 18 ? 0.24 : 0.09) + nearWhoosh) * interiorScale;
      slot.wGain.gain.setTargetAtTime(clamp(whooshVol, 0, 0.3), now, 0.05);
      slot.wBp.frequency.setTargetAtTime(480 + clamp(closingAbs / 24, 0, 1) * 1600, now, 0.06);
      try {
        slot.noise.playbackRate.setTargetAtTime(dop, now, 0.06);
      } catch {
        // ignore
      }

      if (dist < 8.5 && slot.lastDist >= 8.5 && now - slot.lastPassAt > 2.2) {
        slot.lastPassAt = now;
        const lateral = clamp(((dx * rgtX + dz * rgtZ) * inv) * 1.2, -1, 1);
        this.triggerRivalPass(slot.kind, lateral, clamp(closingAbs / 18, 0.3, 1));
      }
      slot.dist = dist;
      slot.lastDist = dist;
    }
  }

  // ===========================================================================
  // Per-frame update
  // ===========================================================================

  public update(dt: number, s: WorldSfxState): void {
    if (!this.ready || this.disposed) return;
    const d = Math.max(0.001, Math.min(0.05, finiteOr(dt, 0.016)));
    const now = this.ctx.currentTime;

    const speed = finiteOr(s.speedMs, 0);
    const absSpeed = Math.abs(speed);
    const speedNorm = clamp(absSpeed / 56, 0, 1);
    const interior = s.isInteriorCamera ? 0.8 : 1.0;

    // --- wall scrape: metallic hiss + spark crackle proportional to wallScrape ---
    if (this.scrapeOut && this.scrapeBand && this.scrapeRing && this.scrapeSparkGain && this.scrapeSrc) {
      const ws = clamp(finiteOr(s.wallScrape, 0), 0, 1);
      const active = ws > 0.03 && absSpeed > 1.0;
      const level = active ? Math.min(0.34, ws * (0.08 + 0.2 * speedNorm) * interior) : 0;
      this.scrapeOut.gain.setTargetAtTime(level, now, active ? 0.025 : 0.05);
      if (active) {
        this.scrapeBand.frequency.setTargetAtTime(1250 + (0.3 + 0.7 * speedNorm) * 1650, now, 0.04);
        this.scrapeBand.Q.setTargetAtTime(1.25 + ws * 0.6, now, 0.05);
        this.scrapeRing.frequency.setTargetAtTime(2300 + speedNorm * 750 + ws * 180, now, 0.04);
        try {
          this.scrapeSrc.playbackRate.setTargetAtTime(0.82 + speedNorm * 0.55 + ws * 0.12, now, 0.05);
        } catch {
          // ignore
        }
        this.flickerPhase += d * (42 + speedNorm * 95);
        const flick =
          0.42 +
          0.58 *
            Math.abs(Math.sin(this.flickerPhase) * Math.sin(this.flickerPhase * 2.17 + 1.3));
        this.scrapeSparkGain.gain.setTargetAtTime(ws * (0.25 + 0.5 * flick) * speedNorm, now, 0.012);
      } else {
        this.scrapeSparkGain.gain.setTargetAtTime(0, now, 0.03);
      }
    }

    // --- tire squeal reinforcement (rubbery, stick-slip AM) ---
    if (
      this.squealAmp &&
      this.squealBand &&
      this.squealOsc &&
      this.squealTone &&
      this.squealLfo &&
      this.squealLfoDepth
    ) {
      const slip = clamp((finiteOr(s.tireSlip, 0) - 0.16) / 0.7, 0, 1);
      const lat = clamp((Math.abs(finiteOr(s.latAccel, 0)) / 9.81 - 0.72) / 0.9, 0, 1);
      const hb = s.handbrake && absSpeed > 2.2 ? clamp(0.55 + speedNorm * 0.3, 0, 1) : 0;
      const off = clamp(finiteOr(s.offRoadBlend, 0), 0, 1);
      const rip = Math.max(slip, lat * 0.9, hb);
      const on = rip > 0.07 && absSpeed > 2.4 && off < 0.75;
      const level = on
        ? Math.min(0.17, Math.pow(rip, 1.3) * 0.18) * interior * (1 - off * 0.8)
        : 0;
      this.squealAmp.gain.setTargetAtTime(level * 0.66, now, 0.03);
      this.squealLfoDepth.gain.setTargetAtTime(level * 0.34, now, 0.03);
      if (on) {
        this.squealOsc.frequency.setTargetAtTime(505 + rip * 185 + speedNorm * 42, now, 0.05);
        this.squealTone.frequency.setTargetAtTime((505 + rip * 185 + speedNorm * 42) * 1.502, now, 0.05);
        this.squealBand.frequency.setTargetAtTime(1040 + rip * 620 + speedNorm * 140, now, 0.05);
        this.squealBand.Q.setTargetAtTime(4.2 + rip * 3.0, now, 0.06);
        this.squealLfo.frequency.setTargetAtTime(22 + rip * 25 + speedNorm * 9, now, 0.05);
      }
      if (this.scrubGain) {
        const scrub = on ? Math.min(0.085, rip * 0.1) * interior : 0;
        this.scrubGain.gain.setTargetAtTime(scrub, now, 0.04);
      }
    }

    // --- off-road gravel / dirt rattle ---
    if (this.gravelAmp && this.gravelBand && this.gravelLfo && this.gravelLfoDepth) {
      const off = clamp(finiteOr(s.offRoadBlend, 0), 0, 1);
      const gOn = off * clamp((absSpeed - 1.2) / 6, 0, 1);
      const base = gOn * 0.07 * (s.isInteriorCamera ? 0.62 : 1.0);
      this.gravelAmp.gain.setTargetAtTime(base, now, 0.05);
      this.gravelLfoDepth.gain.setTargetAtTime(base * 0.62, now, 0.05);
      if (gOn > 0.01) {
        this.gravelBand.frequency.setTargetAtTime(1750 + speedNorm * 1900, now, 0.08);
        this.gravelLfo.frequency.setTargetAtTime(13 + absSpeed * 1.15, now, 0.08);
      }
    }

    // --- nitro: ignition burst on engage, sustain loop, blow-off on release ---
    const nitroNow = Boolean(s.nitroActive);
    if (nitroNow && !this.prevNitro) this.triggerNitroStart();
    if (!nitroNow && this.prevNitro) this.triggerBlowOff();
    this.prevNitro = nitroNow;
    if (this.nitroAmp && this.nitroBand && this.nitroLowGain && this.nitroLowOsc) {
      const nScale = s.isInteriorCamera ? 0.6 : 1.0;
      const thr = clamp(finiteOr(s.throttle, 0), 0, 1);
      // Stronger jet rush (was 0.055+0.03*thr, barely audible next to the V8): scales with speed.
      const target = nitroNow ? (0.085 + thr * 0.045 + 0.035 * speedNorm) * nScale : 0;
      this.nitroAmp.gain.setTargetAtTime(target, now, nitroNow ? 0.07 : 0.12);
      this.nitroLowGain.gain.setTargetAtTime(nitroNow ? 0.075 * (0.7 + 0.3 * speedNorm) * nScale : 0, now, 0.1);
      if (nitroNow) {
        this.nitroBand.frequency.setTargetAtTime(1050 + speedNorm * 1500 + thr * 500, now, 0.1);
        this.nitroLowOsc.frequency.setTargetAtTime(54 + speedNorm * 18, now, 0.1);
      }
    }

    // --- bridge expansion joints & timber deck plank seams ---
    if (s.hasPose) {
      const px = finiteOr(s.playerX, 0);
      const pz = finiteOr(s.playerZ, 0);
      this.zoneTimer -= d;
      if (this.zoneTimer <= 0) {
        this.zoneTimer = 0.18;
        if (Math.abs(px - TIMBER_X) < TIMBER_HALF_X && Math.abs(pz - TIMBER_Z) < TIMBER_HALF_Z) {
          this.zone = 2;
        } else if (isOverBridgeDeck(px, pz)) {
          this.zone = 1;
        } else {
          this.zone = 0;
        }
      }
      if (this.zone !== 0 && absSpeed > 4.0) {
        const spacing = this.zone === 2 ? 3.1 : 7.4;
        this.seamPhase += (absSpeed * d) / spacing;
        if (this.seamPhase >= 1) {
          this.seamPhase -= Math.floor(this.seamPhase);
          this.triggerSeam(this.zone, clamp(absSpeed / 42, 0.25, 1), 0);
        }
      } else if (absSpeed <= 4.0) {
        this.seamPhase = 0;
      }
    }

    // --- vertical shock / bump detection: sudden speed loss on rough surfaces ---
    const dv = absSpeed - this.prevAbsSpeed;
    this.prevAbsSpeed = absSpeed;
    if (d > 0.0005 && absSpeed > 3 && dv < -0.6 && dv / d < -16) {
      const rough = clamp(finiteOr(s.curbBlend, 0), 0, 1);
      if (rough > 0.12 || this.zone !== 0 || finiteOr(s.offRoadBlend, 0) > 0.2) {
        this.triggerSuspensionThump(clamp(-dv / 7, 0.25, 1), 0);
      }
    }
    // curb lip strike (rising edge)
    const curb = clamp(finiteOr(s.curbBlend, 0), 0, 1);
    if (curb >= 0.42 && this.prevCurb < 0.3 && absSpeed > 3.5) {
      this.triggerSuspensionThump(clamp(0.25 + absSpeed / 90, 0.25, 0.8), 0);
    }
    this.prevCurb = curb;

    // --- rivals pass-by ---
    this.updateRivals(s, now);
  }

  // ===========================================================================
  // Teardown
  // ===========================================================================

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.ready = false;
    const stop = (n: { stop?: (t?: number) => void } | null) => {
      if (n && typeof n.stop === 'function') {
        try {
          n.stop();
        } catch {
          // ignore
        }
      }
    };
    stop(this.scrapeSrc);
    stop(this.squealOsc);
    stop(this.squealTone);
    stop(this.squealLfo);
    stop(this.scrubSrc);
    stop(this.gravelSrc);
    stop(this.gravelLfo);
    stop(this.nitroSrc);
    stop(this.nitroLowOsc);
    for (let i = 0; i < this.rivalSlots.length; i++) {
      const slot = this.rivalSlots[i];
      stop(slot.osc1);
      stop(slot.osc2);
      stop(slot.noise);
      try {
        slot.eGain.disconnect();
        slot.wGain.disconnect();
        slot.pan?.disconnect();
      } catch {
        // ignore
      }
    }
    this.rivalSlots.length = 0;
    try {
      this.master.disconnect();
    } catch {
      // ignore
    }
    this.lastAt.clear();
  }
}
