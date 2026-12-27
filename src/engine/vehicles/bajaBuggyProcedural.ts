import {
  Color3,
  Matrix,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Quaternion,
  Scene,
  TransformNode,
  Vector3,
  VertexData,
} from '@babylonjs/core';

const WHEEL_FRONT_Z = 1.32;
const WHEEL_REAR_Z = -1.32;
const WHEEL_RADIUS_F = 0.42;
const WHEEL_RADIUS_R = 0.43;
const WHEEL_TRACK_FRONT = 0.96;
const WHEEL_TRACK_REAR = 0.98;
const FLOOR_Y = 0.37;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function hoodYAt(x: number, z: number): number {
  // Forward is +Z: hood slopes down from cowl (z=+0.68) toward nose (z=+1.88)
  const tz = smoothstep(1.88, 0.68, z);
  const baseY = 0.94 + 0.18 * tz;
  const lat = 1.0 - smoothstep(0.18, 0.56, Math.abs(x));
  return baseY + 0.042 * lat * (0.55 + 0.45 * tz);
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
  },
): PBRMaterial {
  const mat = new PBRMaterial(name, scene);
  mat.albedoColor = Color3.FromHexString(hex).toLinearSpace();
  mat.metallic = metallic;
  mat.roughness = roughness;
  mat.environmentIntensity = 0.55;
  mat.directIntensity = 1.25;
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
  for (let i = 0; i < parts.length; i++) {
    parts[i].name = i === 0 ? name : `${name}_part_${i}`;
    finalizePart(parts[i], mat, parent);
  }
  return parts[0];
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

function createTubeSegment(
  name: string,
  scene: Scene,
  a: [number, number, number],
  b: [number, number, number],
  radius: number,
  tessellation = 6,
): Mesh {
  const va = new Vector3(a[0], a[1], a[2]);
  const vb = new Vector3(b[0], b[1], b[2]);
  const diff = vb.subtract(va);
  const len = diff.length();
  const cyl = MeshBuilder.CreateCylinder(
    name,
    { diameter: radius * 2, height: Math.max(0.01, len), tessellation },
    scene,
  );
  cyl.position.copyFrom(va.add(vb).scale(0.5));
  if (len > 1e-5) {
    const dir = diff.scale(1 / len);
    const up = new Vector3(0, 1, 0);
    const dot = Vector3.Dot(up, dir);
    if (dot < -0.9999) {
      cyl.rotationQuaternion = Quaternion.RotationAxis(new Vector3(1, 0, 0), Math.PI);
    } else if (dot < 0.9999) {
      const axis = Vector3.Cross(up, dir).normalize();
      cyl.rotationQuaternion = Quaternion.RotationAxis(axis, Math.acos(Math.max(-1, Math.min(1, dot))));
    }
  }
  return cyl;
}

function addPolylineTubes(
  parts: Mesh[],
  prefix: string,
  scene: Scene,
  pts: ReadonlyArray<[number, number, number]>,
  radius: number,
  tessellation = 6,
): void {
  for (let i = 0; i < pts.length - 1; i++) {
    parts.push(createTubeSegment(`${prefix}_${i}`, scene, pts[i], pts[i + 1], radius, tessellation));
  }
}

function buildRevolvedClosedMesh(
  name: string,
  scene: Scene,
  prof: ReadonlyArray<[number, number]>, // [radius, xOffset]
  segs: number,
  mat: PBRMaterial,
  parent: TransformNode,
): Mesh {
  const positions: number[] = [];
  const indices: number[] = [];
  const pLen = prof.length;

  for (let i = 0; i < segs; i++) {
    const a = (2 * Math.PI * i) / segs;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    for (let j = 0; j < pLen; j++) {
      const [rr, xx] = prof[j];
      positions.push(xx, rr * ca, rr * sa);
    }
  }

  for (let i = 0; i < segs; i++) {
    const inext = (i + 1) % segs;
    for (let j = 0; j < pLen; j++) {
      const jn = (j + 1) % pLen;
      const a = i * pLen + j;
      const b = inext * pLen + j;
      const c = inext * pLen + jn;
      const d = i * pLen + jn;
      indices.push(a, c, b, a, d, c);
    }
  }

  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals, { useRightHandedSystem: true });

  const mesh = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = positions;
  vd.normals = normals;
  vd.indices = indices;
  vd.applyToMesh(mesh, false);
  return finalizePart(mesh, mat, parent);
}

function createHelixSpringMesh(
  name: string,
  scene: Scene,
  p0: Vector3,
  p1: Vector3,
  coilRadius: number,
  wireRadius: number,
  turns: number,
  tStart = 0.2,
  tEnd = 0.84,
  steps = 44,
  radialSegs = 5,
): Mesh {
  const axis = p1.subtract(p0);
  const dir = axis.normalizeToNew();
  const ref = Math.abs(dir.z) < 0.9 ? new Vector3(0, 0, 1) : new Vector3(1, 0, 0);
  const u = Vector3.Cross(ref, dir).normalize();
  const v = Vector3.Cross(dir, u).normalize();

  const centers: Vector3[] = [];
  for (let k = 0; k <= steps; k++) {
    const frac = k / steps;
    const t = tStart + frac * (tEnd - tStart);
    const ang = 2 * Math.PI * turns * frac;
    const base = Vector3.Lerp(p0, p1, t);
    centers.push(base.add(u.scale(Math.cos(ang) * coilRadius)).add(v.scale(Math.sin(ang) * coilRadius)));
  }

  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const c = centers[i];
    const tan =
      i === 0
        ? centers[1].subtract(c)
        : i === steps
          ? c.subtract(centers[i - 1])
          : centers[i + 1].subtract(centers[i - 1]);
    tan.normalize();
    const axisPt = Vector3.Lerp(p0, p1, tStart + (i / steps) * (tEnd - tStart));
    const nrm = c.subtract(axisPt).normalize();
    const bin = Vector3.Cross(tan, nrm).normalize();
    const orth = Vector3.Cross(bin, tan).normalize();

    for (let j = 0; j < radialSegs; j++) {
      const a = (2 * Math.PI * j) / radialSegs;
      const pt = c.add(orth.scale(Math.cos(a) * wireRadius)).add(bin.scale(Math.sin(a) * wireRadius));
      positions.push(pt.x, pt.y, pt.z);
    }
  }

  for (let i = 0; i < steps; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const jn = (j + 1) % radialSegs;
      const a = i * radialSegs + j;
      const b = i * radialSegs + jn;
      const c = (i + 1) * radialSegs + jn;
      const d = (i + 1) * radialSegs + j;
      indices.push(a, b, c, a, c, d);
    }
  }

  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals, { useRightHandedSystem: true });
  const mesh = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = positions;
  vd.normals = normals;
  vd.indices = indices;
  vd.applyToMesh(mesh, false);
  return mesh;
}

function createConcaveSpokeMesh(
  name: string,
  scene: Scene,
  ang: number,
  xHub: number,
  rHub: number,
  xRim: number,
  rRim: number,
  tx0 = 0.015,
  tw0 = 0.023,
  tx1 = 0.012,
  tw1 = 0.018,
): Mesh {
  const ca = Math.cos(ang);
  const sa = Math.sin(ang);
  const pt = (px: number, pr: number, tOff: number): [number, number, number] => [
    px,
    pr * ca - tOff * sa,
    pr * sa + tOff * ca,
  ];
  const verts = [
    pt(xHub - tx0, rHub, -tw0),
    pt(xHub + tx0, rHub, -tw0),
    pt(xHub + tx0, rHub, tw0),
    pt(xHub - tx0, rHub, tw0),
    pt(xRim - tx1, rRim, -tw1),
    pt(xRim + tx1, rRim, -tw1),
    pt(xRim + tx1, rRim, tw1),
    pt(xRim - tx1, rRim, tw1),
  ];
  const positions: number[] = [];
  for (const v of verts) positions.push(v[0], v[1], v[2]);
  // Right-handed outward winding for 4 side quads + 2 end caps
  const indices: number[] = [];
  for (let k = 0; k < 4; k++) {
    const kn = (k + 1) % 4;
    const a = k;
    const b = kn;
    const c = 4 + kn;
    const d = 4 + k;
    indices.push(a, c, b, a, d, c);
  }
  indices.push(0, 1, 2, 0, 2, 3);
  indices.push(4, 6, 5, 4, 7, 6);
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals, { useRightHandedSystem: true });
  const mesh = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = positions;
  vd.normals = normals;
  vd.indices = indices;
  vd.applyToMesh(mesh, false);
  return mesh;
}

function createBajaWheelNode(
  name: string,
  parent: TransformNode,
  scene: Scene,
  mats: {
    rubber: PBRMaterial;
    wheelDark: PBRMaterial;
    wheelAlloy: PBRMaterial;
    chrome: PBRMaterial;
    brakeRotor: PBRMaterial;
  },
  radius: number,
  width: number,
  isLeft: boolean,
  includeRotor: boolean,
  radialSegs = 24,
  treadLugs = 24,
): TransformNode {
  const sign = isLeft ? 1 : -1;
  const wheelSpin = new TransformNode(name, scene);
  wheelSpin.parent = parent;
  wheelSpin.position.set(0, 0, 0);

  const hw = width * 0.5;
  // Strictly <= 3% of tire radius (0.028 * radius) to eliminate cogwheel gear teeth
  const lugH = radius * 0.028;
  const rCarcass = radius - lugH;
  const rChamfer = rCarcass - radius * 0.032;
  const rSidewall = rCarcass - radius * 0.125;
  const rRim = Math.min(0.215, radius * 0.52);
  const rBead = rRim + 0.004;
  const rLipIn = rRim - 0.012;

  // 1. 24-Segment Mud-Terrain Tire Carcass with Chamfered Shoulders & Rounded Sidewall
  const tireProf: [number, number][] = [
    [rCarcass, hw * 0.72],
    [rChamfer, hw * 0.90],
    [rSidewall, hw * 1.0],
    [rBead, hw * 0.88],
    [rLipIn, hw * 0.84],
    [rLipIn, -hw * 0.84],
    [rBead, -hw * 0.88],
    [rSidewall, -hw * 1.0],
    [rChamfer, -hw * 0.90],
    [rCarcass, -hw * 0.72],
  ];
  const tireCarcass = buildRevolvedClosedMesh(
    `${name}_Carcass`,
    scene,
    tireProf,
    radialSegs,
    mats.rubber,
    wheelSpin,
  );
  tireCarcass.material = mats.rubber;

  // Low, wide, staggered mud-terrain tread lugs (<= 3% of radius)
  const lugParts: Mesh[] = [];
  const lugLen = ((2 * Math.PI * rCarcass) / treadLugs) * 0.62;
  const lugDepth = lugH + 0.004;
  const rLugMid = radius - lugDepth * 0.5;
  const halfStep = Math.PI / treadLugs;
  for (let i = 0; i < treadLugs; i++) {
    const a = (2 * Math.PI * i) / treadLugs;
    const latSign = i % 2 === 0 ? 1 : -1;
    for (const [xC, xW, aOff] of [
      [latSign * hw * 0.50, hw * 0.54, 0],
      [-latSign * hw * 0.24, hw * 0.50, halfStep],
    ] as const) {
      const aa = a + aOff;
      const lug = createBoxPart(
        `${name}_Lug_${i}_${xC}`,
        scene,
        [xC, rLugMid * Math.cos(aa), rLugMid * Math.sin(aa)],
        [xW, lugDepth, lugLen],
        [-aa, 0, 0],
      );
      lugParts.push(lug);
    }
  }
  mergeInto(`${name}_MudTire`, lugParts, mats.rubber, wheelSpin, scene);

  // 2. Hollow Open Inner Wheel Barrel + Recessed Center Medallion / Brake Rotor Hat
  const rBarOut = rRim - 0.002;
  const rBarIn = rRim - 0.018;
  const xBarOut = sign * hw * 0.68;
  const xBarIn = -sign * hw * 0.74;
  const barProfRaw: [number, number][] = [
    [rBarOut, xBarOut],
    [rBarIn, xBarOut],
    [rBarIn, xBarIn],
    [rBarOut, xBarIn],
  ];
  const barProf = isLeft ? barProfRaw : [...barProfRaw].reverse();
  buildRevolvedClosedMesh(`${name}_WheelBarrel`, scene, barProf, 24, mats.wheelDark, wheelSpin);

  const xHub = sign * (hw * 0.32);
  const darkAccParts: Mesh[] = [];
  const medallion = MeshBuilder.CreateCylinder(
    `${name}_CenterMedallion`,
    { diameterTop: rRim * 0.27, diameterBottom: rRim * 0.29, height: 0.016, tessellation: 12 },
    scene,
  );
  medallion.rotation.z = sign * -Math.PI * 0.5;
  medallion.position.x = xHub + sign * 0.028;
  darkAccParts.push(medallion);

  if (includeRotor) {
    const xRotor = sign * (hw * 0.08);
    const rRotor = rRim * 0.79;
    const hat = MeshBuilder.CreateCylinder(
      `${name}_RotorHat`,
      { diameterTop: rRotor * 0.92, diameterBottom: rRotor * 0.96, height: 0.025, tessellation: 16 },
      scene,
    );
    hat.rotation.z = sign * -Math.PI * 0.5;
    hat.position.x = xRotor;
    darkAccParts.push(hat);
  }
  mergeInto(`${name}_WheelDish`, darkAccParts, mats.wheelDark, wheelSpin, scene);

  // 3. Detailed Outer Beadlock Ring + Concave 6-Spoke Metallic Graphite Star + Recessed Center Hub
  const rOuter = rRim + 0.011;
  const rClamp = rRim - 0.008;
  const rInner = rRim - 0.036;
  const xLip = sign * (hw * 0.88);
  const xFace = sign * (hw * 0.85);
  const xStep = sign * (hw * 0.76);
  const xBack = sign * (hw * 0.62);
  const ringProfRaw: [number, number][] = [
    [rOuter, xLip],
    [rClamp, xFace],
    [rClamp, xStep],
    [rInner, xStep],
    [rInner, xBack],
    [rOuter, xBack],
  ];
  const ringProf = isLeft ? ringProfRaw : [...ringProfRaw].reverse();
  buildRevolvedClosedMesh(`${name}_BeadlockRing`, scene, ringProf, 24, mats.wheelAlloy, wheelSpin);

  const rimParts: Mesh[] = [];
  const xRimAttach = sign * (hw * 0.73);
  const rHubAttach = rRim * 0.24;
  const rRimAttach = rInner + 0.008;
  for (let s = 0; s < 6; s++) {
    const ang = (2 * Math.PI * s) / 6;
    rimParts.push(
      createConcaveSpokeMesh(
        `${name}_Spk_${s}`,
        scene,
        ang,
        xHub,
        rHubAttach,
        xRimAttach,
        rRimAttach,
        0.015,
        0.023,
        0.012,
        0.018,
      ),
    );
  }
  const hubCap = MeshBuilder.CreateCylinder(
    `${name}_Cap`,
    { diameterTop: rRim * 0.48, diameterBottom: rRim * 0.62, height: 0.044, tessellation: 12 },
    scene,
  );
  hubCap.rotation.z = sign * -Math.PI * 0.5;
  hubCap.position.x = xHub + sign * 0.008;
  rimParts.push(hubCap);
  mergeInto(`${name}_BeadlockRim`, rimParts, mats.wheelAlloy, wheelSpin, scene);

  // 4. 12 Perimeter Chrome Beadlock Bolts + 6 Center Hub Lug Nuts
  const boltParts: Mesh[] = [];
  for (let b = 0; b < 12; b++) {
    const ang = (2 * Math.PI * b) / 12;
    const stud = MeshBuilder.CreateCylinder(
      `${name}_Bolt_${b}`,
      { diameterTop: 0.014, diameterBottom: 0.018, height: 0.014, tessellation: 6 },
      scene,
    );
    stud.rotation.z = sign * -Math.PI * 0.5;
    stud.position.set(
      xFace + sign * 0.005,
      (rRim - 0.016) * Math.cos(ang),
      (rRim - 0.016) * Math.sin(ang),
    );
    boltParts.push(stud);
  }
  for (let b = 0; b < 6; b++) {
    const ang = (2 * Math.PI * (b + 0.5)) / 6;
    const lug = MeshBuilder.CreateCylinder(
      `${name}_LugNut_${b}`,
      { diameterTop: 0.012, diameterBottom: 0.016, height: 0.014, tessellation: 6 },
      scene,
    );
    lug.rotation.z = sign * -Math.PI * 0.5;
    lug.position.set(
      xHub + sign * 0.025,
      rRim * 0.20 * Math.cos(ang),
      rRim * 0.20 * Math.sin(ang),
    );
    boltParts.push(lug);
  }
  mergeInto(`${name}_BeadlockBolts`, boltParts, mats.chrome, wheelSpin, scene);

  // 5. Visible Metallic Brake Rotor behind open 6-spoke cutouts
  if (includeRotor) {
    const rRotor = rRim * 0.79;
    const rotor = MeshBuilder.CreateCylinder(
      `${name}_BrakeRotor`,
      { diameter: rRotor * 2, height: 0.018, tessellation: 16 },
      scene,
    );
    rotor.rotation.z = Math.PI * 0.5;
    rotor.position.x = sign * (hw * 0.08);
    finalizePart(rotor, mats.brakeRotor, wheelSpin);
  }

  return wheelSpin;
}

export function createProceduralBajaBuggyRoot(scene: Scene, prefix: string): TransformNode {
  const root = new TransformNode(`${prefix}BajaBuggy_Root`, scene);

  const mats = {
    paint: makeMat(`${prefix}CarPaint_BajaPetrolBlue`, scene, '#337ea3', 0.44, 0.24, {
      backFaceCulling: false,
    }),
    cageMetal: makeMat(`${prefix}RollCage_MetallicGray`, scene, '#23272e', 0.52, 0.44),
    skidAlu: makeMat(`${prefix}SkidPlate_BrushedSteel`, scene, '#9ca3af', 0.78, 0.36),
    trimDark: makeMat(`${prefix}Trim_DarkCharcoal`, scene, '#16181c', 0.16, 0.54),
    interior: makeMat(`${prefix}Interior_DarkGray`, scene, '#23272e', 0.08, 0.68),
    seatBolster: makeMat(`${prefix}Seat_CharcoalFabric`, scene, '#1a1d23', 0.02, 0.82),
    chassis: makeMat(`${prefix}Chassis_OffRoadSteel`, scene, '#2e333a', 0.65, 0.48),
    castAlu: makeMat(`${prefix}Engine_CastAluminum`, scene, '#b4bcc8', 0.82, 0.30),
    valveCover: makeMat(`${prefix}Engine_GunmetalCovers`, scene, '#454c57', 0.55, 0.42),
    exhaustSteel: makeMat(`${prefix}Exhaust_HeatSteel`, scene, '#b8ab9e', 0.88, 0.34),
    glass: makeMat(`${prefix}Windshield_Tint`, scene, '#162230', 0.08, 0.14, {
      alpha: 0.52,
      backFaceCulling: false,
    }),
    rubber: makeMat(`${prefix}Tire_MudRubber`, scene, '#16181c', 0.02, 0.88),
    wheelAlloy: makeMat(`${prefix}Wheel_BeadlockAlloy`, scene, '#5c636e', 0.80, 0.30),
    wheelDark: makeMat(`${prefix}Wheel_DarkPocket`, scene, '#1c2026', 0.45, 0.44),
    chrome: makeMat(`${prefix}Chrome_BeadlockBolts`, scene, '#e5e7eb', 0.96, 0.14),
    coilSpring: makeMat(`${prefix}Suspension_CoilSpring`, scene, '#3b82f6', 0.45, 0.34),
    brakeRotor: makeMat(`${prefix}Brake_RotorSteel`, scene, '#94a3b8', 0.85, 0.38),
    caliperRed: makeMat(`${prefix}Brake_CaliperRed`, scene, '#dc2626', 0.36, 0.34),
    headlightLamp: makeMat(`${prefix}Lamp_Headlight`, scene, '#fff4dc', 0.06, 0.12, {
      emissiveHex: '#ffecc7',
      emissiveIntensity: 1.5,
    }),
    taillightLamp: makeMat(`${prefix}Lamp_Taillight`, scene, '#3a0402', 0.04, 0.18, {
      emissiveHex: '#cc2900',
      emissiveIntensity: 1.2,
    }),
  };

  // -------------------------------------------------------------------------
  // 1. BodyShell: Continuous Symmetrical Sculpted Shell + Chamfered Fenders
  //    (eliminating overlapping 90-degree boxes)
  // -------------------------------------------------------------------------
  const bodyGroup = new TransformNode(`${prefix}BodyShell`, scene);
  bodyGroup.parent = root;

  // Lightweight symmetric mesh collector (Blender-style (x, y_fwd_neg, z_up) -> Babylon (x, z_up, -y_fwd_neg))
  class SymSculptBuilder {
    public pos: number[] = [];
    public idx: number[] = [];
    private cache = new Map<string, number>();

    public addPoint(x: number, yBl: number, zUp: number): [number, number] {
      const bz = -yBl;
      const by = zUp;
      const keyPos = `${x.toFixed(4)},${by.toFixed(4)},${bz.toFixed(4)}`;
      let iPos = this.cache.get(keyPos);
      if (iPos === undefined) {
        iPos = this.pos.length / 3;
        this.pos.push(x, by, bz);
        this.cache.set(keyPos, iPos);
      }
      if (Math.abs(x) < 1e-4) {
        return [iPos, iPos];
      }
      const xm = -x;
      const keyNeg = `${xm.toFixed(4)},${by.toFixed(4)},${bz.toFixed(4)}`;
      let iNeg = this.cache.get(keyNeg);
      if (iNeg === undefined) {
        iNeg = this.pos.length / 3;
        this.pos.push(xm, by, bz);
        this.cache.set(keyNeg, iNeg);
      }
      return [iPos, iNeg];
    }

    public addQuad(a: [number, number], b: [number, number], c: [number, number], d: [number, number]): void {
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

    public addTri(a: [number, number], b: [number, number], c: [number, number]): void {
      if (a[0] !== b[0] && b[0] !== c[0] && c[0] !== a[0]) {
        this.idx.push(a[0], b[0], c[0]);
      }
      if (a[1] !== b[1] && b[1] !== c[1] && c[1] !== a[1]) {
        this.idx.push(a[1], c[1], b[1]);
      }
    }

    public buildMesh(name: string, mat: PBRMaterial): Mesh {
      const normals: number[] = [];
      VertexData.ComputeNormals(this.pos, this.idx, normals, { useRightHandedSystem: true });
      const mesh = new Mesh(name, scene);
      const vd = new VertexData();
      vd.positions = this.pos;
      vd.normals = normals;
      vd.indices = this.idx;
      vd.applyToMesh(mesh, false);
      return finalizePart(mesh, mat, bodyGroup);
    }
  }

  const paintSculpt = new SymSculptBuilder();
  const trimSculpt = new SymSculptBuilder();
  const intSculpt = new SymSculptBuilder();

  type VPair = [number, number];
  // Station tuple: [yBl, x_sh, z_top, x_waist, z_waist, x_bot, z_bot, x_in, z_in]
  const hullStations: ReadonlyArray<readonly [number, number, number, number, number, number, number, number, number]> = [
    [-1.90, 0.44, 0.875, 0.46, 0.720, 0.42, 0.560, 0.34, 0.580],
    [-1.80, 0.47, 0.895, 0.50, 0.730, 0.46, 0.560, 0.38, 0.580],
    [-1.64, 0.51, 0.935, 0.54, 0.820, 0.51, 0.740, 0.43, 0.680],
    [-1.46, 0.54, 0.980, 0.56, 0.910, 0.53, 0.920, 0.45, 0.820],
    [-1.18, 0.56, 1.025, 0.58, 0.940, 0.55, 0.930, 0.47, 0.830],
    [-0.92, 0.59, 1.060, 0.61, 0.840, 0.56, 0.740, 0.50, 0.660],
    [-0.74, 0.62, 1.080, 0.67, 0.680, 0.56, 0.450, 0.52, 0.460],
    [-0.64, 0.64, 1.070, 0.72, 0.640, 0.59, 0.410, 0.57, 0.430],
    [-0.46, 0.72, 0.730, 0.80, 0.570, 0.65, 0.390, 0.63, 0.420],
    [-0.16, 0.73, 0.710, 0.82, 0.560, 0.66, 0.390, 0.64, 0.420],
    [0.18, 0.73, 0.740, 0.81, 0.580, 0.66, 0.400, 0.64, 0.430],
    [0.44, 0.68, 0.950, 0.79, 0.680, 0.63, 0.420, 0.60, 0.450],
    [0.64, 0.64, 1.120, 0.74, 0.780, 0.59, 0.450, 0.57, 0.470],
    [0.76, 0.63, 1.110, 0.70, 0.740, 0.58, 0.560, 0.56, 0.580],
    [0.94, 0.62, 1.090, 0.66, 0.860, 0.57, 0.820, 0.55, 0.780],
    [1.18, 0.61, 1.060, 0.64, 0.960, 0.56, 0.950, 0.54, 0.850],
    [1.46, 0.60, 1.030, 0.63, 0.950, 0.55, 0.940, 0.53, 0.840],
    [1.70, 0.59, 0.990, 0.63, 0.840, 0.55, 0.760, 0.53, 0.720],
    [1.86, 0.58, 0.960, 0.64, 0.760, 0.56, 0.660, 0.54, 0.680],
    [1.95, 0.56, 0.940, 0.63, 0.760, 0.56, 0.680, 0.52, 0.700],
  ];

  const hullRings: VPair[][] = [];
  const hullIntRings: VPair[][] = [];
  for (const [yy, xSh, zTop, xW, zW, xB, zB, xIn, zIn] of hullStations) {
    const zLipIn = Math.max(zIn + 0.03, zTop - 0.028);
    hullRings.push([
      paintSculpt.addPoint(xIn, yy, zIn),
      paintSculpt.addPoint(xIn + 0.02, yy, zLipIn),
      paintSculpt.addPoint(xSh, yy, zTop),
      paintSculpt.addPoint(xW, yy, zW),
      paintSculpt.addPoint(xB, yy, zB),
    ]);
    hullIntRings.push([
      intSculpt.addPoint(xIn, yy, zIn),
      intSculpt.addPoint(xIn + 0.02, yy, zLipIn),
    ]);
  }

  for (let i = 0; i < hullRings.length - 1; i++) {
    const r0 = hullRings[i];
    const r1 = hullRings[i + 1];
    for (let j = 0; j < 5; j++) {
      const jn = (j + 1) % 5;
      if (j === 0 && i >= 6 && i <= 18) {
        intSculpt.addQuad(hullIntRings[i][0], hullIntRings[i][1], hullIntRings[i + 1][1], hullIntRings[i + 1][0]);
      } else {
        paintSculpt.addQuad(r0[j], r0[jn], r1[jn], r1[j]);
      }
    }
  }
  const tailR = hullRings[hullRings.length - 1];
  paintSculpt.addQuad(tailR[0], tailR[1], tailR[2], tailR[3]);
  paintSculpt.addTri(tailR[0], tailR[3], tailR[4]);

  // Continuous sloped hood stitched directly into hullRings[0..7] shoulder vertices
  const hoodCenterZ = (yy: number) => 0.895 + 0.23 * smoothstep(-1.90, -0.64, yy);
  const hoodRows: [VPair, VPair, VPair][] = [];
  for (let i = 0; i < 8; i++) {
    const yy = hullStations[i][0];
    const tY = smoothstep(-1.90, -0.64, yy);
    const zc = hoodCenterZ(yy);
    const xDome = 0.14 + 0.05 * tY;
    hoodRows.push([
      paintSculpt.addPoint(0, yy, zc),
      paintSculpt.addPoint(xDome, yy, zc - 0.012),
      hullRings[i][2],
    ]);
  }
  for (let i = 0; i < hoodRows.length - 1; i++) {
    for (let j = 0; j < 2; j++) {
      paintSculpt.addQuad(hoodRows[i][j], hoodRows[i][j + 1], hoodRows[i + 1][j + 1], hoodRows[i + 1][j]);
    }
  }
  const cowlC = paintSculpt.addPoint(0, -0.57, hoodCenterZ(-0.64) - 0.022);
  const cowlD = paintSculpt.addPoint(0.22, -0.57, hoodCenterZ(-0.64) - 0.028);
  paintSculpt.addQuad(hoodRows[7][0], hoodRows[7][1], cowlD, cowlC);
  paintSculpt.addQuad(hoodRows[7][1], hoodRows[7][2], hullRings[7][1], cowlD);

  // Continuous nose fascia with trapezoidal grille cutout (x=±0.285 top -> ±0.220 bottom)
  const vBrowC = paintSculpt.addPoint(0, -1.925, 0.855);
  const vBrowD = paintSculpt.addPoint(0.285, -1.918, 0.842);
  const vBrowO = paintSculpt.addPoint(0.44, -1.905, 0.835);
  const vChinC = paintSculpt.addPoint(0, -1.875, 0.560);
  const vChinG = paintSculpt.addPoint(0.220, -1.884, 0.612);
  const vChinBotG = paintSculpt.addPoint(0.220, -1.860, 0.540);
  paintSculpt.addQuad(hoodRows[0][0], vBrowC, vBrowD, hoodRows[0][1]);
  paintSculpt.addQuad(hoodRows[0][1], vBrowD, vBrowO, hoodRows[0][2]);
  paintSculpt.addQuad(vBrowD, vChinG, hullRings[0][3], vBrowO);
  paintSculpt.addTri(vChinG, hullRings[0][4], hullRings[0][3]);
  paintSculpt.addQuad(vChinC, vChinBotG, hullRings[0][4], vChinG);

  const gTopC = trimSculpt.addPoint(0, -1.925, 0.855);
  const gTopO = trimSculpt.addPoint(0.285, -1.918, 0.842);
  const gBotO = trimSculpt.addPoint(0.220, -1.884, 0.612);
  const gBotC = trimSculpt.addPoint(0, -1.875, 0.560);
  const gRecTC = trimSculpt.addPoint(0, -1.898, 0.840);
  const gRecTO = trimSculpt.addPoint(0.280, -1.892, 0.834);
  const gRecBO = trimSculpt.addPoint(0.216, -1.862, 0.612);
  const gRecBC = trimSculpt.addPoint(0, -1.860, 0.606);
  trimSculpt.addQuad(gTopC, gRecTC, gRecTO, gTopO);
  trimSculpt.addQuad(gTopO, gRecTO, gRecBO, gBotO);
  trimSculpt.addQuad(gBotO, gRecBO, gRecBC, gBotC);
  trimSculpt.addQuad(gRecTC, gRecBC, gRecBO, gRecTO);

  // Extruded chamfered front & rear flared fenders anchored directly to hull shoulder
  const buildChamferedFender = (
    stationIndices: readonly number[],
    flareWidths: readonly number[],
    zCrests: readonly number[],
    zArchLows: readonly number[],
    zArchCeils: readonly number[],
  ) => {
    const fRings: VPair[][] = [];
    for (let k = 0; k < stationIndices.length; k++) {
      const st = hullStations[stationIndices[k]];
      const yy = st[0];
      const xSh = st[1];
      const xB = st[5];
      const fw = flareWidths[k];
      const zc = zCrests[k];
      const zlo = zArchLows[k];
      const zce = zArchCeils[k];
      fRings.push([
        hullRings[stationIndices[k]][2],
        paintSculpt.addPoint(xSh + fw * 0.42, yy, zc),
        paintSculpt.addPoint(xSh + fw * 0.88, yy, zc - 0.015),
        paintSculpt.addPoint(xSh + fw, yy, Math.max(zlo + 0.045, zc - 0.085)),
        paintSculpt.addPoint(xSh + fw - 0.025, yy, zlo),
        paintSculpt.addPoint(xSh + fw - 0.068, yy, zlo - 0.016),
        paintSculpt.addPoint(xB + 0.015, yy, zce),
      ]);
    }
    for (let k = 0; k < fRings.length - 1; k++) {
      const r0 = fRings[k];
      const r1 = fRings[k + 1];
      for (let j = 0; j < 6; j++) {
        paintSculpt.addQuad(r0[j], r0[j + 1], r1[j + 1], r1[j]);
      }
      const st0 = hullStations[stationIndices[k]];
      const st1 = hullStations[stationIndices[k + 1]];
      trimSculpt.addQuad(
        trimSculpt.addPoint(st0[1], st0[0], st0[2]),
        trimSculpt.addPoint(st0[5] + 0.015, st0[0], zArchCeils[k]),
        trimSculpt.addPoint(st1[5] + 0.015, st1[0], zArchCeils[k + 1]),
        trimSculpt.addPoint(st1[1], st1[0], st1[2]),
      );
    }
    const rS = fRings[0];
    paintSculpt.addQuad(rS[0], rS[6], rS[2], rS[1]);
    paintSculpt.addQuad(rS[6], rS[4], rS[3], rS[2]);
    paintSculpt.addTri(rS[6], rS[5], rS[4]);
    const rE = fRings[fRings.length - 1];
    paintSculpt.addQuad(rE[0], rE[1], rE[2], rE[6]);
    paintSculpt.addQuad(rE[6], rE[2], rE[3], rE[4]);
    paintSculpt.addTri(rE[6], rE[4], rE[5]);
  };

  buildChamferedFender(
    [1, 2, 3, 4, 5, 6],
    [0.17, 0.38, 0.44, 0.43, 0.36, 0.15],
    [0.900, 0.960, 1.020, 1.050, 1.070, 1.080],
    [0.630, 0.855, 0.945, 0.955, 0.875, 0.620],
    [0.655, 0.880, 0.975, 0.985, 0.905, 0.650],
  );
  buildChamferedFender(
    [13, 14, 15, 16, 17, 18],
    [0.16, 0.37, 0.43, 0.43, 0.35, 0.14],
    [1.110, 1.100, 1.080, 1.050, 1.010, 0.970],
    [0.680, 0.875, 0.975, 0.965, 0.855, 0.700],
    [0.700, 0.900, 1.000, 0.990, 0.880, 0.720],
  );

  // Integrated roof, slim flush A-pillars & swept C-pillar sail panels
  const roofRowsSpec: ReadonlyArray<readonly [number, number, number, number]> = [
    [-0.16, 0.56, 1.555, 1.525],
    [0.20, 0.58, 1.575, 1.540],
    [0.56, 0.56, 1.555, 1.525],
  ];
  const roofUs = [0, 0.5, 1.0];
  const rTop: VPair[][] = [];
  const rBot: VPair[][] = [];
  const rBotInt: VPair[][] = [];
  for (const [yy, xHalf, zc, ze] of roofRowsSpec) {
    const rt: VPair[] = [];
    const rb: VPair[] = [];
    const rbi: VPair[] = [];
    for (const u of roofUs) {
      const zz = zc - (zc - ze) * (u * u);
      rt.push(paintSculpt.addPoint(u * xHalf, yy, zz));
      rb.push(paintSculpt.addPoint(u * xHalf, yy, zz - 0.030));
      rbi.push(intSculpt.addPoint(u * xHalf, yy, zz - 0.031));
    }
    rTop.push(rt);
    rBot.push(rb);
    rBotInt.push(rbi);
  }
  for (let i = 0; i < rTop.length - 1; i++) {
    for (let j = 0; j < roofUs.length - 1; j++) {
      paintSculpt.addQuad(rTop[i][j], rTop[i][j + 1], rTop[i + 1][j + 1], rTop[i + 1][j]);
      intSculpt.addQuad(rBotInt[i][j], rBotInt[i + 1][j], rBotInt[i + 1][j + 1], rBotInt[i][j + 1]);
    }
  }
  for (let j = 0; j < roofUs.length - 1; j++) {
    paintSculpt.addQuad(rTop[0][j], rBot[0][j], rBot[0][j + 1], rTop[0][j + 1]);
    paintSculpt.addQuad(rTop[2][j], rTop[2][j + 1], rBot[2][j + 1], rBot[2][j]);
  }
  for (let i = 0; i < rTop.length - 1; i++) {
    paintSculpt.addQuad(rTop[i][2], rBot[i][2], rBot[i + 1][2], rTop[i + 1][2]);
  }

  // Slim chamfered A-pillars integrated smoothly into cowl shoulder & roof front corner
  const apB = [
    paintSculpt.addPoint(0.555, -0.625, 1.085),
    paintSculpt.addPoint(0.615, -0.635, 1.072),
    paintSculpt.addPoint(0.615, -0.595, 1.082),
    paintSculpt.addPoint(0.555, -0.590, 1.095),
  ];
  const apT = [
    paintSculpt.addPoint(0.505, -0.175, 1.515),
    paintSculpt.addPoint(0.560, -0.165, 1.525),
    paintSculpt.addPoint(0.560, -0.125, 1.520),
    paintSculpt.addPoint(0.505, -0.130, 1.510),
  ];
  for (let k = 0; k < 4; k++) {
    const kn = (k + 1) % 4;
    paintSculpt.addQuad(apB[k], apB[kn], apT[kn], apT[k]);
  }

  // Integrated upper side-window frame trim rail along roof edge into swept sail panel
  const winRailPts: ReadonlyArray<readonly [number, number, number]> = [
    [0.555, -0.140, 1.512],
    [0.575, 0.200, 1.525],
    [0.560, 0.540, 1.510],
  ];
  const wrOut = winRailPts.map(([x, y, z]) => paintSculpt.addPoint(x, y, z));
  const wrIn = winRailPts.map(([x, y, z]) => paintSculpt.addPoint(x - 0.032, y, z - 0.022));
  for (let k = 0; k < 2; k++) {
    paintSculpt.addQuad(wrOut[k], wrIn[k], wrIn[k + 1], wrOut[k + 1]);
  }

  // Swept B/C-pillar sail panels
  const sailPts: ReadonlyArray<readonly [number, number, number]> = [
    [0.575, 0.42, 1.530],
    [0.560, 0.56, 1.525],
    [0.620, 1.02, 1.105],
    [0.705, 0.98, 1.085],
    [0.715, 0.58, 1.090],
    [0.655, 0.36, 1.240],
  ];
  const svOut = sailPts.map(([x, y, z]) => paintSculpt.addPoint(x, y, z));
  const svIn = sailPts.map(([x, y, z]) => paintSculpt.addPoint(x - 0.036, y, z));
  for (let k = 1; k < svOut.length - 1; k++) {
    paintSculpt.addTri(svOut[0], svOut[k + 1], svOut[k]);
    paintSculpt.addTri(svIn[0], svIn[k], svIn[k + 1]);
  }
  for (let k = 0; k < svOut.length; k++) {
    const kn = (k + 1) % svOut.length;
    paintSculpt.addQuad(svOut[k], svOut[kn], svIn[kn], svIn[k]);
  }

  paintSculpt.buildMesh(`${prefix}CarBody_Main`, mats.paint);
  intSculpt.buildMesh(`${prefix}CarBody_InteriorSills`, mats.interior);
  trimSculpt.buildMesh(`${prefix}CarBody_WheelWellLiners`, mats.trimDark);

  // Trapezoidal Front Grille Frame, Graduated Louvers & Rear Taillight Housings
  const trimParts: Mesh[] = [];
  for (const [gy, gw, gz] of [
    [0.805, 0.53, 1.908],
    [0.755, 0.495, 1.900],
    [0.705, 0.46, 1.892],
    [0.655, 0.425, 1.884],
  ] as const) {
    trimParts.push(createBoxPart(`${prefix}GrilleSlat_${gy}`, scene, [0, gy, gz], [gw, 0.013, 0.016]));
  }
  trimParts.push(createBoxPart(`${prefix}GrilleCenterRib`, scene, [0, 0.726, 1.892], [0.018, 0.215, 0.02], [-0.153, 0, 0]));
  addPolylineTubes(
    trimParts,
    `${prefix}GrilleTrapFrame`,
    scene,
    [
      [-0.285, 0.838, 1.916],
      [0.285, 0.838, 1.916],
      [0.220, 0.614, 1.884],
      [-0.220, 0.614, 1.884],
      [-0.285, 0.838, 1.916],
    ],
    0.012,
    4,
  );
  for (const sign of [1, -1] as const) {
    trimParts.push(createBoxPart(`${prefix}TailHousing_${sign}`, scene, [sign * 0.578, 0.815, -1.956], [0.078, 0.148, 0.024]));
    const bez = MeshBuilder.CreateCylinder(
      `${prefix}HLBezel_${sign}`,
      { diameterTop: 0.14, diameterBottom: 0.144, height: 0.036, tessellation: 22 },
      scene,
    );
    bez.rotation.x = Math.PI * 0.5 - 0.153;
    bez.position.set(sign * 0.368, 0.750, 1.904);
    trimParts.push(bez);

    // Smoked optical backing disc inside the chrome headlight bezel
    const bowl = MeshBuilder.CreateCylinder(
      `${prefix}HLBowl_${sign}`,
      { diameterTop: 0.106, diameterBottom: 0.108, height: 0.012, tessellation: 22 },
      scene,
    );
    bowl.rotation.x = Math.PI * 0.5 - 0.153;
    bowl.position.set(sign * 0.368, 0.750, 1.918);
    trimParts.push(bowl);

    // Auxiliary rally spotlight dark bucket mounted on the front bullbar stinger crossbar
    const rallyPod = MeshBuilder.CreateCylinder(
      `${prefix}RallyPod_${sign}`,
      { diameterTop: 0.096, diameterBottom: 0.072, height: 0.056, tessellation: 18 },
      scene,
    );
    rallyPod.rotation.x = Math.PI * 0.5;
    rallyPod.position.set(sign * 0.135, 0.858, 2.025);
    trimParts.push(rallyPod);
  }
  mergeInto(`${prefix}FrontGrille_And_Housings`, trimParts, mats.trimDark, bodyGroup, scene);

  // Chrome Outer Round Headlight Ring Bezels + Auxiliary Rally Pod Chrome Rings
  for (const sign of [1, -1] as const) {
    const ringPivot = new TransformNode(`${prefix}HLChromeRing_${sign}`, scene);
    ringPivot.parent = bodyGroup;
    ringPivot.position.set(sign * 0.368, 0.750, 1.912);
    ringPivot.rotation.x = -0.153;
    const chromeRing = buildRevolvedClosedMesh(
      `${prefix}HLChromeMesh_${sign}`,
      scene,
      [
        [0.069, 0.016],
        [0.052, 0.016],
        [0.052, -0.006],
        [0.069, -0.006],
      ],
      22,
      mats.chrome,
      ringPivot,
    );
    // Revolved mesh axis is local +X; rotate -90deg around Y so +X aligns with +Z forward
    chromeRing.rotation.y = -Math.PI * 0.5;

    const rallyChromePivot = new TransformNode(`${prefix}RallyChromePivot_${sign}`, scene);
    rallyChromePivot.parent = bodyGroup;
    rallyChromePivot.position.set(sign * 0.135, 0.858, 2.046);
    const rallyChrome = buildRevolvedClosedMesh(
      `${prefix}RallyChromeRing_${sign}`,
      scene,
      [
        [0.050, 0.010],
        [0.039, 0.010],
        [0.039, -0.004],
        [0.050, -0.004],
      ],
      18,
      mats.chrome,
      rallyChromePivot,
    );
    rallyChrome.rotation.y = -Math.PI * 0.5;
  }

  // Embedded Round Front HeadlightLamps (Glowing LED Halo Ring + Central Projector Lens) + Bullbar Rally Lamps
  const hlParts: Mesh[] = [];
  for (const sign of [1, -1] as const) {
    const haloPivot = new TransformNode(`${prefix}HLHaloPivot_${sign}`, scene);
    haloPivot.parent = bodyGroup;
    haloPivot.position.set(sign * 0.368, 0.750, 1.925);
    haloPivot.rotation.x = -0.153;
    const haloRing = buildRevolvedClosedMesh(
      `${prefix}HLHaloRing_${sign}`,
      scene,
      [
        [0.050, 0.007],
        [0.038, 0.007],
        [0.038, -0.005],
        [0.050, -0.005],
      ],
      22,
      mats.headlightLamp,
      haloPivot,
    );
    haloRing.rotation.y = -Math.PI * 0.5;

    const shroudCollar = buildRevolvedClosedMesh(
      `${prefix}HLShroudCollar_${sign}`,
      scene,
      [
        [0.031, 0.008],
        [0.025, 0.008],
        [0.025, -0.004],
        [0.031, -0.004],
      ],
      22,
      mats.castAlu,
      haloPivot,
    );
    shroudCollar.rotation.y = -Math.PI * 0.5;

    const lens = MeshBuilder.CreateCylinder(
      `${prefix}HLLens_${sign}`,
      { diameterTop: 0.044, diameterBottom: 0.052, height: 0.016, tessellation: 22 },
      scene,
    );
    lens.rotation.x = Math.PI * 0.5 - 0.153;
    lens.position.set(sign * 0.368, 0.750, 1.926);
    hlParts.push(lens);

    const rallyLens = MeshBuilder.CreateCylinder(
      `${prefix}RallyLens_${sign}`,
      { diameterTop: 0.068, diameterBottom: 0.078, height: 0.012, tessellation: 18 },
      scene,
    );
    rallyLens.rotation.x = Math.PI * 0.5;
    rallyLens.position.set(sign * 0.135, 0.858, 2.049);
    hlParts.push(rallyLens);
  }
  mergeInto(`${prefix}HeadlightLamps`, hlParts, mats.headlightLamp, bodyGroup, scene);

  // Vertical Rectangular Emissive Red TaillightLamps at rear body outer corners
  const tlParts: Mesh[] = [];
  for (const sign of [1, -1] as const) {
    tlParts.push(createBoxPart(`${prefix}TLLens_${sign}`, scene, [sign * 0.578, 0.815, -1.968], [0.060, 0.126, 0.018]));
  }
  mergeInto(`${prefix}TaillightLamps`, tlParts, mats.taillightLamp, bodyGroup, scene);

  // Thin Semi-Transparent Sloped Front Windshield (aligned cleanly between A-pillars, side windows open!)
  const wsSculpt = new SymSculptBuilder();
  const wsBotC = wsSculpt.addPoint(0, -0.635, 1.112);
  const wsBotS = wsSculpt.addPoint(0.555, -0.615, 1.092);
  const wsTopC = wsSculpt.addPoint(0, -0.182, 1.536);
  const wsTopS = wsSculpt.addPoint(0.505, -0.165, 1.518);
  wsSculpt.addQuad(wsBotC, wsBotS, wsTopS, wsTopC);
  wsSculpt.buildMesh(`${prefix}Windshield_Glass`, mats.glass);

  // Aligned Front Tubular Bullbar Bumper (framing trapezoid grille, clear of headlights) & Brushed Skid Plate
  const bumpParts: Mesh[] = [];
  addPolylineTubes(
    bumpParts,
    `${prefix}BumperMain`,
    scene,
    [
      [-0.74, 0.610, 1.80],
      [-0.46, 0.585, 2.02],
      [0.0, 0.575, 2.06],
      [0.46, 0.585, 2.02],
      [0.74, 0.610, 1.80],
    ],
    0.03,
    6,
  );
  addPolylineTubes(
    bumpParts,
    `${prefix}BullbarStinger`,
    scene,
    [
      [-0.33, 0.585, 2.01],
      [-0.24, 0.815, 2.04],
      [0.24, 0.815, 2.04],
      [0.33, 0.585, 2.01],
    ],
    0.025,
    6,
  );
  for (const sign of [1, -1] as const) {
    bumpParts.push(createTubeSegment(`${prefix}BullbarStrut_${sign}`, scene, [sign * 0.24, 0.80, 2.03], [sign * 0.27, 0.85, 1.89], 0.02, 6));
    bumpParts.push(createTubeSegment(`${prefix}BullbarLow_${sign}`, scene, [sign * 0.34, 0.585, 2.01], [sign * 0.34, 0.47, 1.68], 0.024, 6));
  }
  mergeInto(`${prefix}Front_TubularBumper`, bumpParts, mats.cageMetal, bodyGroup, scene);

  const skidSculpt = new SymSculptBuilder();
  const skR0 = skidSculpt.addPoint(0, -1.42, 0.36);
  const skR1 = skidSculpt.addPoint(0.34, -1.42, 0.36);
  const skF0 = skidSculpt.addPoint(0, -2.035, 0.578);
  const skF1 = skidSculpt.addPoint(0.29, -2.035, 0.578);
  const skR0b = skidSculpt.addPoint(0, -1.42, 0.334);
  const skR1b = skidSculpt.addPoint(0.34, -1.42, 0.334);
  const skF0b = skidSculpt.addPoint(0, -2.035, 0.552);
  const skF1b = skidSculpt.addPoint(0.29, -2.035, 0.552);
  skidSculpt.addQuad(skR0, skR1, skF1, skF0);
  skidSculpt.addQuad(skR0b, skF0b, skF1b, skR1b);
  skidSculpt.addQuad(skR1, skR1b, skF1b, skF1);
  skidSculpt.addQuad(skF0, skF1, skF1b, skF0b);
  skidSculpt.addQuad(skR0, skR0b, skR1b, skR1);
  skidSculpt.buildMesh(`${prefix}Front_SkidPlate`, mats.skidAlu);

  // -------------------------------------------------------------------------
  // 2. RollCageGroup: Santo Antônio Tubular Frame + Angled Rear Spare Wheel
  // -------------------------------------------------------------------------
  const cageGroup = new TransformNode(`${prefix}RollCageGroup`, scene);
  cageGroup.parent = root;

  const cageParts: Mesh[] = [];
  // B-Pillar hoop tucked cleanly inside cabin walls & roof headliner
  addPolylineTubes(
    cageParts,
    `${prefix}BHoop`,
    scene,
    [
      [-0.56, 0.44, -0.44],
      [-0.54, 1.04, -0.45],
      [-0.48, 1.465, -0.45],
      [0.48, 1.465, -0.45],
      [0.54, 1.04, -0.45],
      [0.56, 0.44, -0.44],
    ],
    0.024,
    6,
  );
  cageParts.push(createTubeSegment(`${prefix}HarnessBar`, scene, [-0.53, 0.94, -0.45], [0.53, 0.94, -0.45], 0.021, 6));
  cageParts.push(createTubeSegment(`${prefix}BDiag`, scene, [-0.48, 1.45, -0.45], [0.53, 0.94, -0.45], 0.019, 6));

  for (const sign of [1, -1] as const) {
    // Interior A-pillar bars & roof rails strictly INSIDE windshield/A-pillars & below roof
    addPolylineTubes(
      cageParts,
      `${prefix}ARail_${sign}`,
      scene,
      [
        [sign * 0.56, 0.44, 0.52],
        [sign * 0.51, 1.02, 0.51],
        [sign * 0.44, 1.465, 0.05],
        [sign * 0.48, 1.465, -0.45],
      ],
      0.020,
      6,
    );
    // Clean interior corner gussets strictly behind glass (>=10 cm clearance)
    cageParts.push(
      createTubeSegment(
        `${prefix}WBrace_${sign}`,
        scene,
        [0.0, 1.465, 0.05],
        [sign * 0.48, 1.02, 0.49],
        0.016,
        6,
      ),
    );
    // Sloped rear fastback cage rails forming flush cradle for spare tire
    addPolylineTubes(
      cageParts,
      `${prefix}RearFastback_${sign}`,
      scene,
      [
        [sign * 0.48, 1.465, -0.45],
        [sign * 0.47, 1.145, -1.18],
        [sign * 0.46, 0.850, -1.90],
        [sign * 0.45, 0.560, -1.98],
      ],
      0.025,
      6,
    );
    cageParts.push(createTubeSegment(`${prefix}RearStrutA_${sign}`, scene, [sign * 0.52, 0.48, -0.94], [sign * 0.47, 1.145, -1.18], 0.020, 6));
    addPolylineTubes(
      cageParts,
      `${prefix}RearStrutB_${sign}`,
      scene,
      [
        [sign * 0.47, 1.145, -1.18],
        [sign * 0.52, 0.62, -1.58],
        [sign * 0.45, 0.560, -1.98],
      ],
      0.019,
      6,
    );
  }
  // Roof front header & under-roof X-bracing (no bars crossing windshield glass!)
  cageParts.push(createTubeSegment(`${prefix}RoofFrontHeader`, scene, [-0.44, 1.465, 0.05], [0.44, 1.465, 0.05], 0.020, 6));
  cageParts.push(createTubeSegment(`${prefix}RoofX1`, scene, [-0.44, 1.465, 0.05], [0.48, 1.465, -0.45], 0.017, 6));
  cageParts.push(createTubeSegment(`${prefix}RoofX2`, scene, [0.44, 1.465, 0.05], [-0.48, 1.465, -0.45], 0.017, 6));

  // Rear crossbars, upper fastback X-brace, tail bay X-brace, rear tubular bumper
  cageParts.push(createTubeSegment(`${prefix}RearMidBar`, scene, [-0.47, 1.145, -1.18], [0.47, 1.145, -1.18], 0.022, 6));
  cageParts.push(createTubeSegment(`${prefix}RearTailBar`, scene, [-0.46, 0.850, -1.90], [0.46, 0.850, -1.90], 0.023, 6));
  cageParts.push(createTubeSegment(`${prefix}FastX1`, scene, [-0.48, 1.465, -0.45], [0.47, 1.145, -1.18], 0.019, 6));
  cageParts.push(createTubeSegment(`${prefix}FastX2`, scene, [0.48, 1.465, -0.45], [-0.47, 1.145, -1.18], 0.019, 6));
  cageParts.push(createTubeSegment(`${prefix}TailBayX1`, scene, [-0.47, 1.145, -1.18], [0.46, 0.850, -1.90], 0.018, 6));
  cageParts.push(createTubeSegment(`${prefix}TailBayX2`, scene, [0.47, 1.145, -1.18], [-0.46, 0.850, -1.90], 0.018, 6));
  addPolylineTubes(
    cageParts,
    `${prefix}RearBumper`,
    scene,
    [
      [-0.56, 0.56, -1.94],
      [-0.45, 0.56, -2.00],
      [0.45, 0.56, -2.00],
      [0.56, 0.56, -1.94],
    ],
    0.026,
    6,
  );
  cageParts.push(createTubeSegment(`${prefix}RearFasciaX1`, scene, [-0.46, 0.850, -1.90], [0.45, 0.560, -1.98], 0.019, 6));
  cageParts.push(createTubeSegment(`${prefix}RearFasciaX2`, scene, [0.46, 0.850, -1.90], [-0.45, 0.560, -1.98], 0.019, 6));
  // Spare wheel retaining bracket clamping spare flush to fastback diagonal bars
  addPolylineTubes(
    cageParts,
    `${prefix}SpareMount`,
    scene,
    [
      [-0.22, 1.28, -0.86],
      [0.0, 1.41, -1.14],
      [0.22, 1.28, -0.86],
    ],
    0.017,
    5,
  );
  cageParts.push(createTubeSegment(`${prefix}SpareMountCenter`, scene, [0.0, 1.18, -1.04], [0.0, 1.42, -1.15], 0.021, 6));
  mergeInto(`${prefix}RollCage_SantoAntonio`, cageParts, mats.cageMetal, cageGroup, scene);

  // Angled Spare Wheel seated flush on rear fastback cage (below roofline!)
  const spareAnchor = new TransformNode(`${prefix}SpareWheel_Anchor`, scene);
  spareAnchor.parent = cageGroup;
  spareAnchor.position.set(0, 1.295, -1.10);
  spareAnchor.rotation.set(-Math.PI * (23.5 / 180), 0, 0);
  const spareTilt = new TransformNode(`${prefix}SpareWheel_Tilt`, scene);
  spareTilt.parent = spareAnchor;
  spareTilt.rotation.set(0, 0, Math.PI * 0.5);
  createBajaWheelNode(`${prefix}SpareWheel`, spareTilt, scene, mats, 0.36, 0.25, true, false, 24, 24);

  // -------------------------------------------------------------------------
  // 3. InteriorGroup: Open Floor Pan, Dash, Bucket Seats & Steerable Wheel
  // -------------------------------------------------------------------------
  const intGroup = new TransformNode(`${prefix}InteriorGroup`, scene);
  intGroup.parent = root;

  const intParts: Mesh[] = [];
  intParts.push(createBoxPart(`${prefix}CabFloor`, scene, [0, FLOOR_Y + 0.02, 0.08], [1.30, 0.045, 1.32]));
  intParts.push(createBoxPart(`${prefix}RearBulkhead`, scene, [0, 0.68, -0.50], [1.26, 0.56, 0.055]));
  intParts.push(createBoxPart(`${prefix}FrontFirewall`, scene, [0, 0.68, 0.68], [1.24, 0.58, 0.06]));
  intParts.push(createBoxPart(`${prefix}CenterTunnel`, scene, [0, 0.48, 0.10], [0.20, 0.16, 1.12]));
  intParts.push(createBoxPart(`${prefix}Dashboard`, scene, [0, 0.96, 0.52], [1.24, 0.18, 0.28]));
  intParts.push(createBoxPart(`${prefix}DashBinnacle`, scene, [0.34, 1.07, 0.46], [0.34, 0.09, 0.18]));
  for (const sx of [-0.34, 0.34] as const) {
    intParts.push(createBoxPart(`${prefix}SeatBase_${sx}`, scene, [sx, 0.50, 0.02], [0.42, 0.10, 0.46], [-0.10, 0, 0]));
    intParts.push(createBoxPart(`${prefix}SeatBack_${sx}`, scene, [sx, 0.80, -0.23], [0.40, 0.52, 0.10], [0.28, 0, 0]));
    intParts.push(createBoxPart(`${prefix}SeatHead_${sx}`, scene, [sx, 1.12, -0.31], [0.22, 0.16, 0.085], [0.21, 0, 0]));
  }
  mergeInto(`${prefix}Cabin_Seats_And_Dash`, intParts, mats.interior, intGroup, scene);

  const swPivot = new TransformNode(`${prefix}SteeringWheelPivot`, scene);
  swPivot.parent = intGroup;
  swPivot.position.set(0.34, 0.99, 0.34);
  swPivot.rotation.set(-Math.PI * (20 / 180), 0, 0);
  const swRim = MeshBuilder.CreateTorus(
    `${prefix}SteeringWheel_Rim`,
    { diameter: 0.33, thickness: 0.034, tessellation: 12 },
    scene,
  );
  swRim.rotation.x = Math.PI * 0.5;
  finalizePart(swRim, mats.trimDark, swPivot);

  // -------------------------------------------------------------------------
  // 4. MechanicsGroup: Chassis Frame + Exposed Rear V8 Engine + Dual Exhausts
  // -------------------------------------------------------------------------
  const mechGroup = new TransformNode(`${prefix}MechanicsGroup`, scene);
  mechGroup.parent = root;

  const chParts: Mesh[] = [];
  for (const rx of [-0.36, 0.36] as const) {
    chParts.push(createBoxPart(`${prefix}Rail_${rx}`, scene, [rx, 0.40, -0.08], [0.075, 0.095, 3.62]));
  }
  for (const [cz, cy, cw] of [
    [1.68, 0.48, 0.78],
    [1.32, 0.44, 0.88],
    [-0.68, 0.46, 1.04],
    [-1.32, 0.46, 0.92],
    [-1.88, 0.56, 0.96],
  ] as const) {
    chParts.push(createBoxPart(`${prefix}Cross_${cz}`, scene, [0, cy, cz], [cw, 0.11, 0.065]));
  }
  mergeInto(`${prefix}Chassis_Frame`, chParts, mats.chassis, mechGroup, scene);

  const engParts: Mesh[] = [];
  engParts.push(createBoxPart(`${prefix}EngineBlock`, scene, [0, 0.72, -1.30], [0.34, 0.28, 0.56]));
  engParts.push(createBoxPart(`${prefix}EngineSump`, scene, [0, 0.55, -1.30], [0.28, 0.10, 0.48]));
  for (const sign of [1, -1] as const) {
    engParts.push(createBoxPart(`${prefix}CylBank_${sign}`, scene, [sign * 0.20, 0.84, -1.30], [0.18, 0.14, 0.52], [0, 0, sign * -0.73]));
  }
  engParts.push(createBoxPart(`${prefix}Transaxle`, scene, [0, 0.67, -1.72], [0.26, 0.24, 0.30]));
  engParts.push(createBoxPart(`${prefix}TransaxleTail`, scene, [0, 0.66, -1.86], [0.18, 0.16, 0.14]));
  engParts.push(createBoxPart(`${prefix}IntakePlenum`, scene, [0, 0.94, -1.28], [0.28, 0.11, 0.42]));
  addPolylineTubes(
    engParts,
    `${prefix}Snorkel`,
    scene,
    [
      [0.12, 1.04, -1.24],
      [0.36, 1.14, -1.08],
      [0.46, 1.36, -0.86],
      [0.48, 1.56, -0.68],
    ],
    0.028,
    6,
  );
  mergeInto(`${prefix}RearEngine_BlockAndTransaxle`, engParts, mats.castAlu, mechGroup, scene);

  const vcParts: Mesh[] = [];
  for (const sign of [1, -1] as const) {
    vcParts.push(createBoxPart(`${prefix}ValveCover_${sign}`, scene, [sign * 0.26, 0.90, -1.30], [0.16, 0.075, 0.48], [0, 0, sign * -0.73]));
  }
  vcParts.push(createBoxPart(`${prefix}AirFilterTop`, scene, [0, 1.04, -1.32], [0.26, 0.095, 0.26]));
  mergeInto(`${prefix}RearEngine_ValveCovers`, vcParts, mats.valveCover, mechGroup, scene);

  const exParts: Mesh[] = [];
  for (const sign of [1, -1] as const) {
    for (const hz of [-1.10, -1.24, -1.38] as const) {
      addPolylineTubes(
        exParts,
        `${prefix}Header_${sign}_${hz}`,
        scene,
        [
          [sign * 0.26, 0.78, hz],
          [sign * 0.38, 0.68, hz - 0.04],
          [sign * 0.42, 0.64, -1.46],
        ],
        0.02,
        6,
      );
    }
    addPolylineTubes(
      exParts,
      `${prefix}Tailpipe_${sign}`,
      scene,
      [
        [sign * 0.42, 0.64, -1.46],
        [sign * 0.54, 0.655, -1.62],
        [sign * 0.56, 0.655, -2.02],
      ],
      0.03,
      8,
    );
    const muffler = MeshBuilder.CreateCylinder(
      `${prefix}Muffler_${sign}`,
      { diameter: 0.136, height: 0.34, tessellation: 10 },
      scene,
    );
    muffler.rotation.x = Math.PI * 0.5;
    muffler.position.set(sign * 0.55, 0.655, -1.76);
    exParts.push(muffler);

    const tipSleeve = MeshBuilder.CreateCylinder(
      `${prefix}TailpipeTip_${sign}`,
      { diameterTop: 0.072, diameterBottom: 0.078, height: 0.085, tessellation: 10 },
      scene,
    );
    tipSleeve.rotation.x = Math.PI * 0.5;
    tipSleeve.position.set(sign * 0.56, 0.655, -2.00);
    exParts.push(tipSleeve);
  }
  mergeInto(`${prefix}Exhaust_Headers_And_DualPipes`, exParts, mats.exhaustSteel, mechGroup, scene);

  const boreParts: Mesh[] = [];
  for (const sign of [1, -1] as const) {
    const bore = MeshBuilder.CreateCylinder(
      `${prefix}TailpipeBore_${sign}`,
      { diameter: 0.054, height: 0.016, tessellation: 10 },
      scene,
    );
    bore.rotation.x = Math.PI * 0.5;
    bore.position.set(sign * 0.56, 0.655, -2.022);
    boreParts.push(bore);
  }
  mergeInto(`${prefix}Exhaust_TipBores`, boreParts, mats.trimDark, mechGroup, scene);

  // -------------------------------------------------------------------------
  // 5. SuspensionAndWheels: Double Wishbones, Coilovers, SteerKnuckles, Mud Wheels
  // -------------------------------------------------------------------------
  const suspGroup = new TransformNode(`${prefix}SuspensionAndWheels`, scene);
  suspGroup.parent = root;

  for (const [tag, sign] of [
    ['FL', 1],
    ['FR', -1],
  ] as const) {
    const suspTravel = new TransformNode(`${prefix}Suspension_${tag}`, scene);
    suspTravel.parent = suspGroup;
    suspTravel.position.set(sign * WHEEL_TRACK_FRONT, WHEEL_RADIUS_F, WHEEL_FRONT_Z);

    const armParts: Mesh[] = [];
    const inX = -sign * 0.58;
    const hubX = -sign * 0.12;
    addPolylineTubes(armParts, `${prefix}LowA_${tag}`, scene, [[inX, -0.02, 0.15], [hubX, -0.07, 0], [inX, -0.02, -0.15]], 0.018, 5);
    addPolylineTubes(armParts, `${prefix}UpA_${tag}`, scene, [[inX, 0.15, 0.12], [hubX, 0.09, 0], [inX, 0.15, -0.12]], 0.016, 5);
    armParts.push(createTubeSegment(`${prefix}Upright_${tag}`, scene, [hubX, -0.08, 0], [hubX, 0.10, 0], 0.022, 6));
    mergeInto(`${prefix}ControlArms_${tag}`, armParts, mats.chassis, suspTravel, scene);

    const p0 = new Vector3(-sign * 0.28, -0.04, 0);
    const p1 = new Vector3(-sign * 0.50, 0.44, 0);
    const shockDamper = createTubeSegment(`${prefix}Damper_${tag}`, scene, [p0.x, p0.y, p0.z], [p1.x, p1.y, p1.z], 0.022, 6);
    finalizePart(shockDamper, mats.skidAlu, suspTravel);

    const coil = createHelixSpringMesh(`${prefix}CoilSpring_${tag}`, scene, p0, p1, 0.040, 0.0085, 5.5, 0.22, 0.84, 44, 5);
    finalizePart(coil, mats.coilSpring, suspTravel);
    for (const tc of [0.21, 0.85] as const) {
      const perch = MeshBuilder.CreateCylinder(`${prefix}Perch_${tag}_${tc}`, { diameter: 0.092, height: 0.016, tessellation: 10 }, scene);
      perch.position.copyFrom(Vector3.Lerp(p0, p1, tc));
      perch.rotation.z = sign * 0.43;
      finalizePart(perch, mats.skidAlu, suspTravel);
    }

    const steerKnuckle = new TransformNode(`${prefix}SteerKnuckle_${tag}`, scene);
    steerKnuckle.parent = suspTravel;

    const caliper = createBoxPart(`${prefix}BrakeCaliper_${tag}`, scene, [sign * 0.013, 0.025, -0.125], [0.044, 0.112, 0.078]);
    finalizePart(caliper, mats.caliperRed, steerKnuckle);

    createBajaWheelNode(`${prefix}Wheel_${tag}`, steerKnuckle, scene, mats, WHEEL_RADIUS_F, 0.33, sign > 0, true);
  }

  // Rear differential + CV half-shafts
  const rearAxParts: Mesh[] = [];
  rearAxParts.push(createBoxPart(`${prefix}RearDiff`, scene, [0, WHEEL_RADIUS_R + 0.08, WHEEL_REAR_Z], [0.24, 0.18, 0.20]));
  for (const sign of [1, -1] as const) {
    rearAxParts.push(createTubeSegment(`${prefix}HalfShaft_${sign}`, scene, [sign * 0.10, WHEEL_RADIUS_R + 0.08, WHEEL_REAR_Z], [sign * 0.84, WHEEL_RADIUS_R, WHEEL_REAR_Z], 0.022, 6));
  }
  mergeInto(`${prefix}Rear_DrivetrainHalfShafts`, rearAxParts, mats.chassis, suspGroup, scene);

  for (const [tag, sign] of [
    ['RL', 1],
    ['RR', -1],
  ] as const) {
    const suspRear = new TransformNode(`${prefix}Suspension_${tag}`, scene);
    suspRear.parent = suspGroup;
    suspRear.position.set(sign * WHEEL_TRACK_REAR, WHEEL_RADIUS_R, WHEEL_REAR_Z);

    const rarmParts: Mesh[] = [];
    const inX = -sign * 0.62;
    const hubX = -sign * 0.12;
    addPolylineTubes(rarmParts, `${prefix}RLowA_${tag}`, scene, [[inX, 0.02, 0.14], [hubX, -0.06, 0], [inX, 0.02, -0.14]], 0.019, 5);
    addPolylineTubes(rarmParts, `${prefix}RUpA_${tag}`, scene, [[inX, 0.18, 0.10], [hubX, 0.09, 0], [inX, 0.18, -0.10]], 0.016, 5);
    rarmParts.push(createTubeSegment(`${prefix}RTrail_${tag}`, scene, [-sign * 0.42, 0.05, 0.44], [hubX, -0.04, 0], 0.022, 6));
    mergeInto(`${prefix}ControlArms_${tag}`, rarmParts, mats.chassis, suspRear, scene);

    const rp0 = new Vector3(-sign * 0.28, -0.02, 0.02);
    const rp1 = new Vector3(-sign * 0.48, 0.54, 0.06);
    const rDamper = createTubeSegment(`${prefix}RDamper_${tag}`, scene, [rp0.x, rp0.y, rp0.z], [rp1.x, rp1.y, rp1.z], 0.024, 6);
    finalizePart(rDamper, mats.skidAlu, suspRear);

    const rcoil = createHelixSpringMesh(`${prefix}CoilSpring_${tag}`, scene, rp0, rp1, 0.044, 0.009, 6.0, 0.18, 0.84, 48, 5);
    finalizePart(rcoil, mats.coilSpring, suspRear);
    for (const tc of [0.17, 0.85] as const) {
      const perch = MeshBuilder.CreateCylinder(`${prefix}RPerch_${tag}_${tc}`, { diameter: 0.10, height: 0.018, tessellation: 10 }, scene);
      perch.position.copyFrom(Vector3.Lerp(rp0, rp1, tc));
      perch.rotation.z = sign * 0.34;
      finalizePart(perch, mats.skidAlu, suspRear);
    }

    const caliper = createBoxPart(`${prefix}BrakeCaliper_${tag}`, scene, [sign * 0.014, 0.025, 0.125], [0.044, 0.112, 0.078]);
    finalizePart(caliper, mats.caliperRed, suspRear);

    createBajaWheelNode(`${prefix}Wheel_${tag}`, suspRear, scene, mats, WHEEL_RADIUS_R, 0.35, sign > 0, true);
  }

  return root;
}
