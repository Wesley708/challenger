// ————————————————————————————————————————————————————————————————————————————
// DESERT SCENERY — low-level procedural geometry buffer (flat-shaded, vertex colors)
// Every triangle owns its 3 vertices, so normals are per-face (true low-poly look)
// and colours are baked per face. Colours are stored LINEAR (PBR vertex colours).
// Winding is auto-corrected against an outward hint so primitive order never
// produces back-facing holes.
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

export class GeoBuilder {
  positions: number[] = [];
  normals: number[] = [];
  colors: number[] = [];
  indices: number[] = [];

  get triCount(): number {
    return this.indices.length / 3;
  }

  /**
   * Add a triangle. `hint` is a rough outward direction; if the computed face normal
   * points against it the winding is flipped (and the normal negated).
   */
  tri(
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    col: RGB,
    hint?: [number, number, number],
  ): void {
    const ux = c[0] - a[0], uy = c[1] - a[1], uz = c[2] - a[2];
    const vx = b[0] - a[0], vy = b[1] - a[1], vz = b[2] - a[2];
    // Outward normal convention for Babylon LH: n = (c-a) x (b-a)
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    let len = Math.hypot(nx, ny, nz);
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

  /** Add a planar quad (a→b→c→d in a cycle); auto-winding against `hint`. */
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

  /**
   * Axis-aligned box (optional yaw around Y at its own centre), `cy` is the BOTTOM y.
   * Slight per-face shading gives the faceted low-poly read even in flat light.
   */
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
    // +X
    this.quad(P(hx, y0, -hz), P(hx, y0, hz), P(hx, y1, hz), P(hx, y1, -hz), dark, N(1, 0));
    // -X
    this.quad(P(-hx, y0, -hz), P(-hx, y0, hz), P(-hx, y1, hz), P(-hx, y1, -hz), side, N(-1, 0));
    // +Z
    this.quad(P(-hx, y0, hz), P(hx, y0, hz), P(hx, y1, hz), P(-hx, y1, hz), side, N(0, 1));
    // -Z
    this.quad(P(-hx, y0, -hz), P(hx, y0, -hz), P(hx, y1, -hz), P(-hx, y1, -hz), dark, N(0, -1));
    // top
    this.quad(P(-hx, y1, -hz), P(hx, y1, -hz), P(hx, y1, hz), P(-hx, y1, hz), col, [0, 1, 0]);
    // bottom
    this.quad(P(-hx, y0, -hz), P(hx, y0, -hz), P(hx, y0, hz), P(-hx, y0, hz), dark, [0, -1, 0]);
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
    // NOTE: pts holds pairs [bottom_i, top_i] → length = sides*2
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      const b0 = pts[i * 2], t0 = pts[i * 2 + 1], b1 = pts[j * 2], t1 = pts[j * 2 + 1];
      const midA = ((i + 0.5) / sides) * Math.PI * 2 + phase;
      const hint: [number, number, number] = [Math.cos(midA), 0.15, Math.sin(midA)];
      const shade = col;
      const c1 = jitter > 0 ? scaleRGB(shade, 1 - jitter + 2 * jitter * hash01(i, sides, phase)) : shade;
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

  /** Thin faceted tube along a polyline (wires, horns, ropes). */
  tube(path: Array<[number, number, number]>, radius: number, sides: number, col: RGB, radiusEnd = radius): void {
    const rings: Array<Array<[number, number, number]>> = [];
    for (let p = 0; p < path.length; p++) {
      const cur = path[p];
      const prev = path[Math.max(0, p - 1)];
      const next = path[Math.min(path.length - 1, p + 1)];
      let tx = next[0] - prev[0], ty = next[1] - prev[1], tz = next[2] - prev[2];
      const tl = Math.hypot(tx, ty, tz) || 1;
      tx /= tl; ty /= tl; tz /= tl;
      // pick reference up not parallel to tangent
      let ux = 0, uy = 1, uz = 0;
      if (Math.abs(ty) > 0.9) { ux = 1; uy = 0; uz = 0; }
      // side = tangent x up
      let sx = ty * uz - tz * uy;
      let sy = tz * ux - tx * uz;
      let sz = tx * uy - ty * ux;
      const sl = Math.hypot(sx, sy, sz) || 1;
      sx /= sl; sy /= sl; sz /= sl;
      // up2 = side x tangent
      const ux2 = sy * tz - sz * ty;
      const uy2 = sz * tx - sx * tz;
      const uz2 = sx * ty - sy * tx;
      const f = p / (path.length - 1);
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

  finalize(name: string, parent: TransformNode | null, material: PBRMaterial, scene: Scene, opts: { alwaysActive?: boolean; receiveShadows?: boolean; castShadows?: boolean } = {}): Mesh {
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
