// ————————————————————————————————————————————————————————————————————————————
// DESERT SCENERY — track-relative placement helpers
// All scenery is anchored by lap PROGRESS measured from the start/finish line
// (0 = line, increases in driving direction), NOT by fixed world coordinates:
// the final "Cânion Vermelho" layout can still shift and every landmark follows.
// ————————————————————————————————————————————————————————————————————————————
import {
  FINISH_T,
  TRACK_WAYPOINTS,
  distToRoadXZ,
  getCurvePointAt,
  getCurveTangentAt,
  groundHeightAt,
} from '../mapLayout';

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
  // nearby waypoint, so use the exact distance for firm clearance checks.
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

/** Lowest ground over a square sample of half-size `r` (for sinking mesa bases). */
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
