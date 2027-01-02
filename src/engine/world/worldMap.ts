import {
  type AbstractEngine,
  AbstractMesh,
  type BaseTexture,
  Color3,
  Curve3,
  DynamicTexture,
  Effect,
  Material,
  MaterialPluginBase,
  Matrix,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  PointLight,
  Quaternion,
  Scene,
  ShaderLanguage,
  ShaderMaterial,
  ShadowGenerator,
  StandardMaterial,
  type SubMesh,
  Texture,
  TransformNode,
  type UniformBuffer,
  Vector3,
  Vector4,
  VertexBuffer,
  VertexData,
} from '@babylonjs/core';
import { importGlbMeshes, loadGlbAssetContainer } from '../../utils/assets';
import {
  aplicarEstiloLowPoly,
  createEmptyDayNightState,
  createSunsetEnvironmentCube,
  createValleyHazeMaterial,
  criarCeuPorDoSol,
  criarEstrelasCeu,
  criarSolELua,
  criarSombraContato,
  type DayNightState,
  evaluateDayNightState,
  fbm3,
  type SkyAtmosphereController,
  SUN_DIR,
} from './dayNightSky';
import { queueVegTemplate } from './vegChunks';
import { StreetLampLights, type StreetLampSite } from './streetLampLights';
import { DestructibleWorldManager } from './destructibleProps';
import { getActiveMapDef } from './mapDefs';
import { buildDesertScenery } from './desert';
import {
  buildDesertFlora,
  buildDesertHorizonMesas,
  buildHairpinMesa,
  createDesertTerrainTexture,
} from './desertTheme';
import {
  buildAlpineFlora,
  createAlpineTerrainTexture,
  createDummyAlpineWaterTextures,
  createFrozenLakeTextures,
  type MountainSurfaceSample,
} from './alpineTheme';
import {
  clearCurbSurfaces,
  FINISH_T,
  getBridgeSpineSamples,
  getCircuitLength,
  getCurvePointAt,
  getCurveTangentAt,
  getSpacedCurvePoints,
  groundHeightAt,
  isBridgeCorridor,
  isOverBridgeDeck,
  registerCurbSurfaceQuad,
  ROAD_WIDTH,
  terrainBedHeightAt,
  TRACK_WAYPOINTS,
  WATER_LEVEL,
} from './mapLayout';
import {
  applyThinInstances,
  ASSET_MODELS_DIR,
  computeTrackCentroid,
  consolidateGlbMeshesByMaterial,
  createStaticBoxBody,
  createStaticCylinderBody,
  freezeStaticSubtree,
  hslToRgb,
  isInsideMountainFootprint,
  loadThinInstancedGlb,
  mergeStaticGroup,
  type MountainFootprint,
} from './worldMeshUtils';
import {
  createAsphaltNormalTexture,
  createCheckeredLineTexture,
  createChevronTexture,
  createCircuitSponsorStripTexture,
  createDistanceBoardTexture,
  createLowPolyAsphaltTexture,
  createMountainSplatTextures,
  createPalmFrondTexture,
  createPbrAlpineSnowNormalTexture,
  createPbrAlpineSnowTexture,
  createPbrBarkTexture,
  createPbrBrushedMetalNormalTexture,
  createPbrBrushedMetalTexture,
  createPbrConcreteNormalTexture,
  createPbrConcreteTexture,
  createPbrCurbNormalTexture,
  createPbrDesertSandNormalTexture,
  createPbrDesertSandTexture,
  createPbrFrozenIceNormalTexture,
  createPbrFrozenIceTexture,
  createPbrGrassNormalTexture,
  createPbrGrassTexture,
  createPbrGravelNormalTexture,
  createPbrGravelTexture,
  createPbrRubberTireNormalTexture,
  createPbrWaterNormalTexture,
  createPbrWaterTexture,
  createPbrWoodPlanksTexture,
  createPineBarkTextures,
  createPlazaTexture,
  createRoadEdgeBlendTexture,
  createShoulderSeamTexture,
  createSignTexture,
  createSkidMarkTexture,
  drawStartBannerPanel,
  drawStartChronoPanel,
  drawTimingScoreboard,
  formatChronoMs,
  SHARED_LOWPOLY_WATER_GRID,
} from './worldTextures';

export {
  aplicarEstiloLowPoly,
  createEmptyDayNightState,
  createSunsetEnvironmentCube,
  criarCeuPorDoSol,
  criarSombraContato,
  type DayNightState,
  evaluateDayNightState,
  type SkyAtmosphereController,
  SUN_DIR,
};

export type GantryStartPhase = 'ready' | 'countdown' | 'racing';

export interface GantryTelemetryState {
  phase: GantryStartPhase;
  litRedCount: number;
  isGreen: boolean;
  lapTimeMs: number;
  totalRaceMs: number;
  bestLapMs: number | null;
  lap: number;
  totalLaps: number;
  position: number;
  totalRacers: number;
  speedKmh: number;
  raceFinished: boolean;
}

export interface StartGantryLightsController {
  setState: (
    phase: GantryStartPhase,
    litRedCount: number,
    isGreen: boolean,
    telemetry?: Partial<GantryTelemetryState>,
  ) => void;
  setChronoTimeMs: (elapsedMs: number) => void;
}

export interface WorldBuildResult {
  waterTex: Texture;
  waterBumpTex: Texture;
  skyMat: ShaderMaterial | null;
  hazeMats: ShaderMaterial[];
  skyAtmosphere: SkyAtmosphereController;
  streetLampLights: StreetLampLights;
  shadowCasters: Mesh[];
  colliderCount: number;
  destructibleWorld: DestructibleWorldManager;
  startGantryLights: StartGantryLightsController;
  updateProximityCulling: (playerX: number, playerZ: number) => void;
  setShadowZoneScale: (scale: number) => void;
  setShadowGenerator: (next: ShadowGenerator | null) => void;
  /**
   * Optional per-frame hook for desert dynamic scenery (METADE B / desertScenery.ts).
   * Called from studioScene's update loop when present.
   */
  updateDesertScenery?: (dt: number, elapsed: number) => void;
}

// Low-poly horizon mountains: CC0 (Quaternius) GLB models replace the procedural cordillera.
const USE_CC0_MOUNTAINS = true;

export function buildDrivingWorld(
  scene: Scene,
  maxAniso: number,
  isMobile: boolean,
  isSoftwareGl: boolean,
  shadowGenerator: ShadowGenerator | null = null,
): WorldBuildResult {
  clearCurbSurfaces();
  const activeMap = getActiveMapDef();
  const isDesert = activeMap.theme === 'desert';
  const isAlpine = activeMap.theme === 'alpine';
  /** Coast-only features (bridge, piers, overlook, diner, pines) are skipped on desert/alpine. */
  const isCoast = !isDesert && !isAlpine;
  /** Oasis (desert) / bay (coast) rectangle used for water + prop exclusion */
  const waterArea = activeMap.water;
  if (import.meta.env.DEV) {
    // Dev-only handle used by tooling to inspect the live scene.
    (globalThis as unknown as { __dbgScene?: Scene }).__dbgScene = scene;
  }
  const worldRoot = new TransformNode('DrivingWorld', scene);
  const colliderRoot = new TransformNode('StaticColliders', scene);
  const destructibleWorld = new DestructibleWorldManager(scene, worldRoot);
  let activeShadowGen: ShadowGenerator | null = shadowGenerator;
  const shadowCasters: Mesh[] = [];
  let shadowPlayerX = 0;
  let shadowPlayerZ = 0;
  const shadowZones: Array<{
    x: number;
    z: number;
    radiusSq: number;
    meshes: Mesh[];
    active: boolean;
  }> = [];
  const registerShadowZone = (
    x: number,
    z: number,
    radius: number,
    meshes: Array<Mesh | null | undefined>,
    alreadyAddedToInitialList = false,
  ) => {
    const valid = meshes.filter((m): m is Mesh => Boolean(m && !m.isDisposed()));
    if (valid.length === 0) return;
    const radiusSq = radius * radius;
    const dx = shadowPlayerX - x;
    const dz = shadowPlayerZ - z;
    const inRange = dx * dx + dz * dz <= radiusSq;
    if (inRange) {
      for (let i = 0; i < valid.length; i++) {
        if (alreadyAddedToInitialList) {
          shadowCasters.push(valid[i]);
        } else {
          activeShadowGen?.addShadowCaster(valid[i], false);
        }
      }
    }
    shadowZones.push({ x, z, radiusSq, meshes: valid, active: inRange });
  };
  let colliderCount = 0;

  const addBoxCol = (
    name: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    yaw = 0,
  ) => {
    createStaticBoxBody(scene, colliderRoot, name, x, y, z, w, h, d, yaw);
    colliderCount++;
  };

  const addCylCol = (name: string, x: number, y: number, z: number, radius: number, height: number) => {
    createStaticCylinderBody(scene, colliderRoot, name, x, y, z, radius, height);
    colliderCount++;
  };

  // Per-frame dynamic-scenery updaters for the active themed map (desert: METADE B, alpine: ALPES-2).
  // Both share the same WorldBuildResult.updateDesertScenery hook consumed by studioScene's loop.
  const dynamicSceneryUpdaters: Array<(dt: number, elapsed: number) => void> = [];
  const desertDynamicUpdaters = dynamicSceneryUpdaters;
  const alpineDynamicUpdaters = dynamicSceneryUpdaters;
  const updateDesertScenery = (dt: number, elapsed: number) => {
    for (let i = 0; i < dynamicSceneryUpdaters.length; i++) dynamicSceneryUpdaters[i](dt, elapsed);
  };

  // 1. Céu gradiente dinâmico Dia/Noite + estrelas noturnas + nuvens 3D facetadas + Sol e Lua low-poly
  // skyDome, nuvens e estrelas NÃO devem ter parent (parent = null) para infiniteDistance funcionar no Babylon.js.
  const skyResult = criarCeuPorDoSol(scene);
  const skyDome = skyResult.mesh;
  skyDome.parent = null;
  freezeStaticSubtree(skyDome, { freezeMaterials: false, freezeBounds: true });
  const skyMat: ShaderMaterial | null = null;
  // Nuvens 3D removidas a pedido do usuário: os aglomerados facetados escuros pareciam rochas
  // flutuando no céu/montanhas (principalmente à noite). Sem nuvens no céu por enquanto.
  const starsResult = criarEstrelasCeu(scene);
  starsResult.mesh.parent = null;
  freezeStaticSubtree(starsResult.mesh, { freezeMaterials: false, freezeBounds: true });
  const celestialBodies = criarSolELua(scene);

  // Dense road centerline lookup for terrain recessing & off-road placement
  const roadSamples = getSpacedCurvePoints(700);
  const distToRoadFast = (px: number, pz: number): number => {
    let minSq = Infinity;
    const count = roadSamples.length;
    for (let s = 0; s < count; s++) {
      const a = roadSamples[s];
      const dx = px - a.x;
      if (dx > 56 || dx < -56) continue;
      const dz = pz - a.z;
      if (dz > 56 || dz < -56) continue;
      const b = roadSamples[(s + 1) % count];
      const abx = b.x - a.x;
      const abz = b.z - a.z;
      const abLenSq = abx * abx + abz * abz;
      const u = abLenSq > 1e-6 ? Math.max(0, Math.min(1, (dx * abx + dz * abz) / abLenSq)) : 0;
      const cx = dx - abx * u;
      const cz = dz - abz * u;
      const dSq = cx * cx + cz * cz;
      if (dSq < minSq) minSq = dSq;
    }
    return Math.sqrt(minSq);
  };

  // Oriented footprints of every horizon mountain/mesa (populated in section 2b before any props/vegetation scatter)
  const mountainFootprints: MountainFootprint[] = [];
  let continuousMountainCheck: ((px: number, pz: number, margin: number) => boolean) | null = null;
  let mountainSurfaceSample: ((px: number, pz: number) => MountainSurfaceSample) | null = null;
  const isUnderMountain = (px: number, pz: number, margin = 4): boolean =>
    (continuousMountainCheck !== null && continuousMountainCheck(px, pz, margin)) ||
    (mountainFootprints.length > 0 && isInsideMountainFootprint(px, pz, mountainFootprints, margin));

  // Shared exclusion check for road surface, curbs/shoulders, start-side pit plaza, diner apron, bridge, trackside structures, and horizon mountains
  // Estruturas de proteção (guardrails, grades, jersey barriers) afastadas 4 m da pista,
  // criando mais área de escape/grama em volta do circuito.
  const BARRIER_BACK_SHIFT = 4.0;
  const isRestrictedPropZone = (
    px: number,
    pz: number,
    roadClearance: number,
    structMargin = 1.5,
  ): boolean => {
    const clearance =
      roadClearance >= 12.5 ? roadClearance + BARRIER_BACK_SHIFT : roadClearance;
    if (distToRoadFast(px, pz) < clearance) return true;
    if (isUnderMountain(px, pz, Math.max(4, structMargin))) return true;
    if (isOverBridgeDeck(px, pz)) return true;
    // Coastal arch bridge corridor & abutment slopes (coast only)
    if (
      isCoast &&
      px > 498 - structMargin && px < 542 + structMargin && pz > -234 - structMargin && pz < -46 + structMargin
    ) {
      return true;
    }
    // Start/finish pit plaza (plazaPad x:[-33,-9], z:[-34,38]), pit walls, control tower, pit garages & grandstand (x:[9,31.5], z:[-20,39])
    if (px > -34.5 - structMargin && px < 33.0 + structMargin && pz > -36.0 - structMargin && pz < 40.5 + structMargin) {
      return true;
    }
    // Roadside diner & concrete apron (-22, -78), footprint x:[-30,-14], z:[-87,-69]
    if (px > -30.5 - structMargin && px < -13.5 + structMargin && pz > -87.5 - structMargin && pz < -68.5 + structMargin) {
      return true;
    }
    // Serra do Canyon Overlook timber deck (240, 526), footprint 15.0 x 7.2 (coast only)
    if (
      isCoast &&
      px > 232.0 - structMargin && px < 248.0 + structMargin && pz > 522.0 - structMargin && pz < 530.0 + structMargin
    ) {
      return true;
    }
    // Coastal Lighthouse headland base (585, -195) (coast only)
    if (isCoast && Math.hypot(px - 585, pz + 195) < 5.5 + structMargin) {
      return true;
    }
    if (isDesert || isAlpine) {
      // Lake shore exclusion (desert oasis / alpine frozen lake) — keep props & vegetation off water + shore ring
      const odx = (px - waterArea.x) / (waterArea.width * 0.5 + 7 + structMargin);
      const odz = (pz - waterArea.z) / (waterArea.depth * 0.5 + 7 + structMargin);
      if (odx * odx + odz * odz < 1) return true;
      // Sandstone mesa enclosed by the desert hairpin (T4) — desert only
      if (isDesert && Math.hypot(px - 241, pz + 231) < 34 + structMargin) return true;
    }
    return false;
  };

  // Road-corridor cross-section shared by the terrain mesh vertices and grounded prop placement.
  // The coarse terrain grid (~5.7 m cells) cannot follow the paved corridor exactly, so inside the
  // corridor the terrain is kept strictly below the visible ribbon (asphalt / curbs / gravel / grass
  // verge) and then blended into the natural terrain bed over a wide grass embankment — this
  // guarantees terrain triangles can never poke through the road surface.
  const CORRIDOR_PAVE_EDGE = ROAD_WIDTH * 0.5 + 1.08 * 1.2 + 2.2; // asphalt half + curb (+20%) + gravel ≈ 10.75 m
  const CORRIDOR_VERGE_OUT = CORRIDOR_PAVE_EDGE + 3.4; // + roadside grass verge = 13.93 m
  const CORRIDOR_BLEND_OUT = CORRIDOR_VERGE_OUT + 14.0;
  const terrainProfileAt = (px: number, pz: number): number => {
    const bedY = terrainBedHeightAt(px, pz);
    const dRoad = distToRoadFast(px, pz);
    if (isBridgeCorridor(px, pz) || dRoad >= CORRIDOR_BLEND_OUT) return bedY;
    const roadH = groundHeightAt(px, pz);
    if (dRoad <= CORRIDOR_PAVE_EDGE) {
      return roadH - 0.24;
    }
    if (dRoad <= CORRIDOR_VERGE_OUT) {
      const f = (dRoad - CORRIDOR_PAVE_EDGE) / (CORRIDOR_VERGE_OUT - CORRIDOR_PAVE_EDGE);
      const rimTop = roadH + 0.007 + (bedY + 0.002 - (roadH + 0.007)) * f;
      return rimTop - 0.14;
    }
    const t = (dRoad - CORRIDOR_VERGE_OUT) / (CORRIDOR_BLEND_OUT - CORRIDOR_VERGE_OUT);
    const s = t * t * (3 - 2 * t);
    const rimH = bedY + 0.002 - 0.16;
    return rimH + (bedY - rimH) * s;
  };

  // Unified terrain surface height helper matching terrainMesh vertices for grounded prop placement
  const terrainSurfaceHeightAt = (px: number, pz: number): number => terrainProfileAt(px, pz);

  // 2. Unified Low-Poly Grass Terrain (1260m x 1360m) matching trackside verges seamlessly
  const terrainW = 1260;
  const terrainD = 1360;
  const segX = isMobile ? 168 : 220;
  const segZ = isMobile ? 168 : 220;
  const terrainMesh = new Mesh('terrainMesh', scene);
  terrainMesh.parent = worldRoot;

  const tPositions: number[] = [];
  const tUvs: number[] = [];
  const tIndices: number[] = [];

  for (let iz = 0; iz <= segZ; iz++) {
    const vz = iz / segZ;
    const z = 45 + (vz - 0.5) * terrainD;
    for (let ix = 0; ix <= segX; ix++) {
      const ux = ix / segX;
      const x = 165 + (ux - 0.5) * terrainW;

      const y = terrainProfileAt(x, z);
      tPositions.push(x, y, z);
      tUvs.push(ux, vz);
    }
  }

  const rowStride = segX + 1;
  for (let iz = 0; iz < segZ; iz++) {
    for (let ix = 0; ix < segX; ix++) {
      const a = iz * rowStride + ix;
      const b = a + 1;
      const c = a + rowStride;
      const d = c + 1;
      tIndices.push(a, b, c, b, d, c);
    }
  }

  const tNormals: number[] = [];
  VertexData.ComputeNormals(tPositions, tIndices, tNormals, { useRightHandedSystem: false });
  const tVd = new VertexData();
  tVd.positions = tPositions;
  tVd.normals = tNormals;
  tVd.uvs = tUvs;
  tVd.indices = tIndices;
  tVd.applyToMesh(terrainMesh, false);
  terrainMesh.convertToFlatShadedMesh();
  terrainMesh.disableEdgesRendering();

  // Procedural low-poly grass albedo: clean flat-coloured triangle facets instead of photographic
  // speckle. One 30 m tile holds a 12x12 grid of triangle pairs (~2.5 m facets, same language as
  // the faceted terrain mesh). Each facet gets one flat colour from the world foliage palette; the
  // green family is chosen by a periodic macro-patch field (large lush/light/deep areas that wrap
  // across the tile) and a small per-facet luminance jitter keeps individual triangles legible.
  const createGrassTerrainTexture = (): DynamicTexture => {
    const size = 512;
    const tex = new DynamicTexture('terrainGrassAlbedo', { width: size, height: size }, scene, true);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    let seed = 0x5eed1234;
    const rnd = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    // sRGB palette sampled from the low-poly foliage set (bush #66a544, grass #5a9042, pine #3f6b3b)
    const lush: [number, number, number] = [79, 127, 51]; // #4f7f33 dominant field green
    const deep: [number, number, number] = [62, 109, 45]; // #3e6d2d richer/deeper patches
    const light: [number, number, number] = [92, 143, 59]; // #5c8f3b sunlit patches
    const dry: [number, number, number] = [103, 142, 58]; // #678e3a sparse warmer patches
    // Periodic value-noise field (wraps on the tile edges) driving the large clean colour patches
    const np = 6;
    const pgrid = new Float32Array(np * np);
    for (let i = 0; i < pgrid.length; i++) pgrid[i] = rnd();
    const pval = (u: number, v: number): number => {
      const x = u * np;
      const y = v * np;
      const x0 = Math.floor(x);
      const y0 = Math.floor(y);
      const fx = x - x0;
      const fy = y - y0;
      const sx = fx * fx * (3 - 2 * fx);
      const sy = fy * fy * (3 - 2 * fy);
      const g = (ix: number, iy: number) =>
        pgrid[(((iy % np) + np) % np) * np + (((ix % np) + np) % np)];
      const a = g(x0, y0);
      const b = g(x0 + 1, y0);
      const c = g(x0, y0 + 1);
      const d = g(x0 + 1, y0 + 1);
      return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
    };
    // Flat fill + same-colour 1px stroke closes anti-aliasing hairlines between adjacent facets.
    const paintTri = (
      x0: number,
      y0: number,
      x1: number,
      y1: number,
      x2: number,
      y2: number,
      col: [number, number, number],
    ) => {
      const style = `rgb(${Math.round(col[0])},${Math.round(col[1])},${Math.round(col[2])})`;
      ctx.fillStyle = style;
      ctx.strokeStyle = style;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    };
    const cells = 12;
    const cs = size / cells;
    for (let gy = 0; gy < cells; gy++) {
      for (let gx = 0; gx < cells; gx++) {
        const x0 = gx * cs;
        const y0 = gy * cs;
        // Alternating diagonals → classic irregular low-poly triangulation
        const tris: Array<[number, number, number, number, number, number]> =
          (gx + gy) % 2 === 0
            ? [
                [x0, y0, x0 + cs, y0, x0, y0 + cs],
                [x0 + cs, y0, x0 + cs, y0 + cs, x0, y0 + cs],
              ]
            : [
                [x0, y0, x0 + cs, y0, x0 + cs, y0 + cs],
                [x0, y0, x0 + cs, y0 + cs, x0, y0 + cs],
              ];
        for (let t = 0; t < 2; t++) {
          const tr = tris[t];
          const cu = (tr[0] + tr[2] + tr[4]) / 3 / size;
          const cv = (tr[1] + tr[3] + tr[5]) / 3 / size;
          const patch = pval(cu, cv);
          let base = lush;
          if (patch < 0.42) base = deep;
          else if (patch > 0.78) base = dry;
          else if (patch > 0.58) base = light;
          const jitter = 0.92 + rnd() * 0.14;
          paintTri(tr[0], tr[1], tr[2], tr[3], tr[4], tr[5], [
            Math.min(255, base[0] * jitter),
            Math.min(255, base[1] * jitter),
            Math.min(255, base[2] * jitter),
          ]);
        }
      }
    }
    tex.update(true);
    tex.wrapU = Texture.WRAP_ADDRESSMODE;
    tex.wrapV = Texture.WRAP_ADDRESSMODE;
    tex.uScale = 42;
    tex.vScale = 45;
    tex.anisotropicFilteringLevel = Math.max(1, Math.min(8, maxAniso));
    return tex;
  };

  const grassTerrainTexture = isDesert
    ? createPbrDesertSandTexture(scene, maxAniso)
    : isAlpine
      ? createPbrAlpineSnowTexture(scene, maxAniso)
      : createPbrGrassTexture(scene, maxAniso);
  const terrainNormalTexture = isDesert
    ? createPbrDesertSandNormalTexture(scene, maxAniso)
    : isAlpine
      ? createPbrAlpineSnowNormalTexture(scene, maxAniso)
      : createPbrGrassNormalTexture(scene, maxAniso);
  void createGrassTerrainTexture;
  void createDesertTerrainTexture;
  void createAlpineTerrainTexture;
  const terrainMat = new PBRMaterial('terrainMat', scene);
  terrainMat.wireframe = false;
  terrainMat.albedoColor = Color3.White();
  terrainMat.albedoTexture = grassTerrainTexture;
  terrainMat.bumpTexture = terrainNormalTexture;
  terrainMat.invertNormalMapX = false;
  terrainMat.invertNormalMapY = false;
  terrainMat.roughness = 0.91;
  terrainMat.metallic = 0.0;
  terrainMat.specularIntensity = 0.14;
  terrainMat.environmentIntensity = 0.36;
  terrainMat.maxSimultaneousLights = 4;
  terrainMesh.material = terrainMat;
  terrainMesh.receiveShadows = true;

  // Continuous low-poly outer ground skirt stitched flush to terrainMesh border (128 tris, shared terrainMat)
  // Uses world-space UVs matching terrainMesh and tucks beneath cordillera gorges/rim on Coast & Alpine.
  const horizonRingSegs = 64;
  const horizonInnerHalfX = 626;
  const horizonInnerHalfZ = 676;
  const horizonOuterRadius = isDesert ? 1650 : 1540;
  const hPos: number[] = [];
  const hNorm: number[] = [];
  const hUvs: number[] = [];
  const hIdx: number[] = [];
  for (let i = 0; i <= horizonRingSegs; i++) {
    const u = i / horizonRingSegs;
    const ang = u * Math.PI * 2;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const scaleInner = 1 / Math.max(Math.abs(ca) / horizonInnerHalfX, Math.abs(sa) / horizonInnerHalfZ);
    const ix = 165 + ca * scaleInner;
    const iz = 45 + sa * scaleInner;
    const ox = 165 + ca * horizonOuterRadius;
    const oz = 45 + sa * horizonOuterRadius;
    const iy = terrainProfileAt(ix, iz) - 0.15;
    const oy = isDesert ? 1.5 : -4.0;
    const iu = (ix - (165 - terrainW * 0.5)) / terrainW;
    const iv = (iz - (45 - terrainD * 0.5)) / terrainD;
    const ou = (ox - (165 - terrainW * 0.5)) / terrainW;
    const ov = (oz - (45 - terrainD * 0.5)) / terrainD;
    hPos.push(ix, iy, iz, ox, oy, oz);
    hNorm.push(0, 1, 0, 0, 1, 0);
    hUvs.push(iu, iv, ou, ov);
  }
  for (let i = 0; i < horizonRingSegs; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    hIdx.push(a, b, c, b, d, c);
  }
  const horizonGroundMesh = new Mesh('horizonGroundMesh', scene);
  horizonGroundMesh.parent = worldRoot;
  const hVd = new VertexData();
  hVd.positions = hPos;
  hVd.normals = hNorm;
  hVd.uvs = hUvs;
  hVd.indices = hIdx;
  hVd.applyToMesh(horizonGroundMesh, false);
  horizonGroundMesh.disableEdgesRendering();
  horizonGroundMesh.material = terrainMat;
  horizonGroundMesh.receiveShadows = false;
  horizonGroundMesh.isPickable = false;

  // 2b. Sculpted Faceted Low-Poly Alpine Mountain Ranges (4 distinct ridge/spur variants, layered across 3 horizon tiers)
  const distToRoadExact = (px: number, pz: number): number => {
    let minSq = Infinity;
    for (let s = 0; s < roadSamples.length; s++) {
      const rp = roadSamples[s];
      const dx = px - rp.x;
      const dz = pz - rp.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < minSq) minSq = dSq;
    }
    return Math.sqrt(minSq);
  };

  const trackCentroid = computeTrackCentroid(roadSamples, 165, 45);
  let hazeNearRadius = 760;
  let hazeFarRadius = 960;

  const mountainAtmosState = {
    camPos: new Vector3(0, 2, -5),
    horizonR: 0.42,
    horizonG: 0.56,
    horizonB: 0.72,
    midR: 0.22,
    midG: 0.42,
    midB: 0.72,
    mistBaseR: 0.35,
    mistBaseG: 0.45,
    mistBaseB: 0.58,
    mistSunR: 0.55,
    mistSunG: 0.65,
    mistSunB: 0.78,
    mistAlphaScale: 0.75,
    sunX: SUN_DIR.x,
    sunY: SUN_DIR.y,
    sunZ: SUN_DIR.z,
    nearDist: 440,
    farDist: 1380,
    maxStrength: isAlpine ? 0.28 : 0.32,
    nightFactor: 0.0,
    mistFloorY: isAlpine ? 2.5 : 1.5,
    mistCeilingH: isAlpine ? 34.0 : 28.0,
    mistDensity: isAlpine ? 0.36 : 0.42,
    rimCenterX: trackCentroid.x,
    rimCenterZ: trackCentroid.z,
    rimFadeInner: 1120,
    rimFadeOuter: 1595,
  };

  class MountainAtmospherePlugin extends MaterialPluginBase {
    constructor(material: PBRMaterial) {
      super(material, 'MountainAtmosphere', 200, undefined, true, false);
      this.registerForExtraEvents = true;
      this.doNotSerialize = true;
      this._enable(true);
    }

    override isCompatible(shaderLanguage: ShaderLanguage): boolean {
      return shaderLanguage === ShaderLanguage.GLSL;
    }

    override getUniforms() {
      return {
        externalUniforms: [
          'uMtnCamPos',
          'uMtnHorizonLin',
          'uMtnMidLin',
          'uMtnMistBaseLin',
          'uMtnMistSunLin',
          'uMtnSunDir',
          'uMtnAerialParams',
          'uMtnMistParams',
          'uMtnRimParams',
        ],
      };
    }

    override hardBindForSubMesh(
      _uniformBuffer: UniformBuffer,
      _scene: Scene,
      _engine: AbstractEngine,
      subMesh: SubMesh,
    ): void {
      const effect = subMesh.effect;
      if (!effect) return;
      effect.setFloat3(
        'uMtnCamPos',
        mountainAtmosState.camPos.x,
        mountainAtmosState.camPos.y,
        mountainAtmosState.camPos.z,
      );
      effect.setFloat3(
        'uMtnHorizonLin',
        mountainAtmosState.horizonR,
        mountainAtmosState.horizonG,
        mountainAtmosState.horizonB,
      );
      effect.setFloat3(
        'uMtnMidLin',
        mountainAtmosState.midR,
        mountainAtmosState.midG,
        mountainAtmosState.midB,
      );
      effect.setFloat3(
        'uMtnMistBaseLin',
        mountainAtmosState.mistBaseR,
        mountainAtmosState.mistBaseG,
        mountainAtmosState.mistBaseB,
      );
      effect.setFloat3(
        'uMtnMistSunLin',
        mountainAtmosState.mistSunR,
        mountainAtmosState.mistSunG,
        mountainAtmosState.mistSunB,
      );
      effect.setFloat3(
        'uMtnSunDir',
        mountainAtmosState.sunX,
        mountainAtmosState.sunY,
        mountainAtmosState.sunZ,
      );
      effect.setFloat4(
        'uMtnAerialParams',
        mountainAtmosState.nearDist,
        mountainAtmosState.farDist,
        mountainAtmosState.maxStrength,
        mountainAtmosState.nightFactor,
      );
      effect.setFloat4(
        'uMtnMistParams',
        mountainAtmosState.mistFloorY,
        mountainAtmosState.mistCeilingH,
        mountainAtmosState.mistDensity * mountainAtmosState.mistAlphaScale,
        (performance.now() * 0.001) % 3600,
      );
      effect.setFloat4(
        'uMtnRimParams',
        mountainAtmosState.rimCenterX,
        mountainAtmosState.rimCenterZ,
        mountainAtmosState.rimFadeInner,
        mountainAtmosState.rimFadeOuter,
      );
    }

    override getCustomCode(shaderType: string) {
      if (shaderType !== 'fragment') return null;
      return {
        CUSTOM_FRAGMENT_DEFINITIONS: `
uniform vec3 uMtnCamPos;
uniform vec3 uMtnHorizonLin;
uniform vec3 uMtnMidLin;
uniform vec3 uMtnMistBaseLin;
uniform vec3 uMtnMistSunLin;
uniform vec3 uMtnSunDir;
uniform vec4 uMtnAerialParams;
uniform vec4 uMtnMistParams;
uniform vec4 uMtnRimParams;

float mtnAtmosHash2(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float mtnAtmosNoise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mtnAtmosHash2(i), mtnAtmosHash2(i + vec2(1.0, 0.0)), u.x),
    mix(mtnAtmosHash2(i + vec2(0.0, 1.0)), mtnAtmosHash2(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}
`,
        CUSTOM_FRAGMENT_BEFORE_FOG: `
{
  vec3 mToFrag = vPositionW - uMtnCamPos;
  float mDist = length(mToFrag);
  vec3 mDir = mToFrag / max(mDist, 0.001);
  vec3 mGeoNAtmos = normalize(geometricNormalW);
  float mSunDot = max(dot(mDir, uMtnSunDir), 0.0);
  float mSunFacing = max(dot(mGeoNAtmos, uMtnSunDir), 0.0);

  // 1. Golden-hour / dawn alpenglow on high sun-facing ridges & snow crests
  float goldenElev = (1.0 - smoothstep(0.14, 0.56, max(uMtnSunDir.y, 0.0))) * smoothstep(-0.14, 0.05, uMtnSunDir.y);
  float alpenglowMask = goldenElev * (1.0 - uMtnAerialParams.w * 0.90) * smoothstep(26.0, 108.0, vPositionW.y) * pow(mSunFacing, 1.45);
  finalColor.rgb += uMtnMistSunLin * alpenglowMask * 0.24;

  // 2. Height-exponential valley & gorge mist pooling along lower foothills & shaded basins
  float hAboveMistFloor = max(0.0, vPositionW.y - uMtnMistParams.x);
  float expHeightFog = exp(-hAboveMistFloor / max(uMtnMistParams.y, 1.0));
  float mistDrift = uMtnMistParams.w * 0.012;
  float mistWispA = mtnAtmosNoise2(vPositionW.xz * 0.0048 + vec2(mistDrift, mistDrift * 0.45));
  float mistWispB = mtnAtmosNoise2(vPositionW.xz * 0.0135 - vec2(mistDrift * 0.7, 0.0));
  float mistWisp = 0.68 + 0.42 * mistWispA + 0.18 * mistWispB;
  float gorgePocket = 0.68 + 0.24 * clamp(mGeoNAtmos.y, 0.0, 1.0) + 0.26 * (1.0 - mSunFacing);
  float mistRangeFade = smoothstep(340.0, 690.0, mDist);
  float valleyMistAmt = clamp(expHeightFog * mistWisp * gorgePocket * mistRangeFade * uMtnMistParams.z, 0.0, 0.54);
  vec3 valleyMistCol = mix(uMtnMistBaseLin, uMtnMistSunLin, clamp(pow(mSunDot, 2.6) * 0.68 + 0.12, 0.0, 1.0));
  finalColor.rgb = mix(finalColor.rgb, valleyMistCol, valleyMistAmt);

  // 3. Multi-plane distance aerial perspective + full radial horizon dissolve at outer rim
  float mDistT = smoothstep(uMtnAerialParams.x, uMtnAerialParams.y, mDist);
  float mHeightSky = clamp((vPositionW.y - 6.0) / 160.0, 0.0, 1.0);
  float peakClarity = 1.0 - smoothstep(48.0, 180.0, vPositionW.y) * 0.24;
  float mRadialRim = smoothstep(uMtnRimParams.z, uMtnRimParams.w, length(vPositionW.xz - uMtnRimParams.xy));
  float mBaseAerial = mDistT * uMtnAerialParams.z * peakClarity * (1.0 - uMtnAerialParams.w * 0.22);
  float mAerial = clamp(max(mBaseAerial, mRadialRim), 0.0, 1.0);
  float mMoonDot = max(dot(mDir, -uMtnSunDir), 0.0);
  vec3 mAtmosCol = mix(uMtnHorizonLin, uMtnMidLin, clamp(mHeightSky * 0.34 * (1.0 - mRadialRim), 0.0, 1.0));
  vec3 mSunScatterCol = mix(uMtnMistSunLin * 0.72, uMtnHorizonLin * 0.62, 0.42);
  mAtmosCol += mSunScatterCol * pow(mSunDot, 4.5) * 0.34 * (1.0 - uMtnAerialParams.w * 0.85) * (1.0 - mRadialRim * 0.72);
  mAtmosCol += vec3(0.18, 0.28, 0.50) * pow(mMoonDot, 4.0) * 0.32 * uMtnAerialParams.w * (1.0 - mRadialRim * 0.65);
  finalColor.rgb = mix(finalColor.rgb, mAtmosCol, mAerial);
}
`,
      };
    }
  }

  // Coast-only rolling ranges. Desert builds layered sandstone mesas instead (desertScenery.ts).
  if (!isDesert) {
    const mountainSplatTex = createMountainSplatTextures(
      scene,
      isAlpine ? 'alpine' : 'coast',
      maxAniso,
    );

    class MountainTerrainSplatPlugin extends MaterialPluginBase {
      private readonly mtnTex = mountainSplatTex;
      private readonly mtnIsAlpine = isAlpine;

      constructor(material: PBRMaterial) {
        super(material, 'MountainTerrainSplat', 150, undefined, true, false);
        this.registerForExtraEvents = true;
        this.doNotSerialize = true;
        this._enable(true);
      }

      override isCompatible(shaderLanguage: ShaderLanguage): boolean {
        return shaderLanguage === ShaderLanguage.GLSL;
      }

      override isReadyForSubMesh(): boolean {
        return (
          this.mtnTex.grassAlbedo.isReady() &&
          this.mtnTex.grassNormal.isReady() &&
          this.mtnTex.soilAlbedo.isReady() &&
          this.mtnTex.soilNormal.isReady() &&
          this.mtnTex.cliffAlbedo.isReady() &&
          this.mtnTex.cliffNormal.isReady() &&
          this.mtnTex.crestAlbedo.isReady() &&
          this.mtnTex.crestNormal.isReady()
        );
      }

      override getSamplers(samplers: string[]): void {
        samplers.push(
          'uMtnGrassAlb',
          'uMtnGrassNrm',
          'uMtnSoilAlb',
          'uMtnSoilNrm',
          'uMtnCliffAlb',
          'uMtnCliffNrm',
          'uMtnCrestAlb',
          'uMtnCrestNrm',
        );
      }

      override getUniforms() {
        return {
          externalUniforms: ['uMtnSplatParams'],
        };
      }

      override hasTexture(texture: BaseTexture): boolean {
        return (
          texture === this.mtnTex.grassAlbedo ||
          texture === this.mtnTex.grassNormal ||
          texture === this.mtnTex.soilAlbedo ||
          texture === this.mtnTex.soilNormal ||
          texture === this.mtnTex.cliffAlbedo ||
          texture === this.mtnTex.cliffNormal ||
          texture === this.mtnTex.crestAlbedo ||
          texture === this.mtnTex.crestNormal
        );
      }

      override getActiveTextures(activeTextures: BaseTexture[]): void {
        activeTextures.push(
          this.mtnTex.grassAlbedo,
          this.mtnTex.grassNormal,
          this.mtnTex.soilAlbedo,
          this.mtnTex.soilNormal,
          this.mtnTex.cliffAlbedo,
          this.mtnTex.cliffNormal,
          this.mtnTex.crestAlbedo,
          this.mtnTex.crestNormal,
        );
      }

      override bindForSubMesh(
        uniformBuffer: UniformBuffer,
        _scene: Scene,
        _engine: AbstractEngine,
        _subMesh: SubMesh,
      ): void {
        uniformBuffer.setTexture('uMtnGrassAlb', this.mtnTex.grassAlbedo);
        uniformBuffer.setTexture('uMtnGrassNrm', this.mtnTex.grassNormal);
        uniformBuffer.setTexture('uMtnSoilAlb', this.mtnTex.soilAlbedo);
        uniformBuffer.setTexture('uMtnSoilNrm', this.mtnTex.soilNormal);
        uniformBuffer.setTexture('uMtnCliffAlb', this.mtnTex.cliffAlbedo);
        uniformBuffer.setTexture('uMtnCliffNrm', this.mtnTex.cliffNormal);
        uniformBuffer.setTexture('uMtnCrestAlb', this.mtnTex.crestAlbedo);
        uniformBuffer.setTexture('uMtnCrestNrm', this.mtnTex.crestNormal);
      }

      override hardBindForSubMesh(
        _uniformBuffer: UniformBuffer,
        _scene: Scene,
        _engine: AbstractEngine,
        subMesh: SubMesh,
      ): void {
        const effect = subMesh.effect;
        if (!effect) return;
        effect.setFloat4(
          'uMtnSplatParams',
          2.0,
          this.mtnIsAlpine ? 148.0 : 126.0,
          this.mtnIsAlpine ? 1.0 : 0.0,
          this.mtnIsAlpine ? 0.76 : 0.72,
        );
      }

      override getCustomCode(shaderType: string) {
        if (shaderType !== 'fragment') return null;
        return {
          CUSTOM_FRAGMENT_DEFINITIONS: `
uniform vec4 uMtnSplatParams;
uniform sampler2D uMtnGrassAlb;
uniform sampler2D uMtnGrassNrm;
uniform sampler2D uMtnSoilAlb;
uniform sampler2D uMtnSoilNrm;
uniform sampler2D uMtnCliffAlb;
uniform sampler2D uMtnCliffNrm;
uniform sampler2D uMtnCrestAlb;
uniform sampler2D uMtnCrestNrm;

float mtnSplatHash2(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float mtnSplatNoise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mtnSplatHash2(i + vec2(0.0, 0.0)), mtnSplatHash2(i + vec2(1.0, 0.0)), u.x),
    mix(mtnSplatHash2(i + vec2(0.0, 1.0)), mtnSplatHash2(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float mtnSplatFbm2(vec2 p) {
  float s = mtnSplatNoise2(p) * 0.62;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  s += mtnSplatNoise2(rot * p * 2.08 + vec2(17.3, 9.2)) * 0.38;
  return s;
}

vec3 mtnSplatTriAlbedo(sampler2D tex, vec3 posW, vec3 tw, float tile) {
  vec3 col = vec3(0.0);
  if (tw.x > 0.03) col += tw.x * texture2D(tex, posW.zy * tile).rgb;
  if (tw.y > 0.03) col += tw.y * texture2D(tex, posW.xz * tile).rgb;
  if (tw.z > 0.03) col += tw.z * texture2D(tex, posW.xy * tile).rgb;
  return toLinearSpace(col);
}

vec3 mtnSplatTriAlbedoAntiTile(sampler2D tex, vec3 posW, vec3 tw, float tile, float blendMask) {
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  float macroTile = tile * 0.37;
  vec3 colA = vec3(0.0);
  vec3 colB = vec3(0.0);
  if (tw.x > 0.03) {
    colA += tw.x * texture2D(tex, posW.zy * tile).rgb;
    colB += tw.x * texture2D(tex, rot * posW.zy * macroTile + vec2(0.31, 0.73)).rgb;
  }
  if (tw.y > 0.03) {
    colA += tw.y * texture2D(tex, posW.xz * tile).rgb;
    colB += tw.y * texture2D(tex, rot * posW.xz * macroTile + vec2(0.57, 0.19)).rgb;
  }
  if (tw.z > 0.03) {
    colA += tw.z * texture2D(tex, posW.xy * tile).rgb;
    colB += tw.z * texture2D(tex, rot * posW.xy * macroTile + vec2(0.13, 0.41)).rgb;
  }
  return toLinearSpace(mix(colA, colB, clamp(blendMask, 0.0, 1.0)));
}

vec3 mtnSplatTriPerturb(sampler2D nrmTex, vec3 posW, vec3 geoN, vec3 tw, float tile) {
  vec3 p = vec3(0.0);
  if (tw.x > 0.03) {
    vec3 nx = texture2D(nrmTex, posW.zy * tile).xyz * 2.0 - 1.0;
    float sx = geoN.x >= 0.0 ? 1.0 : -1.0;
    p += tw.x * vec3(0.0, nx.y, nx.x * sx);
  }
  if (tw.y > 0.03) {
    vec3 ny = texture2D(nrmTex, posW.xz * tile).xyz * 2.0 - 1.0;
    float sy = geoN.y >= 0.0 ? 1.0 : -1.0;
    p += tw.y * vec3(ny.x, 0.0, ny.y * sy);
  }
  if (tw.z > 0.03) {
    vec3 nz = texture2D(nrmTex, posW.xy * tile).xyz * 2.0 - 1.0;
    float sz = geoN.z >= 0.0 ? 1.0 : -1.0;
    p += tw.z * vec3(nz.x * sz, nz.y, 0.0);
  }
  return p;
}
`,
          CUSTOM_FRAGMENT_BEFORE_LIGHTS: `
{
  vec3 mGeoN = normalize(geometricNormalW);
  vec3 mTw = pow(max(abs(mGeoN), vec3(0.0001)), vec3(4.5));
  mTw /= max(mTw.x + mTw.y + mTw.z, 0.0001);

  float mSteep = clamp(1.0 - max(mGeoN.y, 0.0), 0.0, 1.0);
  float mH = clamp((vPositionW.y - uMtnSplatParams.x) / max(uMtnSplatParams.y, 1.0), 0.0, 1.25);
  float mSuperMacro = mtnSplatFbm2(vPositionW.xz * 0.0032);
  float mMacro = mtnSplatFbm2(vPositionW.xz * 0.0115);
  float mDetail = mtnSplatNoise2(vPositionW.xz * 0.038);
  float mCrag = mtnSplatNoise2(vPositionW.xz * 0.022 + vec2(mMacro * 2.1, -mSuperMacro * 1.8));
  float mWarp = (mSuperMacro - 0.5) * 0.22 + (mMacro - 0.5) * 0.18 + (mDetail - 0.5) * 0.08;
  float antiTileMix = smoothstep(0.22, 0.78, mSuperMacro * 0.65 + mMacro * 0.35);

  float wGrass = 1.0;
  float wSoil = 0.0;
  float wCliff = 0.0;
  float wCrest = 0.0;

  if (uMtnSplatParams.z > 0.5) {
    float soilMask = clamp(max(smoothstep(0.055, 0.145, mSteep + mWarp * 0.24), smoothstep(0.14, 0.34, mH + mWarp * 0.32) * 0.72), 0.0, 1.0);
    wGrass *= (1.0 - soilMask);
    wSoil = soilMask;

    float cliffSlope = smoothstep(0.075, 0.20, mSteep + mWarp * 0.16 + max(mH - 0.14, 0.0) * 0.20);
    float cliffCrag = smoothstep(0.30, 0.56, mH + (mCrag - 0.35) * 0.36) * smoothstep(0.035, 0.12, mSteep + (mCrag - 0.45) * 0.12);
    float cliffMask = clamp(max(cliffSlope, cliffCrag), 0.0, 1.0);
    wGrass *= (1.0 - cliffMask);
    wSoil *= (1.0 - cliffMask);
    wCliff = cliffMask;

    float snowSlope = 1.0 - smoothstep(0.12, 0.29, mSteep - mWarp * 0.12);
    float snowMask = smoothstep(0.52, 0.76, mH + mWarp * 0.24) * snowSlope;
    wGrass *= (1.0 - snowMask);
    wSoil *= (1.0 - snowMask);
    wCliff *= (1.0 - snowMask * 0.90);
    wCrest = snowMask;
  } else {
    // Coast: lush valley grass -> subtle scree -> bold granite/slate rock -> crisp snow-capped peaks
    float skirtKeep = smoothstep(0.06, 0.16, mH + mSteep * 0.65);
    float soilSlope = smoothstep(0.045, 0.125, mSteep + mWarp * 0.24);
    float soilAlt = smoothstep(0.13, 0.32, mH + mWarp * 0.32) * (1.0 - smoothstep(0.48, 0.72, mH + mWarp * 0.18));
    float soilMask = clamp(max(soilSlope, soilAlt * 0.78), 0.0, 1.0) * skirtKeep;
    wGrass *= (1.0 - soilMask);
    wSoil = soilMask;

    float cliffSlope = smoothstep(0.062, 0.18, mSteep + mWarp * 0.18 + max(mH - 0.16, 0.0) * 0.22);
    float cliffCrag = smoothstep(0.28, 0.58, mH + (mCrag - 0.32) * 0.38) * smoothstep(0.032, 0.105, mSteep + (mCrag - 0.42) * 0.12);
    float cliffMask = clamp(max(cliffSlope, cliffCrag), 0.0, 1.0) * skirtKeep;
    wGrass *= (1.0 - cliffMask);
    wSoil *= (1.0 - cliffMask);
    wCliff = cliffMask;

    float snowSlope = 1.0 - smoothstep(0.11, 0.27, mSteep - mWarp * 0.10);
    float snowMask = smoothstep(0.40, 0.63, mH + mWarp * 0.26) * snowSlope;
    wGrass *= (1.0 - snowMask);
    wSoil *= (1.0 - snowMask);
    wCliff *= (1.0 - snowMask * 0.90);
    wCrest = snowMask;
  }

  float wSum = max(wGrass + wSoil + wCliff + wCrest, 0.0001);
  wGrass /= wSum;
  wSoil /= wSum;
  wCliff /= wSum;
  wCrest /= wSum;

  vec3 splatAlb = vec3(0.0);
  vec3 splatNrm = vec3(0.0);
  float macroBlend = smoothstep(0.02, 0.18, mH);
  float macroShade = mix(1.0, 0.91 + mSuperMacro * 0.14 + (mMacro - 0.5) * 0.08 + (mDetail - 0.5) * 0.05, macroBlend);

  if (wGrass > 0.015) {
    vec3 gAlb = mtnSplatTriAlbedoAntiTile(uMtnGrassAlb, vPositionW, mTw, 0.052, antiTileMix);
    vec3 gTint = mix(vec3(0.95, 1.00, 0.94), vec3(1.06, 1.02, 0.92), mSuperMacro);
    gAlb *= mix(vec3(1.0), gTint, macroBlend);
    splatAlb += wGrass * gAlb;
    splatNrm += wGrass * 0.85 * mtnSplatTriPerturb(uMtnGrassNrm, vPositionW, mGeoN, mTw, 0.052);
  }
  if (wSoil > 0.015) {
    vec3 sAlb = mtnSplatTriAlbedoAntiTile(uMtnSoilAlb, vPositionW, mTw, 0.056, antiTileMix);
    splatAlb += wSoil * sAlb;
    splatNrm += wSoil * mtnSplatTriPerturb(uMtnSoilNrm, vPositionW, mGeoN, mTw, 0.056);
  }
  if (wCliff > 0.015) {
    vec3 cAlb = mtnSplatTriAlbedoAntiTile(uMtnCliffAlb, vPositionW, mTw, 0.032, antiTileMix);
    cAlb *= mix(vec3(0.86, 0.88, 0.91), vec3(1.12, 1.08, 1.02), mCrag);
    splatAlb += wCliff * cAlb;
    splatNrm += wCliff * 1.38 * mtnSplatTriPerturb(uMtnCliffNrm, vPositionW, mGeoN, mTw, 0.032);
  }
  if (wCrest > 0.015) {
    vec3 rAlb = mtnSplatTriAlbedoAntiTile(uMtnCrestAlb, vPositionW, mTw, 0.038, antiTileMix);
    splatAlb += wCrest * rAlb;
    splatNrm += wCrest * 0.65 * mtnSplatTriPerturb(uMtnCrestNrm, vPositionW, mGeoN, mTw, 0.038);
  }

  surfaceAlbedo = splatAlb * surfaceAlbedo * macroShade;
  normalW = normalize(mGeoN + splatNrm * uMtnSplatParams.w);
}
`,
        };
      }
    }
    const angSegs = isMobile ? 168 : 224;
    const radSegs = isMobile ? 44 : 58;
    const rOuter = 1620;
    const cx = trackCentroid.x;
    const cz = trackCentroid.z;

    // 1. Compute a continuous 360° inner foothill toe curve that safely clears the track,
    //    overlook/pit zones, and (for Coast) the entire coastal bay & arch bridge water channel.
    const roadClearance = isAlpine ? 114 : 126;
    const bayPerimeterPts: Array<{ x: number; z: number }> = [];
    if (isCoast) {
      // Water channel center (520, -140), width 380 (x: 330..710), depth 225 (z: -252.5..-27.5)
      const minBx = 315;
      const maxBx = 735;
      const minBz = -270;
      const maxBz = -12;
      for (let s = 0; s <= 12; s++) {
        const t = s / 12;
        bayPerimeterPts.push({ x: minBx + (maxBx - minBx) * t, z: minBz });
        bayPerimeterPts.push({ x: minBx + (maxBx - minBx) * t, z: maxBz });
        bayPerimeterPts.push({ x: minBx, z: minBz + (maxBz - minBz) * t });
        bayPerimeterPts.push({ x: maxBx, z: minBz + (maxBz - minBz) * t });
      }
    }
    const bayClearance = 44;

    const rInnerRaw = new Float32Array(angSegs);
    for (let i = 0; i < angSegs; i++) {
      const ang = (i / angSegs) * Math.PI * 2;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      let rReq = isAlpine ? 390 : 415;

      for (let s = 0; s < roadSamples.length; s++) {
        const rp = roadSamples[s];
        const dx = rp.x - cx;
        const dz = rp.z - cz;
        const proj = dx * ca + dz * sa;
        if (proj <= 0) continue;
        const perp = Math.abs(-dx * sa + dz * ca);
        if (perp < roadClearance) {
          const needR = proj + Math.sqrt(roadClearance * roadClearance - perp * perp);
          if (needR > rReq) rReq = needR;
        }
      }

      if (isCoast) {
        for (let b = 0; b < bayPerimeterPts.length; b++) {
          const bp = bayPerimeterPts[b];
          const dx = bp.x - cx;
          const dz = bp.z - cz;
          const proj = dx * ca + dz * sa;
          if (proj <= 0) continue;
          const perp = Math.abs(-dx * sa + dz * ca);
          if (perp < bayClearance) {
            const needR = proj + Math.sqrt(bayClearance * bayClearance - perp * perp);
            if (needR > rReq) rReq = needR;
          }
        }
      }

      // Organic outward undulation so the foothill skirt weaves naturally around the valley
      const organicPush =
        26 +
        Math.sin(ang * 3.0 + 0.65) * 18 +
        Math.sin(ang * 5.0 - 1.25) * 12 +
        Math.cos(ang * 8.0 + 2.1) * 7;
      rInnerRaw[i] = Math.min(920, rReq + Math.max(4, organicPush));
    }

    // Smooth the inner foothill curve while guaranteeing it never dips below rReq
    const rInnerArr = new Float32Array(angSegs);
    const rInnerMinFloor = new Float32Array(rInnerRaw);
    for (let i = 0; i < angSegs; i++) rInnerArr[i] = rInnerRaw[i];
    for (let pass = 0; pass < 4; pass++) {
      const prev = new Float32Array(rInnerArr);
      for (let i = 0; i < angSegs; i++) {
        const im2 = (i - 2 + angSegs) % angSegs;
        const im1 = (i - 1 + angSegs) % angSegs;
        const ip1 = (i + 1) % angSegs;
        const ip2 = (i + 2) % angSegs;
        const avg =
          prev[im2] * 0.12 +
          prev[im1] * 0.24 +
          prev[i] * 0.28 +
          prev[ip1] * 0.24 +
          prev[ip2] * 0.12;
        rInnerArr[i] = Math.max(rInnerMinFloor[i] - 10, avg);
      }
    }

    let minInnerR = Infinity;
    let avgInnerR = 0;
    for (let i = 0; i < angSegs; i++) {
      if (rInnerArr[i] < minInnerR) minInnerR = rInnerArr[i];
      avgInnerR += rInnerArr[i];
    }
    avgInnerR /= angSegs;
    hazeNearRadius = avgInnerR + 180;
    hazeFarRadius = avgInnerR + 480;

    // Register fast polar footprint exclusion so props/trees never spawn inside the rising mountain ring
    continuousMountainCheck = (px: number, pz: number, margin: number): boolean => {
      const dx = px - cx;
      const dz = pz - cz;
      const distSq = dx * dx + dz * dz;
      const safeThreshold = minInnerR + 14 - margin;
      if (distSq < safeThreshold * safeThreshold) return false;
      let ang = Math.atan2(dz, dx);
      if (ang < 0) ang += Math.PI * 2;
      const fIdx = (ang / (Math.PI * 2)) * angSegs;
      const i0 = Math.floor(fIdx) % angSegs;
      const i1 = (i0 + 1) % angSegs;
      const frac = fIdx - Math.floor(fIdx);
      const rEdge = rInnerArr[i0] + (rInnerArr[i1] - rInnerArr[i0]) * frac;
      return Math.sqrt(distSq) >= rEdge + 14 - margin;
    };

    // 2. Sculpting helpers: rotated FBM, domain warping, Musgrave ridged multifractal,
    //    deep cross-range valleys, drainage gorges, and asymmetric terraced plateaus.
    const smoothstep = (edge0: number, edge1: number, x: number): number => {
      const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-6, edge1 - edge0)));
      return t * t * (3 - 2 * t);
    };

    const hash2 = (a: number, b: number, salt: number): number => {
      const n = Math.sin(a * 127.1 + b * 311.7 + salt * 74.7) * 43758.5453123;
      return n - Math.floor(n);
    };

    const vnoise = (x: number, z: number, freq: number, salt: number): number => {
      const fx = x * freq;
      const fz = z * freq;
      const ix = Math.floor(fx);
      const iz = Math.floor(fz);
      const tx = fx - ix;
      const tz = fz - iz;
      const sx = tx * tx * (3 - 2 * tx);
      const sz = tz * tz * (3 - 2 * tz);
      const a = hash2(ix, iz, salt);
      const b = hash2(ix + 1, iz, salt);
      const c = hash2(ix, iz + 1, salt);
      const d = hash2(ix + 1, iz + 1, salt);
      return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
    };

    const fbm2 = (
      x: number,
      z: number,
      octaves: number,
      freq: number,
      lacunarity: number,
      gain: number,
      salt: number,
    ): number => {
      let sum = 0;
      let norm = 0;
      let amp = 1;
      let rx = x * freq;
      let rz = z * freq;
      for (let o = 0; o < octaves; o++) {
        sum += vnoise(rx, rz, 1, salt + o * 19) * amp;
        norm += amp;
        const nx = rx * 0.8 - rz * 0.6;
        const nz = rx * 0.6 + rz * 0.8;
        rx = nx * lacunarity;
        rz = nz * lacunarity;
        amp *= gain;
      }
      return sum / Math.max(norm, 1e-6);
    };

    const ridgedMF = (
      x: number,
      z: number,
      octaves: number,
      freq: number,
      salt: number,
    ): number => {
      let sum = 0;
      let norm = 0;
      let weight = 1.0;
      let amp = 0.54;
      let rx = x * freq;
      let rz = z * freq;
      for (let o = 0; o < octaves; o++) {
        let n = vnoise(rx, rz, 1, salt + o * 23);
        n = 1.0 - Math.abs(n * 2.0 - 1.0);
        n = n * n * weight;
        weight = Math.max(0.08, Math.min(1.0, n * 1.9));
        sum += n * amp;
        norm += amp;
        const nx = rx * 0.8 - rz * 0.6;
        const nz = rx * 0.6 + rz * 0.8;
        rx = nx * 2.09;
        rz = nz * 2.09;
        amp *= 0.48;
      }
      return sum / Math.max(norm, 1e-6);
    };

    // Match the exact underlying horizonGroundMesh height so the inner skirt emerges seamlessly
    const outerGroundY = isAlpine ? 1.5 : 1.0;
    const horizonBaseYAt = (wx: number, wz: number, ang: number, rad: number): number => {
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const scaleInner = 1 / Math.max(Math.abs(ca) / horizonInnerHalfX, Math.abs(sa) / horizonInnerHalfZ);
      if (rad <= scaleInner) {
        return terrainProfileAt(wx, wz);
      }
      const ix = 165 + ca * scaleInner;
      const iz = 45 + sa * scaleInner;
      const iy = terrainProfileAt(ix, iz) - 0.15;
      const tH = Math.max(0, Math.min(1, (rad - scaleInner) / (horizonOuterRadius - scaleInner)));
      return iy + (outerGroundY - iy) * tH;
    };

    const mtnSeed = isAlpine ? 173 : 89;
    const evalCordilleraHeight = (
      wx: number,
      wz: number,
      ang: number,
      rad: number,
      tRad: number,
    ): { y: number; ridgeFactor: number; gorgeDepth: number } => {
      const baseGround = horizonBaseYAt(wx, wz, ang, rad);

      // 2D Domain Warping so ranges curve, fork, and cluster asymmetrically
      const warpX = (fbm2(wx, wz, 3, 0.0017, 2.05, 0.5, mtnSeed + 11) - 0.5) * 190;
      const warpZ = (fbm2(wx, wz, 3, 0.0017, 2.05, 0.5, mtnSeed + 53) - 0.5) * 190;
      const sx = wx + warpX;
      const sz = wz + warpZ;

      // Radial belt envelope: gradual foothill toe at tRad=0, tall back spine, smooth drop before rOuter
      const inSkirt = smoothstep(0.0, 0.14, tRad);
      const outSkirt = 1.0 - smoothstep(0.84, 1.0, tRad);
      const beltMask = inSkirt * outSkirt;
      if (beltMask <= 0.0005) {
        const edgeDip = (1.0 - smoothstep(0.0, 0.04, tRad)) * 0.9 + smoothstep(0.92, 1.0, tRad) * 1.4;
        return { y: baseGround - edgeDip, ridgeFactor: 0, gorgeDepth: 0 };
      }

      const tShift = (fbm2(sx, sz, 2, 0.0021, 2.0, 0.5, mtnSeed + 97) - 0.5) * 0.22;
      const tW = Math.max(0, Math.min(1, tRad + tShift));
      const foothillWave = Math.sin(smoothstep(0.03, 0.55, tW) * Math.PI) * 0.44;
      const mainCordilleraWave = Math.pow(Math.sin(smoothstep(0.18, 0.96, tW) * Math.PI), 0.85);
      const radialTier = Math.max(foothillWave, mainCordilleraWave * (0.68 + 0.36 * tW));

      // Multi-octave base mass + Musgrave ridged multifractal eroded spines
      const massFbm = fbm2(sx, sz, 4, 0.0023, 2.04, 0.5, mtnSeed + 131);
      const ridgeCrests = ridgedMF(sx, sz, 4, 0.0031, mtnSeed + 179);
      const microSpurs = ridgedMF(sx * 1.35, sz * 1.35, 3, 0.0074, mtnSeed + 227);

      // Deep cross-range valleys & mountain passes breaking the skyline naturally
      const valleyBand = Math.abs(fbm2(sx * 0.92, sz * 0.92, 3, 0.00145, 2.0, 0.52, mtnSeed + 271) - 0.5) * 2.0;
      const valleyFactor = 0.22 + 0.78 * smoothstep(0.08, 0.42, valleyBand);

      // Asymmetric summit shaping: combine sweeping FBM swells with sharp eroded ridges
      const maxCordilleraH = isAlpine ? 196 : 178;
      let rawNorm =
        (massFbm * 0.40 + ridgeCrests * 0.60 + microSpurs * 0.18) *
        radialTier *
        valleyFactor;

      // Directional tilt + localized terraced plateau benches so crests form asymmetrical shoulders & mesas
      const benchPresence = smoothstep(0.46, 0.78, fbm2(sx, sz, 2, 0.0020, 2.0, 0.5, mtnSeed + 313));
      if (benchPresence > 0.01 && rawNorm > 0.14) {
        const tilt = (sx - cx) * 0.00018 - (sz - cz) * 0.00014;
        const strata = rawNorm * 4.4 + tilt;
        const sFloor = Math.floor(strata);
        const sFrac = strata - sFloor;
        const terraced = (sFloor + smoothstep(0.18, 0.84, sFrac) * 0.92 + sFrac * 0.08 - tilt) / 4.4;
        rawNorm = rawNorm * (1 - benchPresence * 0.36) + terraced * (benchPresence * 0.36);
      }

      // Soft asymmetric crest leveling (prevents needle cones while keeping jagged Alpine arêtes)
      const capLimit = isAlpine ? 0.94 : 0.82;
      if (rawNorm > capLimit) {
        rawNorm = capLimit + (rawNorm - capLimit) * (isAlpine ? 0.42 : 0.30);
      }

      let elev = rawNorm * maxCordilleraH * beltMask;

      // Drainage gorges carved down mid-slopes toward the valley floor
      const slopeZone = smoothstep(0.08, 0.34, tRad) * (1.0 - smoothstep(0.76, 0.95, tRad));
      const gorgeField = Math.abs(
        fbm2(
          sx + Math.cos(ang) * 75,
          sz + Math.sin(ang) * 75,
          3,
          0.0056,
          2.08,
          0.5,
          mtnSeed + 359,
        ) - 0.5,
      ) * 2.0;
      const gorgeCutNorm = 1.0 - smoothstep(0.03, 0.24, gorgeField);
      const gorgeDepth = gorgeCutNorm * slopeZone * Math.min(1, elev / 38) * (isAlpine ? 26 : 21);
      elev = Math.max(0, elev - gorgeDepth);

      // Gentle ground skirt tuck only at very inner/outer borders to prevent any seam or gap
      const edgeDip = (1.0 - smoothstep(0.0, 0.032, tRad)) * 0.25 + smoothstep(0.93, 1.0, tRad) * 1.4;
      return {
        y: baseGround - edgeDip + elev,
        ridgeFactor: ridgeCrests * valleyFactor,
        gorgeDepth,
      };
    };

    // 3. Build indexed polar ring mesh with exact 360° normal seam closure
    const stride = angSegs + 1;
    const vCount = stride * (radSegs + 1);
    const gridX = new Float32Array(vCount);
    const gridY = new Float32Array(vCount);
    const gridZ = new Float32Array(vCount);
    const gridNx = new Float32Array(vCount);
    const gridNy = new Float32Array(vCount);
    const gridNz = new Float32Array(vCount);
    const gridRidge = new Float32Array(vCount);
    const gridGorge = new Float32Array(vCount);
    let maxPeakY = 1;

    for (let ir = 0; ir <= radSegs; ir++) {
      const tRad = ir / radSegs;
      const radialEase = Math.pow(tRad, 1.15);
      for (let ia = 0; ia <= angSegs; ia++) {
        const iaWrapped = ia === angSegs ? 0 : ia;
        const ang = (iaWrapped / angSegs) * Math.PI * 2;
        const rInner = rInnerArr[iaWrapped];
        const rad = rInner + (rOuter - rInner) * radialEase;
        const wx = cx + Math.cos(ang) * rad;
        const wz = cz + Math.sin(ang) * rad;
        const idx = ir * stride + ia;

        if (ia === angSegs) {
          const seamStart = ir * stride;
          gridX[idx] = gridX[seamStart];
          gridY[idx] = gridY[seamStart];
          gridZ[idx] = gridZ[seamStart];
          gridRidge[idx] = gridRidge[seamStart];
          gridGorge[idx] = gridGorge[seamStart];
        } else {
          const sample = evalCordilleraHeight(wx, wz, ang, rad, tRad);
          gridX[idx] = wx;
          gridY[idx] = sample.y;
          gridZ[idx] = wz;
          gridRidge[idx] = sample.ridgeFactor;
          gridGorge[idx] = sample.gorgeDepth;
          if (sample.y > maxPeakY) maxPeakY = sample.y;
        }
      }
    }

    const accumTriNormal = (ia: number, ib: number, ic: number) => {
      const ax = gridX[ia], ay = gridY[ia], az = gridZ[ia];
      const bx = gridX[ib], by = gridY[ib], bz = gridZ[ib];
      const cxV = gridX[ic], cyV = gridY[ic], czV = gridZ[ic];
      const p12x = ax - bx, p12y = ay - by, p12z = az - bz;
      const p32x = cxV - bx, p32y = cyV - by, p32z = czV - bz;
      const fnx = p12y * p32z - p12z * p32y;
      const fny = p12z * p32x - p12x * p32z;
      const fnz = p12x * p32y - p12y * p32x;
      gridNx[ia] += fnx; gridNy[ia] += fny; gridNz[ia] += fnz;
      gridNx[ib] += fnx; gridNy[ib] += fny; gridNz[ib] += fnz;
      gridNx[ic] += fnx; gridNy[ic] += fny; gridNz[ic] += fnz;
    };

    const indices: number[] = [];
    for (let ir = 0; ir < radSegs; ir++) {
      for (let ia = 0; ia < angSegs; ia++) {
        const a = ir * stride + ia;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        if (Math.abs(gridY[a] - gridY[d]) <= Math.abs(gridY[b] - gridY[c])) {
          indices.push(a, d, b, a, c, d);
          accumTriNormal(a, d, b);
          accumTriNormal(a, c, d);
        } else {
          indices.push(a, c, b, b, c, d);
          accumTriNormal(a, c, b);
          accumTriNormal(b, c, d);
        }
      }
    }

    // Stitch column 0 and column angSegs normals so there is zero lighting crease at ang = 0
    for (let ir = 0; ir <= radSegs; ir++) {
      const i0 = ir * stride;
      const iEnd = i0 + angSegs;
      const sx = gridNx[i0] + gridNx[iEnd];
      const sy = gridNy[i0] + gridNy[iEnd];
      const sz = gridNz[i0] + gridNz[iEnd];
      gridNx[i0] = sx; gridNy[i0] = sy; gridNz[i0] = sz;
      gridNx[iEnd] = sx; gridNy[iEnd] = sy; gridNz[iEnd] = sz;
    }

    const pos = new Float32Array(vCount * 3);
    const norm = new Float32Array(vCount * 3);
    const uvs = new Float32Array(vCount * 2);
    const colsOut = new Float32Array(vCount * 4);
    const sunAzimuth = Math.atan2(SUN_DIR.z, SUN_DIR.x);

    for (let ir = 0; ir <= radSegs; ir++) {
      const vCoord = (ir / radSegs) * 8.0;
      for (let ia = 0; ia <= angSegs; ia++) {
        const i = ir * stride + ia;
        const len = Math.hypot(gridNx[i], gridNy[i], gridNz[i]) || 1;
        const nx = gridNx[i] / len;
        const ny = gridNy[i] / len;
        const nz = gridNz[i] / len;

        pos[i * 3] = gridX[i];
        pos[i * 3 + 1] = gridY[i];
        pos[i * 3 + 2] = gridZ[i];
        norm[i * 3] = nx;
        norm[i * 3 + 1] = ny;
        norm[i * 3 + 2] = nz;
        uvs[i * 2] = (ia / angSegs) * 24.0;
        uvs[i * 2 + 1] = vCoord;

        // Ambient occlusion & warm/cool slope contrast (deep drainage gorges slightly darker, high crests sunlit)
        const hRatio = Math.max(0, Math.min(1, gridY[i] / maxPeakY));
        const steepness = Math.max(0, Math.min(1, 1 - ny));
        const gorgeAO = Math.min(0.20, gridGorge[i] * 0.0085);
        const sunFacing = Math.max(-1, Math.min(1, nx * Math.cos(sunAzimuth) + nz * Math.sin(sunAzimuth)));
        const baseAo = Math.max(
          0.74,
          Math.min(1.06, 0.93 + hRatio * 0.09 + gridRidge[i] * 0.05 - steepness * 0.14 - gorgeAO + sunFacing * 0.04),
        );
        const skirtAoBlend = Math.min(1, ir / 4.0);
        const ao = 1.0 + (baseAo - 1.0) * skirtAoBlend;
        colsOut[i * 4] = ao;
        colsOut[i * 4 + 1] = ao;
        colsOut[i * 4 + 2] = Math.min(1.06, ao * (isAlpine ? 1.015 : 1.0));
        colsOut[i * 4 + 3] = 1.0;
      }
    }

    mountainSurfaceSample = (px: number, pz: number): MountainSurfaceSample => {
      const dx = px - cx;
      const dz = pz - cz;
      const rad = Math.hypot(dx, dz);
      let ang = Math.atan2(dz, dx);
      if (ang < 0) ang += Math.PI * 2;
      const fA = (ang / (Math.PI * 2)) * angSegs;
      const ia0 = Math.floor(fA) % angSegs;
      const ia1 = (ia0 + 1) % angSegs;
      const wa = fA - Math.floor(fA);
      const rInner = rInnerArr[ia0] + (rInnerArr[ia1] - rInnerArr[ia0]) * wa;
      if (rad < rInner || rad > rOuter) {
        return { onMountain: false, y: terrainProfileAt(px, pz), ny: 1, tRad: 0 };
      }
      const uRad = Math.max(0, Math.min(1, (rad - rInner) / (rOuter - rInner)));
      const tRad = Math.pow(uRad, 1 / 1.15);
      const fR = tRad * radSegs;
      const ir0 = Math.min(radSegs - 1, Math.floor(fR));
      const ir1 = ir0 + 1;
      const wr = fR - ir0;

      const i00 = ir0 * stride + ia0;
      const i10 = ir0 * stride + (ia0 + 1);
      const i01 = ir1 * stride + ia0;
      const i11 = ir1 * stride + (ia0 + 1);

      const y0 = gridY[i00] * (1 - wa) + gridY[i10] * wa;
      const y1 = gridY[i01] * (1 - wa) + gridY[i11] * wa;
      const ny0 = norm[i00 * 3 + 1] * (1 - wa) + norm[i10 * 3 + 1] * wa;
      const ny1 = norm[i01 * 3 + 1] * (1 - wa) + norm[i11 * 3 + 1] * wa;

      return {
        onMountain: true,
        y: y0 * (1 - wr) + y1 * wr,
        ny: ny0 * (1 - wr) + ny1 * wr,
        tRad,
      };
    };

    const cordilleraMesh = new Mesh('mountainCordilleraRing', scene);
    const vd = new VertexData();
    vd.positions = pos;
    vd.normals = norm;
    vd.uvs = uvs;
    vd.colors = colsOut;
    vd.indices = indices;
    vd.applyToMesh(cordilleraMesh, false);
    cordilleraMesh.parent = worldRoot;
    cordilleraMesh.isPickable = false;
    cordilleraMesh.receiveShadows = false;
    cordilleraMesh.disableEdgesRendering();

    const cordilleraMat = new PBRMaterial('mountainCordilleraMat', scene);
    cordilleraMat.albedoColor = Color3.White();
    cordilleraMat.roughness = isAlpine ? 0.88 : 0.90;
    cordilleraMat.metallic = 0.0;
    cordilleraMat.specularIntensity = isAlpine ? 0.16 : 0.12;
    cordilleraMat.environmentIntensity = isAlpine ? 0.34 : 0.36;
    cordilleraMat.maxSimultaneousLights = 4;
    cordilleraMat.fogEnabled = false;
    cordilleraMat.backFaceCulling = true;
    new MountainTerrainSplatPlugin(cordilleraMat);
    new MountainAtmospherePlugin(cordilleraMat);
    cordilleraMesh.material = cordilleraMat;
    cordilleraMesh.alwaysSelectAsActiveMesh = true;
    freezeStaticSubtree(cordilleraMesh, { freezeMaterials: false, freezeBounds: true });

    if (USE_CC0_MOUNTAINS) {
      // Hide the old procedural ring (still used analytically for foothill exclusion/waterfall math
      // above) and render downloaded CC0 Quaternius mountain models around the horizon instead.
      cordilleraMesh.setEnabled(false);

      type Cc0MtnPlacement = {
        x: number;
        y: number;
        z: number;
        yaw: number;
        scale: number;
        heightMul: number;
        mirrored: boolean;
      };
      let mtnSeed = 0x51c0ffee;
      const mtnRand = () => {
        mtnSeed = (Math.imul(mtnSeed, 1664525) + 1013904223) >>> 0;
        return mtnSeed / 4294967296;
      };
      // Foothill toe curve computed in section 2b (rInnerArr) already clears the track, bay and
      // pit zones per angle; drive each ring placement from it so rings hug the circuit instead
      // of intersecting the road where the layout bulges (e.g. the alpine circuit).
      const rInnerAtAngle = (ang: number): number => {
        let a = ang % (Math.PI * 2);
        if (a < 0) a += Math.PI * 2;
        const f = (a / (Math.PI * 2)) * angSegs;
        const i0 = Math.floor(f) % angSegs;
        const i1 = (i0 + 1) % angSegs;
        const fr = f - Math.floor(f);
        return rInnerArr[i0] + (rInnerArr[i1] - rInnerArr[i0]) * fr;
      };
      const makeMountainRing = (
        count: number,
        offsetMin: number,
        offsetMax: number,
        scaleMin: number,
        scaleMax: number,
        angleOffset: number,
        baseMin: number,
        baseMax: number,
        tangent = false,
        yawJitter = 0.3,
      ): Cc0MtnPlacement[] => {
        const out: Cc0MtnPlacement[] = [];
        for (let i = 0; i < count; i++) {
          const ang =
            angleOffset + (i / count) * Math.PI * 2 + (mtnRand() - 0.5) * 0.3;
          const rInner = rInnerAtAngle(ang);
          const rad = rInner + offsetMin + mtnRand() * (offsetMax - offsetMin);
          const scale = scaleMin + mtnRand() * (scaleMax - scaleMin);
          // Follow the local tangent of the foothill curve (not the pure circle) so the curved
          // range hugs the circuit outline.
          const dr = (rInnerAtAngle(ang + 0.02) - rInnerAtAngle(ang - 0.02)) / (0.04 * rInner);
          const curveYaw = Math.atan(dr);
          out.push({
            x: trackCentroid.x + Math.cos(ang) * rad,
            y: baseMin + mtnRand() * (baseMax - baseMin),
            z: trackCentroid.z + Math.sin(ang) * rad,
            // Long mountain ranges follow the horizon ring (long local X axis = tangent);
            // isolated peaks keep a random yaw.
            yaw: tangent
              ? -ang - Math.PI / 2 + curveYaw + (mtnRand() - 0.5) * yawJitter * 2
              : mtnRand() * Math.PI * 2,
            scale,
            // Per-instance height variation + mirrored mesh variant to break up clone repetition.
            heightMul: 0.82 + mtnRand() * 0.36,
            mirrored: mtnRand() < 0.5,
          });
        }
        return out;
      };

      const cc0Templates: Array<{
        file: string;
        key: string;
        placements: Cc0MtnPlacement[];
      }> = [
        // "Low Poly Mountain Landscape" (mint.gg, CC0): snowy ridges extracted from the diorama
        // into a flat-shaded stone/snow GLB (public/assets/models/mint_mountain_range.glb).
        // Offsets are radial distances beyond the foothill toe (rInnerArr), roughly 30% closer
        // than the original placement while still clearing the road on every map. The front
        // ring is sparser/smaller and set back from the toe so it reads as distant peaks
        // instead of a grey wall; counts 15+13+9 = 37 instances (was 46).
        {
          file: 'mint_mountain_range.glb',
          key: 'mintMtnBack',
          placements: makeMountainRing(15, 360, 520, 2.1, 3.1, 0.1, -30, -14, true, 0.34),
        },
        {
          file: 'mint_mountain_range.glb',
          key: 'mintMtnMid',
          placements: makeMountainRing(
            13,
            230,
            340,
            1.35,
            1.95,
            Math.PI / 20 + 0.2,
            -22,
            -9,
            true,
            0.32,
          ),
        },
        {
          file: 'mint_mountain_range.glb',
          key: 'mintMtnFront',
          placements: makeMountainRing(9, 85, 150, 0.68, 0.98, 0.52, -10, -4, true, 0.3),
        },
      ];

      const cc0Mats = new Map<string, PBRMaterial>();
      const getCc0MountainMat = (kind: string): PBRMaterial => {
        let mat = cc0Mats.get(kind);
        if (!mat) {
          const hex = kind === 'snow' ? '#f7fbff' : kind === 'dirt' ? '#6b5e46' : '#5f6765';
          mat = new PBRMaterial(`cc0Mountain_${kind}`, scene);
          mat.albedoColor = Color3.FromHexString(hex).toLinearSpace();
          mat.metallic = 0;
          mat.roughness = kind === 'snow' ? 0.78 : kind === 'dirt' ? 0.95 : 0.92;
          mat.specularIntensity = kind === 'snow' ? 0.12 : 0.06;
          mat.environmentIntensity = kind === 'snow' ? 0.5 : 0.36;
          mat.maxSimultaneousLights = 4;
          mat.fogEnabled = false;
          mat.backFaceCulling = true;
          cc0Mats.set(kind, mat);
        }
        return mat;
      };

      const cc0MountainRoot = new TransformNode('cc0HorizonMountains', scene);
      cc0MountainRoot.parent = worldRoot;

      for (const tpl of cc0Templates) {
        importGlbMeshes(ASSET_MODELS_DIR, tpl.file, scene)
          .then((result) => {
            if (scene.isDisposed) return;
            const srcMeshes = result.meshes.filter(
              (m): m is Mesh =>
                m instanceof Mesh && m.getTotalVertices() > 0 && m.getTotalIndices() > 0,
            );
            type MtnBucket = { positions: number[]; normals: number[]; indices: number[] };
            const buckets = new Map<string, MtnBucket>();
            const tmp = new Vector3();
            for (const src of srcMeshes) {
              const rawMat = (src.material?.name || src.name || 'stone').toLowerCase();
              const kind = rawMat.includes('snow')
                ? 'snow'
                : rawMat.includes('dirt')
                  ? 'dirt'
                  : 'stone';
              let bucket = buckets.get(kind);
              if (!bucket) {
                bucket = { positions: [], normals: [], indices: [] };
                buckets.set(kind, bucket);
              }
              const world = src.computeWorldMatrix(true);
              const pos = src.getVerticesData(VertexBuffer.PositionKind);
              const nrm = src.getVerticesData(VertexBuffer.NormalKind);
              const idx = src.getIndices();
              if (!pos || !idx || idx.length === 0) continue;
              const baseVertex = bucket.positions.length / 3;
              for (let i = 0; i < pos.length; i += 3) {
                Vector3.TransformCoordinatesFromFloatsToRef(
                  pos[i],
                  pos[i + 1],
                  pos[i + 2],
                  world,
                  tmp,
                );
                bucket.positions.push(tmp.x, tmp.y, tmp.z);
              }
              if (nrm && nrm.length === pos.length) {
                for (let i = 0; i < nrm.length; i += 3) {
                  Vector3.TransformNormalFromFloatsToRef(
                    nrm[i],
                    nrm[i + 1],
                    nrm[i + 2],
                    world,
                    tmp,
                  );
                  tmp.normalize();
                  bucket.normals.push(tmp.x, tmp.y, tmp.z);
                }
              }
              // glTF loader mirrors handedness through the asset's root (negative determinant
              // world matrix). When merging manually we bake that transform into the vertices,
              // so triangle winding must be reversed to keep faces outward-facing.
              const worldDet = world.determinant();
              const flipWinding = worldDet < 0;
              for (let i = 0; i < idx.length; i += 3) {
                if (flipWinding) {
                  bucket.indices.push(
                    idx[i] + baseVertex,
                    idx[i + 2] + baseVertex,
                    idx[i + 1] + baseVertex,
                  );
                } else {
                  bucket.indices.push(
                    idx[i] + baseVertex,
                    idx[i + 1] + baseVertex,
                    idx[i + 2] + baseVertex,
                  );
                }
              }
            }
            // Remove the imported template meshes from the scene; geometry was merged above.
            for (const src of result.meshes) {
              if (!src.isDisposed()) src.dispose(false, true);
            }
            const buildMountainMesh = (
              kind: string,
              bucket: MtnBucket,
              placements: Cc0MtnPlacement[],
              mirrored: boolean,
              nameSuffix: string,
            ) => {
              if (placements.length === 0) return;
              const positions = mirrored
                ? bucket.positions.map((v, i) => (i % 3 === 0 ? -v : v))
                : bucket.positions;
              const indices = new Array<number>(bucket.indices.length);
              for (let i = 0; i < bucket.indices.length; i += 3) {
                if (mirrored) {
                  indices[i] = bucket.indices[i];
                  indices[i + 1] = bucket.indices[i + 2];
                  indices[i + 2] = bucket.indices[i + 1];
                } else {
                  indices[i] = bucket.indices[i];
                  indices[i + 1] = bucket.indices[i + 1];
                  indices[i + 2] = bucket.indices[i + 2];
                }
              }
              const mesh = new Mesh(`${tpl.key}_${kind}${nameSuffix}`, scene);
              mesh.parent = cc0MountainRoot;
              mesh.isPickable = false;
              mesh.receiveShadows = false;
              mesh.alwaysSelectAsActiveMesh = true;
              const vd = new VertexData();
              vd.positions = positions;
              if (bucket.normals.length === bucket.positions.length) {
                vd.normals = mirrored
                  ? bucket.normals.map((v, i) => (i % 3 === 0 ? -v : v))
                  : bucket.normals;
              } else {
                const computed: number[] = [];
                VertexData.ComputeNormals(positions, indices, computed);
                vd.normals = computed;
              }
              vd.indices = indices;
              vd.applyToMesh(mesh, false);
              mesh.material = getCc0MountainMat(kind);
              const matrices = new Float32Array(placements.length * 16);
              const m4 = new Matrix();
              const scaleVec = new Vector3(1, 1, 1);
              const posVec = new Vector3();
              const rotQ = new Quaternion();
              for (let i = 0; i < placements.length; i++) {
                const pl = placements[i];
                scaleVec.set(pl.scale, pl.scale * pl.heightMul, pl.scale);
                posVec.set(pl.x, pl.y, pl.z);
                Quaternion.RotationYawPitchRollToRef(pl.yaw, 0, 0, rotQ);
                Matrix.ComposeToRef(scaleVec, rotQ, posVec, m4);
                m4.copyToArray(matrices, i * 16);
              }
              mesh.thinInstanceSetBuffer('matrix', matrices, 16, true);
              mesh.thinInstanceRefreshBoundingInfo(true);
            };
            for (const [kind, bucket] of buckets) {
              if (bucket.positions.length === 0 || bucket.indices.length === 0) continue;
              const normalPl = tpl.placements.filter((pl) => !pl.mirrored);
              const mirroredPl = tpl.placements.filter((pl) => pl.mirrored);
              buildMountainMesh(kind, bucket, normalPl, false, '');
              buildMountainMesh(kind, bucket, mirroredPl, true, '_m');
            }
          })
          .catch((err) => {
            if (!scene.isDisposed) {
              console.error(`Failed to load CC0 mountain model ${tpl.file}:`, err);
            }
          });
      }
    }

    // 4. Scenic Finale (Coast & Alpine): Cascading gorge waterfalls + drifting orographic peak clouds
    const cascadeSectorCount = 5;
    const waterfallRibbonParts: Array<{
      pos: number[];
      norm: number[];
      uvs: number[];
      idx: number[];
      plungeX: number;
      plungeY: number;
      plungeZ: number;
    }> = [];

    for (let sec = 0; sec < (USE_CC0_MOUNTAINS ? 0 : cascadeSectorCount); sec++) {
      const iaStart = Math.floor((sec / cascadeSectorCount) * angSegs);
      const iaEnd = Math.floor(((sec + 1) / cascadeSectorCount) * angSegs);
      let bestScore = -Infinity;
      let bestIa = -1;
      let bestIr = -1;

      const irMinSearch = Math.max(4, Math.floor(radSegs * 0.14));
      const irMaxSearch = Math.min(radSegs - 2, Math.floor(radSegs * 0.46));
      for (let ia = iaStart; ia < iaEnd; ia++) {
        const ang = (ia / angSegs) * Math.PI * 2;
        const inDirX = -Math.cos(ang);
        const inDirZ = -Math.sin(ang);
        for (let ir = irMinSearch; ir <= irMaxSearch; ir++) {
          const i = ir * stride + ia;
          const y = gridY[i];
          if (y < (isAlpine ? 34 : 28)) continue;
          const wx = gridX[i];
          const wz = gridZ[i];
          if (isCoast && wx > 320 && wx < 720 && wz > -265 && wz < -18) continue;

          const nx = norm[i * 3];
          const ny = norm[i * 3 + 1];
          const nz = norm[i * 3 + 2];
          if (ny < 0.34 || ny > 0.84) continue;
          const inwardDot = nx * inDirX + nz * inDirZ;
          if (inwardDot < 0.25) continue;

          const gorgeBonus = Math.min(18, gridGorge[i]) * 1.4;
          const steepBonus = (1 - ny) * 32;
          const score = y * 0.55 + inwardDot * 26 + gorgeBonus + steepBonus;
          if (score > bestScore) {
            bestScore = score;
            bestIa = ia;
            bestIr = ir;
          }
        }
      }

      if (bestIa < 0 || bestIr < 5) continue;

      // Trace steepest descent down into the foothill valley trough
      const tracePts: Array<{ x: number; y: number; z: number; nx: number; nz: number }> = [];
      let curIa = bestIa;
      const irBotMin = Math.max(2, Math.floor(radSegs * 0.04));
      for (let ir = bestIr; ir >= irBotMin; ir--) {
        if (ir < bestIr) {
          let lowIa = curIa;
          let lowY = gridY[ir * stride + curIa];
          for (const dIa of [-1, 1]) {
            const candIa = (curIa + dIa + angSegs) % angSegs;
            const candY = gridY[ir * stride + candIa];
            if (candY < lowY) {
              lowY = candY;
              lowIa = candIa;
            }
          }
          curIa = lowIa;
        }
        const idx = ir * stride + curIa;
        const px = gridX[idx];
        const py = gridY[idx];
        const pz = gridZ[idx];
        tracePts.push({ x: px, y: py, z: pz, nx: norm[idx * 3], nz: norm[idx * 3 + 2] });
        if (tracePts.length >= 4 && py < 8.0) break;
      }

      if (tracePts.length < 4) continue;
      const topPt = tracePts[0];
      const botPt = tracePts[tracePts.length - 1];
      if (topPt.y - botPt.y < 18) continue;

      // Subdivide path smoothly so cascade drapes over rock ledges cleanly
      const smoothPts: Array<{ x: number; y: number; z: number; nx: number; nz: number }> = [];
      for (let k = 0; k < tracePts.length - 1; k++) {
        const p0 = tracePts[k];
        const p1 = tracePts[k + 1];
        smoothPts.push(p0);
        const mx = (p0.x + p1.x) * 0.5;
        const mz = (p0.z + p1.z) * 0.5;
        const ms = mountainSurfaceSample(mx, mz);
        smoothPts.push({
          x: mx,
          y: ms.onMountain ? ms.y : (p0.y + p1.y) * 0.5,
          z: mz,
          nx: (p0.nx + p1.nx) * 0.5,
          nz: (p0.nz + p1.nz) * 0.5,
        });
      }
      smoothPts.push(tracePts[tracePts.length - 1]);

      const colsAcross = 3; // 4 vertices across width -> convex water chute profile
      const wPos: number[] = [];
      const wNorm: number[] = [];
      const wUv: number[] = [];
      const wIdx: number[] = [];

      for (let row = 0; row < smoothPts.length; row++) {
        const vT = row / (smoothPts.length - 1);
        const pt = smoothPts[row];
        const prev = smoothPts[Math.max(0, row - 1)];
        const next = smoothPts[Math.min(smoothPts.length - 1, row + 1)];
        let fx = next.x - prev.x;
        let fy = next.y - prev.y;
        let fz = next.z - prev.z;
        const fLen = Math.hypot(fx, fy, fz) || 1;
        fx /= fLen;
        fy /= fLen;
        fz /= fLen;

        // Lateral tangent perpendicular to flow & world UP
        let sx = fz;
        let sz = -fx;
        const sLen = Math.hypot(sx, sz) || 1;
        sx /= sLen;
        sz /= sLen;

        // Surface outward normal (point into valley)
        let onx = fy * sz;
        let ony = fz * sx - fx * sz;
        let onz = -fy * sx;
        const oLen = Math.hypot(onx, ony, onz) || 1;
        onx /= oLen;
        ony /= oLen;
        onz /= oLen;
        if (onx * pt.nx + onz * pt.nz < 0) {
          onx = -onx;
          ony = -ony;
          onz = -onz;
          sx = -sx;
          sz = -sz;
        }

        const halfWidth = (2.6 + Math.sin(sec * 1.9) * 0.55) * (0.78 + vT * 0.72);
        for (let col = 0; col <= colsAcross; col++) {
          const uT = col / colsAcross;
          const across = (uT - 0.5) * 2; // -1..1
          const crownArch = (1 - across * across) * 0.65 + 0.35;
          const vx = pt.x + sx * across * halfWidth + onx * crownArch;
          const vy = pt.y + ony * crownArch;
          const vz = pt.z + sz * across * halfWidth + onz * crownArch;
          wPos.push(vx, vy, vz);
          wNorm.push(onx, ony, onz);
          wUv.push(uT, vT);
        }
      }

      const rStride = colsAcross + 1;
      for (let row = 0; row < smoothPts.length - 1; row++) {
        for (let col = 0; col < colsAcross; col++) {
          const a = row * rStride + col;
          const b = a + 1;
          const c = a + rStride;
          const d = c + 1;
          wIdx.push(a, b, d, a, d, c);
        }
      }

      waterfallRibbonParts.push({
        pos: wPos,
        norm: wNorm,
        uvs: wUv,
        idx: wIdx,
        plungeX: botPt.x + botPt.nx * 2.5,
        plungeY: botPt.y,
        plungeZ: botPt.z + botPt.nz * 2.5,
      });
    }

    let waterfallMat: ShaderMaterial | null = null;
    if (waterfallRibbonParts.length > 0) {
      if (!Effect.ShadersStore.mountainWaterfallVertexShader) {
        Effect.ShadersStore.mountainWaterfallVertexShader = `
          precision highp float;
          attribute vec3 position;
          attribute vec3 normal;
          attribute vec2 uv;
          uniform mat4 world;
          uniform mat4 worldViewProjection;
          varying vec3 vWorldPos;
          varying vec3 vNormalW;
          varying vec2 vUv;
          void main(void) {
            vec4 wp = world * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            vNormalW = normalize((world * vec4(normal, 0.0)).xyz);
            vUv = uv;
            gl_Position = worldViewProjection * vec4(position, 1.0);
          }
        `;
        Effect.ShadersStore.mountainWaterfallFragmentShader = `
          precision highp float;
          varying vec3 vWorldPos;
          varying vec3 vNormalW;
          varying vec2 vUv;
          uniform float uTime;
          uniform float uIsAlpine;
          uniform float uNight;
          uniform vec3 uCamPos;
          uniform vec3 uSunDir;
          uniform vec3 uMistBaseLin;
          uniform vec3 uMistSunLin;
          uniform vec3 uHorizonLin;

          float wfHash(vec2 p) {
            vec3 p3 = fract(vec3(p.xyx) * 0.1031);
            p3 += dot(p3, p3.yzx + 33.33);
            return fract((p3.x + p3.y) * p3.z);
          }

          float wfNoise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            vec2 u = f * f * (3.0 - 2.0 * f);
            return mix(
              mix(wfHash(i), wfHash(i + vec2(1.0, 0.0)), u.x),
              mix(wfHash(i + vec2(0.0, 1.0)), wfHash(i + vec2(1.0, 1.0)), u.x),
              u.y
            );
          }

          void main(void) {
            // Smooth feathering on ribbon edges & top/bottom ends so cascade blends cleanly into rock & mist
            float edgeX = smoothstep(0.0, 0.24, vUv.x) * (1.0 - smoothstep(0.76, 1.0, vUv.x));
            float edgeY = smoothstep(0.0, 0.09, vUv.y) * (1.0 - smoothstep(0.84, 1.0, vUv.y));
            float fallSpeed = 1.0 + vUv.y * 0.65;
            vec2 uvFast = vec2(vUv.x * 7.5, vUv.y * 14.0 - uTime * 2.1 * fallSpeed);
            vec2 uvFine = vec2(vUv.x * 16.0 + 1.7, vUv.y * 26.0 - uTime * 3.3 * fallSpeed);
            float streakA = wfNoise(uvFast);
            float streakB = wfNoise(uvFine);
            float streak = streakA * 0.62 + streakB * 0.38;

            float steep = clamp(1.0 - abs(vNormalW.y), 0.0, 1.0);
            float plungeBoil = smoothstep(0.68, 0.94, vUv.y);
            float foam = clamp(smoothstep(0.32, 0.78, streak + steep * 0.24 + plungeBoil * 0.36), 0.0, 1.0);

            vec3 waterBase = uIsAlpine > 0.5
              ? vec3(0.32, 0.58, 0.78)
              : vec3(0.18, 0.48, 0.52);
            vec3 foamBase = uIsAlpine > 0.5
              ? vec3(0.92, 0.97, 1.0)
              : vec3(0.88, 0.95, 0.96);

            float sunDiff = max(dot(normalize(vNormalW), uSunDir), 0.0);
            vec3 sunLight = mix(uMistBaseLin * 0.95, uMistSunLin * 1.15 + vec3(0.55), sunDiff * (1.0 - uNight * 0.78));
            vec3 cascadeCol = mix(waterBase, foamBase, foam * 0.85) * (0.42 + 0.58 * sunLight);

            float dist = length(vWorldPos - uCamPos);
            float hazeT = smoothstep(420.0, 1450.0, dist) * 0.52;
            cascadeCol = mix(cascadeCol, uHorizonLin, hazeT);

            float alpha = clamp(edgeX * edgeY * (0.46 + foam * 0.48), 0.0, 0.92);
            if (alpha < 0.02) discard;
            gl_FragColor = vec4(cascadeCol, alpha);
          }
        `;
      }

      const mergedPos: number[] = [];
      const mergedNorm: number[] = [];
      const mergedUv: number[] = [];
      const mergedIdx: number[] = [];
      let vCursor = 0;

      for (let p = 0; p < waterfallRibbonParts.length; p++) {
        const part = waterfallRibbonParts[p];
        mergedPos.push(...part.pos);
        mergedNorm.push(...part.norm);
        mergedUv.push(...part.uvs);
        for (let k = 0; k < part.idx.length; k++) {
          mergedIdx.push(part.idx[k] + vCursor);
        }
        vCursor += part.pos.length / 3;
      }

      const waterfallMesh = new Mesh('mountainWaterfalls', scene);
      const wVd = new VertexData();
      wVd.positions = mergedPos;
      wVd.normals = mergedNorm;
      wVd.uvs = mergedUv;
      wVd.indices = mergedIdx;
      wVd.applyToMesh(waterfallMesh, false);
      waterfallMesh.parent = worldRoot;
      waterfallMesh.isPickable = false;
      waterfallMesh.receiveShadows = false;
      waterfallMesh.alwaysSelectAsActiveMesh = true;

      waterfallMat = new ShaderMaterial(
        'mountainWaterfallMat',
        scene,
        { vertex: 'mountainWaterfall', fragment: 'mountainWaterfall' },
        {
          attributes: ['position', 'normal', 'uv'],
          uniforms: [
            'world',
            'worldViewProjection',
            'uTime',
            'uIsAlpine',
            'uNight',
            'uCamPos',
            'uSunDir',
            'uMistBaseLin',
            'uMistSunLin',
            'uHorizonLin',
          ],
          needAlphaBlending: true,
        },
      );
      waterfallMat.setFloat('uTime', 0);
      waterfallMat.setFloat('uIsAlpine', isAlpine ? 1.0 : 0.0);
      waterfallMat.setFloat('uNight', 0.0);
      waterfallMat.setVector3('uCamPos', mountainAtmosState.camPos);
      waterfallMat.setVector3('uSunDir', SUN_DIR);
      waterfallMat.setVector3('uMistBaseLin', new Vector3(0.35, 0.45, 0.58));
      waterfallMat.setVector3('uMistSunLin', new Vector3(0.55, 0.65, 0.78));
      waterfallMat.setVector3('uHorizonLin', new Vector3(0.42, 0.56, 0.72));
      waterfallMat.backFaceCulling = false;
      waterfallMat.disableDepthWrite = true;
      waterfallMesh.material = waterfallMat;
      freezeStaticSubtree(waterfallMesh, { freezeMaterials: false, freezeBounds: true });

      // Plunge-pool spray mist clouds at the base of each waterfall
      const plungeParts: Mesh[] = [];
      for (let p = 0; p < waterfallRibbonParts.length; p++) {
        const part = waterfallRibbonParts[p];
        for (let lobe = 0; lobe < 2; lobe++) {
          const puff = MeshBuilder.CreateIcoSphere(
            `wfMist_${p}_${lobe}`,
            { radius: 1, subdivisions: 1 },
            scene,
          );
          puff.scaling.set(7.5 + lobe * 3.0, 3.2 + lobe * 1.4, 7.5 + lobe * 3.0);
          puff.position.set(
            part.plungeX + (lobe - 0.5) * 3.6,
            part.plungeY + 1.6 + lobe * 1.2,
            part.plungeZ + (lobe - 0.5) * 2.8,
          );
          plungeParts.push(puff);
        }
      }
      const plungeMistMesh = Mesh.MergeMeshes(plungeParts, true, true, undefined, false, false);
      if (plungeMistMesh) {
        plungeMistMesh.name = 'mountainWaterfallPlungeMist';
        plungeMistMesh.parent = worldRoot;
        plungeMistMesh.isPickable = false;
        plungeMistMesh.receiveShadows = false;
        plungeMistMesh.alwaysSelectAsActiveMesh = true;
        const plungeMat = new StandardMaterial('mountainWaterfallMistMat', scene);
        plungeMat.diffuseColor = Color3.FromHexString('#e4f2f8');
        plungeMat.emissiveColor = Color3.FromHexString('#89a8ba');
        plungeMat.specularColor = Color3.Black();
        plungeMat.fogEnabled = false;
        plungeMat.disableDepthWrite = true;
        plungeMat.alpha = isAlpine ? 0.24 : 0.20;
        plungeMistMesh.material = plungeMat;
        freezeStaticSubtree(plungeMistMesh, { freezeMaterials: false, freezeBounds: true });
        dynamicSceneryUpdaters.push((_dt, elapsed) => {
          plungeMat.alpha = (isAlpine ? 0.24 : 0.20) * (0.86 + 0.14 * Math.sin(elapsed * 1.6));
        });
      }

      const activeWaterfallMat = waterfallMat;
      dynamicSceneryUpdaters.push((_dt, elapsed) => {
        activeWaterfallMat.setFloat('uTime', elapsed);
        activeWaterfallMat.setVector3('uCamPos', mountainAtmosState.camPos);
        activeWaterfallMat.setFloat('uNight', mountainAtmosState.nightFactor);
        activeWaterfallMat.setVector3(
          'uSunDir',
          new Vector3(mountainAtmosState.sunX, mountainAtmosState.sunY, mountainAtmosState.sunZ),
        );
        activeWaterfallMat.setVector3(
          'uMistBaseLin',
          new Vector3(mountainAtmosState.mistBaseR, mountainAtmosState.mistBaseG, mountainAtmosState.mistBaseB),
        );
        activeWaterfallMat.setVector3(
          'uMistSunLin',
          new Vector3(mountainAtmosState.mistSunR, mountainAtmosState.mistSunG, mountainAtmosState.mistSunB),
        );
        activeWaterfallMat.setVector3(
          'uHorizonLin',
          new Vector3(mountainAtmosState.horizonR, mountainAtmosState.horizonG, mountainAtmosState.horizonB),
        );
      });
    }

    // Nuvens orográficas flutuando sobre os picos removidas: pareciam rochas flutuando no céu,
    // principalmente à noite (pedido do usuário). O céu mantém apenas o deck de nuvens altas.
  } else {
    buildDesertHorizonMesas({
      scene,
      worldRoot,
      isMobile,
      distToRoadExact,
      roadSamples,
      maxAniso,
      onFootprint: (fp) => mountainFootprints.push(fp),
    });
  }

  // 2c. Valley mist belts removidos: sem neblina entre as montanhas (pedido do usuário).
  const hazeLayerSpecs: Array<{
    name: string;
    radius: number;
    height: number;
    y: number;
    alpha: number;
    warmBias: number;
    phase: number;
  }> = [];
  const hazeMats: ShaderMaterial[] = [];
  for (let i = 0; i < hazeLayerSpecs.length; i++) {
    const spec = hazeLayerSpecs[i];
    const hazeCyl = MeshBuilder.CreateCylinder(
      spec.name,
      {
        height: spec.height,
        diameter: spec.radius * 2,
        tessellation: isMobile ? 48 : 64,
        cap: Mesh.NO_CAP,
        sideOrientation: Mesh.DOUBLESIDE,
      },
      scene,
    );
    hazeCyl.parent = worldRoot;
    hazeCyl.position.set(trackCentroid.x, spec.y, trackCentroid.z);
    hazeCyl.isPickable = false;
    hazeCyl.alwaysSelectAsActiveMesh = true;
    const hazeMat = createValleyHazeMaterial(scene, `${spec.name}Mat`, spec.alpha, spec.warmBias, spec.phase);
    hazeCyl.material = hazeMat;
    hazeMats.push(hazeMat);
    freezeStaticSubtree(hazeCyl, { freezeMaterials: false, freezeBounds: true });
  }

  // 3. Stylized Low-Poly Flat-Shaded Water with Faceted Wave Geometry & Caustic Sparkle
  //    coast: the coastal bay channel under the arch bridge — desert: the infield oasis lake
  const alpineIceTextures = isAlpine ? createFrozenLakeTextures(scene, maxAniso) : null;
  const alpineDummyWater = isAlpine ? createDummyAlpineWaterTextures(scene) : null;
  const waterTex: Texture = alpineDummyWater ? alpineDummyWater.waterTex : createPbrWaterTexture(scene, maxAniso);
  const waterBumpTex: Texture = alpineDummyWater ? alpineDummyWater.waterBumpTex : createPbrWaterNormalTexture(scene, maxAniso);
  const waterCols = isAlpine ? (isMobile ? 14 : 20) : isDesert ? (isMobile ? 17 : 26) : isMobile ? 28 : 42;
  const waterRows = isAlpine ? (isMobile ? 10 : 14) : isDesert ? (isMobile ? 12 : 17) : isMobile ? 18 : 26;
  const waterW = isDesert || isAlpine ? waterArea.width : 380;
  const waterD = isDesert || isAlpine ? waterArea.depth : 225;
  const wPos: number[] = [];
  const wUvs: number[] = [];
  const wIdx: number[] = [];

  for (let iz = 0; iz <= waterRows; iz++) {
    const vz = iz / waterRows;
    for (let ix = 0; ix <= waterCols; ix++) {
      const ux = ix / waterCols;
      const isBorder = ix === 0 || ix === waterCols || iz === 0 || iz === waterRows;
      const jx = isBorder ? 0 : (Math.sin(ix * 19.3 + iz * 47.1) * 0.32 * waterW) / waterCols;
      const jz = isBorder ? 0 : (Math.cos(ix * 31.7 + iz * 13.9) * 0.32 * waterD) / waterRows;
      const wx = (ux - 0.5) * waterW + jx;
      const wz = (vz - 0.5) * waterD + jz;
      const wy = isAlpine
        ? isBorder
          ? 0
          : Math.sin(wx * 0.1 + wz * 0.07) * 0.03 + Math.cos(wx * 0.17 - wz * 0.12) * 0.022
        : isBorder
          ? 0
          : Math.sin(wx * 0.14 + wz * 0.09) * 0.075 + Math.cos(wx * 0.23 - wz * 0.17) * 0.055;
      wPos.push(wx, wy, wz);
      wUvs.push(ux, vz);
    }
  }
  const wStride = waterCols + 1;
  for (let iz = 0; iz < waterRows; iz++) {
    for (let ix = 0; ix < waterCols; ix++) {
      const a = iz * wStride + ix;
      const b = a + 1;
      const c = a + wStride;
      const d = c + 1;
      if ((ix + iz) % 2 === 0) {
        wIdx.push(a, b, d, a, d, c);
      } else {
        wIdx.push(a, b, c, b, d, c);
      }
    }
  }
  const wNormals: number[] = [];
  VertexData.ComputeNormals(wPos, wIdx, wNormals, { useRightHandedSystem: false });
  const waterMesh = new Mesh('waterMesh', scene);
  const wVd = new VertexData();
  wVd.positions = wPos;
  wVd.normals = wNormals;
  wVd.uvs = wUvs;
  wVd.indices = wIdx;
  wVd.applyToMesh(waterMesh, false);
  waterMesh.convertToFlatShadedMesh();
  waterMesh.disableEdgesRendering();

  waterMesh.parent = worldRoot;
  waterMesh.position.set(
    isDesert || isAlpine ? waterArea.x : 520,
    WATER_LEVEL,
    isDesert || isAlpine ? waterArea.z : -140,
  );
  const waterMat = new PBRMaterial('waterMat', scene);
  waterMat.wireframe = false;
  waterMat.albedoTexture = alpineIceTextures ? createPbrFrozenIceTexture(scene, maxAniso) : waterTex;
  waterMat.bumpTexture = alpineIceTextures ? createPbrFrozenIceNormalTexture(scene, maxAniso) : waterBumpTex;
  waterMat.bumpTexture.level = isAlpine ? 0.42 : 0.55;
  waterMat.invertNormalMapX = false;
  waterMat.invertNormalMapY = false;
  waterMat.albedoColor = Color3.FromHexString(
    isAlpine ? '#cfe4f2' : isDesert ? '#4b8577' : '#7eb4cc',
  ).toLinearSpace();
  waterMat.roughness = isAlpine ? 0.16 : 0.18;
  waterMat.metallic = isAlpine ? 0.08 : 0.10;
  waterMat.specularIntensity = isAlpine ? 0.85 : 0.76;
  waterMat.environmentIntensity = isAlpine ? 0.52 : 0.42;
  if (isAlpine) {
    // glossy wind-polished ice: thin clear-coat sheen instead of animated water
    waterMat.clearCoat.isEnabled = true;
    waterMat.clearCoat.intensity = 0.55;
    waterMat.clearCoat.roughness = 0.16;
  }
  waterMesh.material = waterMat;
  waterMesh.receiveShadows = false;

  // 4. Paved Pit Plaza Pad on the Garage Side (x = -33 to -9, never crossing under east track/gravel)
  const plaza = MeshBuilder.CreateGround('plazaPad', { width: 24, height: 72, subdivisions: 1 }, scene);
  plaza.parent = worldRoot;
  plaza.position.set(-21, 0.025, 2);
  const plazaMat = new PBRMaterial('plazaMat', scene);
  plazaMat.albedoTexture = createPlazaTexture(scene, maxAniso);
  plazaMat.roughness = 0.86;
  plazaMat.metallic = 0.0;
  plazaMat.specularIntensity = 0.25;
  plazaMat.environmentIntensity = 0.62;
  plazaMat.maxSimultaneousLights = 4;
  plazaMat.zOffset = 0;
  plazaMat.zOffsetUnits = -1;
  plaza.material = plazaMat;
  plaza.receiveShadows = true;

  // 5. High-Resolution ~3.7 km Asphalt Highway Ribbon + 3D Ribbed Curbs + Gravel Shoulders
  const segments = isMobile ? 700 : 840;
  const pts = getSpacedCurvePoints(segments);
  const totalLen = getCircuitLength();

  interface CurbEdgePoint {
    inX: number;
    inY: number;
    inZ: number;
    outX: number;
    outY: number;
    outZ: number;
  }

  const curbFlags: boolean[] = new Array(segments).fill(false);
  const leftCurbEdges: CurbEdgePoint[] = new Array(segments);
  const rightCurbEdges: CurbEdgePoint[] = new Array(segments);

  // Smooth local ribbon tangents so tight hairpins never pinch or fold inner road/curb edges
  const smoothedTans: Array<{ tx: number; tz: number }> = new Array(segments);
  for (let i = 0; i < segments; i++) {
    let sx = 0;
    let sz = 0;
    for (let k = -4; k <= 4; k++) {
      const w = 5 - Math.abs(k);
      const pA = pts[(i + k - 1 + segments) % segments];
      const pB = pts[(i + k + 1 + segments) % segments];
      const dx = pB.x - pA.x;
      const dz = pB.z - pA.z;
      const len = Math.max(1e-5, Math.hypot(dx, dz));
      sx += (dx / len) * w;
      sz += (dz / len) * w;
    }
    const len = Math.max(1e-5, Math.hypot(sx, sz));
    smoothedTans[i] = { tx: sx / len, tz: sz / len };
  }

  const roadPositions: number[] = [];
  const roadUvs: number[] = [];
  const roadIndices: number[] = [];

  const gravelPositions: number[] = [];
  const gravelUvs: number[] = [];
  const gravelIndices: number[] = [];

  const vergePositions: number[] = [];
  const vergeUvs: number[] = [];
  const vergeIndices: number[] = [];
  const edgeBlendPositions: number[] = [];
  const edgeBlendUvs: number[] = [];
  const edgeBlendIndices: number[] = [];
  const seamPositions: number[] = [];
  const seamUvs: number[] = [];
  const seamIndices: number[] = [];

  const halfW = ROAD_WIDTH * 0.5;
  const curbW = 1.08 * 1.2; // zebra 20% mais larga (1.296 m)
  const gravelW = 2.2;
  const vergeW = 3.4;
  const edgeBlendW = isDesert ? 1.45 : isAlpine ? 1.35 : 1.15;
  const seamHalfW = 0.95;
  let accumDist = 0;

  for (let i = 0; i <= segments; i++) {
    const idx = i % segments;
    const curr = pts[idx];
    const prev = pts[(i - 1 + segments) % segments];
    if (i > 0) accumDist += Math.hypot(curr.x - prev.x, curr.z - prev.z);

    const { tx: tanX, tz: tanZ } = smoothedTans[idx];
    const rxDir = -tanZ;
    const rzDir = tanX;

    const lx = curr.x - rxDir * halfW;
    const lz = curr.z - rzDir * halfW;
    const rx = curr.x + rxDir * halfW;
    const rz = curr.z + rzDir * halfW;

    const ly = groundHeightAt(lx, lz) + 0.035;
    const ry = groundHeightAt(rx, rz) + 0.035;

    roadPositions.push(lx, ly, lz, rx, ry, rz);
    const vCoord = (accumDist / totalLen) * 260;
    roadUvs.push(0, vCoord, 1, vCoord);

    const olx = curr.x - rxDir * (halfW + curbW);
    const olz = curr.z - rzDir * (halfW + curbW);
    const orx = curr.x + rxDir * (halfW + curbW);
    const orz = curr.z + rzDir * (halfW + curbW);

    if (i < segments) {
      const wpIdx = Math.floor((i / segments) * TRACK_WAYPOINTS.length) % TRACK_WAYPOINTS.length;
      const curvature = TRACK_WAYPOINTS[wpIdx].curvature;
      const isApex = !isBridgeCorridor(curr.x, curr.z) && (curvature > 0.0014 || (curr.z > -32 && curr.z < 65));
      curbFlags[i] = isApex;

      const ilx = curr.x - rxDir * (halfW + 0.015);
      const ilz = curr.z - rzDir * (halfW + 0.015);
      const irx = curr.x + rxDir * (halfW + 0.015);
      const irz = curr.z + rzDir * (halfW + 0.015);

      leftCurbEdges[i] = {
        inX: ilx,
        inY: groundHeightAt(ilx, ilz) + 0.036,
        inZ: ilz,
        outX: olx,
        outY: groundHeightAt(olx, olz) + 0.012,
        outZ: olz,
      };
      rightCurbEdges[i] = {
        inX: irx,
        inY: groundHeightAt(irx, irz) + 0.036,
        inZ: irz,
        outX: orx,
        outY: groundHeightAt(orx, orz) + 0.012,
        outZ: orz,
      };
    }

    // Grass runoff strip starting flush at the asphalt edge (tucks cleanly beneath raised curbs)
    const gilx = curr.x - rxDir * (halfW + 0.015);
    const gilz = curr.z - rzDir * (halfW + 0.015);
    const girx = curr.x + rxDir * (halfW + 0.015);
    const girz = curr.z + rzDir * (halfW + 0.015);
    const glx = curr.x - rxDir * (halfW + curbW + gravelW);
    const glz = curr.z - rzDir * (halfW + curbW + gravelW);
    const grx = curr.x + rxDir * (halfW + curbW + gravelW);
    const grz = curr.z + rzDir * (halfW + curbW + gravelW);

    gravelPositions.push(
      gilx, groundHeightAt(gilx, gilz) + 0.012, gilz,
      glx, groundHeightAt(glx, glz) + 0.008, glz,
      girx, groundHeightAt(girx, girz) + 0.012, girz,
      grx, groundHeightAt(grx, grz) + 0.008, grz,
    );
    // World-space UVs (identical mapping to terrainMesh) so the low-poly grass facets run
    // seamlessly from the runoff strip into the verge and the open terrain.
    gravelUvs.push(
      (gilx - (165 - terrainW * 0.5)) / terrainW, (gilz - (45 - terrainD * 0.5)) / terrainD,
      (glx - (165 - terrainW * 0.5)) / terrainW, (glz - (45 - terrainD * 0.5)) / terrainD,
      (girx - (165 - terrainW * 0.5)) / terrainW, (girz - (45 - terrainD * 0.5)) / terrainD,
      (grx - (165 - terrainW * 0.5)) / terrainW, (grz - (45 - terrainD * 0.5)) / terrainD,
    );

    // Soft Roadside Verge Ribbon (seamlessly blends roadside grass into surrounding terrain)
    const vlx = curr.x - rxDir * (halfW + curbW + gravelW + vergeW);
    const vlz = curr.z - rzDir * (halfW + curbW + gravelW + vergeW);
    const vrx = curr.x + rxDir * (halfW + curbW + gravelW + vergeW);
    const vrz = curr.z + rzDir * (halfW + curbW + gravelW + vergeW);

    vergePositions.push(
      glx, groundHeightAt(glx, glz) + 0.007, glz,
      vlx, terrainBedHeightAt(vlx, vlz) + 0.002, vlz,
      grx, groundHeightAt(grx, grz) + 0.007, grz,
      vrx, terrainBedHeightAt(vrx, vrz) + 0.002, vrz,
    );
    vergeUvs.push(
      (glx - (165 - terrainW * 0.5)) / terrainW, (glz - (45 - terrainD * 0.5)) / terrainD,
      (vlx - (165 - terrainW * 0.5)) / terrainW, (vlz - (45 - terrainD * 0.5)) / terrainD,
      (grx - (165 - terrainW * 0.5)) / terrainW, (grz - (45 - terrainD * 0.5)) / terrainD,
      (vrx - (165 - terrainW * 0.5)) / terrainW, (vrz - (45 - terrainD * 0.5)) / terrainD,
    );

    // Organic asphalt-edge transition ribbons (dust/sand/slush creeping inward onto tarmac)
    const eblxIn = curr.x - rxDir * (halfW - edgeBlendW);
    const eblzIn = curr.z - rzDir * (halfW - edgeBlendW);
    const ebrxIn = curr.x + rxDir * (halfW - edgeBlendW);
    const ebrzIn = curr.z + rzDir * (halfW - edgeBlendW);
    const edgeV = (accumDist / 16.0);
    edgeBlendPositions.push(
      lx, ly + 0.0025, lz,
      eblxIn, groundHeightAt(eblxIn, eblzIn) + 0.0375, eblzIn,
      rx, ry + 0.0025, rz,
      ebrxIn, groundHeightAt(ebrxIn, ebrzIn) + 0.0375, ebrzIn,
    );
    edgeBlendUvs.push(
      0, edgeV,
      1, edgeV,
      0, edgeV,
      1, edgeV,
    );

    if (isCoast) {
      const sBase = halfW + curbW + gravelW;
      const slOutX = curr.x - rxDir * (sBase + seamHalfW);
      const slOutZ = curr.z - rzDir * (sBase + seamHalfW);
      const slInX = curr.x - rxDir * (sBase - seamHalfW);
      const slInZ = curr.z - rzDir * (sBase - seamHalfW);
      const srOutX = curr.x + rxDir * (sBase + seamHalfW);
      const srOutZ = curr.z + rzDir * (sBase + seamHalfW);
      const srInX = curr.x + rxDir * (sBase - seamHalfW);
      const srInZ = curr.z + rzDir * (sBase - seamHalfW);
      seamPositions.push(
        slInX, groundHeightAt(slInX, slInZ) + 0.0115, slInZ,
        slOutX, groundHeightAt(slOutX, slOutZ) + 0.0115, slOutZ,
        srInX, groundHeightAt(srInX, srInZ) + 0.0115, srInZ,
        srOutX, groundHeightAt(srOutX, srOutZ) + 0.0115, srOutZ,
      );
      seamUvs.push(
        0, edgeV,
        1, edgeV,
        0, edgeV,
        1, edgeV,
      );
    }

    if (i < segments) {
      // Road Indices
      const b = i * 2;
      roadIndices.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);

      // On the arch bridge the slab/deck meshes themselves cover the shoulders — skip the
      // gravel/verge ribbons there so they never drop down to the sea bed as green skirts.
      const nextPt = pts[(i + 1) % segments];
      const onBridgeSeg = isBridgeCorridor(curr.x, curr.z) || isBridgeCorridor(nextPt.x, nextPt.z);
      if (!onBridgeSeg) {
        // Road-edge transition decals (kept off bridge deck to avoid clipping slabs)
        const eb = i * 4;
        edgeBlendIndices.push(
          eb, eb + 1, eb + 4, eb + 1, eb + 5, eb + 4,
          eb + 2, eb + 6, eb + 3, eb + 3, eb + 6, eb + 7,
        );

        if (isCoast) {
          seamIndices.push(
            eb, eb + 1, eb + 4, eb + 1, eb + 5, eb + 4,
            eb + 2, eb + 6, eb + 3, eb + 3, eb + 6, eb + 7,
          );
        }

        // Gravel Indices (both left and right strips wound clockwise from above for +Y normals)
        const gb = i * 4;
        gravelIndices.push(
          gb, gb + 1, gb + 4, gb + 1, gb + 5, gb + 4,
          gb + 2, gb + 6, gb + 3, gb + 3, gb + 6, gb + 7,
        );

        // Verge Indices (both left and right strips wound clockwise from above for +Y normals)
        const vb = i * 4;
        vergeIndices.push(
          vb, vb + 1, vb + 4, vb + 1, vb + 5, vb + 4,
          vb + 2, vb + 6, vb + 3, vb + 3, vb + 6, vb + 7,
        );
      }
    }
  }

  // Road mesh & material
  const roadMesh = new Mesh('roadRibbon', scene);
  roadMesh.parent = worldRoot;
  const roadNormals: number[] = [];
  VertexData.ComputeNormals(roadPositions, roadIndices, roadNormals, { useRightHandedSystem: false });
  const roadVd = new VertexData();
  roadVd.positions = roadPositions;
  roadVd.normals = roadNormals;
  roadVd.uvs = roadUvs;
  roadVd.indices = roadIndices;
  roadVd.applyToMesh(roadMesh, false);
  roadMesh.disableEdgesRendering();

  const roadMat = new PBRMaterial('roadMat', scene);
  roadMat.wireframe = false;
  roadMat.albedoTexture = createLowPolyAsphaltTexture(scene, maxAniso, isMobile || isSoftwareGl);
  roadMat.bumpTexture = createAsphaltNormalTexture(scene, maxAniso);
  const hwRoadAniso = Math.max(maxAniso, Math.min(16, scene.getEngine().getCaps?.().maxAnisotropy ?? maxAniso));
  if (roadMat.bumpTexture) roadMat.bumpTexture.anisotropicFilteringLevel = hwRoadAniso;
  roadMat.invertNormalMapX = false;
  roadMat.invertNormalMapY = false;
  roadMat.albedoColor = Color3.White();
  roadMat.roughness = 0.80;
  roadMat.metallic = 0.0;
  roadMat.environmentIntensity = 0.42;
  roadMat.specularIntensity = 0.30;
  roadMat.enableSpecularAntiAliasing = true;
  roadMat.clearCoat.isEnabled = false;
  roadMat.maxSimultaneousLights = 4;
  roadMat.backFaceCulling = false;
  roadMat.zOffset = 0;
  roadMat.zOffsetUnits = -2;
  roadMesh.material = roadMat;
  roadMesh.receiveShadows = true;

  // 5a-0. Organic alpha-masked road-edge transition decals (between asphalt zOffsetUnits=-2 and markings zOffsetUnits=-4)
  if (edgeBlendIndices.length > 0) {
    const edgeBlendMesh = new Mesh('roadEdgeBlendRibbon', scene);
    edgeBlendMesh.parent = worldRoot;
    const ebNormals: number[] = [];
    VertexData.ComputeNormals(edgeBlendPositions, edgeBlendIndices, ebNormals, { useRightHandedSystem: false });
    const ebVd = new VertexData();
    ebVd.positions = edgeBlendPositions;
    ebVd.normals = ebNormals;
    ebVd.uvs = edgeBlendUvs;
    ebVd.indices = edgeBlendIndices;
    ebVd.applyToMesh(edgeBlendMesh, false);
    edgeBlendMesh.disableEdgesRendering();
    edgeBlendMesh.isPickable = false;

    const edgeBlendMat = new PBRMaterial('roadEdgeBlendMat', scene);
    edgeBlendMat.albedoColor = Color3.White();
    edgeBlendMat.albedoTexture = createRoadEdgeBlendTexture(
      scene,
      maxAniso,
      isDesert ? 'desert' : isAlpine ? 'alpine' : 'coast',
    );
    edgeBlendMat.opacityTexture = null;
    edgeBlendMat.useAlphaFromAlbedoTexture = true;
    edgeBlendMat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
    edgeBlendMat.disableDepthWrite = true;
    edgeBlendMat.needDepthPrePass = false;
    edgeBlendMat.roughness = 0.96;
    edgeBlendMat.metallic = 0.0;
    edgeBlendMat.specularIntensity = 0.08;
    edgeBlendMat.environmentIntensity = 0.35;
    edgeBlendMat.enableSpecularAntiAliasing = true;
    edgeBlendMat.backFaceCulling = true;
    edgeBlendMat.maxSimultaneousLights = 4;
    edgeBlendMat.zOffset = 0;
    edgeBlendMat.zOffsetUnits = -3;
    edgeBlendMesh.material = edgeBlendMat;
    edgeBlendMesh.receiveShadows = true;
  }

  // 5a. Crisp 3D road-marking geometry (solid edge lines + dashed center line)
  // Rendered as solid PBR ribbons instead of baked into mipmapped asphalt pixels so
  // the white stripes stay razor-sharp at every viewing distance and grazing angle.
  const linePositions: number[] = [];
  const lineIndices: number[] = [];
  const lineYOffset = 0.0045; // sits strictly flush above roadRibbon with zOffsetUnits=-4

  const sampleRoadEdgeAt = (segIdx: number) => {
    const b = segIdx * 3 * 2;
    return {
      lx: roadPositions[b],
      ly: roadPositions[b + 1],
      lz: roadPositions[b + 2],
      rx: roadPositions[b + 3],
      ry: roadPositions[b + 4],
      rz: roadPositions[b + 5],
    };
  };

  const pushStripeQuad = (
    aLx: number, aLy: number, aLz: number, aRx: number, aRy: number, aRz: number,
    bLx: number, bLy: number, bLz: number, bRx: number, bRy: number, bRz: number,
    u0: number, u1: number,
  ) => {
    const v0x = aLx + (aRx - aLx) * u0;
    const v0y = aLy + (aRy - aLy) * u0 + lineYOffset;
    const v0z = aLz + (aRz - aLz) * u0;
    const v1x = aLx + (aRx - aLx) * u1;
    const v1y = aLy + (aRy - aLy) * u1 + lineYOffset;
    const v1z = aLz + (aRz - aLz) * u1;
    const v2x = bLx + (bRx - bLx) * u0;
    const v2y = bLy + (bRy - bLy) * u0 + lineYOffset;
    const v2z = bLz + (bRz - bLz) * u0;
    const v3x = bLx + (bRx - bLx) * u1;
    const v3y = bLy + (bRy - bLy) * u1 + lineYOffset;
    const v3z = bLz + (bRz - bLz) * u1;
    const base = linePositions.length / 3;
    linePositions.push(
      v0x, v0y, v0z,
      v1x, v1y, v1z,
      v2x, v2y, v2z,
      v3x, v3y, v3z,
    );
    lineIndices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
  };

  // Continuous left & right edge lines
  for (let i = 0; i < segments; i++) {
    const a = sampleRoadEdgeAt(i);
    const b = sampleRoadEdgeAt(i + 1);
    pushStripeQuad(a.lx, a.ly, a.lz, a.rx, a.ry, a.rz, b.lx, b.ly, b.lz, b.rx, b.ry, b.rz, 0.022, 0.037);
    pushStripeQuad(a.lx, a.ly, a.lz, a.rx, a.ry, a.rz, b.lx, b.ly, b.lz, b.rx, b.ry, b.rz, 0.963, 0.978);
  }

  // Exact arc-length subdivided center dashes (2 dashes per former tile length)
  const dashPeriod = (totalLen / 260) * 0.5;
  const dashLen = dashPeriod * 0.5;
  let lineDist = 0;
  for (let i = 0; i < segments; i++) {
    const curr = pts[i];
    const next = pts[(i + 1) % segments];
    const segLen = Math.hypot(next.x - curr.x, next.z - curr.z);
    if (segLen < 1e-4) continue;
    const a = sampleRoadEdgeAt(i);
    const b = sampleRoadEdgeAt(i + 1);

    const sStart = lineDist;
    const sEnd = lineDist + segLen;
    const firstK = Math.floor(sStart / dashPeriod);
    const lastK = Math.floor(sEnd / dashPeriod);
    for (let k = firstK; k <= lastK; k++) {
      const d0 = Math.max(sStart, k * dashPeriod);
      const d1 = Math.min(sEnd, k * dashPeriod + dashLen);
      if (d1 - d0 < 0.02) continue;
      const t0 = (d0 - sStart) / segLen;
      const t1 = (d1 - sStart) / segLen;
      const s0Lx = a.lx + (b.lx - a.lx) * t0;
      const s0Ly = a.ly + (b.ly - a.ly) * t0;
      const s0Lz = a.lz + (b.lz - a.lz) * t0;
      const s0Rx = a.rx + (b.rx - a.rx) * t0;
      const s0Ry = a.ry + (b.ry - a.ry) * t0;
      const s0Rz = a.rz + (b.rz - a.rz) * t0;
      const s1Lx = a.lx + (b.lx - a.lx) * t1;
      const s1Ly = a.ly + (b.ly - a.ly) * t1;
      const s1Lz = a.lz + (b.lz - a.lz) * t1;
      const s1Rx = a.rx + (b.rx - a.rx) * t1;
      const s1Ry = a.ry + (b.ry - a.ry) * t1;
      const s1Rz = a.rz + (b.rz - a.rz) * t1;
      pushStripeQuad(
        s0Lx, s0Ly, s0Lz, s0Rx, s0Ry, s0Rz,
        s1Lx, s1Ly, s1Lz, s1Rx, s1Ry, s1Rz,
        0.4925, 0.5075,
      );
    }
    lineDist = sEnd;
  }

  const roadLinesMesh = new Mesh('roadLines', scene);
  roadLinesMesh.parent = worldRoot;
  const lineNormals: number[] = [];
  VertexData.ComputeNormals(linePositions, lineIndices, lineNormals, { useRightHandedSystem: false });
  const lineVd = new VertexData();
  lineVd.positions = linePositions;
  lineVd.normals = lineNormals;
  lineVd.indices = lineIndices;
  lineVd.applyToMesh(roadLinesMesh, false);
  roadLinesMesh.disableEdgesRendering();
  roadLinesMesh.isPickable = false;

  const roadLinesMat = new PBRMaterial('roadLinesMat', scene);
  roadLinesMat.albedoColor = Color3.FromHexString('#e4e6e8').toLinearSpace();
  roadLinesMat.roughness = 0.76;
  roadLinesMat.metallic = 0.0;
  roadLinesMat.environmentIntensity = 0.38;
  roadLinesMat.specularIntensity = 0.20;
  roadLinesMat.clearCoat.isEnabled = false;
  roadLinesMat.maxSimultaneousLights = 4;
  roadLinesMat.backFaceCulling = false;
  roadLinesMat.zOffset = 0;
  roadLinesMat.zOffsetUnits = -4;
  roadLinesMesh.material = roadLinesMat;
  roadLinesMesh.receiveShadows = true;

  // 5b. Dynamic Braking Zones, Cornering Apex & Launch Burnout Skid Marks
  const skidPositions: number[] = [];
  const skidUvs: number[] = [];
  const skidColors: number[] = [];
  const skidIndices: number[] = [];

  const emitSkidStrip = (
    sampleFilter: (idx: number, pt: { x: number; z: number }) => { active: boolean; latOffset: number; alpha: number },
    stripWidth: number,
  ) => {
    let stripActive = false;
    let stripAccum = 0;
    let prevPt: { x: number; z: number } | null = null;

    for (let i = 0; i <= segments; i++) {
      const idx = i % segments;
      const curr = pts[idx];
      const prev = pts[(idx - 1 + segments) % segments];
      const next = pts[(idx + 1) % segments];

      const info = sampleFilter(idx, curr);
      if (!info.active || info.alpha <= 0.02) {
        stripActive = false;
        prevPt = null;
        continue;
      }

      if (prevPt) {
        stripAccum += Math.hypot(curr.x - prevPt.x, curr.z - prevPt.z);
      }
      prevPt = curr;

      const tx = next.x - prev.x;
      const tz = next.z - prev.z;
      const tlen = Math.max(1e-5, Math.hypot(tx, tz));
      const rxDir = -tz / tlen;
      const rzDir = tx / tlen;

      const cx = curr.x + rxDir * info.latOffset;
      const cz = curr.z + rzDir * info.latOffset;
      const halfSkid = stripWidth * 0.5;
      const slx = cx - rxDir * halfSkid;
      const slz = cz - rzDir * halfSkid;
      const srx = cx + rxDir * halfSkid;
      const srz = cz + rzDir * halfSkid;

      const sly = groundHeightAt(slx, slz) + 0.041;
      const sry = groundHeightAt(srx, srz) + 0.041;

      const baseVert = skidPositions.length / 3;
      skidPositions.push(slx, sly, slz, srx, sry, srz);
      const vSkid = stripAccum * 0.25;
      skidUvs.push(0, vSkid, 1, vSkid);
      skidColors.push(0.05, 0.05, 0.06, info.alpha, 0.05, 0.05, 0.06, info.alpha);

      if (stripActive) {
        const b = baseVert - 2;
        skidIndices.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
      }
      stripActive = true;
    }
  };

  // Precompute smoothed signed curvature & braking intensity around the circuit
  const cornerIntensities = new Float32Array(segments);
  const cornerOffsets = new Float32Array(segments);
  for (let i = 0; i < segments; i++) {
    const pBack = pts[(i - 3 + segments) % segments];
    const pCurr = pts[i];
    const pFwd = pts[(i + 3) % segments];
    const pBrk = pts[(i + 7) % segments];
    const pBrk2 = pts[(i + 12) % segments];

    const v1x = pCurr.x - pBack.x;
    const v1z = pCurr.z - pBack.z;
    const v2x = pFwd.x - pCurr.x;
    const v2z = pFwd.z - pCurr.z;
    const l1 = Math.max(1e-5, Math.hypot(v1x, v1z));
    const l2 = Math.max(1e-5, Math.hypot(v2x, v2z));
    const crossLocal = (v1x / l1) * (v2z / l2) - (v1z / l1) * (v2x / l2);

    const vb1x = pBrk.x - pCurr.x;
    const vb1z = pBrk.z - pCurr.z;
    const vb2x = pBrk2.x - pBrk.x;
    const vb2z = pBrk2.z - pBrk.z;
    const lb1 = Math.max(1e-5, Math.hypot(vb1x, vb1z));
    const lb2 = Math.max(1e-5, Math.hypot(vb2x, vb2z));
    const crossAhead = (vb1x / lb1) * (vb2z / lb2) - (vb1z / lb1) * (vb2x / lb2);

    const wpIdx = Math.round((i / segments) * (TRACK_WAYPOINTS.length - 1)) % TRACK_WAYPOINTS.length;
    const curv = TRACK_WAYPOINTS[wpIdx].curvature;
    const wpAhead = Math.round(((i + 7) / segments) * (TRACK_WAYPOINTS.length - 1)) % TRACK_WAYPOINTS.length;
    const curvAhead = TRACK_WAYPOINTS[wpAhead].curvature;

    const peak = Math.max(curv, curvAhead * 0.92);
    if (peak > 0.0017) {
      const norm = Math.min(1, (peak - 0.0017) / 0.0042);
      cornerIntensities[i] = norm;
      const turnDir = Math.abs(crossLocal) > Math.abs(crossAhead) ? crossLocal : crossAhead;
      // Shift racing skid line toward the inside apex/braking entry
      cornerOffsets[i] = Math.sign(turnDir) * (1.8 + norm * 2.1);
    }
  }

  // Smooth corner intensities over +/- 3 steps for soft entry/exit fade
  const smoothedIntensity = new Float32Array(segments);
  const smoothedOffset = new Float32Array(segments);
  for (let i = 0; i < segments; i++) {
    let sum = 0;
    let offSum = 0;
    for (let k = -3; k <= 3; k++) {
      const idx = (i + k + segments) % segments;
      sum += cornerIntensities[idx];
      offSum += cornerOffsets[idx];
    }
    smoothedIntensity[i] = sum / 7;
    smoothedOffset[i] = offSum / 7;
  }

  // Cornering & braking zone dual-tire marks
  emitSkidStrip((idx) => {
    const intensity = smoothedIntensity[idx];
    return {
      active: intensity > 0.08,
      latOffset: smoothedOffset[idx],
      alpha: Math.min(0.32, intensity * 0.36),
    };
  }, 2.1);

  // Starting Grid launch burnout & long straightaway rubber racing streaks
  for (const gridLat of [0, -3.1, 3.1, -1.65, 1.85]) {
    const isMainLane = Math.abs(gridLat) > 2.2 || gridLat === 0;
    const zMin = isMainLane ? -18 : -10;
    const zMax = isMainLane ? 88 : 54;
    emitSkidStrip((_, pt) => {
      const inZone = Math.abs(pt.x) < 6.5 && pt.z > zMin && pt.z < zMax;
      if (!inZone) return { active: false, latOffset: gridLat, alpha: 0 };
      const fadeIn = Math.min(1, Math.max(0, (pt.z - zMin) / 7));
      const fadeOut = Math.min(1, Math.max(0, (zMax - pt.z) / 14));
      const wave = 0.85 + 0.15 * Math.sin(pt.z * 0.22 + gridLat);
      const baseAlpha = gridLat === 0 ? 0.28 : isMainLane ? 0.24 : 0.16;
      const sway = isMainLane ? 0 : Math.sin(pt.z * 0.08 + gridLat) * 0.45;
      return { active: true, latOffset: gridLat + sway, alpha: baseAlpha * fadeIn * fadeOut * wave };
    }, isMainLane ? 2.0 : 1.75);
  }

  if (skidPositions.length > 0 && skidIndices.length > 0) {
    const skidMesh = new Mesh('trackSkidMarks', scene);
    skidMesh.parent = worldRoot;
    const skidNormals: number[] = [];
    VertexData.ComputeNormals(skidPositions, skidIndices, skidNormals, { useRightHandedSystem: false });
    const skidVd = new VertexData();
    skidVd.positions = skidPositions;
    skidVd.normals = skidNormals;
    skidVd.uvs = skidUvs;
    skidVd.colors = skidColors;
    skidVd.indices = skidIndices;
    skidVd.applyToMesh(skidMesh, false);
    skidMesh.hasVertexAlpha = true;

    const skidMat = new PBRMaterial('skidMarkMat', scene);
    skidMat.albedoTexture = createSkidMarkTexture(scene, maxAniso);
    skidMat.albedoColor = Color3.FromHexString('#262830').toLinearSpace();
    skidMat.roughness = 0.9;
    skidMat.metallic = 0.0;
    skidMat.environmentIntensity = 0.4;
    skidMat.specularIntensity = 0.16;
    skidMat.opacityTexture = null;
    skidMat.useAlphaFromAlbedoTexture = true;
    skidMat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
    skidMat.needDepthPrePass = false;
    skidMat.disableDepthWrite = true;
    skidMat.backFaceCulling = false;
    skidMat.zOffset = 0;
    skidMat.zOffsetUnits = -5;
    skidMesh.material = skidMat;
    skidMesh.receiveShadows = true;
    skidMesh.isPickable = false;
  }

  // Curve-conforming low-poly 3D chamfered race curbs (zero overlap on corners & zero asphalt intrusion)
  interface CurbMeshBucket {
    positions: number[];
    normals: number[];
    indices: number[];
  }
  const curbRedBucket: CurbMeshBucket = { positions: [], normals: [], indices: [] };
  const curbWhiteBucket: CurbMeshBucket = { positions: [], normals: [], indices: [] };

  // Bridge 1-segment gaps and filter isolated <4-segment curb blips
  const cleanCurbFlags = [...curbFlags];
  for (let i = 0; i < segments; i++) {
    if (!cleanCurbFlags[i] && cleanCurbFlags[(i - 1 + segments) % segments] && cleanCurbFlags[(i + 1) % segments]) {
      cleanCurbFlags[i] = true;
    }
  }
  const curbRuns: Array<{ start: number; len: number }> = [];
  for (let i = 0; i < segments; i++) {
    if (cleanCurbFlags[i] && !cleanCurbFlags[(i - 1 + segments) % segments]) {
      let len = 0;
      while (cleanCurbFlags[(i + len) % segments] && len < segments) len++;
      if (len >= 4) curbRuns.push({ start: i, len });
    }
  }

  const emitCurbQuad = (
    bucket: CurbMeshBucket,
    a0: [number, number, number],
    a1: [number, number, number],
    b0: [number, number, number],
    b1: [number, number, number],
  ) => {
    const ux = b0[0] - a0[0];
    const uy = b0[1] - a0[1];
    const uz = b0[2] - a0[2];
    const vx = a1[0] - a0[0];
    const vy = a1[1] - a0[1];
    const vz = a1[2] - a0[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const nLen = Math.hypot(nx, ny, nz);
    if (nLen > 1e-5) {
      nx /= nLen;
      ny /= nLen;
      nz /= nLen;
    } else {
      nx = 0;
      ny = 1;
      nz = 0;
    }
    const flipWinding = ny < 0;
    if (flipWinding) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    const base = bucket.positions.length / 3;
    bucket.positions.push(
      a0[0], a0[1], a0[2],
      a1[0], a1[1], a1[2],
      b1[0], b1[1], b1[2],
      b0[0], b0[1], b0[2],
    );
    for (let k = 0; k < 4; k++) {
      bucket.normals.push(nx, ny, nz);
    }
    if (flipWinding) {
      bucket.indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
    } else {
      bucket.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  };

  for (const edgeArr of [leftCurbEdges, rightCurbEdges]) {
    for (const run of curbRuns) {
      const nPts = run.len + 1;
      const runEdges: CurbEdgePoint[] = new Array(nPts);
      const sArc: number[] = new Array(nPts).fill(0);
      for (let k = 0; k < nPts; k++) {
        const pt = edgeArr[(run.start + k) % segments];
        runEdges[k] = pt;
        if (k > 0) {
          const prev = runEdges[k - 1];
          const mx0 = (prev.inX + prev.outX) * 0.5;
          const mz0 = (prev.inZ + prev.outZ) * 0.5;
          const mx1 = (pt.inX + pt.outX) * 0.5;
          const mz1 = (pt.inZ + pt.outZ) * 0.5;
          sArc[k] = sArc[k - 1] + Math.hypot(mx1 - mx0, mz1 - mz0);
        }
      }
      const runLen = sArc[nPts - 1];
      if (runLen < 2.0) continue;

      const sampleEdgeAtArc = (s: number): CurbEdgePoint & { s: number } => {
        const clamped = Math.max(0, Math.min(runLen, s));
        let lo = 0;
        let hi = nPts - 1;
        while (hi - lo > 1) {
          const mid = (lo + hi) >> 1;
          if (sArc[mid] <= clamped) lo = mid;
          else hi = mid;
        }
        const span = sArc[hi] - sArc[lo];
        const f = span > 1e-5 ? (clamped - sArc[lo]) / span : 0;
        const a = runEdges[lo];
        const b = runEdges[hi];
        return {
          s: clamped,
          inX: a.inX + (b.inX - a.inX) * f,
          inY: a.inY + (b.inY - a.inY) * f,
          inZ: a.inZ + (b.inZ - a.inZ) * f,
          outX: a.outX + (b.outX - a.outX) * f,
          outY: a.outY + (b.outY - a.outY) * f,
          outZ: a.outZ + (b.outZ - a.outZ) * f,
        };
      };

      const makeSlice = (e: CurbEdgePoint & { s: number }): Array<[number, number, number]> => {
        const taper = Math.min(1.0, e.s / 1.4, (runLen - e.s) / 1.4);
        // Altura da zebra 50% menor (0,0625 m): degrau suave que não vira o carro.
        const h = 0.0625 * Math.max(0, taper);
        const p0: [number, number, number] = [e.inX, e.inY, e.inZ];
        const p1: [number, number, number] = [
          e.inX + (e.outX - e.inX) * 0.16,
          e.inY + h,
          e.inZ + (e.outZ - e.inZ) * 0.16,
        ];
        const p2: [number, number, number] = [
          e.inX + (e.outX - e.inX) * 0.84,
          e.inY + (e.outY - e.inY) * 0.84 + h,
          e.inZ + (e.outZ - e.inZ) * 0.84,
        ];
        const p3: [number, number, number] = [e.outX, e.outY - 0.03, e.outZ];
        return [p0, p1, p2, p3];
      };

      const numBlocks = Math.max(2, Math.round(runLen / 2.2));
      for (let b = 0; b < numBlocks; b++) {
        const bucket = b % 2 === 0 ? curbRedBucket : curbWhiteBucket;
        const s0 = (b / numBlocks) * runLen;
        const s1 = ((b + 1) / numBlocks) * runLen;
        const slices: Array<Array<[number, number, number]>> = [makeSlice(sampleEdgeAtArc(s0))];
        for (let k = 1; k < nPts - 1; k++) {
          if (sArc[k] > s0 + 0.06 && sArc[k] < s1 - 0.06) {
            slices.push(makeSlice({ ...runEdges[k], s: sArc[k] }));
          }
        }
        slices.push(makeSlice(sampleEdgeAtArc(s1)));

        for (let m = 0; m < slices.length - 1; m++) {
          const sa = slices[m];
          const sb = slices[m + 1];
          emitCurbQuad(bucket, sa[0], sa[1], sb[0], sb[1]);
          emitCurbQuad(bucket, sa[1], sa[2], sb[1], sb[2]);
          emitCurbQuad(bucket, sa[2], sa[3], sb[2], sb[3]);
          registerCurbSurfaceQuad(sa[0], sa[1], sb[0], sb[1]);
          registerCurbSurfaceQuad(sa[1], sa[2], sb[1], sb[2]);
          registerCurbSurfaceQuad(sa[2], sa[3], sb[2], sb[3]);
        }
      }
    }
  }

  const sharedCurbNormal = createPbrCurbNormalTexture(scene, maxAniso);
  const buildCurbMesh = (name: string, bucket: CurbMeshBucket, hex: string) => {
    if (bucket.indices.length === 0) return;
    const mesh = new Mesh(name, scene);
    mesh.parent = worldRoot;
    const curbUvs: number[] = [];
    for (let i = 0; i < bucket.positions.length; i += 3) {
      curbUvs.push(bucket.positions[i] * 0.45, bucket.positions[i + 2] * 0.45);
    }
    const vd = new VertexData();
    vd.positions = bucket.positions;
    vd.normals = bucket.normals;
    vd.uvs = curbUvs;
    vd.indices = bucket.indices;
    vd.applyToMesh(mesh, false);
    mesh.convertToFlatShadedMesh();
    mesh.disableEdgesRendering();

    const mat = new PBRMaterial(`${name}Mat`, scene);
    mat.wireframe = false;
    mat.albedoColor = Color3.FromHexString(hex).toLinearSpace();
    mat.bumpTexture = sharedCurbNormal;
    mat.invertNormalMapX = false;
    mat.invertNormalMapY = false;
    mat.roughness = 0.68;
    mat.metallic = 0.0;
    mat.environmentIntensity = 0.36;
    mat.backFaceCulling = true;
    mat.maxSimultaneousLights = 8;
    mesh.material = mat;
    mesh.receiveShadows = true;
  };

  buildCurbMesh('trackCurbRed', curbRedBucket, '#b82b24');
  buildCurbMesh('trackCurbWhite', curbWhiteBucket, '#e5e4df');

  // Gravel runoff mesh & material
  const gravelMesh = new Mesh('gravelRibbon', scene);
  gravelMesh.parent = worldRoot;
  const gravelNormals: number[] = [];
  VertexData.ComputeNormals(gravelPositions, gravelIndices, gravelNormals, { useRightHandedSystem: false });
  const gravelVd = new VertexData();
  gravelVd.positions = gravelPositions;
  gravelVd.normals = gravelNormals;
  gravelVd.uvs = gravelUvs;
  gravelVd.indices = gravelIndices;
  gravelVd.applyToMesh(gravelMesh, false);
  gravelMesh.convertToFlatShadedMesh();
  gravelMesh.disableEdgesRendering();

  // Gramado lateral: mesma textura low-poly do terreno (UV em coordenadas de mundo, facetas
  // contínuas do acostamento até o campo). Albedo branco: a cor vem da textura (sRGB), não de
  // albedoColor — em PBRMaterial albedoColor é linear e o antigo #3f6329 virava verde-menta pastel.
  const gravelMat = new PBRMaterial('gravelMat', scene);
  gravelMat.wireframe = false;
  gravelMat.albedoColor = Color3.White();
  gravelMat.albedoTexture =
    !isDesert && !isAlpine ? createPbrGravelTexture(scene, maxAniso) : grassTerrainTexture;
  gravelMat.bumpTexture =
    !isDesert && !isAlpine ? createPbrGravelNormalTexture(scene, maxAniso) : terrainNormalTexture;
  gravelMat.invertNormalMapX = false;
  gravelMat.invertNormalMapY = false;
  if (!isDesert && !isAlpine) {
    gravelMat.useParallax = true;
    gravelMat.useParallaxOcclusion = !isMobile;
    gravelMat.parallaxScaleBias = isMobile ? 0.012 : 0.016;
    gravelMat.roughness = 0.80;
    gravelMat.specularIntensity = 0.36;
    gravelMat.environmentIntensity = 0.42;
  } else {
    gravelMat.roughness = 0.88;
    gravelMat.specularIntensity = 0.28;
    gravelMat.environmentIntensity = 0.44;
  }
  gravelMat.metallic = 0.0;
  gravelMat.backFaceCulling = true;
  gravelMat.zOffset = 0;
  gravelMat.zOffsetUnits = -1;
  gravelMat.maxSimultaneousLights = 4;
  gravelMesh.material = gravelMat;
  gravelMesh.receiveShadows = true;

  // Real 3D angular loose pebbles & edge cobbles nestled along the Coast gravel strip (1 thin-instanced draw call)
  if (!isDesert && !isAlpine) {
    const pebbleProto = MeshBuilder.CreateIcoSphere(
      'tracksideGravelPebbles',
      { radius: 1, subdivisions: 1, flat: true },
      scene,
    );
    const pPos = pebbleProto.getVerticesData(VertexBuffer.PositionKind);
    if (pPos) {
      for (let k = 0; k < pPos.length; k += 3) {
        const vx = pPos[k];
        const vy = pPos[k + 1];
        const vz = pPos[k + 2];
        const facetNoise = 0.78 + 0.28 * Math.sin(vx * 5.7 + vz * 4.3 + vy * 3.1);
        pPos[k] = vx * facetNoise * 1.18;
        pPos[k + 1] = vy > 0 ? vy * 0.62 * facetNoise : vy * 0.35;
        pPos[k + 2] = vz * facetNoise * 0.96;
      }
      pebbleProto.updateVerticesData(VertexBuffer.PositionKind, pPos);
      pebbleProto.createNormals(false);
    }
    pebbleProto.convertToFlatShadedMesh();
    pebbleProto.disableEdgesRendering();
    pebbleProto.isPickable = false;
    pebbleProto.receiveShadows = true;
    pebbleProto.parent = worldRoot;

    const pebbleMat = new PBRMaterial('tracksideGravelPebbleMat', scene);
    pebbleMat.albedoColor = Color3.White();
    pebbleMat.roughness = 0.82;
    pebbleMat.metallic = 0.0;
    pebbleMat.specularIntensity = 0.30;
    pebbleMat.environmentIntensity = 0.42;
    pebbleMat.maxSimultaneousLights = 4;
    pebbleProto.material = pebbleMat;

    const stonePalette: ReadonlyArray<readonly [number, number, number]> = [
      [0.64, 0.66, 0.69],
      [0.54, 0.56, 0.59],
      [0.44, 0.47, 0.50],
      [0.36, 0.39, 0.43],
      [0.74, 0.74, 0.71],
      [0.59, 0.58, 0.55],
    ];

    const matsList: number[] = [];
    const colsList: number[] = [];
    const tmpM = new Matrix();
    const tmpQ = new Quaternion();
    const tmpS = new Vector3();
    const tmpP = new Vector3();

    const pStep = isMobile ? 3 : 2;
    const perSegSide = isMobile ? 3 : 5;
    let pSeed = 0x41c64e6d;
    const pRand = () => {
      pSeed = (Math.imul(pSeed, 1664525) + 1013904223) >>> 0;
      return pSeed / 4294967296;
    };

    for (let i = 0; i < segments; i += pStep) {
      const curr = pts[i];
      if (isBridgeCorridor(curr.x, curr.z)) continue;
      const next = pts[(i + 1) % segments];
      const dx = next.x - curr.x;
      const dz = next.z - curr.z;
      const dLen = Math.hypot(dx, dz) || 1;
      const tx = dx / dLen;
      const tz = dz / dLen;
      const rxDir = tz;
      const rzDir = -tx;

      for (let side = -1; side <= 1; side += 2) {
        const edgeBorder = side === -1 ? (i % 4 === 0 ? 1 : 0) : 1;
        for (let k = 0; k < perSegSide; k++) {
          const isBorderCobble = k === perSegSide - 1 && edgeBorder === 1 && pRand() < 0.72;
          const alongOff = (pRand() - 0.5) * dLen * pStep * 0.92;
          const latFrac = isBorderCobble ? 0.86 + pRand() * 0.20 : 0.08 + Math.pow(pRand(), 0.72) * 0.84;
          const latOff = halfW + curbW + latFrac * gravelW;
          const sx = curr.x + tx * alongOff + rxDir * side * latOff;
          const sz = curr.z + tz * alongOff + rzDir * side * latOff;
          if (isBridgeCorridor(sx, sz)) continue;
          const sy = groundHeightAt(sx, sz) + 0.008;

          const baseSize = isBorderCobble ? 0.085 + pRand() * 0.095 : 0.042 + pRand() * 0.056;
          tmpS.set(
            baseSize * (0.85 + pRand() * 0.65),
            baseSize * (isBorderCobble ? 0.58 + pRand() * 0.36 : 0.42 + pRand() * 0.34),
            baseSize * (0.85 + pRand() * 0.65),
          );
          Quaternion.RotationYawPitchRollToRef(
            pRand() * Math.PI * 2,
            (pRand() - 0.5) * 0.35,
            (pRand() - 0.5) * 0.35,
            tmpQ,
          );
          tmpP.set(sx, sy + tmpS.y * 0.14, sz);
          Matrix.ComposeToRef(tmpS, tmpQ, tmpP, tmpM);
          matsList.push(...tmpM.m);

          const col = stonePalette[Math.floor(pRand() * stonePalette.length)];
          const jit = 0.86 + pRand() * 0.28;
          colsList.push(
            Math.min(1, col[0] * jit),
            Math.min(1, col[1] * jit),
            Math.min(1, col[2] * jit),
            1,
          );
        }
      }
    }

    if (matsList.length > 0) {
      pebbleProto.thinInstanceSetBuffer('matrix', new Float32Array(matsList), 16, true);
      pebbleProto.thinInstanceSetBuffer('color', new Float32Array(colsList), 4, true);
      pebbleProto.thinInstanceRefreshBoundingInfo(true);
      pebbleProto.freezeWorldMatrix();
    } else {
      pebbleProto.dispose();
    }
  }

  // Soft Roadside Verge mesh & material
  const vergeMesh = new Mesh('vergeRibbon', scene);
  vergeMesh.parent = worldRoot;
  const vergeNormals: number[] = [];
  VertexData.ComputeNormals(vergePositions, vergeIndices, vergeNormals, { useRightHandedSystem: false });
  const vergeVd = new VertexData();
  vergeVd.positions = vergePositions;
  vergeVd.normals = vergeNormals;
  vergeVd.uvs = vergeUvs;
  vergeVd.indices = vergeIndices;
  vergeVd.applyToMesh(vergeMesh, false);
  vergeMesh.convertToFlatShadedMesh();
  vergeMesh.disableEdgesRendering();

  const vergeMat = new PBRMaterial('vergeMat', scene);
  vergeMat.albedoColor = Color3.White();
  vergeMat.albedoTexture = grassTerrainTexture;
  vergeMat.bumpTexture = terrainNormalTexture;
  vergeMat.invertNormalMapX = false;
  vergeMat.invertNormalMapY = false;
  vergeMat.roughness = 0.91;
  vergeMat.metallic = 0.0;
  vergeMat.specularIntensity = 0.14;
  vergeMat.environmentIntensity = 0.36;
  vergeMat.backFaceCulling = true;
  vergeMat.zOffset = 0;
  vergeMat.zOffsetUnits = -1;
  vergeMat.maxSimultaneousLights = 4;
  vergeMesh.material = vergeMat;
  vergeMesh.receiveShadows = true;

  // Soft alpha-masked gravel-to-grass seam decal (Coast only; zOffsetUnits=-2 sits cleanly above runoff/verge)
  if (isCoast && seamIndices.length > 0) {
    const seamMesh = new Mesh('shoulderSeamRibbon', scene);
    seamMesh.parent = worldRoot;
    const seamNormals: number[] = [];
    VertexData.ComputeNormals(seamPositions, seamIndices, seamNormals, { useRightHandedSystem: false });
    const seamVd = new VertexData();
    seamVd.positions = seamPositions;
    seamVd.normals = seamNormals;
    seamVd.uvs = seamUvs;
    seamVd.indices = seamIndices;
    seamVd.applyToMesh(seamMesh, false);
    seamMesh.disableEdgesRendering();
    seamMesh.isPickable = false;

    const seamMat = new PBRMaterial('shoulderSeamMat', scene);
    seamMat.albedoColor = Color3.White();
    seamMat.albedoTexture = createShoulderSeamTexture(scene, maxAniso);
    seamMat.opacityTexture = null;
    seamMat.useAlphaFromAlbedoTexture = true;
    seamMat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
    seamMat.disableDepthWrite = true;
    seamMat.needDepthPrePass = false;
    seamMat.roughness = 0.96;
    seamMat.metallic = 0.0;
    seamMat.specularIntensity = 0.06;
    seamMat.environmentIntensity = 0.32;
    seamMat.enableSpecularAntiAliasing = true;
    seamMat.backFaceCulling = true;
    seamMat.maxSimultaneousLights = 4;
    seamMat.zOffset = 0;
    seamMat.zOffsetUnits = -2;
    seamMesh.material = seamMat;
    seamMesh.receiveShadows = true;
  }

  // Shared high-detail architectural materials
  const sharedMetalAlbedo = createPbrBrushedMetalTexture(scene, maxAniso);
  const sharedMetalNormal = createPbrBrushedMetalNormalTexture(scene, maxAniso);

  const concreteMat = new PBRMaterial('concreteMat', scene);
  concreteMat.albedoColor = Color3.FromHexString(isAlpine ? '#9facbf' : '#b2b8c2').toLinearSpace();
  concreteMat.albedoTexture = createPbrConcreteTexture(scene, maxAniso);
  concreteMat.bumpTexture = createPbrConcreteNormalTexture(scene, maxAniso);
  concreteMat.invertNormalMapX = false;
  concreteMat.invertNormalMapY = false;
  concreteMat.roughness = 0.82;
  concreteMat.metallic = 0.06;

  const steelMat = new PBRMaterial('steelMat', scene);
  steelMat.albedoColor = Color3.FromHexString('#5a6475').toLinearSpace();
  steelMat.albedoTexture = sharedMetalAlbedo;
  steelMat.bumpTexture = sharedMetalNormal;
  steelMat.invertNormalMapX = false;
  steelMat.invertNormalMapY = false;
  steelMat.roughness = 0.36;
  steelMat.metallic = 0.82;

  const yellowSafetyMat = new PBRMaterial('yellowSafetyMat', scene);
  yellowSafetyMat.albedoColor = Color3.FromHexString('#eab308').toLinearSpace();
  yellowSafetyMat.roughness = 0.44;
  yellowSafetyMat.metallic = 0.12;

  const bridgeAmberMat = new PBRMaterial('bridgeAmberMat', scene);
  bridgeAmberMat.albedoColor = Color3.FromHexString('#ffd79a').toLinearSpace();
  bridgeAmberMat.emissiveColor = Color3.FromHexString('#ff6b14').toLinearSpace();
  bridgeAmberMat.emissiveIntensity = 1.6;
  bridgeAmberMat.roughness = 0.25;
  bridgeAmberMat.metallic = 0.1;

  const redTrimMat = new PBRMaterial('redTrimMat', scene);
  redTrimMat.albedoColor = Color3.FromHexString('#991b1b').toLinearSpace();
  redTrimMat.roughness = 0.38;
  redTrimMat.metallic = 0.28;

  const aluminumMat = new PBRMaterial('aluminumMat', scene);
  aluminumMat.albedoColor = Color3.FromHexString('#cbd5e1').toLinearSpace();
  aluminumMat.albedoTexture = sharedMetalAlbedo;
  aluminumMat.bumpTexture = sharedMetalNormal;
  aluminumMat.invertNormalMapX = false;
  aluminumMat.invertNormalMapY = false;
  aluminumMat.roughness = 0.30;
  aluminumMat.metallic = 0.80;

  const darkGlassMat = new PBRMaterial('darkGlassMat', scene);
  darkGlassMat.albedoColor = Color3.FromHexString('#121a2a').toLinearSpace();
  darkGlassMat.roughness = 0.08;
  darkGlassMat.metallic = 0.85;
  darkGlassMat.alpha = 0.88;
  darkGlassMat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
  darkGlassMat.backFaceCulling = true;
  darkGlassMat.disableDepthWrite = true;
  darkGlassMat.needDepthPrePass = false;

  const redBeaconMat = new PBRMaterial('redBeaconMat', scene);
  redBeaconMat.albedoColor = Color3.FromHexString('#dc5858').toLinearSpace();
  redBeaconMat.emissiveColor = Color3.FromHexString('#ef4444').toLinearSpace();
  redBeaconMat.roughness = 0.2;

  // 6. Pit Straight Speed Strips (z = 34m & z = 48m)
  const bumpMat = new PBRMaterial('bumpMat', scene);
  bumpMat.albedoColor = Color3.FromHexString('#404652').toLinearSpace();
  bumpMat.roughness = 0.65;
  bumpMat.metallic = 0.2;

  const stripeMat = new PBRMaterial('stripeMat', scene);
  stripeMat.albedoColor = Color3.FromHexString('#d99b26').toLinearSpace();
  stripeMat.roughness = 0.48;
  stripeMat.metallic = 0.1;

  const bumpMeshes: Mesh[] = [];
  const bumpMarkMeshes: Mesh[] = [];
  const addBump = (x: number, z: number, width: number, rotY: number, height: number) => {
    const bump = MeshBuilder.CreateCylinder(
      `bump_${z}`,
      { diameterTop: 0.9, diameterBottom: 1.3, height: width, tessellation: 14 },
      scene,
    );
    bump.bakeTransformIntoVertices(Matrix.RotationZ(Math.PI / 2));
    bump.bakeTransformIntoVertices(Matrix.Scaling(1, height / 0.45, 1.3));
    bump.parent = worldRoot;
    bump.position.set(x, 0.025, z);
    bump.rotationQuaternion = Quaternion.RotationYawPitchRoll(rotY, 0, 0);
    bump.material = bumpMat;
    bump.receiveShadows = true;
    bumpMeshes.push(bump);

    const marker = MeshBuilder.CreateBox(
      `bumpMark_${z}`,
      { width: width * 0.94, height: 0.012, depth: 0.14 },
      scene,
    );
    marker.parent = worldRoot;
    marker.position.set(x, height + 0.028, z);
    marker.rotationQuaternion = Quaternion.RotationYawPitchRoll(rotY, 0, 0);
    marker.material = stripeMat;
    bumpMarkMeshes.push(marker);
  };
  addBump(0, 34.0, 13.6, 0, 0.055);
  addBump(0, 48.0, 13.6, Math.atan(0.3), 0.065);
  mergeStaticGroup('speedBumps', bumpMeshes, worldRoot, { receiveShadows: true });
  mergeStaticGroup('speedBumpMarks', bumpMarkMeshes, worldRoot, { receiveShadows: false });

  // 7. Grand Coastal Arch Bridge Architecture + Havok Static Parapets
  const bridgeGroup = new TransformNode('CoastalBridge', scene);
  bridgeGroup.parent = worldRoot;
  const spine = getBridgeSpineSamples();
  const archPtsL: Vector3[] = [];
  const archPtsR: Vector3[] = [];
  const deckBarL: Vector3[] = [];
  const deckBarR: Vector3[] = [];

  const cableInstances: Array<{ pos: Vector3; scale: Vector3 }> = [];
  const strutInstances: Array<{ pos: Vector3; yaw: number }> = [];
  const beaconInstances: Array<{ pos: Vector3; yaw: number }> = [];

  if (spine.length >= 2) {
    const slabPos: number[] = [];
    const slabIdx: number[] = [];
    const slabHalfW = halfW + 1.25;

    for (let k = 0; k < spine.length; k++) {
      const s = spine[k];
      const f = k / (spine.length - 1);
      const deckY = groundHeightAt(s.x, s.z);
      const lx = s.x - s.rightX * slabHalfW;
      const lz = s.z - s.rightZ * slabHalfW;
      const rx = s.x + s.rightX * slabHalfW;
      const rz = s.z + s.rightZ * slabHalfW;

      slabPos.push(
        lx, deckY - 0.05, lz,
        rx, deckY - 0.05, rz,
        lx, deckY - 0.95, lz,
        rx, deckY - 0.95, rz,
      );

      if (k < spine.length - 1) {
        const b = k * 4;
        const n = (k + 1) * 4;
        slabIdx.push(
          // Top deck surface
          b, n, b + 1, b + 1, n, n + 1,
          // Bottom surface
          b + 2, n + 2, b + 3, b + 3, n + 2, n + 3,
          // Left wall
          b, b + 2, n, n, b + 2, n + 2,
          // Right wall
          b + 1, n + 1, b + 3, b + 3, n + 1, n + 3,
        );
      }

      const barOff = halfW + 0.95;
      deckBarL.push(new Vector3(s.x - s.rightX * barOff, deckY + 0.65, s.z - s.rightZ * barOff));
      deckBarR.push(new Vector3(s.x + s.rightX * barOff, deckY + 0.65, s.z + s.rightZ * barOff));

      const archRise = Math.sin(f * Math.PI) * 13.5;
      const archOff = halfW + 1.25;
      archPtsL.push(new Vector3(s.x - s.rightX * archOff, deckY + archRise, s.z - s.rightZ * archOff));
      archPtsR.push(new Vector3(s.x + s.rightX * archOff, deckY + archRise, s.z + s.rightZ * archOff));

      if (k > 3 && k < spine.length - 4 && k % 3 === 0 && archRise > 1.4) {
        for (const side of [-1, 1]) {
          cableInstances.push({
            pos: new Vector3(
              s.x + s.rightX * side * archOff,
              deckY + archRise * 0.5,
              s.z + s.rightZ * side * archOff,
            ),
            scale: new Vector3(1, archRise, 1),
          });
        }
      }

      if (k >= 6 && k <= spine.length - 7 && k % 5 === 0) {
        const yaw = Math.atan2(s.tanX, s.tanZ);
        strutInstances.push({ pos: new Vector3(s.x, deckY + archRise, s.z), yaw });
        beaconInstances.push({ pos: new Vector3(s.x, deckY + archRise + 0.28, s.z), yaw });
      }

      if (k < spine.length - 1 && k % 2 === 0) {
        const nxt = spine[Math.min(spine.length - 1, k + 2)];
        const segDx = nxt.x - s.x;
        const segDz = nxt.z - s.z;
        const segLen = Math.hypot(segDx, segDz);
        const segYaw = Math.atan2(segDx, segDz);
        const midX = (s.x + nxt.x) * 0.5;
        const midZ = (s.z + nxt.z) * 0.5;
        const midRx = (s.rightX + nxt.rightX) * 0.5;
        const midRz = (s.rightZ + nxt.rightZ) * 0.5;
        for (const side of [-1, 1]) {
          addBoxCol(
            `bridgeWall_${k}_${side}`,
            midX + midRx * side * barOff,
            deckY + 2,
            midZ + midRz * side * barOff,
            0.78,
            12,
            segLen + 0.6,
            segYaw,
          );
        }
      }
    }

    const slabMesh = new Mesh('bridgeSlab', scene);
    slabMesh.parent = bridgeGroup;
    const slabNormals: number[] = [];
    VertexData.ComputeNormals(slabPos, slabIdx, slabNormals, { useRightHandedSystem: true });
    const slabVd = new VertexData();
    slabVd.positions = slabPos;
    slabVd.normals = slabNormals;
    slabVd.indices = slabIdx;
    slabVd.applyToMesh(slabMesh, false);
    const slabMat = concreteMat.clone('bridgeSlabMat');
    slabMat.backFaceCulling = false;
    slabMesh.material = slabMat;
    slabMesh.receiveShadows = true;

    const cableBase = MeshBuilder.CreateCylinder('bridgeCables', { diameter: 0.12, height: 1, tessellation: 6 }, scene);
    cableBase.parent = worldRoot;
    cableBase.material = steelMat;
    applyThinInstances(cableBase, cableInstances, true);

    const strutBase = MeshBuilder.CreateBox(
      'bridgeStruts',
      { width: (halfW + 1.25) * 2, height: 0.4, depth: 0.4 },
      scene,
    );
    strutBase.parent = worldRoot;
    strutBase.material = steelMat;
    applyThinInstances(strutBase, strutInstances, true);

    const beaconBase = MeshBuilder.CreateBox('bridgeBeacons', { width: 1.8, height: 0.22, depth: 0.26 }, scene);
    beaconBase.parent = worldRoot;
    beaconBase.material = bridgeAmberMat;
    applyThinInstances(beaconBase, beaconInstances, true);

    const archMat = new PBRMaterial('bridgeArchMat', scene);
    archMat.albedoColor = Color3.FromHexString('#b91c1c').toLinearSpace();
    archMat.roughness = 0.32;
    archMat.metallic = 0.65;

    const buildTube = (name: string, curvePts: Vector3[], radius: number, mat: PBRMaterial) => {
      const catmull = Curve3.CreateCatmullRomSpline(curvePts, 3, false);
      const tube = MeshBuilder.CreateTube(
        name,
        { path: catmull.getPoints(), radius, tessellation: 8, updatable: false },
        scene,
      );
      tube.parent = bridgeGroup;
      tube.material = mat;
      return tube;
    };

    const archLMesh = buildTube('archL', archPtsL, 0.46, archMat);
    const archRMesh = buildTube('archR', archPtsR, 0.46, archMat);
    const deckBarLMesh = buildTube('deckBarL', deckBarL, 0.28, concreteMat);
    const deckBarRMesh = buildTube('deckBarR', deckBarR, 0.28, concreteMat);
    const archMerged = mergeStaticGroup('bridgeArches', [archLMesh, archRMesh], worldRoot, {
      receiveShadows: true,
      castShadows: true,
    });
    const deckMerged = mergeStaticGroup('bridgeDeckBars', [deckBarLMesh, deckBarRMesh], worldRoot, {
      receiveShadows: true,
      castShadows: true,
    });
    const bridgeMid = spine[Math.floor(spine.length / 2)] ?? spine[0];
    if (bridgeMid) {
      registerShadowZone(
        bridgeMid.x,
        bridgeMid.z,
        155,
        [archMerged, deckMerged],
        true,
      );
    }
  }

  // 8. Low-Poly Blender Space-Frame Lattice Start/Finish Gantry & Sector Gantries
  const gantryContainerPromise = loadGlbAssetContainer(`${ASSET_MODELS_DIR}start_gantry.glb`, scene);

  const startPodMats: PBRMaterial[] = [];
  let startSigRedMat: PBRMaterial | null = null;
  let startSigGreenMat: PBRMaterial | null = null;
  let startSignalLight: PointLight | null = null;
  let towerLedTex: DynamicTexture | null = null;
  let startChronoTex: DynamicTexture | null = null;
  let lastStartChronoStr = '00:00.00';
  interface ScoreboardTracker {
    tex: DynamicTexture;
    title: string;
    accent: string;
    x: number;
    z: number;
    lastDrawMs: number;
    lastPhase: GantryStartPhase | '';
    lastLitRed: number;
    lastGreen: boolean;
    lastLap: number;
    lastPos: number;
    lastFinished: boolean;
  }
  const sectorScoreboards: Array<ScoreboardTracker> = [];

  let lastLightPhase: GantryStartPhase | '' = '';
  let lastLightLitRed = -1;
  let lastLightIsGreen = false;
  let lastScreenPhase: GantryStartPhase | '' = '';
  let lastScreenLitRed = -1;
  let lastScreenIsGreen = false;
  let lastScreenLap = -1;
  let lastScreenPos = -1;
  let lastScreenFinished = false;
  let lastScreenChronoBucket = -1;
  let lastScreenDrawMs = 0;
  let trackedPlayerX = 0;
  let trackedPlayerZ = 0;
  let pitLightsEnabled = true;

  const defaultGantryTelemetry: GantryTelemetryState = {
    phase: 'ready',
    litRedCount: 0,
    isGreen: false,
    lapTimeMs: 0,
    totalRaceMs: 0,
    bestLapMs: null,
    lap: 1,
    totalLaps: 3,
    position: 1,
    totalRacers: 5,
    speedKmh: 0,
    raceFinished: false,
  };
  const gantryStateBuf: GantryTelemetryState = { ...defaultGantryTelemetry };

  const applyStartGantryState = (
    phase: GantryStartPhase,
    litRedCount: number,
    isGreen: boolean,
    telemetry?: Partial<GantryTelemetryState>,
  ) => {
    const lightChanged =
      phase !== lastLightPhase || litRedCount !== lastLightLitRed || isGreen !== lastLightIsGreen;

    if (lightChanged) {
      lastLightPhase = phase;
      lastLightLitRed = litRedCount;
      lastLightIsGreen = isGreen;

      for (let idx = 0; idx < startPodMats.length; idx++) {
        const m = startPodMats[idx];
        if (phase === 'countdown' && idx < litRedCount) {
          // Aceso: vermelho saturado e nítido, sem glow estourado
          m.albedoColor = Color3.FromHexString('#4a0606').toLinearSpace();
          m.emissiveColor = Color3.FromHexString('#ff1010').toLinearSpace();
          m.emissiveIntensity = 1.0;
        } else if (phase === 'racing' && isGreen) {
          m.albedoColor = Color3.FromHexString('#04300f').toLinearSpace();
          m.emissiveColor = Color3.FromHexString('#0cff44').toLinearSpace();
          m.emissiveIntensity = 1.0;
        } else if (phase === 'ready') {
          // Apagado no grid: lente escura, apenas um resíduo âmbar quase imperceptível
          m.albedoColor = Color3.FromHexString('#14171d').toLinearSpace();
          m.emissiveColor = Color3.FromHexString('#2e0a0a').toLinearSpace();
          m.emissiveIntensity = 0.16;
        } else {
          // Apagado durante o countdown / após o verde
          m.albedoColor = Color3.FromHexString('#0e1116').toLinearSpace();
          m.emissiveColor = Color3.FromHexString('#1c0808').toLinearSpace();
          m.emissiveIntensity = 0.06;
        }
      }

      if (startSigRedMat) {
        if (phase === 'countdown') {
          startSigRedMat.albedoColor = Color3.FromHexString('#3a0707').toLinearSpace();
          startSigRedMat.emissiveColor = Color3.FromHexString('#ff0a0a').toLinearSpace();
          startSigRedMat.emissiveIntensity = 1.6;
        } else if (phase === 'ready') {
          startSigRedMat.albedoColor = Color3.FromHexString('#1e0b0b').toLinearSpace();
          startSigRedMat.emissiveColor = Color3.FromHexString('#5c1212').toLinearSpace();
          startSigRedMat.emissiveIntensity = 0.16;
        } else {
          startSigRedMat.albedoColor = Color3.FromHexString('#161212').toLinearSpace();
          startSigRedMat.emissiveColor = Color3.FromHexString('#220a0a').toLinearSpace();
          startSigRedMat.emissiveIntensity = 0.08;
        }
      }

      if (startSigGreenMat) {
        if (phase === 'racing' && isGreen) {
          startSigGreenMat.albedoColor = Color3.FromHexString('#063010').toLinearSpace();
          startSigGreenMat.emissiveColor = Color3.FromHexString('#0cff4c').toLinearSpace();
          startSigGreenMat.emissiveIntensity = 1.6;
        } else {
          startSigGreenMat.albedoColor = Color3.FromHexString('#101912').toLinearSpace();
          startSigGreenMat.emissiveColor = Color3.FromHexString('#0c2414').toLinearSpace();
          startSigGreenMat.emissiveIntensity = 0.08;
        }
      }

      if (startSignalLight && !isSoftwareGl) {
        const nearStart =
          Math.abs(trackedPlayerX) < 90 && Math.abs(trackedPlayerZ - 24) < 110;
        if (phase === 'countdown' && nearStart) {
          startSignalLight.diffuse.set(1.0, 0.165, 0.165);
          startSignalLight.specular.set(1.0, 0.23, 0.23);
          startSignalLight.intensity = 10 + litRedCount * 7.5;
        } else if (phase === 'racing' && isGreen && nearStart) {
          startSignalLight.diffuse.set(0.133, 1.0, 0.4);
          startSignalLight.specular.set(0.29, 0.87, 0.5);
          startSignalLight.intensity = 46;
        } else {
          startSignalLight.intensity = 0;
        }
      }
    }

    gantryStateBuf.phase = phase;
    gantryStateBuf.litRedCount = litRedCount;
    gantryStateBuf.isGreen = isGreen;
    gantryStateBuf.lapTimeMs = telemetry?.lapTimeMs ?? defaultGantryTelemetry.lapTimeMs;
    gantryStateBuf.totalRaceMs = telemetry?.totalRaceMs ?? defaultGantryTelemetry.totalRaceMs;
    gantryStateBuf.bestLapMs = telemetry?.bestLapMs !== undefined ? telemetry.bestLapMs : defaultGantryTelemetry.bestLapMs;
    gantryStateBuf.lap = telemetry?.lap ?? defaultGantryTelemetry.lap;
    gantryStateBuf.totalLaps = telemetry?.totalLaps ?? defaultGantryTelemetry.totalLaps;
    gantryStateBuf.position = telemetry?.position ?? defaultGantryTelemetry.position;
    gantryStateBuf.totalRacers = telemetry?.totalRacers ?? defaultGantryTelemetry.totalRacers;
    gantryStateBuf.speedKmh = telemetry?.speedKmh ?? defaultGantryTelemetry.speedKmh;
    gantryStateBuf.raceFinished = telemetry?.raceFinished ?? defaultGantryTelemetry.raceFinished;

    const chronoBucket = phase === 'racing' ? Math.floor(gantryStateBuf.lapTimeMs / 100) : 0;
    const screenMetaChanged =
      phase !== lastScreenPhase ||
      litRedCount !== lastScreenLitRed ||
      isGreen !== lastScreenIsGreen ||
      gantryStateBuf.lap !== lastScreenLap ||
      gantryStateBuf.position !== lastScreenPos ||
      gantryStateBuf.raceFinished !== lastScreenFinished;
    const screenChanged = screenMetaChanged || chronoBucket !== lastScreenChronoBucket;

    if (!screenChanged && !lightChanged) return;
    const nowMs = performance.now();

    if (towerLedTex && screenChanged) {
      const tdX = trackedPlayerX - 15.5;
      const tdZ = trackedPlayerZ + 4;
      const nearTower = tdX * tdX + tdZ * tdZ < 175 * 175;
      const towerInterval = nearTower ? 250 : 1500;
      if (lightChanged || gantryStateBuf.raceFinished || nowMs - lastScreenDrawMs >= towerInterval) {
        lastScreenPhase = phase;
        lastScreenLitRed = litRedCount;
        lastScreenIsGreen = isGreen;
        lastScreenLap = gantryStateBuf.lap;
        lastScreenPos = gantryStateBuf.position;
        lastScreenFinished = gantryStateBuf.raceFinished;
        lastScreenChronoBucket = chronoBucket;
        lastScreenDrawMs = nowMs;
        drawTimingScoreboard(towerLedTex, 'TORRE DE CRONOMETRAGEM', gantryStateBuf, '#38bdf8');
      }
    }

    const elapsed = performance.now();
    for (let i = 0; i < sectorScoreboards.length; i++) {
      const sb = sectorScoreboards[i];
      const sbMetaChanged =
        phase !== sb.lastPhase ||
        litRedCount !== sb.lastLitRed ||
        isGreen !== sb.lastGreen ||
        gantryStateBuf.lap !== sb.lastLap ||
        gantryStateBuf.position !== sb.lastPos ||
        gantryStateBuf.raceFinished !== sb.lastFinished;
      const sdx = trackedPlayerX - sb.x;
      const sdz = trackedPlayerZ - sb.z;
      const nearSector = sdx * sdx + sdz * sdz < 175 * 175;
      if (!nearSector && !sbMetaChanged && !lightChanged) continue;
      const sectorInterval = nearSector ? 300 : 1800;
      if (sbMetaChanged || lightChanged || gantryStateBuf.raceFinished || elapsed - sb.lastDrawMs >= sectorInterval) {
        sb.lastPhase = phase;
        sb.lastLitRed = litRedCount;
        sb.lastGreen = isGreen;
        sb.lastLap = gantryStateBuf.lap;
        sb.lastPos = gantryStateBuf.position;
        sb.lastFinished = gantryStateBuf.raceFinished;
        sb.lastDrawMs = elapsed;
        drawTimingScoreboard(sb.tex, sb.title, gantryStateBuf, sb.accent);
      }
    }
  };

  const setStartChronoTimeMs = (elapsedMs: number) => {
    if (!startChronoTex) return;
    const formatted = formatChronoMs(elapsedMs);
    if (formatted === lastStartChronoStr) return;
    lastStartChronoStr = formatted;
    drawStartChronoPanel(startChronoTex, formatted);
  };

  const createSmallCheckerTexture = (texName: string) => {
    const tex = new DynamicTexture(texName, { width: 256, height: 128 }, scene, true, Texture.TRILINEAR_SAMPLINGMODE);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    const cols = 8;
    const rows = 4;
    const cw = 256 / cols;
    const ch = 128 / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? '#f4f6fa' : '#0c1018';
        ctx.fillRect(c * cw, r * ch, cw + 0.5, ch + 0.5);
      }
    }
    tex.update(false);
    tex.anisotropicFilteringLevel = maxAniso;
    return tex;
  };

  const configureGantryMaterial = (mat: PBRMaterial, matNameLower: string) => {
    mat.maxSimultaneousLights = 3;
    mat.clearCoat.isEnabled = false;
    mat.backFaceCulling = true;
    mat.environmentIntensity = 0.75;
    if (matNameLower.includes('ledstrip')) {
      mat.albedoColor = Color3.FromHexString('#0f2c3a').toLinearSpace();
      mat.emissiveColor = Color3.FromHexString('#34a8e0').toLinearSpace();
      mat.emissiveIntensity = 0.72;
      mat.roughness = 0.35;
      mat.metallic = 0.0;
      mat.environmentIntensity = 0.25;
    } else if (matNameLower.includes('flood')) {
      mat.albedoColor = Color3.FromHexString('#3a3324').toLinearSpace();
      mat.emissiveColor = Color3.FromHexString('#f0d8a8').toLinearSpace();
      mat.emissiveIntensity = 0.65;
      mat.roughness = 0.4;
      mat.metallic = 0.0;
      mat.environmentIntensity = 0.25;
    } else if (matNameLower.includes('sigred') || matNameLower.includes('siggreen')) {
      mat.albedoColor = Color3.FromHexString('#181a1e').toLinearSpace();
      mat.roughness = 0.35;
      mat.metallic = 0.0;
      mat.environmentIntensity = 0.22;
      mat.emissiveIntensity = 0.2;
    } else if (matNameLower.includes('darksteel')) {
      mat.albedoColor = Color3.FromHexString('#2d3544').toLinearSpace();
      mat.roughness = 0.5;
      mat.metallic = 0.45;
      mat.environmentIntensity = 0.75;
      mat.emissiveColor = Color3.FromHexString('#18212e').toLinearSpace();
      mat.emissiveIntensity = 0.30;
    } else if (matNameLower.includes('steel')) {
      mat.albedoColor = Color3.FromHexString('#b7c0cc').toLinearSpace();
      mat.roughness = 0.4;
      mat.metallic = 0.5;
      mat.environmentIntensity = 0.90;
      mat.emissiveColor = Color3.FromHexString('#1d2836').toLinearSpace();
      mat.emissiveIntensity = 0.30;
    } else if (matNameLower.includes('concrete')) {
      mat.albedoColor = Color3.FromHexString('#a6acb4').toLinearSpace();
      mat.roughness = 0.9;
      mat.metallic = 0.02;
      mat.environmentIntensity = 0.45;
      mat.emissiveColor = Color3.FromHexString('#1c2026').toLinearSpace();
      mat.emissiveIntensity = 0.22;
    } else if (matNameLower.includes('flag')) {
      mat.albedoColor = Color3.FromHexString('#d6dce4').toLinearSpace();
      mat.roughness = 0.75;
      mat.metallic = 0.0;
      mat.environmentIntensity = 0.4;
      mat.emissiveColor = Color3.FromHexString('#141820').toLinearSpace();
      mat.emissiveIntensity = 0.08;
    }
  };

  // Shared across every gantry built on this map: cloned GLB materials (steel/concrete/flood/flag)
  // and the checkered accent plate material/texture are identical for start and sector gantries.
  // Only the start-gantry signal lights change colour at runtime and stay per-instance.
  const sharedGantryMatCache = new Map<string, Material>();
  const sharedGantrySigMats: { red?: PBRMaterial; green?: PBRMaterial } = {};
  let sharedGantryCheckerMat: PBRMaterial | null = null;
  let sharedGantryCheckerTex: DynamicTexture | null = null;
  const getSharedGantryCheckerMat = (): PBRMaterial => {
    if (!sharedGantryCheckerMat) {
      sharedGantryCheckerTex = createSmallCheckerTexture('gantryCheckerTex');
      const mat = new PBRMaterial('gantryCheckerMat', scene);
      mat.albedoTexture = sharedGantryCheckerTex;
      mat.emissiveTexture = sharedGantryCheckerTex;
      mat.emissiveColor = new Color3(0.18, 0.18, 0.18);
      mat.emissiveIntensity = 1.0;
      mat.roughness = 0.85;
      mat.metallic = 0.0;
      mat.directIntensity = 0.4;
      mat.environmentIntensity = 0.2;
      mat.maxSimultaneousLights = 3;
      sharedGantryCheckerMat = mat;
    }
    return sharedGantryCheckerMat;
  };

  const buildGantry = (
    name: string,
    x: number,
    z: number,
    rotY: number,
    title: string,
    _subtitle: string,
    bg: string,
    isStartFinish = false,
  ) => {
    const g = new TransformNode(name, scene);
    g.parent = worldRoot;
    const gy = groundHeightAt(x, z);
    g.position.set(x, gy, z);
    g.rotationQuaternion = Quaternion.RotationYawPitchRoll(rotY, 0, 0);
    const alwaysActiveMeshes: AbstractMesh[] = [];

    // Pillar Havok static colliders matching Blender tower positions (x = +/-9.2m)
    for (const sx of [-9.2, 9.2]) {
      addCylCol(
        `${name}_colPhys_${sx}`,
        x + sx * Math.cos(rotY),
        gy + 3.8,
        z - sx * Math.sin(rotY),
        0.55,
        8.2,
      );
    }

    gantryContainerPromise
      .then((container) => {
        if (scene.isDisposed) return;
        const inst = container.instantiateModelsToScene((srcName) => `${name}_${srcName}`, false);
        const root = inst.rootNodes[0] as TransformNode | undefined;
        if (!root) return;
        root.parent = g;
        root.position.set(0, 0, 0);
        const gantryMeshes: Mesh[] = [];
        for (const m of root.getChildMeshes()) {
          if (!(m instanceof Mesh)) continue;
          if (m.getTotalVertices() === 0) continue;
          const lowerName = (m.name || '').toLowerCase();
          // Legacy GLB fallback: ignore embedded static timer/LED screens (replaced by dynamic panels)
          if (lowerName.includes('gantry_leds') || lowerName.includes('gantry_panel')) {
            m.setEnabled(false);
            m.isVisible = false;
            continue;
          }
          const srcMat = m.material;
          if (srcMat) {
            const srcLower = (srcMat.name || '').toLowerCase();
            const isSigRed = lowerName.includes('sigred') || srcLower.includes('sigred');
            const isSigGreen = lowerName.includes('siggreen') || srcLower.includes('siggreen');
            let resolved: Material | null = null;
            if (isSigRed || isSigGreen) {
              if (isStartFinish) {
                // Start lights animate (countdown red/green) so they must be per-instance materials.
                const clonedRaw = srcMat.clone(`${name}_${srcMat.name}`);
                if (clonedRaw) {
                  resolved = clonedRaw;
                  if (resolved instanceof PBRMaterial) {
                    configureGantryMaterial(resolved, srcLower);
                  }
                }
              } else {
                // Sector gantries keep their signals dark/static: share two dormant materials.
                const slot = isSigRed ? 'red' : 'green';
                let shared = sharedGantrySigMats[slot];
                if (!shared) {
                  // Name intentionally does not contain 'sigred'/'siggreen' (dynamic patterns):
                  // these two dormant signal materials never change and can be frozen after warm-up.
                  const clonedRaw = srcMat.clone(`gantrySectorSignal${isSigRed ? 'Red' : 'Green'}`);
                  if (clonedRaw instanceof PBRMaterial) {
                    configureGantryMaterial(clonedRaw, srcLower);
                    if (isSigRed) {
                      clonedRaw.emissiveColor = Color3.FromHexString('#2a1212').toLinearSpace();
                      clonedRaw.emissiveIntensity = 0.22;
                      clonedRaw.albedoColor = Color3.FromHexString('#201212').toLinearSpace();
                    } else {
                      clonedRaw.emissiveColor = Color3.FromHexString('#122a1b').toLinearSpace();
                      clonedRaw.emissiveIntensity = 0.22;
                      clonedRaw.albedoColor = Color3.FromHexString('#121c15').toLinearSpace();
                    }
                    shared = clonedRaw;
                    sharedGantrySigMats[slot] = shared;
                  }
                }
                resolved = shared ?? null;
              }
            } else {
              // Structural gantry materials (steel, dark steel, concrete, flood, flag...) repeat on
              // every gantry with identical settings -> reuse a single clone per source material.
              const cacheKey = `${srcMat.getClassName()}|${srcLower}`;
              let shared = sharedGantryMatCache.get(cacheKey);
              if (!shared) {
                const clonedRaw = srcMat.clone(`${srcMat.name}_gantryShared`);
                if (clonedRaw) {
                  if (clonedRaw instanceof PBRMaterial) {
                    configureGantryMaterial(clonedRaw, srcLower);
                  }
                  shared = clonedRaw;
                  sharedGantryMatCache.set(cacheKey, shared);
                }
              }
              resolved = shared ?? null;
            }
            if (resolved) m.material = resolved;
            if (m.material instanceof PBRMaterial) {
              if (isStartFinish) {
                if (isSigRed) startSigRedMat = m.material;
                else if (isSigGreen) startSigGreenMat = m.material;
              }
            }
          }
          m.receiveShadows = true;
          m.isPickable = false;
          gantryMeshes.push(m);
        }
        const casters = gantryMeshes.filter((gm) => !/led|flood|sig/i.test(gm.name));
        registerShadowZone(x, z, 58, casters, false);
        for (const gm of gantryMeshes) {
          gm.alwaysSelectAsActiveMesh = true;
          gm.doNotSyncBoundingInfo = false;
          gm.computeWorldMatrix(true);
          gm.refreshBoundingInfo();
          alwaysActiveMeshes.push(gm);
        }
        // GLB comes in asynchronously after the sync world freeze pass: freeze its transforms and
        // static materials here (runtime signal/pod materials stay unfrozen via the name filters).
        freezeStaticSubtree(root, { freezeMaterials: true, freezeBounds: false });
        if (isStartFinish) {
          const prevPhase: GantryStartPhase = lastLightPhase || 'ready';
          const prevLit = lastLightLitRed >= 0 ? lastLightLitRed : 0;
          const prevGreen = lastLightIsGreen;
          lastLightPhase = '';
          lastScreenPhase = '';
          applyStartGantryState(prevPhase, prevLit, prevGreen, gantryStateBuf);
        }
        g.computeWorldMatrix(true);
      })
      .catch((err) => {
        if (!scene.isDisposed) {
          console.error(`Failed to load start_gantry.glb for ${name}:`, err);
        }
      });

    if (isStartFinish) {
      // Top centered race banner inside SponsorFrame (y = 7.45) — crisp 1024x320 mipmapped texture
      const bannerTex = new DynamicTexture(
        `${name}_bannerTex`,
        { width: 1024, height: 320 },
        scene,
        true,
        Texture.TRILINEAR_SAMPLINGMODE,
      );
      bannerTex.anisotropicFilteringLevel = maxAniso;
      drawStartBannerPanel(bannerTex, title, _subtitle, bg);

      const bannerMat = new PBRMaterial(`${name}_bannerMat`, scene);
      bannerMat.albedoColor = Color3.FromHexString('#0d1018').toLinearSpace();
      bannerMat.emissiveTexture = bannerTex;
      bannerMat.emissiveColor = new Color3(0.60, 0.60, 0.60);
      bannerMat.emissiveIntensity = 1.0;
      bannerMat.roughness = 0.92;
      bannerMat.metallic = 0.0;
      bannerMat.directIntensity = 0.05;
      bannerMat.environmentIntensity = 0.05;
      bannerMat.maxSimultaneousLights = 3;

      const bannerF = MeshBuilder.CreateBox(`${name}_bannerF`, { width: 6.4, height: 2.0, depth: 0.08 }, scene);
      bannerF.parent = g;
      bannerF.position.set(0, 7.45, 0.56);
      bannerF.material = bannerMat;

      const bannerB = MeshBuilder.CreateBox(`${name}_bannerB`, { width: 6.4, height: 2.0, depth: 0.08 }, scene);
      bannerB.parent = g;
      bannerB.position.set(0, 7.45, -0.56);
      bannerB.rotationQuaternion = Quaternion.RotationYawPitchRoll(Math.PI, 0, 0);
      bannerB.material = bannerMat;
      const bannerMerged = mergeStaticGroup(`${name}_banners`, [bannerF, bannerB], worldRoot, {
        receiveShadows: false,
      });
      if (bannerMerged) alwaysActiveMeshes.push(bannerMerged);

      // Checkered motorsport accent plates flanking the banner inside the truss
      const checkerMat = getSharedGantryCheckerMat();
      const checkerParts: Mesh[] = [];
      for (const cx of [-4.48, 4.48]) {
        for (const cz of [0.56, -0.56]) {
          const plate = MeshBuilder.CreateBox(
            `${name}_checker_${cx}_${cz}`,
            { width: 1.72, height: 0.92, depth: 0.06 },
            scene,
          );
          plate.parent = g;
          plate.position.set(cx, 7.45, cz);
          if (cz < 0) plate.rotationQuaternion = Quaternion.RotationYawPitchRoll(Math.PI, 0, 0);
          plate.material = checkerMat;
          checkerParts.push(plate);
        }
      }
      const checkerMerged = mergeStaticGroup(`${name}_checkers`, checkerParts, worldRoot, {
        receiveShadows: false,
      });
      if (checkerMerged) {
        alwaysActiveMeshes.push(checkerMerged);
      }

      // Single centered digital chronometer panel (MM:SS.cc) — crisp 7-seg digits, mipmapped
      startChronoTex = new DynamicTexture(
        `${name}_chronoTex`,
        { width: 1024, height: 320 },
        scene,
        true,
        Texture.TRILINEAR_SAMPLINGMODE,
      );
      startChronoTex.anisotropicFilteringLevel = maxAniso;
      lastStartChronoStr = '00:00.00';
      drawStartChronoPanel(startChronoTex, '00:00.00');

      const chronoMat = new PBRMaterial(`${name}_chronoMat`, scene);
      chronoMat.albedoColor = Color3.FromHexString('#090d14').toLinearSpace();
      chronoMat.emissiveTexture = startChronoTex;
      chronoMat.emissiveColor = new Color3(0.64, 0.64, 0.64);
      chronoMat.emissiveIntensity = 1.0;
      chronoMat.roughness = 0.92;
      chronoMat.metallic = 0.0;
      chronoMat.directIntensity = 0.05;
      chronoMat.environmentIntensity = 0.05;
      chronoMat.maxSimultaneousLights = 3;

      const chronoScreenF = MeshBuilder.CreateBox(
        `${name}_chronoF`,
        { width: 5.76, height: 1.8, depth: 0.08 },
        scene,
      );
      chronoScreenF.parent = g;
      chronoScreenF.position.set(0, 5.56, 0.27);
      chronoScreenF.material = chronoMat;

      const chronoScreenB = MeshBuilder.CreateBox(
        `${name}_chronoB`,
        { width: 5.76, height: 1.8, depth: 0.08 },
        scene,
      );
      chronoScreenB.parent = g;
      chronoScreenB.position.set(0, 5.56, -0.27);
      chronoScreenB.rotationQuaternion = Quaternion.RotationYawPitchRoll(Math.PI, 0, 0);
      chronoScreenB.material = chronoMat;
      const chronoMerged = mergeStaticGroup(`${name}_chronoFB`, [chronoScreenF, chronoScreenB], worldRoot, {
        receiveShadows: false,
      });
      if (chronoMerged) alwaysActiveMeshes.push(chronoMerged);

      // Mount prominent 5-Pod Motorsport Race Start Light Bridge cleanly below the chronometer
      const bridgeHousingMat = new PBRMaterial(`${name}_lightBridgeHousingMat`, scene);
      bridgeHousingMat.albedoColor = Color3.FromHexString('#161a22').toLinearSpace();
      bridgeHousingMat.emissiveColor = Color3.FromHexString('#18202c').toLinearSpace();
      bridgeHousingMat.emissiveIntensity = 0.4;
      bridgeHousingMat.roughness = 0.7;
      bridgeHousingMat.metallic = 0.2;
      bridgeHousingMat.backFaceCulling = true;
      bridgeHousingMat.maxSimultaneousLights = 3;

      const housingParts: Mesh[] = [];
      const lightBarY = 3.98;
      // Dark housing behind the chronometer screens (gives solid depth + blocks see-through)
      const chronoBack = MeshBuilder.CreateBox(
        `${name}_chronoBack`,
        { width: 6.16, height: 2.1, depth: 0.46 },
        scene,
      );
      chronoBack.parent = g;
      chronoBack.position.set(0, 5.56, 0);
      chronoBack.material = bridgeHousingMat;
      housingParts.push(chronoBack);

      const lightBar = MeshBuilder.CreateBox(
        `${name}_lightBar`,
        { width: 7.8, height: 1.06, depth: 0.58 },
        scene,
      );
      lightBar.parent = g;
      lightBar.position.set(0, lightBarY, 0);
      lightBar.material = bridgeHousingMat;
      housingParts.push(lightBar);

      for (const hx of [-2.7, 2.7]) {
        const hanger = MeshBuilder.CreateBox(
          `${name}_lightHanger_${hx}`,
          { width: 0.18, height: 0.3, depth: 0.34 },
          scene,
        );
        hanger.parent = g;
        hanger.position.set(hx, 4.62, 0);
        hanger.material = bridgeHousingMat;
        housingParts.push(hanger);
      }

      // Order left-to-right from the starting grid perspective (+X is screen left in RHS)
      const podOffsets = [2.8, 1.4, 0, -1.4, -2.8];
      for (let idx = 0; idx < podOffsets.length; idx++) {
        const px = podOffsets[idx];
        for (const side of [-1, 1]) {
          const rim = MeshBuilder.CreateCylinder(
            `${name}_podRim_${idx}_${side}`,
            { diameter: 0.82, height: 0.06, tessellation: 20 },
            scene,
          );
          rim.parent = g;
          rim.position.set(px, lightBarY, side * 0.305);
          rim.rotation.x = Math.PI * 0.5;
          rim.material = bridgeHousingMat;
          housingParts.push(rim);
        }

        const podMat = new PBRMaterial(`${name}_podMat_${idx}`, scene);
        podMat.albedoColor = Color3.FromHexString('#14171d').toLinearSpace();
        podMat.emissiveColor = Color3.FromHexString('#2e0a0a').toLinearSpace();
        podMat.emissiveIntensity = 0.16;
        podMat.roughness = 0.55;
        podMat.metallic = 0.0;
        podMat.environmentIntensity = 0.15;
        podMat.directIntensity = 0.5;
        podMat.backFaceCulling = true;
        podMat.maxSimultaneousLights = 3;
        startPodMats.push(podMat);

        for (const side of [-1, 1]) {
          const lens = MeshBuilder.CreateCylinder(
            `${name}_podLens_${idx}_${side > 0 ? 'B' : 'F'}`,
            { diameter: 0.64, height: 0.07, tessellation: 20 },
            scene,
          );
          lens.parent = g;
          lens.position.set(px, lightBarY, side * 0.335);
          lens.rotation.x = Math.PI * 0.5;
          lens.material = podMat;
          alwaysActiveMeshes.push(lens);
        }
      }
      const housingMerged = mergeStaticGroup(`${name}_lightBridgeHousing`, housingParts, worldRoot, {
        receiveShadows: false,
      });
      if (housingMerged) alwaysActiveMeshes.push(housingMerged);

      if (!isSoftwareGl) {
        startSignalLight = new PointLight('startSignalLight', new Vector3(0, lightBarY - 0.85, -2.5), scene);
        startSignalLight.parent = g;
        startSignalLight.range = 34;
        startSignalLight.intensity = 0;
        startSignalLight.setEnabled(true);
      }

      applyStartGantryState('ready', 0, false);
    } else {
      // Live functional sector timing & chronometer scoreboards across the circuit
      const sectorTex = new DynamicTexture(
        `${name}_sectorTex`,
        { width: 1024, height: 320 },
        scene,
        true,
        Texture.TRILINEAR_SAMPLINGMODE,
      );
      sectorTex.anisotropicFilteringLevel = maxAniso;
      const accent = bg === '#14532d' ? '#4ade80' : bg === '#7c2d12' ? '#fb923c' : '#38bdf8';
      drawTimingScoreboard(sectorTex, title, defaultGantryTelemetry, accent);
      sectorScoreboards.push({
        tex: sectorTex,
        title,
        accent,
        x,
        z,
        lastDrawMs: 0,
        lastPhase: '',
        lastLitRed: -1,
        lastGreen: false,
        lastLap: -1,
        lastPos: -1,
        lastFinished: false,
      });

      const signMat = new PBRMaterial(`${name}_signMat`, scene);
      signMat.albedoColor = Color3.FromHexString('#090d14').toLinearSpace();
      signMat.emissiveTexture = sectorTex;
      signMat.emissiveColor = new Color3(0.64, 0.64, 0.64);
      signMat.emissiveIntensity = 1.0;
      signMat.roughness = 0.92;
      signMat.metallic = 0.0;
      signMat.directIntensity = 0.05;
      signMat.environmentIntensity = 0.05;
      signMat.maxSimultaneousLights = 3;

      const signF = MeshBuilder.CreateBox(`${name}_signF`, { width: 6.4, height: 2.0, depth: 0.08 }, scene);
      signF.parent = g;
      signF.position.set(0, 7.45, 0.56);
      signF.material = signMat;

      const signB = MeshBuilder.CreateBox(`${name}_signB`, { width: 6.4, height: 2.0, depth: 0.08 }, scene);
      signB.parent = g;
      signB.position.set(0, 7.45, -0.56);
      signB.rotationQuaternion = Quaternion.RotationYawPitchRoll(Math.PI, 0, 0);
      signB.material = signMat;
      const signMerged = mergeStaticGroup(`${name}_signFB`, [signF, signB], worldRoot, {
        receiveShadows: false,
      });
      if (signMerged) alwaysActiveMeshes.push(signMerged);

      // Checkered accent plates flanking the sector scoreboard
      const checkerMat = getSharedGantryCheckerMat();
      const checkerParts: Mesh[] = [];
      for (const cx of [-4.48, 4.48]) {
        for (const cz of [0.56, -0.56]) {
          const plate = MeshBuilder.CreateBox(
            `${name}_checker_${cx}_${cz}`,
            { width: 1.72, height: 0.92, depth: 0.06 },
            scene,
          );
          plate.parent = g;
          plate.position.set(cx, 7.45, cz);
          if (cz < 0) plate.rotationQuaternion = Quaternion.RotationYawPitchRoll(Math.PI, 0, 0);
          plate.material = checkerMat;
          checkerParts.push(plate);
        }
      }
      const checkerMerged = mergeStaticGroup(`${name}_checkers`, checkerParts, worldRoot, {
        receiveShadows: false,
      });
      if (checkerMerged) alwaysActiveMeshes.push(checkerMerged);
    }

    // Gantry meshes are few: skip frustum culling entirely so they can never pop out at any
    // camera angle/distance, and keep their bounds synced (never frozen).
    const markActive = () => {
      for (const m of alwaysActiveMeshes) {
        if (m.isDisposed()) continue;
        m.alwaysSelectAsActiveMesh = true;
        m.doNotSyncBoundingInfo = false;
        m.isPickable = false;
      }
    };
    markActive();
    // Also re-apply once asynchronous merged/screen meshes exist.
    const reapplyActive = () => {
      markActive();
      for (const child of g.getChildMeshes(false)) {
        if (!child.isDisposed()) {
          child.alwaysSelectAsActiveMesh = true;
          child.doNotSyncBoundingInfo = false;
        }
      }
    };
    setTimeout(reapplyActive, 1500);
    setTimeout(reapplyActive, 4000);
  };

  const findNearestCurvePose = (targetX: number, targetZ: number) => {
    let bestT = 0;
    let bestDist = Infinity;
    for (let i = 0; i < 400; i++) {
      const t = i / 400;
      const pt = getCurvePointAt(t);
      const d = Math.hypot(pt.x - targetX, pt.z - targetZ);
      if (d < bestDist) {
        bestDist = d;
        bestT = t;
      }
    }
    const p = getCurvePointAt(bestT);
    const tan = getCurveTangentAt(bestT);
    return { t: bestT, x: p.x, z: p.z, yaw: Math.atan2(tan.x, tan.z), tan };
  };

  buildGantry('gantryStart', 0, 24, 0, 'CLASSIC RACING', activeMap.startBannerSubtitle, '#7f1d1d', true);
  const northBridgeSample = spine.length > 0 ? spine[spine.length - 1] : null;
  if (activeMap.sectors.length > 0) {
    // Sector gantries are defined by lap progress in mapDefs.ts (desert & alpine; coast uses landmark poses below)
    activeMap.sectors.forEach((sec, idx) => {
      const t = (FINISH_T + sec.progress) % 1;
      const pt = getCurvePointAt(t);
      const tg = getCurveTangentAt(t);
      buildGantry(`gantrySector${idx}`, pt.x, pt.z, Math.atan2(tg.x, tg.z), sec.title, sec.subtitle, sec.color);
    });
  } else {
    const summitPose = findNearestCurvePose(235, 505);
    buildGantry('gantrySummit', summitPose.x, summitPose.z, summitPose.yaw, 'SETOR 1 · SERRA DO CANYON', 'SWITCHBACKS · ALTITUDE 720m', '#14532d');
    const southPose = findNearestCurvePose(22, -428);
    buildGantry('gantrySouth', southPose.x, southPose.z, southPose.yaw, 'SETOR 2 · CURVAS DO SUL', 'TRECHO TÉCNICO · RETORNO', '#7c2d12');

    if (northBridgeSample) {
      buildGantry('gantryBridge', northBridgeSample.x, northBridgeSample.z, Math.atan2(northBridgeSample.tanX, northBridgeSample.tanZ), 'SETOR 3 · PONTE DA BAÍA', 'VIA COSTEIRA SUL', '#1e3a8a');
    }
  }

  // 8b. Checkered Start/Finish Line & Grid Markings
  const checkerMat = new PBRMaterial('checkerMat', scene);
  checkerMat.albedoTexture = createCheckeredLineTexture(scene, maxAniso);
  checkerMat.roughness = 0.58;
  checkerMat.metallic = 0.05;
  checkerMat.backFaceCulling = false;
  checkerMat.zOffset = 0;
  checkerMat.zOffsetUnits = -5;

  const finishStrip = MeshBuilder.CreateGround(
    'finishStrip',
    { width: ROAD_WIDTH - 0.4, height: 2.8, subdivisions: 1 },
    scene,
  );
  finishStrip.parent = worldRoot;
  finishStrip.position.set(0, groundHeightAt(0, 24) + 0.048, 24);
  finishStrip.material = checkerMat;
  finishStrip.receiveShadows = true;

  const gridLineMat = new PBRMaterial('gridLineMat', scene);
  gridLineMat.albedoColor = Color3.FromHexString('#e2e8f0').toLinearSpace();
  gridLineMat.roughness = 0.6;
  gridLineMat.metallic = 0.05;
  gridLineMat.zOffset = 0;
  gridLineMat.zOffsetUnits = -5;

  const gridBarMeshes: Mesh[] = [];
  for (const [gx, gz] of [
    [-3.2, 15.2],
    [3.2, 12.7],
    [0, 2.7],
    [-3.2, -3.8],
    [3.2, -6.3],
  ] as Array<[number, number]>) {
    const boxBar = MeshBuilder.CreateGround(
      `gridBar_${gx}_${gz}`,
      { width: 2.6, height: 0.16, subdivisions: 1 },
      scene,
    );
    boxBar.parent = worldRoot;
    boxBar.position.set(gx, groundHeightAt(gx, gz) + 0.048, gz);
    boxBar.material = gridLineMat;
    gridBarMeshes.push(boxBar);
  }
  mergeStaticGroup('gridBars', gridBarMeshes, worldRoot, { receiveShadows: false });

  // 8c. Low-Poly Trackside Grandstand Stadiums (Thin Instanced) generated via Blender CLI
  const grandstandTransforms: Array<{ pos: Vector3; yaw: number }> = [
    { pos: new Vector3(18.5, groundHeightAt(18.5, 22), 22), yaw: Math.PI * 0.5 },
    { pos: new Vector3(-23.5, groundHeightAt(-23.5, 12), 12), yaw: -Math.PI * 0.5 },
  ];

  const loadGrandstandThinPart = (
    prefix: string,
    fileName: string,
    options: {
      localPos?: Vector3;
      localYaw?: number;
      shadowGen?: ShadowGenerator | null;
      castShadows?: boolean;
      receiveShadows?: boolean;
      onMeshesReady?: (meshes: AbstractMesh[]) => void;
    },
  ) => {
    const castShadows = options.castShadows ?? true;
    const receiveShadows = options.receiveShadows ?? true;
    importGlbMeshes(ASSET_MODELS_DIR, fileName, scene)
      .then((result) => {
        const rootMesh = result.meshes[0];
        if (!rootMesh) return;
        const tempOrigin = new TransformNode(`${prefix}Origin`, scene);
        const holder = new TransformNode(`${prefix}Holder`, scene);
        holder.parent = tempOrigin;
        if (options.localPos) {
          holder.position.copyFrom(options.localPos);
        }
        if (options.localYaw) {
          holder.rotationQuaternion = Quaternion.RotationYawPitchRoll(options.localYaw, 0, 0);
        }
        rootMesh.parent = holder;
        rootMesh.position.set(0, 0, 0);

        for (const m of result.meshes) {
          if (m.material && 'maxSimultaneousLights' in m.material) {
            (m.material as any).maxSimultaneousLights = 4;
          }
        }
        aplicarEstiloLowPoly(result.meshes, {
          isCarro: false,
          gerarSombra: castShadows,
          receberSombra: receiveShadows,
          shadowGenerator: castShadows ? (options.shadowGen ?? null) : null,
        });
        options.onMeshesReady?.(result.meshes);

        tempOrigin.computeWorldMatrix(true);
        holder.computeWorldMatrix(true);
        const consolidated = consolidateGlbMeshesByMaterial(prefix, result.meshes, worldRoot, {
          receiveShadows,
          castShadows,
          shadowGenerator: castShadows ? (options.shadowGen ?? null) : null,
        });

        const thinMeshes = new Set<Mesh>(consolidated);
        for (const raw of result.meshes) {
          if (
            raw instanceof Mesh &&
            !raw.isDisposed() &&
            raw.isEnabled() &&
            raw.isVisible &&
            raw.getTotalVertices() > 0 &&
            !raw.skeleton
          ) {
            thinMeshes.add(raw);
          }
        }

        for (const m of thinMeshes) {
          if (m.isDisposed()) continue;
          if (m.parent !== worldRoot) {
            m.computeWorldMatrix(true);
            m.bakeTransformIntoVertices(m.computeWorldMatrix(true));
            m.parent = worldRoot;
            m.position.set(0, 0, 0);
            m.rotationQuaternion = null;
            m.rotation.set(0, 0, 0);
            m.scaling.set(1, 1, 1);
          }
          m.isPickable = false;
          m.receiveShadows = receiveShadows;
          m.doNotSyncBoundingInfo = false;
          applyThinInstances(m, grandstandTransforms, true);
          freezeStaticSubtree(m, { freezeMaterials: true, freezeBounds: false });
        }

        tempOrigin.dispose();
      })
      .catch((err) => {
        if (!scene.isDisposed) {
          console.error(`Failed to load ${fileName} from Blender:`, err);
        }
      });
  };

  loadGrandstandThinPart('grandstand', 'grandstand.glb', {});

  // Low-poly faceted 30m Jersey concrete safety barrier generated via Blender CLI
  loadGrandstandThinPart('gsBarrier', 'grandstand_jersey_barrier.glb', {
    localPos: new Vector3(0, 0.02, -5.7),
    localYaw: Math.PI / 2,
    onMeshesReady: (meshes) => {
      for (const m of meshes) {
        if (m.name.includes('Body') && m.material instanceof PBRMaterial) {
          m.material.albedoColor = Color3.FromHexString('#c7beb4').toLinearSpace();
          m.material.roughness = 0.92;
          m.material.metallic = 0.0;
        }
      }
    },
  });

  const tuneFenceMeshes = (meshes: ReadonlyArray<AbstractMesh>) => {
    const seen = new Set<PBRMaterial>();
    for (const m of meshes) {
      const mat = m.material;
      if (!(mat instanceof PBRMaterial) || seen.has(mat)) continue;
      seen.add(mat);
      mat.enableSpecularAntiAliasing = true;
      mat.maxSimultaneousLights = 4;
      mat.roughness = Math.max(mat.roughness ?? 0.7, 0.58);
      mat.specularIntensity = Math.min(mat.specularIntensity ?? 0.35, 0.35);
      if (mat.albedoTexture) {
        mat.albedoTexture.anisotropicFilteringLevel = maxAniso;
      }
      if (
        mat.opacityTexture ||
        mat.albedoTexture?.hasAlpha ||
        mat.transparencyMode === PBRMaterial.PBRMATERIAL_ALPHABLEND ||
        mat.transparencyMode === PBRMaterial.PBRMATERIAL_ALPHATEST
      ) {
        const useEmbedded = Boolean(mat.albedoTexture?.hasAlpha);
        mat.useAlphaFromAlbedoTexture = useEmbedded;
        if (useEmbedded) mat.opacityTexture = null;
        mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
        mat.alphaCutOff = 0.45;
        mat.disableDepthWrite = false;
        mat.needDepthPrePass = false;
      }
    }
  };

  // Low-poly 3D diamond-lattice debris catch-fence generated via Blender CLI
  loadGrandstandThinPart('gsFence', 'grandstand_fence.glb', {
    localPos: new Vector3(0, 1.07, -5.7),
    localYaw: Math.PI / 2,
    castShadows: false,
    receiveShadows: false,
    onMeshesReady: tuneFenceMeshes,
  });

  addBoxCol('grandstandCol', 18.5, groundHeightAt(18.5, 22) + 3, 22, 32.2, 9, 11.2, Math.PI * 0.5);
  addBoxCol('grandstandWestCol', -23.5, groundHeightAt(-23.5, 12) + 3, 12, 32.2, 9, 11.2, -Math.PI * 0.5);

  // 8d. Architectural 3-Level Race Control Tower
  const tower = new TransformNode('ControlTower', scene);
  tower.parent = worldRoot;
  const towerY = groundHeightAt(15.5, -4);
  tower.position.set(15.5, towerY, -4);
  tower.rotationQuaternion = Quaternion.RotationYawPitchRoll(-Math.PI * 0.5, 0, 0);

  // Level 1: Reinforced concrete plinth & entrance foyer
  const towerPlinth = MeshBuilder.CreateBox('towerPlinth', { width: 5.4, height: 2.2, depth: 5.4 }, scene);
  towerPlinth.parent = tower;
  towerPlinth.position.set(0, 1.1, 0);
  towerPlinth.material = concreteMat;

  // Glass entrance doors with aluminum frame
  const doorMat = new PBRMaterial('towerDoorMat', scene);
  doorMat.albedoColor = Color3.FromHexString('#2e8ec4').toLinearSpace();
  doorMat.roughness = 0.12;
  doorMat.metallic = 0.7;
  const towerDoor = MeshBuilder.CreateBox('towerDoor', { width: 1.8, height: 1.8, depth: 0.12 }, scene);
  towerDoor.parent = tower;
  towerDoor.position.set(0, 1.1, -2.75);
  towerDoor.material = doorMat;

  // Level 2: Media & Steward Gallery with Cantilevered Catwalk
  const towerShaft = MeshBuilder.CreateBox('towerShaft', { width: 3.4, height: 6.4, depth: 3.4 }, scene);
  towerShaft.parent = tower;
  towerShaft.position.set(0, 5.4, 0);
  towerShaft.material = steelMat;

  const catwalk = MeshBuilder.CreateBox('towerCatwalk', { width: 5.2, height: 0.22, depth: 5.2 }, scene);
  catwalk.parent = tower;
  catwalk.position.set(0, 7.8, 0);
  catwalk.material = steelMat;
  mergeStaticGroup('towerSteelFrame', [towerShaft, catwalk], worldRoot, { receiveShadows: false });

  // Catwalk yellow safety railing
  const towerRails: Mesh[] = [];
  for (const s of [-2.45, 2.45]) {
    const railZ = MeshBuilder.CreateBox(`towerRailZ_${s}`, { width: 5.1, height: 0.95, depth: 0.08 }, scene);
    railZ.parent = tower;
    railZ.position.set(0, 8.35, s);
    railZ.material = yellowSafetyMat;
    towerRails.push(railZ);

    const railX = MeshBuilder.CreateBox(`towerRailX_${s}`, { width: 0.08, height: 0.95, depth: 5.1 }, scene);
    railX.parent = tower;
    railX.position.set(s, 8.35, 0);
    railX.material = yellowSafetyMat;
    towerRails.push(railX);
  }
  mergeStaticGroup('towerSafetyRails', towerRails, worldRoot, { receiveShadows: false });

  // Level 3: Panoramic Hexagonal Observation Bridge with Outward-Angled Tinted Glass
  const boothCore = MeshBuilder.CreateCylinder(
    'boothCore',
    { diameterTop: 5.8, diameterBottom: 5.0, height: 2.8, tessellation: 8 },
    scene,
  );
  boothCore.parent = tower;
  boothCore.position.set(0, 9.8, 0);
  boothCore.material = darkGlassMat;

  // Architectural overhanging sun-visor roof
  const towerRoof = MeshBuilder.CreateCylinder(
    'towerRoof',
    { diameterTop: 6.4, diameterBottom: 6.0, height: 0.45, tessellation: 8 },
    scene,
  );
  towerRoof.parent = tower;
  towerRoof.position.set(0, 11.4, 0);
  towerRoof.material = redTrimMat;

  // Communications Mast, Satellite Dish & Aeronautical Beacons
  const towerMast = MeshBuilder.CreateCylinder(
    'towerMast',
    { diameterTop: 0.12, diameterBottom: 0.26, height: 4.5, tessellation: 8 },
    scene,
  );
  towerMast.parent = tower;
  towerMast.position.set(0, 13.6, 0);
  towerMast.material = aluminumMat;

  // Circular microwave satellite dish
  const dish = MeshBuilder.CreateCylinder(
    'towerDish',
    { diameterTop: 1.4, diameterBottom: 1.2, height: 0.25, tessellation: 12 },
    scene,
  );
  dish.bakeTransformIntoVertices(Matrix.RotationX(Math.PI * 0.35));
  dish.parent = tower;
  dish.position.set(0.65, 12.8, 0.4);
  dish.material = aluminumMat;
  mergeStaticGroup('towerMastAndDish', [towerMast, dish], worldRoot, { receiveShadows: false });

  // Dual flashing hazard beacons
  const towerBeaconL = MeshBuilder.CreateSphere('towerBeaconL', { diameter: 0.42, segments: 8 }, scene);
  towerBeaconL.parent = tower;
  towerBeaconL.position.set(-0.35, 15.8, 0);
  towerBeaconL.material = bridgeAmberMat;

  const towerBeaconR = MeshBuilder.CreateSphere('towerBeaconR', { diameter: 0.42, segments: 8 }, scene);
  towerBeaconR.parent = tower;
  towerBeaconR.position.set(0.35, 15.8, 0);
  towerBeaconR.material = redBeaconMat;

  // Live digital LED timing scoreboards on the Control Tower (facing the track & approaching pit straight)
  towerLedTex = new DynamicTexture('towerLedTex', { width: 1024, height: 320 }, scene, true, Texture.TRILINEAR_SAMPLINGMODE);
  towerLedTex.anisotropicFilteringLevel = maxAniso;
  drawTimingScoreboard(towerLedTex, 'TORRE DE CRONOMETRAGEM', defaultGantryTelemetry, '#38bdf8');
  const towerSignMat = new PBRMaterial('towerSignMat', scene);
  towerSignMat.albedoColor = Color3.FromHexString('#090d14').toLinearSpace();
  towerSignMat.emissiveTexture = towerLedTex;
  towerSignMat.emissiveColor = new Color3(0.64, 0.64, 0.64);
  towerSignMat.emissiveIntensity = 1.0;
  towerSignMat.roughness = 0.92;
  towerSignMat.metallic = 0.0;
  towerSignMat.directIntensity = 0.05;
  towerSignMat.environmentIntensity = 0.05;

  const towerSignTrack = MeshBuilder.CreateBox('towerSign', { width: 4.8, height: 1.55, depth: 0.22 }, scene);
  towerSignTrack.parent = tower;
  towerSignTrack.position.set(0, 5.6, 1.82);
  towerSignTrack.material = towerSignMat;

  const towerSignApproach = MeshBuilder.CreateBox('towerSignApproach', { width: 4.8, height: 1.55, depth: 0.22 }, scene);
  towerSignApproach.parent = tower;
  towerSignApproach.position.set(-1.82, 5.6, 0);
  towerSignApproach.rotationQuaternion = Quaternion.RotationYawPitchRoll(-Math.PI * 0.5, 0, 0);
  towerSignApproach.material = towerSignMat;
  mergeStaticGroup('towerSigns_signF', [towerSignTrack, towerSignApproach], worldRoot, {
    receiveShadows: false,
  });

  addBoxCol('towerCol', 15.5, towerY + 3.5, -4, 5.4, 9, 5.4, -Math.PI * 0.5);

  // 8e. Sponsor-Branded Pit Wall, Debris Catch-Fencing & Wrapped Tire Barriers
  const pitWallY = groundHeightAt(9.4, 12);
  const pitWall = MeshBuilder.CreateBox('pitWall', { width: 0.78, height: 1.15, depth: 62 }, scene);
  pitWall.parent = worldRoot;
  pitWall.position.set(9.4, pitWallY + 0.58, 12);
  pitWall.material = concreteMat;
  pitWall.receiveShadows = true;
  addBoxCol('pitWallCol', 9.4, pitWallY + 2, 12, 0.9, 6, 62);

  // Red safety wall top cap + continuous trackside sponsor fascia panels
  const pitCap = MeshBuilder.CreateBox('pitCap', { width: 0.84, height: 0.1, depth: 62 }, scene);
  pitCap.parent = pitWall;
  pitCap.position.set(0, 0.62, 0);
  pitCap.material = redTrimMat;

  const pitWallSponsorMat = new PBRMaterial('pitWallSponsorMat', scene);
  pitWallSponsorMat.albedoTexture = createCircuitSponsorStripTexture(scene, 'pitWallSponsorTex', maxAniso, 4);
  pitWallSponsorMat.roughness = 0.44;
  pitWallSponsorMat.metallic = 0.08;
  pitWallSponsorMat.maxSimultaneousLights = 4;

  const pitWallFaceUV = [
    new Vector4(0, 0, 1, 1),
    new Vector4(1, 1, 0, 0),
    new Vector4(0, 0, 1, 1),
    new Vector4(0, 0, 1, 1),
    new Vector4(0, 0, 1, 1),
    new Vector4(0, 0, 1, 1),
  ];
  const pitSponsorFascia = MeshBuilder.CreateBox(
    'pitSponsorFascia',
    { width: 61.6, height: 0.98, depth: 0.86, faceUV: pitWallFaceUV },
    scene,
  );
  pitSponsorFascia.parent = pitWall;
  pitSponsorFascia.position.set(0, 0.02, 0);
  pitSponsorFascia.rotationQuaternion = Quaternion.RotationYawPitchRoll(Math.PI * 0.5, 0, 0);
  pitSponsorFascia.material = pitWallSponsorMat;
  pitSponsorFascia.receiveShadows = true;
  registerShadowZone(9.4, 12, 62, [pitWall], true);

  // Continuous 60m low-poly 3D diamond-lattice catch fence atop the pit wall (leaning toward track -X)
  importGlbMeshes(ASSET_MODELS_DIR, 'pit_wall_fence.glb', scene)
    .then((result) => {
      const rootMesh = result.meshes[0];
      if (rootMesh) {
        const pitFenceHolder = new TransformNode('pitWall_fenceHolder', scene);
        pitFenceHolder.parent = pitWall;
        pitFenceHolder.position.set(0, 0.67, 0);
        pitFenceHolder.rotationQuaternion = Quaternion.RotationYawPitchRoll(Math.PI, 0, 0);
        rootMesh.parent = pitFenceHolder;
        rootMesh.position.set(0, 0, 0);
        for (const m of result.meshes) {
          if (m.material && 'maxSimultaneousLights' in m.material) {
            (m.material as any).maxSimultaneousLights = 4;
          }
        }
        aplicarEstiloLowPoly(result.meshes, {
          isCarro: false,
          gerarSombra: false,
          receberSombra: false,
          shadowGenerator: null,
        });
        tuneFenceMeshes(result.meshes);
        consolidateGlbMeshesByMaterial('pitWallFence', result.meshes, worldRoot, {
          receiveShadows: false,
          castShadows: false,
          shadowGenerator: null,
        });
        freezeStaticSubtree(pitWall, { freezeMaterials: false, freezeBounds: true });
      }
    })
    .catch((err) => {
      if (!scene.isDisposed) {
        console.error('Failed to load pit_wall_fence.glb from Blender:', err);
      }
    });

  // West Pit-Entry Flanking Sponsor Walls & Catch Fences (keeping z = -14..20 open for pit entry!)
  const westWallSegments: Array<{ name: string; zCenter: number; depth: number; uScale: number }> = [
    { name: 'westPitWallSouth', zCenter: -18.2, depth: 8.2, uScale: 1 },
    { name: 'westPitWallNorth', zCenter: 29.0, depth: 18.0, uScale: 2 },
  ];
  const pitSponsorMeshes: Mesh[] = [pitSponsorFascia];
  const pitCapMeshes: Mesh[] = [pitCap];
  for (const seg of westWallSegments) {
    const wy = groundHeightAt(-10.8, seg.zCenter);
    const wWallAnchor = new TransformNode(`${seg.name}_anchor`, scene);
    wWallAnchor.parent = worldRoot;
    wWallAnchor.position.set(-10.8, wy + 0.55, seg.zCenter);

    const wWallU = seg.uScale / 4;
    const wWallFaceUV = [
      new Vector4(0, 0, wWallU, 1),
      new Vector4(wWallU, 1, 0, 0),
      new Vector4(0, 0, wWallU, 1),
      new Vector4(0, 0, wWallU, 1),
      new Vector4(0, 0, wWallU, 1),
      new Vector4(0, 0, wWallU, 1),
    ];
    const wWall = MeshBuilder.CreateBox(
      `${seg.name}_body`,
      { width: seg.depth, height: 1.1, depth: 0.68, faceUV: wWallFaceUV },
      scene,
    );
    wWall.parent = wWallAnchor;
    wWall.position.set(0, 0, 0);
    wWall.rotationQuaternion = Quaternion.RotationYawPitchRoll(Math.PI * 0.5, 0, 0);
    wWall.material = pitWallSponsorMat;
    wWall.receiveShadows = true;
    pitSponsorMeshes.push(wWall);

    const wCap = MeshBuilder.CreateBox(`${seg.name}_cap`, { width: 0.74, height: 0.1, depth: seg.depth }, scene);
    wCap.parent = wWallAnchor;
    wCap.position.set(0, 0.6, 0);
    wCap.material = redTrimMat;
    pitCapMeshes.push(wCap);

    const fenceModel = seg.name === 'westPitWallSouth' ? 'west_pit_fence_south.glb' : 'west_pit_fence_north.glb';
    importGlbMeshes(ASSET_MODELS_DIR, fenceModel, scene)
      .then((result) => {
        const rootMesh = result.meshes[0];
        if (rootMesh) {
          const wFenceHolder = new TransformNode(`${seg.name}_fenceHolder`, scene);
          wFenceHolder.parent = wWallAnchor;
          wFenceHolder.position.set(0, 0.65, 0);
          rootMesh.parent = wFenceHolder;
          rootMesh.position.set(0, 0, 0);
          for (const m of result.meshes) {
            if (m.material && 'maxSimultaneousLights' in m.material) {
              (m.material as any).maxSimultaneousLights = 4;
            }
          }
          aplicarEstiloLowPoly(result.meshes, {
            isCarro: false,
            gerarSombra: false,
            receberSombra: false,
            shadowGenerator: null,
          });
          tuneFenceMeshes(result.meshes);
          consolidateGlbMeshesByMaterial(seg.name, result.meshes, worldRoot, {
            receiveShadows: false,
            castShadows: false,
            shadowGenerator: null,
          });
          freezeStaticSubtree(wFenceHolder, { freezeMaterials: false, freezeBounds: true });
        }
      })
      .catch((err) => {
        if (!scene.isDisposed) {
          console.error(`Failed to load ${fenceModel} from Blender:`, err);
        }
      });
  }
  const pitSponsorMerged = mergeStaticGroup('pitSponsorWalls', pitSponsorMeshes, worldRoot, {
    receiveShadows: true,
    castShadows: false,
  });
  const pitCapsMerged = mergeStaticGroup('pitWallCaps', pitCapMeshes, worldRoot, {
    receiveShadows: false,
    castShadows: false,
  });
  void pitSponsorMerged;
  void pitCapsMerged;

  // Heavy-duty wrapped tire barrier bundles (3 layers of tires)
  const tireMesh = MeshBuilder.CreateCylinder(
    'tireBarriers',
    { diameter: 0.94, height: 0.36, tessellation: 12 },
    scene,
  );
  tireMesh.bakeTransformIntoVertices(Matrix.Translation(0, 0.18, 0));
  tireMesh.parent = worldRoot;
  const tireMat = new PBRMaterial('tireBarrierMat', scene);
  tireMat.albedoColor = Color3.White();
  tireMat.bumpTexture = createPbrRubberTireNormalTexture(scene, maxAniso);
  tireMat.invertNormalMapX = false;
  tireMat.invertNormalMapY = false;
  tireMat.roughness = 0.88;
  tireMat.metallic = 0.02;
  tireMesh.material = tireMat;

  const tireSpots: Array<[number, number]> = [];
  for (let z = -20; z <= 38; z += 2.2) {
    tireSpots.push([10.4, z]);
    if (z < -14 || (z > 20 && Math.abs(z - 24) > 1.8)) tireSpots.push([-9.8, z]);
  }
  const tireInstances: Array<{ pos: Vector3; color: [number, number, number] }> = [];
  for (let i = 0; i < tireSpots.length; i++) {
    const [tx, tz] = tireSpots[i];
    const baseH = groundHeightAt(tx, tz);
    const col: [number, number, number] = i % 2 === 0 ? [0.78, 0.12, 0.12] : [0.92, 0.93, 0.95];
    for (let layer = 0; layer < 3; layer++) {
      tireInstances.push({ pos: new Vector3(tx, baseH + layer * 0.35, tz), color: col });
    }
  }
  tireMesh.receiveShadows = true;
  applyThinInstances(tireMesh, tireInstances, true);
  registerShadowZone(0, 10, 56, [tireMesh], true);
  addBoxCol('tireRowEast', 10.4, 1.5, 9, 1.1, 4, 58);
  addBoxCol('tireRowWestSouth', -9.8, 1.5, -17.0, 1.1, 4, 8);
  addBoxCol('tireRowWestNorth', -9.8, 1.5, 29.0, 1.1, 4, 20);

  // 9. Illuminated 4-Bay Pit Box Complex ("BOX 01 - BOX 04 · SPEED SHOP")
  // 9. Blender CLI High-Fidelity 4-Bay Pit Garage Complex with Cool Interior LED Lights & Equipment
  const garageNode = new TransformNode('PitGarageComplex', scene);
  garageNode.parent = worldRoot;
  garageNode.position.set(24.5, 0, 4.0);

  // Interior LED workshop lighting (scoped strictly to pit garage bays so it never steals car/track light slots)
  const pitLights: PointLight[] = [];
  const pitLightTargetMeshes: AbstractMesh[] = [];
  const bayOffsetsZ = [-12.75, -4.25, 4.25, 12.75];
  for (const [idx, bz] of bayOffsetsZ.entries()) {
    const worldZ = 4.0 + bz;
    const intLight = new PointLight(`pitIntCoolLight_${idx}`, new Vector3(24.0, 4.3, worldZ), scene);
    intLight.diffuse = Color3.FromHexString('#fff0d8').toLinearSpace();
    intLight.specular = Color3.FromHexString('#ffe0b5').toLinearSpace();
    intLight.intensity = isMobile ? 16 : 22;
    intLight.range = 14;
    intLight.includedOnlyMeshes = pitLightTargetMeshes;
    pitLights.push(intLight);
  }

  // Load optimized 3D GLB model generated via Blender CLI
  importGlbMeshes(ASSET_MODELS_DIR, 'pit_garage.glb', scene)
    .then((result) => {
      const rootMesh = result.meshes[0];
      if (rootMesh) {
        rootMesh.parent = garageNode;
        rootMesh.position.set(0, 0, 0);
        aplicarEstiloLowPoly(result.meshes, {
          isCarro: false,
          gerarSombra: false,
          receberSombra: true,
          shadowGenerator: null,
        });
        for (const m of result.meshes) {
          if (m.material && 'maxSimultaneousLights' in m.material) {
            (m.material as any).maxSimultaneousLights = 6;
          }
        }
        const garageCasters = consolidateGlbMeshesByMaterial('pitGarage', result.meshes, worldRoot, {
          receiveShadows: true,
          castShadows: false,
        });
        for (const gc of garageCasters) {
          pitLightTargetMeshes.push(gc);
        }
        freezeStaticSubtree(garageNode, { freezeMaterials: false, freezeBounds: true });
      }
    })
    .catch((err) => {
      if (!scene.isDisposed) {
        console.error('Failed to load pit_garage.glb from Blender:', err);
      }
    });

  // Havok physics colliders aligned with the pit garage building structure
  addBoxCol('garageBackPhys', 31.0, 2.7, 4.0, 0.8, 6.0, 35.0);
  addBoxCol('garageLeftPhys', 24.5, 2.7, -13.0, 13.0, 6.0, 0.8);
  addBoxCol('garageRightPhys', 24.5, 2.7, 21.0, 13.0, 6.0, 0.8);
  for (const cz of [-17.0, -8.5, 0.0, 8.5, 17.0]) {
    addCylCol(`garageColPhys_${cz}`, 18.5, 2.7, 4.0 + cz, 0.42, 5.5);
  }

  // 10. ThinInstanced Low-Poly Streetlamps generated via Blender CLI (138 lamps lining the 3.7 km highway)
  const lampCount = 138;
  const lampInstances: Array<{ pos: Vector3; yaw: number }> = [];
  const lampSites: StreetLampSite[] = [];
  let streetLampLightsRef: StreetLampLights | null = null;
  for (let i = 0; i < lampCount; i++) {
    const t = i / lampCount;
    const p = getCurvePointAt(t);
    const tan = getCurveTangentAt(t);
    const rxDir = -tan.z;
    const rzDir = tan.x;
    const side = i % 2 === 0 ? 1 : -1;
    const onBridge = isBridgeCorridor(p.x, p.z);
    const latOff = onBridge ? halfW + 1.15 : halfW + 2.2;
    const lx = p.x + rxDir * side * latOff;
    const lz = p.z + rzDir * side * latOff;
    const ly = onBridge ? groundHeightAt(p.x, p.z) + 0.55 : groundHeightAt(lx, lz);
    const inX = rxDir * -side;
    const inZ = rzDir * -side;
    // GLB local arm extends toward -X; RH Y-rotation sends (-1,0,0) -> (-cos(yaw), 0, +sin(yaw))
    const lampYaw = Math.atan2(inZ, -inX);
    const instIdx = lampInstances.length;
    lampInstances.push({ pos: new Vector3(lx, ly, lz), yaw: lampYaw });
    // Bulb world position: GLB arm reaches inward (-X local) with the bulb at (-1.66, 6.16, 0)
    const bulbX = lx + inX * 1.66;
    const bulbZ = lz + inZ * 1.66;
    const bulbY = ly + 6.16;
    const bulbGround = groundHeightAt(bulbX, bulbZ);
    lampSites.push({
      x: bulbX,
      y: bulbY,
      z: bulbZ,
      groundY: bulbGround,
      tone: onBridge ? 1 : 0,
    });
    if (!onBridge) {
      destructibleWorld.registerProp({
        kind: 'lamp',
        x: lx,
        y: ly,
        z: lz,
        yaw: lampYaw,
        instanceIndex: instIdx,
      });
    }
  }

  importGlbMeshes(ASSET_MODELS_DIR, 'street_light.glb', scene)
    .then((result) => {
      const polePrims: Mesh[] = [];
      let bulbMesh: Mesh | null = null;
      for (const m of result.meshes) {
        if (m.name.includes('Pole') && m instanceof Mesh && m.getTotalVertices() > 0) {
          polePrims.push(m);
        }
        if (m.name.includes('Bulb') && m instanceof Mesh && m.getTotalVertices() > 0) {
          bulbMesh = m;
        }
      }
      for (const p of polePrims) {
        p.computeWorldMatrix(true);
        p.bakeTransformIntoVertices(p.computeWorldMatrix(true));
        p.parent = null;
        p.position.set(0, 0, 0);
        p.rotationQuaternion = null;
        p.rotation.set(0, 0, 0);
        p.scaling.set(1, 1, 1);
      }
      const poleMesh =
        polePrims.length > 1
          ? Mesh.MergeMeshes(polePrims, true, true, undefined, false, true)
          : polePrims[0] ?? null;
      if (poleMesh) {
        poleMesh.name = 'StreetLight_Pole';
        poleMesh.parent = worldRoot;
        poleMesh.position.set(0, 0, 0);
        poleMesh.rotationQuaternion = null;
        poleMesh.rotation.set(0, 0, 0);
        poleMesh.scaling.set(1, 1, 1);
      }
      if (bulbMesh) {
        bulbMesh.computeWorldMatrix(true);
        bulbMesh.bakeTransformIntoVertices(bulbMesh.computeWorldMatrix(true));
        bulbMesh.parent = worldRoot;
        bulbMesh.position.set(0, 0, 0);
        bulbMesh.rotationQuaternion = null;
        bulbMesh.rotation.set(0, 0, 0);
        bulbMesh.scaling.set(1, 1, 1);
        const streetBulbMat = bridgeAmberMat.clone('streetBulbMat');
        if (streetBulbMat) {
          streetBulbMat.albedoColor = Color3.FromHexString('#d6dce6').toLinearSpace();
          streetBulbMat.emissiveColor = Color3.FromHexString('#ff9a45').toLinearSpace();
          streetBulbMat.emissiveIntensity = 0;
          bulbMesh.material = streetBulbMat;
          streetLampLightsRef?.setBulbMaterial(streetBulbMat);
        } else {
          bulbMesh.material = bridgeAmberMat;
        }
      }
      if (poleMesh) {
        aplicarEstiloLowPoly([poleMesh], {
          isCarro: false,
          gerarSombra: false,
          receberSombra: false,
          shadowGenerator: null,
        });
      }
      if (bulbMesh) {
        aplicarEstiloLowPoly([bulbMesh], {
          isCarro: false,
          gerarSombra: false,
          receberSombra: false,
          shadowGenerator: null,
          preserveEmissive: true,
        });
      }
      if (poleMesh) {
        destructibleWorld.registerLampTemplates(poleMesh, bulbMesh, lampInstances.length);
        applyThinInstances(poleMesh, lampInstances, true, false);
        freezeStaticSubtree(poleMesh, { freezeMaterials: true, freezeBounds: false });
        if (activeShadowGen && !isMobile && !isSoftwareGl) {
          activeShadowGen.addShadowCaster(poleMesh, false);
        }
      }
      if (bulbMesh) {
        applyThinInstances(bulbMesh, lampInstances, true, false);
        freezeStaticSubtree(bulbMesh, { freezeMaterials: false, freezeBounds: false });
      }
      destructibleWorld.bindLampMeshes(poleMesh, bulbMesh);
    })
    .catch((err) => {
      if (!scene.isDisposed) {
        console.error('Failed to load street_light.glb from Blender:', err);
      }
    });

  // 11. ThinInstanced Low-Poly Faceted Rock Outcrops generated via Blender CLI

  const outcropInstances: Array<{ pos: Vector3; yaw: number; scale: Vector3; color: [number, number, number] }> = [];
  let oAttempt = 0;
  const outcropTarget = isDesert ? (isMobile ? 130 : 176) : 110;
  while (outcropInstances.length < outcropTarget && oAttempt < 1600) {
    oAttempt++;
    const ba = oAttempt * 2.39996 + 0.7;
    const brad = 48 + ((oAttempt * 71) % 525);
    const bx = 165 + Math.cos(ba) * brad * 1.04;
    const bz = 45 + Math.sin(ba) * brad * 0.98;
    if (bx > -42 && bx < 36 && Math.abs(bz) < 52) continue;
    const by = terrainSurfaceHeightAt(bx, bz);
    if (by < WATER_LEVEL + 0.2) continue;
    const bsc = 0.55 + ((oAttempt * 17) % 95) / 100;
    if (isRestrictedPropZone(bx, bz, 14.6 + 1.8 * bsc, 3.0)) continue;
    outcropInstances.push({
      pos: new Vector3(bx, by - 0.10 * bsc, bz),
      yaw: oAttempt * 1.3,
      scale: new Vector3(bsc * 1.32, bsc * 1.08, bsc * 1.18),
      color: isDesert
        ? [1.0 + (oAttempt % 4) * 0.02, 0.7 + (oAttempt % 3) * 0.035, 0.52 + (oAttempt % 5) * 0.028]
        : isAlpine
          ? [0.72 + (oAttempt % 4) * 0.03, 0.80 + (oAttempt % 3) * 0.03, 0.94 + (oAttempt % 5) * 0.02]
          : [0.90 + (oAttempt % 4) * 0.035, 0.90 + (oAttempt % 3) * 0.03, 0.91 + (oAttempt % 5) * 0.02],
    });
    if (distToRoadFast(bx, bz) < 42) {
      addCylCol(`outcropCol_${oAttempt}`, bx, by + 1.2 * bsc, bz, 1.8 * bsc, 2.8 * bsc);
    }
  }
  loadThinInstancedGlb(scene, worldRoot, 'rock_cluster.glb', () => outcropInstances, {
    shadowGenerator,
    castShadows: false,
    receiveShadows: false,
  });

  // 12. ThinInstanced Low-Poly Pine & Broadleaf Forests generated via Blender CLI
  const barkTex = createPineBarkTextures(scene, maxAniso);
  // Coast: pine/broadleaf GLB forests. Alpine: procedural snow pines + snowy boulders (alpineTheme.ts).
  // Desert: saguaros, agaves & dry moitas (desertTheme.ts).
  if (isAlpine) {
    buildAlpineFlora({
      scene,
      worldRoot,
      isMobile,
      terrainSurfaceHeightAt,
      mountainSurfaceSample: USE_CC0_MOUNTAINS ? undefined : (mountainSurfaceSample ?? undefined),
      distToRoadFast,
      isRestrictedPropZone,
      addCylCol,
      lake: waterArea,
    });
  } else if (!isDesert) {
    const treeCount = isMobile ? 420 : 720;

    const pineTrunkInst: Array<{ pos: Vector3; yaw: number; scale: Vector3 }> = [];
    const pineCanopyInst: Array<{ pos: Vector3; yaw: number; scale: Vector3; color: [number, number, number] }> = [];
    const leafyTrunkInst: Array<{ pos: Vector3; yaw: number; scale: Vector3 }> = [];
    const leafyCanopyInst: Array<{ pos: Vector3; yaw: number; scale: Vector3; color: [number, number, number] }> = [];

    let treeId = 0;
    const addTreeInstance = (tx: number, tz: number, baseScale: number) => {
      const ty = terrainSurfaceHeightAt(tx, tz);
      if (ty < WATER_LEVEL + 0.65) return;
      if (isRestrictedPropZone(tx, tz, 15.4, 3.2)) return;

      treeId++;
      const sc = baseScale * 1.14;
      const pos = new Vector3(tx, ty - 0.16, tz);
      const yaw = (treeId * 1.1) % (Math.PI * 2);
      const hueTint = 0.88 + (treeId % 6) * 0.035;
      const color: [number, number, number] = [
        hueTint * (0.96 + (treeId % 3) * 0.04),
        hueTint * (1.02 + ((treeId + 1) % 3) * 0.03),
        hueTint * (0.92 + (treeId % 4) * 0.03),
      ];

      const isPine = treeId % 10 < 7;
      if (isPine) {
        // Redução de 35% na escala vertical e geral para ficar na proporção dos postes (~6.5m) e arquibancada (~9.1m)
        const pineSc = sc * 0.41;
        const pineScale = new Vector3(pineSc, pineSc * (0.95 + ((treeId * 13) % 24) / 100), pineSc);
        pineTrunkInst.push({ pos, yaw, scale: pineScale });
        pineCanopyInst.push({ pos, yaw, scale: pineScale, color });
        if (distToRoadFast(tx, tz) < 22) {
          addCylCol(`pineCol_${treeId}`, tx, ty + 3.0, tz, 0.55 * pineSc, 6.0);
        }
      } else {
        // Escala proporcional aos pinheiros (~7-9m) e postes (~6.5m) para evitar copas gigantes
        const leafySc = sc * 0.48;
        const leafyScale = new Vector3(leafySc, leafySc * (0.92 + ((treeId * 13) % 26) / 100), leafySc);
        leafyTrunkInst.push({ pos, yaw, scale: leafyScale });
        leafyCanopyInst.push({ pos, yaw, scale: leafyScale, color });
        if (distToRoadFast(tx, tz) < 22) {
          addCylCol(`pineCol_${treeId}`, tx, ty + 3.0, tz, 0.55 * leafySc, 6.0);
        }
      }
    };

    // 12a. Dedicated Trackside Forest Corridors framing the Start-Finish Straight
    for (let z = -125; z <= 215; z += 11.5) {
      const jz = z + ((treeId * 7) % 7) - 3.5;
      addTreeInstance(-22 + ((treeId * 11) % 6) - 3, jz, 0.95 + (treeId % 4) * 0.10);
      addTreeInstance(-36 + ((treeId * 13) % 8) - 4, jz + 4, 1.05 + (treeId % 3) * 0.12);
      addTreeInstance(-54 + ((treeId * 17) % 12) - 6, jz - 3, 1.15 + (treeId % 4) * 0.10);
      addTreeInstance(-82 + ((treeId * 19) % 16) - 8, jz + 2, 1.25 + (treeId % 3) * 0.14);
    }

    for (let z = -125; z <= 215; z += 12.5) {
      const jz = z + ((treeId * 5) % 7) - 3.5;
      if (z < -38 || z > 48) {
        addTreeInstance(24 + ((treeId * 9) % 8) - 4, jz, 0.95 + (treeId % 3) * 0.10);
      }
      addTreeInstance(42 + ((treeId * 11) % 8) - 4, jz, 1.05 + (treeId % 4) * 0.12);
      addTreeInstance(64 + ((treeId * 13) % 12) - 6, jz + 4, 1.18 + (treeId % 3) * 0.12);
      addTreeInstance(90 + ((treeId * 17) % 16) - 8, jz - 3, 1.26 + (treeId % 4) * 0.14);
    }

    // 12b. Broad Circuit Forest Distribution (Mountains, Switchbacks, Canyon Rim, Embankments)
    let attempt = 0;
    while (pineTrunkInst.length + leafyTrunkInst.length < treeCount && attempt < 8500) {
      attempt++;
      const a = attempt * 2.39996;
      const rad = 28 + ((attempt * 47) % 565);
      const tx = 165 + Math.cos(a) * rad * 1.04;
      const tz = 45 + Math.sin(a) * rad * 0.98;

      const grove = fbm3(tx * 0.0075 + 1.2, 0.5, tz * 0.0075 - 2.1, 2);
      if (grove < 0.28 && attempt % 3 !== 0) continue;

      const sc = 0.88 + ((attempt * 19) % 52) / 100;
      addTreeInstance(tx, tz, sc);
    }

    // 12c. Foothill & Valley Treeline Forest climbing the lower mountain slopes
    if (mountainSurfaceSample && !USE_CC0_MOUNTAINS) {
      const foothillTreeTarget = isMobile ? 280 : 520;
      let fPlaced = 0;
      let fTry = 0;
      while (fPlaced < foothillTreeTarget && fTry < 7200) {
        fTry++;
        const a = fTry * 2.39996 + 0.37;
        const rad = 425 + Math.pow(((fTry * 73) % 1000) / 1000, 1.25) * 475;
        const tx = trackCentroid.x + Math.cos(a) * rad;
        const tz = trackCentroid.z + Math.sin(a) * rad;
        if (distToRoadFast(tx, tz) < 24) continue;
        if (isCoast && tx > 315 && tx < 735 && tz > -270 && tz < -12) continue;

        const ms = mountainSurfaceSample(tx, tz);
        if (!ms.onMountain || ms.tRad > 0.35 || ms.ny < 0.80) continue;
        const treelineY =
          35 +
          Math.sin(tx * 0.014 + tz * 0.011) * 7 +
          Math.cos(tx * 0.029 - tz * 0.023) * 4;
        if (ms.y < WATER_LEVEL + 1.4 || ms.y > treelineY) continue;

        const cove = fbm3(tx * 0.0085 + 2.4, 0.4, tz * 0.0085 - 1.9, 2);
        if (cove < 0.34 && fTry % 4 !== 0) continue;

        treeId++;
        const altRatio = Math.max(0, Math.min(1, (ms.y - 4) / Math.max(1, treelineY - 4)));
        const baseSc = (0.94 + ((fTry * 29) % 55) / 100) * (1.30 - 0.42 * altRatio);
        const pos = new Vector3(tx, ms.y - 0.24 * baseSc, tz);
        const yaw = (treeId * 1.1) % (Math.PI * 2);
        const hueTint = 0.84 + (treeId % 7) * 0.032;
        const color: [number, number, number] = [
          hueTint * (0.94 + (treeId % 3) * 0.035),
          hueTint * (1.01 + ((treeId + 1) % 3) * 0.03),
          hueTint * (0.90 + (treeId % 4) * 0.03),
        ];

        // Higher foothill elevations transition cleanly into alpine/conifer pine groves
        const isPine = altRatio > 0.42 || treeId % 10 < 8;
        if (isPine) {
          const pineSc = baseSc * 0.46;
          const pineScale = new Vector3(pineSc, pineSc * (0.96 + ((treeId * 13) % 24) / 100), pineSc);
          pineTrunkInst.push({ pos, yaw, scale: pineScale });
          pineCanopyInst.push({ pos, yaw, scale: pineScale, color });
        } else {
          const leafySc = baseSc * 0.52;
          const leafyScale = new Vector3(leafySc, leafySc * (0.92 + ((treeId * 13) % 26) / 100), leafySc);
          leafyTrunkInst.push({ pos, yaw, scale: leafyScale });
          leafyCanopyInst.push({ pos, yaw, scale: leafyScale, color });
        }
        fPlaced++;
      }
    }

    // Quaternius Ultimate Nature Pack (CC0): pinheiros e folhosas variados (verde + outono),
    // cada espécie é um GLB leve com nós Trunk/Canopy e cores por vértice.
    const quatTreeOpts = {
      shadowGenerator: null,
      castShadows: false,
      receiveShadows: false,
    };
    const pineSpecies: Array<{
      file: string;
      trunk: typeof pineTrunkInst;
      canopy: typeof pineCanopyInst;
    }> = [
      { file: 'quat_pine_1.glb', trunk: [], canopy: [] },
      { file: 'quat_pine_2.glb', trunk: [], canopy: [] },
    ];
    pineTrunkInst.forEach((tr, i) => {
      const sp = pineSpecies[i % pineSpecies.length];
      sp.trunk.push(tr);
      sp.canopy.push(pineCanopyInst[i]);
    });
    for (const sp of pineSpecies) {
      if (sp.trunk.length === 0) continue;
      loadThinInstancedGlb(
        scene,
        worldRoot,
        sp.file,
        (name) => {
          if (name.includes('Trunk')) return sp.trunk;
          if (name.includes('Canopy')) return sp.canopy;
          return null;
        },
        quatTreeOpts,
      );
    }
    const leafySpecies: Array<{
      file: string;
      trunk: typeof leafyTrunkInst;
      canopy: typeof leafyCanopyInst;
    }> = [
      { file: 'quat_common_1.glb', trunk: [], canopy: [] },
      { file: 'quat_common_2.glb', trunk: [], canopy: [] },
      { file: 'quat_birch_1.glb', trunk: [], canopy: [] },
      { file: 'quat_willow_1.glb', trunk: [], canopy: [] },
      { file: 'quat_common_autumn_1.glb', trunk: [], canopy: [] },
      { file: 'quat_birch_autumn_1.glb', trunk: [], canopy: [] },
    ];
    leafyTrunkInst.forEach((tr, i) => {
      const sp = leafySpecies[i % leafySpecies.length];
      sp.trunk.push(tr);
      sp.canopy.push(leafyCanopyInst[i]);
    });
    for (const sp of leafySpecies) {
      if (sp.trunk.length === 0) continue;
      loadThinInstancedGlb(
        scene,
        worldRoot,
        sp.file,
        (name) => {
          if (name.includes('Trunk')) return sp.trunk;
          if (name.includes('Canopy')) return sp.canopy;
          return null;
        },
        quatTreeOpts,
      );
    }
  }

  // 12b. Coastal Fan Palms with Textured Bark & Arched Feathered Fronds (coast + desert oasis; none in alpine)
  if (!isAlpine) {
  const palmTrunkMesh = MeshBuilder.CreateCylinder(
    'palmTrunks',
    { diameterTop: 0.26, diameterBottom: 0.54, height: 7.0, tessellation: 8 },
    scene,
  );
  palmTrunkMesh.bakeTransformIntoVertices(Matrix.Translation(0, 2.9, 0));
  const palmTrunkMat = new PBRMaterial('palmTrunkMat', scene);
  palmTrunkMat.albedoTexture = createPbrBarkTexture(scene, maxAniso);
  palmTrunkMat.bumpTexture = barkTex.bump;
  palmTrunkMat.albedoColor = Color3.FromHexString('#c8b49e').toLinearSpace();
  palmTrunkMat.roughness = 0.92;
  palmTrunkMat.metallic = 0.0;
  palmTrunkMat.specularIntensity = 0.12;
  palmTrunkMat.environmentIntensity = 0.35;
  palmTrunkMat.enableSpecularAntiAliasing = true;
  palmTrunkMat.maxSimultaneousLights = 4;
  palmTrunkMesh.material = palmTrunkMat;

  const fronds: Mesh[] = [];
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * Math.PI * 2;
    const frond = MeshBuilder.CreateGround(
      `frond_${i}`,
      { width: 1.1, height: 3.1, subdivisions: 4 },
      scene,
    );
    const fp = frond.getVerticesData('position');
    if (fp) {
      for (let k = 0; k < fp.length; k += 3) {
        const fz = fp[k + 2] + 1.55;
        const t = Math.max(0, fz / 3.1);
        // Natural arch curve along frond length
        fp[k + 1] += Math.sin(t * Math.PI * 0.85) * 0.55 - t * t * 0.95;
        fp[k + 2] = fz;
      }
      frond.updateVerticesData('position', fp);
      const fNorms: number[] = [];
      const fIdx = frond.getIndices();
      if (fIdx) {
        VertexData.ComputeNormals(fp, fIdx, fNorms, { useRightHandedSystem: true });
        frond.updateVerticesData('normal', fNorms);
      }
    }
    frond.bakeTransformIntoVertices(Matrix.RotationY(ang));
    frond.bakeTransformIntoVertices(Matrix.Translation(0, 6.25, 0));
    fronds.push(frond);
  }
  const palmCrownMesh = Mesh.MergeMeshes(fronds, true, true, undefined, false, false)!;
  palmCrownMesh.name = 'palmCrowns';
  const palmCrownMat = new PBRMaterial('palmCrownMat', scene);
  palmCrownMat.albedoTexture = createPalmFrondTexture(scene, maxAniso);
  palmCrownMat.albedoColor = Color3.White();
  palmCrownMat.opacityTexture = null;
  palmCrownMat.useAlphaFromAlbedoTexture = true;
  palmCrownMat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
  palmCrownMat.alphaCutOff = 0.36;
  palmCrownMat.disableDepthWrite = false;
  palmCrownMat.needDepthPrePass = false;
  palmCrownMat.backFaceCulling = false;
  palmCrownMat.twoSidedLighting = true;
  palmCrownMat.roughness = 0.88;
  palmCrownMat.metallic = 0.0;
  palmCrownMat.specularIntensity = 0.14;
  palmCrownMat.environmentIntensity = 0.36;
  palmCrownMat.enableSpecularAntiAliasing = true;
  palmCrownMat.maxSimultaneousLights = 4;
  palmCrownMesh.material = palmCrownMat;

  const palmTrunkInst: Array<{ pos: Vector3; yaw: number; scale: Vector3 }> = [];
  const palmCrownInst: Array<{ pos: Vector3; yaw: number; scale: Vector3; color: [number, number, number] }> = [];
  let pAttempt = 0;
  while (palmTrunkInst.length < 48 && pAttempt < 600) {
    pAttempt++;
    let px: number;
    let pz: number;
    if (isDesert) {
      // Desert: date palms framing the oasis lake shore (ring outside the water + shore exclusion)
      const ring = 1.2 + ((pAttempt * 17) % 44) / 100;
      const ang = pAttempt * 2.39996 + 0.4;
      px = waterArea.x + Math.cos(ang) * (waterArea.width * 0.5 + 1.5) * ring;
      pz = waterArea.z + Math.sin(ang) * (waterArea.depth * 0.5 + 1.5) * ring;
    } else {
      px = pAttempt < 6 ? -34 - (pAttempt % 3) * 7 : 365 + ((pAttempt * 41) % 240);
      pz = pAttempt < 6 ? -65 - pAttempt * 9 : -255 + ((pAttempt * 59) % 235);
    }
    const py = terrainSurfaceHeightAt(px, pz);
    if (py < WATER_LEVEL + 0.15 || py > 4.2) continue;
    if (isRestrictedPropZone(px, pz, 14.5, 3.0)) continue;
    const psc = 0.85 + ((pAttempt * 19) % 35) / 100;
    const pos = new Vector3(px, py - 0.12, pz);
    const yaw = pAttempt * 1.4;
    const scale = new Vector3(psc, psc, psc);
    palmTrunkInst.push({ pos, yaw, scale });
    palmCrownInst.push({
      pos,
      yaw,
      scale,
      color: hslToRgb(0.28 + (pAttempt % 5) * 0.015, 0.46, 0.44 + (pAttempt % 4) * 0.04),
    });
    addCylCol(`palmCol_${pAttempt}`, px, py + 3, pz, 0.34 * psc, 6);
  }
  palmTrunkMesh.parent = worldRoot;
  palmTrunkMesh.receiveShadows = false;
  applyThinInstances(palmTrunkMesh, palmTrunkInst, false);
  palmCrownMesh.parent = worldRoot;
  palmCrownMesh.receiveShadows = false;
  applyThinInstances(palmCrownMesh, palmCrownInst, false);
  }

  // 13. Full-Circuit Formula 1 Perimeter Containment Barriers, Catch-Fencing & Corner Chevrons
  // Placed outside the gravel + grass runoff (~6.5m beyond asphalt edge) on BOTH sides of the entire circuit
  // so cars can freely run onto the grass/curbs while staying inside the enclosed F1 track perimeter.
  const guardrailInstances: Array<{ pos: Vector3; yaw: number }> = [];
  const wBeamInstances: Array<{ pos: Vector3; yaw: number }> = [];
  const catchFenceInstances: Array<{ pos: Vector3; yaw: number }> = [];
  const chevronPostInstances: Array<{ pos: Vector3; yaw: number }> = [];
  const chevronLeftInstances: Array<{ pos: Vector3; yaw: number }> = [];
  const chevronRightInstances: Array<{ pos: Vector3; yaw: number }> = [];

  // 13a. Corner entry chevron signs placed on outer grass edge in front of barriers
  const chevSamples = 640;
  for (let i = 0; i < chevSamples; i++) {
    const t = i / chevSamples;
    const p = getCurvePointAt(t);
    if (isBridgeCorridor(p.x, p.z)) continue;
    if (Math.abs(p.x) < 28 && p.z > -38 && p.z < 48) continue;

    const tan = getCurveTangentAt(t);
    const tanAhead = getCurveTangentAt((t + 0.0105) % 1);
    const adx = tanAhead.x - tan.x;
    const adz = tanAhead.z - tan.z;
    const aheadCurv = Math.hypot(adx, adz);

    if (aheadCurv > 0.072 && i % 3 === 0 && t > 0.015) {
      const rxDir = -tan.z;
      const rzDir = tan.x;
      const chevOuterSide = adx * rxDir + adz * rzDir > 0 ? -1 : 1;
      const chevDir: 'left' | 'right' = chevOuterSide > 0 ? 'left' : 'right';
      const cx = p.x + rxDir * chevOuterSide * (halfW + 5.4 + BARRIER_BACK_SHIFT);
      const cz = p.z + rzDir * chevOuterSide * (halfW + 5.4 + BARRIER_BACK_SHIFT);
      const cy = groundHeightAt(cx, cz);
      // Angle ~19.5 deg inward toward the road so the board faces approaching traffic squarely
      const chevYaw = Math.atan2(-tan.x, -tan.z) - chevOuterSide * 0.34;
      const postIdx = chevronPostInstances.length;
      const posVec = new Vector3(cx, cy, cz);
      chevronPostInstances.push({ pos: posVec, yaw: chevYaw });
      const panelIdx =
        chevDir === 'left' ? chevronLeftInstances.length : chevronRightInstances.length;
      if (chevDir === 'left') {
        chevronLeftInstances.push({ pos: posVec, yaw: chevYaw });
      } else {
        chevronRightInstances.push({ pos: posVec, yaw: chevYaw });
      }
      destructibleWorld.registerProp({
        kind: 'chevron',
        x: cx,
        y: cy,
        z: cz,
        yaw: chevYaw,
        instanceIndex: postIdx,
        chevronDir: chevDir,
        panelInstanceIndex: panelIdx,
      });
    }
  }

  // 13b. Continuous Dual-Side F1 Perimeter Barrier Paths (arc-length resampled at 5.20m pitch)
  const perimN = 900;
  const perimCenterPts = getSpacedCurvePoints(perimN);
  const perimTans: Array<{ tx: number; tz: number }> = new Array(perimN);
  const perimCurv: number[] = new Array(perimN).fill(0);
  const perimOnBridge: boolean[] = new Array(perimN);

  for (let i = 0; i < perimN; i++) {
    let sx = 0;
    let sz = 0;
    for (let k = -5; k <= 5; k++) {
      const w = 6 - Math.abs(k);
      const pA = perimCenterPts[(i + k - 1 + perimN) % perimN];
      const pB = perimCenterPts[(i + k + 1 + perimN) % perimN];
      const dx = pB.x - pA.x;
      const dz = pB.z - pA.z;
      const len = Math.max(1e-5, Math.hypot(dx, dz));
      sx += (dx / len) * w;
      sz += (dz / len) * w;
    }
    const len = Math.max(1e-5, Math.hypot(sx, sz));
    perimTans[i] = { tx: sx / len, tz: sz / len };
    perimOnBridge[i] = isBridgeCorridor(perimCenterPts[i].x, perimCenterPts[i].z);
  }

  for (let i = 0; i < perimN; i++) {
    const tPrev = perimTans[(i - 7 + perimN) % perimN];
    const tNext = perimTans[(i + 7) % perimN];
    perimCurv[i] = Math.hypot(tNext.tx - tPrev.tx, tNext.tz - tPrev.tz);
  }

  const hasBridgeCorridor = activeMap.hasBridge && spine.length > 0;
  let firstLandIdx = 0;
  if (hasBridgeCorridor) {
    for (let i = 0; i < perimN; i++) {
      if (!perimOnBridge[i] && perimOnBridge[(i - 1 + perimN) % perimN]) {
        firstLandIdx = i;
        break;
      }
    }
  }
  const landIndices: number[] = [];
  for (let step = 0; step < perimN; step++) {
    const idx = (firstLandIdx + step) % perimN;
    if (hasBridgeCorridor && perimOnBridge[idx]) break;
    landIndices.push(idx);
  }

  const landCount = landIndices.length;
  const centerStepM = totalLen / perimN;
  const baseRunoffOff = halfW + 6.5 + BARRIER_BACK_SHIFT; // 17.75m from center (~9.4m of gravel + grass runoff beyond curbs)
  const bridgeEndOff = halfW + 1.00; // 8.25m flush with Coastal Bridge concrete parapets

  for (const side of [-1, 1] as const) {
    interface PerimNode {
      x: number;
      z: number;
      curv: number;
      isPit: boolean;
      arc: number;
    }

    const poly: PerimNode[] = new Array(landCount);
    let accumArc = 0;

    for (let k = 0; k < landCount; k++) {
      const idx = landIndices[k];
      const c = perimCenterPts[idx];
      const tan = perimTans[idx];
      const rxDir = -tan.tz;
      const rzDir = tan.tx;

      // Taper smoothly from bridge parapet width (8.25m) out to grass perimeter (13.75m) ONLY at coastal bridge ends
      let bridgeBlend = 1.0;
      if (hasBridgeCorridor) {
        const distToBridge = Math.min(k + 0.5, landCount - 1 - k + 0.5) * centerStepM;
        bridgeBlend = distToBridge < 26 ? 0.5 * (1 - Math.cos(Math.PI * (distToBridge / 26))) : 1.0;
      }
      let off = bridgeEndOff + (baseRunoffOff - bridgeEndOff) * bridgeBlend;

      // Wrap East Pit-Straight barrier cleanly behind Pit Garages & Pit Plaza (x ≈ +32.2m)
      let isPit = false;
      if (side === -1 && Math.abs(c.x) < 25 && c.z > -62 && c.z < 68) {
        let pitBlend = 1.0;
        if (c.z < -40) pitBlend = 0.5 * (1 - Math.cos(Math.PI * ((c.z + 62) / 22)));
        else if (c.z > 46) pitBlend = 0.5 * (1 - Math.cos(Math.PI * ((68 - c.z) / 22)));
        off = off + (32.2 - off) * pitBlend;
        isPit = pitBlend > 0.2;
      }

      const px = c.x + rxDir * side * off;
      const pz = c.z + rzDir * side * off;
      if (k > 0) {
        accumArc += Math.hypot(px - poly[k - 1].x, pz - poly[k - 1].z);
      }
      poly[k] = {
        x: px,
        z: pz,
        curv: perimCurv[idx],
        isPit: isPit || (Math.abs(c.x) < 25 && c.z > -44 && c.z < 50),
        arc: accumArc,
      };
    }

    // Close loop seamlessly when there is no bridge gap
    if (!hasBridgeCorridor && landCount > 1) {
      const closingLen = Math.hypot(poly[0].x - poly[landCount - 1].x, poly[0].z - poly[landCount - 1].z);
      accumArc += closingLen;
      poly.push({
        x: poly[0].x,
        z: poly[0].z,
        curv: poly[0].curv,
        isPit: poly[0].isPit,
        arc: accumArc,
      });
    }

    const totalPolyArc = accumArc;
    const polyLastIdx = poly.length - 1;
    const segCount = Math.max(2, Math.round(totalPolyArc / 5.2));
    const samplePolyAtArc = (s: number): PerimNode => {
      const clamped = Math.max(0, Math.min(totalPolyArc, s));
      let lo = 0;
      let hi = polyLastIdx;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (poly[mid].arc <= clamped) lo = mid;
        else hi = mid;
      }
      const span = poly[hi].arc - poly[lo].arc;
      const f = span > 1e-5 ? (clamped - poly[lo].arc) / span : 0;
      return {
        x: poly[lo].x + (poly[hi].x - poly[lo].x) * f,
        z: poly[lo].z + (poly[hi].z - poly[lo].z) * f,
        curv: poly[lo].curv + (poly[hi].curv - poly[lo].curv) * f,
        isPit: poly[lo].isPit || poly[hi].isPit,
        arc: clamped,
      };
    };

    for (let m = 0; m < segCount; m++) {
      const a = samplePolyAtArc((m / segCount) * totalPolyArc);
      const b = samplePolyAtArc(((m + 1) / segCount) * totalPolyArc);
      const mx = (a.x + b.x) * 0.5;
      const mz = (a.z + b.z) * 0.5;
      const my = groundHeightAt(mx, mz) - 0.05;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const segLen = Math.max(1.0, Math.hypot(dx, dz));
      const railYaw = Math.atan2(dx, dz);
      // Local +X (Jersey sponsor fascia, catch-fence overhang, W-beam face) maps to -(rxDir, rzDir) at railYaw
      const barrierYaw = side > 0 ? railYaw : railYaw + Math.PI;
      const curv = (a.curv + b.curv) * 0.5;
      const isPit = a.isPit || b.isPit;

      // Solid seamless Havok containment wall around entire grass perimeter
      addBoxCol(`perimCol_${side}_${m}`, mx, my + 1.65, mz, 0.72, 4.2, segLen + 0.45, railYaw);

      if (curv > 0.024 || isPit) {
        guardrailInstances.push({ pos: new Vector3(mx, my, mz), yaw: barrierYaw });
        if (curv > 0.032 || isPit) {
          catchFenceInstances.push({ pos: new Vector3(mx, my + 1.05, mz), yaw: barrierYaw });
        }
      } else {
        wBeamInstances.push({ pos: new Vector3(mx, my, mz), yaw: barrierYaw });
      }
    }
  }

  // Low-poly concrete safety barriers with embedded PATROCÍNIO & geometric decals generated via Blender CLI
  importGlbMeshes(ASSET_MODELS_DIR, 'jersey_barrier_segment.glb', scene)
    .then((result) => {
      let bodyMesh: Mesh | null = null;
      let sponsorMesh: Mesh | null = null;
      for (const m of result.meshes) {
        if (m.name.includes('Body')) bodyMesh = m as Mesh;
        if (m.name.includes('Sponsor')) sponsorMesh = m as Mesh;
      }
      const templates: Mesh[] = [];
      for (const tm of [bodyMesh, sponsorMesh]) {
        if (!tm) continue;
        tm.computeWorldMatrix(true);
        tm.bakeTransformIntoVertices(tm.computeWorldMatrix(true));
        tm.parent = worldRoot;
        tm.position.set(0, 0, 0);
        tm.rotationQuaternion = null;
        tm.rotation.set(0, 0, 0);
        tm.scaling.set(1, 1, 1);
        tm.isPickable = false;
        templates.push(tm);
      }
      if (templates.length > 0) {
        aplicarEstiloLowPoly(templates, {
          isCarro: false,
          gerarSombra: false,
          receberSombra: true,
          shadowGenerator: null,
        });
        if (bodyMesh && bodyMesh.material instanceof PBRMaterial) {
          bodyMesh.material.albedoColor = Color3.FromHexString('#c7beb4').toLinearSpace();
          bodyMesh.material.roughness = 0.92;
          bodyMesh.material.metallic = 0.0;
        }
        for (const tm of templates) {
          applyThinInstances(tm, guardrailInstances, true);
          freezeStaticSubtree(tm, { freezeMaterials: true, freezeBounds: false });
        }
        if (bodyMesh && activeShadowGen && !isMobile && !isSoftwareGl) {
          activeShadowGen.addShadowCaster(bodyMesh, false);
        }
      }
    })
    .catch((err) => {
      if (!scene.isDisposed) {
        console.error('Failed to load jersey_barrier_segment.glb from Blender:', err);
      }
    });

  // Low-poly corrugated W-beam steel guardrails generated via Blender CLI
  importGlbMeshes(ASSET_MODELS_DIR, 'guardrail_segment.glb', scene)
    .then((result) => {
      let beamMesh: Mesh | null = null;
      let postsMesh: Mesh | null = null;
      for (const m of result.meshes) {
        if (m.name.includes('Beam')) beamMesh = m as Mesh;
        if (m.name.includes('Posts')) postsMesh = m as Mesh;
      }
      const templates: Mesh[] = [];
      for (const tm of [beamMesh, postsMesh]) {
        if (!tm) continue;
        tm.computeWorldMatrix(true);
        tm.bakeTransformIntoVertices(tm.computeWorldMatrix(true));
        tm.parent = worldRoot;
        tm.position.set(0, 0, 0);
        tm.rotationQuaternion = null;
        tm.rotation.set(0, 0, 0);
        tm.scaling.set(1, 1, 1);
        tm.isPickable = false;
        templates.push(tm);
      }
      if (templates.length > 0) {
        aplicarEstiloLowPoly(templates, {
          isCarro: false,
          gerarSombra: false,
          receberSombra: true,
          shadowGenerator: null,
        });
        for (const tm of templates) {
          applyThinInstances(tm, wBeamInstances, true);
          freezeStaticSubtree(tm, { freezeMaterials: true, freezeBounds: false });
          if (activeShadowGen && !isMobile && !isSoftwareGl) {
            activeShadowGen.addShadowCaster(tm, false);
          }
        }
      }
    })
    .catch((err) => {
      if (!scene.isDisposed) {
        console.error('Failed to load guardrail_segment.glb from Blender:', err);
      }
    });

  // Modular low-poly 3D diamond-lattice catch-fence bays generated via Blender CLI
  importGlbMeshes(ASSET_MODELS_DIR, 'catch_fence_segment.glb', scene)
    .then((result) => {
      let frameMesh: Mesh | null = null;
      let latticeMesh: Mesh | null = null;
      for (const m of result.meshes) {
        if (m.name.includes('Frame')) frameMesh = m as Mesh;
        if (m.name.includes('Lattice') || m.name.includes('Screen')) latticeMesh = m as Mesh;
      }
      const templates: Mesh[] = [];
      for (const tm of [frameMesh, latticeMesh]) {
        if (!tm) continue;
        tm.computeWorldMatrix(true);
        tm.bakeTransformIntoVertices(tm.computeWorldMatrix(true));
        tm.parent = worldRoot;
        tm.position.set(0, 0, 0);
        tm.rotationQuaternion = null;
        tm.rotation.set(0, 0, 0);
        tm.scaling.set(1, 1, 1);
        tm.isPickable = false;
        templates.push(tm);
      }
      if (templates.length > 0) {
        aplicarEstiloLowPoly(templates, {
          isCarro: false,
          gerarSombra: false,
          receberSombra: false,
          shadowGenerator: null,
        });
        tuneFenceMeshes(templates);
        for (const tm of templates) {
          applyThinInstances(tm, catchFenceInstances, true);
          freezeStaticSubtree(tm, { freezeMaterials: true, freezeBounds: false });
        }
      }
    })
    .catch((err) => {
      if (!scene.isDisposed) {
        console.error('Failed to load catch_fence_segment.glb from Blender:', err);
      }
    });

  const chevPostMesh = MeshBuilder.CreateCylinder(
    'chevPosts',
    { diameterTop: 0.1, diameterBottom: 0.13, height: 2.4, tessellation: 6 },
    scene,
  );
  chevPostMesh.bakeTransformIntoVertices(Matrix.Translation(0, 1.2, 0));
  chevPostMesh.parent = worldRoot;
  chevPostMesh.material = steelMat;
  applyThinInstances(chevPostMesh, chevronPostInstances, true, false);
  chevPostMesh.receiveShadows = true;

  const chevLeftTex = createChevronTexture(scene, maxAniso, 'left');
  const chevLeftMat = new PBRMaterial('chevLeftMat', scene);
  chevLeftMat.albedoTexture = chevLeftTex;
  chevLeftMat.emissiveTexture = chevLeftTex;
  chevLeftMat.emissiveColor = new Color3(0.34, 0.34, 0.34);
  chevLeftMat.roughness = 0.4;
  chevLeftMat.metallic = 0.05;

  const chevRightTex = createChevronTexture(scene, maxAniso, 'right');
  const chevRightMat = new PBRMaterial('chevRightMat', scene);
  chevRightMat.albedoTexture = chevRightTex;
  chevRightMat.emissiveTexture = chevRightTex;
  chevRightMat.emissiveColor = new Color3(0.34, 0.34, 0.34);
  chevRightMat.roughness = 0.4;
  chevRightMat.metallic = 0.05;

  const chevPanelLeftMesh = MeshBuilder.CreateBox(
    'chevPanelsLeft',
    { width: 1.56, height: 1.16, depth: 0.08 },
    scene,
  );
  chevPanelLeftMesh.bakeTransformIntoVertices(Matrix.Translation(0, 2.05, 0));
  chevPanelLeftMesh.parent = worldRoot;
  chevPanelLeftMesh.material = chevLeftMat;
  applyThinInstances(chevPanelLeftMesh, chevronLeftInstances, true, false);
  chevPanelLeftMesh.receiveShadows = true;

  const chevPanelRightMesh = MeshBuilder.CreateBox(
    'chevPanelsRight',
    { width: 1.56, height: 1.16, depth: 0.08 },
    scene,
  );
  chevPanelRightMesh.bakeTransformIntoVertices(Matrix.Translation(0, 2.05, 0));
  chevPanelRightMesh.parent = worldRoot;
  chevPanelRightMesh.material = chevRightMat;
  applyThinInstances(chevPanelRightMesh, chevronRightInstances, true, false);
  chevPanelRightMesh.receiveShadows = true;

  destructibleWorld.bindChevronMeshes(
    chevPostMesh,
    chevPanelLeftMesh,
    chevPanelRightMesh,
    steelMat,
    chevLeftMat,
    chevRightMat,
  );

  destructibleWorld.registerDistPostTemplate(steelMat);
  // Boards with the same printed distance share one texture/material (labels repeat on bridge sides).
  const distanceBoardMatCache = new Map<string, PBRMaterial>();
  const addDistanceBoard = (x: number, z: number, rotY: number, label: string) => {
    const grp = new TransformNode(`distBoard_${label}_${z}`, scene);
    grp.parent = worldRoot;
    const gy = groundHeightAt(x, z);
    grp.position.set(x, gy, z);
    grp.rotationQuaternion = Quaternion.RotationYawPitchRoll(rotY, 0, 0);
    const pst = MeshBuilder.CreateCylinder(
      `dPst_${label}_${z}`,
      { diameterTop: 0.1, diameterBottom: 0.12, height: 2.4, tessellation: 6 },
      scene,
    );
    pst.parent = grp;
    pst.position.set(0, 1.2, 0);
    pst.material = steelMat;
    pst.receiveShadows = true;

    let bMat = distanceBoardMatCache.get(label);
    if (!bMat) {
      bMat = new PBRMaterial(`dMat_${label}`, scene);
      bMat.albedoTexture = createDistanceBoardTexture(scene, label, maxAniso);
      bMat.roughness = 0.42;
      bMat.metallic = 0.05;
      distanceBoardMatCache.set(label, bMat);
    }
    const brd = MeshBuilder.CreateBox(`dBrd_${label}_${z}`, { width: 0.95, height: 1.3, depth: 0.08 }, scene);
    brd.parent = grp;
    brd.position.set(0, 2.1, 0);
    brd.material = bMat;
    brd.receiveShadows = true;
    destructibleWorld.registerProp({
      kind: 'distBoard',
      x,
      y: gy,
      z,
      yaw: rotY,
      instanceIndex: 0,
      node: grp,
      boardMat: bMat,
    });
  };

  addDistanceBoard(-9.8, 115, Math.PI, '150');
  addDistanceBoard(-9.8, 130, Math.PI, '100');
  addDistanceBoard(-9.8, 145, Math.PI, '50');
  if (northBridgeSample) {
    for (const [dtBack, lbl] of [
      [0.011, '150'],
      [0.006, '100'],
    ] as Array<[number, string]>) {
      const tb = (northBridgeSample.t - dtBack + 1) % 1;
      const bp = getCurvePointAt(tb);
      const bt = getCurveTangentAt(tb);
      addDistanceBoard(
        bp.x + -bt.z * (halfW + 1.8),
        bp.z + bt.x * (halfW + 1.8),
        Math.atan2(-bt.x, -bt.z),
        lbl,
      );
    }
  }

  // 14. Trackside Racing Flags & Reflective Highway Bollards
  const flagPoleMesh = MeshBuilder.CreateCylinder(
    'flagPoles',
    { diameterTop: 0.07, diameterBottom: 0.1, height: 5.2, tessellation: 6 },
    scene,
  );
  flagPoleMesh.bakeTransformIntoVertices(Matrix.Translation(0, 2.6, 0));
  flagPoleMesh.parent = worldRoot;
  flagPoleMesh.material = aluminumMat;

  const flagBannerMesh = MeshBuilder.CreateBox('flagBanners', { width: 0.04, height: 2.5, depth: 0.78 }, scene);
  flagBannerMesh.bakeTransformIntoVertices(Matrix.Translation(0, 3.85, 0.42));
  flagBannerMesh.parent = worldRoot;
  const flagMat = new PBRMaterial('flagMat', scene);
  flagMat.albedoColor = Color3.White();
  flagMat.roughness = 0.55;
  flagMat.metallic = 0.02;
  flagBannerMesh.material = flagMat;

  const flagInst: Array<{ pos: Vector3; yaw: number; color: [number, number, number] }> = [];
  for (let i = 0; i < 48; i++) {
    const t = (0.02 + (i / 48) * 0.96) % 1;
    const p = getCurvePointAt(t);
    if (isBridgeCorridor(p.x, p.z)) continue;
    const tan = getCurveTangentAt(t);
    const side = i % 2 === 0 ? 1 : -1;
    const fx = p.x + -tan.z * side * (halfW + 3.2);
    const fz = p.z + tan.x * side * (halfW + 3.2);
    const fy = groundHeightAt(fx, fz);
    const col: [number, number, number] =
      i % 3 === 0 ? [0.78, 0.12, 0.12] : i % 3 === 1 ? [0.92, 0.48, 0.04] : [0.92, 0.94, 0.96];
    const flagYaw = Math.atan2(tan.x, tan.z);
    const flagIdx = flagInst.length;
    flagInst.push({ pos: new Vector3(fx, fy, fz), yaw: flagYaw, color: col });
    destructibleWorld.registerProp({
      kind: 'flag',
      x: fx,
      y: fy,
      z: fz,
      yaw: flagYaw,
      instanceIndex: flagIdx,
      color: col,
    });
  }
  applyThinInstances(flagPoleMesh, flagInst, true, false);
  applyThinInstances(flagBannerMesh, flagInst, true, false);
  destructibleWorld.bindFlagMeshes(flagPoleMesh, flagBannerMesh, aluminumMat);

  const bolMesh = MeshBuilder.CreateCylinder(
    'bollards',
    { diameterTop: 0.14, diameterBottom: 0.18, height: 0.95, tessellation: 6 },
    scene,
  );
  bolMesh.bakeTransformIntoVertices(Matrix.Translation(0, 0.475, 0));
  bolMesh.parent = worldRoot;
  const bolMat = new PBRMaterial('bolMat', scene);
  bolMat.albedoColor = Color3.FromHexString('#2c3648').toLinearSpace();
  bolMat.roughness = 0.7;
  bolMat.metallic = 0.1;
  bolMesh.material = bolMat;

  const bolCapMesh = MeshBuilder.CreateCylinder(
    'bollardCaps',
    { diameter: 0.15, height: 0.16, tessellation: 6 },
    scene,
  );
  bolCapMesh.bakeTransformIntoVertices(Matrix.Translation(0, 0.8, 0));
  bolCapMesh.parent = worldRoot;
  bolCapMesh.material = bridgeAmberMat;

  const bolInst: Array<{ pos: Vector3 }> = [];
  for (let i = 0; i < 180; i++) {
    const t = i / 180;
    const p = getCurvePointAt(t);
    if (isBridgeCorridor(p.x, p.z)) continue;
    const tan = getCurveTangentAt(t);
    const side = i % 2 === 0 ? 1 : -1;
    const bx = p.x + -tan.z * side * (halfW + 1.15);
    const bz = p.z + tan.x * side * (halfW + 1.15);
    const by = groundHeightAt(bx, bz);
    const bolIdx = bolInst.length;
    bolInst.push({ pos: new Vector3(bx, by, bz) });
    destructibleWorld.registerProp({
      kind: 'bollard',
      x: bx,
      y: by,
      z: bz,
      yaw: 0,
      instanceIndex: bolIdx,
    });
  }
  applyThinInstances(bolMesh, bolInst, true, false);
  applyThinInstances(bolCapMesh, bolInst, true, false);
  destructibleWorld.bindBollardMeshes(bolMesh, bolCapMesh, bolMat, bridgeAmberMat, bolInst.length);

  // 15. Streamlined 1970 Art-Deco "ROTA DA SERRA DINER" & Vintage Gas Pumps (-22, z=-78)
  // Removed on alpine ("Pico Glacial"); kept on coast and desert.
  if (!isAlpine) {
  const diner = new TransformNode('DinerStop', scene);
  diner.parent = worldRoot;
  const dinerY = groundHeightAt(-22, -78);
  diner.position.set(-22, dinerY, -78);
  diner.rotationQuaternion = Quaternion.RotationYawPitchRoll(Math.PI * 0.5, 0, 0);

  const apron = MeshBuilder.CreateBox('dinerApron', { width: 18, height: 0.5, depth: 16 }, scene);
  apron.parent = diner;
  apron.position.set(0, -0.08, 0);
  apron.material = concreteMat;
  apron.receiveShadows = true;

  // Streamlined ribbed stainless steel diner body
  const dinerMat = new PBRMaterial('dinerMat', scene);
  dinerMat.albedoColor = Color3.FromHexString('#d8e0e8').toLinearSpace();
  dinerMat.roughness = 0.28;
  dinerMat.metallic = 0.65;

  const dinerBody = MeshBuilder.CreateBox('dinerBody', { width: 12.0, height: 3.8, depth: 6.8 }, scene);
  dinerBody.parent = diner;
  dinerBody.position.set(0, 2.0, -3.8);
  dinerBody.material = dinerMat;
  addBoxCol('dinerBodyCol', -25.8, dinerY + 2.0, -78, 6.8, 4.2, 12.0);

  // Ribbed stainless steel accent trim bands
  const dinerRedMeshes: Mesh[] = [];
  for (let yb = 0.5; yb <= 3.4; yb += 0.95) {
    const strip = MeshBuilder.CreateBox(`dinerRib_${yb}`, { width: 12.1, height: 0.12, depth: 6.9 }, scene);
    strip.parent = diner;
    strip.position.set(0, yb, -3.8);
    strip.material = redTrimMat;
    dinerRedMeshes.push(strip);
  }

  // Glowing panoramic diner windows with warm interior booth lighting
  const dinerWinMat = new PBRMaterial('dinerWinMat', scene);
  dinerWinMat.albedoColor = Color3.FromHexString('#f5d982').toLinearSpace();
  dinerWinMat.emissiveColor = Color3.FromHexString('#e89412').toLinearSpace();
  dinerWinMat.roughness = 0.18;
  dinerWinMat.metallic = 0.1;

  const dinerWin = MeshBuilder.CreateBox('dinerWin', { width: 10.2, height: 1.5, depth: 0.18 }, scene);
  dinerWin.parent = diner;
  dinerWin.position.set(0, 2.0, -0.35);
  dinerWin.material = dinerWinMat;

  const dinerCanopy = MeshBuilder.CreateBox('dinerCanopy', { width: 14.2, height: 0.38, depth: 6.8 }, scene);
  dinerCanopy.parent = diner;
  dinerCanopy.position.set(0, 4.0, 2.4);
  dinerCanopy.material = redTrimMat;
  dinerRedMeshes.push(dinerCanopy);

  // Canopy support columns
  const dinerColMeshes: Mesh[] = [];
  for (const cx of [-5.6, 5.6]) {
    const col = MeshBuilder.CreateCylinder(`dinerCol_${cx}`, { diameter: 0.32, height: 4.0, tessellation: 10 }, scene);
    col.parent = diner;
    col.position.set(cx, 2.0, 2.4);
    col.material = aluminumMat;
    dinerColMeshes.push(col);
    addCylCol(`dinerColPhys_${cx}`, -19.6, dinerY + 2.0, -78 - cx, 0.25, 4.0);
  }
  mergeStaticGroup('dinerColumns', dinerColMeshes, worldRoot, { receiveShadows: false });

  // Dual vintage 1970s twin-globe gas pumps with price dials & hoses
  const dinerGlowMeshes: Mesh[] = [];
  for (const px of [-2.4, 2.4]) {
    const pumpBase = MeshBuilder.CreateBox(`dinerPumpBase_${px}`, { width: 0.85, height: 1.8, depth: 0.65 }, scene);
    pumpBase.parent = diner;
    pumpBase.position.set(px, 1.0, 2.4);
    pumpBase.material = redTrimMat;
    dinerRedMeshes.push(pumpBase);

    // Glowing glass brand globe atop pump (parented to diner so pumpBase merges cleanly)
    const globe = MeshBuilder.CreateSphere(`dinerGlobe_${px}`, { diameter: 0.44, segments: 8 }, scene);
    globe.parent = diner;
    globe.position.set(px, 2.15, 2.4);
    globe.material = bridgeAmberMat;
    dinerGlowMeshes.push(globe);

    const dial = MeshBuilder.CreateBox(`dinerDial_${px}`, { width: 0.55, height: 0.45, depth: 0.72 }, scene);
    dial.parent = diner;
    dial.position.set(px, 1.42, 2.4);
    dial.material = bridgeAmberMat;
    dinerGlowMeshes.push(dial);
    addCylCol(`dinerPumpPhys_${px}`, -19.6, dinerY + 1.0, -78 - px, 0.55, 2.2);
  }
  mergeStaticGroup('dinerRedTrim', dinerRedMeshes, worldRoot, { receiveShadows: false });
  mergeStaticGroup('dinerGlobeDials', dinerGlowMeshes, worldRoot, { receiveShadows: false });

  const dinerSignTex = createSignTexture(
    scene,
    'dinerSignTex',
    'ROTA DA SERRA',
    'COMBUSTÍVEL 98 OCTANAS · LANCHES 24H',
    '#991b1b',
    maxAniso,
  );
  const dinerSignMat = new PBRMaterial('dinerSignMat', scene);
  dinerSignMat.albedoTexture = dinerSignTex;
  dinerSignMat.emissiveTexture = dinerSignTex;
  dinerSignMat.emissiveColor = new Color3(0.55, 0.55, 0.55);
  dinerSignMat.roughness = 0.32;
  const dinerSign = MeshBuilder.CreateBox('dinerSign', { width: 8.2, height: 1.6, depth: 0.28 }, scene);
  dinerSign.parent = diner;
  dinerSign.position.set(0, 5.2, 2.4);
  dinerSign.material = dinerSignMat;
  // Back face twin rotated 180°: the single-box UVs mirror the text on the side facing the road
  const dinerSignBack = MeshBuilder.CreateBox('dinerSignBack', { width: 8.2, height: 1.6, depth: 0.24 }, scene);
  dinerSignBack.parent = diner;
  dinerSignBack.position.set(0, 5.2, 2.4);
  dinerSignBack.rotationQuaternion = Quaternion.RotationYawPitchRoll(Math.PI, 0, 0);
  dinerSignBack.material = dinerSignMat;
  }

  // Coast-only landmarks: summit overlook + bay pier/boat/lighthouse
  // (desert has its own landmarks in desertTheme/desert; alpine scenery comes from ALPES-2)
  if (isCoast) {
    // 16. Serra do Canyon Summit Overlook Timber Deck (x=240, z=526)
    const overlook = new TransformNode('OverlookDeck', scene);
    overlook.parent = worldRoot;
    const overlookY = groundHeightAt(240, 526);
    overlook.position.set(240, overlookY, 526);
    const woodMat = new PBRMaterial('woodMat', scene);
    woodMat.albedoColor = Color3.FromHexString('#d8bfa6').toLinearSpace();
    woodMat.albedoTexture = createPbrWoodPlanksTexture(scene, maxAniso);
    woodMat.roughness = 0.88;
    woodMat.metallic = 0.0;

    const overlookWoodMeshes: Mesh[] = [];
    const deck = MeshBuilder.CreateBox('overlookDeck', { width: 15.0, height: 0.38, depth: 7.2 }, scene);
    deck.parent = overlook;
    deck.position.set(0, 0.2, 0);
    deck.material = woodMat;
    deck.receiveShadows = true;
    overlookWoodMeshes.push(deck);

    // Timber handrails & balusters
    for (let rx = -6.8; rx <= 6.8; rx += 1.7) {
      const rPost = MeshBuilder.CreateBox(`rPost_${rx}`, { width: 0.16, height: 1.25, depth: 0.16 }, scene);
      rPost.parent = overlook;
      rPost.position.set(rx, 0.9, 3.4);
      rPost.material = woodMat;
      overlookWoodMeshes.push(rPost);
    }
    const topRail = MeshBuilder.CreateBox('overlookRail', { width: 14.4, height: 0.14, depth: 0.18 }, scene);
    topRail.parent = overlook;
    topRail.position.set(0, 1.48, 3.4);
    topRail.material = woodMat;
    overlookWoodMeshes.push(topRail);

    // Tourist coin observation telescope
    const telescope = new TransformNode('telescope', scene);
    telescope.parent = overlook;
    telescope.position.set(0, 0.4, 2.8);

    const scopePole = MeshBuilder.CreateCylinder('scopePole', { diameter: 0.16, height: 1.2, tessellation: 8 }, scene);
    scopePole.parent = telescope;
    scopePole.position.set(0, 0.6, 0);
    scopePole.material = aluminumMat;

    const scopeHead = MeshBuilder.CreateCylinder('scopeHead', { diameter: 0.22, height: 0.75, tessellation: 8 }, scene);
    scopeHead.bakeTransformIntoVertices(Matrix.RotationX(Math.PI * 0.45));
    scopeHead.parent = telescope;
    scopeHead.position.set(0, 1.25, 0.15);
    scopeHead.material = steelMat;

    const miranteMat = new PBRMaterial('miranteMat', scene);
    miranteMat.albedoTexture = createSignTexture(
      scene,
      'miranteTex',
      'MIRANTE DO CANYON',
      'PONTO PANORÂMICO 720m · VISTA DA BAÍA',
      '#14532d',
      maxAniso,
    );
    miranteMat.roughness = 0.4;
    const miranteSign = MeshBuilder.CreateBox('miranteSign', { width: 6.8, height: 1.9, depth: 0.25 }, scene);
    miranteSign.parent = overlook;
    miranteSign.position.set(0, 2.6, -3.0);
    miranteSign.material = miranteMat;
    // Back face twin rotated 180° so the lettering reads correctly from both sides
    const miranteSignBack = MeshBuilder.CreateBox('miranteSignBack', { width: 6.8, height: 1.9, depth: 0.21 }, scene);
    miranteSignBack.parent = overlook;
    miranteSignBack.position.set(0, 2.6, -3.0);
    miranteSignBack.rotationQuaternion = Quaternion.RotationYawPitchRoll(Math.PI, 0, 0);
    miranteSignBack.material = miranteMat;

    for (const sx of [-2.6, 2.6]) {
      const sPost = MeshBuilder.CreateBox(`sPost_${sx}`, { width: 0.22, height: 2.8, depth: 0.22 }, scene);
      sPost.parent = overlook;
      sPost.position.set(sx, 1.5, -3.0);
      sPost.material = woodMat;
      overlookWoodMeshes.push(sPost);
    }
    mergeStaticGroup('overlookTimber', overlookWoodMeshes, worldRoot, { receiveShadows: true });
    addBoxCol('overlookCol', 240, overlookY + 1.5, 526, 15.0, 4.5, 7.2);

    // 17. Coastal Bay Wooden Pier, Moored Sailboat & Spiral Striped Lighthouse
    const pier = new TransformNode('CoastalPier', scene);
    pier.parent = worldRoot;
    pier.position.set(422, WATER_LEVEL, -140);
    const pierWoodMeshes: Mesh[] = [];
    const pierDeck = MeshBuilder.CreateBox('pierDeck', { width: 26, height: 0.32, depth: 4.2 }, scene);
    pierDeck.parent = pier;
    pierDeck.position.set(11, 0.75, 0);
    pierDeck.material = woodMat;
    pierWoodMeshes.push(pierDeck);

    for (let px = 0; px <= 22; px += 4.2) {
      for (const pz of [-1.8, 1.8]) {
        const piling = MeshBuilder.CreateCylinder(
          `piling_${px}_${pz}`,
          { diameterTop: 0.34, diameterBottom: 0.38, height: 3.4, tessellation: 8 },
          scene,
        );
        piling.parent = pier;
        piling.position.set(px, -0.4, pz);
        piling.material = woodMat;
        pierWoodMeshes.push(piling);
      }
    }
    mergeStaticGroup('coastalPierTimber', pierWoodMeshes, worldRoot, { receiveShadows: false });

    const dockLantern = MeshBuilder.CreateSphere('dockLantern', { diameter: 0.48, segments: 8 }, scene);
    dockLantern.parent = pier;
    dockLantern.position.set(23.5, 1.8, 1.6);
    dockLantern.material = bridgeAmberMat;

    // Moored Sailboat
    const boat = new TransformNode('Sailboat', scene);
    boat.parent = worldRoot;
    boat.position.set(460, WATER_LEVEL, -124);
    boat.rotationQuaternion = Quaternion.RotationYawPitchRoll(0.45, 0, 0);
    const whiteMat = new PBRMaterial('whiteBoatMat', scene);
    whiteMat.albedoColor = Color3.FromHexString('#edf1f5').toLinearSpace();
    whiteMat.roughness = 0.38;
    whiteMat.metallic = 0.08;

    const hull = MeshBuilder.CreateBox('boatHull', { width: 2.8, height: 0.95, depth: 8.2 }, scene);
    hull.parent = boat;
    hull.position.set(0, 0.28, 0);
    hull.material = whiteMat;

    const boatStripe = MeshBuilder.CreateBox('boatStripe', { width: 2.88, height: 0.2, depth: 8.25 }, scene);
    boatStripe.parent = boat;
    boatStripe.position.set(0, 0.52, 0);
    boatStripe.material = redTrimMat;

    const cabin = MeshBuilder.CreateBox('boatCabin', { width: 1.8, height: 0.7, depth: 3.0 }, scene);
    cabin.parent = boat;
    cabin.position.set(0, 0.95, -0.4);
    cabin.material = whiteMat;
    mergeStaticGroup('boatBody', [hull, cabin], worldRoot, { receiveShadows: false });

    const mast = MeshBuilder.CreateCylinder(
      'boatMast',
      { diameterTop: 0.12, diameterBottom: 0.18, height: 8.8, tessellation: 8 },
      scene,
    );
    mast.parent = boat;
    mast.position.set(0, 5.1, 0.2);
    mast.material = aluminumMat;

    const sailMat = new PBRMaterial('sailMat', scene);
    sailMat.albedoColor = Color3.FromHexString('#efe4c6').toLinearSpace();
    sailMat.roughness = 0.78;
    sailMat.backFaceCulling = false;
    const sailMesh = new Mesh('boatSail', scene);
    sailMesh.parent = boat;
    const sailVd = new VertexData();
    sailVd.positions = [0, 1.8, 0.15, 0, 8.6, 0.15, 0, 2.0, -3.2];
    sailVd.indices = [0, 1, 2];
    const sailNorm: number[] = [];
    VertexData.ComputeNormals(sailVd.positions, sailVd.indices, sailNorm, { useRightHandedSystem: true });
    sailVd.normals = sailNorm;
    sailVd.applyToMesh(sailMesh, false);
    sailMesh.material = sailMat;

    // Coastal Lighthouse (x=585, z=-195)
    const lhBaseY = terrainSurfaceHeightAt(585, -195);
    const lighthouse = new TransformNode('Lighthouse', scene);
    lighthouse.parent = worldRoot;
    lighthouse.position.set(585, lhBaseY, -195);

    const lhStone = MeshBuilder.CreateCylinder('lhStone', { diameterTop: 6.8, diameterBottom: 8.8, height: 3.6, tessellation: 8 }, scene);
    lhStone.parent = lighthouse;
    lhStone.position.set(0, 0.6, 0);
    lhStone.material = concreteMat;

    const lhLower = MeshBuilder.CreateCylinder('lhLower', { diameterTop: 4.4, diameterBottom: 5.6, height: 6.8, tessellation: 14 }, scene);
    lhLower.parent = lighthouse;
    lhLower.position.set(0, 5.6, 0);
    lhLower.material = whiteMat;

    const lhBand = MeshBuilder.CreateCylinder('lhBand', { diameterTop: 3.6, diameterBottom: 4.4, height: 5.4, tessellation: 14 }, scene);
    lhBand.parent = lighthouse;
    lhBand.position.set(0, 11.6, 0);
    lhBand.material = redTrimMat;

    const lhUpper = MeshBuilder.CreateCylinder('lhUpper', { diameterTop: 3.1, diameterBottom: 3.6, height: 3.8, tessellation: 14 }, scene);
    lhUpper.parent = lighthouse;
    lhUpper.position.set(0, 16.2, 0);
    lhUpper.material = whiteMat;
    mergeStaticGroup('lhWhiteShaft', [lhLower, lhUpper], worldRoot, { receiveShadows: false });

    const lhLantern = MeshBuilder.CreateCylinder('lhLantern', { diameter: 2.5, height: 2.2, tessellation: 12 }, scene);
    lhLantern.parent = lighthouse;
    lhLantern.position.set(0, 19.1, 0);
    lhLantern.material = bridgeAmberMat;

    const lhCap = MeshBuilder.CreateCylinder('lhCap', { diameterTop: 0, diameterBottom: 3.2, height: 1.8, tessellation: 12 }, scene);
    lhCap.parent = lighthouse;
    lhCap.position.set(0, 20.9, 0);
    lhCap.material = redTrimMat;
    mergeStaticGroup('lhRedParts', [lhBand, lhCap], worldRoot, { receiveShadows: false });
    addCylCol('lighthouseCol', 585, lhBaseY + 6, -195, 4.0, 13);
  }

  // 18. ThinInstanced Low-Poly Rocks/Boulders, Bush Shrubs & Grass Tufts generated via Blender CLI
  const boulderInst: Array<{ pos: Vector3; yaw: number; scale: Vector3; color: [number, number, number] }> = [];
  let bAttempt = 0;
  const maxBoulders = isDesert ? (isMobile ? 150 : 230) : isMobile ? 120 : 180;
  while (boulderInst.length < maxBoulders && bAttempt < 1400) {
    bAttempt++;
    const ang = bAttempt * 2.39996;
    const rad = 28 + ((bAttempt * 67) % 500);
    const bx = 165 + Math.cos(ang) * rad * 1.03;
    const bz = 45 + Math.sin(ang) * rad * 0.96;
    const by = terrainSurfaceHeightAt(bx, bz);
    if (by < WATER_LEVEL + 0.35) continue;
    const bs = 0.55 + ((bAttempt * 19) % 120) / 100;
    if (isRestrictedPropZone(bx, bz, 14.6 + 1.05 * bs, 2.2)) continue;
    boulderInst.push({
      pos: new Vector3(bx, by - 0.12 * bs, bz),
      yaw: bAttempt * 0.85,
      scale: new Vector3(bs * 1.15, bs * 0.86, bs),
      color: isDesert
        ? [1.0 + (bAttempt % 5) * 0.03, 0.7 + (bAttempt % 4) * 0.035, 0.52 + (bAttempt % 6) * 0.03]
        : isAlpine
          ? [0.70 + (bAttempt % 5) * 0.03, 0.78 + (bAttempt % 4) * 0.03, 0.92 + (bAttempt % 6) * 0.025]
          : [0.88 + (bAttempt % 5) * 0.03, 0.89 + (bAttempt % 4) * 0.03, 0.90 + (bAttempt % 6) * 0.025],
    });
    addCylCol(`boulderCol_${bAttempt}`, bx, by + 0.6, bz, 1.05 * bs, 1.6);
  }

  for (let i = 0; i < 42; i++) {
    const t = (i * 0.0238 + 0.03) % 1;
    const p = getCurvePointAt(t);
    const tan = getCurveTangentAt(t);
    const side = i % 2 === 0 ? 1 : -1;
    const bs = 0.52 + (i % 4) * 0.22;
    const distLat = halfW + 7.6 + bs + (i % 3) * 1.8;
    const bx = p.x + -tan.z * side * distLat;
    const bz = p.z + tan.x * side * distLat;
    const by = terrainSurfaceHeightAt(bx, bz);
    if (
      by > WATER_LEVEL + 0.4 &&
      !isBridgeCorridor(bx, bz) &&
      !isRestrictedPropZone(bx, bz, 14.5 + 0.95 * bs, 2.4)
    ) {
      boulderInst.push({
        pos: new Vector3(bx, by - 0.12 * bs, bz),
        yaw: i * 0.92,
        scale: new Vector3(bs * 1.25, bs * 0.90, bs * 1.05),
        color: isDesert
          ? [1.0 + (i % 4) * 0.035, 0.71 + (i % 5) * 0.035, 0.53 + (i % 3) * 0.03]
          : isAlpine
            ? [0.70 + (i % 4) * 0.035, 0.78 + (i % 5) * 0.03, 0.92 + (i % 3) * 0.03]
            : [0.88 + (i % 4) * 0.035, 0.89 + (i % 5) * 0.03, 0.90 + (i % 3) * 0.03],
      });
      addCylCol(`roadsideBoulderCol_${i}`, bx, by + 0.5, bz, 0.95 * bs, 1.4);
    }
  }
  if (!isDesert && mountainSurfaceSample && !USE_CC0_MOUNTAINS) {
    const mtnBoulderTarget = isAlpine ? (isMobile ? 45 : 85) : isMobile ? 95 : 175;
    let mPlaced = 0;
    let mTry = 0;
    while (mPlaced < mtnBoulderTarget && mTry < 4800) {
      mTry++;
      const ang = mTry * 2.39996 + 0.55;
      const rad = 425 + Math.pow(((mTry * 59) % 1000) / 1000, 1.18) * 520;
      const bx = trackCentroid.x + Math.cos(ang) * rad;
      const bz = trackCentroid.z + Math.sin(ang) * rad;
      if (distToRoadFast(bx, bz) < 24) continue;
      if (isCoast && bx > 315 && bx < 735 && bz > -270 && bz < -12) continue;

      const ms = mountainSurfaceSample(bx, bz);
      if (!ms.onMountain || ms.tRad > 0.34) continue;
      if (ms.y < 3.5 || ms.y > 68 || ms.ny < 0.62 || ms.ny > 0.92) continue;
      const cluster = fbm3(bx * 0.013 + 5.1, 0.4, bz * 0.013 + 2.3, 2);
      if (cluster < 0.44 && mTry % 4 !== 0) continue;

      const bs = 1.55 + ((mTry * 31) % 245) / 100;
      boulderInst.push({
        pos: new Vector3(bx, ms.y - 0.34 * bs, bz),
        yaw: mTry * 1.17,
        scale: new Vector3(
          bs * (1.05 + (mTry % 4) * 0.14),
          bs * (0.72 + (mTry % 3) * 0.12),
          bs * (0.95 + (mTry % 5) * 0.10),
        ),
        color: isAlpine
          ? [0.70 + (mTry % 5) * 0.03, 0.78 + (mTry % 4) * 0.03, 0.92 + (mTry % 6) * 0.025]
          : [0.84 + (mTry % 5) * 0.035, 0.85 + (mTry % 4) * 0.035, 0.87 + (mTry % 6) * 0.03],
      });
      mPlaced++;
    }
  }
  // Quaternius Ultimate Nature Pack (CC0): rochas variadas (com musgo / neve / deserto).
  const rockFiles = isDesert
    ? ['quat_rock_1.glb', 'quat_rock_2.glb', 'quat_rock_3.glb', 'quat_rock_moss_2.glb']
    : isAlpine
      ? ['quat_rock_snow_1.glb', 'quat_rock_snow_2.glb', 'quat_rock_moss_1.glb', 'quat_rock_2.glb', 'quat_rock_snow_1.glb']
      : ['quat_rock_1.glb', 'quat_rock_2.glb', 'quat_rock_3.glb', 'quat_rock_moss_1.glb', 'quat_rock_moss_2.glb'];
  const rockSpecies = rockFiles.map((file) => ({ file, list: [] as typeof boulderInst }));
  boulderInst.forEach((tr, i) => rockSpecies[i % rockSpecies.length].list.push(tr));
  for (const sp of rockSpecies) {
    if (sp.list.length === 0) continue;
    loadThinInstancedGlb(scene, worldRoot, sp.file, () => sp.list, {
      shadowGenerator,
      castShadows: false,
      receiveShadows: false,
    });
  }

  const shrubInst: Array<{ pos: Vector3; yaw: number; scale: Vector3; color: [number, number, number] }> = [];
  let sAttempt = 0;
  const maxShrubs = isDesert ? (isMobile ? 160 : 250) : isAlpine ? (isMobile ? 70 : 130) : isMobile ? 280 : 480;

  for (let z = -120; z <= 210; z += 15.0) {
    const sz = z + ((sAttempt * 5) % 9) - 4.5;
    const sx = -18.5 - (sAttempt % 4) * 4.2;
    const sy = terrainSurfaceHeightAt(sx, sz);
    if (sy > WATER_LEVEL + 0.35 && !isRestrictedPropZone(sx, sz, 12.5, 2.0)) {
      const ss = 0.78 + (sAttempt % 4) * 0.14;
      shrubInst.push({
        pos: new Vector3(sx, sy - 0.06 * ss, sz),
        yaw: sAttempt * 1.35,
        scale: new Vector3(ss * 1.08, ss * 0.92, ss * 1.08),
        color: isDesert
          ? [1.02 + (sAttempt % 5) * 0.04, 0.86 + (sAttempt % 4) * 0.04, 0.58 + (sAttempt % 3) * 0.04]
          : isAlpine
            ? [0.66 + (sAttempt % 5) * 0.04, 0.64 + (sAttempt % 4) * 0.035, 0.56 + (sAttempt % 3) * 0.04]
            : [0.88 + (sAttempt % 5) * 0.04, 0.92 + (sAttempt % 4) * 0.035, 0.84 + (sAttempt % 3) * 0.04],
      });
    }
    sAttempt++;
  }

  while (shrubInst.length < maxShrubs && sAttempt < 3800) {
    sAttempt++;
    const ang = sAttempt * 2.39996 + 0.8;
    const rad = 20 + ((sAttempt * 43) % 535);
    const sx = 165 + Math.cos(ang) * rad * 1.03;
    const sz = 45 + Math.sin(ang) * rad * 0.97;
    const sy = terrainSurfaceHeightAt(sx, sz);
    if (sy < WATER_LEVEL + 0.45) continue;
    if (isRestrictedPropZone(sx, sz, 12.5, 2.0)) continue;
    const ss = 0.70 + ((sAttempt * 23) % 75) / 100;
    shrubInst.push({
      pos: new Vector3(sx, sy - 0.06 * ss, sz),
      yaw: sAttempt * 1.3,
      scale: new Vector3(ss * 1.08, ss * 0.90, ss * 1.08),
      color: isDesert
        ? [1.0 + (sAttempt % 6) * 0.035, 0.84 + (sAttempt % 5) * 0.04, 0.56 + (sAttempt % 4) * 0.04]
        : isAlpine
          ? [0.64 + (sAttempt % 6) * 0.035, 0.62 + (sAttempt % 5) * 0.035, 0.55 + (sAttempt % 4) * 0.04]
          : [0.86 + (sAttempt % 6) * 0.035, 0.90 + (sAttempt % 5) * 0.035, 0.82 + (sAttempt % 4) * 0.04],
    });
  }

  for (let i = 0; i < (isDesert ? 80 : isAlpine ? 50 : 140); i++) {
    const t = (i * 0.0071 + 0.015) % 1;
    const p = getCurvePointAt(t);
    const tan = getCurveTangentAt(t);
    const side = i % 2 === 0 ? 1 : -1;
    const distLat = halfW + curbW + gravelW + 2.0 + (i % 5) * 1.1;
    const sx = p.x + -tan.z * side * distLat;
    const sz = p.z + tan.x * side * distLat;
    const sy = terrainSurfaceHeightAt(sx, sz);
    if (
      sy > WATER_LEVEL + 0.25 &&
      !isBridgeCorridor(sx, sz) &&
      !isRestrictedPropZone(sx, sz, 12.5, 2.0)
    ) {
      const ss = 0.62 + (i % 5) * 0.14;
      shrubInst.push({
        pos: new Vector3(sx, sy - 0.06 * ss, sz),
        yaw: i * 1.25,
        scale: new Vector3(ss * 1.06, ss * 0.88, ss * 1.06),
        color: isDesert
          ? [1.0 + (i % 5) * 0.04, 0.85 + (i % 4) * 0.04, 0.58 + (i % 3) * 0.035]
          : isAlpine
            ? [0.64 + (i % 5) * 0.035, 0.62 + (i % 4) * 0.03, 0.55 + (i % 3) * 0.04]
            : [0.88 + (i % 5) * 0.035, 0.92 + (i % 4) * 0.03, 0.84 + (i % 3) * 0.04],
      });
    }
  }
  if (!isDesert && mountainSurfaceSample && !USE_CC0_MOUNTAINS) {
    const mtnShrubTarget = isAlpine ? (isMobile ? 45 : 90) : isMobile ? 110 : 210;
    let msPlaced = 0;
    let msTry = 0;
    while (msPlaced < mtnShrubTarget && msTry < 4200) {
      msTry++;
      const ang = msTry * 2.39996 + 1.07;
      const rad = 420 + Math.pow(((msTry * 41) % 1000) / 1000, 1.32) * 420;
      const sx = trackCentroid.x + Math.cos(ang) * rad;
      const sz = trackCentroid.z + Math.sin(ang) * rad;
      if (distToRoadFast(sx, sz) < 22) continue;
      if (isCoast && sx > 315 && sx < 735 && sz > -270 && sz < -12) continue;

      const ms = mountainSurfaceSample(sx, sz);
      if (!ms.onMountain || ms.tRad > 0.26) continue;
      if (ms.y < 2.5 || ms.y > 28 || ms.ny < 0.78) continue;

      const ss = 0.85 + ((msTry * 19) % 85) / 100;
      shrubInst.push({
        pos: new Vector3(sx, ms.y - 0.10 * ss, sz),
        yaw: msTry * 1.41,
        scale: new Vector3(ss * 1.15, ss * 0.92, ss * 1.15),
        color: isAlpine
          ? [0.64 + (msTry % 6) * 0.035, 0.62 + (msTry % 5) * 0.035, 0.56 + (msTry % 4) * 0.035]
          : [0.84 + (msTry % 6) * 0.035, 0.89 + (msTry % 5) * 0.035, 0.80 + (msTry % 4) * 0.04],
      });
      msPlaced++;
    }
  }
  // Quaternius Ultimate Nature Pack (CC0): arbustos, plantas, cactos e arbustos nevados.
  const shrubFiles = isDesert
    ? ['quat_cactus_1.glb', 'quat_cactus_2.glb', 'quat_cactus_3.glb', 'quat_cactus_flower_1.glb', 'quat_bush_2.glb']
    : isAlpine
      ? ['quat_bush_snow_1.glb', 'quat_bush_snow_1.glb', 'quat_bush_2.glb']
      : ['quat_bush_1.glb', 'quat_bush_2.glb', 'quat_bush_berries_1.glb', 'quat_plant_1.glb', 'quat_plant_2.glb', 'quat_bush_1.glb'];
  const shrubSpecies = shrubFiles.map((file) => ({ file, list: [] as typeof shrubInst }));
  shrubInst.forEach((tr, i) => shrubSpecies[i % shrubSpecies.length].list.push(tr));
  for (const sp of shrubSpecies) {
    if (sp.list.length === 0) continue;
    loadThinInstancedGlb(scene, worldRoot, sp.file, () => sp.list, {
      shadowGenerator,
      castShadows: false,
      receiveShadows: false,
    });
  }

  // Quaternius (CC0): troncos caídos e tocos isolados nas bordas da floresta (coast/alpine).
  if (!isDesert) {
    const deadwoodInst: Array<{ pos: Vector3; yaw: number; scale: Vector3; color: [number, number, number] }> = [];
    for (let i = 0; i < 64; i++) {
      const t = (i * 0.0157 + 0.07) % 1;
      const p = getCurvePointAt(t);
      const tan = getCurveTangentAt(t);
      const side = i % 2 === 0 ? 1 : -1;
      const distLat = halfW + curbW + gravelW + 8 + (i % 7) * 3.4;
      const dx = p.x + -tan.z * side * distLat;
      const dz = p.z + tan.x * side * distLat;
      const dy = terrainSurfaceHeightAt(dx, dz);
      if (dy < WATER_LEVEL + 0.45 || isBridgeCorridor(dx, dz)) continue;
      if (isRestrictedPropZone(dx, dz, 14.5, 2.2)) continue;
      const ds = 0.8 + (i % 5) * 0.16;
      const tint = isAlpine ? 0.86 + (i % 4) * 0.05 : 0.92 + (i % 5) * 0.04;
      deadwoodInst.push({
        pos: new Vector3(dx, dy - 0.03 * ds, dz),
        yaw: i * 1.13,
        scale: new Vector3(ds * 1.05, ds, ds * 1.05),
        color: isAlpine ? [tint * 0.92, tint * 0.95, tint * 1.0] : [tint, tint * 0.98, tint * 0.94],
      });
    }
    const deadwoodSpecies = [
      { file: 'quat_stump.glb', list: [] as typeof deadwoodInst },
      { file: 'quat_log_moss.glb', list: [] as typeof deadwoodInst },
    ];
    deadwoodInst.forEach((tr, i) => deadwoodSpecies[i % deadwoodSpecies.length].list.push(tr));
    for (const sp of deadwoodSpecies) {
      if (sp.list.length === 0) continue;
      loadThinInstancedGlb(scene, worldRoot, sp.file, () => sp.list, {
        shadowGenerator,
        castShadows: false,
        receiveShadows: false,
      });
    }
  }

  const lateralGrassHeightAt = (px: number, pz: number, distLat: number): number => {
    const innerBound = halfW + curbW + gravelW;
    if (distLat <= innerBound) {
      return groundHeightAt(px, pz) + 0.008;
    }
    const outerSpan = Math.max(0.01, vergeW);
    const frac = Math.min(1, Math.max(0, (distLat - innerBound) / outerSpan));
    const gy0 = groundHeightAt(px, pz) + 0.007;
    const gy1 = terrainBedHeightAt(px, pz) + 0.002;
    return gy0 + (gy1 - gy0) * frac;
  };

  // ————————————————————————————————————————————————————————————————————————————
  // Low-poly grass clumps ("moitas")
  // Replaces the old grass_tuft.glb (aloe-like star of 6 curved blades, 126 tris/tuft, 3 materials).
  // A moita = 3-5 clumps of 3-5 rigid flat triangular blades fanned outward (1 triangle per blade,
  // flat-shaded), vertex-colour gradient (dark base → light tip) taken from the world foliage
  // palette, tinted per thin-instance. Three archetype meshes → 3 draw calls, no textures, no
  // shadows, ~20 tris per moita (~10x cheaper than the old tufts).
  // ————————————————————————————————————————————————————————————————————————————
  type GrassMoita = { pos: Vector3; yaw: number; scale: Vector3; color: [number, number, number] };
  const moitaLists: [GrassMoita[], GrassMoita[], GrassMoita[]] = [[], [], []];
  const grassAnchors: Array<{ x: number; z: number }> = [];

  const grassHash = (a: number, b: number): number => {
    let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
  // Smooth low-frequency field used to cluster moitas into natural patches
  const grassPatchNoise = (x: number, z: number): number => {
    const xi = Math.floor(x);
    const zi = Math.floor(z);
    const fx = x - xi;
    const fz = z - zi;
    const sx = fx * fx * (3 - 2 * fx);
    const sz = fz * fz * (3 - 2 * fz);
    const a = grassHash(xi, zi);
    const b = grassHash(xi + 1, zi);
    const c = grassHash(xi, zi + 1);
    const d = grassHash(xi + 1, zi + 1);
    return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
  };
  // PBR albedo/vertex colours are linear: convert the sRGB foliage swatches explicitly.
  const grassSrgbToLinear = (hex: string): [number, number, number] => {
    const c = Color3.FromHexString(hex);
    return [Math.pow(c.r, 2.2), Math.pow(c.g, 2.2), Math.pow(c.b, 2.2)];
  };
  // Matches the rendered grass surface height (verge ribbon near the road, terrain mesh beyond)
  const grassGroundHeightAt = (x: number, z: number): number => {
    const d = distToRoadFast(x, z);
    if (d <= halfW + curbW + gravelW + vergeW + 0.05) return lateralGrassHeightAt(x, z, d);
    return terrainSurfaceHeightAt(x, z);
  };

  const pushMoita = (x: number, z: number, y: number, seed: number, size: number): void => {
    const variant = Math.floor(grassHash(seed, 101) * 3) % 3;
    const r1 = grassHash(seed, 17);
    const r2 = grassHash(seed, 53);
    const r3 = grassHash(seed, 79);
    const warm = r1 * 2 - 1; // cooler (deep pine green) ↔ warmer (yellow-green) per-moita tint
    const bright = 0.94 + r2 * 0.2;
    moitaLists[variant].push({
      pos: new Vector3(x, y - 0.012, z),
      yaw: r3 * Math.PI * 2,
      scale: new Vector3(
        size * (0.92 + r1 * 0.18),
        size * (0.86 + r2 * 0.22),
        size * (0.92 + r3 * 0.18),
      ),
      color: [bright * (1 + warm * 0.06), bright * (1 + warm * 0.01), bright * (1 - warm * 0.08)],
    });
    grassAnchors.push({ x, z });
  };

  // Foliage palette (sRGB): base deep green from the pine/grass set, tip sunlit grass green
  // Desert: dry straw/olive tufts (#7a6a35 → #cdb46a); coast keeps the lush green palette
  const grassClumpBase = grassSrgbToLinear(isDesert ? '#7a683a' : isAlpine ? '#6c6a58' : '#3d6934');
  const grassClumpTip = grassSrgbToLinear(isDesert ? '#bfa769' : isAlpine ? '#b8b49c' : '#74a64a');

  const buildGrassMoitaMesh = (
    name: string,
    seed: number,
    layout: {
      clumps: number;
      bladesMin: number;
      bladesMax: number;
      hMin: number;
      hMax: number;
      radius: number;
      lean: number;
      wMin: number;
      wMax: number;
    },
  ): Mesh => {
    let s = seed >>> 0;
    const rnd = () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
    const positions: number[] = [];
    const normals: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    const baseY = -0.04; // blades sink slightly into the ground so slopes never show a gap

    for (let c = 0; c < layout.clumps; c++) {
      const ca = rnd() * Math.PI * 2;
      const cr = c === 0 ? 0 : layout.radius * (0.35 + rnd() * 0.75);
      const cx = Math.cos(ca) * cr;
      const cz = Math.sin(ca) * cr;
      const blades = layout.bladesMin + Math.floor(rnd() * (layout.bladesMax - layout.bladesMin + 1));
      const fanYaw = rnd() * Math.PI * 2;
      const clumpH = layout.hMin + rnd() * (layout.hMax - layout.hMin);
      for (let b = 0; b < blades; b++) {
        const az = fanYaw + (b / blades) * Math.PI * 2 + (rnd() - 0.5) * 0.7;
        const h = clumpH * (0.75 + rnd() * 0.42);
        const w = layout.wMin + rnd() * (layout.wMax - layout.wMin);
        const lean = layout.lean * (0.55 + rnd() * 0.85);
        const dx = Math.cos(az);
        const dz = Math.sin(az);
        const pxd = -dz;
        const pzd = dx;
        // base edge (two verts, dark) → apex leaning outward (light), with a small sideways curl
        let ax = cx - pxd * w * 0.5;
        let az0 = cz - pzd * w * 0.5;
        let bx = cx + pxd * w * 0.5;
        let bz0 = cz + pzd * w * 0.5;
        const curl = (rnd() - 0.5) * 0.22 * h;
        const tx = cx + dx * lean * h + pxd * curl;
        const tz = cz + dz * lean * h + pzd * curl;
        const ty = baseY + h;
        // flat face normal
        const e1x = bx - ax;
        const e1z = bz0 - az0;
        const e2x = tx - ax;
        const e2y = ty - baseY;
        const e2z = tz - az0;
        let nx = -e1z * e2y;
        let ny = e1z * e2x - e1x * e2z;
        let nz = e1x * e2y;
        const nLen = Math.hypot(nx, ny, nz) || 1;
        // Bias the normal toward the sky: near-vertical blades would otherwise only get ambient
        // light at midday and read almost black next to the sunlit ground.
        nx /= nLen;
        ny = ny / nLen + 0.55;
        nz /= nLen;
        const nbLen = Math.hypot(nx, ny, nz) || 1;
        nx /= nbLen;
        ny /= nbLen;
        nz /= nbLen;
        if (nx * dx + nz * dz < 0) {
          // winding so the front face (and its normal) points outward from the clump
          const swx = ax;
          const swz = az0;
          ax = bx;
          az0 = bz0;
          bx = swx;
          bz0 = swz;
          nx = -nx;
          ny = -ny;
          nz = -nz;
        }
        const i0 = positions.length / 3;
        positions.push(ax, baseY, az0, bx, baseY, bz0, tx, ty, tz);
        normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
        const shade = 0.84 + rnd() * 0.3;
        const baseShade = shade * (0.88 + rnd() * 0.22);
        colors.push(
          grassClumpBase[0] * baseShade, grassClumpBase[1] * baseShade, grassClumpBase[2] * baseShade, 1,
          grassClumpBase[0] * baseShade * 1.07, grassClumpBase[1] * baseShade * 1.05, grassClumpBase[2] * baseShade * 1.02, 1,
          grassClumpTip[0] * shade, grassClumpTip[1] * shade, grassClumpTip[2] * shade, 1,
        );
        indices.push(i0, i0 + 1, i0 + 2);
      }
    }

    const mesh = new Mesh(name, scene);
    const vd = new VertexData();
    vd.positions = positions;
    vd.normals = normals;
    vd.colors = colors;
    vd.indices = indices;
    vd.applyToMesh(mesh, false);
    mesh.parent = worldRoot;
    mesh.disableEdgesRendering();
    mesh.isPickable = false;
    mesh.receiveShadows = false;
    return mesh;
  };

  const grassClumpMat = new PBRMaterial('grassClumpMat', scene);
  grassClumpMat.albedoColor = Color3.White();
  grassClumpMat.roughness = 1.0; // matte: no plastic sheen on the blades
  grassClumpMat.metallic = 0.0;
  grassClumpMat.specularIntensity = 0.06;
  grassClumpMat.environmentIntensity = 0.32;
  grassClumpMat.backFaceCulling = false;
  grassClumpMat.twoSidedLighting = true;
  grassClumpMat.enableSpecularAntiAliasing = true;
  grassClumpMat.maxSimultaneousLights = 4;

  const grassMoitaLayouts = [
    { clumps: 5, bladesMin: 4, bladesMax: 5, hMin: 0.20, hMax: 0.28, radius: 0.34, lean: 0.30, wMin: 0.08, wMax: 0.13 },
    { clumps: 4, bladesMin: 4, bladesMax: 5, hMin: 0.23, hMax: 0.32, radius: 0.42, lean: 0.40, wMin: 0.075, wMax: 0.12 },
    { clumps: 3, bladesMin: 5, bladesMax: 6, hMin: 0.26, hMax: 0.35, radius: 0.50, lean: 0.52, wMin: 0.07, wMax: 0.115 },
  ];

  // 1) Roadside verge (between the paved runoff and the corridor edge): dense moitas
  const vergeMoitaCount = isDesert ? (isMobile ? 220 : 560) : isAlpine ? (isMobile ? 90 : 260) : isMobile ? 640 : 1700;
  for (let i = 0; i < vergeMoitaCount; i++) {
    const t = (i / vergeMoitaCount + (grassHash(i, 3) - 0.5) * 0.0009 + 1) % 1;
    const p = getCurvePointAt(t);
    const tan = getCurveTangentAt(t);
    const side = i % 2 === 0 ? 1 : -1;
    // Skewed toward the runoff edge so the strip nearest the road reads as a grass band
    const distLat = CORRIDOR_PAVE_EDGE + 0.22 + Math.pow(grassHash(i, 11), 1.5) * 3.0;
    const gx = p.x + -tan.z * side * distLat;
    const gz = p.z + tan.x * side * distLat;
    const dRoad = distToRoadFast(gx, gz);
    if (dRoad < CORRIDOR_PAVE_EDGE + 0.15) continue; // never on asphalt / curbs / paved runoff
    if (isBridgeCorridor(gx, gz)) continue;
    if (isRestrictedPropZone(gx, gz, 9.2, 1.1)) continue;
    const gy = lateralGrassHeightAt(gx, gz, dRoad);
    if (gy < WATER_LEVEL + 0.2) continue;
    pushMoita(gx, gz, gy, 1000 + i, 0.92 + grassHash(i, 23) * 0.26);
  }

  // 2) Embankment band either side of the road (between corridor edge and the open terrain)
  const bankMoitaCount = isDesert ? (isMobile ? 200 : 520) : isAlpine ? (isMobile ? 70 : 200) : isMobile ? 640 : 1600;
  for (let i = 0; i < bankMoitaCount; i++) {
    const t = (i / bankMoitaCount + (grassHash(i, 37) - 0.5) * 0.0012 + 1) % 1;
    const p = getCurvePointAt(t);
    const tan = getCurveTangentAt(t);
    const side = i % 2 === 0 ? 1 : -1;
    const band = Math.pow(grassHash(i, 41), 1.25);
    const distLat = CORRIDOR_VERGE_OUT + 0.45 + band * 12.5;
    const gx = p.x + -tan.z * side * distLat;
    const gz = p.z + tan.x * side * distLat;
    const dRoad = distToRoadFast(gx, gz);
    if (dRoad < CORRIDOR_VERGE_OUT + 0.25) continue;
    if (isBridgeCorridor(gx, gz)) continue;
    if (isRestrictedPropZone(gx, gz, 9.4, 1.2)) continue;
    const gy = terrainSurfaceHeightAt(gx, gz);
    if (gy < WATER_LEVEL + 0.2) continue;
    pushMoita(gx, gz, gy, 20000 + i, 0.9 + grassHash(i, 47) * 0.34);
  }

  // 3) Open fields: patchy moitas clustered by a low-frequency field, clean lawn between patches
  const meadowMoitaCount = isDesert ? (isMobile ? 110 : 260) : isAlpine ? (isMobile ? 40 : 110) : isMobile ? 320 : 780;
  for (let m = 0; m < meadowMoitaCount; m++) {
    const ang = m * 2.39996 + 1.2;
    const rad = 30 + ((m * 37) % 515);
    const mx = 165 + Math.cos(ang) * rad * 1.02;
    const mz = 45 + Math.sin(ang) * rad * 0.98;
    if (isBridgeCorridor(mx, mz)) continue;
    if (isRestrictedPropZone(mx, mz, 12.0, 1.8)) continue;
    if (distToRoadFast(mx, mz) < CORRIDOR_VERGE_OUT + 0.8) continue;
    const patch =
      grassPatchNoise(mx * 0.02 + 3.1, mz * 0.02 + 7.7) +
      (grassPatchNoise(mx * 0.07 + 11.3, mz * 0.07 + 5.9) - 0.5) * 0.4;
    if (patch < 0.52) continue;
    const my = terrainSurfaceHeightAt(mx, mz);
    if (my < WATER_LEVEL + 0.3) continue;
    pushMoita(mx, mz, my, 40000 + m, 0.95 + grassHash(m, 59) * 0.35);
  }

  // 4) Pit-straight infield strips (same footprint as before, now patchy moitas instead of a grid)
  for (let z = -125; z <= 215; z += 6.4) {
    for (let lx = -14.2; lx >= -32; lx -= 5.8) {
      const zi = Math.round(z * 10);
      const li = Math.round(lx * 10);
      const jz = z + (grassHash(li, zi) - 0.5) * 5.0;
      const jx = lx + (grassHash(zi, li) - 0.5) * 4.2;
      if (grassPatchNoise(jx * 0.09 + 4.3, jz * 0.09 + 7.9) < 0.46) continue;
      if (distToRoadFast(jx, jz) < CORRIDOR_PAVE_EDGE + 0.2) continue;
      if (isRestrictedPropZone(jx, jz, 11.6, 1.6)) continue;
      const gy = grassGroundHeightAt(jx, jz);
      if (gy < WATER_LEVEL + 0.25) continue;
      pushMoita(jx, jz, gy, 60000 + (((li & 1023) << 10) | (zi & 1023)), 0.9 + grassHash(li, zi + 7) * 0.35);
    }
    if (z < -36 || z > 42) {
      const zi = Math.round(z * 10);
      const rx = 13.2 + (grassHash(zi, 91) - 0.5) * 3.0;
      const rz = z + (grassHash(zi, 33) - 0.5) * 3.5;
      if (grassPatchNoise(rx * 0.09 + 1.7, rz * 0.09 + 2.3) < 0.44) continue;
      if (distToRoadFast(rx, rz) < CORRIDOR_PAVE_EDGE + 0.2) continue;
      if (isRestrictedPropZone(rx, rz, 11.6, 1.6)) continue;
      const gy = grassGroundHeightAt(rx, rz);
      if (gy < WATER_LEVEL + 0.25) continue;
      pushMoita(rx, rz, gy, 80000 + zi, 0.88 + grassHash(zi, 97) * 0.32);
    }
  }

  // Build the 3 archetype meshes now that every zone has filled its moita list;
  // they are baked into spatial grass chunks (one merged mesh per chunk, distance-culled).
  for (let v = 0; v < 3; v++) {
    const mesh = buildGrassMoitaMesh(
      `grassClumps_${'abc'[v]}`,
      0x51a7 + v * 7919,
      grassMoitaLayouts[v],
    );
    mesh.material = grassClumpMat;
    queueVegTemplate(scene, worldRoot, mesh, moitaLists[v], {
      kind: 'grass',
      group: 'grass',
      material: grassClumpMat,
    });
  }

  // Pequenas pedras angulares cinza-azuladas (paleta de rock_boulder #8b939d, convertida para
  // espaço linear — o antigo #8c8881 em albedoColor PBR renderizava quase branco)
  const pebbleMesh = MeshBuilder.CreateIcoSphere(
    'lowPolyGrassPebbles',
    { radius: 0.5, subdivisions: 1 },
    scene,
  );
  pebbleMesh.convertToFlatShadedMesh();
  pebbleMesh.disableEdgesRendering();
  pebbleMesh.parent = worldRoot;
  pebbleMesh.receiveShadows = false;

  const pebbleMat = new PBRMaterial('lowPolyPebbleMat', scene);
  pebbleMat.wireframe = false;
  pebbleMat.albedoColor = Color3.FromHexString(isDesert ? '#b3714f' : isAlpine ? '#9aa7b8' : '#8b939d').toLinearSpace();
  pebbleMat.roughness = 0.92;
  pebbleMat.metallic = 0.0;
  pebbleMat.environmentIntensity = 0.4;
  pebbleMesh.material = pebbleMat;

  const pebbleInst: Array<{ pos: Vector3; yaw: number; scale: Vector3 }> = [];
  const pebbleStride = isMobile ? 3 : 2;
  for (let i = 0; i < grassAnchors.length; i += pebbleStride) {
    const anchor = grassAnchors[i];
    const clusterCount = i % 4 === 0 ? 2 : 1;
    for (let k = 0; k < clusterCount; k++) {
      const angle = grassHash(i * 13 + k * 7, 211) * Math.PI * 2;
      const offsetDist = 0.45 + grassHash(i, k + 301) * 0.6;
      const px = anchor.x + Math.cos(angle) * offsetDist;
      const pz = anchor.z + Math.sin(angle) * offsetDist;
      if (isBridgeCorridor(px, pz)) continue;
      if (isRestrictedPropZone(px, pz, 9.0, 1.2)) continue;
      if (distToRoadFast(px, pz) < CORRIDOR_PAVE_EDGE + 0.15) continue;

      const py = grassGroundHeightAt(px, pz);
      if (py < WATER_LEVEL + 0.2) continue;

      const sx = 0.2 + grassHash(i, k + 401) * 0.22;
      const sy = sx * (0.5 + grassHash(i, k + 503) * 0.22);
      const sz = sx * (0.76 + grassHash(i, k + 601) * 0.34);
      pebbleInst.push({
        pos: new Vector3(px, py + sy * 0.16, pz),
        yaw: grassHash(i, k + 701) * Math.PI * 2,
        scale: new Vector3(sx, sy, sz),
      });
    }
  }
  queueVegTemplate(scene, worldRoot, pebbleMesh, pebbleInst, { kind: 'pebble' });

  if (isDesert) {
    // Desert theme foundations (owned by MAPA-1, see desertTheme.ts): saguaros/agaves, sandstone
    // mesa enclosed by the hairpin, oasis palms come from section 12b. Phase-2 landscapes (METADE B,
    // desertScenery.ts) are integrated below at the marked hook.
    const hairpinMesaY = terrainSurfaceHeightAt(241, -231);
    buildHairpinMesa({
      scene,
      worldRoot,
      isMobile,
      distToRoadExact,
      centerX: 241,
      centerZ: -231,
      baseY: hairpinMesaY,
    });
    addCylCol('hairpinMesaCol', 241, hairpinMesaY + 9, -231, 27, 19);
    buildDesertFlora({
      scene,
      worldRoot,
      isMobile,
      terrainSurfaceHeightAt,
      distToRoadFast,
      isRestrictedPropZone,
      addCylCol,
      oasis: waterArea,
      waterLevel: WATER_LEVEL,
    });

    // ─────────────────────────────────────────────────────────────────────────
    // METADE B — paisagens e diversão do Cânion Vermelho (src/engine/world/desert/):
    // mesas monumentais, Arco do Cânion, parque eólico animado, Posto/Diner 66 com neon,
    // balões de ar quente, postes com fios, saguaros heróis, placas e redemoinhos.
    // O handle de sombras entra direto em `shadowCasters` (studioScene registra no
    // ShadowGenerator) e o update anima pás/balões/neon/poeira via `desertDynamicUpdaters`
    // → WorldBuildResult.updateDesertScenery(dt, elapsed), chamado no loop do studioScene.
    // Nota: a subárvore `desertSceneryRoot` é excluída do freezeStaticSubtree (nós dinâmicos).
    // ─────────────────────────────────────────────────────────────────────────
    const desertScenery = buildDesertScenery(scene, worldRoot, {
      shadowGenerator: null,
      isMobile,
      isUnderMountain,
    });
    for (let i = 0; i < desertScenery.shadowCasters.length; i++) {
      shadowCasters.push(desertScenery.shadowCasters[i]);
    }
    desertDynamicUpdaters.push(desertScenery.update);
  }

  if (isAlpine) {
    // ─────────────────────────────────────────────────────────────────────────
    // INTEGRAÇÃO ALPES-2 — cenário/paisagens do "Pico Glacial" (src/engine/world/alpine/):
    // chalés com janelas quentes, teleférico, lago congelado detalhado (patinação, trenó,
    // bancos de neve), neve caindo, bonecos de neve, placas, etc.
    // Contrato: buildAlpineScenery(scene, worldRoot, { shadowGenerator, isMobile })
    //   → { shadowCasters: Mesh[]; update(dt, elapsed): void }
    // Subárvore raiz: 'alpineSceneryRoot' (prefixo 'alpinescenery' é ignorado pelo freezeStaticSubtree).
    // Sombras: empurrar para `shadowCasters` ou usar registerShadowZone(x, z, raio, [meshes], true).
    // Animação: alpineDynamicUpdaters.push(scenery.update) → WorldBuildResult.updateDesertScenery(dt, elapsed)
    // (chamado no loop do studioScene).
    // Contexto disponível aqui: scene, worldRoot, isMobile, shadowGenerator, shadowCasters,
    // waterArea (lago congelado 130x80 em (240,70)), terrainSurfaceHeightAt(x,z), distToRoadFast(x,z),
    // distToRoadExact(x,z), isRestrictedPropZone(x,z,clearance,margin), addBoxCol, addCylCol,
    // registerShadowZone, getCurvePointAt/getCurveTangentAt, FINISH_T.
    // Obs.: ALPES-1 NÃO importa './alpine' aqui — a costura final é da coordenação.
    // ─────────────────────────────────────────────────────────────────────────
  }

  // 19. Roadside Delineators (Flexible white highway guide posts with amber reflectors)
  const delinPostMesh = MeshBuilder.CreateCylinder(
    'delinPosts',
    { diameter: 0.08, height: 1.1, tessellation: 6 },
    scene,
  );
  delinPostMesh.bakeTransformIntoVertices(Matrix.Translation(0, 0.55, 0));
  delinPostMesh.parent = worldRoot;
  const delinMat = new PBRMaterial('delinMat', scene);
  delinMat.albedoColor = Color3.FromHexString('#dce2ea').toLinearSpace();
  delinMat.roughness = 0.45;
  delinMat.metallic = 0.1;
  delinPostMesh.material = delinMat;

  const delinRefMesh = MeshBuilder.CreateCylinder(
    'delinReflectors',
    { diameter: 0.086, height: 0.18, tessellation: 6 },
    scene,
  );
  delinRefMesh.bakeTransformIntoVertices(Matrix.Translation(0, 0.88, 0));
  delinRefMesh.parent = worldRoot;
  const delinRefMat = new PBRMaterial('delinRefMat', scene);
  delinRefMat.albedoColor = Color3.FromHexString('#eab308').toLinearSpace();
  delinRefMat.emissiveColor = Color3.FromHexString('#d97706').toLinearSpace();
  delinRefMat.roughness = 0.2;
  delinRefMat.metallic = 0.1;
  delinRefMesh.material = delinRefMat;

  const delinInstances: Array<{ pos: Vector3; yaw: number }> = [];
  const delinCount = 135;
  for (let i = 0; i < delinCount; i++) {
    const t = i / delinCount;
    const p = getCurvePointAt(t);
    const tan = getCurveTangentAt(t);
    if (isBridgeCorridor(p.x, p.z)) continue;
    if (Math.abs(p.x) < 22 && p.z > -40 && p.z < 55) continue;
    const side = i % 2 === 0 ? 1 : -1;
    const rxDir = -tan.z;
    const rzDir = tan.x;
    const dx = p.x + rxDir * side * (halfW + 1.6);
    const dz = p.z + rzDir * side * (halfW + 1.6);
    const dy = groundHeightAt(dx, dz);
    const delinIdx = delinInstances.length;
    delinInstances.push({ pos: new Vector3(dx, dy, dz), yaw: 0 });
    destructibleWorld.registerProp({
      kind: 'delineator',
      x: dx,
      y: dy,
      z: dz,
      yaw: 0,
      instanceIndex: delinIdx,
    });
  }
  applyThinInstances(delinPostMesh, delinInstances, true, false);
  applyThinInstances(delinRefMesh, delinInstances, true, false);
  destructibleWorld.bindDelineatorMeshes(delinPostMesh, delinRefMesh, delinMat, delinRefMat);

  const updateProximityCulling = (playerX: number, playerZ: number) => {
    trackedPlayerX = playerX;
    trackedPlayerZ = playerZ;
    shadowPlayerX = playerX;
    shadowPlayerZ = playerZ;
    const nearPit = Math.abs(playerX - 20) < 75 && Math.abs(playerZ - 4) < 85;
    if (nearPit !== pitLightsEnabled) {
      pitLightsEnabled = nearPit;
      const pitInt = nearPit ? (isMobile ? 16 : 22) : 0;
      for (let i = 0; i < pitLights.length; i++) {
        pitLights[i].intensity = pitInt;
      }
    }
    if (startSignalLight && startSignalLight.intensity > 0) {
      const nearStart = Math.abs(playerX) < 90 && Math.abs(playerZ - 24) < 110;
      if (!nearStart) {
        startSignalLight.intensity = 0;
      }
    }
    if (activeShadowGen) {
      const scaleSq = shadowZoneScale * shadowZoneScale;
      for (let i = 0; i < shadowZones.length; i++) {
        const zone = shadowZones[i];
        const dx = playerX - zone.x;
        const dz = playerZ - zone.z;
        const inRange = dx * dx + dz * dz <= zone.radiusSq * scaleSq;
        if (inRange !== zone.active) {
          zone.active = inRange;
          for (let m = 0; m < zone.meshes.length; m++) {
            if (inRange) {
              activeShadowGen.addShadowCaster(zone.meshes[m], false);
            } else {
              activeShadowGen.removeShadowCaster(zone.meshes[m], false);
            }
          }
        }
      }
    }
  };

  let shadowZoneScale = 1.0;
  const setShadowZoneScale = (scale: number) => {
    const next = Math.max(0.25, Math.min(2.0, scale));
    if (Math.abs(next - shadowZoneScale) < 1e-4) return;
    shadowZoneScale = next;
    updateProximityCulling(trackedPlayerX, trackedPlayerZ);
  };
  const setShadowGenerator = (next: ShadowGenerator | null) => {
    activeShadowGen = next;
  };

  freezeStaticSubtree(worldRoot, { freezeMaterials: true, freezeBounds: true });
  freezeStaticSubtree(colliderRoot, { freezeMaterials: false, freezeBounds: true });

  const CELESTIAL_DIST = 2350;
  let lastSkyGradientHour = -999;
  const updateCelestialPositions = (state: DayNightState, camPos: Vector3) => {
    mountainAtmosState.camPos.copyFrom(camPos);
    const sunVis = state.sunDir.y > -0.14;
    celestialBodies.sunMesh.isVisible = sunVis;
    if (sunVis) {
      celestialBodies.sunMesh.position.set(
        camPos.x + state.sunDir.x * CELESTIAL_DIST,
        camPos.y + state.sunDir.y * CELESTIAL_DIST,
        camPos.z + state.sunDir.z * CELESTIAL_DIST,
      );
    }
    const moonVis = state.moonDir.y > -0.14;
    celestialBodies.moonMesh.isVisible = moonVis;
    if (moonVis) {
      celestialBodies.moonMesh.position.set(
        camPos.x + state.moonDir.x * CELESTIAL_DIST,
        camPos.y + state.moonDir.y * CELESTIAL_DIST,
        camPos.z + state.moonDir.z * CELESTIAL_DIST,
      );
    }
  };

  const skyAtmosphere: SkyAtmosphereController = {
    update: (state: DayNightState, camPos: Vector3, forceSkyRedraw = false) => {
      const hourDiff = Math.abs(state.timeOfDay - lastSkyGradientHour);
      const wrapDiff = Math.min(hourDiff, 24 - hourDiff);
      if (forceSkyRedraw || lastSkyGradientHour < 0 || wrapDiff >= 0.015) {
        skyResult.updateGradient(state);
        lastSkyGradientHour = state.timeOfDay;
      }

      starsResult.mat.alpha = state.starAlpha;
      starsResult.mesh.isVisible = state.starAlpha > 0.01;

      celestialBodies.sunMat.emissiveIntensity = state.sunGlowIntensity;
      celestialBodies.moonMat.emissiveIntensity = state.moonGlowIntensity;
      bridgeAmberMat.emissiveIntensity = 0.5 + state.nightFactor * 2.5;

      for (let i = 0; i < hazeMats.length; i++) {
        hazeMats[i].setVector3('uSunDir', state.sunDir);
        hazeMats[i].setColor3('uMistBaseColor', state.mistBase);
        hazeMats[i].setColor3('uMistSunColor', state.mistSun);
        hazeMats[i].setFloat('uAlphaScale', state.mistAlphaScale);
      }

      mountainAtmosState.camPos.copyFrom(camPos);
      const horBaseR = Math.pow(Math.max(0, state.skyHorizon.r), 2.2);
      const horBaseG = Math.pow(Math.max(0, state.skyHorizon.g), 2.2);
      const horBaseB = Math.pow(Math.max(0, state.skyHorizon.b), 2.2);
      const mistBaseR = Math.pow(Math.max(0, state.mistBase.r), 2.2);
      const mistBaseG = Math.pow(Math.max(0, state.mistBase.g), 2.2);
      const mistBaseB = Math.pow(Math.max(0, state.mistBase.b), 2.2);
      const mistSunR = Math.pow(Math.max(0, state.mistSun.r), 2.2);
      const mistSunG = Math.pow(Math.max(0, state.mistSun.g), 2.2);
      const mistSunB = Math.pow(Math.max(0, state.mistSun.b), 2.2);
      mountainAtmosState.horizonR = mistBaseR * 0.46 + horBaseR * 0.54;
      mountainAtmosState.horizonG = mistBaseG * 0.46 + horBaseG * 0.54;
      mountainAtmosState.horizonB = mistBaseB * 0.46 + horBaseB * 0.54;
      mountainAtmosState.midR = Math.pow(Math.max(0, state.skyMid.r), 2.2);
      mountainAtmosState.midG = Math.pow(Math.max(0, state.skyMid.g), 2.2);
      mountainAtmosState.midB = Math.pow(Math.max(0, state.skyMid.b), 2.2);
      mountainAtmosState.mistBaseR = mistBaseR;
      mountainAtmosState.mistBaseG = mistBaseG;
      mountainAtmosState.mistBaseB = mistBaseB;
      mountainAtmosState.mistSunR = mistSunR;
      mountainAtmosState.mistSunG = mistSunG;
      mountainAtmosState.mistSunB = mistSunB;
      mountainAtmosState.mistAlphaScale = state.mistAlphaScale;
      mountainAtmosState.sunX = state.sunDir.x;
      mountainAtmosState.sunY = state.sunDir.y;
      mountainAtmosState.sunZ = state.sunDir.z;
      mountainAtmosState.nightFactor = state.nightFactor;

      updateCelestialPositions(state, camPos);
    },
    updateCelestialPositions,
  };

  const initialSkyState = createEmptyDayNightState();
  evaluateDayNightState(17.5, initialSkyState);
  skyAtmosphere.update(initialSkyState, new Vector3(0, 2, -5), true);

  // Street-lamp night lighting (Underground-2 style light pools, halos, shafts + pooled real lights).
  // Give the ground materials head-room for the extra pooled SpotLights.
  for (const mat of scene.materials) {
    if (
      mat.name === 'roadMat' ||
      mat.name === 'roadLinesMat' ||
      mat.name === 'trackCurbRedMat' ||
      mat.name === 'trackCurbWhiteMat' ||
      mat.name === 'terrainMat' ||
      mat.name === 'gravelMat' ||
      mat.name === 'vergeMat' ||
      mat.name === 'plazaMat' ||
      mat.name === 'concreteMat' ||
      mat.name === 'pitWallSponsorMat' ||
      mat.name === 'steelMat' ||
      mat.name === 'aluminumMat'
    ) {
      const lit = mat as unknown as { maxSimultaneousLights?: number };
      if (typeof lit.maxSimultaneousLights === 'number') {
        lit.maxSimultaneousLights = Math.max(lit.maxSimultaneousLights, 8);
      }
    }
  }
  const streetLampLights = new StreetLampLights(scene, lampSites, groundHeightAt);
  streetLampLightsRef = streetLampLights;
  destructibleWorld.setLampBrokenListener((idx, broken) => {
    streetLampLights.setLampBroken(idx, broken);
  });

  return {
    waterTex,
    waterBumpTex,
    skyMat,
    hazeMats,
    skyAtmosphere,
    streetLampLights,
    shadowCasters,
    colliderCount,
    destructibleWorld,
    startGantryLights: {
      setState: applyStartGantryState,
      setChronoTimeMs: setStartChronoTimeMs,
    },
    updateProximityCulling,
    setShadowZoneScale,
    setShadowGenerator,
    updateDesertScenery,
  };
}

