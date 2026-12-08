import { getAssetUrl } from '../utils/assets';

type AudioAssetKey =
  | 'v8_idle'
  | 'v8_1380'
  | 'v8_2040'
  | 'v8_2880'
  | 'v8_3960'
  | 'v8_5400'
  | 'v8_decel'
  | 'tire_screech'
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
  v8_idle: getAssetUrl('audio/v8_idle.wav'),
  v8_1380: getAssetUrl('audio/v8_1380.wav'),
  v8_2040: getAssetUrl('audio/v8_2040.wav'),
  v8_2880: getAssetUrl('audio/v8_2880.wav'),
  v8_3960: getAssetUrl('audio/v8_3960.wav'),
  v8_5400: getAssetUrl('audio/v8_5400.wav'),
  v8_decel: getAssetUrl('audio/v8_decel.wav'),
  tire_screech: getAssetUrl('audio/tire_screech.wav'),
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

const BAND_CENTERS = [840, 1380, 2040, 2880, 3960, 5400] as const;
const BAND_KEYS: readonly AudioAssetKey[] = [
  'v8_idle',
  'v8_1380',
  'v8_2040',
  'v8_2880',
  'v8_3960',
  'v8_5400',
];
const POP_KEYS: readonly AudioAssetKey[] = ['exhaust_pop1', 'exhaust_pop2', 'exhaust_pop3'];

interface LoopChannel {
  source: AudioBufferSourceNode;
  gain: GainNode;
}

export class V8SoundEngine {
  private ctx: AudioContext | null = null;
  private buffers = new Map<AudioAssetKey, AudioBuffer>();
  private loadPromise: Promise<void> | null = null;

  private bandChannels: LoopChannel[] = [];
  private decelChannel: LoopChannel | null = null;
  private skidChannel: LoopChannel | null = null;
  private skidToneFilter: BiquadFilterNode | null = null;
  private roadChannel: LoopChannel | null = null;
  private windChannel: LoopChannel | null = null;
  private gravelChannel: LoopChannel | null = null;

  private enginePreDrive: GainNode | null = null;
  private loadLowpass: BiquadFilterNode | null = null;
  private masterGain: GainNode | null = null;

  private loopsActive = false;
  private enabled = false;
  private prevThrottle = 0;
  private prevRpm = 840;
  private overrunBurble = 0;
  private lastPopAtMs = 0;
  private lastPopIdx = -1;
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

  private createSaturationCurve(drive = 1.35): Float32Array<ArrayBuffer> {
    const samples = 512;
    const buf = new ArrayBuffer(samples * 4);
    const curve = new Float32Array(buf);
    const norm = Math.tanh(drive);
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / (samples - 1) - 1;
      curve[i] = Math.tanh(x * drive) / norm;
    }
    return curve;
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

  private spawnLoopGraph() {
    if (this.loopsActive || !this.ctx || !this.enabled) return;
    const ctx = this.ctx;
    for (const key of BAND_KEYS) {
      if (!this.buffers.has(key)) return;
    }

    const master = ctx.createGain();
    master.gain.value = 0.0;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -13;
    compressor.knee.value = 10;
    compressor.ratio.value = 3.2;
    compressor.attack.value = 0.005;
    compressor.release.value = 0.13;

    const enginePreDrive = ctx.createGain();
    enginePreDrive.gain.value = 0.92;

    const shaper = ctx.createWaveShaper();
    shaper.curve = this.createSaturationCurve(1.38);
    shaper.oversample = '2x';

    const warmChest = ctx.createBiquadFilter();
    warmChest.type = 'peaking';
    warmChest.frequency.value = 92;
    warmChest.Q.value = 0.85;
    warmChest.gain.value = 3.0;

    const loadLowpass = ctx.createBiquadFilter();
    loadLowpass.type = 'lowpass';
    loadLowpass.frequency.value = 720;
    loadLowpass.Q.value = 0.65;

    const engineBus = ctx.createGain();
    engineBus.gain.value = 1.0;

    engineBus.connect(enginePreDrive);
    enginePreDrive.connect(shaper);
    shaper.connect(warmChest);
    warmChest.connect(loadLowpass);
    loadLowpass.connect(compressor);
    compressor.connect(master);
    master.connect(ctx.destination);

    const bandChannels: LoopChannel[] = [];
    for (const key of BAND_KEYS) {
      const ch = this.createStartedLoop(ctx, key, engineBus, key === 'v8_idle' ? 1.0 : 0.0);
      if (ch) bandChannels.push(ch);
    }

    const decelChannel = this.createStartedLoop(ctx, 'v8_decel', engineBus, 0.0);

    const skidBuf = this.buffers.get('tire_screech');
    let skidChannel: LoopChannel | null = null;
    let skidToneFilter: BiquadFilterNode | null = null;
    if (skidBuf) {
      const src = ctx.createBufferSource();
      src.buffer = skidBuf;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1150;
      filter.Q.value = 1.05;
      const gain = ctx.createGain();
      gain.gain.value = 0.0;
      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start();
      skidChannel = { source: src, gain };
      skidToneFilter = filter;
    }

    const roadChannel = this.createStartedLoop(ctx, 'road_roll', ctx.destination, 0.0);
    const windChannel = this.createStartedLoop(ctx, 'wind_rush', ctx.destination, 0.0);
    const gravelChannel = this.createStartedLoop(ctx, 'gravel_curb', ctx.destination, 0.0);

    this.bandChannels = bandChannels;
    this.decelChannel = decelChannel;
    this.skidChannel = skidChannel;
    this.skidToneFilter = skidToneFilter;
    this.roadChannel = roadChannel;
    this.windChannel = windChannel;
    this.gravelChannel = gravelChannel;
    this.enginePreDrive = enginePreDrive;
    this.loadLowpass = loadLowpass;
    this.masterGain = master;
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
      for (const ch of [this.skidChannel, this.roadChannel, this.windChannel, this.gravelChannel]) {
        if (ch && this.ctx) {
          ch.gain.gain.setTargetAtTime(0, now, 0.03);
        }
      }
      for (const ch of this.bandChannels) {
        ch.source.stop(stopAt);
      }
      this.decelChannel?.source.stop(stopAt);
      this.skidChannel?.source.stop(stopAt);
      this.roadChannel?.source.stop(stopAt);
      this.windChannel?.source.stop(stopAt);
      this.gravelChannel?.source.stop(stopAt);
    } catch {
      // ignore stop errors
    }
    this.bandChannels = [];
    this.decelChannel = null;
    this.skidChannel = null;
    this.skidToneFilter = null;
    this.roadChannel = null;
    this.windChannel = null;
    this.gravelChannel = null;
    this.enginePreDrive = null;
    this.loadLowpass = null;
    this.masterGain = null;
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
    this.prevThrottle = 0;
    this.prevRpm = 840;
    this.overrunBurble = 0;

    void this.ensureBuffersLoaded().then(() => {
      if (this.enabled && !this.loopsActive) {
        this.spawnLoopGraph();
      }
    });
    if (this.buffers.has('v8_idle') && this.buffers.has('v8_5400')) {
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

  public update(
    rpm: number,
    throttle: number,
    tireSlip = 0,
    speedMs = 0,
    curbBlend = 0,
    offRoadBlend = 0,
    dt = 0.016,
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

    // Trigger randomized Csound overrun exhaust pops on sharp throttle lift or high-RPM downshift
    const nowMs = performance.now();
    const sharpLift = this.prevThrottle > 0.40 && thr < 0.14 && clampedRpm > 2250;
    const downshiftBlip = clampedRpm - this.prevRpm > 460 && thr < 0.25 && clampedRpm > 2500;
    if (sharpLift || downshiftBlip) {
      this.overrunBurble = 1.0;
      if (nowMs - this.lastPopAtMs > 230) {
        this.lastPopAtMs = nowMs;
        let idx = Math.floor(Math.random() * POP_KEYS.length);
        if (idx === this.lastPopIdx) idx = (idx + 1) % POP_KEYS.length;
        this.lastPopIdx = idx;
        const rate = 0.90 + Math.random() * 0.22;
        const popVol = 0.26 + rpmNorm * 0.20;
        this.playBufferOneShot(POP_KEYS[idx], popVol, rate);

        // Occasional rapid second afterfire crackle at high RPM
        if (rpmNorm > 0.42 && Math.random() < 0.55) {
          const idx2 = (idx + 1 + Math.floor(Math.random() * 2)) % POP_KEYS.length;
          this.playBufferOneShot(
            POP_KEYS[idx2],
            popVol * 0.68,
            0.88 + Math.random() * 0.26,
            undefined,
            0.09 + Math.random() * 0.08,
          );
        }
      }
    } else {
      this.overrunBurble *= 0.935;
      if (clampedRpm < 1280 || thr > 0.26) {
        this.overrunBurble *= 0.78;
      }
    }
    this.prevThrottle = thr;
    this.prevRpm = clampedRpm;

    // Equal-power 6-band crossfade across [840, 1380, 2040, 2880, 3960, 5400] RPM
    const weights = new Array<number>(BAND_CENTERS.length).fill(0);
    const lastIdx = BAND_CENTERS.length - 1;
    if (clampedRpm <= BAND_CENTERS[0]) {
      weights[0] = 1;
    } else if (clampedRpm >= BAND_CENTERS[lastIdx]) {
      weights[lastIdx] = 1;
    } else {
      for (let i = 0; i < lastIdx; i++) {
        const lo = BAND_CENTERS[i];
        const hi = BAND_CENTERS[i + 1];
        if (clampedRpm >= lo && clampedRpm <= hi) {
          const t = (clampedRpm - lo) / (hi - lo);
          weights[i] = Math.cos(t * Math.PI * 0.5);
          weights[i + 1] = Math.sin(t * Math.PI * 0.5);
          break;
        }
      }
    }

    const decelMix =
      thr < 0.16 && clampedRpm > 1500
        ? Math.min(
            0.78,
            ((0.16 - thr) / 0.16) *
              (0.45 + 0.55 * this.overrunBurble) *
              Math.min(1, (clampedRpm - 1500) / 1400),
          )
        : 0.0;
    const loadScale = 1.0 - decelMix * 0.52;

    for (let i = 0; i < this.bandChannels.length; i++) {
      const ch = this.bandChannels[i];
      const rate = Math.max(0.65, Math.min(1.50, clampedRpm / BAND_CENTERS[i]));
      ch.source.playbackRate.setTargetAtTime(rate, now, 0.03);
      ch.gain.gain.setTargetAtTime(weights[i] * loadScale, now, 0.03);
    }

    if (this.decelChannel) {
      const decelRate = Math.max(0.55, Math.min(1.85, clampedRpm / 3000));
      this.decelChannel.source.playbackRate.setTargetAtTime(decelRate, now, 0.03);
      this.decelChannel.gain.gain.setTargetAtTime(decelMix * 1.15, now, 0.04);
    }

    // Throttle drive saturates exhaust bark organically under full pedal load
    const driveGain = 0.88 + thr * 0.46 + rpmNorm * 0.12;
    this.enginePreDrive.gain.setTargetAtTime(driveGain, now, 0.04);

    const cutoff =
      520 + thr * 2200 + Math.pow(rpmNorm, 0.85) * 2100 + this.overrunBurble * 480;
    this.loadLowpass.frequency.setTargetAtTime(cutoff, now, 0.04);

    const masterVol = 0.25 + thr * 0.18 + rpmNorm * 0.14;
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

    // Modal rubber tire screech loop (includes burnout/handbrake & lateral drift slip)
    if (this.skidChannel && this.skidToneFilter) {
      const speedGate = Math.max(0, Math.min(1, (absSpeed - 1.5) / 11.0));
      const slipNorm = Math.max(0, Math.min(1, (tireSlip - 0.10) / 0.80));
      const targetSkidVol = slipNorm * speedGate * 0.28;
      const pitchShift = 0.86 + speedGate * 0.18 + slipNorm * 0.16;
      this.skidChannel.source.playbackRate.setTargetAtTime(pitchShift, now, 0.05);
      this.skidToneFilter.frequency.setTargetAtTime(
        1020 + speedGate * 320 + slipNorm * 280,
        now,
        0.05,
      );
      this.skidChannel.gain.gain.setTargetAtTime(targetSkidVol, now, 0.04);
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
