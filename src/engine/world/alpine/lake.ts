// ————————————————————————————————————————————————————————————————————————————
// ALPINE SCENERY — frozen-lake shore dressing ("Lago Congelado")
// Reads the lake definition from mapDefs (`water: { kind: 'lake', x, z, width,
// depth }`) so it follows the lake wherever ALPES-1 puts it, and only places
// things OUTSIDE the water ellipse (≥ 1.12 × the shoreline), ≥ 36 m from the
// road: 2–3 ice-fishing huts, a wooden sled, a snowman with scarf, and static
// skate rings / footprints on the shore flat. If the map has no 'lake' water
// the props fall back to a clearing 60–90 m from the straight around 0.41.
// ————————————————————————————————————————————————————————————————————————————
import { Mesh, PBRMaterial, Scene, TransformNode } from '@babylonjs/core';
import { GeoBuilder, hash01 } from './geometry';
import {
  C_BLUE, C_CHARCOAL, C_ICE, C_ICE_LIGHT, C_ORANGE, C_RED, C_SNOW, C_SNOW_BRIGHT,
  C_WOOD, C_WOOD_DARK, C_WOOD_LIGHT, C_YELLOW,
} from './palette';
import { groundHeightAt, MAP_BOUNDS } from '../mapLayout';
import { lakeInfo, progressOfPoint, frameAtProgress, roadClear, siteAtClear, insideLake } from './track';
import { gableRoof, Local } from './village';

/** Fallback clearing when the active map has no frozen lake. */
export const LAKE_FALLBACK = { progress: 0.41, lateral: 78 };

function inBounds(x: number, z: number, margin: number): boolean {
  return (
    x > MAP_BOUNDS.minX + margin && x < MAP_BOUNDS.maxX - margin &&
    z > MAP_BOUNDS.minZ + margin && z < MAP_BOUNDS.maxZ - margin
  );
}

function appendHut(buf: GeoBuilder, glowBuf: GeoBuilder, x: number, y: number, z: number, yaw: number, seed: number): void {
  const L = new Local(x, y, z, yaw);
  const w = 2.3, d = 2.1, h = 1.95;
  // plank body on a low skid, sunk slightly into the snow
  buf.box(L.pt(0, 0, 0)[0], y - 0.35, L.pt(0, 0, 0)[2], w + 0.2, 0.35, d + 0.2, C_WOOD_DARK, yaw, true);
  buf.box(L.pt(0, 0, 0)[0], y, L.pt(0, 0, 0)[2], w, h, d, seed > 1.5 ? C_WOOD : C_WOOD_DARK, yaw, true);
  gableRoof(buf, L, w, d, h, 0.8, 0.28);
  // door (front, local −Z) + tiny warm window
  const door = L.pt(-w * 0.16, 0.35, -d * 0.5 - 0.05);
  buf.box(door[0], y + 0.35, door[2], 0.78, 1.35, 0.1, C_CHARCOAL, yaw, true);
  const win = L.pt(w * 0.26, 1.0, -d * 0.5 - 0.05);
  glowBuf.box(win[0], y + 1.0, win[2], 0.46, 0.46, 0.1, C_YELLOW, yaw, false);
  // snow drift hugging the base
  const dr = L.pt(0.4, 0, d * 0.55);
  buf.blob(dr[0], y + 0.1, dr[2], 1.6, 0.42, 1.1, C_SNOW_BRIGHT, seed, 0.2);
}

function appendSled(buf: GeoBuilder, x: number, y: number, z: number, yaw: number): void {
  const L = new Local(x, y, z, yaw);
  // runners
  for (const sx of [-1, 1]) {
    const r1 = L.pt(sx * 0.42, 0.14, 0);
    buf.box(r1[0], y + 0.06, r1[2], 0.1, 0.1, 1.9, C_WOOD_DARK, yaw, true);
    const tip = L.pt(sx * 0.42, 0.42, -1.02);
    buf.box(tip[0], y + 0.32, tip[2], 0.1, 0.1, 0.42, C_WOOD_DARK, yaw, true);
    const rail = L.pt(sx * 0.42, 0.62, 0.1);
    buf.box(rail[0], y + 0.62, rail[2], 0.08, 0.08, 1.55, C_WOOD, yaw, true);
    for (const lz of [-0.55, 0.55]) {
      const p = L.pt(sx * 0.42, 0.16, lz);
      buf.box(p[0], y + 0.16, p[2], 0.08, 0.46, 0.08, C_WOOD, yaw, true);
    }
  }
  // deck slats
  for (let i = 0; i < 5; i++) {
    const lz = -0.72 + i * 0.36;
    const s = L.pt(0, 0.42, lz);
    buf.box(s[0], y + 0.42, s[2], 1.0, 0.07, 0.28, i % 2 === 0 ? C_WOOD_LIGHT : C_WOOD, yaw, true);
  }
  // rope to a stake
  const a = L.pt(0, 0.5, -1.1);
  const b = L.pt(0.5, 0.3, -2.3);
  buf.tube([[a[0], y + 0.5, a[2]], [b[0], y + 0.26, b[2]]], 0.03, 3, C_WOOD_LIGHT);
  buf.box(b[0], y - 0.2, b[2], 0.1, 0.55, 0.1, C_WOOD_DARK, yaw, true);
}

function appendSnowman(buf: GeoBuilder, x: number, y: number, z: number, yaw: number, seed: number): void {
  const L = new Local(x, y, z, yaw);
  const c = (lx: number, ly: number, lz: number): [number, number, number] => L.pt(lx, ly, lz);
  const b0 = c(0, 0.72, 0);
  buf.blob(b0[0], y + 0.72, b0[2], 0.86, 0.8, 0.86, C_SNOW_BRIGHT, seed, 0.14);
  const b1 = c(0, 1.78, 0);
  buf.blob(b1[0], y + 1.78, b1[2], 0.62, 0.58, 0.62, C_SNOW, seed + 1, 0.14);
  const b2 = c(0, 2.62, 0);
  buf.blob(b2[0], y + 2.62, b2[2], 0.44, 0.42, 0.44, C_SNOW_BRIGHT, seed + 2, 0.12);
  // eyes + buttons (front is local −Z)
  for (const sx of [-0.16, 0.16]) {
    const e = c(sx, 2.72, -0.4);
    buf.box(e[0], y + 2.72, e[2], 0.08, 0.1, 0.08, C_CHARCOAL, yaw, false);
  }
  const nose = c(0, 2.58, -0.56);
  buf.blob(nose[0], y + 2.58, nose[2], 0.09, 0.09, 0.26, C_ORANGE, seed + 5, 0.1);
  for (const by of [1.5, 1.78, 2.04]) {
    const bt = c(0, by, -0.58);
    buf.box(bt[0], y + by, bt[2], 0.1, 0.1, 0.08, C_CHARCOAL, yaw, false);
  }
  // twig arms
  for (const sx of [-1, 1]) {
    const a0 = c(sx * 0.45, 1.95, 0);
    const a1 = c(sx * 1.05, 2.45, 0);
    const a2 = c(sx * 1.35, 2.3, -0.1);
    buf.tube([[a0[0], y + 1.95, a0[2]], [a1[0], y + 2.42, a1[2]], [a2[0], y + 2.3, a2[2]]], 0.055, 4, C_WOOD_DARK, 0.025);
  }
  // red scarf: neck ring + hanging tail
  const s0 = c(0, 2.2, 0);
  buf.box(s0[0], y + 2.18, s0[2], 0.96, 0.17, 0.92, C_RED, yaw, true);
  const t0 = c(0.28, 1.35, -0.6);
  buf.box(t0[0], y + 1.35, t0[2], 0.24, 0.86, 0.1, C_RED, yaw, true);
  // bucket hat
  const h0 = c(0, 2.96, 0);
  buf.cylinder(h0[0], y + 2.96, h0[2], 0.34, 0.3, 0.4, 7, C_CHARCOAL, { capTop: true, jitter: 0.05 });
  // snow mound at the base
  buf.blob(b0[0], y + 0.06, b0[2], 1.35, 0.24, 1.35, C_SNOW, seed + 8, 0.2);
}

/** Static skate rings + footprints on the shore flat. */
function appendSkateMarks(buf: GeoBuilder, x: number, y: number, z: number, seed: number): void {
  buf.flatDisc(x, y + 0.05, z, 4.8, 14, C_ICE_LIGHT, seed, 3.5);
  buf.flatDisc(x, y + 0.06, z, 2.9, 12, C_ICE, seed + 0.4, 1.8);
  buf.flatDisc(x, y + 0.06, z, 1.1, 8, C_ICE_LIGHT, seed + 0.9, 0);
  // footprints trailing off toward the hut
  for (let i = 0; i < 7; i++) {
    const a = seed + i * 0.34;
    const r = 5.4 + i * 0.75;
    const fx = x + Math.cos(a) * r;
    const fz = z + Math.sin(a) * r;
    const fy = groundHeightAt(fx, fz);
    buf.flatDisc(fx, fy + 0.045, fz, 0.22, 5, C_BLUE, i * 0.3);
  }
}

export function buildLake(
  scene: Scene,
  parent: TransformNode,
  vcMat: PBRMaterial,
  glowBuf: GeoBuilder,
  isMobile: boolean,
): Mesh | null {
  const buf = new GeoBuilder();
  const lake = lakeInfo();
  const spots: Array<{ x: number; z: number; ang: number }> = [];

  if (lake) {
    const a = lake.width * 0.5;
    const b = lake.depth * 0.5;
    // shore points on the side of the lake that faces the road (so they are seen from the track)
    const nearP = progressOfPoint(lake.x, lake.z);
    const f = frameAtProgress(nearP);
    const roadDx = f.x - lake.x;
    const roadDz = f.z - lake.z;
    const baseAng = Math.atan2(roadDz, roadDx);
    const offsets = [0, 0.62, -0.62, 1.2, -1.2, 1.8, -1.8, 2.5];
    for (const off of offsets) {
      const ang = baseAng + off;
      const rx = a * 1.13 + 3.5;
      const rz = b * 1.13 + 3.5;
      const x = lake.x + Math.cos(ang) * rx;
      const z = lake.z + Math.sin(ang) * rz;
      if (!inBounds(x, z, 14)) continue;
      if (insideLake(x, z, 1.5)) continue;
      if (!roadClear(x, z, 36)) continue;
      spots.push({ x, z, ang });
    }
  }

  let hutAt = 1;
  let built = false;
  if (spots.length > 0) {
    // spot 0: snowman + skate rings; following spots: sled, huts
    const s0 = spots[0];
    const y0 = groundHeightAt(s0.x, s0.z);
    appendSnowman(buf, s0.x, y0, s0.z, Math.atan2(lake!.x - s0.x, lake!.z - s0.z), 2.7);
    appendSkateMarks(buf, s0.x + Math.cos(s0.ang + 1.2) * 3.2, y0, s0.z + Math.sin(s0.ang + 1.2) * 3.2, 0.7);
    built = true;
    if (spots.length > 1) {
      const s1 = spots[1];
      const y1 = groundHeightAt(s1.x, s1.z);
      appendSled(buf, s1.x, y1, s1.z, s1.ang + Math.PI * 0.5);
      built = true;
    }
    const maxHuts = isMobile ? 1 : 3;
    let h = 0;
    for (let i = 2; i < spots.length && h < maxHuts; i++) {
      const s = spots[i];
      const y = groundHeightAt(s.x, s.z);
      // face the lake
      const yaw = Math.atan2(lake!.x - s.x, lake!.z - s.z) + (hash01(i, 3.3) - 0.5) * 0.7;
      appendHut(buf, glowBuf, s.x, y, s.z, yaw, 1.0 + i * 0.9);
      h++;
      hutAt = i;
      built = true;
    }
  }

  if (!built) {
    // No frozen lake on this map: dress a clearing 60–90 m from the straight
    const site = siteAtClear(LAKE_FALLBACK.progress, LAKE_FALLBACK.lateral, 60, 0, 40);
    if (!site) return null;
    const yaw = site.yaw + Math.PI;
    appendSnowman(buf, site.x, site.y, site.z, yaw, 4.2);
    appendSled(buf, site.x + site.frame.tanX * 4.5, groundHeightAt(site.x + site.frame.tanX * 4.5, site.z + site.frame.tanZ * 4.5), site.z + site.frame.tanZ * 4.5, site.yaw);
    appendHut(buf, glowBuf, site.x - site.frame.tanX * 7, groundHeightAt(site.x - site.frame.tanX * 7, site.z - site.frame.tanZ * 7), site.z - site.frame.tanZ * 7, site.yaw + 0.4, 2.4);
    built = true;
  }
  void hutAt;
  if (!built || buf.triCount === 0) return null;
  return buf.finalize('alpineLakeProps', parent, vcMat, scene, { receiveShadows: false });
}
