import {
  Color3,
  Mesh,
  PBRMaterial,
  Scene,
  TransformNode,
  VertexData,
} from '@babylonjs/core';
import { groundHeightAt } from './mapLayout';

/**
 * GrandstandCrowd — animated low-poly public for the two trackside grandstands.
 *
 * Layout is hardcoded from worldMap.ts (grandstandTransforms) and the real geometry
 * of public/assets/models/grandstand.glb (5 stepped bench tiers + front concourse):
 *
 *   Grandstand local space (model space, metres):
 *     x ∈ [-15.8, 15.8]  length (becomes world Z after the 90° yaw)
 *     y ∈ [0, 6.0]       height (plus roof at y ≈ 7.2..9.3)
 *     z ∈ [-5.3, 5.3]    depth; local -z is the track side (front)
 *   Bench tiers (top surface of the raised bench plank):
 *     row 0: z=-1.77, y=3.19   row 1: z=-0.41, y=3.83   row 2: z= 0.95, y=4.47
 *     row 3: z= 2.31, y=5.11   row 4: z= 3.67, y=5.75
 *   Front concourse (standing spectators): z ∈ [-5.3,-2.34], deck top y=2.45
 *   Central staircase aisle: x ∈ [-1.73, 1.73] (kept empty)
 *   Steel portal frames / posts on the front deck at |x| ≈ 5.1 and 7.6 (kept empty)
 *
 * World placement (matches worldMap.ts):
 *   EAST stand: origin (18.5, groundHeightAt(18.5,22), 22), yaw = +PI/2
 *   WEST stand: origin (-23.5, groundHeightAt(-23.5,12), 12), yaw = -PI/2
 *
 * Rendering: 8 thin-instanced meshes (torso, head, arms-down, arms-up, seated legs,
 * standing legs, 2 flag styles, [phones]) — one draw call each, per-instance tint via
 * the thin-instance `color` buffer, flat vertex-coloured low-poly boxes.
 */

// ---------------------------------------------------------------------------
// Layout constants
// ---------------------------------------------------------------------------

interface StandLayout {
  ox: number;
  oy: number;
  oz: number;
  yaw: number;
  /** Front-face centre in world space (proximity anchor). */
  cx: number;
  cz: number;
}

const YAW_EAST = Math.PI * 0.5;
const YAW_WEST = -Math.PI * 0.5;

function makeStand(ox: number, oz: number, yaw: number): StandLayout {
  const oy = groundHeightAt(ox, oz);
  const sa = Math.sin(yaw);
  const ca = Math.cos(yaw);
  // Local front centre (0, _, -5.0) → world.
  return { ox, oy, oz, yaw, cx: ox - 5.0 * sa, cz: oz - 5.0 * ca };
}

/** Bench tiers from grandstand.glb: z = bench centre (local), y = bench top. */
const SEAT_TIERS: ReadonlyArray<{ z: number; y: number }> = [
  { z: -1.77, y: 3.19 },
  { z: -0.41, y: 3.83 },
  { z: 0.95, y: 4.47 },
  { z: 2.31, y: 5.11 },
  { z: 3.67, y: 5.75 },
];
const SEAT_ROW_FILL = [0.86, 0.82, 0.78, 0.73, 0.67];
/** Front concourse standing rows (local z, deck top y=2.45). */
const DECK_ROWS: ReadonlyArray<{ z: number; y: number }> = [
  { z: -4.44, y: 2.45 },
  { z: -3.68, y: 2.45 },
];
const DECK_ROW_FILL = [0.84, 0.76];
const STANDING_HIP_HEIGHT = 0.88;

const BLOCK_MIN = 1.98;
const BLOCK_MAX = 15.25;
const SEAT_COUNT_PER_BLOCK = 22;
const SEAT_SPACING = 0.6;
const SEAT_AISLE_INDEX = 10; // seats 10,11 skipped as a mid-block aisle
const DECK_COUNT = 35;
const DECK_SPACING = 0.86;

const WAVE_TRAVEL = 4.4; // seconds for the wave to cross the 33 m stand
const WAVE_HALF_WIDTH = 2.3;
const WAVE_SPAN = 16.5;

// ---------------------------------------------------------------------------
// Palette (sRGB-ish multipliers used directly as linear instance colours)
// ---------------------------------------------------------------------------

const SHIRT_HEX = [
  '#e63946', '#f4a261', '#ffd23f', '#2a9d8f', '#3a86ff', '#8338ec',
  '#ff70a6', '#06d6a0', '#f1f2f6', '#118ab2', '#ef476f', '#7bd389',
  '#fb8500', '#b56576', '#e9c46a', '#264653', '#d62828', '#1d4ed8',
];
const PANTS_HEX = [
  '#1d3557', '#2b2d42', '#3d405b', '#6c757d', '#8d6e63', '#495057',
  '#33415c', '#5c4033', '#7d8fa8', '#1f2933',
];
const SKIN_HEX = [
  '#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#5c3a21', '#ffdbac',
  '#a1665e', '#d9a066',
];
const STEWARD_HEX = '#d4ff2a';

interface Rgb {
  r: number;
  g: number;
  b: number;
}

function hexToRgb(hex: string): Rgb {
  const c = Color3.FromHexString(hex).toLinearSpace();
  return { r: c.r, g: c.g, b: c.b };
}

const SHIRTS: Rgb[] = SHIRT_HEX.map(hexToRgb);
const PANTS: Rgb[] = PANTS_HEX.map(hexToRgb);
const SKINS: Rgb[] = SKIN_HEX.map(hexToRgb);
const STEWARD_RGB = hexToRgb(STEWARD_HEX);

// ---------------------------------------------------------------------------
// Deterministic PRNG (mulberry32)
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// Low-poly geometry builder (flat-shaded boxes + quads with vertex colours)
// ---------------------------------------------------------------------------

type Vec3T = readonly [number, number, number];

interface GeoBuf {
  pos: number[];
  nrm: number[];
  col: number[];
  idx: number[];
}

function newGeo(): GeoBuf {
  return { pos: [], nrm: [], col: [], idx: [] };
}

/**
 * Pushes a quad with an explicit outward normal. Corner order is normalised to
 * Babylon's vertex-data convention (normal = cross(p0 - p1, p2 - p1)), which is
 * what VertexData.ComputeNormals produces and what gl_FrontFacing expects.
 */
function pushQuad(
  b: GeoBuf,
  p0: Vec3T,
  p1: Vec3T,
  p2: Vec3T,
  p3: Vec3T,
  nx: number,
  ny: number,
  nz: number,
  r: number,
  g: number,
  bl: number,
): void {
  const ux = p1[0] - p0[0];
  const uy = p1[1] - p0[1];
  const uz = p1[2] - p0[2];
  const vx = p2[0] - p0[0];
  const vy = p2[1] - p0[1];
  const vz = p2[2] - p0[2];
  // cross(u, v)
  const cx = uy * vz - uz * vy;
  const cy = uz * vx - ux * vz;
  const cz = ux * vy - uy * vx;
  // Babylon winding normal = cross(p0-p1, p2-p1) = -cross(u, v)
  const dot = -(cx * nx + cy * ny + cz * nz);
  const base = b.pos.length / 3;
  if (dot >= 0) {
    b.pos.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2], p3[0], p3[1], p3[2]);
  } else {
    b.pos.push(p0[0], p0[1], p0[2], p3[0], p3[1], p3[2], p2[0], p2[1], p2[2], p1[0], p1[1], p1[2]);
  }
  for (let k = 0; k < 4; k++) {
    b.nrm.push(nx, ny, nz);
    b.col.push(r, g, bl, 1);
  }
  b.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

interface BoxOpts {
  skipBottom?: boolean;
  skipTop?: boolean;
  /** Rotation around Z (radians) applied about the box centre. */
  rotZ?: number;
}

/** Flat-shaded box; bottom/top faces can be skipped to trim triangles. */
function pushBox(
  b: GeoBuf,
  cx: number,
  cy: number,
  cz: number,
  hx: number,
  hy: number,
  hz: number,
  col: Vec3T,
  opts?: BoxOpts,
): void {
  const rz = opts?.rotZ ?? 0;
  const cr = Math.cos(rz);
  const sr = Math.sin(rz);
  const X = [-hx, hx];
  const Y = [-hy, hy];
  const Z = [-hz, hz];
  const corner = (ix: number, iy: number, iz: number): Vec3T => {
    const lx = X[ix];
    const ly = Y[iy];
    return [cx + lx * cr - ly * sr, cy + lx * sr + ly * cr, cz + Z[iz]];
  };
  const rotN = (nx: number, ny: number): Vec3T => [nx * cr - ny * sr, nx * sr + ny * cr, 0];
  const r = col[0];
  const g = col[1];
  const bl = col[2];

  // +X / -X
  let n = rotN(1, 0);
  pushQuad(b, corner(1, 0, 0), corner(1, 0, 1), corner(1, 1, 1), corner(1, 1, 0), n[0], n[1], n[2], r, g, bl);
  n = rotN(-1, 0);
  pushQuad(b, corner(0, 0, 0), corner(0, 0, 1), corner(0, 1, 1), corner(0, 1, 0), n[0], n[1], n[2], r, g, bl);
  // +Y / -Y
  if (!opts?.skipTop) {
    n = rotN(0, 1);
    pushQuad(b, corner(0, 1, 0), corner(1, 1, 0), corner(1, 1, 1), corner(0, 1, 1), n[0], n[1], n[2], r, g, bl);
  }
  if (!opts?.skipBottom) {
    n = rotN(0, -1);
    pushQuad(b, corner(0, 0, 0), corner(1, 0, 0), corner(1, 0, 1), corner(0, 0, 1), n[0], n[1], n[2], r, g, bl);
  }
  // +Z / -Z
  pushQuad(b, corner(0, 0, 1), corner(1, 0, 1), corner(1, 1, 1), corner(0, 1, 1), 0, 0, 1, r, g, bl);
  pushQuad(b, corner(0, 0, 0), corner(1, 0, 0), corner(1, 1, 0), corner(0, 1, 0), 0, 0, -1, r, g, bl);
}

const WHITE: Vec3T = [1, 1, 1];
const HAIR_MASK: Vec3T = [0.17, 0.13, 0.11];

// Figure parts are authored around the hip pivot (y=0 at the hips, facing local -z).
// Arms meshes are authored around the shoulder pivot (y=0 at shoulder height 0.47).

function buildTorsoGeo(): GeoBuf {
  const b = newGeo();
  pushBox(b, 0, 0.255, 0, 0.155, 0.235, 0.1, WHITE, { skipBottom: true });
  pushBox(b, 0, 0.475, 0, 0.195, 0.055, 0.105, WHITE);
  return b;
}

function buildHeadGeo(): GeoBuf {
  const b = newGeo();
  pushBox(b, 0, 0.545, 0, 0.05, 0.045, 0.05, WHITE, { skipTop: true, skipBottom: true });
  pushBox(b, 0, 0.655, 0, 0.098, 0.095, 0.098, WHITE, { skipBottom: true });
  pushBox(b, 0, 0.753, 0.006, 0.105, 0.038, 0.105, HAIR_MASK, { skipBottom: true });
  pushBox(b, 0, 0.675, 0.088, 0.1, 0.072, 0.028, HAIR_MASK, { skipBottom: true });
  return b;
}

function buildArmsGeo(up: boolean): GeoBuf {
  const b = newGeo();
  if (up) {
    pushBox(b, 0.245, 0.185, -0.01, 0.05, 0.205, 0.055, WHITE, { rotZ: -0.38, skipBottom: true });
    pushBox(b, -0.245, 0.185, -0.01, 0.05, 0.205, 0.055, WHITE, { rotZ: 0.38, skipBottom: true });
  } else {
    pushBox(b, 0.205, -0.19, -0.025, 0.052, 0.205, 0.058, WHITE, { rotZ: 0.1, skipTop: true });
    pushBox(b, -0.205, -0.19, -0.025, 0.052, 0.205, 0.058, WHITE, { rotZ: -0.1, skipTop: true });
  }
  return b;
}

function buildSeatedLegsGeo(): GeoBuf {
  const b = newGeo();
  // thighs / lap extending forward (-z) from the hips
  pushBox(b, 0, 0.095, -0.175, 0.155, 0.075, 0.235, WHITE, { skipBottom: true });
  // shins dropping to the tier floor (bench top is 0.10 above the tread)
  pushBox(b, 0.085, 0.005, -0.44, 0.052, 0.115, 0.05, WHITE, { skipBottom: true });
  pushBox(b, -0.085, 0.005, -0.44, 0.052, 0.115, 0.05, WHITE, { skipBottom: true });
  return b;
}

function buildStandingLegsGeo(): GeoBuf {
  const b = newGeo();
  pushBox(b, 0.095, -0.43, 0, 0.075, 0.43, 0.085, WHITE, { skipTop: true });
  pushBox(b, -0.095, -0.43, 0, 0.075, 0.43, 0.085, WHITE, { skipTop: true });
  return b;
}

function buildFlagGeo(style: 0 | 1): GeoBuf {
  const b = newGeo();
  // pole (vertex-coloured real colours: instance colour stays white)
  pushBox(b, 0, 0.92, 0, 0.022, 0.92, 0.022, [0.32, 0.33, 0.37], { skipBottom: true });
  const cols = 6;
  const rows = 3;
  const x0 = 0.03;
  const x1 = 1.25;
  const y0 = 0.9;
  const y1 = 1.84;
  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      let col: Vec3T;
      if (style === 0) {
        col = ((cx + cy) & 1) === 0 ? [0.93, 0.93, 0.93] : [0.05, 0.05, 0.06];
      } else {
        const dx = Math.abs(cx + 0.5 - cols / 2) / (cols / 2);
        const dy = Math.abs(cy + 0.5 - rows / 2) / (rows / 2);
        if (dx < 0.42 && dy < 0.6) col = [0.08, 0.2, 0.62];
        else if (dx + dy < 1.12) col = [0.96, 0.79, 0.1];
        else col = [0.05, 0.52, 0.22];
      }
      const u0 = cx / cols;
      const u1 = (cx + 1) / cols;
      const v0 = cy / rows;
      const v1 = (cy + 1) / rows;
      const zz0 = Math.sin(u0 * Math.PI * 1.4) * 0.07;
      const zz1 = Math.sin(u1 * Math.PI * 1.4) * 0.07;
      const px0 = x0 + (x1 - x0) * u0;
      const px1 = x0 + (x1 - x0) * u1;
      const py0 = y0 + (y1 - y0) * v0;
      const py1 = y0 + (y1 - y0) * v1;
      pushQuad(
        b,
        [px0, py0, zz0],
        [px1, py0, zz1],
        [px1, py1, zz1],
        [px0, py1, zz0],
        0,
        0,
        1,
        col[0],
        col[1],
        col[2],
      );
    }
  }
  return b;
}

function buildPhoneGeo(): GeoBuf {
  const b = newGeo();
  pushBox(b, 0, 0, 0, 0.042, 0.075, 0.014, WHITE);
  return b;
}

// ---------------------------------------------------------------------------
// Crowd
// ---------------------------------------------------------------------------

interface StandState {
  spec: StandLayout;
  start: number;
  end: number;
  cheer: number;
  waveStart: number;
  waveNext: number;
  waveDir: number;
  accum: number;
}

interface Seat {
  lx: number;
  lz: number;
  ly: number;
  standing: boolean;
  row: number;
  role: number; // 0 normal, 1 steward, 2 flag holder
  fill: number;
}

interface SpectatorSeed {
  stand: number;
  lx: number;
  lz: number;
  wy: number;
  wx: number;
  wz: number;
  yaw: number;
  scale: number;
  standing: boolean;
  steward: boolean;
  shirt: Rgb;
  pants: Rgb;
  skin: Rgb;
  phase: number;
  freq: number;
  energy: number;
  jumpAmp: number;
  armTh: number;
}

interface FlagSeed {
  fx: number;
  fy: number;
  fz: number;
  yaw: number;
  phase: number;
  freq: number;
  style: 0 | 1;
  stand: number;
}

export class GrandstandCrowd {
  private readonly scene: Scene;
  private readonly root: TransformNode;
  private readonly stands: StandState[];
  private readonly meshes: Mesh[] = [];
  private crowdMat: PBRMaterial | null = null;
  private flagMat: PBRMaterial | null = null;
  private phoneMat: PBRMaterial | null = null;
  private disposed = false;

  // Spectator state arrays (structure of arrays, indexed globally 0..n-1).
  private n = 0;
  private wx = new Float32Array(0);
  private wy = new Float32Array(0);
  private wz = new Float32Array(0);
  private cas = new Float32Array(0);
  private sas = new Float32Array(0);
  private scale = new Float32Array(0);
  private phase = new Float32Array(0);
  private freq = new Float32Array(0);
  private energy = new Float32Array(0);
  private jumpAmp = new Float32Array(0);
  private armTh = new Float32Array(0);
  private localX = new Float32Array(0);
  private armUp = new Uint8Array(0);
  private isSteward = new Uint8Array(0);
  private isStanding = new Uint8Array(0);
  private legIdx = new Int32Array(0);

  // Animated matrix buffers.
  private torsoBuf = new Float32Array(0);
  private headBuf = new Float32Array(0);
  private armsDownBuf = new Float32Array(0);
  private armsUpBuf = new Float32Array(0);
  private seatedLegBuf = new Float32Array(0);
  private standingLegBuf = new Float32Array(0);

  private torsoMesh: Mesh | null = null;
  private headMesh: Mesh | null = null;
  private armsDownMesh: Mesh | null = null;
  private armsUpMesh: Mesh | null = null;
  private seatedLegMesh: Mesh | null = null;
  private standingLegMesh: Mesh | null = null;

  // Flags.
  private flags: FlagSeed[] = [];
  private flagMeshes: Mesh[] = [];
  private flagBufs: Float32Array[] = [];
  private flagSlots: number[][] = [];
  private flagAccum = 0;

  // Phone lights (night).
  private phoneCount = 0;
  private phoneBuf = new Float32Array(0);
  private phoneMesh: Mesh | null = null;
  private phoneBX = new Float32Array(0);
  private phoneBY = new Float32Array(0);
  private phoneBZ = new Float32Array(0);
  private phoneCas = new Float32Array(0);
  private phoneSas = new Float32Array(0);
  private phonePhase = new Float32Array(0);
  private phoneStand = new Uint8Array(0);
  private phoneRnd = new Float32Array(0);
  private phoneAccum = 0;
  private phoneVisible = new Uint8Array(0);

  private readonly zeroMat = new Float32Array(16);

  // Behaviour state.
  private time = 0;
  private cheerGlobal = 0;
  private greenPulse = 0;
  private boostPulse = 0;
  private prevSpeed = 0;
  private prevPhase = '';
  private countdownTime = 0;
  private appliedNight = -1;
  private appliedPhoneNight = -1;

  constructor(scene: Scene) {
    this.scene = scene;
    this.root = new TransformNode('GrandstandCrowdRoot', scene);
    this.stands = [
      {
        spec: makeStand(18.5, 22, YAW_EAST),
        start: 0,
        end: 0,
        cheer: 0,
        waveStart: -100,
        waveNext: 8,
        waveDir: 1,
        accum: 1,
      },
      {
        spec: makeStand(-23.5, 12, YAW_WEST),
        start: 0,
        end: 0,
        cheer: 0,
        waveStart: -100,
        waveNext: 9,
        waveDir: -1,
        accum: 1,
      },
    ];
    this.buildMaterials();
    this.buildCrowd();
    if (import.meta.env.DEV) {
      // Dev-only handle for tooling/debug (also handy for audio to read cheerIntensity).
      (globalThis as unknown as { __grandstandCrowd?: GrandstandCrowd }).__grandstandCrowd = this;
    }
  }

  // -------------------------------------------------------------------------
  // Materials
  // -------------------------------------------------------------------------

  private buildMaterials(): void {
    const scene = this.scene;
    const crowdMat = new PBRMaterial('crowdMat', scene);
    crowdMat.albedoColor = Color3.White();
    crowdMat.roughness = 0.92;
    crowdMat.metallic = 0.0;
    crowdMat.backFaceCulling = false;
    crowdMat.maxSimultaneousLights = 4;
    crowdMat.emissiveColor = new Color3(0.33, 0.36, 0.5);
    crowdMat.emissiveIntensity = 0.008;
    this.crowdMat = crowdMat;

    const flagMat = new PBRMaterial('crowdFlagMat', scene);
    flagMat.albedoColor = Color3.White();
    flagMat.roughness = 0.86;
    flagMat.metallic = 0.0;
    flagMat.backFaceCulling = false;
    flagMat.maxSimultaneousLights = 4;
    flagMat.emissiveColor = new Color3(0.33, 0.36, 0.5);
    flagMat.emissiveIntensity = 0.012;
    this.flagMat = flagMat;

    const phoneMat = new PBRMaterial('crowdPhoneMat', scene);
    phoneMat.unlit = true;
    phoneMat.albedoColor = new Color3(0.95, 0.93, 0.86);
    phoneMat.backFaceCulling = false;
    phoneMat.metallic = 0;
    phoneMat.roughness = 1;
    this.phoneMat = phoneMat;
  }

  // -------------------------------------------------------------------------
  // Crowd layout + meshes
  // -------------------------------------------------------------------------

  private buildSeats(stand: number): Seat[] {
    const seats: Seat[] = [];
    // --- seated tiers ---
    for (let r = 0; r < SEAT_TIERS.length; r++) {
      const tier = SEAT_TIERS[r];
      const span = (SEAT_COUNT_PER_BLOCK - 1) * SEAT_SPACING;
      const first = BLOCK_MIN + (BLOCK_MAX - BLOCK_MIN - span) / 2;
      for (const sgn of [-1, 1]) {
        for (let c = 0; c < SEAT_COUNT_PER_BLOCK; c++) {
          if (c === SEAT_AISLE_INDEX || c === SEAT_AISLE_INDEX + 1) continue;
          const lx = sgn * (first + c * SEAT_SPACING);
          // steel portal frames on the lower tier
          if (r === 0 && Math.abs(Math.abs(lx) - 7.6) < 0.42) continue;
          seats.push({ lx, lz: tier.z, ly: tier.y, standing: false, row: r, role: 0, fill: SEAT_ROW_FILL[r] });
        }
      }
    }
    // --- standing deck rows ---
    const deckSpan = (DECK_COUNT - 1) * DECK_SPACING;
    const deckFirst = -deckSpan / 2;
    for (let r = 0; r < DECK_ROWS.length; r++) {
      const row = DECK_ROWS[r];
      for (let c = 0; c < DECK_COUNT; c++) {
        const lx = deckFirst + c * DECK_SPACING;
        if (Math.abs(lx) < 1.2) continue; // central stair access
        if (Math.abs(Math.abs(lx) - 5.1) < 0.5) continue; // steel posts
        if (Math.abs(Math.abs(lx) - 7.6) < 0.5) continue;
        if (Math.abs(Math.abs(lx) - 15.1) < 0.6) continue;
        seats.push({ lx, lz: row.z, ly: row.y, standing: true, row: r, role: 0, fill: DECK_ROW_FILL[r] });
      }
    }

    // --- assign special roles (stewards / flag holders) to nearest seats ---
    const assign = (targetLx: number, standing: boolean, row: number, role: number) => {
      let best = -1;
      let bestD = 1e9;
      for (let i = 0; i < seats.length; i++) {
        const s = seats[i];
        if (s.role !== 0 || s.standing !== standing || s.row !== row) continue;
        const d = Math.abs(s.lx - targetLx);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      if (best >= 0) seats[best].role = role;
    };
    // stewards in hi-vis on the deck corners / stair-side
    assign(-12.2, true, 0, 1);
    assign(12.2, true, 0, 1);
    assign(-3.4, true, 0, 1);
    assign(3.4, true, 0, 1);
    // flag holders: front deck + top tier + mid tiers at the ends
    assign(-9.6, true, 0, 2);
    assign(-3.2, true, 0, 2), assign(3.2, true, 0, 2), assign(9.6, true, 0, 2);
    assign(-12.8, false, 4, 2);
    assign(12.8, false, 4, 2);
    assign(-13.0, false, 2, 2);
    assign(13.0, false, 2, 2);
    void stand;
    return seats;
  }

  private buildCrowd(): void {
    const rng = mulberry32(0x51a7c0de);
    const seeds: SpectatorSeed[] = [];
    const flags: FlagSeed[] = [];
    const phoneSeeds: number[] = [];

    for (let st = 0; st < this.stands.length; st++) {
      const layout = this.stands[st].spec;
      const sa = Math.sin(layout.yaw);
      const ca = Math.cos(layout.yaw);
      const seats = this.buildSeats(st);
      this.stands[st].start = seeds.length;

      for (const seat of seats) {
        const forced = seat.role > 0;
        if (!forced && rng() >= seat.fill) continue;
        const scale = 0.86 + rng() * 0.2;
        const jx = (rng() - 0.5) * 0.07;
        const jz = (rng() - 0.5) * 0.09;
        const lx = seat.lx + jx;
        const lz = seat.lz + jz;
        const yaw = layout.yaw + (rng() - 0.5) * 0.16;
        const hipY = seat.ly + (seat.standing ? STANDING_HIP_HEIGHT * scale : 0.0);
        const wx = layout.ox + lx * ca + lz * sa;
        const wz = layout.oz - lx * sa + lz * ca;
        const wy = layout.oy + hipY;

        const steward = seat.role === 1;
        let shirt: Rgb;
        if (steward) {
          shirt = STEWARD_RGB;
        } else {
          shirt = SHIRTS[Math.floor(rng() * SHIRTS.length)];
          const v = 0.86 + rng() * 0.2;
          shirt = { r: shirt.r * v, g: shirt.g * v, b: shirt.b * v };
        }
        const skin = SKINS[Math.floor(rng() * SKINS.length)];
        const pants = PANTS[Math.floor(rng() * PANTS.length)];

        seeds.push({
          stand: st,
          lx,
          lz,
          wx,
          wy,
          wz,
          yaw,
          scale,
          standing: seat.standing,
          steward,
          shirt,
          pants,
          skin,
          phase: rng() * Math.PI * 2,
          freq: 4.4 + rng() * 3.2,
          energy: steward ? 0.32 : 0.74 + rng() * 0.46,
          jumpAmp: seat.standing ? 0.12 + rng() * 0.07 : 0.06 + rng() * 0.055,
          armTh: steward ? 2.0 : 0.42 + rng() * 0.42,
        });

        // phone-light carriers (only interesting at night)
        if (!steward && rng() < 0.105) phoneSeeds.push(seeds.length - 1);

        // flag holder → add a flag next to their raised hand
        if (seat.role === 2) {
          const side = rng() < 0.5 ? -1 : 1;
          const handH = (seat.standing ? 0.95 : 0.48) * scale;
          const ox = side * 0.3 * scale;
          const oz = -0.14 * scale;
          const fx = wx + (ox * ca + oz * sa);
          const fz = wz + (-ox * sa + oz * ca);
          flags.push({
            fx,
            fy: wy + handH,
            fz,
            yaw: layout.yaw + (rng() - 0.5) * 0.35,
            phase: rng() * Math.PI * 2,
            freq: 2.1 + rng() * 1.3,
            style: (flags.length & 1) === 0 ? 0 : 1,
            stand: st,
          });
        }
      }
      this.stands[st].end = seeds.length;
    }

    // ---- flatten into typed arrays ----
    const n = seeds.length;
    this.n = n;
    this.wx = new Float32Array(n);
    this.wy = new Float32Array(n);
    this.wz = new Float32Array(n);
    this.cas = new Float32Array(n);
    this.sas = new Float32Array(n);
    this.scale = new Float32Array(n);
    this.phase = new Float32Array(n);
    this.freq = new Float32Array(n);
    this.energy = new Float32Array(n);
    this.jumpAmp = new Float32Array(n);
    this.armTh = new Float32Array(n);
    this.localX = new Float32Array(n);
    this.armUp = new Uint8Array(n);
    this.isSteward = new Uint8Array(n);
    this.isStanding = new Uint8Array(n);
    this.legIdx = new Int32Array(n);
    this.torsoBuf = new Float32Array(n * 16);
    this.headBuf = new Float32Array(n * 16);
    this.armsDownBuf = new Float32Array(n * 16);
    this.armsUpBuf = new Float32Array(n * 16);

    const torsoColors = new Float32Array(n * 4);
    const headColors = new Float32Array(n * 4);
    const armsColors = new Float32Array(n * 4);
    let seatedCount = 0;
    let standingCount = 0;
    for (let i = 0; i < n; i++) {
      const s = seeds[i];
      if (s.standing) this.legIdx[i] = standingCount++;
      else this.legIdx[i] = seatedCount++;
      this.localX[i] = s.lx;
      this.wx[i] = s.wx;
      this.wy[i] = s.wy;
      this.wz[i] = s.wz;
      this.cas[i] = Math.cos(s.yaw) * s.scale;
      this.sas[i] = Math.sin(s.yaw) * s.scale;
      this.scale[i] = s.scale;
      this.phase[i] = s.phase;
      this.freq[i] = s.freq;
      this.energy[i] = s.energy;
      this.jumpAmp[i] = s.jumpAmp;
      this.armTh[i] = s.armTh;
      this.isSteward[i] = s.steward ? 1 : 0;
      this.isStanding[i] = s.standing ? 1 : 0;
      const o = i * 4;
      torsoColors[o] = s.shirt.r;
      torsoColors[o + 1] = s.shirt.g;
      torsoColors[o + 2] = s.shirt.b;
      torsoColors[o + 3] = 1;
      armsColors[o] = s.shirt.r;
      armsColors[o + 1] = s.shirt.g;
      armsColors[o + 2] = s.shirt.b;
      armsColors[o + 3] = 1;
      headColors[o] = s.skin.r;
      headColors[o + 1] = s.skin.g;
      headColors[o + 2] = s.skin.b;
      headColors[o + 3] = 1;
    }
    this.seatedLegBuf = new Float32Array(seatedCount * 16);
    this.standingLegBuf = new Float32Array(standingCount * 16);
    const seatedLegColors = new Float32Array(seatedCount * 4);
    const standingLegColors = new Float32Array(standingCount * 4);
    for (let i = 0; i < n; i++) {
      const s = seeds[i];
      const p = s.pants;
      if (s.standing) {
        const o = this.legIdx[i] * 4;
        standingLegColors[o] = p.r;
        standingLegColors[o + 1] = p.g;
        standingLegColors[o + 2] = p.b;
        standingLegColors[o + 3] = 1;
      } else {
        const o = this.legIdx[i] * 4;
        seatedLegColors[o] = p.r;
        seatedLegColors[o + 1] = p.g;
        seatedLegColors[o + 2] = p.b;
        seatedLegColors[o + 3] = 1;
      }
    }

    // ---- initial base matrices (also used to compute valid bounding boxes) ----
    const writeBase = (buf: Float32Array, idx: number, i: number, localY: number, legBuf: boolean) => {
      const sc = this.scale[i];
      const cas = this.cas[i];
      const sas = this.sas[i];
      const o = idx * 16;
      // R = Ry(yaw) * S, row-vector convention (translation at 12..14)
      buf[o] = cas;
      buf[o + 1] = 0;
      buf[o + 2] = -sas;
      buf[o + 3] = 0;
      buf[o + 4] = 0;
      buf[o + 5] = sc;
      buf[o + 6] = 0;
      buf[o + 7] = 0;
      buf[o + 8] = sas;
      buf[o + 9] = 0;
      buf[o + 10] = cas;
      buf[o + 11] = 0;
      buf[o + 12] = this.wx[i];
      buf[o + 13] = this.wy[i] + localY * sc;
      buf[o + 14] = this.wz[i];
      buf[o + 15] = 1;
      void legBuf;
    };
    for (let i = 0; i < n; i++) {
      writeBase(this.torsoBuf, i, i, 0, false);
      writeBase(this.headBuf, i, i, 0, false);
      writeBase(this.armsDownBuf, i, i, 0.47, false);
      // armsUp is seeded with base matrices so its bounding box covers the stands,
      // then zeroed until someone raises their arms.
      writeBase(this.armsUpBuf, i, i, 0.47, false);
      const legBuf = this.isStanding[i] ? this.standingLegBuf : this.seatedLegBuf;
      writeBase(legBuf, this.legIdx[i], i, 0, true);
    }

    // ---- meshes ----
    const crowdMat = this.crowdMat!;
    const torsoMesh = this.createMesh('crowdTorso', buildTorsoGeo(), crowdMat);
    const headMesh = this.createMesh('crowdHead', buildHeadGeo(), crowdMat);
    const armsDownMesh = this.createMesh('crowdArmsDown', buildArmsGeo(false), crowdMat);
    const armsUpMesh = this.createMesh('crowdArmsUp', buildArmsGeo(true), crowdMat);
    const seatedLegMesh = this.createMesh('crowdLegsSeated', buildSeatedLegsGeo(), crowdMat);
    const standingLegMesh = this.createMesh('crowdLegsStanding', buildStandingLegsGeo(), crowdMat);
    this.torsoMesh = torsoMesh;
    this.headMesh = headMesh;
    this.armsDownMesh = armsDownMesh;
    this.armsUpMesh = armsUpMesh;
    this.seatedLegMesh = seatedLegMesh;
    this.standingLegMesh = standingLegMesh;

    const bind = (mesh: Mesh, matBuf: Float32Array, colBuf: Float32Array) => {
      mesh.thinInstanceSetBuffer('matrix', matBuf, 16, false);
      mesh.thinInstanceSetBuffer('color', colBuf, 4, true);
    };
    bind(torsoMesh, this.torsoBuf, torsoColors);
    bind(headMesh, this.headBuf, headColors);
    bind(armsDownMesh, this.armsDownBuf, armsColors);
    bind(armsUpMesh, this.armsUpBuf, armsColors);
    bind(seatedLegMesh, this.seatedLegBuf, seatedLegColors);
    bind(standingLegMesh, this.standingLegBuf, standingLegColors);
    // zero the arms-up buffer (all arms start down) after its bounds were computed
    this.armsUpBuf.fill(0);
    armsUpMesh.thinInstanceBufferUpdated('matrix');

    // ---- flags (two thin-instanced batches, one per colour style) ----
    this.flags = flags;
    this.flagMeshes = [];
    this.flagBufs = [];
    this.flagSlots = [];
    for (let style = 0; style < 2; style++) {
      const slots: number[] = [];
      for (let f = 0; f < flags.length; f++) if (flags[f].style === style) slots.push(f);
      if (slots.length === 0) continue;
      const buf = new Float32Array(slots.length * 16);
      for (let k = 0; k < slots.length; k++) {
        const f = flags[slots[k]];
        this.writeFlagMatrix(buf, k, f.fx, f.fy, f.fz, f.yaw, 0.12);
      }
      const mesh = this.createMesh(`crowdFlags${style}`, buildFlagGeo(style as 0 | 1), this.flagMat!);
      mesh.thinInstanceSetBuffer('matrix', buf, 16, false);
      mesh.thinInstanceRefreshBoundingInfo(true);
      this.flagMeshes.push(mesh);
      this.flagBufs.push(buf);
      this.flagSlots.push(slots);
    }

    // ---- phone lights ----
    const phoneCount = Math.min(phoneSeeds.length, 72);
    this.phoneCount = phoneCount;
    if (phoneCount > 0) {
      this.phoneBuf = new Float32Array(phoneCount * 16);
      this.phoneBX = new Float32Array(phoneCount);
      this.phoneBY = new Float32Array(phoneCount);
      this.phoneBZ = new Float32Array(phoneCount);
      this.phoneCas = new Float32Array(phoneCount);
      this.phoneSas = new Float32Array(phoneCount);
      this.phonePhase = new Float32Array(phoneCount);
      this.phoneStand = new Uint8Array(phoneCount);
      this.phoneRnd = new Float32Array(phoneCount);
      this.phoneVisible = new Uint8Array(phoneCount);
      const phoneColors = new Float32Array(phoneCount * 4);
      for (let k = 0; k < phoneCount; k++) {
        const i = phoneSeeds[k];
        const s = seeds[i];
        const side = rng() < 0.5 ? -1 : 1;
        const sc = s.scale;
        const ox = side * 0.27 * sc;
        const oy = 0.8 * sc;
        const oz = -0.13 * sc;
        const cas = this.cas[i];
        const sas = this.sas[i];
        this.phoneCas[k] = cas;
        this.phoneSas[k] = sas;
        this.phoneBX[k] = this.wx[i] + ox * (cas / sc) + oz * (sas / sc);
        this.phoneBY[k] = this.wy[i] + oy;
        this.phoneBZ[k] = this.wz[i] - ox * (sas / sc) + oz * (cas / sc);
        this.phonePhase[k] = rng() * Math.PI * 2;
        this.phoneStand[k] = s.stand;
        this.phoneRnd[k] = rng();
        const warm = rng();
        phoneColors[k * 4] = 0.85 + 0.15 * warm;
        phoneColors[k * 4 + 1] = 0.88 + 0.1 * warm;
        phoneColors[k * 4 + 2] = 1.0 - 0.15 * warm;
        phoneColors[k * 4 + 3] = 1;
        this.writePhoneMatrix(k, this.phoneBX[k], this.phoneBY[k], this.phoneBZ[k], cas, sas);
      }
      const pmesh = this.createMesh('crowdPhones', buildPhoneGeo(), this.phoneMat!);
      pmesh.thinInstanceSetBuffer('matrix', this.phoneBuf, 16, false);
      pmesh.thinInstanceSetBuffer('color', phoneColors, 4, true);
      this.phoneMesh = pmesh;
      // zero after bounds computed: phones stay off until night + cheering
      this.phoneBuf.fill(0);
      pmesh.thinInstanceBufferUpdated('matrix');
    }
  }

  private createMesh(name: string, geo: GeoBuf, mat: PBRMaterial): Mesh {
    const mesh = new Mesh(name, this.scene);
    const vd = new VertexData();
    vd.positions = geo.pos;
    vd.normals = geo.nrm;
    vd.colors = geo.col;
    vd.indices = geo.idx;
    vd.applyToMesh(mesh, false);
    mesh.useVertexColors = true;
    mesh.hasVertexAlpha = false;
    mesh.material = mat;
    mesh.isPickable = false;
    mesh.receiveShadows = false;
    mesh.parent = this.root;
    this.meshes.push(mesh);
    return mesh;
  }

  // -------------------------------------------------------------------------
  // Matrix writers (zero allocation)
  // -------------------------------------------------------------------------

  private writeFlagMatrix(buf: Float32Array, idx: number, x: number, y: number, z: number, yaw: number, roll: number): void {
    const ca = Math.cos(yaw);
    const sa = Math.sin(yaw);
    const cr = Math.cos(roll);
    const sr = Math.sin(roll);
    const o = idx * 16;
    // R = Rz(roll) * Ry(yaw) in row-vector convention
    buf[o] = ca * cr;
    buf[o + 1] = sr;
    buf[o + 2] = -sa * cr;
    buf[o + 3] = 0;
    buf[o + 4] = -ca * sr;
    buf[o + 5] = cr;
    buf[o + 6] = sa * sr;
    buf[o + 7] = 0;
    buf[o + 8] = sa;
    buf[o + 9] = 0;
    buf[o + 10] = ca;
    buf[o + 11] = 0;
    buf[o + 12] = x;
    buf[o + 13] = y;
    buf[o + 14] = z;
    buf[o + 15] = 1;
  }

  private writePhoneMatrix(idx: number, x: number, y: number, z: number, cas: number, sas: number): void {
    const buf = this.phoneBuf;
    const o = idx * 16;
    const sc = Math.sqrt(cas * cas + sas * sas);
    buf[o] = cas;
    buf[o + 1] = 0;
    buf[o + 2] = -sas;
    buf[o + 3] = 0;
    buf[o + 4] = 0;
    buf[o + 5] = sc;
    buf[o + 6] = 0;
    buf[o + 7] = 0;
    buf[o + 8] = sas;
    buf[o + 9] = 0;
    buf[o + 10] = cas;
    buf[o + 11] = 0;
    buf[o + 12] = x;
    buf[o + 13] = y;
    buf[o + 14] = z;
    buf[o + 15] = 1;
  }

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  /** Global crowd excitement 0..1 (smoothed); useful for audio mixing. */
  public get cheerIntensity(): number {
    return this.cheerGlobal;
  }

  /** Per-stand cheer 0..1 (0 = east grandstand, 1 = west grandstand). */
  public getStandCheer(stand: number): number {
    const st = this.stands[stand];
    return st ? Math.min(1, Math.max(0, st.cheer)) : 0;
  }

  public getDebugStats(): {
    spectators: number;
    seated: number;
    standing: number;
    flags: number;
    phones: number;
    meshes: number;
    triangles: number;
  } {
    let tris = 0;
    for (const m of this.meshes) {
      if (m.isDisposed()) continue;
      const idx = m.getTotalIndices();
      const inst = m.hasThinInstances ? m.thinInstanceCount : 1;
      tris += (idx / 3) * inst;
    }
    let seated = 0;
    for (let i = 0; i < this.n; i++) if (!this.isStanding[i]) seated++;
    return {
      spectators: this.n,
      seated,
      standing: this.n - seated,
      flags: this.flags.length,
      phones: this.phoneCount,
      meshes: this.meshes.length,
      triangles: Math.round(tris),
    };
  }

  /**
   * @param dt       frame delta time in seconds
   * @param carPos   player car world position
   * @param speed    player car forward speed (m/s, sign ignored)
   * @param racePhase 'ready' | 'countdown' | 'racing'
   * @param nightFactor 0 by day → 1 at full night
   * @param greenFlash remaining seconds of the green-light flash (0 when off)
   */
  public update(
    dt: number,
    carPos: { x: number; y: number; z: number } | null,
    speed: number,
    racePhase?: string,
    nightFactor = 0,
    greenFlash = 0,
  ): void {
    if (this.disposed) return;
    const step = dt > 0 ? Math.min(dt, 0.1) : 0;
    if (step <= 0) return;
    this.time += step;
    const t = this.time;
    const absSpeed = Math.abs(speed);
    const speedN = Math.min(1, absSpeed / 36);
    const carX = carPos ? carPos.x : 0;
    const carZ = carPos ? carPos.z : 1e6;

    // --- event pulses ---
    const phase = racePhase ?? '';
    if (phase === 'countdown' && this.prevPhase !== 'countdown') this.countdownTime = 0;
    if (phase === 'countdown') this.countdownTime += step;
    if (phase === 'racing' && this.prevPhase !== 'racing' && this.prevPhase !== '') {
      // green light: start line euphoria
      this.greenPulse = 1;
      for (const st of this.stands) {
        st.waveStart = t;
        st.waveNext = t + 15 + Math.random() * 7;
      }
    }
    if (greenFlash > 0.01) {
      const gp = Math.min(1, 0.3 + greenFlash / 2.2);
      if (gp > this.greenPulse) this.greenPulse = gp;
    } else {
      this.greenPulse *= Math.exp(-step * 0.42);
      if (this.greenPulse < 0.005) this.greenPulse = 0;
    }
    const ds = absSpeed - this.prevSpeed;
    if (step > 0 && ds > 0.09 && absSpeed > 7) {
      // throttle stab / launch kick
      this.boostPulse = Math.min(0.8, this.boostPulse + Math.min(0.45, ds * 3.2));
    }
    this.boostPulse *= Math.exp(-step * 1.35);
    this.prevSpeed = absSpeed;
    this.prevPhase = phase;

    // --- night look ---
    const night = Math.min(1, Math.max(0, nightFactor));
    if (Math.abs(night - this.appliedNight) > 0.02) {
      this.appliedNight = night;
      if (this.crowdMat) this.crowdMat.emissiveIntensity = 0.008 + night * 0.085;
      if (this.flagMat) this.flagMat.emissiveIntensity = 0.012 + night * 0.08;
    }
    if (Math.abs(night - this.appliedPhoneNight) > 0.06) {
      this.appliedPhoneNight = night;
      if (this.phoneMat) {
        const b = 0.6 + 0.4 * night;
        this.phoneMat.albedoColor.set(b * 0.98, b * 0.94, b * 0.84);
      }
    }

    // --- per-stand excitement + animation tick ---
    let anyCrowdDirty = false;
    let closestDist = 1e9;
    let maxCheer = 0;
    const countdownN = Math.min(1, this.countdownTime / 4.25);

    for (let s = 0; s < this.stands.length; s++) {
      const st = this.stands[s];
      const dx = carX - st.spec.cx;
      const dz = carZ - st.spec.cz;
      const dist = Math.sqrt(dx * dx + dz * dz);
      if (dist < closestDist) closestDist = dist;
      const raw = 1 - (dist - 14) / 86; // 1 within 14 m → 0 at 100 m
      const prox = raw <= 0 ? 0 : raw >= 1 ? 1 : raw;

      let target = 0.06;
      if (prox > 0) {
        let bonus = 0;
        if (absSpeed > 20) bonus = Math.min(1, (absSpeed - 20) / 18) * 0.18 * prox;
        target += prox * (0.24 + 0.48 * speedN) + bonus;
        target += this.boostPulse * 0.4 * prox;
      }
      if (phase === 'countdown') {
        target = Math.max(target, 0.14 + 0.34 * countdownN * (0.35 + 0.65 * prox));
      }
      if (this.greenPulse > 0.01) {
        target = Math.max(target, 0.22 + 0.72 * this.greenPulse);
      }
      if (target > 1) target = 1;
      const blend = 1 - Math.exp(-step / 0.32);
      st.cheer += (target - st.cheer) * blend;
      if (st.cheer > maxCheer) maxCheer = st.cheer;

      // wave ("ola") trigger
      if (st.cheer > 0.45 && t > st.waveNext) {
        st.waveStart = t;
        st.waveDir = -st.waveDir;
        st.waveNext = t + 14 + Math.random() * 9;
      }

      st.accum += step;
      const interval = dist < 110 ? 1 / 30 : dist < 260 ? 1 / 10 : 1 / 6;
      if (st.accum >= interval) {
        st.accum = st.accum % interval;
        this.updateStand(st, s, t);
        anyCrowdDirty = true;
      }
    }
    this.cheerGlobal = maxCheer;

    if (anyCrowdDirty) {
      this.torsoMesh?.thinInstanceBufferUpdated('matrix');
      this.headMesh?.thinInstanceBufferUpdated('matrix');
      this.armsDownMesh?.thinInstanceBufferUpdated('matrix');
      this.armsUpMesh?.thinInstanceBufferUpdated('matrix');
      this.seatedLegMesh?.thinInstanceBufferUpdated('matrix');
      this.standingLegMesh?.thinInstanceBufferUpdated('matrix');
    }

    // --- flags ---
    this.flagAccum += step;
    const flagInterval = closestDist < 140 ? 1 / 30 : 1 / 10;
    if (this.flagAccum >= flagInterval) {
      this.flagAccum = this.flagAccum % flagInterval;
      this.updateFlags(t);
    }

    // --- phone lights ---
    this.phoneAccum += step;
    if (this.phoneAccum >= 1 / 8) {
      this.phoneAccum = 0;
      this.updatePhones(t, night);
    }
  }

  // -------------------------------------------------------------------------
  // Per-stand animation
  // -------------------------------------------------------------------------

  private updateStand(st: StandState, standIdx: number, t: number): void {
    const start = st.start;
    const end = st.end;
    const cheer = st.cheer > 1 ? 1 : st.cheer;
    const waveAge = t - st.waveStart;
    const waveOn = waveAge >= 0 && waveAge < WAVE_TRAVEL + 0.9;
    let wavePos = 0;
    if (waveOn) {
      const prog = waveAge / WAVE_TRAVEL;
      wavePos = st.waveDir > 0 ? -WAVE_SPAN + 2 * WAVE_SPAN * prog : WAVE_SPAN - 2 * WAVE_SPAN * prog;
    }
    const invSig = 1 / WAVE_HALF_WIDTH;
    const torsoBuf = this.torsoBuf;
    const headBuf = this.headBuf;
    const armsDownBuf = this.armsDownBuf;
    const armsUpBuf = this.armsUpBuf;
    const zero = this.zeroMat;

    for (let i = start; i < end; i++) {
      const lx = this.localX[i];
      let e = cheer * this.energy[i];
      if (waveOn) {
        const wd = (lx - wavePos) * invSig;
        e += Math.exp(-wd * wd) * 0.95;
      }
      if (e > 1) e = 1;

      // arms state machine with hysteresis
      let up = this.armUp[i];
      if (this.isSteward[i]) {
        up = 0;
      } else if (up) {
        if (e < this.armTh[i] - 0.09) up = 0;
      } else if (e > this.armTh[i]) {
        up = 1;
      }
      const toggled = up !== this.armUp[i];
      if (toggled) this.armUp[i] = up;

      const ph = this.phase[i];
      let yOff = 0;
      let roll: number;
      if (e > 0.28) {
        const bounce = Math.sin(t * this.freq[i] + ph);
        if (bounce > 0) yOff = bounce * this.jumpAmp[i] * (e * 0.9 + 0.1);
        roll = Math.sin(t * (1.5 + 1.3 * e) + ph * 1.7) * (0.03 + 0.1 * e);
      } else {
        roll = Math.sin(t * 0.85 + ph) * 0.022;
      }

      const cr = Math.cos(roll);
      const sr = Math.sin(roll);
      const sc = this.scale[i];
      const cas = this.cas[i];
      const sas = this.sas[i];
      // R = Rz(roll) * Ry(yaw), scaled — Babylon row-vector matrix
      const m00 = cas * cr;
      const m01 = sc * sr;
      const m02 = -sas * cr;
      const m10 = -cas * sr;
      const m11 = sc * cr;
      const m12 = sas * sr;
      const m20 = sas;
      const m22 = cas;

      const px = this.wx[i];
      const py = this.wy[i] + yOff;
      const pz = this.wz[i];
      const o = i * 16;

      torsoBuf[o] = m00;
      torsoBuf[o + 1] = m01;
      torsoBuf[o + 2] = m02;
      torsoBuf[o + 3] = 0;
      torsoBuf[o + 4] = m10;
      torsoBuf[o + 5] = m11;
      torsoBuf[o + 6] = m12;
      torsoBuf[o + 7] = 0;
      torsoBuf[o + 8] = m20;
      torsoBuf[o + 9] = 0;
      torsoBuf[o + 10] = m22;
      torsoBuf[o + 11] = 0;
      torsoBuf[o + 12] = px;
      torsoBuf[o + 13] = py;
      torsoBuf[o + 14] = pz;
      torsoBuf[o + 15] = 1;

      for (let k = 0; k < 16; k++) headBuf[o + k] = torsoBuf[o + k];

      // legs (seated / standing buffers are indexed separately)
      const legBuf = this.isStanding[i] ? this.standingLegBuf : this.seatedLegBuf;
      const lo = this.legIdx[i] * 16;
      legBuf[lo] = m00;
      legBuf[lo + 1] = m01;
      legBuf[lo + 2] = m02;
      legBuf[lo + 3] = 0;
      legBuf[lo + 4] = m10;
      legBuf[lo + 5] = m11;
      legBuf[lo + 6] = m12;
      legBuf[lo + 7] = 0;
      legBuf[lo + 8] = m20;
      legBuf[lo + 9] = 0;
      legBuf[lo + 10] = m22;
      legBuf[lo + 11] = 0;
      legBuf[lo + 12] = px;
      legBuf[lo + 13] = py;
      legBuf[lo + 14] = pz;
      legBuf[lo + 15] = 1;

      // arms: authored around the shoulder pivot at local y = 0.47
      const ax = px + m10 * 0.47;
      const ay = py + m11 * 0.47;
      const az = pz + m12 * 0.47;
      const active = up ? armsUpBuf : armsDownBuf;
      const inactive = up ? armsDownBuf : armsUpBuf;
      active[o] = m00;
      active[o + 1] = m01;
      active[o + 2] = m02;
      active[o + 3] = 0;
      active[o + 4] = m10;
      active[o + 5] = m11;
      active[o + 6] = m12;
      active[o + 7] = 0;
      active[o + 8] = m20;
      active[o + 9] = 0;
      active[o + 10] = m22;
      active[o + 11] = 0;
      active[o + 12] = ax;
      active[o + 13] = ay;
      active[o + 14] = az;
      active[o + 15] = 1;
      if (toggled) {
        inactive[o] = 0;
        inactive[o + 1] = 0;
        inactive[o + 2] = 0;
        inactive[o + 3] = 0;
        inactive[o + 4] = 0;
        inactive[o + 5] = 0;
        inactive[o + 6] = 0;
        inactive[o + 7] = 0;
        inactive[o + 8] = 0;
        inactive[o + 9] = 0;
        inactive[o + 10] = 0;
        inactive[o + 11] = 0;
        inactive[o + 12] = 0;
        inactive[o + 13] = 0;
        inactive[o + 14] = 0;
        inactive[o + 15] = 0;
      }
    }
    void zero;
    void standIdx;
  }

  private updateFlags(t: number): void {
    for (let m = 0; m < this.flagMeshes.length; m++) {
      const buf = this.flagBufs[m];
      const slots = this.flagSlots[m];
      const mesh = this.flagMeshes[m];
      if (!mesh || mesh.isDisposed()) continue;
      for (let k = 0; k < slots.length; k++) {
        const f = this.flags[slots[k]];
        const st = this.stands[f.stand];
        const cheer = st.cheer;
        const swayYaw = Math.sin(t * 2.4 + f.phase) * (0.16 + 0.22 * cheer);
        const swayRoll = 0.13 + Math.sin(t * 3.1 + f.phase * 1.3) * (0.14 + 0.2 * cheer);
        const bob = cheer > 0.3 ? Math.max(0, Math.sin(t * f.freq + f.phase)) * 0.16 * cheer : 0;
        this.writeFlagMatrix(buf, k, f.fx, f.fy + bob, f.fz, f.yaw + swayYaw, swayRoll);
      }
      mesh.thinInstanceBufferUpdated('matrix');
    }
  }

  private updatePhones(t: number, night: number): void {
    if (!this.phoneMesh) return;
    const buf = this.phoneBuf;
    const base = 0.55 + 0.45 * night;
    // NOTE: material albedo is driven from the night factor in update().
    void base;
    for (let k = 0; k < this.phoneCount; k++) {
      const st = this.stands[this.phoneStand[k]];
      const cheer = st.cheer;
      const want =
        night > 0.2 && (this.phoneVisible[k] === 1 ? cheer * 1.15 + this.phoneRnd[k] * 0.55 > 0.4 : cheer * 1.15 + this.phoneRnd[k] * 0.55 > 0.48)
          ? 1
          : 0;
      this.phoneVisible[k] = want;
      const o = k * 16;
      if (!want) {
        if (buf[o + 15] !== 0) {
          for (let j = 0; j < 16; j++) buf[o + j] = 0;
        }
        continue;
      }
      const flicker = 0.86 + 0.14 * Math.sin(t * 6.5 + this.phonePhase[k]);
      const bob = Math.sin(t * 4.2 + this.phonePhase[k]) * 0.05 * cheer;
      const x = this.phoneBX[k];
      const y = this.phoneBY[k] + bob;
      const z = this.phoneBZ[k];
      const cas = this.phoneCas[k] * flicker;
      const sas = this.phoneSas[k] * flicker;
      const sc = flicker;
      buf[o] = cas;
      buf[o + 1] = 0;
      buf[o + 2] = -sas;
      buf[o + 3] = 0;
      buf[o + 4] = 0;
      buf[o + 5] = sc;
      buf[o + 6] = 0;
      buf[o + 7] = 0;
      buf[o + 8] = sas;
      buf[o + 9] = 0;
      buf[o + 10] = cas;
      buf[o + 11] = 0;
      buf[o + 12] = x;
      buf[o + 13] = y;
      buf[o + 14] = z;
      buf[o + 15] = 1;
    }
    this.phoneMesh.thinInstanceBufferUpdated('matrix');
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const g = globalThis as unknown as { __grandstandCrowd?: GrandstandCrowd };
    if (g.__grandstandCrowd === this) delete g.__grandstandCrowd;
    for (const m of this.meshes) {
      if (!m.isDisposed()) m.dispose();
    }
    this.meshes.length = 0;
    this.flagMeshes = [];
    this.flagBufs = [];
    this.flagSlots = [];
    this.flagBufs = [];
    this.crowdMat?.dispose();
    this.crowdMat = null;
    this.flagMat?.dispose();
    this.flagMat = null;
    this.phoneMat?.dispose();
    this.phoneMat = null;
    this.root.dispose();
  }
}
