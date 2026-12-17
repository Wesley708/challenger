import { fetchBinaryWithRetry, getAssetUrl } from '../../utils/assets';
import type { NpcAudioSource } from '../race/npcRacers';
import engineWorkletCode from './engine-worklet.js?raw';
import { SampleEngineVoice } from './sampleEngine';
import {
  WorldSfx,
  createWorldSfxState,
  type WorldLapEventKind,
  type WorldPropHitKind,
  type WorldSfxState,
} from './worldSfx';
import {
  SYNTH_CAMERAS,
  SYNTH_STEMS,
  VEHICLE_SYNTH_CONFIGS,
  type VehicleAudioProfile,
} from './engineSynthPresets';
import { AmbientSoundscape } from './ambientSoundscape';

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
  | 'tire_screech'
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
  tire_screech: getAssetUrl('audio/tire_screech.wav'),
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

const TIRE_RESONANT_BANDS_HZ = [340, 480, 740, 1060, 1480] as const;

const V8_RPM_BANDS = [840, 1400, 2100, 2900, 3700, 4500, 5400] as const;

const V8_ON_KEYS: readonly AudioAssetKey[] = [
  'v8_on_840',
  'v8_on_1400',
  'v8_on_2100',
  'v8_on_2900',
  'v8_on_3700',
  'v8_on_4500',
  'v8_on_5400',
];

const V8_OFF_KEYS: readonly AudioAssetKey[] = [
  'v8_off_840',
  'v8_off_1400',
  'v8_off_2100',
  'v8_off_2900',
  'v8_off_3700',
  'v8_off_4500',
  'v8_off_5400',
];

const EXHAUST_POP_KEYS: readonly AudioAssetKey[] = [
  'exhaust_pop1',
  'exhaust_pop2',
  'exhaust_pop3',
];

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

  private v8OnChannels: (LoopChannel | null)[] = new Array(V8_RPM_BANDS.length).fill(null);
  private v8OffChannels: (LoopChannel | null)[] = new Array(V8_RPM_BANDS.length).fill(null);
  private v8OnMixGain: GainNode | null = null;
  private v8OffMixGain: GainNode | null = null;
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
  // Last values pushed to the wind chain so we only schedule AudioParam events when they move.
  private windCachedVol = -1;
  private windCachedRate = -1;
  private windCachedLp = -1;
  private windCachedHp = -1;
  private windCachedShelfGain = -999;
  private windCachedShelfHz = -1;
  private gravelChannel: LoopChannel | null = null;
  private gravelToneFilter: BiquadFilterNode | null = null;
  private tireScreechChannel: LoopChannel | null = null;
  private tireScreechFilter: BiquadFilterNode | null = null;
  private tireScreechBodyPeak: BiquadFilterNode | null = null;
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
  private worldSfx: WorldSfx | null = null;
  private readonly worldSfxState: WorldSfxState = createWorldSfxState();

  // Live rawcommit-dev/engine-sound-synth AudioWorklet engine pipeline
  private workletLoadedCtx: AudioContext | null = null;
  private workletLoading = false;
  private workletFailed = false;
  private synthActive = false;
  private synthNode: AudioWorkletNode | null = null;
  private synthRpmParam: AudioParam | null = null;
  private synthThrParam: AudioParam | null = null;
  private synthStemGains: GainNode[] = [];
  private synthBus: GainNode | null = null;
  private synthCamLowpass: BiquadFilterNode | null = null;
  private synthCamShelf: BiquadFilterNode | null = null;
  private synthCabinModes: BiquadFilterNode[] = [];
  private synthCompressor: DynamicsCompressorNode | null = null;
  private synthMasterGain: GainNode | null = null;
  private sampleEngine: SampleEngineVoice | null = null;
  private synthAmbienceSend: GainNode | null = null;
  private lastSynthGear = 1;
  private graphEpoch = 0;
  private ambient: AmbientSoundscape | null = null;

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
  private vehicleProfile: VehicleAudioProfile = 'challenger';
  private smoothedThrottle = 0;
  private prevThrottle = 0;
  private recentPeakThrottle = 0;
  private prevRpm = 840;
  private overrunBurble = 0;
  private lastPopAtMs = 0;
  private popKeyIndex = 0;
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
        void this.ctx.resume().catch(() => {
          // ignore resume rejections on a context that is being torn down
        });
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
          const arr = await fetchBinaryWithRetry(url);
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
        if (this.workletFailed) {
          this.attachEngineBufferLoops();
        }
        this.attachAmbienceBufferLoops();
      }
      if (this.pendingStarter && this.enabled) {
        this.pendingStarter = false;
        this.playEngineStart();
      }
    });

    return this.loadPromise;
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

    if (!this.tireScreechChannel) {
      const screechBuf = this.buffers.get('tire_screech');
      if (screechBuf) {
        const src = ctx.createBufferSource();
        src.buffer = screechBuf;
        src.loop = true;
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 1900;
        filter.Q.value = 0.8;
        // Low-mid rubber body resonance thickens the screech instead of a thin hiss
        const bodyPeak = ctx.createBiquadFilter();
        bodyPeak.type = 'peaking';
        bodyPeak.frequency.value = 620;
        bodyPeak.Q.value = 0.9;
        bodyPeak.gain.value = 3.5;
        const gain = ctx.createGain();
        gain.gain.value = 0.0;
        src.connect(bodyPeak);
        bodyPeak.connect(filter);
        filter.connect(gain);
        gain.connect(this.ambienceBus);
        src.start(syncStartAt);
        this.tireScreechChannel = { source: src, gain };
        this.tireScreechFilter = filter;
        this.tireScreechBodyPeak = bodyPeak;
      }
    }
  }

  private attachEngineBufferLoops() {
    // Only spin up the multi-band WAV engine fallback if AudioWorklet synth is unavailable
    if (
      !this.workletFailed ||
      this.synthActive ||
      !this.ctx ||
      !this.loopsActive ||
      !this.v8OnMixGain ||
      !this.v8OffMixGain
    ) {
      return;
    }
    const ctx = this.ctx;
    const syncStartAt = ctx.currentTime + 0.015;

    for (let i = 0; i < V8_RPM_BANDS.length; i++) {
      if (!this.v8OnChannels[i]) {
        const buf = this.buffers.get(V8_ON_KEYS[i]);
        if (buf) {
          const source = ctx.createBufferSource();
          source.buffer = buf;
          source.loop = true;
          const gain = ctx.createGain();
          gain.gain.value = i === 0 ? 1.0 : 0.0;
          source.connect(gain);
          gain.connect(this.v8OnMixGain);
          const offset = (i * 0.13) % Math.max(0.2, buf.duration);
          source.start(syncStartAt, offset);
          this.v8OnChannels[i] = { source, gain };
        }
      }

      if (!this.v8OffChannels[i]) {
        const buf = this.buffers.get(V8_OFF_KEYS[i]);
        if (buf) {
          const source = ctx.createBufferSource();
          source.buffer = buf;
          source.loop = true;
          const gain = ctx.createGain();
          gain.gain.value = i === 0 ? 1.0 : 0.0;
          source.connect(gain);
          gain.connect(this.v8OffMixGain);
          const offset = (i * 0.19 + 0.07) % Math.max(0.2, buf.duration);
          source.start(syncStartAt, offset);
          this.v8OffChannels[i] = { source, gain };
        }
      }
    }
  }

  private dbToLinear(db: number): number {
    return Math.pow(10, db / 20);
  }

  private applySynthCameraMix() {
    if (!this.ctx || !this.synthActive || !this.synthCamLowpass || !this.synthCamShelf) {
      return;
    }
    const now = this.ctx.currentTime;
    const cfg = VEHICLE_SYNTH_CONFIGS[this.vehicleProfile];
    const camSpec = this.isInteriorCamera ? SYNTH_CAMERAS.interior : SYNTH_CAMERAS.exterior;

    for (let i = 0; i < SYNTH_STEMS.length; i++) {
      const stem = SYNTH_STEMS[i];
      const stemGainNode = this.synthStemGains[i];
      if (!stemGainNode) continue;
      const paramDb = Number(cfg.params[`mix.${stem}`] ?? 0);
      const camWeight = camSpec.stems[stem] ?? 1.0;
      // Lead with the recorded sample engine voice; keep the synth stems as texture/pops/turbo
      const sampleBlend = stem === 'engine' ? 0.22 : stem === 'intake' ? 0.28 : stem === 'exhaust' ? 0.5 : stem === 'mechanical' ? 0.55 : 1.0;
      const g = this.dbToLinear(paramDb) * camWeight * sampleBlend;
      stemGainNode.gain.setTargetAtTime(g, now, 0.04);
    }

    const lpHz =
      !this.isInteriorCamera && this.vehicleProfile === 'baja_buggy'
        ? 14800
        : camSpec.lp;
    this.synthCamLowpass.frequency.setTargetAtTime(lpHz, now, 0.06);
    this.synthCamShelf.gain.setTargetAtTime(camSpec.shelf, now, 0.06);

    const boomGain = this.isInteriorCamera ? cfg.cabinBoomDb : 0;
    for (let i = 0; i < this.synthCabinModes.length; i++) {
      const modeFilter = this.synthCabinModes[i];
      const freq = cfg.cabinModes[i] ?? 100;
      modeFilter.frequency.setTargetAtTime(freq, now, 0.05);
      modeFilter.Q.setTargetAtTime(5.5, now, 0.05);
      modeFilter.gain.setTargetAtTime(i === 0 ? boomGain : boomGain * 0.78, now, 0.05);
    }
  }

  private async initEngineWorkletGraph(epoch: number): Promise<void> {
    const ctx = this.ctx;
    if (!ctx || !this.masterCompressor || !this.enabled || !this.loopsActive) return;
    if (typeof AudioWorkletNode === 'undefined' || !ctx.audioWorklet) {
      this.workletFailed = true;
      this.attachEngineBufferLoops();
      return;
    }
    if (this.workletLoading || this.synthActive) return;

    this.workletLoading = true;
    let blobUrl: string | null = null;
    try {
      if (this.workletLoadedCtx !== ctx) {
        const blob = new Blob([engineWorkletCode], { type: 'application/javascript' });
        blobUrl = URL.createObjectURL(blob);
        await ctx.audioWorklet.addModule(blobUrl);
        this.workletLoadedCtx = ctx;
      }

      if (
        epoch !== this.graphEpoch ||
        !this.enabled ||
        !this.loopsActive ||
        this.ctx !== ctx ||
        !this.masterCompressor
      ) {
        return;
      }

      const cfg = VEHICLE_SYNTH_CONFIGS[this.vehicleProfile];
      const initialMappedRpm = Math.max(400, this.prevRpm * cfg.rpmScale + cfg.rpmOffset);

      const node = new AudioWorkletNode(ctx, 'engine-synth', {
        numberOfInputs: 0,
        numberOfOutputs: SYNTH_STEMS.length,
        outputChannelCount: SYNTH_STEMS.map(() => 2),
        processorOptions: {
          params: cfg.params,
          rpm: initialMappedRpm,
          throttle: this.smoothedThrottle,
          gear: this.lastSynthGear,
          report: false,
          seed: ((Math.random() * 1e9) | 0) + 17,
        },
      });

      const bus = ctx.createGain();
      bus.gain.value = 1.0;

      const stemGains: GainNode[] = [];
      for (let i = 0; i < SYNTH_STEMS.length; i++) {
        const g = ctx.createGain();
        g.gain.value = 1.0;
        node.connect(g, i);
        g.connect(bus);
        stemGains.push(g);
      }

      const camLowpass = ctx.createBiquadFilter();
      camLowpass.type = 'lowpass';
      camLowpass.frequency.value = this.isInteriorCamera ? 2250 : 16500;
      camLowpass.Q.value = 0.55;

      const camShelf = ctx.createBiquadFilter();
      camShelf.type = 'lowshelf';
      camShelf.frequency.value = 140;
      camShelf.gain.value = this.isInteriorCamera ? 5.5 : 0;

      bus.connect(camLowpass);
      camLowpass.connect(camShelf);

      let chain: AudioNode = camShelf;
      const cabinModes: BiquadFilterNode[] = [];
      for (let i = 0; i < 3; i++) {
        const peak = ctx.createBiquadFilter();
        peak.type = 'peaking';
        peak.frequency.value = cfg.cabinModes[i] ?? 90;
        peak.Q.value = 5.5;
        peak.gain.value = 0;
        chain.connect(peak);
        chain = peak;
        cabinModes.push(peak);
      }

      const synthCompressor = ctx.createDynamicsCompressor();
      synthCompressor.threshold.value = -14;
      synthCompressor.knee.value = 9;
      synthCompressor.ratio.value = 3.2;
      synthCompressor.attack.value = 0.004;
      synthCompressor.release.value = 0.12;

      const synthMasterGain = ctx.createGain();
      synthMasterGain.gain.setValueAtTime(0.0, ctx.currentTime);

      chain.connect(synthCompressor);
      synthCompressor.connect(synthMasterGain);
      synthMasterGain.connect(this.masterCompressor);

      // Sample-based engine voice (real recorded loop, rpm -> rate, throttle -> gain/lowpass) feeds the same synth bus
      try {
        this.sampleEngine?.dispose();
        const sampleEngine = new SampleEngineVoice(ctx);
        sampleEngine.connect(bus);
        sampleEngine.setProfile(this.vehicleProfile);
        this.sampleEngine = sampleEngine;
      } catch {
        this.sampleEngine = null;
      }

      // Subtle open-track spatial reverb reflection send
      let synthAmbienceSend: GainNode | null = null;
      if (this.ambienceConvolver) {
        synthAmbienceSend = ctx.createGain();
        synthAmbienceSend.gain.value = 0.08;
        synthMasterGain.connect(synthAmbienceSend);
        synthAmbienceSend.connect(this.ambienceConvolver);
      }

      this.synthNode = node;
      this.synthRpmParam = node.parameters.get('rpm') ?? null;
      this.synthThrParam = node.parameters.get('throttle') ?? null;
      this.synthStemGains = stemGains;
      this.synthBus = bus;
      this.synthCamLowpass = camLowpass;
      this.synthCamShelf = camShelf;
      this.synthCabinModes = cabinModes;
      this.synthCompressor = synthCompressor;
      this.synthMasterGain = synthMasterGain;
      this.synthAmbienceSend = synthAmbienceSend;
      this.synthActive = true;
      this.workletFailed = false;

      this.applySynthCameraMix();
      synthMasterGain.gain.setTargetAtTime(0.54 * cfg.outputTrim, ctx.currentTime, 0.04);

      if (this.masterGain) {
        this.masterGain.gain.setTargetAtTime(0.0, ctx.currentTime, 0.03);
      }
    } catch {
      this.workletFailed = true;
      this.synthActive = false;
      this.attachEngineBufferLoops();
    } finally {
      if (blobUrl) {
        URL.revokeObjectURL(blobUrl);
      }
      this.workletLoading = false;
    }
  }

  private spawnLoopGraph() {
    if (this.loopsActive || !this.ctx || !this.enabled) return;
    const ctx = this.ctx;

    const masterCompressor = ctx.createDynamicsCompressor();
    masterCompressor.threshold.value = -12;
    masterCompressor.knee.value = 8;
    masterCompressor.ratio.value = 3.6;
    masterCompressor.attack.value = 0.005;
    masterCompressor.release.value = 0.16;

    // --- MASTER TONE & LOUDNESS CHAIN ---
    // Sub-rumble highpass keeps the mix tight below the V8's fundamental.
    const masterRumbleFilter = ctx.createBiquadFilter();
    masterRumbleFilter.type = 'highpass';
    masterRumbleFilter.frequency.value = 28;
    masterRumbleFilter.Q.value = 0.7;
    // Chest thump on the low shelf (V8 body).
    const masterLowShelf = ctx.createBiquadFilter();
    masterLowShelf.type = 'lowshelf';
    masterLowShelf.frequency.value = 110;
    masterLowShelf.gain.value = 2.6;
    // Mid presence so exhaust rasp/tire squeal cut through.
    const masterPresence = ctx.createBiquadFilter();
    masterPresence.type = 'peaking';
    masterPresence.frequency.value = 2800;
    masterPresence.Q.value = 0.9;
    masterPresence.gain.value = 2.0;
    // Open "air" shelf for metallic exhaust overtones.
    const masterAirShelf = ctx.createBiquadFilter();
    masterAirShelf.type = 'highshelf';
    masterAirShelf.frequency.value = 9000;
    masterAirShelf.gain.value = 2.4;
    const masterMakeup = ctx.createGain();
    masterMakeup.gain.value = 1.22;
    // Brick-wall safety limiter after makeup gain (transparent, no clipping).
    const masterLimiter = ctx.createDynamicsCompressor();
    masterLimiter.threshold.value = -2;
    masterLimiter.knee.value = 2;
    masterLimiter.ratio.value = 16;
    masterLimiter.attack.value = 0.002;
    masterLimiter.release.value = 0.09;

    const userVolumeGain = ctx.createGain();
    userVolumeGain.gain.value = this.userVolume;
    masterCompressor.connect(masterRumbleFilter);
    masterRumbleFilter.connect(masterLowShelf);
    masterLowShelf.connect(masterPresence);
    masterPresence.connect(masterAirShelf);
    masterAirShelf.connect(masterMakeup);
    masterMakeup.connect(masterLimiter);
    masterLimiter.connect(userVolumeGain);
    userVolumeGain.connect(ctx.destination);

    // Ambient mix ConvolverNode (open-track / grandstand IR at 12% wet)
    const ambienceBus = ctx.createGain();
    ambienceBus.gain.value = 1.0;

    const ambienceDry = ctx.createGain();
    ambienceDry.gain.value = 0.90;

    const ambienceConvolver = ctx.createConvolver();
    ambienceConvolver.normalize = true;
    ambienceConvolver.buffer = this.ensureAmbienceImpulseBuffer(ctx);

    const ambienceWet = ctx.createGain();
    ambienceWet.gain.value = 0.10;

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
    warmChest.frequency.value = 74;
    warmChest.Q.value = 0.85;
    warmChest.gain.value = 5.4;

    // Load lowpass opens smoothly from 630 Hz (throttle = 0 / engine braking) up to 4680 Hz (throttle = 1)
    const loadLowpass = ctx.createBiquadFilter();
    loadLowpass.type = 'lowpass';
    loadLowpass.frequency.value = 630;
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
    backfireMasterGain.gain.value = this.isInteriorCamera ? 0.20 : 0.40;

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
    backfireEchoWet.gain.value = 0.30;

    backfireShaper.connect(backfireMasterGain);
    backfireMasterGain.connect(ambienceBus);
    backfireMasterGain.connect(backfireEchoDelay);
    backfireEchoDelay.connect(backfireEchoMetallicPeak);
    backfireEchoMetallicPeak.connect(backfireEchoFilter);
    backfireEchoFilter.connect(backfireEchoFeedback);
    backfireEchoFeedback.connect(backfireEchoDelay);
    backfireEchoFilter.connect(backfireEchoWet);
    backfireEchoWet.connect(ambienceBus);

    // Multi-RPM V8 sample buses: on-throttle load (v8_on_*) vs off-throttle engine braking (v8_off_*)
    const syncStartAt = ctx.currentTime + 0.02;
    const v8OnMixGain = ctx.createGain();
    v8OnMixGain.gain.setValueAtTime(0.45, syncStartAt);

    const v8OffMixGain = ctx.createGain();
    v8OffMixGain.gain.setValueAtTime(0.85, syncStartAt);

    v8OnMixGain.connect(engineBus);
    v8OffMixGain.connect(engineBus);

    const tirePinkBuf = this.ensureTirePinkNoiseBuffer(ctx);

    // Two-phase procedural tire friction synthesizer:
    // Pink noise -> Phase 1 rubber scrub (560 Hz) + Phase 2 4-band resonant tearing (790, 1150, 1590, 2240 Hz with fast jitter) -> light tanh saturation
    const tireNoiseSrc = ctx.createBufferSource();
    tireNoiseSrc.buffer = tirePinkBuf;
    tireNoiseSrc.loop = true;

    const tirePreHighpass = ctx.createBiquadFilter();
    tirePreHighpass.type = 'highpass';
    tirePreHighpass.frequency.setValueAtTime(220, syncStartAt);
    tirePreHighpass.Q.setValueAtTime(0.7, syncStartAt);

    const tirePreLowpass = ctx.createBiquadFilter();
    tirePreLowpass.type = 'lowpass';
    tirePreLowpass.frequency.setValueAtTime(2800, syncStartAt);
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
    tireOutLowpass.frequency.setValueAtTime(2350, syncStartAt);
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
    tireScrubFilter.frequency.setValueAtTime(400, syncStartAt);
    tireScrubFilter.Q.setValueAtTime(1.35, syncStartAt);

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
      bp.Q.setValueAtTime(2.0, syncStartAt);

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

    this.v8OnMixGain = v8OnMixGain;
    this.v8OffMixGain = v8OffMixGain;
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

    // Procedural world/interaction SFX layer (collisions, props, rivals, nitro, race chimes)
    try {
      if (this.worldSfx) {
        this.worldSfx.dispose();
      }
      this.worldSfx = new WorldSfx(ctx, this.masterCompressor);
    } catch {
      this.worldSfx = null;
    }

    // World ambient soundscape (procedural sea/wind/life/diner/crowd), fed at the end of update()
    try {
      this.ambient?.dispose();
      this.ambient = new AmbientSoundscape(ctx, masterCompressor);
    } catch {
      this.ambient = null;
    }

    const epoch = ++this.graphEpoch;
    void this.initEngineWorkletGraph(epoch);
    if (this.workletFailed) {
      this.attachEngineBufferLoops();
    }
    this.attachAmbienceBufferLoops();
  }

  private tearDownLoops() {
    this.loopsActive = false;
    if (this.worldSfx) {
      this.worldSfx.dispose();
      this.worldSfx = null;
    }
    this.ambient?.dispose();
    this.ambient = null;
    if (this.sampleEngine) {
      this.sampleEngine.dispose();
      this.sampleEngine = null;
    }
    this.graphEpoch++;
    this.synthActive = false;
    this.workletLoading = false;
    try {
      const now = this.ctx ? this.ctx.currentTime : 0;
      const stopAt = now + 0.06;
      if (this.synthMasterGain && this.ctx) {
        this.synthMasterGain.gain.setTargetAtTime(0, now, 0.025);
      }
      if (this.synthNode) {
        try {
          this.synthNode.port.postMessage({ type: 'kill' });
        } catch {
          // ignore port post errors
        }
        this.synthNode.disconnect();
      }
      for (const sg of this.synthStemGains) {
        sg.disconnect();
      }
      this.synthBus?.disconnect();
      this.synthCamLowpass?.disconnect();
      this.synthCamShelf?.disconnect();
      for (const m of this.synthCabinModes) {
        m.disconnect();
      }
      this.synthCompressor?.disconnect();
      this.synthMasterGain?.disconnect();
      this.synthAmbienceSend?.disconnect();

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
      for (const ch of [this.roadChannel, this.windChannel, this.gravelChannel, this.tireScreechChannel]) {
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
      for (const ch of this.v8OnChannels) {
        if (ch && this.ctx) {
          ch.gain.gain.setTargetAtTime(0, now, 0.03);
        }
        ch?.source.stop(stopAt);
      }
      for (const ch of this.v8OffChannels) {
        if (ch && this.ctx) {
          ch.gain.gain.setTargetAtTime(0, now, 0.03);
        }
        ch?.source.stop(stopAt);
      }
      this.tireNoiseSrc?.stop(stopAt);
      this.tireJitterOscA?.stop(stopAt);
      this.tireJitterOscB?.stop(stopAt);
      this.scrapeSrc?.stop(stopAt);
      this.roadChannel?.source.stop(stopAt);
      this.windChannel?.source.stop(stopAt);
      this.gravelChannel?.source.stop(stopAt);
      this.tireScreechChannel?.source.stop(stopAt);
    } catch {
      // ignore stop errors
    }
    this.synthNode = null;
    this.synthRpmParam = null;
    this.synthThrParam = null;
    this.synthStemGains = [];
    this.synthBus = null;
    this.synthCamLowpass = null;
    this.synthCamShelf = null;
    this.synthCabinModes = [];
    this.synthCompressor = null;
    this.synthMasterGain = null;
    this.synthAmbienceSend = null;
    this.npcVoices.clear();
    this.v8OnChannels.fill(null);
    this.v8OffChannels.fill(null);
    this.v8OnMixGain = null;
    this.v8OffMixGain = null;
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
    this.tireScreechChannel = null;
    this.tireScreechFilter = null;
    this.tireScreechBodyPeak = null;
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

  public setVehicleProfile(profile: VehicleAudioProfile) {
    this.vehicleProfile = profile;
    this.sampleEngine?.setProfile(profile);
    if (this.synthActive && this.synthNode) {
      const cfg = VEHICLE_SYNTH_CONFIGS[profile];
      try {
        this.synthNode.port.postMessage({ type: 'params', params: cfg.params });
      } catch {
        // ignore worklet message errors
      }
      this.applySynthCameraMix();
    }
    this.setCameraPerspective(this.isInteriorCamera);
  }

  public setCameraPerspective(isInterior: boolean) {
    this.isInteriorCamera = isInterior;
    if (this.synthActive) {
      this.applySynthCameraMix();
    }
    if (!this.ctx || !this.loopsActive || !this.blockMidLowPeak || !this.perspectiveLowpass) {
      return;
    }
    const now = this.ctx.currentTime;
    const bajaMidLowBonus = this.vehicleProfile === 'baja_buggy' ? 2.2 : 0.0;
    this.blockMidLowPeak.gain.setTargetAtTime(
      (isInterior ? 5.5 : 0.0) + bajaMidLowBonus,
      now,
      0.08,
    );
    this.perspectiveLowpass.frequency.setTargetAtTime(
      isInterior ? 2450 : this.vehicleProfile === 'baja_buggy' ? 14200 : 16000,
      now,
      0.08,
    );
    if (this.backfireMasterGain) {
      const bajaPopBoost = this.vehicleProfile === 'baja_buggy' ? 1.15 : 1.0;
      this.backfireMasterGain.gain.setTargetAtTime(
        (isInterior ? 0.36 : 0.62) * bajaPopBoost,
        now,
        0.08,
      );
    }
  }

  private fireProceduralBackfireBurst(startAt: number, intensity: number) {
    if (!this.ctx || !this.backfireShaper) return;
    const ctx = this.ctx;
    const noiseBuf = this.ensureBackfireNoiseBuffer(ctx);

    try {
      const decaySec = 0.072 + Math.random() * 0.05;
      const subDecaySec = 0.078 + Math.random() * 0.05;

      // 1) Filtered combustion crackle burst (bandpass ~320 Hz, organic 70-120 ms decay)
      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = noiseBuf;
      noiseSrc.playbackRate.setValueAtTime(0.84 + Math.random() * 0.34, startAt);

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(285 + Math.random() * 150, startAt);
      bp.frequency.exponentialRampToValueAtTime(190 + Math.random() * 70, startAt + decaySec);
      bp.Q.setValueAtTime(1.15 + Math.random() * 0.75, startAt);

      const noiseGain = ctx.createGain();
      const crackPeak = Math.max(0.25, (1.20 + Math.random() * 0.32) * intensity);
      noiseGain.gain.setValueAtTime(0.001, startAt);
      noiseGain.gain.linearRampToValueAtTime(crackPeak, startAt + 0.003);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, startAt + 0.03 + decaySec);

      noiseSrc.connect(bp);
      bp.connect(noiseGain);
      noiseGain.connect(this.backfireShaper);

      // 2) ~65 Hz sub-bass pressure punch with 90 ms decay
      const subOsc = ctx.createOscillator();
      subOsc.type = 'triangle';
      subOsc.frequency.setValueAtTime(104 + Math.random() * 44, startAt);
      subOsc.frequency.exponentialRampToValueAtTime(58 + Math.random() * 14, startAt + 0.018);

      const subGain = ctx.createGain();
      const subPeak = Math.max(0.2, (0.82 + Math.random() * 0.26) * intensity);
      subGain.gain.setValueAtTime(0.001, startAt);
      subGain.gain.linearRampToValueAtTime(subPeak, startAt + 0.003);
      subGain.gain.exponentialRampToValueAtTime(0.001, startAt + 0.03 + subDecaySec);

      subOsc.connect(subGain);
      subGain.connect(this.backfireShaper);

      const offset = Math.random() * 0.45;
      noiseSrc.start(startAt, offset, 0.2);
      subOsc.start(startAt);
      subOsc.stop(startAt + 0.18);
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

      const baseRate = Math.max(0.34, Math.min(2.9, (rival.rpm / 2100) * 0.9));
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
    if (!this.ctx || !this.enabled) return;
    const nowMs = performance.now();

    // Engine-reactive pop inside the worklet (synthesized at the cylinder level)
    if (this.synthActive && this.synthNode) {
      try {
        this.synthNode.port.postMessage({
          type: 'trigger',
          name: maxCount >= 2 ? 'backfire' : 'crackle',
          value: Math.max(0.25, Math.min(0.8, intensity * 0.78)),
        });
      } catch {
        // ignore worklet trigger errors
      }
    }

    if (!this.backfireShaper) return;
    const count = minCount + Math.floor(Math.random() * (maxCount - minCount + 1));
    const nowAudio = this.ctx.currentTime;
    let accDelaySec = 0;

    const perspectiveScale = this.isInteriorCamera ? 0.62 : 1.0;
    // When the worklet pops too, keep the sample/shaper layer slightly tucked under it
    const layerScale = this.synthActive ? 0.82 : 1.0;

    for (let i = 0; i < count; i++) {
      if (i > 0) {
        accDelaySec += 0.058 + Math.random() * 0.086;
        // Occasional tightly clustered double-pop reads as organic overrun crackle
        if (Math.random() < 0.22) accDelaySec += 0.024 + Math.random() * 0.02;
      }
      const burstStrength = Math.max(
        0.32,
        Math.min(1.25, intensity * (i === 0 ? 1.0 : 0.62 + Math.random() * 0.34)),
      );
      this.popKeyIndex = (this.popKeyIndex + 1 + Math.floor(Math.random() * 2)) % EXHAUST_POP_KEYS.length;
      const popKey = EXHAUST_POP_KEYS[this.popKeyIndex];
      const popVol = Math.min(
        0.28,
        (0.10 + burstStrength * 0.13) * perspectiveScale * layerScale,
      );
      this.playBufferOneShot(popKey, popVol, 0.92 + Math.random() * 0.16, undefined, accDelaySec);
      this.fireProceduralBackfireBurst(nowAudio + accDelaySec, burstStrength * 0.46 * layerScale);
      if (emitVisual) {
        this.pendingBackfireFlashes.push({
          fireAtMs: nowMs + accDelaySec * 1000,
          intensity: burstStrength,
        });
      }
    }
  }

  // ---- World / interaction SFX bridge (WorldSfx procedural layer) ----

  public getWorldSfx(): WorldSfx | null {
    return this.worldSfx;
  }

  public triggerWorldCollision(impactSpeedMs: number, lateralScrape = 0, side = 0, variant = -1) {
    const ws = this.worldSfx;
    if (!ws || !Number.isFinite(impactSpeedMs) || impactSpeedMs <= 1.15) return;
    const strength = Math.max(0.08, Math.min(1, (impactSpeedMs - 1.15) / 18.0));
    const safeSide = Number.isFinite(side) ? side : 0;
    const pan = Math.max(-0.85, Math.min(0.85, safeSide * 0.7));
    const v = variant >= 0 ? variant : Math.abs(safeSide) > 0.35 || lateralScrape > 0.55 ? 2 : 0;
    ws.triggerImpact(strength, pan, v);
  }

  public triggerWorldPropHit(kind: WorldPropHitKind, impactSpeedMs: number) {
    const ws = this.worldSfx;
    if (!ws) return;
    const spd = Number.isFinite(impactSpeedMs) ? Math.max(0, impactSpeedMs) : 6;
    ws.triggerPropHit(kind, Math.max(0.12, Math.min(1, spd / 24)));
    if (spd > 9) {
      ws.triggerSuspensionThump(Math.max(0.2, Math.min(0.7, spd / 40)), 0);
    }
  }

  public triggerWorldSuspensionThump(strength: number, pan = 0) {
    this.worldSfx?.triggerSuspensionThump(strength, pan);
  }

  public triggerWorldLapEvent(kind: WorldLapEventKind) {
    this.worldSfx?.triggerLapEvent(kind);
  }

  public triggerWorldStartLight(isGreen: boolean) {
    this.worldSfx?.triggerStartLight(isGreen);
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
    nitroActive = false,
    carX = 0,
    carZ = 0,
    hasCarPose = false,
  ) {
    if (
      !this.enabled ||
      !this.ctx ||
      this.ctx.state === 'closed' ||
      !this.loopsActive ||
      !this.masterGain ||
      !this.loadLowpass ||
      !this.enginePreDrive
    ) {
      return;
    }

    // Sanitize inputs: a single NaN from physics/telemetry must never reach AudioParam.setTargetAtTime
    // (Chrome throws "The provided float value is non-finite" and aborts the rest of the update).
    if (!Number.isFinite(rpm)) rpm = 840;
    if (!Number.isFinite(throttle)) throttle = 0;
    if (!Number.isFinite(tireSlip)) tireSlip = 0;
    if (!Number.isFinite(speedMs)) speedMs = 0;
    if (!Number.isFinite(curbBlend)) curbBlend = 0;
    if (!Number.isFinite(offRoadBlend)) offRoadBlend = 0;
    if (!Number.isFinite(dt)) dt = 0.016;
    if (!Number.isFinite(gear)) gear = 1;
    if (!Number.isFinite(latAccel)) latAccel = 0;
    if (!Number.isFinite(maxSpeedMs) || maxSpeedMs <= 0) maxSpeedMs = 64.5;
    if (!Number.isFinite(wallScrape)) wallScrape = 0;

    // World interaction SFX (worldSfx.ts): impacts, props, scrape sparks, rivals, nitro, chimes
    if (this.worldSfx) {
      const ws = this.worldSfxState;
      ws.speedMs = speedMs;
      ws.rpm = rpm;
      ws.throttle = throttle;
      ws.tireSlip = tireSlip;
      ws.latAccel = latAccel;
      ws.handbrake = handbrake;
      ws.curbBlend = curbBlend;
      ws.offRoadBlend = offRoadBlend;
      ws.wallScrape = wallScrape;
      ws.nitroActive = nitroActive;
      ws.isInteriorCamera = isInteriorCamera === undefined ? this.isInteriorCamera : isInteriorCamera;
      ws.rivals = rivals;
      ws.listener = listener;
      ws.hasPose = hasCarPose && Number.isFinite(carX) && Number.isFinite(carZ);
      ws.playerX = carX;
      ws.playerZ = carZ;
      this.worldSfx.update(dt, ws);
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

    // Multi-RPM V8 crossfade fallback (muted/inactive when live AudioWorklet EngineSynth is running)
    const gearIndex = Math.max(0, Math.min(6, Math.round(gear || 0)));
    if (this.synthActive && this.synthRpmParam && this.synthThrParam) {
      const cfg = VEHICLE_SYNTH_CONFIGS[this.vehicleProfile];
      const limRpm = Number(cfg.params['engine.limiter']) || 6700;
      const mappedRpm = clampedRpm * cfg.rpmScale + cfg.rpmOffset;
      const targetSynthRpm =
        clampedRpm >= 6340 && thrLoad > 0.65 ? limRpm + 25 : Math.max(400, mappedRpm);

      this.synthRpmParam.setTargetAtTime(targetSynthRpm, now, 0.015);
      this.synthThrParam.setTargetAtTime(thrLoad, now, 0.018);

      if (gearIndex !== this.lastSynthGear) {
        this.lastSynthGear = gearIndex;
        if (this.synthNode) {
          try {
            this.synthNode.port.postMessage({ type: 'gear', value: gearIndex });
          } catch {
            // ignore worklet port errors
          }
        }
      }

      if (this.synthMasterGain) {
        const synthLevel = (0.48 + thrLoad * 0.22 + rpmNorm * 0.1) * cfg.outputTrim;
        this.synthMasterGain.gain.setTargetAtTime(synthLevel, now, 0.035);
      }

      // Camera perspective EQ sync (external chase vs interior/hood)
      if (isInteriorCamera !== undefined && isInteriorCamera !== this.isInteriorCamera) {
        this.setCameraPerspective(isInteriorCamera);
      }

      this.masterGain.gain.setTargetAtTime(0.0, now, 0.03);
      this.sampleEngine?.update(clampedRpm, thrLoad, dt, gearIndex);
    } else {
      const lastBandIdx = V8_RPM_BANDS.length - 1;
      let lowerIdx = 0;
      let upperIdx = 0;
      let wLow = 1.0;
      let wHigh = 0.0;

      if (clampedRpm <= V8_RPM_BANDS[0]) {
        lowerIdx = 0;
        upperIdx = 0;
      } else if (clampedRpm >= V8_RPM_BANDS[lastBandIdx]) {
        lowerIdx = lastBandIdx;
        upperIdx = lastBandIdx;
      } else {
        for (let i = 0; i < lastBandIdx; i++) {
          const bandLo = V8_RPM_BANDS[i];
          const bandHi = V8_RPM_BANDS[i + 1];
          if (clampedRpm >= bandLo && clampedRpm <= bandHi) {
            lowerIdx = i;
            upperIdx = i + 1;
            const t = (clampedRpm - bandLo) / (bandHi - bandLo);
            wLow = Math.cos(t * Math.PI * 0.5);
            wHigh = Math.sin(t * Math.PI * 0.5);
            break;
          }
        }
      }

      const pitchScale =
        this.vehicleProfile === 'baja_buggy'
          ? 0.87
          : this.vehicleProfile === 'porsche_911'
            ? 1.02
            : this.vehicleProfile === 'i30'
              ? 0.96
              : this.vehicleProfile === 'urus'
                ? 0.94
                : 0.9;
      for (let i = 0; i < V8_RPM_BANDS.length; i++) {
        const bandRpm = V8_RPM_BANDS[i];
        const rate = Math.max(0.49, Math.min(1.7, (clampedRpm / bandRpm) * pitchScale));
        const bandWeight =
          lowerIdx === upperIdx
            ? i === lowerIdx
              ? 1.0
              : 0.0
            : i === lowerIdx
              ? wLow
              : i === upperIdx
                ? wHigh
                : 0.0;

        const onCh = this.v8OnChannels[i];
        if (onCh) {
          onCh.source.playbackRate.setTargetAtTime(rate, now, 0.024);
          onCh.gain.gain.setTargetAtTime(bandWeight, now, 0.03);
        }

        const offCh = this.v8OffChannels[i];
        if (offCh) {
          offCh.source.playbackRate.setTargetAtTime(rate, now, 0.024);
          offCh.gain.gain.setTargetAtTime(bandWeight, now, 0.03);
        }
      }

      if (this.v8OnMixGain && this.v8OffMixGain) {
        const idleWarmth =
          clampedRpm < 1080 ? Math.max(0, (1080 - clampedRpm) / 260) * (1 - thrLoad) : 0;
        const effectiveLoad = Math.max(thrLoad, idleWarmth * 0.32);
        const onMix = Math.sin(effectiveLoad * Math.PI * 0.5);
        const offMix =
          Math.cos(effectiveLoad * Math.PI * 0.5) *
          (0.92 + (isEngineBraking ? 0.14 : 0) + this.overrunBurble * 0.12);
        this.v8OnMixGain.gain.setTargetAtTime(onMix, now, 0.03);
        this.v8OffMixGain.gain.setTargetAtTime(offMix, now, 0.03);
      }

      // Real-time DSP: asymmetric cylinder-pressure drive increases sharply under throttle vs engine braking
      const gearLoadNorm = Math.min(1.25, (Math.max(1, gearIndex) - 1) / 3);
      const driveGain =
        (0.78 + thrLoad * (1.28 + gearLoadNorm * 0.30) + rpmNorm * 0.16) *
        (this.vehicleProfile === 'baja_buggy' ? 1.08 : 1.0);
      this.enginePreDrive.gain.setTargetAtTime(driveGain, now, 0.035);

      // Dynamic throttle-load lowpass filter (630 Hz off-throttle/decel up to 4680 Hz WOT)
      const maxCutoff =
        this.vehicleProfile === 'baja_buggy'
          ? 4150
          : this.vehicleProfile === 'porsche_911'
            ? 4950
            : this.vehicleProfile === 'urus'
              ? 4780
              : 4680;
      const cutoff = 630 + Math.pow(thrLoad, 0.85) * (maxCutoff - 630);
      this.loadLowpass.frequency.setTargetAtTime(cutoff, now, 0.032);
      this.loadLowpass.Q.setTargetAtTime(isEngineBraking ? 1.48 : 0.78 + thrLoad * 0.24, now, 0.04);

      // Camera perspective EQ sync (external chase vs interior/hood)
      if (isInteriorCamera !== undefined && isInteriorCamera !== this.isInteriorCamera) {
        this.setCameraPerspective(isInteriorCamera);
      }

      const masterVol = this.workletFailed ? 0.34 + thrLoad * 0.24 + rpmNorm * 0.12 : 0.0;
      this.masterGain.gain.setTargetAtTime(masterVol, now, 0.04);
    }

    // Asphalt tire rolling hum
    if (this.roadChannel) {
      const asphaltMask = Math.max(0.18, 1.0 - offRoadBlend * 0.82);
      const roadVol = Math.pow(speedNorm, 0.68) * 0.24 * asphaltMask;
      const roadRate = 0.72 + speedNorm * 0.68;
      this.roadChannel.source.playbackRate.setTargetAtTime(roadRate, now, 0.06);
      this.roadChannel.gain.gain.setTargetAtTime(roadVol, now, 0.06);
    }

    const safeMaxSpeed = Math.max(30, maxSpeedMs);

    // Aerodynamics: wind_rush.wav builds progressively from ~60 km/h (smooth power curve),
    // fuller at high speed and lightly buffeted by a slow low-frequency modulation.
    if (this.windChannel) {
      const speedKmh = Math.abs(absSpeed * 3.6);
      const maxKmh = Math.max(170, safeMaxSpeed * 3.6);
      // Wind now starts building at ~42 km/h so the "air rushing past" cue is present from
      // mid speed, with a faster (exponent 1.45) and louder ramp at the top end + nitro boost.
      const windSpan = Math.max(40, maxKmh - 42);
      const windNorm = Number.isFinite(speedKmh)
        ? Math.max(0, Math.min(1, (speedKmh - 42) / windSpan))
        : 0;
      const perspectiveWindScale = this.isInteriorCamera ? 0.72 : 1.0;
      const nitroWind = nitroActive ? 1.22 : 1.0;
      const buffeting =
        1.0 +
        (0.05 + 0.08 * windNorm) *
          (Math.sin(now * 3.1 + Math.sin(now * 1.3) * 0.9) * 0.6 + Math.sin(now * 5.7) * 0.4);
      const windVolRaw = Math.pow(windNorm, 1.45) * 0.86 * buffeting * nitroWind;
      const windVol = Number.isFinite(windVolRaw)
        ? Math.max(0, Math.min(0.84, windVolRaw)) * perspectiveWindScale
        : 0;
      const windRate = 0.78 + Math.min(1.15, windNorm) * 0.95;

      if (Math.abs(windVol - this.windCachedVol) > 0.012) {
        this.windCachedVol = windVol;
        this.windChannel.gain.gain.setTargetAtTime(windVol, now, 0.05);
      }
      if (Math.abs(windRate - this.windCachedRate) > 0.02) {
        this.windCachedRate = windRate;
        this.windChannel.source.playbackRate.setTargetAtTime(windRate, now, 0.06);
      }
      if (this.windLowpass) {
        const lpHz = 380 + Math.min(1.15, windNorm) * 4600 + (nitroActive ? 900 : 0);
        if (Math.abs(lpHz - this.windCachedLp) > 60) {
          this.windCachedLp = lpHz;
          this.windLowpass.frequency.setTargetAtTime(lpHz, now, 0.06);
        }
      }
      if (this.windHighpass) {
        const hpHz = 140 + Math.min(1, windNorm) * 170;
        if (Math.abs(hpHz - this.windCachedHp) > 12) {
          this.windCachedHp = hpHz;
          this.windHighpass.frequency.setTargetAtTime(hpHz, now, 0.07);
        }
      }
      if (this.windHighshelf) {
        const clampedWind = Math.min(1, windNorm);
        const shelfGain = 0.5 + clampedWind * 14.0 + (nitroActive ? 2.5 : 0);
        if (Math.abs(shelfGain - this.windCachedShelfGain) > 0.8) {
          this.windCachedShelfGain = shelfGain;
          this.windHighshelf.gain.setTargetAtTime(shelfGain, now, 0.07);
        }
        const shelfHz = 2700 - clampedWind * 850;
        if (Math.abs(shelfHz - this.windCachedShelfHz) > 80) {
          this.windCachedShelfHz = shelfHz;
          this.windHighshelf.frequency.setTargetAtTime(shelfHz, now, 0.07);
        }
      }
    }

    // Surface-reactive gravel crunch & rhythmic zebra curb rumble (gravel_curb.wav modulated by curbBlend)
    const curbActive = curbBlend > 0.05;
    if (this.gravelChannel) {
      this.curbPhase += safeDt * absSpeed * 4.4;
      const curbRipple = 0.80 + 0.20 * Math.sin(this.curbPhase);
      const speedGate = Math.min(1, absSpeed / 7.5);

      const curbVol = curbActive ? Math.min(1, curbBlend) * speedGate * (0.15 + speedNorm * 0.25) * curbRipple : 0;
      const offRoadVol = offRoadBlend * 0.92 * speedGate * 0.30;
      const gravelVol = Math.min(0.35, Math.max(curbVol, offRoadVol) + Math.min(curbVol, offRoadVol) * 0.22);

      const gravelRate = curbActive
        ? 0.68 + speedNorm * 0.80 + Math.min(1, curbBlend) * 0.12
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

    const slipStress = Math.max(0, Math.min(1.15, (tireSlip - 0.10) / 0.72));
    const latStress = Math.max(0, Math.min(1.15, (absLatG - 0.68) / 0.95));
    const handbrakeStress = handbrake && absSpeed > 2.2 ? Math.min(1, 0.72 + speedNorm * 0.28) : 0;
    const combinedStress = Math.max(slipStress, latStress * 0.92, handbrakeStress);

    // Phase 1 (early tread squirm/scrub) & Phase 2 (resonant rubber tearing)
    const phase1Scrub = Math.max(0, Math.min(1, combinedStress * 1.18)) * wheelSpinGate * asphaltMask;
    const phase2Raw = Math.max(
      Math.max(0, (tireSlip - 0.30) / 0.55),
      Math.max(0, (absLatG - 0.74) / 0.95),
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
      this.tireScrubFilter.frequency.setTargetAtTime(380 + speedNorm * 110 + absLatG * 60, now, 0.045);
      this.tireScrubFilter.Q.setTargetAtTime(1.25 + phase1Scrub * 0.75, now, 0.045);
      this.tireScrubGain.gain.setTargetAtTime(phase1Scrub * 0.48, now, 0.035);

      // Phase 2 five warm damped rubber bands (340, 480, 740, 1060, 1480 Hz) — low band adds body/growl
      const bandBaseWeights = [0.78, 0.95, 0.85, 0.55, 0.30];
      const pitchShift =
        0.86 +
        speedNorm * 0.10 +
        Math.min(0.16, absLatG * 0.05 + phase2Rip * 0.07 + slipStress * 0.04);
      const resonantQ = 1.65 + phase2Rip * 1.15 + Math.min(0.45, absLatG * 0.25);

      for (let i = 0; i < TIRE_RESONANT_BANDS_HZ.length; i++) {
        const baseHz = TIRE_RESONANT_BANDS_HZ[i];
        const bp = this.tireBandFilters[i];
        const bg = this.tireBandGains[i];
        const jitA = this.tireJitterGainsA[i];
        const jitB = this.tireJitterGainsB[i];

        // Higher frequencies bloom later as slipRatio and lateral G-force peak
        const bandOnset = Math.max(0, Math.min(1, phase2Rip * (1.22 - i * 0.11) - i * 0.035));
        bp.frequency.setTargetAtTime(baseHz * pitchShift, now, 0.04);
        bp.Q.setTargetAtTime(resonantQ + i * 0.15, now, 0.04);
        bg.gain.setTargetAtTime(bandOnset * bandBaseWeights[i], now, 0.03);

        const jitterDepth = 0.010 + phase2Rip * 0.016;
        jitA.gain.setTargetAtTime(baseHz * jitterDepth, now, 0.04);
        jitB.gain.setTargetAtTime((i % 2 === 0 ? 1 : -1) * baseHz * jitterDepth * 0.78, now, 0.04);
      }

      // Light tanh saturation drive + progressive master level
      const driveLevel = 0.50 + Math.max(phase1Scrub * 0.32, phase2Rip) * 0.92;
      this.tireDriveGain.gain.setTargetAtTime(driveLevel, now, 0.035);

      const perspectiveScale = this.isInteriorCamera ? 0.76 : 1.0;
      if (this.tireScreechChannel) {
        const screechPitch =
          0.80 + Math.min(0.36, slipStress * 0.17 + absLatG * 0.09 + speedNorm * 0.09);
        const screechVol = Math.min(
          0.30,
          (phase1Scrub * 0.10 + phase2Rip * 0.24) * perspectiveScale,
        );
        this.tireScreechChannel.source.playbackRate.setTargetAtTime(screechPitch, now, 0.04);
        this.tireScreechChannel.gain.gain.setTargetAtTime(screechVol, now, 0.035);
        if (this.tireScreechFilter) {
          const stressNorm = Math.min(1, combinedStress);
          this.tireScreechFilter.frequency.setTargetAtTime(
            1350 + stressNorm * 1350,
            now,
            0.04,
          );
          this.tireScreechFilter.Q.setTargetAtTime(0.8 + stressNorm * 0.55, now, 0.05);
        }
        if (this.tireScreechBodyPeak) {
          this.tireScreechBodyPeak.frequency.setTargetAtTime(520 + slipStress * 220, now, 0.05);
          this.tireScreechBodyPeak.gain.setTargetAtTime(
            2.8 + Math.min(1, combinedStress) * 3.4,
            now,
            0.05,
          );
        }
      }

      const proceduralScale = this.tireScreechChannel ? 0.38 : 1.0;
      const targetTireVol =
        Math.min(0.25, (phase1Scrub * 0.08 + phase2Rip * 0.19) * perspectiveScale) *
        proceduralScale;
      this.tireMasterGain.gain.setTargetAtTime(targetTireVol, now, 0.035);
    }

    if (rivals && listener) {
      this.updateNpcSpatialAudio(rivals, listener, now);
    }

    // World soundscape last: reads the same smoothed listener/speed, never blocks the engine mix
    this.ambient?.update(safeDt, listener, absSpeed);
  }

  public playUpshiftBark() {
    if (!this.enabled) return;
    const nowMs = performance.now();
    if (nowMs - this.lastBarkAtMs < 240) return;
    this.lastBarkAtMs = nowMs;
    if (this.synthActive && this.synthNode) {
      const cfg = VEHICLE_SYNTH_CONFIGS[this.vehicleProfile];
      try {
        this.synthNode.port.postMessage({
          type: 'trigger',
          name: 'shift',
          value: this.lastSynthGear,
        });
        if (cfg.params['turbo.enabled'] && this.prevRpm > 3200) {
          this.synthNode.port.postMessage({
            type: 'trigger',
            name: 'bov',
            value: 0.72,
          });
        }
      } catch {
        // ignore worklet trigger errors
      }
      return;
    }
    const fallbackVol = this.isInteriorCamera ? 0.30 : 0.38;
    this.playBufferOneShot('upshift_bark', fallbackVol, 0.85 + Math.random() * 0.10);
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
    this.playBufferOneShot('engine_start', 0.30, 0.9);
  }

  public playImpact(impactSpeedMs: number, lateralScrape = 0) {
    if (!this.enabled || impactSpeedMs <= 1.15) return;
    const ctx = this.ensureContext();
    const strength = Math.max(0.10, Math.min(1, (impactSpeedMs - 1.15) / 18.0));

    // Layer 1a: Heavy sample crunch texture scaled by deltaV
    this.playBufferOneShot('impact_heavy', 0.08 + strength * 0.28, 0.90 + Math.random() * 0.14);

    if (!ctx) return;
    const t0 = ctx.currentTime;

    try {
      // Layer 1b: Sub-bass impact (65 Hz with rapid downward pitch drop) proportional to deltaV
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

      // Layer 2: Filtered metallic friction burst (1200-3000 Hz) proportional to deltaV & lateral scrape
      const scrapeFactor = Math.max(0.28, Math.min(1, lateralScrape));
      const scrapeBuf = this.ensureScrapeNoiseBuffer(ctx);
      const scrapeSrc = ctx.createBufferSource();
      scrapeSrc.buffer = scrapeBuf;
      scrapeSrc.playbackRate.setValueAtTime(0.92 + strength * 0.30, t0);

      const scrapeDur = 0.14 + strength * 0.20;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      const startHz = Math.min(3000, 1750 + strength * 1250);
      const endHz = Math.max(1200, 1200 + strength * 380);
      bp.frequency.setValueAtTime(startHz, t0);
      bp.frequency.exponentialRampToValueAtTime(endHz, t0 + scrapeDur);
      bp.Q.setValueAtTime(2.4, t0);

      const scrapeGain = ctx.createGain();
      const scrapePeak = Math.min(0.46, (0.12 + strength * 0.32) * scrapeFactor);
      scrapeGain.gain.setValueAtTime(0.001, t0);
      scrapeGain.gain.linearRampToValueAtTime(scrapePeak, t0 + 0.006);
      scrapeGain.gain.exponentialRampToValueAtTime(0.001, t0 + scrapeDur);

      scrapeSrc.connect(bp);
      bp.connect(scrapeGain);
      scrapeGain.connect(this.masterCompressor ?? ctx.destination);
      scrapeSrc.start(t0, Math.random() * 0.35, scrapeDur + 0.04);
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
    this.worldSfx?.triggerLapChime(isVictory);
  }

  public playHorn(durationMs = 380) {
    const durSec = Math.max(0.18, Math.min(0.72, durationMs / 1000));
    this.playBufferOneShot('horn', 0.34, 1.0, durSec);
  }

  public playGearClick() {
    this.playBufferOneShot('gear_shift', 0.32, 0.94 + Math.random() * 0.12);
  }

  public playTurnBlinker() {
    if (!this.enabled) return;
    this.playBufferOneShot('turn_blinker', 0.14, 0.97 + Math.random() * 0.06);
  }

  public resumeIfSuspended() {
    if (this.enabled && this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {
        // ignore resume rejections on a context that is being torn down
      });
    }
  }

  public playStartLightTone(isGreen: boolean) {
    if (!this.enabled) return;
    this.playBufferOneShot(isGreen ? 'countdown_go' : 'countdown_beep', 0.28, 1.0);
    this.worldSfx?.triggerStartLight(isGreen);
  }

  public dispose() {
    this.stop();
    this.ambient?.dispose();
    this.ambient = null;
    if (this.ctx) {
      void this.ctx.close().catch(() => {
        // ignore close rejections
      });
      this.ctx = null;
    }
    this.buffers.clear();
    this.loadPromise = null;
  }
}
