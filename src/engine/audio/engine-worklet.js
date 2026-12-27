/**
 * Engine synthesis worklet (v2 - physical pulse-train + exhaust modal resonator bank).
 *
 * Instead of additive sine partials (which sound like a cheap synth), the engine note is
 * built the way a real exhaust system generates it:
 *   1. Every cylinder firing injects a pressure pulse into the exhaust (cross-plane V8
 *      cylinders get uneven charge weights -> lumpy burble; idle cam lope adds slow flutter).
 *   2. That pulse train rings a bank of fixed pipe/formant resonators (72 Hz .. 1.9 kHz),
 *      which gives the familiar "brap" that tracks RPM with its harmonic comb.
 *   3. A low-passed pulse body adds the deep thump; band-passed air noise adds exhaust hiss
 *      that opens with throttle; the intake side gets band-limited noise + firing-formant
 *      tone; the block/half-order layer gives the growl; turbo whine/BOV and the overrun
 *      pop / upshift bark triggers stay on top.
 *
 * Outputs (stems, stereo): [intake, engine, exhaust, mechanical, turbo] - same contract as v1.
 */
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
    this.intakeLpA = 0;
    this.intakeLpB = 0;
    this.exBodyLp = 0;
    this.exAirLp = 0;
    this.stereoLp = 0;
    this.fireAmp = 1;
    this.fireIndex = 0;

    // Overrun backfire / crackle pulse state
    this.popEnv = 0;
    this.popPhase = 0;
    this.popFreq = 90;
    this.popNoise = 0;

    // Upshift exhaust bark state
    this.barkEnv = 0;
    this.barkLp = 0;

    // Exhaust modal resonator bank: 8 parallel band-pass sections (DF1 biquads, shifted ~30% deeper)
    this.resFreq = [50, 78, 130, 210, 330, 530, 850, 1365];
    this.resQ = [4.0, 4.6, 5.2, 5.6, 5.4, 5.0, 4.4, 3.6];
    this.resWeight = [1.05, 1.08, 0.84, 0.58, 0.38, 0.24, 0.13, 0.07];
    this.resX1 = new Float32Array(8);
    this.resX2 = new Float32Array(8);
    this.resY1 = new Float32Array(8);
    this.resY2 = new Float32Array(8);
    this.resB0 = new Float32Array(8);
    this.resB2 = new Float32Array(8);
    this.resA1 = new Float32Array(8);
    this.resA2 = new Float32Array(8);
    const sr = sampleRate || 48000;
    for (let k = 0; k < 8; k++) {
      const w0 = (2 * Math.PI * this.resFreq[k]) / sr;
      const alpha = Math.sin(w0) / (2 * this.resQ[k]);
      const a0 = 1 + alpha;
      const b0 = alpha / a0;
      this.resB0[k] = b0 / Math.max(0.0001, alpha); // normalised: impulse response peak ~ 1
      this.resB2[k] = -this.resB0[k];
      this.resA1[k] = (-2 * Math.cos(w0)) / a0;
      this.resA2[k] = (1 - alpha) / a0;
    }

    // Order-tracking resonators (half-order, 1x and 2x firing frequency): this is the pitched
    // "note" of the engine that follows RPM, the way real exhaust orders do.
    this.ordRatio = [0.5, 1.0, 2.0];
    this.ordQ = [3.6, 5.0, 4.6];
    this.ordY1 = new Float32Array(3);
    this.ordY2 = new Float32Array(3);
    this.ordB0 = new Float32Array(3);
    this.ordB2 = new Float32Array(3);
    this.ordA1 = new Float32Array(3);
    this.ordA2 = new Float32Array(3);
    this.xPrev1 = 0;
    this.xPrev2 = 0;

    this.port.onmessage = (e) => {
      const msg = e.data;
      if (!msg) return;
      if (msg.type === 'params' && msg.params) {
        Object.assign(this.params, msg.params);
      } else if (msg.type === 'trigger') {
        const value = Number(msg.value) || 0;
        if (msg.name === 'bov') {
          this.bovEnv = Math.max(this.bovEnv, value || 0.7);
        } else if (msg.name === 'shift') {
          this.shiftDip = 0.06;
          this.barkEnv = Math.max(this.barkEnv, 0.82);
        } else if (msg.name === 'backfire' || msg.name === 'crackle') {
          const amp = Math.max(0.3, Math.min(1.2, value || 0.9));
          const scale = msg.name === 'backfire' ? 1.0 : 0.68;
          this.popEnv = Math.max(this.popEnv, amp * scale * (0.82 + Math.random() * 0.36));
          this.popPhase = 0;
          this.popNoise = 0;
          this.popFreq = 56 + Math.random() * 52;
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
    const popDecay = Math.exp(-invSr / 0.05);
    const barkDecay = Math.exp(-invSr / 0.085);

    const outL = [];
    const outR = [];
    for (let s = 0; s < outputs.length; s++) {
      outL.push(outputs[s][0] || null);
      outR.push(outputs[s][1] || null);
    }

    // Cross-plane V8 lumpy cylinder weights (uneven exhaust pulses -> the classic burble).
    const uneven = Math.min(1, 0.35 + lopeAmt * 1.1);
    const b0 = this.resB0;
    const b2 = this.resB2;
    const a1 = this.resA1;
    const a2 = this.resA2;
    const x1 = this.resX1;
    const x2 = this.resX2;
    const y1 = this.resY1;
    const y2 = this.resY2;

    // Update order-tracking resonator coefficients once per render quantum from the block RPM.
    const rpmBlock = rpmArr.length > 0 ? rpmArr[0] : 840;
    const fireBlock = Math.max(12, (rpmBlock / 60) * (cyl * 0.5));
    for (let k = 0; k < 3; k++) {
      const f = Math.max(18, Math.min(sampleRate * 0.42, fireBlock * this.ordRatio[k]));
      const w0 = (2 * Math.PI * f) / sampleRate;
      const alpha = Math.sin(w0) / (2 * this.ordQ[k]);
      const a0 = 1 + alpha;
      this.ordB0[k] = 1 / a0;
      this.ordB2[k] = -1 / a0;
      this.ordA1[k] = (-2 * Math.cos(w0)) / a0;
      this.ordA2[k] = (1 - alpha) / a0;
    }

    for (let i = 0; i < frameCount; i++) {
      const rpm = rpmArr.length > 1 ? rpmArr[i] : rpmArr[0];
      const thr = thrArr.length > 1 ? thrArr[i] : thrArr[0];
      const rpmNorm = Math.max(0, Math.min(1, (rpm - 525) / Math.max(400, limiter - 525)));
      const firingHz = Math.max(12, (rpm / 60) * (cyl * 0.5));

      // Idle cam lope + rev limiter ignition cut
      const idleMask = Math.max(0, 1 - rpmNorm * 3.2);
      const lope = 1 + Math.sin(this.subPhase * Math.PI * 2) * lopeAmt * idleMask;
      const limitCut = rpm > limiter ? ((Math.floor(this.subPhase * 6) % 2) ? 0.12 : 1.0) : 1.0;

      const prevSub = this.subPhase;
      this.phase += firingHz * lope * invSr;
      this.subPhase = (this.subPhase + (firingHz / cyl) * invSr) % 1;

      // Cylinder firing event -> exhaust pressure pulse
      let pulse = 0;
      if (this.phase >= 1) {
        this.phase -= Math.floor(this.phase);
        this.fireIndex = (this.fireIndex + 1) % Math.round(cyl);
        // Cross-plane V8 pattern (lumpy), inline engines are more even
        const pat8 = [1.0, 0.72, 0.92, 0.66, 1.0, 0.76, 0.89, 0.68];
        const pat4 = [1.0, 0.86, 0.95, 0.82];
        const pat = cyl >= 7 ? pat8 : pat4;
        const base = pat[this.fireIndex % pat.length] || 1.0;
        const unevenWeight = 1 - uneven * (1 - base);
        this.fireAmp = (0.94 + this.nextRand() * 0.06) * unevenWeight;
        // Load determines exhaust pulse strength: strong on throttle, soft on overrun
        const load = 0.34 + 0.66 * thr;
        pulse = this.fireAmp * load * limitCut;
      }
      // Sub-cylinder flutter
      if (this.subPhase < prevSub && this.subPhase < 0.5) {
        this.fireAmp = 1;
      }

      // Run the modal resonator bank (excited by the firing pulses)
      let resSum = 0;
      const xIn = pulse * 0.55;
      const bright = 0.3 + 0.42 * rpmNorm + 0.22 * thr;
      for (let k = 0; k < 8; k++) {
        const prevY = y1[k];
        const prevY2 = y2[k];
        const y =
          b0[k] * xIn + b2[k] * x2[k] - a1[k] * prevY - a2[k] * prevY2;
        x2[k] = x1[k];
        x1[k] = xIn;
        y2[k] = prevY;
        y1[k] = y;
        const w = k < 3 ? this.resWeight[k] * (0.55 + rumbleAmt * 0.75) * (1 + 0.35 * rpmNorm) : this.resWeight[k] * bright * (0.45 + raspAmt * 1.1) * (k >= 5 ? 1 - 0.35 * rpmNorm : 1);
        resSum += y * w;
      }

      // Order-tracking resonators -> pitched engine note (half-order + firing order + 2nd order)
      let ordSum = 0;
      for (let k = 0; k < 3; k++) {
        const py = this.ordY1[k];
        const py2 = this.ordY2[k];
        const y = this.ordB0[k] * xIn + this.ordB2[k] * this.xPrev2 - this.ordA1[k] * py - this.ordA2[k] * py2;
        this.ordY2[k] = py;
        this.ordY1[k] = y;
        const wOrd =
          k === 0
            ? 0.95 * (0.6 + rumbleAmt * 0.5)
            : k === 1
              ? 0.62 * (0.7 + 0.3 * thr)
              : 0.34 * (0.5 + 0.5 * thr) * (0.55 + 0.45 * rpmNorm);
        ordSum += y * wOrd;
      }
      this.xPrev2 = this.xPrev1;
      this.xPrev1 = xIn;

      // Low-passed pulse body (deep exhaust thump)
      const bodyCoeff = 0.022 + rpmNorm * 0.025 + thr * 0.02;
      this.exBodyLp += (pulse - this.exBodyLp) * bodyCoeff;
      const body = this.exBodyLp * (2.2 + rumbleAmt * 1.9) * (0.55 + thr * 0.45) * (1 + 0.85 * rpmNorm);

      // Exhaust air hiss (throttle opens it up; low-passed white noise)
      const nz = this.nextRand();
      const airCoeff = 0.045 + rpmNorm * 0.085 + thr * 0.07;
      this.exAirLp += (nz - this.exAirLp) * airCoeff;
      const airHigh = nz - this.exAirLp;
      const air = this.exAirLp * (0.16 + thr * 0.22) + airHigh * (0.012 + thr * 0.02) * (0.5 + rpmNorm);

      // Off-throttle overrun burble: lumpy flutter while engine braking
      const overrun = Math.max(0, 1 - thr * 8.5) * Math.min(1, Math.max(0, (rpmNorm - 0.16) * 3.0));
      const subAng = this.subPhase * Math.PI * 2;
      const burble = 1 + Math.sin(subAng * 2 + 0.7) * 0.17 * overrun * (0.6 + rumbleAmt * 0.5);

      // Soft saturation gives the exhaust its growl and limits peaks
      const drive = 0.95 + thr * 0.75;
      let exhaust = Math.tanh((resSum * 1.1 + body + ordSum * 1.15) * drive * burble) * 0.5;

      // Engine block layer: half-order + fundamental growl from the firing cycle
      const p = this.phase * Math.PI * 2;
      const half = Math.sin(p * 0.5 + 0.6) * 0.46;
      const fund = Math.sin(p) * 0.54;
      const gr = Math.sin(p * 1.5 + 0.35) * 0.16;
      const core = Math.tanh((half + fund + gr) * (0.95 + thr * 0.6) * this.fireAmp) * 0.32 * limitCut;

      // Intake: soft band-limited noise (~150-680 Hz formant) + light firing tone
      const iA = 0.024 + rpmNorm * 0.04 + thr * 0.028;
      this.intakeLpA += (nz - this.intakeLpA) * iA;
      this.intakeLpB += (this.intakeLpA - this.intakeLpB) * 0.018;
      const intakeBand = this.intakeLpA - this.intakeLpB;
      const intakeTone =
        (Math.sin(p * 2 + 0.4) * 0.32 + Math.sin(p * 3 + 1.1) * (0.11 + thr * 0.13) + Math.sin(p + 0.2) * 0.38) *
        growlAmt *
        (0.1 + thr * 0.3) *
        (0.86 + 0.14 * this.fireAmp);
      const intake = (intakeBand * (0.55 + thr * 0.55) + intakeTone) * limitCut;

      // Mechanical layer: whirr + fuel inj/valve chatter
      const mechCoeff = 0.04 + rpmNorm * 0.09;
      this.lpState += (nz - this.lpState) * mechCoeff;
      const mech =
        (this.lpState * 0.14 + Math.sin(p * 6) * 0.022 + Math.sin(p * 4 + 0.5) * 0.018) *
        (0.18 + rpmNorm * 0.4) *
        limitCut;

      let turbo = 0;
      if (turboEnabled) {
        const spoolHz = 1350 + rpmNorm * 2950 + thr * 950;
        this.turboPhase = (this.turboPhase + spoolHz * invSr) % 1;
        const whine =
          (Math.sin(this.turboPhase * Math.PI * 2) * 0.72 + Math.sin(this.turboPhase * Math.PI * 2 * 2.01) * 0.22) *
          (0.03 + thr * 0.095) *
          rpmNorm;
        const bov = nz * this.bovEnv * 0.18;
        this.bovEnv *= Math.exp(-9.5 * invSr);
        turbo = (whine + bov) * spoolGain;
      }

      // Exhaust pop / crackle burst from overrun or rev-limiter cuts
      let pop = 0;
      if (this.popEnv > 0.0008) {
        const pn = this.nextRand();
        this.popNoise += (pn - this.popNoise) * 0.42;
        this.popPhase += this.popFreq * invSr;
        if (this.popPhase >= 1) this.popPhase -= 1;
        this.popFreq *= 0.9996;
        const popBody = Math.sin(this.popPhase * Math.PI * 2) * 0.85 + this.popNoise * 1.3;
        pop = Math.tanh(popBody * 2.4) * this.popEnv * 0.55;
        this.popEnv *= popDecay;
      }

      // Upshift bark: short high-load exhaust grunt + ignition dip
      let bark = 0;
      if (this.barkEnv > 0.001) {
        const bn = this.nextRand();
        this.barkLp += (bn - this.barkLp) * 0.26;
        const barkBody = this.barkLp * 1.7 + Math.sin(subAng) * 0.35;
        bark = Math.tanh(barkBody * 2.2) * this.barkEnv * 0.5;
        this.barkEnv *= barkDecay;
      }

      if (this.shiftDip > 0) {
        this.shiftDip = Math.max(0, this.shiftDip - invSr);
      }
      const dipMult = this.shiftDip > 0 ? 0.32 : 1.0;

      const exhaustOut = (exhaust + air) * dipMult + pop * 0.78 + bark;
      // Subtle L/R decorrelation widens the exhaust without extra graph nodes
      this.stereoLp += (exhaustOut - this.stereoLp) * 0.5;
      const exhaustOutR = exhaustOut * 0.84 + this.stereoLp * 0.16;

      const intakeOut = intake * dipMult * 0.62;
      const engineOut = (core * dipMult + pop * 0.34 + bark * 0.22) * 0.62;
      const mechOut = mech * 0.62;

      if (outL[0]) outL[0][i] = intakeOut;
      if (outR[0]) outR[0][i] = intakeOut;
      if (outL[1]) outL[1][i] = engineOut;
      if (outR[1]) outR[1][i] = engineOut;
      if (outL[2]) outL[2][i] = exhaustOut * 0.56;
      if (outR[2]) outR[2][i] = exhaustOutR * 0.56;
      if (outL[3]) outL[3][i] = mechOut;
      if (outR[3]) outR[3][i] = mechOut;
      if (outL[4]) outL[4][i] = turbo;
      if (outR[4]) outR[4][i] = turbo;
    }
    return true;
  }
}

registerProcessor('engine-synth', EngineSynthProcessor);
