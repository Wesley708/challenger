// ————————————————————————————————————————————————————————————————————————————
// DESERT SCENERY — "Cânion Vermelho" (2º mapa)
// Tema desértico low-poly: textura de areia facetada, mesas/buttes de arenito
// estratificado (horizonte + mesa do hairpin), flora (saguaros, agaves) e
// helpers de posicionamento por progresso na pista para as paisagens da fase 2.
//
// Importado apenas por worldMap.ts (quando o mapa ativo é 'desert'). Nenhuma
// função aqui altera o caminho do mapa 'coast'.
// ————————————————————————————————————————————————————————————————————————————
import {
  Color3,
  DynamicTexture,
  Mesh,
  PBRMaterial,
  Scene,
  Texture,
  TransformNode,
  Vector3,
  VertexData,
} from '@babylonjs/core';
import {
  applyThinInstances,
  computeTrackCentroid,
  type MountainFootprint,
  placeHorizonMountainInstance,
} from './worldMeshUtils';
import { queueVegTemplate } from './vegChunks';
import { createMountainRockTextures } from './worldTextures';
import { SUN_DIR } from './dayNightSky';
import { FINISH_T, getCurvePointAt, getCurveTangentAt } from './mapLayout';
import type { MapWaterDef } from './mapDefs';

// ————————————————————————————————————————————————————————————————————————————
// (a) Procedural low-poly sand/earth terrain albedo
// Same language as the coast grass texture: 12x12 triangle pairs per 30 m tile
// (≈2.5 m facets), one flat colour per facet, periodic macro patches wrapping
// across the tile, ±6% per-facet luminance jitter.
// ————————————————————————————————————————————————————————————————————————————
export function createDesertTerrainTexture(scene: Scene, maxAniso: number): DynamicTexture {
  const size = 512;
  const tex = new DynamicTexture('terrainDesertAlbedo', { width: size, height: size }, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  let seed = 0x5eed9a17;
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  // sRGB desert palette: light sand, burnt sand, pinkish earth, gravel terrace
  const sandLight: [number, number, number] = [217, 176, 113]; // #d9b071
  const sandBurnt: [number, number, number] = [201, 154, 92]; // #c99a5c
  const roseEarth: [number, number, number] = [185, 118, 78]; // #b9764e
  const gravel: [number, number, number] = [168, 96, 60]; // #a8603c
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
        let base = sandLight;
        if (patch < 0.2) base = gravel;
        else if (patch < 0.4) base = roseEarth;
        else if (patch > 0.7) base = sandBurnt;
        const jitter = 0.94 + rnd() * 0.12;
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
// (b) Sandstone mesas / buttes (flat top, stepped strata cliffs, no snow)
// ————————————————————————————————————————————————————————————————————————————
interface MesaBlob {
  x: number;
  z: number;
  rx: number;
  rz: number;
  rot: number;
  h: number;
}

interface MesaSpec {
  seed: number;
  blobs: MesaBlob[];
}

const MESA_VARIANTS: MesaSpec[] = [
  // Variant 0: grand central mesa flanked by twin shoulder buttes
  {
    seed: 23,
    blobs: [
      { x: -108, z: 8, rx: 108, rz: 82, rot: 0.22, h: 58 },
      { x: 4, z: -6, rx: 124, rz: 96, rot: -0.16, h: 92 },
      { x: 116, z: 12, rx: 104, rz: 80, rot: 0.14, h: 66 },
    ],
  },
  // Variant 1: twin flat-top buttes split by a wind gap
  {
    seed: 47,
    blobs: [
      { x: -82, z: -4, rx: 112, rz: 88, rot: -0.2, h: 84 },
      { x: 12, z: 14, rx: 92, rz: 74, rot: 0.12, h: 48 },
      { x: 104, z: -8, rx: 110, rz: 86, rot: 0.26, h: 76 },
    ],
  },
  // Variant 2: stepped ridge with 4 mesas descending to the valley
  {
    seed: 83,
    blobs: [
      { x: -132, z: 16, rx: 100, rz: 78, rot: -0.1, h: 52 },
      { x: -38, z: -10, rx: 126, rz: 94, rot: 0.2, h: 94 },
      { x: 78, z: 8, rx: 108, rz: 84, rot: -0.22, h: 72 },
      { x: 152, z: 20, rx: 88, rz: 66, rot: 0.12, h: 44 },
    ],
  },
  // Variant 3: triplet with a low talus spur
  {
    seed: 131,
    blobs: [
      { x: -110, z: -12, rx: 108, rz: 84, rot: 0.16, h: 74 },
      { x: 10, z: 10, rx: 120, rz: 92, rot: -0.14, h: 86 },
      { x: 118, z: -8, rx: 104, rz: 80, rot: 0.2, h: 64 },
      { x: -40, z: -44, rx: 80, rz: 58, rot: -0.3, h: 38 },
    ],
  },
];

function mesaSmax(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + h * h * k * 0.25;
}

function createMesaVariantMesh(
  scene: Scene,
  parent: TransformNode,
  name: string,
  variantIdx: number,
  spec: MesaSpec,
  spanX: number,
  spanZ: number,
  cols: number,
  rows: number,
  materialCache: Map<number, PBRMaterial>,
  rockTex?: { albedo: Texture; normal: Texture },
): Mesh {
  const cellX = spanX / cols;
  const cellZ = spanZ / rows;
  const stride = cols + 1;
  const hash2 = (a: number, b: number, salt: number): number => {
    const n = Math.sin(a * 127.1 + b * 311.7 + salt * 74.7) * 43758.5453123;
    return n - Math.floor(n);
  };

  const evalHeight = (px: number, pz: number): number => {
    let elev = 0;
    for (let p = 0; p < spec.blobs.length; p++) {
      const b = spec.blobs[p];
      const dx0 = px - b.x;
      const dz0 = pz - b.z;
      const cosR = Math.cos(b.rot);
      const sinR = Math.sin(b.rot);
      const dx = dx0 * cosR - dz0 * sinR;
      const dz = dx0 * sinR + dz0 * cosR;
      const r = Math.hypot(dx / b.rx, dz / b.rz);
      if (r >= 1.05) continue;
      const ang = Math.atan2(dz / b.rz, dx / b.rx);
      // irregular outline + buttress ribs
      const rib = Math.max(0, Math.sin(ang * 3 + spec.seed + b.x * 0.03));
      const outline = 0.82 + 0.1 * Math.sin(ang * 3 + spec.seed) + 0.06 * Math.sin(ang * 7 - b.z * 0.04) + 0.06 * rib;
      const rr = r / outline;
      if (rr >= 1) continue;
      const raw = Math.pow(1 - rr, 0.52);
      // 4 stepped strata benches with steep risers
      const L = 4;
      const q = Math.floor(raw * L);
      const f = raw * L - q;
      const stepped = (q + Math.max(0, (f - 0.78) / 0.22)) / L;
      const h = b.h * stepped;
      elev = mesaSmax(elev, h, 7.0);
    }
    const ex = Math.max(0, Math.min(1, (spanX * 0.5 - Math.abs(px)) / 40));
    const ez = Math.max(0, Math.min(1, (spanZ * 0.5 - Math.abs(pz)) / 32));
    const skirtFade = ex * ex * (3 - 2 * ex) * ez * ez * (3 - 2 * ez);
    return elev * skirtFade - 5.5;
  };

  const gridX = new Float32Array((cols + 1) * (rows + 1));
  const gridY = new Float32Array((cols + 1) * (rows + 1));
  const gridZ = new Float32Array((cols + 1) * (rows + 1));
  let maxVariantH = 1;
  for (let iz = 0; iz <= rows; iz++) {
    for (let ix = 0; ix <= cols; ix++) {
      const idx = iz * stride + ix;
      const isEdgeX = ix === 0 || ix === cols;
      const isEdgeZ = iz === 0 || iz === rows;
      const jx = isEdgeX ? 0 : (hash2(ix, iz, spec.seed) - 0.5) * cellX * 0.5;
      const jz = isEdgeZ ? 0 : (hash2(ix, iz, spec.seed + 19) - 0.5) * cellZ * 0.5;
      const vx = -spanX * 0.5 + ix * cellX + jx;
      const vz = -spanZ * 0.5 + iz * cellZ + jz;
      const vy = evalHeight(vx, vz);
      gridX[idx] = vx;
      gridY[idx] = vy;
      gridZ[idx] = vz;
      if (vy > maxVariantH) maxVariantH = vy;
    }
  }

  const pos: number[] = [];
  const norm: number[] = [];
  const uvs: number[] = [];
  const colsOut: number[] = [];
  const indices: number[] = [];
  let vertCursor = 0;
  const cTmp = new Color3();
  const cShadow = new Color3();
  const mixColor = (a: Color3, b: Color3, t: number, out: Color3) => {
    const k = Math.max(0, Math.min(1, t));
    out.r = a.r + (b.r - a.r) * k;
    out.g = a.g + (b.g - a.g) * k;
    out.b = a.b + (b.b - a.b) * k;
  };

  const pushTriangle = (ia: number, ib: number, ic: number, triId: number) => {
    const ax = gridX[ia], ay = gridY[ia], az = gridZ[ia];
    const bx = gridX[ib], by = gridY[ib], bz = gridZ[ib];
    const cx = gridX[ic], cy = gridY[ic], cz = gridZ[ic];
    const p12x = ax - bx, p12y = ay - by, p12z = az - bz;
    const p32x = cx - bx, p32y = cy - by, p32z = cz - bz;
    let nx = p12y * p32z - p12z * p32y;
    let ny = p12z * p32x - p12x * p32z;
    let nz = p12x * p32y - p12y * p32x;
    const nLen = Math.hypot(nx, ny, nz) || 1;
    nx /= nLen; ny /= nLen; nz /= nLen;

    const midY = (ay + by + cy) / 3;
    const hRatio = Math.max(0, Math.min(1, midY / maxVariantH));
    const steepness = Math.max(0, Math.min(1, 1 - ny));
    const facetJitter = hash2(triId, variantIdx, spec.seed + 53) - 0.5;

    // Vertical strata palette (linear): dark base red → terracotta → ochre → pale sand cap
    if (hRatio < 0.28) {
      mixColor(MESA_BASE, MESA_TERRACOTTA, hRatio / 0.28, cTmp);
    } else if (hRatio < 0.56) {
      mixColor(MESA_TERRACOTTA, MESA_RED, (hRatio - 0.28) / 0.28, cTmp);
    } else if (hRatio < 0.8) {
      mixColor(MESA_RED, MESA_OCHRE, (hRatio - 0.56) / 0.24, cTmp);
    } else {
      mixColor(MESA_OCHRE, MESA_CAP, (hRatio - 0.8) / 0.2, cTmp);
    }
    // Steep faces expose darker shadowed strata
    const cliffBlend = Math.max(0, Math.min(0.62, (steepness - 0.12) * 1.6));
    mixColor(MESA_CLIFF, MESA_TERRACOTTA, hRatio * 0.4, cShadow);
    mixColor(cTmp, cShadow, cliffBlend, cTmp);
    // Flat tops catch the sun: pale sand cap
    if (ny > 0.86) {
      mixColor(cTmp, MESA_CAP, Math.min(1, (ny - 0.86) / 0.14) * 0.55, cTmp);
    }
    const facetScale = 1 + facetJitter * 0.08;
    pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    norm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);

    // Dominant-plane UVs keep horizontal sandstone strata aligned with altitude on cliffs.
    const anx = Math.abs(nx);
    const any = Math.abs(ny);
    const anz = Math.abs(nz);
    const invTile = 1 / 64;
    if (any >= anx && any >= anz) {
      uvs.push(ax * invTile, az * invTile, bx * invTile, bz * invTile, cx * invTile, cz * invTile);
    } else if (anx >= anz) {
      uvs.push(az * invTile, ay * invTile, bz * invTile, by * invTile, cz * invTile, cy * invTile);
    } else {
      uvs.push(ax * invTile, ay * invTile, bx * invTile, by * invTile, cx * invTile, cy * invTile);
    }

    colsOut.push(
      Math.max(0, Math.min(1, cTmp.r * facetScale)), Math.max(0, Math.min(1, cTmp.g * facetScale)), Math.max(0, Math.min(1, cTmp.b * facetScale)), 1,
      Math.max(0, Math.min(1, cTmp.r * facetScale)), Math.max(0, Math.min(1, cTmp.g * facetScale)), Math.max(0, Math.min(1, cTmp.b * facetScale)), 1,
      Math.max(0, Math.min(1, cTmp.r * facetScale)), Math.max(0, Math.min(1, cTmp.g * facetScale)), Math.max(0, Math.min(1, cTmp.b * facetScale)), 1,
    );
    indices.push(vertCursor, vertCursor + 1, vertCursor + 2);
    vertCursor += 3;
  };

  let triId = 0;
  for (let iz = 0; iz < rows; iz++) {
    for (let ix = 0; ix < cols; ix++) {
      const a = iz * stride + ix;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      if (Math.abs(gridY[a] - gridY[d]) <= Math.abs(gridY[b] - gridY[c])) {
        pushTriangle(a, b, d, triId++);
        pushTriangle(a, d, c, triId++);
      } else {
        pushTriangle(a, b, c, triId++);
        pushTriangle(b, d, c, triId++);
      }
    }
  }

  const mesh = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = pos;
  vd.normals = norm;
  vd.uvs = uvs;
  vd.colors = colsOut;
  vd.indices = indices;
  vd.applyToMesh(mesh, false);
  mesh.parent = parent;
  mesh.isPickable = false;
  mesh.receiveShadows = false;
  mesh.disableEdgesRendering();

  let mat = materialCache.get(variantIdx);
  if (!mat) {
    mat = new PBRMaterial(`desertMesaMat_${variantIdx}`, scene);
    mat.albedoColor = Color3.White();
    if (rockTex) {
      mat.albedoTexture = rockTex.albedo;
      mat.bumpTexture = rockTex.normal;
      mat.bumpTexture.level = 0.85;
      mat.invertNormalMapX = false;
      mat.invertNormalMapY = false;
    }
    mat.roughness = 0.90;
    mat.metallic = 0.0;
    mat.environmentIntensity = 0.26;
    mat.maxSimultaneousLights = 4;
    mat.fogEnabled = true;
    mat.backFaceCulling = true;
    materialCache.set(variantIdx, mat);
  }
  mesh.material = mat;
  return mesh;
}

// Linear sRGB strata swatches shared by every mesa (natural weathered sandstone)
const MESA_BASE = Color3.FromHexString('#73392a').toLinearSpace();
const MESA_TERRACOTTA = Color3.FromHexString('#9e5238').toLinearSpace();
const MESA_RED = Color3.FromHexString('#ab5c3f').toLinearSpace();
const MESA_OCHRE = Color3.FromHexString('#bf8a55').toLinearSpace();
const MESA_CAP = Color3.FromHexString('#d1a977').toLinearSpace();
const MESA_CLIFF = Color3.FromHexString('#633024').toLinearSpace();

export interface DesertMesaContext {
  scene: Scene;
  worldRoot: TransformNode;
  isMobile: boolean;
  distToRoadExact: (x: number, z: number) => number;
  roadSamples?: ReadonlyArray<{ x: number; z: number }>;
  maxAniso?: number;
  onFootprint?: (fp: MountainFootprint) => void;
}

/** Horizon ring of sandstone mesas (contour-following 3-tier layout). */
export function buildDesertHorizonMesas(ctx: DesertMesaContext): void {
  const { scene, worldRoot, isMobile, distToRoadExact, roadSamples = [], maxAniso = 4, onFootprint } = ctx;
  const rockTex = createMountainRockTextures(scene, 'desert', maxAniso);
  const centroid = computeTrackCentroid(roadSamples, 165, 45);
  const materialCache = new Map<number, PBRMaterial>();
  const buckets: Array<Array<{ pos: Vector3; yaw: number; scale: Vector3; color: [number, number, number] }>> =
    MESA_VARIANTS.map(() => []);
  const sunAzimuth = Math.atan2(SUN_DIR.z, SUN_DIR.x);
  const mesaCount = isMobile ? 62 : 98;
  for (let i = 0; i < mesaCount; i++) {
    const tier = i < 42 ? 0 : i < 72 ? 1 : 2;
    const tierIdx = tier === 0 ? i : tier === 1 ? i - 42 : i - 72;
    const tierTotal = tier === 0 ? 42 : tier === 1 ? 30 : mesaCount - 72;
    const ang = (tierIdx / tierTotal) * Math.PI * 2 + tier * 0.095;
    const variantIdx = (i + tier * 2) % MESA_VARIANTS.length;

    const wScale =
      tier === 0
        ? 0.92 + (i % 4) * 0.07
        : tier === 1
          ? 1.12 + (i % 4) * 0.08
          : 1.36 + (i % 3) * 0.1;
    const hScale =
      tier === 0
        ? 0.72 + ((i * 7) % 5) * 0.05
        : tier === 1
          ? 0.9 + ((i * 7) % 5) * 0.055
          : 1.06 + ((i * 5) % 4) * 0.06;

    const placement = placeHorizonMountainInstance({
      centroidX: centroid.x,
      centroidZ: centroid.z,
      ang,
      tier,
      index: i,
      wScale,
      spanX: 468,
      spanZ: 256,
      roadSamples,
      distToRoadExact,
      pushStep: 24,
    });
    onFootprint?.(placement.footprint);

    const sunFacing = 0.5 - 0.5 * Math.cos(ang - sunAzimuth);
    const color: [number, number, number] =
      tier === 2
        ? [0.90 + sunFacing * 0.06, 0.87 + sunFacing * 0.05, 0.86]
        : tier === 1
          ? [0.95 + sunFacing * 0.05, 0.92 + sunFacing * 0.05, 0.90]
          : [1.0 + sunFacing * 0.04, 0.98 + sunFacing * 0.04, 0.95];
    buckets[variantIdx].push({
      pos: new Vector3(placement.x, -2.0, placement.z),
      yaw: placement.yaw,
      scale: new Vector3(wScale, hScale, wScale * 0.94),
      color,
    });
  }
  for (let v = 0; v < MESA_VARIANTS.length; v++) {
    const mMesh = createMesaVariantMesh(
      scene,
      worldRoot,
      `desertMesaRange_${v}`,
      v,
      MESA_VARIANTS[v],
      468,
      256,
      20,
      11,
      materialCache,
      rockTex,
    );
    applyThinInstances(mMesh, buckets[v]);
  }
}

/** Dedicated sandstone mesa enclosed by the technical hairpin (T4) of Cânion Vermelho. */
export function buildHairpinMesa(
  ctx: DesertMesaContext & { centerX: number; centerZ: number; baseY: number },
): Mesh {
  const { scene, worldRoot, centerX, centerZ, baseY } = ctx;
  const spec: MesaSpec = {
    seed: 211,
    blobs: [
      { x: 0, z: 0, rx: 26, rz: 24, rot: 0.3, h: 19 },
      { x: -10, z: 7, rx: 17, rz: 14, rot: -0.4, h: 12.5 },
      { x: 12, z: -8, rx: 14, rz: 12, rot: 0.1, h: 9.5 },
    ],
  };
  const mesh = createMesaVariantMesh(scene, worldRoot, 'desertHairpinMesa', 9, spec, 84, 76, 14, 12, new Map());
  mesh.position.set(centerX, baseY - 1.2, centerZ);
  return mesh;
}

// ————————————————————————————————————————————————————————————————————————————
// (c) Desert flora — procedural low-poly saguaros & agaves (thin-instanced)
// ————————————————————————————————————————————————————————————————————————————
type SaguaroRGB = [number, number, number];

function saguaroLin(hex: string): SaguaroRGB {
  const c = Color3.FromHexString(hex).toLinearSpace();
  return [c.r, c.g, c.b];
}

function mixSaguaroRGB(a: SaguaroRGB, b: SaguaroRGB, t: number): SaguaroRGB {
  const k = Math.max(0, Math.min(1, t));
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

function buildSaguaroMesh(
  scene: Scene,
  parent: TransformNode,
  name: string,
  arms: Array<{ side: 1 | -1; y: number; reach: number; rise: number; yawOffset?: number }>,
  material: PBRMaterial,
  hasBlossom = false,
): Mesh {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const colValley = saguaroLin('#2e5429');
  const colBase = saguaroLin('#3c6233');
  const colRidge = saguaroLin('#588a45');
  const colCrown = saguaroLin('#79ab5a');
  const colFlowerCenter = saguaroLin('#e5a336');
  const colFlowerPetal = saguaroLin('#f5e4b0');
  const colFlowerTip = saguaroLin('#e68755');

  const pushTri = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    col: SaguaroRGB,
    hint: [number, number, number],
  ) => {
    const ux = c[0] - a[0], uy = c[1] - a[1], uz = c[2] - a[2];
    const vx = b[0] - a[0], vy = b[1] - a[1], vz = b[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-8) return;
    nx /= len; ny /= len; nz /= len;
    let b2 = b;
    let c2 = c;
    if (nx * hint[0] + ny * hint[1] + nz * hint[2] < 0) {
      b2 = c;
      c2 = b;
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    const i0 = positions.length / 3;
    positions.push(a[0], a[1], a[2], b2[0], b2[1], b2[2], c2[0], c2[1], c2[2]);
    normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    colors.push(col[0], col[1], col[2], 1, col[0], col[1], col[2], 1, col[0], col[1], col[2], 1);
    indices.push(i0, i0 + 1, i0 + 2);
  };

  interface FlutedNode {
    u: number;
    y: number;
    r: number;
    flute: number;
    tone: number; // 0 = base/groove shade, 1 = sunlit crown
  }

  const addFlutedLimb = (
    nodes: FlutedNode[],
    apex: { u: number; y: number; tone: number },
    yaw: number,
    ribs: number,
    phase: number,
    closeBase = false,
  ) => {
    const sides = ribs * 2;
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const rings: Array<Array<[number, number, number]>> = [];
    const centers: Array<[number, number, number]> = [];

    for (let k = 0; k < nodes.length; k++) {
      const prev = nodes[Math.max(0, k - 1)];
      const cur = nodes[k];
      const next = nodes[Math.min(nodes.length - 1, k + 1)];
      let tu = next.u - prev.u;
      let ty = next.y - prev.y;
      const tl = Math.hypot(tu, ty) || 1;
      tu /= tl;
      ty /= tl;
      const nu = -ty;
      const ny = tu;

      const ring: Array<[number, number, number]> = [];
      for (let i = 0; i < sides; i++) {
        const ang = (i / sides) * Math.PI * 2 + phase;
        const isRidge = i % 2 === 0;
        const radScale = isRidge ? 1 + cur.flute : 1 - cur.flute * 0.88;
        const rad = cur.r * radScale;
        const dIn = Math.cos(ang) * rad;
        const dPerp = Math.sin(ang) * rad;
        const uLoc = cur.u + nu * dIn;
        const yLoc = cur.y + ny * dIn;
        ring.push([uLoc * cosY - dPerp * sinY, yLoc, uLoc * sinY + dPerp * cosY]);
      }
      rings.push(ring);
      centers.push([cur.u * cosY, cur.y, cur.u * sinY]);
    }

    for (let k = 0; k < rings.length - 1; k++) {
      const r0 = rings[k];
      const r1 = rings[k + 1];
      const c0 = centers[k];
      const c1 = centers[k + 1];
      const tone = (nodes[k].tone + nodes[k + 1].tone) * 0.5;
      const midRidge = mixSaguaroRGB(colBase, colCrown, tone);
      const midBody = mixSaguaroRGB(colValley, colRidge, 0.35 + tone * 0.55);
      const midValley = mixSaguaroRGB(colValley, colBase, tone * 0.6);

      for (let i = 0; i < sides; i++) {
        const j = (i + 1) % sides;
        const isOuterRidgeFace = i % 2 === 0;
        const colA = isOuterRidgeFace ? midRidge : midValley;
        const colB = isOuterRidgeFace ? midBody : mixSaguaroRGB(colValley, colRidge, 0.25 + tone * 0.45);
        const mx = (r0[i][0] + r0[j][0] + r1[j][0] + r1[i][0]) * 0.25;
        const my = (r0[i][1] + r0[j][1] + r1[j][1] + r1[i][1]) * 0.25;
        const mz = (r0[i][2] + r0[j][2] + r1[j][2] + r1[i][2]) * 0.25;
        const hint: [number, number, number] = [
          mx - (c0[0] + c1[0]) * 0.5,
          my - (c0[1] + c1[1]) * 0.5,
          mz - (c0[2] + c1[2]) * 0.5,
        ];
        pushTri(r0[i], r0[j], r1[j], colA, hint);
        pushTri(r0[i], r1[j], r1[i], colB, hint);
      }
    }

    if (closeBase) {
      const botRing = rings[0];
      const botCenter = centers[0];
      for (let i = 0; i < sides; i++) {
        const j = (i + 1) % sides;
        pushTri(botRing[i], botRing[j], botCenter, colValley, [0, -1, 0]);
      }
    }

    // Smooth dome apex cap
    const topRing = rings[rings.length - 1];
    const topCenter = centers[centers.length - 1];
    const apexPos: [number, number, number] = [apex.u * cosY, apex.y, apex.u * sinY];
    const topTone = (nodes[nodes.length - 1].tone + apex.tone) * 0.5;
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      const col = i % 2 === 0 ? mixSaguaroRGB(colRidge, colCrown, topTone) : mixSaguaroRGB(colBase, colCrown, topTone * 0.75);
      const hx = (topRing[i][0] + topRing[j][0]) * 0.5 - topCenter[0];
      const hz = (topRing[i][2] + topRing[j][2]) * 0.5 - topCenter[2];
      pushTri(topRing[i], topRing[j], apexPos, col, [hx, 0.35, hz]);
    }
  };

  const addCrownBlossom = (bx: number, by: number, bz: number) => {
    const petals = 5;
    const baseY = by - 0.02;
    const cupTopY = by + 0.08;
    const rCenter = 0.055;
    const rOuter = 0.145;
    const apex: [number, number, number] = [bx, by + 0.06, bz];
    for (let i = 0; i < petals; i++) {
      const a0 = (i / petals) * Math.PI * 2;
      const a1 = ((i + 1) / petals) * Math.PI * 2;
      const am = (a0 + a1) * 0.5;
      const p0: [number, number, number] = [bx + Math.cos(a0) * rCenter, baseY, bz + Math.sin(a0) * rCenter];
      const p1: [number, number, number] = [bx + Math.cos(a1) * rCenter, baseY, bz + Math.sin(a1) * rCenter];
      const tip: [number, number, number] = [bx + Math.cos(am) * rOuter, cupTopY, bz + Math.sin(am) * rOuter];
      const petalHint: [number, number, number] = [Math.cos(am), 0.7, Math.sin(am)];
      pushTri(p0, p1, tip, colFlowerPetal, petalHint);
      pushTri(p0, tip, apex, colFlowerTip, [Math.cos(am), 0.9, Math.sin(am)]);
      pushTri(p0, p1, apex, colFlowerCenter, [0, 1, 0]);
    }
  };

  // Main trunk (8 ribs = 16-sided fluted ring, tapering smoothly to a rounded crown)
  addFlutedLimb(
    [
      { u: 0, y: -0.18, r: 0.34, flute: 0.07, tone: 0.05 },
      { u: 0, y: 0.75, r: 0.40, flute: 0.09, tone: 0.25 },
      { u: 0, y: 1.95, r: 0.41, flute: 0.10, tone: 0.48 },
      { u: 0, y: 3.15, r: 0.38, flute: 0.10, tone: 0.68 },
      { u: 0, y: 4.10, r: 0.34, flute: 0.09, tone: 0.84 },
      { u: 0, y: 4.35, r: 0.30, flute: 0.07, tone: 0.92 },
      { u: 0, y: 4.49, r: 0.22, flute: 0.05, tone: 0.97 },
      { u: 0, y: 4.58, r: 0.11, flute: 0.02, tone: 1.0 },
    ],
    { u: 0, y: 4.63, tone: 1.0 },
    0,
    8,
    0.18,
    true,
  );
  if (hasBlossom) {
    addCrownBlossom(0, 4.63, 0);
  }

  // Smooth continuous J-curved fluted arms
  for (let a = 0; a < arms.length; a++) {
    const arm = arms[a];
    const yaw = (arm.side > 0 ? 0 : Math.PI) + (arm.yawOffset ?? (a === 0 ? 0.16 : -0.22));
    const reachTotal = 0.38 + arm.reach * 1.12;
    const armR = 0.215;
    const riseTop = Math.max(arm.y + 0.55, arm.y + arm.rise);
    const midRiseY = arm.y + 0.32 + (riseTop - (arm.y + 0.32)) * 0.55;
    addFlutedLimb(
      [
        { u: 0.0, y: arm.y - 0.02, r: armR * 0.84, flute: 0.06, tone: 0.28 },
        { u: reachTotal * 0.34, y: arm.y - 0.10, r: armR * 0.94, flute: 0.08, tone: 0.38 },
        { u: reachTotal * 0.66, y: arm.y - 0.06, r: armR * 1.02, flute: 0.09, tone: 0.50 },
        { u: reachTotal * 0.89, y: arm.y + 0.09, r: armR * 1.03, flute: 0.09, tone: 0.62 },
        { u: reachTotal, y: arm.y + 0.32, r: armR * 0.99, flute: 0.09, tone: 0.72 },
        { u: reachTotal, y: midRiseY, r: armR * 0.94, flute: 0.09, tone: 0.82 },
        { u: reachTotal, y: riseTop, r: armR * 0.86, flute: 0.08, tone: 0.91 },
        { u: reachTotal, y: riseTop + 0.11, r: armR * 0.63, flute: 0.05, tone: 0.96 },
        { u: reachTotal, y: riseTop + 0.19, r: armR * 0.32, flute: 0.02, tone: 1.0 },
      ],
      { u: reachTotal, y: riseTop + 0.24, tone: 1.0 },
      yaw,
      7,
      0.12 + a * 0.31,
      false,
    );
  }

  const mesh = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = positions;
  vd.normals = normals;
  vd.colors = colors;
  vd.indices = indices;
  vd.applyToMesh(mesh, false);
  mesh.parent = parent;
  mesh.material = material;
  mesh.isPickable = false;
  mesh.receiveShadows = false;
  mesh.disableEdgesRendering();
  return mesh;
}

function buildAgaveMesh(scene: Scene, parent: TransformNode, material: PBRMaterial): Mesh {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const baseCol = Color3.FromHexString('#3c6a5a');
  const tipCol = Color3.FromHexString('#8cc0a8');
  const baseLin: [number, number, number] = [Math.pow(baseCol.r, 2.2), Math.pow(baseCol.g, 2.2), Math.pow(baseCol.b, 2.2)];
  const tipLin: [number, number, number] = [Math.pow(tipCol.r, 2.2), Math.pow(tipCol.g, 2.2), Math.pow(tipCol.b, 2.2)];

  const addBlade = (ang: number, len: number, tipH: number, width: number) => {
    const dx = Math.cos(ang);
    const dz = Math.sin(ang);
    const px = -dz;
    const pz = dx;
    const b0 = [dx * 0.08 - px * width * 0.5, 0.05, dz * 0.08 - pz * width * 0.5];
    const b1 = [dx * 0.08 + px * width * 0.5, 0.05, dz * 0.08 + pz * width * 0.5];
    const mid0 = [dx * len * 0.52 - px * width * 0.34, 0.05 + tipH * 0.62, dz * len * 0.52 - pz * width * 0.34];
    const mid1 = [dx * len * 0.52 + px * width * 0.34, 0.05 + tipH * 0.62, dz * len * 0.52 + pz * width * 0.34];
    const tip = [dx * len, 0.05 + tipH, dz * len];
    const pushTri = (a: number[], b: number[], c: number[], shadeA: number, shadeB: number, shadeC: number) => {
      const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      let nx = e1[1] * e2[2] - e1[2] * e2[1];
      let ny = e1[2] * e2[0] - e1[0] * e2[2];
      let nz = e1[0] * e2[1] - e1[1] * e2[0];
      const l = Math.hypot(nx, ny, nz) || 1;
      nx = nx / l;
      ny = ny / l + 0.45; // bias skyward like the grass blades
      nz = nz / l;
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl; ny /= nl; nz /= nl;
      const i0 = positions.length / 3;
      positions.push(...a, ...b, ...c);
      normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
      const ca = mixLin(baseLin, tipLin, shadeA);
      const cb = mixLin(baseLin, tipLin, shadeB);
      const cc = mixLin(baseLin, tipLin, shadeC);
      colors.push(ca[0], ca[1], ca[2], 1, cb[0], cb[1], cb[2], 1, cc[0], cc[1], cc[2], 1);
      indices.push(i0, i0 + 1, i0 + 2);
    };
    // lower blade faces (base → mid) and upper faces (mid → tip)
    pushTri(b0, b1, mid1, 0.1, 0.1, 0.62);
    pushTri(b0, mid1, mid0, 0.1, 0.62, 0.6);
    pushTri(mid0, mid1, tip, 0.62, 0.62, 1.0);
  };

  const mixLin = (a: [number, number, number], b: [number, number, number], t: number): [number, number, number] => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];

  // outer rosette + inner rosette (smaller, offset) — 9 + 5 leaves
  for (let i = 0; i < 9; i++) {
    const ang = (i / 9) * Math.PI * 2 + (i % 2) * 0.14;
    addBlade(ang, 0.98 + (i % 3) * 0.1, 0.5 + (i % 2) * 0.12, 0.24);
  }
  for (let i = 0; i < 5; i++) {
    const ang = (i / 5) * Math.PI * 2 + 0.5;
    addBlade(ang, 0.62, 0.78, 0.2);
  }

  const mesh = new Mesh('desertAgave', scene);
  const vd = new VertexData();
  vd.positions = positions;
  vd.normals = normals;
  vd.colors = colors;
  vd.indices = indices;
  vd.applyToMesh(mesh, false);
  material.backFaceCulling = false;
  material.twoSidedLighting = true;
  mesh.parent = parent;
  mesh.material = material;
  mesh.isPickable = false;
  mesh.receiveShadows = false;
  mesh.disableEdgesRendering();
  return mesh;
}

export interface DesertFloraContext {
  scene: Scene;
  worldRoot: TransformNode;
  isMobile: boolean;
  terrainSurfaceHeightAt: (x: number, z: number) => number;
  distToRoadFast: (x: number, z: number) => number;
  isRestrictedPropZone: (x: number, z: number, roadClearance: number, structMargin?: number) => boolean;
  addCylCol: (name: string, x: number, y: number, z: number, radius: number, height: number) => void;
  oasis: MapWaterDef;
  waterLevel: number;
}

const floraHash = (a: number, b: number): number => {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
};

const floraPatchNoise = (x: number, z: number): number => {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const fx = x - xi;
  const fz = z - zi;
  const sx = fx * fx * (3 - 2 * fx);
  const sz = fz * fz * (3 - 2 * fz);
  const a = floraHash(xi, zi);
  const b = floraHash(xi + 1, zi);
  const c = floraHash(xi, zi + 1);
  const d = floraHash(xi + 1, zi + 1);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
};

/** Sandstone saguaros (3 arm variants), blue-green agaves and desert scatter. */
export function buildDesertFlora(ctx: DesertFloraContext): void {
  const { scene, worldRoot, isMobile, terrainSurfaceHeightAt, distToRoadFast, isRestrictedPropZone, addCylCol, oasis, waterLevel } = ctx;
  const saguaroMat = new PBRMaterial('desertSaguaroMat', scene);
  saguaroMat.albedoColor = Color3.White();
  saguaroMat.roughness = 0.9;
  saguaroMat.metallic = 0.0;
  saguaroMat.environmentIntensity = 0.34;
  saguaroMat.specularIntensity = 0.14;
  saguaroMat.maxSimultaneousLights = 4;

  const saguaroDefs: Array<Array<{ side: 1 | -1; y: number; reach: number; rise: number; yawOffset?: number }>> = [
    [{ side: -1, y: 2.05, reach: 0.62, rise: 1.25, yawOffset: 0.14 }],
    [{ side: 1, y: 2.45, reach: 0.56, rise: 1.05, yawOffset: -0.18 }],
    [
      { side: -1, y: 1.95, reach: 0.6, rise: 1.15, yawOffset: 0.24 },
      { side: 1, y: 2.65, reach: 0.54, rise: 0.95, yawOffset: -0.28 },
    ],
  ];
  const saguaroMeshes = saguaroDefs.map((arms, i) =>
    buildSaguaroMesh(scene, worldRoot, `desertSaguaro_${'abc'[i]}`, arms, saguaroMat, i > 0),
  );
  const saguaroInst: Array<Array<{ pos: Vector3; yaw: number; scale: Vector3; color: [number, number, number] }>> = [[], [], []];

  const pushSaguaro = (x: number, z: number, yaw: number, scale: number, id: number) => {
    const v = id % 3;
    const tint = 0.9 + floraHash(id, 17) * 0.16;
    saguaroInst[v].push({
      pos: new Vector3(x, terrainSurfaceHeightAt(x, z) - 0.08, z),
      yaw,
      scale: new Vector3(scale * (0.94 + floraHash(id, 31) * 0.14), scale, scale * (0.94 + floraHash(id, 43) * 0.14)),
      color: [tint * 0.96, tint * 1.02, tint * 0.92],
    });
    if (distToRoadFast(x, z) < 30) {
      addCylCol(`saguaroCol_${id}`, x, terrainSurfaceHeightAt(x, z) + 1.9 * scale, z, 0.42 * scale, 3.8 * scale);
    }
  };

  // 1) Roadside saguaros along the verges (alternating sides)
  const edgeCount = isMobile ? 46 : 96;
  let sId = 0;
  for (let i = 0; i < edgeCount; i++) {
    const t = (i / edgeCount + (floraHash(i, 7) - 0.5) * 0.004 + 1) % 1;
    const p = getCurvePointAt(t);
    const tan = getCurveTangentAt(t);
    const side = i % 2 === 0 ? 1 : -1;
    const distLat = 17.5 + floraHash(i, 13) * 8.5; // 17.5..26 m from centerline
    const gx = p.x + -tan.z * side * distLat;
    const gz = p.z + tan.x * side * distLat;
    if (distToRoadFast(gx, gz) < 15.8) continue;
    if (isRestrictedPropZone(gx, gz, 15.6, 2.0)) continue;
    const gy = terrainSurfaceHeightAt(gx, gz);
    if (gy < waterLevel + 0.25) continue;
    const sc = 0.6 + floraHash(i, 23) * 0.55;
    pushSaguaro(gx, gz, floraHash(i, 5) * Math.PI * 2, sc, sId++);
  }

  // 2) Field saguaro groves: sparse patches across the open desert
  const fieldTarget = isMobile ? 110 : 190;
  let attempts = 0;
  let placed = 0;
  while (placed < fieldTarget && attempts < 4200) {
    attempts++;
    const ang = attempts * 2.39996 + 0.4;
    const rad = 34 + ((attempts * 53) % 575);
    const sx = 165 + Math.cos(ang) * rad * 1.02;
    const sz = 45 + Math.sin(ang) * rad * 0.97;
    if (sx < -296 || sx > 648 || sz < -462 || sz > 596) continue;
    if (distToRoadFast(sx, sz) < 27) continue;
    // cluster into groves; keep the rest clean dunes
    const grove = floraPatchNoise(sx * 0.012 + 4.1, sz * 0.012 + 9.3);
    if (grove < 0.62) continue;
    if (isRestrictedPropZone(sx, sz, 20, 3.0)) continue;
    // keep the oasis surroundings clear (palms + shore) but allow saguaros on the outer rim
    const odx = (sx - oasis.x) / (oasis.width * 0.95);
    const odz = (sz - oasis.z) / (oasis.depth * 1.05);
    if (Math.hypot(odx, odz) < 1.05) continue;
    if (terrainSurfaceHeightAt(sx, sz) < waterLevel + 0.4) continue;
    if (floraHash(attempts, 29) < 0.35) continue;
    const sc = 0.62 + floraHash(attempts, 37) * 0.6;
    pushSaguaro(sx, sz, floraHash(attempts, 41) * Math.PI * 2, sc, sId++);
    placed++;
  }

  for (let v = 0; v < 3; v++) {
    const mesh = saguaroMeshes[v];
    mesh.receiveShadows = true;
    queueVegTemplate(scene, worldRoot, mesh, saguaroInst[v], { kind: 'flora' });
  }

  // Agaves / succulents near the verges and rock patches
  const agaveMat = new PBRMaterial('desertAgaveMat', scene);
  agaveMat.albedoColor = Color3.White();
  agaveMat.roughness = 0.9;
  agaveMat.metallic = 0.0;
  agaveMat.environmentIntensity = 0.34;
  agaveMat.specularIntensity = 0.16;
  agaveMat.maxSimultaneousLights = 4;
  const agaveMesh = buildAgaveMesh(scene, worldRoot, agaveMat);
  const agaveInst: Array<{ pos: Vector3; yaw: number; scale: Vector3; color: [number, number, number] }> = [];
  const pushAgave = (x: number, z: number, yaw: number, scale: number, id: number) => {
    const tint = 0.9 + floraHash(id, 71) * 0.18;
    agaveInst.push({
      pos: new Vector3(x, terrainSurfaceHeightAt(x, z) - 0.03, z),
      yaw,
      scale: new Vector3(scale, scale * (0.86 + floraHash(id, 83) * 0.3), scale),
      color: [tint * 0.95, tint * 1.0, tint * 1.03],
    });
  };
  const agaveEdge = isMobile ? 50 : 100;
  for (let i = 0; i < agaveEdge; i++) {
    const t = (i / agaveEdge + (floraHash(i, 57) - 0.5) * 0.006 + 0.0007 + 1) % 1;
    const p = getCurvePointAt(t);
    const tan = getCurveTangentAt(t);
    const side = i % 2 === 0 ? -1 : 1;
    const distLat = 14.6 + floraHash(i, 61) * 5.6;
    const gx = p.x + -tan.z * side * distLat;
    const gz = p.z + tan.x * side * distLat;
    if (distToRoadFast(gx, gz) < 13.9) continue;
    if (isRestrictedPropZone(gx, gz, 13.4, 1.2)) continue;
    if (terrainSurfaceHeightAt(gx, gz) < waterLevel + 0.25) continue;
    pushAgave(gx, gz, floraHash(i, 67) * Math.PI * 2, 0.85 + floraHash(i, 73) * 0.65, i);
  }
  let aAttempt = 0;
  let aPlaced = 0;
  const agaveTarget = isMobile ? 55 : 100;
  while (aPlaced < agaveTarget && aAttempt < 3200) {
    aAttempt++;
    const ang = aAttempt * 2.39996 + 1.7;
    const rad = 26 + ((aAttempt * 41) % 545);
    const ax = 165 + Math.cos(ang) * rad * 1.02;
    const az = 45 + Math.sin(ang) * rad * 0.97;
    if (ax < -296 || ax > 648 || az < -462 || az > 596) continue;
    if (distToRoadFast(ax, az) < 18) continue;
    if (floraPatchNoise(ax * 0.03 + 13.7, az * 0.03 + 3.1) < 0.56) continue;
    if (isRestrictedPropZone(ax, az, 16, 2.0)) continue;
    if (terrainSurfaceHeightAt(ax, az) < waterLevel + 0.3) continue;
    pushAgave(ax, az, floraHash(aAttempt, 97) * Math.PI * 2, 0.8 + floraHash(aAttempt, 101) * 0.7, 20000 + aAttempt);
    aPlaced++;
  }
  queueVegTemplate(scene, worldRoot, agaveMesh, agaveInst, { kind: 'shrub' });
}

// ————————————————————————————————————————————————————————————————————————————
// (d) Phase-2 hooks: per-straight landscape slots + progress-relative placement
// ————————————————————————————————————————————————————————————————————————————
export interface DesertTrackFrame {
  x: number;
  z: number;
  tanX: number;
  tanZ: number;
  rightX: number;
  rightZ: number;
  yaw: number;
}

/** Track frame at a lap progress (0 = start/finish line, increases clockwise). */
export function getDesertTrackFrame(progress: number): DesertTrackFrame {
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

/** World pose offset laterally/forward from the track at a given lap progress. */
export function getDesertOffsetPose(
  progress: number,
  lateral: number,
  forward = 0,
): { x: number; z: number; yaw: number; frame: DesertTrackFrame } {
  const frame = getDesertTrackFrame(progress);
  return {
    x: frame.x + frame.rightX * lateral + frame.tanX * forward,
    z: frame.z + frame.rightZ * lateral + frame.tanZ * forward,
    yaw: frame.yaw,
    frame,
  };
}

export interface DesertLandscapeSlot {
  id: string;
  name: string;
  progressStart: number;
  progressEnd: number;
  side: 'left' | 'right' | 'both' | 'center';
  hint: string;
}

/**
 * Named stretches of Cânion Vermelho for the "cada reta é uma paisagem" pass
 * (AGENTE MAPA-2). Progress is measured from the start/finish line; use
 * `getDesertOffsetPose(progress, lateral)` to anchor landmarks beside each straight.
 */
export const DESERT_LANDSCAPE_SLOTS: ReadonlyArray<DesertLandscapeSlot> = [
  { id: 'pit-straight', name: 'Reta da Largada', progressStart: 0.985, progressEnd: 0.04, side: 'both', hint: 'Pit complex, arquibancadas, restaurante de estrada ROTA DA SERRA' },
  { id: 'sweeper-dunes', name: 'Sweeper das Dunas', progressStart: 0.06, progressEnd: 0.21, side: 'left', hint: 'T1 dupla ápice — dunas e cordilheira de mesas ao fundo' },
  { id: 'north-chicane', name: 'Chicane do Miradouro', progressStart: 0.22, progressEnd: 0.31, side: 'left', hint: 'Chicane rápida — arco de pedra / miradouro' },
  { id: 'east-mesas', name: 'Reta das Mesas', progressStart: 0.32, progressEnd: 0.475, side: 'right', hint: 'Reta leste longa (~390 m) — mesas gigantes, parque eólico' },
  { id: 'canyon-sbends', name: 'S-Bends do Cânion', progressStart: 0.477, progressEnd: 0.56, side: 'both', hint: 'Paredões de arenito dos dois lados' },
  { id: 'south-finger', name: 'Hairpin da Mesa', progressStart: 0.66, progressEnd: 0.85, side: 'both', hint: 'Mesas em volta do hairpin + oásis visível ao norte' },
  { id: 'final-sunset', name: 'Reta Final do Pôr do Sol', progressStart: 0.86, progressEnd: 0.985, side: 'left', hint: 'Reta final ~335 m — sol poente, cactus altos, pórtico ao fundo' },
];
