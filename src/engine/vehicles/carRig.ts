import {
  AbstractMesh,
  Color3,
  DynamicTexture,
  Effect,
  Engine,
  Material,
  Matrix,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Quaternion,
  Scene,
  ShaderMaterial,
  TransformNode,
  Vector3,
  VertexBuffer,
  VertexData,
} from '@babylonjs/core';
import {
  buildCarUnderbodyFloorpan,
  buildI30InteriorCockpitShell,
  clearQuatForEuler,
  stripPrefix,
  upgradeChallengerGeometryAndOutlines,
  upgradeChallengerPaintAndGlass,
  upgradeChallengerRearDiffuserAndExhaust,
  upgradeChallengerSpoilerAndStripes,
  upgradeChallengerTaillights,
  upgradeChallengerWheels,
  upgradeChallengerWidebody,
} from './challengerUpgrades';
import type { CarModelId, CarRig } from './vehicleSpecs';
import { CAR_SPECS } from './vehicleSpecs';

export const FRONT_RADIUS = 0.345;
export const REAR_RADIUS = 0.355;
export const TAILLIGHT_NORMAL_EMISSIVE = Color3.FromHexString('#b80a00').toLinearSpace();
export const TAILLIGHT_BRAKE_EMISSIVE = Color3.FromHexString('#ff1100').toLinearSpace();

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * The Blender Urus export ships per-face (flat) normals, which turns the clearcoat into faceted
 * origami. Rebuild angle-limited smooth normals at runtime (57° crease threshold) so curved body
 * panels shade continuously while hard edges stay crisp. Runs on any GLB revision.
 */
function smoothUrusNormals(rootNode: TransformNode): void {
  for (const mesh of rootNode.getChildMeshes(false)) {
    if (!(mesh instanceof Mesh)) continue;
    const positions = mesh.getVerticesData(VertexBuffer.PositionKind);
    const indices = mesh.getIndices();
    const normals = mesh.getVerticesData(VertexBuffer.NormalKind);
    if (!positions || !indices || !normals || indices.length < 3) continue;
    if (normals.length !== positions.length) continue;
    // Newer Urus GLBs already ship split smooth normals (hard edges baked at export); only
    // recompute when the mesh is really flat-shaded (~3 unique verts per triangle).
    if (normals.length / 3 <= (indices.length / 3) * 2.2) continue;

    const vCount = positions.length / 3;
    const faceCount = Math.floor(indices.length / 3);
    const faceNormals = new Float32Array(faceCount * 3);
    for (let f = 0; f < faceCount; f++) {
      const i0 = indices[f * 3] * 3;
      const i1 = indices[f * 3 + 1] * 3;
      const i2 = indices[f * 3 + 2] * 3;
      const ax = positions[i1] - positions[i0];
      const ay = positions[i1 + 1] - positions[i0 + 1];
      const az = positions[i1 + 2] - positions[i0 + 2];
      const bx = positions[i2] - positions[i0];
      const by = positions[i2 + 1] - positions[i0 + 1];
      const bz = positions[i2 + 2] - positions[i0 + 2];
      faceNormals[f * 3] = ay * bz - az * by;
      faceNormals[f * 3 + 1] = az * bx - ax * bz;
      faceNormals[f * 3 + 2] = ax * by - ay * bx;
    }

    const keyOf = (vi: number): string =>
      `${Math.round(positions[vi * 3] * 2000)},${Math.round(positions[vi * 3 + 1] * 2000)},${Math.round(positions[vi * 3 + 2] * 2000)}`;
    const posFaces = new Map<string, number[]>();
    for (let f = 0; f < faceCount; f++) {
      for (let k = 0; k < 3; k++) {
        const key = keyOf(indices[f * 3 + k]);
        let list = posFaces.get(key);
        if (!list) {
          list = [];
          posFaces.set(key, list);
        }
        if (list[list.length - 1] !== f) list.push(f);
      }
    }

    const out = new Float32Array(normals.length);
    const cosThreshold = 0.55; // ~57°: average adjacent faces below this crease angle
    for (let v = 0; v < vCount; v++) {
      const rnx = normals[v * 3];
      const rny = normals[v * 3 + 1];
      const rnz = normals[v * 3 + 2];
      const rl = Math.hypot(rnx, rny, rnz) || 1;
      const ux = rnx / rl;
      const uy = rny / rl;
      const uz = rnz / rl;
      const faces = posFaces.get(keyOf(v));
      if (!faces) {
        out[v * 3] = ux;
        out[v * 3 + 1] = uy;
        out[v * 3 + 2] = uz;
        continue;
      }
      let sx = 0;
      let sy = 0;
      let sz = 0;
      for (const f of faces) {
        let fx = faceNormals[f * 3];
        let fy = faceNormals[f * 3 + 1];
        let fz = faceNormals[f * 3 + 2];
        const fl = Math.hypot(fx, fy, fz);
        if (fl < 1e-12) continue;
        fx /= fl;
        fy /= fl;
        fz /= fl;
        if (fx * ux + fy * uy + fz * uz >= cosThreshold) {
          sx += fx * fl;
          sy += fy * fl;
          sz += fz * fl;
        }
      }
      const sl = Math.hypot(sx, sy, sz);
      if (sl > 1e-9) {
        out[v * 3] = sx / sl;
        out[v * 3 + 1] = sy / sl;
        out[v * 3 + 2] = sz / sl;
      } else {
        out[v * 3] = ux;
        out[v * 3 + 1] = uy;
        out[v * 3 + 2] = uz;
      }
    }
    mesh.setVerticesData(VertexBuffer.NormalKind, out, false, 3);
  }
}

/**
 * Recomputes the 4 quad-exhaust mouth centres from the loaded Urus GLB (BodyShell-local) so smoke
 * and flames spawn at the real bores even when the model mesh names/dimensions are rebuilt.
 * Bores mesh is preferred (flat mouth discs); falls back to the tips mesh.
 */
function syncUrusExhaustTips(rootNode: TransformNode, bodyShell: TransformNode | null): void {
  const meshes = rootNode.getChildMeshes(false);
  const exhaustMesh =
    meshes.find((m) => /exhaust/i.test(m.name || '') && /bore/i.test(m.name || '')) ??
    meshes.find((m) => /exhaust/i.test(m.name || '') && /tip/i.test(m.name || ''));
  if (!exhaustMesh) return;
  const raw = exhaustMesh.getVerticesData(VertexBuffer.PositionKind);
  if (!raw || raw.length < 36) return;

  const world = exhaustMesh.computeWorldMatrix(true);
  let local = world;
  if (bodyShell) {
    bodyShell.computeWorldMatrix(true);
    local = world.multiply(Matrix.Invert(bodyShell.getWorldMatrix()));
  }
  const pts: Vector3[] = [];
  const tmp = new Vector3();
  for (let i = 0; i + 2 < raw.length; i += 3) {
    Vector3.TransformCoordinatesFromFloatsToRef(raw[i], raw[i + 1], raw[i + 2], local, tmp);
    pts.push(tmp.clone());
  }

  const xVals = Array.from(new Set(pts.map((p) => Math.round(p.x * 1000) / 1000))).sort((a, b) => a - b);
  if (xVals.length < 4) return;
  const clusters: number[][] = [];
  let current: number[] = [xVals[0]];
  for (let i = 1; i < xVals.length; i++) {
    if (xVals[i] - current[current.length - 1] > 0.02) {
      clusters.push(current);
      current = [xVals[i]];
    } else {
      current.push(xVals[i]);
    }
  }
  clusters.push(current);
  if (clusters.length !== 4) return;

  const tips: Array<readonly [number, number, number]> = clusters.map((c) => {
    const lo = c[0];
    const hi = c[c.length - 1];
    const cx = (lo + hi) / 2;
    const tol = (hi - lo) / 2 + 0.002;
    let minY = Infinity;
    let maxY = -Infinity;
    let minZ = Infinity;
    for (const p of pts) {
      if (p.x < cx - tol || p.x > cx + tol) continue;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
      if (p.z < minZ) minZ = p.z;
    }
    const round3 = (v: number) => Math.round(v * 1000) / 1000;
    return [round3(cx), round3((minY + maxY) / 2), round3(minZ + 0.02)] as const;
  });
  tips.sort((a, b) => a[0] - b[0]);
  (CAR_SPECS.urus as { exhaustTips: ReadonlyArray<readonly [number, number, number]> }).exhaustTips = tips;
}

/**
 * Urus luxury look: deep jet-black mirror clearcoat paint, smoked glass, piano-black trim,
 * bright machined wheels/chrome, matte tires and saturated red calipers.
 * Idempotent: safe to call both during rig extraction and again after the low-poly car material pass.
 */
export function applyUrusStudioLook(rootNode: TransformNode): void {
  const seen = new Set<Material>();
  for (const mesh of rootNode.getChildMeshes(false)) {
    const mat = mesh.material;
    if (!(mat instanceof PBRMaterial) || seen.has(mat)) continue;
    seen.add(mat);
    const matName = (mat.name || '').toLowerCase();
    const meshName = (mesh.name || '').toLowerCase();

    mat.enableSpecularAntiAliasing = true;

    if (matName.includes('carpaint_urusnero')) {
      // Deep jet-black metallic obsidian base + mirror clearcoat.
      mat.albedoColor = Color3.FromHexString('#141820').toLinearSpace();
      mat.metallic = 0.50;
      mat.roughness = 0.11;
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.intensity = 1.0;
      mat.clearCoat.roughness = 0.03;
      mat.clearCoat.indexOfRefraction = 1.52;
      mat.environmentIntensity = 1.55;
      mat.specularIntensity = 1.42;
      mat.directIntensity = 1.32;
      mat.backFaceCulling = true;
      mat.alpha = 1;
      mat.transparencyMode = PBRMaterial.PBRMATERIAL_OPAQUE;
    } else if (matName.includes('cabin_glass') || matName.includes('glass')) {
      // Smoked privacy glass: nearly black, very low roughness, clearcoat sheen.
      mat.albedoColor = Color3.FromHexString('#0d121a').toLinearSpace();
      mat.metallic = 0.12;
      mat.roughness = 0.045;
      mat.alpha = 0.88;
      mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
      mat.backFaceCulling = false;
      mat.needDepthPrePass = false;
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.intensity = 1.0;
      mat.clearCoat.roughness = 0.025;
      mat.environmentIntensity = 1.65;
      mat.specularIntensity = 1.45;
      mat.directIntensity = 1.28;
    } else if (matName.includes('chrome_mirror')) {
      mat.albedoColor = Color3.FromHexString('#d2d7de').toLinearSpace();
      mat.metallic = 1.0;
      mat.roughness = 0.06;
      mat.environmentIntensity = 1.75;
      mat.specularIntensity = 1.40;
      mat.directIntensity = 1.32;
    } else if (matName.includes('wheel_machinedlip')) {
      mat.albedoColor = Color3.FromHexString('#ccd1d8').toLinearSpace();
      mat.metallic = 1.0;
      mat.roughness = 0.07;
      mat.environmentIntensity = 1.75;
      mat.specularIntensity = 1.40;
      mat.directIntensity = 1.32;
    } else if (matName.includes('wheel_darkpocket')) {
      mat.albedoColor = Color3.FromHexString('#181c24').toLinearSpace();
      mat.metallic = 0.65;
      mat.roughness = 0.16;
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.intensity = 0.70;
      mat.clearCoat.roughness = 0.07;
      mat.environmentIntensity = 1.35;
      mat.specularIntensity = 1.32;
      mat.directIntensity = 1.26;
    } else if (matName.includes('exhaust_heatsteel')) {
      mat.albedoColor = Color3.FromHexString('#7a808a').toLinearSpace();
      mat.metallic = 0.96;
      mat.roughness = 0.14;
      mat.environmentIntensity = 1.55;
      mat.specularIntensity = 1.35;
      mat.directIntensity = 1.30;
    } else if (matName.includes('trim_glossblack')) {
      // Anodized piano black metallic trim (window surrounds, grille slats, spoiler, mirrors).
      mat.albedoColor = Color3.FromHexString('#191c22').toLinearSpace();
      mat.metallic = 0.36;
      mat.roughness = 0.13;
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.intensity = 0.85;
      mat.clearCoat.roughness = 0.06;
      mat.environmentIntensity = 1.28;
      mat.specularIntensity = 1.35;
      mat.directIntensity = 1.26;
      mat.backFaceCulling = false;
    } else if (matName.includes('trim_darkanodized')) {
      mat.metallic = 0.70;
      mat.roughness = 0.28;
      mat.environmentIntensity = 1.15;
      mat.directIntensity = 1.24;
    } else if (matName.includes('tire_rubber') || matName.includes('rubber')) {
      mat.albedoColor = new Color3(0.034, 0.037, 0.043);
      mat.metallic = 0;
      mat.roughness = 0.84;
      mat.environmentIntensity = 0.26;
      mat.specularIntensity = 0.26;
      mat.directIntensity = 0.96;
      mat.clearCoat.isEnabled = false;
    } else if (matName.includes('brake_caliperred') || matName.includes('caliper')) {
      mat.albedoColor = Color3.FromHexString('#c20f0a').toLinearSpace();
      mat.metallic = 0.48;
      mat.roughness = 0.20;
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.intensity = 0.80;
      mat.clearCoat.roughness = 0.07;
      mat.environmentIntensity = 1.25;
      mat.specularIntensity = 1.35;
      mat.directIntensity = 1.30;
    } else if (matName.includes('brake_rotorsteel') || matName.includes('rotor')) {
      mat.albedoColor = Color3.FromHexString('#8b9099').toLinearSpace();
      mat.metallic = 0.92;
      mat.roughness = 0.25;
      mat.environmentIntensity = 1.35;
      mat.specularIntensity = 1.32;
      mat.directIntensity = 1.28;
    } else if (matName.includes('accent_sportred') || matName.includes('accent')) {
      mat.albedoColor = Color3.FromHexString('#dc2626').toLinearSpace();
      mat.metallic = 0.46;
      mat.roughness = 0.19;
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.intensity = 0.85;
      mat.clearCoat.roughness = 0.065;
      mat.environmentIntensity = 1.20;
      mat.specularIntensity = 1.30;
      mat.directIntensity = 1.28;
    } else if (
      matName.includes('lamp_headlight') ||
      meshName.includes('headlightlamps')
    ) {
      mat.albedoColor = Color3.FromHexString('#eef5ff').toLinearSpace();
      mat.metallic = 0.05;
      mat.roughness = 0.05;
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.intensity = 1.0;
      mat.clearCoat.roughness = 0.02;
      mat.environmentIntensity = 1.4;
      mat.specularIntensity = 1.30;
      mat.directIntensity = 1.22;
      if (mat.emissiveColor.r === 0 && mat.emissiveColor.g === 0 && mat.emissiveColor.b === 0) {
        mat.emissiveColor = Color3.FromHexString('#eaf4ff').toLinearSpace();
      }
    } else if (
      matName.includes('lamp_taillight') ||
      matName.includes('taillight') ||
      meshName.includes('taillightlamps')
    ) {
      // Emissive colour/intensity are animated per-frame by the controller (normal vs brake).
      mat.albedoColor = Color3.FromHexString('#3a0200').toLinearSpace();
      mat.metallic = 0.1;
      mat.roughness = 0.09;
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.intensity = 1.0;
      mat.clearCoat.roughness = 0.02;
      mat.environmentIntensity = 1.45;
      mat.specularIntensity = 1.35;
      mat.directIntensity = 1.22;
    } else if (matName.includes('lamp_whitereverse')) {
      mat.albedoColor = Color3.FromHexString('#cfd2d4').toLinearSpace();
      mat.metallic = 0;
      mat.roughness = 0.25;
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.intensity = 0.5;
      mat.clearCoat.roughness = 0.08;
      mat.environmentIntensity = 1.1;
      mat.directIntensity = 1.12;
    } else if (matName.includes('plate_white')) {
      mat.albedoColor = Color3.FromHexString('#d6d8d6').toLinearSpace();
      mat.metallic = 0;
      mat.roughness = 0.45;
      mat.environmentIntensity = 0.72;
      mat.directIntensity = 1.12;
    } else if (matName.includes('tailpanel_matteblack') || matName.includes('matteblack')) {
      mat.albedoColor = Color3.FromHexString('#1e2126').toLinearSpace();
      mat.metallic = 0;
      mat.roughness = 0.78;
      mat.environmentIntensity = 0.32;
      mat.specularIntensity = 0.32;
      mat.directIntensity = 0.98;
      mat.clearCoat.isEnabled = false;
    } else if (matName.includes('interior_vinyl') || matName.includes('interior')) {
      mat.roughness = 0.85;
      mat.metallic = 0;
      mat.environmentIntensity = 0.4;
      mat.directIntensity = 1.15;
      mat.clearCoat.isEnabled = false;
    } else if (matName.includes('suspension_spring') || matName.includes('chassis_steel')) {
      mat.environmentIntensity = 0.85;
      mat.directIntensity = 1.22;
    }
  }
}

export function extractCarRig(
  rootNode: TransformNode,
  prefix = 'player_',
): CarRig {
  const allNodes = [rootNode, ...rootNode.getDescendants(false)];
  const nodeMap = new Map<string, TransformNode>();
  const meshMap = new Map<string, AbstractMesh>();

  for (const n of allNodes) {
    const clean = stripPrefix(n.name, prefix);
    if (n instanceof AbstractMesh) {
      meshMap.set(clean, n);
    }
    if (n instanceof TransformNode) {
      nodeMap.set(clean, n);
    }
  }

  const byName = (name: string): TransformNode | null => nodeMap.get(name) ?? null;
  const meshByName = (name: string): AbstractMesh | null => meshMap.get(name) ?? null;

  const suspFL = byName('Suspension_FL');
  const suspFR = byName('Suspension_FR');
  const suspRL = byName('Suspension_RL');
  const suspRR = byName('Suspension_RR');
  const bodyShell = byName('BodyShell');
  const interiorGroup = byName('InteriorGroup');
  const doorFL = byName('Door_FL_Pivot');
  const doorFR = byName('Door_FR_Pivot');
  const steerFL = byName('SteerKnuckle_FL');
  const steerFR = byName('SteerKnuckle_FR');
  const wheelFL = byName('Wheel_FL');
  const wheelFR = byName('Wheel_FR');
  const wheelRL = byName('Wheel_RL');
  const wheelRR = byName('Wheel_RR');

  // Clear glTF quaternions on Euler-animated nodes once at setup
  [
    bodyShell,
    interiorGroup,
    doorFL,
    doorFR,
    suspFL,
    suspFR,
    suspRL,
    suspRR,
    steerFL,
    steerFR,
    wheelFL,
    wheelFR,
    wheelRL,
    wheelRR,
  ].forEach(clearQuatForEuler);

  const isBaja =
    prefix.toLowerCase().includes('baja') ||
    (rootNode.name || '').toLowerCase().includes('baja') ||
    meshByName('RollCage_SantoAntonio') !== null;

  if (bodyShell && interiorGroup && interiorGroup.parent !== bodyShell) {
    interiorGroup.setParent(bodyShell);
  }
  if (isBaja && bodyShell) {
    const rollCageGroup = byName('RollCageGroup');
    const mechanicsGroup = byName('MechanicsGroup');
    if (rollCageGroup && rollCageGroup.parent !== bodyShell) {
      rollCageGroup.setParent(bodyShell);
    }
    if (mechanicsGroup && mechanicsGroup.parent !== bodyShell) {
      mechanicsGroup.setParent(bodyShell);
    }
  }

  const isI30 =
    prefix.toLowerCase().includes('i30') ||
    (rootNode.name || '').toLowerCase().includes('i30') ||
    meshByName('RearHatch_Emblem') !== null;

  const isPorsche =
    prefix.toLowerCase().includes('porsche') ||
    (rootNode.name || '').toLowerCase().includes('porsche') ||
    nodeMap.has('Porsche_930_Turbo_Root') ||
    nodeMap.has('Porsche_911_Root');

  const isUrus =
    prefix.toLowerCase().includes('urus') ||
    (rootNode.name || '').toLowerCase().includes('urus') ||
    nodeMap.has('Lamborghini_Urus_Root') ||
    nodeMap.has('Urus_Root');

  const isRally =
    prefix.toLowerCase().includes('carro_rally') ||
    (rootNode.name || '').toLowerCase().includes('carro_rally') ||
    nodeMap.has('Carro_Rally_Root');

  if (isUrus || isI30 || isRally) {
    // Protect luxury/performance models from the generic low-poly car pass that runs right after extractCarRig
    // (in studioScene.mountPlayerCarRoot): keep authored smooth normals instead of faceting every mesh,
    // and keep real detail meshes (e.g. Hood_CreaseLines) that the pass would otherwise dispose of.
    for (const mesh of rootNode.getChildMeshes(false)) {
      if (/creaselines|outline/i.test(mesh.name || '')) {
        mesh.name = (mesh.name || '')
          .replace(/creaselines/gi, 'TrimLines')
          .replace(/outline/gi, 'EdgeDetail');
      }
      if (mesh instanceof Mesh) {
        (mesh as unknown as { convertToFlatShadedMesh: () => Mesh }).convertToFlatShadedMesh = () => mesh;
      }
    }
    if (!isRally) smoothUrusNormals(rootNode);
  }

  if (bodyShell && !isBaja && !isPorsche && !isRally && !meshByName('Underbody_Floorpan')) {
    const floorpan = buildCarUnderbodyFloorpan(
      bodyShell,
      rootNode.getScene(),
      prefix,
      isI30,
      meshByName('WheelWells_Inner'),
    );
    if (floorpan) {
      meshMap.set('Underbody_Floorpan', floorpan);
    }
  }
  if (bodyShell && isI30 && !meshByName('Cabin_InteriorShell')) {
    const cockpitShell = buildI30InteriorCockpitShell(
      bodyShell,
      rootNode.getScene(),
      prefix,
    );
    if (cockpitShell) {
      meshMap.set('Cabin_InteriorShell', cockpitShell);
    }
  }

  let headlightMat: PBRMaterial | null = null;
  let taillightMat: PBRMaterial | null = null;

  if (isPorsche) {
    const scaleAlbedo = (mat: PBRMaterial, factor: number, minFloor = 0) => {
      const c = mat.albedoColor;
      if (!c) return;
      c.r = clamp(Math.max(c.r * factor, minFloor), 0, 1);
      c.g = clamp(Math.max(c.g * factor, minFloor), 0, 1);
      c.b = clamp(Math.max(c.b * factor, minFloor), 0, 1);
    };
    const visitedPorscheMats = new Set<Material>();
    for (const mesh of rootNode.getChildMeshes(false)) {
      mesh.receiveShadows = false;
      if (typeof mesh.disableEdgesRendering === 'function') {
        mesh.disableEdgesRendering();
      }
      const mat = mesh.material;
      if (!mat) continue;
      if ('wireframe' in mat) {
        (mat as { wireframe: boolean }).wireframe = false;
      }
      if ('pointsCloud' in mat) {
        (mat as { pointsCloud: boolean }).pointsCloud = false;
      }
      if (!(mat instanceof PBRMaterial) || visitedPorscheMats.has(mat)) continue;
      visitedPorscheMats.add(mat);
      mat.enableSpecularAntiAliasing = true;
      mat.directIntensity = 1.62;

      if (mat.name.endsWith('CarPaint_PorscheSilver')) {
        // Liquid Porsche Silver metallic with glossy automotive clearcoat
        mat.albedoColor = Color3.FromHexString('#c8d0dc').toLinearSpace();
        mat.metallic = 0.68;
        mat.roughness = 0.17;
        mat.clearCoat.isEnabled = true;
        mat.clearCoat.intensity = 0.85;
        mat.clearCoat.roughness = 0.055;
        mat.clearCoat.indexOfRefraction = 1.50;
        mat.directIntensity = 1.30;
        mat.environmentIntensity = 1.40;
        mat.specularIntensity = 1.35;
      } else if (mat.name === 'paint') {
        // Crisp bright Porsche Silver metallic
        mat.albedoColor = Color3.FromHexString('#c8d0dc').toLinearSpace();
        mat.metallic = 0.68;
        mat.roughness = 0.17;
        mat.ambientTextureStrength = 0.45;
        mat.clearCoat.isEnabled = true;
        mat.clearCoat.intensity = 0.85;
        mat.clearCoat.roughness = 0.055;
        mat.clearCoat.indexOfRefraction = 1.50;
        mat.directIntensity = 1.30;
        mat.environmentIntensity = 1.40;
        mat.specularIntensity = 1.35;
      } else if (mat.name === 'coat') {
        // Original coat mesh blends a dark grey surface grime texture over the whole shell
        mat.albedoColor = Color3.White();
        mat.alpha = 0.04;
        mat.environmentIntensity = 1.05;
      } else if (mat.name.endsWith('Wheel_PorscheGunmetal')) {
        mat.albedoColor = Color3.FromHexString('#3c4350').toLinearSpace();
        mat.metallic = 0.82;
        mat.roughness = 0.20;
        mat.environmentIntensity = 1.35;
      } else if (mat.name.endsWith('Wheel_MachinedLip') || mat.name.endsWith('Chrome_Mirror')) {
        mat.metallic = 0.94;
        mat.roughness = 0.11;
        mat.environmentIntensity = 1.50;
      } else if (mat.name.endsWith('Brake_CaliperRed')) {
        mat.albedoColor = Color3.FromHexString('#c9140e').toLinearSpace();
        mat.metallic = 0.48;
        mat.roughness = 0.22;
      } else if (mat.name.endsWith('Trim_RedReflector')) {
        mat.albedoColor = Color3.FromHexString('#620504').toLinearSpace();
        mat.metallic = 0.14;
        mat.roughness = 0.18;
        mat.emissiveColor = Color3.FromHexString('#360301').toLinearSpace();
        mat.emissiveIntensity = 0.28;
        mat.environmentIntensity = 1.05;
      } else if (mat.name === '930_rim') {
        scaleAlbedo(mat, 1.24);
        mat.metallic = 0.88;
        if (typeof mat.roughness === 'number') {
          mat.roughness = Math.min(mat.roughness, 0.24);
        }
        mat.environmentIntensity = 1.55;
        mat.specularIntensity = 1.42;
      } else if (mat.name === '930_chromes') {
        scaleAlbedo(mat, 1.20);
        mat.metallic = 0.96;
        if (typeof mat.roughness === 'number') {
          mat.roughness = Math.min(mat.roughness, 0.18);
        }
        mat.environmentIntensity = 1.65;
      } else if (mat.name === '930_plastics') {
        scaleAlbedo(mat, 1.22);
        mat.environmentIntensity = 0.85;
      } else if (mat.name === '930_tire') {
        scaleAlbedo(mat, 1.22);
        mat.environmentIntensity = 0.55;
      } else if (mat.name === '930_stickers') {
        scaleAlbedo(mat, 1.25);
        mat.environmentIntensity = 1.05;
      } else if (mat.name === 'plate') {
        scaleAlbedo(mat, 1.28);
        mat.environmentIntensity = 0.85;
      } else if (mat.name === '930_wunderbaum') {
        scaleAlbedo(mat, 1.22);
        mat.environmentIntensity = 0.85;
      } else if (mat.name === 'glass') {
        mat.directIntensity = 1.35;
        mat.environmentIntensity = 1.45;
        mat.specularIntensity = 1.40;
      } else if (mat.name === 'black' || mat.name === 'material_0') {
        mat.directIntensity = 1.30;
        mat.environmentIntensity = 0.65;
      } else {
        mat.environmentIntensity = 1.0;
      }

      if (mat.name.endsWith('Lamp_Headlight_930')) {
        mat.emissiveColor = Color3.FromHexString('#ffefd1').toLinearSpace();
        mat.emissiveIntensity = 1.1;
        headlightMat = mat;
      } else if (mat.name.endsWith('Lamp_Taillight_930')) {
        mat.emissiveColor.copyFrom(TAILLIGHT_NORMAL_EMISSIVE);
        mat.emissiveIntensity = 0.75;
        taillightMat = mat;
      }
    }
    if (!rootNode.rotationQuaternion) {
      rootNode.rotationQuaternion = Quaternion.Identity();
    }
  } else if (isRally) {
    // Blender-made silver rally car: glossy metallic paint, smoked glass, chrome/silver trim,
    // dark 10-spoke rally wheels and independent headlight / taillight emissive materials.
    const visitedRallyMats = new Set<Material>();
    for (const mesh of rootNode.getChildMeshes(false)) {
      mesh.receiveShadows = false;
      if (typeof mesh.disableEdgesRendering === 'function') {
        mesh.disableEdgesRendering();
      }
      const mat = mesh.material;
      if (!mat) continue;
      if ('wireframe' in mat) {
        (mat as { wireframe: boolean }).wireframe = false;
      }
      if ('pointsCloud' in mat) {
        (mat as { pointsCloud: boolean }).pointsCloud = false;
      }
      if (!(mat instanceof PBRMaterial) || visitedRallyMats.has(mat)) continue;
      visitedRallyMats.add(mat);
      mat.enableSpecularAntiAliasing = true;
      mat.backFaceCulling = false;
      const matName = (mat.name || '').toLowerCase();
      const meshName = (mesh.name || '').toLowerCase();

      if (matName.includes('pintura_prata')) {
        mat.albedoColor = Color3.FromHexString('#d2d6dd').toLinearSpace();
        mat.metallic = 0.5;
        mat.roughness = 0.24;
        mat.clearCoat.isEnabled = true;
        mat.clearCoat.intensity = 0.88;
        mat.clearCoat.roughness = 0.055;
        mat.clearCoat.indexOfRefraction = 1.5;
        mat.environmentIntensity = 1.38;
        mat.specularIntensity = 1.34;
        mat.directIntensity = 1.3;
      } else if (matName.includes('vidro')) {
        mat.albedoColor = Color3.FromHexString('#10161f').toLinearSpace();
        mat.metallic = 0.08;
        mat.roughness = 0.16;
        mat.alpha = 0.92;
        mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
        mat.backFaceCulling = false;
        mat.needDepthPrePass = false;
        mat.clearCoat.isEnabled = true;
        mat.clearCoat.intensity = 0.6;
        mat.clearCoat.roughness = 0.09;
        mat.environmentIntensity = 1.36;
        mat.specularIntensity = 1.24;
        mat.directIntensity = 1.22;
      } else if (matName.includes('placa_branca')) {
        mat.albedoColor = Color3.FromHexString('#c4c5be').toLinearSpace();
        mat.metallic = 0;
        mat.roughness = 0.52;
        mat.environmentIntensity = 0.78;
        mat.specularIntensity = 0.72;
        mat.directIntensity = 1.1;
        mat.clearCoat.isEnabled = false;
      } else if (matName.includes('roda_raios')) {
        mat.albedoColor = Color3.FromHexString('#666d78').toLinearSpace();
        mat.metallic = 0.86;
        mat.roughness = 0.24;
        mat.environmentIntensity = 1.45;
        mat.specularIntensity = 1.38;
        mat.directIntensity = 1.3;
        mat.clearCoat.isEnabled = true;
        mat.clearCoat.intensity = 0.25;
        mat.clearCoat.roughness = 0.08;
      } else if (matName.includes('preto_fosco') || matName.includes('grade_escura') || matName.includes('intercooler')) {
        mat.metallic = matName.includes('intercooler') ? 0.68 : 0.12;
        mat.roughness = matName.includes('intercooler') ? 0.4 : 0.62;
        mat.environmentIntensity = 0.45;
        mat.specularIntensity = 0.55;
        mat.directIntensity = 1.0;
        mat.clearCoat.isEnabled = false;
      } else if (matName.includes('aletas_grade') || matName.includes('metal_escapamento')) {
        mat.metallic = 0.86;
        mat.roughness = 0.3;
        mat.environmentIntensity = 1.32;
        mat.specularIntensity = 1.32;
        mat.directIntensity = 1.26;
      } else if (matName.includes('aro_brilhante')) {
        mat.albedoColor = Color3.FromHexString('#d3d7de').toLinearSpace();
        mat.metallic = 0.96;
        mat.roughness = 0.12;
        mat.environmentIntensity = 1.58;
        mat.specularIntensity = 1.42;
        mat.directIntensity = 1.32;
      } else if (matName.includes('roda_escura')) {
        mat.albedoColor = Color3.FromHexString('#1b1e24').toLinearSpace();
        mat.metallic = 0.78;
        mat.roughness = 0.28;
        mat.environmentIntensity = 1.3;
        mat.specularIntensity = 1.3;
        mat.directIntensity = 1.24;
      } else if (matName.includes('pneu')) {
        mat.albedoColor = new Color3(0.03, 0.033, 0.038);
        mat.metallic = 0;
        mat.roughness = 0.84;
        mat.environmentIntensity = 0.26;
        mat.specularIntensity = 0.26;
        mat.directIntensity = 0.96;
        mat.clearCoat.isEnabled = false;
      } else if (matName.includes('laranja')) {
        mat.albedoColor = Color3.FromHexString('#f97316').toLinearSpace();
        mat.metallic = 0.12;
        mat.roughness = 0.26;
        mat.emissiveColor = Color3.FromHexString('#ff6a00').toLinearSpace();
        mat.emissiveIntensity = 0.55;
        mat.clearCoat.isEnabled = true;
        mat.clearCoat.intensity = 0.5;
        mat.clearCoat.roughness = 0.08;
        mat.environmentIntensity = 1.15;
      } else if (
        mat.name === 'Lamp_Headlight_Rally' ||
        matName.includes('farol') ||
        meshName.includes('headlight')
      ) {
        mat.albedoColor = Color3.FromHexString('#fff6e5').toLinearSpace();
        mat.metallic = 0.12;
        mat.roughness = 0.06;
        mat.clearCoat.isEnabled = true;
        mat.clearCoat.intensity = 1.0;
        mat.clearCoat.roughness = 0.02;
        mat.emissiveColor = Color3.FromHexString('#ffefd1').toLinearSpace();
        mat.emissiveIntensity = 1.0;
        mat.environmentIntensity = 1.45;
        mat.specularIntensity = 1.35;
        mat.directIntensity = 1.25;
        headlightMat = mat;
      } else if (
        mat.name === 'Lamp_Taillight_Rally' ||
        matName.includes('vermelho') ||
        meshName.includes('taillight')
      ) {
        mat.albedoColor = Color3.FromHexString('#3a0200').toLinearSpace();
        mat.metallic = 0.1;
        mat.roughness = 0.1;
        mat.clearCoat.isEnabled = true;
        mat.clearCoat.intensity = 1.0;
        mat.clearCoat.roughness = 0.02;
        mat.emissiveColor.copyFrom(TAILLIGHT_NORMAL_EMISSIVE);
        mat.emissiveIntensity = 1.15;
        mat.environmentIntensity = 1.45;
        mat.specularIntensity = 1.35;
        mat.directIntensity = 1.22;
        taillightMat = mat;
      } else {
        mat.environmentIntensity = 1.15;
        mat.directIntensity = 1.28;
      }
    }
    if (!rootNode.rotationQuaternion) {
      rootNode.rotationQuaternion = Quaternion.Identity();
    }
  } else {
    upgradeChallengerPaintAndGlass(rootNode);
    upgradeChallengerGeometryAndOutlines(
      rootNode,
      rootNode.getScene(),
      prefix,
    );

    if (isUrus) {
      applyUrusStudioLook(rootNode);
    }

    for (const mesh of meshMap.values()) {
      mesh.receiveShadows = false;
      const mat = mesh.material;
      if (mat instanceof PBRMaterial) {
        mat.enableSpecularAntiAliasing = true;
      }
      if (
        mat &&
        mat instanceof PBRMaterial &&
        !mat.name.includes('CarPaint_UrusNero') &&
        !mat.name.includes('Exhaust_HeatSteel') &&
        !mat.name.includes('CarPaint_Crimson') &&
        !mat.name.includes('CarPaint_PerformanceBlue') &&
        !mat.name.includes('CarPaint_SportRed') &&
        !mat.name.includes('CarPaint_NardoGray') &&
        !mat.name.includes('CarPaint_PorscheSilver') &&
        !mat.name.endsWith('Paint') &&
        !mat.name.includes('Accent_SportRed') &&
        !mat.name.includes('Wheel_DarkPocket') &&
        !mat.name.includes('Wheel_MachinedLip') &&
        !mat.name.includes('Wheel_PorscheGunmetal') &&
        !mat.name.includes('Wheel_ForgedSpoke') &&
        !mat.name.includes('Brake_RotorSteel') &&
        !mat.name.includes('Brake_CaliperRed') &&
        !mat.name.includes('Plate_White') &&
        !mat.name.includes('Lamp_WhiteReverse') &&
        !mat.name.includes('Cabin_Glass') &&
        !mat.name.includes('Chrome_Mirror') &&
        !mat.name.includes('RacingStripe') &&
        !mat.name.includes('TailPanel_MatteBlack') &&
        !mat.name.includes('Trim_GlossBlack') &&
        !mat.name.includes('Trim_DarkAnodized') &&
        !mat.name.includes('Tire_Rubber') &&
        !mat.name.includes('Underbody_InteriorFloorMat') &&
        !mat.name.includes('Interior_CockpitLiner')
      ) {
        mat.environmentIntensity = 1.15;
        mat.directIntensity = 1.30;
      }
    }

    const getEmissiveMat = (meshName: string, defaultHex: string): PBRMaterial | null => {
      const m = meshByName(meshName);
      if (!m || !(m.material instanceof PBRMaterial)) return null;
      if (m.material.emissiveColor.r === 0 && m.material.emissiveColor.g === 0 && m.material.emissiveColor.b === 0) {
        m.material.emissiveColor = Color3.FromHexString(defaultHex).toLinearSpace();
      }
      if (meshName === 'HeadlightLamps') {
        m.material.backFaceCulling = true;
        if (isI30) {
          m.material.albedoColor = Color3.FromHexString('#f4f9ff').toLinearSpace();
          m.material.emissiveColor = Color3.FromHexString('#ffffff').toLinearSpace();
          m.material.emissiveIntensity = 1.45;
        } else {
          m.material.albedoColor = Color3.FromHexString('#fff6e5').toLinearSpace();
          m.material.emissiveColor = Color3.FromHexString('#ffefd1').toLinearSpace();
        }
      }
      return m.material;
    };

    if (!rootNode.rotationQuaternion) {
      rootNode.rotationQuaternion = Quaternion.Identity();
    }
    headlightMat = getEmissiveMat('HeadlightLamps', '#fff2d4');
    taillightMat = getEmissiveMat('TaillightLamps', '#b80a00');
    if (isUrus) {
      // New Urus GLB revisions may rename lamp meshes (e.g. Front_Headlights); fall back to materials.
      const findUrusMaterial = (needle: string): PBRMaterial | null => {
        for (const m of rootNode.getChildMeshes(false)) {
          if (m.material instanceof PBRMaterial && (m.material.name || '').toLowerCase().includes(needle)) {
            return m.material;
          }
        }
        return null;
      };
      if (!headlightMat) headlightMat = findUrusMaterial('lamp_headlight');
      if (!taillightMat) taillightMat = findUrusMaterial('lamp_taillight');
    }
    if (isUrus && headlightMat) {
      // Urus matrix-LED units: crisp cool-white DRL/projectors.
      headlightMat.albedoColor = Color3.FromHexString('#eef5ff').toLinearSpace();
      headlightMat.emissiveColor = Color3.FromHexString('#eaf4ff').toLinearSpace();
      headlightMat.roughness = 0.06;
      headlightMat.metallic = 0.05;
      headlightMat.environmentIntensity = 1.35;
    }
    if (taillightMat) {
      if (prefix.startsWith('player_') && !taillightMat.name.startsWith(prefix)) {
        const clonedTailMat = taillightMat.clone(`${prefix}TaillightMat`);
        const tailMesh = meshByName('TaillightLamps');
        if (tailMesh) {
          tailMesh.material = clonedTailMat;
        }
        taillightMat = clonedTailMat;
      }
      taillightMat.albedoColor = Color3.FromHexString('#420200').toLinearSpace();
      taillightMat.emissiveColor.copyFrom(TAILLIGHT_NORMAL_EMISSIVE);
      taillightMat.emissiveIntensity = 1.15;
      for (const [cleanName, m] of meshMap.entries()) {
        if (
          cleanName.includes('TaillightLamps') ||
          cleanName.includes('ThirdBrake') ||
          m.material?.name.includes('Lamp_Taillight')
        ) {
          m.material = taillightMat;
        }
      }
    }
  }
  const hasCustomLights = isPorsche || isUrus || isRally;
  const markerMat = hasCustomLights
    ? null
    : (() => {
        const m = meshByName('MarkerLamps');
        if (!m || !(m.material instanceof PBRMaterial)) return null;
        if (m.material.emissiveColor.r === 0 && m.material.emissiveColor.g === 0 && m.material.emissiveColor.b === 0) {
          m.material.emissiveColor = Color3.FromHexString('#f59e0b').toLinearSpace();
        }
        return m.material;
      })();
  const rearMarkerMat = hasCustomLights
    ? null
    : (() => {
        const m = meshByName('RearSideMarkers');
        if (!m || !(m.material instanceof PBRMaterial)) return null;
        if (m.material.emissiveColor.r === 0 && m.material.emissiveColor.g === 0 && m.material.emissiveColor.b === 0) {
          m.material.emissiveColor = Color3.FromHexString('#dc2626').toLinearSpace();
        }
        return m.material;
      })();

  if (isUrus) {
    // Re-assert the full Urus material look after emissive/taillight setup and generic passes.
    applyUrusStudioLook(rootNode);
    syncUrusExhaustTips(rootNode, bodyShell);
    // studioScene runs aplicarEstiloLowPoly() after extractCarRig returns, which overwrites generic
    // PBR fields; re-apply the Urus studio look right before the first frame is drawn.
    const scene = rootNode.getScene();
    if (scene) {
      scene.onBeforeRenderObservable.addOnce(() => {
        try {
          applyUrusStudioLook(rootNode);
        } catch {
          // Rig may have been disposed if the player switched cars before the first frame.
        }
      });
    }
  }

  return {
    root: rootNode,
    bodyShell,
    doorFL,
    doorFR,
    steerFL,
    steerFR,
    wheelFL,
    wheelFR,
    wheelRL,
    wheelRR,
    suspFL,
    suspFR,
    suspRL,
    suspRR,
    headlightMat,
    taillightMat,
    markerMat,
    rearMarkerMat,
    baseHeights: {
      suspFL: suspFL ? suspFL.position.y : FRONT_RADIUS,
      suspFR: suspFR ? suspFR.position.y : FRONT_RADIUS,
      suspRL: suspRL ? suspRL.position.y : REAR_RADIUS,
      suspRR: suspRR ? suspRR.position.y : REAR_RADIUS,
      bodyY: bodyShell ? bodyShell.position.y : 0,
    },
  };
}

interface HeadlightPodCoord {
  x: number;
  y: number;
  z: number;
  flareW: number;
  flareH: number;
  flareWeight: number;
}

export interface VehicleHeadlightProfile {
  spotHex: string;
  coneRgb: readonly [number, number, number];
  pods: readonly HeadlightPodCoord[];
}

export function getHeadlightProfile(carId: CarModelId): VehicleHeadlightProfile {
  if (carId === 'i30') {
    return {
      spotHex: '#e8f4ff',
      coneRgb: [0.80, 0.91, 1.0],
      pods: [
        { x: -0.656, y: 0.653, z: 1.925, flareW: 0.56, flareH: 0.28, flareWeight: 0.95 },
        { x: -0.564, y: 0.636, z: 1.955, flareW: 0.72, flareH: 0.34, flareWeight: 1.0 },
        { x: 0.564, y: 0.636, z: 1.955, flareW: 0.72, flareH: 0.34, flareWeight: 1.0 },
        { x: 0.656, y: 0.653, z: 1.925, flareW: 0.56, flareH: 0.28, flareWeight: 0.95 },
      ],
    };
  }
  if (carId === 'porsche_911') {
    return {
      spotHex: '#ffebc4',
      coneRgb: [1.0, 0.90, 0.72],
      pods: [
        { x: -0.662, y: 0.570, z: 1.942, flareW: 0.64, flareH: 0.34, flareWeight: 0.94 },
        { x: 0.662, y: 0.570, z: 1.942, flareW: 0.64, flareH: 0.34, flareWeight: 0.94 },
        { x: -0.500, y: 0.234, z: 2.022, flareW: 0.42, flareH: 0.22, flareWeight: 0.62 },
        { x: 0.500, y: 0.234, z: 2.022, flareW: 0.42, flareH: 0.22, flareWeight: 0.62 },
      ],
    };
  }
  if (carId === 'urus') {
    // Urus Y-shaped DRL pods + wrap-around fender strips (BodyShell-local).
    return {
      spotHex: '#eef6ff',
      coneRgb: [0.91, 0.95, 1.0],
      pods: [
        { x: -0.665, y: 0.866, z: 2.535, flareW: 0.68, flareH: 0.32, flareWeight: 1.0 },
        { x: 0.665, y: 0.866, z: 2.535, flareW: 0.68, flareH: 0.32, flareWeight: 1.0 },
        { x: -0.815, y: 0.892, z: 2.475, flareW: 0.48, flareH: 0.22, flareWeight: 0.78 },
        { x: 0.815, y: 0.892, z: 2.475, flareW: 0.48, flareH: 0.22, flareWeight: 0.78 },
      ],
    };
  }
  if (carId === 'carro_rally') {
    return {
      spotHex: '#fff0cf',
      coneRgb: [1.0, 0.92, 0.76],
      pods: [
        { x: -0.615, y: 0.625, z: 2.105, flareW: 0.40, flareH: 0.20, flareWeight: 0.90 },
        { x: -0.415, y: 0.625, z: 2.105, flareW: 0.40, flareH: 0.20, flareWeight: 0.90 },
        { x: 0.415, y: 0.625, z: 2.105, flareW: 0.40, flareH: 0.20, flareWeight: 0.90 },
        { x: 0.615, y: 0.625, z: 2.105, flareW: 0.40, flareH: 0.20, flareWeight: 0.90 },
      ],
    };
  }
  if (carId === 'baja_buggy') {
    return {
      spotHex: '#fff0c8',
      coneRgb: [1.0, 0.92, 0.73],
      pods: [
        { x: -0.368, y: 0.750, z: 1.926, flareW: 0.72, flareH: 0.36, flareWeight: 1.0 },
        { x: 0.368, y: 0.750, z: 1.926, flareW: 0.72, flareH: 0.36, flareWeight: 1.0 },
        { x: -0.135, y: 0.858, z: 2.049, flareW: 0.54, flareH: 0.28, flareWeight: 0.88 },
        { x: 0.135, y: 0.858, z: 2.049, flareW: 0.54, flareH: 0.28, flareWeight: 0.88 },
      ],
    };
  }
  // Challenger twin quad angel-eye pods
  return {
    spotHex: '#ffebbf',
    coneRgb: [1.0, 0.89, 0.67],
    pods: [
      { x: -0.652, y: 0.568, z: 2.356, flareW: 0.68, flareH: 0.34, flareWeight: 1.0 },
      { x: -0.490, y: 0.568, z: 2.375, flareW: 0.56, flareH: 0.28, flareWeight: 0.88 },
      { x: 0.490, y: 0.568, z: 2.375, flareW: 0.56, flareH: 0.28, flareWeight: 0.88 },
      { x: 0.652, y: 0.568, z: 2.356, flareW: 0.68, flareH: 0.34, flareWeight: 1.0 },
    ],
  };
}

const headlightFlareTexCache = new WeakMap<Scene, DynamicTexture>();

function getHeadlightFlareTexture(scene: Scene): DynamicTexture {
  let tex = headlightFlareTexCache.get(scene);
  if (tex) return tex;

  const size = 128;
  const half = size * 0.5;
  tex = new DynamicTexture('headlightFlareTex', size, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, size, size);

  // Soft circular radial optical halo
  const halo = ctx.createRadialGradient(half, half, 0, half, half, half * 0.92);
  halo.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  halo.addColorStop(0.14, 'rgba(255, 255, 255, 0.88)');
  halo.addColorStop(0.32, 'rgba(255, 255, 255, 0.34)');
  halo.addColorStop(0.62, 'rgba(255, 255, 255, 0.08)');
  halo.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, size, size);

  // Sleek horizontal anamorphic automotive lens streak
  ctx.save();
  ctx.translate(half, half);
  ctx.scale(1.0, 0.14);
  const streak = ctx.createRadialGradient(0, 0, 1, 0, 0, half * 0.96);
  streak.addColorStop(0.0, 'rgba(255, 255, 255, 0.92)');
  streak.addColorStop(0.28, 'rgba(255, 255, 255, 0.42)');
  streak.addColorStop(0.68, 'rgba(255, 255, 255, 0.10)');
  streak.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = streak;
  ctx.beginPath();
  ctx.arc(0, 0, half * 0.96, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Subtle vertical star ray
  ctx.save();
  ctx.translate(half, half);
  ctx.scale(0.16, 0.65);
  const vStreak = ctx.createRadialGradient(0, 0, 1, 0, 0, half * 0.85);
  vStreak.addColorStop(0.0, 'rgba(255, 255, 255, 0.62)');
  vStreak.addColorStop(0.45, 'rgba(255, 255, 255, 0.16)');
  vStreak.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = vStreak;
  ctx.beginPath();
  ctx.arc(0, 0, half * 0.85, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  tex.hasAlpha = true;
  tex.update(true);
  headlightFlareTexCache.set(scene, tex);
  return tex;
}

function registerHeadlightShaders(): void {
  if (!Effect.ShadersStore['headlightFlareVertexShader']) {
    Effect.ShadersStore['headlightFlareVertexShader'] = `
      precision highp float;
      attribute vec3 position;
      attribute vec2 uv;
      attribute vec4 color;

      uniform mat4 world;
      uniform mat4 view;
      uniform mat4 viewProjection;
      uniform vec3 uCamPos;

      varying vec2 vUv;
      varying float vCamAlign;

      void main(void) {
        vec3 fwdW = normalize((world * vec4(0.0, 0.0, 1.0, 0.0)).xyz);
        vec3 centerW = (world * vec4(position, 1.0)).xyz + fwdW * 0.045;
        vec3 toCam = uCamPos - centerW;
        float distToCam = length(toCam);
        vec3 dirToCam = distToCam > 0.001 ? toCam / distToCam : vec3(0.0, 0.0, 1.0);
        
        // Headlights shine forward (+Z in car local space).
        // Flares should only appear when the camera is actually in front of the headlights looking back at them.
        // Behind or perpendicular to the headlight plane (dot(fwdW, dirToCam) <= 0.12), flare is completely hidden.
        float facingDot = dot(fwdW, dirToCam);
        float frontFactor = smoothstep(0.12, 0.45, facingDot);
        vCamAlign = frontFactor * color.a;

        vec3 camRight = vec3(view[0][0], view[1][0], view[2][0]);
        vec3 camUp = vec3(view[0][1], view[1][1], view[2][1]);
        vec2 cOffset = (uv - 0.5) * 2.0;
        // Position flare precisely at the pod without pushing through objects
        vec3 worldPos = centerW + camRight * (cOffset.x * color.r) + camUp * (cOffset.y * color.g);

        vUv = uv;
        gl_Position = viewProjection * vec4(worldPos, 1.0);
      }
    `;

    Effect.ShadersStore['headlightFlareFragmentShader'] = `
      precision highp float;
      uniform sampler2D uFlareTex;
      uniform vec3 uBeamColor;
      uniform float uIntensity;

      varying vec2 vUv;
      varying float vCamAlign;

      void main(void) {
        if (uIntensity <= 0.002 || vCamAlign <= 0.002) {
          discard;
        }
        vec4 texSample = texture2D(uFlareTex, vUv);
        float alpha = texSample.a * vCamAlign * uIntensity;
        if (alpha < 0.004) {
          discard;
        }
        vec3 flareCol = mix(uBeamColor, vec3(1.0), texSample.r * 0.45);
        gl_FragColor = vec4(flareCol * texSample.rgb, clamp(alpha, 0.0, 1.0));
      }
    `;
  }
}

export function buildHeadlightFlareMesh(
  name: string,
  scene: Scene,
  profile: VehicleHeadlightProfile,
): { mesh: Mesh; mat: ShaderMaterial } {
  registerHeadlightShaders();

  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  for (let p = 0; p < profile.pods.length; p++) {
    const pod = profile.pods[p];
    const baseV = p * 4;
    for (const [u, v] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ] as const) {
      positions.push(pod.x, pod.y, pod.z);
      uvs.push(u, v);
      colors.push(pod.flareW, pod.flareH, 0.0, pod.flareWeight);
    }
    indices.push(baseV, baseV + 1, baseV + 2, baseV, baseV + 2, baseV + 3);
  }

  const mesh = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = positions;
  vd.uvs = uvs;
  vd.colors = colors;
  vd.indices = indices;
  vd.applyToMesh(mesh, false);
  mesh.hasVertexAlpha = false;
  mesh.receiveShadows = false;
  mesh.isPickable = false;

  const mat = new ShaderMaterial(
    `${name}_mat`,
    scene,
    { vertex: 'headlightFlare', fragment: 'headlightFlare' },
    {
      attributes: ['position', 'uv', 'color'],
      uniforms: ['world', 'view', 'viewProjection', 'uCamPos', 'uBeamColor', 'uIntensity'],
      samplers: ['uFlareTex'],
      needAlphaBlending: true,
    },
  );
  mat.alphaMode = Engine.ALPHA_ADD;
  mat.disableDepthWrite = true;
  mat.depthFunction = Engine.LEQUAL;
  mat.backFaceCulling = false;
  mat.setTexture('uFlareTex', getHeadlightFlareTexture(scene));
  mat.setColor3('uBeamColor', new Color3(profile.coneRgb[0], profile.coneRgb[1], profile.coneRgb[2]));
  mat.setFloat('uIntensity', 0);
  mat.setVector3('uCamPos', Vector3.Zero());
  mesh.onBeforeRenderObservable.add(() => {
    const camPos = scene.activeCamera?.globalPosition;
    if (camPos) {
      mat.setVector3('uCamPos', camPos);
    }
  });

  mesh.material = mat;
  mesh.isVisible = false;
  return { mesh, mat };
}

function registerHeadlightBeamShaders(): void {
  if (Effect.ShadersStore['headlightBeamVertexShader']) return;

  Effect.ShadersStore['headlightBeamVertexShader'] = `
    precision mediump float;
    attribute vec3 position;
    attribute vec3 normal;
    attribute vec2 uv;
    uniform mat4 world;
    uniform mat4 viewProjection;
    varying vec3 vWorldPos;
    varying vec3 vWorldNormal;
    varying vec2 vUv;
    void main(void) {
      vec4 wp = world * vec4(position, 1.0);
      vWorldPos = wp.xyz;
      vWorldNormal = normalize(mat3(world) * normal);
      vUv = uv;
      gl_Position = viewProjection * wp;
    }
  `;

  Effect.ShadersStore['headlightBeamFragmentShader'] = `
    precision mediump float;
    uniform vec3 uCamPos;
    uniform vec3 uBeamColor;
    uniform float uIntensity;
    varying vec3 vWorldPos;
    varying vec3 vWorldNormal;
    varying vec2 vUv;
    void main(void) {
      vec3 viewDir = normalize(uCamPos - vWorldPos);
      float ndv = abs(dot(normalize(vWorldNormal), viewDir));
      // Soft outer volumetric mist + tighter bright inner headlight core
      float outerMist = pow(ndv, 1.45) * 0.56;
      float innerCore = pow(ndv, 3.8) * 0.52;
      float radial = outerMist + innerCore;
      // vUv.y runs 0 at headlight lens -> 1 at far end of beam
      float nearFade = smoothstep(0.0, 0.06, vUv.y);
      float farFade = pow(1.0 - vUv.y, 1.95);
      // Warm-white luminous core near the lamp lens fading to beam tint downrange
      vec3 col = mix(uBeamColor, vec3(1.0, 0.98, 0.94), innerCore * (1.0 - vUv.y) * 0.5);
      float alpha = radial * nearFade * farFade * uIntensity;
      if (alpha < 0.002) discard;
      gl_FragColor = vec4(col * alpha, 1.0);
    }
  `;
}

export function buildHeadlightBeamMesh(
  name: string,
  scene: Scene,
  headlightPos: readonly [number, number, number],
  beamHex: string,
): { mesh: Mesh; mat: ShaderMaterial } {
  registerHeadlightBeamShaders();

  const [hx, hy, hz] = headlightPos;
  const beamLen = 22.0;
  const rNear = 0.17;
  const rFar = 2.45;
  const radialSegs = 14;

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (const sideSign of [-1, 1]) {
    const startX = sideSign * hx;
    const startY = hy + 0.04;
    const startZ = hz + 0.22;
    const dirX = sideSign * 0.010;
    const dirY = -0.105;
    const dirZ = 1.0;
    const dirLen = Math.hypot(dirX, dirY, dirZ);
    const dx = dirX / dirLen;
    const dy = dirY / dirLen;
    const dz = dirZ / dirLen;

    const baseV = positions.length / 3;
    for (let ring = 0; ring <= 1; ring++) {
      const t = ring;
      const dist = t * beamLen;
      const radius = rNear + (rFar - rNear) * t;
      const cx = startX + dx * dist;
      const cy = startY + dy * dist;
      const cz = startZ + dz * dist;

      for (let s = 0; s <= radialSegs; s++) {
        const ang = (s / radialSegs) * Math.PI * 2;
        const cosA = Math.cos(ang);
        const sinA = Math.sin(ang);
        positions.push(cx + cosA * radius, cy + sinA * radius, cz);
        normals.push(cosA, sinA, -0.12);
        uvs.push(s / radialSegs, t);
      }
    }

    const stride = radialSegs + 1;
    for (let s = 0; s < radialSegs; s++) {
      const a = baseV + s;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const mesh = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = positions;
  vd.normals = normals;
  vd.uvs = uvs;
  vd.indices = indices;
  vd.applyToMesh(mesh, false);
  mesh.receiveShadows = false;
  mesh.isPickable = false;

  const mat = new ShaderMaterial(
    `${name}_mat`,
    scene,
    { vertex: 'headlightBeam', fragment: 'headlightBeam' },
    {
      attributes: ['position', 'normal', 'uv'],
      uniforms: ['world', 'viewProjection', 'uCamPos', 'uBeamColor', 'uIntensity'],
      needAlphaBlending: true,
    },
  );
  mat.alphaMode = Engine.ALPHA_ADD;
  mat.disableDepthWrite = true;
  mat.backFaceCulling = false;
  mat.setColor3('uBeamColor', Color3.FromHexString(beamHex).toLinearSpace());
  mat.setFloat('uIntensity', 0);
  mat.setVector3('uCamPos', Vector3.Zero());

  mesh.onBeforeRenderObservable.add(() => {
    const camPos = scene.activeCamera?.globalPosition;
    if (camPos) {
      mat.setVector3('uCamPos', camPos);
    }
  });

  mesh.material = mat;
  mesh.isVisible = false;
  return { mesh, mat };
}
