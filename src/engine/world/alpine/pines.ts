// ————————————————————————————————————————————————————————————————————————————
// ALPINE SCENERY — hero snowy pine groves (thin-instanced)
// Two pine variants (tall 8 m / bushy 5.2 m) with brown trunks, dark-green
// skirts and thick snow caps on every tier. Placed as clusters along the lap
// (progress/lateral, pushed clear of the road + kept out of the frozen lake) and
// as bigger "grove belts" that fill the void between the track and the mountains.
// ————————————————————————————————————————————————————————————————————————————
import { Mesh, PBRMaterial, Scene, TransformNode, Vector3 } from '@babylonjs/core';
import { GeoBuilder, hash01, lin, scaleRGB, type RGB } from './geometry';
import { C_PINE, C_PINE_DARK, C_SNOW, C_SNOW_SHADE, C_WOOD_DARK } from './palette';
import { groundHeightAt } from '../mapLayout';
import { roadClear, insideLake, siteAt } from './track';
import { applyThinInstances } from '../worldMeshUtils';

function coneBand(
  buf: GeoBuilder,
  y0: number,
  r0: number,
  y1: number,
  r1: number,
  sides: number,
  col: RGB,
  phase: number,
  jag: number,
  seedA: number,
  seedB: number,
): void {
  for (let i = 0; i < sides; i++) {
    const a0 = phase + (i / sides) * Math.PI * 2;
    const a1 = phase + ((i + 1) / sides) * Math.PI * 2;
    const j0 = 1 + (hash01(i, seedA, seedB) - 0.5) * 2 * jag;
    const j1 = 1 + (hash01(i + 1, seedA, seedB) - 0.5) * 2 * jag;
    const b0: [number, number, number] = [Math.cos(a0) * r0 * j0, y0, Math.sin(a0) * r0 * j0];
    const b1: [number, number, number] = [Math.cos(a1) * r0 * j1, y0, Math.sin(a1) * r0 * j1];
    const t0: [number, number, number] = [Math.cos(a0) * r1, y1, Math.sin(a0) * r1];
    const t1: [number, number, number] = [Math.cos(a1) * r1, y1, Math.sin(a1) * r1];
    const midA = (a0 + a1) * 0.5;
    const shade = 0.9 + 0.2 * hash01(i, seedA + 3, seedB);
    buf.quad(b0, b1, t1, t0, scaleRGB(col, shade), [Math.cos(midA), 0.25, Math.sin(midA)]);
  }
}

/** One snowy pine, base at the origin. Total height ≈ `h`. */
function buildPineBuf(h: number, tiers: number, sides: number, seed: number): GeoBuilder {
  const buf = new GeoBuilder();
  const trunkH = h * 0.34;
  const trunkR = 0.1 + h * 0.016;
  buf.cylinder(0, -0.4, 0, trunkR * 1.15, trunkR * 0.8, trunkH + 0.4, 5, C_WOOD_DARK, { capTop: true, jitter: 0.07, phase: seed });
  for (let k = 0; k < tiers; k++) {
    const y = h * (0.15 + k * (0.68 / tiers));
    const th = h * (0.32 - k * 0.025);
    const r = h * 0.245 * (1 - k * (0.72 / tiers));
    const phase = seed + k * 0.55;
    // green skirt
    coneBand(buf, y, r, y + th * 0.72, r * 0.3, sides, k % 2 === 0 ? C_PINE : C_PINE_DARK, phase, 0.16, seed + k * 3, 1.7);
    // snow cap (slightly wider than the skirt at that height so it overhangs)
    coneBand(buf, y + th * 0.5, r * 0.6, y + th, 0, sides, k % 2 === 0 ? C_SNOW : C_SNOW_SHADE, phase + 0.2, 0.14, seed + k * 5, 4.1);
  }
  return buf;
}

interface PineCluster {
  progress: number;
  lateral: number;
  count: number;
  radius: number;
  seed: number;
  /** minimum road clearance for this cluster */
  clear?: number;
}

export const PINE_CLUSTERS: PineCluster[] = [
  // roadside hero clusters (one per straight/curve, alternating sides)
  { progress: 0.10, lateral: 32, count: 8, radius: 15, seed: 1.2 },
  { progress: 0.215, lateral: -31, count: 8, radius: 14, seed: 2.4 },
  { progress: 0.365, lateral: -33, count: 9, radius: 15, seed: 3.1 },
  { progress: 0.535, lateral: 32, count: 8, radius: 14, seed: 4.6 },
  { progress: 0.70, lateral: 34, count: 9, radius: 15, seed: 5.3 },
  { progress: 0.83, lateral: -30, count: 8, radius: 14, seed: 6.8 },
  { progress: 0.935, lateral: 31, count: 8, radius: 14, seed: 7.5 },
  // grove belts far from the road (fill the gap toward the mountain backdrop)
  { progress: 0.135, lateral: 86, count: 12, radius: 26, seed: 8.3, clear: 55 },
  { progress: 0.46, lateral: -84, count: 11, radius: 24, seed: 9.1, clear: 55 },
  { progress: 0.665, lateral: 92, count: 12, radius: 26, seed: 10.4, clear: 55 },
  { progress: 0.875, lateral: 86, count: 11, radius: 24, seed: 11.6, clear: 55 },
];

export function buildPines(
  scene: Scene,
  parent: TransformNode,
  vcMat: PBRMaterial,
  isMobile: boolean,
  isUnderMountain?: (x: number, z: number, margin?: number) => boolean,
): Mesh[] {
  const tallBuf = buildPineBuf(8.2, 4, 6, 1.3);
  const bushyBuf = buildPineBuf(5.4, 3, 6, 5.9);
  const tallMesh = tallBuf.finalize('alpinePinesTall', parent, vcMat, scene, { receiveShadows: false });
  const bushyMesh = bushyBuf.finalize('alpinePinesBushy', parent, vcMat, scene, { receiveShadows: false });

  const tall: Array<{ pos: Vector3; yaw: number; scale: Vector3; color: [number, number, number] }> = [];
  const bushy: Array<{ pos: Vector3; yaw: number; scale: Vector3; color: [number, number, number] }> = [];
  const clusters = isMobile ? PINE_CLUSTERS.filter((_, i) => i % 2 === 0 || i >= 7) : PINE_CLUSTERS;
  let id = 0;
  for (const c of clusters) {
    const center = siteAt(c.progress, c.lateral);
    const n = isMobile ? Math.max(3, Math.round(c.count * 0.55)) : c.count;
    const minDist = c.clear ?? 24;
    for (let i = 0; i < n; i++) {
      const ang = hash01(i, id, c.seed) * Math.PI * 2;
      const rad = 2.0 + Math.sqrt(hash01(i + 9, id, c.seed)) * c.radius;
      const x = center.x + Math.cos(ang) * rad;
      const z = center.z + Math.sin(ang) * rad;
      if (!roadClear(x, z, minDist)) continue;
      if (insideLake(x, z, 4)) continue;
      if (isUnderMountain?.(x, z, 6)) continue;
      const isTall = hash01(i + 3, id, c.seed) > 0.35;
      const sc = isTall ? 0.78 + hash01(i + 21, id, c.seed) * 0.42 : 0.8 + hash01(i + 21, id, c.seed) * 0.5;
      const tint = 0.92 + hash01(i + 33, id, c.seed) * 0.16;
      const item = {
        pos: new Vector3(x, groundHeightAt(x, z) - 0.12, z),
        yaw: hash01(i + 41, id, c.seed) * Math.PI * 2,
        scale: new Vector3(sc, sc * (0.88 + hash01(i + 51, id, c.seed) * 0.3), sc),
        color: [tint, tint * 1.02, tint] as [number, number, number],
      };
      (isTall ? tall : bushy).push(item);
      id++;
    }
  }
  if (tall.length === 0) tallMesh.isVisible = false;
  else applyThinInstances(tallMesh, tall, true);
  if (bushy.length === 0) bushyMesh.isVisible = false;
  else applyThinInstances(bushyMesh, bushy, true);
  return [tallMesh, bushyMesh];
}
