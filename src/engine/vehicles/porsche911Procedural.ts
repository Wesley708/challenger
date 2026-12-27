import {
  Color3,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Scene,
  TransformNode,
  Vector3,
  VertexBuffer,
  VertexData,
} from '@babylonjs/core';

const WHEEL_FRONT_Z = 1.163;
const WHEEL_REAR_Z = -1.163;
const WHEEL_RADIUS_F = 0.322;
const WHEEL_RADIUS_R = 0.322;
const WHEEL_TRACK_FRONT = 0.818;
const WHEEL_TRACK_REAR = 0.868;
const TIRE_WIDTH_F = 0.255;
const TIRE_WIDTH_R = 0.305;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function makeMat(
  name: string,
  scene: Scene,
  hex: string,
  metallic: number,
  roughness: number,
  options?: {
    alpha?: number;
    emissiveHex?: string;
    emissiveIntensity?: number;
    backFaceCulling?: boolean;
    envIntensity?: number;
    directIntensity?: number;
  },
): PBRMaterial {
  const mat = new PBRMaterial(name, scene);
  mat.albedoColor = Color3.FromHexString(hex).toLinearSpace();
  mat.metallic = metallic;
  mat.roughness = roughness;
  mat.environmentIntensity = options?.envIntensity ?? 0.82;
  mat.directIntensity = options?.directIntensity ?? 1.42;
  mat.enableSpecularAntiAliasing = true;
  mat.clearCoat.isEnabled = false;
  if (options?.alpha !== undefined && options.alpha < 1) {
    mat.alpha = options.alpha;
    mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
  }
  if (options?.emissiveHex) {
    mat.emissiveColor = Color3.FromHexString(options.emissiveHex).toLinearSpace();
    mat.emissiveIntensity = options.emissiveIntensity ?? 1.2;
  }
  if (options?.backFaceCulling !== undefined) {
    mat.backFaceCulling = options.backFaceCulling;
  }
  return mat;
}

function finalizePart(mesh: Mesh, mat: PBRMaterial, parent: TransformNode): Mesh {
  mesh.parent = parent;
  mesh.material = mat;
  mesh.receiveShadows = false;
  mesh.isPickable = false;
  try {
    mesh.convertToFlatShadedMesh();
  } catch {
    // ignore if mesh lacks vertex buffer
  }
  return mesh;
}

function mergeInto(
  name: string,
  parts: Mesh[],
  mat: PBRMaterial,
  parent: TransformNode,
  _scene: Scene,
): Mesh | null {
  if (parts.length === 0) return null;
  if (parts.length === 1) {
    parts[0].name = name;
    return finalizePart(parts[0], mat, parent);
  }
  const hasAnyUv = parts.some((p) => p.isVerticesDataPresent(VertexBuffer.UVKind));
  if (hasAnyUv) {
    for (const p of parts) {
      if (!p.isVerticesDataPresent(VertexBuffer.UVKind)) {
        const vertCount = p.getTotalVertices();
        p.setVerticesData(VertexBuffer.UVKind, new Float32Array(vertCount * 2), false);
      }
    }
  }
  const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false);
  if (!merged) {
    for (let i = 0; i < parts.length; i++) {
      parts[i].name = i === 0 ? name : `${name}_part_${i}`;
      finalizePart(parts[i], mat, parent);
    }
    return parts[0];
  }
  merged.name = name;
  return finalizePart(merged, mat, parent);
}

function createBoxPart(
  name: string,
  scene: Scene,
  center: [number, number, number],
  size: [number, number, number],
  rot?: [number, number, number],
): Mesh {
  const box = MeshBuilder.CreateBox(name, { width: size[0], height: size[1], depth: size[2] }, scene);
  box.position.set(center[0], center[1], center[2]);
  if (rot) {
    box.rotation.set(rot[0], rot[1], rot[2]);
  }
  return box;
}

type VPair = [number, number];

/**
 * Right-handed symmetric mesh builder directly in Babylon coordinates:
 * +X = left, +Y = up, +Z = forward.
 * Includes normal-verified winding helpers so no polygon can ever face inward.
 */
class SymBuilder {
  public pos: number[] = [];
  public idx: number[] = [];
  private cache = new Map<string, number>();

  public pt(x: number, y: number, z: number): VPair {
    const xPos = Math.abs(x) < 1e-4 ? 0 : x;
    const keyPos = `${xPos.toFixed(4)},${y.toFixed(4)},${z.toFixed(4)}`;
    let iPos = this.cache.get(keyPos);
    if (iPos === undefined) {
      iPos = this.pos.length / 3;
      this.pos.push(xPos, y, z);
      this.cache.set(keyPos, iPos);
    }
    if (xPos === 0) {
      return [iPos, iPos];
    }
    const xm = -xPos;
    const keyNeg = `${xm.toFixed(4)},${y.toFixed(4)},${z.toFixed(4)}`;
    let iNeg = this.cache.get(keyNeg);
    if (iNeg === undefined) {
      iNeg = this.pos.length / 3;
      this.pos.push(xm, y, z);
      this.cache.set(keyNeg, iNeg);
    }
    return [iPos, iNeg];
  }

  private getCoord(i: number): [number, number, number] {
    const base = i * 3;
    return [this.pos[base], this.pos[base + 1], this.pos[base + 2]];
  }

  private triNormal(i0: number, i1: number, i2: number): [number, number, number] {
    const a = this.getCoord(i0);
    const b = this.getCoord(i1);
    const c = this.getCoord(i2);
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  }

  public quad(a: VPair, b: VPair, c: VPair, d: VPair): void {
    if (a[0] !== b[0] && b[0] !== c[0] && c[0] !== a[0]) {
      this.idx.push(a[0], b[0], c[0]);
    }
    if (a[0] !== c[0] && c[0] !== d[0] && d[0] !== a[0]) {
      this.idx.push(a[0], c[0], d[0]);
    }
    if (a[1] !== b[1] && b[1] !== c[1] && c[1] !== a[1]) {
      this.idx.push(a[1], c[1], b[1]);
    }
    if (a[1] !== c[1] && c[1] !== d[1] && d[1] !== a[1]) {
      this.idx.push(a[1], d[1], c[1]);
    }
  }

  public tri(a: VPair, b: VPair, c: VPair): void {
    if (a[0] !== b[0] && b[0] !== c[0] && c[0] !== a[0]) {
      this.idx.push(a[0], b[0], c[0]);
    }
    if (a[1] !== b[1] && b[1] !== c[1] && c[1] !== a[1]) {
      this.idx.push(a[1], c[1], b[1]);
    }
  }

  /** Emits CW quad (matching Babylon CreateBox & convertToFlatShadedMesh) so front face & flat normal align with `outward`. */
  public quadDir(a: VPair, b: VPair, c: VPair, d: VPair, outward: [number, number, number]): void {
    let n = this.triNormal(a[0], b[0], c[0]);
    if (n[0] * n[0] + n[1] * n[1] + n[2] * n[2] < 1e-12) {
      n = this.triNormal(a[0], c[0], d[0]);
    }
    const dot = n[0] * outward[0] + n[1] * outward[1] + n[2] * outward[2];
    if (dot <= 0) {
      this.quad(a, b, c, d);
    } else {
      this.quad(a, d, c, b);
    }
  }

  /** Emits CW triangle (matching Babylon CreateBox & convertToFlatShadedMesh) so front face & flat normal align with `outward`. */
  public triDir(a: VPair, b: VPair, c: VPair, outward: [number, number, number]): void {
    const n = this.triNormal(a[0], b[0], c[0]);
    const dot = n[0] * outward[0] + n[1] * outward[1] + n[2] * outward[2];
    if (dot <= 0) {
      this.tri(a, b, c);
    } else {
      this.tri(a, c, b);
    }
  }

  public build(name: string, scene: Scene, mat: PBRMaterial, parent: TransformNode): Mesh {
    const normals: number[] = [];
    VertexData.ComputeNormals(this.pos, this.idx, normals);
    const mesh = new Mesh(name, scene);
    const vd = new VertexData();
    vd.positions = this.pos;
    vd.normals = normals;
    vd.uvs = new Array((this.pos.length / 3) * 2).fill(0);
    vd.indices = this.idx;
    vd.applyToMesh(mesh, false);
    return finalizePart(mesh, mat, parent);
  }
}

function buildRevolvedLatheMesh(
  name: string,
  scene: Scene,
  profile: ReadonlyArray<readonly [number, number]>,
  segments = 22,
): Mesh {
  const positions: number[] = [];
  const indices: number[] = [];
  const nProf = profile.length;
  for (let s = 0; s < segments; s++) {
    const theta = (s / segments) * Math.PI * 2;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    for (let p = 0; p < nProf; p++) {
      const [px, r] = profile[p];
      positions.push(px, r * cosT, r * sinT);
    }
  }
  for (let s = 0; s < segments; s++) {
    const sNext = (s + 1) % segments;
    for (let p = 0; p < nProf - 1; p++) {
      const a = s * nProf + p;
      const b = sNext * nProf + p;
      const c = sNext * nProf + (p + 1);
      const d = s * nProf + (p + 1);
      indices.push(a, c, b, a, d, c);
    }
  }
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  const mesh = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = positions;
  vd.normals = normals;
  vd.uvs = new Array((positions.length / 3) * 2).fill(0);
  vd.indices = indices;
  vd.applyToMesh(mesh, false);
  return mesh;
}

function buildFuchsPaddleSpoke(
  name: string,
  scene: Scene,
  ang: number,
  xInner: number,
  xOuter: number,
  rInner: number,
  rOuter: number,
  wInner: number,
  wOuter: number,
  thickness: number,
): Mesh {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  const tx = -s;
  const tz = c;
  const ht = thickness * 0.5;
  const hw0 = wInner * 0.5;
  const hw1 = wOuter * 0.5;

  const verts = [
    [xInner - ht, rInner * c - hw0 * tx, rInner * s - hw0 * tz],
    [xInner - ht, rInner * c + hw0 * tx, rInner * s + hw0 * tz],
    [xOuter - ht, rOuter * c + hw1 * tx, rOuter * s + hw1 * tz],
    [xOuter - ht, rOuter * c - hw1 * tx, rOuter * s - hw1 * tz],
    [xInner + ht, rInner * c - hw0 * tx, rInner * s - hw0 * tz],
    [xInner + ht, rInner * c + hw0 * tx, rInner * s + hw0 * tz],
    [xOuter + ht, rOuter * c + hw1 * tx, rOuter * s + hw1 * tz],
    [xOuter + ht, rOuter * c - hw1 * tx, rOuter * s - hw1 * tz],
  ];
  const pos: number[] = [];
  for (const v of verts) pos.push(v[0], v[1], v[2]);
  const idx = [
    4, 5, 6, 4, 6, 7,
    0, 2, 1, 0, 3, 2,
    0, 4, 7, 0, 7, 3,
    1, 2, 6, 1, 6, 5,
    3, 7, 6, 3, 6, 2,
    0, 1, 5, 0, 5, 4,
  ];
  const norms: number[] = [];
  VertexData.ComputeNormals(pos, idx, norms, { useRightHandedSystem: true });
  const mesh = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = pos;
  vd.normals = norms;
  vd.uvs = new Array((pos.length / 3) * 2).fill(0);
  vd.indices = idx;
  vd.applyToMesh(mesh, false);
  return mesh;
}

function createPorscheFuchsWheel(
  name: string,
  parent: TransformNode,
  scene: Scene,
  mats: {
    rubber: PBRMaterial;
    gunmetal: PBRMaterial;
    machinedLip: PBRMaterial;
    chrome: PBRMaterial;
    brakeRotor: PBRMaterial;
    crestGold: PBRMaterial;
  },
  radius: number,
  width: number,
  isLeft: boolean,
): TransformNode {
  const wheelSpin = new TransformNode(name, scene);
  wheelSpin.parent = parent;
  const sign = isLeft ? 1 : -1;
  const hw = width * 0.5;
  const rRim = radius * 0.69;
  const rShoulder = radius * 0.935;

  // 1. Sport-profile low-poly tire carcass (crisp shoulder bevel & rim protector bead)
  const tireProf: Array<[number, number]> = [
    [-hw * 0.80, rRim * 0.97],
    [-hw * 0.98, rRim * 1.05],
    [-hw * 1.00, rShoulder * 0.93],
    [-hw * 0.86, radius],
    [0, radius * 1.003],
    [hw * 0.86, radius],
    [hw * 1.00, rShoulder * 0.93],
    [hw * 0.98, rRim * 1.05],
    [hw * 0.80, rRim * 0.97],
  ];
  const tireMesh = buildRevolvedLatheMesh(`${name}_Tire`, scene, tireProf, 22);
  finalizePart(tireMesh, mats.rubber, wheelSpin);

  // 2. Fuchs Deep-Dish Machined Rim Lip (bright stepped anodized silver outer rim)
  const xLipOut = sign * (hw * 0.88);
  const xDish = sign * (hw * 0.34);
  const lipProf: Array<[number, number]> = isLeft
    ? [
        [xDish * 0.88, rRim * 0.94],
        [xLipOut * 0.96, rRim * 1.028],
        [xLipOut, rRim * 1.012],
        [xLipOut * 0.86, rRim * 0.885],
        [xDish, rRim * 0.81],
      ]
    : [
        [xDish, rRim * 0.81],
        [xLipOut * 0.86, rRim * 0.885],
        [xLipOut, rRim * 1.012],
        [xLipOut * 0.96, rRim * 1.028],
        [xDish * 0.88, rRim * 0.94],
      ];
  const lipMesh = buildRevolvedLatheMesh(`${name}_MachinedLip`, scene, lipProf, 22);
  finalizePart(lipMesh, mats.machinedLip, wheelSpin);

  // 3. Satin Black Fuchs Open Hollow Barrel & Tapered 5 Clover-Paddle Spokes
  const fuchsParts: Mesh[] = [];
  const xBar0 = Math.min(-sign * hw * 0.48, xDish * 0.92);
  const xBar1 = Math.max(-sign * hw * 0.48, xDish * 0.92);
  const openBarrel = buildRevolvedLatheMesh(
    `${name}_Barrel`,
    scene,
    [
      [xBar0, rRim * 0.88],
      [xBar1, rRim * 0.88],
      [xBar1, rRim * 0.81],
      [xBar0, rRim * 0.81],
      [xBar0, rRim * 0.88],
    ],
    18,
  );
  fuchsParts.push(openBarrel);

  const hubCone = MeshBuilder.CreateCylinder(
    `${name}_Hub`,
    { diameterTop: rRim * 0.52, diameterBottom: rRim * 0.64, height: 0.042, tessellation: 15 },
    scene,
  );
  hubCone.rotation.z = sign * -Math.PI * 0.5;
  hubCone.position.x = xDish + sign * 0.016;
  fuchsParts.push(hubCone);

  for (let s = 0; s < 5; s++) {
    const ang = (s / 5) * Math.PI * 2;
    fuchsParts.push(
      buildFuchsPaddleSpoke(
        `${name}_FuchsPaddle_${s}`,
        scene,
        ang,
        xDish + sign * 0.022,
        xLipOut * 0.86,
        rRim * 0.24,
        rRim * 0.84,
        rRim * 0.20,
        rRim * 0.39,
        0.024,
      ),
    );
  }
  mergeInto(`${name}_FuchsCenter`, fuchsParts, mats.gunmetal, wheelSpin, scene);

  // 4. Center cap + Gold Porsche Crest + 5 crisp chrome lug nuts
  const boltParts: Mesh[] = [];
  const crestCap = MeshBuilder.CreateCylinder(
    `${name}_CenterCap`,
    { diameter: rRim * 0.28, height: 0.018, tessellation: 10 },
    scene,
  );
  crestCap.rotation.z = Math.PI * 0.5;
  crestCap.position.x = xDish + sign * 0.038;
  boltParts.push(crestCap);

  for (let b = 0; b < 5; b++) {
    const ang = (b / 5) * Math.PI * 2 + Math.PI / 5;
    const lug = MeshBuilder.CreateCylinder(
      `${name}_LugNut_${b}`,
      { diameter: 0.018, height: 0.020, tessellation: 6 },
      scene,
    );
    lug.rotation.z = Math.PI * 0.5;
    lug.position.set(xDish + sign * 0.038, rRim * 0.21 * Math.cos(ang), rRim * 0.21 * Math.sin(ang));
    boltParts.push(lug);
  }
  mergeInto(`${name}_LugNuts`, boltParts, mats.chrome, wheelSpin, scene);

  const centerCrest = MeshBuilder.CreateCylinder(
    `${name}_CenterCrest`,
    { diameter: rRim * 0.15, height: 0.008, tessellation: 8 },
    scene,
  );
  centerCrest.rotation.z = Math.PI * 0.5;
  centerCrest.position.x = xDish + sign * 0.045;
  finalizePart(centerCrest, mats.crestGold, wheelSpin);

  // 5. Cross-drilled steel brake rotor (cleanly visible through open Fuchs spokes!)
  const rotor = MeshBuilder.CreateCylinder(
    `${name}_BrakeRotor`,
    { diameter: rRim * 1.54, height: 0.020, tessellation: 16 },
    scene,
  );
  rotor.rotation.z = Math.PI * 0.5;
  rotor.position.x = sign * hw * 0.04;
  finalizePart(rotor, mats.brakeRotor, wheelSpin);

  return wheelSpin;
}

export function createProceduralPorsche911Root(scene: Scene, prefix: string): TransformNode {
  const root = new TransformNode(`${prefix}Porsche_930_Turbo_Root`, scene);

  const mats = {
    paint: makeMat(`${prefix}CarPaint_PorscheSilver`, scene, '#c8d0dc', 0.68, 0.17, {
      backFaceCulling: true,
      envIntensity: 1.55,
      directIntensity: 1.34,
    }),
    trimBlack: makeMat(`${prefix}Trim_MatteRubber`, scene, '#14161b', 0.06, 0.74, {
      backFaceCulling: false,
    }),
    trimDark: makeMat(`${prefix}Trim_GlossBlack`, scene, '#181b22', 0.26, 0.34, {
      backFaceCulling: false,
    }),
    chrome: makeMat(`${prefix}Chrome_Mirror`, scene, '#e8ecf2', 0.92, 0.14),
    glass: makeMat(`${prefix}Cabin_Glass_Smoked`, scene, '#0a0d12', 0.10, 0.08, {
      alpha: 0.84,
      backFaceCulling: true,
      envIntensity: 2.0,
      directIntensity: 1.52,
    }),
    interior: makeMat(`${prefix}Interior_BlackLeather`, scene, '#14171c', 0.04, 0.80, {
      backFaceCulling: false,
    }),
    seatBolster: makeMat(`${prefix}Interior_SportSeat`, scene, '#21252d', 0.04, 0.80),
    rubber: makeMat(`${prefix}Tire_Rubber`, scene, '#14161b', 0.02, 0.86),
    gunmetal: makeMat(`${prefix}Wheel_PorscheGunmetal`, scene, '#12151b', 0.24, 0.42),
    machinedLip: makeMat(`${prefix}Wheel_MachinedLip`, scene, '#e8edf5', 0.92, 0.14),
    brakeRotor: makeMat(`${prefix}Brake_RotorSteel`, scene, '#a8b2bf', 0.86, 0.30),
    caliperRed: makeMat(`${prefix}Brake_CaliperRed`, scene, '#d41610', 0.26, 0.26),
    headlightLamp: makeMat(`${prefix}Lamp_Headlight_930`, scene, '#fff3d6', 0.05, 0.12, {
      emissiveHex: '#ffe6ad',
      emissiveIntensity: 0.95,
    }),
    headlightGlass: makeMat(`${prefix}Headlight_ClearGlass`, scene, '#c4d8ec', 0.08, 0.06, {
      alpha: 0.18,
      backFaceCulling: true,
      envIntensity: 1.8,
      directIntensity: 1.4,
    }),
    fogLamp: makeMat(`${prefix}Lamp_FogAmber`, scene, '#fff0c4', 0.05, 0.12, {
      emissiveHex: '#ffd480',
      emissiveIntensity: 1.15,
    }),
    amberSignal: makeMat(`${prefix}Lamp_AmberTurn`, scene, '#d97706', 0.10, 0.22, {
      emissiveHex: '#f59e0b',
      emissiveIntensity: 0.95,
    }),
    reverseWhite: makeMat(`${prefix}Lamp_WhiteReverse`, scene, '#eef2f6', 0.12, 0.20, {
      emissiveHex: '#d8e2ee',
      emissiveIntensity: 0.25,
    }),
    redReflector: makeMat(`${prefix}Trim_RedReflector`, scene, '#8f0a06', 0.18, 0.16, {
      emissiveHex: '#5a0402',
      emissiveIntensity: 0.42,
    }),
    taillightLamp: makeMat(`${prefix}Lamp_Taillight_930`, scene, '#420200', 0.08, 0.18, {
      emissiveHex: '#b80a00',
      emissiveIntensity: 1.15,
    }),
    exhaustChrome: makeMat(`${prefix}Exhaust_ChromeTip`, scene, '#d6dde6', 0.90, 0.20),
    underbody: makeMat(`${prefix}Underbody_Chassis`, scene, '#111317', 0.08, 0.84, {
      backFaceCulling: false,
    }),
    crestGold: makeMat(`${prefix}Badge_PorscheCrest`, scene, '#dfb146', 0.72, 0.24),
  };

  const bodyGroup = new TransformNode(`${prefix}BodyShell`, scene);
  bodyGroup.parent = root;

  const paintMesh = new SymBuilder();
  const blackTrim = new SymBuilder();
  const glassSculpt = new SymBuilder();
  const underSculpt = new SymBuilder();

  // Helper: rounded nose curve along X
  const noseCurveZ = (x: number, zCenter: number, dropAtEdge: number): number => {
    const t = clamp(Math.abs(x) / 0.90, 0, 1);
    return zCenter - dropAtEdge * Math.pow(t, 1.85);
  };

  // =========================================================================
  // 1. SLOPED 911 FRONT HOOD (z = 0.70 cowl forward to z = 2.015 nose)
  // =========================================================================
  // 12 smooth Z-stations shared 1:1 with the front fenders to eliminate faceted creases
  const hoodStations = [
    { z: 0.700, xEdge: 0.480, yBase: 0.785, crown: 0.020 },
    { z: 0.820, xEdge: 0.476, yBase: 0.766, crown: 0.021 },
    { z: 0.940, xEdge: 0.472, yBase: 0.746, crown: 0.022 },
    { z: 1.060, xEdge: 0.468, yBase: 0.723, crown: 0.022 },
    { z: 1.180, xEdge: 0.464, yBase: 0.697, crown: 0.022 },
    { z: 1.300, xEdge: 0.459, yBase: 0.669, crown: 0.022 },
    { z: 1.425, xEdge: 0.454, yBase: 0.640, crown: 0.022 },
    { z: 1.550, xEdge: 0.449, yBase: 0.608, crown: 0.021 },
    { z: 1.670, xEdge: 0.444, yBase: 0.574, crown: 0.020 },
    { z: 1.785, xEdge: 0.438, yBase: 0.538, crown: 0.018 },
    { z: 1.900, xEdge: 0.431, yBase: 0.498, crown: 0.016 },
    { z: 2.015, xEdge: 0.420, yBase: 0.442, crown: 0.012 },
  ] as const;

  const hoodCols = [0.0, 0.35, 0.70, 1.0] as const;
  const hoodRows: VPair[][] = [];
  for (let i = 0; i < hoodStations.length; i++) {
    const hs = hoodStations[i];
    const tF = i / (hoodStations.length - 1);
    const row: VPair[] = [];
    for (const xf of hoodCols) {
      const x = hs.xEdge * xf;
      const y = hs.yBase + (1 - xf * xf) * hs.crown;
      const z = noseCurveZ(x, hs.z, 0.045 * tF);
      row.push(paintMesh.pt(x, y, z));
    }
    hoodRows.push(row);
  }
  for (let i = 0; i < hoodRows.length - 1; i++) {
    for (let j = 0; j < hoodCols.length - 1; j++) {
      paintMesh.quadDir(hoodRows[i][j], hoodRows[i][j + 1], hoodRows[i + 1][j + 1], hoodRows[i + 1][j], [0, 1, 0.3]);
    }
  }

  // Hood front lip turning smoothly down to the black rubber "smile" strip
  const hoodFront = hoodRows[hoodRows.length - 1];
  const noseLip: VPair[] = hoodCols.map((xf) => {
    const x = 0.42 * xf;
    return paintMesh.pt(x, 0.425, noseCurveZ(x, 2.042, 0.06));
  });
  for (let j = 0; j < hoodCols.length - 1; j++) {
    paintMesh.quadDir(hoodFront[j], hoodFront[j + 1], noseLip[j + 1], noseLip[j], [0, 0.35, 1]);
  }

  // =========================================================================
  // 2. ROUNDED "FROG-EYE" FRONT FENDERS + CLEAN FRONT WHEEL ARCH (NO CLIPPING)
  // =========================================================================
  // Unified door-to-fender & door-to-quarter side profile (zero vertical step or seam gap!)
  const doorProfile = [
    { x: 0.785, y: 0.765 },
    { x: 0.822, y: 0.640 },
    { x: 0.844, y: 0.505 },
    { x: 0.838, y: 0.345 },
    { x: 0.816, y: 0.200 },
  ] as const;

  // 11 smooth front fender upper-barrel stations aligned with hoodStations i=0..10
  // Trailing edge (z=0.680) matches doorProfile[0] (0.785, 0.765) seamlessly!
  const fShoulderStations = [
    { z: 0.680, xVal: 0.558, yVal: 0.776, xPeak: 0.655, yPeak: 0.786, xOut: 0.785, yOut: 0.765 },
    { z: 0.800, xVal: 0.554, yVal: 0.758, xPeak: 0.658, yPeak: 0.788, xOut: 0.842, yOut: 0.758 },
    { z: 0.920, xVal: 0.550, yVal: 0.738, xPeak: 0.660, yPeak: 0.788, xOut: 0.888, yOut: 0.750 },
    { z: 1.040, xVal: 0.545, yVal: 0.715, xPeak: 0.660, yPeak: 0.784, xOut: 0.918, yOut: 0.742 },
    { z: 1.163, xVal: 0.540, yVal: 0.688, xPeak: 0.660, yPeak: 0.776, xOut: 0.930, yOut: 0.735 },
    { z: 1.285, xVal: 0.535, yVal: 0.660, xPeak: 0.660, yPeak: 0.763, xOut: 0.922, yOut: 0.725 },
    { z: 1.410, xVal: 0.530, yVal: 0.630, xPeak: 0.660, yPeak: 0.746, xOut: 0.900, yOut: 0.708 },
    { z: 1.535, xVal: 0.523, yVal: 0.598, xPeak: 0.659, yPeak: 0.724, xOut: 0.872, yOut: 0.678 },
    { z: 1.655, xVal: 0.515, yVal: 0.566, xPeak: 0.658, yPeak: 0.698, xOut: 0.848, yOut: 0.638 },
    { z: 1.770, xVal: 0.500, yVal: 0.533, xPeak: 0.657, yPeak: 0.668, xOut: 0.828, yOut: 0.596 },
    { z: 1.880, xVal: 0.480, yVal: 0.500, xPeak: 0.655, yPeak: 0.635, xOut: 0.812, yOut: 0.556 },
  ] as const;

  const fRidgeRows: VPair[][] = [];
  for (let i = 0; i < fShoulderStations.length; i++) {
    const fs = fShoulderStations[i];
    const tF = i / (fShoulderStations.length - 1);
    const hEdge = hoodRows[i][hoodCols.length - 1];
    const pVal = paintMesh.pt(fs.xVal, fs.yVal, noseCurveZ(fs.xVal, fs.z, 0.04 * tF));
    const pPeak = paintMesh.pt(fs.xPeak, fs.yPeak, noseCurveZ(fs.xPeak, fs.z, 0.05 * tF));
    const pMidOut = paintMesh.pt(
      fs.xPeak * 0.48 + fs.xOut * 0.52,
      fs.yPeak * 0.58 + fs.yOut * 0.42 + 0.010,
      noseCurveZ(fs.xPeak * 0.48 + fs.xOut * 0.52, fs.z, 0.065 * tF),
    );
    const tOutZ = i <= 7 ? 0.020 * tF : (0.020 + 0.060 * ((i - 7) / 3)) * tF;
    const pOut = paintMesh.pt(fs.xOut, fs.yOut, noseCurveZ(fs.xOut, fs.z, tOutZ));
    fRidgeRows.push([hEdge, pVal, pPeak, pMidOut, pOut]);
  }
  for (let i = 0; i < fRidgeRows.length - 1; i++) {
    for (let j = 0; j < fRidgeRows[i].length - 1; j++) {
      const outDir: [number, number, number] = j >= 3 ? [0.85, 0.6, 0.1] : [0.25, 1, 0.25];
      paintMesh.quadDir(fRidgeRows[i][j], fRidgeRows[i][j + 1], fRidgeRows[i + 1][j + 1], fRidgeRows[i + 1][j], outDir);
    }
  }

  // Smooth lower flank ahead of front wheel arch (z=1.565..1.880, strictly ahead of archPts[1..2])
  const fFrontFlankMid = [
    paintMesh.pt(0.902, 0.505, noseCurveZ(0.902, 1.585, 0.020)),
    paintMesh.pt(0.878, 0.478, noseCurveZ(0.878, 1.685, 0.045)),
    paintMesh.pt(0.858, 0.455, noseCurveZ(0.858, 1.785, 0.070)),
    paintMesh.pt(0.845, 0.435, noseCurveZ(0.845, 1.880, 0.092)),
  ];
  const fFrontSill = [
    paintMesh.pt(0.856, 0.202, 1.665),
    paintMesh.pt(0.846, 0.208, 1.775),
    paintMesh.pt(0.835, 0.215, 1.880),
  ];
  for (let s = 0; s < 3; s++) {
    paintMesh.quadDir(
      fRidgeRows[7 + s][4],
      fRidgeRows[8 + s][4],
      fFrontFlankMid[s + 1],
      fFrontFlankMid[s],
      [1, 0.15, 0.2],
    );
  }
  for (let s = 0; s < 2; s++) {
    paintMesh.quadDir(
      fFrontFlankMid[s + 1],
      fFrontFlankMid[s + 2],
      fFrontSill[s + 1],
      fFrontSill[s],
      [1, 0, 0.2],
    );
  }

  // Smooth rounded nose cap connecting the last fender ridge (z=1.88) down to the bumper shelf
  const lastFR = [...fRidgeRows[fRidgeRows.length - 1], fFrontFlankMid[3]];
  const noseRim: VPair[] = [
    hoodRows[hoodRows.length - 1][hoodCols.length - 1],
    paintMesh.pt(0.49, 0.440, noseCurveZ(0.49, 2.015, 0.09)),
    paintMesh.pt(0.655, 0.436, noseCurveZ(0.655, 2.005, 0.11)),
    paintMesh.pt(0.75, 0.434, noseCurveZ(0.75, 1.985, 0.12)),
    paintMesh.pt(0.82, 0.432, noseCurveZ(0.82, 1.955, 0.13)),
    paintMesh.pt(0.845, 0.428, noseCurveZ(0.845, 1.915, 0.13)),
  ];
  for (let j = 0; j < lastFR.length - 1; j++) {
    paintMesh.quadDir(lastFR[j], lastFR[j + 1], noseRim[j + 1], noseRim[j], [0.25, 0.35, 1]);
  }
  paintMesh.triDir(hoodRows[hoodRows.length - 2][hoodCols.length - 1], noseRim[0], noseRim[1], [0, 1, 0.4]);

  // Multi-Layer Tilted Circular Frog-Eye Headlights (Stepped Chrome Bezel, Dark Bucket, Reflector Cone, Bulb Core & Glass Dome)
  const hlRingParts: Mesh[] = [];
  const hlBucketParts: Mesh[] = [];
  const hlReflectorParts: Mesh[] = [];
  const hlLensParts: Mesh[] = [];
  const hlGlassDomeParts: Mesh[] = [];

  for (const sign of [1, -1] as const) {
    const podGroup = new TransformNode(`${prefix}HeadlightPod_${sign}`, scene);
    podGroup.position.set(sign * 0.655, 0.550, 1.880);
    podGroup.rotation.set(-0.38, sign * 0.14, 0);

    const bakePodLathe = (suffix: string, prof: ReadonlyArray<readonly [number, number]>): Mesh => {
      const m = buildRevolvedLatheMesh(`${prefix}${suffix}_${sign}`, scene, prof, 16);
      // Rotate local +X forward to +Z_pod cleanly (rigid rotation, det=+1)
      m.rotation.y = -Math.PI * 0.5;
      m.parent = podGroup;
      const worldMat = m.computeWorldMatrix(true).clone();
      m.parent = null;
      m.position.set(0, 0, 0);
      m.rotation.set(0, 0, 0);
      m.scaling.set(1, 1, 1);
      m.bakeTransformIntoVertices(worldMat);
      return m;
    };

    // 1. Stepped Chrome Outer Bezel Ring
    hlRingParts.push(
      bakePodLathe('HL_Bezel', [
        [-0.022, 0.114],
        [0.014, 0.112],
        [0.026, 0.105],
        [0.026, 0.097],
        [0.008, 0.095],
      ]),
    );
    // 2. Dark Recessed Inner Bucket Wall + Visible Shadow Moat & Bulb Collar
    hlBucketParts.push(
      bakePodLathe('HL_Bucket', [
        [0.014, 0.096],
        [0.004, 0.093],
        [-0.014, 0.079],
        [-0.020, 0.036],
      ]),
      bakePodLathe('HL_BulbCollar', [
        [-0.004, 0.037],
        [0.004, 0.034],
        [0.004, 0.026],
        [-0.008, 0.024],
      ]),
    );
    // 3. Recessed Conical Reflector Ring (nested inside dark outer shadow moat)
    hlReflectorParts.push(
      bakePodLathe('HL_Reflector', [
        [-0.002, 0.079],
        [-0.007, 0.075],
        [-0.016, 0.036],
      ]),
    );
    // 4. Compact Central Glowing Bulb / Projector Dome
    hlLensParts.push(
      bakePodLathe('HL_LensCore', [
        [-0.006, 0.028],
        [0.005, 0.025],
        [0.013, 0.015],
        [0.016, 0.001],
      ]),
    );
    // 5. Gently Domed Clear Glass Cover
    hlGlassDomeParts.push(
      bakePodLathe('HL_GlassDome', [
        [0.014, 0.096],
        [0.025, 0.072],
        [0.031, 0.038],
        [0.033, 0.001],
      ]),
    );
    podGroup.dispose();
  }
  mergeInto(`${prefix}HeadlightBezels`, hlRingParts, mats.chrome, bodyGroup, scene);
  mergeInto(`${prefix}HeadlightBuckets`, hlBucketParts, mats.trimDark, bodyGroup, scene);
  mergeInto(`${prefix}HeadlightReflectors`, hlReflectorParts, mats.chrome, bodyGroup, scene);
  mergeInto(`${prefix}HeadlightLamps`, hlLensParts, mats.headlightLamp, bodyGroup, scene);
  mergeInto(`${prefix}HeadlightGlassDomes`, hlGlassDomeParts, mats.headlightGlass, bodyGroup, scene);

  // Legible Two-Tone Porsche Hood Crest Badge (flush on top of nose slope)
  const crestFrame = createBoxPart(`${prefix}PorscheCrestFrame`, scene, [0, 0.493, 1.938], [0.076, 0.010, 0.094], [0.46, 0, 0]);
  finalizePart(crestFrame, mats.trimDark, bodyGroup);
  const hoodCrest = createBoxPart(`${prefix}PorscheHoodCrest`, scene, [0, 0.497, 1.937], [0.062, 0.010, 0.080], [0.46, 0, 0]);
  finalizePart(hoodCrest, mats.crestGold, bodyGroup);
  const crestRed = createBoxPart(`${prefix}PorscheCrestRed`, scene, [0, 0.501, 1.935], [0.028, 0.010, 0.044], [0.46, 0, 0]);
  finalizePart(crestRed, mats.caliperRed, bodyGroup);

  // Sculpted Front Wheel Arch + Inner Wheel-Well Tub (10 smooth segments paired 1:1 with fender ring)
  const buildWheelWellArch = (
    zCenter: number,
    yCenter: number,
    rArch: number,
    xArchMin: number,
    xArchMax: number,
    xWellInner: number,
    rWell: number,
    yWellCap: number,
    nArc = 10,
  ): VPair[] => {
    const archPts: VPair[] = [];
    const lipOutPts: VPair[] = [];
    const lipInPts: VPair[] = [];
    const wellInPts: VPair[] = [];
    for (let k = 0; k <= nArc; k++) {
      const u = k / nArc;
      const ang = -0.28 + u * (Math.PI + 0.56);
      const flareArch = Math.pow(Math.sin(Math.PI * u), 0.75);
      const xLip = xArchMin + (xArchMax - xArchMin) * flareArch;
      const zA = zCenter + Math.cos(ang) * rArch;
      const yA = Math.max(0.185, yCenter + Math.sin(ang) * rArch);
      archPts.push(paintMesh.pt(xLip, yA, zA));
      lipOutPts.push(underSculpt.pt(xLip - 0.012, Math.max(0.182, yA - 0.004), zA));
      const zW = zCenter + Math.cos(ang) * rWell;
      const yW = clamp(yCenter + Math.sin(ang) * rWell, 0.180, yWellCap);
      lipInPts.push(underSculpt.pt(xLip - 0.055, yW, zW));
      wellInPts.push(underSculpt.pt(xWellInner, Math.min(yW - 0.01, yWellCap - 0.01), zW));
    }

    const hubPt = underSculpt.pt(xWellInner, yCenter, zCenter);
    for (let k = 0; k < nArc; k++) {
      const angMid = -0.28 + ((k + 0.5) / nArc) * (Math.PI + 0.56);
      const outDir: [number, number, number] = [0.2, -Math.sin(angMid), -Math.cos(angMid)];
      underSculpt.quadDir(lipOutPts[k], lipInPts[k], lipInPts[k + 1], lipOutPts[k + 1], outDir);
      underSculpt.quadDir(wellInPts[k], lipInPts[k], lipInPts[k + 1], wellInPts[k + 1], outDir);
      underSculpt.triDir(hubPt, wellInPts[k], wellInPts[k + 1], [1, 0, 0]);
    }
    return archPts;
  };

  // Front arch: 10 clean segments from ang=-0.28 (z=1.530) over top (z=1.163) to ang=PI+0.28 (z=0.796)
  const fArchPts = buildWheelWellArch(WHEEL_FRONT_Z, 0.322, 0.382, 0.858, 0.960, 0.58, 0.370, 0.675, 10);

  // Front fender trailing profile at z=0.680 matching doorProfile[0..4] + closed inner jamb
  const fTrailPts = doorProfile.map((p, idx) =>
    idx === 0 ? fRidgeRows[0][4] : paintMesh.pt(p.x, p.y, 0.680),
  );
  const fRearMid = paintMesh.pt(0.848, 0.635, 0.790);
  const fRearLowMid = paintMesh.pt(0.840, 0.355, 0.745);

  // Stitch front arch outer ring 1:1 with fender upper shoulder & front/rear corners (zero zigzag!)
  // Front-lower corner (k=0..3)
  paintMesh.quadDir(fFrontSill[0], fArchPts[0], fArchPts[1], fFrontFlankMid[1], [1, 0, 0.2]);
  paintMesh.quadDir(fFrontFlankMid[1], fArchPts[1], fArchPts[2], fFrontFlankMid[0], [1, 0.05, 0.15]);
  paintMesh.quadDir(fFrontFlankMid[0], fArchPts[2], fArchPts[3], fRidgeRows[6][4], [1, 0.15, 0.1]);
  paintMesh.triDir(fFrontFlankMid[0], fRidgeRows[6][4], fRidgeRows[7][4], [1, 0.2, 0.1]);
  // Arch crown (k=3..7) directly aligned with fRidgeRows[6..2]
  paintMesh.quadDir(fRidgeRows[6][4], fArchPts[3], fArchPts[4], fRidgeRows[5][4], [1, 0.25, 0]);
  paintMesh.quadDir(fRidgeRows[5][4], fArchPts[4], fArchPts[5], fRidgeRows[4][4], [1, 0.28, 0]);
  paintMesh.quadDir(fRidgeRows[4][4], fArchPts[5], fArchPts[6], fRidgeRows[3][4], [1, 0.25, 0]);
  paintMesh.quadDir(fRidgeRows[3][4], fArchPts[6], fArchPts[7], fRidgeRows[2][4], [1, 0.2, -0.05]);
  // Rear corner behind arch (k=7..10) smoothly tapering into doorProfile at z=0.680
  paintMesh.quadDir(fRidgeRows[2][4], fArchPts[7], fRearMid, fRidgeRows[1][4], [1, 0.15, -0.05]);
  paintMesh.quadDir(fRidgeRows[1][4], fRearMid, fTrailPts[1], fTrailPts[0], [1, 0.1, 0]);
  paintMesh.triDir(fRearMid, fArchPts[7], fArchPts[8], [1, 0.05, -0.1]);
  paintMesh.quadDir(fTrailPts[1], fRearMid, fArchPts[8], fTrailPts[2], [1, 0, -0.1]);
  paintMesh.quadDir(fTrailPts[2], fArchPts[8], fArchPts[9], fRearLowMid, [1, 0, -0.1]);
  paintMesh.triDir(fTrailPts[2], fRearLowMid, fTrailPts[3], [1, 0, 0]);
  paintMesh.quadDir(fTrailPts[3], fRearLowMid, fArchPts[9], fArchPts[10], [1, 0, -0.15]);
  paintMesh.triDir(fTrailPts[3], fArchPts[10], fTrailPts[4], [1, 0, -0.1]);

  // Close front fender rear jamb inward at z=0.680 (solid body backing behind door hinge!)
  const fJambIn = [
    paintMesh.pt(0.750, 0.760, 0.680),
    paintMesh.pt(0.750, 0.640, 0.680),
    paintMesh.pt(0.750, 0.505, 0.680),
    paintMesh.pt(0.750, 0.345, 0.680),
    paintMesh.pt(0.750, 0.200, 0.680),
  ];
  for (let s = 0; s < 4; s++) {
    paintMesh.quadDir(fTrailPts[s], fJambIn[s], fJambIn[s + 1], fTrailPts[s + 1], [0, 0, -1]);
  }

  // =========================================================================
  // 3. COMPACT CURVED FRONT BUMPER, RECESSED OIL-COOLER GRILLE & FOG POCKETS
  // =========================================================================
  const bumperX = [0.0, 0.15, 0.30, 0.46, 0.64, 0.78, 0.86] as const;

  // Rubber "smile" cowl seal tucked cleanly under hood & fender nose
  const smileA = bumperX.map((x) => blackTrim.pt(x, 0.436, noseCurveZ(x, 2.022, 0.12)));
  const smileB = bumperX.map((x) => blackTrim.pt(x, 0.422, noseCurveZ(x, 2.062, 0.15)));
  for (let j = 0; j < bumperX.length - 1; j++) {
    blackTrim.quadDir(smileA[j], smileA[j + 1], smileB[j + 1], smileB[j], [0, 0.6, 0.8]);
  }

  // Painted curved upper & lower front bumper face with recessed central oil-cooler cutout (x=0..0.30)
  const bmpTop = bumperX.map((x) => paintMesh.pt(x, 0.422, noseCurveZ(x, 2.060, 0.15)));
  const bmpMid = bumperX.map((x) => paintMesh.pt(x, 0.325, noseCurveZ(x, 2.055, 0.15)));
  const bmpVal = bumperX.map((x) => paintMesh.pt(x * 0.98, 0.215, noseCurveZ(x, 2.010, 0.14)));
  const bmpUnder = bumperX.map((x) => paintMesh.pt(x * 0.96, 0.205, noseCurveZ(x, 1.880, 0.12)));
  for (let j = 0; j < bumperX.length - 1; j++) {
    paintMesh.quadDir(bmpTop[j], bmpTop[j + 1], bmpMid[j + 1], bmpMid[j], [0, 0, 1]);
    if (j >= 2) {
      // Side bumper valance outside oil-cooler opening
      paintMesh.quadDir(bmpMid[j], bmpMid[j + 1], bmpVal[j + 1], bmpVal[j], [0, -0.2, 1]);
    }
    paintMesh.quadDir(bmpVal[j], bmpVal[j + 1], bmpUnder[j + 1], bmpUnder[j], [0, -1, 0]);
  }

  // Paint frame lips above & below central oil-cooler opening (x = 0..0.30, opening y = 0.226..0.306)
  const ocOpenX = [0.0, 0.15, 0.30] as const;
  const ocRimTop = ocOpenX.map((x) => paintMesh.pt(x, 0.306, noseCurveZ(x, 2.046, 0.15)));
  const ocRimBot = ocOpenX.map((x) => paintMesh.pt(x, 0.226, noseCurveZ(x, 2.014, 0.14)));
  for (let j = 0; j < 2; j++) {
    paintMesh.quadDir(bmpMid[j], bmpMid[j + 1], ocRimTop[j + 1], ocRimTop[j], [0, -0.2, 1]);
    paintMesh.quadDir(ocRimBot[j], ocRimBot[j + 1], bmpVal[j + 1], bmpVal[j], [0, -0.2, 1]);
  }
  // Wrap curved bumper side corners cleanly back to front fender lower flank
  const lastB = bumperX.length - 1;
  paintMesh.quadDir(
    bmpTop[lastB],
    fFrontFlankMid[3],
    fFrontSill[2],
    bmpVal[lastB],
    [1, 0, 0.2],
  );

  // Wraparound matte-black rubber bumper impact strip + chin spoiler lip
  const rubTop = bumperX.map((x) => blackTrim.pt(x, 0.405, noseCurveZ(x, 2.088, 0.16)));
  const rubBot = bumperX.map((x) => blackTrim.pt(x, 0.352, noseCurveZ(x, 2.088, 0.16)));
  const chinTop = bumperX.map((x) => blackTrim.pt(x * 0.99, 0.215, noseCurveZ(x, 2.028, 0.14)));
  const chinBot = bumperX.map((x) => blackTrim.pt(x * 0.98, 0.172, noseCurveZ(x, 2.012, 0.14)));
  for (let j = 0; j < bumperX.length - 1; j++) {
    blackTrim.quadDir(rubTop[j], rubTop[j + 1], rubBot[j + 1], rubBot[j], [0, 0, 1]);
    blackTrim.quadDir(chinTop[j], chinTop[j + 1], chinBot[j + 1], chinBot[j], [0, 0, 1]);
  }

  // Deep Recessed Front Oil-Cooler Housing (3.2cm deep cavity + black inner backing + honeycomb grid)
  const ocOutTop = ocOpenX.map((x) => blackTrim.pt(x, 0.306, noseCurveZ(x, 2.046, 0.15)));
  const ocOutBot = ocOpenX.map((x) => blackTrim.pt(x, 0.226, noseCurveZ(x, 2.014, 0.14)));
  const ocDeepTop = ocOpenX.map((x) => blackTrim.pt(Math.min(x, 0.290), 0.300, noseCurveZ(x, 2.012, 0.14)));
  const ocDeepBot = ocOpenX.map((x) => blackTrim.pt(Math.min(x, 0.290), 0.232, noseCurveZ(x, 1.984, 0.14)));
  for (let j = 0; j < 2; j++) {
    blackTrim.quadDir(ocOutTop[j], ocOutTop[j + 1], ocDeepTop[j + 1], ocDeepTop[j], [0, -1, 0.3]);
    blackTrim.quadDir(ocDeepBot[j], ocDeepBot[j + 1], ocOutBot[j + 1], ocOutBot[j], [0, 1, 0.3]);
    blackTrim.quadDir(ocDeepTop[j], ocDeepTop[j + 1], ocDeepBot[j + 1], ocDeepBot[j], [0, 0, 1]);
  }
  // Recessed side wall of oil-cooler pocket at x=0.30 -> 0.290
  blackTrim.quadDir(ocOutTop[2], ocDeepTop[2], ocDeepBot[2], ocOutBot[2], [-1, 0, 0.2]);

  // Oil-cooler dark louver slats + vertical honeycomb ribs + fog pockets + turn signals
  const frontTrimParts: Mesh[] = [];
  const frontMeshGridParts: Mesh[] = [];
  const amberParts: Mesh[] = [];
  const fogParts: Mesh[] = [];

  for (let r = 0; r < 3; r++) {
    const yL = 0.246 + r * 0.020;
    const zL = 1.994 + r * 0.008;
    frontMeshGridParts.push(createBoxPart(`${prefix}OilCoolerLouver_${r}`, scene, [0, yL, zL], [0.575, 0.008, 0.024], [0.22, 0, 0]));
  }
  for (let v = -2; v <= 2; v++) {
    frontMeshGridParts.push(createBoxPart(`${prefix}OilCoolerRib_${v + 2}`, scene, [v * 0.105, 0.266, 2.002], [0.012, 0.072, 0.022], [0.35, 0, 0]));
  }

  for (const sign of [1, -1] as const) {
    for (let b = 0; b < 3; b++) {
      frontTrimParts.push(
        createBoxPart(`${prefix}FrontBellows_${sign}_${b}`, scene, [sign * 0.855, 0.378, 1.87 - b * 0.032], [0.035, 0.056, 0.020]),
      );
    }
    // Turn signal flush in rubber bumper strip with dark outer divider frame
    frontTrimParts.push(
      createBoxPart(`${prefix}FrontTurnBezel_${sign}`, scene, [sign * 0.65, 0.378, 1.982], [0.162, 0.052, 0.026], [0, sign * 0.24, 0]),
    );
    amberParts.push(
      createBoxPart(`${prefix}FrontTurn_${sign}`, scene, [sign * 0.65, 0.378, 1.988], [0.146, 0.042, 0.024], [0, sign * 0.24, 0]),
    );
    // Clean recessed fog lamp pocket + inner bezel + flush fog lens + center divider rib
    frontTrimParts.push(
      createBoxPart(`${prefix}FogHousing_${sign}`, scene, [sign * 0.495, 0.268, 1.990], [0.146, 0.064, 0.032], [0, sign * 0.15, 0]),
    );
    frontMeshGridParts.push(
      createBoxPart(`${prefix}FogInnerCup_${sign}`, scene, [sign * 0.495, 0.268, 1.997], [0.126, 0.048, 0.020], [0, sign * 0.15, 0]),
      createBoxPart(`${prefix}FogRib_${sign}`, scene, [sign * 0.495, 0.268, 2.008], [0.010, 0.042, 0.008], [0, sign * 0.15, 0]),
    );
    fogParts.push(
      createBoxPart(`${prefix}FogLens_${sign}`, scene, [sign * 0.495, 0.268, 2.000], [0.114, 0.038, 0.018], [0, sign * 0.15, 0]),
    );
  }
  mergeInto(`${prefix}FrontTrimDetails`, frontTrimParts, mats.trimBlack, bodyGroup, scene);
  mergeInto(`${prefix}FrontGrilleMesh`, frontMeshGridParts, mats.trimDark, bodyGroup, scene);
  mergeInto(`${prefix}AmberTurnSignals`, amberParts, mats.amberSignal, bodyGroup, scene);
  mergeInto(`${prefix}FrontFogLamps`, fogParts, mats.fogLamp, bodyGroup, scene);

  // =========================================================================
  // 4. CONTINUOUS LOWER ROCKER SILL & DOOR BAY JAMB BACKING
  // =========================================================================
  // Matte-black rocker sill spanning continuously from front wheel arch (z=0.80) to rear wheel arch (z=-0.78)
  const sillZs = [0.796, 0.680, -0.440, -0.550, -0.665, -0.780] as const;
  const smoothstep01 = (t: number) => {
    const c = clamp(t, 0, 1);
    return c * c * (3 - 2 * c);
  };
  const rearFlareBotX = (z: number) => {
    if (z >= -0.44) return 0.816;
    const t = smoothstep01((-0.44 - z) / 0.34);
    return 0.816 + (0.916 - 0.816) * t;
  };
  const sillBotIn = sillZs.map((z) => blackTrim.pt(0.745, 0.168, z));
  const sillBotOut = sillZs.map((z) => blackTrim.pt(rearFlareBotX(z) - 0.002, 0.168, z));
  const sillTopOut = sillZs.map((z) => blackTrim.pt(rearFlareBotX(z) + 0.004, 0.204, z));
  const sillTopIn = sillZs.map((z) => blackTrim.pt(0.750, 0.204, z));
  for (let i = 0; i < sillZs.length - 1; i++) {
    blackTrim.quadDir(sillBotOut[i], sillTopOut[i], sillTopOut[i + 1], sillBotOut[i + 1], [1, 0, 0]);
    blackTrim.quadDir(sillBotIn[i], sillBotOut[i], sillBotOut[i + 1], sillBotIn[i + 1], [0, -1, 0]);
    blackTrim.quadDir(sillTopIn[i], sillTopOut[i], sillTopOut[i + 1], sillTopIn[i + 1], [0, 1, 0]);
  }
  const sillTrimParts: Mesh[] = [];
  for (const sign of [1, -1] as const) {
    sillTrimParts.push(createBoxPart(`${prefix}DoorBayBack_${sign}`, scene, [sign * 0.746, 0.48, 0.11], [0.024, 0.54, 1.11]));
  }
  mergeInto(`${prefix}SideRockerSills`, sillTrimParts, mats.trimBlack, bodyGroup, scene);

  // =========================================================================
  // 5. REAR TURBO WIDEBODY HAUNCHES & CLEAN REAR WHEEL ARCH (SMOOTH 13-STATION FLOW)
  // =========================================================================
  // Smooth continuous flare function shared between rear haunches and curved stone guards!
  const evalRearFlareX = (z: number, y: number): number => {
    // Vertical profile matching doorProfile at z=-0.44, smoothly swelling out to 930 hip at z=-1.163
    const yT = clamp((y - 0.200) / (0.765 - 0.200), 0, 1);
    const doorX =
      yT < 0.25
        ? 0.816 + (0.838 - 0.816) * (yT / 0.25)
        : yT < 0.54
          ? 0.838 + (0.844 - 0.838) * ((yT - 0.25) / 0.29)
          : yT < 0.78
            ? 0.844 + (0.822 - 0.844) * ((yT - 0.54) / 0.24)
            : 0.822 + (0.785 - 0.822) * ((yT - 0.78) / 0.22);
    const zSpan = clamp((-0.44 - z) / (1.163 - 0.44), 0, 1);
    const flareWeight = smoothstep01(zSpan);
    // Max widebody bulge tapers slightly toward top shoulder and lower rocker
    const peakOut = 0.916 + (1.044 - 0.916) * Math.sin(Math.pow(yT, 0.75) * Math.PI * 0.62);
    return doorX + (peakOut - doorX) * flareWeight;
  };

  // 13 smooth Z-stations (preserves exact anchors at -0.44, -1.56, -1.84, -2.06)
  const rShoulderStations = [
    { z: -0.440, xIn: 0.580, yIn: 0.785, xSh: 0.785, ySh: 0.765, xUpper: 0.822, yUpper: 0.640 },
    { z: -0.550, xIn: 0.577, yIn: 0.790, xSh: 0.818, ySh: 0.774, xUpper: 0.858, yUpper: 0.672 },
    { z: -0.665, xIn: 0.574, yIn: 0.795, xSh: 0.860, ySh: 0.784, xUpper: 0.912, yUpper: 0.696 },
    { z: -0.780, xIn: 0.570, yIn: 0.800, xSh: 0.902, ySh: 0.792, xUpper: 0.964, yUpper: 0.712 },
    { z: -0.905, xIn: 0.566, yIn: 0.806, xSh: 0.935, ySh: 0.798, xUpper: 1.006, yUpper: 0.722 },
    { z: -1.035, xIn: 0.563, yIn: 0.810, xSh: 0.952, ySh: 0.802, xUpper: 1.028, yUpper: 0.728 },
    { z: -1.163, xIn: 0.560, yIn: 0.812, xSh: 0.956, ySh: 0.802, xUpper: 1.034, yUpper: 0.730 },
    { z: -1.295, xIn: 0.553, yIn: 0.808, xSh: 0.942, ySh: 0.797, xUpper: 1.020, yUpper: 0.722 },
    { z: -1.425, xIn: 0.547, yIn: 0.802, xSh: 0.916, ySh: 0.790, xUpper: 0.996, yUpper: 0.706 },
    { z: -1.560, xIn: 0.540, yIn: 0.794, xSh: 0.884, ySh: 0.780, xUpper: 0.966, yUpper: 0.680 },
    { z: -1.700, xIn: 0.525, yIn: 0.768, xSh: 0.846, ySh: 0.754, xUpper: 0.922, yUpper: 0.618 },
    { z: -1.840, xIn: 0.510, yIn: 0.738, xSh: 0.810, ySh: 0.725, xUpper: 0.878, yUpper: 0.555 },
    { z: -2.060, xIn: 0.480, yIn: 0.678, xSh: 0.745, ySh: 0.670, xUpper: 0.780, yUpper: 0.505 },
  ] as const;

  const rTopRows: VPair[][] = [];
  for (const rs of rShoulderStations) {
    rTopRows.push([
      paintMesh.pt(rs.xIn, rs.yIn, rs.z),
      paintMesh.pt(rs.xSh, rs.ySh, rs.z),
      paintMesh.pt(rs.xUpper, rs.yUpper, rs.z),
    ]);
  }
  for (let i = 0; i < rTopRows.length - 1; i++) {
    paintMesh.quadDir(rTopRows[i][0], rTopRows[i][1], rTopRows[i + 1][1], rTopRows[i + 1][0], [0.2, 1, 0]);
    paintMesh.quadDir(rTopRows[i][1], rTopRows[i][2], rTopRows[i + 1][2], rTopRows[i + 1][1], [0.85, 0.5, 0]);
  }

  // Smoothly subdivided rear-quarter front flank ahead of rear arch (z=-0.440 to -0.780, 4x4 clean grid)
  const rFrontFlankZs = [-0.440, -0.550, -0.665, -0.780] as const;
  const rFrontGrid: VPair[][] = rFrontFlankZs.map((z, iz) => [
    rTopRows[iz][2],
    paintMesh.pt(evalRearFlareX(z, 0.505), 0.505, z),
    paintMesh.pt(evalRearFlareX(z, 0.345), 0.345, z),
    paintMesh.pt(evalRearFlareX(z, 0.200), 0.200, z),
  ]);
  for (let iz = 0; iz < rFrontGrid.length - 1; iz++) {
    for (let iy = 0; iy < 3; iy++) {
      paintMesh.quadDir(rFrontGrid[iz][iy], rFrontGrid[iz + 1][iy], rFrontGrid[iz + 1][iy + 1], rFrontGrid[iz][iy + 1], [1, 0, 0.15]);
    }
  }
  // Close rear quarter leading jamb inward at z=-0.440 (solid backing behind door latch!)
  const rJambPts = [rTopRows[0][1], rFrontGrid[0][0], rFrontGrid[0][1], rFrontGrid[0][2], rFrontGrid[0][3]];
  const rJambIn = [
    paintMesh.pt(0.750, 0.760, -0.440),
    paintMesh.pt(0.750, 0.640, -0.440),
    paintMesh.pt(0.750, 0.505, -0.440),
    paintMesh.pt(0.750, 0.345, -0.440),
    paintMesh.pt(0.750, 0.200, -0.440),
  ];
  for (let s = 0; s < 4; s++) {
    paintMesh.quadDir(rJambIn[s], rJambPts[s], rJambPts[s + 1], rJambIn[s + 1], [0, 0, 1]);
  }

  // Smooth rear lower quarter flank behind rear arch (z=-1.700 to -2.060)
  const rRearMid170 = paintMesh.pt(0.892, 0.425, -1.700);
  const rRearBot170 = paintMesh.pt(0.858, 0.210, -1.700);
  const rRearMid184 = paintMesh.pt(0.846, 0.375, -1.840);
  const rRearBot184 = paintMesh.pt(0.815, 0.215, -1.840);
  const rRearBot206 = paintMesh.pt(0.735, 0.265, -2.060);

  paintMesh.quadDir(rTopRows[10][2], rTopRows[11][2], rRearMid184, rRearMid170, [1, 0, -0.18]);
  paintMesh.quadDir(rRearMid170, rRearMid184, rRearBot184, rRearBot170, [1, 0, -0.18]);
  paintMesh.quadDir(rTopRows[11][2], rTopRows[12][2], rRearBot206, rRearMid184, [1, 0, -0.25]);
  paintMesh.triDir(rRearMid184, rRearBot206, rRearBot184, [1, 0, -0.25]);

  // Clean Rear Semicircular Wheel Arch (10 segments mapped 1:1 to rear flare grid!)
  const rArchPts = buildWheelWellArch(WHEEL_REAR_Z, 0.322, 0.398, 0.916, 1.046, 0.52, 0.390, 0.715, 10);

  // Stitch rear arch front flank (k=0..3) cleanly into z=-0.780 grid & rTopRows[3..4]
  paintMesh.quadDir(rFrontGrid[3][3], rFrontGrid[3][2], rArchPts[1], rArchPts[0], [1, 0, 0.1]);
  paintMesh.quadDir(rFrontGrid[3][2], rFrontGrid[3][1], rArchPts[2], rArchPts[1], [1, 0.05, 0.1]);
  paintMesh.quadDir(rFrontGrid[3][1], rTopRows[3][2], rArchPts[3], rArchPts[2], [1, 0.15, 0.05]);
  paintMesh.triDir(rTopRows[3][2], rTopRows[4][2], rArchPts[3], [1, 0.2, 0.05]);
  // Crown over rear arch (k=3..7) directly aligned with rTopRows[4..8]
  paintMesh.quadDir(rTopRows[4][2], rTopRows[5][2], rArchPts[4], rArchPts[3], [1, 0.25, 0]);
  paintMesh.quadDir(rTopRows[5][2], rTopRows[6][2], rArchPts[5], rArchPts[4], [1, 0.28, 0]);
  paintMesh.quadDir(rTopRows[6][2], rTopRows[7][2], rArchPts[6], rArchPts[5], [1, 0.25, 0]);
  paintMesh.quadDir(rTopRows[7][2], rTopRows[8][2], rArchPts[7], rArchPts[6], [1, 0.2, -0.05]);
  // Rear corner behind rear arch (k=7..10) cleanly into z=-1.700 flank (zero self-intersection!)
  paintMesh.triDir(rTopRows[8][2], rTopRows[9][2], rArchPts[7], [1, 0.15, -0.05]);
  paintMesh.quadDir(rTopRows[9][2], rTopRows[10][2], rArchPts[8], rArchPts[7], [1, 0.1, -0.1]);
  paintMesh.quadDir(rTopRows[10][2], rRearMid170, rArchPts[9], rArchPts[8], [1, 0.05, -0.15]);
  paintMesh.quadDir(rRearMid170, rRearBot170, rArchPts[10], rArchPts[9], [1, -0.02, -0.15]);

  // Curved 930 Turbo Matte-Black Stone Guard conforming directly to the rear flare surface!
  const sgCols = 4;
  const sgRows = 4;
  const sgSurface: VPair[][] = [];
  const sgBase: VPair[][] = [];
  for (let r = 0; r <= sgRows; r++) {
    const v = r / sgRows; // 0 = bottom (y=0.214), 1 = top (sweeps up toward arch)
    const y = 0.214 + v * 0.340;
    const zFrontEdge = -0.525 - 0.185 * Math.pow(v, 1.35);
    const zArchGuard = WHEEL_REAR_Z + Math.sqrt(Math.max(0.01, 0.425 * 0.425 - (y - 0.322) * (y - 0.322)));
    const rowSurf: VPair[] = [];
    const rowBase: VPair[] = [];
    for (let c = 0; c <= sgCols; c++) {
      const u = c / sgCols;
      const z = zFrontEdge + (zArchGuard - zFrontEdge) * u;
      const xFlare = evalRearFlareX(z, y);
      rowSurf.push(blackTrim.pt(xFlare + 0.006, y, z));
      rowBase.push(blackTrim.pt(xFlare - 0.002, y, z));
    }
    sgSurface.push(rowSurf);
    sgBase.push(rowBase);
  }
  for (let r = 0; r < sgRows; r++) {
    for (let c = 0; c < sgCols; c++) {
      blackTrim.quadDir(sgSurface[r][c], sgSurface[r][c + 1], sgSurface[r + 1][c + 1], sgSurface[r + 1][c], [1, 0.1, 0.25]);
    }
  }
  // Crisp 6mm 3D border walls so the curved stone guard has clean beveled edges
  for (let c = 0; c < sgCols; c++) {
    blackTrim.quadDir(sgBase[0][c], sgBase[0][c + 1], sgSurface[0][c + 1], sgSurface[0][c], [0, -1, 0]);
    blackTrim.quadDir(sgSurface[sgRows][c], sgSurface[sgRows][c + 1], sgBase[sgRows][c + 1], sgBase[sgRows][c], [0, 1, 0]);
  }
  for (let r = 0; r < sgRows; r++) {
    blackTrim.quadDir(sgBase[r][0], sgSurface[r][0], sgSurface[r + 1][0], sgBase[r + 1][0], [0, 0.3, 1]);
    blackTrim.quadDir(sgSurface[r][sgCols], sgBase[r][sgCols], sgBase[r + 1][sgCols], sgSurface[r + 1][sgCols], [0, 0, -1]);
  }

  // =========================================================================
  // 6. SLEEK LOW-SLUNG FASTBACK GREENHOUSE (SLIM A-PILLARS & TEARDROP QUARTER)
  // =========================================================================
  // A-pillar base aligns 1:1 with fender ridge [0][2..4] — zero corner notches!
  const cowlWinIn = hoodRows[0][hoodCols.length - 1]; // (0.480, 0.785, 0.700)
  const cowlWinMid = fRidgeRows[0][1]; // (0.558, 0.776, 0.685)
  const cowlWinOut = fRidgeRows[0][2]; // (0.655, 0.786, 0.685)
  const cowlCornerOut = fRidgeRows[0][3]; // (0.722, 0.778, 0.682)
  const fenderShoulderBack = fRidgeRows[0][4]; // (0.785, 0.765, 0.680)

  const roofFrontC = paintMesh.pt(0.0, 1.125, 0.18);
  const roofFrontM = paintMesh.pt(0.30, 1.114, 0.16);
  const roofFrontIn = paintMesh.pt(0.502, 1.092, 0.14);
  const roofFrontE = paintMesh.pt(0.558, 1.092, 0.14);

  const roofMidC = paintMesh.pt(0.0, 1.148, -0.22);
  const roofMidM = paintMesh.pt(0.30, 1.136, -0.24);
  const roofMidE = paintMesh.pt(0.545, 1.114, -0.26);

  const roofRearC = paintMesh.pt(0.0, 1.106, -0.58);
  const roofRearM = paintMesh.pt(0.28, 1.096, -0.60);
  const roofRearIn = paintMesh.pt(0.490, 1.076, -0.61);
  const roofRearE = paintMesh.pt(0.525, 1.076, -0.61);

  const sailMidIn = paintMesh.pt(0.495, 0.940, -1.08);
  const sailMidOut = paintMesh.pt(0.650, 0.918, -1.08);
  const sailBaseIn = paintMesh.pt(0.495, 0.802, -1.55);
  const deckTopE = rTopRows[9][0]; // (0.54, 0.794, -1.56)

  // Solid painted roof dome + front header strip
  paintMesh.quadDir(roofFrontC, roofFrontM, roofMidM, roofMidC, [0, 1, 0]);
  paintMesh.quadDir(roofFrontM, roofFrontE, roofMidE, roofMidM, [0.15, 1, 0]);
  paintMesh.quadDir(roofMidC, roofMidM, roofRearM, roofRearC, [0, 1, -0.1]);
  paintMesh.quadDir(roofMidM, roofMidE, roofRearE, roofRearM, [0.15, 1, -0.1]);

  // Slim Painted A-pillars wrapping cleanly into the cowl & fender peak (zero wide wing or notch!)
  paintMesh.quadDir(cowlWinOut, cowlCornerOut, roofFrontE, roofFrontIn, [0.45, 0.45, 0.75]);
  // Outer side bevel of A-pillar down to the door beltline corner
  const aPillarSideBase = paintMesh.pt(0.755, 0.768, 0.665);
  paintMesh.triDir(cowlCornerOut, fenderShoulderBack, aPillarSideBase, [0.6, 0.7, 0.3]);
  paintMesh.triDir(cowlCornerOut, aPillarSideBase, roofFrontE, [0.85, 0.4, 0.25]);

  // Curved C-Pillar Teardrop Arch & Fastback Buttresses
  const qtrBeltFront = rTopRows[0][1]; // (0.785, 0.765, -0.44)
  const qtrBelt55 = paintMesh.pt(0.779, 0.770, -0.55);
  const qtrBelt66 = paintMesh.pt(0.772, 0.774, -0.665);
  const qtrBeltCStart = paintMesh.pt(0.765, 0.778, -0.845); // rounded rear tip of teardrop glass
  const qtrBelt91 = paintMesh.pt(0.762, 0.780, -0.905);
  const qtrBelt104 = paintMesh.pt(0.759, 0.782, -1.035);
  const qtrBelt116 = paintMesh.pt(0.757, 0.784, -1.163);
  const qtrBeltRear = paintMesh.pt(0.755, 0.785, -1.24);
  const qtrBelt142 = paintMesh.pt(0.675, 0.789, -1.425);

  // 5-point rounded teardrop curve for C-pillar leading edge (no sharp corner!)
  const tdP0 = paintMesh.pt(0.540, 1.092, -0.460);
  const tdP1 = paintMesh.pt(0.568, 1.044, -0.610);
  const tdP2 = paintMesh.pt(0.635, 0.960, -0.740);
  const tdP3 = paintMesh.pt(0.710, 0.862, -0.825);
  const tdP4 = qtrBeltCStart;

  paintMesh.triDir(roofMidE, roofRearE, tdP0, [0.5, 0.85, 0]);
  paintMesh.triDir(roofRearE, tdP1, tdP0, [0.5, 0.85, 0]);
  paintMesh.quadDir(roofRearE, sailMidOut, tdP2, tdP1, [0.75, 0.55, -0.25]);
  paintMesh.triDir(sailMidOut, tdP3, tdP2, [0.75, 0.55, -0.25]);
  paintMesh.triDir(sailMidOut, tdP4, tdP3, [0.75, 0.55, -0.25]);
  paintMesh.triDir(sailMidOut, qtrBeltRear, tdP4, [0.75, 0.55, -0.25]);

  paintMesh.quadDir(roofRearIn, sailMidIn, sailMidOut, roofRearE, [0.2, 0.85, -0.5]);
  paintMesh.quadDir(sailMidIn, sailBaseIn, deckTopE, sailMidOut, [0.25, 0.85, -0.4]);

  // Stitch sculpted C-pillar inner sill seamlessly across all intermediate rear haunch stations
  paintMesh.triDir(qtrBeltFront, qtrBelt55, rTopRows[1][1], [0.4, 0.85, 0]);
  paintMesh.quadDir(qtrBelt55, qtrBelt66, rTopRows[2][1], rTopRows[1][1], [0.4, 0.85, 0]);
  paintMesh.quadDir(qtrBelt66, qtrBeltCStart, rTopRows[3][1], rTopRows[2][1], [0.4, 0.85, 0]);
  paintMesh.triDir(qtrBeltCStart, rTopRows[4][1], rTopRows[3][1], [0.4, 0.85, 0]);
  paintMesh.triDir(qtrBeltCStart, qtrBelt91, rTopRows[4][1], [0.4, 0.85, 0]);
  paintMesh.quadDir(qtrBelt91, qtrBelt104, rTopRows[5][1], rTopRows[4][1], [0.4, 0.85, 0]);
  paintMesh.quadDir(qtrBelt104, qtrBelt116, rTopRows[6][1], rTopRows[5][1], [0.4, 0.85, 0]);
  paintMesh.quadDir(qtrBelt116, qtrBeltRear, rTopRows[7][1], rTopRows[6][1], [0.4, 0.85, 0]);
  paintMesh.quadDir(qtrBeltRear, qtrBelt142, rTopRows[8][1], rTopRows[7][1], [0.5, 0.8, 0]);
  paintMesh.quadDir(qtrBelt142, deckTopE, rTopRows[9][1], rTopRows[8][1], [0.55, 0.75, -0.1]);
  paintMesh.triDir(sailMidOut, deckTopE, qtrBelt142, [0.65, 0.65, -0.2]);
  paintMesh.triDir(sailMidOut, qtrBelt142, qtrBeltRear, [0.65, 0.65, -0.2]);

  // Sleek Widened Windshield Glass matching cowl contour & slim A-pillars
  const wsGlass = [
    [
      glassSculpt.pt(0.0, 0.805, 0.700),
      glassSculpt.pt(0.32, 0.794, 0.696),
      glassSculpt.pt(0.480, 0.785, 0.696),
      glassSculpt.pt(0.558, 0.778, 0.686),
      glassSculpt.pt(0.648, 0.782, 0.684),
    ],
    [
      glassSculpt.pt(0.0, 1.122, 0.18),
      glassSculpt.pt(0.25, 1.114, 0.165),
      glassSculpt.pt(0.36, 1.106, 0.155),
      glassSculpt.pt(0.43, 1.098, 0.148),
      glassSculpt.pt(0.502, 1.090, 0.14),
    ],
  ] as const;
  for (let j = 0; j < 4; j++) {
    glassSculpt.quadDir(wsGlass[0][j], wsGlass[0][j + 1], wsGlass[1][j + 1], wsGlass[1][j], [0.15, 0.5, 0.85]);
  }

  // Helper to build exact-aligned flush window frame struts
  const makeFlushStrut = (a: [number, number, number], b: [number, number, number], w: number, h: number, tag: string): Mesh => {
    const va = new Vector3(...a);
    const vb = new Vector3(...b);
    const mid = va.add(vb).scale(0.5);
    const len = vb.subtract(va).length();
    const box = MeshBuilder.CreateBox(`${prefix}${tag}`, { width: w, height: h, depth: len }, scene);
    box.position.copyFrom(mid);
    box.lookAt(vb);
    return box;
  };

  // Flush Matte-Black Rubber Window Gaskets (Curved Cowl Seal, Slim A-pillars, Rounded Teardrop Frame, Rear Window)
  const cowlPts: Array<[number, number, number]> = [
    [0.0, 0.805, 0.702],
    [0.32, 0.795, 0.698],
    [0.480, 0.786, 0.697],
    [0.558, 0.779, 0.687],
    [0.652, 0.784, 0.684],
  ];
  const winTrimParts: Mesh[] = [
    // Low-profile recessed cowl vent panel strictly between hood base and windshield seal
    createBoxPart(`${prefix}CowlVent`, scene, [0, 0.792, 0.700], [0.92, 0.014, 0.044]),
    createBoxPart(`${prefix}Wiper_L`, scene, [0.18, 0.810, 0.682], [0.36, 0.010, 0.015], [0, -0.14, 0.12]),
    createBoxPart(`${prefix}Wiper_R`, scene, [-0.18, 0.810, 0.682], [0.36, 0.010, 0.015], [0, -0.14, 0.12]),
    // Windshield top header rubber seal
    makeFlushStrut([0.506, 1.092, 0.144], [0.0, 1.124, 0.184], 0.028, 0.022, 'WS_Top_L'),
    makeFlushStrut([-0.506, 1.092, 0.144], [0.0, 1.124, 0.184], 0.028, 0.022, 'WS_Top_R'),
    // Rear window top & bottom horizontal rubber seals
    makeFlushStrut([0.495, 1.076, -0.61], [0.0, 1.106, -0.58], 0.028, 0.024, 'RW_Top_L'),
    makeFlushStrut([-0.495, 1.076, -0.61], [0.0, 1.106, -0.58], 0.028, 0.024, 'RW_Top_R'),
    makeFlushStrut([0.495, 0.806, -1.55], [0.0, 0.814, -1.545], 0.028, 0.022, 'RW_Bot_L'),
    makeFlushStrut([-0.495, 0.806, -1.55], [0.0, 0.814, -1.545], 0.028, 0.022, 'RW_Bot_R'),
  ];
  for (const sign of [1, -1] as const) {
    // Curved lower windshield cowl rubber seal (zero corner gaps!)
    for (let c = 0; c < cowlPts.length - 1; c++) {
      winTrimParts.push(
        makeFlushStrut(
          [sign * cowlPts[c][0], cowlPts[c][1], cowlPts[c][2]],
          [sign * cowlPts[c + 1][0], cowlPts[c + 1][1], cowlPts[c + 1][2]],
          0.024,
          0.020,
          `WS_Cowl_${sign}_${c}`,
        ),
      );
    }
    // Windshield outer A-pillar gasket
    winTrimParts.push(makeFlushStrut([sign * 0.652, 0.784, 0.684], [sign * 0.506, 1.092, 0.144], 0.026, 0.022, `WS_Side_${sign}`));
    // Flush B-pillar vertical divider sitting cleanly in the side window plane
    winTrimParts.push(makeFlushStrut([sign * 0.758, 0.774, -0.28], [sign * 0.545, 1.112, -0.26], 0.026, 0.028, `BPillar_${sign}`));

    // Continuous flush side window perimeter & curved teardrop seal
    const sideLoop: Array<[number, number, number]> = [
      [sign * 0.750, 0.772, 0.655],
      [sign * 0.556, 1.090, 0.140],
      [sign * 0.545, 1.112, -0.260],
      [sign * 0.540, 1.092, -0.460],
      [sign * 0.568, 1.044, -0.610],
      [sign * 0.635, 0.960, -0.740],
      [sign * 0.710, 0.862, -0.825],
      [sign * 0.765, 0.778, -0.845],
      [sign * 0.758, 0.774, -0.280],
      [sign * 0.750, 0.772, 0.655],
    ];
    for (let k = 0; k < sideLoop.length - 1; k++) {
      winTrimParts.push(makeFlushStrut(sideLoop[k], sideLoop[k + 1], 0.022, 0.022, `SideSeal_${sign}_${k}`));
    }
    // Rear fastback window left/right rubber gasket along C-pillar inner edge
    winTrimParts.push(makeFlushStrut([sign * 0.492, 1.076, -0.61], [sign * 0.495, 0.806, -1.55], 0.028, 0.022, `RW_Side_${sign}`));
  }
  mergeInto(`${prefix}WindshieldTrim`, winTrimParts, mats.trimBlack, bodyGroup, scene);

  // Fastback Rear Glass (sharing exact roofRear -> sailMidIn -> sailBaseIn boundary)
  const rw0 = [
    glassSculpt.pt(0.0, 1.104, -0.58),
    glassSculpt.pt(0.28, 1.094, -0.60),
    glassSculpt.pt(0.492, 1.074, -0.61),
  ];
  const rw1 = [
    glassSculpt.pt(0.0, 0.955, -1.07),
    glassSculpt.pt(0.26, 0.948, -1.075),
    glassSculpt.pt(0.495, 0.940, -1.08),
  ];
  const rw2 = [
    glassSculpt.pt(0.0, 0.812, -1.545),
    glassSculpt.pt(0.25, 0.808, -1.55),
    glassSculpt.pt(0.495, 0.802, -1.55),
  ];
  glassSculpt.quadDir(rw0[0], rw0[1], rw1[1], rw1[0], [0, 0.82, -0.57]);
  glassSculpt.quadDir(rw0[1], rw0[2], rw1[2], rw1[1], [0.15, 0.82, -0.57]);
  glassSculpt.quadDir(rw1[0], rw1[1], rw2[1], rw2[0], [0, 0.82, -0.57]);
  glassSculpt.quadDir(rw1[1], rw1[2], rw2[2], rw2[1], [0.15, 0.82, -0.57]);

  // Curved Porsche 911 Side Door Glass + Rounded Teardrop Quarter Glass
  const swBeltF = glassSculpt.pt(0.748, 0.772, 0.655);
  const swBeltA = glassSculpt.pt(0.755, 0.772, 0.140);
  const swBeltB = glassSculpt.pt(0.758, 0.774, -0.280);
  const swBeltQ = glassSculpt.pt(0.761, 0.776, -0.560);
  const swBeltR = glassSculpt.pt(0.765, 0.778, -0.845);

  const swTopF = glassSculpt.pt(0.556, 1.090, 0.140);
  const swTopB = glassSculpt.pt(0.545, 1.112, -0.260);
  const swTd0 = glassSculpt.pt(0.540, 1.092, -0.460);
  const swTd1 = glassSculpt.pt(0.568, 1.044, -0.610);
  const swTd2 = glassSculpt.pt(0.635, 0.960, -0.740);
  const swTd3 = glassSculpt.pt(0.710, 0.862, -0.825);

  glassSculpt.triDir(swBeltF, swBeltA, swTopF, [1, 0.55, 0]);
  glassSculpt.quadDir(swBeltA, swBeltB, swTopB, swTopF, [1, 0.55, 0]);
  glassSculpt.quadDir(swBeltB, swBeltQ, swTd0, swTopB, [1, 0.55, 0]);
  glassSculpt.triDir(swBeltQ, swTd1, swTd0, [1, 0.55, 0]);
  glassSculpt.triDir(swBeltQ, swTd2, swTd1, [1, 0.55, 0]);
  glassSculpt.triDir(swBeltQ, swTd3, swTd2, [1, 0.55, 0]);
  glassSculpt.triDir(swBeltQ, swBeltR, swTd3, [1, 0.55, 0]);

  glassSculpt.build(`${prefix}Cabin_Glass_Smoked`, scene, mats.glass, bodyGroup);

  // =========================================================================
  // 7. REAR ENGINE DECK, SCULPTED WHALE TAIL & FULL-WIDTH 930 LIGHTBAR
  // =========================================================================
  const deckA0 = paintMesh.pt(0, 0.812, -1.55);
  const deckA1 = sailBaseIn;
  const deckB0 = paintMesh.pt(0, 0.750, -1.84);
  const deckB1 = rTopRows[11][0];
  const deckC0 = paintMesh.pt(0, 0.682, -2.06);
  const deckC1 = rTopRows[12][0];

  paintMesh.quadDir(deckA0, deckA1, deckB1, deckB0, [0, 1, -0.2]);
  paintMesh.quadDir(deckB0, deckB1, deckC1, deckC0, [0, 1, -0.2]);
  // Connect deck outer edge to rear haunch inner edge
  paintMesh.quadDir(deckA1, rTopRows[9][0], rTopRows[10][0], deckB1, [0.2, 1, -0.1]);
  paintMesh.triDir(deckA1, deckB1, rTopRows[10][0], [0.2, 1, -0.1]);
  paintMesh.triDir(deckB1, rTopRows[10][0], rTopRows[11][0], [0.2, 1, -0.1]);
  paintMesh.quadDir(deckB1, rTopRows[11][0], rTopRows[12][0], deckC1, [0.2, 1, -0.1]);

  // Sculpted 930 Turbo Whale Tail Wing (swept painted plinth & deck + curved U-shaped rubber rim + recessed louver well)
  const wX = [0.0, 0.28, 0.50] as const;
  const wTopF = wX.map((x) => paintMesh.pt(x, 0.858, -1.53 + x * 0.03));
  const wTopR = wX.map((x) => paintMesh.pt(x, 0.904, -2.055 + x * 0.09));
  const wMidF = wX.map((x) => paintMesh.pt(x, 0.802, -1.535 + x * 0.03));
  const wMidR = wX.map((x) => paintMesh.pt(x, 0.862, -2.045 + x * 0.09));
  const wBaseF = wX.map((x) => paintMesh.pt(x * 0.94, 0.785, -1.56));
  const wBaseR = wX.map((x) => paintMesh.pt(x * 0.92, 0.715, -1.96 + x * 0.05));
  for (let j = 0; j < wX.length - 1; j++) {
    paintMesh.quadDir(wTopF[j], wTopF[j + 1], wTopR[j + 1], wTopR[j], [0, 1, -0.08]);
    paintMesh.quadDir(wTopR[j], wTopR[j + 1], wMidR[j + 1], wMidR[j], [0, 0, -1]);
    paintMesh.quadDir(wMidR[j], wMidR[j + 1], wBaseR[j + 1], wBaseR[j], [0, -0.65, -0.75]);
    paintMesh.quadDir(wTopF[j], wMidF[j], wMidF[j + 1], wTopF[j + 1], [0, 0.2, 1]);
    paintMesh.quadDir(wMidF[j], wBaseF[j], wBaseF[j + 1], wMidF[j + 1], [0, -0.5, 0.85]);
  }
  paintMesh.quadDir(wTopF[2], wTopR[2], wMidR[2], wMidF[2], [1, 0, 0]);
  paintMesh.quadDir(wMidF[2], wMidR[2], wBaseR[2], wBaseF[2], [1, -0.35, 0]);

  // Continuous Curved U-Shaped Matte-Black Rubber Whale-Tail Surround Lip
  const wLipRaw = [
    { xi: 0.495, yi: 0.858, zi: -1.525, xo: 0.556, yo: 0.866, zo: -1.525 },
    { xi: 0.498, yi: 0.876, zi: -1.780, xo: 0.562, yo: 0.885, zo: -1.780 },
    { xi: 0.488, yi: 0.896, zi: -1.985, xo: 0.555, yo: 0.908, zo: -2.008 },
    { xi: 0.438, yi: 0.904, zi: -2.038, xo: 0.492, yo: 0.920, zo: -2.084 },
    { xi: 0.255, yi: 0.906, zi: -2.048, xo: 0.268, yo: 0.924, zo: -2.104 },
    { xi: 0.000, yi: 0.908, zi: -2.052, xo: 0.000, yo: 0.926, zo: -2.108 },
  ] as const;
  const wLipIn = wLipRaw.map((p) => blackTrim.pt(p.xi, p.yi, p.zi));
  const wLipOut = wLipRaw.map((p) => blackTrim.pt(p.xo, p.yo, p.zo));
  const wLipBot = wLipRaw.map((p) => blackTrim.pt(p.xo - 0.004, p.yo - 0.044, p.zo + 0.005));
  const wLipInB = wLipRaw.map((p) => blackTrim.pt(p.xi, p.yi - 0.036, p.zi));
  for (let k = 0; k < wLipRaw.length - 1; k++) {
    const outDir: [number, number, number] = k < 2 ? [1, 0, -0.05] : k < 4 ? [0.65, 0, -0.75] : [0, 0, -1];
    const inDir: [number, number, number] = k < 2 ? [-1, 0, 0.05] : k < 4 ? [-0.65, 0, 0.75] : [0, 0, 1];
    blackTrim.quadDir(wLipIn[k], wLipOut[k], wLipOut[k + 1], wLipIn[k + 1], [0, 1, -0.05]);
    blackTrim.quadDir(wLipOut[k], wLipBot[k], wLipBot[k + 1], wLipOut[k + 1], outDir);
    blackTrim.quadDir(wLipBot[k], wLipInB[k], wLipInB[k + 1], wLipBot[k + 1], [0, -1, 0]);
    blackTrim.quadDir(wLipInB[k], wLipIn[k], wLipIn[k + 1], wLipInB[k + 1], inDir);
  }
  blackTrim.quadDir(wLipIn[0], wLipInB[0], wLipBot[0], wLipOut[0], [0, 0, 1]);

  // Recessed Engine Cooling Grille Well & Louver Slats inside Whale Tail Deck
  const whaleGrilleParts: Mesh[] = [
    createBoxPart(`${prefix}WhaleGrillePan`, scene, [0, 0.876, -1.78], [0.76, 0.012, 0.36], [0.09, 0, 0]),
    createBoxPart(`${prefix}WhaleGrilleBorderF`, scene, [0, 0.866, -1.60], [0.78, 0.018, 0.022], [0.09, 0, 0]),
    createBoxPart(`${prefix}WhaleGrilleBorderR`, scene, [0, 0.896, -1.96], [0.78, 0.018, 0.022], [0.09, 0, 0]),
  ];
  for (const sgn of [1, -1] as const) {
    whaleGrilleParts.push(
      createBoxPart(`${prefix}WhaleGrilleBorderS_${sgn}`, scene, [sgn * 0.38, 0.881, -1.78], [0.022, 0.018, 0.36], [0.09, 0, 0]),
    );
  }
  for (let v = -1; v <= 1; v++) {
    whaleGrilleParts.push(
      createBoxPart(`${prefix}WhaleGrilleRib_${v + 1}`, scene, [v * 0.19, 0.883, -1.78], [0.014, 0.014, 0.34], [0.09, 0, 0]),
    );
  }
  for (let s = 0; s < 6; s++) {
    whaleGrilleParts.push(
      createBoxPart(`${prefix}WhaleSlat_${s}`, scene, [0, 0.873 + s * 0.0052, -1.635 - s * 0.056], [0.73, 0.014, 0.016], [0.09, 0, 0]),
    );
  }
  mergeInto(`${prefix}WhaleTailRubberRim`, whaleGrilleParts, mats.trimDark, bodyGroup, scene);

  // Curved Rear Tail Panel & Lower Valance (outward -Z verified normals!)
  const rearX = [0.0, 0.25, 0.50, 0.74] as const;
  const rearZ = (x: number, z0: number) => z0 + 0.055 * Math.pow(clamp(Math.abs(x) / 0.74, 0, 1), 1.85);
  const rU0 = rearX.map((x) => paintMesh.pt(x, 0.675, rearZ(x, -2.075)));
  const rU1 = rearX.map((x) => paintMesh.pt(x, 0.505, rearZ(x, -2.095)));
  const rL0 = rearX.map((x) => paintMesh.pt(x, 0.455, rearZ(x, -2.105)));
  const rL1 = rearX.map((x) => paintMesh.pt(x, 0.285, rearZ(x, -2.055)));
  for (let j = 0; j < rearX.length - 1; j++) {
    paintMesh.quadDir(rU0[j], rU0[j + 1], rU1[j + 1], rU1[j], [0, 0, -1]);
    paintMesh.quadDir(rL0[j], rL0[j + 1], rL1[j + 1], rL1[j], [0, 0, -1]);
  }
  // Stitch rear deck edge & side corners cleanly to rear upper/lower tail panels
  paintMesh.quadDir(deckC0, rTopRows[12][1], rU0[3], rU0[0], [0, 0.4, -0.9]);
  paintMesh.quadDir(rTopRows[12][1], rTopRows[12][2], rU1[3], rU0[3], [0.6, 0, -0.8]);
  paintMesh.quadDir(rTopRows[12][2], rRearBot206, rL1[3], rL0[3], [0.6, 0, -0.8]);

  // Curved Matte-Black Rear Bumper Impact Strip + Lower Rear Valance Apron (matching body curve!)
  const rBumpTop = rearX.map((x) => blackTrim.pt(x, 0.502, rearZ(x, -2.142)));
  const rBumpBot = rearX.map((x) => blackTrim.pt(x, 0.436, rearZ(x, -2.142)));
  const rBumpBackT = rearX.map((x) => blackTrim.pt(x, 0.502, rearZ(x, -2.088)));
  const rBumpBackB = rearX.map((x) => blackTrim.pt(x, 0.436, rearZ(x, -2.092)));
  for (let j = 0; j < rearX.length - 1; j++) {
    blackTrim.quadDir(rBumpBackT[j], rBumpBackT[j + 1], rBumpTop[j + 1], rBumpTop[j], [0, 1, 0]);
    blackTrim.quadDir(rBumpTop[j], rBumpTop[j + 1], rBumpBot[j + 1], rBumpBot[j], [0, 0, -1]);
    blackTrim.quadDir(rBumpBot[j], rBumpBot[j + 1], rBumpBackB[j + 1], rBumpBackB[j], [0, -1, 0]);
  }
  blackTrim.quadDir(rBumpBackT[3], rBumpBackB[3], rBumpBot[3], rBumpTop[3], [1, 0, 0]);

  const rValTop = rearX.map((x) => blackTrim.pt(x, 0.298, rearZ(x, -2.078)));
  const rValBot = rearX.map((x) => blackTrim.pt(x, 0.214, rearZ(x, -2.046)));
  const rValIn = rearX.map((x) => blackTrim.pt(x, 0.214, rearZ(x, -1.960)));
  for (let j = 0; j < rearX.length - 1; j++) {
    blackTrim.quadDir(rValTop[j], rValTop[j + 1], rValBot[j + 1], rValBot[j], [0, -0.2, -1]);
    blackTrim.quadDir(rValBot[j], rValBot[j + 1], rValIn[j + 1], rValIn[j], [0, -1, 0]);
  }
  blackTrim.quadDir(rValTop[3], rValBot[3], rValIn[3], blackTrim.pt(0.74, 0.298, rearZ(0.74, -2.02)), [1, 0, 0]);

  // Seamless Full-Width Lightbar Backing Trough + Framed Bezel Dividers + Bumperettes + Plate Pocket
  const rearTrimDarkParts: Mesh[] = [];
  const rearRubberParts: Mesh[] = [
    createBoxPart(`${prefix}RearBumperette_L`, scene, [0.235, 0.464, -2.164], [0.092, 0.120, 0.068]),
    createBoxPart(`${prefix}RearBumperette_R`, scene, [-0.235, 0.464, -2.164], [0.092, 0.120, 0.068]),
  ];
  // Continuous curved dark bezel housing behind the entire 930 lightbar (eliminates vertical silver gaps!)
  const lbX = [0.0, 0.24, 0.49, 0.64, 0.74] as const;
  const lbOutT = lbX.map((x) => blackTrim.pt(x, 0.642, rearZ(x, -2.092)));
  const lbOutB = lbX.map((x) => blackTrim.pt(x, 0.520, rearZ(x, -2.098)));
  const lbInT = lbX.map((x) => blackTrim.pt(x, 0.634, rearZ(x, -2.078)));
  const lbInB = lbX.map((x) => blackTrim.pt(x, 0.528, rearZ(x, -2.084)));
  for (let j = 0; j < lbX.length - 1; j++) {
    blackTrim.quadDir(lbOutT[j], lbOutT[j + 1], lbInT[j + 1], lbInT[j], [0, -0.4, -0.9]);
    blackTrim.quadDir(lbInT[j], lbInT[j + 1], lbInB[j + 1], lbInB[j], [0, 0, -1]);
    blackTrim.quadDir(lbInB[j], lbInB[j + 1], lbOutB[j + 1], lbOutB[j], [0, 0.4, -0.9]);
  }
  blackTrim.quadDir(lbOutT[4], lbInT[4], lbInB[4], lbOutB[4], [-1, 0, -0.4]);

  // Center License Plate Recessed Frame + Anodized Plate Insert
  rearTrimDarkParts.push(createBoxPart(`${prefix}RearLicensePlateFrame`, scene, [0, 0.398, -2.110], [0.34, 0.104, 0.016]));
  const plateInsert = createBoxPart(`${prefix}RearLicensePlate`, scene, [0, 0.398, -2.116], [0.31, 0.082, 0.008]);
  finalizePart(plateInsert, mats.machinedLip, bodyGroup);

  for (const sign of [1, -1] as const) {
    // Vertical rubber divider ribs separating reflector -> brake/reverse -> amber turn corner
    rearTrimDarkParts.push(
      createBoxPart(`${prefix}LightbarDividerIn_${sign}`, scene, [sign * 0.490, 0.581, rearZ(0.49, -2.088)], [0.016, 0.114, 0.030], [0, sign * -0.05, 0]),
      createBoxPart(`${prefix}LightbarDividerOut_${sign}`, scene, [sign * 0.646, 0.581, rearZ(0.646, -2.088)], [0.016, 0.114, 0.030], [0, sign * -0.10, 0]),
      createBoxPart(`${prefix}ReverseBezel_${sign}`, scene, [sign * 0.532, 0.581, rearZ(0.532, -2.088)], [0.064, 0.052, 0.022], [0, sign * -0.07, 0]),
    );
    // Rear bumper side accordion bellows bridging curved corner to rear Turbo haunch
    for (let b = 0; b < 3; b++) {
      rearRubberParts.push(
        createBoxPart(`${prefix}RearBellows_${sign}_${b}`, scene, [sign * 0.788, 0.468, -2.018 + b * 0.032], [0.044, 0.064, 0.020]),
      );
    }
  }
  mergeInto(`${prefix}RearLightbarBezels`, rearTrimDarkParts, mats.trimDark, bodyGroup, scene);
  mergeInto(`${prefix}RearRubberBumper`, rearRubberParts, mats.trimBlack, bodyGroup, scene);

  // Full-width PORSCHE ruby reflector bar + TaillightLamps + recessed reverse & wraparound amber turn segments
  const reflectorBar = createBoxPart(`${prefix}RearReflectorBar`, scene, [0, 0.581, -2.086], [0.972, 0.102, 0.026]);
  finalizePart(reflectorBar, mats.redReflector, bodyGroup);

  const tlParts: Mesh[] = [];
  const revParts: Mesh[] = [];
  const rearAmberParts: Mesh[] = [];
  for (const sign of [1, -1] as const) {
    tlParts.push(
      createBoxPart(`${prefix}Taillight_${sign}`, scene, [sign * 0.568, 0.581, rearZ(0.568, -2.085)], [0.148, 0.102, 0.028], [0, sign * -0.07, 0]),
    );
    revParts.push(
      createBoxPart(`${prefix}ReverseLamp_${sign}`, scene, [sign * 0.532, 0.581, rearZ(0.532, -2.094)], [0.052, 0.040, 0.018], [0, sign * -0.07, 0]),
    );
    rearAmberParts.push(
      createBoxPart(`${prefix}RearTurn_${sign}`, scene, [sign * 0.688, 0.581, rearZ(0.688, -2.084)], [0.080, 0.100, 0.028], [0, sign * -0.14, 0]),
    );
  }
  mergeInto(`${prefix}TaillightLamps`, tlParts, mats.taillightLamp, bodyGroup, scene);
  mergeInto(`${prefix}RearReverseLamps`, revParts, mats.reverseWhite, bodyGroup, scene);
  mergeInto(`${prefix}RearAmberTurn`, rearAmberParts, mats.amberSignal, bodyGroup, scene);

  // Hollow Rolled-Lip Chrome Dual Exhaust Tips + Dark Inner Soot Bores (matching CAR_SPECS.porsche_911: [±0.555, 0.272, -2.165])
  const exParts: Mesh[] = [];
  const exBores: Mesh[] = [];
  for (const sign of [1, -1] as const) {
    const tip = buildRevolvedLatheMesh(
      `${prefix}ExhaustTip_${sign}`,
      scene,
      [
        [-0.110, 0.038],
        [0.074, 0.038],
        [0.082, 0.035],
        [0.082, 0.030],
        [0.038, 0.028],
      ],
      14,
    );
    tip.rotation.y = Math.PI * 0.5;
    tip.position.set(sign * 0.555, 0.264, -2.084);
    tip.bakeCurrentTransformIntoVertices();
    exParts.push(tip);

    const bore = buildRevolvedLatheMesh(
      `${prefix}ExhaustBore_${sign}`,
      scene,
      [
        [0.042, 0.029],
        [0.006, 0.027],
        [0.006, 0.001],
      ],
      14,
    );
    bore.rotation.y = Math.PI * 0.5;
    bore.position.set(sign * 0.555, 0.264, -2.084);
    bore.bakeCurrentTransformIntoVertices();
    exBores.push(bore);
  }
  mergeInto(`${prefix}ExhaustPipes`, exParts, mats.exhaustChrome, bodyGroup, scene);
  mergeInto(`${prefix}ExhaustBores`, exBores, mats.underbody, bodyGroup, scene);

  // Build final sculpted paint, black trim & underbody floor shells
  paintMesh.build(`${prefix}CarBody_Main`, scene, mats.paint, bodyGroup);
  blackTrim.build(`${prefix}FrontBumper_Rubber`, scene, mats.trimBlack, bodyGroup);

  underSculpt.quadDir(
    underSculpt.pt(0, 0.175, 1.85),
    underSculpt.pt(0.75, 0.175, 1.72),
    underSculpt.pt(0.80, 0.175, -1.82),
    underSculpt.pt(0, 0.175, -1.98),
    [0, -1, 0],
  );
  underSculpt.build(`${prefix}Underbody_WheelWells_Floor`, scene, mats.underbody, bodyGroup);

  const engineBayBulkhead = createBoxPart(`${prefix}EngineBay_Bulkhead`, scene, [0, 0.48, -1.76], [1.04, 0.34, 0.48]);
  finalizePart(engineBayBulkhead, mats.underbody, bodyGroup);

  // =========================================================================
  // 8. FLUSH SCULPTED DOORS (Door_FL_Pivot / Door_FR_Pivot) + FLAG MIRRORS
  // =========================================================================
  // Exact cross-section match to front fender (z=0.68) and rear flare (z=-0.44) with zero gaps!
  for (const [tag, sign] of [
    ['FL', 1],
    ['FR', -1],
  ] as const) {
    const pivX = sign * 0.785;
    const pivY = 0.48;
    const pivZ = 0.675;
    const doorPivot = new TransformNode(`${prefix}Door_${tag}_Pivot`, scene);
    doorPivot.parent = bodyGroup;
    doorPivot.position.set(pivX, pivY, pivZ);

    // Sculpted curved door skin matching doorProfile[0..4] (with subtle 2mm flush shutline edges)
    const dPos: number[] = [];
    const dIdx: number[] = [];
    const dFrontZ = 0.005; // world z = 0.680 (zero gap against front fender!)
    const dRearZ = -1.115; // world z = -0.440 (zero gap against rear quarter!)
    const dInnerX = sign * -0.032; // world x = ±0.753

    const addV = (x: number, y: number, z: number): number => {
      const idx = dPos.length / 3;
      dPos.push(x, y, z);
      return idx;
    };
    const emitDoorQuadDir = (a: number, b: number, c: number, d: number, outward: [number, number, number]) => {
      const ax = dPos[a * 3], ay = dPos[a * 3 + 1], az = dPos[a * 3 + 2];
      const bx = dPos[b * 3], by = dPos[b * 3 + 1], bz = dPos[b * 3 + 2];
      const cx = dPos[c * 3], cy = dPos[c * 3 + 1], cz = dPos[c * 3 + 2];
      const ux = bx - ax, uy = by - ay, uz = bz - az;
      const vx = cx - ax, vy = cy - ay, vz = cz - az;
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      const dot = nx * outward[0] + ny * outward[1] + nz * outward[2];
      if (dot <= 0) {
        dIdx.push(a, b, c, a, c, d);
      } else {
        dIdx.push(a, c, b, a, d, c);
      }
    };

    const outF = doorProfile.map((p) => addV(sign * p.x - pivX, p.y - pivY, dFrontZ));
    const outR = doorProfile.map((p) => addV(sign * p.x - pivX, p.y - pivY, dRearZ));
    const inF = doorProfile.map((p) => addV(dInnerX, p.y - pivY, dFrontZ));
    const inR = doorProfile.map((p) => addV(dInnerX, p.y - pivY, dRearZ));

    // Outer & inner curved door skin + closed jamb edges (normal-verified)
    for (let k = 0; k < 4; k++) {
      emitDoorQuadDir(outF[k], outR[k], outR[k + 1], outF[k + 1], [sign, 0, 0]);
      emitDoorQuadDir(inR[k], inF[k], inF[k + 1], inR[k + 1], [-sign, 0, 0]);
      emitDoorQuadDir(inF[k], outF[k], outF[k + 1], inF[k + 1], [0, 0, 1]);
      emitDoorQuadDir(outR[k], inR[k], inR[k + 1], outR[k + 1], [0, 0, -1]);
    }
    // Top sill & bottom door caps
    emitDoorQuadDir(inF[0], inR[0], outR[0], outF[0], [0, 1, 0]);
    emitDoorQuadDir(outF[4], outR[4], inR[4], inF[4], [0, -1, 0]);

    const dNorms: number[] = [];
    VertexData.ComputeNormals(dPos, dIdx, dNorms, { useRightHandedSystem: true });
    const doorMesh = new Mesh(`${prefix}DoorPanel_${tag}`, scene);
    const dvd = new VertexData();
    dvd.positions = dPos;
    dvd.normals = dNorms;
    dvd.uvs = new Array((dPos.length / 3) * 2).fill(0);
    dvd.indices = dIdx;
    dvd.applyToMesh(doorMesh, false);
    finalizePart(doorMesh, mats.paint, doorPivot);

    const doorTrim = createBoxPart(`${prefix}DoorTrim_${tag}`, scene, [sign * 0.056, -0.055, -0.555], [0.016, 0.032, 1.115]);
    finalizePart(doorTrim, mats.trimBlack, doorPivot);

    const doorHandle = createBoxPart(`${prefix}DoorHandle_${tag}`, scene, [sign * 0.044, 0.165, -0.88], [0.024, 0.026, 0.14]);
    finalizePart(doorHandle, mats.trimDark, doorPivot);

    // Classic Porsche 930 Turbo Aerodynamic "Flag" Mirror (swept wing housing + recessed mirror face)
    const mirrorParts: Mesh[] = [
      createBoxPart(`${prefix}MirrorFoot_${tag}`, scene, [sign * 0.008, 0.285, -0.215], [0.026, 0.024, 0.056]),
      createBoxPart(`${prefix}MirrorStem_${tag}`, scene, [sign * 0.046, 0.308, -0.228], [0.078, 0.026, 0.036], [0, sign * -0.18, sign * 0.26]),
      createBoxPart(`${prefix}MirrorFlagIn_${tag}`, scene, [sign * 0.105, 0.332, -0.242], [0.074, 0.068, 0.058], [0, sign * -0.14, 0]),
      createBoxPart(`${prefix}MirrorFlagOut_${tag}`, scene, [sign * 0.148, 0.334, -0.252], [0.056, 0.056, 0.044], [0, sign * -0.24, sign * 0.08]),
    ];
    mergeInto(`${prefix}SideMirror_${tag}`, mirrorParts, mats.paint, doorPivot, scene);

    const mirrorGlass = createBoxPart(
      `${prefix}MirrorGlass_${tag}`,
      scene,
      [sign * 0.122, 0.332, -0.270],
      [0.104, 0.046, 0.010],
      [0, sign * -0.18, 0],
    );
    finalizePart(mirrorGlass, mats.chrome, doorPivot);
  }

  // =========================================================================
  // 9. INTERIOR GROUP (Bulkheads, Sport Seats, 911 Dash, Steering Wheel)
  // =========================================================================
  const interiorGroup = new TransformNode(`${prefix}InteriorGroup`, scene);
  interiorGroup.parent = bodyGroup;

  const intParts: Mesh[] = [
    createBoxPart(`${prefix}CabinTub`, scene, [0, 0.22, -0.10], [1.34, 0.06, 1.56]),
    createBoxPart(`${prefix}FrontFirewall`, scene, [0, 0.48, 0.72], [1.32, 0.52, 0.05]),
    createBoxPart(`${prefix}RearFirewall`, scene, [0, 0.52, -0.78], [1.34, 0.58, 0.06]),
    createBoxPart(`${prefix}RearParcelShelf`, scene, [0, 0.74, -1.16], [1.14, 0.05, 0.74]),
    createBoxPart(`${prefix}CenterConsole`, scene, [0, 0.34, 0.04], [0.22, 0.22, 1.08]),
    createBoxPart(`${prefix}DashPod`, scene, [0, 0.65, 0.44], [1.14, 0.16, 0.30]),
    createBoxPart(`${prefix}GaugeCluster`, scene, [0.34, 0.74, 0.36], [0.40, 0.09, 0.12]),
  ];
  mergeInto(`${prefix}Interior_Cabin`, intParts, mats.interior, interiorGroup, scene);

  const seatParts: Mesh[] = [];
  for (const sign of [1, -1] as const) {
    seatParts.push(createBoxPart(`${prefix}SeatBase_${sign}`, scene, [sign * 0.34, 0.29, -0.12], [0.40, 0.10, 0.44]));
    seatParts.push(createBoxPart(`${prefix}SeatBack_${sign}`, scene, [sign * 0.34, 0.56, -0.34], [0.38, 0.44, 0.10], [-0.26, 0, 0]));
    seatParts.push(createBoxPart(`${prefix}Headrest_${sign}`, scene, [sign * 0.34, 0.82, -0.41], [0.18, 0.13, 0.08], [-0.15, 0, 0]));
  }
  mergeInto(`${prefix}Cabin_Seats`, seatParts, mats.seatBolster, interiorGroup, scene);

  const steerWheel = MeshBuilder.CreateTorus(
    `${prefix}SteeringWheel`,
    { diameter: 0.29, thickness: 0.028, tessellation: 14 },
    scene,
  );
  steerWheel.position.set(0.34, 0.69, 0.22);
  steerWheel.rotation.x = Math.PI * 0.36;
  finalizePart(steerWheel, mats.trimDark, interiorGroup);

  // =========================================================================
  // 10. SUSPENSION & WHEELS (Exact rig nodes expected by extractCarRig)
  // =========================================================================
  const suspGroup = new TransformNode(`${prefix}SuspensionAndWheels`, scene);
  suspGroup.parent = root;

  for (const [tag, sign] of [
    ['FL', 1],
    ['FR', -1],
  ] as const) {
    const susp = new TransformNode(`${prefix}Suspension_${tag}`, scene);
    susp.parent = suspGroup;
    susp.position.set(sign * WHEEL_TRACK_FRONT, WHEEL_RADIUS_F, WHEEL_FRONT_Z);

    const steer = new TransformNode(`${prefix}SteerKnuckle_${tag}`, scene);
    steer.parent = susp;

    const caliper = createBoxPart(`${prefix}BrakeCaliper_${tag}`, scene, [sign * 0.014, 0.032, -0.124], [0.044, 0.104, 0.068]);
    finalizePart(caliper, mats.caliperRed, steer);

    createPorscheFuchsWheel(
      `${prefix}Wheel_${tag}`,
      steer,
      scene,
      mats,
      WHEEL_RADIUS_F,
      TIRE_WIDTH_F,
      sign > 0,
    );
  }

  for (const [tag, sign] of [
    ['RL', 1],
    ['RR', -1],
  ] as const) {
    const susp = new TransformNode(`${prefix}Suspension_${tag}`, scene);
    susp.parent = suspGroup;
    susp.position.set(sign * WHEEL_TRACK_REAR, WHEEL_RADIUS_R, WHEEL_REAR_Z);

    const caliper = createBoxPart(`${prefix}BrakeCaliper_${tag}`, scene, [sign * 0.014, 0.032, 0.124], [0.044, 0.104, 0.068]);
    finalizePart(caliper, mats.caliperRed, susp);

    createPorscheFuchsWheel(
      `${prefix}Wheel_${tag}`,
      susp,
      scene,
      mats,
      WHEEL_RADIUS_R,
      TIRE_WIDTH_R,
      sign > 0,
    );
  }

  return root;
}
