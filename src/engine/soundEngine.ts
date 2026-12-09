import { getAssetUrl } from '../utils/assets';
import type { NpcAudioSource } from './npcRacers';

type AudioAssetKey =
  | 'v8_on_840'
  | 'v8_off_840'
  | 'v8_on_1400'
  | 'v8_off_1400'
  | 'v8_on_2100'
  | 'v8_off_2100'
  | 'v8_on_2900'
  | 'v8_off_2900'
  | 'v8_on_3700'
  | 'v8_off_3700'
  | 'v8_on_4500'
  | 'v8_off_4500'
  | 'v8_on_5400'
  | 'v8_off_5400'
  | 'road_roll'
  | 'wind_rush'
  | 'gravel_curb'
  | 'exhaust_pop1'
  | 'exhaust_pop2'
  | 'exhaust_pop3'
  | 'upshift_bark'
  | 'engine_start'
  | 'gear_shift'
  | 'horn'
  | 'impact_heavy'
  | 'impact_pole'
  | 'impact_stake'
  | 'countdown_beep'
  | 'countdown_go'
  | 'lap_chime'
  | 'victory_chime'
  | 'turn_blinker';

const AUDIO_ASSET_URLS: Record<AudioAssetKey, string> = {
  v8_on_840: getAssetUrl('audio/v8_on_840.wav'),
  v8_off_840: getAssetUrl('audio/v8_off_840.wav'),
  v8_on_1400: getAssetUrl('audio/v8_on_1400.wav'),
  v8_off_1400: getAssetUrl('audio/v8_off_1400.wav'),
  v8_on_2100: getAssetUrl('audio/v8_on_2100.wav'),
  v8_off_2100: getAssetUrl('audio/v8_off_2100.wav'),
  v8_on_2900: getAssetUrl('audio/v8_on_2900.wav'),
  v8_off_2900: getAssetUrl('audio/v8_off_2900.wav'),
  v8_on_3700: getAssetUrl('audio/v8_on_3700.wav'),
  v8_off_3700: getAssetUrl('audio/v8_off_3700.wav'),
  v8_on_4500: getAssetUrl('audio/v8_on_4500.wav'),
  v8_off_4500: getAssetUrl('audio/v8_off_4500.wav'),
  v8_on_5400: getAssetUrl('audio/v8_on_5400.wav'),
  v8_off_5400: getAssetUrl('audio/v8_off_5400.wav'),
  road_roll: getAssetUrl('audio/road_roll.wav'),
  wind_rush: getAssetUrl('audio/wind_rush.wav'),
  gravel_curb: getAssetUrl('audio/gravel_curb.wav'),
  exhaust_pop1: getAssetUrl('audio/exhaust_pop1.wav'),
  exhaust_pop2: getAssetUrl('audio/exhaust_pop2.wav'),
  exhaust_pop3: getAssetUrl('audio/exhaust_pop3.wav'),
  upshift_bark: getAssetUrl('audio/upshift_bark.wav'),
  engine_start: getAssetUrl('audio/engine_start.wav'),
  gear_shift: getAssetUrl('audio/gear_shift.wav'),
  horn: getAssetUrl('audio/horn.wav'),
  impact_heavy: getAssetUrl('audio/impact_heavy.wav'),
  impact_pole: getAssetUrl('audio/impact_pole.wav'),
  impact_stake: getAssetUrl('audio/impact_stake.wav'),
  countdown_beep: getAssetUrl('audio/countdown_beep.wav'),
  countdown_go: getAssetUrl('audio/countdown_go.wav'),
  lap_chime: getAssetUrl('audio/lap_chime.wav'),
  victory_chime: getAssetUrl('audio/victory_chime.wav'),
  turn_blinker: getAssetUrl('audio/turn_blinker.wav'),
};

const TIRE_RESONANT_BANDS_HZ = [790, 1150, 1590, 2240] as const;

interface LoopChannel {
  source: AudioBufferSourceNode;
  gain: GainNode;
}

export interface AudioListenerState {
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

interface NpcEngineVoice {
  id: number;
  source: AudioBufferSourceNode;
  filter: BiquadFilterNode;
  gain: GainNode;
  panner: PannerNode;
}

export class V8SoundEngine {
  private ctx: AudioContext | null = null;
  private buffers = new Map<AudioAssetKey, AudioBuffer>();
  private loadPromise: Promise<void> | null = null;

  private v8Bank1Saw: OscillatorNode | null = null;
  private v8Bank1Pulse: OscillatorNode | null = null;
  private v8Bank2Saw: OscillatorNode | null = null;
  private v8Bank2Pulse: OscillatorNode | null = null;
  private v8SubOsc: OscillatorNode | null = null;
  private v8CrossPlaneOsc: OscillatorNode | null = null;
  private v8Bank1Gain: GainNode | null = null;
  private v8Bank2Gain: GainNode | null = null;
  private v8SubGain: GainNode | null = null;
  private v8SubModGain: GainNode | null = null;
  private v8ModGain1: GainNode | null = null;
  private v8ModGain2: GainNode | null = null;
  private v8PitchMod1: GainNode | null = null;
  private v8PitchMod2: GainNode | null = null;
  private v8TextureNoiseSrc: AudioBufferSourceNode | null = null;
  private v8ExhaustFilter: BiquadFilterNode | null = null;
  private v8ExhaustGain: GainNode | null = null;
  private v8ExhaustLopeGain: GainNode | null = null;
  private v8IntakeFilter: BiquadFilterNode | null = null;
  private v8IntakeGain: GainNode | null = null;
  private engineBus: GainNode | null = null;
  private tireNoiseSrc: AudioBufferSourceNode | null = null;
  private tireJitterOscA: OscillatorNode | null = null;
  private tireJitterOscB: OscillatorNode | null = null;
  private tireScrubFilter: BiquadFilterNode | null = null;
  private tireScrubGain: GainNode | null = null;
  private tireBandFilters: BiquadFilterNode[] = [];
  private tireBandGains: GainNode[] = [];
  private tireJitterGainsA: GainNode[] = [];
  private tireJitterGainsB: GainNode[] = [];
  private tireDriveGain: GainNode | null = null;
  private tireMasterGain: GainNode | null = null;
  private roadChannel: LoopChannel | null = null;
  private windChannel: LoopChannel | null = null;
  private windHighpass: BiquadFilterNode | null = null;
  private windLowpass: BiquadFilterNode | null = null;
  private windHighshelf: BiquadFilterNode | null = null;
  private gravelChannel: LoopChannel | null = null;
  private gravelToneFilter: BiquadFilterNode | null = null;
  private scrapeSrc: AudioBufferSourceNode | null = null;
  private scrapeBandFilter: BiquadFilterNode | null = null;
  private scrapePeakFilter: BiquadFilterNode | null = null;
  private scrapeGain: GainNode | null = null;

  private enginePreDrive: GainNode | null = null;
  private loadLowpass: BiquadFilterNode | null = null;
  private blockMidLowPeak: BiquadFilterNode | null = null;
  private perspectiveLowpass: BiquadFilterNode | null = null;
  private masterGain: GainNode | null = null;
  private masterCompressor: DynamicsCompressorNode | null = null;
  private userVolumeGain: GainNode | null = null;
  private userVolume = 1.0;
  private ambienceBus: GainNode | null = null;
  private ambienceDry: GainNode | null = null;
  private ambienceConvolver: ConvolverNode | null = null;
  private ambienceWet: GainNode | null = null;
  private ambienceIrBuf: AudioBuffer | null = null;
  private npcVoices = new Map<number, NpcEngineVoice>();

  private backfireNoiseBuf: AudioBuffer | null = null;
  private tirePinkNoiseBuf: AudioBuffer | null = null;
  private scrapeNoiseBuf: AudioBuffer | null = null;
  private backfireShaper: WaveShaperNode | null = null;
  private backfireMasterGain: GainNode | null = null;
  private backfireEchoDelay: DelayNode | null = null;
  private pendingBackfireFlashes: Array<{ fireAtMs: number; intensity: number }> = [];

  private loopsActive = false;
  private enabled = false;
  private isInteriorCamera = false;
  private smoothedThrottle = 0;
  private prevThrottle = 0;
  private recentPeakThrottle = 0;
  private prevRpm = 840;
  private overrunBurble = 0;
  private lastPopAtMs = 0;
  private lastRevCutAtMs = 0;
  private lastBarkAtMs = 0;
  private lastStarterAtMs = 0;
  private curbPhase = 0;
  private curbBlockPhase = 0;
  private lastCurbPulseAtMs = 0;
  private wasOnCurb = false;
  private pendingStarter = false;

  private ensureContext(): AudioContext | null {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      if (!this.ctx) {
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  private ensureBuffersLoaded(): Promise<void> {
    const ctx = this.ensureContext();
    if (!ctx) return Promise.resolve();
    if (this.buffers.size >= Object.keys(AUDIO_ASSET_URLS).length) {
      return Promise.resolve();
    }
    if (this.loadPromise) {
      return this.loadPromise;
    }

    const entries = Object.entries(AUDIO_ASSET_URLS) as [AudioAssetKey, string][];
    this.loadPromise = Promise.all(
      entries.map(async ([key, url]) => {
        if (this.buffers.has(key)) return;
        try {
          const resp = await fetch(url);
          if (!resp.ok) return;
          const arr = await resp.arrayBuffer();
          if (!this.ctx) return;
          const decoded = await this.ctx.decodeAudioData(arr);
          this.buffers.set(key, decoded);
        } catch {
          // ignore individual fetch/decode errors
        }
      }),
    ).then(() => {
      if (this.enabled && !this.loopsActive) {
        this.spawnLoopGraph();
      }
      if (this.enabled && this.loopsActive) {
        this.attachAmbienceBufferLoops();
      }
      if (this.pendingStarter && this.enabled) {
        this.pendingStarter = false;
        this.playEngineStart();
      }
    });

    return this.loadPromise;
  }

  private createPulsePeriodicWave(ctx: AudioContext, duty = 0.30, harmonics = 20): PeriodicWave {
    const real = new Float32Array(harmonics + 1);
    const imag = new Float32Array(harmonics + 1);
    for (let n = 1; n <= harmonics; n++) {
      // Band-limited rectangular pulse with gentle upper-harmonic rolloff
      const rolloff = 1 / (1 + (n / 12) * (n / 12));
      const a = (2 / (n * Math.PI)) * Math.sin(n * Math.PI * duty) * rolloff;
      real[n] = a;
      imag[n] = 0;
    }
    return ctx.createPeriodicWave(real, imag, { disableNormalization: false });
  }

  private createCrossPlaneLopeWave(ctx: AudioContext): PeriodicWave {
    // Uneven cross-plane V8 firing cadence (90-180-270-180 deg) at RPM/120 Hz fundamental
    const real = new Float32Array(5);
    const imag = new Float32Array(5);
    real[1] = 0.64;
    imag[1] = 0.0;
    real[2] = 0.24;
    imag[2] = 0.28;
    real[3] = -0.14;
    imag[3] = 0.18;
    real[4] = 0.08;
    imag[4] = -0.09;
    return ctx.createPeriodicWave(real, imag, { disableNormalization: false });
  }

  private createSubV8PeriodicWave(ctx: AudioContext): PeriodicWave {
    // Deep fundamental + warm 2nd/3rd firing punch for 32-110 Hz V8 chest thump
    const real = new Float32Array(5);
    const imag = new Float32Array(5);
    imag[1] = 1.0;
    imag[2] = 0.42;
    imag[3] = 0.18;
    imag[4] = 0.06;
    return ctx.createPeriodicWave(real, imag, { disableNormalization: false });
  }

  private createAsymmetricCylinderCurve(drive = 1.45, bias = 0.16): Float32Array<ArrayBuffer> {
    const samples = 1024;
    const buf = new ArrayBuffer(samples * 4);
    const curve = new Float32Array(buf);
    const biasOffset = Math.tanh(bias);
    const posMax = Math.tanh(drive + bias) - biasOffset;
    const negMax = Math.abs(Math.tanh(-drive + bias) - biasOffset);
    const norm = Math.max(posMax, negMax, 1e-4);
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / (samples - 1) - 1;
      curve[i] = (Math.tanh(x * drive + bias) - biasOffset) / norm;
    }
    return curve;
  }

  private ensureBackfireNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.backfireNoiseBuf && this.backfireNoiseBuf.sampleRate === ctx.sampleRate) {
      return this.backfireNoiseBuf;
    }
    const len = ctx.sampleRate;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let p0 = 0;
    let p1 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      p0 = 0.96 * p0 + w * 0.14;
      p1 = 0.78 * p1 + w * 0.25;
      data[i] = Math.max(-1, Math.min(1, w * 0.65 + p0 * 0.55 + p1 * 0.45));
    }
    this.backfireNoiseBuf = buf;
    return buf;
  }

  private createTanhCurve(drive = 1.75): Float32Array<ArrayBuffer> {
    const samples = 1024;
    const buf = new ArrayBuffer(samples * 4);
    const curve = new Float32Array(buf);
    const norm = Math.max(1e-4, Math.tanh(drive));
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / (samples - 1) - 1;
      curve[i] = Math.tanh(x * drive) / norm;
    }
    return curve;
  }

  private ensureTirePinkNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.tirePinkNoiseBuf && this.tirePinkNoiseBuf.sampleRate === ctx.sampleRate) {
      return this.tirePinkNoiseBuf;
    }
    const len = Math.max(ctx.sampleRate * 2, 4096);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);

    // Paul Kellet pink-noise 7-pole approximation for natural -3 dB/oct spectral slope
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
      data[i] = Math.max(-1, Math.min(1, pink));
    }

    // Seamless crossfade over the loop boundary to prevent click artifacts
    const fadeLen = Math.min(2048, Math.floor(len * 0.06));
    for (let i = 0; i < fadeLen; i++) {
      const t = i / fadeLen;
      const a = data[i];
      const b = data[len - fadeLen + i];
      data[i] = a * t + b * (1 - t);
    }

    this.tirePinkNoiseBuf = buf;
    return buf;
  }

  private ensureScrapeNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.scrapeNoiseBuf && this.scrapeNoiseBuf.sampleRate === ctx.sampleRate) {
      return this.scrapeNoiseBuf;
    }
    const len = ctx.sampleRate;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let hpPrev = 0;
    let prevIn = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      // Emphasize crisp metallic grit while suppressing sub-mud
      const hp = 0.85 * (hpPrev + w - prevIn);
      hpPrev = hp;
      prevIn = w;
      const rasp = 0.72 + 0.28 * Math.sin(i * 0.19);
      data[i] = Math.max(-1, Math.min(1, (hp * 0.75 + w * 0.45) * rasp));
    }
    this.scrapeNoiseBuf = buf;
    return buf;
  }

  private ensureAmbienceImpulseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.ambienceIrBuf && this.ambienceIrBuf.sampleRate === ctx.sampleRate) {
      return this.ambienceIrBuf;
    }
    const sr = ctx.sampleRate;
    const durSec = 0.62;
    const len = Math.max(1, Math.floor(sr * durSec));
    const ir = ctx.createBuffer(2, len, sr);
    const earlyTaps = [
      { ms: 21, amp: 0.48, pan: -0.6 },
      { ms: 37, amp: 0.38, pan: 0.55 },
      { ms: 53, amp: 0.28, pan: -0.35 },
      { ms: 72, amp: 0.21, pan: 0.4 },
      { ms: 94, amp: 0.15, pan: 0.0 },
    ];

    for (let ch = 0; ch < 2; ch++) {
      const data = ir.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const env = Math.pow(1 - t, 2.8) * 0.34;
        const n = (Math.random() * 2 - 1) * env;
        lp = 0.65 * lp + 0.35 * n;
        data[i] = lp;
      }
      // Open-track & grandstand canopy discrete early reflections
      for (const tap of earlyTaps) {
        const idx = Math.floor((tap.ms / 1000) * sr);
        if (idx >= 0 && idx < len - 8) {
          const chWeight = ch === 0 ? 1 - Math.max(0, tap.pan) * 0.45 : 1 + Math.min(0, tap.pan) * 0.45;
          const val = tap.amp * chWeight;
          data[idx] += val;
          data[idx + 2] += val * 0.45;
          data[idx + 5] -= val * 0.25;
        }
      }
    }
    this.ambienceIrBuf = ir;
    return ir;
  }

  private createStartedLoop(
    ctx: AudioContext,
    key: AudioAssetKey,
    dest: AudioNode,
    initialGain = 0,
  ): LoopChannel | null {
    const buf = this.buffers.get(key);
    if (!buf) return null;
    const source = ctx.createBufferSource();
    source.buffer = buf;
    source.loop = true;
    const gain = ctx.createGain();
    gain.gain.value = initialGain;
    source.connect(gain);
    gain.connect(dest);
    source.start();
    return { source, gain };
  }

  private attachAmbienceBufferLoops() {
    if (!this.ctx || !this.ambienceBus || !this.loopsActive) return;
    const ctx = this.ctx;
    const syncStartAt = ctx.currentTime + 0.015;

    if (!this.roadChannel) {
      this.roadChannel = this.createStartedLoop(ctx, 'road_roll', this.ambienceBus, 0.0);
    }

    if (!this.windChannel) {
      const windBuf = this.buffers.get('wind_rush');
      if (windBuf) {
        const src = ctx.createBufferSource();
        src.buffer = windBuf;
        src.loop = true;

        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 170;
        hp.Q.value = 0.7;

        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 560;
        lp.Q.value = 0.9;

        const shelf = ctx.createBiquadFilter();
        shelf.type = 'highshelf';
        shelf.frequency.value = 2600;
        shelf.gain.value = 0.0;

        const gain = ctx.createGain();
        gain.gain.value = 0.0;

        src.connect(hp);
        hp.connect(lp);
        lp.connect(shelf);
        shelf.connect(gain);
        gain.connect(this.ambienceBus);
        src.start(syncStartAt);

        this.windChannel = { source: src, gain };
        this.windHighpass = hp;
        this.windLowpass = lp;
        this.windHighshelf = shelf;
      }
    }

    if (!this.gravelChannel) {
      const gravelBuf = this.buffers.get('gravel_curb');
      if (gravelBuf) {
        const src = ctx.createBufferSource();
        src.buffer = gravelBuf;
        src.loop = true;
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 1800;
        filter.Q.value = 0.85;
        const gain = ctx.createGain();
        gain.gain.value = 0.0;
        src.connect(filter);
        filter.connect(gain);
        gain.connect(this.ambienceBus);
        src.start(syncStartAt);
        this.gravelChannel = { source: src, gain };
        this.gravelToneFilter = filter;
      }
    }
  }

  private spawnLoopGraph() {
    if (this.loopsActive || !this.ctx || !this.enabled) return;
    const ctx = this.ctx;

    const masterCompressor = ctx.createDynamicsCompressor();
    masterCompressor.threshold.value = -10;
    masterCompressor.knee.value = 8;
    masterCompressor.ratio.value = 4;
    masterCompressor.attack.value = 0.004;
    masterCompressor.release.value = 0.14;

    const userVolumeGain = ctx.createGain();
    userVolumeGain.gain.value = this.userVolume;
    masterCompressor.connect(userVolumeGain);
    userVolumeGain.connect(ctx.destination);

    // Ambient mix ConvolverNode (open-track / grandstand IR at 12% wet)
    const ambienceBus = ctx.createGain();
    ambienceBus.gain.value = 1.0;

    const ambienceDry = ctx.createGain();
    ambienceDry.gain.value = 0.88;

    const ambienceConvolver = ctx.createConvolver();
    ambienceConvolver.normalize = true;
    ambienceConvolver.buffer = this.ensureAmbienceImpulseBuffer(ctx);

    const ambienceWet = ctx.createGain();
    ambienceWet.gain.value = 0.12;

    ambienceBus.connect(ambienceDry);
    ambienceDry.connect(masterCompressor);
    ambienceBus.connect(ambienceConvolver);
    ambienceConvolver.connect(ambienceWet);
    ambienceWet.connect(masterCompressor);

    const master = ctx.createGain();
    master.gain.value = 0.0;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -12;
    compressor.knee.value = 10;
    compressor.ratio.value = 3.2;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.13;

    const enginePreDrive = ctx.createGain();
    enginePreDrive.gain.value = 0.72;

    // Asymmetric cylinder saturation WaveShaperNode (warm even+odd harmonics on WOT)
    const shaper = ctx.createWaveShaper();
    shaper.curve = this.createAsymmetricCylinderCurve(1.85, 0.24);
    shaper.oversample = '2x';

    const warmChest = ctx.createBiquadFilter();
    warmChest.type = 'peaking';
    warmChest.frequency.value = 82;
    warmChest.Q.value = 0.85;
    warmChest.gain.value = 4.8;

    // Load lowpass opens smoothly from 450 Hz (throttle = 0 / engine braking) up to 4800 Hz (throttle = 1)
    const loadLowpass = ctx.createBiquadFilter();
    loadLowpass.type = 'lowpass';
    loadLowpass.frequency.value = 450;
    loadLowpass.Q.value = 0.85;

    // Camera perspective EQ: muffles rear exhaust highs and boosts engine-block/intake mid-lows in hood view
    const blockMidLowPeak = ctx.createBiquadFilter();
    blockMidLowPeak.type = 'peaking';
    blockMidLowPeak.frequency.value = 220;
    blockMidLowPeak.Q.value = 0.85;
    blockMidLowPeak.gain.value = this.isInteriorCamera ? 5.2 : 0.0;

    const perspectiveLowpass = ctx.createBiquadFilter();
    perspectiveLowpass.type = 'lowpass';
    perspectiveLowpass.frequency.value = this.isInteriorCamera ? 2450 : 16000;
    perspectiveLowpass.Q.value = 0.65;

    const engineBus = ctx.createGain();
    engineBus.gain.value = 1.0;

    engineBus.connect(enginePreDrive);
    enginePreDrive.connect(shaper);
    shaper.connect(warmChest);
    warmChest.connect(loadLowpass);
    loadLowpass.connect(blockMidLowPeak);
    blockMidLowPeak.connect(perspectiveLowpass);
    perspectiveLowpass.connect(compressor);
    compressor.connect(master);
    master.connect(masterCompressor);

    // Procedural Backfire (Pop & Bang) Subgraph: strong saturation + 65 ms short metallic exhaust echo
    this.ensureBackfireNoiseBuffer(ctx);
    const backfireShaper = ctx.createWaveShaper();
    backfireShaper.curve = this.createAsymmetricCylinderCurve(4.8, 0.24);
    backfireShaper.oversample = '2x';

    const backfireMasterGain = ctx.createGain();
    backfireMasterGain.gain.value = this.isInteriorCamera ? 0.36 : 0.66;

    const backfireEchoDelay = ctx.createDelay(0.25);
    backfireEchoDelay.delayTime.value = 0.065; // 65 ms short metallic exhaust echo

    const backfireEchoMetallicPeak = ctx.createBiquadFilter();
    backfireEchoMetallicPeak.type = 'peaking';
    backfireEchoMetallicPeak.frequency.value = 1220;
    backfireEchoMetallicPeak.Q.value = 2.4;
    backfireEchoMetallicPeak.gain.value = 5.2;

    const backfireEchoFilter = ctx.createBiquadFilter();
    backfireEchoFilter.type = 'lowpass';
    backfireEchoFilter.frequency.value = 1850;

    const backfireEchoFeedback = ctx.createGain();
    backfireEchoFeedback.gain.value = 0.36;

    const backfireEchoWet = ctx.createGain();
    backfireEchoWet.gain.value = 0.48;

    backfireShaper.connect(backfireMasterGain);
    backfireMasterGain.connect(ambienceBus);
    backfireMasterGain.connect(backfireEchoDelay);
    backfireEchoDelay.connect(backfireEchoMetallicPeak);
    backfireEchoMetallicPeak.connect(backfireEchoFilter);
    backfireEchoFilter.connect(backfireEchoFeedback);
    backfireEchoFeedback.connect(backfireEchoDelay);
    backfireEchoFilter.connect(backfireEchoWet);
    backfireEchoWet.connect(ambienceBus);

    // Cross-Plane V8 Dual-Bank Synthesizer + Pulsating Sub-Bass (32..110 Hz) + Intake/Exhaust Noise Textures
    const syncStartAt = ctx.currentTime + 0.02;
    const pulseWave = this.createPulsePeriodicWave(ctx, 0.30, 20);
    const lopeWave = this.createCrossPlaneLopeWave(ctx);
    const subV8Wave = this.createSubV8PeriodicWave(ctx);

    const v8SubOsc = ctx.createOscillator();
    v8SubOsc.setPeriodicWave(subV8Wave);
    v8SubOsc.frequency.setValueAtTime(32.0, syncStartAt);

    const v8SubGain = ctx.createGain();
    v8SubGain.gain.setValueAtTime(0.76, syncStartAt);

    const v8Bank1Saw = ctx.createOscillator();
    v8Bank1Saw.type = 'sawtooth';
    v8Bank1Saw.frequency.setValueAtTime(48.0, syncStartAt);

    const v8Bank1Pulse = ctx.createOscillator();
    v8Bank1Pulse.setPeriodicWave(pulseWave);
    v8Bank1Pulse.frequency.setValueAtTime(48.3, syncStartAt);

    const v8Bank2Saw = ctx.createOscillator();
    v8Bank2Saw.type = 'sawtooth';
    v8Bank2Saw.frequency.setValueAtTime(47.6, syncStartAt);

    const v8Bank2Pulse = ctx.createOscillator();
    v8Bank2Pulse.setPeriodicWave(pulseWave);
    v8Bank2Pulse.frequency.setValueAtTime(48.6, syncStartAt);

    const v8Bank1Gain = ctx.createGain();
    v8Bank1Gain.gain.setValueAtTime(0.46, syncStartAt);

    const v8Bank2Gain = ctx.createGain();
    v8Bank2Gain.gain.setValueAtTime(0.44, syncStartAt);

    // Cross-plane ignition modulator @ RPM / 120 Hz (7 Hz at 840 RPM .. 54 Hz at 6500 RPM)
    const v8CrossPlaneOsc = ctx.createOscillator();
    v8CrossPlaneOsc.setPeriodicWave(lopeWave);
    v8CrossPlaneOsc.frequency.setValueAtTime(840 / 120, syncStartAt);

    const v8SubModGain = ctx.createGain();
    v8SubModGain.gain.setValueAtTime(0.34, syncStartAt);

    const v8ModGain1 = ctx.createGain();
    v8ModGain1.gain.setValueAtTime(0.28, syncStartAt);

    const v8ModGain2 = ctx.createGain();
    v8ModGain2.gain.setValueAtTime(-0.25, syncStartAt);

    const v8PitchMod1 = ctx.createGain();
    v8PitchMod1.gain.setValueAtTime(1.6, syncStartAt);

    const v8PitchMod2 = ctx.createGain();
    v8PitchMod2.gain.setValueAtTime(-1.4, syncStartAt);

    v8SubOsc.connect(v8SubGain);
    v8Bank1Saw.connect(v8Bank1Gain);
    v8Bank1Pulse.connect(v8Bank1Gain);
    v8Bank2Saw.connect(v8Bank2Gain);
    v8Bank2Pulse.connect(v8Bank2Gain);

    v8CrossPlaneOsc.connect(v8SubModGain);
    v8SubModGain.connect(v8SubGain.gain);
    v8CrossPlaneOsc.connect(v8ModGain1);
    v8ModGain1.connect(v8Bank1Gain.gain);
    v8CrossPlaneOsc.connect(v8ModGain2);
    v8ModGain2.connect(v8Bank2Gain.gain);

    v8CrossPlaneOsc.connect(v8PitchMod1);
    v8PitchMod1.connect(v8Bank1Saw.frequency);
    v8PitchMod1.connect(v8Bank1Pulse.frequency);

    v8CrossPlaneOsc.connect(v8PitchMod2);
    v8PitchMod2.connect(v8Bank2Saw.frequency);
    v8PitchMod2.connect(v8Bank2Pulse.frequency);

    v8SubGain.connect(engineBus);
    v8Bank1Gain.connect(engineBus);
    v8Bank2Gain.connect(engineBus);

    // Intake & Exhaust Mechanical Texture Layers (pink noise modulated by RPM/120 firing cadence & throttle load)
    const tirePinkBuf = this.ensureTirePinkNoiseBuffer(ctx);
    const v8TextureNoiseSrc = ctx.createBufferSource();
    v8TextureNoiseSrc.buffer = tirePinkBuf;
    v8TextureNoiseSrc.loop = true;

    const v8ExhaustFilter = ctx.createBiquadFilter();
    v8ExhaustFilter.type = 'bandpass';
    v8ExhaustFilter.frequency.setValueAtTime(160, syncStartAt);
    v8ExhaustFilter.Q.setValueAtTime(1.55, syncStartAt);

    const v8ExhaustGain = ctx.createGain();
    v8ExhaustGain.gain.setValueAtTime(0.24, syncStartAt);

    const v8ExhaustLopeGain = ctx.createGain();
    v8ExhaustLopeGain.gain.setValueAtTime(0.16, syncStartAt);
    v8CrossPlaneOsc.connect(v8ExhaustLopeGain);
    v8ExhaustLopeGain.connect(v8ExhaustGain.gain);

    v8TextureNoiseSrc.connect(v8ExhaustFilter);
    v8ExhaustFilter.connect(v8ExhaustGain);
    v8ExhaustGain.connect(engineBus);

    const v8IntakeFilter = ctx.createBiquadFilter();
    v8IntakeFilter.type = 'bandpass';
    v8IntakeFilter.frequency.setValueAtTime(420, syncStartAt);
    v8IntakeFilter.Q.setValueAtTime(1.35, syncStartAt);

    const v8IntakeGain = ctx.createGain();
    v8IntakeGain.gain.setValueAtTime(0.06, syncStartAt);

    v8TextureNoiseSrc.connect(v8IntakeFilter);
    v8IntakeFilter.connect(v8IntakeGain);
    v8IntakeGain.connect(engineBus);

    v8SubOsc.start(syncStartAt);
    v8Bank1Saw.start(syncStartAt);
    v8Bank1Pulse.start(syncStartAt);
    v8Bank2Saw.start(syncStartAt);
    v8Bank2Pulse.start(syncStartAt);
    v8CrossPlaneOsc.start(syncStartAt);
    v8TextureNoiseSrc.start(syncStartAt, 0.37);

    // Two-phase procedural tire friction synthesizer:
    // Pink noise -> Phase 1 rubber scrub (560 Hz) + Phase 2 4-band resonant tearing (790, 1150, 1590, 2240 Hz with fast jitter) -> light tanh saturation
    const tireNoiseSrc = ctx.createBufferSource();
    tireNoiseSrc.buffer = tirePinkBuf;
    tireNoiseSrc.loop = true;

    const tirePreHighpass = ctx.createBiquadFilter();
    tirePreHighpass.type = 'highpass';
    tirePreHighpass.frequency.setValueAtTime(340, syncStartAt);
    tirePreHighpass.Q.setValueAtTime(0.7, syncStartAt);

    const tirePreLowpass = ctx.createBiquadFilter();
    tirePreLowpass.type = 'lowpass';
    tirePreLowpass.frequency.setValueAtTime(4600, syncStartAt);
    tirePreLowpass.Q.setValueAtTime(0.7, syncStartAt);

    tireNoiseSrc.connect(tirePreHighpass);
    tirePreHighpass.connect(tirePreLowpass);

    const tireDriveGain = ctx.createGain();
    tireDriveGain.gain.setValueAtTime(0.6, syncStartAt);

    const tireTanhShaper = ctx.createWaveShaper();
    tireTanhShaper.curve = this.createTanhCurve(1.85);
    tireTanhShaper.oversample = '2x';

    const tireOutLowpass = ctx.createBiquadFilter();
    tireOutLowpass.type = 'lowpass';
    tireOutLowpass.frequency.setValueAtTime(3800, syncStartAt);
    tireOutLowpass.Q.setValueAtTime(0.65, syncStartAt);

    const tireMasterGain = ctx.createGain();
    tireMasterGain.gain.setValueAtTime(0.0, syncStartAt);

    tireDriveGain.connect(tireTanhShaper);
    tireTanhShaper.connect(tireOutLowpass);
    tireOutLowpass.connect(tireMasterGain);
    tireMasterGain.connect(ambienceBus);

    // Phase 1: low-mid rubber tread scrub / pre-slip squirm
    const tireScrubFilter = ctx.createBiquadFilter();
    tireScrubFilter.type = 'bandpass';
    tireScrubFilter.frequency.setValueAtTime(540, syncStartAt);
    tireScrubFilter.Q.setValueAtTime(1.85, syncStartAt);

    const tireScrubGain = ctx.createGain();
    tireScrubGain.gain.setValueAtTime(0.0, syncStartAt);

    tirePreLowpass.connect(tireScrubFilter);
    tireScrubFilter.connect(tireScrubGain);
    tireScrubGain.connect(tireDriveGain);

    // Fast stick-slip jitter oscillators modulating the 4 resonant bands
    const tireJitterOscA = ctx.createOscillator();
    tireJitterOscA.type = 'triangle';
    tireJitterOscA.frequency.setValueAtTime(29.0, syncStartAt);

    const tireJitterOscB = ctx.createOscillator();
    tireJitterOscB.type = 'sine';
    tireJitterOscB.frequency.setValueAtTime(47.3, syncStartAt);

    const tireBandFilters: BiquadFilterNode[] = [];
    const tireBandGains: GainNode[] = [];
    const tireJitterGainsA: GainNode[] = [];
    const tireJitterGainsB: GainNode[] = [];

    for (let i = 0; i < TIRE_RESONANT_BANDS_HZ.length; i++) {
      const baseHz = TIRE_RESONANT_BANDS_HZ[i];
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(baseHz, syncStartAt);
      bp.Q.setValueAtTime(4.5, syncStartAt);

      const bandGain = ctx.createGain();
      bandGain.gain.setValueAtTime(0.0, syncStartAt);

      const jitA = ctx.createGain();
      jitA.gain.setValueAtTime(baseHz * 0.032, syncStartAt);

      const jitB = ctx.createGain();
      jitB.gain.setValueAtTime((i % 2 === 0 ? 1 : -1) * baseHz * 0.024, syncStartAt);

      tirePreLowpass.connect(bp);
      bp.connect(bandGain);
      bandGain.connect(tireDriveGain);

      tireJitterOscA.connect(jitA);
      jitA.connect(bp.frequency);
      tireJitterOscB.connect(jitB);
      jitB.connect(bp.frequency);

      tireBandFilters.push(bp);
      tireBandGains.push(bandGain);
      tireJitterGainsA.push(jitA);
      tireJitterGainsB.push(jitB);
    }

    tireNoiseSrc.start(syncStartAt);
    tireJitterOscA.start(syncStartAt);
    tireJitterOscB.start(syncStartAt);

    // Continuous metallic barrier scrape loop (filtered 1200-3000 Hz) while car slides against guardrail/wall
    const scrapeBuf = this.ensureScrapeNoiseBuffer(ctx);
    const scrapeSrc = ctx.createBufferSource();
    scrapeSrc.buffer = scrapeBuf;
    scrapeSrc.loop = true;

    const scrapeBandFilter = ctx.createBiquadFilter();
    scrapeBandFilter.type = 'bandpass';
    scrapeBandFilter.frequency.setValueAtTime(1850, syncStartAt);
    scrapeBandFilter.Q.setValueAtTime(2.5, syncStartAt);

    const scrapePeakFilter = ctx.createBiquadFilter();
    scrapePeakFilter.type = 'peaking';
    scrapePeakFilter.frequency.setValueAtTime(2550, syncStartAt);
    scrapePeakFilter.Q.setValueAtTime(2.2, syncStartAt);
    scrapePeakFilter.gain.setValueAtTime(4.0, syncStartAt);

    const scrapeGain = ctx.createGain();
    scrapeGain.gain.setValueAtTime(0.0, syncStartAt);

    scrapeSrc.connect(scrapeBandFilter);
    scrapeBandFilter.connect(scrapePeakFilter);
    scrapePeakFilter.connect(scrapeGain);
    scrapeGain.connect(ambienceBus);
    scrapeSrc.start(syncStartAt);

    this.v8Bank1Saw = v8Bank1Saw;
    this.v8Bank1Pulse = v8Bank1Pulse;
    this.v8Bank2Saw = v8Bank2Saw;
    this.v8Bank2Pulse = v8Bank2Pulse;
    this.v8SubOsc = v8SubOsc;
    this.v8CrossPlaneOsc = v8CrossPlaneOsc;
    this.v8Bank1Gain = v8Bank1Gain;
    this.v8Bank2Gain = v8Bank2Gain;
    this.v8SubGain = v8SubGain;
    this.v8SubModGain = v8SubModGain;
    this.v8ModGain1 = v8ModGain1;
    this.v8ModGain2 = v8ModGain2;
    this.v8PitchMod1 = v8PitchMod1;
    this.v8PitchMod2 = v8PitchMod2;
    this.v8TextureNoiseSrc = v8TextureNoiseSrc;
    this.v8ExhaustFilter = v8ExhaustFilter;
    this.v8ExhaustGain = v8ExhaustGain;
    this.v8ExhaustLopeGain = v8ExhaustLopeGain;
    this.v8IntakeFilter = v8IntakeFilter;
    this.v8IntakeGain = v8IntakeGain;
    this.engineBus = engineBus;
    this.tireNoiseSrc = tireNoiseSrc;
    this.tireJitterOscA = tireJitterOscA;
    this.tireJitterOscB = tireJitterOscB;
    this.tireScrubFilter = tireScrubFilter;
    this.tireScrubGain = tireScrubGain;
    this.tireBandFilters = tireBandFilters;
    this.tireBandGains = tireBandGains;
    this.tireJitterGainsA = tireJitterGainsA;
    this.tireJitterGainsB = tireJitterGainsB;
    this.tireDriveGain = tireDriveGain;
    this.tireMasterGain = tireMasterGain;
    this.scrapeSrc = scrapeSrc;
    this.scrapeBandFilter = scrapeBandFilter;
    this.scrapePeakFilter = scrapePeakFilter;
    this.scrapeGain = scrapeGain;
    this.enginePreDrive = enginePreDrive;
    this.loadLowpass = loadLowpass;
    this.blockMidLowPeak = blockMidLowPeak;
    this.perspectiveLowpass = perspectiveLowpass;
    this.masterGain = master;
    this.masterCompressor = masterCompressor;
    this.userVolumeGain = userVolumeGain;
    this.ambienceBus = ambienceBus;
    this.ambienceDry = ambienceDry;
    this.ambienceConvolver = ambienceConvolver;
    this.ambienceWet = ambienceWet;
    this.backfireShaper = backfireShaper;
    this.backfireMasterGain = backfireMasterGain;
    this.backfireEchoDelay = backfireEchoDelay;
    this.pendingBackfireFlashes = [];
    this.loopsActive = true;

    this.attachAmbienceBufferLoops();
  }

  private tearDownLoops() {
    this.loopsActive = false;
    try {
      const now = this.ctx ? this.ctx.currentTime : 0;
      const stopAt = now + 0.06;
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(0, now, 0.03);
      }
      if (this.backfireMasterGain && this.ctx) {
        this.backfireMasterGain.gain.setTargetAtTime(0, now, 0.02);
      }
      if (this.tireMasterGain && this.ctx) {
        this.tireMasterGain.gain.setTargetAtTime(0, now, 0.03);
      }
      if (this.scrapeGain && this.ctx) {
        this.scrapeGain.gain.setTargetAtTime(0, now, 0.025);
      }
      for (const ch of [this.roadChannel, this.windChannel, this.gravelChannel]) {
        if (ch && this.ctx) {
          ch.gain.gain.setTargetAtTime(0, now, 0.03);
        }
      }
      for (const voice of this.npcVoices.values()) {
        if (this.ctx) {
          voice.gain.gain.setTargetAtTime(0, now, 0.025);
        }
        voice.source.stop(stopAt);
      }
      this.v8Bank1Saw?.stop(stopAt);
      this.v8Bank1Pulse?.stop(stopAt);
      this.v8Bank2Saw?.stop(stopAt);
      this.v8Bank2Pulse?.stop(stopAt);
      this.v8SubOsc?.stop(stopAt);
      this.v8CrossPlaneOsc?.stop(stopAt);
      this.v8TextureNoiseSrc?.stop(stopAt);
      this.tireNoiseSrc?.stop(stopAt);
      this.tireJitterOscA?.stop(stopAt);
      this.tireJitterOscB?.stop(stopAt);
      this.scrapeSrc?.stop(stopAt);
      this.roadChannel?.source.stop(stopAt);
      this.windChannel?.source.stop(stopAt);
      this.gravelChannel?.source.stop(stopAt);
    } catch {
      // ignore stop errors
    }
    this.npcVoices.clear();
    this.v8Bank1Saw = null;
    this.v8Bank1Pulse = null;
    this.v8Bank2Saw = null;
    this.v8Bank2Pulse = null;
    this.v8SubOsc = null;
    this.v8CrossPlaneOsc = null;
    this.v8Bank1Gain = null;
    this.v8Bank2Gain = null;
    this.v8SubGain = null;
    this.v8SubModGain = null;
    this.v8ModGain1 = null;
    this.v8ModGain2 = null;
    this.v8PitchMod1 = null;
    this.v8PitchMod2 = null;
    this.v8TextureNoiseSrc = null;
    this.v8ExhaustFilter = null;
    this.v8ExhaustGain = null;
    this.v8ExhaustLopeGain = null;
    this.v8IntakeFilter = null;
    this.v8IntakeGain = null;
    this.engineBus = null;
    this.tireNoiseSrc = null;
    this.tireJitterOscA = null;
    this.tireJitterOscB = null;
    this.tireScrubFilter = null;
    this.tireScrubGain = null;
    this.tireBandFilters = [];
    this.tireBandGains = [];
    this.tireJitterGainsA = [];
    this.tireJitterGainsB = [];
    this.tireDriveGain = null;
    this.tireMasterGain = null;
    this.scrapeSrc = null;
    this.scrapeBandFilter = null;
    this.scrapePeakFilter = null;
    this.scrapeGain = null;
    this.roadChannel = null;
    this.windChannel = null;
    this.windHighpass = null;
    this.windLowpass = null;
    this.windHighshelf = null;
    this.gravelChannel = null;
    this.gravelToneFilter = null;
    this.curbBlockPhase = 0;
    this.wasOnCurb = false;
    this.enginePreDrive = null;
    this.loadLowpass = null;
    this.blockMidLowPeak = null;
    this.perspectiveLowpass = null;
    this.masterGain = null;
    this.masterCompressor = null;
    this.userVolumeGain = null;
    this.ambienceBus = null;
    this.ambienceDry = null;
    this.ambienceConvolver = null;
    this.ambienceWet = null;
    this.backfireShaper = null;
    this.backfireMasterGain = null;
    this.backfireEchoDelay = null;
    this.pendingBackfireFlashes = [];
  }

  private playBufferOneShot(
    key: AudioAssetKey,
    volume: number,
    playbackRate = 1.0,
    maxDurSec?: number,
    delaySec = 0,
  ) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const buf = this.buffers.get(key);
    if (!buf) {
      void this.ensureBuffersLoaded();
      return;
    }
    try {
      const startAt = ctx.currentTime + Math.max(0, delaySec);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.setValueAtTime(playbackRate, startAt);

      const effectiveVolume = this.masterCompressor
        ? volume
        : volume * (this.enabled ? this.userVolume : 0);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(effectiveVolume, startAt);
      if (maxDurSec && maxDurSec > 0.06) {
        gain.gain.setValueAtTime(Math.max(0.001, effectiveVolume), startAt + maxDurSec - 0.045);
        gain.gain.exponentialRampToValueAtTime(0.001, startAt + maxDurSec);
      }

      src.connect(gain);
      gain.connect(this.masterCompressor ?? ctx.destination);
      src.start(startAt);
      if (maxDurSec) {
        src.stop(startAt + maxDurSec + 0.02);
      }
    } catch {
      // ignore one-shot errors
    }
  }

  public start(): boolean {
    if (this.enabled) {
      this.resumeIfSuspended();
      return true;
    }
    const ctx = this.ensureContext();
    if (!ctx) return false;
    this.enabled = true;
    this.smoothedThrottle = 0;
    this.prevThrottle = 0;
    this.recentPeakThrottle = 0;
    this.prevRpm = 840;
    this.overrunBurble = 0;
    this.curbBlockPhase = 0;
    this.wasOnCurb = false;

    void this.ensureBuffersLoaded();
    if (!this.loopsActive) {
      this.spawnLoopGraph();
    }
    return true;
  }

  public setVolume(percent: number) {
    const clampedPct = Math.max(0, Math.min(100, Math.round(percent)));
    this.userVolume = clampedPct / 100;
    if (this.userVolumeGain && this.ctx) {
      this.userVolumeGain.gain.setTargetAtTime(this.userVolume, this.ctx.currentTime, 0.02);
    }
  }

  public getVolume(): number {
    return Math.round(this.userVolume * 100);
  }

  public stop() {
    if (!this.enabled) return;
    this.enabled = false;
    this.pendingStarter = false;
    this.tearDownLoops();
  }

  public setCameraPerspective(isInterior: boolean) {
    this.isInteriorCamera = isInterior;
    if (!this.ctx || !this.loopsActive || !this.blockMidLowPeak || !this.perspectiveLowpass) {
      return;
    }
    const now = this.ctx.currentTime;
    this.blockMidLowPeak.gain.setTargetAtTime(isInterior ? 5.5 : 0.0, now, 0.08);
    this.perspectiveLowpass.frequency.setTargetAtTime(isInterior ? 2450 : 16000, now, 0.08);
    if (this.backfireMasterGain) {
      this.backfireMasterGain.gain.setTargetAtTime(isInterior ? 0.36 : 0.62, now, 0.08);
    }
  }

  private fireProceduralBackfireBurst(startAt: number, intensity: number) {
    if (!this.ctx || !this.backfireShaper) return;
    const ctx = this.ctx;
    const noiseBuf = this.ensureBackfireNoiseBuffer(ctx);

    try {
      // 1) Filtered combustion crackle burst (bandpass 320 Hz, 90 ms exponential decay)
      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = noiseBuf;
      noiseSrc.playbackRate.setValueAtTime(0.88 + Math.random() * 0.28, startAt);

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(320 + (Math.random() - 0.5) * 75, startAt);
      bp.Q.setValueAtTime(1.45, startAt);

      const noiseGain = ctx.createGain();
      const crackPeak = Math.max(0.25, 1.35 * intensity);
      noiseGain.gain.setValueAtTime(0.001, startAt);
      noiseGain.gain.linearRampToValueAtTime(crackPeak, startAt + 0.003);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, startAt + 0.093);

      noiseSrc.connect(bp);
      bp.connect(noiseGain);
      noiseGain.connect(this.backfireShaper);

      // 2) 65 Hz sub-bass pressure punch with 90 ms decay
      const subOsc = ctx.createOscillator();
      subOsc.type = 'triangle';
      subOsc.frequency.setValueAtTime(118 + Math.random() * 24, startAt);
      subOsc.frequency.exponentialRampToValueAtTime(65, startAt + 0.018);

      const subGain = ctx.createGain();
      const subPeak = Math.max(0.2, 0.95 * intensity);
      subGain.gain.setValueAtTime(0.001, startAt);
      subGain.gain.linearRampToValueAtTime(subPeak, startAt + 0.003);
      subGain.gain.exponentialRampToValueAtTime(0.001, startAt + 0.093);

      subOsc.connect(subGain);
      subGain.connect(this.backfireShaper);

      const offset = Math.random() * 0.45;
      noiseSrc.start(startAt, offset, 0.14);
      subOsc.start(startAt);
      subOsc.stop(startAt + 0.12);
    } catch {
      // ignore transient scheduling errors
    }
  }

  private fireCurbBassPulse(curbBlend: number, speedNorm: number) {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime;
    try {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      // Short low-end chassis thump strictly inside 55-90 Hz synced to zebra block spacing
      const startHz = 64 + speedNorm * 26; // 64..90 Hz
      const endHz = 55 + speedNorm * 10; // 55..65 Hz
      osc.frequency.setValueAtTime(startHz, t0);
      osc.frequency.exponentialRampToValueAtTime(endHz, t0 + 0.026);

      const gain = ctx.createGain();
      const perspectiveScale = this.isInteriorCamera ? 1.18 : 0.98;
      const peak = Math.min(0.28, (0.095 + speedNorm * 0.16) * Math.min(1, curbBlend) * perspectiveScale);
      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.linearRampToValueAtTime(peak, t0 + 0.003);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.044);

      osc.connect(gain);
      gain.connect(this.masterCompressor ?? ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.05);
    } catch {
      // ignore transient curb pulse errors
    }
  }

  private getOrCreateNpcVoice(id: number): NpcEngineVoice | null {
    if (!this.ctx || !this.ambienceBus || !this.loopsActive) return null;
    const existing = this.npcVoices.get(id);
    if (existing) return existing;

    const buf = this.buffers.get('v8_on_2100') ?? this.buffers.get('v8_on_1400');
    if (!buf) return null;

    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1400;
    filter.Q.value = 0.7;

    const gain = ctx.createGain();
    gain.gain.value = 0.0;

    const panner = ctx.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = 5.5;
    panner.maxDistance = 140;
    panner.rolloffFactor = 1.45;
    panner.coneInnerAngle = 360;
    panner.coneOuterAngle = 360;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(panner);
    panner.connect(this.ambienceBus);

    const phaseOffset = (id * 0.43) % Math.max(0.2, buf.duration);
    src.start(ctx.currentTime + 0.01, phaseOffset);

    const voice: NpcEngineVoice = { id, source: src, filter, gain, panner };
    this.npcVoices.set(id, voice);
    return voice;
  }

  private updateNpcSpatialAudio(rivals: NpcAudioSource[], listener: AudioListenerState, now: number) {
    if (!this.ctx || !this.loopsActive) return;
    const audioListener = this.ctx.listener;

    try {
      if (audioListener.positionX) {
        audioListener.positionX.setTargetAtTime(listener.posX, now, 0.02);
        audioListener.positionY.setTargetAtTime(listener.posY, now, 0.02);
        audioListener.positionZ.setTargetAtTime(listener.posZ, now, 0.02);
        audioListener.forwardX.setTargetAtTime(listener.fwdX, now, 0.02);
        audioListener.forwardY.setTargetAtTime(listener.fwdY, now, 0.02);
        audioListener.forwardZ.setTargetAtTime(listener.fwdZ, now, 0.02);
        audioListener.upX.setValueAtTime(0, now);
        audioListener.upY.setValueAtTime(1, now);
        audioListener.upZ.setValueAtTime(0, now);
      } else {
        audioListener.setPosition(listener.posX, listener.posY, listener.posZ);
        audioListener.setOrientation(listener.fwdX, listener.fwdY, listener.fwdZ, 0, 1, 0);
      }
    } catch {
      // ignore unsupported listener setters
    }

    const SPEED_OF_SOUND = 343.0;
    for (let i = 0; i < rivals.length; i++) {
      const rival = rivals[i];
      const voice = this.getOrCreateNpcVoice(rival.id);
      if (!voice) continue;

      const dx = rival.posX - listener.posX;
      const dy = rival.posY - listener.posY;
      const dz = rival.posZ - listener.posZ;
      const dist = Math.hypot(dx, dy, dz);

      if (voice.panner.positionX) {
        voice.panner.positionX.setTargetAtTime(rival.posX, now, 0.02);
        voice.panner.positionY.setTargetAtTime(rival.posY, now, 0.02);
        voice.panner.positionZ.setTargetAtTime(rival.posZ, now, 0.02);
      } else {
        voice.panner.setPosition(rival.posX, rival.posY, rival.posZ);
      }

      // Relative radial closing velocity for Doppler shift: f' = f * c / (c - vClosing)
      let vClosing = 0;
      if (dist > 0.05) {
        const invD = 1 / dist;
        vClosing =
          (listener.vx - rival.vx) * (dx * invD) +
          listener.vy * (dy * invD) +
          (listener.vz - rival.vz) * (dz * invD);
      }
      const clampedV = Math.max(-95, Math.min(95, vClosing));
      const dopplerFactor = Math.max(
        0.72,
        Math.min(1.38, SPEED_OF_SOUND / Math.max(120, SPEED_OF_SOUND - clampedV)),
      );

      const baseRate = Math.max(0.38, Math.min(3.2, rival.rpm / 2100));
      const finalRate = baseRate * dopplerFactor;
      const distFade = dist > 110 ? Math.max(0, 1 - (dist - 110) / 30) : 1;
      const thr = Math.max(0, Math.min(1, rival.throttle));
      const targetVol = distFade * (0.14 + thr * 0.14);
      const airCutoff = Math.max(
        460,
        (1050 + thr * 1750) * (1 - Math.min(0.62, dist / 140)) * Math.min(1.18, dopplerFactor),
      );

      voice.source.playbackRate.setTargetAtTime(finalRate, now, 0.03);
      voice.filter.frequency.setTargetAtTime(airCutoff, now, 0.04);
      voice.gain.gain.setTargetAtTime(targetVol, now, 0.04);
    }
  }

  private scheduleBackfireSequence(
    minCount: number,
    maxCount: number,
    intensity: number,
    emitVisual = true,
  ) {
    if (!this.ctx || !this.backfireShaper || !this.enabled) return;
    const count = minCount + Math.floor(Math.random() * (maxCount - minCount + 1));
    const nowAudio = this.ctx.currentTime;
    const nowMs = performance.now();
    let accDelaySec = 0;

    for (let i = 0; i < count; i++) {
      if (i > 0) {
        accDelaySec += 0.068 + Math.random() * 0.064;
      }
      const burstStrength = Math.max(
        0.35,
        Math.min(1.25, intensity * (i === 0 ? 1.0 : 0.72 + Math.random() * 0.28)),
      );
      this.fireProceduralBackfireBurst(nowAudio + accDelaySec, burstStrength);
      if (emitVisual) {
        this.pendingBackfireFlashes.push({
          fireAtMs: nowMs + accDelaySec * 1000,
          intensity: burstStrength,
        });
      }
    }
  }

  public triggerUpshiftBackfire(rpm: number) {
    if (!this.enabled || !this.loopsActive || rpm < 2200) return;
    const nowMs = performance.now();
    if (nowMs - this.lastPopAtMs < 180) return;
    this.lastPopAtMs = nowMs;
    const rpmFactor = Math.max(0.55, Math.min(1.15, (rpm - 2200) / 3600));
    this.scheduleBackfireSequence(1, 3, 0.90 * rpmFactor, true);
  }

  public consumeBackfireFlashes(nowMs = performance.now()): number {
    if (this.pendingBackfireFlashes.length === 0) return 0;
    let peak = 0;
    let writeIdx = 0;
    for (let i = 0; i < this.pendingBackfireFlashes.length; i++) {
      const ev = this.pendingBackfireFlashes[i];
      if (ev.fireAtMs <= nowMs) {
        if (ev.intensity > peak) peak = ev.intensity;
      } else {
        this.pendingBackfireFlashes[writeIdx++] = ev;
      }
    }
    this.pendingBackfireFlashes.length = writeIdx;
    return peak;
  }

  public update(
    rpm: number,
    throttle: number,
    tireSlip = 0,
    speedMs = 0,
    curbBlend = 0,
    offRoadBlend = 0,
    dt = 0.016,
    gear = 1,
    isInteriorCamera?: boolean,
    latAccel = 0,
    handbrake = false,
    maxSpeedMs = 64.5,
    rivals?: NpcAudioSource[],
    listener?: AudioListenerState,
    wallScrape = 0,
  ) {
    if (
      !this.enabled ||
      !this.ctx ||
      !this.loopsActive ||
      !this.masterGain ||
      !this.loadLowpass ||
      !this.enginePreDrive
    ) {
      return;
    }

    const now = this.ctx.currentTime;
    const clampedRpm = Math.max(680, Math.min(6800, rpm));
    const rpmNorm = Math.max(0, Math.min(1, (clampedRpm - 840) / 5660));
    const thr = Math.max(0, Math.min(1, throttle));
    const absSpeed = Math.abs(speedMs);
    const speedNorm = Math.max(0, Math.min(1, absSpeed / 56));

    const safeDt = Math.max(0.001, Math.min(0.05, dt));
    if (thr >= this.recentPeakThrottle) {
      this.recentPeakThrottle = thr;
    } else {
      this.recentPeakThrottle *= Math.exp(-safeDt * 6.0);
    }

    // Procedural backfire pops & bangs: throttle lift (> 3500 RPM), downshift blip, or rev-limiter cut
    const nowMs = performance.now();
    const sharpLift = this.recentPeakThrottle > 0.34 && thr < 0.14 && clampedRpm > 3500;
    const downshiftBlip = clampedRpm - this.prevRpm > 420 && thr < 0.25 && clampedRpm > 3500;
    const revLimiterCut = clampedRpm >= 6240 && thr > 0.68;

    if (sharpLift || downshiftBlip) {
      this.overrunBurble = 1.0;
      this.recentPeakThrottle = thr;
      if (nowMs - this.lastPopAtMs > 210) {
        this.lastPopAtMs = nowMs;
        const popIntensity = 0.80 + rpmNorm * 0.44;
        const emitVisual = downshiftBlip || (sharpLift && clampedRpm > 3600);
        this.scheduleBackfireSequence(1, 3, popIntensity, emitVisual);
      }
    } else if (revLimiterCut && nowMs - this.lastRevCutAtMs > 130) {
      this.lastRevCutAtMs = nowMs;
      this.overrunBurble = 0.88;
      this.scheduleBackfireSequence(1, 2, 0.98, false);
    } else {
      this.overrunBurble *= 0.935;
      if (clampedRpm < 1280 || thr > 0.26) {
        this.overrunBurble *= 0.78;
      }
    }
    this.prevThrottle = thr;
    this.prevRpm = clampedRpm;

    // Smooth throttle for responsive load/engine-braking differentiation
    const thrAlpha = 1 - Math.exp(-safeDt * 12.0);
    this.smoothedThrottle += (thr - this.smoothedThrottle) * thrAlpha;
    const thrLoad = Math.max(0, Math.min(1, this.smoothedThrottle));
    const isEngineBraking = thrLoad < 0.08 && clampedRpm > 1400;

    // Pulsating Sub-Bass (32..110 Hz) + Dual-Bank V8 Oscillators modulated @ RPM/120 + Intake/Exhaust Noise Textures
    if (
      this.v8SubOsc &&
      this.v8SubGain &&
      this.v8SubModGain &&
      this.v8Bank1Saw &&
      this.v8Bank1Pulse &&
      this.v8Bank2Saw &&
      this.v8Bank2Pulse &&
      this.v8CrossPlaneOsc &&
      this.v8Bank1Gain &&
      this.v8Bank2Gain &&
      this.v8ModGain1 &&
      this.v8ModGain2 &&
      this.v8PitchMod1 &&
      this.v8PitchMod2
    ) {
      const subBassHz = Math.max(32, Math.min(110, 32 + rpmNorm * (110 - 32)));
      const upperBankHz = Math.max(46, Math.min(162, subBassHz * 1.48));
      const crossPlaneHz = Math.max(4.5, clampedRpm / 120);

      this.v8SubOsc.frequency.setTargetAtTime(subBassHz, now, 0.024);
      this.v8Bank1Saw.frequency.setTargetAtTime(upperBankHz, now, 0.025);
      this.v8Bank1Pulse.frequency.setTargetAtTime(Math.min(165, upperBankHz * 1.006), now, 0.025);
      this.v8Bank2Saw.frequency.setTargetAtTime(Math.max(45, upperBankHz * 0.991), now, 0.025);
      this.v8Bank2Pulse.frequency.setTargetAtTime(Math.min(165, upperBankHz * 1.013), now, 0.025);
      this.v8CrossPlaneOsc.frequency.setTargetAtTime(crossPlaneHz, now, 0.025);

      // Stronger cross-plane lope at idle and on engine-braking overrun
      const subModDepth = (0.36 - rpmNorm * 0.12) + (isEngineBraking ? 0.08 : 0);
      const bankModDepth = (0.29 - rpmNorm * 0.09) + (isEngineBraking ? 0.06 : 0);
      this.v8SubModGain.gain.setTargetAtTime(subModDepth, now, 0.03);
      this.v8ModGain1.gain.setTargetAtTime(bankModDepth, now, 0.03);
      this.v8ModGain2.gain.setTargetAtTime(-bankModDepth * 0.88, now, 0.03);
      this.v8PitchMod1.gain.setTargetAtTime(1.3 + (1 - rpmNorm) * 1.1, now, 0.03);
      this.v8PitchMod2.gain.setTargetAtTime(-(1.1 + (1 - rpmNorm) * 1.0), now, 0.03);

      const subLevel = 0.72 + thrLoad * 0.20 + (isEngineBraking ? 0.10 : 0);
      const bankMix = 0.42 + thrLoad * 0.18;
      this.v8SubGain.gain.setTargetAtTime(subLevel, now, 0.03);
      this.v8Bank1Gain.gain.setTargetAtTime(bankMix, now, 0.03);
      this.v8Bank2Gain.gain.setTargetAtTime(bankMix * 0.95, now, 0.03);

      if (
        this.v8ExhaustFilter &&
        this.v8ExhaustGain &&
        this.v8ExhaustLopeGain &&
        this.v8IntakeFilter &&
        this.v8IntakeGain &&
        this.v8TextureNoiseSrc
      ) {
        this.v8TextureNoiseSrc.playbackRate.setTargetAtTime(0.85 + rpmNorm * 0.65, now, 0.04);
        const exhaustBandHz = 120 + rpmNorm * 320 + thrLoad * 85;
        this.v8ExhaustFilter.frequency.setTargetAtTime(exhaustBandHz, now, 0.035);
        const exhaustBaseGain = 0.18 + thrLoad * 0.18 + this.overrunBurble * 0.16;
        this.v8ExhaustGain.gain.setTargetAtTime(exhaustBaseGain, now, 0.035);
        this.v8ExhaustLopeGain.gain.setTargetAtTime(0.14 + thrLoad * 0.10, now, 0.035);

        const intakeBandHz = 360 + rpmNorm * 820 + thrLoad * 340;
        const interiorIntakeScale = this.isInteriorCamera ? 1.35 : 1.0;
        this.v8IntakeFilter.frequency.setTargetAtTime(intakeBandHz, now, 0.035);
        this.v8IntakeGain.gain.setTargetAtTime(
          (0.035 + Math.pow(thrLoad, 1.15) * 0.36 * (0.55 + 0.45 * rpmNorm)) * interiorIntakeScale,
          now,
          0.03,
        );
      }
    }

    // Real-time DSP: asymmetric cylinder-pressure drive increases sharply under throttle vs engine braking
    const gearIndex = Math.max(1, Math.min(6, Math.abs(Math.round(gear || 1))));
    const gearLoadNorm = Math.min(1.25, (gearIndex - 1) / 3);
    const driveGain = 0.62 + thrLoad * (1.42 + gearLoadNorm * 0.36) + rpmNorm * 0.18;
    this.enginePreDrive.gain.setTargetAtTime(driveGain, now, 0.035);

    // Dynamic throttle-load lowpass filter (450 Hz off-throttle/decel up to 4800 Hz WOT)
    const cutoff = 450 + Math.pow(thrLoad, 0.85) * (4800 - 450);
    this.loadLowpass.frequency.setTargetAtTime(cutoff, now, 0.035);
    this.loadLowpass.Q.setTargetAtTime(isEngineBraking ? 1.62 : 0.82 + thrLoad * 0.24, now, 0.04);

    // Camera perspective EQ sync (external chase vs interior/hood)
    if (isInteriorCamera !== undefined && isInteriorCamera !== this.isInteriorCamera) {
      this.setCameraPerspective(isInteriorCamera);
    }

    const masterVol = 0.28 + thrLoad * 0.20 + rpmNorm * 0.10;
    this.masterGain.gain.setTargetAtTime(masterVol, now, 0.04);

    // Asphalt tire rolling hum
    if (this.roadChannel) {
      const asphaltMask = Math.max(0.18, 1.0 - offRoadBlend * 0.82);
      const roadVol = Math.pow(speedNorm, 0.72) * 0.20 * asphaltMask;
      const roadRate = 0.72 + speedNorm * 0.64;
      this.roadChannel.source.playbackRate.setTargetAtTime(roadRate, now, 0.06);
      this.roadChannel.gain.gain.setTargetAtTime(roadVol, now, 0.06);
    }

    const safeMaxSpeed = Math.max(30, maxSpeedMs);

    // Aerodynamics: filtered wind_rush noise layer rising proportionally to the cube of speed above 120 km/h
    if (this.windChannel) {
      const speedKmh = absSpeed * 3.6;
      const maxKmh = Math.max(170, safeMaxSpeed * 3.6);
      const windNorm = speedKmh > 120 ? Math.max(0, (speedKmh - 120) / (maxKmh - 120)) : 0;
      const perspectiveWindScale = this.isInteriorCamera ? 0.72 : 1.0;
      const windVol = Math.min(0.46, Math.pow(windNorm, 3) * 0.44) * perspectiveWindScale;
      const windRate = 0.80 + Math.min(1.1, windNorm) * 0.64;

      this.windChannel.source.playbackRate.setTargetAtTime(windRate, now, 0.06);
      this.windChannel.gain.gain.setTargetAtTime(windVol, now, 0.05);
      if (this.windLowpass) {
        const lpHz = 560 + Math.min(1.15, windNorm) * 3240;
        this.windLowpass.frequency.setTargetAtTime(lpHz, now, 0.06);
      }
      if (this.windHighpass) {
        this.windHighpass.frequency.setTargetAtTime(170 + Math.min(1, windNorm) * 140, now, 0.07);
      }
      if (this.windHighshelf) {
        const clampedWind = Math.min(1, windNorm);
        this.windHighshelf.gain.setTargetAtTime(clampedWind * 10.5, now, 0.07);
        this.windHighshelf.frequency.setTargetAtTime(2600 - clampedWind * 750, now, 0.07);
      }
    }

    // Surface-reactive gravel crunch & rhythmic zebra curb rumble
    const curbActive = curbBlend > 0.1;
    if (this.gravelChannel) {
      this.curbPhase += safeDt * absSpeed * 4.4;
      const curbRipple = 0.80 + 0.20 * Math.sin(this.curbPhase);
      const speedGate = Math.min(1, absSpeed / 7.5);

      const curbVol = curbActive ? Math.min(1, curbBlend) * speedGate * (0.14 + speedNorm * 0.24) * curbRipple : 0;
      const offRoadVol = offRoadBlend * 0.92 * speedGate * 0.28;
      const gravelVol = Math.min(0.38, Math.max(curbVol, offRoadVol) + Math.min(curbVol, offRoadVol) * 0.22);

      // Modulate gravel_curb.wav frequency (playbackRate + lowpass tone) directly by car speed when curbBlend > 0.1
      const gravelRate = curbActive
        ? 0.68 + speedNorm * 0.82
        : 0.78 + speedNorm * 0.45 + offRoadBlend * 0.10;
      this.gravelChannel.source.playbackRate.setTargetAtTime(gravelRate, now, 0.035);
      this.gravelChannel.gain.gain.setTargetAtTime(gravelVol, now, 0.03);
      if (this.gravelToneFilter) {
        const filterHz = curbActive ? 850 + speedNorm * 3100 : 1850 + speedNorm * 1350;
        this.gravelToneFilter.frequency.setTargetAtTime(filterHz, now, 0.04);
      }
    }

    // Synchronized rhythmic bass pulses (55-90 Hz) locked to red-and-white zebra block traversal
    if (curbActive && absSpeed > 1.5) {
      if (!this.wasOnCurb) {
        this.curbBlockPhase = 0.92;
        this.wasOnCurb = true;
      }
      const zebraBlockLenM = 2.2;
      this.curbBlockPhase += (absSpeed * safeDt) / zebraBlockLenM;
      if (this.curbBlockPhase >= 1.0) {
        this.curbBlockPhase -= Math.floor(this.curbBlockPhase);
        if (nowMs - this.lastCurbPulseAtMs >= 26) {
          this.lastCurbPulseAtMs = nowMs;
          this.fireCurbBassPulse(curbBlend, speedNorm);
        }
      }
    } else {
      this.wasOnCurb = false;
      this.curbBlockPhase = 0;
    }

    // Continuous metallic barrier scrape noise (1200-3000 Hz) while car scrapes against wall/guardrail
    if (this.scrapeSrc && this.scrapeBandFilter && this.scrapePeakFilter && this.scrapeGain) {
      const clampedScrape = Math.max(0, Math.min(1, wallScrape));
      if (clampedScrape > 0.02 && absSpeed > 0.8) {
        const scrapeIntensity = Math.min(1, clampedScrape);
        const bandHz = 1200 + Math.min(1, speedNorm * 0.72 + scrapeIntensity * 0.28) * 1800; // 1200..3000 Hz
        const peakHz = Math.min(3000, bandHz * 1.18 + 220);
        const rate = 0.84 + speedNorm * 0.62 + scrapeIntensity * 0.14;
        const vol = Math.min(0.32, scrapeIntensity * (0.09 + speedNorm * 0.21));
        this.scrapeSrc.playbackRate.setTargetAtTime(rate, now, 0.035);
        this.scrapeBandFilter.frequency.setTargetAtTime(bandHz, now, 0.03);
        this.scrapePeakFilter.frequency.setTargetAtTime(peakHz, now, 0.03);
        this.scrapeGain.gain.setTargetAtTime(vol, now, 0.025);
      } else {
        this.scrapeGain.gain.setTargetAtTime(0.0, now, 0.03);
      }
    }

    // Two-phase procedural tire friction: pink noise -> Phase 1 rubber scrub + Phase 2 4-band resonant tearing (790, 1150, 1590, 2240 Hz w/ jitter) -> tanh saturation
    const absLatG = Math.abs(latAccel) / 9.81;
    const speedGate = Math.max(0, Math.min(1, (absSpeed - 1.1) / 8.5));
    const wheelSpinGate = Math.max(speedGate, Math.max(0, Math.min(1, (tireSlip - 0.36) / 0.36)));
    const asphaltMask = Math.max(0.14, 1.0 - offRoadBlend * 0.86);

    const slipStress = Math.max(0, Math.min(1.15, (tireSlip - 0.16) / 0.80));
    const latStress = Math.max(0, Math.min(1.15, (absLatG - 0.38) / 1.12));
    const handbrakeStress = handbrake && absSpeed > 2.2 ? Math.min(1, 0.72 + speedNorm * 0.28) : 0;
    const combinedStress = Math.max(slipStress, latStress * 0.94, handbrakeStress);

    // Phase 1 (early tread squirm/scrub) & Phase 2 (resonant rubber tearing)
    const phase1Scrub = Math.max(0, Math.min(1, combinedStress * 1.18)) * wheelSpinGate * asphaltMask;
    const phase2Raw = Math.max(
      Math.max(0, (tireSlip - 0.38) / 0.60),
      Math.max(0, (absLatG - 0.62) / 0.95),
      handbrakeStress * 0.95,
    );
    const phase2Rip = Math.pow(Math.max(0, Math.min(1, phase2Raw)), 1.25) * wheelSpinGate * asphaltMask;

    if (
      this.tireMasterGain &&
      this.tireDriveGain &&
      this.tireScrubFilter &&
      this.tireScrubGain &&
      this.tireNoiseSrc &&
      this.tireJitterOscA &&
      this.tireJitterOscB &&
      this.tireBandFilters.length === TIRE_RESONANT_BANDS_HZ.length
    ) {
      // Vary pink-noise playback slightly with wheel speed for rolling tread grain
      const noiseRate = 0.82 + speedNorm * 0.34 + Math.min(0.22, combinedStress * 0.16);
      this.tireNoiseSrc.playbackRate.setTargetAtTime(noiseRate, now, 0.05);

      // Modulate jitter oscillators so stick-slip chatter accelerates with tire slip & speed
      this.tireJitterOscA.frequency.setTargetAtTime(24 + phase2Rip * 19 + speedNorm * 9, now, 0.04);
      this.tireJitterOscB.frequency.setTargetAtTime(41 + phase2Rip * 26 + absLatG * 7, now, 0.04);

      // Phase 1 scrub band
      this.tireScrubFilter.frequency.setTargetAtTime(470 + speedNorm * 140 + absLatG * 85, now, 0.045);
      this.tireScrubFilter.Q.setTargetAtTime(1.55 + phase1Scrub * 1.15, now, 0.045);
      this.tireScrubGain.gain.setTargetAtTime(phase1Scrub * 0.44, now, 0.035);

      // Phase 2 four narrow resonant bands (790, 1150, 1590, 2240 Hz)
      const bandBaseWeights = [0.68, 0.96, 0.84, 0.56];
      const pitchShift = 0.92 + speedNorm * 0.09 + Math.min(0.14, absLatG * 0.06 + phase2Rip * 0.07);
      const resonantQ = 4.2 + phase2Rip * 4.6 + Math.min(1.8, absLatG * 0.85);

      for (let i = 0; i < TIRE_RESONANT_BANDS_HZ.length; i++) {
        const baseHz = TIRE_RESONANT_BANDS_HZ[i];
        const bp = this.tireBandFilters[i];
        const bg = this.tireBandGains[i];
        const jitA = this.tireJitterGainsA[i];
        const jitB = this.tireJitterGainsB[i];

        // Higher frequencies bloom later as slipRatio and lateral G-force peak
        const bandOnset = Math.max(0, Math.min(1, phase2Rip * (1.18 - i * 0.14) - i * 0.05));
        bp.frequency.setTargetAtTime(baseHz * pitchShift, now, 0.04);
        bp.Q.setTargetAtTime(resonantQ + i * 0.45, now, 0.04);
        bg.gain.setTargetAtTime(bandOnset * bandBaseWeights[i], now, 0.03);

        const jitterDepth = 0.018 + phase2Rip * 0.036;
        jitA.gain.setTargetAtTime(baseHz * jitterDepth, now, 0.04);
        jitB.gain.setTargetAtTime((i % 2 === 0 ? 1 : -1) * baseHz * jitterDepth * 0.78, now, 0.04);
      }

      // Light tanh saturation drive + progressive master level
      const driveLevel = 0.55 + Math.max(phase1Scrub * 0.35, phase2Rip) * 0.95;
      this.tireDriveGain.gain.setTargetAtTime(driveLevel, now, 0.035);

      const perspectiveScale = this.isInteriorCamera ? 0.76 : 1.0;
      const targetTireVol = Math.min(0.34, (phase1Scrub * 0.085 + phase2Rip * 0.255) * perspectiveScale);
      this.tireMasterGain.gain.setTargetAtTime(targetTireVol, now, 0.035);
    }

    if (rivals && listener) {
      this.updateNpcSpatialAudio(rivals, listener, now);
    }
  }

  public playUpshiftBark() {
    if (!this.enabled) return;
    const nowMs = performance.now();
    if (nowMs - this.lastBarkAtMs < 240) return;
    this.lastBarkAtMs = nowMs;
    this.playBufferOneShot('upshift_bark', 0.26, 0.94 + Math.random() * 0.12);
  }

  public playEngineStart() {
    if (!this.enabled) return;
    const nowMs = performance.now();
    if (nowMs - this.lastStarterAtMs < 1400) return;
    this.lastStarterAtMs = nowMs;
    if (!this.buffers.has('engine_start')) {
      this.pendingStarter = true;
      void this.ensureBuffersLoaded();
      return;
    }
    this.playBufferOneShot('engine_start', 0.30, 1.0);
  }

  public playImpact(impactSpeedMs: number, lateralScrape = 0) {
    if (!this.enabled || impactSpeedMs <= 1.2) return;
    const ctx = this.ensureContext();
    const strength = Math.max(0.10, Math.min(1, (impactSpeedMs - 1.2) / 18.0));

    // Layer 1a: Heavy sample crunch texture scaled by impact force
    this.playBufferOneShot('impact_heavy', 0.07 + strength * 0.25, 0.90 + Math.random() * 0.14);

    if (!ctx) return;
    const t0 = ctx.currentTime;

    try {
      // Layer 1b: Sub-bass impact (65 Hz with rapid downward pitch drop) proportional to hit force
      const massOsc = ctx.createOscillator();
      massOsc.type = 'sine';
      massOsc.frequency.setValueAtTime(65, t0);
      massOsc.frequency.exponentialRampToValueAtTime(24, t0 + 0.11);

      const massGain = ctx.createGain();
      const massPeak = Math.min(0.72, 0.14 + strength * 0.56);
      massGain.gain.setValueAtTime(0.001, t0);
      massGain.gain.linearRampToValueAtTime(massPeak, t0 + 0.004);
      massGain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.16 + strength * 0.14);

      massOsc.connect(massGain);
      massGain.connect(this.masterCompressor ?? ctx.destination);
      massOsc.start(t0);
      massOsc.stop(t0 + 0.34);

      // Layer 2: Filtered metallic scrape burst (1200-3000 Hz) if there is lateral barrier friction
      if (lateralScrape > 0.05) {
        const scrapeBuf = this.ensureScrapeNoiseBuffer(ctx);
        const scrapeSrc = ctx.createBufferSource();
        scrapeSrc.buffer = scrapeBuf;
        scrapeSrc.playbackRate.setValueAtTime(0.92 + strength * 0.30, t0);

        const scrapeDur = 0.16 + strength * 0.18;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        const startHz = Math.min(3000, 1750 + strength * 1250);
        const endHz = Math.max(1200, 1200 + strength * 380);
        bp.frequency.setValueAtTime(startHz, t0);
        bp.frequency.exponentialRampToValueAtTime(endHz, t0 + scrapeDur);
        bp.Q.setValueAtTime(2.4, t0);

        const scrapeGain = ctx.createGain();
        const scrapePeak = Math.min(0.46, (0.12 + strength * 0.30) * Math.min(1, lateralScrape));
        scrapeGain.gain.setValueAtTime(0.001, t0);
        scrapeGain.gain.linearRampToValueAtTime(scrapePeak, t0 + 0.006);
        scrapeGain.gain.exponentialRampToValueAtTime(0.001, t0 + scrapeDur);

        scrapeSrc.connect(bp);
        bp.connect(scrapeGain);
        scrapeGain.connect(this.masterCompressor ?? ctx.destination);
        scrapeSrc.start(t0, Math.random() * 0.35, scrapeDur + 0.04);
      }
    } catch {
      // ignore transient synthesis errors
    }
  }

  public playPoleCrash(impactSpeedMs: number) {
    if (!this.enabled) return;
    const strength = Math.max(0.25, Math.min(1, impactSpeedMs / 24));
    this.playBufferOneShot('impact_pole', 0.24 + strength * 0.34, 0.94 + Math.random() * 0.12);
  }

  public playStakeHit(impactSpeedMs: number) {
    if (!this.enabled) return;
    const strength = Math.max(0.2, Math.min(1, impactSpeedMs / 22));
    this.playBufferOneShot('impact_stake', 0.20 + strength * 0.28, 0.92 + Math.random() * 0.16);
  }

  public playLapChime(isVictory: boolean) {
    if (!this.enabled) return;
    this.playBufferOneShot(isVictory ? 'victory_chime' : 'lap_chime', 0.32, 1.0);
  }

  public playHorn(durationMs = 380) {
    const durSec = Math.max(0.18, Math.min(0.72, durationMs / 1000));
    this.playBufferOneShot('horn', 0.34, 1.0, durSec);
  }

  public playGearClick() {
    this.playBufferOneShot('gear_shift', 0.26, 0.94 + Math.random() * 0.12);
  }

  public playTurnBlinker() {
    if (!this.enabled) return;
    this.playBufferOneShot('turn_blinker', 0.14, 0.97 + Math.random() * 0.06);
  }

  public resumeIfSuspended() {
    if (this.enabled && this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public playStartLightTone(isGreen: boolean) {
    if (!this.enabled) return;
    this.playBufferOneShot(isGreen ? 'countdown_go' : 'countdown_beep', 0.28, 1.0);
  }

  public dispose() {
    this.stop();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.buffers.clear();
    this.loadPromise = null;
  }
}
