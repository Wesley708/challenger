import { fetchBinaryWithRetry, getAssetUrl } from '../../utils/assets';
import type { VehicleAudioProfile } from './engineSynthPresets';

/**
 * Sample-based engine voice: plays a real recorded exhaust loop (seamless-loop 16-bit WAV in
 * public/audio/engines/) and follows RPM with playback rate + throttle with gain / lowpass,
 * the way classic racing games do. Blended with the procedural AudioWorklet layers (reduced
 * to texture/pops/turbo) so the car sounds like a recorded engine instead of a buzzy synth.
 *
 * Recordings: ACF-3 engine loops (github.com/ACF-Team/ACF-3, MIT) trimmed, mono-mixed,
 * equal-power loop-crossfaded and level-normalised. See public/audio/engines/CREDITS.md.
 */
interface SampleEngineSpec {
  file: string;
  idleRpm: number;
  redlineRpm: number;
  rateIdle: number;
  rateRedline: number;
  rateExp: number;
  gain: number;
  cutIdle: number;
  cutWot: number;
}

const SAMPLE_ENGINE_SPECS: Record<VehicleAudioProfile, SampleEngineSpec> = {
  muscle: {
    file: 'audio/engines/muscle_v8.wav',
    idleRpm: 800,
    redlineRpm: 6400,
    rateIdle: 0.357,
    rateRedline: 1.4875,
    rateExp: 0.95,
    gain: 1.85,
    cutIdle: 315,
    cutWot: 3018,
  },
  hatch: {
    file: 'audio/engines/hatch_turbo.wav',
    idleRpm: 850,
    redlineRpm: 6750,
    rateIdle: 0.3689,
    rateRedline: 1.5768,
    rateExp: 0.92,
    gain: 1.65,
    cutIdle: 400,
    cutWot: 3655,
  },
  flat6: {
    file: 'audio/engines/flat6_boxer.wav',
    idleRpm: 900,
    redlineRpm: 6800,
    rateIdle: 0.4046,
    rateRedline: 1.8148,
    rateExp: 0.92,
    gain: 1.65,
    cutIdle: 378,
    cutWot: 3443,
  },
  buggy: {
    file: 'audio/engines/buggy_v8.wav',
    idleRpm: 900,
    redlineRpm: 6200,
    rateIdle: 0.3451,
    rateRedline: 1.4875,
    rateExp: 0.95,
    gain: 1.75,
    cutIdle: 408,
    cutWot: 3868,
  },
  rally: {
    file: 'audio/engines/hatch_turbo.wav',
    idleRpm: 900,
    redlineRpm: 7000,
    rateIdle: 0.36,
    rateRedline: 1.62,
    rateExp: 0.92,
    gain: 1.72,
    cutIdle: 410,
    cutWot: 3800,
  },
  compacto: {
    // Reaproveita a gravação boxer do cupê flat-6 em rotação mais baixa: lembra o flat-4 a ar.
    file: 'audio/engines/flat6_boxer.wav',
    idleRpm: 850,
    redlineRpm: 5500,
    rateIdle: 0.36,
    rateRedline: 1.36,
    rateExp: 0.95,
    gain: 1.58,
    cutIdle: 330,
    cutWot: 2950,
  },
};

export class SampleEngineVoice {
  private ctx: AudioContext;
  private out: GainNode;
  private filter: BiquadFilterNode;
  private nodeGain: GainNode;
  private src: AudioBufferSourceNode | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private profileId: VehicleAudioProfile = 'muscle';
  private loadSeq = 0;
  private loadingUrl: string | null = null;
  private disposed = false;
  private lastGain = -1;
  private lastRate = -1;
  private lastCut = -1;

  constructor(ctx: AudioContext) {
    this.ctx = ctx;
    this.out = ctx.createGain();
    this.out.gain.value = 1;
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 650;
    this.filter.Q.value = 0.65;
    this.nodeGain = ctx.createGain();
    this.nodeGain.gain.value = 0;
    this.filter.connect(this.nodeGain);
    this.nodeGain.connect(this.out);
  }

  public connect(destination: AudioNode) {
    this.out.connect(destination);
  }

  public setProfile(profile: VehicleAudioProfile) {
    if (this.disposed) return;
    const spec = SAMPLE_ENGINE_SPECS[profile];
    if (!spec) return;
    const url = getAssetUrl(spec.file);
    if (this.profileId === profile && (this.loadingUrl === url || (this.src && this.loadingUrl === null))) return;
    this.profileId = profile;
    void this.loadProfile(profile, url);
  }

  private async loadProfile(profile: VehicleAudioProfile, url: string) {
    const seq = ++this.loadSeq;
    this.loadingUrl = url;
    try {
      let buf = this.buffers.get(url);
      if (!buf) {
        const raw = await fetchBinaryWithRetry(url);
        buf = await this.ctx.decodeAudioData(raw);
        this.buffers.set(url, buf);
      }
      if (seq !== this.loadSeq || this.disposed || this.profileId !== profile) return;
      this.buffer = buf;
      this.startSource(buf);
      this.lastRate = -1;
      this.lastGain = -1;
      this.lastCut = -1;
      this.loadingUrl = null;
    } catch {
      this.loadingUrl = null;
    }
  }

  private buffer: AudioBuffer | null = null;

  private startSource(buf: AudioBuffer) {
    if (this.src) {
      try {
        this.src.stop();
      } catch {
        // already stopped
      }
      try {
        this.src.disconnect();
      } catch {
        // ignore
      }
      this.src = null;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.playbackRate.value = SAMPLE_ENGINE_SPECS[this.profileId].rateIdle;
    src.connect(this.filter);
    const offset = (Math.random() * 0.55) * Math.max(0.2, buf.duration);
    try {
      src.start(this.ctx.currentTime + 0.01, offset);
    } catch {
      // context may be suspended/closed
    }
    this.src = src;
  }

  public update(rpm: number, throttle: number, _dt = 0.016, _gear = 1) {
    if (this.disposed || !this.src || !this.buffer) return;
    const spec = SAMPLE_ENGINE_SPECS[this.profileId];
    if (!spec) return;
    const now = this.ctx.currentTime;
    const safeRpm = Number.isFinite(rpm) ? rpm : 900;
    const thr = Number.isFinite(throttle) ? Math.max(0, Math.min(1, throttle)) : 0;
    const u = Math.max(0, Math.min(1.1, (safeRpm - spec.idleRpm) / Math.max(1, spec.redlineRpm - spec.idleRpm)));
    const uc = Math.min(1, u);

    const rate = spec.rateIdle + (spec.rateRedline - spec.rateIdle) * Math.pow(uc, spec.rateExp);
    const rateC = Math.max(0.24, Math.min(2.6, rate));
    if (Math.abs(rateC - this.lastRate) > 0.004) {
      this.lastRate = rateC;
      this.src.playbackRate.setTargetAtTime(rateC, now, 0.045);
    }

    // Energy follows throttle (load) and rises gently with rpm; slightly lifted off-throttle
    const load = 0.6 + 0.32 * thr + 0.1 * uc;
    const g = spec.gain * load;
    if (Math.abs(g - this.lastGain) > 0.002) {
      this.lastGain = g;
      this.nodeGain.gain.setTargetAtTime(g, now, 0.05);
    }

    const cut = Math.min(9500, spec.cutIdle + Math.pow(thr, 0.85) * (spec.cutWot - spec.cutIdle) + uc * 420);
    if (Math.abs(cut - this.lastCut) > 12) {
      this.lastCut = cut;
      this.filter.frequency.setTargetAtTime(cut, now, 0.05);
    }
  }

  public dispose() {
    this.disposed = true;
    this.loadSeq++;
    if (this.src) {
      try {
        this.src.stop();
      } catch {
        // ignore
      }
      try {
        this.src.disconnect();
      } catch {
        // ignore
      }
      this.src = null;
    }
    try {
      this.filter.disconnect();
      this.nodeGain.disconnect();
      this.out.disconnect();
    } catch {
      // ignore
    }
    this.buffers.clear();
    this.buffer = null;
  }
}
