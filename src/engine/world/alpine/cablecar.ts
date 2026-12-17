// ————————————————————————————————————————————————————————————————————————————
// ALPINE SCENERY — "Teleférico do Pico" (gondola lift):
//   valley station (lateral 56) → 4 steel lattice towers (14–26 m) → summit
//   station (lateral ~148), climbing the slope outward from the long straight.
//   Two catenary cables with 4–6 coloured cabins (red/yellow) gliding slowly
//   up and down in opposite directions (ping-pong with a short dwell at the
//   ends). Focal point of the straight around CABLE_ANCHOR.progress.
// ————————————————————————————————————————————————————————————————————————————
import { Matrix, Mesh, PBRMaterial, Quaternion, Scene, ShadowGenerator, TransformNode, Vector3 } from '@babylonjs/core';
import { GeoBuilder, lin, hash01 } from './geometry';
import {
  C_CHARCOAL, C_METAL, C_METAL_DARK, C_RED, C_SNOW, C_SNOW_BRIGHT, C_STONE, C_STONE_DARK,
  C_WOOD, C_WOOD_DARK, C_WOOD_LIGHT, C_YELLOW,
} from './palette';
import { maxGroundAround, minGroundAround, roadClear, siteAt, siteAtClear, straightestAround } from './track';
import { gableRoof, Local } from './village';
import { MAP_BOUNDS } from '../mapLayout';

export const CABLE_ANCHOR = {
  progress: 0.635,
  search: 0.045,
  baseLat: 56,
  summitLat: 148,
  baseFwd: -58,
  summitFwd: 52,
};

export interface CableCarResult {
  update: (dtSec: number, elapsedSec: number) => void;
  progress: number | null;
}

interface TowerInfo {
  x: number;
  z: number;
  groundY: number;
  topY: number;
}

function inBounds(x: number, z: number, margin: number): boolean {
  return (
    x > MAP_BOUNDS.minX + margin &&
    x < MAP_BOUNDS.maxX - margin &&
    z > MAP_BOUNDS.minZ + margin &&
    z < MAP_BOUNDS.maxZ - margin
  );
}

/** Lattice pylon: 4 splayed legs, horizontal rings, X-bracing, top sheave beam. */
function appendTower(buf: GeoBuilder, x: number, groundY: number, z: number, topY: number, yaw: number, seed: number): void {
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  const P = (lx: number, ly: number, lz: number): [number, number, number] => [x + lx * cos + lz * sin, ly, z - lx * sin + lz * cos];
  const b = 1.5;
  const t = 0.46;
  const y0 = groundY - 1.4;
  const y1 = topY;
  const halfAt = (y: number): number => {
    const k = (y - groundY) / Math.max(1, topY - groundY);
    return b + (t - b) * Math.max(0, Math.min(1, k));
  };
  const corners = [[1, 1], [1, -1], [-1, -1], [-1, 1]];
  // legs
  for (const [sx, sz] of corners) {
    buf.tube([P(sx * b, y0, sz * b), P(sx * t, y1, sz * t)], 0.16, 4, C_METAL_DARK);
  }
  const levels = [0.32, 0.62, 0.86];
  let prevY = groundY + 0.4;
  for (let li = 0; li < levels.length; li++) {
    const y = groundY + (topY - groundY) * levels[li];
    const hw = halfAt(y);
    const hwPrev = halfAt(prevY);
    for (let ci = 0; ci < 4; ci++) {
      const [ax, az] = corners[ci];
      const [bx, bz] = corners[(ci + 1) % 4];
      // horizontal ring bar
      buf.tube([P(ax * hw, y, az * hw), P(bx * hw, y, bz * hw)], 0.075, 3, C_METAL);
      // X brace to the previous level (or the ground pad for the first one)
      buf.tube([P(ax * hwPrev, prevY, az * hwPrev), P(bx * hw, y, bz * hw)], 0.06, 3, C_METAL);
      buf.tube([P(bx * hwPrev, prevY, bz * hwPrev), P(ax * hw, y, az * hw)], 0.06, 3, C_METAL);
    }
    prevY = y;
  }
  // concrete footing
  buf.box(x, groundY - 1.0, z, 4.2, 1.25, 4.2, C_STONE_DARK, yaw, true);
  // top beam (cross-arm holding the 2 cables) + sheave wheels
  buf.box(x, topY - 0.25, z, 3.6, 0.3, 0.36, C_METAL_DARK, yaw, true);
  for (const sx of [-1.25, 1.25]) {
    const p = P(sx, topY + 0.1, 0);
    buf.blob(p[0], p[1], p[2], 0.24, 0.42, 0.42, C_CHARCOAL, seed + sx, 0.05);
  }
}

interface StationSpec {
  w: number;
  d: number;
  baseH: number;
  hallH: number;
  rise: number;
  mastTopY: number;
}

/** Valley / summit station: stone base, timber hall, snow gable roof, steel mast. */
function appendStation(buf: GeoBuilder, glowBuf: GeoBuilder, x: number, z: number, padY: number, yaw: number, s: StationSpec): void {
  const L = new Local(x, padY, z, yaw);
  const hd = s.d * 0.5;
  // stone base sunk into the slope
  buf.box(L.pt(0, 0, 0)[0], padY - 3.4, L.pt(0, 0, 0)[2], s.w, s.baseH + 3.4, s.d, C_STONE, yaw, true);
  buf.box(L.pt(0, 0, 0)[0], padY + s.baseH - 0.2, L.pt(0, 0, 0)[2], s.w + 0.3, 0.24, s.d + 0.3, C_STONE_DARK, yaw, true);
  // timber hall
  const hallP = L.pt(0, s.baseH, 0);
  buf.box(hallP[0], hallP[1], hallP[2], s.w - 0.9, s.hallH, s.d - 0.8, C_WOOD, yaw, true);
  buf.box(L.pt(0, 0, 0)[0], padY + s.baseH + s.hallH - 0.22, L.pt(0, 0, 0)[2], s.w - 0.7, 0.24, s.d - 0.6, C_WOOD_LIGHT, yaw, true);
  // corner posts + windows on the track-facing side (local −Z)
  for (const sx of [-1, 1]) {
    const cp = L.pt(sx * (s.w * 0.5 - 0.55), s.baseH, -hd + 0.5);
    buf.box(cp[0], cp[1], cp[2], 0.24, s.hallH, 0.24, C_WOOD_DARK, yaw, true);
  }
  gableRoof(buf, L, s.w - 0.9, s.d - 0.8, s.baseH + s.hallH, s.rise, 0.65);
  // door + 2 warm windows facing the track
  const doorP = L.pt(0, s.baseH, -hd + 0.36);
  buf.box(doorP[0], doorP[1], doorP[2], 1.3, 1.9, 0.16, C_WOOD_DARK, yaw, true);
  for (const sx of [-1, 1]) {
    const wp = L.pt(sx * s.w * 0.28, s.baseH + 0.75, -hd + 0.33);
    glowBuf.box(wp[0], wp[1], wp[2], 1.0, 1.0, 0.14, C_YELLOW, yaw, false);
  }
  // steel mast up to the cable height
  const mastTop = s.mastTopY - padY;
  const mastH = mastTop - (s.baseH + s.hallH);
  if (mastH > 0.6) {
    const hx = s.w * 0.5 - 1.0;
    const hz = s.d * 0.5 - 0.8;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const p = L.pt(sx * hx, s.baseH + s.hallH, sz * hz);
        buf.box(p[0], p[1], p[2], 0.26, mastH, 0.26, C_METAL_DARK, yaw, true);
      }
    }
    const beam = L.pt(0, mastTop - 0.3, 0);
    buf.box(beam[0], beam[1], beam[2], hx * 2 + 0.3, 0.3, 0.4, C_METAL_DARK, yaw, true);
    for (const sx of [-1.25, 1.25]) {
      const w = L.pt(sx, mastTop + 0.05, 0);
      buf.blob(w[0], w[1], w[2], 0.26, 0.46, 0.46, C_CHARCOAL, sx * 3.1, 0.05);
    }
    // cross bracing between mast posts
    for (const sz of [-1, 1]) {
      buf.tube([L.pt(-hx, s.baseH + s.hallH + 0.4, sz * hz), L.pt(hx, mastTop - 0.6, sz * hz)], 0.055, 3, C_METAL);
      buf.tube([L.pt(hx, s.baseH + s.hallH + 0.4, sz * hz), L.pt(-hx, mastTop - 0.6, sz * hz)], 0.055, 3, C_METAL);
    }
  }
}

function sampleLine(pts: Float32Array, count: number, s: number, out: Vector3): void {
  const f = Math.max(0, Math.min(1, s)) * (count - 1);
  const i = Math.min(count - 2, Math.floor(f));
  const k = f - i;
  const a = i * 3, b = a + 3;
  out.set(
    pts[a] + (pts[b] - pts[a]) * k,
    pts[a + 1] + (pts[b + 1] - pts[a + 1]) * k,
    pts[a + 2] + (pts[b + 2] - pts[a + 2]) * k,
  );
}

interface CabinState {
  line: 0 | 1;
  s: number;
  dir: 1 | -1;
  wait: number;
  speed: number;
}

export function buildCableCar(
  scene: Scene,
  parent: TransformNode,
  vcMat: PBRMaterial,
  glowBuf: GeoBuilder,
  shadowCasters: Mesh[],
  shadowGenerator: ShadowGenerator | null,
  isMobile: boolean,
): CableCarResult | null {
  const p = straightestAround(CABLE_ANCHOR.progress, CABLE_ANCHOR.search);

  // ——— station sites (pushed clear of the road, kept inside the map) ———
  const baseSite = siteAtClear(p, CABLE_ANCHOR.baseLat, 42, CABLE_ANCHOR.baseFwd, 24);
  if (!baseSite) return null;
  let summitSite = null as ReturnType<typeof siteAtClear>;
  for (let lat = CABLE_ANCHOR.summitLat; lat >= 92; lat -= 12) {
    const s = siteAtClear(p, lat, 42, CABLE_ANCHOR.summitFwd, 18);
    if (s && inBounds(s.x, s.z, 22) && inBounds(baseSite.x + (s.x - baseSite.x) * 0.5, baseSite.z + (s.z - baseSite.z) * 0.5, 10)) {
      summitSite = s;
      break;
    }
  }
  if (!summitSite) return null;

  // ——— cable line geometry ———
  const ax = baseSite.x, az = baseSite.z;
  const bx = summitSite.x, bz = summitSite.z;
  const dx = bx - ax, dz = bz - az;
  const lineLen = Math.hypot(dx, dz);
  if (lineLen < 90) return null;
  const ux = dx / lineLen, uz = dz / lineLen;
  const px = -uz, pz = ux; // perpendicular
  const lineYaw = Math.atan2(ux, uz);

  const basePad = maxGroundAround(ax, az, 5.2);
  const summitPad = maxGroundAround(bx, bz, 4.4);
  let yA = basePad + 11.5;
  let yB = summitPad + 15.5;

  // towers
  const fractions = isMobile ? [0.26, 0.52, 0.78] : [0.18, 0.39, 0.6, 0.81];
  const towers: TowerInfo[] = [];
  for (let i = 0; i < fractions.length; i++) {
    let f = fractions[i];
    let tx = ax + dx * f, tz = az + dz * f;
    // keep the tower clear of the road (slide along the line if needed)
    for (let k = 0; k < 4 && !roadClear(tx, tz, 40); k++) {
      f += k % 2 === 0 ? 0.035 : -0.07;
      tx = ax + dx * f;
      tz = az + dz * f;
    }
    if (!roadClear(tx, tz, 40)) continue;
    towers.push({ x: tx, z: tz, groundY: minGroundAround(tx, tz, 2.6), topY: 0 });
  }
  // lift both ends so every tower stands at least 14 m tall
  let deficit = 0;
  for (const t of towers) {
    const f = ((t.x - ax) * ux + (t.z - az) * uz) / lineLen;
    const chord = yA + (yB - yA) * f;
    const need = t.groundY + 14 - chord;
    if (need > deficit) deficit = need;
  }
  yA += deficit;
  yB += deficit;
  for (const t of towers) {
    const f = ((t.x - ax) * ux + (t.z - az) * uz) / lineLen;
    const chord = yA + (yB - yA) * f;
    t.topY = Math.min(chord + 1.3, t.groundY + 26);
  }

  // ——— anchors along the line: A, towers..., B ———
  const anchors: Array<[number, number, number]> = [];
  anchors.push([ax, yA, az]);
  for (const t of towers) anchors.push([t.x, t.topY + 0.35, t.z]);
  anchors.push([bx, yB, bz]);

  // ——— two cable polylines (parametric by index) ———
  const SEG = 5;
  const spans = anchors.length - 1;
  const count = spans * SEG + 1;
  const cableLines: Float32Array[] = [];
  const cableMeshesBuf = new GeoBuilder();
  for (const side of [1, -1]) {
    const arr = new Float32Array(count * 3);
    let idx = 0;
    for (let sp = 0; sp < spans; sp++) {
      const a = anchors[sp], b = anchors[sp + 1];
      const spanLen = Math.hypot(b[0] - a[0], b[2] - a[2], b[1] - a[1]);
      const sag = spanLen * 0.032;
      for (let k = 0; k < (sp === spans - 1 ? SEG + 1 : SEG); k++) {
        const t = k / SEG;
        const y = a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t);
        arr[idx * 3] = a[0] + (b[0] - a[0]) * t + px * 1.25 * side;
        arr[idx * 3 + 1] = y;
        arr[idx * 3 + 2] = a[2] + (b[2] - a[2]) * t + pz * 1.25 * side;
        idx++;
      }
    }
    cableLines.push(arr);
    // tube mesh for the cable
    for (let sp = 0; sp < spans; sp++) {
      const a = anchors[sp], b = anchors[sp + 1];
      const spanLen = Math.hypot(b[0] - a[0], b[2] - a[2], b[1] - a[1]);
      const sag = spanLen * 0.032;
      const path: Array<[number, number, number]> = [];
      for (let k = 0; k <= SEG; k++) {
        const t = k / SEG;
        path.push([
          a[0] + (b[0] - a[0]) * t + px * 1.25 * side,
          a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t),
          a[2] + (b[2] - a[2]) * t + pz * 1.25 * side,
        ]);
      }
      cableMeshesBuf.tube(path, 0.075, 3, C_CHARCOAL);
    }
  }
  cableMeshesBuf.finalize('alpineCableLines', parent, vcMat, scene, { receiveShadows: false });

  // ——— static builders: towers + stations ———
  const buf = new GeoBuilder();
  for (let i = 0; i < towers.length; i++) {
    const t = towers[i];
    appendTower(buf, t.x, t.groundY, t.z, t.topY, lineYaw, i * 1.7 + 0.3);
  }
  appendStation(buf, glowBuf, ax, az, basePad, lineYaw, {
    w: 8.2, d: 6.6, baseH: 3.4, hallH: 2.0, rise: 1.7, mastTopY: yA,
  });
  appendStation(buf, glowBuf, bx, bz, summitPad, lineYaw + Math.PI, {
    w: 6.8, d: 5.6, baseH: 3.0, hallH: 1.9, rise: 1.5, mastTopY: yB,
  });
  // snow drift on the station pads
  for (const [sx, sz, r] of [[ax, az, 4.2], [bx, bz, 3.6]] as Array<[number, number, number]>) {
    const g = minGroundAround(sx, sz, r);
    buf.cylinder(sx, g - 0.6, sz, r * 1.35, r * 1.0, 1.0, 9, C_SNOW_BRIGHT, { capTop: true, jitter: 0.08, phase: 0.5 });
  }
  const staticMesh = buf.finalize('alpineCableStations', parent, vcMat, scene, { receiveShadows: true });
  shadowCasters.push(staticMesh);
  shadowGenerator?.addShadowCaster(staticMesh, false);

  // ——— cable cabins (one thin-instanced mesh, coloured per instance) ———
  const cabinBuf = new GeoBuilder();
  const WHITE: [number, number, number] = [1, 1, 1];
  const WHITE_DIM: [number, number, number] = [0.82, 0.84, 0.88];
  const DARK: [number, number, number] = [0.14, 0.16, 0.2];
  // grip + hanger arm (cable grip sits at local origin)
  cabinBuf.box(0, -0.26, 0, 0.62, 0.3, 0.5, DARK, 0, false);
  cabinBuf.box(0, -2.0, 0, 0.15, 1.75, 0.15, DARK, 0, false);
  // cabin body (white → tinted by the instance colour)
  cabinBuf.box(0, -4.15, 0, 2.0, 2.15, 2.75, WHITE, 0, true);
  cabinBuf.box(0, -2.12, 0, 2.16, 0.18, 2.9, WHITE_DIM, 0, true);
  cabinBuf.box(0, -4.32, 0, 1.86, 0.2, 2.6, DARK, 0, false);
  // window band (slightly proud of the body)
  cabinBuf.box(0, -3.35, 0, 2.06, 0.82, 2.82, DARK, 0, false);
  const cabinMesh = cabinBuf.finalize('alpineCableCabins', parent, vcMat, scene, { alwaysActive: true, receiveShadows: false });

  const cabinCount = isMobile ? 4 : 6;
  const colors = new Float32Array(cabinCount * 4);
  const matrices = new Float32Array(cabinCount * 16);
  const redC = lin('#c8382b');
  const yelC = lin('#e8b93a');
  const cabins: CabinState[] = [];
  for (let i = 0; i < cabinCount; i++) {
    const line: 0 | 1 = (i % 2) as 0 | 1;
    const perLine = Math.floor(i / 2);
    const nPerLine = line === 0 ? Math.ceil(cabinCount / 2) : Math.floor(cabinCount / 2);
    const col = i % 2 === 0 ? redC : yelC;
    colors[i * 4] = col[0];
    colors[i * 4 + 1] = col[1];
    colors[i * 4 + 2] = col[2];
    colors[i * 4 + 3] = 1;
    cabins.push({
      line,
      s: (perLine + 0.25 + line * 0.35) / Math.max(1, nPerLine),
      dir: line === 0 ? 1 : -1,
      wait: hash01(i, 4.2) * 1.5,
      speed: 2.3 + hash01(i, 7.7) * 0.25,
    });
  }
  cabinMesh.thinInstanceSetBuffer('matrix', matrices, 16, false);
  cabinMesh.thinInstanceSetBuffer('color', colors, 4, false);
  cabinMesh.alwaysSelectAsActiveMesh = true;
  cabinMesh.doNotSyncBoundingInfo = true;

  const q = new Quaternion();
  const pos = new Vector3();
  const scale = new Vector3(1, 1, 1);
  const m = new Matrix();
  const pA = new Vector3();
  const pB = new Vector3();
  const pC = new Vector3();

  const update = (dtSec: number, elapsedSec: number): void => {
    void elapsedSec;
    const dt = dtSec > 0.1 ? 0.1 : dtSec;
    for (let i = 0; i < cabinCount; i++) {
      const c = cabins[i];
      const pts = cableLines[c.line];
      if (c.wait > 0) {
        c.wait -= dt;
      } else {
        c.s += (c.dir * c.speed * dt) / lineLen;
        if (c.s >= 1) {
          c.s = 1;
          c.dir = -1;
          c.wait = 2.4;
        } else if (c.s <= 0) {
          c.s = 0;
          c.dir = 1;
          c.wait = 2.4;
        }
      }
      sampleLine(pts, count, c.s, pA);
      const e = 0.5 / (count - 1);
      sampleLine(pts, count, Math.max(0, c.s - e), pB);
      sampleLine(pts, count, Math.min(1, c.s + e), pC);
      const tx = pC.x - pB.x, tz = pC.z - pB.z;
      const ty = pC.y - pB.y;
      const yaw = Math.atan2(tx, tz);
      const pitch = -Math.atan2(ty, Math.hypot(tx, tz) || 1) * 0.6;
      // gentle sway
      const sway = Math.sin(elapsedSec * 0.9 + i * 1.7) * 0.025;
      Quaternion.RotationYawPitchRollToRef(yaw, pitch, sway, q);
      pos.set(pA.x, pA.y, pA.z);
      Matrix.ComposeToRef(scale, q, pos, m);
      cabinMesh.thinInstanceSetMatrixAt(i, m, false);
    }
    cabinMesh.thinInstanceBufferUpdated('matrix');
  };

  return { update, progress: p };
}
