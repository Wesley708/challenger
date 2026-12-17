// ————————————————————————————————————————————————————————————————————————————
// ALPINE SCENERY — "Arco de Gelo" (glacier cave style ice arch):
// translucent pale-blue crystal arch (≈ 17 m span, 12.5 m crown) with icicles
// under the soffit, ice shards around the feet and a snow drift base, standing
// on the outside of a curve facing the approaching cars.
// ————————————————————————————————————————————————————————————————————————————
import { Mesh, PBRMaterial, Scene, ShadowGenerator, TransformNode } from '@babylonjs/core';
import { GeoBuilder, hash01, mixRGB, scaleRGB } from './geometry';
import { C_ICE, C_ICE_BLUE, C_ICE_DEEP, C_ICE_LIGHT, C_SNOW, C_SNOW_BRIGHT, C_SNOW_SHADE, C_STONE_DARK } from './palette';
import { curviestAround, faceApproachYaw, maxGroundAround, roadClear, siteAtClear } from './track';

export const ICE_ARCH_ANCHOR = { progress: 0.478, search: 0.03, lateral: 42 };

export function buildIceArch(
  scene: Scene,
  parent: TransformNode,
  vcMat: PBRMaterial,
  iceMat: PBRMaterial,
  shadowCasters: Mesh[],
  shadowGenerator: ShadowGenerator | null,
): Mesh | null {
  const p = curviestAround(ICE_ARCH_ANCHOR.progress, ICE_ARCH_ANCHOR.search);
  const site = siteAtClear(p, ICE_ARCH_ANCHOR.lateral, 34, 0, 24);
  if (!site) return null;
  const groundY = maxGroundAround(site.x, site.z, 10) - 0.25;
  const yaw = faceApproachYaw(site.x, site.z, p, 0.035);

  const node = new TransformNode('alpineIceArchNode', scene);
  node.parent = parent;
  node.position.set(site.x, groundY, site.z);
  node.rotation.y = yaw;

  // ——— ice crystal arch ———
  const buf = new GeoBuilder();
  const W = 17;
  const H = 12.5;
  const U = 15;
  const SIDES = 6;
  // cross-section: hexagonal crystal (qx = along the arch normal, qz = depth)
  const ringQZ: Array<[number, number]> = [
    [1, -0.32], [0.45, -1], [-0.45, -1], [-1, -0.3], [-0.55, 0.95], [0.55, 0.95],
  ];
  const ringColors = [
    mixRGB(C_ICE_LIGHT, C_ICE, 0.3),   // outer crown facet (catches the light)
    mixRGB(C_ICE, C_ICE_DEEP, 0.35),
    mixRGB(C_ICE_DEEP, C_ICE_BLUE, 0.3), // soffit (inner underside)
    mixRGB(C_ICE_DEEP, C_ICE_BLUE, 0.5),
    mixRGB(C_ICE, C_ICE_LIGHT, 0.35),
    mixRGB(C_ICE_LIGHT, C_ICE, 0.5),
  ];

  interface Sample { x: number; y: number; qx: number; qy: number; th: number; dz: number; seg: number; }
  const samples: Sample[] = [];
  const baseAt = (u: number): { x: number; y: number } => {
    const phi = Math.PI * Math.max(0, Math.min(1, u));
    return { x: -Math.cos(phi) * W * 0.5, y: H * Math.pow(Math.max(0, Math.sin(phi)), 0.5) };
  };
  // buried feet
  samples.push({ x: -W * 0.5 - 1.5, y: -3.4, qx: 0, qy: 1, th: 2.5, dz: 2.5, seg: -2 });
  samples.push({ x: -W * 0.5 - 0.3, y: -0.3, qx: 0.2, qy: 0.98, th: 2.2, dz: 2.3, seg: -1 });
  for (let s = 0; s <= U; s++) {
    const u = s / U;
    const pt = baseAt(u);
    const p0 = baseAt(Math.max(0, u - 0.02));
    const p1 = baseAt(Math.min(1, u + 0.02));
    let tx = p1.x - p0.x, ty = p1.y - p0.y;
    const tl = Math.hypot(tx, ty) || 1;
    tx /= tl; ty /= tl;
    const qx = -ty, qy = tx;
    const sinPhi = Math.sin(Math.PI * u);
    const psi = Math.pow(Math.max(0, sinPhi), 0.5);
    const th = 0.55 + 1.7 * (1 - psi) + (hash01(s, 3, 5.7) - 0.5) * 0.32;
    const dz = 0.55 + 1.5 * (1 - psi) + (hash01(s, 5, 7.1) - 0.5) * 0.3;
    samples.push({ x: pt.x, y: pt.y, qx, qy, th, dz, seg: s });
  }
  samples.push({ x: W * 0.5 + 0.3, y: -0.3, qx: -0.2, qy: 0.98, th: 2.2, dz: 2.3, seg: U + 1 });
  samples.push({ x: W * 0.5 + 1.5, y: -3.4, qx: 0, qy: 1, th: 2.5, dz: 2.5, seg: U + 2 });

  const rings: Array<Array<[number, number, number]>> = [];
  for (const sm of samples) {
    const ring: Array<[number, number, number]> = [];
    for (let i = 0; i < SIDES; i++) {
      const [qf, zf] = ringQZ[i];
      ring.push([sm.x + sm.qx * qf * sm.th, sm.y + sm.qy * qf * sm.th, zf * sm.dz]);
    }
    rings.push(ring);
  }
  for (let r = 0; r < rings.length - 1; r++) {
    const r0 = rings[r], r1 = rings[r + 1];
    const seg = samples[r].seg;
    for (let i = 0; i < SIDES; i++) {
      const j = (i + 1) % SIDES;
      const baseCol = mixRGB(ringColors[i], ringColors[j], 0.5);
      const bandY = (samples[r].y + samples[r + 1].y) * 0.5;
      const band = bandY > H * 0.55 ? 1.1 : bandY > H * 0.2 ? 0.97 : 0.86;
      const col = scaleRGB(baseCol, band * (0.9 + 0.2 * hash01(seg * 5 + 1, i, 2.9)));
      const mid: [number, number, number] = [
        (r0[i][0] + r1[j][0]) * 0.5,
        (r0[i][1] + r1[j][1]) * 0.5,
        (r0[i][2] + r1[j][2]) * 0.5,
      ];
      const hint: [number, number, number] = [mid[0] - samples[r].x, mid[1] - samples[r].y, mid[2]];
      buf.quad(r0[i], r0[j], r1[j], r1[i], col, hint);
    }
  }
  // end caps
  for (const end of [0, rings.length - 1]) {
    const ring = rings[end];
    const hint: [number, number, number] = [end === 0 ? -1 : 1, 0, 0];
    for (let i = 1; i < SIDES - 1; i++) buf.tri(ring[0], ring[i], ring[i + 1], C_ICE_DEEP, hint);
  }
  // icicles hanging from the soffit
  for (let k = 0; k < 9; k++) {
    const u = 0.2 + (k / 8) * 0.6;
    const sIdx = 1 + Math.round(u * U);
    const sm = samples[Math.min(samples.length - 3, sIdx)];
    const soffitY = sm.y - sm.th * 0.95;
    const lx = sm.x + (hash01(k, 2, 1.1) - 0.5) * 0.8;
    const lz = (hash01(k, 4, 2.3) - 0.5) * sm.dz * 1.2;
    const len = 0.8 + hash01(k, 6, 3.5) * 1.5;
    buf.cylinder(lx, soffitY - len, lz, 0.03, 0.16 + hash01(k, 8) * 0.1, len, 4, C_ICE_LIGHT, { capTop: false, jitter: 0.04, phase: k });
  }
  // ice shards around the feet
  const shardSpots: Array<[number, number, number]> = [
    [-W * 0.5 - 2.2, 1.6, 2.1], [-W * 0.5 + 0.6, 1.1, 2.6], [-W * 0.5 - 1.4, 2.2, -1.8],
    [W * 0.5 + 2.1, 1.8, 2.2], [W * 0.5 - 0.4, 1.0, 2.4], [W * 0.5 + 1.5, 2.4, -1.7],
    [W * 0.5 + 3.0, 1.2, 0.6],
  ];
  for (let k = 0; k < shardSpots.length; k++) {
    const [sx, sh, sz] = shardSpots[k];
    buf.cylinder(sx, -0.4, sz, 0.42 + (k % 3) * 0.1, 0.03, sh + 0.4, 5, k % 2 === 0 ? C_ICE : C_ICE_LIGHT, {
      capTop: false,
      jitter: 0.12,
      phase: k * 0.8,
    });
  }
  const archMesh = buf.finalize('alpineIceArch', node, iceMat, scene, { receiveShadows: false });
  archMesh.alwaysSelectAsActiveMesh = true;
  shadowCasters.push(archMesh);
  shadowGenerator?.addShadowCaster(archMesh, false);

  // ——— opaque snow drifts + rocks at the feet (own mesh, vcMat) ———
  const sbuf = new GeoBuilder();
  const driftC = C_SNOW_BRIGHT;
  for (const side of [-1, 1]) {
    const fx = side * (W * 0.5 + 0.6);
    sbuf.blob(fx, 0.4, 1.2, 3.4, 1.5, 2.9, driftC, side * 2.1 + 0.7, 0.2);
    sbuf.blob(fx + side * 2.6, 0.3, -1.4, 2.4, 1.2, 2.2, C_SNOW, side * 1.3 + 2.2, 0.2);
    sbuf.blob(fx - side * 0.4, 0.2, -2.4, 2.0, 0.9, 1.8, C_SNOW_SHADE, side * 3.1 + 1.1, 0.2);
    sbuf.blob(fx + side * 3.6, 0.1, 1.6, 0.9, 0.5, 0.8, C_STONE_DARK, side + 4.4, 0.18);
  }
  // snow caps on the crown
  sbuf.blob(0, H + 0.3, 0.1, 2.8, 0.55, 1.0, C_SNOW_BRIGHT, 2.6, 0.2);
  sbuf.blob(-2.6, H * 0.92, 0.0, 1.6, 0.4, 0.8, C_SNOW_BRIGHT, 3.8, 0.2);
  sbuf.blob(2.6, H * 0.92, 0.0, 1.6, 0.4, 0.8, C_SNOW_BRIGHT, 4.9, 0.2);
  sbuf.finalize('alpineIceArchSnow', node, vcMat, scene, { receiveShadows: false });

  (node as unknown as { metadata: unknown }).metadata = { kind: 'iceArch', progress: p, yaw };
  return archMesh;
}
