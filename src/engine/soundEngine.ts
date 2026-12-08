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
  | 'tire_chirp'
  | 'tire_skid'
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
  tire_chirp: getAssetUrl('audio/tire_chirp.wav'),
  tire_skid: getAssetUrl('audio/tire_skid.wav'),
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

interface EngineBandSpec {
  rpm: number;
  onKey: AudioAssetKey;
  offKey: AudioAssetKey;
}

const ENGINE_BAND_SPECS: readonly EngineBandSpec[] = [
  { rpm: 840, onKey: 'v8_on_840', offKey: 'v8_off_840' },
  { rpm: 1400, onKey: 'v8_on_1400', offKey: 'v8_off_1400' },
  { rpm: 2100, onKey: 'v8_on_2100', offKey: 'v8_off_2100' },
  { rpm: 2900, onKey: 'v8_on_2900', offKey: 'v8_off_2900' },
  { rpm: 3700, onKey: 'v8_on_3700', offKey: 'v8_off_3700' },
  { rpm: 4500, onKey: 'v8_on_4500', offKey: 'v8_off_4500' },
  { rpm: 5400, onKey: 'v8_on_5400', offKey: 'v8_off_5400' },
];

const POP_KEYS: readonly AudioAssetKey[] = ['exhaust_pop1', 'exhaust_pop2', 'exhaust_pop3'];

interface LoopChannel {
  source: AudioBufferSourceNode;
  gain: GainNode;
}

interface EngineBandPair {
  rpmCenter: number;
  onSource: AudioBufferSourceNode;
  onGain: GainNode;
  offSource: AudioBufferSourceNode;
  offGain: GainNode;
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

  private engineBands: EngineBandPair[] = [];
  private chirpChannel: LoopChannel | null = null;
  private skidChannel: LoopChannel | null = null;
  private skidToneFilter: BiquadFilterNode | null = null;
  private roadChannel: LoopChannel | null = null;
  private windChannel: LoopChannel | null = null;
  private windHighshelf: BiquadFilterNode | null = null;
  private gravelChannel: LoopChannel | null = null;
  private gravelToneFilter: BiquadFilterNode | null = null;
  private transOsc: OscillatorNode | null = null;
  private diffOsc: OscillatorNode | null = null;
  private transFilter: BiquadFilterNode | null = null;
  private transGain: GainNode | null = null;

  private enginePreDrive: GainNode | null = null;
  private loadLowpass: BiquadFilterNode | null = null;
  private blockMidLowPeak: BiquadFilterNode | null = null;
  private perspectiveLowpass: BiquadFilterNode | null = null;
  private masterGain: GainNode | null = null;
  private masterCompressor: DynamicsCompressorNode | null = null;
  private ambienceBus: GainNode | null = null;
  private ambienceDry: GainNode | null = null;
  private ambienceConvolver: ConvolverNode | null = null;
  private ambienceWet: GainNode | null = null;
  private ambienceIrBuf: AudioBuffer | null = null;
  private npcVoices = new Map<number, NpcEngineVoice>();

  private backfireNoiseBuf: AudioBuffer | null = null;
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

  private hasAllEngineStems(): boolean {
    for (const spec of ENGINE_BAND_SPECS) {
      if (!this.buffers.has(spec.onKey) || !this.buffers.has(spec.offKey)) {
        return false;
      }
    }
    return true;
  }

  private spawnLoopGraph() {
    if (this.loopsActive || !this.ctx || !this.enabled) return;
    const ctx = this.ctx;
    if (!this.hasAllEngineStems()) return;

    const masterCompressor = ctx.createDynamicsCompressor();
    masterCompressor.threshold.value = -10;
    masterCompressor.knee.value = 8;
    masterCompressor.ratio.value = 4;
    masterCompressor.attack.value = 0.004;
    masterCompressor.release.value = 0.14;
    masterCompressor.connect(ctx.destination);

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
    compressor.threshold.value = -13;
    compressor.knee.value = 10;
    compressor.ratio.value = 3.2;
    compressor.attack.value = 0.005;
    compressor.release.value = 0.13;

    const enginePreDrive = ctx.createGain();
    enginePreDrive.gain.value = 0.85;

    const shaper = ctx.createWaveShaper();
    shaper.curve = this.createAsymmetricCylinderCurve(1.48, 0.16);
    shaper.oversample = '2x';

    const warmChest = ctx.createBiquadFilter();
    warmChest.type = 'peaking';
    warmChest.frequency.value = 92;
    warmChest.Q.value = 0.85;
    warmChest.gain.value = 2.8;

    const loadLowpass = ctx.createBiquadFilter();
    loadLowpass.type = 'lowpass';
    loadLowpass.frequency.value = 750;
    loadLowpass.Q.value = 0.7;

    // Camera perspective EQ: muffles rear exhaust highs and boosts engine-block/intake mid-lows in hood view
    const blockMidLowPeak = ctx.createBiquadFilter();
    blockMidLowPeak.type = 'peaking';
    blockMidLowPeak.frequency.value = 235;
    blockMidLowPeak.Q.value = 0.85;
    blockMidLowPeak.gain.value = this.isInteriorCamera ? 5.5 : 0.0;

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

    // Procedural Backfire (Pop & Bang) Subgraph: strong saturation + 65 ms short canyon/pipe echo
    this.ensureBackfireNoiseBuffer(ctx);
    const backfireShaper = ctx.createWaveShaper();
    backfireShaper.curve = this.createAsymmetricCylinderCurve(4.6, 0.22);
    backfireShaper.oversample = '2x';

    const backfireMasterGain = ctx.createGain();
    backfireMasterGain.gain.value = this.isInteriorCamera ? 0.36 : 0.62;

    const backfireEchoDelay = ctx.createDelay(0.25);
    backfireEchoDelay.delayTime.value = 0.065; // 65 ms short metallic exhaust echo

    const backfireEchoFilter = ctx.createBiquadFilter();
    backfireEchoFilter.type = 'lowpass';
    backfireEchoFilter.frequency.value = 1550;

    const backfireEchoFeedback = ctx.createGain();
    backfireEchoFeedback.gain.value = 0.34;

    const backfireEchoWet = ctx.createGain();
    backfireEchoWet.gain.value = 0.44;

    backfireShaper.connect(backfireMasterGain);
    backfireMasterGain.connect(ambienceBus);
    backfireMasterGain.connect(backfireEchoDelay);
    backfireEchoDelay.connect(backfireEchoFilter);
    backfireEchoFilter.connect(backfireEchoFeedback);
    backfireEchoFeedback.connect(backfireEchoDelay);
    backfireEchoFilter.connect(backfireEchoWet);
    backfireEchoWet.connect(ambienceBus);

    // Start all 7 dual-layer pairs at the exact same AudioContext timestamp for phase-locked alignment
    const syncStartAt = ctx.currentTime + 0.025;
    const initRpm = 840;
    const engineBands: EngineBandPair[] = [];

    for (let i = 0; i < ENGINE_BAND_SPECS.length; i++) {
      const spec = ENGINE_BAND_SPECS[i];
      const onBuf = this.buffers.get(spec.onKey)!;
      const offBuf = this.buffers.get(spec.offKey)!;
      const initRate = initRpm / spec.rpm;

      const onSource = ctx.createBufferSource();
      onSource.buffer = onBuf;
      onSource.loop = true;
      onSource.playbackRate.setValueAtTime(initRate, syncStartAt);
      const onGain = ctx.createGain();
      onGain.gain.setValueAtTime(0.0, syncStartAt);
      onSource.connect(onGain);
      onGain.connect(engineBus);

      const offSource = ctx.createBufferSource();
      offSource.buffer = offBuf;
      offSource.loop = true;
      offSource.playbackRate.setValueAtTime(initRate, syncStartAt);
      const offGain = ctx.createGain();
      offGain.gain.setValueAtTime(i === 0 ? 1.0 : 0.0, syncStartAt);
      offSource.connect(offGain);
      offGain.connect(engineBus);

      onSource.start(syncStartAt);
      offSource.start(syncStartAt);

      engineBands.push({
        rpmCenter: spec.rpm,
        onSource,
        onGain,
        offSource,
        offGain,
      });
    }

    const chirpBuf = this.buffers.get('tire_chirp');
    let chirpChannel: LoopChannel | null = null;
    if (chirpBuf) {
      const src = ctx.createBufferSource();
      src.buffer = chirpBuf;
      src.loop = true;
      const gain = ctx.createGain();
      gain.gain.value = 0.0;
      src.connect(gain);
      gain.connect(ambienceBus);
      src.start(syncStartAt);
      chirpChannel = { source: src, gain };
    }

    const skidBuf = this.buffers.get('tire_skid');
    let skidChannel: LoopChannel | null = null;
    let skidToneFilter: BiquadFilterNode | null = null;
    if (skidBuf) {
      const src = ctx.createBufferSource();
      src.buffer = skidBuf;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1150;
      filter.Q.value = 1.15;
      const gain = ctx.createGain();
      gain.gain.value = 0.0;
      src.connect(filter);
      filter.connect(gain);
      gain.connect(ambienceBus);
      src.start(syncStartAt);
      skidChannel = { source: src, gain };
      skidToneFilter = filter;
    }

    const roadChannel = this.createStartedLoop(ctx, 'road_roll', ambienceBus, 0.0);

    const windBuf = this.buffers.get('wind_rush');
    let windChannel: LoopChannel | null = null;
    let windHighshelf: BiquadFilterNode | null = null;
    if (windBuf) {
      const src = ctx.createBufferSource();
      src.buffer = windBuf;
      src.loop = true;
      const shelf = ctx.createBiquadFilter();
      shelf.type = 'highshelf';
      shelf.frequency.value = 2800;
      shelf.gain.value = 0.0;
      const gain = ctx.createGain();
      gain.gain.value = 0.0;
      src.connect(shelf);
      shelf.connect(gain);
      gain.connect(ambienceBus);
      src.start(syncStartAt);
      windChannel = { source: src, gain };
      windHighshelf = shelf;
    }

    // Transmission & differential gear whine synth (triangle + sine -> 900-2600 Hz bandpass)
    const transOsc = ctx.createOscillator();
    transOsc.type = 'triangle';
    transOsc.frequency.setValueAtTime(900, syncStartAt);

    const diffOsc = ctx.createOscillator();
    diffOsc.type = 'sine';
    diffOsc.frequency.setValueAtTime(450, syncStartAt);

    const diffSubGain = ctx.createGain();
    diffSubGain.gain.value = 0.35;

    const transFilter = ctx.createBiquadFilter();
    transFilter.type = 'bandpass';
    transFilter.frequency.value = 900;
    transFilter.Q.value = 2.6;

    const transGain = ctx.createGain();
    transGain.gain.value = 0.0;

    transOsc.connect(transFilter);
    diffOsc.connect(diffSubGain);
    diffSubGain.connect(transFilter);
    transFilter.connect(transGain);
    transGain.connect(ambienceBus);
    transOsc.start(syncStartAt);
    diffOsc.start(syncStartAt);

    const gravelBuf = this.buffers.get('gravel_curb');
    let gravelChannel: LoopChannel | null = null;
    let gravelToneFilter: BiquadFilterNode | null = null;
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
      gain.connect(ambienceBus);
      src.start(syncStartAt);
      gravelChannel = { source: src, gain };
      gravelToneFilter = filter;
    }

    this.engineBands = engineBands;
    this.chirpChannel = chirpChannel;
    this.skidChannel = skidChannel;
    this.skidToneFilter = skidToneFilter;
    this.roadChannel = roadChannel;
    this.windChannel = windChannel;
    this.windHighshelf = windHighshelf;
    this.gravelChannel = gravelChannel;
    this.gravelToneFilter = gravelToneFilter;
    this.transOsc = transOsc;
    this.diffOsc = diffOsc;
    this.transFilter = transFilter;
    this.transGain = transGain;
    this.enginePreDrive = enginePreDrive;
    this.loadLowpass = loadLowpass;
    this.blockMidLowPeak = blockMidLowPeak;
    this.perspectiveLowpass = perspectiveLowpass;
    this.masterGain = master;
    this.masterCompressor = masterCompressor;
    this.ambienceBus = ambienceBus;
    this.ambienceDry = ambienceDry;
    this.ambienceConvolver = ambienceConvolver;
    this.ambienceWet = ambienceWet;
    this.backfireShaper = backfireShaper;
    this.backfireMasterGain = backfireMasterGain;
    this.backfireEchoDelay = backfireEchoDelay;
    this.pendingBackfireFlashes = [];
    this.loopsActive = true;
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
      for (const ch of [this.chirpChannel, this.skidChannel, this.roadChannel, this.windChannel, this.gravelChannel]) {
        if (ch && this.ctx) {
          ch.gain.gain.setTargetAtTime(0, now, 0.03);
        }
      }
      if (this.transGain && this.ctx) {
        this.transGain.gain.setTargetAtTime(0, now, 0.03);
      }
      for (const voice of this.npcVoices.values()) {
        if (this.ctx) {
          voice.gain.gain.setTargetAtTime(0, now, 0.025);
        }
        voice.source.stop(stopAt);
      }
      for (const band of this.engineBands) {
        band.onSource.stop(stopAt);
        band.offSource.stop(stopAt);
      }
      this.chirpChannel?.source.stop(stopAt);
      this.skidChannel?.source.stop(stopAt);
      this.roadChannel?.source.stop(stopAt);
      this.windChannel?.source.stop(stopAt);
      this.gravelChannel?.source.stop(stopAt);
      this.transOsc?.stop(stopAt);
      this.diffOsc?.stop(stopAt);
    } catch {
      // ignore stop errors
    }
    this.npcVoices.clear();
    this.engineBands = [];
    this.chirpChannel = null;
    this.skidChannel = null;
    this.skidToneFilter = null;
    this.roadChannel = null;
    this.windChannel = null;
    this.windHighshelf = null;
    this.gravelChannel = null;
    this.gravelToneFilter = null;
    this.transOsc = null;
    this.diffOsc = null;
    this.transFilter = null;
    this.transGain = null;
    this.curbBlockPhase = 0;
    this.wasOnCurb = false;
    this.enginePreDrive = null;
    this.loadLowpass = null;
    this.blockMidLowPeak = null;
    this.perspectiveLowpass = null;
    this.masterGain = null;
    this.masterCompressor = null;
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

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(volume, startAt);
      if (maxDurSec && maxDurSec > 0.06) {
        gain.gain.setValueAtTime(volume, startAt + maxDurSec - 0.045);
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
    this.prevRpm = 840;
    this.overrunBurble = 0;
    this.curbBlockPhase = 0;
    this.wasOnCurb = false;

    void this.ensureBuffersLoaded().then(() => {
      if (this.enabled && !this.loopsActive) {
        this.spawnLoopGraph();
      }
    });
    if (this.hasAllEngineStems()) {
      this.spawnLoopGraph();
    }
    return true;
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
      // Short low-end chassis thump strictly inside 55-95 Hz synced to zebra block spacing
      const startHz = 68 + speedNorm * 27; // 68..95 Hz
      const endHz = 55 + speedNorm * 13; // 55..68 Hz
      osc.frequency.setValueAtTime(startHz, t0);
      osc.frequency.exponentialRampToValueAtTime(endHz, t0 + 0.026);

      const gain = ctx.createGain();
      const perspectiveScale = this.isInteriorCamera ? 1.12 : 0.96;
      const peak = Math.min(0.25, (0.085 + speedNorm * 0.145) * Math.min(1, curbBlend) * perspectiveScale);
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

  private scheduleBackfireSequence(minCount: number, maxCount: number, intensity: number) {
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
      this.pendingBackfireFlashes.push({
        fireAtMs: nowMs + accDelaySec * 1000,
        intensity: burstStrength,
      });
    }
  }

  public triggerUpshiftBackfire(rpm: number) {
    if (!this.enabled || !this.loopsActive || rpm < 3600) return;
    const nowMs = performance.now();
    if (nowMs - this.lastPopAtMs < 180) return;
    this.lastPopAtMs = nowMs;
    const rpmFactor = Math.max(0.55, Math.min(1.1, (rpm - 3200) / 3000));
    this.scheduleBackfireSequence(1, 3, 0.85 * rpmFactor);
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

    // Procedural backfire pops & bangs: sharp throttle lift (> 3600 RPM), downshift blip, or rev-limiter cut
    const nowMs = performance.now();
    const sharpLift = this.prevThrottle > 0.38 && thr < 0.14 && clampedRpm > 3600;
    const downshiftBlip = clampedRpm - this.prevRpm > 460 && thr < 0.25 && clampedRpm > 3600;
    const revLimiterCut = clampedRpm >= 6280 && thr > 0.72;

    if (sharpLift || downshiftBlip) {
      this.overrunBurble = 1.0;
      if (nowMs - this.lastPopAtMs > 250) {
        this.lastPopAtMs = nowMs;
        const popIntensity = 0.72 + rpmNorm * 0.42;
        this.scheduleBackfireSequence(1, 3, popIntensity);
      }
    } else if (revLimiterCut && nowMs - this.lastRevCutAtMs > 135) {
      this.lastRevCutAtMs = nowMs;
      this.overrunBurble = 0.85;
      this.scheduleBackfireSequence(1, 2, 0.95);
    } else {
      this.overrunBurble *= 0.935;
      if (clampedRpm < 1280 || thr > 0.26) {
        this.overrunBurble *= 0.78;
      }
    }
    this.prevThrottle = thr;
    this.prevRpm = clampedRpm;

    // Smooth throttle for glitch-free equal-power on_load / off_load crossfading
    const safeDt = Math.max(0.001, Math.min(0.05, dt));
    const thrAlpha = 1 - Math.exp(-safeDt * 12.0);
    this.smoothedThrottle += (thr - this.smoothedThrottle) * thrAlpha;
    const loadAngle = Math.max(0, Math.min(1, this.smoothedThrottle)) * Math.PI * 0.5;
    const onLoadGain = Math.sin(loadAngle);
    const offLoadGain = Math.cos(loadAngle);

    // Equal-power multi-RPM crossfade across [840, 1400, 2100, 2900, 3700, 4500, 5400] RPM
    const weights = new Array<number>(this.engineBands.length).fill(0);
    const lastIdx = this.engineBands.length - 1;
    if (lastIdx >= 0) {
      if (clampedRpm <= this.engineBands[0].rpmCenter) {
        weights[0] = 1;
      } else if (clampedRpm >= this.engineBands[lastIdx].rpmCenter) {
        weights[lastIdx] = 1;
      } else {
        for (let i = 0; i < lastIdx; i++) {
          const lo = this.engineBands[i].rpmCenter;
          const hi = this.engineBands[i + 1].rpmCenter;
          if (clampedRpm >= lo && clampedRpm <= hi) {
            const t = (clampedRpm - lo) / (hi - lo);
            weights[i] = Math.cos(t * Math.PI * 0.5);
            weights[i + 1] = Math.sin(t * Math.PI * 0.5);
            break;
          }
        }
      }
    }

    // Keep all bands phase-synchronized via identical RPM ratio time constants
    for (let i = 0; i < this.engineBands.length; i++) {
      const band = this.engineBands[i];
      const rate = Math.max(0.12, Math.min(8.5, clampedRpm / band.rpmCenter));
      const w = weights[i];
      band.onSource.playbackRate.setTargetAtTime(rate, now, 0.02);
      band.offSource.playbackRate.setTargetAtTime(rate, now, 0.02);
      band.onGain.gain.setTargetAtTime(w * onLoadGain, now, 0.025);
      band.offGain.gain.setTargetAtTime(w * offLoadGain, now, 0.025);
    }

    // Real-time DSP: asymmetric cylinder-pressure drive increases with throttle & current gear
    const gearIndex = Math.max(1, Math.min(6, Math.abs(Math.round(gear || 1))));
    const gearLoadNorm = Math.min(1.25, (gearIndex - 1) / 3);
    const thrLoad = Math.max(0, Math.min(1, this.smoothedThrottle));
    const driveGain = 0.78 + thrLoad * (0.52 + gearLoadNorm * 0.34) + rpmNorm * 0.14;
    this.enginePreDrive.gain.setTargetAtTime(driveGain, now, 0.035);

    // Dynamic load lowpass opens smoothly from 750 Hz (off-throttle) to 5800 Hz (WOT high-RPM)
    const loadOpenFactor = Math.pow(thrLoad, 0.9) * (0.48 + 0.52 * Math.pow(rpmNorm, 0.85));
    const cutoff = 750 + loadOpenFactor * (5800 - 750);
    this.loadLowpass.frequency.setTargetAtTime(cutoff, now, 0.035);

    // Camera perspective EQ sync (external chase vs interior/hood)
    if (isInteriorCamera !== undefined && isInteriorCamera !== this.isInteriorCamera) {
      this.setCameraPerspective(isInteriorCamera);
    }

    const masterVol = 0.25 + thrLoad * 0.18 + rpmNorm * 0.14;
    this.masterGain.gain.setTargetAtTime(masterVol, now, 0.04);

    // Asphalt tire rolling hum
    if (this.roadChannel) {
      const asphaltMask = Math.max(0.18, 1.0 - offRoadBlend * 0.82);
      const roadVol = Math.pow(speedNorm, 0.72) * 0.20 * asphaltMask;
      const roadRate = 0.72 + speedNorm * 0.64;
      this.roadChannel.source.playbackRate.setTargetAtTime(roadRate, now, 0.06);
      this.roadChannel.gain.gain.setTargetAtTime(roadVol, now, 0.06);
    }

    // Transmission & differential whine: filtered triangle+sine oscillator (bandpass 900-2600 Hz, 8%-14% vol)
    const safeMaxSpeed = Math.max(30, maxSpeedMs);
    const wheelSpeedRatio = Math.max(0, Math.min(1, absSpeed / safeMaxSpeed));
    if (this.transOsc && this.diffOsc && this.transFilter && this.transGain) {
      const gearEngaged = gear !== 0;
      const gearNorm = (gearIndex - 1) / 5;
      const transMix = Math.min(1, wheelSpeedRatio * 0.72 + gearNorm * 0.28 * Math.min(1, absSpeed / 6));
      const transHz = Math.max(900, Math.min(2600, 900 + transMix * (2600 - 900)));
      const rollingGate = gearEngaged ? Math.max(0, Math.min(1, (absSpeed - 1.0) / 5.0)) : 0;
      const transVol = rollingGate * (0.08 + 0.06 * Math.min(1, wheelSpeedRatio * 0.65 + thrLoad * 0.35));

      this.transOsc.frequency.setTargetAtTime(transHz, now, 0.04);
      this.diffOsc.frequency.setTargetAtTime(transHz * 0.5, now, 0.04);
      this.transFilter.frequency.setTargetAtTime(transHz, now, 0.04);
      this.transGain.gain.setTargetAtTime(transVol, now, 0.045);
    }

    // Aerodynamics: wind_rush.wav scales cubically ((speed / maxSpeed)^3) + opens highshelf > 140 km/h
    if (this.windChannel) {
      const aeroRatio = Math.max(0, Math.min(1.08, absSpeed / safeMaxSpeed));
      const windVol = Math.min(0.42, Math.pow(aeroRatio, 3) * 0.36);
      const windRate = 0.72 + Math.min(1, aeroRatio) * 0.66;
      const speedKmh = absSpeed * 3.6;
      const highSpeedOpen = Math.max(0, Math.min(1, (speedKmh - 140) / 85));

      this.windChannel.source.playbackRate.setTargetAtTime(windRate, now, 0.06);
      this.windChannel.gain.gain.setTargetAtTime(windVol, now, 0.06);
      if (this.windHighshelf) {
        this.windHighshelf.gain.setTargetAtTime(highSpeedOpen * 11.5, now, 0.07);
        this.windHighshelf.frequency.setTargetAtTime(2800 - highSpeedOpen * 850, now, 0.07);
      }
    }

    // Surface-reactive gravel crunch & rhythmic zebra curb rumble
    if (this.gravelChannel) {
      const curbActive = curbBlend > 0.1;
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

      // Synchronized short low-end pulses (55-95 Hz) locked to 2.2m zebra curb block traversal
      if (curbActive && absSpeed > 1.8) {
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
    }

    // Progressive tire audio: slipRatio 55%–85% triggers tire_chirp; >85% or handbrake crossfades to tire_skid modulated by latAccel G-force
    const absLatAccel = Math.abs(latAccel);
    const speedGate = Math.max(0, Math.min(1, (absSpeed - 1.2) / 9.5));

    if (this.chirpChannel) {
      const chirpAlpha = Math.max(0, Math.min(1, (tireSlip - 0.52) / 0.32));
      const targetChirpVol = chirpAlpha > 0 && tireSlip < 0.86 ? chirpAlpha * speedGate * 0.32 : 0.0;
      const chirpRate = 0.88 + speedGate * 0.16 + tireSlip * 0.12;
      this.chirpChannel.source.playbackRate.setTargetAtTime(chirpRate, now, 0.04);
      this.chirpChannel.gain.gain.setTargetAtTime(targetChirpVol, now, 0.035);
    }

    if (this.skidChannel && this.skidToneFilter) {
      const skidAlpha = handbrake || tireSlip >= 0.82 ? 1.0 : Math.max(0, Math.min(1, (tireSlip - 0.76) / 0.20));
      const targetSkidVol = skidAlpha * speedGate * 0.34;
      const pitchShift = 0.82 + speedGate * 0.22 + skidAlpha * 0.18 + absLatAccel * 0.08;
      this.skidChannel.source.playbackRate.setTargetAtTime(pitchShift, now, 0.04);

      // Modulate bandpass filter frequency by lateral acceleration (latAccel G-force) and slip intensity
      const latFilterHz = 850 + speedGate * 350 + absLatAccel * 420 + skidAlpha * 310;
      this.skidToneFilter.frequency.setTargetAtTime(latFilterHz, now, 0.04);
      this.skidChannel.gain.gain.setTargetAtTime(targetSkidVol, now, 0.035);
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
    if (!this.enabled || impactSpeedMs <= 2.2) return;
    const ctx = this.ensureContext();
    const strength = Math.max(0.14, Math.min(1, (impactSpeedMs - 2.0) / 20.0));

    // Layer 1a: Heavy sample crunch texture scaled by impact force
    this.playBufferOneShot('impact_heavy', 0.10 + strength * 0.22, 0.90 + Math.random() * 0.14);

    if (!ctx) return;
    const t0 = ctx.currentTime;

    try {
      // Layer 1b: Synthesized mass impact (70 Hz with downward pitch drop) proportional to impact strength
      const massOsc = ctx.createOscillator();
      massOsc.type = 'sine';
      massOsc.frequency.setValueAtTime(70, t0);
      massOsc.frequency.exponentialRampToValueAtTime(30, t0 + 0.16);

      const massGain = ctx.createGain();
      const massPeak = Math.min(0.68, 0.22 + strength * 0.44);
      massGain.gain.setValueAtTime(0.001, t0);
      massGain.gain.linearRampToValueAtTime(massPeak, t0 + 0.004);
      massGain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.18 + strength * 0.12);

      massOsc.connect(massGain);
      massGain.connect(this.masterCompressor ?? ctx.destination);
      massOsc.start(t0);
      massOsc.stop(t0 + 0.34);

      // Layer 2: Filtered metallic scrape (1200-3200 Hz) if there is lateral barrier friction
      if (lateralScrape > 0.05) {
        const scrapeBuf = this.ensureScrapeNoiseBuffer(ctx);
        const scrapeSrc = ctx.createBufferSource();
        scrapeSrc.buffer = scrapeBuf;
        scrapeSrc.playbackRate.setValueAtTime(0.92 + strength * 0.30, t0);

        const scrapeDur = 0.18 + strength * 0.18;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        const startHz = Math.min(3200, 2100 + strength * 1100);
        const endHz = Math.max(1200, 1260 + strength * 460);
        bp.frequency.setValueAtTime(startHz, t0);
        bp.frequency.exponentialRampToValueAtTime(endHz, t0 + scrapeDur);
        bp.Q.setValueAtTime(2.4, t0);

        const scrapeGain = ctx.createGain();
        const scrapePeak = Math.min(0.46, (0.14 + strength * 0.30) * Math.min(1, lateralScrape));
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
