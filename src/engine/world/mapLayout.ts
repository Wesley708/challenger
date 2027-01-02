import { MAPS, getActiveMapDef, type MapId } from './mapDefs';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

// Active circuit definition (resolved once at module load: override > localStorage > 'coast').
const ACTIVE_MAP = getActiveMapDef();
const ACTIVE_MAP_ID: MapId = ACTIVE_MAP.id;
const IS_DESERT_TERRAIN = ACTIVE_MAP.theme === 'desert';
const IS_ALPINE_TERRAIN = ACTIVE_MAP.theme === 'alpine';

export const MAP_BOUNDS = {
  minX: -360,
  maxX: 690,
  minZ: -540,
  maxZ: 630,
};
Object.assign(MAP_BOUNDS, ACTIVE_MAP.bounds);

export const ROAD_WIDTH = 14.5;
export const WATER_LEVEL = -1.0;

// Control points come from mapDefs.ts (coast: ~3.7 km Costa da Serra, desert: ~3.35 km Cânion Vermelho).
// Both circuits start at (0,-135) heading +Z so car spawn (0,0,0) and the pit complex are shared.
const CIRCUIT_POINTS: Vec3[] = ACTIVE_MAP.circuitPoints.map((p) => ({ x: p.x, y: 0, z: p.z }));

function catmullCentripetal(p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3, t: number, tension = 0.45): Vec3 {
  const t2 = t * t;
  const t3 = t2 * t;
  const s = (1 - tension) * 0.5;
  const evalAxis = (a0: number, a1: number, a2: number, a3: number) => {
    const m1 = s * (a2 - a0);
    const m2 = s * (a3 - a1);
    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;
    return h00 * a1 + h10 * m1 + h01 * a2 + h11 * m2;
  };
  return {
    x: evalAxis(p0.x, p1.x, p2.x, p3.x),
    y: 0,
    z: evalAxis(p0.z, p1.z, p2.z, p3.z),
  };
}

// Build dense arc-length LUT so getSpacedCurvePoints produces uniform distance spacing
const ARC_SAMPLES = 2400;
const ARC_PTS: Vec3[] = [];
const ARC_LEN: number[] = [];
let TOTAL_CIRCUIT_LEN = 0;

(() => {
  const n = CIRCUIT_POINTS.length;
  let accum = 0;
  for (let i = 0; i <= ARC_SAMPLES; i++) {
    const u = (i / ARC_SAMPLES) * n;
    const seg = Math.floor(u) % n;
    const localT = u - Math.floor(u);
    const p0 = CIRCUIT_POINTS[(seg - 1 + n) % n];
    const p1 = CIRCUIT_POINTS[seg];
    const p2 = CIRCUIT_POINTS[(seg + 1) % n];
    const p3 = CIRCUIT_POINTS[(seg + 2) % n];
    const pt = catmullCentripetal(p0, p1, p2, p3, localT, 0.45);
    if (i > 0) {
      const prev = ARC_PTS[i - 1];
      accum += Math.hypot(pt.x - prev.x, pt.z - prev.z);
    }
    ARC_PTS.push(pt);
    ARC_LEN.push(accum);
  }
  TOTAL_CIRCUIT_LEN = accum;
})();

export function getCircuitLength(): number {
  return TOTAL_CIRCUIT_LEN;
}

export function getCurvePointAt(t: number): Vec3 {
  const wrapped = ((t % 1) + 1) % 1;
  const targetS = wrapped * TOTAL_CIRCUIT_LEN;
  let lo = 0;
  let hi = ARC_LEN.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (ARC_LEN[mid] <= targetS) lo = mid;
    else hi = mid;
  }
  const s0 = ARC_LEN[lo];
  const s1 = ARC_LEN[hi];
  const frac = s1 > s0 ? (targetS - s0) / (s1 - s0) : 0;
  const a = ARC_PTS[lo];
  const b = ARC_PTS[hi];
  return {
    x: a.x + (b.x - a.x) * frac,
    y: 0,
    z: a.z + (b.z - a.z) * frac,
  };
}

export function getCurveTangentAt(t: number): Vec3 {
  const eps = 0.0005;
  const p0 = getCurvePointAt(t - eps);
  const p1 = getCurvePointAt(t + eps);
  const dx = p1.x - p0.x;
  const dz = p1.z - p0.z;
  const len = Math.max(1e-5, Math.hypot(dx, dz));
  return { x: dx / len, y: 0, z: dz / len };
}

export function getSpacedCurvePoints(count: number): Vec3[] {
  const out: Vec3[] = [];
  for (let i = 0; i < count; i++) {
    out.push(getCurvePointAt(i / count));
  }
  return out;
}

export interface TrackWaypoint {
  t: number;
  s: number;
  x: number;
  z: number;
  tanX: number;
  tanZ: number;
  rightX: number;
  rightZ: number;
  curvature: number;
}

export const TRACK_WAYPOINTS: TrackWaypoint[] = [];
export let FINISH_T = 0;

(() => {
  const count = 600;
  const pts = getSpacedCurvePoints(count);
  const segLen = TOTAL_CIRCUIT_LEN / count;

  for (let i = 0; i < count; i++) {
    const curr = pts[i];
    const prev = pts[(i - 1 + count) % count];
    const next = pts[(i + 1) % count];
    const prev3 = pts[(i - 3 + count) % count];
    const next3 = pts[(i + 3) % count];

    const tx = next.x - prev.x;
    const tz = next.z - prev.z;
    const tlen = Math.max(1e-5, Math.hypot(tx, tz));
    const tanX = tx / tlen;
    const tanZ = tz / tlen;
    // Right-handed cross(tan, up(0,1,0)) = (-tanZ, 0, tanX)
    const rightX = -tanZ;
    const rightZ = tanX;

    const t1x = curr.x - prev3.x;
    const t1z = curr.z - prev3.z;
    const l1 = Math.max(1e-5, Math.hypot(t1x, t1z));
    const t2x = next3.x - curr.x;
    const t2z = next3.z - curr.z;
    const l2 = Math.max(1e-5, Math.hypot(t2x, t2z));
    const dot = Math.max(-1, Math.min(1, (t1x / l1) * (t2x / l2) + (t1z / l1) * (t2z / l2)));
    const curvature = Math.acos(dot) / Math.max(1, 6 * segLen);

    TRACK_WAYPOINTS.push({
      t: i / count,
      s: (i / count) * TOTAL_CIRCUIT_LEN,
      x: curr.x,
      z: curr.z,
      tanX,
      tanZ,
      rightX,
      rightZ,
      curvature,
    });
  }

  FINISH_T = findNearestWaypointIdx(0, 24) / count;
})();

export function findNearestWaypointIdx(x: number, z: number, hintIdx?: number): number {
  const n = TRACK_WAYPOINTS.length;
  if (hintIdx !== undefined) {
    let bestIdx = hintIdx;
    let bestSq = Infinity;
    for (let off = -28; off <= 45; off++) {
      const idx = (hintIdx + off + n) % n;
      const wp = TRACK_WAYPOINTS[idx];
      const dx = x - wp.x;
      const dz = z - wp.z;
      const sq = dx * dx + dz * dz;
      if (sq < bestSq) {
        bestSq = sq;
        bestIdx = idx;
      }
    }
    if (bestSq < 900) return bestIdx;
  }

  let bestIdx = 0;
  let bestSq = Infinity;
  for (let i = 0; i < n; i++) {
    const wp = TRACK_WAYPOINTS[i];
    const dx = x - wp.x;
    const dz = z - wp.z;
    const sq = dx * dx + dz * dz;
    if (sq < bestSq) {
      bestSq = sq;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function getTrackProgressFromXZ(x: number, z: number, hintIdx?: number): { progress: number; wpIdx: number } {
  const wpIdx = findNearestWaypointIdx(x, z, hintIdx);
  const rawT = wpIdx / TRACK_WAYPOINTS.length;
  const progress = (rawT - FINISH_T + 1) % 1;
  return { progress, wpIdx };
}

const ROAD_GRID_CELL = 16;
const ROAD_GRID_INV = 1 / ROAD_GRID_CELL;
const ROAD_GRID_RADIUS_SQ = 34 * 34; // cell half-diag (~11.31m) + >22m segment coverage
const ROAD_GRID_FALLBACK_DIST = 22.0;
const ROAD_WAYPOINT_GRID = new Map<number, number[]>();

function roadGridKey(gx: number, gz: number): number {
  return ((gx + 2048) << 12) | ((gz + 2048) & 0xfff);
}

(() => {
  const minGx = Math.floor((MAP_BOUNDS.minX - 64) * ROAD_GRID_INV);
  const maxGx = Math.floor((MAP_BOUNDS.maxX + 64) * ROAD_GRID_INV);
  const minGz = Math.floor((MAP_BOUNDS.minZ - 64) * ROAD_GRID_INV);
  const maxGz = Math.floor((MAP_BOUNDS.maxZ + 64) * ROAD_GRID_INV);
  const n = TRACK_WAYPOINTS.length;

  for (let i = 0; i < n; i++) {
    const wpA = TRACK_WAYPOINTS[i];
    const wpB = TRACK_WAYPOINTS[(i + 1) % n];
    const midX = (wpA.x + wpB.x) * 0.5;
    const midZ = (wpA.z + wpB.z) * 0.5;
    const segMinX = Math.min(wpA.x, wpB.x);
    const segMaxX = Math.max(wpA.x, wpB.x);
    const segMinZ = Math.min(wpA.z, wpB.z);
    const segMaxZ = Math.max(wpA.z, wpB.z);
    const cMinGx = Math.max(minGx, Math.floor((segMinX - 30) * ROAD_GRID_INV));
    const cMaxGx = Math.min(maxGx, Math.floor((segMaxX + 30) * ROAD_GRID_INV));
    const cMinGz = Math.max(minGz, Math.floor((segMinZ - 30) * ROAD_GRID_INV));
    const cMaxGz = Math.min(maxGz, Math.floor((segMaxZ + 30) * ROAD_GRID_INV));
    for (let gx = cMinGx; gx <= cMaxGx; gx++) {
      const cx = (gx + 0.5) * ROAD_GRID_CELL;
      for (let gz = cMinGz; gz <= cMaxGz; gz++) {
        const cz = (gz + 0.5) * ROAD_GRID_CELL;
        const dx = midX - cx;
        const dz = midZ - cz;
        if (dx * dx + dz * dz <= ROAD_GRID_RADIUS_SQ) {
          const key = roadGridKey(gx, gz);
          let list = ROAD_WAYPOINT_GRID.get(key);
          if (!list) {
            list = [];
            ROAD_WAYPOINT_GRID.set(key, list);
          }
          list.push(i);
        }
      }
    }
  }
})();

export function distToRoadXZ(x: number, z: number): number {
  const gx = Math.floor(x * ROAD_GRID_INV);
  const gz = Math.floor(z * ROAD_GRID_INV);
  const list = ROAD_WAYPOINT_GRID.get(roadGridKey(gx, gz));
  if (!list) {
    return ROAD_GRID_FALLBACK_DIST;
  }
  const n = TRACK_WAYPOINTS.length;
  let minSq = Infinity;
  for (let k = 0; k < list.length; k++) {
    const idx = list[k];
    const a = TRACK_WAYPOINTS[idx];
    const b = TRACK_WAYPOINTS[(idx + 1) % n];
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const dx = x - a.x;
    const dz = z - a.z;
    const abLenSq = abx * abx + abz * abz;
    const u = abLenSq > 1e-6 ? Math.max(0, Math.min(1, (dx * abx + dz * abz) / abLenSq)) : 0;
    const cx = dx - abx * u;
    const cz = dz - abz * u;
    const sq = cx * cx + cz * cz;
    if (sq < minSq) minSq = sq;
  }
  return Math.sqrt(minSq);
}

export interface BridgeCurveSample {
  t: number;
  x: number;
  z: number;
  tanX: number;
  tanZ: number;
  rightX: number;
  rightZ: number;
}

const BRIDGE_SPINE: BridgeCurveSample[] = (() => {
  // Only coast ("Costa da Serra") has the arched bay bridge; desert ("Cânion Vermelho") has no bridge.
  if (!ACTIVE_MAP.hasBridge) return [];
  const samples: BridgeCurveSample[] = [];
  const total = 720;
  for (let i = 0; i < total; i++) {
    const t = i / total;
    const p = getCurvePointAt(t);
    if (p.x > 450 && p.z >= -232 && p.z <= -48) {
      const tan = getCurveTangentAt(t);
      samples.push({
        t,
        x: p.x,
        z: p.z,
        tanX: tan.x,
        tanZ: tan.z,
        rightX: -tan.z,
        rightZ: tan.x,
      });
    }
  }
  samples.sort((a, b) => a.z - b.z);
  return samples;
})();

export function getBridgeSpineSamples(): BridgeCurveSample[] {
  return BRIDGE_SPINE;
}

export function isBridgeCorridor(x: number, z: number): boolean {
  return ACTIVE_MAP.hasBridge && x > 450 && z >= -232 && z <= -48;
}

function getBridgeCenterXAtZ(z: number): number | null {
  if (BRIDGE_SPINE.length < 2 || z < BRIDGE_SPINE[0].z || z > BRIDGE_SPINE[BRIDGE_SPINE.length - 1].z) {
    return null;
  }
  let lo = 0;
  let hi = BRIDGE_SPINE.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (BRIDGE_SPINE[mid].z <= z) lo = mid;
    else hi = mid;
  }
  const a = BRIDGE_SPINE[lo];
  const b = BRIDGE_SPINE[hi];
  const span = b.z - a.z;
  const f = span > 0.0001 ? (z - a.z) / span : 0;
  return a.x + (b.x - a.x) * f;
}

export function isOverBridgeDeck(x: number, z: number): boolean {
  const cx = getBridgeCenterXAtZ(z);
  return cx !== null && Math.abs(x - cx) < 14;
}

export interface MiniMapData {
  svgPath: string;
  viewBox: string;
  bayPath: string;
  finishLine: { x1: number; y1: number; x2: number; y2: number };
}

export function getMiniMapData(): MiniMapData {
  const samples = getSpacedCurvePoints(320);
  const { minX, maxX, minZ, maxZ, bayPath } = ACTIVE_MAP.minimap;

  const d =
    samples
      .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${(-pt.z).toFixed(1)}`)
      .join(' ') + ' Z';

  const finishPt = getCurvePointAt(FINISH_T);
  const finishTan = getCurveTangentAt(FINISH_T);
  const svgRightX = -finishTan.z;
  const svgRightY = -finishTan.x;
  const finishSvgX = finishPt.x;
  const finishSvgY = -finishPt.z;
  const halfGate = 24;

  return {
    svgPath: d,
    viewBox: `${minX} ${-maxZ} ${maxX - minX} ${maxZ - minZ}`,
    bayPath,
    finishLine: {
      x1: finishSvgX - svgRightX * halfGate,
      y1: finishSvgY - svgRightY * halfGate,
      x2: finishSvgX + svgRightX * halfGate,
      y2: finishSvgY + svgRightY * halfGate,
    },
  };
}

// ————————————————————————————————————————————————————————————————————————————
// DESERT TERRAIN BED ("Cânion Vermelho")
// Soft dune ridges (up to ~7 m) kept off the track corridor by a smooth, bilinear
// distance-to-track field (crack-free: continuous everywhere), an oasis basin at the
// infield lake, and 10–18 m stratified canyon walls along the map margins.
// ————————————————————————————————————————————————————————————————————————————
const DESERT_OASIS = ACTIVE_MAP.water;
const DESERT_FIELD = { cell: 20, minX: -420, maxX: 720, minZ: -580, maxZ: 680 };
let desertFieldData: Float32Array | null = null;
let desertFieldW = 0;
let desertFieldH = 0;

function buildDesertRoadField(): void {
  const { cell, minX, minZ, maxX, maxZ } = DESERT_FIELD;
  const w = Math.ceil((maxX - minX) / cell) + 1;
  const h = Math.ceil((maxZ - minZ) / cell) + 1;
  const data = new Float32Array(w * h);
  const wp = TRACK_WAYPOINTS;
  const n = wp.length;
  for (let iz = 0; iz < h; iz++) {
    const z = minZ + iz * cell;
    for (let ix = 0; ix < w; ix++) {
      const x = minX + ix * cell;
      let best = Infinity;
      for (let i = 0; i < n; i++) {
        const dx = x - wp[i].x;
        const dz = z - wp[i].z;
        const sq = dx * dx + dz * dz;
        if (sq < best) best = sq;
      }
      data[iz * w + ix] = Math.min(90, Math.sqrt(best));
    }
  }
  desertFieldData = data;
  desertFieldW = w;
  desertFieldH = h;
}

if (IS_DESERT_TERRAIN || IS_ALPINE_TERRAIN) buildDesertRoadField();

function desertRoadDistSmooth(x: number, z: number): number {
  const data = desertFieldData;
  if (!data) return 90;
  const { cell, minX, minZ, maxX, maxZ } = DESERT_FIELD;
  const fx = Math.max(0, Math.min(desertFieldW - 1.001, (Math.min(maxX, Math.max(minX, x)) - minX) / cell));
  const fz = Math.max(0, Math.min(desertFieldH - 1.001, (Math.min(maxZ, Math.max(minZ, z)) - minZ) / cell));
  const ix = Math.floor(fx);
  const iz = Math.floor(fz);
  const tx = fx - ix;
  const tz = fz - iz;
  const a = data[iz * desertFieldW + ix];
  const b = data[iz * desertFieldW + ix + 1];
  const c = data[(iz + 1) * desertFieldW + ix];
  const d = data[(iz + 1) * desertFieldW + ix + 1];
  return a + (b - a) * tx + (c - a) * tz + (a - b - c + d) * tx * tz;
}

function terrainBedHeightDesert(x: number, z: number): number {
  const dRoad = desertRoadDistSmooth(x, z);
  const dampT = Math.max(0, Math.min(1, (dRoad - 21) / 36));
  const damp = dampT * dampT * (3 - 2 * dampT);

  // Oasis basin: cosine bowl dipping ~3.2 m below the plain so the water plane (WATER_LEVEL)
  // forms an organic lake inside the 120 x 78 m water rectangle.
  const odx = (x - DESERT_OASIS.x) / (DESERT_OASIS.width * 0.48);
  const odz = (z - DESERT_OASIS.z) / (DESERT_OASIS.depth * 0.48);
  const ou = Math.hypot(odx, odz);
  const oasisFadeT = Math.max(0, Math.min(1, (ou - 0.95) / 0.75));
  const oasisFade = oasisFadeT * oasisFadeT * (3 - 2 * oasisFadeT);
  const oasisSmooth = ou < 1 ? 0.5 * (1 + Math.cos(Math.PI * ou)) : 0;

  // Overlapping asymmetric dune ridges: rounded crest, sharper trough (pow of cos)
  const dune = (ph: number) => Math.pow(0.5 + 0.5 * Math.cos(ph), 1.6);
  let dunes = 0;
  dunes += 3.3 * dune(x * 0.0245 + z * 0.0075 + 0.7 * Math.sin(z * 0.0165));
  dunes += 2.1 * dune(z * 0.0295 - x * 0.0105 + 1.9 + 0.55 * Math.sin(x * 0.019));
  dunes += 1.15 * dune((x + z) * 0.0215 + 2.7);
  dunes += 0.55 * dune(x * 0.052 - z * 0.041 + 0.4);
  let h = dunes * damp * oasisFade;
  h -= 3.2 * oasisSmooth;

  // Canyon walls at the map margins (10–18 m, stratified)
  const outX = x < -300 ? -300 - x : x > 655 ? x - 655 : 0;
  const outZ = z < -470 ? -470 - z : z > 605 ? z - 605 : 0;
  const edgeDist = Math.max(0, outX, outZ);
  if (edgeDist > 0) {
    const rise = Math.min(1, edgeDist / 55);
    const sr = rise * rise * (3 - 2 * rise);
    const strata = 0.5 + 0.5 * Math.sin(edgeDist * 0.16 + Math.sin(x * 0.02) * 1.4 + Math.cos(z * 0.017) * 1.2);
    const undulation =
      Math.sin(x * 0.023) * Math.cos(z * 0.027) * 3.6 +
      Math.sin(x * 0.055 + z * 0.045) * 1.6;
    h += sr * (11.0 + strata * 3.2 + Math.max(0, undulation) * 0.55);
  }
  return h;
}

// ————————————————————————————————————————————————————————————————————————————
// ALPINE TERRAIN BED ("Pico Glacial")
// Snowy valley swells (up to ~8 m) kept off the track corridor by the same smooth
// distance field as the desert, a frozen-lake basin at (240, 70), and 12–22 m
// alpine ridge walls along the outer margins (outside the circuit bbox + margin).
// ————————————————————————————————————————————————————————————————————————————
const ALPINE_LAKE = ACTIVE_MAP.water;

function terrainBedHeightAlpine(x: number, z: number): number {
  const dRoad = desertRoadDistSmooth(x, z);
  const dampT = Math.max(0, Math.min(1, (dRoad - 21) / 36));
  const damp = dampT * dampT * (3 - 2 * dampT);

  // Frozen lake basin: cosine bowl dipping ~3.2 m below the plain so the ice plane (WATER_LEVEL)
  // forms an organic frozen lake inside the 130 x 80 m water rectangle.
  const odx = (x - ALPINE_LAKE.x) / (ALPINE_LAKE.width * 0.48);
  const odz = (z - ALPINE_LAKE.z) / (ALPINE_LAKE.depth * 0.48);
  const ou = Math.hypot(odx, odz);
  const lakeFadeT = Math.max(0, Math.min(1, (ou - 0.95) / 0.75));
  const lakeFade = lakeFadeT * lakeFadeT * (3 - 2 * lakeFadeT);
  const lakeSmooth = ou < 1 ? 0.5 * (1 + Math.cos(Math.PI * ou)) : 0;

  // Rounded snowy swells / valley humps (max ~7.8 m)
  const swell = (ph: number) => 0.5 + 0.5 * Math.cos(ph);
  let hills = 0;
  hills += 3.1 * swell(x * 0.0215 + z * 0.0085 + 0.9 * Math.sin(z * 0.014));
  hills += 2.2 * swell(z * 0.0265 - x * 0.0115 + 1.7 + 0.5 * Math.sin(x * 0.017));
  hills += 1.5 * swell((x + z) * 0.0235 + 2.3);
  hills += 0.8 * swell(x * 0.049 - z * 0.039 + 0.6);
  let h = hills * damp * lakeFade;
  h -= 3.2 * lakeSmooth;

  // Alpine ridge walls at the outer margins (12–22 m)
  const outX = x < -390 ? -390 - x : x > 645 ? x - 645 : 0;
  const outZ = z < -470 ? -470 - z : z > 600 ? z - 600 : 0;
  const edgeDist = Math.max(0, outX, outZ);
  if (edgeDist > 0) {
    const rise = Math.min(1, edgeDist / 55);
    const sr = rise * rise * (3 - 2 * rise);
    const und =
      Math.sin(x * 0.021) * Math.cos(z * 0.025) * 4.4 +
      Math.sin(x * 0.052 + z * 0.043) * 2.0;
    h += sr * (13.5 + Math.max(0, und));
  }
  return h;
}

export function terrainBedHeightAt(x: number, z: number): number {
  if (IS_DESERT_TERRAIN) return terrainBedHeightDesert(x, z);
  if (IS_ALPINE_TERRAIN) return terrainBedHeightAlpine(x, z);
  let h = 0;

  // 1. North-West Canyon Climb
  const distNW = Math.hypot((x + 155) / 160, (z - 410) / 125);
  if (distNW < 1.0) {
    h += 6.2 * 0.5 * (1 + Math.cos(Math.PI * distNW));
  }

  // 2. Serra do Canyon High Switchback Ridge
  const distRidge = Math.hypot((x - 245) / 195, (z - 425) / 145);
  if (distRidge < 1.0) {
    h += 8.0 * 0.5 * (1 + Math.cos(Math.PI * distRidge));
  }

  // 3. East Coastal Knoll
  const distEast = Math.hypot((x - 510) / 115, (z - 245) / 115);
  if (distEast < 1.0) {
    h += 4.2 * 0.5 * (1 + Math.cos(Math.PI * distEast));
  }

  // 4. South Technical Rolling Knoll
  const distSouth = Math.hypot((x - 235) / 185, (z + 350) / 105);
  if (distSouth < 1.0) {
    h += 3.8 * 0.5 * (1 + Math.cos(Math.PI * distSouth));
  }

  // 5. Coastal Bay Water Channel Depression
  if (x > 365 && z > -215 && z < -65) {
    const bx = Math.min(1, (x - 365) / 55);
    const bz = 0.5 * (1 + Math.cos((Math.PI * (z + 140)) / 75));
    h -= 2.9 * bx * bz;
  }

  // 6. Outer Canyon Hills & Perimeter Ridges
  const outX = x < -270 ? -270 - x : x > 600 ? x - 600 : 0;
  const outZ = z < -460 ? -460 - z : z > 555 ? z - 555 : 0;
  const edgeDist = Math.max(0, outX, outZ);
  if (edgeDist > 0) {
    const rise = Math.min(1, edgeDist / 60);
    const undulation =
      Math.sin(x * 0.025) * Math.cos(z * 0.028) * 5.2 +
      Math.sin(x * 0.06 + z * 0.05) * 2.1;
    h += rise * (8.0 + Math.max(0, undulation));
  }

  return h;
}

export function groundHeightAt(x: number, z: number): number {
  let h = terrainBedHeightAt(x, z);

  // Coastal Arch Bridge deck aligned to curve spine
  const bridgeCenterX = getBridgeCenterXAtZ(z);
  if (bridgeCenterX !== null) {
    const dxBridge = Math.abs(x - bridgeCenterX);
    if (dxBridge < 16) {
      const tz = Math.min(1, Math.abs(z + 140) / 88);
      const archDeck = 4.6 * 0.5 * (1 + Math.cos(Math.PI * tz));
      const latBlend = dxBridge < 10.5 ? 1 : 1 - (dxBridge - 10.5) / 5.5;
      h = Math.max(h, archDeck * latBlend);
    }
  }

  // Pit Straight Low-Profile Suspension Test Strips (z = 34m and z = 48m)
  if (Math.abs(x) < 7.5) {
    const dz1 = Math.abs(z - 34.0);
    if (dz1 < 0.72) {
      h += 0.055 * Math.cos((dz1 / 0.72) * (Math.PI * 0.5));
    }
    const diag = Math.abs(z - 48.0 - x * 0.30);
    if (diag < 0.65) {
      h += 0.065 * Math.cos((diag / 0.65) * (Math.PI * 0.5));
    }
  }

  return Math.max(WATER_LEVEL + 0.15, h);
}

interface CurbSurfaceQuad {
  ax0: number;
  ay0: number;
  az0: number;
  ax1: number;
  ay1: number;
  az1: number;
  bx0: number;
  by0: number;
  bz0: number;
  bx1: number;
  by1: number;
  bz1: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

const CURB_CELL_SIZE = 4.0;
const CURB_CELL_INV = 1 / CURB_CELL_SIZE;
const curbQuads: CurbSurfaceQuad[] = [];
const curbGrid = new Map<number, number[]>();

function curbCellKey(gx: number, gz: number): number {
  return ((gx + 2048) << 12) | ((gz + 2048) & 0xfff);
}

export function clearCurbSurfaces(): void {
  curbQuads.length = 0;
  curbGrid.clear();
}

export function registerCurbSurfaceQuad(
  a0: readonly [number, number, number],
  a1: readonly [number, number, number],
  b0: readonly [number, number, number],
  b1: readonly [number, number, number],
): void {
  const minX = Math.min(a0[0], a1[0], b0[0], b1[0]) - 0.02;
  const maxX = Math.max(a0[0], a1[0], b0[0], b1[0]) + 0.02;
  const minZ = Math.min(a0[2], a1[2], b0[2], b1[2]) - 0.02;
  const maxZ = Math.max(a0[2], a1[2], b0[2], b1[2]) + 0.02;

  const qIdx = curbQuads.length;
  curbQuads.push({
    ax0: a0[0],
    ay0: a0[1],
    az0: a0[2],
    ax1: a1[0],
    ay1: a1[1],
    az1: a1[2],
    bx0: b0[0],
    by0: b0[1],
    bz0: b0[2],
    bx1: b1[0],
    by1: b1[1],
    bz1: b1[2],
    minX,
    maxX,
    minZ,
    maxZ,
  });

  const gx0 = Math.floor(minX * CURB_CELL_INV);
  const gx1 = Math.floor(maxX * CURB_CELL_INV);
  const gz0 = Math.floor(minZ * CURB_CELL_INV);
  const gz1 = Math.floor(maxZ * CURB_CELL_INV);
  for (let gx = gx0; gx <= gx1; gx++) {
    for (let gz = gz0; gz <= gz1; gz++) {
      const key = curbCellKey(gx, gz);
      let list = curbGrid.get(key);
      if (!list) {
        list = [];
        curbGrid.set(key, list);
      }
      list.push(qIdx);
    }
  }
}

function evalTriHeightXZ(
  x: number,
  z: number,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  x2: number,
  y2: number,
  z2: number,
): number | null {
  const v0x = x2 - x0;
  const v0z = z2 - z0;
  const v1x = x1 - x0;
  const v1z = z1 - z0;
  const v2x = x - x0;
  const v2z = z - z0;

  const dot00 = v0x * v0x + v0z * v0z;
  const dot01 = v0x * v1x + v0z * v1z;
  const dot02 = v0x * v2x + v0z * v2z;
  const dot11 = v1x * v1x + v1z * v1z;
  const dot12 = v1x * v2x + v1z * v2z;

  const denom = dot00 * dot11 - dot01 * dot01;
  if (Math.abs(denom) < 1e-9) return null;
  const invDenom = 1 / denom;
  const u = (dot11 * dot02 - dot01 * dot12) * invDenom;
  const v = (dot00 * dot12 - dot01 * dot02) * invDenom;

  const eps = -1.5e-3;
  if (u >= eps && v >= eps && u + v <= 1 - eps) {
    const cu = Math.max(0, Math.min(1, u));
    const cv = Math.max(0, Math.min(1, v));
    const cw = Math.max(0, 1 - cu - cv);
    const sum = cu + cv + cw;
    return (cw * y0 + cv * y1 + cu * y2) / sum;
  }
  return null;
}

export function sampleCurbSurfaceAt(x: number, z: number): number | null {
  if (curbGrid.size === 0) return null;
  const gx = Math.floor(x * CURB_CELL_INV);
  const gz = Math.floor(z * CURB_CELL_INV);
  const list = curbGrid.get(curbCellKey(gx, gz));
  if (!list) return null;

  let bestY: number | null = null;
  for (let i = 0; i < list.length; i++) {
    const q = curbQuads[list[i]];
    if (x < q.minX || x > q.maxX || z < q.minZ || z > q.maxZ) continue;

    const yA = evalTriHeightXZ(
      x,
      z,
      q.ax0,
      q.ay0,
      q.az0,
      q.ax1,
      q.ay1,
      q.az1,
      q.bx1,
      q.by1,
      q.bz1,
    );
    if (yA !== null && (bestY === null || yA > bestY)) {
      bestY = yA;
    }

    const yB = evalTriHeightXZ(
      x,
      z,
      q.ax0,
      q.ay0,
      q.az0,
      q.bx1,
      q.by1,
      q.bz1,
      q.bx0,
      q.by0,
      q.bz0,
    );
    if (yB !== null && (bestY === null || yB > bestY)) {
      bestY = yB;
    }
  }
  return bestY;
}

export interface DriveSurfaceSample {
  y: number;
  curbFactor: number;
}

export function driveSurfaceHeightAtToRef(
  x: number,
  z: number,
  out: DriveSurfaceSample,
): DriveSurfaceSample {
  const baseH = groundHeightAt(x, z);
  const roadDist = distToRoadXZ(x, z);

  // Asphalt roadRibbon sits at +0.035m; gravel shoulder tapers from +0.015m down to 0
  let roadLift = 0;
  if (roadDist <= 7.25) {
    roadLift = 0.035;
  } else if (roadDist < 10.6) {
    if (roadDist < 7.45) {
      const t = (roadDist - 7.25) / 0.2;
      roadLift = 0.035 * (1 - t) + 0.015 * t;
    } else {
      const t = (roadDist - 7.45) / (10.6 - 7.45);
      roadLift = 0.015 * (1 - t);
    }
  }

  const baseSurfaceY = baseH + roadLift;
  const curbY = sampleCurbSurfaceAt(x, z);
  if (curbY !== null && curbY > baseSurfaceY - 0.005) {
    const lift = Math.max(0, curbY - (baseH + 0.036));
    out.y = Math.max(baseSurfaceY, curbY);
    // A altura da zebra foi reduzida à metade: mantém o fator normalizado (0..1) até o topo.
    out.curbFactor = Math.min(1, lift / 0.0275);
    return out;
  }

  out.y = baseSurfaceY;
  out.curbFactor = 0;
  return out;
}

export function driveSurfaceHeightAt(x: number, z: number): DriveSurfaceSample {
  return driveSurfaceHeightAtToRef(x, z, { y: 0, curbFactor: 0 });
}

