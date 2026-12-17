// ————————————————————————————————————————————————————————————————————————————
// DESERT SCENERY — "Arco do Cânion" (Delicate-Arch style sandstone arch) + sign
// Focal point of the north straight/chicane (progress ≈ 0.235), 50 m outward.
// ————————————————————————————————————————————————————————————————————————————
import { Mesh, PBRMaterial, Scene, TransformNode } from '@babylonjs/core';
import { GeoBuilder, type RGB, hash01, lin, mixRGB, scaleRGB } from './geometry';
import { siteAt, roadClear, maxGroundAround, frameAtProgress } from './track';
import { groundHeightAt } from '../mapLayout';
import { createSignPlane, textureRusticSign } from './signs';

const C_TERRA = lin('#b5532f');
const C_RED_DARK = lin('#8f3b26');
const C_OCHRE = lin('#d9924a');
const C_CAP = lin('#d9b071');
const C_WOOD = lin('#7a5a3a');
const C_WOOD_DARK = lin('#5e4429');
const C_ROCK_DARK = lin('#7a3524');

export const ARCH_SITE = { progress: 0.255, lateral: 50 };

export function buildArch(
  scene: Scene,
  parent: TransformNode,
  material: PBRMaterial,
  shadowCasters: Mesh[],
  shadowGenerator: { addShadowCaster: (m: Mesh, visible?: boolean) => unknown } | null,
): void {
  const site = siteAt(ARCH_SITE.progress, ARCH_SITE.lateral);
  if (!roadClear(site.x, site.z, 35)) return;
  const groundY = maxGroundAround(site.x, site.z, 9);

  // Face the arch (and its sign, local -Z) towards the cars approaching from ~150 m back:
  // the arch plane is ALIGNED with the track there, so a tangent-aligned arch would read edge-on.
  const approach = frameAtProgress(ARCH_SITE.progress - 0.045);
  const toApproachX = approach.x - site.x;
  const toApproachZ = approach.z - site.z;
  const faceYaw = Math.atan2(-toApproachX, -toApproachZ);

  const node = new TransformNode('desertArchNode', scene);
  node.parent = parent;
  node.position.set(site.x, groundY, site.z);
  node.rotation.y = faceYaw;

  const buf = new GeoBuilder();

  // ——— swept arch fin ———
  const W = 21; // span between foot centres (~19 m opening)
  const H = 17; // crown height
  const U = 18;
  const SIDES = 8;
  const ringQZ: Array<[number, number]> = [
    [1, -0.5], [0.55, -1], [-0.55, -1], [-1, -0.5], [-1, 0.5], [-0.55, 1], [0.55, 1], [1, 0.5],
  ];
  const ringColors: RGB[] = [
    mixRGB(C_TERRA, C_OCHRE, 0.55), // outer crown (sunlit)
    mixRGB(C_TERRA, C_OCHRE, 0.35),
    mixRGB(C_TERRA, C_RED_DARK, 0.35),
    mixRGB(C_TERRA, C_RED_DARK, 0.55), // soffit (inner underside)
    mixRGB(C_TERRA, C_RED_DARK, 0.5),
    mixRGB(C_TERRA, C_OCHRE, 0.25),
    mixRGB(C_TERRA, C_OCHRE, 0.45),
    mixRGB(C_TERRA, C_OCHRE, 0.6),
  ];

  interface Sample { x: number; y: number; qx: number; qy: number; th: number; dz: number; seg: number; }
  const samples: Sample[] = [];
  const baseAt = (u: number): { x: number; y: number } => {
    const phi = Math.PI * Math.max(0, Math.min(1, u));
    const x = -Math.cos(phi) * W * 0.5;
    const y = H * Math.pow(Math.max(0, Math.sin(phi)), 0.58);
    return { x, y };
  };
  // buried foot extensions
  samples.push({ x: -W * 0.5 - 1.2, y: -3.2, qx: 0, qy: 1, th: 3.4, dz: 3.6, seg: -2 });
  samples.push({ x: -W * 0.5 - 0.2, y: -0.4, qx: 0.2, qy: 0.98, th: 2.9, dz: 3.1, seg: -1 });
  for (let s = 0; s <= U; s++) {
    const u = s / U;
    const p = baseAt(u);
    const p0 = baseAt(Math.max(0, u - 0.02));
    const p1 = baseAt(Math.min(1, u + 0.02));
    let tx = p1.x - p0.x, ty = p1.y - p0.y;
    const tl = Math.hypot(tx, ty) || 1;
    tx /= tl; ty /= tl;
    const qx = -ty, qy = tx; // in-plane normal (points up at the crown)
    const phi = Math.PI * u;
    const sinPhi = Math.sin(phi);
    const psi = Math.pow(Math.max(0, sinPhi), 0.5);
    const th = 0.62 + 1.45 * (1 - psi) + (hash01(s, 3, 11.7) - 0.5) * 0.26;
    const dz = 1.0 + 1.75 * (1 - psi) + (hash01(s, 5, 13.1) - 0.5) * 0.3;
    samples.push({ x: p.x, y: p.y, qx, qy, th, dz, seg: s });
  }
  samples.push({ x: W * 0.5 + 0.2, y: -0.4, qx: -0.2, qy: 0.98, th: 2.9, dz: 3.1, seg: U + 1 });
  samples.push({ x: W * 0.5 + 1.2, y: -3.2, qx: 0, qy: 1, th: 3.4, dz: 3.6, seg: U + 2 });

  const rings: Array<Array<[number, number, number]>> = [];
  const centers: Array<[number, number, number]> = [];
  for (const sm of samples) {
    const ring: Array<[number, number, number]> = [];
    for (let i = 0; i < SIDES; i++) {
      const [qf, zf] = ringQZ[i];
      ring.push([sm.x + sm.qx * qf * sm.th, sm.y + sm.qy * qf * sm.th, zf * sm.dz]);
    }
    rings.push(ring);
    centers.push([sm.x, sm.y, 0]);
  }
  for (let r = 0; r < rings.length - 1; r++) {
    const r0 = rings[r], r1 = rings[r + 1];
    const seg = samples[r].seg;
    for (let i = 0; i < SIDES; i++) {
      const j = (i + 1) % SIDES;
      const baseCol = mixRGB(ringColors[i], ringColors[j], 0.5);
      const bandY = (samples[r].y + samples[r + 1].y) * 0.5;
      const band = bandY > H * 0.62 ? 1.07 : bandY > H * 0.25 ? 0.95 : 0.82;
      const col = scaleRGB(baseCol, band * (0.92 + 0.16 * hash01(seg * 7 + 1, i, 3.3)));
      const mid: [number, number, number] = [
        (r0[i][0] + r1[j][0]) * 0.5,
        (r0[i][1] + r1[j][1]) * 0.5,
        (r0[i][2] + r1[j][2]) * 0.5,
      ];
      const cHint: [number, number, number] = [
        mid[0] - samples[r].x,
        mid[1] - samples[r].y,
        mid[2],
      ];
      buf.quad(r0[i], r0[j], r1[j], r1[i], col, cHint);
    }
  }
  // end caps (feet buried, but close the ends anyway)
  for (const end of [0, rings.length - 1]) {
    const ring = rings[end];
    const hint: [number, number, number] = [end === 0 ? -1 : 1, 0, 0];
    for (let i = 1; i < SIDES - 1; i++) {
      buf.tri(ring[0], ring[i], ring[i + 1], C_ROCK_DARK, hint);
    }
  }

  // ——— base rock shelves under both feet ———
  for (const side of [-1, 1]) {
    const fx = side * (W * 0.5 + 0.3);
    buf.cylinder(fx, -1.4, 0, 5.2, 3.8, 2.6, 7, scaleRGB(C_RED_DARK, 1.0), {
      capTop: true,
      jitter: 0.1,
      phase: side * 0.7,
      topYJitter: (i) => (hash01(i, side + 3, 2.2) - 0.5) * 0.5,
    });
    buf.cylinder(fx + side * 2.2, -1.2, 2.6, 2.8, 1.7, 2.0, 6, scaleRGB(C_TERRA, 0.9), {
      capTop: true,
      jitter: 0.1,
      phase: 1.3,
    });
  }

  // ——— rustic sign posts in front of the arch (towards the road, local -Z) ———
  const signZ = -13;
  const signYaw = 0.06; // a hair angled towards the approaching cars
  for (const px of [-2.55, 2.55]) {
    buf.box(px, -0.6, signZ, 0.26, 3.6, 0.26, C_WOOD_DARK, 0, true);
    buf.box(px, -0.6, signZ, 0.36, 0.5, 0.36, C_ROCK_DARK, 0, true);
  }
  buf.box(0, 1.5, signZ, 5.9, 1.75, 0.18, C_WOOD, 0, true);
  buf.box(0, 1.5, signZ, 6.1, 0.16, 0.24, C_WOOD_DARK, 0, true);
  buf.box(0, 3.09, signZ, 6.1, 0.16, 0.24, C_WOOD_DARK, 0, true);

  const archMesh = buf.finalize('desertArch', node, material, scene, { receiveShadows: false });
  shadowCasters.push(archMesh);
  shadowGenerator?.addShadowCaster(archMesh, false);

  // sign face (procedural wood text)
  const tex = textureRusticSign(scene, 'desertArchSignTex', 'ARCO DO CÂNION', 'MIRANTE NATURAL');
  createSignPlane(scene, node, 'desertArchSign', 5.65, 1.65, tex, {
    emissive: 0.32,
    x: 0,
    y: 2.38,
    z: signZ - 0.1,
    yaw: signYaw,
    twoSided: true,
  });

  // debug anchor for preview cameras
  (node as unknown as { metadata: unknown }).metadata = {
    kind: 'arch',
    progress: ARCH_SITE.progress,
    groundY: groundHeightAt(site.x, site.z),
  };
}
