import {
  AbstractMesh,
  Material,
  Mesh,
  PBRMaterial,
  Scene,
  StandardMaterial,
  TransformNode,
} from '@babylonjs/core';

/**
 * Shader / material warm-up helpers.
 *
 * Goals:
 *  - compile every material/mesh variant used by the race before the player is dropped on the grid
 *    (PBR, Standard and the pooled ShaderMaterial effects such as smoke/flames/skids/sparks/lamps);
 *  - keep the material light count stable after the glTF loader bumps `maxSimultaneousLights` on
 *    every scene material (`Math.max(mat.maxSimultaneousLights, scene.lights.length)`), which
 *    otherwise recompiles every material at the first car switch;
 *  - freeze static world materials / transforms so `isReadyForSubMesh` and world-matrix updates
 *    become no-ops for the hundreds of static props in the circuit;
 *  - make runtime-only `emissiveIntensity` updates dirty-free (it is a uniform-only property, but
 *    Babylon's PBRMaterial decorator marks all submeshes dirty whenever it is assigned).
 */

const stableLightCapByScene = new WeakMap<Scene, number>();
/** Static world props only need sun/hemi/headlights + the two nearest street-lamp lights. */
const WORLD_PROP_LIGHT_CAP = 6;
/** Ground / large receivers keep street lamps + exhaust backfire + start-signal lights. */
const WORLD_GROUND_LIGHT_CAP = 11;

/** Materials whose uniforms are updated at runtime and therefore must stay unfrozen. */
const DYNAMIC_MATERIAL_PATTERNS: readonly string[] = [
  'sky',
  'celestial',
  'water',
  'mist',
  'bridgeamber',
  'sigred',
  'siggreen',
  'podmat',
  'crowd',
  'streetbulb',
  'neon',
  'dustdevil',
  'headlight',
  'taillight',
  'lamp_head',
  'lamp_tail',
  'lamp_marker',
  'lamp_rearmarker',
  'palmcrown',
  'confetti',
];

/** Subtrees whose nodes/materials are animated every frame and must never be frozen. */
const DYNAMIC_SUBTREE_PATTERNS: readonly string[] = [
  'desertscenery',
  'alpinescenery',
  'destructibleprops',
  'grandstandcrowd',
];

const DYNAMIC_NODE_PREFIXES: readonly string[] = ['distboard_', 'dpst_', 'dbrd_'];

/**
 * Some runtime-updated PBR materials (start-gantry pods/signals) assign new Color3 values to
 * albedoColor/emissiveColor when the lights change. Those are uniform-only fields
 * (`_albedoColor` / `_emissiveColor` are read by bindForSubMesh) but the decorators mark every
 * submesh of the scene dirty. Shadow them with plain backing-field accessors.
 */
function makeColor3UniformOnly(
  mat: PBRMaterial,
  property: 'albedoColor' | 'emissiveColor',
  field: '_albedoColor' | '_emissiveColor',
): void {
  if (Object.prototype.hasOwnProperty.call(mat, property)) return;
  const anyMat = mat as unknown as Record<string, unknown>;
  if (!anyMat[field]) return;
  Object.defineProperty(mat, property, {
    configurable: true,
    enumerable: false,
    get(this: Record<string, unknown>): unknown {
      return this[field];
    },
    set(this: Record<string, unknown>, value: unknown): void {
      if (value && typeof value === 'object') {
        this[field] = value;
      }
    },
  });
}

function isDynamicMaterialName(name: string): boolean {
  const lower = (name || '').toLowerCase();
  for (let i = 0; i < DYNAMIC_MATERIAL_PATTERNS.length; i++) {
    if (lower.includes(DYNAMIC_MATERIAL_PATTERNS[i])) return true;
  }
  return false;
}

/**
 * PBRMaterial.emissiveIntensity is declared with `expandToProperty("_markAllSubMeshesAsTexturesDirty")`
 * in Babylon 9, so assigning a slightly changing value (day/night sun & moon, headlights, brake
 * lights, lamp bulbs, signal pods...) scans every mesh/submesh of the scene and resets the cached
 * material. The value only feeds a uniform (`vLightingIntensity.y`) that is bound from
 * `material._emissiveIntensity`; updating that backing field directly is equivalent visually and
 * completely avoids the dirty scan.
 */
export function makeEmissiveIntensityUniformOnly(mat: PBRMaterial): void {
  if (Object.prototype.hasOwnProperty.call(mat, 'emissiveIntensity')) return;
  const anyMat = mat as unknown as { _emissiveIntensity?: number };
  if (typeof anyMat._emissiveIntensity !== 'number') {
    anyMat._emissiveIntensity = mat.emissiveIntensity;
  }
  Object.defineProperty(mat, 'emissiveIntensity', {
    configurable: true,
    enumerable: false,
    get(this: { _emissiveIntensity?: number }): number {
      return this._emissiveIntensity ?? 1;
    },
    set(this: { _emissiveIntensity?: number }, value: number): void {
      if (this._emissiveIntensity !== value) {
        this._emissiveIntensity = value;
      }
    },
  });
}

/**
 * Computes (once per scene) the upper light-slot cap (>= total scene lights) used by cars and the
 * pit garage. Keeping the same cap as the scene's total light count means the glTF loader's
 * `Math.max(mat.maxSimultaneousLights, scene.lights.length)` never changes it.
 */
export function getStableLightCap(scene: Scene): number {
  let cap = stableLightCapByScene.get(scene);
  if (cap === undefined) {
    cap = Math.max(17, scene.lights.length);
    stableLightCapByScene.set(scene, cap);
  }
  return cap;
}

function isGroundLightReceiver(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    lower.includes('road') ||
    lower.includes('terrain') ||
    lower.includes('gravel') ||
    lower.includes('verge') ||
    lower.includes('plaza') ||
    lower.includes('concrete') ||
    lower.includes('curb') ||
    lower.includes('seam') ||
    lower.includes('shoulder') ||
    lower.includes('skidmark') ||
    lower.includes('pitwall') ||
    lower.includes('steel') ||
    lower.includes('aluminum') ||
    lower.includes('checker') ||
    lower.includes('gridline') ||
    lower.includes('finish') ||
    lower.includes('pitsponsor') ||
    lower.includes('tarmac') ||
    lower.includes('asphalt') ||
    lower.includes('paving')
  );
}

function isPitOrGarageMaterial(materialName: string, mesh: AbstractMesh): boolean {
  const mName = materialName.toLowerCase();
  if (mName.includes('pit') || mName.includes('garage') || mName.includes('light_bulb')) {
    return true;
  }
  let cur: { name?: string; parent?: unknown } | null = mesh;
  let guard = 0;
  while (cur && guard++ < 64) {
    if ((cur.name || '').toLowerCase().includes('pitgarage')) return true;
    cur = cur.parent as { name?: string; parent?: unknown } | null;
  }
  return false;
}

/**
 * Pins a material's light cap through an own accessor that clamps future assignments. The glTF
 * loader loops over every scene material after each model load and assigns
 * `Math.max(mat.maxSimultaneousLights, scene.lights.length)`; with the cap pinned this becomes a
 * no-op (no dirty/resync/recompile) while our explicit caps keep per-draw light binding low.
 */
function pinMaterialLightCap(mat: Material, cap: number): void {
  const anyMat = mat as unknown as {
    _maxSimultaneousLights?: number;
    __shaderPerfLightCap?: number;
    _markAllSubMeshesAsLightsDirty?: () => void;
  };
  if (typeof anyMat._maxSimultaneousLights !== 'number') {
    // Safety fallback for material classes without the Babylon 9 backing field.
    try {
      (mat as unknown as { maxSimultaneousLights: number }).maxSimultaneousLights = cap;
    } catch {
      // ignore
    }
    return;
  }
  if (anyMat.__shaderPerfLightCap !== cap || anyMat._maxSimultaneousLights !== cap) {
    anyMat.__shaderPerfLightCap = cap;
    const previous = anyMat._maxSimultaneousLights;
    if (previous !== cap) {
      anyMat._maxSimultaneousLights = cap;
      anyMat._markAllSubMeshesAsLightsDirty?.();
    }
  }
  if (Object.prototype.hasOwnProperty.call(mat, 'maxSimultaneousLights')) {
    return;
  }
  Object.defineProperty(mat, 'maxSimultaneousLights', {
    configurable: true,
    enumerable: false,
    get(this: { _maxSimultaneousLights?: number }): number {
      return this._maxSimultaneousLights ?? 4;
    },
    set(this: { _maxSimultaneousLights?: number; __shaderPerfLightCap?: number }, value: number): void {
      const maxAllowed = this.__shaderPerfLightCap ?? value;
      const requested = typeof value === 'number' && Number.isFinite(value) ? value : maxAllowed;
      const next = Math.min(requested, maxAllowed);
      if (next === this._maxSimultaneousLights) return;
      this._maxSimultaneousLights = next;
      (this as unknown as { _markAllSubMeshesAsLightsDirty?: () => void })._markAllSubMeshesAsLightsDirty?.();
    },
  });
}

function materialLightCap(
  scene: Scene,
  mat: Material,
  meshCaps: Map<Material, number>,
  globalCap: number,
): number {
  const specific = meshCaps.get(mat);
  if (specific !== undefined) return specific;
  // Unused / non-mesh materials: keep the safe global cap.
  void scene;
  return globalCap;
}

/** Applies the light-cap + emissive uniform optimization to all current materials. */
export function normalizeSceneMaterials(scene: Scene): void {
  const globalCap = getStableLightCap(scene);
  const meshCaps = new Map<Material, number>();
  for (const mesh of scene.meshes) {
    const mat = mesh.material;
    if (!mat) continue;
    let cap: number;
    if (!isUnderWorldRoot(mesh) || nodeIsInDynamicSubtree(mesh)) {
      cap = globalCap;
    } else if (isPitOrGarageMaterial(mat.name || '', mesh)) {
      cap = globalCap;
    } else if (isGroundLightReceiver(mat.name || '')) {
      cap = WORLD_GROUND_LIGHT_CAP;
    } else {
      cap = WORLD_PROP_LIGHT_CAP;
    }
    const prev = meshCaps.get(mat);
    if (prev === undefined || cap > prev) meshCaps.set(mat, cap);
  }
  for (const mat of scene.materials) {
    if (mat instanceof PBRMaterial) {
      makeEmissiveIntensityUniformOnly(mat);
      const lowerName = (mat.name || '').toLowerCase();
      if (lowerName.includes('podmat') || lowerName.includes('sigred') || lowerName.includes('siggreen')) {
        makeColor3UniformOnly(mat, 'albedoColor', '_albedoColor');
        makeColor3UniformOnly(mat, 'emissiveColor', '_emissiveColor');
      }
    }
    const lightMat = mat as unknown as { maxSimultaneousLights?: number };
    if (typeof lightMat.maxSimultaneousLights !== 'number') continue;
    pinMaterialLightCap(mat, materialLightCap(scene, mat, meshCaps, globalCap));
  }
}

function nodeIsInDynamicSubtree(node: { name?: string; parent?: unknown } | null): boolean {
  let cur = node;
  let guard = 0;
  while (cur && guard++ < 64) {
    const lower = (cur.name || '').toLowerCase();
    for (let i = 0; i < DYNAMIC_SUBTREE_PATTERNS.length; i++) {
      if (lower.includes(DYNAMIC_SUBTREE_PATTERNS[i])) return true;
    }
    for (let i = 0; i < DYNAMIC_NODE_PREFIXES.length; i++) {
      if (lower.startsWith(DYNAMIC_NODE_PREFIXES[i])) return true;
    }
    cur = cur.parent as { name?: string; parent?: unknown } | null;
  }
  return false;
}

function isUnderWorldRoot(mesh: AbstractMesh): boolean {
  let cur: { name?: string; parent?: unknown } | null = mesh;
  let guard = 0;
  while (cur && guard++ < 64) {
    if ((cur.name || '') === 'DrivingWorld') return true;
    cur = cur.parent as { name?: string; parent?: unknown } | null;
  }
  return false;
}

function isCarMesh(mesh: AbstractMesh): boolean {
  let cur: { name?: string; parent?: unknown } | null = mesh;
  let guard = 0;
  while (cur && guard++ < 64) {
    const lower = (cur.name || '').toLowerCase();
    if (lower.startsWith('player_') || lower.startsWith('npc')) return true;
    cur = cur.parent as { name?: string; parent?: unknown } | null;
  }
  return false;
}

/** Materials whose colors/emissive change at runtime (headlights, brake, blinkers, paint tuning). */
function isDynamicCarMaterial(name: string): boolean {
  const lower = (name || '').toLowerCase();
  return (
    lower.includes('paint') ||
    lower.includes('headlight') ||
    lower.includes('taillight') ||
    lower.includes('lamp') ||
    lower.includes('light') ||
    lower.includes('marker') ||
    lower.includes('blinker') ||
    lower.includes('blur') ||
    lower.includes('blobshadow') ||
    lower.includes('emissive')
  );
}

/**
 * Freezes the static materials of player/NPC cars (paint, chrome, glass, tires, interiors...).
 * Lamps/paint materials stay unfrozen because headlights, brake lights and per-NPC paint tuning
 * update their uniforms at runtime.
 */
export function freezeCarMaterials(scene: Scene): void {
  const materialAllCar = new Map<Material, boolean>();
  for (const mesh of scene.meshes) {
    const mat = mesh.material;
    if (!mat) continue;
    if (isCarMesh(mesh)) {
      if (!materialAllCar.has(mat)) materialAllCar.set(mat, true);
    } else {
      materialAllCar.set(mat, false);
    }
  }
  for (const [mat, allCar] of materialAllCar) {
    if (!allCar) continue;
    if (!(mat instanceof PBRMaterial) && !(mat instanceof StandardMaterial)) continue;
    if (mat.isFrozen || isDynamicCarMaterial(mat.name)) continue;
    mat.freeze();
  }
}

/**
 * Freezes static world transforms and materials that were added/modified after worldMap's own
 * freeze pass (mostly async GLB props) and extends freezing to road/terrain/ground materials that
 * worldMeshUtils deliberately left unfrozen, while excluding every material whose uniforms or
 * textures are animated at runtime.
 */
export function freezeStaticWorld(scene: Scene): void {
  const worldMeshes: AbstractMesh[] = [];
  for (const mesh of scene.meshes) {
    if (!mesh || mesh.isDisposed() || !mesh.material) continue;
    if (!isUnderWorldRoot(mesh)) continue;
    if (nodeIsInDynamicSubtree(mesh)) continue;
    worldMeshes.push(mesh);
  }
  if (worldMeshes.length === 0) return;

  // Only freeze a material when every mesh using it is a static world mesh.
  const materialAllStatic = new Map<Material, boolean>();
  for (const mesh of scene.meshes) {
    const mat = mesh.material;
    if (!mat) continue;
    const isStaticWorld = isUnderWorldRoot(mesh) && !nodeIsInDynamicSubtree(mesh);
    if (!isStaticWorld) {
      materialAllStatic.set(mat, false);
    } else if (!materialAllStatic.has(mat)) {
      materialAllStatic.set(mat, true);
    }
  }

  for (const mesh of worldMeshes) {
    if (mesh instanceof TransformNode && !mesh.infiniteDistance) {
      if (!mesh.isWorldMatrixFrozen) {
        try {
          mesh.freezeWorldMatrix();
        } catch {
          // ignore unusual nodes
        }
      }
    }
    if (mesh instanceof AbstractMesh && !mesh.hasThinInstances && !mesh.infiniteDistance) {
      mesh.doNotSyncBoundingInfo = true;
    }
    const mat = mesh.material;
    if (!mat) continue;
    if (!(mat instanceof PBRMaterial) && !(mat instanceof StandardMaterial)) continue;
    if (mat.isFrozen) continue;
    if (materialAllStatic.get(mat) !== true) continue;
    if (isDynamicMaterialName(mat.name)) continue;
    mat.freeze();
  }
}

interface CompileTarget {
  material: Material;
  mesh: AbstractMesh;
  useInstances: boolean;
}

/**
 * Mirrors Babylon's render check: a mesh uses hardware instancing when it has thin instances
 * (including empty pools that will be filled at runtime: `instancesCount` is 0 while hidden, but
 * the matrix buffer already exists) or regular instances.
 */
function meshUsesInstances(mesh: AbstractMesh): boolean {
  const m = mesh as unknown as Mesh & {
    _thinInstanceDataStorage?: { matrixBuffer?: unknown };
    _userInstancedBuffersStorage?: unknown;
  };
  if (m.hasThinInstances) return true;
  if (m._thinInstanceDataStorage && m._thinInstanceDataStorage.matrixBuffer) return true;
  if (m._userInstancedBuffersStorage) return true;
  return Array.isArray(m.instances) && m.instances.length > 0;
}

function meshCompileKey(mesh: AbstractMesh, mat: Material): string {
  const m = mesh as unknown as Mesh;
  const useInstances = meshUsesInstances(mesh);
  const useVertexColors = Boolean(m.useVertexColors);
  const hasColor = typeof m.isVerticesDataPresent === 'function' && m.isVerticesDataPresent('color');
  const hasVertexAlpha = Boolean(m.hasVertexAlpha);
  const hasBones = Boolean(m.skeleton);
  const hasMorph = Boolean(m.morphTargetManager);
  return [
    mat.uniqueId,
    mat.getClassName(),
    useInstances ? 'i' : '-',
    useVertexColors && hasColor ? 'v' : '-',
    hasVertexAlpha ? 'a' : '-',
    hasBones ? 'b' : '-',
    hasMorph ? 'm' : '-',
    m.receiveShadows ? 'r' : '-',
  ].join('|');
}

function collectTargets(meshes: readonly AbstractMesh[]): CompileTarget[] {
  const groups = new Map<string, CompileTarget>();
  for (const mesh of meshes) {
    if (!mesh || mesh.isDisposed()) continue;
    const mat = mesh.material;
    if (!mat) continue;
    // Only warm materials that can actually create an effect.
    const storeOnSubMesh = Boolean(
      (mat as unknown as { _storeEffectOnSubMeshes?: boolean })._storeEffectOnSubMeshes,
    );
    if (!storeOnSubMesh && !(mat instanceof StandardMaterial)) {
      // ShaderMaterial and PBRMaterial store their effect on submeshes; other custom materials may
      // still implement isReady, but skip anything that has no compilation entry point.
      if (typeof mat.isReady !== 'function' && typeof mat.isReadyForSubMesh !== 'function') continue;
    }
    const key = meshCompileKey(mesh, mat);
    if (!groups.has(key)) {
      groups.set(key, { material: mat, mesh, useInstances: meshUsesInstances(mesh) });
    }
  }
  return [...groups.values()];
}

function compileOne(target: CompileTarget, timeoutMs = 4000): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const mesh = target.mesh as AbstractMesh & {
      forcedInstanceCount?: number;
      hasThinInstances?: boolean;
      _thinInstanceDataStorage?: { matrixBuffer?: unknown };
      thinInstanceCount?: number;
    };
    // Empty thin-instance pools (smoke/skids/sparks/lamps) report hasThinInstances=false while
    // hidden (instancesCount=0); at runtime they become true and switch the shader to
    // THIN_INSTANCES. Force the same state during compilation, then restore it untouched.
    const thinBuffer = Boolean(mesh._thinInstanceDataStorage?.matrixBuffer);
    const forcedPrevious = mesh.forcedInstanceCount ?? 0;
    const appliedPlaceholder = target.useInstances && thinBuffer && !mesh.hasThinInstances;
    if (appliedPlaceholder) {
      mesh.forcedInstanceCount = 1;
    }
    const restore = () => {
      if (appliedPlaceholder) mesh.forcedInstanceCount = forcedPrevious;
    };
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      restore();
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    try {
      target.material.forceCompilation(
        target.mesh,
        () => finish(true),
        { useInstances: target.useInstances },
        () => finish(false),
      );
    } catch {
      restore();
      finish(false);
    }
  });
}

export interface PrecompileResult {
  targets: number;
  compiled: number;
  failed: number;
  elapsedMs: number;
}

export interface PrecompileOptions {
  /** Number of materials started per macrotask yield (keeps the loading screen responsive). */
  batchSize?: number;
  /** Called after every batch (optional progress hook). */
  onBatch?: (done: number, total: number) => void;
}

/**
 * Compiles all material/mesh effect variants for the given meshes (defaults to the whole scene)
 * while yielding to the event loop between small batches so the loading overlay keeps painting.
 */
export async function precompileMeshes(
  meshes: readonly AbstractMesh[],
  options: PrecompileOptions = {},
): Promise<PrecompileResult> {
  const started = performance.now();
  const targets = collectTargets(meshes);
  const batchSize = Math.max(1, options.batchSize ?? 8);
  const promises: Array<Promise<boolean>> = [];

  for (let i = 0; i < targets.length; i++) {
    promises.push(compileOne(targets[i]));
    if ((i + 1) % batchSize === 0) {
      options.onBatch?.(i + 1, targets.length);
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }
  const results = await Promise.all(promises);
  let compiled = 0;
  let failed = 0;
  for (const ok of results) {
    if (ok) compiled++;
    else failed++;
  }
  options.onBatch?.(targets.length, targets.length);
  return {
    targets: targets.length,
    compiled,
    failed,
    elapsedMs: performance.now() - started,
  };
}

export async function precompileSceneShaders(
  scene: Scene,
  options: PrecompileOptions = {},
): Promise<PrecompileResult> {
  return precompileMeshes(scene.meshes, options);
}

/** Compiles the materials of a freshly mounted car (used on player car switches). */
export async function precompileSubtreeShaders(
  root: TransformNode | AbstractMesh,
  options: PrecompileOptions = {},
): Promise<PrecompileResult> {
  const meshes: AbstractMesh[] = [];
  if (root instanceof AbstractMesh) meshes.push(root);
  const descendants = root.getDescendants(false);
  for (const node of descendants) {
    if (node instanceof AbstractMesh) meshes.push(node);
  }
  return precompileMeshes(meshes, { batchSize: 12, ...options });
}

/**
 * Waits until the scene object counts stop changing for a short quiet period (async world GLBs
 * finish loading after buildDrivingWorld returns). Bounded so a stuck network request never
 * blocks the loading screen.
 */
export async function waitForSceneObjectsToSettle(
  scene: Scene,
  quietMs = 400,
  maxMs = 2600,
): Promise<void> {
  const start = performance.now();
  let lastSignature = `${scene.meshes.length}:${scene.materials.length}:${scene.lights.length}`;
  let stableSince = performance.now();
  while (performance.now() - start < maxMs) {
    await new Promise<void>((resolve) => setTimeout(resolve, 60));
    const signature = `${scene.meshes.length}:${scene.materials.length}:${scene.lights.length}`;
    if (signature !== lastSignature) {
      lastSignature = signature;
      stableSince = performance.now();
    } else if (performance.now() - stableSince >= quietMs) {
      return;
    }
  }
}

/**
 * Runs the full warm-up sequence used before the loading overlay is dismissed:
 *  1. wait for async world assets, 2. normalize light caps + emissive updates,
 *  3. precompile all materials/mesh variants, 4. freeze static world transforms/materials.
 */
export async function prepareSceneShadersForRace(
  scene: Scene,
  options: PrecompileOptions = {},
): Promise<PrecompileResult> {
  await waitForSceneObjectsToSettle(scene);
  normalizeSceneMaterials(scene);
  const result = await precompileSceneShaders(scene, options);
  freezeStaticWorld(scene);
  freezeCarMaterials(scene);
  return result;
}
