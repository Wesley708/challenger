// ————————————————————————————————————————————————————————————————————————————
// DESERT SCENERY — "Redemoinhos de poeira" (faceted translucent dust devils
// roaming slowly over the open plain next to the straights).
// ————————————————————————————————————————————————————————————————————————————
import { Mesh, PBRMaterial, Scene, TransformNode } from '@babylonjs/core';
import { GeoBuilder, lin, mixRGB, scaleRGB, hash01 } from './geometry';
import { minGroundAround, roadClear, siteAt } from './track';

const C_DUST_LOW = lin('#d9b071');
const C_DUST_HIGH = lin('#c99a5c');
const C_DUST_CORE = lin('#e3c28a');

export const DUST_DEVIL_SITES = [
  { progress: 0.115, lateral: 88, height: 27, dir: 1, phase: 0.4 },
  { progress: 0.32, lateral: -78, height: 24, dir: -1, phase: 2.6 },
  { progress: 0.585, lateral: 62, height: 22, dir: 1, phase: 4.2 },
];

function appendDustShell(buf: GeoBuilder, height: number, scaleR: number, twist: number, seed: number, core = false): void {
  const SIDES = 9;
  const rings = [0, 0.1, 0.26, 0.46, 0.68, 0.86, 1.0];
  const radii = [0.65, 1.25, 2.1, 3.0, 3.8, 4.3, 4.7];
  const ringPts: Array<Array<[number, number, number]>> = [];
  for (let r = 0; r < rings.length; r++) {
    const y = rings[r] * height;
    const rad = radii[r] * scaleR * (1 + 0.18 * Math.sin(r * 1.7 + seed));
    const ring: Array<[number, number, number]> = [];
    for (let i = 0; i < SIDES; i++) {
      const a = (i / SIDES) * Math.PI * 2 + r * twist + seed;
      const wob = 1 + 0.12 * (hash01(i, r, seed) - 0.5);
      ring.push([Math.cos(a) * rad * wob, y, Math.sin(a) * rad * wob]);
    }
    ringPts.push(ring);
  }
  for (let r = 0; r < ringPts.length - 1; r++) {
    const r0 = ringPts[r], r1 = ringPts[r + 1];
    for (let i = 0; i < SIDES; i++) {
      const j = (i + 1) % SIDES;
      const t = (rings[r] + rings[r + 1]) * 0.5;
      const base = core ? C_DUST_CORE : mixRGB(C_DUST_LOW, C_DUST_HIGH, t);
      const col = scaleRGB(base, 0.9 + 0.2 * hash01(r * 5 + i, 2, seed));
      const a = ((i + 0.5) / SIDES) * Math.PI * 2 + r * twist + seed;
      // no hint: keep the shell single-sided geometry and rely on two-sided material
      buf.quad(r0[i], r0[j], r1[j], r1[i], col, [Math.cos(a), 0.1, Math.sin(a)]);
    }
  }
}

export interface FunHandle {
  update: (elapsedSec: number) => void;
}

export function buildFun(
  scene: Scene,
  parent: TransformNode,
  isMobile: boolean,
  isUnderMountain?: (x: number, z: number, margin?: number) => boolean,
): FunHandle {
  const dustMat = new PBRMaterial('desertDustDevilMat', scene);
  dustMat.albedoColor.set(1, 1, 1);
  dustMat.roughness = 1.0;
  dustMat.metallic = 0.0;
  dustMat.environmentIntensity = 0.35;
  dustMat.specularIntensity = 0.0;
  dustMat.maxSimultaneousLights = 3;
  dustMat.fogEnabled = true;
  dustMat.backFaceCulling = false;
  dustMat.twoSidedLighting = true;
  dustMat.alpha = 0.2;
  dustMat.opacityTexture = null;
  dustMat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
  dustMat.disableDepthWrite = true;
  dustMat.needDepthPrePass = false;

  const sites = isMobile ? DUST_DEVIL_SITES.slice(0, 1) : DUST_DEVIL_SITES;
  const items: Array<{ node: TransformNode; baseX: number; baseY: number; baseZ: number; phase: number; dir: number }> = [];
  for (let k = 0; k < sites.length; k++) {
    const s = sites[k];
    const site = siteAt(s.progress, s.lateral);
    if (!roadClear(site.x, site.z, 40)) continue;
    if (isUnderMountain?.(site.x, site.z, 12)) continue;
    const buf = new GeoBuilder();
    appendDustShell(buf, s.height, 1.0, 0.55, 1.3 + k * 2.1, false);
    appendDustShell(buf, s.height * 0.72, 0.55, 0.85, 5.6 + k, true);
    const node = new TransformNode(`desertDustDevilNode_${k}`, scene);
    node.parent = parent;
    const baseY = minGroundAround(site.x, site.z, 16) - 0.4;
    node.position.set(site.x, baseY, site.z);
    const mesh = buf.finalize(`desertDustDevil_${k}`, node, dustMat, scene, { receiveShadows: false });
    mesh.alwaysSelectAsActiveMesh = false;
    items.push({ node, baseX: site.x, baseY, baseZ: site.z, phase: s.phase, dir: s.dir });
  }

  const update = (elapsedSec: number): void => {
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      it.node.rotation.y = it.phase + elapsedSec * 0.9 * it.dir;
      it.node.position.x = it.baseX + Math.sin(elapsedSec * 0.1 + it.phase) * 15;
      it.node.position.z = it.baseZ + Math.cos(elapsedSec * 0.083 + it.phase * 1.4) * 15;
      it.node.position.y = it.baseY + Math.sin(elapsedSec * 0.31 + it.phase) * 0.5;
    }
  };
  return { update };
}
