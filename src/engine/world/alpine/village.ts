// ————————————————————————————————————————————————————————————————————————————
// ALPINE SCENERY — alpine village: 5 wooden chalets + "REFÚGIO PICO GLACIAL"
// (2 floors), warm glowing windows, stone plinths, snow-blanketed gable roofs,
// balconies, chimneys (smoke anchors), string-light poles with bunting and fire
// barrels in front of the refuge.
// Everything is merged into 4 meshes: chalets (vc), refuge (vc), windows (amber
// emissive), warm lights/fire (brighter emissive). Anchored on the straightest
// spot around VILLAGE_ANCHOR.progress.
// ————————————————————————————————————————————————————————————————————————————
import { Mesh, PBRMaterial, Scene, ShadowGenerator, TransformNode } from '@babylonjs/core';
import { GeoBuilder, hash01, type RGB } from './geometry';
import {
  C_BLUE, C_CHARCOAL, C_CREAM, C_ORANGE, C_PINE, C_RED, C_ROOF, C_ROOF_DARK,
  C_SNOW, C_SNOW_BRIGHT, C_SNOW_SHADE, C_STONE, C_STONE_DARK, C_WOOD, C_WOOD_DARK,
  C_WOOD_LIGHT, C_YELLOW,
} from './palette';
import { maxGroundAround, roadClear, siteAt, straightestAround } from './track';
import { createSignPlane, textureRefugeBoard } from './signs';

export interface SmokeAnchor {
  x: number;
  y: number;
  z: number;
  /** Base puff radius (m) */
  size: number;
  /** Vertical travel per cycle (m) */
  rise: number;
  /** Seconds per cycle */
  period: number;
  /** 0..1 cycle offset */
  phase: number;
  /** Lateral wind drift per cycle (m) */
  drift: number;
}

export interface VillageResult {
  anchors: SmokeAnchor[];
  progress: number | null;
}

/** Anchor of the village straight (snapped to the straightest spot nearby). */
export const VILLAGE_ANCHOR = { progress: 0.305, search: 0.04, lateral: 56 };

interface Ctx {
  buf: GeoBuilder;
  winBuf: GeoBuilder;
  warmBuf: GeoBuilder;
  anchors: SmokeAnchor[];
}

/** Local → world transform for a building (origin at its ground centre, yaw = site.yaw). */
export class Local {
  cx: number;
  baseY: number;
  cz: number;
  yaw: number;
  private cos: number;
  private sin: number;

  constructor(cx: number, baseY: number, cz: number, yaw: number) {
    this.cx = cx;
    this.baseY = baseY;
    this.cz = cz;
    this.yaw = yaw;
    this.cos = Math.cos(yaw);
    this.sin = Math.sin(yaw);
  }

  pt(lx: number, ly: number, lz: number): [number, number, number] {
    return [this.cx + lx * this.cos + lz * this.sin, this.baseY + ly, this.cz - lx * this.sin + lz * this.cos];
  }

  dir(lx: number, ly: number, lz: number): [number, number, number] {
    return [lx * this.cos + lz * this.sin, ly, -lx * this.sin + lz * this.cos];
  }
}

/** Axis-aligned local box: `ly` is the BOTTOM (relative to the building base). */
function lbox(buf: GeoBuilder, L: Local, lx: number, ly: number, lz: number, sx: number, sy: number, sz: number, col: RGB): void {
  const p = L.pt(lx, ly, lz);
  buf.box(p[0], p[1], p[2], sx, sy, sz, col, L.yaw, true);
}

/** Gable roof (ridge along local X) with a thick snow blanket on top. */
export function gableRoof(buf: GeoBuilder, L: Local, w: number, d: number, baseY: number, rise: number, over: number): void {
  const hw = w * 0.5 + over;
  const ze = d * 0.5 + over;
  const ye = baseY;
  const yr = baseY + rise;
  const yDeck = (z: number): number => ye + (yr - ye) * (1 - z / ze);
  const th = 0.22;
  const zs = ze - 0.18;
  const hwn = hw + 0.05;
  const yse = yDeck(zs) + 0.12;
  const ysr = yr + 0.12;
  for (const s of [1, -1]) {
    const hintTop = L.dir(0, 0.86, s * 0.5);
    const hintEdge = L.dir(0, -0.1, s);
    // slate deck
    buf.quad(L.pt(-hw, ye, s * ze), L.pt(hw, ye, s * ze), L.pt(hw, yr, 0), L.pt(-hw, yr, 0), C_ROOF, hintTop);
    // underside
    buf.quad(L.pt(-hw, ye - th, s * ze), L.pt(hw, ye - th, s * ze), L.pt(hw, yr - th, 0), L.pt(-hw, yr - th, 0), C_ROOF_DARK, L.dir(0, -1, s * 0.3));
    // eave lip
    buf.quad(L.pt(-hw, ye - th, s * ze), L.pt(hw, ye - th, s * ze), L.pt(hw, ye, s * ze), L.pt(-hw, ye, s * ze), C_ROOF_DARK, hintEdge);
    for (const sx of [1, -1]) {
      buf.quad(L.pt(sx * hw, ye, s * ze), L.pt(sx * hw, ye - th, s * ze), L.pt(sx * hw, yr - th, 0), L.pt(sx * hw, yr, 0), C_ROOF_DARK, L.dir(sx, 0, s * 0.2));
    }
    // snow blanket
    buf.quad(L.pt(-hwn, yse, s * zs), L.pt(hwn, yse, s * zs), L.pt(hwn, ysr, 0), L.pt(-hwn, ysr, 0), C_SNOW, hintTop);
    buf.quad(L.pt(-hwn, yse - 0.32, s * zs), L.pt(hwn, yse - 0.32, s * zs), L.pt(hwn, yse, s * zs), L.pt(-hwn, yse, s * zs), C_SNOW_SHADE, hintEdge);
    for (const sx of [1, -1]) {
      buf.quad(L.pt(sx * hwn, yse, s * zs), L.pt(sx * hwn, yse - 0.32, s * zs), L.pt(sx * hwn, ysr - 0.32, 0), L.pt(sx * hwn, ysr, 0), C_SNOW_SHADE, L.dir(sx, 0, s * 0.2));
    }
  }
  // snow ridge cap (hides the seam)
  lbox(buf, L, 0, ysr - 0.16, 0, hwn * 2 + 0.2, 0.26, 0.62, C_SNOW_BRIGHT);
}

/** Window pane (emissive) with wooden sill + optional shutters. */
function windowZ(ctx: Ctx, L: Local, lx: number, lyBottom: number, lz: number, w: number, h: number, shutters = true): void {
  const p = L.pt(lx, lyBottom + h * 0.5, lz);
  ctx.winBuf.box(p[0], p[1], p[2], w, h, 0.12, C_YELLOW, L.yaw, false);
  lbox(ctx.buf, L, lx, lyBottom - 0.14, lz - 0.03, w + 0.26, 0.14, 0.26, C_WOOD_LIGHT);
  lbox(ctx.buf, L, lx, lyBottom + h, lz - 0.03, w + 0.26, 0.12, 0.22, C_WOOD_LIGHT);
  // mullion cross (thin dark bars)
  lbox(ctx.buf, L, lx, lyBottom + h * 0.5 - 0.04, lz - 0.05, 0.07, h, 0.08, C_WOOD_DARK);
  if (shutters) {
    lbox(ctx.buf, L, lx - w * 0.5 - 0.16, lyBottom, lz - 0.01, 0.3, h, 0.08, C_PINE);
    lbox(ctx.buf, L, lx + w * 0.5 + 0.16, lyBottom, lz - 0.01, 0.3, h, 0.08, C_PINE);
  }
}

function windowX(ctx: Ctx, L: Local, lx: number, lyBottom: number, lz: number, w: number, h: number): void {
  const p = L.pt(lx, lyBottom + h * 0.5, lz);
  ctx.winBuf.box(p[0], p[1], p[2], 0.12, h, w, C_YELLOW, L.yaw, false);
  lbox(ctx.buf, L, lx, lyBottom - 0.14, lz, 0.2, 0.14, w + 0.26, C_WOOD_LIGHT);
}

interface ChaletSpec {
  fwd: number;
  lat: number;
  yawOff: number;
  w: number;
  d: number;
  wallH: number;
  rise: number;
  seed: number;
}

const CHALETS: ChaletSpec[] = [
  { fwd: -40, lat: 56, yawOff: 0.12, w: 8.6, d: 6.4, wallH: 3.4, rise: 2.6, seed: 1.1 },
  { fwd: -18, lat: 69, yawOff: -0.14, w: 7.6, d: 6.0, wallH: 3.2, rise: 2.3, seed: 2.3 },
  { fwd: 5, lat: 52, yawOff: 0.05, w: 9.2, d: 6.8, wallH: 3.5, rise: 2.7, seed: 3.7 },
  { fwd: 27, lat: 66, yawOff: -0.09, w: 8.0, d: 6.2, wallH: 3.3, rise: 2.4, seed: 5.2 },
  { fwd: 48, lat: 53, yawOff: 0.15, w: 7.8, d: 6.0, wallH: 3.2, rise: 2.4, seed: 6.9 },
];

const REFUGE = { fwd: 82, lat: 58, w: 17.5, d: 11, floorH: 3.3, rise: 3.6 };

function appendChalet(ctx: Ctx, anchorP: number, s: ChaletSpec): boolean {
  const site = siteAt(anchorP, s.lat, s.fwd);
  if (!roadClear(site.x, site.z, 42)) return false;
  const baseY = maxGroundAround(site.x, site.z, Math.max(s.w, s.d) * 0.5 + 1.2) + 0.12;
  const L = new Local(site.x, baseY, site.z, site.yaw + s.yawOff);
  const { buf } = ctx;
  const floor = 0.55;
  const wallTop = floor + s.wallH;
  const hw = s.w * 0.5;
  const hd = s.d * 0.5;

  // stone plinth sinking 3 m into the slope
  lbox(buf, L, 0, -3.0, 0, s.w + 0.7, 3.0 + floor, s.d + 0.7, C_STONE);
  lbox(buf, L, 0, floor - 0.16, 0, s.w + 0.86, 0.2, s.d + 0.86, C_STONE_DARK);
  // timber body
  lbox(buf, L, 0, floor, 0, s.w, s.wallH, s.d, C_WOOD);
  lbox(buf, L, 0, wallTop - 0.2, 0, s.w + 0.16, 0.22, s.d + 0.16, C_WOOD_LIGHT);
  // front corner posts
  lbox(buf, L, -hw + 0.1, floor, -hd + 0.1, 0.26, s.wallH, 0.26, C_WOOD_DARK);
  lbox(buf, L, hw - 0.1, floor, -hd + 0.1, 0.26, s.wallH, 0.26, C_WOOD_DARK);
  // gable walls
  for (const sx of [1, -1]) {
    buf.tri(
      L.pt(sx * hw, wallTop, hd),
      L.pt(sx * hw, wallTop, -hd),
      L.pt(sx * hw, wallTop + s.rise * 0.94, 0),
      C_WOOD,
      L.dir(sx, 0, 0),
    );
  }
  gableRoof(buf, L, s.w, s.d, wallTop, s.rise, 0.8);

  // chimney + snow cap
  const chX = s.w * 0.3;
  const chZ = s.d * 0.16;
  const chTop = wallTop + s.rise + 1.45;
  lbox(buf, L, chX, wallTop + s.rise * 0.4, chZ, 0.78, chTop - (wallTop + s.rise * 0.4), 0.78, C_STONE);
  lbox(buf, L, chX, chTop, chZ, 0.98, 0.16, 0.98, C_SNOW);
  lbox(buf, L, chX, chTop + 0.16, chZ, 0.6, 0.24, 0.6, C_STONE_DARK);
  const smoke = L.pt(chX, chTop + 0.5, chZ);
  ctx.anchors.push({ x: smoke[0], y: smoke[1], z: smoke[2], size: 0.55, rise: 7.2, period: 9.5 + hash01(s.seed, 1) * 3, phase: hash01(s.seed, 2), drift: 4.2 });

  // balcony deck along the front (−Z), flush with the plinth top
  lbox(buf, L, 0, floor - 0.2, -hd - 0.72, s.w * 0.94, 0.2, 1.5, C_WOOD_LIGHT);
  for (const sx of [-0.42, 0, 0.42]) {
    lbox(buf, L, sx * s.w, -1.4, -hd - 1.34, 0.2, floor - 0.2 + 1.4, 0.2, C_WOOD_DARK);
  }
  // railing (gap in the middle for the door)
  const railZ = -hd - 1.4;
  const railHalf = s.w * 0.46;
  const posts = [-railHalf + 0.1, -railHalf * 0.55, -0.95, 0.95, railHalf * 0.55, railHalf - 0.1];
  for (const px of posts) lbox(buf, L, px, floor, railZ, 0.11, 0.95, 0.11, C_WOOD);
  for (const sx of [-1, 1]) {
    const len = railHalf - 0.9;
    lbox(buf, L, sx * (railHalf + 0.9) * 0.5, floor + 0.88, railZ, len, 0.11, 0.14, C_WOOD);
    lbox(buf, L, sx * railHalf, floor + 0.88, -hd - 0.74, 0.11, 0.11, 1.4, C_WOOD);
    lbox(buf, L, sx * railHalf, floor, -hd - 0.74, 0.11, 0.95, 0.11, C_WOOD);
  }
  // front door
  lbox(buf, L, 0, floor, -hd - 0.05, 1.08, 2.05, 0.12, C_WOOD_DARK);
  lbox(buf, L, 0, floor + 2.05, -hd - 0.05, 1.34, 0.14, 0.2, C_WOOD_LIGHT);
  // windows: 2 front + 1 on each gable end
  windowZ(ctx, L, -s.w * 0.27, floor + 0.78, -hd - 0.07, 0.9, 1.1, true);
  windowZ(ctx, L, s.w * 0.27, floor + 0.78, -hd - 0.07, 0.9, 1.1, true);
  windowX(ctx, L, -hw - 0.06, floor + 0.85, 0.5, 0.85, 1.0);
  windowX(ctx, L, hw + 0.06, floor + 0.85, -0.4, 0.85, 1.0);
  return true;
}

function appendRefuge(ctx: Ctx, anchorP: number): { x: number; z: number; y: number; yaw: number } | null {
  const site = siteAt(anchorP, REFUGE.lat, REFUGE.fwd);
  if (!roadClear(site.x, site.z, 46)) return null;
  const { buf } = ctx;
  const w = REFUGE.w;
  const d = REFUGE.d;
  const hw = w * 0.5;
  const hd = d * 0.5;
  const baseY = maxGroundAround(site.x, site.z, Math.max(w, d) * 0.5 + 1.5) + 0.12;
  const yaw = site.yaw + 0.02;
  const L = new Local(site.x, baseY, site.z, yaw);
  const floor = 0.7;
  const storeyH = REFUGE.floorH;
  const twoH = storeyH * 2;
  const wallTop = floor + twoH;

  // plinth + two timber storeys
  lbox(buf, L, 0, -3.4, 0, w + 0.9, 3.4 + floor, d + 0.9, C_STONE);
  lbox(buf, L, 0, floor - 0.18, 0, w + 1.06, 0.22, d + 1.06, C_STONE_DARK);
  lbox(buf, L, 0, floor, 0, w, twoH, d, C_WOOD);
  lbox(buf, L, 0, floor + storeyH - 0.16, 0, w + 0.22, 0.3, d + 0.22, C_WOOD_DARK);
  lbox(buf, L, 0, wallTop - 0.22, 0, w + 0.18, 0.24, d + 0.18, C_WOOD_LIGHT);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      lbox(buf, L, sx * (hw - 0.14), floor, sz * (hd - 0.14), 0.34, twoH, 0.34, C_WOOD_DARK);
    }
  }
  for (const sx of [1, -1]) {
    buf.tri(L.pt(sx * hw, wallTop, hd), L.pt(sx * hw, wallTop, -hd), L.pt(sx * hw, wallTop + REFUGE.rise * 0.94, 0), C_WOOD, L.dir(sx, 0, 0));
  }
  gableRoof(buf, L, w, d, wallTop, REFUGE.rise, 1.05);

  // chimneys
  for (const sx of [-0.3, 0.32]) {
    const chX = sx * w;
    const chZ = d * 0.16;
    const chTop = wallTop + REFUGE.rise * 0.55 + 2.1;
    lbox(buf, L, chX, wallTop + REFUGE.rise * 0.35, chZ, 0.9, chTop - (wallTop + REFUGE.rise * 0.35), 0.9, C_STONE);
    lbox(buf, L, chX, chTop, chZ, 1.1, 0.16, 1.1, C_SNOW);
    const sm = L.pt(chX, chTop + 0.6, chZ);
    ctx.anchors.push({ x: sm[0], y: sm[1], z: sm[2], size: 0.7, rise: 8.5, period: 11.5, phase: sx < 0 ? 0.2 : 0.65, drift: 4.6 });
  }

  // big balcony across the whole front, 2nd floor
  const deckY = floor + storeyH + 0.12;
  lbox(buf, L, 0, deckY, -hd - 0.85, w * 0.96, 0.22, 1.7, C_WOOD_LIGHT);
  for (const sx of [-0.42, -0.14, 0.14, 0.42]) lbox(buf, L, sx * w, -1.0, -hd - 1.55, 0.22, deckY + 1.0, 0.22, C_WOOD_DARK);
  const railZ = -hd - 1.62;
  const railHalf = w * 0.47;
  for (let i = 0; i < 12; i++) {
    const px = -railHalf + (i / 11) * railHalf * 2;
    lbox(buf, L, px, deckY + 0.2, railZ, 0.12, 0.95, 0.12, C_WOOD);
  }
  lbox(buf, L, 0, deckY + 1.08, railZ, railHalf * 2 + 0.1, 0.12, 0.16, C_WOOD);
  for (const sx of [-1, 1]) lbox(buf, L, sx * railHalf, deckY + 1.08, -hd - 0.86, 0.12, 0.12, 1.6, C_WOOD);

  // entrance door + porch roof
  lbox(buf, L, 0, floor, -hd - 0.06, 1.7, 2.25, 0.14, C_WOOD_DARK);
  lbox(buf, L, 0, floor + 2.25, -hd - 0.08, 2.1, 0.16, 0.24, C_WOOD_LIGHT);
  lbox(buf, L, -1.05, floor, -hd - 0.08, 0.16, 2.3, 0.24, C_WOOD_LIGHT);
  lbox(buf, L, 1.05, floor, -hd - 0.08, 0.16, 2.3, 0.24, C_WOOD_LIGHT);
  lbox(buf, L, 0, floor + 2.55, -hd - 0.85, 3.6, 0.2, 1.7, C_ROOF);
  lbox(buf, L, 0, floor + 2.75, -hd - 0.85, 3.5, 0.16, 1.6, C_SNOW);
  for (const sx of [-1.5, 1.5]) lbox(buf, L, sx, -1.0, -hd - 1.58, 0.2, floor + 3.55, 0.2, C_WOOD_DARK);
  // steps
  lbox(buf, L, 0, -0.02, -hd - 1.55, 2.4, 0.72, 1.1, C_STONE);

  // windows — floor 1
  for (const lx of [-w * 0.37, -w * 0.22, w * 0.22, w * 0.37]) {
    windowZ(ctx, L, lx, floor + 0.85, -hd - 0.08, 1.05, 1.25, true);
  }
  // windows — floor 2 (behind the balcony)
  for (const lx of [-w * 0.38, -w * 0.26, w * 0.26, w * 0.38]) {
    windowZ(ctx, L, lx, floor + storeyH + 0.62, -hd - 0.08, 1.0, 1.3, false);
  }
  // gable end windows
  for (const sx of [-1, 1]) {
    windowX(ctx, L, sx * (hw + 0.07), floor + 1.0, 1.8, 1.0, 1.2);
    windowX(ctx, L, sx * (hw + 0.07), floor + 1.0, -2.2, 1.0, 1.2);
    windowX(ctx, L, sx * (hw + 0.07), floor + storeyH + 0.75, 0.5, 1.0, 1.2);
  }
  // back windows (seen when the road wraps around)
  for (const lx of [-w * 0.3, 0, w * 0.3]) windowZ(ctx, L, lx, floor + 0.9, hd + 0.08, 1.0, 1.2, false);
  for (const lx of [-w * 0.3, 0, w * 0.3]) windowZ(ctx, L, lx, floor + storeyH + 0.75, hd + 0.08, 1.0, 1.2, false);

  // lit board "REFÚGIO PICO GLACIAL" above the balcony (plane added by caller)
  const boardPos = L.pt(0, floor + twoH - 1.62, -hd - 0.24);
  return { x: boardPos[0], y: boardPos[1], z: boardPos[2], yaw };
}

function catenaryPoint(ax: number, ay: number, az: number, bx: number, by: number, bz: number, sag: number, t: number): [number, number, number] {
  return [ax + (bx - ax) * t, ay + (by - ay) * t - sag * 4 * t * (1 - t), az + (bz - az) * t];
}

/** String-light poles along the road edge with sagging wires, bulbs and bunting. */
function appendPoles(ctx: Ctx, anchorP: number, isMobile: boolean): void {
  const count = isMobile ? 5 : 8;
  const fwd0 = -62;
  const fwd1 = 104;
  const lateral = 31;
  const poles: Array<{ x: number; y: number; z: number; ax: number; az: number }> = [];
  for (let i = 0; i < count; i++) {
    const fwd = fwd0 + ((fwd1 - fwd0) * i) / (count - 1);
    const site = siteAt(anchorP, lateral, fwd);
    if (!roadClear(site.x, site.z, 26)) continue;
    const f = site.frame;
    // the arm is perpendicular to the road (points toward the village), so the wire runs along the road
    poles.push({ x: site.x, y: site.y, z: site.z, ax: f.outX, az: f.outZ });
  }
  if (poles.length === 0) return;
  const H = 5.4;
  for (let i = 0; i < poles.length; i++) {
    const p = poles[i];
    ctx.buf.cylinder(p.x, p.y - 0.8, p.z, 0.2, 0.14, H + 0.8, 6, C_WOOD_DARK, { capTop: true, jitter: 0.07, phase: i * 0.6 });
    // arm toward the road
    const armYaw = Math.atan2(-p.az, p.ax);
    ctx.buf.box(p.x, p.y + H - 0.55, p.z, 1.7, 0.16, 0.16, C_WOOD, armYaw, true);
    // hanging lantern toward the road
    const lx = p.x - p.ax * 0.7;
    const lz = p.z - p.az * 0.7;
    ctx.buf.box(lx, p.y + H - 1.15, lz, 0.08, 0.48, 0.08, C_CHARCOAL, 0, false);
    ctx.warmBuf.box(lx, p.y + H - 0.7, lz, 0.38, 0.5, 0.38, C_YELLOW, 0, false);
    ctx.buf.box(lx, p.y + H - 0.2, lz, 0.52, 0.1, 0.52, C_ROOF_DARK, 0, true);
  }
  // wires + bulbs + bunting between consecutive poles
  const pennantCols: RGB[] = [C_RED, C_CREAM, C_BLUE, C_YELLOW, C_PINE];
  for (let i = 0; i < poles.length - 1; i++) {
    const a = poles[i], b = poles[i + 1];
    const ax = a.x - a.ax * 0.7, az = a.z - a.az * 0.7, ay = a.y + H - 0.2;
    const bx = b.x - b.ax * 0.7, bz = b.z - b.az * 0.7, by = b.y + H - 0.2;
    const sag = 1.05;
    const segs = 7;
    const path: Array<[number, number, number]> = [];
    for (let s = 0; s <= segs; s++) path.push(catenaryPoint(ax, ay, az, bx, by, bz, sag, s / segs));
    ctx.buf.tube(path, 0.028, 3, C_CHARCOAL);
    // bulbs
    const bulbs = 6;
    for (let k = 1; k <= bulbs; k++) {
      const t = k / (bulbs + 1);
      const w = catenaryPoint(ax, ay, az, bx, by, bz, sag, t);
      ctx.warmBuf.box(w[0], w[1] - 0.14, w[2], 0.17, 0.22, 0.17, C_YELLOW, 0, false);
    }
    // bunting pennants
    if (!isMobile) {
      const n = 9;
      for (let k = 0; k < n; k++) {
        const t = 0.08 + (k / (n - 1)) * 0.84;
        const c = catenaryPoint(ax, ay, az, bx, by, bz, sag, t);
        const c2 = catenaryPoint(ax, ay, az, bx, by, bz, sag, t + 0.022);
        const c1 = catenaryPoint(ax, ay, az, bx, by, bz, sag, t - 0.022);
        const col = pennantCols[k % pennantCols.length];
        ctx.buf.doubleTri(
          c1,
          c2,
          [c[0] - (c2[0] - c1[0]) * 0.1, c[1] - 0.46 - 0.12, c[2] - (c2[2] - c1[2]) * 0.1],
          col,
          [0.3, 0.2, 0.4],
        );
      }
    }
  }
}

/** Fire barrels with glowing embers in front of the refuge. */
function appendBarrels(ctx: Ctx, anchorP: number): void {
  const spots = [
    { fwd: 73, lat: 50 },
    { fwd: 79, lat: 52 },
    { fwd: 86, lat: 50 },
  ];
  for (let i = 0; i < spots.length; i++) {
    const s = spots[i];
    const site = siteAt(anchorP, s.lat, s.fwd);
    if (!roadClear(site.x, site.z, 30)) continue;
    const y = site.y;
    ctx.buf.cylinder(site.x, y - 0.3, site.z, 0.5, 0.56, 1.3, 8, C_ROOF_DARK, { capTop: false, jitter: 0.05, phase: i });
    ctx.buf.cylinder(site.x, y + 0.72, site.z, 0.58, 0.56, 0.2, 8, C_STONE_DARK, { capTop: false, jitter: 0.04, phase: i });
    ctx.warmBuf.flatDisc(site.x, y + 0.82, site.z, 0.44, 7, C_ORANGE, i * 0.4);
    ctx.warmBuf.blob(site.x, y + 1.05, site.z, 0.24, 0.36, 0.24, C_ORANGE, 1.4 + i, 0.3);
    ctx.anchors.push({ x: site.x, y: y + 1.35, z: site.z, size: 0.4, rise: 6.2, period: 6.8 + i * 0.7, phase: 0.2 + i * 0.33, drift: 3.6 });
  }
}

export function buildVillage(
  scene: Scene,
  parent: TransformNode,
  vcMat: PBRMaterial,
  winBuf: GeoBuilder,
  warmBuf: GeoBuilder,
  shadowCasters: Mesh[],
  shadowGenerator: ShadowGenerator | null,
  isMobile: boolean,
): VillageResult {
  const progress = straightestAround(VILLAGE_ANCHOR.progress, VILLAGE_ANCHOR.search);
  const ctx: Ctx = {
    buf: new GeoBuilder(),
    winBuf,
    warmBuf,
    anchors: [],
  };

  // ——— chalets (merged in their own builder so the refuge gets its own mesh) ———
  const chaletCtx: Ctx = { buf: ctx.buf, winBuf: ctx.winBuf, warmBuf: ctx.warmBuf, anchors: ctx.anchors };
  const specs = isMobile ? CHALETS.filter((_, i) => i % 5 !== 1) : CHALETS;
  let built = 0;
  for (const s of specs) {
    if (appendChalet(chaletCtx, progress, s)) built++;
  }
  if (built > 0) {
    const mesh = ctx.buf.finalize('alpineChalets', parent, vcMat, scene, { receiveShadows: true });
    shadowCasters.push(mesh);
    shadowGenerator?.addShadowCaster(mesh, false);
  }

  // ——— refuge (own builder → own mesh, the biggest shadow caster) ———
  const refCtx: Ctx = { buf: new GeoBuilder(), winBuf: ctx.winBuf, warmBuf: ctx.warmBuf, anchors: ctx.anchors };
  const board = appendRefuge(refCtx, progress);
  if (board) {
    const mesh = refCtx.buf.finalize('alpineRefuge', parent, vcMat, scene, { receiveShadows: true });
    shadowCasters.push(mesh);
    shadowGenerator?.addShadowCaster(mesh, false);
    // lit wooden board above the balcony
    const boardNode = new TransformNode('alpineRefugeBoardNode', scene);
    boardNode.parent = parent;
    boardNode.position.set(board.x, board.y, board.z);
    boardNode.rotation.y = board.yaw;
    const tex = textureRefugeBoard(scene, 'alpineRefugeBoardTex');
    createSignPlane(scene, boardNode, 'alpineRefugeBoard', 8.4, 2.1, tex, {
      emissive: 0.62,
      x: 0,
      y: 1.05,
      z: 0,
      yaw: 0,
      twoSided: false,
    });
  }

  appendPoles(ctx, progress, isMobile);
  appendBarrels(ctx, progress);

  return { anchors: ctx.anchors, progress: built > 0 || board ? progress : null };
}
