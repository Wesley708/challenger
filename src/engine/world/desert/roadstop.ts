// ————————————————————————————————————————————————————————————————————————————
// DESERT SCENERY — Retro road stop "POSTO DO CÂNION · DINER 66"
// Gas station + 2 vintage pumps + flat-roof canopy + neon pylon + convenience
// store + 4-door motel with AC units + low fence + dirt lot + billboard +
// green "CÂNION VERMELHO · 3 km" highway sign.
// Anchored at lap progress 0.125 (start straight), 56 m outward on the left.
// ————————————————————————————————————————————————————————————————————————————
import { Mesh, PBRMaterial, Scene, TransformNode } from '@babylonjs/core';
import { GeoBuilder, type RGB, lin, mixRGB, scaleRGB } from './geometry';
import { maxGroundAround, roadClear, siteAt } from './track';
import { groundHeightAt } from '../mapLayout';
import {
  createUnlitSignPlane,
  textureBillboard,
  textureHighwaySign,
  textureNeonSign,
} from './signs';
import type { PBRMaterial as PBRMat } from '@babylonjs/core';

const C_CREAM = lin('#e6dcc6');
const C_CREAM_DARK = lin('#cbbfa8');
const C_TERRA = lin('#b5532f');
const C_TERRA_DARK = lin('#8f3b26');
const C_OCHRE = lin('#d9924a');
const C_WOOD = lin('#7a5a3a');
const C_WOOD_DARK = lin('#5b4128');
const C_METAL = lin('#2b2b2e');
const C_GLASS = lin('#2c3d4a');
const C_GLASS_LIGHT = lin('#5f7d8c');
const C_DIRT = lin('#a8603c');
const C_DIRT_LIGHT = lin('#c08552');
const C_GREEN = lin('#4f7f45');
const C_BONE = lin('#e8dcc0');
const C_AMBER = lin('#e8a24a');
const C_WARM = lin('#ffb347');

export const STATION_SITE = { progress: 0.125, lateral: 56 };
export const BILLBOARD_SITE = { progress: 0.108, lateral: 37 };
export const HIGHWAY_SIGN_SITE = { progress: 0.082, lateral: 23 };

export interface RoadStopHandle {
  update: (elapsedSec: number) => void;
}

export function buildRoadStop(
  scene: Scene,
  parent: TransformNode,
  material: PBRMaterial,
  shadowCasters: Mesh[],
  shadowGenerator: { addShadowCaster: (m: Mesh, visible?: boolean) => unknown } | null,
  isMobile: boolean,
): RoadStopHandle {
  const site = siteAt(STATION_SITE.progress, STATION_SITE.lateral);
  const frontG = groundHeightAt(site.x - site.frame.outX * 20, site.z - site.frame.outZ * 20);
  let padY = maxGroundAround(site.x, site.z, 22) + 0.08;
  if (!roadClear(site.x, site.z, 35)) padY = site.y + 0.1;

  const node = new TransformNode('desertRoadStopNode', scene);
  node.parent = parent;
  node.position.set(site.x, padY, site.z);
  node.rotation.y = site.yaw; // local +Z = outward, local -Z faces the road
  const rampDrop = Math.max(0.5, Math.min(4.5, padY - frontG + 0.3));

  const buf = new GeoBuilder();

  // ——— dirt lot pad + sloped skirt (hides the dune slope) ———
  const HALF_X = 28, HALF_Z = 18;
  buf.box(0, -1.1, 0, HALF_X * 2, 1.1, HALF_Z * 2, C_DIRT, 0, true);
  // inner lighter worn-earth patch
  buf.box(-4, 0.0, -3, 34, 0.05, 21, C_DIRT_LIGHT, 0, true);
  // sloped skirt around the pad
  const skirtOut = 7.5;
  const skirtY = -Math.max(4.5, rampDrop + 2.0);
  const corners: Array<[number, number]> = [
    [-HALF_X, -HALF_Z], [HALF_X, -HALF_Z], [HALF_X, HALF_Z], [-HALF_X, HALF_Z],
  ];
  for (let i = 0; i < 4; i++) {
    const a = corners[i], b = corners[(i + 1) % 4];
    const ax = a[0] * (1 + skirtOut / HALF_X), az = a[1] * (1 + skirtOut / HALF_Z);
    const bx = b[0] * (1 + skirtOut / HALF_X), bz = b[1] * (1 + skirtOut / HALF_Z);
    const mx = (a[0] + b[0]) * 0.5, mz = (a[1] + b[1]) * 0.5;
    const hint: [number, number, number] = [mx / HALF_X, 0.4, mz / HALF_Z];
    buf.quad([a[0], 0, a[1]], [b[0], 0, b[1]], [bx, skirtY, bz], [ax, skirtY, az], scaleRGB(C_DIRT, 0.92), hint);
  }
  // entrance ramp towards the road (local -Z, x in [-6, 4])
  const rampTop = 0.0, rampBot = -rampDrop;
  const rx0 = -7, rx1 = 5;
  buf.quad([rx0, rampTop, -HALF_Z], [rx1, rampTop, -HALF_Z], [rx1, rampBot, -HALF_Z - 7], [rx0, rampBot, -HALF_Z - 7], C_DIRT_LIGHT, [0, 1, -0.3]);

  // ——— flat-roof canopy over the pumps ———
  const canX = -10, canZ = -5.5, canW = 21, canD = 12, canH = 5.7;
  buf.box(canX, canH, canZ, canW, 0.7, canD, C_CREAM, 0, true);
  // fascia bands (red + ochre stripe) wrapping the roof slab
  buf.box(canX, canH - 0.02, canZ - canD * 0.5 - 0.12, canW + 0.5, 0.78, 0.26, C_TERRA, 0, true);
  buf.box(canX, canH - 0.02, canZ + canD * 0.5 + 0.12, canW + 0.5, 0.78, 0.26, C_TERRA, 0, true);
  buf.box(canX - canW * 0.5 - 0.12, canH - 0.02, canZ, 0.26, 0.78, canD + 0.5, C_TERRA, 0, true);
  buf.box(canX + canW * 0.5 + 0.12, canH - 0.02, canZ, 0.26, 0.78, canD + 0.5, C_TERRA, 0, true);
  buf.box(canX, canH + 0.76, canZ, canW + 0.3, 0.14, canD + 0.3, C_OCHRE, 0, true);
  // canopy posts
  for (const px of [canX - canW * 0.5 + 1.4, canX + canW * 0.5 - 1.4]) {
    for (const pz of [canZ - canD * 0.5 + 1.1, canZ + canD * 0.5 - 1.1]) {
      buf.box(px, 0, pz, 0.55, canH, 0.55, C_CREAM_DARK, 0, true);
      buf.box(px, 0, pz, 0.85, 0.45, 0.85, C_METAL, 0, true);
    }
  }

  // ——— two vintage pumps ———
  for (const px of [canX - 3.6, canX + 3.6]) {
    buf.box(px, 0, canZ, 1.5, 0.32, 1.2, C_METAL, 0, true);
    buf.box(px, 0.32, canZ, 1.15, 1.75, 0.85, C_CREAM, 0, true);
    buf.box(px, 1.15, canZ, 1.19, 0.42, 0.89, C_TERRA, 0, true);
    buf.box(px, 1.86, canZ, 0.95, 0.2, 0.75, C_CREAM_DARK, 0, true);
    // glass globe
    buf.cylinder(px, 2.06, canZ, 0.36, 0.3, 0.46, 8, C_AMBER, { capTop: true, jitter: 0.04 });
    buf.cylinder(px, 2.52, canZ, 0.22, 0.08, 0.18, 8, C_TERRA, { capTop: true, jitter: 0.04 });
    // hose + nozzle
    buf.box(px + 0.75, 0.75, canZ - 0.2, 0.16, 1.15, 0.16, C_METAL, 0, true);
    buf.box(px + 0.78, 1.0, canZ - 0.55, 0.22, 0.5, 0.5, C_TERRA_DARK, 0, true);
  }

  // ——— convenience kiosk ———
  const kx = -11.5, kz = 7.2, kW = 11, kD = 6.4, kH = 3.5;
  buf.box(kx, 0, kz, kW, 1.0, kD, C_TERRA, 0, true);
  buf.box(kx, 1.0, kz, kW, kH - 1.0, kD, C_CREAM, 0, true);
  buf.box(kx, kH, kz, kW + 0.9, 0.32, kD + 0.9, C_CREAM_DARK, 0, true);
  buf.box(kx, kH + 0.32, kz, kW - 1.0, 0.12, kD - 1.0, lin('#b8ad97'), 0, true);
  // storefront window band (towards road, -Z)
  const kFront = kz - kD * 0.5 - 0.06;
  buf.box(kx - 1.2, 1.25, kFront, 6.2, 1.55, 0.14, C_METAL, 0, true);
  buf.box(kx - 1.2, 1.38, kFront - 0.02, 5.7, 1.28, 0.14, C_GLASS, 0, true);
  buf.box(kx - 2.6, 2.2, kFront - 0.06, 2.2, 0.35, 0.12, C_GLASS_LIGHT, 0, true);
  buf.box(kx - 0.2, 1.75, kFront - 0.06, 1.4, 0.5, 0.12, C_GLASS_LIGHT, 0, true);
  // door
  buf.box(kx + 3.6, 0.0, kFront, 1.25, 2.3, 0.16, C_TERRA_DARK, 0, true);
  buf.box(kx + 3.6, 0.2, kFront - 0.05, 0.95, 1.95, 0.14, C_WOOD, 0, true);
  // roof AC + vent pipe
  buf.box(kx - 2.5, kH + 0.44, kz + 0.6, 1.9, 0.75, 1.5, C_CREAM_DARK, 0, true);
  buf.box(kx - 2.5, kH + 0.44, kz + 0.6, 1.4, 0.9, 0.3, C_METAL, 0, true);
  buf.cylinder(kx + 2.6, kH + 0.44, kz - 1.0, 0.22, 0.22, 1.1, 6, C_METAL, { capTop: true, jitter: 0.03 });

  // ——— motel block with 4 doors + AC units ———
  const mx = 13, mz = 9.6, mW = 18, mD = 6.8, mH = 3.9;
  buf.box(mx, 0, mz, mW, 0.9, mD, C_TERRA, 0, true);
  buf.box(mx, 0.9, mz, mW, mH - 0.9, mD, C_CREAM, 0, true);
  buf.box(mx, mH, mz, mW + 1.1, 0.36, mD + 1.1, C_CREAM_DARK, 0, true);
  // roof parapet
  buf.box(mx, mH + 0.36, mz - mD * 0.5 - 0.25, mW + 0.6, 0.35, 0.4, C_CREAM, 0, true);
  // colored stripe
  buf.box(mx, 2.55, mz - mD * 0.5 - 0.04, mW + 0.06, 0.28, 0.1, C_TERRA_DARK, 0, true);
  // walkway slab + step
  const mFront = mz - mD * 0.5;
  buf.box(mx, 0, mFront - 1.35, mW + 0.4, 0.22, 2.7, C_CREAM_DARK, 0, true);
  const doorX = [7.5, 11.6, 15.7, 19.8];
  for (let d = 0; d < doorX.length; d++) {
    const dx = doorX[d];
    const doorCol = d % 2 === 0 ? C_TERRA : C_WOOD;
    buf.box(dx, 0.22, mFront - 0.08, 1.42, 2.34, 0.14, C_WOOD_DARK, 0, true);
    buf.box(dx, 0.26, mFront - 0.1, 1.1, 2.12, 0.14, doorCol, 0, true);
    buf.box(dx + 0.36, 1.2, mFront - 0.17, 0.1, 0.24, 0.06, C_AMBER, 0, true);
    // small window beside the door
    buf.box(dx + 1.35, 1.35, mFront - 0.07, 1.0, 0.95, 0.12, C_METAL, 0, true);
    buf.box(dx + 1.35, 1.42, mFront - 0.09, 0.82, 0.78, 0.12, C_GLASS, 0, true);
    // AC unit above/beside
    buf.box(dx + 1.35, 2.62, mFront - 0.32, 0.95, 0.56, 0.5, C_CREAM_DARK, 0, true);
    buf.box(dx + 1.35, 2.72, mFront - 0.58, 0.72, 0.1, 0.06, C_METAL, 0, true);
    buf.box(dx + 1.35, 2.92, mFront - 0.58, 0.72, 0.08, 0.06, C_METAL, 0, true);
  }
  // "DINER 66" small box sign over the walkway (neon-free, painted)
  buf.box(mx, mH + 0.3, mFront - 0.55, 4.6, 0.9, 0.35, C_METAL, 0, true);
  buf.box(mx, mH + 0.42, mFront - 0.74, 4.0, 0.62, 0.08, C_WARM, 0, true);

  // ——— low picket rail fence along the lot front (driveway gap x in [-7, 5]) ———
  const fenceZ = -HALF_Z + 0.6;
  const fenceRuns: Array<[number, number]> = [
    [-HALF_X + 0.5, -8.2],
    [6.2, HALF_X - 0.5],
  ];
  for (const [x0, x1] of fenceRuns) {
    const postCount = Math.max(2, Math.round((x1 - x0) / 4));
    for (let i = 0; i <= postCount; i++) {
      const px = x0 + ((x1 - x0) * i) / postCount;
      buf.box(px, 0, fenceZ, 0.22, 1.15, 0.22, C_WOOD_DARK, 0, true);
    }
    buf.box((x0 + x1) * 0.5, 0.48, fenceZ, x1 - x0, 0.14, 0.1, C_WOOD, 0, true);
    buf.box((x0 + x1) * 0.5, 0.9, fenceZ, x1 - x0, 0.14, 0.1, C_WOOD, 0, true);
  }

  // ——— neon pylon (structure; the glowing board is a textured plane) ———
  const pylX = -24, pylZ = -13.5;
  for (const px of [pylX - 1.9, pylX + 1.9]) {
    buf.box(px, -1.5, pylZ, 0.4, 8.8, 0.4, C_METAL, 0, true);
    buf.box(px, 0, pylZ, 0.9, 0.6, 0.9, C_CREAM_DARK, 0, true);
  }
  buf.box(pylX, 7.1, pylZ, 7.6, 3.9, 0.4, C_METAL, 0, true);
  buf.box(pylX, 10.95, pylZ, 7.9, 0.22, 0.5, C_TERRA, 0, true);

  // ——— oil drums + old tire stack beside the kiosk ———
  buf.cylinder(kx + 5.8, 0, kz - 2.0, 0.42, 0.42, 1.05, 8, C_TERRA, { capTop: true, jitter: 0.05 });
  buf.cylinder(kx + 6.6, 0, kz - 1.4, 0.42, 0.42, 1.05, 8, C_GREEN, { capTop: true, jitter: 0.05 });
  buf.cylinder(kx + 6.1, 1.05, kz - 2.1, 0.42, 0.42, 1.05, 8, C_OCHRE, { capTop: true, jitter: 0.05 });

  const structure = buf.finalize('desertRoadStop', node, material, scene, { receiveShadows: true });
  shadowCasters.push(structure);
  shadowGenerator?.addShadowCaster(structure, false);

  // ——— neon board (front + back planes with the same canvas texture) ———
  const neonTex = textureNeonSign(scene, 'desertNeonTex', [
    { text: 'POSTO DO', color: '#ffb347', size: 74 },
    { text: 'CÂNION', color: '#ffb347', size: 122 },
    { text: 'DINER 66', color: '#ff6b3d', size: 76 },
  ]);
  const front = createUnlitSignPlane(scene, node, 'desertNeonFront', 7.3, 3.65, neonTex, {
    x: pylX,
    y: 9.05,
    z: pylZ - 0.24,
    yaw: 0,
  });
  const back = createUnlitSignPlane(scene, node, 'desertNeonBack', 7.3, 3.65, neonTex, {
    x: pylX,
    y: 9.05,
    z: pylZ + 0.24,
    yaw: Math.PI,
  });
  const neonMats: PBRMat[] = [front.material, back.material];

  // ——— billboard (separate site, closer to the road, angled at approaching cars) ———
  const bbSite = siteAt(BILLBOARD_SITE.progress, BILLBOARD_SITE.lateral);
  if (roadClear(bbSite.x, bbSite.z, 24)) {
    const bbNode = new TransformNode('desertBillboardNode', scene);
    bbNode.parent = parent;
    const bbY = maxGroundAround(bbSite.x, bbSite.z, 5) + 0.05;
    bbNode.position.set(bbSite.x, bbY, bbSite.z);
    bbNode.rotation.y = bbSite.yaw + 0.42;
    const bbBuf = new GeoBuilder();
    for (const px of [-2.8, 2.8]) {
      bbBuf.box(px, -1.8, 0.12, 0.36, 6.4, 0.36, C_WOOD_DARK, 0, true);
      bbBuf.box(px, -1.8, 0.12, 0.7, 0.5, 0.7, C_DIRT, 0, true);
    }
    bbBuf.box(0, 4.35, 0.1, 9.9, 0.28, 0.3, C_METAL, 0, true);
    bbBuf.box(0, 9.2, 0.1, 9.9, 0.28, 0.3, C_METAL, 0, true);
    bbBuf.box(0, 4.5, 0.24, 9.7, 4.85, 0.24, C_WOOD_DARK, 0, true);
    const bbMesh = bbBuf.finalize('desertBillboard', bbNode, material, scene, { receiveShadows: false });
    const bbTex = textureBillboard(scene, 'desertBillboardTex');
    createUnlitSignPlane(scene, bbNode, 'desertBillboardFace', 9.5, 4.75, bbTex, {
      x: 0,
      y: 6.95,
      z: 0.09,
    });
    shadowCasters.push(bbMesh);
    shadowGenerator?.addShadowCaster(bbMesh, false);
  }

  // ——— green highway sign "CÂNION VERMELHO · 3 km" (faces oncoming traffic) ———
  const hsSite = siteAt(HIGHWAY_SIGN_SITE.progress, HIGHWAY_SIGN_SITE.lateral);
  if (roadClear(hsSite.x, hsSite.z, 21)) {
    const hsNode = new TransformNode('desertHighwaySignNode', scene);
    hsNode.parent = parent;
    hsNode.position.set(hsSite.x, groundHeightAt(hsSite.x, hsSite.z), hsSite.z);
    hsNode.rotation.y = hsSite.yaw + Math.PI / 2; // face oncoming cars
    const hsBuf = new GeoBuilder();
    for (const px of [-1.6, 1.6]) {
      hsBuf.box(px, -0.8, 0.08, 0.18, 4.4, 0.18, C_METAL, 0, true);
      hsBuf.box(px, -0.8, 0.08, 0.45, 0.35, 0.45, C_CREAM_DARK, 0, true);
    }
    hsBuf.box(0, 1.85, 0.16, 4.9, 1.85, 0.14, C_METAL, 0, true);
    hsBuf.box(0, 1.9, 0.1, 4.7, 1.65, 0.16, lin('#1f4a35'), 0, true);
    const hsMesh = hsBuf.finalize('desertHighwaySign', hsNode, material, scene, { receiveShadows: false });
    const hsTex = textureHighwaySign(scene, 'desertHighwaySignTex', 'CÂNION VERMELHO', '3 km');
    createUnlitSignPlane(scene, hsNode, 'desertHighwaySignFace', 4.55, 1.55, hsTex, {
      x: 0,
      y: 2.72,
      z: -0.01,
    });
    shadowCasters.push(hsMesh);
    shadowGenerator?.addShadowCaster(hsMesh, false);
  }

  const update = (elapsedSec: number): void => {
    // very slow, subtle neon breathing (never fast blinking)
    const k = 0.93 + 0.07 * Math.sin(elapsedSec * 1.15);
    for (let i = 0; i < neonMats.length; i++) {
      neonMats[i].albedoColor.set(k, k * 0.97, k * 0.93);
    }
  };
  return { update };
}
