import { DynamicTexture, Scene, Texture } from '@babylonjs/core';
import type { GantryTelemetryState } from './worldMap';
import pbrSkidmarkAlbedoUrl from '../../assets/images/pbr_skidmark_albedo_1798389831350.jpg?url';
import pbrWaterAlbedoUrl from '../../assets/images/pbr_water_albedo_1798390108731.jpg?url';
import pbrWaterNormalUrl from '../../assets/images/pbr_water_normal_1798390108338.jpg?url';
import pbrRubberTireNormalUrl from '../../assets/images/pbr_rubber_tire_normal_1798390207295.jpg?url';
import pbrWoodPlanksAlbedoUrl from '../../assets/images/pbr_wood_planks_albedo_1798390208923.jpg?url';

type Ctx = CanvasRenderingContext2D;

function loadImageUrl(url: string, onLoad: (img: HTMLImageElement) => void): void {
  if (typeof Image === 'undefined') return;
  const img = new Image();
  img.decoding = 'async';
  img.onload = () => onLoad(img);
  img.src = url;
}

function makeTileableHeightField(size: number, seed: number, octaves: number): Float32Array {
  const rng = mulberry32(seed);
  const out = new Float32Array(size * size);
  for (let o = 0; o < octaves; o++) {
    const grid = 4 << o;
    const amp = Math.pow(0.5, o);
    const coarse = new Float32Array(grid * grid);
    for (let i = 0; i < coarse.length; i++) coarse[i] = rng();
    for (let y = 0; y < size; y++) {
      const gy = (y / size) * grid;
      const y0 = Math.floor(gy) % grid;
      const y1 = (y0 + 1) % grid;
      const fy = gy - Math.floor(gy);
      const sy = fy * fy * (3 - 2 * fy);
      for (let x = 0; x < size; x++) {
        const gx = (x / size) * grid;
        const x0 = Math.floor(gx) % grid;
        const x1 = (x0 + 1) % grid;
        const fx = gx - Math.floor(gx);
        const sx = fx * fx * (3 - 2 * fx);
        const v00 = coarse[y0 * grid + x0];
        const v10 = coarse[y0 * grid + x1];
        const v01 = coarse[y1 * grid + x0];
        const v11 = coarse[y1 * grid + x1];
        const vx0 = v00 + (v10 - v00) * sx;
        const vx1 = v01 + (v11 - v01) * sx;
        out[y * size + x] += (vx0 + (vx1 - vx0) * sy) * amp;
      }
    }
  }
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < out.length; i++) {
    if (out[i] < min) min = out[i];
    if (out[i] > max) max = out[i];
  }
  const span = Math.max(1e-5, max - min);
  for (let i = 0; i < out.length; i++) out[i] = (out[i] - min) / span;
  return out;
}

function createProceduralAlbedo(
  name: string,
  scene: Scene,
  maxAniso: number,
  uScale: number,
  vScale: number,
  seed: number,
  baseRgb: readonly [number, number, number],
  darkRgb: readonly [number, number, number],
  lightRgb: readonly [number, number, number],
  size = 256,
  grainAmp = 0.08,
  streakY = false,
): Texture {
  const tex = new DynamicTexture(name, { width: size, height: size }, scene, true);
  const ctx = tex.getContext() as unknown as Ctx;
  const imgData = ctx.createImageData(size, size);
  const data = imgData.data;
  const field = makeTileableHeightField(size, seed, 5);
  const rng = mulberry32(seed ^ 0x9e3779b9);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      let h = field[idx];
      if (streakY) {
        const colIdx = ((y * 0.25) | 0) % size;
        h = h * 0.55 + field[colIdx * size + x] * 0.45;
      }
      const grain = (rng() - 0.5) * grainAmp;
      const t = Math.max(0, Math.min(1, h + grain));
      let r: number;
      let g: number;
      let b: number;
      if (t < 0.5) {
        const k = t * 2;
        r = darkRgb[0] + (baseRgb[0] - darkRgb[0]) * k;
        g = darkRgb[1] + (baseRgb[1] - darkRgb[1]) * k;
        b = darkRgb[2] + (baseRgb[2] - darkRgb[2]) * k;
      } else {
        const k = (t - 0.5) * 2;
        r = baseRgb[0] + (lightRgb[0] - baseRgb[0]) * k;
        g = baseRgb[1] + (lightRgb[1] - baseRgb[1]) * k;
        b = baseRgb[2] + (lightRgb[2] - baseRgb[2]) * k;
      }
      const p = idx * 4;
      data[p] = Math.max(0, Math.min(255, Math.round(r)));
      data[p + 1] = Math.max(0, Math.min(255, Math.round(g)));
      data[p + 2] = Math.max(0, Math.min(255, Math.round(b)));
      data[p + 3] = 255;
    }
  }
  ctx.putImageData(imgData, 0, 0);
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = uScale;
  tex.vScale = vScale;
  tex.anisotropicFilteringLevel = Math.max(1, Math.min(8, maxAniso));
  tex.update(true);
  return tex;
}

function createProceduralNormal(
  name: string,
  scene: Scene,
  maxAniso: number,
  uScale: number,
  vScale: number,
  level: number,
  seed: number,
  strength = 2.6,
  size = 256,
  anisoX = 1.0,
): Texture {
  const tex = new DynamicTexture(name, { width: size, height: size }, scene, true);
  const ctx = tex.getContext() as unknown as Ctx;
  const imgData = ctx.createImageData(size, size);
  const data = imgData.data;
  const field = makeTileableHeightField(size, seed, 5);

  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const dx = (field[y * size + xp] - field[y * size + xm]) * strength * anisoX;
      const dy = (field[yp * size + x] - field[ym * size + x]) * strength;
      const invLen = 1 / Math.hypot(-dx, -dy, 1);
      const nx = -dx * invLen;
      const ny = -dy * invLen;
      const nz = invLen;
      const p = (y * size + x) * 4;
      data[p] = Math.round((nx * 0.5 + 0.5) * 255);
      data[p + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[p + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[p + 3] = 255;
    }
  }
  ctx.putImageData(imgData, 0, 0);
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = uScale;
  tex.vScale = vScale;
  tex.level = level;
  tex.anisotropicFilteringLevel = Math.max(1, Math.min(8, maxAniso));
  tex.update(true);
  return tex;
}

export function createAsphaltNormalTexture(scene: Scene, maxAniso: number): Texture {
  return createProceduralNormal('pbrAsphaltNormal', scene, maxAniso, 2, 2, 0.68, 0x10101, 2.2);
}

interface PairedGroundData {
  albedoCanvas: HTMLCanvasElement;
  height: Float32Array;
  size: number;
}

const grassPairCache = new WeakMap<Scene, PairedGroundData>();
const gravelPairCache = new WeakMap<Scene, PairedGroundData>();

function buildSeamlessNormalFromHeight(
  name: string,
  scene: Scene,
  maxAniso: number,
  uScale: number,
  vScale: number,
  level: number,
  height: Float32Array,
  size: number,
  strength: number,
): Texture {
  const tex = new DynamicTexture(name, { width: size, height: size }, scene, true);
  const ctx = tex.getContext() as unknown as Ctx;
  const imgData = ctx.createImageData(size, size);
  const data = imgData.data;

  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    const row = y * size;
    const rowM = ym * size;
    const rowP = yp * size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const dx = (height[row + xp] - height[row + xm]) * strength;
      const dy = (height[rowP + x] - height[rowM + x]) * strength;
      const invLen = 1 / Math.hypot(-dx, -dy, 1);
      const p = (row + x) * 4;
      data[p] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      data[p + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      data[p + 2] = Math.round((invLen * 0.5 + 0.5) * 255);
      data[p + 3] = 255;
    }
  }
  ctx.putImageData(imgData, 0, 0);
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = uScale;
  tex.vScale = vScale;
  tex.level = level;
  tex.anisotropicFilteringLevel = Math.max(1, Math.min(8, maxAniso));
  tex.update(true);
  return tex;
}

function getOrBuildGrassPair(scene: Scene): PairedGroundData {
  const existing = grassPairCache.get(scene);
  if (existing) return existing;

  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const imgData = ctx.createImageData(size, size);
  const data = imgData.data;

  // Soft balanced macro patches so aerial/overview camera sees natural lush meadow variation without tiling grid
  const macro = makeTileableHeightField(size, 0x31a551, 4);
  const fine = makeTileableHeightField(size, 0x77b829, 6);
  const height = new Float32Array(size * size);
  const rng = mulberry32(0x4f92a317);

  // Rich, fresh, sunlit coastal lawn palette (never muddy olive or neon)
  const deepRgb = [46, 94, 34];   // shadowed lush turf
  const midRgb = [74, 132, 48];   // dominant fresh racetrack green
  const sunRgb = [108, 162, 62];  // sunlit healthy lawn blades

  for (let i = 0; i < size * size; i++) {
    const m = macro[i];
    const f = fine[i];
    const t = Math.max(0, Math.min(1, m * 0.56 + f * 0.34 + (rng() - 0.5) * 0.1));
    height[i] = f * 0.45 + m * 0.15;

    let r: number;
    let g: number;
    let b: number;
    if (t < 0.5) {
      const k = t * 2;
      r = deepRgb[0] + (midRgb[0] - deepRgb[0]) * k;
      g = deepRgb[1] + (midRgb[1] - deepRgb[1]) * k;
      b = deepRgb[2] + (midRgb[2] - deepRgb[2]) * k;
    } else {
      const k = (t - 0.5) * 2;
      r = midRgb[0] + (sunRgb[0] - midRgb[0]) * k;
      g = midRgb[1] + (sunRgb[1] - midRgb[1]) * k;
      b = midRgb[2] + (sunRgb[2] - midRgb[2]) * k;
    }

    const p = i * 4;
    data[p] = Math.max(0, Math.min(255, Math.round(r)));
    data[p + 1] = Math.max(0, Math.min(255, Math.round(g)));
    data[p + 2] = Math.max(0, Math.min(255, Math.round(b)));
    data[p + 3] = 255;
  }
  ctx.putImageData(imgData, 0, 0);

  // Subtle mowed-turf organic shading tufts (soft radial clusters wrapped seamlessly)
  for (let i = 0; i < 360; i++) {
    const cx = rng() * size;
    const cy = rng() * size;
    const rad = 10 + rng() * 24;
    const isLight = rng() > 0.48;
    const alpha = 0.045 + rng() * 0.055;
    const col = isLight ? `rgba(132,182,76,${alpha.toFixed(3)})` : `rgba(34,68,26,${alpha.toFixed(3)})`;
    for (const oy of [0, -size, size]) {
      if (cy + oy < -rad || cy + oy > size + rad) continue;
      for (const ox of [0, -size, size]) {
        if (cx + ox < -rad || cx + ox > size + rad) continue;
        const g = ctx.createRadialGradient(cx + ox, cy + oy, 0, cx + ox, cy + oy, rad);
        g.addColorStop(0, col);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx + ox, cy + oy, rad, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Crisp wrapped grass blades & small tufts stamped into both albedo and heightmap
  ctx.lineCap = 'round';
  const bladeCount = 8200;
  for (let i = 0; i < bladeCount; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const len = 4.5 + rng() * 8.5;
    const ang = rng() * Math.PI * 2;
    const bend = (rng() - 0.5) * 4.5;
    const dx = Math.cos(ang) * len;
    const dy = Math.sin(ang) * len;
    const nx = -Math.sin(ang) * bend;
    const ny = Math.cos(ang) * bend;
    const mx = x + dx * 0.5 + nx;
    const my = y + dy * 0.5 + ny;
    const ex = x + dx;
    const ey = y + dy;

    const shade = rng();
    const lw = 0.8 + rng() * 1.1;
    let bladeH = 0.5;
    if (shade < 0.3) {
      ctx.strokeStyle = `rgba(36,76,26,${(0.38 + rng() * 0.24).toFixed(2)})`;
      bladeH = -0.14;
    } else if (shade < 0.72) {
      ctx.strokeStyle = `rgba(76,136,48,${(0.34 + rng() * 0.26).toFixed(2)})`;
      bladeH = 0.14;
    } else if (shade < 0.94) {
      ctx.strokeStyle = `rgba(116,174,66,${(0.36 + rng() * 0.26).toFixed(2)})`;
      bladeH = 0.24;
    } else {
      // Sparse crisp sunlit tip highlights
      ctx.strokeStyle = `rgba(146,192,86,${(0.30 + rng() * 0.2).toFixed(2)})`;
      bladeH = 0.3;
    }

    ctx.lineWidth = lw;
    const xs = x < 16 ? [0, size] : x > size - 16 ? [0, -size] : [0];
    const ys = y < 16 ? [0, size] : y > size - 16 ? [0, -size] : [0];
    for (const ox of xs) {
      for (const oy of ys) {
        ctx.beginPath();
        ctx.moveTo(x + ox, y + oy);
        ctx.quadraticCurveTo(mx + ox, my + oy, ex + ox, ey + oy);
        ctx.stroke();
      }
    }

    // Stamp directional blade relief into heightfield for crisp sun glancing
    const steps = 4;
    for (let s = 0; s <= steps; s++) {
      const u = s / steps;
      const iu = 1 - u;
      const px = ((Math.round(iu * iu * x + 2 * iu * u * mx + u * u * ex) % size) + size) % size;
      const py = ((Math.round(iu * iu * y + 2 * iu * u * my + u * u * ey) % size) + size) % size;
      const idx = py * size + px;
      height[idx] = Math.max(0, Math.min(1, height[idx] + bladeH * (0.4 + 0.6 * u)));
    }
  }

  const pair: PairedGroundData = { albedoCanvas: canvas, height, size };
  grassPairCache.set(scene, pair);
  return pair;
}

function getOrBuildGravelPair(scene: Scene): PairedGroundData {
  const existing = gravelPairCache.get(scene);
  if (existing) return existing;

  const size = 512;
  const grid = 24; // 576 angular crushed granite/limestone stones per tile (~10-20 cm each in world space)
  const rng = mulberry32(0x9b4172d5);

  const ptX = new Float32Array(grid * grid);
  const ptY = new Float32Array(grid * grid);
  const stoneColorR = new Float32Array(grid * grid);
  const stoneColorG = new Float32Array(grid * grid);
  const stoneColorB = new Float32Array(grid * grid);
  const stoneHeight = new Float32Array(grid * grid);
  const stoneTiltX = new Float32Array(grid * grid);
  const stoneTiltY = new Float32Array(grid * grid);

  // Clean crushed granite / limestone brita palette (neutral cool-light stone, zero muddy brown)
  const palette: ReadonlyArray<readonly [number, number, number]> = [
    [178, 182, 186], // light cool granite
    [156, 160, 165], // mid neutral granite
    [136, 141, 148], // slate grey brita
    [118, 123, 130], // dark basaltic stone
    [194, 195, 191], // pale quartz/limestone chip
    [166, 164, 158], // subtle warm limestone accent
    [144, 149, 156], // cool blue-grey granite
  ];

  for (let cy = 0; cy < grid; cy++) {
    for (let cx = 0; cx < grid; cx++) {
      const ci = cy * grid + cx;
      ptX[ci] = cx + 0.14 + rng() * 0.72;
      ptY[ci] = cy + 0.14 + rng() * 0.72;
      const base = palette[Math.floor(rng() * palette.length)];
      const bright = 0.88 + rng() * 0.22;
      stoneColorR[ci] = Math.min(240, base[0] * bright);
      stoneColorG[ci] = Math.min(240, base[1] * bright);
      stoneColorB[ci] = Math.min(240, base[2] * bright);
      stoneHeight[ci] = 0.62 + rng() * 0.34;
      stoneTiltX[ci] = (rng() - 0.5) * 0.38;
      stoneTiltY[ci] = (rng() - 0.5) * 0.38;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const imgData = ctx.createImageData(size, size);
  const data = imgData.data;
  const height = new Float32Array(size * size);
  const gritField = makeTileableHeightField(size, 0x2277bb, 4);

  const cellScale = grid / size;
  // Crevice bed between crushed stones (deep cool slate shadow)
  const bedR = 64;
  const bedG = 68;
  const bedB = 74;

  for (let y = 0; y < size; y++) {
    const gy = y * cellScale;
    const baseCy = Math.floor(gy);
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const gx = x * cellScale;
      const baseCx = Math.floor(gx);

      let d1 = 1e9;
      let d2 = 1e9;
      let bestCi = 0;
      let bestDx = 0;
      let bestDy = 0;

      for (let oy = -1; oy <= 1; oy++) {
        const ncy = (baseCy + oy + grid) % grid;
        for (let ox = -1; ox <= 1; ox++) {
          const ncx = (baseCx + ox + grid) % grid;
          const ci = ncy * grid + ncx;
          let sx = ptX[ci];
          let sy = ptY[ci];
          if (baseCx + ox < 0) sx -= grid;
          else if (baseCx + ox >= grid) sx += grid;
          if (baseCy + oy < 0) sy -= grid;
          else if (baseCy + oy >= grid) sy += grid;

          const dx = gx - sx;
          const dy = gy - sy;
          const dist = Math.hypot(dx, dy);
          if (dist < d1) {
            d2 = d1;
            d1 = dist;
            bestCi = ci;
            bestDx = dx;
            bestDy = dy;
          } else if (dist < d2) {
            d2 = dist;
          }
        }
      }

      // Angular beveled stone height from Voronoi edge distance (flat tilted facets, not round domes)
      const edge = d2 - d1;
      const bevel = Math.min(1, Math.max(0, (edge - 0.045) / 0.16));
      const smoothBevel = bevel * bevel * (3 - 2 * bevel);
      const micro = (gritField[row + x] - 0.5) * 0.14;
      const facetTilt = bestDx * stoneTiltX[bestCi] + bestDy * stoneTiltY[bestCi];
      const h = smoothBevel * Math.max(0.25, stoneHeight[bestCi] + facetTilt * 0.45 + micro * 0.5);
      height[row + x] = Math.max(0, Math.min(1, h));

      // Crisp crevice AO + subtle stone top highlight + mineral grain
      const ao = 0.42 + smoothBevel * 0.58;
      const topLight = 1 + facetTilt * 0.34 + micro * 0.55;
      const stoneBlend = Math.min(1, Math.max(0, (edge - 0.035) / 0.085));
      const grain = (rng() - 0.5) * 14;

      const sr = stoneColorR[bestCi] * topLight * ao + grain;
      const sg = stoneColorG[bestCi] * topLight * ao + grain;
      const sb = stoneColorB[bestCi] * topLight * ao + grain;

      const p = (row + x) * 4;
      data[p] = Math.max(0, Math.min(255, Math.round(bedR + (sr - bedR) * stoneBlend)));
      data[p + 1] = Math.max(0, Math.min(255, Math.round(bedG + (sg - bedG) * stoneBlend)));
      data[p + 2] = Math.max(0, Math.min(255, Math.round(bedB + (sb - bedB) * stoneBlend)));
      data[p + 3] = 255;
    }
  }
  ctx.putImageData(imgData, 0, 0);

  // Secondary pass: crisp tiny angular gravel chips & dark grit specks along stone gaps (seamlessly wrapped)
  const chipCount = 1900;
  for (let i = 0; i < chipCount; i++) {
    const cx = rng() * size;
    const cy = rng() * size;
    const r = 1.6 + rng() * 3.6;
    const sides = 4 + Math.floor(rng() * 3);
    const rot = rng() * Math.PI * 2;
    const pick = rng();
    let col: string;
    let hBump = 0.14;
    if (pick < 0.24) {
      col = `rgba(54,58,64,${(0.55 + rng() * 0.3).toFixed(2)})`;
      hBump = -0.18;
    } else if (pick < 0.6) {
      const v = 122 + Math.floor(rng() * 34);
      col = `rgba(${v},${v + 2},${v + 5},${(0.65 + rng() * 0.28).toFixed(2)})`;
      hBump = 0.14;
    } else if (pick < 0.88) {
      const v = 166 + Math.floor(rng() * 32);
      col = `rgba(${v},${v + 1},${v + 2},${(0.62 + rng() * 0.3).toFixed(2)})`;
      hBump = 0.22;
    } else {
      col = `rgba(208,208,203,${(0.58 + rng() * 0.28).toFixed(2)})`;
      hBump = 0.26;
    }
    ctx.fillStyle = col;
    const xs = cx < 8 ? [0, size] : cx > size - 8 ? [0, -size] : [0];
    const ys = cy < 8 ? [0, size] : cy > size - 8 ? [0, -size] : [0];
    for (const ox of xs) {
      for (const oy of ys) {
        ctx.beginPath();
        for (let k = 0; k < sides; k++) {
          const a = rot + (k / sides) * Math.PI * 2;
          const rr = r * (0.62 + (((k * 29 + i * 17) % 10) / 22));
          const vx = cx + ox + Math.cos(a) * rr;
          const vy = cy + oy + Math.sin(a) * rr;
          if (k === 0) ctx.moveTo(vx, vy);
          else ctx.lineTo(vx, vy);
        }
        ctx.closePath();
        ctx.fill();
      }
    }
    const ir = Math.max(1, Math.round(r * 0.8));
    for (let dy = -ir; dy <= ir; dy++) {
      const py = ((Math.round(cy + dy) % size) + size) % size;
      for (let dx = -ir; dx <= ir; dx++) {
        if (dx * dx + dy * dy > ir * ir) continue;
        const px = ((Math.round(cx + dx) % size) + size) % size;
        const idx = py * size + px;
        height[idx] = Math.max(0, Math.min(1, height[idx] + hBump * 0.55));
      }
    }
  }

  const pair: PairedGroundData = { albedoCanvas: canvas, height, size };
  gravelPairCache.set(scene, pair);
  return pair;
}

export function createPbrGravelTexture(scene: Scene, maxAniso: number): Texture {
  const pair = getOrBuildGravelPair(scene);
  const tex = new DynamicTexture('pbrGravelAlbedo', { width: pair.size, height: pair.size }, scene, true);
  const ctx = tex.getContext() as unknown as Ctx;
  ctx.drawImage(pair.albedoCanvas, 0, 0);
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  // ~5.25 m × 5.23 m per tile on the 1260×1360 m world (crisp ~10-20 cm crushed granite stones)
  tex.uScale = 240;
  tex.vScale = 260;
  tex.anisotropicFilteringLevel = Math.max(1, Math.min(8, maxAniso));
  tex.update(true);
  return tex;
}

export function createPbrGrassTexture(scene: Scene, maxAniso: number): Texture {
  const pair = getOrBuildGrassPair(scene);
  const tex = new DynamicTexture('pbrGrassAlbedo', { width: pair.size, height: pair.size }, scene, true);
  const ctx = tex.getContext() as unknown as Ctx;
  ctx.drawImage(pair.albedoCanvas, 0, 0);
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  // ~11.2 m × 11.2 m per tile on the 1260×1360 m world (crisp grass blades up close, smooth from above)
  tex.uScale = 112;
  tex.vScale = 121;
  tex.anisotropicFilteringLevel = Math.max(1, Math.min(8, maxAniso));
  tex.update(true);
  return tex;
}

export function createPbrConcreteTexture(scene: Scene, maxAniso: number): Texture {
  return createProceduralAlbedo('pbrConcreteAlbedo', scene, maxAniso, 1.5, 1.5, 0x40404, [138, 142, 148], [108, 112, 118], [166, 170, 176], 256, 0.08);
}

export function createPbrDesertSandTexture(scene: Scene, maxAniso: number): Texture {
  return createProceduralAlbedo('pbrDesertSandAlbedo', scene, maxAniso, 62, 66, 0x50505, [186, 148, 108], [152, 116, 80], [212, 178, 138], 256, 0.07);
}

export function createPbrAlpineSnowTexture(scene: Scene, maxAniso: number): Texture {
  return createProceduralAlbedo('pbrAlpineSnowAlbedo', scene, maxAniso, 56, 60, 0x60606, [214, 224, 236], [180, 196, 214], [232, 238, 246], 256, 0.05);
}

export function createPbrFrozenIceTexture(scene: Scene, maxAniso: number): Texture {
  return createProceduralAlbedo('pbrFrozenIceAlbedo', scene, maxAniso, 2.5, 2.5, 0x70707, [156, 196, 224], [108, 156, 194], [204, 226, 242], 256, 0.04);
}

export function createPbrWaterTexture(scene: Scene, maxAniso: number): Texture {
  const tex = new Texture(pbrWaterAlbedoUrl, scene, false, false, Texture.TRILINEAR_SAMPLINGMODE);
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = 10;
  tex.vScale = 7;
  tex.anisotropicFilteringLevel = Math.max(1, Math.min(8, maxAniso));
  return tex;
}

export function createPbrWaterNormalTexture(scene: Scene, maxAniso: number): Texture {
  const tex = new Texture(pbrWaterNormalUrl, scene, false, false, Texture.TRILINEAR_SAMPLINGMODE);
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = 12;
  tex.vScale = 9;
  tex.level = 0.55;
  tex.anisotropicFilteringLevel = Math.max(1, Math.min(8, maxAniso));
  return tex;
}

export function createPbrBarkTexture(scene: Scene, maxAniso: number): Texture {
  return createProceduralAlbedo('pbrBarkAlbedo', scene, maxAniso, 1, 2, 0x80808, [96, 72, 54], [58, 42, 30], [128, 100, 78], 256, 0.14, true);
}

export function createPbrConcreteNormalTexture(scene: Scene, maxAniso: number): Texture {
  return createProceduralNormal('pbrConcreteNormal', scene, maxAniso, 1.5, 1.5, 0.58, 0x90909, 2.0);
}

export function createPbrGravelNormalTexture(scene: Scene, maxAniso: number): Texture {
  const pair = getOrBuildGravelPair(scene);
  return buildSeamlessNormalFromHeight(
    'pbrGravelNormal',
    scene,
    maxAniso,
    240,
    260,
    0.88,
    pair.height,
    pair.size,
    3.6,
  );
}

export function createPbrBrushedMetalTexture(scene: Scene, maxAniso: number): Texture {
  return createProceduralAlbedo('pbrBrushedMetalAlbedo', scene, maxAniso, 2, 2, 0xb0b0b, [164, 170, 178], [134, 140, 148], [194, 200, 208], 256, 0.05, true);
}

export function createPbrBrushedMetalNormalTexture(scene: Scene, maxAniso: number): Texture {
  return createProceduralNormal('pbrBrushedMetalNormal', scene, maxAniso, 2, 2, 0.35, 0xc0c0c, 1.4, 256, 0.35);
}

export function createPbrRubberTireNormalTexture(scene: Scene, maxAniso: number): Texture {
  const tex = new Texture(pbrRubberTireNormalUrl, scene, false, false, Texture.TRILINEAR_SAMPLINGMODE);
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = 3;
  tex.vScale = 1;
  tex.level = 0.85;
  tex.anisotropicFilteringLevel = Math.max(1, Math.min(8, maxAniso));
  return tex;
}

export function createPbrWoodPlanksTexture(scene: Scene, maxAniso: number): Texture {
  const tex = new Texture(pbrWoodPlanksAlbedoUrl, scene, false, false, Texture.TRILINEAR_SAMPLINGMODE);
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = 3;
  tex.vScale = 2;
  tex.anisotropicFilteringLevel = Math.max(1, Math.min(8, maxAniso));
  return tex;
}

export function createPbrGrassNormalTexture(scene: Scene, maxAniso: number): Texture {
  const pair = getOrBuildGrassPair(scene);
  return buildSeamlessNormalFromHeight(
    'pbrGrassNormal',
    scene,
    maxAniso,
    112,
    121,
    0.62,
    pair.height,
    pair.size,
    3.0,
  );
}

export function createPbrDesertSandNormalTexture(scene: Scene, maxAniso: number): Texture {
  return createProceduralNormal('pbrDesertSandNormal', scene, maxAniso, 62, 66, 0xe0e0e, 1.8);
}

export function createPbrAlpineSnowNormalTexture(scene: Scene, maxAniso: number): Texture {
  return createProceduralNormal('pbrAlpineSnowNormal', scene, maxAniso, 56, 60, 0xf0f0f, 1.5);
}

export function createPbrCurbNormalTexture(scene: Scene, maxAniso: number): Texture {
  return createProceduralNormal('pbrCurbNormal', scene, maxAniso, 1, 1, 0.65, 0x12121, 2.2);
}

export function createPbrFrozenIceNormalTexture(scene: Scene, maxAniso: number): Texture {
  return createProceduralNormal('pbrFrozenIceNormal', scene, maxAniso, 2.5, 2.5, 0.42, 0x13131, 1.9);
}

const DISPLAY_FONT = '"Lato", "Arial Black", "Impact", "DejaVu Sans", "Liberation Sans", sans-serif';
const MONO_FONT = '"DejaVu Sans Mono", "SFMono-Regular", Consolas, monospace';

/** PRNG determinístico (mulberry32) para texturas procedurais estáveis entre reloads. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function parseHex(color: string): [number, number, number] {
  let h = color.trim().replace('#', '');
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const n = Number.parseInt(h, 16);
  if (!Number.isFinite(n)) return [128, 128, 128];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbStr(r: number, g: number, b: number, a = 1): string {
  const cr = Math.max(0, Math.min(255, Math.round(r)));
  const cg = Math.max(0, Math.min(255, Math.round(g)));
  const cb = Math.max(0, Math.min(255, Math.round(b)));
  if (a >= 1) return `rgb(${cr},${cg},${cb})`;
  return `rgba(${cr},${cg},${cb},${Math.max(0, Math.min(1, a))})`;
}

/** f > 0 clareia em direção ao branco; f < 0 escurece em direção ao preto. */
function shadeHex(hex: string, f: number): string {
  const [r, g, b] = parseHex(hex);
  if (f >= 0) {
    return rgbStr(r + (255 - r) * f, g + (255 - g) * f, b + (255 - b) * f);
  }
  const k = 1 + f;
  return rgbStr(r * k, g * k, b * k);
}

function applyLetterSpacing(ctx: Ctx, px: number): void {
  const c = ctx as unknown as { letterSpacing?: string };
  if ('letterSpacing' in c) c.letterSpacing = px > 0 ? `${px}px` : '0px';
}

interface FitTextOptions {
  weight?: number;
  italic?: boolean;
  family?: string;
  spacing?: number;
  fill?: string | CanvasGradient;
  shadow?: boolean;
  stroke?: string;
  strokeWidth?: number;
}

/**
 * Desenha texto centralizado com auto-ajuste de fonte para caber em maxWidth.
 * Retorna o tamanho final da fonte usado.
 */
function drawFittedText(
  ctx: Ctx,
  text: string,
  cx: number,
  baselineY: number,
  baseSize: number,
  maxWidth: number,
  opts: FitTextOptions = {},
): number {
  const family = opts.family ?? DISPLAY_FONT;
  const weight = opts.weight ?? 900;
  const italic = opts.italic ? 'italic ' : '';
  const spacing = opts.spacing ?? 0;
  let size = baseSize;
  for (;;) {
    ctx.font = `${italic}${weight} ${size}px ${family}`;
    applyLetterSpacing(ctx, spacing);
    if (ctx.measureText(text).width <= maxWidth || size <= 12) break;
    size -= 2;
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.save();
  if (opts.shadow !== false) {
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = Math.max(2, size * 0.08);
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = Math.max(1, size * 0.045);
  }
  if (opts.stroke) {
    ctx.lineJoin = 'round';
    ctx.lineWidth = opts.strokeWidth ?? Math.max(1.5, size * 0.06);
    ctx.strokeStyle = opts.stroke;
    ctx.strokeText(text, cx, baselineY);
  }
  ctx.fillStyle = opts.fill ?? '#f8fafc';
  ctx.fillText(text, cx, baselineY);
  ctx.restore();
  applyLetterSpacing(ctx, 0);
  return size;
}

function roundRectPath(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function drawRivet(ctx: Ctx, x: number, y: number, r: number): void {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.12, x, y, r);
  g.addColorStop(0, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.35, 'rgba(196,206,220,0.96)');
  g.addColorStop(0.82, 'rgba(86,98,116,0.96)');
  g.addColorStop(1, 'rgba(28,34,46,0.96)');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.lineWidth = Math.max(1, r * 0.26);
  ctx.strokeStyle = 'rgba(6,10,18,0.78)';
  ctx.stroke();
  ctx.restore();
}

/** Adiciona poeira/sujeira sutil e uniforme sobre uma região (pintada por cima). */
function scatterGrime(
  ctx: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  count: number,
  rng: () => number,
  alphaMin = 0.02,
  alphaMax = 0.07,
): void {
  for (let i = 0; i < count; i++) {
    const px = x + rng() * w;
    const py = y + rng() * h;
    const s = 1 + Math.floor(rng() * 3);
    const dark = rng() > 0.45;
    const a = alphaMin + rng() * (alphaMax - alphaMin);
    ctx.fillStyle = dark ? `rgba(8,10,14,${a})` : `rgba(255,255,255,${a * 0.8})`;
    ctx.fillRect(px, py, s, s);
  }
}

export function createPineBarkTextures(scene: Scene, maxAniso: number): { albedo: DynamicTexture; bump: DynamicTexture } {
  const size = 512;
  const albedo = new DynamicTexture('pineBarkTex', { width: size, height: size }, scene, true);
  const bump = new DynamicTexture('pineBarkBumpTex', { width: size, height: size }, scene, true);
  const aCtx = albedo.getContext() as unknown as Ctx;
  const bCtx = bump.getContext() as unknown as Ctx;

  // Base: fendas escuras entre as placas de casca
  aCtx.fillStyle = '#2a1a12';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = 'rgb(96, 104, 226)';
  bCtx.fillRect(0, 0, size, size);

  const rng = mulberry32(0xba4b15);

  // Colunas de placas com larguras que somam exatamente `size` (tile horizontal perfeito)
  const widths: number[] = [];
  let totalW = 0;
  while (totalW < size) {
    let w = 26 + Math.floor(rng() * 34);
    if (totalW + w > size - 16) w = size - totalW;
    widths.push(w);
    totalW += w;
  }

  interface BarkPlate {
    x: number;
    y: number;
    w: number;
    h: number;
    tone: number;
    skewTop: number;
    skewBottom: number;
  }
  const plates: BarkPlate[] = [];
  let colX = 0;
  for (const w of widths) {
    let y = -Math.floor(rng() * 60);
    while (y < size) {
      let h = 82 + Math.floor(rng() * 150);
      if (y < 0) h = Math.min(h, 70);
      if (y + h > size - 24) h = size - y;
      plates.push({
        x: colX,
        y,
        w,
        h,
        tone: rng(),
        skewTop: (rng() - 0.5) * 10,
        skewBottom: (rng() - 0.5) * 10,
      });
      y += h;
    }
    colX += w;
  }
  // Linha extra na coluna: replica a primeira placa de quem cruza a borda (tile vertical)
  const extra: BarkPlate[] = [];
  for (const p of plates) {
    if (p.y < 0) extra.push({ ...p, y: p.y + size });
    if (p.y + p.h > size) extra.push({ ...p, y: p.y - size });
  }
  plates.push(...extra);

  // Albedo: placas de casca alongadas, com fissuras verticais, gradiente e fibras
  for (const p of plates) {
    const gapX = 3.4;
    const gapY = 1.8;
    const x0 = p.x + gapX;
    const x1 = p.x + p.w - gapX;
    const y0 = p.y + gapY;
    const y1 = p.y + p.h - gapY;
    if (y1 <= 0 || y0 >= size) continue;
    const topSk = p.skewTop;
    const botSk = p.skewBottom;

    const base = 44 + p.tone * 50;
    const r0 = base + 26;
    const g0 = base * 0.68 + 15;
    const b0 = base * 0.44 + 9;
    const grad = aCtx.createLinearGradient(0, y0, 0, y1);
    grad.addColorStop(0, rgbStr(r0 + 18, g0 + 15, b0 + 10));
    grad.addColorStop(0.35, rgbStr(r0, g0, b0));
    grad.addColorStop(1, rgbStr(r0 * 0.62, g0 * 0.62, b0 * 0.62));
    const midY = (y0 + y1) * 0.5;
    // borda lateral irregular (serrilhada) para parecer casca, não tábua
    const jL0 = (rng() - 0.5) * 3.5;
    const jL1 = (rng() - 0.5) * 3.5;
    const jR0 = (rng() - 0.5) * 3.5;
    const jR1 = (rng() - 0.5) * 3.5;
    aCtx.beginPath();
    aCtx.moveTo(x0 + topSk, y0);
    aCtx.quadraticCurveTo((x0 + x1) * 0.5 + (rng() - 0.5) * 6, y0 - 2 + (rng() - 0.5) * 4, x1 + topSk * 0.7, y0 + 1);
    aCtx.lineTo(x1 + jR0, midY - p.h * 0.14);
    aCtx.lineTo(x1 + jR1 - 1.5, midY + p.h * 0.16);
    aCtx.lineTo(x1 + botSk, y1 - 1);
    aCtx.quadraticCurveTo((x0 + x1) * 0.5, y1 + 2, x0 + botSk * 0.6, y1);
    aCtx.lineTo(x0 + jL1 + 2, midY + p.h * 0.18);
    aCtx.lineTo(x0 + jL0 + 1, midY - p.h * 0.12);
    aCtx.closePath();
    aCtx.fillStyle = grad;
    aCtx.fill();

    // Realce na borda esquerda (luz do sol) e sombra na direita
    aCtx.beginPath();
    aCtx.moveTo(x0 + topSk + 1.5, Math.max(0, y0 + 3));
    aCtx.lineTo(x0 + jL0 + 2, midY - p.h * 0.1);
    aCtx.lineTo(x0 + botSk * 0.6 + 2, Math.min(size, y1 - 3));
    aCtx.strokeStyle = `rgba(236, 202, 164, ${0.14 + p.tone * 0.14})`;
    aCtx.lineWidth = 2.2;
    aCtx.stroke();
    aCtx.beginPath();
    aCtx.moveTo(x1 + topSk * 0.7 - 1.5, y0 + 4);
    aCtx.lineTo(x1 + botSk - 1.5, y1 - 3);
    aCtx.strokeStyle = 'rgba(18, 11, 7, 0.42)';
    aCtx.lineWidth = 3;
    aCtx.stroke();

    // Fissura central / sulcos longitudinais dentro da placa
    if (p.w > 34) {
      const fx = x0 + 6 + rng() * Math.max(1, x1 - x0 - 12);
      aCtx.beginPath();
      aCtx.moveTo(fx, y0 + 4);
      aCtx.quadraticCurveTo(fx + (rng() - 0.5) * 8, midY, fx + (rng() - 0.5) * 6, y1 - 4);
      aCtx.strokeStyle = `rgba(20, 12, 7, ${0.4 + rng() * 0.25})`;
      aCtx.lineWidth = 2 + rng() * 1.6;
      aCtx.stroke();
    }

    // Veios verticais (fibras) dentro da placa
    const veins = 2 + Math.floor(rng() * 3);
    for (let v = 0; v < veins; v++) {
      const vx = x0 + 4 + rng() * Math.max(1, x1 - x0 - 8);
      const vy0 = y0 + 3 + rng() * p.h * 0.2;
      const vy1 = y1 - 3 - rng() * p.h * 0.2;
      if (vy1 <= vy0) continue;
      aCtx.beginPath();
      aCtx.moveTo(vx, vy0);
      aCtx.quadraticCurveTo(vx + (rng() - 0.5) * 6, (vy0 + vy1) * 0.5, vx + (rng() - 0.5) * 5, vy1);
      aCtx.strokeStyle = rng() > 0.4
        ? `rgba(24, 14, 8, ${0.24 + rng() * 0.22})`
        : `rgba(208, 168, 124, ${0.12 + rng() * 0.14})`;
      aCtx.lineWidth = 1 + rng() * 1.4;
      aCtx.stroke();
    }
  }

  // Fissuras horizontais ocasionais entre seções (rachaduras curtas, não tijolos)
  for (let i = 0; i < 26; i++) {
    const fx = rng() * size;
    const fy = rng() * size;
    const len = 14 + rng() * 30;
    aCtx.beginPath();
    aCtx.moveTo(fx, fy);
    aCtx.lineTo(fx + len, fy + (rng() - 0.5) * 8);
    aCtx.strokeStyle = `rgba(14, 9, 6, ${0.55 + rng() * 0.3})`;
    aCtx.lineWidth = 2 + rng() * 2;
    aCtx.stroke();
  }

  // Nós / knots ocasionais (oval escuro com aro de casca, sem anel brilhante)
  for (let i = 0; i < 5; i++) {
    const kx = rng() * size;
    const ky = 50 + rng() * (size - 100);
    const kr = 7 + rng() * 7;
    for (const oy of [0, -size, size]) {
      aCtx.beginPath();
      aCtx.ellipse(kx, ky + oy, kr * 1.25, kr * 1.7, 0, 0, Math.PI * 2);
      aCtx.fillStyle = 'rgba(66, 42, 26, 0.9)';
      aCtx.fill();
      aCtx.beginPath();
      aCtx.ellipse(kx, ky + oy, kr * 0.78, kr * 1.15, 0, 0, Math.PI * 2);
      aCtx.fillStyle = 'rgba(20, 12, 8, 0.92)';
      aCtx.fill();
      aCtx.beginPath();
      aCtx.ellipse(kx - kr * 0.18, ky + oy - kr * 0.22, kr * 0.34, kr * 0.5, 0, 0, Math.PI * 2);
      aCtx.fillStyle = 'rgba(120, 82, 52, 0.55)';
      aCtx.fill();
    }
  }
  for (let i = 0; i < 9; i++) {
    const mx = rng() * size;
    const my = rng() * size;
    const mr = 14 + rng() * 26;
    const mg = aCtx.createRadialGradient(mx, my, 0, mx, my, mr);
    mg.addColorStop(0, 'rgba(104, 122, 58, 0.16)');
    mg.addColorStop(1, 'rgba(104, 122, 58, 0)');
    aCtx.fillStyle = mg;
    aCtx.fillRect(mx - mr, my - mr, mr * 2, mr * 2);
  }
  scatterGrime(aCtx, 0, 0, size, size, 2600, rng, 0.02, 0.08);

  // Bump: mesma estrutura de placas, com gradiente lateral para dar volume (R=X, G=Y, B=Z)
  for (const p of plates) {
    const gap = 2.2;
    const x0 = p.x + gap;
    const x1 = p.x + p.w - gap;
    const y0 = p.y + gap * 0.8;
    const y1 = p.y + p.h - gap * 0.8;

    const g = bCtx.createLinearGradient(x0, 0, x1, 0);
    const hi = 140 + Math.round(p.tone * 16);
    g.addColorStop(0, `rgb(${hi}, 132, 250)`);
    g.addColorStop(0.42, 'rgb(128, 130, 255)');
    g.addColorStop(1, `rgb(${hi - 44}, 124, 244)`);
    bCtx.beginPath();
    bCtx.moveTo(x0 + p.skewTop, y0);
    bCtx.lineTo(x1 + p.skewTop * 0.6, y0 + 2);
    bCtx.lineTo(x1 + p.skewBottom, y1);
    bCtx.lineTo(x0 + p.skewBottom * 0.5, y1 - 2);
    bCtx.closePath();
    bCtx.fillStyle = g;
    bCtx.fill();

    // Borda superior inclinada para cima (verde > 128) e inferior para baixo (verde < 128)
    bCtx.beginPath();
    bCtx.moveTo(x0 + p.skewTop, y0 + 1.5);
    bCtx.lineTo(x1 + p.skewTop * 0.6, y0 + 3.5);
    bCtx.strokeStyle = 'rgb(132, 176, 240)';
    bCtx.lineWidth = 3;
    bCtx.stroke();
    bCtx.beginPath();
    bCtx.moveTo(x1 + p.skewBottom, y1 - 1.5);
    bCtx.lineTo(x0 + p.skewBottom * 0.5, y1 - 3.5);
    bCtx.strokeStyle = 'rgb(124, 86, 236)';
    bCtx.lineWidth = 3;
    bCtx.stroke();
  }
  // Veios em baixo relevo no bump
  for (let i = 0; i < 150; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const len = 18 + rng() * 60;
    bCtx.fillStyle = `rgba(${110 + Math.round(rng() * 40)}, 108, 240, 0.28)`;
    bCtx.fillRect(x, y, 2 + rng() * 2, len);
    if (y + len > size) bCtx.fillRect(x, y - size, 2, len);
  }

  for (const t of [albedo, bump]) {
    t.wrapU = Texture.WRAP_ADDRESSMODE;
    t.wrapV = Texture.WRAP_ADDRESSMODE;
    t.uScale = 2;
    t.vScale = 3;
    t.anisotropicFilteringLevel = maxAniso;
    t.update(true);
  }
  return { albedo, bump };
}



interface LowPolyFacetGrid {
  cells: number;
  pts: Array<{ x: number; y: number }>;
  tris: Array<[number, number, number, number]>; // [i0, i1, i2, seed]
}

export function buildLowPolyWaterFacetGrid(cells = 10): LowPolyFacetGrid {
  const pts: Array<{ x: number; y: number }> = [];
  const stride = cells + 1;
  const jitter = (ix: number, iy: number, ch: number) => {
    const wx = ((ix % cells) + cells) % cells;
    const wy = ((iy % cells) + cells) % cells;
    const n = Math.sin(wx * 127.1 + wy * 311.7 + ch * 74.7) * 43758.5453;
    return n - Math.floor(n);
  };

  for (let iy = 0; iy <= cells; iy++) {
    for (let ix = 0; ix <= cells; ix++) {
      const jx = (jitter(ix, iy, 1) - 0.5) * 0.62;
      const jy = (jitter(ix, iy, 2) - 0.5) * 0.62;
      pts.push({
        x: (ix + jx) / cells,
        y: (iy + jy) / cells,
      });
    }
  }

  const tris: Array<[number, number, number, number]> = [];
  for (let iy = 0; iy < cells; iy++) {
    for (let ix = 0; ix < cells; ix++) {
      const a = iy * stride + ix;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      const diagFlip = jitter(ix, iy, 3) > 0.5;
      const s1 = jitter(ix, iy, 4);
      const s2 = jitter(ix, iy, 5);
      if (diagFlip) {
        tris.push([a, b, d, s1], [a, d, c, s2]);
      } else {
        tris.push([a, b, c, s1], [b, d, c, s2]);
      }
    }
  }
  return { cells, pts, tris };
}

export const SHARED_LOWPOLY_WATER_GRID = buildLowPolyWaterFacetGrid(10);

/**
 * Tileable faceted low-poly water normal map: flat planar normal tilt per triangular facet
 * so sunlight and azure sky sparkle cleanly across crisp geometric water planes.
 */
export function createWaterBumpTexture(scene: Scene, maxAniso: number): DynamicTexture {
  const size = 512;
  const tex = new DynamicTexture('waterBumpTex', { width: size, height: size }, scene, true);
  const ctx = tex.getContext() as unknown as Ctx;

  ctx.fillStyle = 'rgb(128, 128, 255)';
  ctx.fillRect(0, 0, size, size);

  const { pts, tris } = SHARED_LOWPOLY_WATER_GRID;
  for (let t = 0; t < tris.length; t++) {
    const [i0, i1, i2, seed] = tris[t];
    const p0 = pts[i0];
    const p1 = pts[i1];
    const p2 = pts[i2];

    const ang = seed * Math.PI * 2;
    const tilt = 0.24 + (seed * 17 % 1) * 0.22;
    const nx = Math.cos(ang) * tilt;
    const ny = Math.sin(ang) * tilt;
    const nz = Math.sqrt(Math.max(0.2, 1 - nx * nx - ny * ny));

    const r = Math.round((nx * 0.5 + 0.5) * 255);
    const g = Math.round((ny * 0.5 + 0.5) * 255);
    const b = Math.round((nz * 0.5 + 0.5) * 255);
    const fill = `rgb(${r}, ${g}, ${b})`;

    for (const ox of [-1, 0, 1]) {
      for (const oy of [-1, 0, 1]) {
        const minX = Math.min(p0.x, p1.x, p2.x) + ox;
        const maxX = Math.max(p0.x, p1.x, p2.x) + ox;
        const minY = Math.min(p0.y, p1.y, p2.y) + oy;
        const maxY = Math.max(p0.y, p1.y, p2.y) + oy;
        if (maxX < 0 || minX > 1 || maxY < 0 || minY > 1) continue;

        ctx.beginPath();
        ctx.moveTo((p0.x + ox) * size, (p0.y + oy) * size);
        ctx.lineTo((p1.x + ox) * size, (p1.y + oy) * size);
        ctx.lineTo((p2.x + ox) * size, (p2.y + oy) * size);
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
        // Crisp crease bevel between facets
        ctx.strokeStyle = 'rgb(142, 146, 250)';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
    }
  }

  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = 10;
  tex.vScale = 6;
  tex.anisotropicFilteringLevel = maxAniso;
  tex.update(true);
  return tex;
}

/**
 * Feathered coastal palm-frond leaf texture with alpha cutout ribs.
 * Proporção lógica 1.1 x 3.1 (mesma da folha no mundo, 8 frondes por copa).
 */
export function createPalmFrondTexture(scene: Scene, maxAniso: number): DynamicTexture {
  const texW = 256;
  const texH = 1024;
  const tex = new DynamicTexture('palmFrondTex', { width: texW, height: texH }, scene, true);
  const ctx = tex.getContext() as unknown as Ctx;
  ctx.clearRect(0, 0, texW, texH);

  const LOGICAL_H = 724; // 256 / 724 ≈ 1.1 / 3.1
  const rng = mulberry32(0xfa0d1e);
  ctx.save();
  ctx.scale(1, texH / LOGICAL_H);
  const W = texW;
  const H = LOGICAL_H;
  const baseX = W * 0.5;

  // Folíolos (desenhados primeiro; a raque cobre a base deles)
  const pairs = 38;
  for (let i = 0; i < pairs; i++) {
    const t = (i + 0.5) / pairs;
    const y = H - 6 - t * (H - 24);
    const env = Math.pow(Math.sin(Math.PI * Math.min(1, 0.05 + t * 0.98)), 0.62);
    const lenBase = W * 0.47 * env;
    const droop = 14 + t * 30;
    for (const side of [-1, 1]) {
      const l = Math.max(14, lenBase * (0.88 + rng() * 0.2) * (side < 0 ? 1 : 0.96));
      const thick = Math.max(5.5, 11.8 * (0.52 + env * 0.65));
      const rootX = baseX + side * 3;
      const tipX = rootX + side * l;
      const tipY = y - droop - rng() * 7;
      const ctrlX = rootX + side * l * 0.55;
      const ctrlY = y - droop * 0.18;

      const g = ctx.createLinearGradient(rootX, y, tipX, tipY);
      if (side < 0) {
        g.addColorStop(0, '#2c6528');
        g.addColorStop(0.45, '#428434');
        g.addColorStop(0.82, '#5c9c40');
        g.addColorStop(1, '#86b956');
      } else {
        g.addColorStop(0, '#316d2b');
        g.addColorStop(0.45, '#4a8d3a');
        g.addColorStop(0.82, '#66a648');
        g.addColorStop(1, '#93c360');
      }
      ctx.beginPath();
      ctx.moveTo(rootX, y - thick * 0.4);
      ctx.quadraticCurveTo(ctrlX, ctrlY - thick * 0.85, tipX, tipY);
      ctx.quadraticCurveTo(ctrlX + side * 7, y + thick * 0.85, rootX, y + thick * 0.95);
      ctx.closePath();
      ctx.fillStyle = g;
      ctx.fill();

      // Nervura central do folíolo
      ctx.beginPath();
      ctx.moveTo(rootX, y + thick * 0.12);
      ctx.quadraticCurveTo(ctrlX, ctrlY + thick * 0.05, tipX - side * 5, tipY + droop * 0.1);
      ctx.strokeStyle = side < 0 ? 'rgba(158, 202, 110, 0.55)' : 'rgba(178, 216, 124, 0.55)';
      ctx.lineWidth = 1.3;
      ctx.stroke();

      // Sombra na borda inferior para profundidade
      ctx.beginPath();
      ctx.moveTo(rootX + side * 2, y + thick * 0.92);
      ctx.quadraticCurveTo(ctrlX + side * 7, y + thick * 0.82, tipX, tipY);
      ctx.strokeStyle = 'rgba(16, 40, 16, 0.4)';
      ctx.lineWidth = 1.7;
      ctx.stroke();
    }
  }

  // Raque (espinha central) afilada, com gradiente e brilho
  const rg = ctx.createLinearGradient(baseX - 8, 0, baseX + 8, 0);
  rg.addColorStop(0, '#7d8d3c');
  rg.addColorStop(0.35, '#c6d574');
  rg.addColorStop(0.62, '#b9ca66');
  rg.addColorStop(1, '#687a33');
  ctx.beginPath();
  ctx.moveTo(baseX - 8.5, H);
  ctx.quadraticCurveTo(baseX - 5.5, H * 0.45, baseX - 1.5, 4);
  ctx.lineTo(baseX + 1.5, 4);
  ctx.quadraticCurveTo(baseX + 5.5, H * 0.45, baseX + 8.5, H);
  ctx.closePath();
  ctx.fillStyle = rg;
  ctx.fill();
  ctx.strokeStyle = 'rgba(28, 50, 20, 0.55)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Pequenas fibras/espinhos na raque
  for (let i = 0; i < 26; i++) {
    const t = 0.06 + rng() * 0.88;
    const y = H - t * H;
    const x = baseX + (t < 0.08 ? 0 : 0);
    ctx.beginPath();
    ctx.moveTo(x - 4, y);
    ctx.lineTo(x - 10, y - 5);
    ctx.strokeStyle = 'rgba(96, 122, 50, 0.5)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.restore();

  // Dilata apenas o RGB dos pixels sólidos para dentro das áreas transparentes,
  // evitando halos escuros/serrilhado quando os mipmaps são filtrados à distância.
  const imgData = ctx.getImageData(0, 0, texW, texH);
  const px = imgData.data;
  const totalPx = texW * texH;
  const filled = new Uint8Array(totalPx);
  for (let i = 0; i < totalPx; i++) {
    filled[i] = px[i * 4 + 3] >= 64 ? 1 : 0;
  }
  for (let pass = 0; pass < 4; pass++) {
    const newlyFilled: number[] = [];
    for (let y = 0; y < texH; y++) {
      const row = y * texW;
      for (let x = 0; x < texW; x++) {
        const idx = row + x;
        if (filled[idx]) continue;
        let rSum = 0;
        let gSum = 0;
        let bSum = 0;
        let count = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= texH) continue;
          const nRow = ny * texW;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= texW || (dx === 0 && dy === 0)) continue;
            const nIdx = nRow + nx;
            if (!filled[nIdx]) continue;
            const pOff = nIdx * 4;
            rSum += px[pOff];
            gSum += px[pOff + 1];
            bSum += px[pOff + 2];
            count++;
          }
        }
        if (count > 0) {
          const outOff = idx * 4;
          px[outOff] = (rSum / count) | 0;
          px[outOff + 1] = (gSum / count) | 0;
          px[outOff + 2] = (bSum / count) | 0;
          newlyFilled.push(idx);
        }
      }
    }
    if (newlyFilled.length === 0) break;
    for (let k = 0; k < newlyFilled.length; k++) {
      filled[newlyFilled[k]] = 1;
    }
  }
  ctx.putImageData(imgData, 0, 0);

  tex.hasAlpha = true;
  tex.gammaSpace = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  tex.updateSamplingMode(Texture.TRILINEAR_SAMPLINGMODE);
  tex.anisotropicFilteringLevel = maxAniso;
  tex.update(true);
  return tex;
}

/**
 * Clean Stylized Low-Poly Racing Asphalt Texture:
 * - Medium slate-grey base with deterministic stylized aggregate, tonal variation,
 *   subtle tire rubber/polish lanes, oil stains, recut joints and lighter dusty edges
 * - Crisp solid white edge boundary lines and dashed center line with slight paint wear
 */
export function createLowPolyAsphaltTexture(
  scene: Scene,
  maxAniso: number,
  lowRes: boolean,
): DynamicTexture {
  const size = lowRes ? 512 : 1024;
  const albedo = new DynamicTexture('asphaltTex', { width: size, height: size }, scene, true);
  const ctx = albedo.getContext() as unknown as Ctx;
  const rng = mulberry32(0x51a7c0de);
  const px = size / 1024;

  // 1. Base fosca cinza-asfalto natural (tom chumbo equilibrado para alto contraste com faixas e zebras)
  ctx.fillStyle = '#525760';
  ctx.fillRect(0, 0, size, size);

  // 2. Grandes variações tonais (manchas suaves que se repetem sem emenda em V)
  for (let i = 0; i < 12; i++) {
    const cx = rng() * size;
    const cy = rng() * size;
    const r = (0.10 + rng() * 0.26) * size;
    const isLight = rng() > 0.48;
    const a = 0.045 + rng() * 0.05;
    for (const oy of [0, -size, size]) {
      const g = ctx.createRadialGradient(cx, cy + oy, 0, cx, cy + oy, r);
      g.addColorStop(0, isLight ? `rgba(148, 154, 164, ${a})` : `rgba(24, 27, 32, ${a})`);
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(cx - r, cy + oy - r, r * 2, r * 2);
    }
  }

  // 3. Agregado graúdo estilizado (pedrinhas low-poly com facetas e brilho superior)
  const coarseCount = Math.round(1900 * px * px);
  for (let i = 0; i < coarseCount; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = (1.7 + rng() * 3.6) * px;
    const sides = 4 + Math.floor(rng() * 3);
    const rot = rng() * Math.PI * 2;
    const isLight = rng() > 0.45;
    const alpha = isLight ? 0.14 + rng() * 0.18 : 0.14 + rng() * 0.20;
    const col = isLight ? `rgba(154, 160, 170, ${alpha})` : `rgba(24, 27, 32, ${alpha})`;
    const ys = y < r ? [y, y + size] : y > size - r ? [y, y - size] : [y];
    for (const oy of ys) {
      ctx.beginPath();
      for (let k = 0; k < sides; k++) {
        const a = rot + (k / sides) * Math.PI * 2;
        const rr = r * (0.68 + (((k * 37 + i * 13) % 10) / 28));
        const vx = x + Math.cos(a) * rr;
        const vy = oy + Math.sin(a) * rr;
        if (k === 0) ctx.moveTo(vx, vy);
        else ctx.lineTo(vx, vy);
      }
      ctx.closePath();
      ctx.fillStyle = col;
      ctx.fill();
      if (isLight && r > px * 2.6) {
        ctx.beginPath();
        ctx.arc(x - r * 0.25, oy - r * 0.3, Math.max(0.5, r * 0.3), 0, Math.PI * 2);
        ctx.fillStyle = `rgba(182, 188, 196, ${alpha * 0.8})`;
        ctx.fill();
      }
    }
  }

  // 4. Granulação fina (textura de areia/brita)
  const fineCount = Math.round(12500 * px * px);
  for (let i = 0; i < fineCount; i++) {
    const x = Math.floor(rng() * size);
    const y = Math.floor(rng() * size);
    const s = Math.max(1, Math.round(px * (1 + rng() * 1.6)));
    const isLight = rng() > 0.5;
    ctx.fillStyle = isLight
      ? `rgba(166, 172, 182, ${0.07 + rng() * 0.12})`
      : `rgba(20, 22, 27, ${0.08 + rng() * 0.14})`;
    ctx.fillRect(x, y, s, s);
    if (y + s > size) ctx.fillRect(x, y - size, s, s);
  }

  // 5. Faixas longitudinais de desgaste de pneu (borracha + micro-riscos)
  for (const laneU of [0.21, 0.34, 0.66, 0.79]) {
    const cx = laneU * size;
    const halfW = size * 0.055;
    const g = ctx.createLinearGradient(cx - halfW, 0, cx + halfW, 0);
    g.addColorStop(0, 'rgba(42, 46, 52, 0)');
    g.addColorStop(0.32, 'rgba(42, 46, 52, 0.20)');
    g.addColorStop(0.5, 'rgba(32, 35, 41, 0.32)');
    g.addColorStop(0.68, 'rgba(42, 46, 52, 0.20)');
    g.addColorStop(1, 'rgba(42, 46, 52, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - halfW, 0, halfW * 2, size);
    for (let k = 0; k < 26; k++) {
      const sx = cx + (rng() - 0.5) * halfW * 1.5;
      const sy = rng() * size;
      const len = (60 + rng() * 220) * px;
      const w = Math.max(1, (1 + rng() * 2.4) * px);
      ctx.fillStyle = rng() > 0.35
        ? `rgba(28, 31, 37, ${0.07 + rng() * 0.10})`
        : `rgba(136, 142, 152, ${0.04 + rng() * 0.06})`;
      for (const oy of [sy, sy - size, sy + size]) ctx.fillRect(sx - w * 0.5, oy, w, len);
    }
  }

  // 6. Borda levemente empoeirada (pó de brita neutro nas margens)
  const dustW = size * 0.085;
  let gEdge = ctx.createLinearGradient(0, 0, dustW, 0);
  gEdge.addColorStop(0, 'rgba(138, 138, 132, 0.18)');
  gEdge.addColorStop(1, 'rgba(138, 138, 132, 0)');
  ctx.fillStyle = gEdge;
  ctx.fillRect(0, 0, dustW, size);
  gEdge = ctx.createLinearGradient(size, 0, size - dustW, 0);
  gEdge.addColorStop(0, 'rgba(138, 138, 132, 0.18)');
  gEdge.addColorStop(1, 'rgba(138, 138, 132, 0)');
  ctx.fillStyle = gEdge;
  ctx.fillRect(size - dustW, 0, dustW, size);

  // 7. Emendas/juntas ocasionais de recapeamento (transversal) + remendo sutil
  const seamY = size * 0.44;
  ctx.beginPath();
  for (let k = 0; k <= 32; k++) {
    const sx = (k / 32) * size;
    const sy = seamY + Math.sin(k * 0.9) * 2.2 * px + (rng() - 0.5) * 2 * px;
    if (k === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  }
  ctx.strokeStyle = 'rgba(28, 31, 37, 0.42)';
  ctx.lineWidth = 3.2 * px;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(226, 231, 238, 0.09)';
  ctx.lineWidth = 1.2 * px;
  ctx.stroke();

  const patchX = size * 0.34;
  const patchW = size * 0.2;
  const patchY = size * 0.68;
  const patchH = size * 0.13;
  ctx.fillStyle = 'rgba(54, 58, 66, 0.15)';
  ctx.fillRect(patchX, patchY, patchW, patchH);
  ctx.strokeStyle = 'rgba(26, 29, 35, 0.34)';
  ctx.lineWidth = 3 * px;
  ctx.strokeRect(patchX, patchY, patchW, patchH);
  ctx.strokeStyle = 'rgba(214, 220, 228, 0.11)';
  ctx.lineWidth = 1.5 * px;
  ctx.strokeRect(patchX + 3 * px, patchY + 3 * px, patchW - 6 * px, patchH - 6 * px);

  // 8. Manchas de óleo sutis (elipses suaves que repetem em V)
  for (let i = 0; i < 6; i++) {
    const x = (0.1 + rng() * 0.8) * size;
    const y = rng() * size;
    const rx = (0.02 + rng() * 0.045) * size;
    const ry = rx * (0.55 + rng() * 0.5);
    for (const oy of [0, -size, size]) {
      ctx.save();
      ctx.translate(x, y + oy);
      ctx.scale(1, ry / rx);
      const og = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
      og.addColorStop(0, 'rgba(16, 18, 23, 0.22)');
      og.addColorStop(0.55, 'rgba(20, 23, 28, 0.10)');
      og.addColorStop(1, 'rgba(20, 23, 28, 0)');
      ctx.fillStyle = og;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // Lane markings (edge solid lines + dashed center line) are rendered as crisp dedicated
  // 3D ribbon geometry in worldMap.ts so they never blur from mipmaps at distance.
  const hwAniso = scene.getEngine().getCaps?.().maxAnisotropy ?? maxAniso;
  albedo.wrapU = Texture.CLAMP_ADDRESSMODE;
  albedo.wrapV = Texture.WRAP_ADDRESSMODE;
  albedo.anisotropicFilteringLevel = Math.max(maxAniso, Math.min(16, hwAniso));
  albedo.update(true);

  return albedo;
}

/**
 * Clean longitudinal dual-tire skid-mark texture for corners and braking zones.
 */
export function createSkidMarkTexture(scene: Scene, maxAniso: number): DynamicTexture {
  const size = 512;
  const tex = new DynamicTexture('skidMarkTex', { width: size, height: size }, scene, true);
  const ctx = tex.getContext() as unknown as Ctx;
  ctx.clearRect(0, 0, size, size);
  const rng = mulberry32(0x51d1d000);

  for (const normX of [0.21, 0.79]) {
    const cx = normX * size;
    const half = size * 0.13;
    const g = ctx.createLinearGradient(cx - half, 0, cx + half, 0);
    g.addColorStop(0, 'rgba(18, 20, 26, 0)');
    g.addColorStop(0.18, 'rgba(20, 22, 28, 0.42)');
    g.addColorStop(0.34, 'rgba(14, 16, 22, 0.78)');
    g.addColorStop(0.5, 'rgba(22, 24, 30, 0.86)');
    g.addColorStop(0.66, 'rgba(14, 16, 22, 0.78)');
    g.addColorStop(0.82, 'rgba(20, 22, 28, 0.42)');
    g.addColorStop(1, 'rgba(18, 20, 26, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - half, 0, half * 2, size);

    // Estrias longitudinais de borracha
    for (let k = 0; k < 42; k++) {
      const sx = cx + (rng() - 0.5) * half * 1.6;
      const sy = rng() * size;
      const len = 40 + rng() * 200;
      const w = 1 + rng() * 3;
      ctx.fillStyle = rng() > 0.3
        ? `rgba(8, 10, 14, ${0.10 + rng() * 0.22})`
        : `rgba(120, 64, 48, ${0.04 + rng() * 0.05})`;
      for (const oy of [sy, sy - size, sy + size]) ctx.fillRect(sx, oy, w, len);
    }

    // Falhas suaves onde a marca de pneu enfraquece
    for (let k = 0; k < 7; k++) {
      const gy = rng() * size;
      const gh = 25 + rng() * 70;
      for (const oy of [gy, gy - size, gy + size]) {
        ctx.save();
        ctx.globalCompositeOperation = 'destination-out';
        const gg = ctx.createLinearGradient(0, oy, 0, oy + gh);
        gg.addColorStop(0, 'rgba(0,0,0,0)');
        gg.addColorStop(0.5, `rgba(0,0,0,${0.25 + rng() * 0.35})`);
        gg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = gg;
        ctx.fillRect(cx - half, oy, half * 2, gh);
        ctx.restore();
      }
    }
  }

  tex.hasAlpha = true;
  tex.gammaSpace = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.anisotropicFilteringLevel = maxAniso;
  tex.update(true);

  // Replace procedural skid marks with photorealistic dual tire tread (convert white background to alpha)
  loadImageUrl(pbrSkidmarkAlbedoUrl, (img) => {
    try {
      const off = document.createElement('canvas');
      off.width = size;
      off.height = size;
      const octx = off.getContext('2d');
      if (!octx) return;
      octx.drawImage(img, 0, 0, size, size);
      const id = octx.getImageData(0, 0, size, size);
      const d = id.data;
      for (let i = 0; i < d.length; i += 4) {
        const lum = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
        const a = Math.max(0, Math.min(255, (242 - lum) * 1.45));
        d[i] = 22;
        d[i + 1] = 24;
        d[i + 2] = 30;
        d[i + 3] = a;
      }
      octx.putImageData(id, 0, 0);
      ctx.clearRect(0, 0, size, size);
      ctx.drawImage(off, 0, 0, size, size);
      tex.update(true);
    } catch {
      // keep procedural skidmark fallback
    }
  });

  return tex;
}

/**
 * Theme-aware organic RGBA road-edge transition mask (embedded alpha channel):
 * u = 0 sits against the curb/shoulder edge; u = 1 feathers softly inward to alpha 0.
 * Seamlessly tiles along v so track shoulders show natural dust, sand, or slush wear.
 */
export function createRoadEdgeBlendTexture(
  scene: Scene,
  maxAniso: number,
  theme: 'coast' | 'desert' | 'alpine',
): DynamicTexture {
  const W = 256;
  const H = 512;
  const tex = new DynamicTexture(`roadEdgeBlend_${theme}`, { width: W, height: H }, scene, true);
  const ctx = tex.getContext() as unknown as Ctx;
  ctx.clearRect(0, 0, W, H);
  const rng = mulberry32(theme === 'desert' ? 0xd35e17 : theme === 'alpine' ? 0xa19f1e : 0xc0a571);

  const palette =
    theme === 'desert'
      ? { base: [198, 160, 106], alt: [164, 128, 78], speck: [216, 184, 134], peakA: 0.72 }
      : theme === 'alpine'
        ? { base: [204, 218, 232], alt: [166, 184, 204], speck: [232, 240, 248], peakA: 0.68 }
        : { base: [138, 141, 144], alt: [102, 106, 112], speck: [176, 178, 180], peakA: 0.56 };

  const img = ctx.createImageData(W, H);
  const d = img.data;
  const TAU = Math.PI * 2;
  for (let y = 0; y < H; y++) {
    const v = (y / H) * TAU;
    // Periodic multi-frequency organic scallop along the track edge
    const wave =
      Math.sin(v * 2) * 0.10 +
      Math.sin(v * 5 + 1.3) * 0.065 +
      Math.sin(v * 11 + 2.7) * 0.035;
    const reach = theme === 'desert' ? 0.68 + wave * 1.15 : 0.56 + wave;
    for (let x = 0; x < W; x++) {
      const u = x / (W - 1);
      const t = Math.max(0, Math.min(1, 1 - u / Math.max(0.18, reach)));
      const soft = t * t * (3 - 2 * t); // smoothstep falloff
      const micro = 0.88 + 0.12 * Math.sin(v * 17 + u * 24) * Math.cos(v * 9 - u * 13);
      const a = Math.max(0, Math.min(1, soft * micro * palette.peakA));
      const mix = Math.max(0, Math.min(1, u * 1.15 + Math.sin(v * 7 + u * 9) * 0.15));
      const idx = (y * W + x) * 4;
      d[idx] = (palette.base[0] * (1 - mix) + palette.alt[0] * mix) | 0;
      d[idx + 1] = (palette.base[1] * (1 - mix) + palette.alt[1] * mix) | 0;
      d[idx + 2] = (palette.base[2] * (1 - mix) + palette.alt[2] * mix) | 0;
      d[idx + 3] = (a * 255) | 0;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Subtle organic debris / pebble / drift specks wrapped vertically
  const speckCount = theme === 'desert' ? 220 : theme === 'alpine' ? 190 : 260;
  for (let i = 0; i < speckCount; i++) {
    const u = Math.pow(rng(), 1.7) * 0.78;
    const sx = u * (W - 1);
    const sy = rng() * H;
    const rx = 2.5 + rng() * (theme === 'desert' ? 9 : 5.5);
    const ry = 3 + rng() * 14;
    const sa = (1 - u / 0.85) * (0.22 + rng() * 0.30);
    if (sa <= 0.02) continue;
    ctx.fillStyle = `rgba(${palette.speck[0]}, ${palette.speck[1]}, ${palette.speck[2]}, ${sa.toFixed(3)})`;
    for (const oy of [sy, sy - H, sy + H]) {
      if (oy < -20 || oy > H + 20) continue;
      ctx.beginPath();
      ctx.ellipse(sx, oy, rx, ry, (rng() - 0.5) * 0.6, 0, TAU);
      ctx.fill();
    }
  }

  tex.hasAlpha = true;
  tex.gammaSpace = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.updateSamplingMode(Texture.TRILINEAR_SAMPLINGMODE);
  tex.anisotropicFilteringLevel = maxAniso;
  tex.update(true);
  return tex;
}

/**
 * Soft organic gravel-to-grass shoulder seam texture (embedded alpha channel)
 * used on the Coast track to soften the straight line between gravel runoff and turf.
 */
export function createShoulderSeamTexture(scene: Scene, maxAniso: number): DynamicTexture {
  const W = 256;
  const H = 512;
  const tex = new DynamicTexture('shoulderSeamTex', { width: W, height: H }, scene, true);
  const ctx = tex.getContext() as unknown as Ctx;
  ctx.clearRect(0, 0, W, H);
  const rng = mulberry32(0x5ea11234);

  const img = ctx.createImageData(W, H);
  const d = img.data;
  const TAU = Math.PI * 2;
  for (let y = 0; y < H; y++) {
    const v = (y / H) * TAU;
    const centerShift =
      Math.sin(v * 3 + 0.5) * 0.08 +
      Math.sin(v * 7 + 2.1) * 0.045;
    for (let x = 0; x < W; x++) {
      const u = x / (W - 1);
      const dist = Math.abs(u - (0.5 + centerShift));
      const t = Math.max(0, Math.min(1, 1 - dist / 0.42));
      const soft = t * t * (3 - 2 * t);
      const a = soft * 0.72;
      // Neutral crushed-granite gravel toward u=0, fresh lawn grass toward u=1
      const gMix = Math.max(0, Math.min(1, u * 1.15 - 0.07));
      const idx = (y * W + x) * 4;
      d[idx] = (146 * (1 - gMix) + 74 * gMix) | 0;
      d[idx + 1] = (150 * (1 - gMix) + 132 * gMix) | 0;
      d[idx + 2] = (155 * (1 - gMix) + 48 * gMix) | 0;
      d[idx + 3] = (a * 255) | 0;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Scattered angular crushed-stone chips and crisp grass blade tufts along the seam
  ctx.lineCap = 'round';
  for (let i = 0; i < 320; i++) {
    const u = 0.14 + rng() * 0.72;
    const sx = u * W;
    const sy = rng() * H;
    const isGrass = u > 0.46 ? rng() > 0.22 : rng() > 0.76;
    if (isGrass) {
      const sa = 0.28 + rng() * 0.36;
      const gCol = rng() > 0.4 ? `rgba(74, 134, 48, ${sa.toFixed(3)})` : `rgba(108, 162, 62, ${sa.toFixed(3)})`;
      ctx.strokeStyle = gCol;
      ctx.lineWidth = 1.6 + rng() * 1.6;
      const len = 5 + rng() * 9;
      const ang = (rng() - 0.5) * 1.4 + Math.PI;
      for (const oy of [sy, sy - H, sy + H]) {
        if (oy < -16 || oy > H + 16) continue;
        ctx.beginPath();
        ctx.moveTo(sx, oy);
        ctx.lineTo(sx + Math.cos(ang) * len, oy + Math.sin(ang) * len);
        ctx.stroke();
      }
    } else {
      const rad = 2.2 + rng() * 5.2;
      const sides = 4 + Math.floor(rng() * 3);
      const rot = rng() * TAU;
      const v = 132 + Math.floor(rng() * 48);
      const sa = 0.32 + rng() * 0.34;
      ctx.fillStyle = `rgba(${v}, ${v + 2}, ${v + 5}, ${sa.toFixed(3)})`;
      for (const oy of [sy, sy - H, sy + H]) {
        if (oy < -16 || oy > H + 16) continue;
        ctx.beginPath();
        for (let k = 0; k < sides; k++) {
          const ka = rot + (k / sides) * TAU;
          const rr = rad * (0.65 + (((k * 31 + i * 13) % 10) / 24));
          const px = sx + Math.cos(ka) * rr;
          const py = oy + Math.sin(ka) * rr;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
      }
    }
  }

  tex.hasAlpha = true;
  tex.gammaSpace = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.updateSamplingMode(Texture.TRILINEAR_SAMPLINGMODE);
  tex.anisotropicFilteringLevel = maxAniso;
  tex.update(true);
  return tex;
}

/**
 * Paved pit lane plaza floor with concrete expansion seams, yellow hazard zones,
 * 4 illuminated pit-stop bay boxes, red pit-lane lane divider, and realistic oil/tire wear.
 * 512 x 1536 px para casar 1:1 com a laje de 24 x 72 m (placas quadradas no mundo).
 */
export function createPlazaTexture(scene: Scene, maxAniso: number): DynamicTexture {
  const W = 512;
  const H = 1536;
  const tex = new DynamicTexture('plazaTex', { width: W, height: H }, scene, true);
  const ctx = tex.getContext() as unknown as Ctx;
  const rng = mulberry32(0x91a2b3c4);

  // 1. Base concreto industrial
  ctx.fillStyle = '#333945';
  ctx.fillRect(0, 0, W, H);

  // 2. Laje de concreto com variação de tom por placa (6 x 18 placas de ~4 m)
  const cols = 6;
  const rows = 18;
  const cw = W / cols;
  const ch = H / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x0 = c * cw;
      const y0 = r * ch;
      const tone = rng();
      const rr = 48 + tone * 20;
      const gg = 55 + tone * 21;
      const bb = 66 + tone * 22;
      const g = ctx.createLinearGradient(x0, y0, x0 + cw, y0 + ch);
      g.addColorStop(0, rgbStr(rr + 5, gg + 5, bb + 6));
      g.addColorStop(0.55, rgbStr(rr, gg, bb));
      g.addColorStop(1, rgbStr(rr - 6, gg - 6, bb - 7));
      ctx.fillStyle = g;
      ctx.fillRect(x0 + 2, y0 + 2, cw - 4, ch - 4);

      // Mancha clara/escura sutil por placa
      if (rng() > 0.55) {
        const mx = x0 + cw * (0.2 + rng() * 0.6);
        const my = y0 + ch * (0.2 + rng() * 0.6);
        const mr = cw * (0.2 + rng() * 0.3);
        const mg = ctx.createRadialGradient(mx, my, 0, mx, my, mr);
        const light = rng() > 0.5;
        mg.addColorStop(0, light ? 'rgba(190, 198, 212, 0.10)' : 'rgba(14, 17, 23, 0.16)');
        mg.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = mg;
        ctx.fillRect(mx - mr, my - mr, mr * 2, mr * 2);
      }

      // Speckle de concreto por placa
      for (let k = 0; k < 54; k++) {
        const sx = x0 + 3 + rng() * (cw - 6);
        const sy = y0 + 3 + rng() * (ch - 6);
        const light = rng() > 0.5;
        ctx.fillStyle = light
          ? `rgba(214, 220, 230, ${0.04 + rng() * 0.07})`
          : `rgba(10, 13, 18, ${0.05 + rng() * 0.09})`;
        const s = 1 + Math.floor(rng() * 2);
        ctx.fillRect(sx, sy, s, s);
      }
    }
  }

  const paintPlazaOverlays = (overlayRng: () => number) => {

  // 3. Rachaduras finas ocasionais
  for (let i = 0; i < 12; i++) {
    let cx = overlayRng() * W;
    let cy = overlayRng() * H;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    const segs = 4 + Math.floor(overlayRng() * 5);
    for (let s = 0; s < segs; s++) {
      cx += (overlayRng() - 0.5) * 46;
      cy += 14 + overlayRng() * 34;
      ctx.lineTo(cx, cy);
    }
    ctx.strokeStyle = `rgba(12, 15, 21, ${0.28 + overlayRng() * 0.28})`;
    ctx.lineWidth = 1.1 + overlayRng() * 0.9;
    ctx.stroke();
  }

  // 4. Juntas de dilatação (grade de placas) com betume escuro + realce sutil
  for (let c = 0; c <= cols; c++) {
    const x = Math.min(W - 2, Math.max(2, c * cw));
    ctx.fillStyle = '#0f1319';
    ctx.fillRect(x - 2.5, 0, 5, H);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.055)';
    ctx.fillRect(x + 2.5, 0, 1.5, H);
  }
  for (let r = 0; r <= rows; r++) {
    const y = Math.min(H - 2, Math.max(2, r * ch));
    ctx.fillStyle = '#0f1319';
    ctx.fillRect(0, y - 2.5, W, 5);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.055)';
    ctx.fillRect(0, y + 2.5, W, 1.5);
  }

  // 5. Faixas de circulação/desgaste de pneus na via dos boxes (lado direito)
  for (let k = 0; k < 26; k++) {
    const sx = 258 + overlayRng() * 168;
    const sy = overlayRng() * H;
    const len = 120 + overlayRng() * 320;
    const w = 6 + overlayRng() * 16;
    const dark = overlayRng() > 0.35;
    const g = ctx.createLinearGradient(sx - w, 0, sx + w, 0);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.5, dark ? `rgba(10, 12, 17, ${0.10 + overlayRng() * 0.12})` : `rgba(190, 196, 206, ${0.04 + overlayRng() * 0.05})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    for (const oy of [sy, sy - H, sy + H]) ctx.fillRect(sx - w, oy, w * 2, len);
  }

  // 6. Manchas de óleo e fuligem sutis
  for (let b = 0; b < 16; b++) {
    const bx = 240 + overlayRng() * 180;
    const by = 40 + overlayRng() * (H - 80);
    const rx = 14 + overlayRng() * 26;
    const ry = rx * (0.55 + overlayRng() * 0.5);
    ctx.save();
    ctx.translate(bx, by);
    ctx.scale(1, ry / rx);
    const og = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    og.addColorStop(0, 'rgba(6, 8, 12, 0.42)');
    og.addColorStop(0.55, 'rgba(8, 10, 14, 0.20)');
    og.addColorStop(1, 'rgba(8, 10, 14, 0)');
    ctx.fillStyle = og;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 7. Linha vermelha/branca da via rápida do pit lane (lado direito)
  ctx.fillStyle = '#d8221f';
  ctx.fillRect(W - 54, 0, 12, H);
  ctx.fillStyle = '#f4f7fb';
  for (let y = 0; y < H; y += 60) ctx.fillRect(W - 54, y, 12, 30);
  // desgaste da pintura
  for (let k = 0; k < 130; k++) {
    ctx.fillStyle = `rgba(46, 52, 62, ${0.2 + overlayRng() * 0.35})`;
    ctx.fillRect(W - 54 + overlayRng() * 12, overlayRng() * H, 1 + overlayRng() * 4, 2 + overlayRng() * 5);
  }

  // 8. Faixa de perigo amarela/preta na borda do pit lane
  ctx.save();
  ctx.beginPath();
  ctx.rect(W - 32, 0, 28, H);
  ctx.clip();
  ctx.fillStyle = '#e3b008';
  ctx.fillRect(W - 32, 0, 28, H);
  ctx.fillStyle = '#12161e';
  for (let y = -70; y < H + 70; y += 58) {
    ctx.beginPath();
    ctx.moveTo(W - 32, y);
    ctx.lineTo(W - 4, y + 28);
    ctx.lineTo(W - 4, y + 52);
    ctx.lineTo(W - 32, y + 24);
    ctx.closePath();
    ctx.fill();
  }
  // sujeira/desgaste sobre a faixa
  scatterGrime(ctx, W - 32, 0, 28, H, 340, overlayRng, 0.03, 0.10);
  ctx.restore();

  // 9. 4 Boxes de pit stop (alinhados com o complexo de boxes iluminado)
  const boxLabels = ['BOX 01', 'BOX 02', 'BOX 03', 'BOX 04'];
  const bx = 30;
  const bw = 204;
  const bh = 232;
  for (let i = 0; i < 4; i++) {
    const by = 155 + i * 318;
    // piso levemente tingido de amarelo + gradiente
    const bg = ctx.createLinearGradient(bx, by, bx, by + bh);
    bg.addColorStop(0, 'rgba(245, 186, 38, 0.14)');
    bg.addColorStop(1, 'rgba(245, 186, 38, 0.05)');
    ctx.fillStyle = bg;
    ctx.fillRect(bx, by, bw, bh);

    // borda externa escura + linha amarela com chanfro
    ctx.strokeStyle = 'rgba(12, 15, 21, 0.72)';
    ctx.lineWidth = 2;
    ctx.strokeRect(bx - 4, by - 4, bw + 8, bh + 8);
    ctx.strokeStyle = 'rgba(245, 186, 38, 0.95)';
    ctx.lineWidth = 6;
    ctx.strokeRect(bx, by, bw, bh);
    ctx.strokeStyle = 'rgba(255, 226, 130, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(bx + 5, by + 5, bw - 10, bh - 10);

    // cantos em L brancos (marcação de precisão)
    ctx.strokeStyle = 'rgba(240, 244, 250, 0.75)';
    ctx.lineWidth = 3;
    const corner = 22;
    for (const [cx0, cy0, sx, sy] of [
      [bx + 10, by + 10, 1, 1],
      [bx + bw - 10, by + 10, -1, 1],
      [bx + 10, by + bh - 10, 1, -1],
      [bx + bw - 10, by + bh - 10, -1, -1],
    ]) {
      ctx.beginPath();
      ctx.moveTo(cx0 + sx * corner, cy0);
      ctx.lineTo(cx0, cy0);
      ctx.lineTo(cx0, cy0 + sy * corner);
      ctx.stroke();
    }

    // Numeração do box (stencil esportivo legível)
    drawFittedText(ctx, boxLabels[i], bx + bw / 2, by + bh * 0.58, 56, bw - 44, {
      italic: true,
      weight: 900,
      family: MONO_FONT,
      spacing: 1,
      fill: '#fbbf24',
      shadow: true,
    });
    // barra de subtexto
    ctx.fillStyle = 'rgba(251, 191, 36, 0.85)';
    ctx.fillRect(bx + bw * 0.22, by + bh * 0.68, bw * 0.56, 5);
    drawFittedText(ctx, 'PIT STOP', bx + bw / 2, by + bh * 0.82, 22, bw - 70, {
      weight: 700,
      spacing: 4,
      fill: 'rgba(248, 250, 252, 0.82)',
      shadow: false,
    });

    // desgaste da tinta amarela
    for (let k = 0; k < 42; k++) {
      const edgePick = overlayRng();
      let px0: number;
      let py0: number;
      if (edgePick < 0.5) {
        px0 = bx + overlayRng() * bw;
        py0 = overlayRng() > 0.5 ? by : by + bh;
      } else {
        px0 = overlayRng() > 0.5 ? bx : bx + bw;
        py0 = by + overlayRng() * bh;
      }
      ctx.fillStyle = `rgba(52, 58, 69, ${0.35 + overlayRng() * 0.45})`;
      ctx.fillRect(px0 - 4 + overlayRng() * 8, py0 - 3, 3 + overlayRng() * 8, 2 + overlayRng() * 4);
    }
  }

  // 10. Drenos (grelhas) e linha tracejada de guia na via dos boxes
  for (const dy of [420, 1120]) {
    ctx.fillStyle = 'rgba(8, 10, 14, 0.78)';
    roundRectPath(ctx, 236, dy, 34, 76, 4);
    ctx.fill();
    ctx.strokeStyle = 'rgba(130, 140, 156, 0.45)';
    ctx.lineWidth = 2;
    for (let k = 0; k < 7; k++) {
      ctx.beginPath();
      ctx.moveTo(240, dy + 8 + k * 10);
      ctx.lineTo(266, dy + 8 + k * 10);
      ctx.stroke();
    }
  }
  ctx.fillStyle = 'rgba(236, 242, 250, 0.55)';
  for (let y = 60; y < H - 60; y += 150) {
    ctx.fillRect(320, y, 8, 78);
  }

  // 11. Sujeira geral sutil sobre o piso
  scatterGrime(ctx, 0, 0, W, H, 5200, overlayRng, 0.015, 0.06);
  };

  paintPlazaOverlays(mulberry32(0x91a2b3c4 ^ 0x4512));

  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  tex.anisotropicFilteringLevel = maxAniso;
  tex.update(true);

  return tex;
}


/**
 * Continuous trackside concrete barrier sponsor strip texture (alternating brand bays + chevrons).
 */
export function createCircuitSponsorStripTexture(
  scene: Scene,
  name: string,
  maxAniso: number,
  uScale = 1,
): DynamicTexture {
  const width = 2048;
  const height = 256;
  const tex = new DynamicTexture(name, { width, height }, scene, true);
  const ctx = tex.getContext() as unknown as Ctx;
  const rng = mulberry32(hashString(name) ^ 0x5c0f1a);

  ctx.fillStyle = '#0b1120';
  ctx.fillRect(0, 0, width, height);

  const panels = [
    { brand: 'ROTA 426', sub: 'DIVISÃO MOTOR', bg: '#0b1325', fg: '#38bdf8', stripe: '#dc2626' },
    { brand: 'TRAÇÃO X', sub: 'PNEUS DE PISTA', bg: '#111827', fg: '#facc15', stripe: '#2563eb' },
    { brand: 'VELOZ R/T', sub: 'EQUIPE OFICIAL', bg: '#1a0b0e', fg: '#f8fafc', stripe: '#ef4444' },
    { brand: 'OCTANA PRO', sub: 'COMBUSTÍVEL & ÓLEO', bg: '#1e1b08', fg: '#fde047', stripe: '#dc2626' },
  ];

  const pw = width / panels.length;
  for (let i = 0; i < panels.length; i++) {
    const p = panels[i];
    const x0 = i * pw;

    // Fundo com gradiente vertical + brilho diagonal
    const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
    bgGrad.addColorStop(0, shadeHex(p.bg, 0.22));
    bgGrad.addColorStop(0.45, p.bg);
    bgGrad.addColorStop(1, shadeHex(p.bg, -0.28));
    ctx.fillStyle = bgGrad;
    ctx.fillRect(x0, 0, pw, height);

    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, 0, pw, height);
    ctx.clip();

    // Faixas diagonais de velocidade bem sutis
    ctx.fillStyle = 'rgba(255, 255, 255, 0.035)';
    for (let k = -height; k < pw + height; k += 74) {
      ctx.beginPath();
      ctx.moveTo(x0 + k, 0);
      ctx.lineTo(x0 + k + 26, 0);
      ctx.lineTo(x0 + k + 26 - height, height);
      ctx.lineTo(x0 + k - height, height);
      ctx.closePath();
      ctx.fill();
    }

    // Brilho suave no topo e sujeira na base
    const sheen = ctx.createLinearGradient(0, 0, pw, height);
    sheen.addColorStop(0, 'rgba(255,255,255,0.10)');
    sheen.addColorStop(0.4, 'rgba(255,255,255,0.01)');
    sheen.addColorStop(1, 'rgba(0,0,0,0.16)');
    ctx.fillStyle = sheen;
    ctx.fillRect(x0, 0, pw, height);

    const grime = ctx.createLinearGradient(0, height * 0.62, 0, height);
    grime.addColorStop(0, 'rgba(0,0,0,0)');
    grime.addColorStop(1, 'rgba(0,0,0,0.30)');
    ctx.fillStyle = grime;
    ctx.fillRect(x0, height * 0.62, pw, height * 0.38);

    // Faixas de kerb (topo e base) com chanfro
    const topCol = i % 2 === 0 ? '#d31f2b' : '#eef2f7';
    const botCol = i % 2 === 0 ? '#eef2f7' : '#d31f2b';
    ctx.fillStyle = topCol;
    ctx.fillRect(x0, 0, pw, 22);
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.fillRect(x0, 2, pw, 3);
    ctx.fillStyle = 'rgba(0,0,0,0.30)';
    ctx.fillRect(x0, 19, pw, 3);
    ctx.fillStyle = botCol;
    ctx.fillRect(x0, height - 20, pw, 20);
    ctx.fillStyle = 'rgba(0,0,0,0.32)';
    ctx.fillRect(x0, height - 20, pw, 3);

    // Talha diagonal de acento (dupla)
    ctx.fillStyle = p.stripe;
    ctx.beginPath();
    ctx.moveTo(x0 + 16, 22);
    ctx.lineTo(x0 + 54, 22);
    ctx.lineTo(x0 + 36, height - 20);
    ctx.lineTo(x0, height - 20);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath();
    ctx.moveTo(x0 + 58, 22);
    ctx.lineTo(x0 + 68, 22);
    ctx.lineTo(x0 + 50, height - 20);
    ctx.lineTo(x0 + 40, height - 20);
    ctx.closePath();
    ctx.fill();

    // Sujeira sutil
    scatterGrime(ctx, x0, 22, pw, height - 42, 220, rng, 0.02, 0.07);
    ctx.restore();

    // Costura entre painéis
    ctx.fillStyle = '#020617';
    ctx.fillRect(x0, 0, 5, height);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.fillRect(x0 + 5, 0, 2, height);

    // Rebites
    for (const rx of [x0 + 18, x0 + pw - 18]) {
      drawRivet(ctx, rx, 11, 6);
      drawRivet(ctx, rx, height - 10, 6);
    }
    for (const mx of [x0 + pw * 0.32, x0 + pw * 0.75]) {
      drawRivet(ctx, mx, 41, 4.5);
      drawRivet(ctx, mx, height - 38, 4.5);
    }

    // Texto da marca (auto-ajuste + gradiente) e subtítulo espaçado
    const brandGrad = ctx.createLinearGradient(0, 84, 0, 158);
    brandGrad.addColorStop(0, shadeHex(p.fg, 0.45));
    brandGrad.addColorStop(0.55, p.fg);
    brandGrad.addColorStop(1, shadeHex(p.fg, -0.2));
    drawFittedText(ctx, p.brand, x0 + pw * 0.55, 156, 92, pw - 170, {
      italic: true,
      weight: 900,
      spacing: 1,
      fill: brandGrad,
      shadow: true,
    });
    drawFittedText(ctx, p.sub, x0 + pw * 0.55, 206, 34, pw - 200, {
      weight: 700,
      spacing: 3.5,
      fill: '#cbd5e1',
      shadow: false,
    });
  }

  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  tex.uScale = uScale;
  tex.anisotropicFilteringLevel = maxAniso;
  tex.update(false);
  return tex;
}

/**
 * Illuminated pit garage interior back-wall graphics with bay numbers, checkered dado & sponsor badge.
 */
export function createPitBoxWallTexture(
  scene: Scene,
  bayLabel: string,
  teamName: string,
  accentHex: string,
  maxAniso: number,
): DynamicTexture {
  const W = 1024;
  const H = 512;
  const tex = new DynamicTexture(`pitWallTex_${bayLabel}`, { width: W, height: H }, scene, true);
  const ctx = tex.getContext() as unknown as Ctx;
  const rng = mulberry32(hashString(`${bayLabel}:${teamName}`) ^ 0x71b0);

  // Parede clara de box com gradiente suave
  const wall = ctx.createLinearGradient(0, 0, 0, H);
  wall.addColorStop(0, '#dbe2ec');
  wall.addColorStop(0.55, '#c7d1de');
  wall.addColorStop(1, '#b4c0d0');
  ctx.fillStyle = wall;
  ctx.fillRect(0, 0, W, H);

  // Painéis verticais e sujeira sutil
  for (let x = 0; x <= W; x += 128) {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.16)';
    ctx.fillRect(x - 1.5, 0, 3, H);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.fillRect(x + 1.5, 0, 1.5, H);
  }
  scatterGrime(ctx, 0, 0, W, 352, 1400, rng, 0.015, 0.05);

  // Rodapé escuro (dado epóxi)
  const dado = ctx.createLinearGradient(0, 352, 0, H);
  dado.addColorStop(0, '#243042');
  dado.addColorStop(1, '#141d2b');
  ctx.fillStyle = dado;
  ctx.fillRect(0, 352, W, 160);
  // brilho superior do rodapé
  ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.fillRect(0, 352, W, 3);

  // Faixa xadrez separando parede e rodapé
  const sq = 32;
  for (let x = 0; x < W; x += sq) {
    ctx.fillStyle = (x / sq) % 2 === 0 ? '#0f172a' : '#f8fafc';
    ctx.fillRect(x, 324, sq, 28);
  }
  ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.fillRect(0, 324, W, 3);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
  ctx.fillRect(0, 321, W, 3);

  // Faixa de corrida na cor da equipe
  const stripe = ctx.createLinearGradient(0, 66, 0, 112);
  stripe.addColorStop(0, shadeHex(accentHex, 0.25));
  stripe.addColorStop(1, shadeHex(accentHex, -0.15));
  ctx.fillStyle = stripe;
  ctx.fillRect(0, 66, W, 46);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.fillRect(0, 66, W, 4);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.30)';
  ctx.fillRect(0, 108, W, 4);

  // Número grande do box
  drawFittedText(ctx, bayLabel, 58, 286, 152, 470, {
    weight: 900,
    family: MONO_FONT,
    spacing: 2,
    fill: '#0f172a',
    shadow: false,
  });
  ctx.fillStyle = accentHex;
  ctx.fillRect(60, 304, 260, 8);

  // Nome da equipe (direita) + subtítulo
  drawFittedText(ctx, teamName, W - 58, 244, 70, 470, {
    italic: true,
    weight: 900,
    fill: accentHex,
    shadow: false,
  });
  drawFittedText(ctx, 'PIT STOP & TELEMETRIA', W - 58, 298, 34, 470, {
    weight: 700,
    family: MONO_FONT,
    spacing: 1.5,
    fill: '#334155',
    shadow: false,
  });

  // Rebites na base
  for (let x = 48; x < W; x += 116) drawRivet(ctx, x, H - 26, 7);

  tex.anisotropicFilteringLevel = maxAniso;
  tex.update(true);
  return tex;
}

/**
 * Professional motorsport sponsor banners for trackside barriers and hoardings.
 */
export function createSponsorBannerTexture(
  scene: Scene,
  name: string,
  brand: string,
  sub: string,
  mainColor: string,
  accentColor: string,
  bgColor = '#111827',
  maxAniso = 4,
): DynamicTexture {
  const W = 1024;
  const H = 256;
  const tex = new DynamicTexture(name, { width: W, height: H }, scene, true);
  const ctx = tex.getContext() as unknown as Ctx;

  // Fundo com gradiente vertical + brilho diagonal
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, shadeHex(bgColor, 0.16));
  bg.addColorStop(0.5, bgColor);
  bg.addColorStop(1, shadeHex(bgColor, -0.25));
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, W, H);
  ctx.clip();
  const sheen = ctx.createLinearGradient(0, 0, W * 0.7, H);
  sheen.addColorStop(0, 'rgba(255,255,255,0.10)');
  sheen.addColorStop(0.45, 'rgba(255,255,255,0.02)');
  sheen.addColorStop(1, 'rgba(0,0,0,0.14)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(255,255,255,0.03)';
  for (let k = -H; k < W; k += 120) {
    ctx.beginPath();
    ctx.moveTo(k, 0);
    ctx.lineTo(k + 44, 0);
    ctx.lineTo(k + 44 - H, H);
    ctx.lineTo(k - H, H);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Lâminas diagonais de acento
  ctx.fillStyle = accentColor;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(64, 0);
  ctx.lineTo(16, H);
  ctx.lineTo(0, H);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = mainColor;
  ctx.beginPath();
  ctx.moveTo(54, 0);
  ctx.lineTo(100, 0);
  ctx.lineTo(52, H);
  ctx.lineTo(6, H);
  ctx.closePath();
  ctx.fill();

  // Moldura interna e rebites
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 4;
  roundRectPath(ctx, 10, 10, W - 20, H - 20, 10);
  ctx.stroke();
  for (const [rx, ry] of [[26, 26], [W - 26, 26], [26, H - 26], [W - 26, H - 26]]) drawRivet(ctx, rx, ry, 8);

  // Marca e subtítulo
  const brandGrad = ctx.createLinearGradient(0, 70, 0, 168);
  brandGrad.addColorStop(0, shadeHex(mainColor, 0.4));
  brandGrad.addColorStop(0.6, mainColor);
  brandGrad.addColorStop(1, shadeHex(mainColor, -0.18));
  drawFittedText(ctx, brand, W * 0.545, 152, 104, W - 300, {
    italic: true,
    weight: 900,
    spacing: 1,
    fill: brandGrad,
    shadow: true,
  });
  drawFittedText(ctx, sub, W * 0.545, 212, 40, W - 340, {
    weight: 700,
    spacing: 4,
    fill: '#a9b6c9',
    shadow: false,
  });

  tex.anisotropicFilteringLevel = maxAniso;
  tex.update(true);
  return tex;
}

export function formatChronoMs(ms: number): string {
  const safe = Math.max(0, Math.floor(ms));
  const mins = Math.floor(safe / 60000);
  const secs = Math.floor((safe % 60000) / 1000);
  const hundredths = Math.floor((safe % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

interface CachedStaticLayer {
  key: string;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
}

const staticLayerCache = new WeakMap<DynamicTexture, CachedStaticLayer>();
const lastDrawKeyCache = new WeakMap<DynamicTexture, string>();

function getStaticLayer(
  tex: DynamicTexture,
  key: string,
  width: number,
  height: number,
  paint: (ctx: CanvasRenderingContext2D) => void,
): CanvasRenderingContext2D {
  const cached = staticLayerCache.get(tex);
  if (cached && cached.key === key) {
    return cached.ctx;
  }
  const canvas = cached?.canvas ?? document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const layerCtx = canvas.getContext('2d') as CanvasRenderingContext2D;
  paint(layerCtx);
  staticLayerCache.set(tex, { key, canvas, ctx: layerCtx });
  return layerCtx;
}

const SEVEN_SEG_DIGITS: Record<string, number> = {
  // bits: a=1 (top), b=2 (upper right), c=4 (lower right), d=8 (bottom), e=16 (lower left), f=32 (upper left), g=64 (middle)
  '0': 1 | 2 | 4 | 8 | 16 | 32,
  '1': 2 | 4,
  '2': 1 | 2 | 8 | 16 | 64,
  '3': 1 | 2 | 4 | 8 | 64,
  '4': 2 | 4 | 32 | 64,
  '5': 1 | 4 | 8 | 32 | 64,
  '6': 1 | 4 | 8 | 16 | 32 | 64,
  '7': 1 | 2 | 4,
  '8': 1 | 2 | 4 | 8 | 16 | 32 | 64,
  '9': 1 | 2 | 4 | 8 | 32 | 64,
};

function segRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function segmentWidth(ch: string, digitH: number): number {
  const digitW = digitH * 0.56;
  if (ch === ':' || ch === '.') return digitH * 0.22;
  if (ch === ' ') return digitW * 0.45;
  return digitW;
}

/** Crisp seven-segment LED clock digits (sharp vector bars, readable from 80 m+). */
export function drawSevenSegClock(
  ctx: CanvasRenderingContext2D,
  text: string,
  centerX: number,
  topY: number,
  digitH: number,
  color: string,
  offColor = 'rgba(28, 36, 52, 0.85)',
): void {
  const digitW = digitH * 0.56;
  const t = digitH * 0.14;
  const gap = digitH * 0.075;
  let total = 0;
  for (let i = 0; i < text.length; i++) total += segmentWidth(text[i], digitH);
  total += gap * Math.max(0, text.length - 1);
  let x = centerX - total * 0.5;

  const drawBar = (bx: number, by: number, bw: number, bh: number) => {
    segRoundRect(ctx, bx, by, bw, bh, Math.min(bw, bh) * 0.38);
    ctx.fill();
  };
  const drawSegments = (mask: number, ox: number) => {
    const midY = topY + digitH * 0.5;
    const hLen = digitW - t * 1.05;
    const vLen = digitH * 0.5 - t * 0.9;
    // ghost (unlit) segments
    ctx.fillStyle = offColor;
    const ghost = 127;
    drawSegMask(ghost, 0);
    // lit segments
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = digitH * 0.11;
    drawSegMask(mask, 1);
    ctx.shadowBlur = 0;

    function drawSegMask(m: number, alpha: number) {
      ctx.globalAlpha = alpha === 1 ? 1 : 0.55;
      const hx = ox + t * 0.52;
      if (m & 1) drawBar(hx, topY, hLen, t);
      if (m & 8) drawBar(hx, topY + digitH - t, hLen, t);
      if (m & 64) drawBar(hx, midY - t * 0.5, hLen, t);
      const vxL = ox;
      const vxR = ox + digitW - t;
      if (m & 32) drawBar(vxL, topY + t * 0.62, t, vLen);
      if (m & 16) drawBar(vxL, midY + t * 0.28, t, vLen);
      if (m & 2) drawBar(vxR, topY + t * 0.62, t, vLen);
      if (m & 4) drawBar(vxR, midY + t * 0.28, t, vLen);
      ctx.globalAlpha = 1;
    }
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const cw = segmentWidth(ch, digitH);
    if (ch === ':' || ch === '.') {
      const dotS = t * 1.12;
      ctx.fillStyle = color;
      ctx.shadowColor = color;
      ctx.shadowBlur = digitH * 0.11;
      const dx = x + (cw - dotS) * 0.5;
      if (ch === ':') {
        segRoundRect(ctx, dx, topY + digitH * 0.30 - dotS * 0.5, dotS, dotS, dotS * 0.25);
        ctx.fill();
        segRoundRect(ctx, dx, topY + digitH * 0.70 - dotS * 0.5, dotS, dotS, dotS * 0.25);
        ctx.fill();
      } else {
        segRoundRect(ctx, dx, topY + digitH - dotS, dotS, dotS, dotS * 0.25);
        ctx.fill();
      }
      ctx.shadowBlur = 0;
    } else if (SEVEN_SEG_DIGITS[ch] !== undefined) {
      drawSegments(SEVEN_SEG_DIGITS[ch], x);
    }
    x += cw + gap;
  }
}

function fitFontSize(
  ctx: CanvasRenderingContext2D,
  text: string,
  weight: string,
  family: string,
  maxWidth: number,
  startPx: number,
): number {
  let px = startPx;
  while (px > 10) {
    ctx.font = `${weight} ${px}px ${family}`;
    if (ctx.measureText(text).width <= maxWidth) break;
    px -= 2;
  }
  return px;
}

function drawCheckerBand(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  width: number,
  height: number,
  cell: number,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, y0, width, height);
  ctx.clip();
  const cols = Math.ceil(width / cell);
  const rows = Math.ceil(height / cell);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#f1f5f9' : '#0b0f17';
      ctx.fillRect(x0 + c * cell, y0 + r * cell, cell + 0.5, cell + 0.5);
    }
  }
  ctx.restore();
}

export function drawStartChronoPanel(tex: DynamicTexture, formattedTime = '00:00.00'): void {
  const W = 1024;
  const H = 320;
  const drawKey = `chrono:${formattedTime}`;
  if (lastDrawKeyCache.get(tex) === drawKey) return;
  lastDrawKeyCache.set(tex, drawKey);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;

  const bg = getStaticLayer(tex, 'chrono-bg-v2', W, H, (bctx) => {
    const grd = bctx.createLinearGradient(0, 0, 0, H);
    grd.addColorStop(0, '#0b1220');
    grd.addColorStop(0.55, '#05080f');
    grd.addColorStop(1, '#080d17');
    bctx.fillStyle = grd;
    bctx.fillRect(0, 0, W, H);
    // outer amber frame + inner hairline
    bctx.strokeStyle = '#f59e0b';
    bctx.lineWidth = 8;
    bctx.strokeRect(6, 6, W - 12, H - 12);
    bctx.strokeStyle = 'rgba(255, 224, 150, 0.35)';
    bctx.lineWidth = 2;
    bctx.strokeRect(18, 18, W - 36, H - 36);
    // header strip
    bctx.fillStyle = 'rgba(245, 158, 11, 0.16)';
    bctx.fillRect(20, 20, W - 40, 54);
    bctx.fillStyle = '#fde68a';
    bctx.font = 'bold 32px sans-serif';
    bctx.textAlign = 'center';
    bctx.textBaseline = 'middle';
    bctx.fillText('TEMPO DE VOLTA', W / 2, 48);
    // corner ticks
    bctx.fillStyle = '#f59e0b';
    bctx.fillRect(20, H - 42, 90, 6);
    bctx.fillRect(W - 110, H - 42, 90, 6);
    bctx.fillRect(W / 2 - 120, H - 40, 240, 3);
  });
  ctx.drawImage(bg.canvas, 0, 0);

  const digitH = 170;
  const timeText = formattedTime.length <= 9 ? formattedTime : formattedTime.slice(0, 9);
  // scale digits if the string is unusually wide
  let dH = digitH;
  const approxWidth = (h: number, s: string) => {
    let w = 0;
    for (let i = 0; i < s.length; i++) w += segmentWidth(s[i], h) + h * 0.075;
    return w;
  };
  while (dH > 60 && approxWidth(dH, timeText) > W - 110) dH -= 6;
  drawSevenSegClock(ctx, timeText, W / 2, 74 + (digitH - dH) * 0.5, dH, '#ffd166');

  ctx.fillStyle = '#94a3b8';
  ctx.font = 'bold 22px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('START / FINISH', W / 2, H - 24);
  ctx.textBaseline = 'alphabetic';

  tex.update(false);
}

export function drawStartBannerPanel(tex: DynamicTexture, title: string, subtitle: string, bg: string): void {
  const W = 1024;
  const H = 320;
  const drawKey = `banner:${bg}:${title}:${subtitle}`;
  if (lastDrawKeyCache.get(tex) === drawKey) return;
  lastDrawKeyCache.set(tex, drawKey);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;

  ctx.fillStyle = '#080c14';
  ctx.fillRect(0, 0, W, H);

  // checkered motorsport bands top & bottom
  drawCheckerBand(ctx, 0, 0, W, 44, 22);
  drawCheckerBand(ctx, 0, H - 44, W, 44, 22);

  // center panel tinted with the circuit accent
  const grd = ctx.createLinearGradient(0, 44, 0, H - 44);
  grd.addColorStop(0, '#121a28');
  grd.addColorStop(0.5, bg);
  grd.addColorStop(1, '#0d1420');
  ctx.fillStyle = grd;
  ctx.fillRect(0, 44, W, H - 88);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.fillRect(0, 44, W, H - 88);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = 4;
  ctx.strokeRect(10, 52, W - 20, H - 104);

  // Main headline
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.75)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 5;
  ctx.fillStyle = '#ffffff';
  const mainPx = fitFontSize(ctx, 'START / FINISH', '900', 'sans-serif', W - 90, 118);
  ctx.font = `900 ${mainPx}px sans-serif`;
  ctx.fillText('START / FINISH', W / 2, 132);
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  // gold separator with center diamond
  ctx.fillStyle = '#fde68a';
  ctx.fillRect(W / 2 - 280, 190, 540, 4);
  ctx.beginPath();
  ctx.moveTo(W / 2, 180);
  ctx.lineTo(W / 2 + 12, 192);
  ctx.lineTo(W / 2, 204);
  ctx.lineTo(W / 2 - 12, 192);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#fde68a';
  const titlePx = fitFontSize(ctx, title.toUpperCase(), '800', 'sans-serif', W - 120, 40);
  ctx.font = `800 ${titlePx}px sans-serif`;
  ctx.fillText(title.toUpperCase(), W / 2, 228);

  ctx.fillStyle = '#e2e8f0';
  const subPx = fitFontSize(ctx, subtitle.toUpperCase(), '700', 'monospace', W - 120, 26);
  ctx.font = `700 ${subPx}px monospace`;
  ctx.fillText(subtitle.toUpperCase(), W / 2, 270);
  ctx.textBaseline = 'alphabetic';

  tex.update(false);
}

/**
 * Live Trackside Timing & Sector Scoreboard Texture (Control Tower & Circuit Gantries).
 */
export function drawTimingScoreboard(
  tex: DynamicTexture,
  title: string,
  state: GantryTelemetryState,
  accentHex: string,
) {
  const W = 1024;
  const H = 320;

  const frameColor =
    state.phase === 'countdown'
      ? '#ef4444'
      : state.phase === 'racing' && state.isGreen
        ? '#22c55e'
        : accentHex;

  const clockStr =
    state.phase === 'ready' || state.phase === 'countdown'
      ? '00:00.00'
      : state.raceFinished
        ? formatChronoMs(state.totalRaceMs)
        : formatChronoMs(state.lapTimeMs);

  const footerText =
    state.phase === 'ready'
      ? `GRID PRONTO · ${state.totalRacers} CARROS`
      : state.phase === 'countdown'
        ? `LARGADA · LUZES ${state.litRedCount}/5`
        : state.raceFinished
          ? `FINAL ${state.position}º/${state.totalRacers} · MELHOR ${state.bestLapMs ? formatChronoMs(state.bestLapMs) : '--:--.--'}`
          : `VOLTA ${state.lap}/${state.totalLaps} · ${state.position}º/${state.totalRacers} · MELHOR ${state.bestLapMs ? formatChronoMs(state.bestLapMs) : '--:--.--'}`;

  const drawKey = `${title}|${frameColor}|${clockStr}|${footerText}`;
  if (lastDrawKeyCache.get(tex) === drawKey) return;
  lastDrawKeyCache.set(tex, drawKey);

  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;

  const bg = getStaticLayer(tex, `sb:${title}|${frameColor}`, W, H, (bctx) => {
    const grd = bctx.createLinearGradient(0, 0, 0, H);
    grd.addColorStop(0, '#0a1424');
    grd.addColorStop(0.55, '#050810');
    grd.addColorStop(1, '#070c16');
    bctx.fillStyle = grd;
    bctx.fillRect(0, 0, W, H);
    // outer frame in accent color
    bctx.strokeStyle = frameColor;
    bctx.lineWidth = 10;
    bctx.strokeRect(5, 5, W - 10, H - 10);
    bctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    bctx.lineWidth = 2;
    bctx.strokeRect(20, 20, W - 40, H - 40);
    // title header bar
    bctx.fillStyle = frameColor;
    bctx.globalAlpha = 0.22;
    bctx.fillRect(20, 20, W - 40, 62);
    bctx.globalAlpha = 1;
    bctx.fillStyle = frameColor;
    bctx.fillRect(20, 82, W - 40, 4);
    const titlePx = fitFontSize(bctx, title.toUpperCase(), '800', 'sans-serif', W - 130, 42);
    bctx.fillStyle = '#f8fafc';
    bctx.font = `800 ${titlePx}px sans-serif`;
    bctx.textAlign = 'center';
    bctx.textBaseline = 'middle';
    bctx.fillText(title.toUpperCase(), W / 2, 52);
    // chevrons flanking the title
    bctx.fillStyle = frameColor;
    for (const dir of [-1, 1]) {
      for (let k = 0; k < 2; k++) {
        const cx = W / 2 + dir * (W / 2 - 58) + dir * k * 20;
        bctx.beginPath();
        bctx.moveTo(cx - dir * 10, 38);
        bctx.lineTo(cx + dir * 8, 52);
        bctx.lineTo(cx - dir * 10, 66);
        bctx.closePath();
        bctx.fill();
      }
    }
  });
  ctx.drawImage(bg.canvas, 0, 0);

  const clockColor =
    state.phase === 'countdown'
      ? '#ff6b6b'
      : state.phase === 'racing' && state.isGreen
        ? '#4ade80'
        : '#ffcf70';
  drawSevenSegClock(ctx, clockStr, W / 2, 96, 150, clockColor);

  ctx.fillStyle = state.phase === 'countdown' ? '#fca5a5' : '#7dd3fc';
  const footPx = fitFontSize(ctx, footerText, '700', 'monospace', W - 90, 34);
  ctx.font = `700 ${footPx}px monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(footerText, W / 2, 272);
  ctx.textBaseline = 'alphabetic';

  tex.update(false);
}



export function createWaterTexture(scene: Scene, maxAniso: number): DynamicTexture {
  const size = 1024;
  const tex = new DynamicTexture('waterTex', { width: size, height: size }, scene, true);
  const ctx = tex.getContext() as unknown as Ctx;

  const palette = [
    '#0f6ba8',
    '#147bb8',
    '#1b8ecb',
    '#27a1da',
    '#35b3e8',
    '#51c7f2',
    '#0d5e96',
    '#5fd0f5',
  ];

  ctx.fillStyle = '#1786c2';
  ctx.fillRect(0, 0, size, size);

  const { pts, tris } = SHARED_LOWPOLY_WATER_GRID;
  for (let t = 0; t < tris.length; t++) {
    const [i0, i1, i2, seed] = tris[t];
    const p0 = pts[i0];
    const p1 = pts[i1];
    const p2 = pts[i2];
    const idx = Math.floor(seed * palette.length) % palette.length;
    const colA = palette[idx];
    const colB = palette[(idx + 2 + Math.floor(seed * 3)) % palette.length];
    const foamEdge = seed > 0.74;

    for (const ox of [-1, 0, 1]) {
      for (const oy of [-1, 0, 1]) {
        const minX = Math.min(p0.x, p1.x, p2.x) + ox;
        const maxX = Math.max(p0.x, p1.x, p2.x) + ox;
        const minY = Math.min(p0.y, p1.y, p2.y) + oy;
        const maxY = Math.max(p0.y, p1.y, p2.y) + oy;
        if (maxX < 0 || minX > 1 || maxY < 0 || minY > 1) continue;

        const x0 = (p0.x + ox) * size;
        const y0 = (p0.y + oy) * size;
        const x1 = (p1.x + ox) * size;
        const y1 = (p1.y + oy) * size;
        const x2 = (p2.x + ox) * size;
        const y2 = (p2.y + oy) * size;

        const g = ctx.createLinearGradient(x0, y0, x2, y2);
        g.addColorStop(0, colA);
        g.addColorStop(1, colB);

        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.closePath();
        ctx.fillStyle = g;
        ctx.fill();
        // Cresta/highlight nítido entre facetas
        ctx.strokeStyle = foamEdge ? 'rgba(226, 250, 255, 0.62)' : 'rgba(146, 228, 255, 0.26)';
        ctx.lineWidth = foamEdge ? 3.2 : 1.6;
        ctx.stroke();

        // Pequenos brilhos de sol em facetas mais claras
        if (seed > 0.84) {
          const mx = (x0 + x1 + x2) / 3;
          const my = (y0 + y1 + y2) / 3;
          ctx.beginPath();
          ctx.moveTo(mx - 12, my + 4);
          ctx.lineTo(mx + 12, my - 4);
          ctx.strokeStyle = 'rgba(240, 252, 255, 0.42)';
          ctx.lineWidth = 3;
          ctx.stroke();
        }
      }
    }
  }

  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = 10;
  tex.vScale = 6;
  tex.anisotropicFilteringLevel = maxAniso;
  tex.update(true);
  return tex;
}

/**
 * Placa pintada (diner, mirante, setores): moldura em relevo, rebites, gradiente sutil,
 * tipografia esportiva com sombra e subtítulo com auto-ajuste de largura.
 */
export function createSignTexture(
  scene: Scene,
  name: string,
  title: string,
  subtitle: string,
  bg = '#14532d',
  maxAniso = 4,
): DynamicTexture {
  const W = 1024;
  const H = 320;
  const tex = new DynamicTexture(name, { width: W, height: H }, scene, true);
  const ctx = tex.getContext() as unknown as Ctx;
  const rng = mulberry32(hashString(name) ^ 0x9e3779b9);

  // Moldura externa escura
  ctx.fillStyle = shadeHex(bg, -0.62);
  ctx.fillRect(0, 0, W, H);

  // Painel com gradiente sutil
  const inset = 12;
  const panelG = ctx.createLinearGradient(0, inset, 0, H - inset);
  panelG.addColorStop(0, shadeHex(bg, 0.22));
  panelG.addColorStop(0.45, bg);
  panelG.addColorStop(1, shadeHex(bg, -0.22));
  ctx.fillStyle = panelG;
  ctx.fillRect(inset, inset, W - inset * 2, H - inset * 2);

  ctx.save();
  ctx.beginPath();
  ctx.rect(inset, inset, W - inset * 2, H - inset * 2);
  ctx.clip();

  // Brilho diagonal + faixas de velocidade muito sutis
  const sheen = ctx.createLinearGradient(0, 0, W * 0.62, H);
  sheen.addColorStop(0, 'rgba(255,255,255,0.12)');
  sheen.addColorStop(0.4, 'rgba(255,255,255,0.02)');
  sheen.addColorStop(1, 'rgba(0,0,0,0.12)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = 'rgba(0,0,0,0.09)';
  for (let k = -H; k < W; k += 150) {
    ctx.beginPath();
    ctx.moveTo(k, inset);
    ctx.lineTo(k + 46, inset);
    ctx.lineTo(k + 46 - H, H - inset);
    ctx.lineTo(k - H, H - inset);
    ctx.closePath();
    ctx.fill();
  }
  // granulado de pintura
  scatterGrime(ctx, 0, 0, W, H, 900, rng, 0.015, 0.05);
  ctx.restore();

  // Borda dupla com relevo
  ctx.strokeStyle = shadeHex(bg, 0.74);
  ctx.lineWidth = 9;
  roundRectPath(ctx, 22, 22, W - 44, H - 44, 18);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.42)';
  ctx.lineWidth = 3;
  roundRectPath(ctx, 34, 34, W - 68, H - 68, 12);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
  ctx.lineWidth = 2;
  roundRectPath(ctx, 38, 38, W - 76, H - 76, 10);
  ctx.stroke();

  // Rebites nos cantos
  drawRivet(ctx, 56, 56, 10);
  drawRivet(ctx, W - 56, 56, 10);
  drawRivet(ctx, 56, H - 56, 10);
  drawRivet(ctx, W - 56, H - 56, 10);

  // Título esportivo com gradiente e sombra
  const titleGrad = ctx.createLinearGradient(0, 62, 0, 188);
  titleGrad.addColorStop(0, '#ffffff');
  titleGrad.addColorStop(0.55, '#f1f5f9');
  titleGrad.addColorStop(1, '#cfd8e3');
  drawFittedText(ctx, title, W / 2, 174, 108, W - 210, {
    italic: true,
    weight: 900,
    spacing: 1,
    fill: titleGrad,
    shadow: true,
  });

  // Divisor com losango central
  ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.fillRect(W * 0.24, 204, W * 0.52, 2);
  ctx.fillStyle = shadeHex(bg, 0.72);
  ctx.beginPath();
  ctx.moveTo(W / 2, 196);
  ctx.lineTo(W / 2 + 11, 205);
  ctx.lineTo(W / 2, 214);
  ctx.lineTo(W / 2 - 11, 205);
  ctx.closePath();
  ctx.fill();

  // Subtítulo (sempre cabe na largura)
  drawFittedText(ctx, subtitle, W / 2, 270, 46, W - 160, {
    weight: 700,
    spacing: 2.5,
    fill: '#ffd766',
    shadow: true,
  });

  // Desgaste/rebites suaves na pintura
  scatterGrime(ctx, 20, 20, W - 40, H - 40, 260, rng, 0.02, 0.05);

  tex.anisotropicFilteringLevel = maxAniso;
  tex.update(true);
  return tex;
}

export function createCheckeredLineTexture(scene: Scene, maxAniso: number): DynamicTexture {
  const W = 1024;
  const H = 256;
  const tex = new DynamicTexture('checkerTex', { width: W, height: H }, scene, true);
  const ctx = tex.getContext() as unknown as Ctx;
  const rng = mulberry32(0xc4ec4e2);
  const cols = 16;
  const rows = 4;
  const cw = W / cols;
  const ch = H / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x0 = c * cw;
      const y0 = r * ch;
      const isWhite = (r + c) % 2 === 0;
      // gradiente sutil por casa
      const g = ctx.createLinearGradient(x0, y0, x0 + cw, y0 + ch);
      if (isWhite) {
        const v = 238 + Math.floor(rng() * 8);
        g.addColorStop(0, rgbStr(v + 6, v + 8, v + 10));
        g.addColorStop(1, rgbStr(v - 10, v - 8, v - 4));
      } else {
        const v = 18 + Math.floor(rng() * 8);
        g.addColorStop(0, rgbStr(v + 14, v + 17, v + 24));
        g.addColorStop(1, rgbStr(v - 4, v - 2, v + 4));
      }
      ctx.fillStyle = g;
      ctx.fillRect(x0, y0, cw + 1, ch + 1);

      // Variação de pintura dentro da casa
      for (let k = 0; k < 22; k++) {
        const px = x0 + rng() * cw;
        const py = y0 + rng() * ch;
        const s = 1 + Math.floor(rng() * 2);
        ctx.fillStyle = isWhite
          ? rng() > 0.5
            ? `rgba(255,255,255,${0.10 + rng() * 0.16})`
            : `rgba(70,76,90,${0.03 + rng() * 0.06})`
          : rng() > 0.5
            ? `rgba(160,172,196,${0.04 + rng() * 0.07})`
            : `rgba(0,0,0,${0.12 + rng() * 0.18})`;
        ctx.fillRect(px, py, s, s);
      }

      // Sujeira/borracha nas bordas da casa (emenda de pintura)
      ctx.strokeStyle = isWhite ? 'rgba(40, 46, 58, 0.18)' : 'rgba(120, 132, 152, 0.12)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x0 + 1, y0 + 1, cw - 2, ch - 2);
    }
  }

  // Marcas de pneu/arrasto suaves na direção da pista
  for (let k = 0; k < 34; k++) {
    const sx = rng() * W;
    const w = 3 + rng() * 14;
    const g = ctx.createLinearGradient(sx - w, 0, sx + w, 0);
    const dark = rng() > 0.4;
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.5, dark ? `rgba(18, 22, 30, ${0.05 + rng() * 0.08})` : `rgba(255, 255, 255, ${0.04 + rng() * 0.05})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(sx - w, 0, w * 2, H);
  }
  scatterGrime(ctx, 0, 0, W, H, 2200, rng, 0.015, 0.05);

  tex.anisotropicFilteringLevel = maxAniso;
  tex.update(true);
  return tex;
}

export function createChevronTexture(
  scene: Scene,
  maxAniso: number,
  direction: 'left' | 'right',
): DynamicTexture {
  const W = 512;
  const H = 384;
  const tex = new DynamicTexture(`chevronTex_${direction}`, { width: W, height: H }, scene, true);
  const ctx = tex.getContext() as unknown as Ctx;
  const rng = mulberry32(0xc4e72000 ^ hashString(direction));

  // Placa amarela com gradiente e vinheta
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#f8cb12');
  bg.addColorStop(0.5, '#f1bd06');
  bg.addColorStop(1, '#dda700');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Textura sutil de pintura
  scatterGrime(ctx, 0, 0, W, H, 1400, rng, 0.02, 0.06);

  // Borda preta com chanfro interno
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 26;
  ctx.strokeRect(13, 13, W - 26, H - 26);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = 3;
  ctx.strokeRect(30, 30, W - 60, H - 60);
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.lineWidth = 3;
  ctx.strokeRect(37, 37, W - 74, H - 74);

  // Brilho diagonal (sensação de placa refletiva)
  ctx.save();
  ctx.beginPath();
  ctx.rect(28, 28, W - 56, H - 56);
  ctx.clip();
  const sheen = ctx.createLinearGradient(0, 0, W, H);
  sheen.addColorStop(0, 'rgba(255,255,255,0.16)');
  sheen.addColorStop(0.32, 'rgba(255,255,255,0.03)');
  sheen.addColorStop(0.62, 'rgba(255,255,255,0.0)');
  sheen.addColorStop(1, 'rgba(0,0,0,0.16)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();

  // Chevrons duplos (mesmas proporções, 2x resolução) com sombra e chanfro
  for (const ox of [76, 264]) {
    ctx.save();
    ctx.beginPath();
    if (direction === 'right') {
      ctx.moveTo(ox, 52);
      ctx.lineTo(ox + 88, 52);
      ctx.lineTo(ox + 172, 192);
      ctx.lineTo(ox + 88, 332);
      ctx.lineTo(ox, 332);
      ctx.lineTo(ox + 84, 192);
    } else {
      ctx.moveTo(ox + 172, 52);
      ctx.lineTo(ox + 84, 52);
      ctx.lineTo(ox, 192);
      ctx.lineTo(ox + 84, 332);
      ctx.lineTo(ox + 172, 332);
      ctx.lineTo(ox + 88, 192);
    }
    ctx.closePath();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 5;
    const cg = ctx.createLinearGradient(ox, 52, ox + 172, 332);
    cg.addColorStop(0, '#1d2534');
    cg.addColorStop(0.5, '#10151f');
    cg.addColorStop(1, '#0a0e16');
    ctx.fillStyle = cg;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    // chanfro superior claro
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();
  }

  // Desgaste de pintura: lascas amarelas sobre os chevrons e riscos
  for (let k = 0; k < 90; k++) {
    const x = 76 + rng() * 360;
    const y = 60 + rng() * 264;
    ctx.fillStyle = `rgba(238, 188, 16, ${0.10 + rng() * 0.28})`;
    ctx.fillRect(x, y, 2 + rng() * 7, 1 + rng() * 3);
  }
  for (let k = 0; k < 40; k++) {
    const x = 36 + rng() * (W - 72);
    const y = 36 + rng() * (H - 72);
    ctx.fillStyle = `rgba(24, 28, 36, ${0.12 + rng() * 0.22})`;
    ctx.fillRect(x, y, 1 + rng() * 2, 6 + rng() * 20);
  }

  // Rebites
  for (const [rx, ry] of [[54, 54], [W - 54, 54], [54, H - 54], [W - 54, H - 54]]) {
    drawRivet(ctx, rx, ry, 10);
  }

  tex.anisotropicFilteringLevel = maxAniso;
  tex.update(true);
  return tex;
}

const distanceBoardTexCache = new WeakMap<Scene, Map<string, DynamicTexture>>();

export function createDistanceBoardTexture(scene: Scene, label: string, maxAniso: number): DynamicTexture {
  // The board art is deterministic per label: reuse one texture across the duplicate boards
  // (e.g. the 150 m / 100 m signs on both sides of the track) instead of baking a copy each.
  let perScene = distanceBoardTexCache.get(scene);
  if (!perScene) {
    perScene = new Map();
    distanceBoardTexCache.set(scene, perScene);
  }
  const cached = perScene.get(label);
  if (cached) {
    if (maxAniso > cached.anisotropicFilteringLevel) cached.anisotropicFilteringLevel = maxAniso;
    return cached;
  }
  const W = 320;
  const H = 440;
  const tex = new DynamicTexture(`distTex_${label}`, { width: W, height: H }, scene, true);
  const ctx = tex.getContext() as unknown as Ctx;
  const rng = mulberry32(hashString(`dist:${label}`));

  // Moldura externa escura
  ctx.fillStyle = '#5c1111';
  ctx.fillRect(0, 0, W, H);

  // Painel branco com gradiente
  const panel = ctx.createLinearGradient(0, 0, 0, H);
  panel.addColorStop(0, '#ffffff');
  panel.addColorStop(0.55, '#f1f5f9');
  panel.addColorStop(1, '#dbe2ec');
  ctx.fillStyle = panel;
  ctx.fillRect(12, 12, W - 24, H - 24);

  // Borda vermelha
  ctx.strokeStyle = '#b91c1c';
  ctx.lineWidth = 24;
  roundRectPath(ctx, 16, 16, W - 32, H - 32, 12);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.lineWidth = 2;
  roundRectPath(ctx, 30, 30, W - 60, H - 60, 8);
  ctx.stroke();

  // Faixa vermelha inferior
  ctx.fillStyle = '#b91c1c';
  ctx.fillRect(40, 344, W - 80, 26);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.fillRect(40, 344, W - 80, 4);

  // Texto
  drawFittedText(ctx, label, W / 2, 224, 140, W - 120, {
    weight: 900,
    fill: '#0f172a',
    shadow: false,
  });
  drawFittedText(ctx, 'METROS', W / 2, 296, 52, W - 130, {
    weight: 800,
    spacing: 4,
    fill: '#0f172a',
    shadow: false,
  });

  // Rebites e sujeira sutil
  for (const [rx, ry] of [[38, 38], [W - 38, 38], [38, 314], [W - 38, 314]]) drawRivet(ctx, rx, ry, 5);
  scatterGrime(ctx, 20, 20, W - 40, H - 40, 220, rng, 0.02, 0.05);

  tex.anisotropicFilteringLevel = maxAniso;
  tex.update(true);
  perScene.set(label, tex);
  return tex;
}

/**
 * Tileable 512×512 procedural rock detail albedo (designed to multiply cleanly
 * over per-triangle vertex colors so snow caps remain bright and rock faces
 * gain real crags, fractures, and strata) plus a matching tangent-space normal map.
 */
export function createMountainRockTextures(
  scene: Scene,
  theme: 'coast' | 'alpine' | 'desert',
  maxAniso: number,
): { albedo: DynamicTexture; normal: DynamicTexture } {
  const size = 512;
  const albedo = new DynamicTexture(`mountainRockAlbedo_${theme}`, { width: size, height: size }, scene, true);
  const normal = new DynamicTexture(`mountainRockNormal_${theme}`, { width: size, height: size }, scene, true);

  const aCtx = albedo.getContext() as unknown as Ctx;
  const nCtx = normal.getContext() as unknown as Ctx;
  const aImg = aCtx.createImageData(size, size);
  const nImg = nCtx.createImageData(size, size);
  const aData = aImg.data;
  const nData = nImg.data;

  // Periodic hash-value noise (wraps seamlessly on [0, period) × [0, period)).
  const hashPeriodic = (ix: number, iy: number, periodX: number, periodY: number, seed: number): number => {
    const x = ((ix % periodX) + periodX) % periodX;
    const y = ((iy % periodY) + periodY) % periodY;
    let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1442695041);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };

  const smoothNoise = (u: number, v: number, periodX: number, periodY: number, seed: number): number => {
    const fx = u * periodX;
    const fy = v * periodY;
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    const tx = fx - ix;
    const ty = fy - iy;
    const sx = tx * tx * (3 - 2 * tx);
    const sy = ty * ty * (3 - 2 * ty);
    const n00 = hashPeriodic(ix, iy, periodX, periodY, seed);
    const n10 = hashPeriodic(ix + 1, iy, periodX, periodY, seed);
    const n01 = hashPeriodic(ix, iy + 1, periodX, periodY, seed);
    const n11 = hashPeriodic(ix + 1, iy + 1, periodX, periodY, seed);
    const nx0 = n00 + (n10 - n00) * sx;
    const nx1 = n01 + (n11 - n01) * sx;
    return nx0 + (nx1 - nx0) * sy;
  };

  const isDesert = theme === 'desert';
  const isAlpine = theme === 'alpine';
  const heights = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;

      // Multi-octave organic soil & terrain micro-noise
      const warp = smoothNoise(u, v, 4, 4, 17) * 0.14 - 0.07;
      const macro = smoothNoise(u + warp * 0.5, v + warp * 0.25, 6, 6, 31);
      const mid = smoothNoise(u + warp, v, 14, 14, 59);
      const fine = smoothNoise(u, v, 32, 32, 97);
      const grain = smoothNoise(u, v, 64, 64, 131);

      let h = 0.5;
      let rMul = 1.0;
      let gMul = 1.0;
      let bMul = 1.0;

      if (isDesert) {
        // Sedimentary horizontal sandstone strata + vertical erosion rills
        const bandPos = v * Math.PI * 2;
        const strata =
          0.5 +
          0.26 * Math.sin(bandPos * 5.0 + warp * 8.0) +
          0.14 * Math.sin(bandPos * 13.0 + macro * 2.2) +
          0.10 * Math.cos(bandPos * 23.0 + mid * 1.4);
        const shelf = Math.pow(Math.max(0, Math.min(1, strata)), 1.35);
        const rill = 1.0 - Math.abs(smoothNoise(u, v, 24, 5, 211) * 2 - 1);
        const erosion = Math.pow(rill, 2.2) * 0.28;

        h = shelf * 0.56 + mid * 0.20 + fine * 0.12 + grain * 0.06 - erosion;
        const lum = 0.72 + shelf * 0.28 + (mid - 0.5) * 0.18 + (grain - 0.5) * 0.09 - erosion * 0.55;
        rMul = lum * (1.03 + shelf * 0.03);
        gMul = lum * (0.98 + shelf * 0.02);
        bMul = lum * (0.92 - shelf * 0.02);
      } else if (isAlpine) {
        // Alpine wind-scoured snow ridges & dark peat-earth erosion channels (no giant rock cracks)
        const rill1 = Math.sin((u + warp * 0.55) * Math.PI * 2 * 7.0) * 0.5 + 0.5;
        const rill2 = smoothNoise(u + warp * 0.4, v, 16, 6, 149);
        const soilPatch = smoothNoise(u, v, 9, 9, 193);

        h = macro * 0.36 + rill1 * 0.18 + rill2 * 0.20 + fine * 0.16 + grain * 0.10;
        const lum = 0.80 + macro * 0.14 + (rill2 - 0.5) * 0.12 + (soilPatch - 0.5) * 0.08 + (grain - 0.5) * 0.08;
        rMul = lum * 0.99;
        gMul = lum * 0.99;
        bMul = lum * 1.01;
      } else {
        // Coast: balanced woodland canopy stipple, soft clay strata & fine drainage rills
        // (kept chromatically neutral-bright so lush greens and warm brown soil vertex colors both stay true)
        const soilWarp = smoothNoise(u, v, 5, 5, 41) * 0.10 - 0.05;
        const gullyA = 1.0 - Math.abs(smoothNoise(u + soilWarp, v, 14, 4, 73) * 2 - 1);
        const gullyB = 1.0 - Math.abs(smoothNoise(u - soilWarp * 0.7, v, 24, 6, 149) * 2 - 1);
        const rillCut = Math.pow(1.0 - gullyA, 2.2) * 0.14 + Math.pow(1.0 - gullyB, 2.2) * 0.08;
        const foliageClump = smoothNoise(u, v, 22, 22, 181);
        const canopyFine = smoothNoise(u, v, 48, 48, 227);
        const clayBand = 0.5 + 0.28 * Math.sin(v * Math.PI * 2 * 3.5 + macro * 2.1) + 0.16 * smoothNoise(u, v, 8, 12, 193);

        h =
          macro * 0.26 +
          foliageClump * 0.26 +
          canopyFine * 0.18 +
          clayBand * 0.14 +
          mid * 0.10 +
          grain * 0.06 -
          rillCut;

        const lum =
          0.83 +
          macro * 0.12 +
          (foliageClump - 0.5) * 0.14 +
          (canopyFine - 0.5) * 0.12 +
          (grain - 0.5) * 0.08 -
          rillCut * 0.28;

        // Crisp, clean surface albedo multiplier without muddy brown cast
        rMul = lum * 0.99;
        gMul = lum * 1.01;
        bMul = lum * 0.97;
      }

      heights[idx] = h;
      const o = idx * 4;
      aData[o] = Math.max(0, Math.min(255, Math.round(rMul * 255)));
      aData[o + 1] = Math.max(0, Math.min(255, Math.round(gMul * 255)));
      aData[o + 2] = Math.max(0, Math.min(255, Math.round(bMul * 255)));
      aData[o + 3] = 255;
    }
  }

  // Sobel tangent-space normal map from wrapped heightfield
  const strength = isDesert ? 4.4 : isAlpine ? 2.6 : 2.0;
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const tl = heights[ym * size + xm];
      const t = heights[ym * size + x];
      const tr = heights[ym * size + xp];
      const l = heights[y * size + xm];
      const r = heights[y * size + xp];
      const bl = heights[yp * size + xm];
      const b = heights[yp * size + x];
      const br = heights[yp * size + xp];

      const dX = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dY = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      let nx = -dX;
      let ny = -dY;
      let nz = 1.0;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;

      const o = (y * size + x) * 4;
      nData[o] = Math.round((nx * 0.5 + 0.5) * 255);
      nData[o + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      nData[o + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      nData[o + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  nCtx.putImageData(nImg, 0, 0);

  albedo.wrapU = Texture.WRAP_ADDRESSMODE;
  albedo.wrapV = Texture.WRAP_ADDRESSMODE;
  albedo.anisotropicFilteringLevel = Math.max(1, Math.min(8, maxAniso));
  albedo.update(true);

  normal.wrapU = Texture.WRAP_ADDRESSMODE;
  normal.wrapV = Texture.WRAP_ADDRESSMODE;
  normal.anisotropicFilteringLevel = Math.max(1, Math.min(8, maxAniso));
  normal.update(true);

  return { albedo, normal };
}

export interface MountainSplatTextures {
  grassAlbedo: DynamicTexture;
  grassNormal: DynamicTexture;
  soilAlbedo: DynamicTexture;
  soilNormal: DynamicTexture;
  cliffAlbedo: DynamicTexture;
  cliffNormal: DynamicTexture;
  crestAlbedo: DynamicTexture;
  crestNormal: DynamicTexture;
}

/**
 * Generates 4 high-resolution (512x512) seamless procedural PBR texture pairs
 * (Albedo + Sobel Tangent Normal) for world-space triplanar mountain splatting:
 * 1) Grass & coastal shrubs (gentle base)
 * 2) Packed dirt & crushed gravel (mid slopes)
 * 3) Stratified cliff rock (steep walls)
 * 4) Crest moss & pale weathered limestone (or Alpine snowpack)
 */
export function createMountainSplatTextures(
  scene: Scene,
  theme: 'coast' | 'alpine' | 'desert',
  maxAniso: number,
): MountainSplatTextures {
  const size = 512;
  const isAlpine = theme === 'alpine';
  const aniso = Math.max(1, Math.min(8, maxAniso));

  const hashPeriodic = (ix: number, iy: number, periodX: number, periodY: number, seed: number): number => {
    const x = ((ix % periodX) + periodX) % periodX;
    const y = ((iy % periodY) + periodY) % periodY;
    let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1442695041);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };

  const smoothNoise = (u: number, v: number, periodX: number, periodY: number, seed: number): number => {
    const fx = u * periodX;
    const fy = v * periodY;
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    const tx = fx - ix;
    const ty = fy - iy;
    const sx = tx * tx * (3 - 2 * tx);
    const sy = ty * ty * (3 - 2 * ty);
    const n00 = hashPeriodic(ix, iy, periodX, periodY, seed);
    const n10 = hashPeriodic(ix + 1, iy, periodX, periodY, seed);
    const n01 = hashPeriodic(ix, iy + 1, periodX, periodY, seed);
    const n11 = hashPeriodic(ix + 1, iy + 1, periodX, periodY, seed);
    const nx0 = n00 + (n10 - n00) * sx;
    const nx1 = n01 + (n11 - n01) * sx;
    return nx0 + (nx1 - nx0) * sy;
  };

  // Seamless periodic cellular Voronoi stone/clump helper (returns closest edge distance + cell ID)
  const voronoiCell = (u: number, v: number, cells: number, seed: number): { d1: number; edge: number; id: number } => {
    const fx = u * cells;
    const fy = v * cells;
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    let d1 = 99;
    let d2 = 99;
    let bestId = 0;
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        const cx = ix + ox;
        const cy = iy + oy;
        const jx = hashPeriodic(cx, cy, cells, cells, seed);
        const jy = hashPeriodic(cx, cy, cells, cells, seed + 97);
        const dx = cx + jx - fx;
        const dy = cy + jy - fy;
        const d = dx * dx + dy * dy;
        if (d < d1) {
          d2 = d1;
          d1 = d;
          bestId = hashPeriodic(cx, cy, cells, cells, seed + 211);
        } else if (d < d2) {
          d2 = d;
        }
      }
    }
    const sd1 = Math.sqrt(d1);
    const sd2 = Math.sqrt(d2);
    return { d1: sd1, edge: sd2 - sd1, id: bestId };
  };

  const clamp255 = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));
  const mix = (a: number, b: number, t: number): number => a + (b - a) * (t < 0 ? 0 : t > 1 ? 1 : t);
  const smoothstep = (e0: number, e1: number, x: number): number => {
    const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };

  const buildLayer = (
    layerKey: string,
    normalStrength: number,
    evalPixel: (
      u: number,
      v: number,
      outRgb: [number, number, number],
    ) => number,
  ): { albedo: DynamicTexture; normal: DynamicTexture } => {
    const albedo = new DynamicTexture(`mtnSplat_${theme}_${layerKey}_alb`, { width: size, height: size }, scene, true);
    const normal = new DynamicTexture(`mtnSplat_${theme}_${layerKey}_nrm`, { width: size, height: size }, scene, true);
    const aCtx = albedo.getContext() as unknown as Ctx;
    const nCtx = normal.getContext() as unknown as Ctx;
    const aImg = aCtx.createImageData(size, size);
    const nImg = nCtx.createImageData(size, size);
    const aData = aImg.data;
    const nData = nImg.data;
    const heights = new Float32Array(size * size);
    const rgb: [number, number, number] = [0, 0, 0];

    for (let y = 0; y < size; y++) {
      const v = y / size;
      const row = y * size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const idx = row + x;
        heights[idx] = evalPixel(u, v, rgb);
        const o = idx * 4;
        aData[o] = clamp255(rgb[0]);
        aData[o + 1] = clamp255(rgb[1]);
        aData[o + 2] = clamp255(rgb[2]);
        aData[o + 3] = 255;
      }
    }

    for (let y = 0; y < size; y++) {
      const ym = (y - 1 + size) % size;
      const yp = (y + 1) % size;
      for (let x = 0; x < size; x++) {
        const xm = (x - 1 + size) % size;
        const xp = (x + 1) % size;
        const tl = heights[ym * size + xm];
        const t = heights[ym * size + x];
        const tr = heights[ym * size + xp];
        const l = heights[y * size + xm];
        const r = heights[y * size + xp];
        const bl = heights[yp * size + xm];
        const b = heights[yp * size + x];
        const br = heights[yp * size + xp];

        const dX = (tr + 2 * r + br - (tl + 2 * l + bl)) * normalStrength;
        const dY = (bl + 2 * b + br - (tl + 2 * t + tr)) * normalStrength;
        let nx = -dX;
        let ny = -dY;
        let nz = 1.0;
        const len = Math.hypot(nx, ny, nz) || 1;
        nx /= len;
        ny /= len;
        nz /= len;

        const o = (y * size + x) * 4;
        nData[o] = Math.round((nx * 0.5 + 0.5) * 255);
        nData[o + 1] = Math.round((ny * 0.5 + 0.5) * 255);
        nData[o + 2] = Math.round((nz * 0.5 + 0.5) * 255);
        nData[o + 3] = 255;
      }
    }

    aCtx.putImageData(aImg, 0, 0);
    nCtx.putImageData(nImg, 0, 0);
    albedo.wrapU = Texture.WRAP_ADDRESSMODE;
    albedo.wrapV = Texture.WRAP_ADDRESSMODE;
    albedo.anisotropicFilteringLevel = aniso;
    albedo.update(true);

    normal.wrapU = Texture.WRAP_ADDRESSMODE;
    normal.wrapV = Texture.WRAP_ADDRESSMODE;
    normal.anisotropicFilteringLevel = aniso;
    normal.update(true);
    return { albedo, normal };
  };

  // 1. Grass & Highland Shrub Layer
  const grass = buildLayer('grass', isAlpine ? 2.6 : 3.1, (u, v, out) => {
    const macro = smoothNoise(u, v, 5, 5, 11);
    const shrub = smoothNoise(u, v, 14, 14, 37);
    const tuft = smoothNoise(u, v, 32, 32, 73);
    const blades = smoothNoise(u, v, 72, 72, 139);
    const dryPatch = smoothstep(0.62, 0.85, smoothNoise(u, v, 7, 7, 181));

    if (isAlpine) {
      const t = macro * 0.45 + shrub * 0.35 + blades * 0.2;
      out[0] = mix(42, 82, t) + dryPatch * 14;
      out[1] = mix(64, 108, t) + dryPatch * 10;
      out[2] = mix(38, 66, t);
      return shrub * 0.45 + tuft * 0.35 + blades * 0.2;
    }

    // Harmonized directly with trackside coastal grass (#2e5e22 .. #6ca23e) + darker shrub crowns
    const clumpShade = smoothstep(0.32, 0.78, shrub * 0.65 + tuft * 0.35);
    const deepR = 34;
    const deepG = 72;
    const deepB = 24;
    const midR = 68;
    const midG = 124;
    const midB = 42;
    const sunR = 104;
    const sunG = 154;
    const sunB = 58;

    let r = mix(deepR, midR, clumpShade);
    let g = mix(deepG, midG, clumpShade);
    let b = mix(deepB, midB, clumpShade);

    const sunHit = smoothstep(0.45, 0.9, macro * 0.55 + blades * 0.45);
    r = mix(r, sunR, sunHit * 0.55);
    g = mix(g, sunG, sunHit * 0.55);
    b = mix(b, sunB, sunHit * 0.55);

    // Subtle warm sage shrub accents
    r = mix(r, 114, dryPatch * 0.28);
    g = mix(g, 128, dryPatch * 0.22);
    b = mix(b, 60, dryPatch * 0.25);

    out[0] = r;
    out[1] = g;
    out[2] = b;
    return macro * 0.22 + shrub * 0.42 + tuft * 0.24 + blades * 0.12;
  });

  // 2. Packed Dirt & Gravel Layer (mid-slopes & trails)
  const soil = buildLayer('soil', 3.7, (u, v, out) => {
    const warp = (smoothNoise(u, v, 5, 5, 23) - 0.5) * 0.12;
    const loam = smoothNoise(u + warp, v, 8, 8, 53);
    const rill = 1.0 - Math.abs(smoothNoise(u + warp * 0.8, v, 16, 5, 89) * 2 - 1);
    const fineGrit = smoothNoise(u, v, 48, 48, 131);
    const pebbleA = voronoiCell(u, v, 20, 167);
    const pebbleB = voronoiCell(u, v, 38, 229);

    const stoneMaskA = smoothstep(0.05, 0.18, pebbleA.edge) * (pebbleA.id > 0.38 ? 1 : 0);
    const stoneMaskB = smoothstep(0.06, 0.19, pebbleB.edge) * (pebbleB.id > 0.46 ? 1 : 0);
    const pebbleLift = Math.max(stoneMaskA * 0.85, stoneMaskB * 0.65);

    let r = isAlpine ? mix(62, 92, loam) : mix(88, 132, loam);
    let g = isAlpine ? mix(56, 82, loam) : mix(65, 98, loam);
    let b = isAlpine ? mix(49, 72, loam) : mix(43, 66, loam);

    // Rainwater erosion streaks
    const rillDark = smoothstep(0.42, 0.92, rill) * 0.24;
    r *= 1 - rillDark;
    g *= 1 - rillDark;
    b *= 1 - rillDark;

    // Scattered multi-tone gravel stones
    const stoneTone = pebbleA.id * 0.6 + pebbleB.id * 0.4;
    const pR = isAlpine ? mix(88, 132, stoneTone) : mix(108, 164, stoneTone);
    const pG = isAlpine ? mix(91, 136, stoneTone) : mix(100, 152, stoneTone);
    const pB = isAlpine ? mix(96, 144, stoneTone) : mix(88, 132, stoneTone);

    r = mix(r, pR, pebbleLift) + (fineGrit - 0.5) * 18;
    g = mix(g, pG, pebbleLift) + (fineGrit - 0.5) * 16;
    b = mix(b, pB, pebbleLift) + (fineGrit - 0.5) * 14;

    out[0] = r;
    out[1] = g;
    out[2] = b;
    return loam * 0.24 + (1 - rillDark) * 0.22 + pebbleLift * 0.38 + fineGrit * 0.16;
  });

  // 3. Stratified Cliff Rock Layer (steep slopes & cliff faces)
  const cliff = buildLayer('cliff', 5.2, (u, v, out) => {
    const fold = (smoothNoise(u, v, 4, 4, 41) - 0.5) * 0.16;
    const foldFine = (smoothNoise(u, v, 10, 10, 79) - 0.5) * 0.05;
    const vy = v + fold + foldFine;

    // Sedimentary strata ledges (horizontal along world Y on cliff faces)
    const band1 = Math.sin(vy * Math.PI * 2 * 6.0) * 0.5 + 0.5;
    const band2 = Math.sin(vy * Math.PI * 2 * 15.0 + fold * 6.0) * 0.5 + 0.5;
    const band3 = smoothNoise(u, vy, 6, 26, 113);
    const strata = Math.pow(Math.max(0, Math.min(1, band1 * 0.5 + band2 * 0.3 + band3 * 0.2)), 1.28);

    // Vertical weathering fractures & runoff crevices
    const crackRaw = Math.abs(smoothNoise(u + fold * 0.5, v, 14, 4, 151) * 2 - 1);
    const crack = smoothstep(0.0, 0.14, crackRaw);
    const streak = smoothstep(0.55, 0.92, smoothNoise(u, v, 18, 3, 199));
    const grain = smoothNoise(u, v, 56, 56, 239);
    const ironOchre = smoothstep(0.52, 0.85, smoothNoise(u, vy, 5, 10, 271));

    let r: number;
    let g: number;
    let b: number;
    if (isAlpine) {
      r = mix(62, 118, strata);
      g = mix(66, 124, strata);
      b = mix(74, 134, strata);
    } else {
      r = mix(72, 132, strata);
      g = mix(65, 120, strata);
      b = mix(57, 105, strata);
      // Warm ochre mineral strata accents
      r = mix(r, 146, ironOchre * 0.32);
      g = mix(g, 116, ironOchre * 0.26);
      b = mix(b, 84, ironOchre * 0.18);
    }

    // Darken crevices & rainwater streaks for crisp macro relief
    const ao = (0.58 + 0.42 * crack) * (1 - streak * 0.22);
    r = r * ao + (grain - 0.5) * 16;
    g = g * ao + (grain - 0.5) * 15;
    b = b * ao + (grain - 0.5) * 14;

    out[0] = r;
    out[1] = g;
    out[2] = b;
    return strata * 0.52 * crack + grain * 0.16 + band3 * 0.22 - streak * 0.12;
  });

  // 4. Crest Layer: Highland Moss & Pale Weathered Limestone (Coast) / Wind-Scoured Snowpack (Alpine)
  const crest = buildLayer('crest', isAlpine ? 2.2 : 3.6, (u, v, out) => {
    const macro = smoothNoise(u, v, 6, 6, 61);
    const mid = smoothNoise(u, v, 16, 16, 107);
    const fine = smoothNoise(u, v, 44, 44, 173);

    if (isAlpine) {
      const wind = smoothNoise(u * 1.4, v * 0.7, 12, 6, 211);
      const drift = wind * 0.5 + macro * 0.3 + fine * 0.2;
      out[0] = mix(196, 244, drift);
      out[1] = mix(212, 248, drift);
      out[2] = mix(228, 254, drift);
      return drift * 0.75 + fine * 0.25;
    }

    // Pale weathered limestone/granite rock + mossy summit pockets + sunlit lichen
    const mossPatch = smoothstep(0.42, 0.68, macro * 0.6 + mid * 0.4);
    const lichenSpot = smoothstep(0.68, 0.90, smoothNoise(u, v, 24, 24, 257));
    const pit = smoothNoise(u, v, 36, 36, 283);

    let r = mix(118, 166, mid * 0.65 + pit * 0.35);
    let g = mix(114, 160, mid * 0.65 + pit * 0.35);
    let b = mix(102, 144, mid * 0.65 + pit * 0.35);

    // Rich highland moss cushions
    const mR = mix(64, 96, fine);
    const mG = mix(94, 128, fine);
    const mB = mix(42, 62, fine);
    r = mix(r, mR, mossPatch * 0.82);
    g = mix(g, mG, mossPatch * 0.82);
    b = mix(b, mB, mossPatch * 0.82);

    // Golden-olive rock lichen flecks
    r = mix(r, 152, lichenSpot * 0.38);
    g = mix(g, 142, lichenSpot * 0.38);
    b = mix(b, 92, lichenSpot * 0.38);

    out[0] = r + (fine - 0.5) * 14;
    out[1] = g + (fine - 0.5) * 14;
    out[2] = b + (fine - 0.5) * 12;
    return (1 - mossPatch) * (mid * 0.38 + pit * 0.24) + mossPatch * (0.48 + fine * 0.32);
  });

  return {
    grassAlbedo: grass.albedo,
    grassNormal: grass.normal,
    soilAlbedo: soil.albedo,
    soilNormal: soil.normal,
    cliffAlbedo: cliff.albedo,
    cliffNormal: cliff.normal,
    crestAlbedo: crest.albedo,
    crestNormal: crest.normal,
  };
}


