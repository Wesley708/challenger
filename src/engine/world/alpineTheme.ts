// ————————————————————————————————————————————————————————————————————————————
// ALPINE THEME — "Pico Glacial" (3º mapa)
// Tema alpino de inverno low-poly: textura de neve facetada, textos/gelo do lago
// congelado (albedo + bump com rachaduras procedurais), floresta de pinos nevados
// (thin-instanced, copas verdes com camada de neve, tronco escuro) e rochas
// cinza-azuladas com topo nevado. Helpers de posicionamento por progresso para o
// cenário da fase 2 (ALPES-2). Importado apenas por worldMap.ts quando o mapa
// ativo é 'alpine'; nada aqui altera os caminhos 'coast'/'desert'.
// ————————————————————————————————————————————————————————————————————————————
import {
  Color3,
  DynamicTexture,
  Matrix,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Scene,
  Texture,
  TransformNode,
  Vector3,
  VertexData,
} from '@babylonjs/core';
import { loadThinInstancedGlb } from './worldMeshUtils';
import { queueVegTemplate } from './vegChunks';
import { FINISH_T, WATER_LEVEL, getCurvePointAt, getCurveTangentAt } from './mapLayout';
import type { MapWaterDef } from './mapDefs';
import { GeoBuilder, type RGB } from './alpine/geometry';

// ————————————————————————————————————————————————————————————————————————————
// (a) Procedural low-poly SNOW terrain albedo
// Same language as coast grass / desert sand: 12x12 triangle pairs per 30 m tile
// (≈2.5 m facets), one flat colour per facet, periodic macro patches wrapping
// across the tile, small per-facet luminance jitter. Palette: bluish snow
// #eef4fb, white #f7fafc, blue shadow #cfe0f2, slate rock #8e9aa8 on sparse patches.
// ————————————————————————————————————————————————————————————————————————————
export function createAlpineTerrainTexture(scene: Scene, maxAniso: number): DynamicTexture {
  const size = 512;
  const tex = new DynamicTexture('terrainAlpineAlbedo', { width: size, height: size }, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  let seed = 0x51c0ffee;
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const snowBlue: [number, number, number] = [238, 244, 251]; // #eef4fb
  const snowWhite: [number, number, number] = [247, 250, 252]; // #f7fafc
  const snowShade: [number, number, number] = [207, 224, 242]; // #cfe0f2
  const rockGray: [number, number, number] = [142, 154, 168]; // #8e9aa8
  const np = 6;
  const pgrid = new Float32Array(np * np);
  for (let i = 0; i < pgrid.length; i++) pgrid[i] = rnd();
  const pval = (u: number, v: number): number => {
    const x = u * np;
    const y = v * np;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = x - x0;
    const fy = y - y0;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const g = (ix: number, iy: number) =>
      pgrid[(((iy % np) + np) % np) * np + (((ix % np) + np) % np)];
    const a = g(x0, y0);
    const b = g(x0 + 1, y0);
    const c = g(x0, y0 + 1);
    const d = g(x0 + 1, y0 + 1);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
  const paintTri = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    col: [number, number, number],
  ) => {
    const style = `rgb(${Math.round(col[0])},${Math.round(col[1])},${Math.round(col[2])})`;
    ctx.fillStyle = style;
    ctx.strokeStyle = style;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  };
  const cells = 12;
  const cs = size / cells;
  for (let gy = 0; gy < cells; gy++) {
    for (let gx = 0; gx < cells; gx++) {
      const x0 = gx * cs;
      const y0 = gy * cs;
      const tris: Array<[number, number, number, number, number, number]> =
        (gx + gy) % 2 === 0
          ? [
              [x0, y0, x0 + cs, y0, x0, y0 + cs],
              [x0 + cs, y0, x0 + cs, y0 + cs, x0, y0 + cs],
            ]
          : [
              [x0, y0, x0 + cs, y0, x0 + cs, y0 + cs],
              [x0, y0, x0 + cs, y0 + cs, x0, y0 + cs],
            ];
      for (let t = 0; t < 2; t++) {
        const tr = tris[t];
        const cu = (tr[0] + tr[2] + tr[4]) / 3 / size;
        const cv = (tr[1] + tr[3] + tr[5]) / 3 / size;
        const patch = pval(cu, cv);
        const fine = pval(cu * 3.1 + 0.37, cv * 3.1 + 0.61);
        let base = snowBlue;
        if (patch < 0.13) base = rockGray;
        else if (patch < 0.36) base = snowShade;
        else if (patch > 0.58) base = snowWhite;
        if (base === rockGray && fine < 0.4) base = snowShade; // dusted rock patches
        const jitter = 0.955 + rnd() * 0.09;
        paintTri(tr[0], tr[1], tr[2], tr[3], tr[4], tr[5], [
          Math.min(255, base[0] * jitter),
          Math.min(255, base[1] * jitter),
          Math.min(255, base[2] * jitter),
        ]);
      }
    }
  }
  tex.update(true);
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = 42;
  tex.vScale = 45;
  tex.anisotropicFilteringLevel = Math.max(1, Math.min(8, maxAniso));
  return tex;
}

// ————————————————————————————————————————————————————————————————————————————
// (b) Frozen lake textures (albedo + bump) — low-poly ice facets with procedural
// cracks, pale-blue body and whiter snow-drifted rim. Static textures (the lake
// mesh does not use the animated water textures, so cracks stay put).
// ————————————————————————————————————————————————————————————————————————————
export function createFrozenLakeTextures(
  scene: Scene,
  maxAniso: number,
): { albedo: DynamicTexture; bump: DynamicTexture } {
  const size = 512;
  const albedo = new DynamicTexture('frozenLakeAlbedo', { width: size, height: size }, scene, true);
  const ctx = albedo.getContext() as unknown as CanvasRenderingContext2D;
  let seed = 0xf20e11;
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const iceDeep: [number, number, number] = [126, 178, 214]; // #7eb2d6
  const iceMid: [number, number, number] = [156, 201, 230]; // #9cc9e6
  const iceLight: [number, number, number] = [191, 224, 243]; // #bfe0f3
  const icePale: [number, number, number] = [224, 242, 252]; // #e0f2fc
  const snowRim: [number, number, number] = [243, 248, 252]; // #f3f8fc

  // Base gradient: deeper blue centre, pale/whiter rim (snow drifted on the shore)
  const cells = 11;
  const cs = size / cells;
  const paintTri = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    col: [number, number, number],
  ) => {
    const style = `rgb(${Math.round(col[0])},${Math.round(col[1])},${Math.round(col[2])})`;
    ctx.fillStyle = style;
    ctx.strokeStyle = style;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  };
  const mix = (a: [number, number, number], b: [number, number, number], t: number): [number, number, number] => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
  for (let gy = 0; gy < cells; gy++) {
    for (let gx = 0; gx < cells; gx++) {
      const x0 = gx * cs;
      const y0 = gy * cs;
      const tris: Array<[number, number, number, number, number, number]> =
        (gx + gy) % 2 === 0
          ? [
              [x0, y0, x0 + cs, y0, x0, y0 + cs],
              [x0 + cs, y0, x0 + cs, y0 + cs, x0, y0 + cs],
            ]
          : [
              [x0, y0, x0 + cs, y0, x0 + cs, y0 + cs],
              [x0, y0, x0 + cs, y0 + cs, x0, y0 + cs],
            ];
      for (let t = 0; t < 2; t++) {
        const tr = tris[t];
        const cu = (tr[0] + tr[2] + tr[4]) / 3;
        const cv = (tr[1] + tr[3] + tr[5]) / 3;
        const nx = cu / size - 0.5;
        const nz = cv / size - 0.5;
        // irregular elliptical distance to the rim
        const rimD = Math.hypot(nx / 0.48, nz / 0.46) + (rnd() - 0.5) * 0.08;
        let base: [number, number, number];
        if (rimD > 0.93) base = snowRim;
        else if (rimD > 0.8) base = mix(icePale, snowRim, (rimD - 0.8) / 0.13);
        else if (rimD > 0.55) base = mix(iceLight, icePale, (rimD - 0.55) / 0.25);
        else if (rimD > 0.28) base = mix(iceMid, iceLight, (rimD - 0.28) / 0.27);
        else base = mix(iceDeep, iceMid, rimD / 0.28);
        // scattered facet variation (wind-swept snow dust / clearer ice patches)
        const r = rnd();
        if (r < 0.08) base = mix(base, icePale, 0.55);
        else if (r > 0.9) base = mix(base, iceDeep, 0.45);
        const j = 0.96 + rnd() * 0.08;
        paintTri(tr[0], tr[1], tr[2], tr[3], tr[4], tr[5], [base[0] * j, base[1] * j, base[2] * j]);
      }
    }
  }

  // Procedural cracks: jagged white/blue-white lines radiating from a few impact points
  const drawCrack = (x0: number, y0: number, ang: number, len: number, width: number, alpha: number) => {
    ctx.strokeStyle = `rgba(240,250,255,${alpha})`;
    ctx.lineWidth = width;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    let px = x0;
    let py = y0;
    let a = ang;
    const segs = 6 + Math.floor(rnd() * 5);
    for (let s = 0; s < segs; s++) {
      a += (rnd() - 0.5) * 0.9;
      const step = len / segs;
      px += Math.cos(a) * step;
      py += Math.sin(a) * step;
      ctx.lineTo(px, py);
      if (rnd() < 0.34) {
        const ba = a + (rnd() < 0.5 ? 0.7 : -0.7);
        const bl = step * (0.5 + rnd() * 0.6);
        ctx.moveTo(px, py);
        ctx.lineTo(px + Math.cos(ba) * bl, py + Math.sin(ba) * bl);
        ctx.moveTo(px, py);
      }
    }
    ctx.stroke();
  };
  const clusters: Array<{ x: number; y: number; arms: number }> = [
    { x: size * 0.38, y: size * 0.44, arms: 6 },
    { x: size * 0.63, y: size * 0.57, arms: 5 },
    { x: size * 0.52, y: size * 0.32, arms: 4 },
  ];
  for (const c of clusters) {
    for (let k = 0; k < c.arms; k++) {
      drawCrack(c.x, c.y, (k / c.arms) * Math.PI * 2 + rnd() * 0.5, size * (0.16 + rnd() * 0.2), 1.6, 0.55);
    }
    ctx.fillStyle = 'rgba(245,252,255,0.6)';
    ctx.beginPath();
    ctx.arc(c.x, c.y, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }
  // long shoreline pressure cracks
  for (let k = 0; k < 4; k++) {
    drawCrack(size * (0.12 + k * 0.22), size * (0.14 + (k % 2) * 0.68), (k % 2 ? 0.4 : -0.5) + rnd() * 0.3, size * 0.3, 1.2, 0.35);
  }
  albedo.update(true);
  albedo.wrapU = Texture.CLAMP_ADDRESSMODE;
  albedo.wrapV = Texture.CLAMP_ADDRESSMODE;
  albedo.anisotropicFilteringLevel = Math.max(1, Math.min(8, maxAniso));

  // Bump map: soft faceted ice undulation + crack grooves
  const bump = new DynamicTexture('frozenLakeBump', { width: 256, height: 256 }, scene, true);
  const bctx = bump.getContext() as unknown as CanvasRenderingContext2D;
  bctx.fillStyle = 'rgb(128,128,128)';
  bctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 260; i++) {
    const bx = rnd() * 256;
    const by = rnd() * 256;
    const br = 8 + rnd() * 22;
    const g = 96 + Math.floor(rnd() * 64);
    bctx.fillStyle = `rgba(${g},${g},${g},0.35)`;
    bctx.beginPath();
    bctx.moveTo(bx, by);
    bctx.lineTo(bx + br, by + (rnd() - 0.5) * br);
    bctx.lineTo(bx + (rnd() - 0.5) * br, by + br);
    bctx.closePath();
    bctx.fill();
  }
  bump.update(true);
  bump.wrapU = Texture.CLAMP_ADDRESSMODE;
  bump.wrapV = Texture.CLAMP_ADDRESSMODE;
  bump.anisotropicFilteringLevel = Math.max(1, Math.min(8, maxAniso));
  return { albedo, bump };
}

// Small dummy dynamic textures for WorldBuildResult.waterTex/waterBumpTex on alpine
// (studioScene only scrolls their offsets; the frozen lake uses the static ice maps).
export function createDummyAlpineWaterTextures(scene: Scene): {
  waterTex: DynamicTexture;
  waterBumpTex: DynamicTexture;
} {
  const make = (name: string) => {
    const t = new DynamicTexture(name, { width: 8, height: 8 }, scene, true);
    const c = t.getContext() as unknown as CanvasRenderingContext2D;
    c.fillStyle = 'rgb(196,226,244)';
    c.fillRect(0, 0, 8, 8);
    t.update(true);
    t.wrapU = Texture.WRAP_ADDRESSMODE;
    t.wrapV = Texture.WRAP_ADDRESSMODE;
    return t;
  };
  return { waterTex: make('alpineWaterDummy'), waterBumpTex: make('alpineWaterBumpDummy') };
}

// ————————————————————————————————————————————————————————————————————————————
// (c) Procedural low-poly SNOW PINES + SNOW-CAPPED BOULDERS (thin-instanced)
// ————————————————————————————————————————————————————————————————————————————
const pineHash = (a: number, b: number): number => {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
};

const pinePatchNoise = (x: number, z: number): number => {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const fx = x - xi;
  const fz = z - zi;
  const sx = fx * fx * (3 - 2 * fx);
  const sz = fz * fz * (3 - 2 * fz);
  const a = pineHash(xi, zi);
  const b = pineHash(xi + 1, zi);
  const c = pineHash(xi, zi + 1);
  const d = pineHash(xi + 1, zi + 1);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
};

function paintMeshVertexColor(mesh: Mesh, rgb: [number, number, number]): void {
  const count = mesh.getTotalVertices();
  const cols = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    cols[i * 4] = rgb[0];
    cols[i * 4 + 1] = rgb[1];
    cols[i * 4 + 2] = rgb[2];
    cols[i * 4 + 3] = 1;
  }
  mesh.setVerticesData('color', cols);
}

function finalizeAlpineProcMesh(
  mesh: Mesh,
  parent: TransformNode,
  material: PBRMaterial,
  name: string,
): Mesh {
  mesh.name = name;
  mesh.parent = parent;
  mesh.material = material;
  mesh.isPickable = false;
  mesh.receiveShadows = false;
  mesh.disableEdgesRendering();
  mesh.convertToFlatShadedMesh();
  return mesh;
}

/** Low-poly snowy pine: rooted trunk + 4 sculpted jagged evergreen bough skirts + proud non-overlapping snow mantles. ~8.25 m tall. */
function buildSnowPineMesh(scene: Scene, parent: TransformNode, material: PBRMaterial, name: string): Mesh {
  const buf = new GeoBuilder();
  const toRgb = (hex: string): RGB => {
    const c = Color3.FromHexString(hex).toLinearSpace();
    return [c.r, c.g, c.b];
  };
  const trunkCol = toRgb('#3a2a21');
  const greenCol = toRgb('#225240');
  const greenDark = toRgb('#173b2f');
  const greenUnder = toRgb('#102a22');
  const snowBright = toRgb('#f3f8fd');
  const snowMid = toRgb('#dfecf7');
  const snowLip = toRgb('#c4d9ec');
  const shadeRgb = (c: RGB, k: number): RGB => [
    Math.min(1, c[0] * k),
    Math.min(1, c[1] * k),
    Math.min(1, c[2] * k),
  ];

  // Deeply rooted tapered trunk (extends to y = -0.65 so slopes never expose a floating base)
  buf.cylinder(0, -0.65, 0, 0.30, 0.09, 4.45, 7, trunkCol, {
    capTop: false,
    capBottom: false,
    jitter: 0.08,
    phase: 0.3,
  });

  // 4 sculpted star-jagged tiers where each snow mantle overhangs well outside the green skirt
  // beneath it and tucks cleanly inside the next green tier above (zero coplanar Z-fighting).
  const tiers = [
    { y0: 1.55, yMid: 2.95, yTop: 3.85, rBase: 2.25, rMid: 1.02, rSnowRim: 1.52, rSnowTop: 0.36, sides: 10 },
    { y0: 3.05, yMid: 4.35, yTop: 5.20, rBase: 1.78, rMid: 0.78, rSnowRim: 1.22, rSnowTop: 0.28, sides: 10 },
    { y0: 4.45, yMid: 5.65, yTop: 6.45, rBase: 1.32, rMid: 0.56, rSnowRim: 0.92, rSnowTop: 0.20, sides: 8 },
    { y0: 5.75, yMid: 6.85, yTop: 8.25, rBase: 0.88, rMid: 0.34, rSnowRim: 0.62, rSnowTop: 0.0, sides: 8 },
  ];

  for (let t = 0; t < tiers.length; t++) {
    const tr = tiers[t];
    const phase = t * 0.48;
    const n = tr.sides;
    const ySnowBase = tr.yMid - 0.18;
    const greenRingBot: Array<[number, number, number]> = [];
    const greenRingTop: Array<[number, number, number]> = [];
    const snowRingBot: Array<[number, number, number]> = [];
    const snowRingTop: Array<[number, number, number]> = [];

    for (let i = 0; i < n; i++) {
      const a = phase + (i / n) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      // Alternating bough lobes give crisp alpine evergreen silhouette instead of smooth cones
      const lobe = i % 2 === 0 ? 1.14 : 0.86;
      const gJit = 0.94 + pineHash(t * 17 + i, 19) * 0.12;
      const sJit = 0.95 + pineHash(t * 23 + i, 37) * 0.10;
      const yDroop = (i % 2 === 0 ? -0.10 : 0.06) * (1 - t * 0.15);

      const rb = tr.rBase * lobe * gJit;
      const rm = tr.rMid * (0.94 + (lobe - 1) * 0.45);
      const rs = tr.rSnowRim * lobe * sJit;
      const rt = tr.rSnowTop * (tr.rSnowTop > 0 ? 0.95 + (lobe - 1) * 0.3 : 0);

      greenRingBot.push([ca * rb, tr.y0 + yDroop, sa * rb]);
      greenRingTop.push([ca * rm, tr.yMid, sa * rm]);
      snowRingBot.push([ca * rs, ySnowBase + yDroop * 0.75, sa * rs]);
      snowRingTop.push([ca * rt, tr.yTop, sa * rt]);
    }

    const underCenter: [number, number, number] = [0, tr.y0 + 0.32, 0];
    const innerSnowJoin = (p: [number, number, number]): [number, number, number] => [
      p[0] * 0.62,
      tr.yMid - 0.04,
      p[2] * 0.62,
    ];
    const greenBase = t % 2 === 0 ? greenCol : greenDark;
    const snowBase = t >= 2 ? snowBright : snowMid;

    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const midA = phase + ((i + 0.5) / n) * Math.PI * 2;
      const outHint: [number, number, number] = [Math.cos(midA), 0.35, Math.sin(midA)];
      const shade = 0.90 + 0.20 * pineHash(t * 31 + i, 53);

      // 1) Evergreen foliage skirt + closed underside back to trunk
      buf.quad(greenRingBot[i], greenRingBot[j], greenRingTop[j], greenRingTop[i], shadeRgb(greenBase, shade), outHint);
      buf.tri(greenRingBot[i], greenRingBot[j], underCenter, shadeRgb(greenUnder, shade), [0, -1, 0]);

      // 2) Proud overhanging snow mantle + shaded underside lip tucked onto the foliage
      const lipA = innerSnowJoin(snowRingBot[i]);
      const lipB = innerSnowJoin(snowRingBot[j]);
      buf.quad(snowRingBot[i], snowRingBot[j], lipB, lipA, shadeRgb(snowLip, 0.95), [Math.cos(midA) * 0.25, -0.9, Math.sin(midA) * 0.25]);

      if (tr.rSnowTop > 0.01) {
        buf.quad(snowRingBot[i], snowRingBot[j], snowRingTop[j], snowRingTop[i], shadeRgb(snowBase, 0.95 + (shade - 0.9) * 0.35), outHint);
      } else {
        // Pointed snow apex on top tier
        buf.tri(snowRingBot[i], snowRingBot[j], [0, tr.yTop, 0], shadeRgb(snowBright, 0.96 + (shade - 0.9) * 0.25), outHint);
      }
    }
  }

  return buf.finalize(name, parent, material, scene, { receiveShadows: false });
}

/** Faceted gray-blue alpine boulder with a snow cap on upward faces (~1.9 m unit radius). */
function buildSnowyBoulderMesh(
  scene: Scene,
  parent: TransformNode,
  material: PBRMaterial,
  name: string,
): Mesh {
  const base = MeshBuilder.CreateIcoSphere(name, { radius: 1, subdivisions: 1, flat: true }, scene);
  const pos = base.getVerticesData('position');
  if (pos) {
    for (let i = 0; i < pos.length; i += 3) {
      const n = Math.sin(pos[i] * 12.9 + pos[i + 2] * 7.1) * 0.14 + Math.cos(pos[i + 1] * 9.3) * 0.08;
      const s = 1 + n;
      pos[i] *= s * 1.18;
      pos[i + 1] *= s * 0.82;
      pos[i + 2] *= s * 1.02;
    }
    base.updateVerticesData('position', pos);
  }
  base.convertToFlatShadedMesh();
  const p = base.getVerticesData('position');
  const nrm = base.getVerticesData('normal');
  if (p && nrm) {
    const rockCol = Color3.FromHexString('#6c7a8c').toLinearSpace();
    const rockDark = Color3.FromHexString('#546070').toLinearSpace();
    const snowCol = Color3.FromHexString('#f2f7fc').toLinearSpace();
    const cols = new Float32Array(p.length * 4 / 3);
    for (let v = 0; v < p.length / 3; v++) {
      const ny = nrm[v * 3 + 1];
      const isSnow = ny > 0.42;
      const c = isSnow ? snowCol : ny > 0.12 ? rockCol : rockDark;
      const shade = 0.92 + pineHash(v, 7) * 0.16;
      cols[v * 4] = c.r * shade;
      cols[v * 4 + 1] = c.g * shade;
      cols[v * 4 + 2] = c.b * shade;
      cols[v * 4 + 3] = 1;
    }
    base.setVerticesData('color', cols);
  }
  base.parent = parent;
  base.material = material;
  base.isPickable = false;
  base.receiveShadows = false;
  base.disableEdgesRendering();
  return base;
}

export interface MountainSurfaceSample {
  onMountain: boolean;
  y: number;
  ny: number;
  tRad: number;
}

export interface AlpineFloraContext {
  scene: Scene;
  worldRoot: TransformNode;
  isMobile: boolean;
  terrainSurfaceHeightAt: (x: number, z: number) => number;
  mountainSurfaceSample?: (x: number, z: number) => MountainSurfaceSample;
  distToRoadFast: (x: number, z: number) => number;
  isRestrictedPropZone: (x: number, z: number, roadClearance: number, structMargin?: number) => boolean;
  addCylCol: (name: string, x: number, y: number, z: number, radius: number, height: number) => void;
  lake: MapWaterDef;
}

/**
 * Snowy pine forest: dense corridors framing the whole circuit (climbing the slopes) + field
 * groves, foothill timberline clusters, plus snow-capped gray-blue boulders concentrated on corners and cliff toes.
 */
export function buildAlpineFlora(ctx: AlpineFloraContext): void {
  const {
    scene,
    worldRoot,
    isMobile,
    terrainSurfaceHeightAt,
    mountainSurfaceSample,
    distToRoadFast,
    isRestrictedPropZone,
    addCylCol,
    lake,
  } = ctx;

  const pineInst: Array<{ pos: Vector3; yaw: number; scale: Vector3; color: [number, number, number] }> = [];

  const pushPine = (x: number, z: number, sc: number, id: number) => {
    const y = terrainSurfaceHeightAt(x, z);
    if (y < WATER_LEVEL + 0.45) return false;
    if (isRestrictedPropZone(x, z, 15.2 + 0.5 * sc, 2.8)) return false;
    // keep the frozen-lake shore ring readable (ellipse around water + snow rim)
    const ldx = (x - lake.x) / (lake.width * 0.5 + 12);
    const ldz = (z - lake.z) / (lake.depth * 0.5 + 12);
    if (ldx * ldx + ldz * ldz < 1) return false;
    const tint = 0.9 + pineHash(id, 17) * 0.18;
    pineInst.push({
      pos: new Vector3(x, y - 0.12, z),
      yaw: pineHash(id, 5) * Math.PI * 2,
      scale: new Vector3(sc * (0.9 + pineHash(id, 31) * 0.2), sc * (0.92 + pineHash(id, 43) * 0.22), sc * (0.9 + pineHash(id, 59) * 0.2)),
      color: [tint * 0.97, tint * 1.02, tint * 1.0],
    });
    if (distToRoadFast(x, z) < 26) {
      addCylCol(`alpinePineCol_${id}`, x, y + 2.8 * sc, z, 0.48 * sc, 5.6 * sc);
    }
    return true;
  };

  // 1) Circuit-framing forest corridors (both sides, climbing the valley slopes)
  const edgeCount = isMobile ? 240 : 480;
  let id = 0;
  for (let i = 0; i < edgeCount; i++) {
    const t = (i / edgeCount + (pineHash(i, 7) - 0.5) * 0.002 + 1) % 1;
    const p = getCurvePointAt(t);
    const tan = getCurveTangentAt(t);
    const side = i % 2 === 0 ? 1 : -1;
    const distLat = 19 + Math.pow(pineHash(i, 13), 1.35) * 92;
    const gx = p.x + -tan.z * side * distLat;
    const gz = p.z + tan.x * side * distLat;
    if (distToRoadFast(gx, gz) < 16.5) continue;
    if (isRestrictedPropZone(gx, gz, 15.4, 2.4)) continue;
    const sc = 0.78 + pineHash(i, 23) * 0.62;
    pushPine(gx, gz, sc, id++);
  }

  // 2) Field groves across the open snowfields (clustered by low-frequency noise)
  const fieldTarget = isMobile ? 150 : 340;
  let attempts = 0;
  let placed = 0;
  while (placed < fieldTarget && attempts < 5200) {
    attempts++;
    const ang = attempts * 2.39996 + 0.4;
    const rad = 36 + ((attempts * 53) % 560);
    const sx = 165 + Math.cos(ang) * rad * 1.02;
    const sz = 45 + Math.sin(ang) * rad * 0.97;
    if (sx < -360 || sx > 640 || sz < -440 || sz > 590) continue;
    if (distToRoadFast(sx, sz) < 24) continue;
    const grove = pinePatchNoise(sx * 0.011 + 4.1, sz * 0.011 + 9.3);
    if (grove < 0.54) continue;
    if (isRestrictedPropZone(sx, sz, 18, 2.6)) continue;
    const ldx = (sx - lake.x) / (lake.width * 0.5 + 14);
    const ldz = (sz - lake.z) / (lake.depth * 0.5 + 14);
    if (ldx * ldx + ldz * ldz < 1) continue;
    const sc = 0.72 + pineHash(attempts, 37) * 0.58;
    if (pushPine(sx, sz, sc, id++)) placed++;
  }

  // 3) Foothill & glacial-valley snow pines climbing the mountain skirts up to the alpine timberline
  if (mountainSurfaceSample) {
    const foothillPineTarget = isMobile ? 220 : 420;
    let fPlaced = 0;
    let fTry = 0;
    while (fPlaced < foothillPineTarget && fTry < 6400) {
      fTry++;
      const ang = fTry * 2.39996 + 0.19;
      const rad = 415 + Math.pow(pineHash(fTry, 141), 1.25) * 465;
      const fx = 165 + Math.cos(ang) * rad;
      const fz = 45 + Math.sin(ang) * rad;
      if (distToRoadFast(fx, fz) < 26) continue;
      const ms = mountainSurfaceSample(fx, fz);
      if (!ms.onMountain || ms.tRad > 0.34 || ms.ny < 0.78) continue;
      const timberlineY = 30 + Math.sin(fx * 0.014 + fz * 0.011) * 7 + Math.cos(fx * 0.027 - fz * 0.022) * 4;
      if (ms.y < WATER_LEVEL + 1.2 || ms.y > timberlineY) continue;
      const cove = pinePatchNoise(fx * 0.0085 + 2.7, fz * 0.0085 - 5.1);
      if (cove < 0.42) continue;

      const altT = Math.max(0, Math.min(1, (ms.y - 4) / Math.max(1, timberlineY - 4)));
      const sc = (0.88 + pineHash(fTry, 149) * 0.62) * (1.28 - 0.42 * altT);
      const tint = 0.86 + pineHash(fTry, 157) * 0.20;
      pineInst.push({
        pos: new Vector3(fx, ms.y - 0.22 * sc, fz),
        yaw: pineHash(fTry, 163) * Math.PI * 2,
        scale: new Vector3(
          sc * (0.9 + pineHash(fTry, 167) * 0.22),
          sc * (0.94 + pineHash(fTry, 173) * 0.24),
          sc * (0.9 + pineHash(fTry, 179) * 0.22),
        ),
        color: [tint * 0.96, tint * 1.01, tint * 1.02],
      });
      fPlaced++;
    }
  }
  // Quaternius Ultimate Nature Pack (CC0): pinheiros nevados (e alguns vidoeiros nevados)
  // substituem o pinheiro procedural; cada espécie tem nós Trunk/Canopy e cores por vértice.
  const alpineTreeSpecies: Array<{ file: string; trunk: typeof pineInst; canopy: typeof pineInst }> = [
    { file: 'quat_pine_snow_1.glb', trunk: [], canopy: [] },
    { file: 'quat_pine_snow_2.glb', trunk: [], canopy: [] },
    { file: 'quat_birch_snow_1.glb', trunk: [], canopy: [] },
  ];
  pineInst.forEach((tr, i) => {
    const m = i % 20;
    const sp = m < 9 ? alpineTreeSpecies[0] : m < 17 ? alpineTreeSpecies[1] : alpineTreeSpecies[2];
    sp.trunk.push(tr);
    sp.canopy.push(tr);
  });
  for (const sp of alpineTreeSpecies) {
    if (sp.trunk.length === 0) continue;
    loadThinInstancedGlb(
      scene,
      worldRoot,
      sp.file,
      (name) => {
        if (name.includes('Trunk')) return sp.trunk;
        if (name.includes('Canopy')) return sp.canopy;
        return null;
      },
      { shadowGenerator: null, castShadows: false, receiveShadows: false },
    );
  }

  // ——— Snow-capped gray-blue boulders (more present on corners) ———
  const rockMat = new PBRMaterial('alpineBoulderMat', scene);
  rockMat.albedoColor = Color3.White();
  rockMat.roughness = 0.93;
  rockMat.metallic = 0.0;
  rockMat.environmentIntensity = 0.32;
  rockMat.specularIntensity = 0.12;
  rockMat.maxSimultaneousLights = 4;
  const rockMesh = buildSnowyBoulderMesh(scene, worldRoot, rockMat, 'alpineSnowyBoulder');
  const rockInst: Array<{ pos: Vector3; yaw: number; scale: Vector3; color: [number, number, number] }> = [];
  const pushRock = (x: number, z: number, sc: number, idx: number) => {
    const y = terrainSurfaceHeightAt(x, z);
    if (y < WATER_LEVEL + 0.35) return;
    if (isRestrictedPropZone(x, z, 14.6 + 1.05 * sc, 2.4)) return;
    const ldx = (x - lake.x) / (lake.width * 0.5 + 9);
    const ldz = (z - lake.z) / (lake.depth * 0.5 + 9);
    if (ldx * ldx + ldz * ldz < 1) return;
    const tint = 0.9 + pineHash(idx, 71) * 0.18;
    rockInst.push({
      pos: new Vector3(x, y + 0.12 * sc, z),
      yaw: pineHash(idx, 61) * Math.PI * 2,
      scale: new Vector3(sc * (0.9 + pineHash(idx, 83) * 0.35), sc * (0.72 + pineHash(idx, 89) * 0.3), sc * (0.85 + pineHash(idx, 97) * 0.3)),
      color: [tint * 0.95, tint * 0.99, tint * 1.03],
    });
    if (distToRoadFast(x, z) < 34) {
      addCylCol(`alpineRockCol_${idx}`, x, y + 0.8 * sc, z, 1.05 * sc, 1.7 * sc);
    }
  };
  // corner-weighted: sample by track parameter and weight by curvature proxy (turn sharpness)
  const cornerCount = isMobile ? 150 : 300;
  let rIdx = 0;
  for (let i = 0; i < cornerCount; i++) {
    const t = (i / cornerCount + (pineHash(i, 101) - 0.5) * 0.004 + 1) % 1;
    // curvature proxy from tangent turn across 1% of the lap
    const ta = getCurveTangentAt(t - 0.006);
    const tb = getCurveTangentAt(t + 0.006);
    const dot = Math.max(-1, Math.min(1, ta.x * tb.x + ta.z * tb.z));
    const bend = Math.acos(dot);
    if (bend < 0.28 && i % 3 !== 0) continue;
    const p = getCurvePointAt(t);
    const tan = getCurveTangentAt(t);
    const side = i % 2 === 0 ? 1 : -1;
    const sc = 0.62 + pineHash(i, 107) * 0.85;
    const distLat = 15.2 + sc + pineHash(i, 103) * 22;
    const gx = p.x + -tan.z * side * distLat;
    const gz = p.z + tan.x * side * distLat;
    pushRock(gx, gz, sc, rIdx++);
  }
  // scattered outcrops in the snowfields
  for (let i = 0; i < (isMobile ? 70 : 130); i++) {
    const ang = i * 2.39996 + 1.2;
    const rad = 34 + ((i * 67) % 540);
    const sx = 165 + Math.cos(ang) * rad * 1.03;
    const sz = 45 + Math.sin(ang) * rad * 0.97;
    if (sx < -360 || sx > 640 || sz < -440 || sz > 590) continue;
    if (distToRoadFast(sx, sz) < 22) continue;
    pushRock(sx, sz, 0.55 + pineHash(i, 113) * 0.8, rIdx++);
  }
  // larger angular talus outcrops along the lower mountain toes & rocky chutes
  if (mountainSurfaceSample) {
    const mtnRockTarget = isMobile ? 80 : 145;
    let rPlaced = 0;
    let rTry = 0;
    while (rPlaced < mtnRockTarget && rTry < 4200) {
      rTry++;
      const ang = rTry * 2.39996 + 0.73;
      const rad = 420 + Math.pow(pineHash(rTry, 191), 1.18) * 510;
      const rx = 165 + Math.cos(ang) * rad;
      const rz = 45 + Math.sin(ang) * rad;
      if (distToRoadFast(rx, rz) < 24) continue;
      const ms = mountainSurfaceSample(rx, rz);
      if (!ms.onMountain || ms.tRad > 0.34) continue;
      if (ms.y < 3.5 || ms.y > 66 || ms.ny < 0.60 || ms.ny > 0.91) continue;
      const cluster = pinePatchNoise(rx * 0.014 + 7.3, rz * 0.014 + 1.9);
      if (cluster < 0.45) continue;

      const sc = 1.45 + pineHash(rTry, 197) * 2.15;
      const tint = 0.86 + pineHash(rTry, 211) * 0.20;
      rockInst.push({
        pos: new Vector3(rx, ms.y - 0.32 * sc, rz),
        yaw: pineHash(rTry, 223) * Math.PI * 2,
        scale: new Vector3(
          sc * (0.95 + pineHash(rTry, 227) * 0.42),
          sc * (0.68 + pineHash(rTry, 229) * 0.32),
          sc * (0.90 + pineHash(rTry, 233) * 0.38),
        ),
        color: [tint * 0.94, tint * 0.98, tint * 1.04],
      });
      rPlaced++;
    }
  }
  queueVegTemplate(scene, worldRoot, rockMesh, rockInst, { kind: 'rock' });
}

// ————————————————————————————————————————————————————————————————————————————
// (d) Track frame + landscape slots for ALPES-2 (progress 0 = start/finish line)
// ————————————————————————————————————————————————————————————————————————————
export interface AlpineTrackFrame {
  x: number;
  z: number;
  tanX: number;
  tanZ: number;
  rightX: number;
  rightZ: number;
  yaw: number;
}

export function getAlpineTrackFrame(progress: number): AlpineTrackFrame {
  const t = (((progress + FINISH_T) % 1) + 1) % 1;
  const p = getCurvePointAt(t);
  const tan = getCurveTangentAt(t);
  return {
    x: p.x,
    z: p.z,
    tanX: tan.x,
    tanZ: tan.z,
    rightX: -tan.z,
    rightZ: tan.x,
    yaw: Math.atan2(tan.x, tan.z),
  };
}

export function getAlpineOffsetPose(
  progress: number,
  lateral: number,
  forward = 0,
): { x: number; z: number; yaw: number; frame: AlpineTrackFrame } {
  const frame = getAlpineTrackFrame(progress);
  return {
    x: frame.x + frame.rightX * lateral + frame.tanX * forward,
    z: frame.z + frame.rightZ * lateral + frame.tanZ * forward,
    yaw: frame.yaw,
    frame,
  };
}

export interface AlpineLandscapeSlot {
  id: string;
  name: string;
  progressStart: number;
  progressEnd: number;
  side: 'left' | 'right' | 'both' | 'center';
  hint: string;
}

export const ALPINE_LANDSCAPE_SLOTS: ReadonlyArray<AlpineLandscapeSlot> = [
  { id: 'pit-straight', name: 'Reta da Largada', progressStart: 0.975, progressEnd: 0.035, side: 'both', hint: 'Pit complex, arquibancadas; área livre do antigo diner (-22,-78) para chalé-portal' },
  { id: 'valley-climb', name: 'Subida do Vale (T1)', progressStart: 0.04, progressEnd: 0.16, side: 'right', hint: 'Sweeper direito dupla-ápice — chalés nos Alpes e pistas de esqui ao fundo' },
  { id: 'valley-esses', name: 'Esses do Vale', progressStart: 0.165, progressEnd: 0.30, side: 'both', hint: 'Esses entre pinheiros nevados; teleférico cruzando o vale' },
  { id: 'pico-hairpin', name: 'Hairpin do Pico', progressStart: 0.31, progressEnd: 0.42, side: 'center', hint: 'Hairpin 180° em volta de rochedo — estátua/crista/teleférico' },
  { id: 'east-descent', name: 'Descida Leste', progressStart: 0.44, progressEnd: 0.62, side: 'right', hint: 'S-bends rápidos; lago congelado visível à esquerda (interior)' },
  { id: 'south-esses', name: 'Esses do Sul', progressStart: 0.67, progressEnd: 0.82, side: 'both', hint: 'Esses com bancos de neve e pinheiros; vista do lago ao norte' },
  { id: 'sw-hook', name: 'Gancho Sudoeste', progressStart: 0.84, progressEnd: 0.975, side: 'left', hint: 'Curva técnica de montanha — paredão de serra, chalé e trenó' },
];
