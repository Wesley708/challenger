// ————————————————————————————————————————————————————————————————————————————
// DESERT SCENERY — "Parque Eólico do Cânion": 8 low-poly wind turbines on the
// flat infield plain beside the long east straight (progress 0.36..0.46),
// 100-140 m from the centreline. Towers + nacelle are one mesh, each rotor is
// one mesh with 3 blades; rotors spin in update() with distinct speeds/phases.
// ————————————————————————————————————————————————————————————————————————————
import { Mesh, PBRMaterial, Scene, TransformNode } from '@babylonjs/core';
import { GeoBuilder, type RGB, lin, scaleRGB } from './geometry';
import { roadClear, siteAt } from './track';

const C_TOWER = lin('#e6dfd0');
const C_TOWER_SHADE = lin('#cfc5b1');
const C_BASE = lin('#a8452c');
const C_NACELLE = lin('#d8cfbd');
const C_BLADE = lin('#f0ebe0');
const C_BLADE_TIP = lin('#b5532f');
const C_DARK = lin('#2b2b2e');

export interface TurbineSite {
  progress: number;
  lateral: number;
  yaw: number;
  speed: number;
  phase: number;
}

/** lateral < 0 → infield (left of the east straight when driving south). */
export const TURBINE_SITES: TurbineSite[] = [
  { progress: 0.458, lateral: -105, yaw: 1.02, speed: 0.72, phase: 0.0 },
  { progress: 0.468, lateral: -123, yaw: 1.12, speed: 0.58, phase: 1.7 },
  { progress: 0.478, lateral: -141, yaw: 0.96, speed: 0.66, phase: 3.1 },
  { progress: 0.488, lateral: -105, yaw: 1.2, speed: 0.8, phase: 4.4 },
  { progress: 0.498, lateral: -123, yaw: 0.9, speed: 0.62, phase: 5.6 },
  { progress: 0.508, lateral: -141, yaw: 1.08, speed: 0.7, phase: 2.4 },
  { progress: 0.518, lateral: -105, yaw: 1.26, speed: 0.56, phase: 0.9 },
  { progress: 0.528, lateral: -123, yaw: 1.0, speed: 0.76, phase: 3.8 },
];

export const TURBINE_TOWER_H = 38;
const ROTOR_HUB_Y = 38.15;
const ROTOR_HUB_Z = 2.35;
const BLADE_LEN = 17.5;

function appendBlade(buf: GeoBuilder, angle: number): void {
  const cosA = Math.cos(angle), sinA = Math.sin(angle);
  const P = (x: number, y: number, z: number): [number, number, number] => [x * cosA - y * sinA, x * sinA + y * cosA, z];
  const segments: Array<{ y0: number; y1: number; w0: number; w1: number; t0: number; t1: number; col: RGB }> = [
    { y0: 1.3, y1: 3.0, w0: 0.95, w1: 1.15, t0: 0.42, t1: 0.4, col: C_BLADE },
    { y0: 3.0, y1: 10.5, w0: 1.15, w1: 0.85, t0: 0.4, t1: 0.3, col: C_BLADE },
    { y0: 10.5, y1: 15.5, w0: 0.85, w1: 0.5, t0: 0.3, t1: 0.2, col: C_BLADE },
    { y0: 15.5, y1: BLADE_LEN, w0: 0.5, w1: 0.16, t0: 0.2, t1: 0.1, col: C_BLADE_TIP },
  ];
  for (const s of segments) {
    const w0 = s.w0 * 0.5, w1 = s.w1 * 0.5, t0 = s.t0 * 0.5, t1 = s.t1 * 0.5;
    const a0 = P(-w0, s.y0, -t0), b0 = P(w0, s.y0, -t0), c0 = P(w0, s.y0, t0), d0 = P(-w0, s.y0, t0);
    const a1 = P(-w1, s.y1, -t1), b1 = P(w1, s.y1, -t1), c1 = P(w1, s.y1, t1), d1 = P(-w1, s.y1, t1);
    // +X face, -X face, +Z face, -Z face
    buf.quad(b0, b1, c1, c0, scaleRGB(s.col, 0.96), [cosA, -sinA, 0]);
    buf.quad(a0, a1, d1, d0, scaleRGB(s.col, 0.88), [-cosA, sinA, 0]);
    buf.quad(d0, d1, c1, c0, s.col, [0, 0, 1]);
    buf.quad(a0, a1, b1, b0, scaleRGB(s.col, 0.9), [0, 0, -1]);
  }
  // tip cap
  const wT = 0.08, tT = 0.05;
  const p1 = P(-wT, BLADE_LEN, -tT), p2 = P(wT, BLADE_LEN, -tT), p3 = P(wT, BLADE_LEN, tT), p4 = P(-wT, BLADE_LEN, tT);
  buf.quad(p1, p2, p3, p4, C_BLADE_TIP, [-sinA, cosA, 0]);
}

function buildTowerMesh(scene: Scene, material: PBRMaterial, name: string): GeoBuilder {
  const buf = new GeoBuilder();
  // terracotta footing
  buf.cylinder(0, 0, 0, 2.75, 2.45, 2.4, 8, C_BASE, { capTop: true, jitter: 0.08 });
  // tapered cream tower
  buf.cylinder(0, 2.4, 0, 2.45, 0.85, TURBINE_TOWER_H - 2.4, 8, C_TOWER, { capTop: false, jitter: 0.05, phase: Math.PI / 8 });
  // nacelle
  buf.box(0, TURBINE_TOWER_H - 0.5, 0.35, 2.0, 1.75, 3.6, C_NACELLE, 0, true);
  buf.box(0, TURBINE_TOWER_H - 0.78, -1.2, 1.4, 0.5, 1.2, C_TOWER_SHADE, 0, true);
  return buf;
}

function buildRotorBuf(): GeoBuilder {
  const buf = new GeoBuilder();
  for (let k = 0; k < 3; k++) appendBlade(buf, (k / 3) * Math.PI * 2);
  // hub: octagonal-ish block in the rotor plane
  buf.box(0, -1.35, -0.85, 2.7, 2.7, 1.7, C_DARK, 0, true);
  buf.box(0, -0.9, 0.85, 1.8, 1.8, 0.3, scaleRGB(C_DARK, 1.25), 0, true);
  return buf;
}

export interface WindFarmHandle {
  update: (elapsedSec: number) => void;
}

export function buildWindFarm(
  scene: Scene,
  parent: TransformNode,
  material: PBRMaterial,
  shadowCasters: Mesh[],
  shadowGenerator: { addShadowCaster: (m: Mesh, visible?: boolean) => unknown } | null,
  isMobile: boolean,
): WindFarmHandle {
  const sites = isMobile ? TURBINE_SITES.slice(0, 5) : TURBINE_SITES;

  // Master tower + master rotor built once, then cloned (shared geometry)
  const towerBuf = buildTowerMesh(scene, material, 'turbineTowerMaster');
  const towerMaster = towerBuf.finalize('desertTurbineTowerMaster', null, material, scene, { receiveShadows: false });
  const rotorBuf = buildRotorBuf();
  const rotorMaster = rotorBuf.finalize('desertTurbineRotorMaster', null, material, scene, { receiveShadows: false });

  const rotors: Array<{ mesh: Mesh; speed: number; phase: number }> = [];
  const nodes: TransformNode[] = [];

  for (let i = 0; i < sites.length; i++) {
    const s = sites[i];
    const site = siteAt(s.progress, s.lateral);
    if (!roadClear(site.x, site.z, 60)) continue;
    const node = new TransformNode(`desertTurbineNode_${i}`, scene);
    node.parent = parent;
    node.position.set(site.x, site.y - 0.2, site.z);
    node.rotation.y = s.yaw + Math.PI * 0.5; // hub faces east-ish toward the straight
    nodes.push(node);

    const tower = i === 0 ? towerMaster : (towerMaster.clone(`desertTurbineTower_${i}`) as Mesh);
    if (i === 0) tower.setEnabled(true);
    tower.parent = node;
    tower.position.set(0, 0, 0);
    tower.name = `desertTurbineTower_${i}`;
    tower.isPickable = false;
    tower.receiveShadows = false;
    tower.alwaysSelectAsActiveMesh = false;
    shadowCasters.push(tower);
    shadowGenerator?.addShadowCaster(tower, false);

    const rotor = i === 0 ? rotorMaster : (rotorMaster.clone(`desertTurbineRotor_${i}`) as Mesh);
    if (i === 0) rotor.setEnabled(true);
    rotor.parent = node;
    rotor.position.set(0, ROTOR_HUB_Y, ROTOR_HUB_Z);
    rotor.rotation.z = s.phase;
    rotor.name = `desertTurbineRotor_${i}`;
    rotor.isPickable = false;
    rotor.receiveShadows = false;
    rotors.push({ mesh: rotor, speed: s.speed, phase: s.phase });
  }

  // If nothing could be placed, drop the templates.
  if (nodes.length === 0) {
    towerMaster.dispose();
    rotorMaster.dispose();
  }

  // Preallocate scratch-free update: direct property writes only.
  const update = (elapsedSec: number): void => {
    for (let i = 0; i < rotors.length; i++) {
      const r = rotors[i];
      r.mesh.rotation.z = r.phase + elapsedSec * r.speed;
    }
  };
  return { update };
}
