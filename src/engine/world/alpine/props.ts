// ————————————————————————————————————————————————————————————————————————————
// ALPINE SCENERY — roadside props & fun:
//  · 4 rustic wooden boards ("PICO GLACIAL", "VILA DO CHALÉ →", "TELEFÉRICO →",
//    "LAGO CONGELADO ↓")
//  · faceted snow piles along the outside of the main curves (thin-instanced)
//  · a tiny ski playground on the outside of a curve: 3 slalom flags + a low
//    snow cannon with a snow mound
// ————————————————————————————————————————————————————————————————————————————
import { Mesh, PBRMaterial, Scene, TransformNode, Vector3 } from '@babylonjs/core';
import { GeoBuilder, hash01, mixRGB } from './geometry';
import {
  C_BLUE, C_METAL, C_METAL_DARK, C_RED, C_ROOF_DARK, C_SNOW_BRIGHT, C_SNOW_SOFT, C_SNOW_SHADE,
  C_WOOD, C_WOOD_DARK,
} from './palette';
import { groundHeightAt } from '../mapLayout';
import { curviestAround, faceApproachYaw, roadClear, siteAt, siteAtClear } from './track';
import { createSignPlane, textureWoodSign } from './signs';
import { applyThinInstances } from '../worldMeshUtils';

interface SignSpec {
  progress: number;
  lateral: number;
  text: string;
  sub: string;
  cold?: boolean;
}

export const ROAD_SIGNS: SignSpec[] = [
  { progress: 0.032, lateral: 24, text: 'PICO GLACIAL', sub: 'CIRCUITO ALPINO · 3,5 KM' },
  { progress: 0.248, lateral: 25, text: 'VILA DO CHALÉ', sub: '→' },
  { progress: 0.372, lateral: -25, text: 'LAGO CONGELADO', sub: '↓' },
  { progress: 0.575, lateral: 25, text: 'TELEFÉRICO', sub: '→' },
];

export function buildRoadSigns(
  scene: Scene,
  parent: TransformNode,
  vcMat: PBRMaterial,
  isMobile: boolean,
): Mesh | null {
  const specs = isMobile ? ROAD_SIGNS.slice(0, 3) : ROAD_SIGNS;
  const boardW = 4.4;
  const boardH = 1.32;
  const buf = new GeoBuilder();
  let count = 0;
  for (let i = 0; i < specs.length; i++) {
    const s = specs[i];
    const site = siteAtClear(s.progress, s.lateral, 21.5, 0, 10);
    if (!site) continue;
    const baseY = site.y;
    const yaw = faceApproachYaw(site.x, site.z, s.progress, 0.03);
    const cos = Math.cos(yaw), sin = Math.sin(yaw);
    // local frame: +Z = facing direction of the board plane (plane front faces local −Z)
    const L = (lx: number, ly: number, lz: number): [number, number, number] => [
      site.x + lx * cos + lz * sin,
      baseY + ly,
      site.z - lx * sin + lz * cos,
    ];
    for (const px of [-1.7, 1.7]) {
      const p = L(px, 0, 0.08);
      buf.box(p[0], p[1] - 0.9, p[2], 0.26, 3.5, 0.26, C_WOOD_DARK, yaw, true);
      const foot = L(px, 0, 0.08);
      buf.box(foot[0], foot[1] - 0.9, foot[2], 0.5, 0.42, 0.5, C_ROOF_DARK, yaw, true);
      // snow cap on the post top
      const top = L(px, 2.62, 0.08);
      buf.box(top[0], top[1], top[2], 0.34, 0.14, 0.34, C_SNOW_BRIGHT, yaw, true);
    }
    const b = L(0, 1.62, 0.1);
    buf.box(b[0], b[1], b[2], boardW + 0.2, boardH + 0.16, 0.16, C_WOOD, yaw, true);
    const t1 = L(0, 1.62 + boardH + 0.04, 0.1);
    buf.box(t1[0], t1[1], t1[2], boardW + 0.36, 0.16, 0.24, C_SNOW_BRIGHT, yaw, true);
    const t2 = L(0, 1.46, 0.1);
    buf.box(t2[0], t2[1], t2[2], boardW + 0.34, 0.14, 0.22, C_WOOD_DARK, yaw, true);

    const tex = textureWoodSign(scene, `alpineSignTex_${i}`, s.text, s.sub, s.cold ?? false);
    const node = new TransformNode(`alpineSignNode_${i}`, scene);
    node.parent = parent;
    node.position.set(site.x, baseY, site.z);
    node.rotation.y = yaw;
    createSignPlane(scene, node, `alpineSignFace_${i}`, boardW, boardH, tex, {
      emissive: 0.34,
      x: 0,
      y: 1.62 + boardH * 0.5,
      z: 0.1 - 0.09,
      yaw: 0,
      twoSided: true,
    });
    count++;
  }
  if (count === 0) return null;
  return buf.finalize('alpineSignPosts', parent, vcMat, scene, { receiveShadows: false });
}

// ————————————————————————————————————————————————————————————————————————————
// Snow piles along the outside of the main curves (thin-instanced faceted mounds)
// ————————————————————————————————————————————————————————————————————————————
function buildMoundBuf(): GeoBuilder {
  const buf = new GeoBuilder();
  buf.blob(0, 0.45, 0, 3.1, 1.55, 2.3, C_SNOW_BRIGHT, 1.7, 0.22);
  buf.blob(2.3, 0.3, 0.7, 2.0, 1.15, 1.7, C_SNOW_SOFT, 3.4, 0.24);
  buf.blob(-2.2, 0.2, -0.6, 1.7, 0.95, 1.5, C_SNOW_SOFT, 5.1, 0.24);
  // blue under-shade skirt hugs the ground so the mound reads in flat light
  buf.blob(0, -0.05, 0, 3.5, 0.5, 2.7, C_SNOW_SHADE, 7.3, 0.18);
  return buf;
}

/** Curve centres (progress) whose outside gets 2–3 drift piles. */
export const SNOW_PILE_CENTERS = [0.08, 0.16, 0.235, 0.39, 0.478, 0.56, 0.592, 0.77, 0.892];

export function buildSnowPiles(
  scene: Scene,
  parent: TransformNode,
  vcMat: PBRMaterial,
  isMobile: boolean,
): Mesh | null {
  const buf = buildMoundBuf();
  const mesh = buf.finalize('alpineSnowPiles', parent, vcMat, scene, { receiveShadows: false });
  const inst: Array<{ pos: Vector3; yaw: number; scale: Vector3; color: [number, number, number] }> = [];
  const centers = isMobile ? SNOW_PILE_CENTERS.filter((_, i) => i % 2 === 0) : SNOW_PILE_CENTERS;
  let id = 0;
  for (const c of centers) {
    const p = curviestAround(c, 0.026);
    // determine the outside of the curve: compare a point pushed outward at p and at p±
    for (let k = 0; k < 2; k++) {
      const fwd = (k === 0 ? -1 : 1) * (5 + hash01(id, 2.1) * 5);
      const site = siteAt(p, 26, fwd);
      const x = site.x + site.frame.outX * (hash01(id, 4.4) * 2);
      const z = site.z + site.frame.outZ * (hash01(id, 4.4) * 2);
      if (!roadClear(x, z, 22.5)) continue;
      const sc = 0.75 + hash01(id + 5, 6.6) * 0.6;
      inst.push({
        pos: new Vector3(x, groundHeightAt(x, z) - 0.25, z),
        yaw: hash01(id + 11, 8.8) * Math.PI * 2,
        scale: new Vector3(sc, sc * (0.8 + hash01(id + 13, 1.3) * 0.45), sc),
        color: [1, 1, 1],
      });
      id++;
    }
  }
  if (inst.length === 0) {
    mesh.dispose();
    return null;
  }
  applyThinInstances(mesh, inst, true);
  return mesh;
}

// ————————————————————————————————————————————————————————————————————————————
// Tiny ski playground: slalom flags + snow cannon (static, outside of a curve)
// ————————————————————————————————————————————————————————————————————————————
export const SKI_ANCHOR = { progress: 0.16, search: 0.03 };

export function buildSkiProps(
  scene: Scene,
  parent: TransformNode,
  vcMat: PBRMaterial,
  isMobile: boolean,
): Mesh | null {
  const p = curviestAround(SKI_ANCHOR.progress, SKI_ANCHOR.search);
  const buf = new GeoBuilder();
  let placed = 0;

  // ——— slalom flags ———
  const flagCols = [C_RED, C_BLUE, C_RED];
  const nFlags = isMobile ? 2 : 3;
  for (let i = 0; i < nFlags; i++) {
    const site = siteAtClear(p, 35 + i * 4.5, 28, (i - 1) * 5);
    if (!site) continue;
    const y = site.y;
    buf.cylinder(site.x, y - 0.4, site.z, 0.09, 0.06, 3.6, 5, C_METAL_DARK, { capTop: true, jitter: 0.03 });
    // base snow mound
    buf.blob(site.x, y + 0.05, site.z, 0.7, 0.34, 0.7, C_SNOW_BRIGHT, i * 2.3, 0.2);
    // flag (triangle pointing away from the pole, toward the track)
    const fx = site.frame.outX * 0.95, fz = site.frame.outZ * 0.95;
    const tx = site.frame.tanX * 1.15, tz = site.frame.tanZ * 1.15;
    const top: [number, number, number] = [site.x + fx * 0.1, y + 2.95, site.z + fz * 0.1];
    const bot: [number, number, number] = [site.x + fx * 0.1, y + 2.1, site.z + fz * 0.1];
    const tip: [number, number, number] = [site.x - fx * 1.15 + tx * 0.6, y + 2.5, site.z - fz * 1.15 + tz * 0.6];
    buf.doubleTri(top, bot, tip, flagCols[i % flagCols.length], [site.frame.outX, 0.2, site.frame.outZ]);
    placed++;
  }

  // ——— snow cannon ———
  const cannonSite = siteAtClear(p, 30, 26, 12);
  if (cannonSite) {
    const y = cannonSite.y;
    const ox = cannonSite.frame.outX, oz = cannonSite.frame.outZ;
    const tx = cannonSite.frame.tanX, tz = cannonSite.frame.tanZ;
    // sled base
    const byaw = Math.atan2(ox, oz);
    buf.box(cannonSite.x, y - 0.1, cannonSite.z, 1.1, 0.24, 2.2, C_ROOF_DARK, byaw, true);
    // wheels
    for (const s of [-1, 1]) {
      buf.blob(cannonSite.x + tx * s * 0.75, y + 0.28, cannonSite.z + tz * s * 0.75, 0.36, 0.36, 0.2, C_METAL_DARK, s * 1.7, 0.06);
    }
    // barrel: slanted tube pointing up and away from the track
    const b0: [number, number, number] = [cannonSite.x - ox * 0.5, y + 0.75, cannonSite.z - oz * 0.5];
    const b1: [number, number, number] = [cannonSite.x + ox * 0.9 + tx * 0.5, y + 2.05, cannonSite.z + oz * 0.9 + tz * 0.5];
    buf.tube([b0, b1], 0.32, 8, C_METAL, 0.26);
    const b2: [number, number, number] = [b1[0] + ox * 0.36, b1[1] + 0.24, b1[2] + oz * 0.36];
    buf.tube([b1, b2], 0.3, 8, C_ROOF_DARK, 0.42);
    // support yoke
    buf.box(cannonSite.x - ox * 0.1, y + 0.14, cannonSite.z - oz * 0.1, 0.34, 0.75, 0.34, C_METAL_DARK, byaw, true);
    // snow mound being made
    buf.blob(cannonSite.x + ox * 3.2 + tx * 0.6, y + 0.35, cannonSite.z + oz * 3.2 + tz * 0.6, 2.6, 1.15, 2.2, mixRGB(C_SNOW_BRIGHT, C_SNOW_SOFT, 0.5), 4.9, 0.22);
    placed++;
  }
  if (placed === 0) return null;
  return buf.finalize('alpineSkiProps', parent, vcMat, scene, { receiveShadows: false });
}
