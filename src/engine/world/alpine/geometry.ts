// ————————————————————————————————————————————————————————————————————————————
// ALPINE SCENERY ("Pico Glacial") — low-level procedural geometry buffer
// Flat-shaded, vertex-coloured (linear PBR vertex colours), one triangle = 3 own
// vertices so every face keeps its own normal. Same conventions as the desert
// module (`world/desert/geometry.ts`): winding is auto-corrected against an
// outward hint, `box()` yaw is around Y at the box centre, `cylinder()` y = bottom.
// ————————————————————————————————————————————————————————————————————————————
import {
  Color3,
  Mesh,
  PBRMaterial,
  Scene,
  TransformNode,
  VertexData,
} from '@babylonjs/core';

export type RGB = [number, number, number];

/** Convert an sRGB hex string to a LINEAR rgb triple (PBR vertex colour space). */
export function lin(hex: string): RGB {
  const c = Color3.FromHexString(hex).toLinearSpace();
  return [c.r, c.g, c.b];
}

export function scaleRGB(c: RGB, k: number): RGB {
  return [Math.min(1, c[0] * k), Math.min(1, c[1] * k), Math.min(1, c[2] * k)];
}

export function mixRGB(a: RGB, b: RGB, t: number): RGB {
  const k = Math.max(0, Math.min(1, t));
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

/** Deterministic 0..1 hash. */
export function hash01(a: number, b: number, c = 0): number {
  const n = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

// Unit icosahedron (12 vertices / 20 faces) used by blob() for faceted puffs,
// snow mounds and rocks. Vertices are normalised, so `r` is the mean radius.
const ICO_T = (1 + Math.sqrt(5)) / 2;
const ICO_V: Array<[number, number, number]> = (() => {
  const raw: Array<[number, number, number]> = [
    [-1, ICO_T, 0], [1, ICO_T, 0], [-1, -ICO_T, 0], [1, -ICO_T, 0],
    [0, -1, ICO_T], [0, 1, ICO_T], [0, -1, -ICO_T], [0, 1, -ICO_T],
    [ICO_T, 0, -1], [ICO_T, 0, 1], [-ICO_T, 0, -1], [-ICO_T, 0, 1],
  ];
  return raw.map(([x, y, z]) => {
    const l = Math.hypot(x, y, z);
    return [x / l, y / l, z / l] as [number, number, number];
  });
})();
const ICO_F: Array<[number, number, number]> = [
  [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
  [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
  [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
  [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
];

export class GeoBuilder {
  positions: number[] = [];
  normals: number[] = [];
  colors: number[] = [];
  indices: number[] = [];

  get triCount(): number {
    return this.indices.length / 3;
  }

  /** Add a triangle. `hint` is a rough outward direction; winding is flipped against it. */
  tri(
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    col: RGB,
    hint?: [number, number, number],
  ): void {
    const ux = c[0] - a[0], uy = c[1] - a[1], uz = c[2] - a[2];
    const vx = b[0] - a[0], vy = b[1] - a[1], vz = b[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-9) return;
    nx /= len; ny /= len; nz /= len;
    let b2 = b, c2 = c;
    if (hint && nx * hint[0] + ny * hint[1] + nz * hint[2] < 0) {
      b2 = c; c2 = b;
      nx = -nx; ny = -ny; nz = -nz;
    }
    const i0 = this.positions.length / 3;
    this.positions.push(a[0], a[1], a[2], b2[0], b2[1], b2[2], c2[0], c2[1], c2[2]);
    this.normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    this.colors.push(col[0], col[1], col[2], 1, col[0], col[1], col[2], 1, col[0], col[1], col[2], 1);
    this.indices.push(i0, i0 + 1, i0 + 2);
  }

  /** Double-sided triangle (same colour both faces) — for thin cloth/flags. */
  doubleTri(
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    col: RGB,
    hint?: [number, number, number],
  ): void {
    this.tri(a, b, c, col, hint);
    const back: [number, number, number] | undefined = hint ? [-hint[0], -hint[1], -hint[2]] : undefined;
    this.tri(a, b, c, scaleRGB(col, 0.9), back);
  }

  /** Planar quad a→b→c→d; auto-winding against `hint`. */
  quad(
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    d: [number, number, number],
    col: RGB,
    hint?: [number, number, number],
    col2?: RGB,
  ): void {
    this.tri(a, b, c, col, hint);
    this.tri(a, c, d, col2 ?? col, hint);
  }

  /** Axis-aligned box (optional yaw around Y at its centre), `cy` is the BOTTOM y. */
  box(
    cx: number,
    cy: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
    col: RGB,
    yaw = 0,
    shade = true,
  ): void {
    const hx = sx * 0.5, hz = sz * 0.5;
    const y0 = cy, y1 = cy + sy;
    const cosA = Math.cos(yaw), sinA = Math.sin(yaw);
    const P = (lx: number, y: number, lz: number): [number, number, number] => [
      cx + lx * cosA + lz * sinA,
      y,
      cz - lx * sinA + lz * cosA,
    ];
    const N = (nx: number, nz: number): [number, number, number] => [nx * cosA + nz * sinA, 0, -nx * sinA + nz * cosA];
    const side = shade ? scaleRGB(col, 0.92) : col;
    const dark = shade ? scaleRGB(col, 0.84) : col;
    this.quad(P(hx, y0, -hz), P(hx, y0, hz), P(hx, y1, hz), P(hx, y1, -hz), dark, N(1, 0));
    this.quad(P(-hx, y0, -hz), P(-hx, y0, hz), P(-hx, y1, hz), P(-hx, y1, -hz), side, N(-1, 0));
    this.quad(P(-hx, y0, hz), P(hx, y0, hz), P(hx, y1, hz), P(-hx, y1, hz), side, N(0, 1));
    this.quad(P(-hx, y0, -hz), P(hx, y0, -hz), P(hx, y1, -hz), P(-hx, y1, -hz), dark, N(0, -1));
    this.quad(P(-hx, y1, -hz), P(hx, y1, -hz), P(hx, y1, hz), P(-hx, y1, hz), col, [0, 1, 0]);
    this.quad(P(-hx, y0, -hz), P(hx, y0, -hz), P(hx, y0, hz), P(-hx, y0, hz), dark, [0, -1, 0]);
  }

  /** Box rotated around Y at an arbitrary pivot (for sloped beams / rails). */
  boxPivot(
    px: number,
    py: number,
    pz: number,
    sx: number,
    sy: number,
    sz: number,
    col: RGB,
    yaw: number,
  ): void {
    this.box(px, py - sy * 0.5, pz, sx, sy, sz, col, yaw, true);
  }

  /** Tapered cylinder / cone with optional caps. `y` = bottom. */
  cylinder(
    cx: number,
    y: number,
    cz: number,
    rBottom: number,
    rTop: number,
    h: number,
    sides: number,
    col: RGB,
    opts: { capTop?: boolean; capBottom?: boolean; jitter?: number; phase?: number; topYJitter?: (i: number) => number } = {},
  ): void {
    const { capTop = true, capBottom = false, jitter = 0.06, phase = 0 } = opts;
    const pts: Array<[number, number, number]> = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2 + phase;
      const c = Math.cos(a), s = Math.sin(a);
      const ty = y + h + (opts.topYJitter ? opts.topYJitter(i) : 0);
      pts.push([cx + c * rBottom, y, cz + s * rBottom]);
      pts.push([cx + c * rTop, ty, cz + s * rTop]);
    }
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      const b0 = pts[i * 2], t0 = pts[i * 2 + 1], b1 = pts[j * 2], t1 = pts[j * 2 + 1];
      const midA = ((i + 0.5) / sides) * Math.PI * 2 + phase;
      const hint: [number, number, number] = [Math.cos(midA), 0.15, Math.sin(midA)];
      const c1 = jitter > 0 ? scaleRGB(col, 1 - jitter + 2 * jitter * hash01(i, sides, phase)) : col;
      this.quad(b0, b1, t1, t0, c1, hint);
    }
    if (capTop && rTop > 1e-4) {
      const topCentre: [number, number, number] = [cx, y + h, cz];
      for (let i = 0; i < sides; i++) {
        const j = (i + 1) % sides;
        this.tri(pts[i * 2 + 1], pts[j * 2 + 1], topCentre, col, [0, 1, 0]);
      }
    }
    if (capBottom && rBottom > 1e-4) {
      const botCentre: [number, number, number] = [cx, y, cz];
      for (let i = 0; i < sides; i++) {
        const j = (i + 1) % sides;
        this.tri(pts[i * 2], pts[j * 2], botCentre, col, [0, -1, 0]);
      }
    }
  }

  /** Thin faceted tube along a polyline (wires, cables, ropes, icicles). */
  tube(path: Array<[number, number, number]>, radius: number, sides: number, col: RGB, radiusEnd = radius): void {
    const rings: Array<Array<[number, number, number]>> = [];
    for (let p = 0; p < path.length; p++) {
      const cur = path[p];
      const prev = path[Math.max(0, p - 1)];
      const next = path[Math.min(path.length - 1, p + 1)];
      let tx = next[0] - prev[0], ty = next[1] - prev[1], tz = next[2] - prev[2];
      const tl = Math.hypot(tx, ty, tz) || 1;
      tx /= tl; ty /= tl; tz /= tl;
      let ux = 0, uy = 1, uz = 0;
      if (Math.abs(ty) > 0.9) { ux = 1; uy = 0; uz = 0; }
      let sx = ty * uz - tz * uy;
      let sy = tz * ux - tx * uz;
      let sz = tx * uy - ty * ux;
      const sl = Math.hypot(sx, sy, sz) || 1;
      sx /= sl; sy /= sl; sz /= sl;
      const ux2 = sy * tz - sz * ty;
      const uy2 = sz * tx - sx * tz;
      const uz2 = sx * ty - sy * tx;
      const f = path.length > 1 ? p / (path.length - 1) : 0;
      const r = radius + (radiusEnd - radius) * f;
      const ring: Array<[number, number, number]> = [];
      for (let i = 0; i < sides; i++) {
        const a = (i / sides) * Math.PI * 2;
        const c = Math.cos(a) * r, s = Math.sin(a) * r;
        ring.push([cur[0] + sx * c + ux2 * s, cur[1] + sy * c + uy2 * s, cur[2] + sz * c + uz2 * s]);
      }
      rings.push(ring);
    }
    for (let p = 0; p < rings.length - 1; p++) {
      const r0 = rings[p], r1 = rings[p + 1];
      const mid = path[p + 1];
      for (let i = 0; i < sides; i++) {
        const j = (i + 1) % sides;
        const hint: [number, number, number] = [
          (r0[i][0] + r1[j][0]) * 0.5 - (path[p][0] + mid[0]) * 0.5,
          (r0[i][1] + r1[j][1]) * 0.5 - (path[p][1] + mid[1]) * 0.5,
          (r0[i][2] + r1[j][2]) * 0.5 - (path[p][2] + mid[2]) * 0.5,
        ];
        this.quad(r0[i], r0[j], r1[j], r1[i], col, hint);
      }
    }
  }

  /** Faceted icosahedron blob (20 tris): smoke puffs, snow mounds, rocks, heads. */
  blob(
    cx: number,
    cy: number,
    cz: number,
    rx: number,
    ry: number,
    rz: number,
    col: RGB,
    seed = 0,
    jitter = 0.18,
  ): void {
    const pts: Array<[number, number, number]> = ICO_V.map((v, i) => {
      const k = 1 + (hash01(i, seed, 3.7) - 0.5) * 2 * jitter;
      return [cx + v[0] * rx * k, cy + v[1] * ry * k, cz + v[2] * rz * k] as [number, number, number];
    });
    for (let f = 0; f < ICO_F.length; f++) {
      const [i0, i1, i2] = ICO_F[f];
      const a = pts[i0], b = pts[i1], c = pts[i2];
      const hint: [number, number, number] = [
        (a[0] + b[0] + c[0]) / 3 - cx,
        (a[1] + b[1] + c[1]) / 3 - cy,
        (a[2] + b[2] + c[2]) / 3 - cz,
      ];
      // light from above: top faces brighter, underside cooler
      const fy = hint[1] / (ry || 1);
      const shade = 0.84 + 0.22 * Math.max(0, fy) + 0.08 * hash01(f, seed, 9.1);
      this.tri(a, b, c, scaleRGB(col, shade), hint);
    }
  }

  /** Flat disc facing up (ice rings, footprints, ember beds) at height `y`. */
  flatDisc(cx: number, y: number, cz: number, r: number, sides: number, col: RGB, phase = 0, innerR = 0): void {
    const ctr: [number, number, number] = [cx, y, cz];
    const ring: Array<[number, number, number]> = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2 + phase;
      ring.push([cx + Math.cos(a) * r, y, cz + Math.sin(a) * r]);
    }
    if (innerR > 0) {
      const inner: Array<[number, number, number]> = [];
      for (let i = 0; i < sides; i++) {
        const a = (i / sides) * Math.PI * 2 + phase;
        inner.push([cx + Math.cos(a) * innerR, y, cz + Math.sin(a) * innerR]);
      }
      for (let i = 0; i < sides; i++) {
        const j = (i + 1) % sides;
        this.quad(inner[i], ring[i], ring[j], inner[j], col, [0, 1, 0]);
      }
    } else {
      for (let i = 0; i < sides; i++) {
        const j = (i + 1) % sides;
        this.tri(ctr, ring[i], ring[j], col, [0, 1, 0]);
      }
    }
  }

  finalize(
    name: string,
    parent: TransformNode | null,
    material: PBRMaterial | import('@babylonjs/core').Material,
    scene: Scene,
    opts: { alwaysActive?: boolean; receiveShadows?: boolean } = {},
  ): Mesh {
    const mesh = new Mesh(name, scene);
    const vd = new VertexData();
    vd.positions = this.positions;
    vd.normals = this.normals;
    vd.colors = this.colors;
    vd.indices = this.indices;
    vd.applyToMesh(mesh, false);
    mesh.parent = parent;
    mesh.material = material;
    mesh.isPickable = false;
    mesh.receiveShadows = opts.receiveShadows ?? false;
    mesh.alwaysSelectAsActiveMesh = opts.alwaysActive ?? false;
    mesh.disableEdgesRendering();
    return mesh;
  }
}
