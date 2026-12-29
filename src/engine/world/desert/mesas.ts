// ————————————————————————————————————————————————————————————————————————————
// DESERT SCENERY — monumental sandstone mesas / buttes (postcard backdrops)
// 3-5 formations, 45-70 m tall, 100-140 m wide, positioned by lap progress on
// the OUTER side of the ring 100-160 m from the centreline so each reserved
// straight gets its own skyline. Flat-shaded, strata bands via vertex colours.
// ————————————————————————————————————————————————————————————————————————————
import { Mesh, PBRMaterial, Scene, TransformNode } from '@babylonjs/core';
import { GeoBuilder, type RGB, hash01, lin, mixRGB, scaleRGB } from './geometry';
import { groundHeightAt } from '../mapLayout';
import { roadClear, siteAt } from './track';

const C_BASE = lin('#6f3222');
const C_TERRA = lin('#b5532f');
const C_RED_DARK = lin('#8f3b26');
const C_RED = lin('#a8452c');
const C_OCHRE = lin('#d9924a');
const C_CAP = lin('#d9b071');
const C_CLIFF = lin('#7a3524');

interface ProfileLevel {
  yf: number;
  rf: number;
  col: RGB;
}

const LEVELS: ProfileLevel[] = [
  { yf: -0.3, rf: 1.14, col: C_BASE },
  { yf: 0.0, rf: 1.0, col: C_BASE },
  { yf: 0.1, rf: 0.86, col: mixRGB(C_BASE, C_TERRA, 0.6) },
  { yf: 0.13, rf: 0.8, col: C_CLIFF },
  { yf: 0.4, rf: 0.77, col: C_TERRA },
  { yf: 0.43, rf: 0.71, col: C_RED_DARK },
  { yf: 0.62, rf: 0.69, col: C_RED },
  { yf: 0.65, rf: 0.64, col: C_OCHRE },
  { yf: 0.86, rf: 0.62, col: mixRGB(C_OCHRE, C_CAP, 0.4) },
  { yf: 0.885, rf: 0.59, col: C_CAP },
  { yf: 0.985, rf: 0.575, col: C_CAP },
];
/** Top ring height fraction (cap fans sit just above this). */
const TOP_YF = 0.985;

export interface MesaLobe {
  /** local offset (metres) from the mesa origin */
  ox: number;
  oz: number;
  rx: number;
  rz: number;
  h: number;
  seed: number;
  yaw: number;
}

export interface MesaSpec {
  id: string;
  progress: number;
  lateral: number;
  /** main lobe */
  rx: number;
  rz: number;
  h: number;
  seed: number;
  yaw: number;
  lobes?: MesaLobe[];
}

const PRIMARY_SEGMENTS = 18;

function appendMass(buf: GeoBuilder, lobe: MesaLobe): void {
  const N = PRIMARY_SEGMENTS;
  const cosY = Math.cos(lobe.yaw), sinY = Math.sin(lobe.yaw);
  const s1 = lobe.seed * 1.7, s2 = lobe.seed * 2.9, s3 = lobe.seed * 4.3;
  const shape = (a: number, jitter: number): number =>
    (1 + 0.085 * Math.sin(3 * a + s1) + 0.055 * Math.sin(5 * a + s2) + 0.03 * Math.sin(7 * a + s3)) * (1 + jitter);
  const topH = (a: number): number => lobe.h * (1 + 0.045 * Math.sin(3 * a + s1 + 0.8) + 0.028 * Math.sin(8 * a + s3));

  const ringPts: Array<Array<[number, number, number]>> = [];
  for (let l = 0; l < LEVELS.length; l++) {
    const lv = LEVELS[l];
    const ring: Array<[number, number, number]> = [];
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2;
      // Cliff faces get a tiny per-level wobble so strata don't read as perfect extrusions
      const wobble = l >= 3 && l <= 9 ? (hash01(l, i, lobe.seed) - 0.5) * 0.045 : 0;
      const r = shape(a, wobble) * lv.rf;
      const ex = lobe.rx * r * Math.cos(a);
      const ez = lobe.rz * r * Math.sin(a);
      const x = lobe.ox + ex * cosY + ez * sinY;
      const z = lobe.oz - ex * sinY + ez * cosY;
      const y = lv.yf >= 0.88 ? topH(a) * (lv.yf / TOP_YF) : lv.yf * lobe.h;
      ring.push([x, y, z]);
    }
    ringPts.push(ring);
  }

  for (let l = 0; l < LEVELS.length - 1; l++) {
    const r0 = ringPts[l], r1 = ringPts[l + 1];
    const c0 = LEVELS[l].col, c1 = LEVELS[l + 1].col;
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N;
      const a = ((i + 0.5) / N) * Math.PI * 2;
      const ex = Math.cos(a) * cosY + Math.sin(a) * sinY;
      const ez = -Math.cos(a) * sinY + Math.sin(a) * cosY;
      // face colour: midpoint of the two levels + strata jitter + darkening near the base
      let col = mixRGB(c0, c1, 0.5);
      const jitter = 0.9 + 0.2 * hash01(l * 13 + 1, i, lobe.seed + 7);
      const ao = l <= 1 ? 0.82 + l * 0.09 : 1;
      col = scaleRGB(col, jitter * ao);
      // steepness cue: slightly darker cliff bands than benches
      const hint: [number, number, number] = [ex, l === 0 ? -0.4 : 0.12, ez];
      buf.quad(r0[i], r0[j], r1[j], r1[i], col, hint);
    }
  }

  // Flat irregular cap (triangle fan around a barely raised centre)
  const top = ringPts[ringPts.length - 1];
  const center: [number, number, number] = [lobe.ox, lobe.h * 0.992, lobe.oz];
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N;
    const jitter = 0.93 + 0.14 * hash01(i, 77, lobe.seed);
    buf.tri(top[i], top[j], center, scaleRGB(C_CAP, jitter), [0, 1, 0]);
  }
}

/** Build one mesa (main mass + optional shoulder lobes) into a single mesh. */
export function buildMesaMesh(
  scene: Scene,
  parent: TransformNode,
  material: PBRMaterial,
  spec: MesaSpec,
  isUnderMountain?: (x: number, z: number, margin?: number) => boolean,
): Mesh | null {
  const site = siteAt(spec.progress, spec.lateral);
  if (!roadClear(site.x, site.z, Math.max(60, spec.lateral * 0.55))) return null;
  if (isUnderMountain?.(site.x, site.z, 0)) return null;
  const buf = new GeoBuilder();
  appendMass(buf, {
    ox: 0,
    oz: 0,
    rx: spec.rx,
    rz: spec.rz,
    h: spec.h,
    seed: spec.seed,
    yaw: 0,
  });
  if (spec.lobes) for (const l of spec.lobes) appendMass(buf, l);
  const mesh = buf.finalize(`desertMesa_${spec.id}`, null, material, scene, { receiveShadows: false });
  const baseY = site.y - 3;
  const node = new TransformNode(`desertMesaNode_${spec.id}`, scene);
  node.parent = parent;
  node.position.set(site.x, baseY, site.z);
  node.rotation.y = site.yaw + spec.yaw;
  mesh.parent = node;
  mesh.name = `desertMesa_${spec.id}`;
  return mesh;
}

/**
 * The five postcard mesas. Progress values are lap progress from the finish line;
 * lateral offsets are metres OUTWARD from the centreline.
 */
export const DESERT_MESA_SPECS: MesaSpec[] = [
  {
    // Start straight / T1 sweeper (t≈0.05) — left skyline while launching down the pit straight
    id: 'largada',
    progress: 0.145,
    lateral: 140,
    rx: 62,
    rz: 44,
    h: 58,
    seed: 3.1,
    yaw: 0.12,
    lobes: [
      { ox: 40, oz: 26, rx: 32, rz: 24, h: 34, seed: 57.3, yaw: 0.4 },
      { ox: -46, oz: 18, rx: 26, rz: 20, h: 24, seed: 91.7, yaw: -0.3 },
    ],
  },
  {
    // North straight / chicane (t≈0.22) — rim mesa behind the stone arch
    id: 'norte',
    progress: 0.205,
    lateral: 112,
    rx: 58,
    rz: 42,
    h: 64,
    seed: 17.4,
    yaw: -0.1,
    lobes: [
      { ox: -42, oz: -10, rx: 30, rz: 24, h: 38, seed: 23.9, yaw: 0.5 },
    ],
  },
  {
    // North-east corner — companion of "norte", tucked off the arch sightline
    id: 'nordeste',
    progress: 0.335,
    lateral: 110,
    rx: 54,
    rz: 40,
    h: 52,
    seed: 41.8,
    yaw: 0.2,
    lobes: [
      { ox: 34, oz: 14, rx: 28, rz: 22, h: 30, seed: 61.2, yaw: -0.4 },
    ],
  },
  {
    // "Reta das Mesas" (t≈0.42) → S-bends entry — the giant on the east rim, postcard of the long straight
    id: 'leste',
    progress: 0.5,
    lateral: 110,
    rx: 60,
    rz: 44,
    h: 70,
    seed: 73.5,
    yaw: -0.18,
    lobes: [
      { ox: -38, oz: -30, rx: 34, rz: 26, h: 42, seed: 83.1, yaw: 0.3 },
      { ox: 34, oz: 24, rx: 26, rz: 22, h: 28, seed: 99.4, yaw: -0.2 },
    ],
  },
  {
    // South straight / hairpin exit (t≈0.65) — rim mesa on the southern wall
    id: 'sul',
    progress: 0.64,
    lateral: 108,
    rx: 58,
    rz: 44,
    h: 62,
    seed: 113.2,
    yaw: 0.08,
    lobes: [
      { ox: 40, oz: 16, rx: 30, rz: 24, h: 36, seed: 127.6, yaw: 0.35 },
    ],
  },
  {
    // Final sunset straight (t≈0.85..0.95) — western skyline against the low sun
    id: 'poente',
    progress: 0.905,
    lateral: 145,
    rx: 64,
    rz: 46,
    h: 60,
    seed: 149.3,
    yaw: 0.15,
    lobes: [
      { ox: -44, oz: 26, rx: 36, rz: 28, h: 40, seed: 163.8, yaw: -0.25 },
      { ox: 20, oz: -34, rx: 24, rz: 20, h: 22, seed: 177.2, yaw: 0.5 },
    ],
  },
];

export function buildMesas(
  scene: Scene,
  parent: TransformNode,
  material: PBRMaterial,
  shadowCasters: Mesh[],
  shadowGenerator: { addShadowCaster: (m: Mesh, includeDescendants?: boolean) => unknown } | null,
  isUnderMountain?: (x: number, z: number, margin?: number) => boolean,
): Mesh[] {
  const out: Mesh[] = [];
  for (const spec of DESERT_MESA_SPECS) {
    const mesh = buildMesaMesh(scene, parent, material, spec, isUnderMountain);
    if (!mesh) continue;
    out.push(mesh);
    shadowCasters.push(mesh);
    shadowGenerator?.addShadowCaster(mesh, false);
  }
  return out;
}

/** Debug helper: world position of a mesa site (used by the preview cameras). */
export function mesaSitePosition(progress: number, lateral: number): { x: number; z: number; y: number } {
  const s = siteAt(progress, lateral);
  return { x: s.x, z: s.z, y: groundHeightAt(s.x, s.z) };
}
