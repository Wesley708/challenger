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
  buildHatchInteriorCockpitShell,
  clearQuatForEuler,
  stripPrefix,
  upgradeMuscleGeometryAndOutlines,
  upgradeMusclePaintAndGlass,
  upgradeMuscleRearDiffuserAndExhaust,
  upgradeMuscleSpoilerAndStripes,
  upgradeMuscleTaillights,
  upgradeMuscleWheels,
  upgradeMuscleWidebody,
} from './carUpgrades';
import type { CarModelId, CarRig } from './vehicleSpecs';
import { CAR_SPECS } from './vehicleSpecs';

export const FRONT_RADIUS = 0.345;
export const REAR_RADIUS = 0.355;
export const TAILLIGHT_NORMAL_EMISSIVE = Color3.FromHexString('#b80a00').toLinearSpace();
export const TAILLIGHT_BRAKE_EMISSIVE = Color3.FromHexString('#ff1100').toLinearSpace();

/** Carros cuja pintura vem em textura (cor fixa) e não pode ser recolorida por albedo. */
export const PAINT_RECOLOR_EXCLUDED: ReadonlySet<string> = new Set(['goblin', 'goblin_ps2']);

export function isPaintRecolorSupported(carId: CarModelId | string): boolean {
  return !PAINT_RECOLOR_EXCLUDED.has(carId);
}

const PAINT_NAME_EXCLUDE_RE =
  /(clearcoat|racingstripe|stripe|chassis|interior|underbody|bottom|glass|window|tire|wheel|lamp|light|plate|badge|emissive)/;

/**
 * Identifica materiais de pintura da carroceria pelo nome (case-insensitive).
 * Cobre CarPaint_*, *_Bodymat, M_Carro_Pintura_*, *_body (SialiaSW68_body,
 * Boxer96_Body, thunderbolt96_body, Exterminator00_Body...) e 'paint'.
 */
export function isPaintMaterialName(lowerName: string): boolean {
  const name = (lowerName || '').toLowerCase();
  if (!name) return false;
  if (PAINT_NAME_EXCLUDE_RE.test(name)) return false;
  if (name === 'paint' || /(^|_)paint$/.test(name)) return true;
  return /(bodymat|carpaint|pintura|(^|_)body$)/.test(name);
}

interface CarPaintMetadata {
  chPaintDefault?: Color3;
}

/**
 * Aplica (hex) ou restaura (null) a cor de pintura nos materiais de pintura do carro.
 * Guarda a cor original em material.metadata.chPaintDefault na primeira chamada.
 * Retorna a lista de materiais de pintura afetados.
 */
export function applyCarPaintColor(
  rootNode: TransformNode | null | undefined,
  hex: string | null,
): PBRMaterial[] {
  if (!rootNode) return [];
  const normalized = typeof hex === 'string' && /^#[0-9a-f]{6}$/i.test(hex) ? hex : null;
  const nextColor = normalized ? Color3.FromHexString(normalized).toLinearSpace() : null;
  const seen = new Set<PBRMaterial>();
  const touched: PBRMaterial[] = [];
  for (const mesh of rootNode.getChildMeshes(false)) {
    const mat = mesh.material;
    if (!(mat instanceof PBRMaterial) || seen.has(mat)) continue;
    if (!isPaintMaterialName(mat.name || '')) continue;
    seen.add(mat);
    const meta = (mat.metadata ??= {}) as CarPaintMetadata;
    if (!meta.chPaintDefault) {
      meta.chPaintDefault = mat.albedoColor.clone();
    }
    mat.unfreeze();
    if (nextColor) {
      mat.albedoColor.copyFrom(nextColor);
    } else {
      mat.albedoColor.copyFrom(meta.chPaintDefault);
    }
    touched.push(mat);
  }
  return touched;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Shared by the hatch and rally models: the Blender export ships per-face (flat) normals, which turns
 * the clearcoat into faceted origami. Rebuild angle-limited smooth normals at runtime (57° crease
 * threshold) so curved body panels shade continuously while hard edges stay crisp. Runs on any GLB revision.
 */
function smoothCarNormals(rootNode: TransformNode): void {
  for (const mesh of rootNode.getChildMeshes(false)) {
    if (!(mesh instanceof Mesh)) continue;
    const positions = mesh.getVerticesData(VertexBuffer.PositionKind);
    const indices = mesh.getIndices();
    const normals = mesh.getVerticesData(VertexBuffer.NormalKind);
    if (!positions || !indices || !normals || indices.length < 3) continue;
    if (normals.length !== positions.length) continue;
    // Newer GLBs already ship split smooth normals (hard edges baked at export); only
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


interface DanielBatchLightMats {
  headlightMat: PBRMaterial | null;
  taillightMat: PBRMaterial | null;
  blinkerMat: PBRMaterial | null;
}

/**
 * Shared material setup for the Daniel Zhabotinsky "low poly model" cars
 * (Palomino, Duntov, Milano, Kiri, Libeccio, Exterminator, Lightbody, Bokaroo,
 * Shvan Traveller, Eugene, Shvan Custom, Conquer, Fairheaven SW, Canyon). Mirrors the
 * Sanremo/Sialia/Goblin branches: authored paint colour is preserved from the
 * GLB baseColorFactor (no albedo override), paint gets metallic/clearcoat
 * automotive shading, glass uses the smoked preset and separated light
 * materials become emissive headlight/brake/blinker/reverse lenses.
 */
function applyDanielBatchMaterials(rootNode: TransformNode): DanielBatchLightMats {
  let headlightMat: PBRMaterial | null = null;
  let taillightMat: PBRMaterial | null = null;
  let blinkerMat: PBRMaterial | null = null;
  const visited = new Set<Material>();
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
    if (!(mat instanceof PBRMaterial) || visited.has(mat)) continue;
    visited.add(mat);
    const matName = (mat.name || '').toLowerCase();
    mat.enableSpecularAntiAliasing = true;
    mat.backFaceCulling = false;
    if (matName.includes('transperent')) {
      mat.albedoColor = Color3.FromHexString('#1b2a30').toLinearSpace();
      mat.metallic = 0.0;
      mat.roughness = 0.045;
      mat.alpha = 0.3;
      mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
      mat.backFaceCulling = false;
      mat.separateCullingPass = true;
      mat.needDepthPrePass = false;
      mat.directIntensity = 1.15;
      mat.environmentIntensity = 1.6;
      mat.specularIntensity = 1.4;
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.intensity = 1.0;
      mat.clearCoat.roughness = 0.025;
      mat.clearCoat.indexOfRefraction = 1.5;
      continue;
    }
    mat.directIntensity = 1.24;
    mat.environmentIntensity = 1.16;
    mat.specularIntensity = 1.1;
    if (matName.includes('bodymat') || matName.includes('exterminator00_body')) {
      // Keep the car's authored baseColorFactor (GLB source colour); only tune the PBR response.
      mat.metallic = 0.36;
      mat.roughness = 0.24;
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.intensity = 0.8;
      mat.clearCoat.roughness = 0.04;
      mat.clearCoat.indexOfRefraction = 1.5;
      mat.directIntensity = 1.26;
      mat.environmentIntensity = 0.48;
      mat.specularIntensity = 1.15;
      mat.ambientTextureStrength = 0.0;
    } else if (matName.includes('light_head')) {
      mat.albedoColor = Color3.FromHexString('#fff6e0').toLinearSpace();
      mat.metallic = 0.1;
      mat.roughness = 0.12;
      mat.emissiveColor = Color3.FromHexString('#ffe9c2').toLinearSpace();
      mat.emissiveIntensity = 0.22;
      mat.environmentIntensity = 1.35;
      mat.specularIntensity = 1.3;
      headlightMat = mat;
    } else if (matName.includes('light_brake')) {
      mat.albedoColor = Color3.FromHexString('#4a0503').toLinearSpace();
      mat.metallic = 0.1;
      mat.roughness = 0.12;
      mat.emissiveColor.copyFrom(TAILLIGHT_NORMAL_EMISSIVE);
      mat.emissiveIntensity = 1.0;
      mat.environmentIntensity = 1.3;
      taillightMat = mat;
    } else if (matName.includes('light_blinker')) {
      mat.albedoColor = Color3.FromHexString('#7a3d04').toLinearSpace();
      mat.metallic = 0.1;
      mat.roughness = 0.16;
      mat.emissiveColor = Color3.FromHexString('#ff9500').toLinearSpace();
      mat.emissiveIntensity = 0.25;
      mat.environmentIntensity = 1.25;
      blinkerMat = mat;
    } else if (matName.includes('light_reverse')) {
      mat.albedoColor = Color3.FromHexString('#d8dde2').toLinearSpace();
      mat.metallic = 0.1;
      mat.roughness = 0.14;
      mat.emissiveColor = Color3.FromHexString('#f4f7fb').toLinearSpace();
      mat.emissiveIntensity = 0.15;
      mat.environmentIntensity = 1.25;
    } else if (matName.includes('tire')) {
      mat.metallic = 0.85;
      mat.roughness = 0.34;
      mat.directIntensity = 1.26;
      mat.environmentIntensity = 1.24;
      mat.specularIntensity = 1.16;
    } else if (matName.includes('bottom')) {
      mat.directIntensity = 1.24;
      mat.environmentIntensity = 1.16;
      mat.specularIntensity = 1.14;
    } else if (matName.includes('interior')) {
      mat.directIntensity = 1.18;
      mat.environmentIntensity = 1.02;
    } else if (matName.includes('numberplates')) {
      mat.roughness = 0.55;
      mat.metallic = 0.05;
      mat.directIntensity = 1.1;
      mat.environmentIntensity = 0.9;
    } else if (matName.includes('carbadges')) {
      mat.metallic = 0.75;
      mat.roughness = 0.25;
      mat.directIntensity = 1.25;
      mat.environmentIntensity = 1.35;
    }
    if (mat.bumpTexture) {
      mat.bumpTexture.level = 1.0;
    }
  }
  if (!rootNode.rotationQuaternion) {
    rootNode.rotationQuaternion = Quaternion.Identity();
  }
  return { headlightMat, taillightMat, blinkerMat };
}

/**
 * Standardised "PS2-HD" preset shared by the two PS2-HD copies
 * (palomino_ps2 <- Palomino Special '67, goblin_ps2 <- V12 Goblin).
 *
 * Satin paint (metallic ~0.35 / roughness ~0.30 / clearcoat 0.85 @ 0.045),
 * smoked glass (#1b2a30, alpha 0.30, clearcoat 1.0 @ 0.025), dark tyres,
 * chrome/calipers metallic ~0.85 / roughness ~0.15, unified emissive lenses
 * (#fff2df headlights, TAILLIGHT_NORMAL_EMISSIVE brakes, #ff9500 blinkers).
 * Authored paint colours / textures are preserved (never overridden).
 */
function applyPs2HdStyle(rootNode: TransformNode): DanielBatchLightMats {
  let headlightMat: PBRMaterial | null = null;
  let taillightMat: PBRMaterial | null = null;
  let blinkerMat: PBRMaterial | null = null;

  const mats = new Set<Material>();
  for (const mesh of rootNode.getChildMeshes(false)) {
    mesh.receiveShadows = false;
    if (typeof mesh.disableEdgesRendering === 'function') {
      mesh.disableEdgesRendering();
    }
    const mat = mesh.material;
    if (!mat) continue;
    const subs = (mat as unknown as { subMaterials?: (Material | null)[] }).subMaterials;
    if (Array.isArray(subs)) {
      for (const sub of subs) {
        if (sub) mats.add(sub);
      }
    } else {
      mats.add(mat);
    }
  }

  for (const mat of mats) {
    if ('wireframe' in mat) {
      (mat as { wireframe: boolean }).wireframe = false;
    }
    if ('pointsCloud' in mat) {
      (mat as { pointsCloud: boolean }).pointsCloud = false;
    }
    if (!(mat instanceof PBRMaterial)) continue;
    const matName = (mat.name || '').toLowerCase();
    mat.enableSpecularAntiAliasing = true;
    mat.backFaceCulling = false;

    const isGlass =
      matName.includes('transperent') ||
      matName.includes('transparent') ||
      matName.includes('glass');
    if (isGlass) {
      mat.albedoColor = Color3.FromHexString('#1b2a30').toLinearSpace();
      mat.metallic = 0.0;
      mat.roughness = 0.045;
      mat.alpha = 0.3;
      mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
      mat.backFaceCulling = false;
      mat.separateCullingPass = true;
      mat.needDepthPrePass = false;
      mat.directIntensity = 1.15;
      mat.environmentIntensity = 1.6;
      mat.specularIntensity = 1.4;
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.intensity = 1.0;
      mat.clearCoat.roughness = 0.025;
      mat.clearCoat.indexOfRefraction = 1.5;
      continue;
    }

    // PS2-HD baseline response for every non-glass material.
    mat.directIntensity = 1.24;
    mat.environmentIntensity = 1.15;
    mat.specularIntensity = 1.2;

    if (matName.includes('light_head')) {
      mat.albedoColor = Color3.FromHexString('#fff2df').toLinearSpace();
      mat.metallic = 0.1;
      mat.roughness = 0.1;
      mat.emissiveColor = Color3.FromHexString('#fff2df').toLinearSpace();
      mat.emissiveIntensity = 0.25;
      mat.environmentIntensity = 1.35;
      mat.specularIntensity = 1.3;
      headlightMat = mat;
    } else if (matName.includes('light_brake')) {
      mat.albedoColor = Color3.FromHexString('#4a0503').toLinearSpace();
      mat.metallic = 0.1;
      mat.roughness = 0.12;
      mat.emissiveColor.copyFrom(TAILLIGHT_NORMAL_EMISSIVE);
      mat.emissiveIntensity = 1.0;
      mat.environmentIntensity = 1.3;
      taillightMat = mat;
    } else if (matName.includes('light_blinker')) {
      mat.albedoColor = Color3.FromHexString('#7a3d04').toLinearSpace();
      mat.metallic = 0.1;
      mat.roughness = 0.16;
      mat.emissiveColor = Color3.FromHexString('#ff9500').toLinearSpace();
      mat.emissiveIntensity = 0.25;
      mat.environmentIntensity = 1.25;
      blinkerMat = mat;
    } else if (matName.includes('light_reverse')) {
      mat.albedoColor = Color3.FromHexString('#d8dde2').toLinearSpace();
      mat.metallic = 0.1;
      mat.roughness = 0.14;
      mat.emissiveColor = Color3.FromHexString('#f4f7fb').toLinearSpace();
      mat.emissiveIntensity = 0.15;
      mat.environmentIntensity = 1.25;
    } else if (matName.includes('goblin_brake')) {
      // Chrome/caliper finish for the dedicated brake material.
      mat.metallic = 0.85;
      mat.roughness = 0.15;
      mat.directIntensity = 1.24;
      mat.environmentIntensity = 1.2;
      mat.specularIntensity = 1.2;
    } else if (matName.includes('bodymat') || matName.includes('goblin_body')) {
      // Preserve authored paint colour/atlas; satin PS2-HD response only.
      mat.metallic = 0.35;
      mat.roughness = 0.3;
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.intensity = 0.85;
      mat.clearCoat.roughness = 0.045;
      mat.clearCoat.indexOfRefraction = 1.5;
      mat.directIntensity = 1.24;
      mat.environmentIntensity = 1.15;
      mat.specularIntensity = 1.2;
      if (matName.includes('bodymat')) {
        mat.ambientTextureStrength = 0.0;
      }
    } else if (matName.includes('goblin_clearcoat')) {
      mat.metallic = 0.35;
      mat.roughness = 0.28;
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.intensity = 0.85;
      mat.clearCoat.roughness = 0.04;
      mat.clearCoat.indexOfRefraction = 1.5;
    } else if (matName.includes('tire')) {
      // Palomino wheel/tyre atlas: chrome/caliper metallic, rubber masked by texture.
      mat.metallic = 0.85;
      mat.roughness = 0.15;
      mat.directIntensity = 1.24;
      mat.environmentIntensity = 1.2;
      mat.specularIntensity = 1.2;
    } else if (matName.includes('bottom')) {
      mat.directIntensity = 1.24;
      mat.environmentIntensity = 1.15;
      mat.specularIntensity = 1.2;
    } else if (matName.includes('interior')) {
      mat.directIntensity = 1.18;
      mat.environmentIntensity = 1.02;
    } else if (matName.includes('numberplates')) {
      mat.roughness = 0.55;
      mat.metallic = 0.05;
      mat.directIntensity = 1.1;
      mat.environmentIntensity = 0.95;
    } else if (matName.includes('carbadges')) {
      mat.metallic = 0.85;
      mat.roughness = 0.15;
      mat.directIntensity = 1.25;
      mat.environmentIntensity = 1.3;
    }
    if (mat.bumpTexture) {
      mat.bumpTexture.level = 1.0;
    }
  }

  if (!rootNode.rotationQuaternion) {
    rootNode.rotationQuaternion = Quaternion.Identity();
  }
  return { headlightMat, taillightMat, blinkerMat };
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

  const isBuggy =
    prefix.toLowerCase().includes('buggy') ||
    (rootNode.name || '').toLowerCase().includes('baja') ||
    meshByName('RollCage_SantoAntonio') !== null;

  if (bodyShell && interiorGroup && interiorGroup.parent !== bodyShell) {
    interiorGroup.setParent(bodyShell);
  }
  if (isBuggy && bodyShell) {
    const rollCageGroup = byName('RollCageGroup');
    const mechanicsGroup = byName('MechanicsGroup');
    if (rollCageGroup && rollCageGroup.parent !== bodyShell) {
      rollCageGroup.setParent(bodyShell);
    }
    if (mechanicsGroup && mechanicsGroup.parent !== bodyShell) {
      mechanicsGroup.setParent(bodyShell);
    }
  }

  const isHatch =
    prefix.toLowerCase().includes('hatch') ||
    (rootNode.name || '').toLowerCase().includes('i30') ||
    meshByName('RearHatch_Emblem') !== null;

  const isFlat6 =
    prefix.toLowerCase().includes('flat6') ||
    (rootNode.name || '').toLowerCase().includes('porsche') ||
    nodeMap.has('Porsche_930_Turbo_Root') ||
    nodeMap.has('Porsche_911_Root');

  const isRally =
    prefix.toLowerCase().includes('rally') ||
    (rootNode.name || '').toLowerCase().includes('carro_rally') ||
    nodeMap.has('Carro_Rally_Root');


  const isPhoenix =
    prefix.toLowerCase().includes('phoenix') ||
    (rootNode.name || '').toLowerCase().includes('phoenix') ||
    nodeMap.has('Phoenix_Root');

  const isAsti =
    prefix.toLowerCase().includes('asti') ||
    (rootNode.name || '').toLowerCase().includes('asti') ||
    nodeMap.has('Asti_Root');

  const isJdm =
    prefix.toLowerCase().includes('jdm') ||
    (rootNode.name || '').toLowerCase().includes('jdm') ||
    nodeMap.has('Jdm_Root');

  const isStinger =
    prefix.toLowerCase().includes('stinger') ||
    (rootNode.name || '').toLowerCase().includes('stinger') ||
    nodeMap.has('Stinger_Root');

  const isLasley =
    prefix.toLowerCase().includes('lasley') ||
    (rootNode.name || '').toLowerCase().includes('lasley') ||
    nodeMap.has('Lasley_Root');


  const isHotrod33 =
    prefix.toLowerCase().includes('hotrod33') ||
    (rootNode.name || '').toLowerCase().includes('hotrod33') ||
    nodeMap.has('Hotrod33_Root');

  const isHotrod =
    !isHotrod33 &&
    (prefix.toLowerCase().includes('hotrod') ||
      (rootNode.name || '').toLowerCase().includes('hotrod') ||
      nodeMap.has('Hotrod_Root'));

  const isThunderbolt =
    prefix.toLowerCase().includes('thunderbolt') ||
    (rootNode.name || '').toLowerCase().includes('thunderbolt') ||
    nodeMap.has('Thunderbolt_Root');

  const isSialia =
    prefix.toLowerCase().includes('sialia') ||
    (rootNode.name || '').toLowerCase().includes('sialia') ||
    nodeMap.has('Sialia_Root');

  const isGoblinPs2 =
    prefix.toLowerCase().includes('goblin_ps2') ||
    (rootNode.name || '').toLowerCase().includes('goblinps2') ||
    (rootNode.name || '').toLowerCase().includes('goblin_ps2') ||
    nodeMap.has('GoblinPS2_Root');

  const isGoblin =
    !isGoblinPs2 &&
    (prefix.toLowerCase().includes('goblin') ||
      (rootNode.name || '').toLowerCase().includes('goblin') ||
      nodeMap.has('Goblin_Root'));

  const isSanremo =
    prefix.toLowerCase().includes('sanremo') ||
    (rootNode.name || '').toLowerCase().includes('sanremo') ||
    nodeMap.has('Sanremo_Root');

  const isPalominoPs2 =
    prefix.toLowerCase().includes('palomino_ps2') ||
    (rootNode.name || '').toLowerCase().includes('palominops2') ||
    (rootNode.name || '').toLowerCase().includes('palomino_ps2') ||
    nodeMap.has('PalominoPS2_Root');

  const isPalomino =
    !isPalominoPs2 &&
    (prefix.toLowerCase().includes('palomino') ||
      (rootNode.name || '').toLowerCase().includes('palomino') ||
      nodeMap.has('Palomino_Root'));
  const isPs2Hd = isGoblinPs2 || isPalominoPs2;
  const isDuntov =
    prefix.toLowerCase().includes('duntov') ||
    (rootNode.name || '').toLowerCase().includes('duntov') ||
    nodeMap.has('Duntov_Root');
  const isMilano =
    prefix.toLowerCase().includes('milano') ||
    (rootNode.name || '').toLowerCase().includes('milano') ||
    nodeMap.has('Milano_Root');
  const isKiri =
    prefix.toLowerCase().includes('kiri') ||
    (rootNode.name || '').toLowerCase().includes('kiri') ||
    nodeMap.has('Kiri_Root');
  const isLibeccio =
    prefix.toLowerCase().includes('libeccio') ||
    (rootNode.name || '').toLowerCase().includes('libeccio') ||
    nodeMap.has('Libeccio_Root');
  const isExterminator =
    prefix.toLowerCase().includes('exterminator') ||
    (rootNode.name || '').toLowerCase().includes('exterminator') ||
    nodeMap.has('Exterminator_Root');
  const isLightbody =
    prefix.toLowerCase().includes('lightbody') ||
    (rootNode.name || '').toLowerCase().includes('lightbody') ||
    nodeMap.has('Lightbody_Root');
  const isBokaroo =
    prefix.toLowerCase().includes('bokaroo') ||
    (rootNode.name || '').toLowerCase().includes('bokaroo') ||
    nodeMap.has('Bokaroo_Root');
  const isShvanTraveller =
    prefix.toLowerCase().includes('shvantraveller') ||
    (rootNode.name || '').toLowerCase().includes('shvantraveller') ||
    nodeMap.has('ShvanTraveller_Root');
  const isEugene =
    prefix.toLowerCase().includes('eugene') ||
    (rootNode.name || '').toLowerCase().includes('eugene') ||
    nodeMap.has('Eugene_Root') ||
    prefix.toLowerCase().includes('eugenmk665') ||
    (rootNode.name || '').toLowerCase().includes('eugenmk665');
  const isShvanCustom =
    prefix.toLowerCase().includes('shvancustom') ||
    (rootNode.name || '').toLowerCase().includes('shvancustom') ||
    nodeMap.has('ShvanCustom_Root');
  const isShvan92 =
    prefix.toLowerCase().includes('shvan92') ||
    (rootNode.name || '').toLowerCase().includes('shvan92') ||
    nodeMap.has('Shvan92_Root');
  const isConquer =
    prefix.toLowerCase().includes('conquer') ||
    (rootNode.name || '').toLowerCase().includes('conquer') ||
    nodeMap.has('Conquer_Root');
  const isFairheavenSW80 =
    prefix.toLowerCase().includes('fairheavensw80') ||
    (rootNode.name || '').toLowerCase().includes('fairheavensw80') ||
    nodeMap.has('FairheavenSW80_Root');
  const isFairheavenSW84 =
    prefix.toLowerCase().includes('fairheavensw84') ||
    (rootNode.name || '').toLowerCase().includes('fairheavensw84') ||
    nodeMap.has('FairheavenSW84_Root');
  const isFairheavenLT =
    prefix.toLowerCase().includes('fairheavenlt') ||
    (rootNode.name || '').toLowerCase().includes('fairheavenlt') ||
    nodeMap.has('FairheavenLT_Root');
  const isDoutrive =
    prefix.toLowerCase().includes('doutrive') ||
    (rootNode.name || '').toLowerCase().includes('doutrive') ||
    nodeMap.has('Doutrive_Root');
  const isNegotiator =
    prefix.toLowerCase().includes('negotiator') ||
    (rootNode.name || '').toLowerCase().includes('negotiator') ||
    nodeMap.has('Negotiator_Root');
  const isApx =
    prefix.toLowerCase().includes('apx') ||
    (rootNode.name || '').toLowerCase().includes('apx') ||
    nodeMap.has('Apx_Root');
  const isTrinity =
    prefix.toLowerCase().includes('trinity') ||
    (rootNode.name || '').toLowerCase().includes('trinity') ||
    nodeMap.has('Trinity_Root');
  const isCarter =
    prefix.toLowerCase().includes('carter') ||
    (rootNode.name || '').toLowerCase().includes('carter') ||
    nodeMap.has('Carter_Root');
  const isCanyon =
    prefix.toLowerCase().includes('canyon') ||
    (rootNode.name || '').toLowerCase().includes('canyon') ||
    nodeMap.has('Canyon_Root');
  const isDanielBatch =
    isHotrod33 ||
    isPalomino ||
    isDuntov ||
    isMilano ||
    isKiri ||
    isLibeccio ||
    isExterminator ||
    isLightbody ||
    isBokaroo ||
    isShvanTraveller ||
    isEugene ||
    isShvanCustom ||
    isShvan92 ||
    isConquer ||
    isFairheavenSW80 ||
    isFairheavenSW84 ||
    isFairheavenLT ||
    isDoutrive ||
    isNegotiator ||
    isApx ||
    isTrinity ||
    isCarter ||
    isCanyon;


  if (
    isHatch ||
    isRally ||
    isPhoenix ||
    isAsti ||
    isJdm ||
    isStinger ||
    isLasley ||
    isHotrod ||
    isHotrod33 ||
    isThunderbolt ||
    isSialia ||
    isGoblin ||
    isSanremo ||
    isDanielBatch ||
    isPs2Hd
  ) {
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
    if (!isRally && !isPs2Hd) smoothCarNormals(rootNode);
  }

  if (
    bodyShell &&
    !isBuggy &&
    !isFlat6 &&
    !isRally &&
    !isPhoenix &&
    !isAsti &&
    !isJdm &&
    !isStinger &&
    !isLasley &&
    !isHotrod &&
    !isHotrod33 &&
    !isThunderbolt &&
    !isSialia &&
    !isGoblin &&
    !isSanremo &&
    !isPalomino &&
    !isDuntov &&
    !isMilano &&
    !isKiri &&
    !isLibeccio &&
    !isExterminator &&
    !isLightbody &&
    !isBokaroo &&
    !isShvanTraveller &&
    !isEugene &&
    !isShvanCustom &&
    !isShvan92 &&
    !isConquer &&
    !isFairheavenSW80 &&
    !isFairheavenSW84 &&
    !isFairheavenLT &&
    !isDoutrive &&
    !isNegotiator &&
    !isApx &&
    !isTrinity &&
    !isCarter &&
    !isCanyon &&
    !isPs2Hd &&
    !meshByName('Underbody_Floorpan')
  ) {
    const floorpan = buildCarUnderbodyFloorpan(
      bodyShell,
      rootNode.getScene(),
      prefix,
      isHatch,
      meshByName('WheelWells_Inner'),
    );
    if (floorpan) {
      meshMap.set('Underbody_Floorpan', floorpan);
    }
  }
  if (bodyShell && isHatch && !meshByName('Cabin_InteriorShell')) {
    const cockpitShell = buildHatchInteriorCockpitShell(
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
  let phoenixBlinkerMat: PBRMaterial | null = null;
  let astiBlinkerMat: PBRMaterial | null = null;
  let jdmBlinkerMat: PBRMaterial | null = null;
  let stingerBlinkerMat: PBRMaterial | null = null;
  let lasleyBlinkerMat: PBRMaterial | null = null;
  let thunderboltBlinkerMat: PBRMaterial | null = null;
  let sialiaBlinkerMat: PBRMaterial | null = null;
  let goblinBlinkerMat: PBRMaterial | null = null;
  let ps2BlinkerMat: PBRMaterial | null = null;
  let danielBlinkerMat: PBRMaterial | null = null;

  if (isPs2Hd) {
    const lightMats = applyPs2HdStyle(rootNode);
    headlightMat = lightMats.headlightMat;
    taillightMat = lightMats.taillightMat;
    ps2BlinkerMat = lightMats.blinkerMat;
  } else if (isFlat6) {
    const scaleAlbedo = (mat: PBRMaterial, factor: number, minFloor = 0) => {
      const c = mat.albedoColor;
      if (!c) return;
      c.r = clamp(Math.max(c.r * factor, minFloor), 0, 1);
      c.g = clamp(Math.max(c.g * factor, minFloor), 0, 1);
      c.b = clamp(Math.max(c.b * factor, minFloor), 0, 1);
    };
    const visitedFlat6Mats = new Set<Material>();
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
      if (!(mat instanceof PBRMaterial) || visitedFlat6Mats.has(mat)) continue;
      visitedFlat6Mats.add(mat);
      mat.enableSpecularAntiAliasing = true;
      mat.directIntensity = 1.62;

      if (mat.name.endsWith('CarPaint_PorscheSilver')) {
        // Liquid Flat-6 Silver metallic with glossy automotive clearcoat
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
        // Crisp bright Flat-6 Silver metallic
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
  } else if (isPhoenix) {
    // Phoenix 455 '71 (Daniel Zhabotinsky, CC BY 4.0): muscle car fictício estilo GTA, pintura
    // preta com verniz, cromados, vidros fumês e lâmpadas separadas (farol, freio, seta, ré).
    const visitedPhoenixMats = new Set<Material>();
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
      if (!(mat instanceof PBRMaterial) || visitedPhoenixMats.has(mat)) continue;
      visitedPhoenixMats.add(mat);
      const matName = (mat.name || '').toLowerCase();
      mat.enableSpecularAntiAliasing = true;
      mat.backFaceCulling = false;
      if (matName.includes('transperent')) {
        // Vidros de verdade (janelas + lentes das lanternas): alpha blend com reflexos fortes.
        mat.albedoColor = Color3.FromHexString('#1b2a30').toLinearSpace();
        mat.metallic = 0.0;
        mat.roughness = 0.045;
        mat.alpha = 0.30;
        mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
        mat.backFaceCulling = false;
        mat.separateCullingPass = true;
        mat.needDepthPrePass = false;
        mat.directIntensity = 1.15;
        mat.environmentIntensity = 1.65;
        mat.specularIntensity = 1.45;
        mat.clearCoat.isEnabled = true;
        mat.clearCoat.intensity = 1.0;
        mat.clearCoat.roughness = 0.025;
        mat.clearCoat.indexOfRefraction = 1.5;
        continue;
      }
      mat.directIntensity = 1.24;
      mat.environmentIntensity = 1.16;
      mat.specularIntensity = 1.1;
      if (matName.includes('bodymat')) {
        // Preto profundo com verniz automotivo (menos espelhado para não puxar o tom quente do ambiente)
        mat.albedoColor = Color3.FromHexString('#0f1115').toLinearSpace();
        mat.metallic = 0.42;
        mat.roughness = 0.22;
        mat.clearCoat.isEnabled = true;
        mat.clearCoat.intensity = 0.78;
        mat.clearCoat.roughness = 0.04;
        mat.clearCoat.indexOfRefraction = 1.5;
        mat.directIntensity = 1.26;
        mat.environmentIntensity = 0.38;
        mat.specularIntensity = 1.12;
        mat.ambientTextureStrength = 0.0;
      } else if (matName.includes('light_head')) {
        mat.albedoColor = Color3.FromHexString('#fff6e0').toLinearSpace();
        mat.metallic = 0.1;
        mat.roughness = 0.12;
        mat.emissiveColor = Color3.FromHexString('#fff0d0').toLinearSpace();
        mat.emissiveIntensity = 0.22;
        mat.environmentIntensity = 1.35;
        mat.specularIntensity = 1.3;
        headlightMat = mat;
      } else if (matName.includes('light_brake')) {
        mat.albedoColor = Color3.FromHexString('#4a0503').toLinearSpace();
        mat.metallic = 0.1;
        mat.roughness = 0.12;
        mat.emissiveColor.copyFrom(TAILLIGHT_NORMAL_EMISSIVE);
        mat.emissiveIntensity = 1.0;
        mat.environmentIntensity = 1.3;
        taillightMat = mat;
      } else if (matName.includes('light_blinker')) {
        mat.albedoColor = Color3.FromHexString('#7a3d04').toLinearSpace();
        mat.metallic = 0.1;
        mat.roughness = 0.16;
        mat.emissiveColor = Color3.FromHexString('#ff9500').toLinearSpace();
        mat.emissiveIntensity = 0.25;
        mat.environmentIntensity = 1.25;
        phoenixBlinkerMat = mat;
      } else if (matName.includes('light_reverse')) {
        mat.albedoColor = Color3.FromHexString('#d8dde2').toLinearSpace();
        mat.metallic = 0.1;
        mat.roughness = 0.14;
        mat.emissiveColor = Color3.FromHexString('#f4f7fb').toLinearSpace();
        mat.emissiveIntensity = 0.15;
        mat.environmentIntensity = 1.25;
      } else if (matName.includes('tire')) {
        // Pneus + rodas cromadas (textura metallicRoughness autoral)
        mat.metallic = 0.85;
        mat.roughness = 0.34;
        mat.directIntensity = 1.26;
        mat.environmentIntensity = 1.26;
        mat.specularIntensity = 1.18;
      } else if (matName.includes('bottom')) {
        // Para-choques cromados, grade e chassis
        mat.directIntensity = 1.24;
        mat.environmentIntensity = 1.18;
        mat.specularIntensity = 1.16;
      } else if (matName.includes('interiors')) {
        mat.directIntensity = 1.18;
        mat.environmentIntensity = 1.02;
      } else if (matName.includes('numberplates')) {
        mat.roughness = 0.55;
        mat.metallic = 0.05;
        mat.directIntensity = 1.1;
        mat.environmentIntensity = 0.9;
      } else if (matName.includes('carbadges')) {
        mat.metallic = 0.75;
        mat.roughness = 0.25;
        mat.directIntensity = 1.25;
        mat.environmentIntensity = 1.35;
      }
      if (mat.bumpTexture) {
        mat.bumpTexture.level = 1.0;
      }
    }
    if (!rootNode.rotationQuaternion) {
      rootNode.rotationQuaternion = Quaternion.Identity();
    }
  } else if (isAsti) {
    // Asti Stradale '89 (Daniel Zhabotinsky, CC BY 4.0): hatch de rali italiano fictício,
    // pintura vermelho-vinho com verniz, vidros fumês e lâmpadas separadas (farol, freio,
    // seta traseira e ré).
    const visitedAstiMats = new Set<Material>();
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
      if (!(mat instanceof PBRMaterial) || visitedAstiMats.has(mat)) continue;
      visitedAstiMats.add(mat);
      const matName = (mat.name || '').toLowerCase();
      mat.enableSpecularAntiAliasing = true;
      mat.backFaceCulling = false;
      if (matName.includes('transperent')) {
        // Vidros de verdade (janelas + lentes das lanternas): alpha blend com reflexos fortes.
        mat.albedoColor = Color3.FromHexString('#1b2a30').toLinearSpace();
        mat.metallic = 0.0;
        mat.roughness = 0.045;
        mat.alpha = 0.30;
        mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
        mat.backFaceCulling = false;
        mat.separateCullingPass = true;
        mat.needDepthPrePass = false;
        mat.directIntensity = 1.15;
        mat.environmentIntensity = 1.6;
        mat.specularIntensity = 1.4;
        mat.clearCoat.isEnabled = true;
        mat.clearCoat.intensity = 1.0;
        mat.clearCoat.roughness = 0.025;
        mat.clearCoat.indexOfRefraction = 1.5;
        continue;
      }
      mat.directIntensity = 1.24;
      mat.environmentIntensity = 1.16;
      mat.specularIntensity = 1.1;
      if (matName.includes('bodymat')) {
        // Vermelho-vinho de rali com verniz automotivo (menos espelhado para não puxar o
        // tom quente do ambiente do jogo)
        mat.albedoColor = Color3.FromHexString('#7a1a1b').toLinearSpace();
        mat.metallic = 0.42;
        mat.roughness = 0.22;
        mat.clearCoat.isEnabled = true;
        mat.clearCoat.intensity = 0.78;
        mat.clearCoat.roughness = 0.04;
        mat.clearCoat.indexOfRefraction = 1.5;
        mat.directIntensity = 1.26;
        mat.environmentIntensity = 0.42;
        mat.specularIntensity = 1.15;
        mat.ambientTextureStrength = 0.0;
      } else if (matName.includes('light_head')) {
        mat.albedoColor = Color3.FromHexString('#fff6e0').toLinearSpace();
        mat.metallic = 0.1;
        mat.roughness = 0.12;
        mat.emissiveColor = Color3.FromHexString('#fff0d0').toLinearSpace();
        mat.emissiveIntensity = 0.22;
        mat.environmentIntensity = 1.35;
        mat.specularIntensity = 1.3;
        headlightMat = mat;
      } else if (matName.includes('light_brake')) {
        mat.albedoColor = Color3.FromHexString('#4a0503').toLinearSpace();
        mat.metallic = 0.1;
        mat.roughness = 0.12;
        mat.emissiveColor.copyFrom(TAILLIGHT_NORMAL_EMISSIVE);
        mat.emissiveIntensity = 1.0;
        mat.environmentIntensity = 1.3;
        taillightMat = mat;
      } else if (matName.includes('light_blinker')) {
        // Setas traseiras (indicadores / pisca-alerta)
        mat.albedoColor = Color3.FromHexString('#7a3d04').toLinearSpace();
        mat.metallic = 0.1;
        mat.roughness = 0.16;
        mat.emissiveColor = Color3.FromHexString('#ff9500').toLinearSpace();
        mat.emissiveIntensity = 0.25;
        mat.environmentIntensity = 1.25;
        astiBlinkerMat = mat;
      } else if (matName.includes('light_reverse')) {
        mat.albedoColor = Color3.FromHexString('#d8dde2').toLinearSpace();
        mat.metallic = 0.1;
        mat.roughness = 0.14;
        mat.emissiveColor = Color3.FromHexString('#f4f7fb').toLinearSpace();
        mat.emissiveIntensity = 0.15;
        mat.environmentIntensity = 1.25;
      } else if (matName.includes('tire')) {
        // Pneus + rodas (textura metallicRoughness autoral)
        mat.metallic = 0.85;
        mat.roughness = 0.34;
        mat.directIntensity = 1.26;
        mat.environmentIntensity = 1.24;
        mat.specularIntensity = 1.16;
      } else if (matName.includes('bottom')) {
        mat.directIntensity = 1.24;
        mat.environmentIntensity = 1.16;
        mat.specularIntensity = 1.14;
      } else if (matName.includes('interiors')) {
        mat.directIntensity = 1.18;
        mat.environmentIntensity = 1.02;
      } else if (matName.includes('numberplates')) {
        mat.roughness = 0.55;
        mat.metallic = 0.05;
        mat.directIntensity = 1.1;
        mat.environmentIntensity = 0.9;
      } else if (matName.includes('carbadges')) {
        mat.metallic = 0.75;
        mat.roughness = 0.25;
        mat.directIntensity = 1.25;
        mat.environmentIntensity = 1.35;
      }
      if (mat.bumpTexture) {
        mat.bumpTexture.level = 1.0;
      }
    }
    if (!rootNode.rotationQuaternion) {
      rootNode.rotationQuaternion = Quaternion.Identity();
    }
  } else if (isJdm) {
    // JDM Sport '99 (Daniel Zhabotinsky, CC BY 4.0): cupê esportivo japonês dos anos 90,
    // pintura azul metálica com verniz, vidros fumês e lâmpadas separadas (farol, freio,
    // seta dianteira/traseira e ré).
    const visitedJdmMats = new Set<Material>();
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
      if (!(mat instanceof PBRMaterial) || visitedJdmMats.has(mat)) continue;
      visitedJdmMats.add(mat);
      const matName = (mat.name || '').toLowerCase();
      mat.enableSpecularAntiAliasing = true;
      mat.backFaceCulling = false;
      if (matName.includes('transperent')) {
        // Vidros de verdade (janelas + lentes das lanternas): alpha blend com reflexos fortes.
        mat.albedoColor = Color3.FromHexString('#1b2a30').toLinearSpace();
        mat.metallic = 0.0;
        mat.roughness = 0.045;
        mat.alpha = 0.3;
        mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
        mat.backFaceCulling = false;
        mat.separateCullingPass = true;
        mat.needDepthPrePass = false;
        mat.directIntensity = 1.15;
        mat.environmentIntensity = 1.6;
        mat.specularIntensity = 1.4;
        mat.clearCoat.isEnabled = true;
        mat.clearCoat.intensity = 1.0;
        mat.clearCoat.roughness = 0.025;
        mat.clearCoat.indexOfRefraction = 1.5;
        continue;
      }
      mat.directIntensity = 1.24;
      mat.environmentIntensity = 1.16;
      mat.specularIntensity = 1.1;
      if (matName.includes('bodymat') || matName.includes('boxer96_body')) {
        mat.albedoColor = Color3.FromHexString('#1d4fae').toLinearSpace();
        mat.metallic = 0.44;
        mat.roughness = 0.22;
        mat.clearCoat.isEnabled = true;
        mat.clearCoat.intensity = 0.8;
        mat.clearCoat.roughness = 0.04;
        mat.clearCoat.indexOfRefraction = 1.5;
        mat.directIntensity = 1.26;
        mat.environmentIntensity = 0.44;
        mat.specularIntensity = 1.15;
        mat.ambientTextureStrength = 0.0;
      } else if (matName.includes('light_head')) {
        mat.albedoColor = Color3.FromHexString('#fff6e0').toLinearSpace();
        mat.metallic = 0.1;
        mat.roughness = 0.12;
        mat.emissiveColor = Color3.FromHexString('#fff0d0').toLinearSpace();
        mat.emissiveIntensity = 0.22;
        mat.environmentIntensity = 1.35;
        mat.specularIntensity = 1.3;
        headlightMat = mat;
      } else if (matName.includes('light_brake')) {
        mat.albedoColor = Color3.FromHexString('#4a0503').toLinearSpace();
        mat.metallic = 0.1;
        mat.roughness = 0.12;
        mat.emissiveColor.copyFrom(TAILLIGHT_NORMAL_EMISSIVE);
        mat.emissiveIntensity = 1.0;
        mat.environmentIntensity = 1.3;
        taillightMat = mat;
      } else if (matName.includes('light_blinker')) {
        mat.albedoColor = Color3.FromHexString('#7a3d04').toLinearSpace();
        mat.metallic = 0.1;
        mat.roughness = 0.16;
        mat.emissiveColor = Color3.FromHexString('#ff9500').toLinearSpace();
        mat.emissiveIntensity = 0.25;
        mat.environmentIntensity = 1.25;
        jdmBlinkerMat = mat;
      } else if (matName.includes('light_reverse')) {
        mat.albedoColor = Color3.FromHexString('#d8dde2').toLinearSpace();
        mat.metallic = 0.1;
        mat.roughness = 0.14;
        mat.emissiveColor = Color3.FromHexString('#f4f7fb').toLinearSpace();
        mat.emissiveIntensity = 0.15;
        mat.environmentIntensity = 1.25;
      } else if (matName.includes('tire')) {
        mat.metallic = 0.85;
        mat.roughness = 0.34;
        mat.directIntensity = 1.26;
        mat.environmentIntensity = 1.24;
        mat.specularIntensity = 1.16;
      } else if (matName.includes('bottom')) {
        mat.directIntensity = 1.24;
        mat.environmentIntensity = 1.16;
        mat.specularIntensity = 1.14;
      } else if (matName.includes('interiors')) {
        mat.directIntensity = 1.18;
        mat.environmentIntensity = 1.02;
      } else if (matName.includes('numberplates')) {
        mat.roughness = 0.55;
        mat.metallic = 0.05;
        mat.directIntensity = 1.1;
        mat.environmentIntensity = 0.9;
      } else if (matName.includes('carbadges')) {
        mat.metallic = 0.75;
        mat.roughness = 0.25;
        mat.directIntensity = 1.25;
        mat.environmentIntensity = 1.35;
      }
      if (mat.bumpTexture) {
        mat.bumpTexture.level = 1.0;
      }
    }
    if (!rootNode.rotationQuaternion) {
      rootNode.rotationQuaternion = Quaternion.Identity();
    }
  } else if (isStinger) {
    // Stinger '96 (Daniel Zhabotinsky, CC BY 4.0): cupê esportivo boxer dos anos 90,
    // pintura âmbar/dourada metálica com verniz, vidros fumês e lâmpadas separadas
    // (farol, freio, seta dianteira e ré).
    const visitedStingerMats = new Set<Material>();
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
      if (!(mat instanceof PBRMaterial) || visitedStingerMats.has(mat)) continue;
      visitedStingerMats.add(mat);
      const matName = (mat.name || '').toLowerCase();
      mat.enableSpecularAntiAliasing = true;
      mat.backFaceCulling = false;
      if (matName.includes('transperent')) {
        // Vidros de verdade (janelas + lentes das lanternas): alpha blend com reflexos fortes.
        mat.albedoColor = Color3.FromHexString('#1b2a30').toLinearSpace();
        mat.metallic = 0.0;
        mat.roughness = 0.045;
        mat.alpha = 0.3;
        mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
        mat.backFaceCulling = false;
        mat.separateCullingPass = true;
        mat.needDepthPrePass = false;
        mat.directIntensity = 1.15;
        mat.environmentIntensity = 1.6;
        mat.specularIntensity = 1.4;
        mat.clearCoat.isEnabled = true;
        mat.clearCoat.intensity = 1.0;
        mat.clearCoat.roughness = 0.025;
        mat.clearCoat.indexOfRefraction = 1.5;
        continue;
      }
      mat.directIntensity = 1.24;
      mat.environmentIntensity = 1.16;
      mat.specularIntensity = 1.1;
      if (matName.includes('bodymat') || matName.includes('boxer96_body')) {
        mat.albedoColor = Color3.FromHexString('#cf9a3f').toLinearSpace();
        mat.metallic = 0.44;
        mat.roughness = 0.22;
        mat.clearCoat.isEnabled = true;
        mat.clearCoat.intensity = 0.8;
        mat.clearCoat.roughness = 0.04;
        mat.clearCoat.indexOfRefraction = 1.5;
        mat.directIntensity = 1.26;
        mat.environmentIntensity = 0.44;
        mat.specularIntensity = 1.15;
        mat.ambientTextureStrength = 0.0;
      } else if (matName.includes('light_head')) {
        mat.albedoColor = Color3.FromHexString('#fff6e0').toLinearSpace();
        mat.metallic = 0.1;
        mat.roughness = 0.12;
        mat.emissiveColor = Color3.FromHexString('#fff0d0').toLinearSpace();
        mat.emissiveIntensity = 0.22;
        mat.environmentIntensity = 1.35;
        mat.specularIntensity = 1.3;
        headlightMat = mat;
      } else if (matName.includes('light_brake')) {
        mat.albedoColor = Color3.FromHexString('#4a0503').toLinearSpace();
        mat.metallic = 0.1;
        mat.roughness = 0.12;
        mat.emissiveColor.copyFrom(TAILLIGHT_NORMAL_EMISSIVE);
        mat.emissiveIntensity = 1.0;
        mat.environmentIntensity = 1.3;
        taillightMat = mat;
      } else if (matName.includes('light_blinker')) {
        mat.albedoColor = Color3.FromHexString('#7a3d04').toLinearSpace();
        mat.metallic = 0.1;
        mat.roughness = 0.16;
        mat.emissiveColor = Color3.FromHexString('#ff9500').toLinearSpace();
        mat.emissiveIntensity = 0.25;
        mat.environmentIntensity = 1.25;
        stingerBlinkerMat = mat;
      } else if (matName.includes('light_reverse')) {
        mat.albedoColor = Color3.FromHexString('#d8dde2').toLinearSpace();
        mat.metallic = 0.1;
        mat.roughness = 0.14;
        mat.emissiveColor = Color3.FromHexString('#f4f7fb').toLinearSpace();
        mat.emissiveIntensity = 0.15;
        mat.environmentIntensity = 1.25;
      } else if (matName.includes('tire')) {
        mat.metallic = 0.85;
        mat.roughness = 0.34;
        mat.directIntensity = 1.26;
        mat.environmentIntensity = 1.24;
        mat.specularIntensity = 1.16;
      } else if (matName.includes('bottom')) {
        mat.directIntensity = 1.24;
        mat.environmentIntensity = 1.16;
        mat.specularIntensity = 1.14;
      } else if (matName.includes('interiors')) {
        mat.directIntensity = 1.18;
        mat.environmentIntensity = 1.02;
      } else if (matName.includes('numberplates')) {
        mat.roughness = 0.55;
        mat.metallic = 0.05;
        mat.directIntensity = 1.1;
        mat.environmentIntensity = 0.9;
      } else if (matName.includes('carbadges')) {
        mat.metallic = 0.75;
        mat.roughness = 0.25;
        mat.directIntensity = 1.25;
        mat.environmentIntensity = 1.35;
      }
      if (mat.bumpTexture) {
        mat.bumpTexture.level = 1.0;
      }
    }
    if (!rootNode.rotationQuaternion) {
      rootNode.rotationQuaternion = Quaternion.Identity();
    }
  } else if (isLasley) {
    // Lasley '67 (Daniel Zhabotinsky, CC BY 4.0): compacto clássico britânico (teto branco na
    // textura do assoalho "UCB_BOTTOM"), pintura preta com verniz, 6 faróis redondos, vidros
    // fumês e lâmpadas separadas (farol, freio, seta dianteira/traseira e ré).
    const visitedLasleyMats = new Set<Material>();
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
      if (!(mat instanceof PBRMaterial) || visitedLasleyMats.has(mat)) continue;
      visitedLasleyMats.add(mat);
      const matName = (mat.name || '').toLowerCase();
      mat.enableSpecularAntiAliasing = true;
      mat.backFaceCulling = false;
      if (matName.includes('transperent')) {
        mat.albedoColor = Color3.FromHexString('#1b2a30').toLinearSpace();
        mat.metallic = 0.0;
        mat.roughness = 0.045;
        mat.alpha = 0.3;
        mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
        mat.backFaceCulling = false;
        mat.separateCullingPass = true;
        mat.needDepthPrePass = false;
        mat.directIntensity = 1.15;
        mat.environmentIntensity = 1.6;
        mat.specularIntensity = 1.4;
        mat.clearCoat.isEnabled = true;
        mat.clearCoat.intensity = 1.0;
        mat.clearCoat.roughness = 0.025;
        mat.clearCoat.indexOfRefraction = 1.5;
        continue;
      }
      mat.directIntensity = 1.24;
      mat.environmentIntensity = 1.16;
      mat.specularIntensity = 1.1;
      if (matName.includes('bodymat')) {
        mat.albedoColor = Color3.FromHexString('#22221f').toLinearSpace();
        mat.metallic = 0.44;
        mat.roughness = 0.22;
        mat.clearCoat.isEnabled = true;
        mat.clearCoat.intensity = 0.8;
        mat.clearCoat.roughness = 0.04;
        mat.clearCoat.indexOfRefraction = 1.5;
        mat.directIntensity = 1.26;
        mat.environmentIntensity = 0.44;
        mat.specularIntensity = 1.15;
        mat.ambientTextureStrength = 0.0;
      } else if (matName.includes('light_head')) {
        mat.albedoColor = Color3.FromHexString('#fff6e0').toLinearSpace();
        mat.metallic = 0.1;
        mat.roughness = 0.12;
        mat.emissiveColor = Color3.FromHexString('#fff0d0').toLinearSpace();
        mat.emissiveIntensity = 0.22;
        mat.environmentIntensity = 1.35;
        mat.specularIntensity = 1.3;
        headlightMat = mat;
      } else if (matName.includes('light_brake')) {
        mat.albedoColor = Color3.FromHexString('#4a0503').toLinearSpace();
        mat.metallic = 0.1;
        mat.roughness = 0.12;
        mat.emissiveColor.copyFrom(TAILLIGHT_NORMAL_EMISSIVE);
        mat.emissiveIntensity = 1.0;
        mat.environmentIntensity = 1.3;
        taillightMat = mat;
      } else if (matName.includes('light_blinker')) {
        mat.albedoColor = Color3.FromHexString('#7a3d04').toLinearSpace();
        mat.metallic = 0.1;
        mat.roughness = 0.16;
        mat.emissiveColor = Color3.FromHexString('#ff9500').toLinearSpace();
        mat.emissiveIntensity = 0.25;
        mat.environmentIntensity = 1.25;
        lasleyBlinkerMat = mat;
      } else if (matName.includes('light_reverse')) {
        mat.albedoColor = Color3.FromHexString('#d8dde2').toLinearSpace();
        mat.metallic = 0.1;
        mat.roughness = 0.14;
        mat.emissiveColor = Color3.FromHexString('#f4f7fb').toLinearSpace();
        mat.emissiveIntensity = 0.15;
        mat.environmentIntensity = 1.25;
      } else if (matName.includes('tire')) {
        mat.metallic = 0.85;
        mat.roughness = 0.34;
        mat.directIntensity = 1.26;
        mat.environmentIntensity = 1.24;
        mat.specularIntensity = 1.16;
      } else if (matName.includes('bottom')) {
        mat.directIntensity = 1.24;
        mat.environmentIntensity = 1.16;
        mat.specularIntensity = 1.14;
      } else if (matName.includes('interiors')) {
        mat.directIntensity = 1.18;
        mat.environmentIntensity = 1.02;
      } else if (matName.includes('numberplates')) {
        mat.roughness = 0.55;
        mat.metallic = 0.05;
        mat.directIntensity = 1.1;
        mat.environmentIntensity = 0.9;
      } else if (matName.includes('carbadges')) {
        mat.metallic = 0.75;
        mat.roughness = 0.25;
        mat.directIntensity = 1.25;
        mat.environmentIntensity = 1.35;
      }
      if (mat.bumpTexture) {
        mat.bumpTexture.level = 1.0;
      }
    }
    if (!rootNode.rotationQuaternion) {
      rootNode.rotationQuaternion = Quaternion.Identity();
    }
  } else if (isSanremo) {
    // Sanremo '70 (Daniel Zhabotinsky, CC BY 4.0): cupê esportivo italiano clássico vermelho
    // com verniz, grade/trim em máscara, vidros fumês e lâmpadas separadas (farol, freio, ré).
    const visitedSanremoMats = new Set<Material>();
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
      if (!(mat instanceof PBRMaterial) || visitedSanremoMats.has(mat)) continue;
      visitedSanremoMats.add(mat);
      const matName = (mat.name || '').toLowerCase();
      mat.enableSpecularAntiAliasing = true;
      mat.backFaceCulling = false;
      if (matName.includes('transperent')) {
        mat.albedoColor = Color3.FromHexString('#1b2a30').toLinearSpace();
        mat.metallic = 0.0;
        mat.roughness = 0.045;
        mat.alpha = 0.3;
        mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
        mat.backFaceCulling = false;
        mat.separateCullingPass = true;
        mat.needDepthPrePass = false;
        mat.directIntensity = 1.15;
        mat.environmentIntensity = 1.6;
        mat.specularIntensity = 1.4;
        mat.clearCoat.isEnabled = true;
        mat.clearCoat.intensity = 1.0;
        mat.clearCoat.roughness = 0.025;
        mat.clearCoat.indexOfRefraction = 1.5;
        continue;
      }
      mat.directIntensity = 1.24;
      mat.environmentIntensity = 1.16;
      mat.specularIntensity = 1.1;
      if (matName.includes('bodymat')) {
        mat.albedoColor = Color3.FromHexString('#c01f1b').toLinearSpace();
        mat.metallic = 0.36;
        mat.roughness = 0.23;
        mat.clearCoat.isEnabled = true;
        mat.clearCoat.intensity = 0.8;
        mat.clearCoat.roughness = 0.04;
        mat.clearCoat.indexOfRefraction = 1.5;
        mat.directIntensity = 1.26;
        mat.environmentIntensity = 0.48;
        mat.specularIntensity = 1.15;
        mat.ambientTextureStrength = 0.0;
      } else if (matName.includes('light_head')) {
        mat.albedoColor = Color3.FromHexString('#fff6e0').toLinearSpace();
        mat.metallic = 0.1;
        mat.roughness = 0.12;
        mat.emissiveColor = Color3.FromHexString('#ffe9c2').toLinearSpace();
        mat.emissiveIntensity = 0.22;
        mat.environmentIntensity = 1.35;
        mat.specularIntensity = 1.3;
        headlightMat = mat;
      } else if (matName.includes('light_brake')) {
        mat.albedoColor = Color3.FromHexString('#4a0503').toLinearSpace();
        mat.metallic = 0.1;
        mat.roughness = 0.12;
        mat.emissiveColor.copyFrom(TAILLIGHT_NORMAL_EMISSIVE);
        mat.emissiveIntensity = 1.0;
        mat.environmentIntensity = 1.3;
        taillightMat = mat;
      } else if (matName.includes('light_reverse')) {
        mat.albedoColor = Color3.FromHexString('#d8dde2').toLinearSpace();
        mat.metallic = 0.1;
        mat.roughness = 0.14;
        mat.emissiveColor = Color3.FromHexString('#f4f7fb').toLinearSpace();
        mat.emissiveIntensity = 0.15;
        mat.environmentIntensity = 1.25;
      } else if (matName.includes('genmasktrim')) {
        mat.albedoColor = Color3.FromHexString('#1d1f21').toLinearSpace();
        mat.metallic = 0.4;
        mat.roughness = 0.32;
      } else if (matName.includes('tire')) {
        mat.metallic = 0.85;
        mat.roughness = 0.34;
        mat.directIntensity = 1.26;
        mat.environmentIntensity = 1.24;
        mat.specularIntensity = 1.16;
      } else if (matName.includes('bottom')) {
        mat.directIntensity = 1.24;
        mat.environmentIntensity = 1.16;
        mat.specularIntensity = 1.14;
      } else if (matName.includes('interiors')) {
        mat.directIntensity = 1.18;
        mat.environmentIntensity = 1.02;
      } else if (matName.includes('numberplates')) {
        mat.roughness = 0.55;
        mat.metallic = 0.05;
        mat.directIntensity = 1.1;
        mat.environmentIntensity = 0.9;
      } else if (matName.includes('carbadges')) {
        mat.metallic = 0.75;
        mat.roughness = 0.25;
        mat.directIntensity = 1.25;
        mat.environmentIntensity = 1.35;
      }
      if (mat.bumpTexture) {
        mat.bumpTexture.level = 1.0;
      }
    }
    if (!rootNode.rotationQuaternion) {
      rootNode.rotationQuaternion = Quaternion.Identity();
    }
  } else if (isSialia) {
    // Sialia SW '68 (Daniel Zhabotinsky, CC BY 4.0): perua clássica vermelha com verniz,
    // vidros fumês, cromados no UCB_BOTTOM e lâmpadas separadas (farol/neblina, freio, seta, ré).
    const visitedSialiaMats = new Set<Material>();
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
      if (!(mat instanceof PBRMaterial) || visitedSialiaMats.has(mat)) continue;
      visitedSialiaMats.add(mat);
      const matName = (mat.name || '').toLowerCase();
      mat.enableSpecularAntiAliasing = true;
      mat.backFaceCulling = false;
      if (matName.includes('transperent')) {
        mat.albedoColor = Color3.FromHexString('#1b2a30').toLinearSpace();
        mat.metallic = 0.0;
        mat.roughness = 0.045;
        mat.alpha = 0.3;
        mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
        mat.backFaceCulling = false;
        mat.separateCullingPass = true;
        mat.needDepthPrePass = false;
        mat.directIntensity = 1.15;
        mat.environmentIntensity = 1.6;
        mat.specularIntensity = 1.4;
        mat.clearCoat.isEnabled = true;
        mat.clearCoat.intensity = 1.0;
        mat.clearCoat.roughness = 0.025;
        mat.clearCoat.indexOfRefraction = 1.5;
        continue;
      }
      mat.directIntensity = 1.24;
      mat.environmentIntensity = 1.16;
      mat.specularIntensity = 1.1;
      if (matName.includes('sialia') && matName.includes('body')) {
        mat.albedoColor = Color3.FromHexString('#b5241e').toLinearSpace();
        mat.metallic = 0.36;
        mat.roughness = 0.24;
        mat.clearCoat.isEnabled = true;
        mat.clearCoat.intensity = 0.8;
        mat.clearCoat.roughness = 0.04;
        mat.clearCoat.indexOfRefraction = 1.5;
        mat.directIntensity = 1.26;
        mat.environmentIntensity = 0.48;
        mat.specularIntensity = 1.15;
        mat.ambientTextureStrength = 0.0;
      } else if (matName.includes('light_head')) {
        mat.albedoColor = Color3.FromHexString('#fff6e0').toLinearSpace();
        mat.metallic = 0.1;
        mat.roughness = 0.12;
        mat.emissiveColor = Color3.FromHexString('#fff0d0').toLinearSpace();
        mat.emissiveIntensity = 0.22;
        mat.environmentIntensity = 1.35;
        mat.specularIntensity = 1.3;
        headlightMat = mat;
      } else if (matName.includes('light_brake')) {
        mat.albedoColor = Color3.FromHexString('#4a0503').toLinearSpace();
        mat.metallic = 0.1;
        mat.roughness = 0.12;
        mat.emissiveColor.copyFrom(TAILLIGHT_NORMAL_EMISSIVE);
        mat.emissiveIntensity = 1.0;
        mat.environmentIntensity = 1.3;
        taillightMat = mat;
      } else if (matName.includes('light_blinker')) {
        mat.albedoColor = Color3.FromHexString('#7a3d04').toLinearSpace();
        mat.metallic = 0.1;
        mat.roughness = 0.16;
        mat.emissiveColor = Color3.FromHexString('#ff9500').toLinearSpace();
        mat.emissiveIntensity = 0.25;
        mat.environmentIntensity = 1.25;
        sialiaBlinkerMat = mat;
      } else if (matName.includes('light_reverse')) {
        mat.albedoColor = Color3.FromHexString('#d8dde2').toLinearSpace();
        mat.metallic = 0.1;
        mat.roughness = 0.14;
        mat.emissiveColor = Color3.FromHexString('#f4f7fb').toLinearSpace();
        mat.emissiveIntensity = 0.15;
        mat.environmentIntensity = 1.25;
      } else if (matName.includes('tire')) {
        mat.metallic = 0.85;
        mat.roughness = 0.34;
        mat.directIntensity = 1.26;
        mat.environmentIntensity = 1.24;
        mat.specularIntensity = 1.16;
      } else if (matName.includes('bottom')) {
        mat.directIntensity = 1.24;
        mat.environmentIntensity = 1.16;
        mat.specularIntensity = 1.14;
      } else if (matName.includes('interiors')) {
        mat.directIntensity = 1.18;
        mat.environmentIntensity = 1.02;
      } else if (matName.includes('numberplates')) {
        mat.roughness = 0.55;
        mat.metallic = 0.05;
        mat.directIntensity = 1.1;
        mat.environmentIntensity = 0.9;
      } else if (matName.includes('carbadges')) {
        mat.metallic = 0.75;
        mat.roughness = 0.25;
        mat.directIntensity = 1.25;
        mat.environmentIntensity = 1.35;
      }
      if (mat.bumpTexture) {
        mat.bumpTexture.level = 1.0;
      }
    }
    if (!rootNode.rotationQuaternion) {
      rootNode.rotationQuaternion = Quaternion.Identity();
    }
  } else if (isGoblin) {
    // V12 Goblin (ollitei, CC BY 4.0): supercarro fictício verde/preto brilhante, vidros escuros,
    // pinças pretas e lâmpadas separadas (farol, lanternas de freio e setas âmbar).
    const visitedGoblinMats = new Set<Material>();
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
      if (!(mat instanceof PBRMaterial) || visitedGoblinMats.has(mat)) continue;
      visitedGoblinMats.add(mat);
      const matName = (mat.name || '').toLowerCase();
      mat.enableSpecularAntiAliasing = true;
      mat.backFaceCulling = false;
      if (matName.includes('goblin') && matName.includes('glass')) {
        mat.albedoColor = Color3.FromHexString('#0d1a22').toLinearSpace();
        mat.metallic = 0.0;
        mat.roughness = 0.05;
        mat.alpha = 0.42;
        mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
        mat.backFaceCulling = false;
        mat.separateCullingPass = true;
        mat.needDepthPrePass = false;
        mat.directIntensity = 1.15;
        mat.environmentIntensity = 1.6;
        mat.specularIntensity = 1.4;
        mat.clearCoat.isEnabled = true;
        mat.clearCoat.intensity = 1.0;
        mat.clearCoat.roughness = 0.025;
        mat.clearCoat.indexOfRefraction = 1.5;
        continue;
      }
      mat.directIntensity = 1.24;
      mat.environmentIntensity = 1.12;
      mat.specularIntensity = 1.12;
      if (matName.includes('goblin_body')) {
        mat.albedoColor = Color3.White();
        mat.metallic = 0.38;
        mat.roughness = 0.27;
        mat.clearCoat.isEnabled = true;
        mat.clearCoat.intensity = 0.85;
        mat.clearCoat.roughness = 0.035;
        mat.clearCoat.indexOfRefraction = 1.5;
        mat.environmentIntensity = 1.1;
        mat.specularIntensity = 1.25;
      } else if (matName.includes('goblin_clearcoat')) {
        mat.albedoColor = Color3.FromHexString('#0b0d10').toLinearSpace();
        mat.metallic = 0.35;
        mat.roughness = 0.1;
        mat.clearCoat.isEnabled = true;
        mat.clearCoat.intensity = 0.9;
        mat.clearCoat.roughness = 0.03;
        mat.environmentIntensity = 1.35;
      } else if (matName.includes('light_head')) {
        mat.albedoColor = Color3.FromHexString('#e8f3ff').toLinearSpace();
        mat.metallic = 0.1;
        mat.roughness = 0.1;
        mat.emissiveColor = Color3.FromHexString('#dcecff').toLinearSpace();
        mat.emissiveIntensity = 0.25;
        mat.environmentIntensity = 1.4;
        mat.specularIntensity = 1.35;
        headlightMat = mat;
      } else if (matName.includes('light_brake')) {
        mat.albedoColor = Color3.FromHexString('#4a0503').toLinearSpace();
        mat.metallic = 0.1;
        mat.roughness = 0.12;
        mat.emissiveColor.copyFrom(TAILLIGHT_NORMAL_EMISSIVE);
        mat.emissiveIntensity = 1.0;
        mat.environmentIntensity = 1.3;
        taillightMat = mat;
      } else if (matName.includes('light_blinker')) {
        mat.albedoColor = Color3.FromHexString('#7a3d04').toLinearSpace();
        mat.metallic = 0.1;
        mat.roughness = 0.16;
        mat.emissiveColor = Color3.FromHexString('#ff9500').toLinearSpace();
        mat.emissiveIntensity = 0.25;
        mat.environmentIntensity = 1.25;
        goblinBlinkerMat = mat;
      } else if (matName.includes('tire')) {
        mat.albedoColor = Color3.FromHexString('#0b0b0d').toLinearSpace();
        mat.metallic = 0.0;
        mat.roughness = 0.86;
        mat.directIntensity = 1.12;
        mat.environmentIntensity = 0.32;
      }
      if (mat.bumpTexture) {
        mat.bumpTexture.level = 1.0;
      }
    }
    if (!rootNode.rotationQuaternion) {
      rootNode.rotationQuaternion = Quaternion.Identity();
    }
  } else if (isHotrod) {
    // Hot rod 1933 (Daniel Zhabotinsky, CC BY 4.0): cupê vinho com pintura sólida e verniz,
    // cromados/motor no material UCB_BOTTOM, vidros fumês e lanternas traseiras.
    const visitedHotrodMats = new Set<Material>();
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
      if (!(mat instanceof PBRMaterial) || visitedHotrodMats.has(mat)) continue;
      visitedHotrodMats.add(mat);
      const matName = (mat.name || '').toLowerCase();
      mat.enableSpecularAntiAliasing = true;
      mat.backFaceCulling = false;
      if (matName.includes('transperent')) {
        mat.albedoColor = Color3.FromHexString('#1b2a30').toLinearSpace();
        mat.metallic = 0.0;
        mat.roughness = 0.045;
        mat.alpha = 0.3;
        mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
        mat.backFaceCulling = false;
        mat.separateCullingPass = true;
        mat.needDepthPrePass = false;
        mat.directIntensity = 1.15;
        mat.environmentIntensity = 1.6;
        mat.specularIntensity = 1.4;
        mat.clearCoat.isEnabled = true;
        mat.clearCoat.intensity = 1.0;
        mat.clearCoat.roughness = 0.025;
        mat.clearCoat.indexOfRefraction = 1.5;
        continue;
      }
      mat.directIntensity = 1.24;
      mat.environmentIntensity = 1.16;
      mat.specularIntensity = 1.1;
      if (matName.includes('bodymat')) {
        mat.albedoColor = Color3.FromHexString('#5c1524').toLinearSpace();
        mat.metallic = 0.44;
        mat.roughness = 0.22;
        mat.clearCoat.isEnabled = true;
        mat.clearCoat.intensity = 0.8;
        mat.clearCoat.roughness = 0.04;
        mat.clearCoat.indexOfRefraction = 1.5;
        mat.directIntensity = 1.26;
        mat.environmentIntensity = 0.44;
        mat.specularIntensity = 1.15;
        mat.ambientTextureStrength = 0.0;
      } else if (matName.includes('light_head')) {
        mat.albedoColor = Color3.FromHexString('#fff6e0').toLinearSpace();
        mat.metallic = 0.1;
        mat.roughness = 0.12;
        mat.emissiveColor = Color3.FromHexString('#fff0d0').toLinearSpace();
        mat.emissiveIntensity = 0.22;
        mat.environmentIntensity = 1.35;
        mat.specularIntensity = 1.3;
        headlightMat = mat;
      } else if (matName.includes('light_brake')) {
        mat.albedoColor = Color3.FromHexString('#4a0503').toLinearSpace();
        mat.metallic = 0.1;
        mat.roughness = 0.12;
        mat.emissiveColor.copyFrom(TAILLIGHT_NORMAL_EMISSIVE);
        mat.emissiveIntensity = 1.0;
        mat.environmentIntensity = 1.3;
        taillightMat = mat;
      } else if (matName.includes('light_blinker')) {
        mat.albedoColor = Color3.FromHexString('#7a3d04').toLinearSpace();
        mat.metallic = 0.1;
        mat.roughness = 0.16;
        mat.emissiveColor = Color3.FromHexString('#ff9500').toLinearSpace();
        mat.emissiveIntensity = 0.25;
        mat.environmentIntensity = 1.25;
        thunderboltBlinkerMat = mat;
      } else if (matName.includes('light_reverse')) {
        mat.albedoColor = Color3.FromHexString('#d8dde2').toLinearSpace();
        mat.metallic = 0.1;
        mat.roughness = 0.14;
        mat.emissiveColor = Color3.FromHexString('#f4f7fb').toLinearSpace();
        mat.emissiveIntensity = 0.15;
        mat.environmentIntensity = 1.25;
      } else if (matName.includes('tire')) {
        mat.metallic = 0.85;
        mat.roughness = 0.34;
        mat.directIntensity = 1.26;
        mat.environmentIntensity = 1.24;
        mat.specularIntensity = 1.16;
      } else if (matName.includes('bottom')) {
        mat.directIntensity = 1.24;
        mat.environmentIntensity = 1.16;
        mat.specularIntensity = 1.14;
      } else if (matName.includes('interiors')) {
        mat.directIntensity = 1.18;
        mat.environmentIntensity = 1.02;
      } else if (matName.includes('numberplates')) {
        mat.roughness = 0.55;
        mat.metallic = 0.05;
        mat.directIntensity = 1.1;
        mat.environmentIntensity = 0.9;
      } else if (matName.includes('carbadges')) {
        mat.metallic = 0.75;
        mat.roughness = 0.25;
        mat.directIntensity = 1.25;
        mat.environmentIntensity = 1.35;
      }
      if (mat.bumpTexture) {
        mat.bumpTexture.level = 1.0;
      }
    }
    if (!rootNode.rotationQuaternion) {
      rootNode.rotationQuaternion = Quaternion.Identity();
    }
  } else if (isThunderbolt) {
    // Thunderbolt '96 (Daniel Zhabotinsky, CC BY 4.0): sedã de rali japonês amarelo-alaranjado
    // com verniz, vidros fumês e lâmpadas separadas (farol, freio, seta dianteira/lateral/traseira e ré).
    const visitedThunderboltMats = new Set<Material>();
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
      if (!(mat instanceof PBRMaterial) || visitedThunderboltMats.has(mat)) continue;
      visitedThunderboltMats.add(mat);
      const matName = (mat.name || '').toLowerCase();
      mat.enableSpecularAntiAliasing = true;
      mat.backFaceCulling = false;
      if (matName.includes('transperent')) {
        mat.albedoColor = Color3.FromHexString('#1b2a30').toLinearSpace();
        mat.metallic = 0.0;
        mat.roughness = 0.045;
        mat.alpha = 0.3;
        mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
        mat.backFaceCulling = false;
        mat.separateCullingPass = true;
        mat.needDepthPrePass = false;
        mat.directIntensity = 1.15;
        mat.environmentIntensity = 1.6;
        mat.specularIntensity = 1.4;
        mat.clearCoat.isEnabled = true;
        mat.clearCoat.intensity = 1.0;
        mat.clearCoat.roughness = 0.025;
        mat.clearCoat.indexOfRefraction = 1.5;
        continue;
      }
      mat.directIntensity = 1.24;
      mat.environmentIntensity = 1.16;
      mat.specularIntensity = 1.1;
      if (matName.includes('bodymat') || matName.includes('thunderbolt96_body')) {
        mat.albedoColor = Color3.FromHexString('#f0a81e').toLinearSpace();
        mat.metallic = 0.44;
        mat.roughness = 0.22;
        mat.clearCoat.isEnabled = true;
        mat.clearCoat.intensity = 0.8;
        mat.clearCoat.roughness = 0.04;
        mat.clearCoat.indexOfRefraction = 1.5;
        mat.directIntensity = 1.26;
        mat.environmentIntensity = 0.44;
        mat.specularIntensity = 1.15;
        mat.ambientTextureStrength = 0.0;
      } else if (matName.includes('light_head')) {
        mat.albedoColor = Color3.FromHexString('#fff6e0').toLinearSpace();
        mat.metallic = 0.1;
        mat.roughness = 0.12;
        mat.emissiveColor = Color3.FromHexString('#fff0d0').toLinearSpace();
        mat.emissiveIntensity = 0.22;
        mat.environmentIntensity = 1.35;
        mat.specularIntensity = 1.3;
        headlightMat = mat;
      } else if (matName.includes('light_brake')) {
        mat.albedoColor = Color3.FromHexString('#4a0503').toLinearSpace();
        mat.metallic = 0.1;
        mat.roughness = 0.12;
        mat.emissiveColor.copyFrom(TAILLIGHT_NORMAL_EMISSIVE);
        mat.emissiveIntensity = 1.0;
        mat.environmentIntensity = 1.3;
        taillightMat = mat;
      } else if (matName.includes('light_blinker')) {
        mat.albedoColor = Color3.FromHexString('#7a3d04').toLinearSpace();
        mat.metallic = 0.1;
        mat.roughness = 0.16;
        mat.emissiveColor = Color3.FromHexString('#ff9500').toLinearSpace();
        mat.emissiveIntensity = 0.25;
        mat.environmentIntensity = 1.25;
        thunderboltBlinkerMat = mat;
      } else if (matName.includes('light_reverse')) {
        mat.albedoColor = Color3.FromHexString('#d8dde2').toLinearSpace();
        mat.metallic = 0.1;
        mat.roughness = 0.14;
        mat.emissiveColor = Color3.FromHexString('#f4f7fb').toLinearSpace();
        mat.emissiveIntensity = 0.15;
        mat.environmentIntensity = 1.25;
      } else if (matName.includes('tire')) {
        mat.metallic = 0.85;
        mat.roughness = 0.34;
        mat.directIntensity = 1.26;
        mat.environmentIntensity = 1.24;
        mat.specularIntensity = 1.16;
      } else if (matName.includes('bottom')) {
        mat.directIntensity = 1.24;
        mat.environmentIntensity = 1.16;
        mat.specularIntensity = 1.14;
      } else if (matName.includes('interiors')) {
        mat.directIntensity = 1.18;
        mat.environmentIntensity = 1.02;
      } else if (matName.includes('numberplates')) {
        mat.roughness = 0.55;
        mat.metallic = 0.05;
        mat.directIntensity = 1.1;
        mat.environmentIntensity = 0.9;
      } else if (matName.includes('carbadges')) {
        mat.metallic = 0.75;
        mat.roughness = 0.25;
        mat.directIntensity = 1.25;
        mat.environmentIntensity = 1.35;
      }
      if (mat.bumpTexture) {
        mat.bumpTexture.level = 1.0;
      }
    }
    if (!rootNode.rotationQuaternion) {
      rootNode.rotationQuaternion = Quaternion.Identity();
    }
  } else if (isDanielBatch) {
    const lightMats = applyDanielBatchMaterials(rootNode);
    headlightMat = lightMats.headlightMat;
    taillightMat = lightMats.taillightMat;
    danielBlinkerMat = lightMats.blinkerMat;
  } else {
    upgradeMusclePaintAndGlass(rootNode);
    upgradeMuscleGeometryAndOutlines(
      rootNode,
      rootNode.getScene(),
      prefix,
    );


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
        if (isHatch) {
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
  const hasCustomLights =
    isFlat6 ||
    isRally ||
    isPhoenix ||
    isAsti ||
    isJdm ||
    isStinger ||
    isLasley ||
    isHotrod ||
    isHotrod33 ||
    isThunderbolt ||
    isSialia ||
    isGoblin ||
    isSanremo ||
    isDanielBatch ||
    isPs2Hd;
  const markerMat = isPs2Hd
    ? ps2BlinkerMat
    : isPhoenix
    ? phoenixBlinkerMat
    : isJdm
      ? jdmBlinkerMat
      : isStinger
        ? stingerBlinkerMat
        : isLasley
          ? lasleyBlinkerMat
          : isThunderbolt
              ? thunderboltBlinkerMat
              : isSialia
                ? sialiaBlinkerMat
                : isGoblin
                  ? goblinBlinkerMat
                  : isDanielBatch
                    ? danielBlinkerMat
                    : hasCustomLights
                      ? null
                : (() => {
        const m = meshByName('MarkerLamps');
        if (!m || !(m.material instanceof PBRMaterial)) return null;
        if (m.material.emissiveColor.r === 0 && m.material.emissiveColor.g === 0 && m.material.emissiveColor.b === 0) {
          m.material.emissiveColor = Color3.FromHexString('#f59e0b').toLinearSpace();
        }
        return m.material;
      })();
  const rearMarkerMat = isAsti
    ? astiBlinkerMat
    : hasCustomLights
    ? null
    : (() => {
        const m = meshByName('RearSideMarkers');
        if (!m || !(m.material instanceof PBRMaterial)) return null;
        if (m.material.emissiveColor.r === 0 && m.material.emissiveColor.g === 0 && m.material.emissiveColor.b === 0) {
          m.material.emissiveColor = Color3.FromHexString('#dc2626').toLinearSpace();
        }
        return m.material;
      })();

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
  if (carId === 'hatch') {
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
  if (carId === 'flat6') {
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
  if (carId === 'phoenix') {
    return {
      spotHex: '#fff3da',
      coneRgb: [1.0, 0.92, 0.78],
      pods: [
        { x: -0.66, y: 0.60, z: 2.215, flareW: 0.52, flareH: 0.26, flareWeight: 0.95 },
        { x: 0.66, y: 0.60, z: 2.215, flareW: 0.52, flareH: 0.26, flareWeight: 0.95 },
      ],
    };
  }
  if (carId === 'asti') {
    // Faróis quádruplos redondos do hatch de rali italiano (2 internos + 2 externos)
    return {
      spotHex: '#fff1d4',
      coneRgb: [1.0, 0.93, 0.78],
      pods: [
        { x: -0.622, y: 0.65, z: 1.905, flareW: 0.36, flareH: 0.18, flareWeight: 0.94 },
        { x: -0.505, y: 0.64, z: 1.905, flareW: 0.34, flareH: 0.17, flareWeight: 0.88 },
        { x: 0.505, y: 0.64, z: 1.905, flareW: 0.34, flareH: 0.17, flareWeight: 0.88 },
        { x: 0.622, y: 0.65, z: 1.905, flareW: 0.36, flareH: 0.18, flareWeight: 0.94 },
      ],
    };
  }
  if (carId === 'jdm') {
    // JDM Sport '99: 4 lentes em 2 clusters por lado (externo + interno), tom branco frio
    return {
      spotHex: '#eef5ff',
      coneRgb: [0.87, 0.94, 1.0],
      pods: [
        { x: -0.574, y: 0.605, z: 1.816, flareW: 0.42, flareH: 0.20, flareWeight: 0.94 },
        { x: -0.459, y: 0.60, z: 1.927, flareW: 0.36, flareH: 0.18, flareWeight: 0.88 },
        { x: 0.459, y: 0.60, z: 1.927, flareW: 0.36, flareH: 0.18, flareWeight: 0.88 },
        { x: 0.574, y: 0.605, z: 1.816, flareW: 0.42, flareH: 0.20, flareWeight: 0.94 },
      ],
    };
  }
  if (carId === 'stinger') {
    // Stinger '96: 4 lentes em 2 clusters por lado (externo + interno), tom quente
    return {
      spotHex: '#ffefcf',
      coneRgb: [1.0, 0.91, 0.76],
      pods: [
        { x: -0.634, y: 0.631, z: 1.665, flareW: 0.42, flareH: 0.22, flareWeight: 0.94 },
        { x: -0.520, y: 0.595, z: 1.770, flareW: 0.36, flareH: 0.19, flareWeight: 0.88 },
        { x: 0.520, y: 0.595, z: 1.770, flareW: 0.36, flareH: 0.19, flareWeight: 0.88 },
        { x: 0.634, y: 0.631, z: 1.665, flareW: 0.42, flareH: 0.22, flareWeight: 0.94 },
      ],
    };
  }
  if (carId === 'lasley') {
    // Lasley '67: 2 faróis principais redondos + 4 faróis de para-choque (Mini clássico)
    return {
      spotHex: '#ffe9c4',
      coneRgb: [1.0, 0.9, 0.73],
      pods: [
        { x: -0.496, y: 0.596, z: 1.44, flareW: 0.46, flareH: 0.23, flareWeight: 0.95 },
        { x: 0.496, y: 0.596, z: 1.44, flareW: 0.46, flareH: 0.23, flareWeight: 0.95 },
        { x: -0.285, y: 0.477, z: 1.521, flareW: 0.22, flareH: 0.11, flareWeight: 0.6 },
        { x: -0.096, y: 0.477, z: 1.541, flareW: 0.22, flareH: 0.11, flareWeight: 0.6 },
        { x: 0.096, y: 0.477, z: 1.541, flareW: 0.22, flareH: 0.11, flareWeight: 0.6 },
        { x: 0.285, y: 0.477, z: 1.521, flareW: 0.22, flareH: 0.11, flareWeight: 0.6 },
      ],
    };
  }

  if (carId === 'sanremo') {
    // Sanremo '70: 2 faróis redondos no painel frontal, halogênio clássico quente
    return {
      spotHex: '#ffe9c2',
      coneRgb: [1.0, 0.9, 0.74],
      pods: [
        { x: -0.551, y: 0.5, z: 1.973, flareW: 0.46, flareH: 0.23, flareWeight: 0.95 },
        { x: 0.551, y: 0.5, z: 1.973, flareW: 0.46, flareH: 0.23, flareWeight: 0.95 },
      ],
    };
  }
  if (carId === 'sialia') {
    // Sialia SW '68: 4 faróis redondos (2 externos + 2 internos), tom quente de halogênio clássico
    return {
      spotHex: '#ffe9c2',
      coneRgb: [1.0, 0.9, 0.74],
      pods: [
        { x: -0.512, y: 0.628, z: 1.931, flareW: 0.46, flareH: 0.23, flareWeight: 0.94 },
        { x: -0.354, y: 0.628, z: 1.949, flareW: 0.36, flareH: 0.18, flareWeight: 0.88 },
        { x: 0.354, y: 0.628, z: 1.949, flareW: 0.36, flareH: 0.18, flareWeight: 0.88 },
        { x: 0.512, y: 0.628, z: 1.931, flareW: 0.46, flareH: 0.23, flareWeight: 0.94 },
      ],
    };
  }
  if (carId === 'goblin_ps2') {
    // V12 Goblin PS2-HD: mesmos 2 faróis angulares do original, tom PS2-HD unificado.
    return {
      spotHex: '#fff2df',
      coneRgb: [1.0, 0.94, 0.85],
      pods: [
        { x: -0.539, y: 0.485, z: 1.925, flareW: 0.6, flareH: 0.22, flareWeight: 0.96 },
        { x: 0.539, y: 0.485, z: 1.925, flareW: 0.6, flareH: 0.22, flareWeight: 0.96 },
      ],
    };
  }
  if (carId === 'goblin') {
    // V12 Goblin: 2 faróis angulares afilados, LED branco-frio
    return {
      spotHex: '#e8f4ff',
      coneRgb: [0.84, 0.92, 1.0],
      pods: [
        { x: -0.539, y: 0.485, z: 1.925, flareW: 0.6, flareH: 0.22, flareWeight: 0.96 },
        { x: 0.539, y: 0.485, z: 1.925, flareW: 0.6, flareH: 0.22, flareWeight: 0.96 },
      ],
    };
  }
  if (carId === 'thunderbolt') {
    // Thunderbolt '96: 2 faróis retangulares largos (estilo Evo/Impreza WRX), tom quente
    return {
      spotHex: '#fff1d6',
      coneRgb: [1.0, 0.93, 0.79],
      pods: [
        { x: -0.476, y: 0.59, z: 1.99, flareW: 0.62, flareH: 0.19, flareWeight: 0.95 },
        { x: 0.476, y: 0.59, z: 1.99, flareW: 0.62, flareH: 0.19, flareWeight: 0.95 },
      ],
    };
  }
  if (carId === 'rally') {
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
  if (carId === 'buggy') {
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
  if (carId === 'palomino_ps2') {
    // Palomino Special '67 PS2-HD: mesmos 2 faróis redondos do original, tom PS2-HD unificado.
    return {
      spotHex: '#fff2df',
      coneRgb: [1.0, 0.94, 0.85],
      pods: [
        { x: -0.658, y: 0.605, z: 1.97, flareW: 0.48, flareH: 0.24, flareWeight: 0.95 },
        { x: 0.658, y: 0.605, z: 1.97, flareW: 0.48, flareH: 0.24, flareWeight: 0.95 },
      ],
    };
  }
  if (carId === 'palomino') {
    // Palomino Special '67: 2 faróis redondos grandes de muscle clássico, halogênio quente
    return {
      spotHex: '#ffe8bd',
      coneRgb: [1.0, 0.89, 0.7],
      pods: [
        { x: -0.658, y: 0.605, z: 1.97, flareW: 0.48, flareH: 0.24, flareWeight: 0.95 },
        { x: 0.658, y: 0.605, z: 1.97, flareW: 0.48, flareH: 0.24, flareWeight: 0.95 },
      ],
    };
  }
  if (carId === 'duntov') {
    // Duntov '57: 2 faróis redondos cromados, tom quente de época
    return {
      spotHex: '#ffe9c4',
      coneRgb: [1.0, 0.9, 0.74],
      pods: [
        { x: -0.687, y: 0.69, z: 2.14, flareW: 0.53, flareH: 0.27, flareWeight: 0.95 },
        { x: 0.687, y: 0.69, z: 2.14, flareW: 0.53, flareH: 0.27, flareWeight: 0.95 },
      ],
    };
  }
  if (carId === 'milano') {
    // Milano '95: 2 faróis retangulares largos de hatch italiano, halogênio branco-frio
    return {
      spotHex: '#f0f4ff',
      coneRgb: [0.88, 0.94, 1.0],
      pods: [
        { x: -0.524, y: 0.653, z: 1.91, flareW: 0.64, flareH: 0.22, flareWeight: 0.95 },
        { x: 0.524, y: 0.653, z: 1.91, flareW: 0.64, flareH: 0.22, flareWeight: 0.95 },
      ],
    };
  }
  if (carId === 'kiri') {
    // Kiri '86: 2 faróis retangulares sealed-beam de sedã oitentista, tom quente
    return {
      spotHex: '#fff1d0',
      coneRgb: [1.0, 0.92, 0.78],
      pods: [
        { x: -0.593, y: 0.652, z: 2.03, flareW: 0.55, flareH: 0.24, flareWeight: 0.95 },
        { x: 0.593, y: 0.652, z: 2.03, flareW: 0.55, flareH: 0.24, flareWeight: 0.95 },
      ],
    };
  }
  if (carId === 'libeccio') {
    // Libeccio V6 '91: 2 conjuntos largos/angulares (painel duplo por lado), cupê italiano
    return {
      spotHex: '#fff4dc',
      coneRgb: [1.0, 0.94, 0.8],
      pods: [
        { x: -0.573, y: 0.627, z: 1.96, flareW: 0.7, flareH: 0.25, flareWeight: 0.95 },
        { x: 0.573, y: 0.627, z: 1.96, flareW: 0.7, flareH: 0.25, flareWeight: 0.95 },
      ],
    };
  }
  if (carId === 'exterminator') {
    // Exterminator '00: 2 faróis angulares afilados de supercarro, LED branco-frio
    return {
      spotHex: '#e9f3ff',
      coneRgb: [0.84, 0.92, 1.0],
      pods: [
        { x: -0.414, y: 0.564, z: 2.03, flareW: 0.6, flareH: 0.23, flareWeight: 0.96 },
        { x: 0.414, y: 0.564, z: 2.03, flareW: 0.6, flareH: 0.23, flareWeight: 0.96 },
      ],
    };
  }
  if (carId === 'lightbody') {
    // Lightbody Lifted '85: 2 faróis retangulares sealed-beam de picape oitentista, tom quente
    return {
      spotHex: '#ffeec6',
      coneRgb: [1.0, 0.91, 0.75],
      pods: [
        { x: -0.533, y: 0.868, z: 2.345, flareW: 0.56, flareH: 0.24, flareWeight: 0.95 },
        { x: 0.533, y: 0.868, z: 2.345, flareW: 0.56, flareH: 0.24, flareWeight: 0.95 },
      ],
    };
  }
  if (carId === 'bokaroo') {
    // Bokaroo '67: 2 faróis redondos grandes de 4x4 clássico anos 60, halogênio quente
    // (lentes em ±0,670, y 1,014, z 2,043; flares em z ≈ 2,14).
    return {
      spotHex: '#ffe8bd',
      coneRgb: [1.0, 0.89, 0.7],
      pods: [
        { x: -0.67, y: 1.014, z: 2.14, flareW: 0.5, flareH: 0.25, flareWeight: 0.95 },
        { x: 0.67, y: 1.014, z: 2.14, flareW: 0.5, flareH: 0.25, flareWeight: 0.95 },
      ],
    };
  }
  if (carId === 'shvantraveller') {
    // Shvan 92 Traveller: 2 conjuntos retangulares horizontais de van anos 90,
    // halogêneo neutro (lentes medidas em x ±0,663, y 0,96, z 2,405).
    return {
      spotHex: '#fff2d8',
      coneRgb: [1.0, 0.94, 0.82],
      pods: [
        { x: -0.663, y: 0.96, z: 2.405, flareW: 0.6, flareH: 0.2, flareWeight: 0.95 },
        { x: 0.663, y: 0.96, z: 2.405, flareW: 0.6, flareH: 0.2, flareWeight: 0.95 },
      ],
    };
  }
  if (carId === 'shvan92') {
    // Shvan '92: 4 faróis retangulares quad-lamps (2 por lado) de van anos 90,
    // halogêneo branco-quente — lentes internas ±0,606 e externas ±0,777, y≈1,018;
    // frente do vidro z≈2,545 (GLB final normalizado em 5,184 m).
    return {
      spotHex: '#fff0d2',
      coneRgb: [1.0, 0.92, 0.78],
      pods: [
        { x: -0.777, y: 1.018, z: 2.54, flareW: 0.4, flareH: 0.18, flareWeight: 0.95 },
        { x: -0.606, y: 1.018, z: 2.545, flareW: 0.36, flareH: 0.17, flareWeight: 0.88 },
        { x: 0.606, y: 1.018, z: 2.545, flareW: 0.36, flareH: 0.17, flareWeight: 0.88 },
        { x: 0.777, y: 1.018, z: 2.54, flareW: 0.4, flareH: 0.18, flareWeight: 0.95 },
      ],
    };
  }
  if (carId === 'shvancustom') {
    // Shvan 92 Custom: 4 lentes retangulares sealed-beam (2 por lado) — padrão de van
    // americana anos 80/90; halogêneo branco-quente. Lentes em x ±0,743 (externa) e
    // ±0,583 (interna), y≈0,961; vidro/frente z≈2,334/2,348 (já centralizado no bbox).
    return {
      spotHex: '#fff1d6',
      coneRgb: [1.0, 0.93, 0.79],
      pods: [
        { x: -0.743, y: 0.960, z: 2.334, flareW: 0.40, flareH: 0.18, flareWeight: 0.95 },
        { x: -0.583, y: 0.962, z: 2.348, flareW: 0.36, flareH: 0.17, flareWeight: 0.88 },
        { x: 0.583, y: 0.962, z: 2.348, flareW: 0.36, flareH: 0.17, flareWeight: 0.88 },
        { x: 0.743, y: 0.960, z: 2.334, flareW: 0.40, flareH: 0.18, flareWeight: 0.95 },
      ],
    };
  }
  if (carId === 'fairheavensw80') {
    // Fairheaven SW '80: 4 faróis retangulares sealed-beam (2 por lado, quádruplos anos 80),
    // halogênio selado quente; lentes medidas em x ±0,6727 (externo) e ±0,500 (interno),
    // y≈0,680; flares em z ≈ 2,2866 (externo) / 2,3184 (interno).
    return {
      spotHex: '#ffeec8',
      coneRgb: [1.0, 0.91, 0.75],
      pods: [
        { x: -0.6727, y: 0.68, z: 2.2866, flareW: 0.5, flareH: 0.22, flareWeight: 0.95 },
        { x: -0.5, y: 0.6797, z: 2.3184, flareW: 0.46, flareH: 0.21, flareWeight: 0.88 },
        { x: 0.5, y: 0.6797, z: 2.3184, flareW: 0.46, flareH: 0.21, flareWeight: 0.88 },
        { x: 0.6727, y: 0.68, z: 2.2866, flareW: 0.5, flareH: 0.22, flareWeight: 0.95 },
      ],
    };
  }
  if (carId === 'fairheavenlt') {
    // Fairheaven LT '80: 4 faróis retangulares sealed-beam (2 por lado, quádruplos anos 80),
    // halogênio selado quente. Lentes medidas no GLB final (centralizado em X/Z, escala 1,000):
    // externas em x ±0,673 (0,155×0,097 m; vidro até z 2,246) e internas em x ±0,500
    // (0,158×0,099 m; vidro até z 2,277), y 0,680.
    return {
      spotHex: '#ffeec8',
      coneRgb: [1.0, 0.91, 0.75],
      pods: [
        { x: -0.673, y: 0.68, z: 2.246, flareW: 0.5, flareH: 0.22, flareWeight: 0.95 },
        { x: -0.5, y: 0.68, z: 2.277, flareW: 0.46, flareH: 0.21, flareWeight: 0.88 },
        { x: 0.5, y: 0.68, z: 2.277, flareW: 0.46, flareH: 0.21, flareWeight: 0.88 },
        { x: 0.673, y: 0.68, z: 2.246, flareW: 0.5, flareH: 0.22, flareWeight: 0.95 },
      ],
    };
  }
  if (carId === 'fairheavensw84') {
    // Fairheaven SW '84: 4 faróis retangulares sealed-beam (2 por lado, quádruplos
    // anos 80), halogênio selado quente. Lentes medidas no GLB final (escala 1,000,
    // centralizado em X/Z): externas em x ±0,6793, centro y 0,6764, vidro em
    // z 2,1708 (face z 2,1908); internas em x ±0,5200, y 0,6764, vidro em z 2,2106
    // (face z 2,2306). Lente ~0,145 × 0,107 m.
    return {
      spotHex: '#ffeec8',
      coneRgb: [1.0, 0.91, 0.75],
      pods: [
        { x: -0.6793, y: 0.6764, z: 2.191, flareW: 0.46, flareH: 0.22, flareWeight: 0.95 },
        { x: -0.5200, y: 0.6764, z: 2.231, flareW: 0.44, flareH: 0.21, flareWeight: 0.88 },
        { x: 0.5200, y: 0.6764, z: 2.231, flareW: 0.44, flareH: 0.21, flareWeight: 0.88 },
        { x: 0.6793, y: 0.6764, z: 2.191, flareW: 0.46, flareH: 0.22, flareWeight: 0.95 },
      ],
    };
  }
  if (carId === 'hotrod33') {
    // Coupe '33 Hot Rod #3: 2 faróis redondos clássicos (lente Ø 0,2007 m) em aros
    // cromados, halogênio quente de época; lentes medidas no GLB final (escala 1,000)
    // em x ±0,3688, y 0,6975, centro z 1,822 (face 1,8317); flare em z 1,8917.
    return {
      spotHex: '#ffe6b5',
      coneRgb: [0.99, 0.88, 0.68],
      pods: [
        { x: -0.3688, y: 0.6975, z: 1.8917, flareW: 0.38, flareH: 0.19, flareWeight: 0.95 },
        { x: 0.3688, y: 0.6975, z: 1.8917, flareW: 0.38, flareH: 0.19, flareWeight: 0.95 },
      ],
    };
  }
  if (carId === 'eugene') {
    // Eugene MK6 '65: 2 faróis redondos clássicos (lente Ø≈0,18 m em moldura
    // quadrada, após normalizar 4,40 m), halogêneo quente de época — lentes
    // medidas em x ±0,353, y 1,002, z 1,926; vidro até z 1,946.
    return {
      spotHex: '#ffe7b8',
      coneRgb: [1.0, 0.88, 0.68],
      pods: [
        { x: -0.353, y: 1.0017, z: 1.953, flareW: 0.34, flareH: 0.17, flareWeight: 0.95 },
        { x: 0.353, y: 1.0017, z: 1.953, flareW: 0.34, flareH: 0.17, flareWeight: 0.95 },
      ],
    };
  }
  if (carId === 'conquer') {
    // Conquer '89 Pickup: 2 faróis retangulares sealed-beam de picape oitentista,
    // halogêneo quente — lentes medidas em x ±0,551, y 0,805, centro z 2,348;
    // vidro/frente z 2,393 (modelo final normalizado em 5,00 m, centralizado).
    return {
      spotHex: '#fff0c4',
      coneRgb: [1.0, 0.92, 0.74],
      pods: [
        { x: -0.5505, y: 0.8046, z: 2.393, flareW: 0.64, flareH: 0.23, flareWeight: 0.95 },
        { x: 0.5505, y: 0.8046, z: 2.393, flareW: 0.64, flareH: 0.23, flareWeight: 0.95 },
      ],
    };
  }
  if (carId === 'doutrive') {
    // Doutrive '78: 2 faróis redondos clássicos (lentes Ø≈0,16 m em ±0,6466, y 0,7024,
    // centro z 2,138; recentralizados após normalizar 4,95 m), halogênio quente de época.
    return {
      spotHex: '#ffe9c2',
      coneRgb: [1.0, 0.9, 0.74],
      pods: [
        { x: -0.6466, y: 0.7024, z: 2.187, flareW: 0.36, flareH: 0.18, flareWeight: 0.95 },
        { x: 0.6466, y: 0.7024, z: 2.187, flareW: 0.36, flareH: 0.18, flareWeight: 0.95 },
      ],
    };
  }
  if (carId === 'trinity') {
    // Trinity '03: 2 lentes por lado (principal retangular larga embaixo +
    // auxiliar menor acima e interna), halogêneo branco-frio de sedã esportivo
    // 2003. Medidas no GLB final (L 4,70 m, centralizado em Z): principal
    // x ±0,6892, y 0,6199, centro z 2,0404 (face 2,0719); auxiliar x ±0,6797,
    // y 0,7248, centro z 2,0079 (face 2,0140). Pods ~6 mm à frente da lente.
    // Neblinas no para-choque (malha própria): x ±0,6433, y 0,3455, z 2,19.
    return {
      spotHex: '#f1f6ff',
      coneRgb: [0.89, 0.94, 1.0],
      pods: [
        { x: -0.6892, y: 0.6199, z: 2.078, flareW: 0.42, flareH: 0.21, flareWeight: 0.95 },
        { x: -0.6797, y: 0.7248, z: 2.020, flareW: 0.3, flareH: 0.15, flareWeight: 0.84 },
        { x: 0.6797, y: 0.7248, z: 2.020, flareW: 0.3, flareH: 0.15, flareWeight: 0.84 },
        { x: 0.6892, y: 0.6199, z: 2.078, flareW: 0.42, flareH: 0.21, flareWeight: 0.95 },
      ],
    };
  }
  if (carId === 'negotiator') {
    // Negotiator '80: 4 faróis retangulares sealed-beam (externo + interno por lado),
    // halogêneo quente de sedã americano oitentista. Medidas nativas do GLB final
    // (escala 1,000, L 4,940 m): lentes em x ±0,6127 (externo) / ±0,4268 (interno),
    // y 0,6633; flares em z ≈2,264 (externo) / 2,269 (interno).
    return {
      spotHex: '#ffedc6',
      coneRgb: [1.0, 0.92, 0.77],
      pods: [
        { x: -0.6127, y: 0.6633, z: 2.264, flareW: 0.34, flareH: 0.18, flareWeight: 0.94 },
        { x: -0.4268, y: 0.6633, z: 2.269, flareW: 0.32, flareH: 0.17, flareWeight: 0.88 },
        { x: 0.4268, y: 0.6633, z: 2.269, flareW: 0.32, flareH: 0.17, flareWeight: 0.88 },
        { x: 0.6127, y: 0.6633, z: 2.264, flareW: 0.34, flareH: 0.18, flareWeight: 0.94 },
      ],
    };
  }
  if (carId === 'apx') {
    // APX '70: 2 faróis principais em pods (±0,6615, 0,6643, abertura z≈2,0413, sem malha de
    // lente) + 2 luzes retangulares baixas no para-choque (±0,6410, 0,4232, face z=2,0221),
    // halógeno selado quente de concept americano 1970.
    return {
      spotHex: '#ffe9c2',
      coneRgb: [1.0, 0.9, 0.74],
      pods: [
        { x: -0.6615, y: 0.6643, z: 2.04, flareW: 0.54, flareH: 0.25, flareWeight: 0.95 },
        { x: 0.6615, y: 0.6643, z: 2.04, flareW: 0.54, flareH: 0.25, flareWeight: 0.95 },
        { x: -0.641, y: 0.4232, z: 2.025, flareW: 0.34, flareH: 0.14, flareWeight: 0.62 },
        { x: 0.641, y: 0.4232, z: 2.025, flareW: 0.34, flareH: 0.14, flareWeight: 0.62 },
      ],
    };
  }
  if (carId === 'carter') {
    // Carter '98: 2 faróis horizontais largos de sedã anos 90, halogêneo
    // branco-quente (lentes medidas em x ±0,43–0,85, y 0,59–0,71, z 1,91–2,37;
    // frente da lente em z ≈ 2,34–2,37). 2 neblinas no para-choque
    // (x ±0,672, y 0,333, z ≈ 2,30; peso menor).
    return {
      spotHex: '#fff3d9',
      coneRgb: [1.0, 0.94, 0.81],
      pods: [
        { x: -0.64, y: 0.642, z: 2.35, flareW: 0.6, flareH: 0.21, flareWeight: 0.95 },
        { x: 0.64, y: 0.642, z: 2.35, flareW: 0.6, flareH: 0.21, flareWeight: 0.95 },
        { x: -0.672, y: 0.333, z: 2.3, flareW: 0.24, flareH: 0.12, flareWeight: 0.58 },
        { x: 0.672, y: 0.333, z: 2.3, flareW: 0.24, flareH: 0.12, flareWeight: 0.58 },
      ],
    };
  }
  if (carId === 'canyon') {
    // Canyon '75 Custom: 4 faróis redondos sealed-beam (2 externos + 2 internos)
    // de táxi/hot rod americano anos 70, halogênio quente de época. Medidas no
    // GLB final (L 5,00 m, centralizado em Z): externos x ±0,76069, internos
    // ±0,60205, y 0,85342; centro da lente z 2,39885 (frente do vidro 2,41129,
    // flares 2,44541); lentes Ø≈0,151 m.
    return {
      spotHex: '#ffe8bd',
      coneRgb: [1.0, 0.89, 0.7],
      pods: [
        { x: -0.76069, y: 0.85342, z: 2.411, flareW: 0.38, flareH: 0.19, flareWeight: 0.95 },
        { x: -0.60205, y: 0.85342, z: 2.411, flareW: 0.32, flareH: 0.16, flareWeight: 0.88 },
        { x: 0.60205, y: 0.85342, z: 2.411, flareW: 0.32, flareH: 0.16, flareWeight: 0.88 },
        { x: 0.76069, y: 0.85342, z: 2.411, flareW: 0.38, flareH: 0.19, flareWeight: 0.95 },
      ],
    };
  }
  // Muscle twin quad angel-eye pods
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
