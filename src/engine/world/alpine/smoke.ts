// ————————————————————————————————————————————————————————————————————————————
// ALPINE SCENERY — chimney / fire-barrel smoke (thin-instanced low-poly puffs)
// One icosahedron puff mesh; every anchor from the village gets 2 puffs (1 on
// mobile) rising, growing, drifting on the wind and shrinking back to zero so
// the loop wrap is invisible. No per-frame allocations.
// ————————————————————————————————————————————————————————————————————————————
import { Matrix, Mesh, PBRMaterial, Quaternion, Scene, TransformNode, Vector3 } from '@babylonjs/core';
import { GeoBuilder, lin } from './geometry';
import type { SmokeAnchor } from './village';

export interface SmokeSystem {
  update: (elapsedSec: number) => void;
}

// Wind direction shared with the snow (radians, +X/+Z plane)
export const WIND_DIR = { x: 0.86, z: 0.51 };

export function buildSmoke(
  scene: Scene,
  parent: TransformNode,
  smokeMat: PBRMaterial,
  anchors: SmokeAnchor[],
  isMobile: boolean,
): SmokeSystem {
  const perAnchor = isMobile ? 1 : 2;
  const n = anchors.length * perAnchor;
  const noop = (): void => {};
  if (n === 0) return { update: noop };

  // puff geometry: unit icosahedron blob, slightly squashed
  const buf = new GeoBuilder();
  buf.blob(0, 0, 0, 1, 0.82, 1, lin('#e9eef6'), 1.9, 0.16);
  const mesh = buf.finalize('alpineSmokePuffs', parent, smokeMat, scene, { alwaysActive: true, receiveShadows: false });

  const matrices = new Float32Array(n * 16);
  for (let i = 0; i < n; i++) {
    // start squeezed to zero so nothing pops on the first frame
    matrices[i * 16 + 0] = 0.0001;
    matrices[i * 16 + 5] = 0.0001;
    matrices[i * 16 + 10] = 0.0001;
    matrices[i * 16 + 15] = 1;
  }
  mesh.thinInstanceSetBuffer('matrix', matrices, 16, false);
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.doNotSyncBoundingInfo = true;

  const q = new Quaternion();
  const pos = new Vector3();
  const scl = new Vector3();
  const m = new Matrix();

  const update = (elapsedSec: number): void => {
    let idx = 0;
    for (let a = 0; a < anchors.length; a++) {
      const an = anchors[a];
      for (let k = 0; k < perAnchor; k++) {
        let t = (elapsedSec / an.period + an.phase + k / perAnchor) % 1;
        if (t < 0) t += 1;
        const driftU = t * an.drift;
        const wob = Math.sin(t * 7.4 + a * 1.9 + k * 2.3) * 0.28 * an.size;
        pos.set(
          an.x + WIND_DIR.x * driftU + wob,
          an.y + t * an.rise,
          an.z + WIND_DIR.z * driftU + wob * 0.7,
        );
        const grow = 0.5 + 2.1 * t;
        const rampIn = t < 0.1 ? t / 0.1 : 1;
        const rampOut = t > 0.68 ? Math.max(0, (1 - t) / 0.32) : 1;
        const s = an.size * grow * rampIn * rampOut;
        scl.set(s, s * 0.82, s);
        Quaternion.RotationYawPitchRollToRef(a * 0.7 + t * 1.4 + k, 0, 0, q);
        Matrix.ComposeToRef(scl, q, pos, m);
        mesh.thinInstanceSetMatrixAt(idx, m, false);
        idx++;
      }
    }
    mesh.thinInstanceBufferUpdated('matrix');
  };

  return { update };
}
