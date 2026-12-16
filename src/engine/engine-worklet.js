/*
 * Engine Sound Synth — AudioWorklet DSP core.
 *
 * The engine is NOT built from recordings. Every combustion event is a short
 * synthetic "kick" (sine with a fast pitch drop + noise click + exponential
 * decay). Events are scheduled on the audio clock from a continuous cycle
 * phase, in firing order, with per-bank pitch, per-cylinder header delays and
 * random jitter. The pulse trains then run through an exhaust waveguide
 * (comb), oversampled tanh distortion and rpm-driven EQ. Separate stems are
 * produced for engine block, exhaust, intake, turbo, supercharger,
 * transmission and pops/backfire.
 *
 * The same file runs in realtime (AudioContext) and offline export
 * (OfflineAudioContext). It also loads in Node for tests (no registerProcessor).
 */
'use strict';

const TAU = Math.PI * 2;
const OUT = 0.55; // output headroom
const STEMS = ['engine', 'exhaust', 'intake', 'turbo', 'supercharger', 'transmission', 'pops', 'chassis'];

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const dbToGain = (d) => Math.pow(10, d / 20);
const parseNums = (s) => String(s == null ? '' : s).split(/[^0-9.+-]+/).filter(Boolean).map(Number).filter((x) => Number.isFinite(x));

function curve(t, type, k, table) {
  t = clamp(t, 0, 1);
  switch (type) {
    case 'pow': return Math.pow(t, k > 0 ? k : 1);
    case 'smooth': return t * t * (3 - 2 * t);
    case 'smoother': return t * t * t * (t * (t * 6 - 15) + 10);
    case 'exp': { const kk = k || 1; return (Math.exp(kk * t) - 1) / (Math.exp(kk) - 1); }
    case 'table': {
      const tb = table && table.length > 1 ? table : [0, 1];
      const x = t * (tb.length - 1); const i = Math.min(tb.length - 2, x | 0); const f = x - i;
      return tb[i] + (tb[i + 1] - tb[i]) * f;
    }
    default: return t;
  }
}

class Rng {
  constructor(seed) { this.s = (seed >>> 0) || 0x9e3779b9; }
  next() { let x = this.s; x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; this.s = x; return x / 4294967296; }
  bi() { return this.next() * 2 - 1; }
}

class Biquad {
  constructor() { this.b0 = 1; this.b1 = 0; this.b2 = 0; this.a1 = 0; this.a2 = 0; this.z1 = 0; this.z2 = 0; }
  set(type, f, q, gainDb, sr) {
    f = clamp(f, 10, sr * 0.45); q = Math.max(0.05, q || 0.707);
    const w = TAU * f / sr, cw = Math.cos(w), sw = Math.sin(w), A = Math.pow(10, (gainDb || 0) / 40), al = sw / (2 * q);
    let b0, b1, b2, a0, a1, a2;
    switch (type) {
      case 'lp': b0 = (1 - cw) / 2; b1 = 1 - cw; b2 = b0; a0 = 1 + al; a1 = -2 * cw; a2 = 1 - al; break;
      case 'hp': b0 = (1 + cw) / 2; b1 = -(1 + cw); b2 = b0; a0 = 1 + al; a1 = -2 * cw; a2 = 1 - al; break;
      case 'bp': b0 = al; b1 = 0; b2 = -al; a0 = 1 + al; a1 = -2 * cw; a2 = 1 - al; break;
      case 'peak': b0 = 1 + al * A; b1 = -2 * cw; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * cw; a2 = 1 - al / A; break;
      case 'lowshelf': { const s = 2 * Math.sqrt(A) * al;
        b0 = A * ((A + 1) - (A - 1) * cw + s); b1 = 2 * A * ((A - 1) - (A + 1) * cw); b2 = A * ((A + 1) - (A - 1) * cw - s);
        a0 = (A + 1) + (A - 1) * cw + s; a1 = -2 * ((A - 1) + (A + 1) * cw); a2 = (A + 1) + (A - 1) * cw - s; break; }
      case 'highshelf': { const s = 2 * Math.sqrt(A) * al;
        b0 = A * ((A + 1) + (A - 1) * cw + s); b1 = -2 * A * ((A - 1) + (A + 1) * cw); b2 = A * ((A + 1) + (A - 1) * cw - s);
        a0 = (A + 1) - (A - 1) * cw + s; a1 = 2 * ((A - 1) - (A + 1) * cw); a2 = (A + 1) - (A - 1) * cw - s; break; }
      default: b0 = 1; b1 = 0; b2 = 0; a0 = 1; a1 = 0; a2 = 0;
    }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0;
    return this;
  }
  run(x) {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }
  reset() { this.z1 = this.z2 = 0; }
}

/* Feedback comb with fractional delay + one-pole damping in the loop:
 * a crude exhaust-pipe waveguide (round trip = 2L / c). */
class Comb {
  constructor(len) { this.buf = new Float32Array(len); this.w = 0; this.lp = 0; this.d = 100; }
  run(x, dTarget, fb, lpc) {
    this.d += (dTarget - this.d) * 0.002;
    const L = this.buf.length;
    let rp = this.w - this.d; while (rp < 0) rp += L;
    const i = rp | 0, fr = rp - i;
    const a = this.buf[i], b = this.buf[i + 1 < L ? i + 1 : 0];
    this.lp += (a + (b - a) * fr - this.lp) * lpc;
    const y = x + fb * this.lp + 1e-20;
    this.buf[this.w] = y; this.w = this.w + 1 < L ? this.w + 1 : 0;
    return y;
  }
}

/* tanh waveshaper with linear-interpolated oversampling + 4th-order Butterworth decimation filter. */
class Shaper {
  constructor() { this.prev = 0; this.l1 = new Biquad(); this.l2 = new Biquad(); this.F = 1; }
  setup(F, sr) {
    this.F = F | 0 || 1;
    const fs = sr * this.F;
    this.l1.set('lp', sr * 0.43, 0.5412, 0, fs);
    this.l2.set('lp', sr * 0.43, 1.3066, 0, fs);
  }
  run(x, drive, asym) {
    const ta = Math.tanh(asym), F = this.F;
    if (F === 1) return Math.tanh(drive * x + asym) - ta;
    let y = 0; const p = this.prev, dx = (x - p) / F;
    for (let j = 1; j <= F; j++) y = this.l2.run(this.l1.run(Math.tanh(drive * (p + dx * j) + asym) - ta));
    this.prev = x;
    return y;
  }
}

class Voice {
  constructor() { this.active = false; this.t = 0; this.ph = 0; this.f0 = 50; this.fd = 0; this.sm = 0; this.env = 1; this.dm = 0; this.amp = 1; this.len = 0; this.fade = 1; this.att = 1; this.bank = 0; this.clk = 0; this.cm = 0; }
}
class Burst { // one pop: a pressure pulse (unburnt fuel igniting in the pipe) + a sharp broadband crack
  constructor() { this.active = false; this.t = 0; this.delay = 0; this.kind = 0; this.amp = 0; this.D = 1; this.low = 1; this.crack = 0; this.cm = 0; this.len = 0; this.side = 0; }
}

class EngineDSP {
  constructor(sr, opts = {}) {
    this.sr = sr; this.invSr = 1 / sr;
    this.P = {};
    this.rng = new Rng(opts.seed || 1234567);
    this.voices = Array.from({ length: 64 }, () => new Voice());
    this.bursts = Array.from({ length: 24 }, () => new Burst());
    this.rpmS = opts.rpm || 800; this.thrS = opts.throttle || 0; this.prevThrT = this.thrS;
    this.ph = 0; this.nextEv = 0;
    this.frame = 0;
    this.timeline = (opts.timeline || []).slice().sort((a, b) => a.time - b.time); this.tl = 0;
    this.gear = opts.gear == null ? 0 : opts.gear;
    this.boost = 0; this.bovEnv = 0; this.bovAtt = 0; this.bovAmp = 0; this.flPh = 0; this.flRate = 18;
    this.clunk = 0; this.clPh = 0;
    this.limPh = 0; this.trem = 1; this.wasCut = false;
    this.liftArm = 0; this.mechEnv = 0; this.knockImp = 0;
    this.cq = 0; this.popRing = 0; this.injEnv = 0; this.rattleEnv = 0; this.rattleKick = 0; this.hangImp = 0; this.beltEnv = 0; this.prevBlockRpm = this.rpmS;
    this.altPh = 0; this.chPh = 0; this.fpPh = 0; this.fpPh2 = 0; this.beltPh = 0; this.beltFm = 0;
    this.scrPh = 0; this.tPh = 0; this.tPh2 = 0; this.scPh = 0; this.trPh = 0; this.trPh2 = 0;
    this.status = { rpm: 0, boost: 0, t: 0, lim: false };
    const combLen = Math.ceil(sr * 0.06) + 4;
    this.combA = new Comb(combLen); this.combB = new Comb(combLen); this.combP = new Comb(combLen);
    this.combA2 = new Comb(combLen * 2); this.combB2 = new Comb(combLen * 2); this.exW = 0; this.exWT = 0; this.exWTarget = 0;
    this.popChain = 0;
    this.shA = new Shaper(); this.shB = new Shaper();
    const bq = () => new Biquad();
    this.f = {
      clkA: bq(), clkB: bq(), engLP: bq(), engLP2: bq(), mech: bq(), knock: bq(),
      nzA: bq(), nzB: bq(), pkA: bq(), pkB: bq(), loA: bq(), loB: bq(), mufA: bq(), mufB: bq(), mufA2: bq(), mufB2: bq(),
      resA: bq(), resB: bq(), hsA: bq(), hsB: bq(), expA: bq(), expB: bq(), dcA: bq(), dcB: bq(),
      intN: bq(), intH: bq(), intLP: bq(), whoosh: bq(), bov: bq(), bovHP: bq(), sc: bq(), popBP: bq(), popHP: bq(), bangLP: bq(), popMuf: bq(), popLow: bq(), clunkLP: bq(), bodyA: bq(), bodyB: bq(), scrBP: bq(),
      inj: bq(), chain: bq(), rattle: bq(), rattle2: bq(), hang: bq(), hang2: bq(), pump: bq(), belt: bq(),
    };
    this.setParams(opts.params || {});
    if (opts.boost != null) this.boost = opts.boost;
  }

  setParams(obj) { Object.assign(this.P, obj); this.dirty = true; }

  num(key, def) { const v = this.P[key]; const n = typeof v === 'number' ? v : parseFloat(v); return Number.isFinite(n) ? n : def; }
  bool(key) { const v = this.P[key]; return v === true || v === 'true' || v === 1; }

  rebuild() {
    this.dirty = false;
    const P = this.P, sr = this.sr;
    const rotary = this.bool('engine.rotary');
    const strokes = this.num('engine.strokes', 4) === 2 ? 2 : 4;
    let cyl = Math.max(1, Math.round(this.num('engine.cylinders', 8)));
    let order = parseNums(P['engine.firingOrder']).map((x) => Math.round(x)).filter((x) => x >= 1);
    if (!order.length) order = Array.from({ length: cyl }, (_, i) => i + 1);
    const n = order.length;
    cyl = Math.max(cyl, ...order);
    const cycleDeg = rotary || strokes === 2 ? 360 : 720;
    let ints = parseNums(P['engine.intervals']).filter((x) => x > 0);
    if (ints.length !== n) ints = new Array(n).fill(cycleDeg / n);
    const sum = ints.reduce((a, b) => a + b, 0);
    ints = ints.map((x) => x * cycleDeg / sum);
    this.n = n; this.revsPerCycle = cycleDeg / 360;
    this.evPhase = new Float64Array(n + 1); this.evCyl = new Int32Array(n); this.evBank = new Int32Array(n);
    const bankA = new Set(parseNums(P['engine.bankA']).map(Math.round));
    let acc = 0;
    for (let i = 0; i < n; i++) {
      this.evPhase[i] = acc / cycleDeg; acc += ints[i];
      this.evCyl[i] = order[i];
      this.evBank[i] = bankA.size === 0 || bankA.has(order[i]) ? 0 : 1;
    }
    this.evPhase[n] = 1;
    this.dual = Array.prototype.some.call(this.evBank, (b) => b === 1) && Array.prototype.some.call(this.evBank, (b) => b === 0);
    // per-cylinder header delay (ms) and level variance — deterministic
    const hd = parseNums(P['engine.headerDelays']);
    const spread = this.num('engine.headerSpread', 0);
    const variance = this.num('engine.cylVariance', 0);
    const cl = parseNums(P['engine.cylLevels']);
    const r2 = new Rng(4242);
    this.hdel = new Float64Array(cyl + 1); this.clev = new Float64Array(cyl + 1); this.cpit = new Float64Array(cyl + 1);
    const cylPitch = this.num('engine.cylPitch', 0.3);
    for (let c = 1; c <= cyl; c++) {
      const rv = r2.next(), rl = r2.bi();
      this.hdel[c] = (hd.length >= c ? hd[c - 1] : rv * spread) * 0.001 * sr;
      this.clev[c] = (cl.length >= c ? clamp(cl[c - 1], 0, 3) : 1) * (1 + variance * rl);
      this.cpit[c] = cylPitch * r2.bi();
    }
    if (this.nextEv >= n) { this.nextEv = 0; }
    // exhaust waveguide
    const c = 480; // m/s hot exhaust gas
    const len = clamp(this.num('exhaust.length', 2), 0.2, 6);
    this.dA = clamp(2 * len / c * sr, 2, this.combA.buf.length - 3);
    this.dB = clamp(this.dA * (1 + this.num('exhaust.bankLength', 0) / 100), 2, this.combB.buf.length - 3);
    const diam = clamp(this.num('exhaust.diameter', 60), 25, 130);
    const damp = clamp(this.num('exhaust.damping', 0.4), 0, 1);
    const fcLoop = clamp((900 + 9000 * (1 - damp)) * (diam / 60), 300, sr * 0.45);
    this.lpc = 1 - Math.exp(-TAU * fcLoop / sr);
    const straight = this.bool('exhaust.straight');
    this.fb = -clamp(this.num('exhaust.feedback', 0.5) * (straight ? 1.12 : 1), 0, 0.97);
    this.combNorm = (1 - Math.abs(this.fb) * 0.6) * Math.sqrt(diam / 60);
    this.exNorm = 1;
    const F = this.num('dist.oversample', 4) | 0;
    this.shA.setup(F >= 4 ? 4 : F >= 2 ? 2 : 1, sr); this.shB.setup(this.shA.F, sr);
    const f = this.f;
    const ct = this.num('engine.clickTone', 2500);
    f.clkA.set('hp', ct, 0.7, 0, sr); f.clkB.set('hp', ct, 0.7, 0, sr);
    f.engLP.set('lp', 1100, 0.7, 0, sr); f.engLP2.set('lp', 2400, 0.6, 0, sr);
    f.mech.set('bp', 5200, 1.4, 0, sr);
    f.knock.set('bp', this.num('engine.knockFreq', 3200), 9, 0, sr);
    const nc = this.num('exhaust.noiseColor', 1800);
    f.nzA.set('bp', nc, 0.8, 0, sr); f.nzB.set('bp', nc * 1.07, 0.8, 0, sr);
    const muf = clamp(this.num('exhaust.muffler', 0.3), 0, 1);
    const mfc = straight ? 16000 : 14000 * Math.pow(0.07, muf);
    f.mufA.set('lp', mfc, 0.6, 0, sr); f.mufB.set('lp', mfc, 0.6, 0, sr);
    f.mufA2.set('peak', 420, 0.8, straight ? 0 : -6 * muf, sr); f.mufB2.set('peak', 420, 0.8, straight ? 0 : -6 * muf, sr);
    this.mufGain = straight ? 1.15 : 1 - 0.45 * muf;
    const rf = this.num('exhaust.resonatorFreq', 180), rg = this.num('exhaust.resonatorGain', 0);
    f.resA.set('peak', rf, 1.6, rg, sr); f.resB.set('peak', rf * 1.03, 1.6, rg, sr);
    f.hsA.set('highshelf', 4500, 0.707, straight ? 4 : 0, sr); f.hsB.set('highshelf', 4500, 0.707, straight ? 4 : 0, sr);
    f.dcA.set('hp', 22, 0.707, 0, sr); f.dcB.set('hp', 22, 0.707, 0, sr);
    f.whoosh.set('bp', 900, 1.2, 0, sr);
    f.bov.set('bp', this.num('turbo.bovTone', 2500), 1.3, 0, sr); f.bovHP.set('hp', 500, 0.7, 0, sr);
    const pt = this.num('pops.tone', 2200);
    f.popBP.set('bp', pt, 1.1, 0, sr); f.popHP.set('hp', 38, 0.7, 0, sr);
    f.bangLP.set('lp', Math.min(sr * 0.45, pt * 3.5), 0.6, 0, sr);
    f.popMuf.set('lp', Math.max(2200, Math.min(sr * 0.45, mfc * 1.6)), 0.6, 0, sr); // pops come out through the same muffler, a bit brighter
    f.popLow.set('peak', 90, 0.8, 4, sr);
    this.popFb = -clamp(Math.max(0.35, Math.abs(this.fb)), 0, 0.8); // the pipe rings after each pop
    const bf = clamp(this.num('engine.basePitch', 50) * 9, 250, 2500); f.bodyA.set('lp', bf, 0.8, 0, sr); f.bodyB.set('lp', bf * 1.05, 0.8, 0, sr); f.clunkLP.set('lp', 600, 0.7, 0, sr);
    f.intLP.set('lp', 500, 0.7, 0, sr);
    // accessories & chassis
    f.inj.set('bp', this.num('acc.injTone', 6500), 3.5, 0, sr);
    f.rattle.set('bp', this.num('vib.rattleTone', 1300), 1.6, 0, sr); f.rattle2.set('hp', 350, 0.7, 0, sr);
    f.hang.set('bp', this.num('vib.hangerTone', 2400), 14, 0, sr); f.hang2.set('bp', this.num('vib.hangerTone', 2400) * 1.53, 10, 0, sr);
    f.pump.set('bp', 2900, 8, 0, sr); f.belt.set('bp', 2300, 6, 0, sr);
    this.tableCurve = parseNums(P['curve.table']);
    this.ratios = parseNums(P['trans.ratios']);
  }

  c(name, t) { return curve(t, this.P['curve.' + name] || 'linear', this.num('curve.' + name + 'K', 1), this.tableCurve); }

  trigger(type, v) {
    switch (type) {
      case 'shift':
        this.clunk = clamp(this.num('trans.clunk', 0.5), 0, 2); this.clPh = 0;
        if (this.rng.next() < this.num('pops.onShift', 0)) this.bang(0.02 + this.rng.next() * 0.03, 0.55);
        if (v != null) this.gear = v;
        break;
      case 'gear': this.gear = v | 0; break;
      case 'bov': this.startBov(v == null ? 1 : v); break;
      case 'backfire': this.backfireSeries(v == null ? 1 : v); break;
      case 'bang': this.bang(0, v == null ? 1 : v); break;
      case 'crackle': for (let i = 0; i < 3; i++) this.crackle(i * 0.06 + this.rng.next() * 0.05); break;
    }
  }

  startBov(amount) {
    if (!this.bool('turbo.enabled') || this.P['turbo.bov'] === 'none') return;
    this.bovAmp = clamp(amount, 0, 1.5); this.bovEnv = 1; this.bovAtt = 0; this.flRate = 22; this.flPh = 0;
  }
  allocBurst() { for (const b of this.bursts) if (!b.active) return b; return null; }
  bang(delaySec, level) { // backfire: big, low, long pressure pulse + crack
    const b = this.allocBurst(); if (!b) return;
    const sr = this.sr, r = this.rng;
    b.active = true; b.kind = 1; b.t = 0; b.delay = Math.max(0, Math.round(delaySec * sr));
    b.amp = level * this.num('pops.bangLevel', 0.7) * (0.65 + 0.35 * r.next());
    b.D = Math.round(sr * (0.006 + 0.007 * r.next())); b.low = 1.25;
    b.crack = 1; b.cm = Math.exp(-1 / (sr * (0.0018 + 0.0025 * r.next())));
    b.len = b.D * 4 + Math.round(sr * 0.012); b.side = r.bi() * 0.5;
  }
  crackle(delaySec, level = 1) { // overrun crackle: short sharp pop
    const b = this.allocBurst(); if (!b) return;
    const sr = this.sr, r = this.rng;
    b.active = true; b.kind = 0; b.t = 0; b.delay = Math.max(0, Math.round(delaySec * sr));
    b.amp = level * this.num('pops.bangLevel', 0.7) * (0.3 + 0.55 * r.next());
    b.D = Math.round(sr * (0.0012 + 0.0028 * r.next())); b.low = 0.55 + 0.4 * r.next();
    b.crack = 1; b.cm = Math.exp(-1 / (sr * (0.0004 + 0.0009 * r.next())));
    b.len = b.D * 4 + Math.round(sr * 0.006); b.side = r.bi() * 0.7;
  }
  backfireSeries(amount) {
    const r = this.rng; const max = Math.max(1, Math.round(this.num('pops.bangs', 4)));
    const k = 1 + Math.floor(r.next() * max);
    let tt = 0.03 + r.next() * 0.08;
    for (let i = 0; i < k; i++) {
      if (r.next() < 0.5) this.bang(tt, amount * (0.5 + 0.5 * r.next())); else this.crackle(tt, 1);
      tt += 0.09 + r.next() * 0.3;
    }
  }

  fire(ev, overshoot, t, rpm) {
    const P = this.P, r = this.rng, sr = this.sr;
    let v = null;
    for (const x of this.voices) if (!x.active) { v = x; break; }
    if (!v) return;
    const cyl = this.evCyl[ev], bank = this.evBank[ev];
    const interval = this.revsPerCycle * 60 / (Math.max(rpm, 60) * this.n); // seconds between firings (avg)
    const jt = this.cfg.jitterT * interval * sr;
    // header delays are physical (ms) but never push a pulse past the next firing (keeps order at high rpm)
    let delay = r.next() * 2 * jt + Math.min(this.hdel[cyl], 0.6 * interval * sr) + (bank ? this.cfg.bankDelay : 0);
    v.active = true;
    v.t = overshoot - delay;
    v.bank = bank;
    const semis = (bank ? this.cfg.bankInterval : 0) + this.cpit[cyl] + this.cfg.pitchRise * this.c('pitch', t) + this.cfg.vtecSemis + this.cfg.jitterP * r.bi();
    v.f0 = this.cfg.basePitch * Math.pow(2, semis / 12);
    const sepRaw = clamp(interval / (1.5 * this.cfg.sweepTime), 0.15, 1);
    v.fd = v.f0 * (this.cfg.sweepStart - 1) * (1 - this.cfg.sweepAdapt * (1 - sepRaw));
    v.sm = Math.exp(-1 / (this.cfg.sweepTime * sr / 3));
    // combustion instability: every cycle burns a bit differently (correlated "quality" + per-pulse scatter),
    // strongest at idle / light load; load changes the pulse shape (harder & longer on throttle, softer & airier off it)
    const cv = this.cfg.cycleVar, ld = this.cfg.load, lf = this.cfg.loadShape * (2 * ld - 1);
    this.cq = 0.55 * this.cq + 0.45 * r.bi();
    const kv = cv * (0.45 + 0.55 * (1 - ld)) * (0.5 + 0.5 * (1 - t));
    const q = this.cq * kv, u1 = r.bi() * kv, u2 = r.bi() * kv, u3 = r.bi() * kv;
    v.f0 *= Math.pow(2, 0.6 * u1 / 12);
    v.fd *= Math.max(0.15, (1 + 0.7 * u2 + 0.3 * q) * (1 + 0.25 * lf));
    const decay = Math.min(this.cfg.decay * Math.max(0.3, (1 + 0.5 * u3 + 0.25 * q) * (1 + 0.3 * lf)), interval * this.cfg.overlap * 0.6);
    v.dm = Math.exp(-1 / (Math.max(0.0008, decay) * sr));
    v.env = 1;
    v.len = Math.max(16, Math.min(this.cfg.decay * 6, interval * this.cfg.overlap) * sr);
    v.fade = Math.max(8, v.len * 0.35);
    v.att = Math.max(1, 0.00025 * sr);
    v.ph = 0;
    v.amp = (1 + this.cfg.jitterA * r.bi()) * this.clev[cyl] * Math.max(0.2, 1 + 0.45 * q);
    v.clk = this.cfg.click * (0.8 + 0.4 * r.next()) * Math.max(0, 1 + 1.2 * u1 * 0.8 + 0.6 * lf);
    v.cm = Math.exp(-1 / (0.0018 * sr));
    v.body = this.cfg.body * (0.7 + 0.6 * r.next()) * Math.max(0.1, (1 + q) * (1 - 0.3 * lf));
    // chassis excitation per firing: injector tick, panel rattle, exhaust hanger
    this.injEnv = 1;
    if (this.cfg.rattleExc > 0 && r.next() < this.cfg.rattleExc) this.rattleKick = this.cfg.rattleExc * (0.6 + 0.4 * r.next());
    if (this.cfg.hangRate > 0 && r.next() < this.cfg.hangRate) this.hangImp = 0.5 + 0.5 * r.next();
    // overrun crackle is locked to the exhaust pulses and comes in clusters ("brap-pap-pap")
    if (this.cfg.popP > 0) {
      const pp = clamp(this.cfg.popP * (1 + 2.5 * this.popChain), 0, 0.85);
      if (r.next() < pp) { this.crackle((Math.max(0, -v.t) + interval * sr * (0.15 + 0.5 * r.next())) / sr, 0.8 + 0.4 * this.popChain); this.popChain = Math.min(1, this.popChain + 0.45); }
      else this.popChain *= 0.6;
    }
    if (this.cfg.alsP > 0 && r.next() < this.cfg.alsP) { if (r.next() < 0.55) this.bang((Math.max(0, -v.t) + interval * sr * 0.3) / sr, 0.45); else this.crackle(Math.max(0, -v.t) / sr, 1); }
    this.mechEnv = 1;
    this.knockImp = 1;
  }

  render(outs, N, rpmArr, thrArr) {
    if (this.dirty) this.rebuild();
    const P = this.P, sr = this.sr, invSr = this.invSr, r = this.rng, f = this.f;
    // timeline events (offline renders)
    while (this.tl < this.timeline.length && this.timeline[this.tl].time * sr <= this.frame + N) {
      const e = this.timeline[this.tl++]; this.trigger(e.type, e.value);
    }
    const rpmT = rpmArr[0], thrT = clamp(thrArr[0], 0, 1);
    const idle = this.num('engine.idle', 800), red = Math.max(idle + 500, this.num('engine.redline', 6500));
    const limRpm = this.num('engine.limiter', red + 200);
    const rng = red - idle;
    const tb = clamp((this.rpmS - idle) / rng, 0, 1);
    const thr0 = this.thrS;
    // ---- per-block configuration ----
    const vtecRpm = this.num('engine.vtecRPM', 0);
    const vt = vtecRpm > 0 ? smoothstep(vtecRpm - 120, vtecRpm + 120, this.rpmS) : 0;
    this.cfg = {
      jitterT: this.num('engine.jitterTime', 1.5) / 100, jitterP: this.num('engine.jitterPitch', 1.5) / 100 * 17.3, jitterA: this.num('engine.jitterAmp', 2) / 100 * (1 + this.num('engine.idleRough', 0) * (1 - tb) * (1 - tb)), sweepAdapt: clamp(this.num('engine.sweepAdapt', 0), 0, 1),
      bankDelay: this.num('exhaust.bankDelay', 0) * 0.001 * sr, bankInterval: this.num('engine.bankInterval', 0),
      pitchRise: this.num('engine.pitchRise', 7), basePitch: this.num('engine.basePitch', 50), sweepStart: Math.max(1, this.num('engine.sweepStart', 2.5)),
      sweepTime: Math.max(0.001, this.num('engine.sweepTime', 30) / 1000), decay: Math.max(0.001, this.num('engine.decay', 20) / 1000),
      overlap: clamp(this.num('engine.overlap', 1.4), 0.3, 4), body: this.num('engine.body', 0.35), click: this.num('engine.click', 0.3), vtecSemis: vt * 1.5,
      cycleVar: clamp(this.num('engine.cycleVar', 0), 0, 1.5), loadShape: clamp(this.num('engine.loadShape', 0), 0, 1), load: this.thrS,
      rattleExc: 0, hangRate: 0, popP: 0, alsP: 0,
    };
    const harm = this.num('engine.harmonics', 0.2) + vt * 0.25;
    const load = thr0;
    const decelF = (1 - load) * smoothstep(0.04, 0.25, tb);
    const decelG = dbToGain(this.num('exhaust.decelGain', -8) * decelF);
    // EQ: t drives a peaking band 800 Hz → 2.5 kHz, +0 → +6 dB (curves)
    const ce = this.c('eq', tb);
    const eqF = this.num('eq.freqLo', 800) + (this.num('eq.freqHi', 2500) - this.num('eq.freqLo', 800)) * ce;
    const eqG = this.num('eq.gainLo', 0) + (this.num('eq.gainHi', 6) - this.num('eq.gainLo', 0)) * ce + vt * 3;
    const eqQ = this.num('eq.q', 0.9);
    f.pkA.set('peak', eqF, eqQ, eqG, sr); f.pkB.set('peak', eqF * 1.04, eqQ, eqG, sr);
    const lowG = this.num('eq.loadLow', 4) * load - 2 * decelF;
    f.loA.set('lowshelf', 160, 0.707, lowG, sr); f.loB.set('lowshelf', 160, 0.707, lowG, sr);
    const drive = Math.max(0.05, this.num('dist.drive', 2) + this.num('dist.rpmDrive', 2) * this.c('drive', tb) + this.num('dist.loadDrive', 2) * load - decelF);
    const asym = this.num('dist.asym', 0.1);
    const makeup = 1 / (0.6 + 0.4 * Math.sqrt(drive));
    const noiseAmt = this.num('exhaust.noise', 0.2) * (0.25 + 0.75 * this.c('noise', tb)) * (0.6 + 0.4 * load + 0.2 * decelF);
    const scream = this.num('exhaust.scream', 0.3) * smoothstep(this.num('exhaust.screamStart', 0.8), 1, tb) * (0.35 + 0.65 * load);
    const cross = clamp(this.num('exhaust.crossover', 0.1), 0, 1) * 0.5;
    const width = this.dual ? clamp(this.num('exhaust.width', 0.5), 0, 1) : 0;
    const pA = (1 - width) * Math.PI / 4, pB = (1 + width) * Math.PI / 4; // constant-power pan angles
    const gAL = Math.cos(pA), gAR = Math.sin(pA), gBL = Math.cos(pB), gBR = Math.sin(pB);
    const expAmt = this.num('exhaust.expansion', 0) * smoothstep(0, 1, 1 - Math.abs(tb - this.num('exhaust.expansionPeak', 0.75)) * 2.2);
    if (scream > 0.0005) f.scrBP.set('bp', clamp(this.rpmS / 60 / this.revsPerCycle * this.n * 3, 500, 5000), 1.1, 0, sr);
    if (expAmt > 0) { const ff = this.rpmS / 60 / this.revsPerCycle * this.n; f.expA.set('bp', ff, 5, 0, sr); f.expB.set('bp', ff * 1.02, 5, 0, sr); }
    const exLoud = this.mufGain * (0.45 + 0.3 * load + 0.45 * tb), engLoud = 0.5 + 0.3 * load + 0.4 * tb;
    const mech = this.num('engine.mechanical', 0.1), knock = this.num('engine.knock', 0);
    // intake
    const intLevel = this.num('intake.level', 0.5) * (0.15 + 0.85 * load) * (0.35 + 0.65 * tb) * (1 + 1.4 * vt);
    const intTone = this.num('intake.tone', 900) * (1 + this.num('intake.track', 0.5) * (tb * 1.5 - 0.3)) * (1 + 0.35 * vt);
    f.intN.set('bp', intTone, this.num('intake.q', 1.2), 0, sr);
    f.intH.set('bp', intTone * 0.5, this.num('intake.q', 1.2) * 2.5, 0, sr);
    const honk = this.num('intake.honk', 0.4);
    // turbo
    const turboOn = this.bool('turbo.enabled');
    const antilag = this.bool('pops.antilag');
    const dtB = N / sr;
    if (turboOn) {
      const spool = this.num('turbo.spoolRPM', 3500);
      let target = load * smoothstep(spool * 0.55, spool * 1.15, this.rpmS);
      if (antilag && load < 0.3 && tb > 0.08) target = Math.max(target, 0.75);
      const lag = Math.max(0.05, this.num('turbo.lag', 0.8));
      const tau = target > this.boost ? lag : lag * 0.6;
      this.boost += (target - this.boost) * (1 - Math.exp(-dtB / tau));
    } else this.boost = 0;
    const tLevel = turboOn ? this.num('turbo.level', 0.6) : 0;
    const wMin = this.num('turbo.whistleMin', 1800), wMax = this.num('turbo.whistleMax', 6500);
    const tFreq = wMin + (wMax - wMin) * Math.pow(this.boost, 0.8);
    const twin = this.bool('turbo.twin');
    f.whoosh.set('bp', 400 + tFreq * 0.25, 1.0, 0, sr);
    const whooshAmt = this.num('turbo.whoosh', 0.4);
    const flutter = this.P['turbo.bov'] === 'flutter';
    // supercharger
    const scOn = this.bool('sc.enabled');
    const scType = this.P['sc.type'] || 'roots';
    const scF = this.rpmS / 60 * this.num('sc.ratio', 30);
    const scLevel = scOn ? this.num('sc.level', 0.5) * (0.3 + 0.7 * load) * Math.pow(clamp(this.rpmS / red, 0, 1.1), scType === 'centrifugal' ? 2.2 : 1.1) : 0;
    if (scOn) f.sc.set('bp', scF * 0.98, 6, 0, sr);
    // transmission
    const trWhine = this.num('trans.whine', 0.2) * (this.bool('trans.straightCut') ? 2.6 : 1) * (0.3 + 0.7 * load) * clamp(this.rpmS / red, 0, 1.1) * (this.gear > 0 ? 1 : 0.35);
    const teeth = this.num('trans.teeth', 23);
    const gr = this.gear > 0 && this.ratios.length >= this.gear ? this.ratios[this.gear - 1] : 1;
    const straightCut = this.bool('trans.straightCut');
    // pops
    const misfire = this.num('engine.misfire', 0);
    const crackle = this.num('pops.crackle', 0.3);
    this.sinceLift = (this.sinceLift || 0) + N / sr;
    const crackleRate = crackle * (1.5 + 9 * Math.exp(-this.sinceLift / 0.8)) * decelF * (this.rpmS > idle * 1.3 ? 1 : 0);
    const antilagRate = antilag && load < 0.3 && tb > 0.08 ? this.num('pops.antilagRate', 8) : 0;
    { const fr = Math.max(1, this.rpmS / 60 / this.revsPerCycle * this.n); this.cfg.popP = crackleRate / fr; this.cfg.alsP = antilagRate / fr; }
    const prevThrBlock = this.prevThrT;
    // throttle lift → backfire / blow-off
    if (thr0 > 0.55) this.liftArm = sr * 0.5; else this.liftArm -= N;
    if (this.prevThrT >= 0.2 && thrT < 0.2) this.sinceLift = 0;
    if (this.prevThrT >= 0.2 && thrT < 0.2 && this.liftArm > 0) {
      if (tb > 0.25 && r.next() < this.num('pops.backfire', 0.4)) this.backfireSeries(0.6 + 0.6 * tb);
      if (turboOn && this.boost > 0.15) { this.startBov(this.boost); this.boost *= 0.35; }
    }
    this.prevThrT = thrT;
    // limiter
    const limActive = rpmT >= limRpm - 5 && thrT > 0.3 && this.rpmS > limRpm - 150;
    const limRate = this.num('lim.rate', 22), limDepth = clamp(this.num('lim.depth', 0.9), 0, 1), bounce = this.num('lim.bounce', 150);
    const limSkip = clamp(this.num('lim.skip', 0.6), 0, 1), duty = clamp(this.num('lim.duty', 0.45), 0.05, 0.95), limPops = this.num('pops.limiter', 0.3);
    // ---- accessories & chassis (per block) ----
    const accAlt = this.num('acc.alternator', 0), altF = this.rpmS / 60 * this.num('acc.altRatio', 2.8) * this.num('acc.altPoles', 36);
    const accInj = this.num('acc.injectors', 0), accChain = this.num('acc.chain', 0), accPump = this.num('acc.fuelPump', 0), accBelt = this.num('acc.belt', 0);
    const chainF = this.rpmS / 60 * 11; // chain link meshing rate on the cam sprocket, AM of the whir
    if (accChain > 0) f.chain.set('bp', 1600 + this.rpmS * 0.32, 3, 0, sr);
    const rpmRate = (this.rpmS - this.prevBlockRpm) / dtB; this.prevBlockRpm = this.rpmS;
    const beltTarget = accBelt * smoothstep(3500, 14000, rpmRate);
    this.beltEnv += (beltTarget - this.beltEnv) * (1 - Math.exp(-dtB / (beltTarget > this.beltEnv ? 0.02 : 0.15)));
    const ffire = this.rpmS / 60 / this.revsPerCycle * this.n;
    const pf = Math.max(5, this.num('vib.panelFreq', 45)), pw = 0.16 * pf;
    const exc = Math.exp(-(((ffire - pf) / pw) ** 2)) + 0.55 * Math.exp(-(((2 * ffire - pf) / pw) ** 2)) + 0.35 * Math.exp(-(((ffire - 1.9 * pf) / (pw * 1.9)) ** 2));
    const vibPanels = this.num('vib.panels', 0);
    this.cfg.rattleExc = clamp(vibPanels * exc * (0.45 + 0.55 * load + 0.4 * (1 - tb) * this.num('engine.idleRough', 0) * 0.3), 0, 1);
    const vibHang = this.num('vib.exhaust', 0);
    this.cfg.hangRate = clamp(vibHang * 0.22 * ((1 - tb) * (1 - tb) + 0.7 * decelF), 0, 1);
    const lash = this.num('vib.lash', 0);
    if (lash > 0 && ((prevThrBlock >= 0.2 && thrT < 0.2) || (prevThrBlock < 0.2 && thrT >= 0.2))) this.clunk = Math.max(this.clunk, lash * (this.gear > 0 ? 0.9 : 0.25) * (0.7 + 0.3 * r.next()));
    const injMul = Math.exp(-1 / (0.0005 * sr)), rattleMul = Math.exp(-1 / (0.007 * sr));
    const altLvl = accAlt * 0.012 * (altF < sr * 0.45 ? 1 : 0), pumpLvl = accPump * 0.02;
    const chainLvl = accChain * 0.3 * (0.3 + 0.7 * tb);
    const wobAmt = this.num('engine.idleWobble', 0);
    if (wobAmt > 0) {
      this.wobT = (this.wobT || 0) - N / sr;
      if (this.wobT <= 0) { this.wobTarget = r.bi(); this.wobT = 0.25 + 0.6 * r.next(); }
      this.wob = (this.wob || 0) + ((this.wobTarget || 0) - (this.wob || 0)) * (1 - Math.exp(-N / sr / 0.35));
    }
    const wobOff = wobAmt > 0 ? wobAmt * this.wob * (1 - tb) * (1 - tb) : 0;
    // exhaust pipe: gas temperature (load, rpm) changes the speed of sound, turbulence wobbles it a little —
    // so the pipe resonances move like in a real pipe instead of sitting still like a comb filter
    this.exWT -= N / sr; if (this.exWT <= 0) { this.exWTarget = r.bi(); this.exWT = 0.08 + 0.25 * r.next(); }
    this.exW += (this.exWTarget - this.exW) * (1 - Math.exp(-N / sr / 0.12));
    const tempK = (1 + 0.004 * this.exW) / (0.9 + 0.1 * load + 0.12 * tb);
    const dAe = this.dA * tempK, dBe = this.dB * tempK;
    const fb2 = this.fb * 0.8;
    const rpmTarget = Math.min(rpmT, limRpm);
    const kR = 1 - Math.exp(-1 / (0.025 * sr)), kT = 1 - Math.exp(-1 / (0.035 * sr)), kTrem = 1 - Math.exp(-1 / (0.0015 * sr));
    const bovMul = Math.exp(-1 / (sr * (0.25 + 0.3 * this.bovAmp))), bovAttK = 1 / (0.006 * sr);
    const mechMul = Math.exp(-1 / (0.003 * sr));
    const clunkMul = Math.exp(-1 / (0.04 * sr));
    const bovLevel = this.num('turbo.bovLevel', 0.8);
    const voices = this.voices, bursts = this.bursts;
    const n = this.n, evPhase = this.evPhase, rpc = this.revsPerCycle;
    const oE = outs[0], oX = outs[1], oI = outs[2], oT = outs[3], oS = outs[4], oR = outs[5], oP = outs[6], oC = outs[7];
    let rpmE = this.rpmS, t = tb;

    for (let i = 0; i < N; i++) {
      this.rpmS += (rpmTarget - this.rpmS) * kR;
      this.thrS += (thrT - this.thrS) * kT;
      rpmE = this.rpmS + wobOff;
      let cut = false;
      if (limActive) {
        this.limPh += limRate * invSr; if (this.limPh >= 1) this.limPh -= 1;
        rpmE = this.rpmS - bounce * (1 - this.limPh);
        cut = this.limPh < duty;
        if (cut && !this.wasCut && r.next() < limPops) { if (r.next() < 0.4) this.bang(0, 0.35); else this.crackle(0, 0.8); }
      }
      this.wasCut = cut;
      this.trem += ((cut ? 1 - limDepth : 1) - this.trem) * kTrem;
      t = clamp((rpmE - idle) / rng, 0, 1);
      // ---- continuous cycle phase → firing events ----
      const dp = Math.max(rpmE, 30) / 60 / rpc * invSr;
      this.ph += dp;
      let guard = n + 1;
      while (this.ph >= evPhase[this.nextEv] && guard-- > 0) {
        const os = (this.ph - evPhase[this.nextEv]) / dp;
        if (!(cut && r.next() < limSkip) && !(misfire > 0 && r.next() < misfire * (1 - t) * (1 - t))) this.fire(this.nextEv, os, t, rpmE);
        this.nextEv++;
        if (this.nextEv >= n) { this.nextEv = 0; this.ph -= 1; }
      }
      // ---- pulse voices ----
      let pa = 0, pb = 0, ca = 0, cb = 0, ea = 0, eb = 0, ba = 0, bb = 0;
      for (let k = 0; k < voices.length; k++) {
        const v = voices[k];
        if (!v.active) continue;
        if (v.t < 0) { v.t += 1; continue; }
        const tt = v.t;
        if (tt >= v.len) { v.active = false; continue; }
        const a = tt < v.att ? tt / v.att : 1;
        const rem = v.len - tt;
        const fo = rem < v.fade ? 0.5 - 0.5 * Math.cos(Math.PI * rem / v.fade) : 1;
        const freq = v.f0 + v.fd; v.fd *= v.sm;
        v.ph += freq * invSr * TAU; if (v.ph > TAU) v.ph -= TAU;
        let s = Math.sin(v.ph);
        if (harm > 0) { const cc = Math.cos(v.ph); s += harm * (s * cc + 0.3 * (3 * s - 4 * s * s * s)); }
        const e = v.env * a * fo * v.amp;
        const cl = v.clk * fo * r.bi(); v.clk *= v.cm;
        const bn = r.bi() * e * v.body;
        if (v.bank) { pb += s * e; cb += cl; eb += e; bb += bn; } else { pa += s * e; ca += cl; ea += e; ba += bn; }
        v.env *= v.dm; v.t += 1;
      }
      const xA = pa + f.clkA.run(ca) + f.bodyA.run(ba) * 2.2, xB = pb + f.clkB.run(cb) + f.bodyB.run(bb) * 2.2;
      const envSum = ea + eb;
      // ---- ENGINE (block / mechanical) ----
      let eng = f.engLP2.run(f.engLP.run(xA + xB) * 1.4);
      eng = Math.tanh(eng * 1.3) * 0.32 * engLoud;
      this.mechEnv *= mechMul;
      eng += f.mech.run(r.bi() * this.mechEnv) * mech * 1.5;
      if (knock > 0) eng += f.knock.run(this.knockImp * (0.5 + 0.5 * r.next())) * knock * 3;
      this.knockImp = 0;
      eng *= this.trem * (0.7 + 0.3 * (1 - decelF));
      eng *= OUT; oE[0][i] = eng; oE[1][i] = eng;
      // ---- EXHAUST ----
      // scream: tonal firing harmonics (enter before the shaper so they get rasp)
      let scr = 0;
      if (scream > 0.0005) scr = f.scrBP.run(xA + xB) * scream * 1.6;
      const nA = f.nzA.run(r.bi()) * noiseAmt * (0.25 + Math.min(1.5, ea));
      const inA = xA + nA; // direct path + two pipe sections of different length (diffuse, less 'robotic' resonance)
      let yA = (inA * 0.55 + (this.combA.run(inA, dAe, this.fb, this.lpc) + this.combA2.run(inA, dAe * 1.37, fb2, this.lpc)) * 0.5) * this.combNorm * this.exNorm;
      let yB = 0;
      if (this.dual) {
        const nB = f.nzB.run(r.bi()) * noiseAmt * (0.25 + Math.min(1.5, eb));
        const inB = xB + nB;
        yB = (inB * 0.55 + (this.combB.run(inB, dBe, this.fb, this.lpc) + this.combB2.run(inB, dBe * 1.41, fb2, this.lpc)) * 0.5) * this.combNorm * this.exNorm;
      } else { yA += xB; }
      const mA = yA * (1 - cross) + yB * cross + scr, mB = yB * (1 - cross) + yA * cross + scr;
      let sA = this.shA.run(mA * 0.8, drive, asym) * makeup;
      sA = f.hsA.run(f.resA.run(f.mufA2.run(f.mufA.run(f.loA.run(f.pkA.run(sA))))));
      if (expAmt > 0) sA += f.expA.run(xA) * expAmt * 2;
      sA = f.dcA.run(sA) * exLoud * this.trem * decelG;
      let L, R;
      if (this.dual) {
        let sB = this.shB.run(mB * 0.8, drive, asym) * makeup;
        sB = f.hsB.run(f.resB.run(f.mufB2.run(f.mufB.run(f.loB.run(f.pkB.run(sB))))));
        if (expAmt > 0) sB += f.expB.run(xB) * expAmt * 2;
        sB = f.dcB.run(sB) * exLoud * this.trem * decelG;
        L = sA * gAL + sB * gBL; R = sA * gAR + sB * gBR;
      } else { L = R = sA * 0.7071; }
      if (this.hangImp > 0 || vibHang > 0) { // exhaust hanger / heat-shield tick
        const hi = this.hangImp * r.bi(); this.hangImp *= 0.6; if (this.hangImp < 1e-3) this.hangImp = 0;
        const hg = (f.hang.run(hi) + f.hang2.run(hi) * 0.6) * vibHang * 0.9;
        L += hg; R += hg * 0.8;
      }
      oX[0][i] = L * OUT; oX[1][i] = R * OUT;
      // ---- INTAKE ----
      const iN = f.intN.run(r.bi()) * (0.3 + 0.7 * Math.min(1, envSum * 1.5));
      const iH = f.intH.run(f.intLP.run(xA + xB)) * honk * 3;
      const intake = (iN * 0.7 + iH) * intLevel * this.trem;
      oI[0][i] = intake * OUT; oI[1][i] = intake * OUT;
      // ---- TURBO ----
      let tur = 0;
      if (turboOn) {
        this.tPh += tFreq * invSr * TAU; if (this.tPh > TAU) this.tPh -= TAU;
        let wh = Math.sin(this.tPh + 0.3 * Math.sin(this.tPh * 0.5));
        if (twin) { this.tPh2 += tFreq * 1.063 * invSr * TAU; if (this.tPh2 > TAU) this.tPh2 -= TAU; wh = wh * 0.6 + Math.sin(this.tPh2) * 0.5; }
        tur = (wh * 0.22 * this.boost * this.boost + f.whoosh.run(r.bi()) * whooshAmt * this.boost * 0.9) * tLevel;
        if (this.bovEnv > 1e-4) {
          this.bovAtt = Math.min(1, this.bovAtt + bovAttK);
          let am = 1;
          if (flutter) { this.flPh += this.flRate * invSr; this.flRate = Math.max(9, this.flRate - 9 * invSr); am = this.flPh % 1 < 0.45 ? 1 : 0.12; }
          tur += f.bov.run(f.bovHP.run(r.bi())) * this.bovEnv * this.bovAtt * am * bovLevel * this.bovAmp * 1.6;
          this.bovEnv *= bovMul;
        }
      }
      tur *= OUT; oT[0][i] = tur; oT[1][i] = tur;
      // ---- SUPERCHARGER ----
      let sc = 0;
      if (scLevel > 0) {
        this.scPh += scF * invSr * TAU; if (this.scPh > TAU) this.scPh -= TAU;
        const s1 = Math.sin(this.scPh);
        sc = (s1 * 0.5 + Math.sin(2 * this.scPh) * (scType === 'twinscrew' ? 0.35 : 0.18) + (scType === 'twinscrew' ? Math.sin(3 * this.scPh) * 0.2 : 0)) * 0.3 + f.sc.run(r.bi()) * 0.5;
        sc *= scLevel;
      }
      sc *= OUT; oS[0][i] = sc; oS[1][i] = sc;
      // ---- TRANSMISSION ----
      let tr = 0;
      if (trWhine > 0) {
        const fw = rpmE / 60 * teeth;
        this.trPh += fw * invSr * TAU; if (this.trPh > TAU) this.trPh -= TAU;
        this.trPh2 += fw / Math.max(0.4, gr) * 0.61 * invSr * TAU; if (this.trPh2 > TAU) this.trPh2 -= TAU;
        tr = (Math.sin(this.trPh) * 0.6 + Math.sin(this.trPh2) * 0.4 + (straightCut ? Math.sin(2 * this.trPh) * 0.25 : 0)) * trWhine * 0.12;
      }
      if (this.clunk > 1e-4) {
        this.clPh += 70 * invSr * TAU;
        tr += (Math.sin(this.clPh) * 0.6 + f.clunkLP.run(r.bi()) * 0.8) * this.clunk * 0.5;
        this.clunk *= clunkMul;
      }
      tr *= OUT; oR[0][i] = tr; oR[1][i] = tr;
      // ---- POPS / BACKFIRE ----
      let pl = 0, pk = 0, side = 0;
      for (let k = 0; k < bursts.length; k++) {
        const b = bursts[k];
        if (!b.active) continue;
        if (b.delay > 0) { b.delay--; continue; }
        const tt = b.t++;
        if (tt > b.len) { b.active = false; continue; }
        // pressure pulse: one positive half-sine, then a slower negative recovery (no DC, no pitch)
        const D = b.D;
        const lo = tt < D ? Math.sin(Math.PI * tt / D) : tt < 3 * D ? -0.5 * Math.sin(Math.PI * (tt - D) / (2 * D)) : 0;
        const ck = r.bi() * b.crack; b.crack *= b.cm;
        pl += lo * b.low * b.amp; pk += ck * b.amp; side += (Math.abs(lo) + Math.abs(ck)) * b.amp * b.side;
      }
      let pop = 0;
      if (pl !== 0 || pk !== 0 || this.popRing > 1e-5) {
        const xP = f.popLow.run(pl) * 1.1 + f.popBP.run(pk) * 1.3 + f.bangLP.run(pk) * 0.45;
        let yP = this.combP.run(xP, this.dA, this.popFb, this.lpc) * this.combNorm;
        yP = f.popMuf.run(yP);
        pop = f.popHP.run(Math.tanh(yP * 2.4)) * 0.62;
        this.popRing = Math.abs(yP) > 1e-5 ? 1 : this.popRing * 0.999;
      }
      const ps = clamp(side, -0.6, 0.6);
      oP[0][i] = pop * (1 - ps * 0.5) * OUT; oP[1][i] = pop * (1 + ps * 0.5) * OUT;
      // ---- CHASSIS: accessories (alternator, injectors, timing chain, fuel pump, belt) + panel rattle ----
      let ch = 0;
      if (accInj > 0) { ch += f.inj.run(r.bi() * this.injEnv) * accInj * 0.5; }
      this.injEnv *= injMul;
      if (altLvl > 0) { this.altPh += altF * invSr * TAU; if (this.altPh > TAU) this.altPh -= TAU; ch += (Math.sin(this.altPh) + 0.3 * Math.sin(2 * this.altPh)) * altLvl; }
      if (chainLvl > 0) { this.chPh += chainF * invSr * TAU; if (this.chPh > TAU) this.chPh -= TAU; ch += f.chain.run(r.bi()) * chainLvl * (0.65 + 0.35 * Math.sin(this.chPh)); }
      if (pumpLvl > 0) {
        this.fpPh += 148 * invSr * TAU; if (this.fpPh > TAU) this.fpPh -= TAU;
        const sp = Math.sin(this.fpPh); ch += (sp + 0.45 * sp * sp * sp - 0.2 * Math.sin(3 * this.fpPh)) * pumpLvl * 0.6 + f.pump.run(r.bi()) * pumpLvl * 1.2;
      }
      if (this.beltEnv > 1e-4) {
        this.beltFm += (r.bi() * 0.5 - this.beltFm) * 0.002;
        this.beltPh += 2300 * (1 + 0.1 * this.beltFm) * invSr * TAU; if (this.beltPh > TAU) this.beltPh -= TAU;
        ch += (Math.sin(this.beltPh) * 0.7 + f.belt.run(r.bi()) * 0.6) * this.beltEnv * 0.25;
      }
      if (this.rattleKick > 0) { this.rattleEnv = Math.max(this.rattleEnv, this.rattleKick); this.rattleKick = 0; }
      if (this.rattleEnv > 1e-4) { // buzzy panel / trim rattle: clipped band-limited noise
        const rn = f.rattle.run(r.bi()) * this.rattleEnv;
        ch += f.rattle2.run(Math.tanh(rn * 9)) * 0.2 * this.rattleEnv;
        this.rattleEnv *= rattleMul;
      }
      ch *= OUT;
      if (oC) { oC[0][i] = ch; oC[1][i] = ch; }
    }
    this.frame += N;
    this.status.rpm = rpmE; this.status.boost = this.boost; this.status.t = t; this.status.lim = limActive; this.status.thr = this.thrS;
  }
}

if (typeof registerProcessor === 'function') {
  class EngineSynthProcessor extends AudioWorkletProcessor {
    static get parameterDescriptors() {
      return [
        { name: 'rpm', defaultValue: 800, minValue: 0, maxValue: 30000, automationRate: 'k-rate' },
        { name: 'throttle', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      ];
    }
    constructor(options) {
      super();
      const o = (options && options.processorOptions) || {};
      this.dsp = new EngineDSP(sampleRate, o);
      this.report = !!o.report; this.cnt = 0; this.alive = true;
      this.port.onmessage = (e) => {
        const m = e.data || {};
        if (m.type === 'params') this.dsp.setParams(m.params);
        else if (m.type === 'trigger') this.dsp.trigger(m.name, m.value);
        else if (m.type === 'gear') this.dsp.gear = m.value | 0;
        else if (m.type === 'kill') this.alive = false;
      };
    }
    process(inputs, outputs, parameters) {
      const N = outputs[0][0].length;
      this.dsp.render(outputs, N, parameters.rpm, parameters.throttle);
      if (this.report && (this.cnt += N) >= 1024) { this.cnt = 0; this.port.postMessage({ type: 'status', ...this.dsp.status }); }
      return this.alive;
    }
  }
  registerProcessor('engine-synth', EngineSynthProcessor);
}

if (typeof module !== 'undefined' && module.exports) module.exports = { EngineDSP, STEMS, curve };
