import {
  AbstractMesh,
  AssetContainer,
  Color3,
  Geometry,
  LinesMesh,
  Material,
  Mesh,
  MeshBuilder,
  Node,
  PBRMaterial,
  Quaternion,
  Scene,
  TransformNode,
  Vector3,
  VertexBuffer,
  VertexData,
} from '@babylonjs/core';

export function freezeCarStaticMaterials(root: Node): void {
  for (const m of root.getChildMeshes(false)) {
    const mat = m.material;
    if (!(mat instanceof PBRMaterial) || mat.isFrozen) continue;
    const lower = (mat.name || '').toLowerCase();
    const meshLower = (m.name || '').toLowerCase();
    if (
      lower.includes('headlight') ||
      lower.includes('taillight') ||
      lower.includes('marker') ||
      lower.includes('lamp') ||
      lower.includes('brake') ||
      lower.includes('signal') ||
      lower.includes('reverse') ||
      meshLower.includes('headlight') ||
      meshLower.includes('taillight') ||
      meshLower.includes('marker')
    ) {
      continue;
    }
    if (mat.emissiveTexture) continue;
    mat.freeze();
  }
}

export function stripPrefix(name: string, prefix: string): string {
  return name.startsWith(prefix) ? name.slice(prefix.length) : name;
}

const UNSEEN_INTERNAL_NODE_NAMES = new Set([
  'MechanicsGroup',
  'Chassis_Frame',
  'EngineAssembly',
  'V8_EngineBlock',
  'V8_ValveCovers',
  'V8_IntakeAndPulleys',
  'EngineFanPivot',
  'Engine_CoolingFan',
  'ShakerScoopPivot',
  'Engine_AirCleaner',
  'I4_EngineBlock',
  'I4_IntakeAndTurbo',
  'I4_TurboValveCover',
  'Exhaust_Headers_And_RearPipes',
  'Exhaust_RearMufflers',
  'Exhaust_Midpipe',
  'Exhaust_RearMuffler',
  'Transmission_4Speed',
  'DriveshaftPivot',
  'Driveshaft_Tube',
  'Front_Halfshafts',
  'RearAxleAssembly',
  'Rear_LiveAxle_And_Leafs',
  'Rear_MultiLinkBeam',
  'ControlArms_FL',
  'ControlArms_FR',
  'CoilSpring_FL',
  'CoilSpring_FR',
]);

function isUnseenInternalNode(node: Node): boolean {
  let cur: Node | null = node;
  while (cur) {
    const baseName = (cur.name || '').replace(/_primitive\d+$/, '');
    const lower = baseName.toLowerCase();
    if (
      UNSEEN_INTERNAL_NODE_NAMES.has(baseName) ||
      lower.includes('creaselines') ||
      lower.includes('outline')
    ) {
      return true;
    }
    cur = cur.parent;
  }
  return false;
}

export function pruneUnseenInternalCarParts(container: AssetContainer): void {
  if (container.transformNodes.some((n) => n.name.includes('SpareWheel'))) return;
  const prunedMeshes = container.meshes.filter((m) => isUnseenInternalNode(m));
  const prunedNodes = container.transformNodes.filter((n) => isUnseenInternalNode(n));

  container.meshes = container.meshes.filter((m) => !isUnseenInternalNode(m));
  container.transformNodes = container.transformNodes.filter((n) => !isUnseenInternalNode(n));
  container.rootNodes = container.rootNodes.filter((n) => !isUnseenInternalNode(n));

  for (const m of prunedMeshes) {
    m.dispose(true, false);
  }
  for (const n of prunedNodes) {
    n.dispose(true, false);
  }

  const usedGeometries = new Set<Geometry>();
  const usedMaterials = new Set<Material>();
  for (const m of container.meshes) {
    if (m instanceof Mesh && m.geometry) {
      usedGeometries.add(m.geometry);
    }
    const mat = m.material;
    if (mat) {
      usedMaterials.add(mat);
      if ('subMaterials' in mat && Array.isArray((mat as { subMaterials?: (Material | null)[] }).subMaterials)) {
        for (const sub of (mat as { subMaterials: (Material | null)[] }).subMaterials) {
          if (sub) usedMaterials.add(sub);
        }
      }
    }
  }

  const unusedGeometries = container.geometries.filter((g) => !usedGeometries.has(g));
  container.geometries = container.geometries.filter((g) => usedGeometries.has(g));
  for (const g of unusedGeometries) {
    g.dispose();
  }

  const unusedMaterials = container.materials.filter((mat) => !usedMaterials.has(mat));
  container.materials = container.materials.filter((mat) => usedMaterials.has(mat));
  for (const mat of unusedMaterials) {
    mat.dispose(false, false);
  }
}

const INTERNAL_CAR_SHADOW_PARENTS = new Set([
  'InteriorGroup',
  'MechanicsGroup',
  'EngineAssembly',
  'Chassis_Frame',
  'Suspension_FL',
  'Suspension_FR',
  'Suspension_RL',
  'Suspension_RR',
  'RearAxleAssembly',
  'DriveshaftPivot',
  'SteeringWheelPivot',
]);

export function isCarShadowCasterMesh(mesh: AbstractMesh, prefix: string): boolean {
  if (!mesh.isVisible || !mesh.isEnabled()) {
    return false;
  }
  const clean = stripPrefix(mesh.name || '', prefix);
  const lower = clean.toLowerCase();
  if (
    lower.includes('glass') ||
    lower.includes('lamp') ||
    lower.includes('marker') ||
    lower.includes('reverse') ||
    lower.includes('lugnuts') ||
    lower.includes('bigrotor') ||
    lower.includes('brakerotor') ||
    lower.includes('caliper') ||
    lower.includes('deepdishbarrel') ||
    lower.includes('blackspokes') ||
    lower.includes('chromebarrel') ||
    lower.includes('chromespokes') ||
    lower.includes('darkinserts') ||
    lower.includes('tailpanel') ||
    lower.includes('taillens') ||
    lower.includes('taillight') ||
    lower.includes('reardiffuser') ||
    lower.includes('exhaust_reardual') ||
    lower.includes('grille') ||
    lower.includes('mirror') ||
    lower.includes('doorhandle') ||
    lower.includes('creaselines') ||
    lower.includes('blobshadow') ||
    lower.includes('headlightbeam') ||
    lower.includes('headlightcone') ||
    lower.includes('headlightflare') ||
    lower.includes('wiper') ||
    lower.includes('plate') ||
    lower.includes('emblem') ||
    lower.includes('antenna') ||
    lower.includes('trim_') ||
    lower.includes('motionblur')
  ) {
    return false;
  }

  if (
    lower.includes('mudtire') ||
    lower.includes('rearengine') ||
    lower.includes('exhaust_headers') ||
    lower.includes('cabin_seats')
  ) {
    return true;
  }

  let cur = mesh.parent;
  while (cur) {
    const parentClean = stripPrefix(cur.name || '', prefix);
    if (INTERNAL_CAR_SHADOW_PARENTS.has(parentClean)) {
      return false;
    }
    cur = cur.parent;
  }
  return true;
}

export function clearQuatForEuler(node: TransformNode | null) {
  if (!node) return;
  if (node.rotationQuaternion) {
    node.rotation = node.rotationQuaternion.toEulerAngles();
    node.rotationQuaternion = null;
  }
}

function buildRoundedRectLoopPath(
  cx: number,
  cy: number,
  z: number,
  width: number,
  height: number,
  radius: number,
  cornerSegs = 6,
): Vector3[] {
  const hw = width * 0.5;
  const hh = height * 0.5;
  const r = Math.min(radius, hw * 0.45, hh * 0.45);
  const pts: Vector3[] = [new Vector3(cx, cy + hh, z)];

  const corners = [
    { acx: cx + hw - r, acy: cy + hh - r, a0: Math.PI * 0.5, a1: 0 },
    { acx: cx + hw - r, acy: cy - hh + r, a0: 0, a1: -Math.PI * 0.5 },
    { acx: cx - hw + r, acy: cy - hh + r, a0: -Math.PI * 0.5, a1: -Math.PI },
    { acx: cx - hw + r, acy: cy + hh - r, a0: -Math.PI, a1: -Math.PI * 1.5 },
  ];

  for (const c of corners) {
    for (let i = 0; i <= cornerSegs; i++) {
      const a = c.a0 + ((c.a1 - c.a0) * i) / cornerSegs;
      pts.push(new Vector3(c.acx + Math.cos(a) * r, c.acy + Math.sin(a) * r, z));
    }
  }

  pts.push(new Vector3(cx, cy + hh, z));
  return pts;
}

export function upgradeChallengerTaillights(
  rootNode: TransformNode,
  scene: Scene,
  prefix: string,
  ledMatOverride?: PBRMaterial | null,
): PBRMaterial {
  const allDescendants = rootNode.getDescendants(false);
  const oldMesh = allDescendants.find(
    (n): n is AbstractMesh =>
      n instanceof AbstractMesh && stripPrefix(n.name, prefix) === 'TaillightLamps',
  );
  const bodyShell = allDescendants.find(
    (n): n is TransformNode =>
      n instanceof TransformNode && stripPrefix(n.name, prefix) === 'BodyShell',
  );

  if (oldMesh) {
    oldMesh.isVisible = false;
  }

  const tailPivot = new TransformNode(`${prefix}TailPanel_Root`, scene);
  tailPivot.parent = oldMesh?.parent ?? bodyShell ?? rootNode;
  tailPivot.position.set(0, 0.764, -2.448);
  tailPivot.rotation.set(0.032, 0, 0);

  // 1. Matte black recessed rear fascia panel & outer bezel frame
  const matteBlackMat = new PBRMaterial(`${prefix}TailPanel_MatteBlackMat`, scene);
  matteBlackMat.albedoColor = Color3.FromHexString('#22242a').toLinearSpace();
  matteBlackMat.metallic = 0.0;
  matteBlackMat.roughness = 0.88;
  matteBlackMat.environmentIntensity = 0.35;

  const smokedLensMat = new PBRMaterial(`${prefix}TailLens_SmokedMat`, scene);
  smokedLensMat.albedoColor = Color3.FromHexString('#14171d').toLinearSpace();
  smokedLensMat.metallic = 0.12;
  smokedLensMat.roughness = 0.18;
  smokedLensMat.clearCoat.isEnabled = true;
  smokedLensMat.clearCoat.intensity = 0.85;
  smokedLensMat.clearCoat.roughness = 0.08;

  const housingParts: Mesh[] = [];
  const addBox = (name: string, w: number, h: number, d: number, x: number, y: number, z: number) => {
    const b = MeshBuilder.CreateBox(`${prefix}${name}`, { width: w, height: h, depth: d }, scene);
    b.position.set(x, y, z);
    housingParts.push(b);
  };

  // Recessed main backing plate
  addBox('TailBackPlate', 1.58, 0.215, 0.022, 0, 0, 0.004);
  // Top, bottom, and side perimeter housing rails
  addBox('TailBezelTop', 1.62, 0.024, 0.036, 0, 0.104, -0.002);
  addBox('TailBezelBot', 1.62, 0.024, 0.036, 0, -0.104, -0.002);
  addBox('TailBezelLeft', 0.028, 0.232, 0.036, -0.796, 0, -0.002);
  addBox('TailBezelRight', 0.028, 0.232, 0.036, 0.796, 0, -0.002);
  // Sculpted center divider between left & right LED clusters
  addBox('TailCenterDivider', 0.21, 0.195, 0.032, 0, 0, -0.003);

  const mergedHousing = Mesh.MergeMeshes(housingParts, true, true, undefined, false, false);
  if (mergedHousing) {
    mergedHousing.name = `${prefix}TailPanel_MatteBlack`;
    mergedHousing.parent = tailPivot;
    mergedHousing.material = matteBlackMat;
    mergedHousing.receiveShadows = false;
  }

  // Dark smoked acrylic pockets inside each dual-ring cluster
  const lensParts: Mesh[] = [];
  for (const cx of [-0.445, 0.445]) {
    const lens = MeshBuilder.CreateBox(
      `${prefix}TailSmokedCore`,
      { width: 0.55, height: 0.146, depth: 0.012 },
      scene,
    );
    lens.position.set(cx, 0, -0.008);
    lensParts.push(lens);
  }
  const mergedLens = Mesh.MergeMeshes(lensParts, true, true, undefined, false, false);
  if (mergedLens) {
    mergedLens.name = `${prefix}TailLens_DarkCore`;
    mergedLens.parent = tailPivot;
    mergedLens.material = smokedLensMat;
    mergedLens.receiveShadows = false;
  }

  // 2. Dual Concentric Hollow LED Rings (Left & Right)
  const ledMat =
    ledMatOverride ??
    new PBRMaterial(`${prefix}LedTaillightMat`, scene);
  ledMat.albedoColor = Color3.FromHexString('#580404').toLinearSpace();
  ledMat.metallic = 0.05;
  ledMat.roughness = 0.14;
  ledMat.emissiveColor = Color3.FromHexString('#ff2a00').toLinearSpace();
  if (!ledMatOverride) {
    ledMat.emissiveIntensity = 1.35;
  }

  const ledTubes: Mesh[] = [];
  for (const cx of [-0.445, 0.445]) {
    const outerLoop = MeshBuilder.CreateTube(
      `${prefix}LedOuter`,
      {
        path: buildRoundedRectLoopPath(cx, 0, -0.016, 0.555, 0.146, 0.026, 6),
        radius: 0.0115,
        tessellation: 10,
        cap: Mesh.NO_CAP,
        sideOrientation: Mesh.DOUBLESIDE,
      },
      scene,
    );
    const innerLoop = MeshBuilder.CreateTube(
      `${prefix}LedInner`,
      {
        path: buildRoundedRectLoopPath(cx, 0, -0.014, 0.365, 0.068, 0.014, 5),
        radius: 0.0068,
        tessellation: 10,
        cap: Mesh.NO_CAP,
        sideOrientation: Mesh.DOUBLESIDE,
      },
      scene,
    );
    ledTubes.push(outerLoop, innerLoop);
  }

  const mergedLed = Mesh.MergeMeshes(ledTubes, true, true, undefined, false, false);
  if (mergedLed) {
    mergedLed.name = `${prefix}TaillightLamps_LED`;
    mergedLed.parent = tailPivot;
    mergedLed.material = ledMat;
    mergedLed.receiveShadows = false;
  }

  return ledMat;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function widebodyBodyFlareDelta(x: number, z: number): { dx: number; dy: number } {
  const absX = Math.abs(x);
  const xMask = smoothstep(0.64, 0.88, absX);
  if (xMask <= 0.0001) return { dx: 0, dy: 0 };

  const sign = x >= 0 ? 1 : -1;
  // Smooth front fender flare (+4.8 cm/side) tapering cleanly to zero at door shutline (z=0.56)
  const frontEnv =
    Math.exp(-((z - 1.42) * (z - 1.42)) / 0.36) *
    smoothstep(0.56, 0.86, z) *
    (1 - 0.55 * smoothstep(2.02, 2.42, z));

  // Muscular rear haunch widebody flare (+6.8 cm/side) tapering cleanly to door & tail bezel
  const rearEnv =
    Math.exp(-((z + 1.38) * (z + 1.38)) / 0.54) *
    smoothstep(-0.56, -0.88, z) *
    (1 - 0.68 * smoothstep(-2.02, -2.44, z));

  const dx = sign * (frontEnv * 0.048 + rearEnv * 0.068) * xMask;
  const dy = rearEnv * 0.012 * xMask;
  return { dx, dy };
}

function buildWidebodyFlaresMesh(
  name: string,
  scene: Scene,
  paintMat: Material | null,
  parent: TransformNode,
): Mesh {
  const positions: number[] = [];
  const indices: number[] = [];

  const pushQuad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (!flip) {
      indices.push(a, b, c, a, c, d);
    } else {
      indices.push(a, c, b, a, d, c);
    }
  };

  // Sculpted high-resolution Widebody Wheel Arch Overfenders (front & rear)
  const archConfigs = [
    { zCenter: 1.42, yCenter: 0.345, rArch: 0.405, baseHw: 0.995, bulge: 0.056 },
    { zCenter: -1.38, yCenter: 0.355, rArch: 0.422, baseHw: 1.045, bulge: 0.078 },
  ];

  const angSteps = 40;
  for (const cfg of archConfigs) {
    for (const sign of [1, -1]) {
      const grid: number[][] = [];
      for (let i = 0; i <= angSteps; i++) {
        const deg = -6 + (192 * i) / angSteps;
        const ang = (deg * Math.PI) / 180;
        const dz = Math.cos(ang);
        const dy = Math.sin(ang);
        const crestEnv = Math.pow(Math.max(0, Math.sin(ang)), 0.52);
        const b = cfg.bulge * crestEnv;
        const lipHw = cfg.baseHw + b;

        const profile = [
          { x: sign * (lipHw - 0.052), rOff: -0.004 },
          { x: sign * (lipHw + 0.006), rOff: 0.0 },
          { x: sign * (lipHw + 0.015), rOff: 0.022 },
          { x: sign * (lipHw + 0.004), rOff: 0.058 },
          { x: sign * (cfg.baseHw + b * 0.42), rOff: 0.105 },
          { x: sign * (cfg.baseHw - 0.030), rOff: 0.145 },
        ];

        const row: number[] = [];
        for (const p of profile) {
          const rr = cfg.rArch + p.rOff;
          const pz = cfg.zCenter + rr * dz;
          const py = Math.max(0.205, cfg.yCenter + rr * dy);
          row.push(positions.length / 3);
          positions.push(p.x, py, pz);
        }
        grid.push(row);
      }

      for (let i = 0; i < grid.length - 1; i++) {
        for (let j = 0; j < grid[i].length - 1; j++) {
          // On +X side, (i=CW, j=outward) -> CCW outward is (v1, v4, v3, v2)
          pushQuad(grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1], sign < 0);
        }
      }
    }
  }

  // Sculpted Widebody Side Rocker Skirts connecting front & rear flares cleanly
  const skirtSteps = 18;
  for (const sign of [1, -1]) {
    const sGrid: number[][] = [];
    for (let i = 0; i <= skirtSteps; i++) {
      const t = i / skirtSteps;
      const z = -0.96 + 1.98 * t;
      const hwBlend =
        0.975 +
        0.052 * Math.exp(-((z + 0.96) * (z + 0.96)) / 0.06) +
        0.024 * Math.exp(-((z - 1.02) * (z - 1.02)) / 0.06);
      const pts: [number, number][] = [
        [sign * (hwBlend - 0.095), 0.198],
        [sign * (hwBlend + 0.012), 0.204],
        [sign * (hwBlend + 0.024), 0.238],
        [sign * (hwBlend + 0.008), 0.282],
        [sign * (hwBlend - 0.058), 0.304],
      ];
      const row: number[] = [];
      for (const [px, py] of pts) {
        row.push(positions.length / 3);
        positions.push(px, py, z);
      }
      sGrid.push(row);
    }

    for (let i = 0; i < sGrid.length - 1; i++) {
      for (let j = 0; j < sGrid[i].length - 1; j++) {
        pushQuad(sGrid[i][j], sGrid[i][j + 1], sGrid[i + 1][j + 1], sGrid[i + 1][j], sign < 0);
      }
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

  mesh.parent = parent;
  if (paintMat) {
    mesh.material = paintMat;
  }
  mesh.receiveShadows = false;
  return mesh;
}

export function upgradeChallengerWidebody(
  rootNode: TransformNode,
  scene: Scene,
  prefix: string,
  paintMatOverride?: Material | null,
): Mesh | null {
  const allNodes = rootNode.getDescendants(false);
  const byClean = (target: string) =>
    allNodes.find((n) => stripPrefix(n.name, prefix) === target);

  const bodyShell = byClean('BodyShell') as TransformNode | undefined;
  const interiorGroup = byClean('InteriorGroup') as TransformNode | undefined;
  const mechanicsGroup = byClean('MechanicsGroup') as TransformNode | undefined;

  // 1. Lowered planted stance (-4.8 cm ride height)
  const BODY_DROP = 0.048;
  for (const grp of [bodyShell, interiorGroup, mechanicsGroup]) {
    if (grp) {
      grp.position.y -= BODY_DROP;
    }
  }

  // 2. Widen wheel track outward so tires sit flush under widebody flares
  const trackDeltas: [string, number][] = [
    ['Suspension_FL', 0.068],
    ['Suspension_FR', -0.068],
    ['Suspension_RL', 0.092],
    ['Suspension_RR', -0.092],
  ];
  for (const [name, dx] of trackDeltas) {
    const node = byClean(name);
    if (node instanceof TransformNode) {
      node.position.x += dx;
    }
  }

  // 3. Smoothly widen CarBody_Main (including all sub-primitives) & side markers along front fenders & rear haunches
  let resolvedPaintMat: Material | null = paintMatOverride ?? null;
  for (const meshName of ['CarBody_Main', 'MarkerLamps', 'RearSideMarkers']) {
    const matchedMeshes = allNodes.filter((n): n is Mesh => {
      if (!(n instanceof Mesh)) return false;
      const c = stripPrefix(n.name, prefix);
      return c === meshName || c.startsWith(`${meshName}_primitive`);
    });

    for (const mesh of matchedMeshes) {
      if (meshName === 'CarBody_Main' && !resolvedPaintMat && mesh.material) {
        const m = mesh.material;
        if (m.name.includes('CarPaint_Crimson') || m.name.includes('Paint')) {
          resolvedPaintMat = m;
        } else if ('subMaterials' in m && Array.isArray((m as { subMaterials: Material[] }).subMaterials)) {
          resolvedPaintMat = (m as { subMaterials: Material[] }).subMaterials[0] ?? null;
        }
      }

      mesh.makeGeometryUnique();
      const pos = mesh.getVerticesData(VertexBuffer.PositionKind);
      const idx = mesh.getIndices();
      if (!pos || !idx) continue;

      const updated = new Float32Array(pos.length);
      for (let i = 0; i < pos.length; i += 3) {
        const x = pos[i];
        const y = pos[i + 1];
        const z = pos[i + 2];
        const { dx, dy } = widebodyBodyFlareDelta(x, z);
        updated[i] = x + dx;
        updated[i + 1] = y + dy;
        updated[i + 2] = z;
      }

      const normals: number[] = [];
      VertexData.ComputeNormals(updated, idx, normals, { useRightHandedSystem: true });
      mesh.updateVerticesData(VertexBuffer.PositionKind, updated);
      mesh.updateVerticesData(VertexBuffer.NormalKind, normals);
    }
  }

  // 4. Add smooth high-density sculpted Widebody Wheel Arch Flares + Side Rocker Skirts
  if (bodyShell) {
    return buildWidebodyFlaresMesh(`${prefix}Widebody_Flares`, scene, resolvedPaintMat, bodyShell);
  }
  return null;
}

export function upgradeChallengerRearDiffuserAndExhaust(
  rootNode: TransformNode,
  scene: Scene,
  prefix: string,
  sharedChromeMat?: Material | null,
): void {
  const allNodes = rootNode.getDescendants(false);
  const byClean = (target: string) =>
    allNodes.find((n) => stripPrefix(n.name, prefix) === target);

  const bodyShell = byClean('BodyShell') as TransformNode | undefined;
  const mechanicsGroup = byClean('MechanicsGroup') as TransformNode | undefined;
  if (!bodyShell) return;

  // 1. Hide old side-exit tips and protruding rear chrome bumper bar
  const oldSideTips = byClean('SideExhaust_ChromeTips');
  if (oldSideTips instanceof AbstractMesh) {
    oldSideTips.isVisible = false;
  }
  const oldRearBumper = byClean('RearBumper_Chrome');
  if (oldRearBumper instanceof AbstractMesh) {
    oldRearBumper.isVisible = false;
  }

  // Keep only the V8 tubular headers (z >= 1.12) in Exhaust_Headers_And_SidePipes; trim old side-pipe sweeps
  const oldExhaust = byClean('Exhaust_Headers_And_SidePipes');
  let headerSteelMat: Material | null = null;
  if (oldExhaust instanceof Mesh) {
    headerSteelMat = oldExhaust.material;
    oldExhaust.makeGeometryUnique();
    const pos = oldExhaust.getVerticesData(VertexBuffer.PositionKind);
    const idx = oldExhaust.getIndices();
    if (pos && idx) {
      const kept: number[] = [];
      for (let i = 0; i < idx.length; i += 3) {
        const a = idx[i];
        const b = idx[i + 1];
        const c = idx[i + 2];
        if (pos[a * 3 + 2] >= 1.12 && pos[b * 3 + 2] >= 1.12 && pos[c * 3 + 2] >= 1.12) {
          kept.push(a, b, c);
        }
      }
      oldExhaust.setIndices(kept);
    }
  }

  // 2. Sculpted Matte Dark Grey Aerodynamic Rear Diffuser
  const diffuserMat = new PBRMaterial(`${prefix}RearDiffuser_Mat`, scene);
  diffuserMat.albedoColor = Color3.FromHexString('#22242a').toLinearSpace();
  diffuserMat.metallic = 0.0;
  diffuserMat.roughness = 0.88;
  diffuserMat.environmentIntensity = 0.35;

  const diffParts: Mesh[] = [];
  const pushBox = (
    name: string,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ) => {
    const b = MeshBuilder.CreateBox(`${prefix}${name}`, { width: w, height: h, depth: d }, scene);
    b.position.set(x, y, z);
    if (rx !== 0 || ry !== 0 || rz !== 0) {
      b.rotation.set(rx, ry, rz);
    }
    diffParts.push(b);
  };

  // Upper rear valance transition cap & full recessed backing plate (no hollow gaps)
  pushBox('DiffUpperCap', 1.66, 0.068, 0.095, 0, 0.376, -2.405, -0.14, 0, 0);
  pushBox('DiffBackWall', 1.62, 0.148, 0.055, 0, 0.312, -2.378);

  // Center underbody diffuser floor ramp sloping up cleanly toward tail
  pushBox('DiffCenterFloor', 0.88, 0.022, 0.56, 0, 0.242, -2.165, 0.14, 0, 0);

  // 6 center vertical aerodynamic diffuser strakes / fins
  for (const fx of [-0.36, -0.215, -0.072, 0.072, 0.215, 0.36]) {
    pushBox(`DiffFin_${fx.toFixed(2)}`, 0.018, 0.122, 0.50, fx, 0.244, -2.195, 0.10, 0, 0);
  }

  // Left & right exhaust pocket framing, divider walls & outer aero corner spats
  for (const sign of [1, -1]) {
    pushBox(`DiffPocketTop_${sign}`, 0.31, 0.024, 0.095, sign * 0.56, 0.332, -2.416);
    pushBox(`DiffInnerWall_${sign}`, 0.022, 0.142, 0.46, sign * 0.435, 0.262, -2.21, 0.08, 0, 0);
    pushBox(`DiffOuterWall_${sign}`, 0.028, 0.132, 0.14, sign * 0.71, 0.275, -2.395);
    pushBox(
      `DiffCornerSpat_${sign}`,
      0.044,
      0.162,
      0.38,
      sign * 0.795,
      0.284,
      -2.24,
      0.06,
      sign * -0.06,
      0,
    );
    pushBox(`DiffOutTray_${sign}`, 0.22, 0.024, 0.44, sign * 0.70, 0.228, -2.14);
  }

  const mergedDiffuser = Mesh.MergeMeshes(diffParts, true, true, undefined, false, false);
  if (mergedDiffuser) {
    mergedDiffuser.name = `${prefix}RearDiffuser_MatteBlack`;
    mergedDiffuser.parent = bodyShell;
    mergedDiffuser.material = diffuserMat;
    mergedDiffuser.receiveShadows = false;
  }

  // 3. Dual Twin Rear Exhaust Tips (thick-walled brushed-chrome sleeves + deep soot bores)
  let chromeMat = sharedChromeMat ?? null;
  if (!chromeMat && oldRearBumper instanceof AbstractMesh && oldRearBumper.material) {
    chromeMat = oldRearBumper.material;
  }
  if (!chromeMat) {
    const fallbackChrome = new PBRMaterial(`${prefix}RearExhaustChromeMat`, scene);
    fallbackChrome.albedoColor = Color3.FromHexString('#e5e7eb').toLinearSpace();
    fallbackChrome.metallic = 1.0;
    fallbackChrome.roughness = 0.08;
    chromeMat = fallbackChrome;
  }

  const sootMat = new PBRMaterial(`${prefix}RearExhaustSootMat`, scene);
  sootMat.albedoColor = Color3.FromHexString('#121216').toLinearSpace();
  sootMat.metallic = 0.1;
  sootMat.roughness = 0.92;

  const tipParts: Mesh[] = [];
  const boreParts: Mesh[] = [];
  const tipXOffsets = [0.502, 0.618];
  // Thick-walled hollow tip lathe profile (revolved around Y, then rotated onto Z)
  const tipProfile = [
    new Vector3(0.036, -0.18, 0),
    new Vector3(0.045, -0.18, 0),
    new Vector3(0.045, 0.014, 0),
    new Vector3(0.041, 0.022, 0),
    new Vector3(0.036, 0.016, 0),
    new Vector3(0.036, -0.16, 0),
  ];

  for (const sign of [1, -1]) {
    for (const xAbs of tipXOffsets) {
      const tip = MeshBuilder.CreateLathe(
        `${prefix}Tip_${sign}_${xAbs}`,
        { shape: tipProfile, tessellation: 22, sideOrientation: Mesh.DOUBLESIDE },
        scene,
      );
      tip.rotation.x = -Math.PI * 0.5; // +Y lathe axis -> -Z (toward rear)
      tip.position.set(sign * xAbs, 0.264, -2.444);
      tipParts.push(tip);

      const bore = MeshBuilder.CreateCylinder(
        `${prefix}TipBore_${sign}_${xAbs}`,
        { diameter: 0.070, height: 0.16, tessellation: 16 },
        scene,
      );
      bore.rotation.x = Math.PI * 0.5;
      bore.position.set(sign * xAbs, 0.264, -2.355);
      boreParts.push(bore);
    }
  }

  const mergedTips = Mesh.MergeMeshes(tipParts, true, true, undefined, false, false);
  if (mergedTips) {
    mergedTips.name = `${prefix}Exhaust_RearDualTips`;
    mergedTips.parent = bodyShell;
    mergedTips.material = chromeMat;
    mergedTips.receiveShadows = false;
  }

  const mergedBores = Mesh.MergeMeshes(boreParts, true, true, undefined, false, false);
  if (mergedBores) {
    mergedBores.name = `${prefix}Exhaust_RearDualBores`;
    mergedBores.parent = bodyShell;
    mergedBores.material = sootMat;
    mergedBores.receiveShadows = false;
  }

  // 4. Full-length Dual Underbody Pipes & Twin Rear Mufflers (visible underneath & in X-Ray mode)
  if (mechanicsGroup) {
    let steelMat = headerSteelMat;
    if (!steelMat) {
      const fallbackSteel = new PBRMaterial(`${prefix}RearExhaustSteelMat`, scene);
      fallbackSteel.albedoColor = Color3.FromHexString('#857566').toLinearSpace();
      fallbackSteel.metallic = 0.90;
      fallbackSteel.roughness = 0.28;
      steelMat = fallbackSteel;
    }

    const underParts: Mesh[] = [];
    for (const sign of [1, -1]) {
      const pipe = MeshBuilder.CreateTube(
        `${prefix}RearPipe_${sign}`,
        {
          path: [
            new Vector3(sign * 0.31, 0.24, 1.18),
            new Vector3(sign * 0.25, 0.185, 0.55),
            new Vector3(sign * 0.26, 0.175, -0.58),
            new Vector3(sign * 0.29, 0.22, -1.05),
            new Vector3(sign * 0.32, 0.42, -1.38),
            new Vector3(sign * 0.40, 0.28, -1.68),
            new Vector3(sign * 0.50, 0.258, -1.88),
            new Vector3(sign * 0.56, 0.264, -2.32),
          ],
          radius: 0.027,
          tessellation: 12,
          cap: Mesh.CAP_ALL,
        },
        scene,
      );
      underParts.push(pipe);

      const muffler = MeshBuilder.CreateCylinder(
        `${prefix}RearMuffler_${sign}`,
        { diameter: 0.155, height: 0.36, tessellation: 16 },
        scene,
      );
      muffler.rotation.x = Math.PI * 0.5;
      muffler.scaling.set(1.12, 1.0, 0.68);
      muffler.position.set(sign * 0.50, 0.255, -2.04);
      underParts.push(muffler);
    }

    const mergedUnder = Mesh.MergeMeshes(underParts, true, true, undefined, false, false);
    if (mergedUnder) {
      mergedUnder.name = `${prefix}Exhaust_RearDualPipes`;
      mergedUnder.parent = mechanicsGroup;
      mergedUnder.material = steelMat;
      mergedUnder.receiveShadows = false;
    }
  }
}

export function upgradeChallengerSpoilerAndStripes(
  rootNode: TransformNode,
  scene: Scene,
  prefix: string,
): Mesh | null {
  const allNodes = rootNode.getDescendants(false);
  const byClean = (target: string) =>
    allNodes.find((n) => stripPrefix(n.name, prefix) === target);

  const bodyShell = byClean('BodyShell') as TransformNode | undefined;

  // 1. Align Roof_And_Pillars racing stripe edges (0.295m -> 0.270m, 0.347m -> 0.310m) to match Hood & Trunk
  for (const node of allNodes) {
    if (!(node instanceof Mesh)) continue;
    const clean = stripPrefix(node.name, prefix);
    if (clean === 'Roof_And_Pillars' || clean.startsWith('Roof_And_Pillars_primitive')) {
      node.makeGeometryUnique();
      const pos = node.getVerticesData(VertexBuffer.PositionKind);
      const idx = node.getIndices();
      if (pos && idx) {
        let changed = false;
        const updated = new Float32Array(pos.length);
        for (let i = 0; i < pos.length; i += 3) {
          let x = pos[i];
          const y = pos[i + 1];
          const z = pos[i + 2];
          if (y > 1.15) {
            const absX = Math.abs(x);
            if (absX > 0.280 && absX < 0.310) {
              x = Math.sign(x) * 0.270;
              changed = true;
            } else if (absX > 0.330 && absX < 0.365) {
              x = Math.sign(x) * 0.310;
              changed = true;
            }
          }
          updated[i] = x;
          updated[i + 1] = y;
          updated[i + 2] = z;
        }
        if (changed) {
          const normals: number[] = [];
          VertexData.ComputeNormals(updated, idx, normals, { useRightHandedSystem: true });
          node.updateVerticesData(VertexBuffer.PositionKind, updated);
          node.updateVerticesData(VertexBuffer.NormalKind, normals);
        }
      }
    }

    // Refine RacingStripe_SatinBlack material across nose, hood, roof, and trunk
    if (node.material instanceof PBRMaterial && node.material.name.includes('RacingStripe')) {
      node.material.albedoColor = Color3.FromHexString('#171a20').toLinearSpace();
      node.material.metallic = 0.22;
      node.material.roughness = 0.36;
      node.material.environmentIntensity = 0.80;
      node.material.clearCoat.isEnabled = true;
      node.material.clearCoat.intensity = 0.30;
      node.material.clearCoat.roughness = 0.24;
    }
  }

  // 2. Replace old boxy crimson ducktail with a sleek integrated Satin-Black Ducktail Spoiler
  const oldSpoiler = byClean('RearSpoiler_Ducktail');
  if (oldSpoiler instanceof AbstractMesh) {
    oldSpoiler.isVisible = false;
  }

  if (!bodyShell) return null;

  const spoilerMat = new PBRMaterial(`${prefix}RearSpoiler_SatinBlackMat`, scene);
  spoilerMat.albedoColor = Color3.FromHexString('#1a1e26').toLinearSpace();
  spoilerMat.metallic = 0.28;
  spoilerMat.roughness = 0.30;
  spoilerMat.environmentIntensity = 0.95;
  spoilerMat.enableSpecularAntiAliasing = true;
  spoilerMat.clearCoat.isEnabled = true;
  spoilerMat.clearCoat.intensity = 0.35;
  spoilerMat.clearCoat.roughness = 0.20;

  const positions: number[] = [];
  const indices: number[] = [];
  const xHalf = 0.82;
  const latSteps = 28;
  const rings: number[][] = [];

  for (let i = 0; i <= latSteps; i++) {
    const t = (i / latSteps) * 2 - 1; // -1..+1
    const x = t * xHalf;
    const u = Math.abs(t);
    const wingTaper = 1 - 0.56 * smoothstep(0.76, 1.0, u);

    // Flush trunk crown contour underneath spoiler
    const yLead = 0.985 - 0.022 * u * u;
    const yRear = 0.952 - 0.016 * u * u;
    const kick = 0.094 * wingTaper;
    const rearExt = -2.478 + 0.038 * smoothstep(0.76, 1.0, u);
    const leadZ = -2.165 - 0.045 * smoothstep(0.78, 1.0, u);

    // Closed 6-point sculpted airfoil / ducktail section around x
    const prof: [number, number][] = [
      [yLead - 0.010, leadZ],
      [yLead + 0.012 * wingTaper, leadZ - 0.07],
      [yRear + kick * 0.62, -2.35],
      [yRear + kick, rearExt + 0.008],
      [yRear + kick - 0.010, rearExt],
      [yRear - 0.016, -2.415],
    ];

    const ring: number[] = [];
    for (const [py, pz] of prof) {
      ring.push(positions.length / 3);
      positions.push(x, py, pz);
    }
    rings.push(ring);
  }

  const pCount = 6;
  for (let i = 0; i < rings.length - 1; i++) {
    const r0 = rings[i];
    const r1 = rings[i + 1];
    for (let j = 0; j < pCount; j++) {
      const jn = (j + 1) % pCount;
      indices.push(r0[j], r1[j], r1[jn], r0[j], r1[jn], r0[jn]);
    }
  }

  // Cap left (-X) and right (+X) outer winglet ends
  const rLeft = rings[0];
  const rRight = rings[rings.length - 1];
  for (let j = 1; j < pCount - 1; j++) {
    indices.push(rLeft[0], rLeft[j + 1], rLeft[j]);
    indices.push(rRight[0], rRight[j], rRight[j + 1]);
  }

  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals, { useRightHandedSystem: true });

  const spoilerMesh = new Mesh(`${prefix}RearSpoiler_Ducktail_SatinBlack`, scene);
  const vd = new VertexData();
  vd.positions = positions;
  vd.normals = normals;
  vd.indices = indices;
  vd.applyToMesh(spoilerMesh, false);

  spoilerMesh.parent = bodyShell;
  spoilerMesh.material = spoilerMat;
  spoilerMesh.receiveShadows = false;
  return spoilerMesh;
}

function buildGroupCreaseLines(
  _groupNode: TransformNode,
  _meshes: Mesh[],
  _scene: Scene,
  _name: string,
  _creaseDotThreshold: number,
  _includeOpenBorders: boolean,
): LinesMesh | null {
  // Linhas e fios pretos desativados — sombreamento puramente facetado (flat shading)
  return null;
}

export function upgradeChallengerGeometryAndOutlines(
  rootNode: TransformNode,
  _scene: Scene,
  _prefix: string,
): LinesMesh[] {
  // Remove completamente quaisquer linhas de contorno ou fios pretos dos carros
  const allNodes = [rootNode, ...rootNode.getDescendants(false)];
  for (const node of allNodes) {
    if (node instanceof AbstractMesh) {
      if (typeof node.disableEdgesRendering === 'function') {
        node.disableEdgesRendering();
      }
      if (node instanceof Mesh) {
        try {
          node.convertToFlatShadedMesh();
        } catch {
          // ignora se já for flat-shaded ou sem vértices
        }
      }
      if (node.material && 'wireframe' in node.material) {
        (node.material as { wireframe: boolean }).wireframe = false;
      }
      const lower = (node.name || '').toLowerCase();
      if (lower.includes('creaselines') || lower.includes('outline')) {
        node.dispose();
      }
    }
  }
  return [];
}

export function upgradeChallengerPaintAndGlass(rootNode: TransformNode): void {
  const allNodes = [rootNode, ...rootNode.getDescendants(false)];
  const visited = new Set<Material>();

  for (const n of allNodes) {
    if (n instanceof AbstractMesh) {
      if (typeof n.disableEdgesRendering === 'function') {
        n.disableEdgesRendering();
      }
      if (n instanceof Mesh) {
        try {
          n.convertToFlatShadedMesh();
        } catch {
          // ignora se já for flat-shaded ou sem vértices
        }
      }
      if (n.material) {
        if ('wireframe' in n.material) {
          (n.material as { wireframe: boolean }).wireframe = false;
        }
        if ('pointsCloud' in n.material) {
          (n.material as { pointsCloud: boolean }).pointsCloud = false;
        }
      }
    }
    if (!(n instanceof AbstractMesh) || !n.material) continue;
    const mat = n.material;
    if (!(mat instanceof PBRMaterial) || visited.has(mat)) continue;
    visited.add(mat);
    mat.enableSpecularAntiAliasing = true;

    if (mat.name.includes('CarPaint_BajaPetrolBlue')) {
      mat.albedoColor = Color3.FromHexString('#337ea3').toLinearSpace();
      mat.metallic = 0.44;
      mat.roughness = 0.24;
      mat.environmentIntensity = 1.20;
      mat.directIntensity = 1.26;
      mat.specularIntensity = 1.25;
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.intensity = 0.65;
      mat.clearCoat.roughness = 0.08;
      mat.clearCoat.indexOfRefraction = 1.50;
    } else if (mat.name.includes('CarPaint_PorscheSilver')) {
      mat.albedoColor = Color3.FromHexString('#c8d0dc').toLinearSpace();
      mat.metallic = 0.68;
      mat.roughness = 0.17;
      mat.environmentIntensity = 1.40;
      mat.directIntensity = 1.30;
      mat.specularIntensity = 1.35;
      mat.backFaceCulling = false;
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.intensity = 0.85;
      mat.clearCoat.roughness = 0.055;
      mat.clearCoat.indexOfRefraction = 1.50;
    } else if (
      mat.name.includes('CarPaint_PerformanceBlue') ||
      mat.name.includes('CarPaint_SportRed') ||
      mat.name.includes('CarPaint_NardoGray')
    ) {
      if (mat.name.includes('CarPaint_PerformanceBlue')) {
        mat.albedoColor = Color3.FromHexString('#1d70b8').toLinearSpace();
      }
      mat.metallic = 0.46;
      mat.roughness = 0.19;
      mat.environmentIntensity = 1.18;
      mat.directIntensity = 1.28;
      mat.specularIntensity = 1.28;
      mat.backFaceCulling = false;
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.intensity = 0.85;
      mat.clearCoat.roughness = 0.065;
      mat.clearCoat.indexOfRefraction = 1.50;
    } else if (
      mat.name.includes('CarPaint_Crimson') ||
      mat.name.endsWith('Paint')
    ) {
      if (mat.name.includes('CarPaint_Crimson')) {
        mat.albedoColor = Color3.FromHexString('#b81d18').toLinearSpace();
      }
      mat.metallic = 0.46;
      mat.roughness = 0.19;
      mat.environmentIntensity = 1.18;
      mat.directIntensity = 1.28;
      mat.specularIntensity = 1.28;
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.intensity = 0.85;
      mat.clearCoat.roughness = 0.065;
      mat.clearCoat.indexOfRefraction = 1.50;
    } else if (mat.name.includes('Accent_SportRed')) {
      mat.albedoColor = Color3.FromHexString('#dc2626').toLinearSpace();
      mat.metallic = 0.46;
      mat.roughness = 0.19;
      mat.environmentIntensity = 1.18;
      mat.directIntensity = 1.28;
      mat.specularIntensity = 1.28;
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.intensity = 0.85;
      mat.clearCoat.roughness = 0.065;
    } else if (mat.name.includes('Engine_TurboRed')) {
      mat.albedoColor = Color3.FromHexString('#c92a2a').toLinearSpace();
      mat.metallic = 0.36;
      mat.roughness = 0.24;
      mat.environmentIntensity = 0.90;
      mat.directIntensity = 1.24;
    } else if (mat.name.includes('Wheel_DarkPocket')) {
      mat.albedoColor = Color3.FromHexString('#202530').toLinearSpace();
      mat.metallic = 0.68;
      mat.roughness = 0.22;
      mat.environmentIntensity = 1.15;
      mat.directIntensity = 1.26;
      mat.specularIntensity = 1.30;
    } else if (mat.name.includes('Wheel_MachinedLip')) {
      mat.albedoColor = Color3.FromHexString('#dce2ec').toLinearSpace();
      mat.metallic = 0.96;
      mat.roughness = 0.10;
      mat.environmentIntensity = 1.50;
      mat.directIntensity = 1.32;
      mat.specularIntensity = 1.40;
    } else if (mat.name.includes('Wheel_PorscheGunmetal')) {
      mat.albedoColor = Color3.FromHexString('#58606c').toLinearSpace();
      mat.metallic = 0.88;
      mat.roughness = 0.19;
      mat.environmentIntensity = 1.35;
      mat.directIntensity = 1.30;
      mat.specularIntensity = 1.34;
      mat.backFaceCulling = false;
    } else if (mat.name.includes('Wheel_ForgedSpoke')) {
      mat.albedoColor = Color3.FromHexString('#87909e').toLinearSpace();
      mat.metallic = 0.90;
      mat.roughness = 0.17;
      mat.environmentIntensity = 1.35;
      mat.directIntensity = 1.30;
      mat.specularIntensity = 1.34;
    } else if (mat.name.includes('Brake_RotorSteel')) {
      mat.albedoColor = Color3.FromHexString('#8b93a0').toLinearSpace();
      mat.metallic = 0.92;
      mat.roughness = 0.25;
      mat.environmentIntensity = 1.25;
      mat.directIntensity = 1.26;
      mat.specularIntensity = 1.30;
    } else if (mat.name.includes('Brake_CaliperRed')) {
      mat.albedoColor = Color3.FromHexString('#cc1410').toLinearSpace();
      mat.metallic = 0.48;
      mat.roughness = 0.22;
      mat.environmentIntensity = 1.05;
      mat.directIntensity = 1.28;
      mat.specularIntensity = 1.30;
    } else if (mat.name.includes('Plate_White') || mat.name.includes('Lamp_WhiteReverse')) {
      mat.environmentIntensity = 0.50;
      mat.directIntensity = 1.20;
    } else if (mat.name.includes('RacingStripe')) {
      mat.albedoColor = Color3.FromHexString('#171a20').toLinearSpace();
      mat.metallic = 0.22;
      mat.roughness = 0.36;
      mat.environmentIntensity = 0.80;
      mat.specularIntensity = 0.85;
      mat.directIntensity = 1.05;
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.intensity = 0.30;
      mat.clearCoat.roughness = 0.24;
    } else if (mat.name.includes('Trim_GlossBlack')) {
      mat.albedoColor = Color3.FromHexString('#191c22').toLinearSpace();
      mat.metallic = 0.36;
      mat.roughness = 0.13;
      mat.environmentIntensity = 1.15;
      mat.specularIntensity = 1.32;
      mat.directIntensity = 1.25;
      mat.backFaceCulling = false;
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.intensity = 0.85;
      mat.clearCoat.roughness = 0.06;
    } else if (
      mat.name.includes('TailPanel_MatteBlack') ||
      mat.name.includes('Trim_DarkAnodized') ||
      mat.name.includes('RearDiffuser')
    ) {
      mat.albedoColor = new Color3(0.032, 0.035, 0.042);
      mat.metallic = 0.06;
      mat.roughness = 0.74;
      mat.environmentIntensity = 0.32;
      mat.specularIntensity = 0.32;
      mat.directIntensity = 0.96;
      mat.backFaceCulling = false;
      mat.clearCoat.isEnabled = false;
    } else if (mat.name.includes('Interior_Vinyl') || mat.name.includes('Chassis_Steel')) {
      mat.backFaceCulling = false;
    } else if (mat.name.includes('Engine_CastAluminum')) {
      mat.albedoColor = Color3.FromHexString('#9aa3b2').toLinearSpace();
      mat.metallic = 0.86;
      mat.roughness = 0.22;
      mat.environmentIntensity = 1.30;
      mat.directIntensity = 1.28;
    } else if (mat.name.includes('Tire_Rubber')) {
      mat.albedoColor = new Color3(0.034, 0.037, 0.043);
      mat.metallic = 0.0;
      mat.roughness = 0.84;
      mat.environmentIntensity = 0.24;
      mat.specularIntensity = 0.24;
      mat.directIntensity = 0.95;
      mat.clearCoat.isEnabled = false;
    } else if (mat.name.includes('Cabin_Glass_Smoked')) {
      mat.albedoColor = Color3.FromHexString('#141922').toLinearSpace();
      mat.metallic = 0.08;
      mat.roughness = 0.10;
      mat.alpha = 0.84;
      mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
      mat.backFaceCulling = false;
      mat.needDepthPrePass = false;
      mat.environmentIntensity = 1.65;
      mat.directIntensity = 1.35;
      mat.specularIntensity = 1.65;
      mat.zOffset = 0;
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.intensity = 1.0;
      mat.clearCoat.roughness = 0.03;
    } else if (mat.name.includes('Cabin_Glass')) {
      mat.albedoColor = Color3.FromHexString('#18202c').toLinearSpace();
      mat.metallic = 0.08;
      mat.roughness = 0.036;
      mat.alpha = 0.40;
      mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
      mat.backFaceCulling = true;
      mat.needDepthPrePass = false;
      mat.environmentIntensity = 1.50;
      mat.directIntensity = 1.24;
      mat.specularIntensity = 1.55;
      mat.zOffset = 0;
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.intensity = 1.0;
      mat.clearCoat.roughness = 0.03;
    } else if (mat.name.includes('Lamp_Taillight') || mat.name.endsWith('Taillight')) {
      mat.albedoColor = Color3.FromHexString('#420200').toLinearSpace();
      mat.emissiveColor = Color3.FromHexString('#b80a00').toLinearSpace();
      mat.emissiveIntensity = 1.15;
      mat.metallic = 0.04;
      mat.roughness = 0.16;
    } else if (mat.name.includes('Chrome_Mirror')) {
      mat.metallic = 0.98;
      mat.roughness = 0.075;
      mat.environmentIntensity = 1.65;
      mat.directIntensity = 1.34;
      mat.specularIntensity = 1.42;
    }
  }
}

function buildRevolvedRingMesh(
  name: string,
  scene: Scene,
  prof: [number, number][], // [radius, x]
  segs: number,
  flipWinding: boolean,
  mat: Material,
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
      if (!flipWinding) {
        indices.push(a, b, c, a, c, d);
      } else {
        indices.push(a, c, b, a, d, c);
      }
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

  mesh.parent = parent;
  mesh.material = mat;
  mesh.receiveShadows = false;
  return mesh;
}

export function upgradeChallengerWheels(
  rootNode: TransformNode,
  scene: Scene,
  prefix: string,
): void {
  const allNodes = rootNode.getDescendants(false);
  const byClean = (target: string) =>
    allNodes.find((n) => stripPrefix(n.name, prefix) === target);

  // Nudge wheel track slightly outward (+1.2 cm/side) so wider 285/345 tires sit razor-flush to widebody arches
  for (const [suspName, dx] of [
    ['Suspension_FL', 0.012],
    ['Suspension_FR', -0.012],
    ['Suspension_RL', 0.012],
    ['Suspension_RR', -0.012],
  ] as [string, number][]) {
    const node = byClean(suspName);
    if (node instanceof TransformNode) {
      node.position.x += dx;
    }
  }

  // Shared materials per car for deep-dish black wheels & wide tires
  const tireMat = new PBRMaterial(`${prefix}WideTire_Mat`, scene);
  tireMat.albedoColor = new Color3(0.036, 0.039, 0.046);
  tireMat.metallic = 0.0;
  tireMat.roughness = 0.84;
  tireMat.environmentIntensity = 0.24;
  tireMat.specularIntensity = 0.24;
  tireMat.directIntensity = 0.95;
  tireMat.clearCoat.isEnabled = false;

  const barrelMat = new PBRMaterial(`${prefix}DeepDishBlack_Mat`, scene);
  barrelMat.albedoColor = Color3.FromHexString('#151820').toLinearSpace();
  barrelMat.metallic = 0.74;
  barrelMat.roughness = 0.14;
  barrelMat.environmentIntensity = 1.45;
  barrelMat.enableSpecularAntiAliasing = true;
  barrelMat.clearCoat.isEnabled = true;
  barrelMat.clearCoat.intensity = 0.95;
  barrelMat.clearCoat.roughness = 0.05;

  const spokeMat = new PBRMaterial(`${prefix}BlackSpoke_Mat`, scene);
  spokeMat.albedoColor = Color3.FromHexString('#1c202a').toLinearSpace();
  spokeMat.metallic = 0.62;
  spokeMat.roughness = 0.22;
  spokeMat.environmentIntensity = 1.35;
  spokeMat.enableSpecularAntiAliasing = true;
  spokeMat.clearCoat.isEnabled = true;
  spokeMat.clearCoat.intensity = 0.75;
  spokeMat.clearCoat.roughness = 0.10;

  const lugMat = new PBRMaterial(`${prefix}WheelLug_Mat`, scene);
  lugMat.albedoColor = Color3.FromHexString('#d1d5db').toLinearSpace();
  lugMat.metallic = 1.0;
  lugMat.roughness = 0.12;
  lugMat.environmentIntensity = 1.4;
  lugMat.enableSpecularAntiAliasing = true;

  const rotorMat = new PBRMaterial(`${prefix}BigRotor_Mat`, scene);
  rotorMat.albedoColor = Color3.FromHexString('#9ca3af').toLinearSpace();
  rotorMat.metallic = 0.92;
  rotorMat.roughness = 0.24;
  rotorMat.environmentIntensity = 1.25;
  rotorMat.enableSpecularAntiAliasing = true;

  const wheelSpecs: { tag: string; isLeft: boolean; radius: number; width: number }[] = [
    { tag: 'FL', isLeft: true, radius: 0.345, width: 0.285 },
    { tag: 'FR', isLeft: false, radius: 0.345, width: 0.285 },
    { tag: 'RL', isLeft: true, radius: 0.355, width: 0.345 },
    { tag: 'RR', isLeft: false, radius: 0.355, width: 0.345 },
  ];

  for (const spec of wheelSpecs) {
    const wheelNode = byClean(`Wheel_${spec.tag}`);
    if (!(wheelNode instanceof TransformNode)) continue;

    // Hide old Magnum 500 submeshes
    for (const suffix of ['_Tire', '_ChromeBarrel', '_ChromeSpokes', '_DarkInserts', '_BrakeRotor']) {
      const oldPart = byClean(`Wheel_${spec.tag}${suffix}`);
      if (oldPart instanceof AbstractMesh) {
        oldPart.isVisible = false;
      }
    }

    const sign = spec.isLeft ? 1 : -1;
    const hw = spec.width * 0.5;
    const rOuter = spec.radius;
    const rRim = rOuter * 0.785; // Modern widebody 20/21-inch low-profile proportion
    const segs = 40;

    // 1. Wide low-profile radial tire
    const tireProf: [number, number][] = [
      [rRim, -hw * 0.86],
      [rRim + 0.022, -hw * 1.01],
      [rOuter - 0.022, -hw * 0.99],
      [rOuter, -hw * 0.88],
      [rOuter, hw * 0.88],
      [rOuter - 0.022, hw * 0.99],
      [rRim + 0.022, hw * 1.01],
      [rRim, hw * 0.86],
    ];
    buildRevolvedRingMesh(
      `${prefix}Wheel_${spec.tag}_WideTire`,
      scene,
      tireProf,
      segs,
      false,
      tireMat,
      wheelNode,
    );

    // 2. Deep-dish stepped gloss-black outer barrel
    const dishStepX = sign * (hw * 0.14);
    const barrelProf: [number, number][] = [
      [rRim + 0.010, sign * (hw * 0.93)],
      [rRim - 0.015, sign * (hw * 0.93)],
      [rRim - 0.023, sign * (hw * 0.42)],
      [rRim - 0.026, dishStepX],
      [rRim - 0.026, -sign * (hw * 0.78)],
      [rRim + 0.006, -sign * (hw * 0.86)],
      [rRim - 0.008, -sign * (hw * 0.86)],
      [rRim - 0.036, -sign * (hw * 0.76)],
      [rRim - 0.036, dishStepX],
      [rRim - 0.005, sign * (hw * 0.42)],
    ];
    buildRevolvedRingMesh(
      `${prefix}Wheel_${spec.tag}_DeepDishBarrel`,
      scene,
      barrelProf,
      segs,
      !spec.isLeft,
      barrelMat,
      wheelNode,
    );

    // 3. Recessed concave Split-5 (10-spoke Y-pattern) gloss-black spider + center hub
    const spokeParts: Mesh[] = [];
    const hubX = sign * (hw * 0.10);
    const rimAttachX = sign * (hw * 0.20);
    const spokeLen = rRim - 0.052;

    const hub = MeshBuilder.CreateCylinder(
      `${prefix}Hub_${spec.tag}`,
      { diameterTop: 0.118, diameterBottom: 0.132, height: 0.044, tessellation: 20 },
      scene,
    );
    hub.rotation.z = sign * -Math.PI * 0.5;
    hub.position.set(hubX + sign * 0.008, 0, 0);
    spokeParts.push(hub);

    // Inner lip step ring for crisp spoke attachment
    for (let k = 0; k < 5; k++) {
      const baseAng = (k * 72 * Math.PI) / 180;
      for (const splay of [-0.19, 0.19]) {
        const ang = baseAng + splay;
        const rMid = 0.052 + spokeLen * 0.5;
        const yMid = Math.cos(ang) * rMid;
        const zMid = Math.sin(ang) * rMid;

        const branch = MeshBuilder.CreateBox(
          `${prefix}Spk_${spec.tag}_${k}_${splay}`,
          { width: 0.024, height: spokeLen * 1.04, depth: 0.022 },
          scene,
        );
        branch.position.set((hubX + rimAttachX) * 0.5, yMid, zMid);
        // Rotate radial branch in YZ plane and tilt slightly outward into deep barrel (concave dish)
        branch.rotation.set(ang + splay * 0.42, 0, sign * -0.09);
        spokeParts.push(branch);
      }
    }

    const mergedSpokes = Mesh.MergeMeshes(spokeParts, true, true, undefined, false, false);
    if (mergedSpokes) {
      mergedSpokes.name = `${prefix}Wheel_${spec.tag}_BlackSpokes`;
      mergedSpokes.parent = wheelNode;
      mergedSpokes.material = spokeMat;
      mergedSpokes.receiveShadows = false;
    }

    // 4. Center cap ring + 5 bright metallic lug nuts recessed in the deep dish
    const lugParts: Mesh[] = [];
    const capRing = MeshBuilder.CreateCylinder(
      `${prefix}Cap_${spec.tag}`,
      { diameter: 0.056, height: 0.014, tessellation: 18 },
      scene,
    );
    capRing.rotation.z = Math.PI * 0.5;
    capRing.position.set(hubX + sign * 0.032, 0, 0);
    lugParts.push(capRing);

    for (let k = 0; k < 5; k++) {
      const ang = ((k * 72 + 36) * Math.PI) / 180;
      const lug = MeshBuilder.CreateCylinder(
        `${prefix}Lug_${spec.tag}_${k}`,
        { diameter: 0.015, height: 0.022, tessellation: 6 },
        scene,
      );
      lug.rotation.z = Math.PI * 0.5;
      lug.position.set(hubX + sign * 0.028, Math.cos(ang) * 0.046, Math.sin(ang) * 0.046);
      lugParts.push(lug);
    }

    const mergedLugs = Mesh.MergeMeshes(lugParts, true, true, undefined, false, false);
    if (mergedLugs) {
      mergedLugs.name = `${prefix}Wheel_${spec.tag}_LugNuts`;
      mergedLugs.parent = wheelNode;
      mergedLugs.material = lugMat;
      mergedLugs.receiveShadows = false;
    }

    // 5. Large slotted metallic brake rotor clearly visible behind slim black Y-spokes
    const rotor = MeshBuilder.CreateCylinder(
      `${prefix}Wheel_${spec.tag}_BigRotor`,
      { diameter: 0.39, height: 0.022, tessellation: 28 },
      scene,
    );
    rotor.rotation.z = Math.PI * 0.5;
    rotor.position.set(-sign * 0.026, 0, 0);
    rotor.parent = wheelNode;
    rotor.material = rotorMat;
    rotor.receiveShadows = false;
  }
}

export function buildCarUnderbodyFloorpan(
  bodyShell: TransformNode,
  scene: Scene,
  prefix: string,
  isI30: boolean,
  wheelWellsMesh: AbstractMesh | null,
): Mesh | null {
  const mat = new PBRMaterial(`${prefix}Underbody_InteriorFloorMat`, scene);
  mat.albedoColor = Color3.FromHexString('#1b1e24').toLinearSpace();
  mat.metallic = 0.0;
  mat.roughness = 0.85;
  mat.environmentIntensity = 0.28;
  mat.specularIntensity = 0.24;
  mat.directIntensity = 0.95;
  mat.clearCoat.isEnabled = false;
  mat.backFaceCulling = false;

  if (wheelWellsMesh) {
    wheelWellsMesh.material = mat;
  }

  const parts: Mesh[] = [];
  const addPan = (
    name: string,
    width: number,
    height: number,
    depth: number,
    y: number,
    z: number,
  ) => {
    const box = MeshBuilder.CreateBox(
      `${prefix}${name}`,
      { width, height, depth },
      scene,
    );
    box.position.set(0, y, z);
    parts.push(box);
  };

  if (isI30) {
    // Hot Hatch i30 N: fitted inside rocker sills (|x|>=0.711), wheel wells (|x|>=0.420), and strictly clear of rear exhaust bays (|x|~0.485, z=-1.95..-1.75)
    addPan('Underbody_CabinPan', 1.48, 0.030, 1.98, 0.215, 0.0);
    addPan('Underbody_FrontTunnelPan', 0.82, 0.030, 0.78, 0.222, 1.33);
    addPan('Underbody_FrontApronPan', 1.28, 0.028, 0.38, 0.234, 1.86);
    addPan('Underbody_RearAxlePan', 0.80, 0.030, 0.78, 0.222, -1.32);
    addPan('Underbody_RearTrunkPan', 0.72, 0.028, 0.34, 0.242, -1.70);
  } else {
    // Dodge Challenger R/T: fitted inside rocker sills (|x|>=0.713), wheel wells (|x|>=0.440), and strictly clear of rear exhaust bays (|x|~0.505, z=-2.44..-1.85)
    addPan('Underbody_CabinPan', 1.50, 0.030, 2.12, 0.224, 0.04);
    addPan('Underbody_FrontTunnelPan', 0.86, 0.032, 0.80, 0.236, 1.45);
    addPan('Underbody_FrontApronPan', 1.48, 0.030, 0.56, 0.246, 2.07);
    addPan('Underbody_RearAxlePan', 0.82, 0.032, 0.84, 0.236, -1.38);
    addPan('Underbody_RearTrunkPan', 0.68, 0.028, 0.46, 0.252, -2.02);
  }

  const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false);
  if (!merged) return null;
  merged.name = `${prefix}Underbody_Floorpan`;
  merged.parent = bodyShell;
  merged.material = mat;
  merged.receiveShadows = false;
  return merged;
}

export function buildI30InteriorCockpitShell(
  bodyShell: TransformNode,
  scene: Scene,
  prefix: string,
): Mesh | null {
  const mat = new PBRMaterial(`${prefix}Interior_CockpitLiner_Mat`, scene);
  mat.albedoColor = new Color3(0.032, 0.035, 0.042);
  mat.metallic = 0.0;
  mat.roughness = 0.86;
  mat.environmentIntensity = 0.22;
  mat.specularIntensity = 0.18;
  mat.directIntensity = 0.85;
  mat.clearCoat.isEnabled = false;
  mat.backFaceCulling = false;

  const parts: Mesh[] = [];
  const addBox = (
    name: string,
    width: number,
    height: number,
    depth: number,
    x: number,
    y: number,
    z: number,
  ) => {
    const box = MeshBuilder.CreateBox(`${prefix}${name}`, { width, height, depth }, scene);
    box.position.set(x, y, z);
    parts.push(box);
  };

  // Front firewall bulkhead sealing engine bay / front wheel wells from cabin
  addBox('Cabin_Firewall', 1.38, 0.64, 0.03, 0, 0.55, 0.80);

  // Rocker sill inner ledges under front doors (preserves door opening swing)
  for (const sign of [1, -1]) {
    addBox(`Cabin_SillLedge_${sign}`, 0.03, 0.08, 1.12, sign * 0.71, 0.265, 0.26);
    // Rear door inner trim wall (B-pillar z=-0.30 back to rear wheelhouse z=-0.94)
    addBox(`Cabin_RearDoorWall_${sign}`, 0.03, 0.69, 0.64, sign * 0.695, 0.575, -0.62);
    // Upper rear quarter trim wall above rear wheelhouse & below vigia/beltline
    addBox(`Cabin_QuarterWallFwd_${sign}`, 0.03, 0.26, 0.42, sign * 0.67, 0.79, -1.15);
    addBox(`Cabin_QuarterWallAft_${sign}`, 0.03, 0.24, 0.36, sign * 0.60, 0.78, -1.54);
    // Inner rear wheelhouse vertical side walls facing cargo bay
    addBox(`Cabin_WheelhouseWall_${sign}`, 0.03, 0.45, 0.78, sign * 0.415, 0.455, -1.33);
  }

  // Rear cargo floor pan, parcel shelf behind rear bench, and tailgate inner bulkhead
  addBox('Cabin_CargoFloor', 0.84, 0.03, 0.86, 0, 0.235, -1.39);
  addBox('Cabin_RearParcelShelf', 1.18, 0.026, 0.74, 0, 0.65, -1.43);
  addBox('Cabin_TailgateBulkhead', 1.04, 0.52, 0.03, 0, 0.64, -1.78);

  // Curved dark matte roof headliner tucked 2.6-3.9 cm below Roof_And_Pillars
  const headlinerStations: [number, number, number, number][] = [
    [0.20, 0.50, 1.294, 1.272],
    [-0.34, 0.51, 1.322, 1.292],
    [-0.96, 0.49, 1.288, 1.258],
    [-1.42, 0.45, 1.222, 1.194],
  ];
  const hlPos: number[] = [];
  const hlUvs: number[] = [];
  const hlIdx: number[] = [];
  for (let i = 0; i < headlinerStations.length; i++) {
    const [z, hw, yCenter, yEdge] = headlinerStations[i];
    const vCoord = i / Math.max(1, headlinerStations.length - 1);
    hlPos.push(-hw, yEdge, z, 0, yCenter, z, hw, yEdge, z);
    hlUvs.push(0, vCoord, 0.5, vCoord, 1, vCoord);
  }
  for (let i = 0; i < headlinerStations.length - 1; i++) {
    const r0 = i * 3;
    const r1 = (i + 1) * 3;
    hlIdx.push(r0, r0 + 1, r1 + 1, r0, r1 + 1, r1);
    hlIdx.push(r0 + 1, r0 + 2, r1 + 2, r0 + 1, r1 + 2, r1 + 1);
  }
  const hlNorm: number[] = [];
  VertexData.ComputeNormals(hlPos, hlIdx, hlNorm, { useRightHandedSystem: true });
  const headliner = new Mesh(`${prefix}Cabin_Headliner`, scene);
  const hlVd = new VertexData();
  hlVd.positions = hlPos;
  hlVd.normals = hlNorm;
  hlVd.uvs = hlUvs;
  hlVd.indices = hlIdx;
  hlVd.applyToMesh(headliner, false);
  parts.push(headliner);

  const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false);
  if (!merged) return null;
  merged.name = `${prefix}Cabin_InteriorShell`;
  merged.parent = bodyShell;
  merged.material = mat;
  merged.receiveShadows = false;
  return merged;
}
