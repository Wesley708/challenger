import { getAssetUrl } from '../utils/assets';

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
  private gravelChannel: LoopChannel | null = null;

  private enginePreDrive: GainNode | null = null;
  private loadLowpass: BiquadFilterNode | null = null;
  private blockMidLowPeak: BiquadFilterNode | null = null;
  private perspectiveLowpass: BiquadFilterNode | null = null;
  private masterGain: GainNode | null = null;

  private backfireNoiseBuf: AudioBuffer | null = null;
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
    master.connect(ctx.destination);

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
    backfireMasterGain.connect(ctx.destination);
    backfireMasterGain.connect(backfireEchoDelay);
    backfireEchoDelay.connect(backfireEchoFilter);
    backfireEchoFilter.connect(backfireEchoFeedback);
    backfireEchoFeedback.connect(backfireEchoDelay);
    backfireEchoFilter.connect(backfireEchoWet);
    backfireEchoWet.connect(ctx.destination);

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
      gain.connect(ctx.destination);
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
      gain.connect(ctx.destination);
      src.start(syncStartAt);
      skidChannel = { source: src, gain };
      skidToneFilter = filter;
    }

    const roadChannel = this.createStartedLoop(ctx, 'road_roll', ctx.destination, 0.0);
    const windChannel = this.createStartedLoop(ctx, 'wind_rush', ctx.destination, 0.0);
    const gravelChannel = this.createStartedLoop(ctx, 'gravel_curb', ctx.destination, 0.0);

    this.engineBands = engineBands;
    this.chirpChannel = chirpChannel;
    this.skidChannel = skidChannel;
    this.skidToneFilter = skidToneFilter;
    this.roadChannel = roadChannel;
    this.windChannel = windChannel;
    this.gravelChannel = gravelChannel;
    this.enginePreDrive = enginePreDrive;
    this.loadLowpass = loadLowpass;
    this.blockMidLowPeak = blockMidLowPeak;
    this.perspectiveLowpass = perspectiveLowpass;
    this.masterGain = master;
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
      for (const band of this.engineBands) {
        band.onSource.stop(stopAt);
        band.offSource.stop(stopAt);
      }
      this.chirpChannel?.source.stop(stopAt);
      this.skidChannel?.source.stop(stopAt);
      this.roadChannel?.source.stop(stopAt);
      this.windChannel?.source.stop(stopAt);
      this.gravelChannel?.source.stop(stopAt);
    } catch {
      // ignore stop errors
    }
    this.engineBands = [];
    this.chirpChannel = null;
    this.skidChannel = null;
    this.skidToneFilter = null;
    this.roadChannel = null;
    this.windChannel = null;
    this.gravelChannel = null;
    this.enginePreDrive = null;
    this.loadLowpass = null;
    this.blockMidLowPeak = null;
    this.perspectiveLowpass = null;
    this.masterGain = null;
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
      gain.connect(ctx.destination);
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

    // High-speed aerodynamic cockpit wind rush (> ~40 km/h)
    if (this.windChannel) {
      const windGate = Math.max(0, (speedNorm - 0.18) / 0.82);
      const windVol = windGate * windGate * 0.24;
      const windRate = 0.76 + speedNorm * 0.56;
      this.windChannel.source.playbackRate.setTargetAtTime(windRate, now, 0.08);
      this.windChannel.gain.gain.setTargetAtTime(windVol, now, 0.08);
    }

    // Surface-reactive gravel crunch & rhythmic zebra curb rumble
    if (this.gravelChannel) {
      this.curbPhase += Math.min(dt, 0.05) * absSpeed * 4.4;
      const curbPulse = 0.45 + 0.55 * Math.sin(this.curbPhase);
      const gravelAmt = Math.min(
        1,
        offRoadBlend * 0.95 + curbBlend * curbPulse * 0.85,
      );
      const gravelVol = gravelAmt * Math.min(1, absSpeed / 7.5) * 0.30;
      const gravelRate = 0.78 + speedNorm * 0.48 + offRoadBlend * 0.10;
      this.gravelChannel.source.playbackRate.setTargetAtTime(gravelRate, now, 0.04);
      this.gravelChannel.gain.gain.setTargetAtTime(gravelVol, now, 0.03);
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

  public playImpact(impactSpeedMs: number) {
    if (!this.enabled || impactSpeedMs < 1.2) return;
    const strength = Math.min(1, impactSpeedMs / 22);
    this.playBufferOneShot('impact_heavy', 0.20 + strength * 0.36, 0.92 + Math.random() * 0.14);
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
