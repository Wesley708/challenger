import { DynamicTexture, Scene, Texture } from '@babylonjs/core';
import type { GantryTelemetryState } from './worldMap';

export function createPineBarkTextures(scene: Scene, maxAniso: number): { albedo: DynamicTexture; bump: DynamicTexture } {
  const size = 256;
  const albedo = new DynamicTexture('pineBarkTex', { width: size, height: size }, scene, true);
  const bump = new DynamicTexture('pineBarkBumpTex', { width: size, height: size }, scene, true);
  const aCtx = albedo.getContext() as unknown as CanvasRenderingContext2D;
  const bCtx = bump.getContext() as unknown as CanvasRenderingContext2D;

  aCtx.fillStyle = '#472c1e';
  aCtx.fillRect(0, 0, size, size);

  bCtx.fillStyle = '#8080ff';
  bCtx.fillRect(0, 0, size, size);

  for (let i = 0; i < 480; i++) {
    const x = (i * 37) % size;
    const y = (i * 61) % size;
    const w = 3 + (i % 7);
    const h = 24 + (i % 48);
    const isFissure = i % 3 === 0;
    aCtx.fillStyle = isFissure ? 'rgba(20, 13, 10, 0.78)' : 'rgba(116, 74, 50, 0.54)';
    aCtx.fillRect(x, y, w, h);
    aCtx.fillRect(x, y - size, w, h);

    bCtx.fillStyle = isFissure ? 'rgb(90, 128, 228)' : 'rgb(162, 136, 245)';
    bCtx.fillRect(x, y, w, h);
    bCtx.fillRect(x, y - size, w, h);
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
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;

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
 */
export function createPalmFrondTexture(scene: Scene, maxAniso: number): DynamicTexture {
  const size = 256;
  const tex = new DynamicTexture('palmFrondTex', { width: size, height: size }, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, size, size);

  ctx.strokeStyle = '#7ea64e';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(size * 0.5, size);
  ctx.lineTo(size * 0.5, 10);
  ctx.stroke();

  for (let y = 20; y < size - 14; y += 7) {
    const t = y / size;
    const spread = Math.sin(t * Math.PI) * (size * 0.45) + 12;
    ctx.strokeStyle = t < 0.4 ? '#6ea64c' : '#52873a';
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.moveTo(size * 0.5, y);
    ctx.quadraticCurveTo(size * 0.5 - spread * 0.55, y - 10, size * 0.5 - spread, y + 6);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(size * 0.5, y);
    ctx.quadraticCurveTo(size * 0.5 + spread * 0.55, y - 10, size * 0.5 + spread, y + 6);
    ctx.stroke();
  }

  tex.hasAlpha = true;
  tex.anisotropicFilteringLevel = maxAniso;
  tex.update(true);
  return tex;
}

/**
 * Clean Stylized Low-Poly Racing Asphalt Texture:
 * - Smooth matte medium slate-grey (#848994) matching low-poly style without noisy grain
 * - Subtle smooth longitudinal rubber tire grooves along the racing lanes
 * - Crisp solid white edge boundary lines and dashed center line
 */
export function createLowPolyAsphaltTexture(
  scene: Scene,
  maxAniso: number,
  lowRes: boolean,
): DynamicTexture {
  const size = lowRes ? 512 : 1024;
  const albedo = new DynamicTexture('asphaltTex', { width: size, height: size }, scene, true);
  const ctx = albedo.getContext() as unknown as CanvasRenderingContext2D;

  // Base fosca cinza-asfalto low-poly com escuridão reduzida em 20% (#848994)
  ctx.fillStyle = '#848994';
  ctx.fillRect(0, 0, size, size);

  // Faixas longitudinais sutis de desgaste de pneu ao longo das duas pistas
  for (const laneU of [0.21, 0.34, 0.66, 0.79]) {
    const cx = laneU * size;
    const halfW = size * 0.048;
    const gTrack = ctx.createLinearGradient(cx - halfW, 0, cx + halfW, 0);
    gTrack.addColorStop(0, 'rgba(104, 109, 120, 0.0)');
    gTrack.addColorStop(0.5, 'rgba(104, 109, 120, 0.28)');
    gTrack.addColorStop(1, 'rgba(104, 109, 120, 0.0)');
    ctx.fillStyle = gTrack;
    ctx.fillRect(cx - halfW, 0, halfW * 2, size);
  }

  // Faixas brancas laterais contínuas bem nítidas
  const edgeOffset = Math.round(size * 0.022);
  const edgeThick = Math.max(5, Math.round(size * 0.015));
  ctx.fillStyle = '#f4f6fa';
  ctx.fillRect(edgeOffset, 0, edgeThick, size);
  ctx.fillRect(size - edgeOffset - edgeThick, 0, edgeThick, size);

  // Faixa central branca tracejada bem nítida
  const dashW = Math.max(4, Math.round(size * 0.014));
  const dashH = Math.round(size * 0.25);
  ctx.fillRect(size * 0.5 - dashW * 0.5, Math.round(size * 0.08), dashW, dashH);
  ctx.fillRect(size * 0.5 - dashW * 0.5, Math.round(size * 0.58), dashW, dashH);

  albedo.wrapU = Texture.CLAMP_ADDRESSMODE;
  albedo.wrapV = Texture.WRAP_ADDRESSMODE;
  albedo.anisotropicFilteringLevel = maxAniso;
  albedo.update(true);

  return albedo;
}

/**
 * Clean longitudinal dual-tire skid-mark texture for corners and braking zones.
 */
export function createSkidMarkTexture(scene: Scene, maxAniso: number): DynamicTexture {
  const tex = new DynamicTexture('skidMarkTex', { width: 256, height: 256 }, scene, true);
  const ctx = tex.getContext();
  ctx.clearRect(0, 0, 256, 256);

  for (const cx of [54, 202]) {
    const g = ctx.createLinearGradient(cx - 34, 0, cx + 34, 0);
    g.addColorStop(0, 'rgba(20, 22, 28, 0)');
    g.addColorStop(0.26, 'rgba(22, 24, 30, 0.58)');
    g.addColorStop(0.5, 'rgba(18, 20, 26, 0.78)');
    g.addColorStop(0.74, 'rgba(22, 24, 30, 0.58)');
    g.addColorStop(1, 'rgba(20, 22, 28, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - 34, 0, 68, 256);
  }

  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.anisotropicFilteringLevel = maxAniso;
  tex.update(true);
  return tex;
}





/**
 * Paved pit lane plaza floor with concrete expansion seams, yellow hazard zones,
 * 4 illuminated pit-stop bay boxes, red pit-lane lane divider, and realistic oil/tire wear.
 */
export function createPlazaTexture(scene: Scene, maxAniso: number): DynamicTexture {
  const size = 512;
  const tex = new DynamicTexture('plazaTex', { width: size, height: size }, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;

  // Industrial concrete slab color
  ctx.fillStyle = '#252a34';
  ctx.fillRect(0, 0, size, size);

  // Concrete slabs expansion grid with black bitumen joints
  ctx.strokeStyle = '#101319';
  ctx.lineWidth = 3;
  const grid = 64;
  for (let p = 0; p <= size; p += grid) {
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  // Concrete micro-speckle
  for (let i = 0; i < 4500; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const v = 46 + Math.floor(Math.random() * 44);
    ctx.fillStyle = `rgba(${v}, ${v + 3}, ${v + 6}, 0.35)`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Red & white FIA pit lane fast-lane boundary line
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(size - 52, 0, 10, size);
  ctx.fillStyle = '#f8fafc';
  for (let y = 0; y < size; y += 36) {
    ctx.fillRect(size - 52, y, 10, 18);
  }

  // Yellow & black hazard stripes along pit entrance edge
  ctx.fillStyle = '#eab308';
  ctx.fillRect(size - 28, 0, 24, size);
  ctx.fillStyle = '#111827';
  for (let y = -20; y < size + 40; y += 32) {
    ctx.beginPath();
    ctx.moveTo(size - 28, y);
    ctx.lineTo(size - 4, y + 24);
    ctx.lineTo(size - 4, y + 36);
    ctx.lineTo(size - 28, y + 12);
    ctx.closePath();
    ctx.fill();
  }

  // 4 Pit Stop Bays aligned with the illuminated 4-bay Pit Complex
  const boxLabels = ['BOX 01', 'BOX 02', 'BOX 03', 'BOX 04'];
  for (let i = 0; i < 4; i++) {
    const by = 48 + i * 108;
    ctx.fillStyle = 'rgba(245, 186, 38, 0.08)';
    ctx.fillRect(28, by, 195, 84);
    ctx.strokeStyle = 'rgba(245, 186, 38, 0.88)';
    ctx.lineWidth = 4;
    ctx.strokeRect(28, by, 195, 84);

    ctx.fillStyle = '#fbbf24';
    ctx.font = 'bold 30px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(boxLabels[i], 126, by + 52);
  }

  // Black oil leaks & tire burnout stains near garage aprons
  ctx.fillStyle = 'rgba(8, 10, 14, 0.62)';
  for (let b = 0; b < 14; b++) {
    const bx = 230 + ((b * 37) % 180);
    const by = 40 + ((b * 53) % 430);
    ctx.beginPath();
    ctx.ellipse(bx, by, 16 + (b % 4) * 8, 8 + (b % 3) * 6, b * 0.4, 0, Math.PI * 2);
    ctx.fill();
  }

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
  const width = 1024;
  const height = 128;
  const tex = new DynamicTexture(name, { width, height }, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, width, height);

  const panels = [
    { brand: 'MOPAR', sub: 'HEMI 426', bg: '#0b1325', fg: '#38bdf8', stripe: '#dc2626' },
    { brand: 'GOODYEAR', sub: 'RACING EAGLE', bg: '#111827', fg: '#facc15', stripe: '#2563eb' },
    { brand: 'DODGE R/T', sub: 'MUSCLE DIVISION', bg: '#1a0b0e', fg: '#f8fafc', stripe: '#ef4444' },
    { brand: 'PENNZOIL', sub: 'SYNTHETIC PRO', bg: '#1e1b08', fg: '#fde047', stripe: '#dc2626' },
  ];

  const pw = width / panels.length;
  for (let i = 0; i < panels.length; i++) {
    const p = panels[i];
    const x0 = i * pw;
    ctx.fillStyle = p.bg;
    ctx.fillRect(x0, 0, pw, height);

    // Top & bottom red/white FIA safety kerbing band
    ctx.fillStyle = i % 2 === 0 ? '#dc2626' : '#f1f5f9';
    ctx.fillRect(x0, 0, pw, 12);
    ctx.fillStyle = i % 2 === 0 ? '#f1f5f9' : '#dc2626';
    ctx.fillRect(x0, height - 10, pw, 10);

    // Diagonal racing accent slash
    ctx.fillStyle = p.stripe;
    ctx.beginPath();
    ctx.moveTo(x0 + 8, 12);
    ctx.lineTo(x0 + 26, 12);
    ctx.lineTo(x0 + 16, height - 10);
    ctx.lineTo(x0, height - 10);
    ctx.closePath();
    ctx.fill();

    // Panel divider seam
    ctx.fillStyle = '#020617';
    ctx.fillRect(x0, 0, 3, height);

    ctx.fillStyle = p.fg;
    ctx.font = '900 34px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(p.brand, x0 + pw * 0.54, 68);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = 'bold 15px sans-serif';
    ctx.fillText(p.sub, x0 + pw * 0.54, 98);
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
  const tex = new DynamicTexture(`pitWallTex_${bayLabel}`, { width: 512, height: 256 }, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;

  // Bright clean motorsport garage wall
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(0, 0, 512, 256);

  // Upper shadow & lower dark epoxy dado wainscoting
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 176, 512, 80);

  // Checkered racing trim stripe separating wall & dado
  const sq = 16;
  for (let x = 0; x < 512; x += sq) {
    ctx.fillStyle = (x / sq) % 2 === 0 ? '#0f172a' : '#f8fafc';
    ctx.fillRect(x, 162, sq, 14);
  }

  // Team color racing stripe
  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 34, 512, 22);

  // Large Pit Box Number & Team Banner
  ctx.fillStyle = '#0f172a';
  ctx.font = '900 68px monospace';
  ctx.textAlign = 'left';
  ctx.fillText(bayLabel, 28, 128);

  ctx.fillStyle = accentHex;
  ctx.font = '900 32px sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(teamName, 484, 114);

  ctx.fillStyle = '#334155';
  ctx.font = 'bold 18px sans-serif';
  ctx.fillText('PIT STOP & TELEMETRIA', 484, 144);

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
  const tex = new DynamicTexture(name, { width: 512, height: 128 }, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;

  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, 512, 128);

  // Racing colored slash stripes
  ctx.fillStyle = accentColor;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(28, 0);
  ctx.lineTo(8, 128);
  ctx.lineTo(0, 128);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = mainColor;
  ctx.beginPath();
  ctx.moveTo(24, 0);
  ctx.lineTo(44, 0);
  ctx.lineTo(24, 128);
  ctx.lineTo(4, 128);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = mainColor;
  ctx.font = '900 48px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(brand, 268, 68);

  ctx.fillStyle = '#94a3b8';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText(sub, 268, 104);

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

export function drawStartChronoPanel(tex: DynamicTexture, formattedTime = '00:00.00'): void {
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  const W = 512;
  const H = 160;

  ctx.fillStyle = '#070b14';
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = 'rgba(255, 207, 112, 0.38)';
  ctx.lineWidth = 4;
  ctx.strokeRect(7, 7, W - 14, H - 14);

  ctx.fillStyle = '#ffcf70';
  ctx.font = 'bold 83px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(formattedTime, W / 2, H / 2 + 4);
  ctx.textBaseline = 'alphabetic';

  tex.update(false);
}

export function drawStartBannerPanel(tex: DynamicTexture, title: string, subtitle: string, bg: string): void {
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  const W = 512;
  const H = 160;

  ctx.fillStyle = '#090d16';
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = bg;
  ctx.fillRect(10, 10, W - 20, H - 20);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
  ctx.lineWidth = 4;
  ctx.strokeRect(10, 10, W - 20, H - 20);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 34px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, W / 2, 62);

  ctx.fillStyle = '#fde68a';
  ctx.font = 'bold 20px monospace';
  ctx.fillText(subtitle, W / 2, 112);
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
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  const W = 512;
  const H = 160;

  ctx.fillStyle = '#060a14';
  ctx.fillRect(0, 0, W, H);

  const frameColor =
    state.phase === 'countdown'
      ? '#ef4444'
      : state.phase === 'racing' && state.isGreen
        ? '#22c55e'
        : accentHex;

  ctx.strokeStyle = frameColor;
  ctx.lineWidth = 6;
  ctx.strokeRect(5, 5, W - 10, H - 10);

  ctx.fillStyle = 'rgba(30, 58, 138, 0.35)';
  ctx.fillRect(8, 8, W - 16, 36);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 21px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, W / 2, 26);

  const clockStr =
    state.phase === 'ready' || state.phase === 'countdown'
      ? '00:00.00'
      : state.raceFinished
        ? formatChronoMs(state.totalRaceMs)
        : formatChronoMs(state.lapTimeMs);

  ctx.fillStyle =
    state.phase === 'countdown'
      ? '#f87171'
      : state.phase === 'racing' && state.isGreen
        ? '#4ade80'
        : '#fbbf24';
  ctx.font = 'bold 52px monospace';
  ctx.fillText(clockStr, W / 2, 82);

  const footerText =
    state.phase === 'ready'
      ? `GRID PRONTO · ${state.totalRacers} CARROS`
      : state.phase === 'countdown'
        ? `LARGADA · LUZES ${state.litRedCount}/5`
        : state.raceFinished
          ? `FINAL ${state.position}º/${state.totalRacers} · MELHOR ${state.bestLapMs ? formatChronoMs(state.bestLapMs) : '--:--.--'}`
          : `VOLTA ${state.lap}/${state.totalLaps} · ${state.position}º/${state.totalRacers} · MELHOR ${state.bestLapMs ? formatChronoMs(state.bestLapMs) : '--:--.--'}`;

  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 18px monospace';
  ctx.fillText(footerText, W / 2, 134);
  ctx.textBaseline = 'alphabetic';

  tex.update(false);
}



export function createWaterTexture(scene: Scene, maxAniso: number): DynamicTexture {
  const size = 512;
  const tex = new DynamicTexture('waterTex', { width: size, height: size }, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;

  const palette = [
    '#1476b4',
    '#1a88c8',
    '#229bd8',
    '#2fafe4',
    '#12689e',
    '#43c2ee',
    '#1e92cf',
  ];

  ctx.fillStyle = '#1b8cc9';
  ctx.fillRect(0, 0, size, size);

  const { pts, tris } = SHARED_LOWPOLY_WATER_GRID;
  for (let t = 0; t < tris.length; t++) {
    const [i0, i1, i2, seed] = tris[t];
    const p0 = pts[i0];
    const p1 = pts[i1];
    const p2 = pts[i2];
    const col = palette[Math.floor(seed * palette.length) % palette.length];
    const foamEdge = seed > 0.72;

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
        ctx.fillStyle = col;
        ctx.fill();
        ctx.strokeStyle = foamEdge ? 'rgba(218, 248, 255, 0.56)' : 'rgba(130, 222, 255, 0.24)';
        ctx.lineWidth = foamEdge ? 2.2 : 1.2;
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

export function createSignTexture(
  scene: Scene,
  name: string,
  title: string,
  subtitle: string,
  bg = '#14532d',
  maxAniso = 4,
): DynamicTexture {
  const tex = new DynamicTexture(name, { width: 512, height: 160 }, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 160);
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, 492, 140);
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 44px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(title, 256, 76);
  ctx.fillStyle = '#fcd34d';
  ctx.font = 'bold 26px sans-serif';
  ctx.fillText(subtitle, 256, 122);
  tex.anisotropicFilteringLevel = maxAniso;
  tex.update(true);
  return tex;
}

export function createCheckeredLineTexture(scene: Scene, maxAniso: number): DynamicTexture {
  const tex = new DynamicTexture('checkerTex', { width: 512, height: 128 }, scene, true);
  const ctx = tex.getContext();
  const cols = 16;
  const rows = 4;
  const cw = 512 / cols;
  const ch = 128 / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#f1f5f9' : '#111827';
      ctx.fillRect(c * cw, r * ch, cw, ch);
    }
  }
  tex.anisotropicFilteringLevel = maxAniso;
  tex.update(true);
  return tex;
}

export function createChevronTexture(
  scene: Scene,
  maxAniso: number,
  direction: 'left' | 'right',
): DynamicTexture {
  const tex = new DynamicTexture(`chevronTex_${direction}`, { width: 256, height: 192 }, scene, true);
  const ctx = tex.getContext();
  ctx.fillStyle = '#facc15';
  ctx.fillRect(0, 0, 256, 192);
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, 246, 182);

  ctx.fillStyle = '#111827';
  for (const ox of [38, 132]) {
    ctx.beginPath();
    if (direction === 'right') {
      ctx.moveTo(ox, 26);
      ctx.lineTo(ox + 44, 26);
      ctx.lineTo(ox + 86, 96);
      ctx.lineTo(ox + 44, 166);
      ctx.lineTo(ox, 166);
      ctx.lineTo(ox + 42, 96);
    } else {
      ctx.moveTo(ox + 86, 26);
      ctx.lineTo(ox + 42, 26);
      ctx.lineTo(ox, 96);
      ctx.lineTo(ox + 42, 166);
      ctx.lineTo(ox + 86, 166);
      ctx.lineTo(ox + 44, 96);
    }
    ctx.closePath();
    ctx.fill();
  }
  tex.anisotropicFilteringLevel = maxAniso;
  tex.update(true);
  return tex;
}

export function createDistanceBoardTexture(scene: Scene, label: string, maxAniso: number): DynamicTexture {
  const tex = new DynamicTexture(`distTex_${label}`, { width: 160, height: 220 }, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 160, 220);
  ctx.strokeStyle = '#b91c1c';
  ctx.lineWidth = 12;
  ctx.strokeRect(6, 6, 148, 208);
  ctx.fillStyle = '#b91c1c';
  ctx.fillRect(16, 168, 128, 14);
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 64px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(label, 80, 108);
  ctx.font = 'bold 26px sans-serif';
  ctx.fillText('METROS', 80, 145);
  tex.anisotropicFilteringLevel = maxAniso;
  tex.update(true);
  return tex;
}

