// ————————————————————————————————————————————————————————————————————————————
// ALPINE SCENERY — track-relative placement helpers
// Everything is anchored by lap PROGRESS from the start/finish line (0 = line,
// increasing in driving direction) plus a lateral OFFSET in metres
// (+ = outward from the circuit ring centroid, − = toward the infield), never by
// fixed world coordinates: the final "Pico Glacial" layout can still shift and
// every landmark follows it. Same contract as `world/desert/track.ts`.
// ————————————————————————————————————————————————————————————————————————————
import {
  FINISH_T,
  TRACK_WAYPOINTS,
  distToRoadXZ,
  getCurvePointAt,
  getCurveTangentAt,
  groundHeightAt,
} from '../mapLayout';
import { getActiveMapDef } from '../mapDefs';

export interface TrackFrame {
  x: number;
  z: number;
  tanX: number;
  tanZ: number;
  /** Unit normal pointing OUTWARD from the circuit ring (away from its centroid). */
  outX: number;
  outZ: number;
  yaw: number;
}

let CENTROID_X = 0;
let CENTROID_Z = 0;
(() => {
  const wps = TRACK_WAYPOINTS;
  let sx = 0, sz = 0;
  for (let i = 0; i < wps.length; i++) {
    sx += wps[i].x;
    sz += wps[i].z;
  }
  CENTROID_X = sx / wps.length;
  CENTROID_Z = sz / wps.length;
})();

/** Horizontal distance from (x,z) to the track centreline (exact, build-time only). */
export function exactRoadDist(x: number, z: number): number {
  const wps = TRACK_WAYPOINTS;
  let best = Infinity;
  for (let i = 0; i < wps.length; i++) {
    const dx = x - wps[i].x;
    const dz = z - wps[i].z;
    const sq = dx * dx + dz * dz;
    if (sq < best) best = sq;
  }
  return Math.sqrt(best);
}

/** Guard used before placing anything: must be well clear of the road ribbon. */
export function roadClear(x: number, z: number, minDist = 22): boolean {
  // distToRoadXZ saturates at 22 (ROAD_GRID_FALLBACK_DIST) when a cell has no
  // nearby waypoint, so also check the exact distance to the 600 waypoints.
  if (distToRoadXZ(x, z) < 21.9) return false;
  return exactRoadDist(x, z) >= minDist;
}

/** Frame at lap progress (0 = start/finish line). */
export function frameAtProgress(progress: number): TrackFrame {
  const t = (((progress + FINISH_T) % 1) + 1) % 1;
  const p = getCurvePointAt(t);
  const tan = getCurveTangentAt(t);
  const rx = -tan.z, rz = tan.x;
  const ox = p.x - CENTROID_X, oz = p.z - CENTROID_Z;
  const s = ox * rx + oz * rz >= 0 ? 1 : -1;
  return {
    x: p.x,
    z: p.z,
    tanX: tan.x,
    tanZ: tan.z,
    outX: rx * s,
    outZ: rz * s,
    yaw: Math.atan2(tan.x, tan.z),
  };
}

export interface SitePose {
  x: number;
  z: number;
  y: number;
  /** Rotation so local +Z points OUTWARD (away from the track) and +X along the track. */
  yaw: number;
  frame: TrackFrame;
}

/**
 * Site at lap progress, offset laterally from the centreline.
 * `lateral > 0` = outward from the circuit ring; negative = toward the infield.
 */
export function siteAt(progress: number, lateral: number, forward = 0): SitePose {
  const f = frameAtProgress(progress);
  const x = f.x + f.outX * lateral + f.tanX * forward;
  const z = f.z + f.outZ * lateral + f.tanZ * forward;
  return {
    x,
    z,
    y: groundHeightAt(x, z),
    yaw: Math.atan2(f.outX, f.outZ),
    frame: f,
  };
}

/** Signed heading change (rad) of the track between p−d and p+d. */
function headingSwing(progress: number, d: number): number {
  const a = frameAtProgress(progress - d).yaw;
  const b = frameAtProgress(progress + d).yaw;
  let diff = b - a;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

/** Progress with the straightest track inside [center−halfSpan, center+halfSpan]. */
export function straightestAround(center: number, halfSpan: number, step = 0.004): number {
  let best = center;
  let bestCost = Infinity;
  for (let o = -halfSpan; o <= halfSpan + 1e-9; o += step) {
    const p = center + o;
    const swing = Math.abs(headingSwing(p, 0.012));
    // tiny bias toward the requested centre so equal straights stay predictable
    const cost = swing + Math.abs(o) * 0.35;
    if (cost < bestCost) {
      bestCost = cost;
      best = p;
    }
  }
  return best;
}

/** Progress with the sharpest curve inside [center−halfSpan, center+halfSpan]. */
export function curviestAround(center: number, halfSpan: number, step = 0.004): number {
  let best = center;
  let bestCost = -Infinity;
  for (let o = -halfSpan; o <= halfSpan + 1e-9; o += step) {
    const p = center + o;
    const swing = Math.abs(headingSwing(p, 0.01));
    if (swing > bestCost) {
      bestCost = swing;
      best = p;
    }
  }
  return best;
}

export interface ClearSite extends SitePose {
  /** Actual lateral offset used after pushing the site clear of the road. */
  usedLateral: number;
  progress: number;
}

/**
 * Site at (progress, lateral) guaranteed `minDist` from the centreline: if the
 * requested spot is too close to the ribbon it is pushed further sideways
 * (keeping the sign of `lateral`) up to `maxExtra` metres. Returns null if no
 * clear spot exists.
 */
export function siteAtClear(
  progress: number,
  lateral: number,
  minDist: number,
  forward = 0,
  maxExtra = 36,
  step = 3,
): ClearSite | null {
  const sign = lateral >= 0 ? 1 : -1;
  for (let k = 0; k <= Math.ceil(maxExtra / step); k++) {
    // try outward first (away from the ribbon), then inward — roadClear rejects
    // anything that would end up over the road, so a site never crosses sides.
    for (const sgn of k === 0 ? [1] : [1, -1]) {
      const lat = lateral + sign * sgn * k * step;
      const site = siteAt(progress, lat, forward);
      if (roadClear(site.x, site.z, minDist)) {
        return { ...site, usedLateral: lat, progress };
      }
    }
  }
  return null;
}

/** Progress (0..1) of the track point closest to (x,z). */
export function progressOfPoint(x: number, z: number): number {
  const wps = TRACK_WAYPOINTS;
  let bi = 0, bs = Infinity;
  for (let i = 0; i < wps.length; i++) {
    const dx = x - wps[i].x, dz = z - wps[i].z;
    const sq = dx * dx + dz * dz;
    if (sq < bs) { bs = sq; bi = i; }
  }
  return (((wps[bi].t - FINISH_T) % 1) + 1) % 1;
}

/** Distance from (x,z) to the nearest track waypoint. */
export function nearestWaypointDistance(x: number, z: number): number {
  return exactRoadDist(x, z);
}

export interface LakeInfo {
  x: number;
  z: number;
  width: number;
  depth: number;
}

/** Frozen lake definition of the active map (from mapDefs), or null if the map has none. */
export function lakeInfo(): LakeInfo | null {
  const w = getActiveMapDef().water;
  if (!w || w.kind !== 'lake') return null;
  return { x: w.x, z: w.z, width: w.width, depth: w.depth };
}

/** True when (x,z) falls inside the frozen-lake ellipse of the active map (plus `margin` m). */
export function insideLake(x: number, z: number, margin = 0): boolean {
  const w = getActiveMapDef().water;
  if (!w || w.kind !== 'lake') return false;
  const a = w.width * 0.5 + margin;
  const b = w.depth * 0.5 + margin;
  const dx = (x - w.x) / a;
  const dz = (z - w.z) / b;
  return dx * dx + dz * dz < 1;
}

/** Highest ground over a square sample of half-size `r` (for levelled pads). */
export function maxGroundAround(x: number, z: number, r: number): number {
  let m = groundHeightAt(x, z);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    for (const k of [0.55, 1]) {
      const g = groundHeightAt(x + Math.cos(a) * r * k, z + Math.sin(a) * r * k);
      if (g > m) m = g;
    }
  }
  return m;
}

/** Lowest ground over a square sample of half-size `r` (for sinking plinths). */
export function minGroundAround(x: number, z: number, r: number): number {
  let m = groundHeightAt(x, z);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    for (const k of [0.55, 1]) {
      const g = groundHeightAt(x + Math.cos(a) * r * k, z + Math.sin(a) * r * k);
      if (g < m) m = g;
    }
  }
  return m;
}

/** Yaw so that local −Z (the front of a prop) faces the cars approaching from `progress - back`. */
export function faceApproachYaw(x: number, z: number, progress: number, back = 0.035): number {
  const a = frameAtProgress(progress - back);
  return Math.atan2(-(a.x - x), -(a.z - z));
}
