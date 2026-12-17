// ————————————————————————————————————————————————————————————————————————————
// DESERT SCENERY — roadside props:
//  · wooden utility pole line with catenary wires along the start straight
//  · hero saguaro "gardens" (thin-instanced 7-sided saguaros with 2 arms)
//  · 3 rustic wooden signs ("CÂNION VERMELHO →", "MIRANTE", "MIRANTE DO POENTE")
//  · dry straw grass tufts (thin-instanced) around signs/poles/gardens
//  · low-poly cow skull + ribs beside the pole line
// ————————————————————————————————————————————————————————————————————————————
import { Mesh, PBRMaterial, Scene, TransformNode, Vector3 } from '@babylonjs/core';
import { GeoBuilder, type RGB, hash01, lin, scaleRGB } from './geometry';
import { groundHeightAt } from '../mapLayout';
import { roadClear, siteAt } from './track';
import { createSignPlane, textureRusticSign } from './signs';
import { applyThinInstances } from '../worldMeshUtils';

const C_WOOD = lin('#7a5a3a');
const C_WOOD_DARK = lin('#5b4128');
const C_WIRE = lin('#26262a');
const C_BONE = lin('#e8dcc0');
const C_BONE_DARK = lin('#b8a988');
const C_CACTUS = lin('#4f7f45');
const C_CACTUS_DARK = lin('#3d6537');
const C_CACTUS_LIGHT = lin('#6b9a5a');
const C_STRAW = lin('#c9a95c');
const C_STRAW_DARK = lin('#a8863f');

const POLE_LINE = { progressStart: 0.06, progressEnd: 0.144, count: 9, lateral: 24 };

export function buildPoles(
  scene: Scene,
  parent: TransformNode,
  material: PBRMaterial,
  isMobile: boolean,
): Mesh[] {
  const count = isMobile ? 6 : POLE_LINE.count;
  const poles: Array<{ x: number; y: number; z: number; ax: number; az: number; tx: number; tz: number }> = [];
  for (let i = 0; i < count; i++) {
    const p = POLE_LINE.progressStart + ((POLE_LINE.progressEnd - POLE_LINE.progressStart) * i) / (POLE_LINE.count - 1);
    const site = siteAt(p, POLE_LINE.lateral);
    if (!roadClear(site.x, site.z, 21)) continue;
    const f = site.frame;
    // crossarm perpendicular to the wire run (approx along the track tangent)
    poles.push({ x: site.x, y: site.y, z: site.z, ax: -f.outX, az: -f.outZ, tx: f.tanX, tz: f.tanZ });
  }
  if (poles.length === 0) return [];

  const poleHeight = 8.4;
  const armHalf = 1.35;
  const armY = 7.75;
  const buf = new GeoBuilder();

  for (let i = 0; i < poles.length; i++) {
    const p = poles[i];
    // pole (slightly tapered, sunk 1.2 m)
    buf.cylinder(p.x, p.y - 1.2, p.z, 0.2, 0.14, poleHeight + 1.2, 6, C_WOOD_DARK, {
      capTop: true,
      jitter: 0.07,
      phase: i * 0.7,
    });
    // crossarm (along p.ax, p.az)
    const armYaw = Math.atan2(-p.az, p.ax);
    buf.box(p.x, p.y + armY - 0.09, p.z, armHalf * 2, 0.18, 0.18, C_WOOD, armYaw, true);
    // brace
    buf.box(p.x, p.y + armY - 0.65, p.z, 0.12, 0.12, 0.12, C_WOOD_DARK, armYaw, true);
    // insulator pegs at 3 attach points
    for (const off of [-1.1, 0, 1.1]) {
      const ix = p.x + p.ax * off, iz = p.z + p.az * off;
      buf.cylinder(ix, p.y + armY + 0.09, iz, 0.1, 0.07, 0.22, 5, C_BONE_DARK, { capTop: true, jitter: 0.02, phase: 0.3 });
    }
  }
  // cross-bracing top caps
  for (const p of poles) {
    buf.cylinder(p.x, p.y + poleHeight, p.z, 0.16, 0.04, 0.25, 6, C_WOOD_DARK, { capTop: true, jitter: 0.03 });
  }

  // ——— cow skull + ribs near the second pole ———
  if (poles.length > 2) {
    const base = poles[2];
    const sx = base.x + base.tx * 4.5 - base.ax * 3.0;
    const sz = base.z + base.tz * 4.5 - base.az * 3.0;
    const sy = groundHeightAt(sx, sz);
    const sc = 1.5;
    // cranium + snout
    buf.box(sx, sy + 0.18 * sc, sz, 0.52 * sc, 0.44 * sc, 0.46 * sc, C_BONE, 0.4, true);
    buf.box(sx + 0.05, sy + 0.12 * sc, sz + 0.34 * sc, 0.28 * sc, 0.26 * sc, 0.42 * sc, C_BONE, 0.4, true);
    // eye sockets (dark)
    buf.box(sx - 0.14 * sc, sy + 0.36 * sc, sz + 0.16 * sc, 0.11 * sc, 0.12 * sc, 0.1 * sc, C_WIRE, 0.4, false);
    buf.box(sx + 0.16 * sc, sy + 0.36 * sc, sz + 0.18 * sc, 0.11 * sc, 0.12 * sc, 0.1 * sc, C_WIRE, 0.4, false);
    // horns (sweep out and up)
    for (const side of [-1, 1]) {
      buf.tube(
        [
          [sx + side * 0.24 * sc, sy + 0.48 * sc, sz - 0.02 * sc],
          [sx + side * 0.62 * sc, sy + 0.55 * sc, sz - 0.1 * sc],
          [sx + side * 0.88 * sc, sy + 0.86 * sc, sz - 0.16 * sc],
        ],
        0.1 * sc,
        4,
        C_BONE,
        0.03 * sc,
      );
    }
    // ribs + a long bone on the sand
    const ribCol = scaleRGB(C_BONE, 0.94);
    for (let r = 0; r < 3; r++) {
      const rx = sx + 1.4 + r * 1.1, rz = sz - 0.9 - r * 0.35;
      const ry = groundHeightAt(rx, rz);
      buf.tube(
        [
          [rx, ry + 0.06, rz],
          [rx + 0.9, ry + 0.28, rz + 0.35],
          [rx + 1.5, ry + 0.06, rz + 0.75],
        ],
        0.075,
        4,
        ribCol,
      );
    }
    buf.tube(
      [
        [sx - 1.6, sy + 0.1, sz - 1.2],
        [sx - 0.4, sy + 0.14, sz - 1.7],
      ],
      0.09,
      5,
      ribCol,
      0.07,
    );
  }

  const poleMesh = buf.finalize('desertPoles', parent, material, scene, { receiveShadows: false });

  // ——— catenary wires ———
  const wbuf = new GeoBuilder();
  for (let i = 0; i < poles.length - 1; i++) {
    const a = poles[i], b = poles[i + 1];
    for (const off of [-1.1, 0, 1.1]) {
      const ax = a.x + a.ax * off, az = a.z + a.az * off, ay = a.y + armY + 0.3;
      const bx = b.x + b.ax * off, bz = b.z + b.az * off, by = b.y + armY + 0.3;
      const sag = 1.5 + (off === 0 ? 0.25 : 0);
      const segs = 6;
      const path: Array<[number, number, number]> = [];
      for (let s = 0; s <= segs; s++) {
        const u = s / segs;
        path.push([ax + (bx - ax) * u, ay + (by - ay) * u - sag * 4 * u * (1 - u), az + (bz - az) * u]);
      }
      wbuf.tube(path, 0.03, 3, C_WIRE);
    }
  }
  const wireMat = new PBRMaterial('desertWireMat', scene);
  wireMat.albedoColor.set(1, 1, 1);
  wireMat.roughness = 0.8;
  wireMat.metallic = 0.1;
  wireMat.environmentIntensity = 0.2;
  wireMat.maxSimultaneousLights = 3;
  wireMat.fogEnabled = true;
  const wireMesh = wbuf.finalize('desertPoleWires', parent, wireMat, scene, { receiveShadows: false });
  return [poleMesh, wireMesh];
}

// ————————————————————————————————————————————————————————————————————————————
// Hero saguaro gardens (thin-instanced)
// ————————————————————————————————————————————————————————————————————————————
function buildSaguaroBuf(): GeoBuilder {
  const buf = new GeoBuilder();
  // trunk: 7-sided, tapered
  buf.cylinder(0, 0, 0, 0.3, 0.24, 3.3, 7, C_CACTUS, {
    capTop: false,
    jitter: 0.08,
    phase: 0.2,
    topYJitter: (i) => (i % 2 === 0 ? 0.06 : -0.04),
  });
  // rounded crown
  buf.cylinder(0, 3.3, 0, 0.24, 0.02, 0.5, 7, C_CACTUS_LIGHT, { capTop: false, jitter: 0.06, phase: 0.2 });
  // arm 1 (left, elbow + riser)
  const armY = 1.55;
  buf.tube(
    [
      [-0.12, armY, 0],
      [-0.55, armY - 0.08, 0],
      [-0.95, armY + 0.1, 0],
    ],
    0.19,
    6,
    C_CACTUS_DARK,
  );
  buf.cylinder(-0.95, armY + 0.02, 0, 0.19, 0.17, 1.0, 6, C_CACTUS, { capTop: false, jitter: 0.07 });
  buf.cylinder(-0.95, armY + 1.02, 0, 0.17, 0.02, 0.34, 6, C_CACTUS_LIGHT, { capTop: false, jitter: 0.05 });
  // arm 2 (right, higher, shorter)
  const arm2Y = 2.05;
  buf.tube(
    [
      [0.12, arm2Y, 0.04],
      [0.5, arm2Y - 0.05, 0.08],
      [0.82, arm2Y + 0.12, 0.1],
    ],
    0.17,
    6,
    C_CACTUS_DARK,
  );
  buf.cylinder(0.82, arm2Y + 0.05, 0.1, 0.17, 0.15, 0.72, 6, C_CACTUS, { capTop: false, jitter: 0.07 });
  buf.cylinder(0.82, arm2Y + 0.77, 0.1, 0.15, 0.02, 0.3, 6, C_CACTUS_LIGHT, { capTop: false, jitter: 0.05 });
  return buf;
}

interface GardenSite { progress: number; lateral: number; count: number; radius: number; seed: number }
const GARDEN_SITES: GardenSite[] = [
  { progress: 0.165, lateral: 29, count: 5, radius: 7, seed: 1.3 },
  { progress: 0.69, lateral: 28, count: 5, radius: 7, seed: 6.6 },
  { progress: 0.84, lateral: 31, count: 5, radius: 7, seed: 2.7 },
  { progress: 0.505, lateral: -28, count: 4, radius: 6, seed: 4.1 },
  { progress: 0.9, lateral: 27, count: 4, radius: 6, seed: 5.9 },
];

export function buildSaguaroGardens(
  scene: Scene,
  parent: TransformNode,
  material: PBRMaterial,
  isMobile: boolean,
): Mesh | null {
  const buf = buildSaguaroBuf();
  const mesh = buf.finalize('desertHeroSaguaros', parent, material, scene, { receiveShadows: false });
  const inst: Array<{ pos: Vector3; yaw: number; scale: Vector3; color: [number, number, number] }> = [];
  const used = isMobile ? GARDEN_SITES.slice(0, 2) : GARDEN_SITES;
  let id = 0;
  for (const g of used) {
    const c = siteAt(g.progress, g.lateral);
    const n = isMobile ? Math.max(3, g.count - 2) : g.count;
    for (let i = 0; i < n; i++) {
      const ang = hash01(i, id, g.seed) * Math.PI * 2;
      const rad = 1.5 + Math.sqrt(hash01(i + 9, id, g.seed)) * g.radius;
      const x = c.x + Math.cos(ang) * rad;
      const z = c.z + Math.sin(ang) * rad;
      if (!roadClear(x, z, 23)) continue;
      const sc = 0.72 + hash01(i + 21, id, g.seed) * 0.42;
      const tint = 0.9 + hash01(i + 33, id, g.seed) * 0.2;
      inst.push({
        pos: new Vector3(x, groundHeightAt(x, z) - 0.08, z),
        yaw: hash01(i + 41, id, g.seed) * Math.PI * 2,
        scale: new Vector3(sc, sc * (0.88 + hash01(i + 51, id, g.seed) * 0.3), sc),
        color: [tint * 0.95, tint * 1.02, tint * 0.92],
      });
      id++;
    }
  }
  if (inst.length === 0) {
    mesh.dispose();
    return null;
  }
  applyThinInstances(mesh, inst, true);
  return mesh;
}

// ————————————————————————————————————————————————————————————————————————————
// Rustic wooden signs
// ————————————————————————————————————————————————————————————————————————————
interface RusticSignSpec { progress: number; lateral: number; text: string; sub?: string; yawOffset?: number }
const RUSTIC_SIGNS: RusticSignSpec[] = [
  { progress: 0.046, lateral: 24, text: 'CÂNION VERMELHO', sub: '→' },
  { progress: 0.245, lateral: 25, text: 'MIRANTE', sub: 'ARCO DO CÂNION →' },
  { progress: 0.873, lateral: 24, text: 'MIRANTE DO POENTE', sub: '↓' },
];

export function buildRusticSigns(
  scene: Scene,
  parent: TransformNode,
  material: PBRMaterial,
  isMobile: boolean,
): void {
  const specs = isMobile ? RUSTIC_SIGNS.slice(0, 2) : RUSTIC_SIGNS;
  const boardW = 4.4, boardH = 1.32;
  for (let i = 0; i < specs.length; i++) {
    const s = specs[i];
    const site = siteAt(s.progress, s.lateral);
    if (!roadClear(site.x, site.z, 21)) continue;
    const node = new TransformNode(`desertRusticSignNode_${i}`, scene);
    node.parent = parent;
    node.position.set(site.x, site.y, site.z);
    // face oncoming traffic: local +Z = track tangent → plane front (-Z) looks back at approaching cars
    node.rotation.y = site.yaw + Math.PI / 2;
    const buf = new GeoBuilder();
    for (const px of [-1.7, 1.7]) {
      buf.box(px, -0.7, 0.06, 0.26, 3.3, 0.26, C_WOOD_DARK, 0, true);
      buf.box(px, -0.7, 0.06, 0.5, 0.4, 0.5, C_WOOD_DARK, 0, true);
    }
    buf.box(0, 1.6, 0.1, boardW + 0.2, boardH + 0.16, 0.16, C_WOOD, 0, true);
    buf.box(0, 1.6, 0.1, boardW + 0.34, 0.14, 0.22, C_WOOD_DARK, 0, true);
    buf.box(0, 1.6 + boardH + 0.02, 0.1, boardW + 0.34, 0.14, 0.22, C_WOOD_DARK, 0, true);
    buf.finalize(`desertRusticSign_${i}`, node, material, scene, { receiveShadows: false });
    const tex = textureRusticSign(scene, `desertRusticSignTex_${i}`, s.text, s.sub);
    createSignPlane(scene, node, `desertRusticSignFace_${i}`, boardW, boardH, tex, {
      emissive: 0.3,
      x: 0,
      y: 1.6 + boardH * 0.5,
      z: 0.1 - 0.09,
      yaw: 0,
      twoSided: true,
    });
  }
}

// ————————————————————————————————————————————————————————————————————————————
// Dry straw grass tufts (thin-instanced)
// ————————————————————————————————————————————————————————————————————————————
function buildTuftBuf(): GeoBuilder {
  const buf = new GeoBuilder();
  const blades = 5;
  for (let i = 0; i < blades; i++) {
    const a = (i / blades) * Math.PI * 2 + 0.4;
    const r = 0.16 + (i % 3) * 0.08;
    const bx = Math.cos(a) * 0.12, bz = Math.sin(a) * 0.12;
    const tx = Math.cos(a) * r, tz = Math.sin(a) * r;
    const h = 0.55 + (i % 3) * 0.16;
    const col = i % 2 === 0 ? C_STRAW : C_STRAW_DARK;
    const hint: [number, number, number] = [Math.cos(a), 0.3, Math.sin(a)];
    buf.tri([bx - 0.09, 0, bz], [bx + 0.09, 0, bz], [tx, h, tz], col, hint);
    buf.tri([bx, 0, bz - 0.09], [bx, 0, bz + 0.09], [tx, h, tz], scaleRGB(col, 0.86), hint);
  }
  return buf;
}

export function buildTufts(
  scene: Scene,
  parent: TransformNode,
  material: PBRMaterial,
  isMobile: boolean,
): Mesh | null {
  const buf = buildTuftBuf();
  const mesh = buf.finalize('desertDryTufts', parent, material, scene, { receiveShadows: false });
  const inst: Array<{ pos: Vector3; yaw: number; scale: Vector3; color: [number, number, number] }> = [];
  const centers: Array<{ progress: number; lateral: number; n: number; seed: number }> = [
    { progress: 0.046, lateral: 25.5, n: 5, seed: 0.7 },
    { progress: 0.245, lateral: 26.5, n: 4, seed: 1.9 },
    { progress: 0.125, lateral: 30, n: 6, seed: 2.6 },
    { progress: 0.255, lateral: 38, n: 5, seed: 3.3 },
    { progress: 0.873, lateral: 25.5, n: 5, seed: 4.4 },
    { progress: 0.165, lateral: 30, n: 4, seed: 5.1 },
  ];
  const nScale = isMobile ? 0.5 : 1;
  let id = 0;
  for (const c of centers) {
    const base = siteAt(c.progress, c.lateral);
    const n = Math.max(2, Math.round(c.n * nScale));
    for (let i = 0; i < n; i++) {
      const ang = hash01(i, id, c.seed) * Math.PI * 2;
      const rad = 1.2 + hash01(i + 7, id, c.seed) * 4.5;
      const x = base.x + Math.cos(ang) * rad;
      const z = base.z + Math.sin(ang) * rad;
      if (!roadClear(x, z, 22.5)) continue;
      const s = 0.8 + hash01(i + 13, id, c.seed) * 0.8;
      inst.push({
        pos: new Vector3(x, groundHeightAt(x, z) - 0.03, z),
        yaw: hash01(i + 19, id, c.seed) * Math.PI * 2,
        scale: new Vector3(s, s * (0.85 + hash01(i + 29, id, c.seed) * 0.5), s),
        color: [1, 1, 1],
      });
      id++;
    }
  }
  if (inst.length === 0) {
    mesh.dispose();
    return null;
  }
  applyThinInstances(mesh, inst, true);
  return mesh;
}
