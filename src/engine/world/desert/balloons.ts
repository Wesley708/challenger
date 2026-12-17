// ————————————————————————————————————————————————————————————————————————————
// DESERT SCENERY — 4 colourful low-poly hot-air balloons drifting slowly
// 50-90 m above the plain, 100-135 m from the centreline. Faceted envelopes
// with colour gores (vertex colours), basket and rope lines; each balloon has
// its own slow, independent drift in update().
// ————————————————————————————————————————————————————————————————————————————
import { Mesh, PBRMaterial, Scene, TransformNode } from '@babylonjs/core';
import { GeoBuilder, lin, scaleRGB, hash01 } from './geometry';
import { groundHeightAt } from '../mapLayout';
import { roadClear, siteAt } from './track';

export interface BalloonSpec {
  progress: number;
  lateral: number;
  /** altitude of the balloon origin (basket bottom) in metres above the ground */
  height: number;
  scale: number;
  colors: [string, string, string];
  drift: number;
  phase: number;
}

export const BALLOON_SPECS: BalloonSpec[] = [
  { progress: 0.29, lateral: -110, height: 56, scale: 0.95, colors: ['#b5532f', '#f0e2c4', '#d9924a'], drift: 9, phase: 0.3 },
  { progress: 0.54, lateral: -120, height: 88, scale: 1.05, colors: ['#4f7f45', '#f0e2c4', '#ffb347'], drift: 11, phase: 1.9 },
  { progress: 0.67, lateral: 135, height: 62, scale: 1.0, colors: ['#2b3a4a', '#ffb347', '#f0e2c4'], drift: 10, phase: 3.4 },
  { progress: 0.86, lateral: 110, height: 75, scale: 0.9, colors: ['#ff6b3d', '#f0e2c4', '#a8452c'], drift: 8, phase: 4.8 },
];

const SEG = 12;
const PROFILE_R = [0.3, 0.58, 0.84, 1.0, 0.97, 0.83, 0.58, 0.14];
const PROFILE_Y = [0, 0.07, 0.19, 0.36, 0.54, 0.72, 0.86, 1.0];

function buildBalloonMesh(
  scene: Scene,
  parent: TransformNode,
  material: PBRMaterial,
  name: string,
  spec: BalloonSpec,
): Mesh {
  const buf = new GeoBuilder();
  const R = 7.2 * spec.scale;
  const H = 14.5 * spec.scale;
  const envBottom = 3.3 * spec.scale;
  const cols = [lin(spec.colors[0]), lin(spec.colors[1]), lin(spec.colors[2])];
  const rings: Array<Array<[number, number, number]>> = [];
  for (let r = 0; r < PROFILE_Y.length; r++) {
    const ring: Array<[number, number, number]> = [];
    for (let i = 0; i < SEG; i++) {
      const a = (i / SEG) * Math.PI * 2;
      ring.push([Math.cos(a) * R * PROFILE_R[r], envBottom + H * PROFILE_Y[r], Math.sin(a) * R * PROFILE_R[r]]);
    }
    rings.push(ring);
  }
  for (let r = 0; r < rings.length - 1; r++) {
    const r0 = rings[r], r1 = rings[r + 1];
    for (let i = 0; i < SEG; i++) {
      const j = (i + 1) % SEG;
      const goreCol = cols[Math.floor(i / 2) % 3];
      const shade = 0.9 + 0.2 * hash01(r * 7 + i, 3, spec.phase + 5);
      const a = ((i + 0.5) / SEG) * Math.PI * 2;
      const hint: [number, number, number] = [Math.cos(a), 0.35, Math.sin(a)];
      buf.quad(r0[i], r0[j], r1[j], r1[i], scaleRGB(goreCol, shade), hint);
    }
  }
  // top cap
  const topRing = rings[rings.length - 1];
  const topCentre: [number, number, number] = [0, envBottom + H + 0.15 * spec.scale, 0];
  for (let i = 0; i < SEG; i++) {
    const j = (i + 1) % SEG;
    buf.tri(topRing[i], topRing[j], topCentre, scaleRGB(cols[2], 0.9), [0, 1, 0]);
  }
  // dark mouth (underside opening)
  const botRing = rings[0];
  const mouthCentre: [number, number, number] = [0, envBottom + 0.5 * spec.scale, 0];
  for (let i = 0; i < SEG; i++) {
    const j = (i + 1) % SEG;
    buf.tri(botRing[i], botRing[j], mouthCentre, lin('#3a2416'), [0, -1, 0]);
  }

  // basket + burner frame
  const bw = 1.5 * spec.scale, bh = 1.15 * spec.scale, bd = 1.5 * spec.scale;
  buf.box(-bw * 0.5, 0, -bd * 0.5, bw, bh, bd, lin('#7a5a3a'), 0, true);
  buf.box(-bw * 0.5 - 0.06, bh - 0.16 * spec.scale, -bd * 0.5 - 0.06, bw + 0.12, 0.18 * spec.scale, bd + 0.12, lin('#5b4128'), 0, true);
  buf.box(-bw * 0.5 - 0.04, 0.15 * spec.scale, -bd * 0.5 - 0.04, bw + 0.08, 0.14 * spec.scale, bd + 0.08, lin('#9c7a4e'), 0, true);
  // burner
  buf.cylinder(0, bh + 0.5 * spec.scale, 0, 0.22 * spec.scale, 0.3 * spec.scale, 0.45 * spec.scale, 6, lin('#2b2b2e'), { capTop: true, jitter: 0.03 });

  // 4 ropes: basket corners → envelope mouth
  const ropeCol = lin('#2b2b2e');
  const corner = bw * 0.52;
  const mouthR = R * PROFILE_R[0];
  const corners: Array<[number, number]> = [[-corner, -corner], [corner, -corner], [corner, corner], [-corner, corner]];
  for (let k = 0; k < 4; k++) {
    const [cx, cz] = corners[k];
    const a = Math.atan2(cz, cx);
    const ex = Math.cos(a) * mouthR, ez = Math.sin(a) * mouthR;
    buf.tube(
      [
        [cx, bh, cz],
        [cx * 0.7 + ex * 0.3, (bh + envBottom) * 0.55, cz * 0.7 + ez * 0.3],
        [ex, envBottom + 0.15, ez],
      ],
      0.06 * spec.scale,
      4,
      ropeCol,
    );
  }

  const mesh = buf.finalize(name, parent, material, scene, { receiveShadows: false });
  return mesh;
}

export interface BalloonHandle {
  update: (elapsedSec: number) => void;
}

export function buildBalloons(
  scene: Scene,
  parent: TransformNode,
  material: PBRMaterial,
  isMobile: boolean,
): BalloonHandle {
  const specs = isMobile ? BALLOON_SPECS.slice(0, 3) : BALLOON_SPECS;
  const nodes: TransformNode[] = [];
  const items: Array<{ node: TransformNode; baseX: number; baseY: number; baseZ: number; drift: number; phase: number }> = [];

  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i];
    const site = siteAt(spec.progress, spec.lateral);
    if (!roadClear(site.x, site.z, 60)) continue;
    const g = groundHeightAt(site.x, site.z);
    const node = new TransformNode(`desertBalloonNode_${i}`, scene);
    node.parent = parent;
    node.position.set(site.x, g + spec.height, site.z);
    node.rotation.y = spec.phase;
    nodes.push(node);
    buildBalloonMesh(scene, node, material, `desertBalloon_${i}`, spec);
    items.push({
      node,
      baseX: site.x,
      baseY: g + spec.height,
      baseZ: site.z,
      drift: spec.drift,
      phase: spec.phase,
    });
  }

  // Precompute nothing per frame: direct writes only.
  const update = (elapsedSec: number): void => {
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const p = it.phase;
      it.node.position.x = it.baseX + Math.sin(elapsedSec * 0.052 + p) * it.drift + Math.sin(elapsedSec * 0.023 + p * 2.1) * it.drift * 0.35;
      it.node.position.z = it.baseZ + Math.cos(elapsedSec * 0.041 + p * 1.3) * it.drift * 0.9;
      it.node.position.y = it.baseY + Math.sin(elapsedSec * 0.085 + p * 0.7) * 1.9;
      it.node.rotation.y = p * 2.3 + elapsedSec * 0.03;
    }
  };
  return { update };
}
