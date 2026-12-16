class EngineSynthProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'rpm', defaultValue: 840, minValue: 300, maxValue: 9000, automationRate: 'a-rate' },
      { name: 'throttle', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'a-rate' },
    ];
  }

  constructor(options) {
    super();
    const opts = options && options.processorOptions ? options.processorOptions : {};
    this.params = Object.assign({}, opts.params || {});
    this.phase = 0;
    this.subPhase = 0;
    this.turboPhase = 0;
    this.bovEnv = 0;
    this.shiftDip = 0;
    this.noiseState = (opts.seed || 1337) >>> 0;
    this.lpState = 0;
    this.exLp = 0;

    this.port.onmessage = (e) => {
      const msg = e.data;
      if (!msg) return;
      if (msg.type === 'params' && msg.params) {
        Object.assign(this.params, msg.params);
      } else if (msg.type === 'trigger') {
        if (msg.name === 'bov') {
          this.bovEnv = Math.max(this.bovEnv, Number(msg.value) || 0.7);
        } else if (msg.name === 'shift') {
          this.shiftDip = 0.06;
        }
      }
    };
  }

  nextRand() {
    let x = this.noiseState;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.noiseState = x >>> 0;
    return (this.noiseState / 4294967296) * 2 - 1;
  }

  process(_inputs, outputs, parameters) {
    const rpmArr = parameters.rpm;
    const thrArr = parameters.throttle;
    const cyl = Math.max(2, Number(this.params['engine.cylinders']) || 8);
    const limiter = Number(this.params['engine.limiter']) || 6500;
    const lopeAmt = Number(this.params['engine.lope']) || 0.25;
    const rumbleAmt = Number(this.params['exhaust.rumble']) || 0.7;
    const raspAmt = Number(this.params['exhaust.rasp']) || 0.45;
    const growlAmt = Number(this.params['intake.growl']) || 0.6;
    const turboEnabled = Boolean(this.params['turbo.enabled']);
    const spoolGain = Number(this.params['turbo.spoolGain']) || 0;

    const frameCount = outputs[0] && outputs[0][0] ? outputs[0][0].length : 128;
    const invSr = 1 / sampleRate;

    for (let i = 0; i < frameCount; i++) {
      const rpm = rpmArr.length > 1 ? rpmArr[i] : rpmArr[0];
      const thr = thrArr.length > 1 ? thrArr[i] : thrArr[0];
      const rpmNorm = Math.max(0, Math.min(1, (rpm - 750) / (limiter - 750)));
      const firingHz = Math.max(12, (rpm / 60) * (cyl * 0.5));

      // Subtle cam lope & rev limiter ignition cut
      const idleMask = Math.max(0, 1 - rpmNorm * 3.2);
      const lope = 1 + Math.sin(this.subPhase * Math.PI * 2) * lopeAmt * idleMask;
      const limitCut = rpm > limiter ? ((Math.floor(this.subPhase * 6) % 2) ? 0.15 : 1.0) : 1.0;

      this.phase = (this.phase + firingHz * lope * invSr) % 1;
      this.subPhase = (this.subPhase + (firingHz / cyl) * invSr) % 1;

      const p = this.phase * Math.PI * 2;
      const fund = Math.sin(p);
      const h2 = Math.sin(p * 2 + 0.4) * 0.55;
      const h3 = Math.sin(p * 3 + 0.9) * (0.28 + thr * 0.28);
      const h4 = Math.sin(p * 4 + 1.3) * (0.14 + raspAmt * 0.22);
      const sub = Math.sin(this.subPhase * Math.PI * 2) * (0.38 * rumbleAmt);

      const core = Math.tanh((fund + h2 + h3 * 0.8) * (1.2 + thr * 1.4)) * 0.32 * limitCut;
      const intake = (fund * 0.4 + h2 * 0.5 + h3 * 0.65) * growlAmt * (0.12 + thr * 0.34);

      const rawEx = sub + core * (0.85 + rumbleAmt * 0.4) + h4 * 0.35;
      this.exLp += (rawEx - this.exLp) * (0.12 + thr * 0.26);
      const exhaust = this.exLp * 0.58;

      const nz = this.nextRand();
      this.lpState += (nz - this.lpState) * (0.08 + rpmNorm * 0.24);
      const mech = (this.lpState * 0.12 + Math.sin(p * 6) * 0.04) * (0.22 + rpmNorm * 0.45);

      let turbo = 0;
      if (turboEnabled) {
        const spoolHz = 1800 + rpmNorm * 4200 + thr * 1400;
        this.turboPhase = (this.turboPhase + spoolHz * invSr) % 1;
        const whine = Math.sin(this.turboPhase * Math.PI * 2) * (0.04 + thr * 0.12) * rpmNorm;
        const bov = nz * this.bovEnv * 0.18;
        this.bovEnv *= Math.exp(-9.5 * invSr);
        turbo = (whine + bov) * spoolGain;
      }

      if (this.shiftDip > 0) {
        this.shiftDip = Math.max(0, this.shiftDip - invSr);
      }
      const dipMult = this.shiftDip > 0 ? 0.3 : 1.0;

      const stems = [intake * dipMult, core * dipMult, exhaust * dipMult, mech, turbo];
      for (let s = 0; s < outputs.length && s < stems.length; s++) {
        const out = outputs[s];
        const v = stems[s];
        if (out[0]) out[0][i] = v;
        if (out[1]) out[1][i] = v;
      }
    }
    return true;
  }
}

registerProcessor('engine-synth', EngineSynthProcessor);
