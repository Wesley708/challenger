import {
  AbstractMesh,
  Color3,
  Matrix,
  Mesh,
  Node as BabylonNode,
  PBRMaterial,
  PhysicsBody,
  PhysicsMotionType,
  PhysicsShapeBox,
  PhysicsShapeCylinder,
  Quaternion,
  Scene,
  ShadowGenerator,
  StandardMaterial,
  TransformNode,
  Vector3,
} from '@babylonjs/core';
import { getAssetUrl, importGlbMeshes } from '../../utils/assets';
import { aplicarEstiloLowPoly } from './dayNightSky';

export const ASSET_MODELS_DIR = getAssetUrl('assets/models/');

export function composeThinBuffer(
  transforms: Array<{ pos: Vector3; yaw?: number; scale?: Vector3; color?: [number, number, number] }>,
): { matrices: Float32Array; colors: Float32Array | null } {
  const n = transforms.length;
  const matrices = new Float32Array(n * 16);
  const hasColors = n > 0 && Boolean(transforms[0].color);
  const colors = hasColors ? new Float32Array(n * 4) : null;
  const q = new Quaternion();
  const s = new Vector3(1, 1, 1);
  const m = new Matrix();

  for (let i = 0; i < n; i++) {
    const t = transforms[i];
    Quaternion.RotationYawPitchRollToRef(t.yaw ?? 0, 0, 0, q);
    if (t.scale) {
      s.copyFrom(t.scale);
    } else {
      s.set(1, 1, 1);
    }
    Matrix.ComposeToRef(s, q, t.pos, m);
    m.copyToArray(matrices, i * 16);
    if (colors && t.color) {
      colors[i * 4] = t.color[0];
      colors[i * 4 + 1] = t.color[1];
      colors[i * 4 + 2] = t.color[2];
      colors[i * 4 + 3] = 1;
    }
  }
  return { matrices, colors };
}

export function applyThinInstances(
  mesh: Mesh,
  transforms: Array<{ pos: Vector3; yaw?: number; scale?: Vector3; color?: [number, number, number] }>,
  alwaysActive = true,
  staticBuffer = true,
) {
  if (transforms.length === 0) {
    mesh.isVisible = false;
    return;
  }
  const { matrices, colors } = composeThinBuffer(transforms);
  mesh.thinInstanceSetBuffer('matrix', matrices, 16, staticBuffer);
  if (colors) {
    mesh.thinInstanceSetBuffer('color', colors, 4, staticBuffer);
  }
  mesh.thinInstanceRefreshBoundingInfo(true);
  mesh.alwaysSelectAsActiveMesh = alwaysActive;
}

export function mergeStaticGroup(
  name: string,
  meshes: Mesh[],
  parent: TransformNode,
  options?: {
    receiveShadows?: boolean;
    castShadows?: boolean;
    shadowGenerator?: ShadowGenerator | null;
    shadowCasters?: Mesh[];
  },
): Mesh | null {
  const valid = meshes.filter((m) => m && !m.isDisposed() && m.getTotalVertices() > 0);
  if (valid.length === 0) return null;
  if (valid.length === 1) {
    const single = valid[0];
    single.isPickable = false;
    single.receiveShadows = options?.receiveShadows ?? single.receiveShadows;
    if (options?.castShadows) {
      if (options.shadowCasters && !options.shadowCasters.includes(single)) {
        options.shadowCasters.push(single);
      }
      options.shadowGenerator?.addShadowCaster(single, false);
    }
    return single;
  }

  for (const m of valid) {
    m.computeWorldMatrix(true);
  }
  const merged = Mesh.MergeMeshes(valid, false, true, undefined, false, false);
  if (!merged) return null;

  for (const src of valid) {
    options?.shadowGenerator?.removeShadowCaster(src, false);
    for (const child of src.getChildren(undefined, true)) {
      if (child instanceof TransformNode) {
        child.setParent(parent);
      }
    }
    src.dispose(true, false);
  }

  merged.name = name;
  merged.parent = parent;
  merged.isPickable = false;
  merged.checkCollisions = false;
  merged.disableEdgesRendering();
  merged.receiveShadows = options?.receiveShadows ?? false;
  if (options?.castShadows) {
    if (options.shadowCasters) {
      options.shadowCasters.push(merged);
    }
    options.shadowGenerator?.addShadowCaster(merged, false);
  }
  return merged;
}

export function consolidateGlbMeshesByMaterial(
  prefix: string,
  meshes: ReadonlyArray<unknown>,
  worldRoot: TransformNode,
  options: {
    receiveShadows: boolean;
    castShadows: boolean;
    shadowGenerator?: ShadowGenerator | null;
  },
): Mesh[] {
  const buckets = new Map<string, Mesh[]>();
  const singletons: Mesh[] = [];
  for (const raw of meshes) {
    if (!(raw instanceof Mesh) || raw.isDisposed() || !raw.isEnabled() || !raw.isVisible) continue;
    if (raw.getTotalVertices() === 0 || raw.hasThinInstances || raw.skeleton) continue;
    const mat = raw.material;
    if (!mat) continue;

    const lower = (raw.name || '').toLowerCase();
    const matLower = (mat.name || '').toLowerCase();
    if (
      lower.includes('sigred') ||
      lower.includes('siggreen') ||
      lower.includes('gantry_led') ||
      lower.includes('gantry_panel') ||
      lower.includes('glass') ||
      lower.includes('window') ||
      lower.includes('vidro') ||
      lower.includes('lamp') ||
      lower.includes('bulb') ||
      lower.includes('beacon') ||
      matLower.includes('gantry_led') ||
      matLower.includes('gantry_panel') ||
      matLower.includes('glass')
    ) {
      continue;
    }

    if (mat instanceof PBRMaterial) {
      if (mat.emissiveTexture || mat.alpha < 0.99) continue;
      const ec = mat.emissiveColor;
      if (ec && (ec.r > 0.01 || ec.g > 0.01 || ec.b > 0.01)) continue;
    }

    const key = `${mat.uniqueId}_${raw.sideOrientation}`;
    let list = buckets.get(key);
    if (!list) {
      list = [];
      buckets.set(key, list);
    }
    list.push(raw);
  }

  const outMeshes: Mesh[] = [];
  let idx = 0;
  for (const group of buckets.values()) {
    if (group.length < 2) {
      singletons.push(group[0]);
      continue;
    }
    const merged = mergeStaticGroup(`${prefix}_merged_${idx++}`, group, worldRoot, {
      receiveShadows: options.receiveShadows,
      castShadows: options.castShadows && !((group[0].name || '').toLowerCase().includes('glass')),
      shadowGenerator: options.shadowGenerator,
    });
    if (merged) {
      freezeStaticSubtree(merged, { freezeMaterials: true, freezeBounds: true });
      outMeshes.push(merged);
    }
  }
  for (const s of singletons) {
    if (!s.isDisposed()) outMeshes.push(s);
  }
  return outMeshes;
}

export function shouldFreezeStaticMaterial(mat: unknown): mat is PBRMaterial | StandardMaterial {
  if (!(mat instanceof PBRMaterial) && !(mat instanceof StandardMaterial)) return false;
  if (mat.isFrozen) return false;
  const lower = (mat.name || '').toLowerCase();
  if (
    lower.includes('water') ||
    lower.includes('chrono') ||
    lower.includes('towersign') ||
    lower.includes('_signmat') ||
    lower.includes('_podmat') ||
    lower.includes('sigred') ||
    lower.includes('siggreen') ||
    lower.includes('road') ||
    lower.includes('plaza') ||
    lower.includes('concrete') ||
    lower.includes('redtrim') ||
    lower.includes('pitwall') ||
    lower.includes('checker') ||
    lower.includes('gridline') ||
    lower.includes('garage') ||
    lower.includes('grandstand') ||
    lower.includes('gantrystart') ||
    lower.includes('streetbulb') ||
    lower.includes('terrain') ||
    lower.includes('verge') ||
    lower.includes('gravel') ||
    lower.includes('curb')
  ) {
    return false;
  }
  return true;
}

export function freezeStaticSubtree(
  root: BabylonNode,
  options?: { freezeMaterials?: boolean; freezeBounds?: boolean },
): void {
  const freezeMaterials = options?.freezeMaterials ?? true;
  const freezeBounds = options?.freezeBounds ?? true;

  // Subárvores com animação própria por frame (pás de turbina, balões, redemoinhos, neon do
  // cenário do deserto) não podem ter matriz/materiais congelados — o update() os movimenta.
  const isDynamicSubtree = (node: BabylonNode): boolean => {
    let cur: BabylonNode | null = node;
    while (cur) {
      const n = (cur.name || '').toLowerCase();
      if (n.startsWith('desertscenery') || n.startsWith('alpinescenery')) return true;
      cur = cur.parent as BabylonNode | null;
    }
    return false;
  };

  const visitNode = (node: BabylonNode) => {
    const lower = (node.name || '').toLowerCase();
    if (
      lower.startsWith('distboard_') ||
      lower.startsWith('dpst_') ||
      lower.startsWith('dbrd_') ||
      isDynamicSubtree(node)
    ) {
      return;
    }
    if (node instanceof TransformNode && !node.infiniteDistance) {
      node.computeWorldMatrix(true);
      node.freezeWorldMatrix();
    }
    if (node instanceof AbstractMesh) {
      node.isPickable = false;
      if (freezeBounds && !node.hasThinInstances && !node.infiniteDistance) {
        node.doNotSyncBoundingInfo = true;
      }
      if (freezeMaterials && shouldFreezeStaticMaterial(node.material)) {
        const isHeroLightMesh =
          lower.includes('pitgarage') || lower.includes('gantrystart');
        if (
          !isHeroLightMesh &&
          (node.material instanceof PBRMaterial || node.material instanceof StandardMaterial) &&
          !node.material.isFrozen
        ) {
          node.material.maxSimultaneousLights = 4;
        }
        node.material.freeze();
      }
    }
  };

  visitNode(root);
  for (const desc of root.getDescendants(false)) {
    visitNode(desc);
  }
}

export function loadThinInstancedGlb(
  scene: Scene,
  parent: TransformNode,
  fileName: string,
  selectTransforms: (
    meshName: string,
  ) => Array<{ pos: Vector3; yaw?: number; scale?: Vector3; color?: [number, number, number] }> | null,
  options?: {
    receiveShadows?: boolean;
    castShadows?: boolean;
    shadowGenerator?: ShadowGenerator | null;
    disableFog?: boolean;
    preserveEmissive?: boolean;
    alwaysActive?: boolean;
    transformMesh?: (mesh: Mesh) => void;
  },
) {
  const receiveShadows = options?.receiveShadows ?? true;
  const castShadows = options?.castShadows ?? true;
  const alwaysActive = options?.alwaysActive ?? true;
  importGlbMeshes(ASSET_MODELS_DIR, fileName, scene)
    .then((result) => {
      const templatePairs: Array<{
        mesh: Mesh;
        transforms: Array<{ pos: Vector3; yaw?: number; scale?: Vector3; color?: [number, number, number] }>;
      }> = [];
      for (const m of result.meshes) {
        if (!(m instanceof Mesh) || m.getTotalVertices() === 0) continue;
        const transforms = selectTransforms(m.name);
        if (!transforms) continue;
        m.computeWorldMatrix(true);
        m.bakeTransformIntoVertices(m.computeWorldMatrix(true));
        if (options?.transformMesh) {
          options.transformMesh(m);
        }
        m.parent = parent;
        m.position.set(0, 0, 0);
        m.rotationQuaternion = null;
        m.rotation.set(0, 0, 0);
        m.scaling.set(1, 1, 1);
        m.isPickable = false;
        templatePairs.push({ mesh: m, transforms });
      }
      if (templatePairs.length > 0) {
        const templateMeshes = templatePairs.map((p) => p.mesh);
        aplicarEstiloLowPoly(templateMeshes, {
          isCarro: false,
          gerarSombra: castShadows,
          receberSombra: receiveShadows,
          shadowGenerator: options?.shadowGenerator ?? null,
          preserveEmissive: options?.preserveEmissive ?? false,
          disableFog: options?.disableFog ?? false,
        });
        for (const pair of templatePairs) {
          applyThinInstances(pair.mesh, pair.transforms, alwaysActive);
          freezeStaticSubtree(pair.mesh, { freezeMaterials: true, freezeBounds: false });
        }
      }
    })
    .catch((err) => {
      if (!scene.isDisposed) {
        console.error(`Failed to load ${fileName} from Blender:`, err);
      }
    });
}

export function createStaticBoxBody(
  scene: Scene,
  parent: TransformNode,
  name: string,
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  depth: number,
  yaw = 0,
): PhysicsBody {
  const node = new TransformNode(name, scene);
  node.parent = parent;
  node.position.set(x, y, z);
  node.rotationQuaternion = Quaternion.RotationYawPitchRoll(yaw, 0, 0);
  const body = new PhysicsBody(node, PhysicsMotionType.STATIC, false, scene);
  const shape = new PhysicsShapeBox(
    Vector3.Zero(),
    Quaternion.Identity(),
    new Vector3(width, height, depth),
    scene,
  );
  shape.material = { restitution: 0.12, friction: 0.04 };
  body.shape = shape;
  return body;
}

export function createStaticCylinderBody(
  scene: Scene,
  parent: TransformNode,
  name: string,
  x: number,
  y: number,
  z: number,
  radius: number,
  height: number,
): PhysicsBody {
  const node = new TransformNode(name, scene);
  node.parent = parent;
  node.position.set(x, y, z);
  node.rotationQuaternion = Quaternion.Identity();
  const body = new PhysicsBody(node, PhysicsMotionType.STATIC, false, scene);
  const shape = new PhysicsShapeCylinder(
    new Vector3(0, -height * 0.5, 0),
    new Vector3(0, height * 0.5, 0),
    radius,
    scene,
  );
  shape.material = { restitution: 0.12, friction: 0.04 };
  body.shape = shape;
  return body;
}

export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const c = new Color3();
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h * 12) % 12;
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  c.set(f(0), f(8), f(4));
  return [c.r, c.g, c.b];
}

