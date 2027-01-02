/**
 * AmbientSoundscape — voz procedural do MUNDO do Classic Racing (paisagem sonora).
 *
 * Módulo autocontido (zero imports, zero assets externos, zero alocações por frame).
 * Todo o grafo (buffers de ruído, biquads, LFOs, panners) é construído uma única vez
 * no construtor; update() só faz matemática escalar e agenda AudioParams (a ~14 Hz).
 *
 * Camadas (cada uma com bus próprio → panner → master interno → destination):
 *   waves  — mar/ondas: ruído marrom (corpo grave), rosa (lavagem) e branco (espuma),
 *            com LFOs lentos de swell; volume/brilho crescem perto da baía/canal/píer/ponte.
 *   wind   — vento ambiente: ruído rosa em banda 150-600 Hz + corpo grave + assobio fino
 *            (bandpass estreito ~1.2-2.5 kHz); rajadas por LFOs; cresce com velocidade/altitude.
 *   birds  — pássaros/gaivotas de dia: 3 vozes osciladoras persistentes com envelopes de
 *            chirp agendados (sem alocar nós por evento); mais fortes perto da água; somem à noite.
 *   night  — grilos/sapos à noite: trilos AM de ruído em bandpass estreito (~3.7-5.3 kHz)
 *            + sapos (bandpass ~480 Hz pulsado); mistura dia/noite por nightFactor suave.
 *   diner  — Diner Clássico (-22,-78): zumbido de neon (120 Hz saw + 60 Hz square + harmônicos,
 *            flicker) + rádio abafado procedural (baixo/melodia/acorde pentatônico em lowpass 750 Hz).
 *   crowd  — arquibancadas (18.5,22) e (-23.5,12): murmúrio de multidão = ruído rosa através de
 *            formantes (bandpass 520/1120/2150/3000 Hz) com AM lento + "flap" de bandeiras/toldos;
 *            explosão de torcida (ruído branco em banda 900 Hz com envelope) ao passar na reta
 *            perto do pórtico (0,24), com cooldown.
 *   horn   — corno de névoa de navio ao longe (88 + 132 Hz, lowpass 320 Hz), ocasional, só perto da água.
 *
 * Uso:
 *   const amb = new AmbientSoundscape(ctx, destinationNode);
 *   // a cada frame (depois do resto do áudio):
 *   amb.update(dt, listener, speedMs, nightFactor?);
 *   // encerrar:
 *   amb.dispose();
 *
 * listener é compatível estruturalmente com AudioListenerState do soundEngine.
 * nightFactor é opcional: se omitido usa override (setNightOverride) → global
 * __classicRacingNightFactor → relógio do jogo estimado (inicia 17:30, 1 h = 60 s reais,
 * mesma curva de computeNightFactor de dayNightSky).
 */

export interface AmbientListener {
  posX: number;
  posY: number;
  posZ: number;
  fwdX: number;
  fwdY: number;
  fwdZ: number;
  vx?: number;
  vy?: number;
  vz?: number;
}

export type AmbientLayerName = 'waves' | 'wind' | 'birds' | 'night' | 'diner' | 'crowd' | 'horn';

export interface AmbientOptions {
  /** Se definido, apenas esta camada soa (usado nos testes offline). */
  solo?: AmbientLayerName | null;
  /** Força o fator noite (0 = dia, 1 = noite) em vez de estimar. */
  nightOverride?: number | null;
  /** Semente determinística para ruídos/eventos. */
  seed?: number;
}

export interface AmbientLayerDebug {
  gain: number;
  weight: number;
}

export interface AmbientDebugState {
  time: number;
  nightFactor: number;
  rms: number;
  peak: number;
  weights: { water: number; diner: number; crowd: number; cheer: number };
  layers: Record<AmbientLayerName, AmbientLayerDebug>;
  events: { birds: number; cheers: number; horns: number };
  radioStep: number;
}

// ---------------------------------------------------------------------------
// Constantes / utilidades
// ---------------------------------------------------------------------------

const NOISE_RMS = 0.25;

/** Pontos de interesse do cenário (worldMap.ts / mapLayout.ts). */
const BAY = { x: 505, z: -140 };
const DINER = { x: -21, z: -78 };
const GRANDSTAND_A = { x: 18.5, z: 22 };
const GRANDSTAND_B = { x: -23.5, z: 12 };
const GANTRY = { x: 0, z: 24 };

/** Ganhos de calibração por camada (multiplicam o bus da camada). */
const CAL = {
  master: 0.9,
  waves: 0.30,
  wind: 0.16,
  birds: 0.20,
  night: 0.42,
  diner: 0.16,
  crowd: 0.30,
  horn: 0.12,
};

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clampSigned(v: number): number {
  return v < -1 ? -1 : v > 1 ? 1 : v;
}

function smooth01(t: number): number {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

/** 0 em a, 1 em b, suavizado. */
function smoothRange(a: number, b: number, v: number): number {
  return smooth01((v - a) / (b - a));
}

/** Mesma curva de dayNightSky.computeNightFactor (sem importar Babylon). */
export function nightFactorForHour(hour: number): number {
  const h = ((hour % 24) + 24) % 24;
  if (h >= 19.55 || h <= 5.25) return 1.0;
  if (h >= 6.6 && h <= 18.15) return 0.0;
  if (h > 18.15 && h < 19.55) return smooth01((h - 18.15) / 1.4);
  return 1.0 - smooth01((h - 5.25) / 1.35);
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type NoiseKind = 'white' | 'pink' | 'brown';

/**
 * Gera um loop de ruído procedural normalizado (RMS = NOISE_RMS) com cauda
 * cruzada com o início para loop contínuo (sem clique/estalo no ponto de loop).
 */
function createNoiseBuffer(
  ctx: BaseAudioContext,
  seconds: number,
  kind: NoiseKind,
  seed: number,
): AudioBuffer {
  const sr = ctx.sampleRate;
  const length = Math.max(256, Math.floor(sr * seconds));
  const buf = ctx.createBuffer(1, length, sr);
  const data = buf.getChannelData(0);
  const rnd = mulberry32(seed);

  if (kind === 'white') {
    for (let i = 0; i < length; i++) data[i] = rnd() * 2 - 1;
  } else if (kind === 'pink') {
    // Paul Kellet filter (economia de código; bom espectro rosa)
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < length; i++) {
      const w = rnd() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856;
      b4 = 0.55 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.016898;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
    }
  } else {
    let last = 0;
    for (let i = 0; i < length; i++) {
      const w = rnd() * 2 - 1;
      last = (last + 0.02 * w) / 1.02;
      data[i] = last * 3.5;
    }
  }

  // Remove DC
  let mean = 0;
  for (let i = 0; i < length; i++) mean += data[i];
  mean /= length;
  for (let i = 0; i < length; i++) data[i] -= mean;

  // Normaliza RMS
  let sumSq = 0;
  for (let i = 0; i < length; i++) sumSq += data[i] * data[i];
  const rms = Math.sqrt(sumSq / length) || 1;
  const scale = NOISE_RMS / rms;
  for (let i = 0; i < length; i++) data[i] *= scale;

  // Crossfade da cauda com a cabeça → loop contínuo
  const fade = Math.min(Math.floor(sr * 0.09), Math.floor(length / 4));
  if (fade > 8) {
    const head = new Float32Array(fade);
    for (let i = 0; i < fade; i++) head[i] = data[i];
    for (let i = 0; i < fade; i++) {
      const s = smooth01(i / fade);
      data[length - fade + i] = data[length - fade + i] * (1 - s) + head[i] * s;
    }
  }

  return buf;
}

interface BirdVoice {
  osc: OscillatorNode;
  gain: GainNode;
  freeAt: number;
}

// ---------------------------------------------------------------------------
// AmbientSoundscape
// ---------------------------------------------------------------------------

export class AmbientSoundscape {
  readonly ctx: BaseAudioContext;
  private readonly out: GainNode;
  private readonly analyser: AnalyserNode | null = null;
  private readonly analyserBuf: Float32Array<ArrayBuffer> | null = null;
  private readonly sources: AudioBufferSourceNode[] = [];
  private readonly oscillators: OscillatorNode[] = [];
  private disposed = false;

  private solo: AmbientLayerName | null;
  private nightOverride: number | null;
  private readonly rng: () => number;
  private readonly startAt: number;
  private readonly startedAtMs: number;

  private readonly noiseWhite: AudioBuffer;
  private readonly noisePink: AudioBuffer;
  private readonly noiseBrown: AudioBuffer;

  // Listener (último estado válido)
  private lx = 0;
  private ly = 2;
  private lz = 0;
  private fx = 0;
  private fy = 0;
  private fz = 1;
  private nightSm = 0;

  // Buses + panners de camada
  private wavesBus!: GainNode;
  private wavesPan!: StereoPannerNode;
  private windBus!: GainNode;
  private birdsBus!: GainNode;
  private birdsPan!: StereoPannerNode;
  private nightBus!: GainNode;
  private nightPan!: StereoPannerNode;
  private dinerBus!: GainNode;
  private dinerPan!: StereoPannerNode;
  private crowdBus!: GainNode;
  private crowdPan!: StereoPannerNode;
  private hornBus!: GainNode;
  private hornPan!: StereoPannerNode;

  // Waves (params dinâmicos)
  private waveLowpass!: BiquadFilterNode;
  private waveFoamFilter!: BiquadFilterNode;
  private waveWashFilter!: BiquadFilterNode;

  // Wind
  private windBand!: BiquadFilterNode;
  private windWhistleFilter!: BiquadFilterNode;
  private windWhistleGain!: GainNode;

  // Birds
  private readonly birdVoices: BirdVoice[] = [];
  private birdVoiceIdx = 0;
  private nextBirdAt = 0;
  private birdCount = 0;

  // Night (frogs level)
  private frogGain!: GainNode;

  // Diner
  private neonMix!: GainNode;
  private radioLead!: OscillatorNode;
  private radioBass!: OscillatorNode;
  private radioChord!: OscillatorNode;
  private radioLeadGain!: GainNode;
  private nextRadioAt = 0;
  private radioStep = 0;

  // Crowd
  private murmurMix!: GainNode;
  private cheerGain!: GainNode;
  private nextCheerAllowedAt = 0;
  private cheerTimer = 0;
  private cheerCount = 0;
  private flapLevel!: GainNode;

  // Horn
  private hornGain!: GainNode;
  private hornOscA!: OscillatorNode;
  private hornOscB!: OscillatorNode;
  private nextHornAt = 0;
  private hornCount = 0;

  // Debug / pacing
  private lastParamAt = -1;
  private lastUiAt = -1;
  private lastUpdateAt = -1;
  private rmsNow = 0;
  private peakNow = 0;
  private dbgWater = 0;
  private dbgDiner = 0;
  private dbgCrowd = 0;
  private dbgCheer = 0;
  private debugCtl: Record<string, unknown> | null = null;

  constructor(ctx: BaseAudioContext, destination: AudioNode, options: AmbientOptions = {}) {
    this.ctx = ctx;
    this.solo = options.solo ?? null;
    this.nightOverride =
      options.nightOverride !== undefined && options.nightOverride !== null
        ? clamp01(options.nightOverride)
        : null;
    const seed = (options.seed ?? 0x51f15e) >>> 0;
    this.rng = mulberry32(seed ^ 0x9e3779b9);
    this.startAt = ctx.currentTime;
    this.startedAtMs = typeof performance !== 'undefined' ? performance.now() : Date.now();

    this.noiseWhite = createNoiseBuffer(ctx, 3.1, 'white', seed + 11);
    this.noisePink = createNoiseBuffer(ctx, 4.3, 'pink', seed + 23);
    this.noiseBrown = createNoiseBuffer(ctx, 5.9, 'brown', seed + 37);

    this.out = ctx.createGain();
    this.out.gain.value = CAL.master;
    this.out.connect(destination);

    let analyser: AnalyserNode | null = null;
    let analyserBuf: Float32Array<ArrayBuffer> | null = null;
    try {
      analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0;
      this.out.connect(analyser);
      analyserBuf = new Float32Array(analyser.fftSize);
    } catch {
      analyser = null;
      analyserBuf = null;
    }
    this.analyser = analyser;
    this.analyserBuf = analyserBuf;

    this.buildWaves();
    this.buildWind();
    this.buildBirds();
    this.buildNight();
    this.buildDiner();
    this.buildCrowd();
    this.buildHorn();

    this.nextBirdAt = this.startAt + 0.35 + this.rng() * 0.6;
    this.nextHornAt = this.startAt + 4.5 + this.rng() * 3.0;
    this.installDebugHooks();
  }

  // -------------------------------------------------------------------------
  // Helpers de construção de grafo
  // -------------------------------------------------------------------------

  private mkGain(value: number): GainNode {
    const g = this.ctx.createGain();
    g.gain.value = value;
    return g;
  }

  private mkPan(value: number): StereoPannerNode {
    const p = this.ctx.createStereoPanner();
    p.pan.value = value;
    return p;
  }

  private mkFilter(type: BiquadFilterType, frequency: number, q: number): BiquadFilterNode {
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = frequency;
    f.Q.value = q;
    return f;
  }

  private mkLoop(buffer: AudioBuffer): AudioBufferSourceNode {
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.playbackRate.value = 1;
    src.start(this.startAt);
    this.sources.push(src);
    return src;
  }

  private mkOsc(type: OscillatorType, frequency: number): OscillatorNode {
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = frequency;
    osc.start(this.startAt);
    this.oscillators.push(osc);
    return osc;
  }

  /** LFO senoidal aditivo sobre um AudioParam (modulação em torno do valor intrínseco). */
  private mkLfo(param: AudioParam, freq: number, depth: number): OscillatorNode {
    const osc = this.mkOsc('sine', freq);
    const g = this.mkGain(depth);
    osc.connect(g);
    g.connect(param);
    return osc;
  }

  // -------------------------------------------------------------------------
  // Camada 1 — MAR / ONDAS
  // -------------------------------------------------------------------------

  private buildWaves(): void {
    this.wavesBus = this.mkGain(0);
    this.wavesPan = this.mkPan(0.5);
    this.wavesBus.connect(this.wavesPan);
    this.wavesPan.connect(this.out);

    // Corpo grave das ondas (ruído marrom em lowpass; swell bem lento)
    const body = this.mkLoop(this.noiseBrown);
    const lp = this.mkFilter('lowpass', 300, 0.45);
    const gBody = this.mkGain(0.62);
    body.connect(lp);
    lp.connect(gBody);
    gBody.connect(this.wavesBus);
    this.waveLowpass = lp;
    this.mkLfo(gBody.gain, 0.083, 0.30);
    this.mkLfo(gBody.gain, 0.039, 0.22);
    this.mkLfo(gBody.gain, 0.151, 0.07);

    // Lavagem/água correndo na areia (ruído rosa em banda média)
    const wash = this.mkLoop(this.noisePink);
    const bpWash = this.mkFilter('bandpass', 640, 0.55);
    const gWash = this.mkGain(0.22);
    wash.connect(bpWash);
    bpWash.connect(gWash);
    gWash.connect(this.wavesBus);
    this.waveWashFilter = bpWash;
    this.mkLfo(gWash.gain, 0.083, 0.13);
    this.mkLfo(gWash.gain, 0.197, 0.085);

    // Espuma/arrebento (ruído branco em banda alta; crestas acompanham o swell)
    const foam = this.mkLoop(this.noiseWhite);
    const bpFoam = this.mkFilter('bandpass', 2400, 0.55);
    const gFoam = this.mkGain(0.13);
    foam.connect(bpFoam);
    bpFoam.connect(gFoam);
    gFoam.connect(this.wavesBus);
    this.waveFoamFilter = bpFoam;
    this.mkLfo(gFoam.gain, 0.083, 0.105);
    this.mkLfo(gFoam.gain, 0.166, 0.035);
  }

  // -------------------------------------------------------------------------
  // Camada 2 — VENTO AMBIENTE
  // -------------------------------------------------------------------------

  private buildWind(): void {
    this.windBus = this.mkGain(0);
    this.windBus.connect(this.out);

    // Banda principal 150-600 Hz (ruído rosa em bandpass ~330 Hz)
    const src = this.mkLoop(this.noisePink);
    const bp = this.mkFilter('bandpass', 330, 0.5);
    const g = this.mkGain(0.7);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.windBus);
    this.windBand = bp;
    this.mkLfo(g.gain, 0.057, 0.42);
    this.mkLfo(g.gain, 0.131, 0.2);
    this.mkLfo(g.gain, 0.023, 0.14);

    // Corpo grave (ruído marrom)
    const low = this.mkLoop(this.noiseBrown);
    const lp = this.mkFilter('lowpass', 170, 0.5);
    const gLow = this.mkGain(0.6);
    low.connect(lp);
    lp.connect(gLow);
    gLow.connect(this.windBus);
    this.mkLfo(gLow.gain, 0.057, 0.3);
    this.mkLfo(gLow.gain, 0.091, 0.12);

    // Assobio fino (bandpass estreito em ruído branco; o ganho-base é ajustado no update)
    const wsrc = this.mkLoop(this.noiseWhite);
    const bpW = this.mkFilter('bandpass', 1400, 9);
    const gW = this.mkGain(0.05);
    wsrc.connect(bpW);
    bpW.connect(gW);
    gW.connect(this.windBus);
    this.windWhistleFilter = bpW;
    this.windWhistleGain = gW;
    this.mkLfo(gW.gain, 0.057, 0.03);
  }

  // -------------------------------------------------------------------------
  // Camada 3a — PÁSSAROS / GAIVOTAS (dia)
  // -------------------------------------------------------------------------

  private buildBirds(): void {
    this.birdsBus = this.mkGain(0);
    this.birdsPan = this.mkPan(0);
    this.birdsBus.connect(this.birdsPan);
    this.birdsPan.connect(this.out);

    for (let i = 0; i < 3; i++) {
      const osc = this.mkOsc('sine', 2600);
      const gain = this.mkGain(0.0001);
      osc.connect(gain);
      gain.connect(this.birdsBus);
      this.birdVoices.push({ osc, gain, freeAt: this.startAt });
    }
  }

  // -------------------------------------------------------------------------
  // Camada 3b — GRILOS / SAPOS (noite)
  // -------------------------------------------------------------------------

  private buildNight(): void {
    this.nightBus = this.mkGain(0);
    this.nightPan = this.mkPan(0);
    this.nightBus.connect(this.nightPan);
    this.nightPan.connect(this.out);

    // Trilos contínuos: ruído branco em bandpass estreito, AM em ~27-41 Hz
    const trills: Array<{ freq: number; q: number; am: number; gain: number; depth: number }> = [
      { freq: 4300, q: 13, am: 27, gain: 0.55, depth: 0.52 },
      { freq: 5300, q: 15, am: 34, gain: 0.32, depth: 0.3 },
      { freq: 3700, q: 11, am: 41, gain: 0.2, depth: 0.19 },
    ];
    for (const t of trills) {
      const src = this.mkLoop(this.noiseWhite);
      const bp = this.mkFilter('bandpass', t.freq, t.q);
      const g = this.mkGain(t.gain);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.nightBus);
      this.mkLfo(g.gain, t.am, t.depth);
    }

    // Sapos: ruído rosa em bandpass ~480 Hz pulsado a ~3 Hz; nível cresce perto da água
    const fsrc = this.mkLoop(this.noisePink);
    const fbp = this.mkFilter('bandpass', 480, 2.4);
    const fmod = this.mkGain(0.5);
    this.frogGain = this.mkGain(0.4);
    fsrc.connect(fbp);
    fbp.connect(fmod);
    fmod.connect(this.frogGain);
    this.frogGain.connect(this.nightBus);
    this.mkLfo(fmod.gain, 3.1, 0.4);
    this.mkLfo(fmod.gain, 0.43, 0.1);
  }

  // -------------------------------------------------------------------------
  // Camada 4 — DINER / NEON / RÁDIO ABAFADO
  // -------------------------------------------------------------------------

  private buildDiner(): void {
    this.dinerBus = this.mkGain(0);
    this.dinerPan = this.mkPan(0);
    this.dinerBus.connect(this.dinerPan);
    this.dinerPan.connect(this.out);

    // Neon: 120 Hz sawtooth (harmônicos) + 60 Hz square (hum grave) com flicker
    this.neonMix = this.mkGain(0.85);
    const osc120 = this.mkOsc('sawtooth', 120);
    const hp = this.mkFilter('highpass', 520, 0.7);
    const gA = this.mkGain(0.3);
    osc120.connect(hp);
    hp.connect(gA);
    gA.connect(this.neonMix);

    const osc60 = this.mkOsc('square', 60);
    const lp = this.mkFilter('lowpass', 260, 0.7);
    const gB = this.mkGain(0.2);
    osc60.connect(lp);
    lp.connect(gB);
    gB.connect(this.neonMix);

    this.mkLfo(this.neonMix.gain, 0.43, 0.09);
    this.mkLfo(this.neonMix.gain, 9.3, 0.04);
    this.neonMix.connect(this.dinerBus);

    // Rádio abafado: lowpass 750 + highpass 150 (som "dentro do diner")
    const radioLp = this.mkFilter('lowpass', 750, 0.6);
    const radioHp = this.mkFilter('highpass', 150, 0.5);
    const radioMix = this.mkGain(0.55);
    radioLp.connect(radioHp);
    radioHp.connect(radioMix);
    radioMix.connect(this.dinerBus);

    this.radioLead = this.mkOsc('triangle', 440);
    this.radioLeadGain = this.mkGain(0.1);
    this.radioLead.connect(this.radioLeadGain);
    this.radioLeadGain.connect(radioLp);

    this.radioBass = this.mkOsc('sine', 110);
    const bassGain = this.mkGain(0.34);
    this.radioBass.connect(bassGain);
    bassGain.connect(radioLp);

    this.radioChord = this.mkOsc('triangle', 146.83);
    const chordGain = this.mkGain(0.06);
    this.radioChord.connect(chordGain);
    chordGain.connect(radioLp);
    this.mkLfo(chordGain.gain, 0.17, 0.04);
  }

  // -------------------------------------------------------------------------
  // Camada 5 — ARQUIBANCADAS / PÚBLICO
  // -------------------------------------------------------------------------

  private buildCrowd(): void {
    this.crowdBus = this.mkGain(0);
    this.crowdPan = this.mkPan(0);
    this.crowdBus.connect(this.crowdPan);
    this.crowdPan.connect(this.out);

    // Murmúrio: ruído rosa através de formantes (vozes grosseiras via formant synthesis)
    const fmts: Array<{ src: AudioBuffer; freq: number; q: number; gain: number }> = [
      { src: this.noisePink, freq: 520, q: 0.8, gain: 0.55 },
      { src: this.noisePink, freq: 1120, q: 1.8, gain: 0.3 },
      { src: this.noisePink, freq: 2150, q: 2.4, gain: 0.13 },
      { src: this.noiseWhite, freq: 3000, q: 2.8, gain: 0.055 },
    ];
    this.murmurMix = this.mkGain(0.7);
    for (const f of fmts) {
      const s = this.mkLoop(f.src);
      const bp = this.mkFilter('bandpass', f.freq, f.q);
      const g = this.mkGain(f.gain);
      s.connect(bp);
      bp.connect(g);
      g.connect(this.murmurMix);
    }
    this.mkLfo(this.murmurMix.gain, 2.7, 0.16);
    this.mkLfo(this.murmurMix.gain, 4.3, 0.09);
    this.mkLfo(this.murmurMix.gain, 0.27, 0.16);
    this.murmurMix.connect(this.crowdBus);

    // Flap de bandeiras/toldos: ruído branco em banda estreita com tremolo lento
    const flapSrc = this.mkLoop(this.noiseWhite);
    const flapBp = this.mkFilter('bandpass', 950, 3.5);
    const flapMod = this.mkGain(0.5);
    this.flapLevel = this.mkGain(0.09);
    flapSrc.connect(flapBp);
    flapBp.connect(flapMod);
    flapMod.connect(this.flapLevel);
    this.flapLevel.connect(this.crowdBus);
    this.mkLfo(flapMod.gain, 0.83, 0.42);
    this.mkLfo(flapMod.gain, 2.1, 0.08);

    // Torcida (cheer): rugido de multidão em banda 400-2000 Hz, envelope por evento
    const cheerSrc = this.mkLoop(this.noiseWhite);
    const cheerHp = this.mkFilter('highpass', 320, 0.6);
    const cheerBp = this.mkFilter('bandpass', 920, 0.5);
    this.cheerGain = this.mkGain(0.0001);
    cheerSrc.connect(cheerHp);
    cheerHp.connect(cheerBp);
    const cheerDrive = this.mkGain(4.0);
    cheerBp.connect(cheerDrive);
    cheerDrive.connect(this.cheerGain);
    this.cheerGain.connect(this.crowdBus);
  }

  // -------------------------------------------------------------------------
  // Camada 6 — CORNO DE NÉVOA (navio ao longe)
  // -------------------------------------------------------------------------

  private buildHorn(): void {
    this.hornBus = this.mkGain(0);
    this.hornPan = this.mkPan(0);
    this.hornBus.connect(this.hornPan);
    this.hornPan.connect(this.out);

    this.hornOscA = this.mkOsc('sawtooth', 88);
    this.hornOscB = this.mkOsc('triangle', 132);
    const gA = this.mkGain(0.5);
    const gB = this.mkGain(0.35);
    const lp = this.mkFilter('lowpass', 320, 0.6);
    this.hornGain = this.mkGain(0.0001);
    this.hornOscA.connect(gA);
    this.hornOscB.connect(gB);
    gA.connect(lp);
    gB.connect(lp);
    lp.connect(this.hornGain);
    this.hornGain.connect(this.hornBus);
  }

  // -------------------------------------------------------------------------
  // API pública
  // -------------------------------------------------------------------------

  public setSolo(layer: AmbientLayerName | null): void {
    this.solo = layer;
  }

  public setNightOverride(v: number | null): void {
    this.nightOverride = v === null || !Number.isFinite(v) ? null : clamp01(v);
  }

  /**
   * Atualiza a paisagem sonora. Chamar uma vez por frame (depois do áudio do carro).
   * @param dt segundos desde o último frame
   * @param listener posição/direção da câmera (opcional; mantém o último válido)
   * @param speedMs velocidade do carro em m/s (opcional)
   * @param nightFactor 0..1 (opcional; se omitido usa override/estimativa)
   */
  public update(
    dt: number,
    listener?: AmbientListener | null,
    speedMs = 0,
    nightFactor?: number,
  ): void {
    if (this.disposed) return;
    const now = this.ctx.currentTime;
    const step = Number.isFinite(dt) ? Math.min(0.1, Math.max(0.001, dt)) : 0.016;
    // Transições lentas (dia/noite, hold da torcida) seguem o relógio do áudio, não o dt
    // limitado do engine — assim continuam corretas mesmo com FPS baixo.
    const sinceLast = this.lastUpdateAt >= 0 ? now - this.lastUpdateAt : step;
    const wallDt = sinceLast > 0.001 && sinceLast < 1.5 ? sinceLast : step;
    this.lastUpdateAt = now;

    if (listener) {
      if (Number.isFinite(listener.posX)) this.lx = listener.posX;
      if (Number.isFinite(listener.posY)) this.ly = listener.posY;
      if (Number.isFinite(listener.posZ)) this.lz = listener.posZ;
      if (
        Number.isFinite(listener.fwdX) &&
        Number.isFinite(listener.fwdZ) &&
        (listener.fwdX !== 0 || listener.fwdZ !== 0)
      ) {
        this.fx = listener.fwdX;
        this.fz = listener.fwdZ;
      }
    }

    // Vetor "direita" da câmera (fwd × up) para o pan simples
    let rx = -this.fz;
    let rz = this.fx;
    const rLen = Math.hypot(rx, rz);
    if (rLen < 1e-4) {
      rx = 1;
      rz = 0;
    } else {
      rx /= rLen;
      rz /= rLen;
    }

    const lx = this.lx;
    const lz = this.lz;
    const speed = Number.isFinite(speedMs) ? Math.min(95, Math.abs(speedMs)) : 0;
    const speedNorm = clamp01(speed / 55);
    const altNorm = clamp01((this.ly - 3.5) / 26);

    // ---------- dia/noite (suavizado) ----------
    const rawNight = this.resolveNight(nightFactor);
    this.nightSm += (rawNight - this.nightSm) * (1 - Math.exp(-wallDt * 1.4));
    const nightAmt = clamp01(this.nightSm);
    const dayAmt = 1 - nightAmt;

    // ---------- pesos espaciais ----------
    const bayD = Math.hypot(lx - BAY.x, lz - BAY.z);
    const wBay = 1 - smoothRange(110, 540, bayD);
    const wChan =
      smoothRange(360, 410, lx) *
      smoothRange(-225, -192, lz) *
      (1 - smoothRange(-88, -55, lz));
    const pierD = Math.hypot(lx - 430, lz + 140);
    const wPier = 1 - smoothRange(35, 105, pierD);
    const waterRaw = Math.max(wBay, wChan * 0.95, wPier * 0.9);
    const water = Math.max(waterRaw, 0.07);

    const dinerD = Math.hypot(lx - DINER.x, lz - DINER.z);
    const dinerW = 1 - smoothRange(14, 95, dinerD);

    const gsAD = Math.hypot(lx - GRANDSTAND_A.x, lz - GRANDSTAND_A.z);
    const gsBD = Math.hypot(lx - GRANDSTAND_B.x, lz - GRANDSTAND_B.z);
    const wA = 1 - smoothRange(14, 75, gsAD);
    const wB = 1 - smoothRange(14, 75, gsBD);
    const crowdW = Math.max(wA, wB);

    // Torcida ao passar na reta principal perto do pórtico
    if (this.cheerTimer > 0) this.cheerTimer = Math.max(0, this.cheerTimer - wallDt);
    if (
      this.cheerTimer <= 0 &&
      now >= this.nextCheerAllowedAt &&
      crowdW > 0.35 &&
      speed > 8 &&
      Math.hypot(lx - GANTRY.x, lz - GANTRY.z) < 58
    ) {
      this.triggerCheer(now);
    }
    const cheerPresence = smooth01(clamp01(this.cheerTimer / 1.6));

    // ---------- eventos (agendam envelopes nos nós persistentes) ----------
    if (now >= this.nextBirdAt) {
      this.nextBirdAt = now + 0.9 + this.rng() * 2.8;
      if (dayAmt > 0.12) {
        const v = this.birdVoices[this.birdVoiceIdx++ % this.birdVoices.length];
        if (now >= v.freeAt) this.triggerChirp(v, now);
      }
    }

    if (dinerW > 0.02 && now >= this.nextRadioAt) {
      this.nextRadioAt = now + 0.34;
      this.stepRadio(now);
    }

    if (now >= this.nextHornAt) {
      this.nextHornAt = now + 26 + this.rng() * 26;
      if (water > 0.22) this.triggerHorn(now);
    }

    // ---------- atualização dos AudioParams (throttle ~14 Hz) ----------
    if (this.lastParamAt < 0 || now - this.lastParamAt >= 0.07) {
      this.lastParamAt = now;
      const solo = this.solo;

      if (solo === null || solo === 'waves') {
        this.setParam(this.wavesBus.gain, CAL.waves * water, now, 0.45);
      } else {
        this.setParam(this.wavesBus.gain, 0, now, 0.15);
      }
      this.setParam(this.waveLowpass.frequency, 210 + 1000 * water, now, 0.5);
      this.setParam(this.waveFoamFilter.frequency, 1700 + 1500 * water, now, 0.5);
      this.setParam(this.waveWashFilter.frequency, 520 + 420 * water, now, 0.5);
      this.wavesPan.pan.setTargetAtTime(
        this.panToward(BAY.x, BAY.z, rx, rz, 0.85),
        now,
        0.3,
      );

      const windLvl = 0.55 + 0.45 * speedNorm + 0.3 * altNorm;
      this.setParam(
        this.windBus.gain,
        solo === null || solo === 'wind' ? CAL.wind * windLvl : 0,
        now,
        0.3,
      );
      this.setParam(this.windBand.frequency, 300 + 140 * speedNorm + 120 * altNorm, now, 0.4);
      this.setParam(
        this.windWhistleFilter.frequency,
        1250 + 550 * speedNorm + 700 * altNorm,
        now,
        0.4,
      );
      this.setParam(
        this.windWhistleGain.gain,
        0.03 + 0.09 * speedNorm + 0.05 * altNorm,
        now,
        0.4,
      );

      this.setParam(
        this.birdsBus.gain,
        solo === null || solo === 'birds' ? CAL.birds * dayAmt * (0.5 + 0.6 * water) : 0,
        now,
        0.6,
      );
      this.birdsPan.pan.setTargetAtTime(this.panToward(BAY.x, BAY.z, rx, rz, 0.6), now, 0.4);

      this.setParam(
        this.nightBus.gain,
        solo === null || solo === 'night' ? CAL.night * nightAmt : 0,
        now,
        0.8,
      );
      this.setParam(this.frogGain.gain, 0.18 + 0.82 * water, now, 1.0);

      this.setParam(
        this.dinerBus.gain,
        solo === null || solo === 'diner' ? CAL.diner * dinerW : 0,
        now,
        0.4,
      );
      this.dinerPan.pan.setTargetAtTime(
        this.panToward(DINER.x, DINER.z, rx, rz, 0.75),
        now,
        0.3,
      );
      this.setParam(this.neonMix.gain, 0.72 + 0.28 * nightAmt, now, 0.5);

      const crowdLvl = Math.max(crowdW, cheerPresence * 0.85);
      this.setParam(
        this.crowdBus.gain,
        solo === null || solo === 'crowd' ? CAL.crowd * crowdLvl : 0,
        now,
        0.25,
      );
      const pdx = (GRANDSTAND_A.x - lx) * wA + (GRANDSTAND_B.x - lx) * wB;
      const pdz = (GRANDSTAND_A.z - lz) * wA + (GRANDSTAND_B.z - lz) * wB;
      const pd = Math.hypot(pdx, pdz);
      const cpan =
        pd > 2 && cheerPresence < 0.5 ? clampSigned((pdx * rx + pdz * rz) / pd) * 0.7 : 0;
      this.crowdPan.pan.setTargetAtTime(cpan, now, 0.25);
      this.setParam(this.murmurMix.gain, 0.68 + cheerPresence * 0.42, now, 0.2);
      this.setParam(this.flapLevel.gain, 0.09 + 0.05 * cheerPresence, now, 0.4);

      this.setParam(
        this.hornBus.gain,
        solo === null || solo === 'horn' ? CAL.horn * (0.45 + 0.55 * water) : 0,
        now,
        0.5,
      );

      this.dbgWater = water;
      this.dbgDiner = dinerW;
      this.dbgCrowd = crowdW;
      this.dbgCheer = cheerPresence;
    }

    // ---------- debug (~4 Hz; não aloca por frame) ----------
    if (this.lastUiAt < 0 || now - this.lastUiAt >= 0.25) {
      this.lastUiAt = now;
      this.sampleAnalyser();
      this.publishDebug(now, nightAmt);
    }
  }

  /** Libera o grafo e para todas as fontes (idempotente). */
  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const s of this.sources) {
      try {
        s.stop();
      } catch {
        // já parado
      }
      try {
        s.disconnect();
      } catch {
        // ignore
      }
    }
    for (const o of this.oscillators) {
      try {
        o.stop();
      } catch {
        // já parado
      }
      try {
        o.disconnect();
      } catch {
        // ignore
      }
    }
    try {
      this.out.disconnect();
    } catch {
      // ignore
    }
    try {
      this.analyser?.disconnect();
    } catch {
      // ignore
    }
    this.removeDebugHooks();
  }

  public getDebugState(): AmbientDebugState {
    const layer = (name: AmbientLayerName, gain: number, weight: number): AmbientLayerDebug => ({
      gain: Math.round(gain * 10000) / 10000,
      weight: Math.round(weight * 1000) / 1000,
    });
    const gate = (name: AmbientLayerName): boolean => this.solo === null || this.solo === name;
    return {
      time: Math.round(this.ctx.currentTime * 100) / 100,
      nightFactor: Math.round(this.nightSm * 1000) / 1000,
      rms: Math.round(this.rmsNow * 100000) / 100000,
      peak: Math.round(this.peakNow * 100000) / 100000,
      weights: {
        water: Math.round(this.dbgWater * 1000) / 1000,
        diner: Math.round(this.dbgDiner * 1000) / 1000,
        crowd: Math.round(this.dbgCrowd * 1000) / 1000,
        cheer: Math.round(this.dbgCheer * 1000) / 1000,
      },
      layers: {
        waves: layer('waves', this.wavesBus.gain.value, this.dbgWater),
        wind: layer('wind', this.windBus.gain.value, 1),
        birds: layer('birds', this.birdsBus.gain.value, this.nightSm),
        night: layer('night', this.nightBus.gain.value, this.nightSm),
        diner: layer('diner', this.dinerBus.gain.value, this.dbgDiner),
        crowd: layer('crowd', this.crowdBus.gain.value, this.dbgCrowd),
        horn: layer('horn', this.hornBus.gain.value, this.dbgWater),
      },
      events: { birds: this.birdCount, cheers: this.cheerCount, horns: this.hornCount },
      radioStep: this.radioStep,
    };
  }

  // -------------------------------------------------------------------------
  // Internos
  // -------------------------------------------------------------------------

  private setParam(param: AudioParam, value: number, now: number, tau: number): void {
    if (!Number.isFinite(value)) return;
    param.setTargetAtTime(value, now, tau);
  }

  private resolveNight(nightFactor?: number): number {
    if (nightFactor !== undefined && Number.isFinite(nightFactor)) return clamp01(nightFactor);
    if (this.nightOverride !== null) return this.nightOverride;
    const g = typeof globalThis !== 'undefined' ? (globalThis as Record<string, unknown>) : null;
    if (g) {
      const forced = g.__classicRacingNightFactor;
      if (typeof forced === 'number' && Number.isFinite(forced)) return clamp01(forced);
    }
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const elapsedSec = Math.max(0, (nowMs - this.startedAtMs) / 1000);
    // Relógio do jogo: começa 17:30, 1 hora = 60 s reais (igual ao studioScene)
    const gameHour = (17.5 + elapsedSec / 60) % 24;
    return nightFactorForHour(gameHour);
  }

  /** Pan -1..1 na direção do ponto (sx,sz) em relação à câmera (rx,rz = direita). */
  private panToward(sx: number, sz: number, rx: number, rz: number, strength: number): number {
    const dx = sx - this.lx;
    const dz = sz - this.lz;
    const d = Math.hypot(dx, dz);
    if (d < 1.5) return 0;
    return clampSigned((dx * rx + dz * rz) / d) * strength;
  }

  private triggerChirp(v: BirdVoice, t: number): void {
    const g = v.gain.gain;
    const osc = v.osc;
    const gull = this.rng() < 0.35;
    osc.type = gull ? 'triangle' : 'sine';
    const base = gull ? 1250 + this.rng() * 420 : 2450 + this.rng() * 1500;
    const notes = gull ? 2 : 2 + Math.floor(this.rng() * 3);
    g.cancelScheduledValues(t);
    g.setValueAtTime(0.0001, t);
    let cursor = t;
    for (let n = 0; n < notes; n++) {
      const d = gull ? 0.16 + this.rng() * 0.08 : 0.045 + this.rng() * 0.07;
      const f0 = base * (0.9 + this.rng() * 0.22);
      const f1 = f0 * (gull ? 0.72 + this.rng() * 0.15 : 0.78 + this.rng() * 0.55);
      osc.frequency.setValueAtTime(f0, cursor);
      osc.frequency.exponentialRampToValueAtTime(Math.max(200, f1), cursor + d * 0.82);
      g.setValueAtTime(0.0001, cursor);
      g.linearRampToValueAtTime(0.85, cursor + 0.012);
      g.exponentialRampToValueAtTime(0.0001, cursor + d);
      cursor += d + 0.028 + this.rng() * 0.045;
    }
    v.freeAt = cursor + 0.02;
    this.birdCount++;
  }

  private stepRadio(t: number): void {
    const melody = [
      440, 523.25, 587.33, 659.25, 783.99, 659.25, 587.33, 523.25, 392, 440, 523.25, 659.25, 587.33,
      440, 392, 523.25,
    ];
    const bass = [110, 110, 98, 98, 87.31, 87.31, 98, 98];
    const chords = [146.83, 146.83, 123.47, 123.47, 130.81, 130.81, 123.47, 123.47];
    const step = this.radioStep++;
    const mf = melody[step % melody.length];
    const bf = bass[(step >> 1) % bass.length];
    const cf = chords[(step >> 1) % chords.length];
    this.radioLead.frequency.setTargetAtTime(mf, t, 0.03);
    this.radioBass.frequency.setTargetAtTime(bf, t, 0.04);
    this.radioChord.frequency.setTargetAtTime(cf, t, 0.08);
    const lg = this.radioLeadGain.gain;
    lg.cancelScheduledValues(t);
    lg.setTargetAtTime(0.5, t, 0.012);
    lg.setTargetAtTime(0.1, t + 0.16, 0.07);
  }

  private triggerCheer(t: number): void {
    const g = this.cheerGain.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(Math.max(0.0001, g.value), t);
    g.linearRampToValueAtTime(0.95, t + 0.12);
    g.setTargetAtTime(0.72, t + 0.12, 0.55);
    g.setTargetAtTime(0.0001, t + 1.7, 0.6);
    this.cheerCount++;
    this.nextCheerAllowedAt = t + 11;
    this.cheerTimer = 3.4;
  }

  private triggerHorn(t: number): void {
    const g = this.hornGain.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(Math.max(0.0001, g.value), t);
    g.linearRampToValueAtTime(0.9, t + 1.0);
    g.setValueAtTime(0.9, t + 3.2);
    g.linearRampToValueAtTime(0.0001, t + 5.2);
    this.hornOscA.frequency.setTargetAtTime(88, t, 0.2);
    this.hornOscB.frequency.setTargetAtTime(132, t, 0.2);
    this.hornOscA.frequency.setTargetAtTime(84.5, t + 1.0, 2.5);
    this.hornOscB.frequency.setTargetAtTime(126.5, t + 1.0, 2.5);
    this.hornPan.pan.setValueAtTime((this.rng() * 2 - 1) * 0.55, t);
    this.hornCount++;
  }

  private sampleAnalyser(): void {
    if (!this.analyser || !this.analyserBuf) return;
    try {
      this.analyser.getFloatTimeDomainData(this.analyserBuf);
      const buf = this.analyserBuf;
      let sum = 0;
      let peak = 0;
      for (let i = 0; i < buf.length; i++) {
        const v = buf[i];
        sum += v * v;
        const a = v < 0 ? -v : v;
        if (a > peak) peak = a;
      }
      this.rmsNow = Math.sqrt(sum / buf.length);
      this.peakNow = peak;
    } catch {
      // analyser indisponível (ex.: contexto offline)
    }
  }

  private installDebugHooks(): void {
    if (typeof window === 'undefined') return;
    try {
      const g = globalThis as unknown as Record<string, unknown>;
      const root = (g.__audioDebug as Record<string, unknown>) || {};
      g.__audioDebug = root;
      const ctl: Record<string, unknown> = {
        setSolo: (layer: AmbientLayerName | null) => this.setSolo(layer),
        setNightOverride: (v: number | null) => this.setNightOverride(v),
        getState: () => this.getDebugState(),
      };
      this.debugCtl = ctl;
      root.ambientCtl = ctl;
    } catch {
      this.debugCtl = null;
    }
  }

  private removeDebugHooks(): void {
    if (typeof window === 'undefined' || !this.debugCtl) return;
    try {
      const g = globalThis as unknown as Record<string, unknown>;
      const root = g.__audioDebug as Record<string, unknown> | undefined;
      if (root && root.ambientCtl === this.debugCtl) {
        delete root.ambientCtl;
      }
    } catch {
      // ignore
    }
    this.debugCtl = null;
  }

  private publishDebug(now: number, nightAmt: number): void {
    if (typeof window === 'undefined') return;
    try {
      const g = globalThis as unknown as Record<string, unknown>;
      const root = (g.__audioDebug as Record<string, unknown>) || {};
      g.__audioDebug = root;
      root.ambient = {
        t: Math.round(now * 100) / 100,
        running: !this.disposed,
        nightFactor: Math.round(nightAmt * 1000) / 1000,
        rms: Math.round(this.rmsNow * 100000) / 100000,
        peak: Math.round(this.peakNow * 100000) / 100000,
        bus: {
          waves: Math.round(this.wavesBus.gain.value * 10000) / 10000,
          wind: Math.round(this.windBus.gain.value * 10000) / 10000,
          birds: Math.round(this.birdsBus.gain.value * 10000) / 10000,
          night: Math.round(this.nightBus.gain.value * 10000) / 10000,
          diner: Math.round(this.dinerBus.gain.value * 10000) / 10000,
          crowd: Math.round(this.crowdBus.gain.value * 10000) / 10000,
          horn: Math.round(this.hornBus.gain.value * 10000) / 10000,
        },
        weights: {
          water: Math.round(this.dbgWater * 1000) / 1000,
          diner: Math.round(this.dbgDiner * 1000) / 1000,
          crowd: Math.round(this.dbgCrowd * 1000) / 1000,
          cheer: Math.round(this.dbgCheer * 1000) / 1000,
        },
        events: { birds: this.birdCount, cheers: this.cheerCount, horns: this.hornCount },
        solo: this.solo,
      };
    } catch {
      // ignore debug failures
    }
  }
}
