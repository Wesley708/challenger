// ————————————————————————————————————————————————————————————————————————————
// ALPINE SCENERY — falling snow (thin-instanced billboard flakes)
// 420 low-poly quads (140 on mobile) inside a 70 × 40 × 70 m box that follows
// `scene.activeCamera`; flakes fall with a wind drift and wrap in the box. The
// matrices are rewritten in place every frame (no allocation) and billboarded
// against the camera's world matrix so the flakes always face the viewer.
// ————————————————————————————————————————————————————————————————————————————
import { Matrix, Mesh, Scene, StandardMaterial, TransformNode } from '@babylonjs/core';
import { GeoBuilder, lin } from './geometry';
import { WIND_DIR } from './smoke';

export interface SnowfallSystem {
  update: (elapsedSec: number) => void;
}

export const SNOW_BOX = { w: 70, h: 40, d: 70 };

export function buildSnowfall(
  scene: Scene,
  parent: TransformNode,
  flakeMat: StandardMaterial,
  isMobile: boolean,
): SnowfallSystem {
  const count = isMobile ? 140 : 420;
  const W = SNOW_BOX.w;
  const H = SNOW_BOX.h;
  const D = SNOW_BOX.d;

  // small diamond flake (2 tris), double-sided via the material
  const buf = new GeoBuilder();
  const R = 0.024;
  buf.quad([-R, 0, 0], [0, -R * 1.3, 0], [R, 0, 0], [0, R * 1.3, 0], lin('#ffffff'), [0, 0, -1]);
  const mesh = buf.finalize('alpineSnowfall', parent, flakeMat, scene, { alwaysActive: true, receiveShadows: false });

  // deterministic per-flake state
  const px = new Float32Array(count);
  const py = new Float32Array(count);
  const pz = new Float32Array(count);
  const spd = new Float32Array(count);
  const size = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const h1 = Math.sin(i * 12.9898 + 4.1414) * 43758.5453;
    const h2 = Math.sin(i * 78.233 + 1.2345) * 12543.853;
    const h3 = Math.sin(i * 39.346 + 9.8765) * 23421.631;
    const f1 = h1 - Math.floor(h1);
    const f2 = h2 - Math.floor(h2);
    const f3 = h3 - Math.floor(h3);
    px[i] = f1 * W;
    py[i] = f2 * H;
    pz[i] = f3 * D;
    spd[i] = 2.1 + (f1 + f3) * 1.6;
    size[i] = 0.75 + f2 * 0.85;
  }

  const matrices = new Float32Array(count * 16);
  mesh.thinInstanceSetBuffer('matrix', matrices, 16, false);
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.doNotSyncBoundingInfo = true;

  const m = new Matrix();
  const mm = m.m as unknown as Float32Array;
  const yBottomOffset = 13; // flakes live from camY − 13 up to camY + 27

  const update = (elapsedSec: number): void => {
    const cam = scene.activeCamera;
    const cwx = cam ? cam.globalPosition.x : 0;
    const cwy = cam ? cam.globalPosition.y : 2;
    const cwz = cam ? cam.globalPosition.z : 0;
    // camera world matrix rows give the billboard basis (Babylon row-major storage)
    const cw = cam ? (cam.getWorldMatrix().m as unknown as Float32Array) : null;
    let rx = 1, ry = 0, rz = 0, ux = 0, uy = 1, uz = 0;
    if (cw) {
      rx = cw[0]; ry = cw[1]; rz = cw[2];
      ux = cw[4]; uy = cw[5]; uz = cw[6];
    }
    const baseY = cwy - yBottomOffset;
    for (let i = 0; i < count; i++) {
      const s = spd[i];
      const wx = px[i] + WIND_DIR.x * s * 0.5 * elapsedSec - cwx;
      const wz = pz[i] + WIND_DIR.z * s * 0.5 * elapsedSec - cwz;
      const wy = py[i] - s * elapsedSec - baseY;
      let x = wx % W; if (x < 0) x += W;
      let z = wz % D; if (z < 0) z += D;
      let y = wy % H; if (y < 0) y += H;
      x += cwx - W * 0.5;
      z += cwz - D * 0.5;
      y += baseY;
      const k = size[i];
      // billboard quad: X axis = camera right * k, Y axis = camera up * k
      mm[0] = rx * k; mm[1] = ry * k; mm[2] = rz * k; mm[3] = 0;
      mm[4] = ux * k; mm[5] = uy * k; mm[6] = uz * k; mm[7] = 0;
      mm[8] = 0; mm[9] = 0; mm[10] = 1; mm[11] = 0;
      mm[12] = x; mm[13] = y; mm[14] = z; mm[15] = 1;
      mesh.thinInstanceSetMatrixAt(i, m, false);
    }
    mesh.thinInstanceBufferUpdated('matrix');
  };

  return { update };
}
