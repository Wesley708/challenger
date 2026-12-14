import {
  AbstractMesh,
  Color3,
  Curve3,
  DynamicTexture,
  Effect,
  Engine,
  Material,
  MaterialDefines,
  MaterialPluginBase,
  Matrix,
  Mesh,
  MeshBuilder,
  Node as BabylonNode,
  PBRMaterial,
  PhysicsBody,
  PhysicsMotionType,
  PhysicsShapeBox,
  PhysicsShapeCylinder,
  PointLight,
  Quaternion,
  RawCubeTexture,
  Scene,
  ShaderLanguage,
  ShaderMaterial,
  ShadowGenerator,
  StandardMaterial,
  Texture,
  TransformNode,
  Vector3,
  Vector4,
  VertexBuffer,
  VertexData,
} from '@babylonjs/core';
import { getAssetUrl, importGlbMeshes, loadGlbAssetContainer } from '../utils/assets';
import { DestructibleWorldManager } from './destructibleProps';

const ASSET_MODELS_DIR = getAssetUrl('assets/models/');
import {
  clearCurbSurfaces,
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

export interface DayNightState {
  timeOfDay: number;
  nightFactor: number;
  sunDir: Vector3;
  moonDir: Vector3;
  lightDir: Vector3;
  lightOffset: Vector3;
  clearColor: Color3;
  fogColor: Color3;
  fogDensity: number;
  envIntensity: number;
  hemiDiffuse: Color3;
  hemiGround: Color3;
  hemiIntensity: number;
  keyDiffuse: Color3;
  keySpecular: Color3;
  keyIntensity: number;
  skyTop: Color3;
  skyUpper: Color3;
  skyMid: Color3;
  skyHorizon: Color3;
  skyBelow: Color3;
  cloudDiffuse: Color3;
  cloudEmissive: Color3;
  mistBase: Color3;
  mistSun: Color3;
  mistAlphaScale: number;
  starAlpha: number;
  sunGlowIntensity: number;
  moonGlowIntensity: number;
}

export interface SkyAtmosphereController {
  update: (state: DayNightState, camPos: Vector3, forceSkyRedraw?: boolean) => void;
  updateCelestialPositions: (state: DayNightState, camPos: Vector3) => void;
}

export interface WorldBuildResult {
  waterTex: DynamicTexture;
  waterBumpTex: DynamicTexture;
  skyMat: ShaderMaterial | null;
  hazeMats: ShaderMaterial[];
  skyAtmosphere: SkyAtmosphereController;
  shadowCasters: Mesh[];
  colliderCount: number;
  destructibleWorld: DestructibleWorldManager;
  startGantryLights: StartGantryLightsController;
  updateProximityCulling: (playerX: number, playerZ: number) => void;
}

/** Unified Sunset Vector pointing TOWARD the low sun (opposite directional light (-0.65, -0.26, 0.71)) */
// Low lateral golden-hour sun vector (direction FROM origin TOWARD sun in world space)
export const SUN_DIR = new Vector3(-0.84, 0.19, -0.51).normalize();

export interface LowPolyStyleOptions {
  isCarro?: boolean;
  gerarSombra?: boolean;
  receberSombra?: boolean;
  shadowGenerator?: ShadowGenerator | null;
  preserveEmissive?: boolean;
  disableFog?: boolean;
}

/**
 * Applies crisp low-poly flat shading, matte/semi-metallic PBR tuning, shadow casting/receiving,
 * and warm orange emissive glow on taillights / streetlamps.
 */
export function aplicarEstiloLowPoly(
  meshes: ReadonlyArray<{
    name?: string;
    geometry?: { id: string } | null;
    material?: unknown;
    receiveShadows?: boolean;
    convertToFlatShadedMesh?: () => unknown;
    disableEdgesRendering?: () => unknown;
  }>,
  {
    isCarro = false,
    gerarSombra = true,
    receberSombra = true,
    shadowGenerator = null,
    preserveEmissive = false,
    disableFog = false,
  }: LowPolyStyleOptions = {},
): void {
  const geometriasConvertidas = new Set<string>();
  meshes.forEach((raw) => {
    // Garante que nenhum contorno ou linha preta seja renderizado
    if (typeof (raw as { disableEdgesRendering?: () => void }).disableEdgesRendering === 'function') {
      (raw as { disableEdgesRendering: () => void }).disableEdgesRendering();
    }
    const rawLower = ((raw as { name?: string }).name || '').toLowerCase();
    if (rawLower.includes('creaselines') || rawLower.includes('outline')) {
      if (typeof (raw as { dispose?: () => void }).dispose === 'function') {
        (raw as { dispose: () => void }).dispose();
      }
      return;
    }

    if (!(raw instanceof Mesh)) {
      if (raw.material && typeof raw.material === 'object') {
        const anyMat = raw.material as { wireframe?: boolean; pointsCloud?: boolean };
        if ('wireframe' in anyMat) anyMat.wireframe = false;
        if ('pointsCloud' in anyMat) anyMat.pointsCloud = false;
      }
      return;
    }
    const mesh = raw;
    const meshLower = (mesh.name || '').toLowerCase();
    if (
      meshLower.includes('headlightbeam') ||
      meshLower.includes('headlightcone') ||
      meshLower.includes('headlightflare')
    ) {
      mesh.receiveShadows = false;
      mesh.isPickable = false;
      return;
    }

    // Força convertToFlatShadedMesh() para que o sombreamento seja puramente facetado pelas faces dos polígonos
    const geom = mesh.geometry;
    if (geom && (!geometriasConvertidas.has(geom.id) || isCarro)) {
      try {
        mesh.convertToFlatShadedMesh();
        if (mesh.hasThinInstances) {
          mesh.thinInstanceRefreshBoundingInfo(false);
        }
        if (mesh.geometry) {
          geometriasConvertidas.add(mesh.geometry.id);
        }
      } catch {
        // caso não possa ser convertida
      }
      geometriasConvertidas.add(geom.id);
    }

    if (gerarSombra && shadowGenerator && !meshLower.includes('glass')) {
      shadowGenerator.addShadowCaster(mesh, false);
    }
    mesh.receiveShadows = receberSombra;

    if (mesh.material) {
      const mat = mesh.material;
      if ('wireframe' in mat) {
        (mat as { wireframe: boolean }).wireframe = false;
      }
      if ('pointsCloud' in mat) {
        (mat as { pointsCloud: boolean }).pointsCloud = false;
      }
      const matName = (mat.name || '').toLowerCase();
      const nome = matName || meshLower;
      const isGlass = nome.includes('glass') || nome.includes('window') || nome.includes('vidro');
      const isHeadlight = nome.includes('headlight') || nome.includes('reverse');

      if (disableFog && 'fogEnabled' in mat) {
        (mat as { fogEnabled: boolean }).fogEnabled = false;
      }

      // Ajuste de PBRMaterial (padrão de arquivos .glb no Babylon.js)
      if (mat instanceof PBRMaterial) {
        if (isCarro) {
          mat.enableSpecularAntiAliasing = true;
          const isGlossBlack = nome.includes('glossblack');
          const isBumperOrDiffuser =
            nome.includes('tailpanel') ||
            nome.includes('diffuser') ||
            nome.includes('difusor') ||
            nome.includes('bumper') ||
            nome.includes('parachoque') ||
            nome.includes('splitter') ||
            nome.includes('trim_dark') ||
            nome.includes('grille') ||
            nome.includes('matteblack') ||
            nome.includes('plastic');
          const isPaint =
            nome.includes('carpaint') ||
            nome.endsWith('paint') ||
            nome.includes('lataria') ||
            nome.includes('accent');
          const isStripe = nome.includes('racingstripe') || nome.includes('stripe');
          const isTire =
            nome.includes('tire') ||
            nome.includes('rubber') ||
            nome.includes('pneu');
          const isRubberOrInterior =
            nome.includes('vinyl') ||
            nome.includes('interior');
          const isLamp =
            nome.includes('lamp') ||
            nome.includes('headlight') ||
            nome.includes('taillight') ||
            nome.includes('marker') ||
            nome.includes('reverse') ||
            nome.includes('lens') ||
            nome.includes('lanterna');
          const isMetalHardware =
            nome.includes('chrome') ||
            nome.includes('rotor') ||
            nome.includes('aluminum') ||
            nome.includes('exhaust') ||
            nome.includes('steel') ||
            nome.includes('wheel_') ||
            nome.includes('caliper') ||
            nome.includes('chassis') ||
            nome.includes('engine_') ||
            nome.includes('suspension') ||
            nome.includes('steering') ||
            nome.includes('plate_');

          if (isGlass) {
            if (nome.includes('cabin_glass_smoked')) {
              mat.albedoColor = Color3.FromHexString('#0a0d12');
              mat.roughness = 0.10;
              mat.metallic = 0.08;
              mat.alpha = 0.84;
              mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
              mat.backFaceCulling = false;
              mat.needDepthPrePass = false;
              mat.environmentIntensity = 2.05;
              mat.directIntensity = 1.52;
              mat.specularIntensity = 2.20;
              mat.clearCoat.isEnabled = true;
              mat.clearCoat.intensity = 1.0;
              mat.clearCoat.roughness = 0.03;
            } else {
              mat.albedoColor = Color3.FromHexString('#0e131c');
              mat.roughness = 0.022;
              mat.metallic = 0.13;
              mat.alpha = 0.49;
              mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
              mat.backFaceCulling = true;
              mat.needDepthPrePass = false;
              mat.environmentIntensity = 2.05;
              mat.directIntensity = 1.52;
              mat.specularIntensity = 2.30;
              mat.clearCoat.isEnabled = true;
              mat.clearCoat.intensity = 1.0;
              mat.clearCoat.roughness = 0.018;
            }
          } else if (isGlossBlack) {
            mat.albedoColor = Color3.FromHexString('#111318');
            mat.metallic = 0.22;
            mat.roughness = 0.14;
            mat.environmentIntensity = 0.95;
            mat.specularIntensity = 1.35;
            mat.directIntensity = 1.28;
            mat.backFaceCulling = false;
            mat.clearCoat.isEnabled = true;
            mat.clearCoat.intensity = 0.85;
            mat.clearCoat.roughness = 0.08;
          } else if (isBumperOrDiffuser) {
            mat.albedoColor = new Color3(0.036, 0.039, 0.046);
            mat.roughness = 0.78;
            mat.metallic = 0.0;
            mat.environmentIntensity = 0.28;
            mat.specularIntensity = 0.28;
            mat.directIntensity = 0.95;
            mat.backFaceCulling = false;
            mat.clearCoat.isEnabled = false;
          } else if (isPaint) {
            if (
              nome.includes('carpaint_performanceblue') ||
              nome.includes('carpaint_sportred') ||
              nome.includes('carpaint_nardogray')
            ) {
              if (nome.includes('carpaint_performanceblue')) {
                mat.albedoColor = Color3.FromHexString('#1d70b8');
              }
              mat.roughness = 0.30;
              mat.metallic = 0.26;
              mat.environmentIntensity = 0.72;
              mat.directIntensity = 1.28;
              mat.specularIntensity = 1.32;
              mat.backFaceCulling = false;
              mat.clearCoat.isEnabled = false;
            } else {
              mat.roughness = 0.266;
              mat.metallic = 0.2;
              mat.environmentIntensity = 0.504;
              mat.directIntensity = 1.26;
              mat.specularIntensity = 1.26;
              mat.clearCoat.isEnabled = false;
            }
          } else if (isStripe) {
            mat.albedoColor = new Color3(0.036, 0.039, 0.046);
            mat.roughness = 0.76;
            mat.metallic = 0.0;
            mat.environmentIntensity = 0.28;
            mat.specularIntensity = 0.28;
            mat.directIntensity = 0.95;
            mat.clearCoat.isEnabled = false;
          } else if (isTire) {
            mat.albedoColor = new Color3(0.036, 0.039, 0.046);
            mat.roughness = 0.84;
            mat.metallic = 0.0;
            mat.environmentIntensity = 0.24;
            mat.specularIntensity = 0.24;
            mat.directIntensity = 0.95;
            mat.clearCoat.isEnabled = false;
          } else if (isRubberOrInterior) {
            mat.roughness = 0.85;
            mat.metallic = 0.0;
            mat.environmentIntensity = 0.378;
            mat.directIntensity = 1.26;
            mat.backFaceCulling = false;
            mat.clearCoat.isEnabled = false;
          } else if (!isLamp && !isMetalHardware) {
            mat.roughness = 0.266;
            mat.metallic = 0.2;
            mat.environmentIntensity = 0.504;
            mat.directIntensity = 1.26;
            mat.specularIntensity = 1.26;
            mat.clearCoat.isEnabled = false;
          }
        } else {
          if (mat instanceof PBRMaterial && !isGlass) {
            if (nome.includes('jersey_concrete')) {
              mat.albedoColor = Color3.FromHexString('#c7beb4');
              mat.roughness = 0.92;
            } else {
              mat.roughness = 0.88;
            }
            mat.metallic = 0.0;
            mat.environmentIntensity = 0.4; // Evita reflexos lavados do ambiente padrão
            mat.clearCoat.isEnabled = false;
          }
          if (
            !mat.isFrozen &&
            !nome.includes('pitgarage') &&
            !nome.includes('gantrystart') &&
            !meshLower.includes('pitgarage') &&
            !meshLower.includes('gantrystart')
          ) {
            mat.maxSimultaneousLights = 4;
          }
        }
      } else if (!isCarro && mat instanceof StandardMaterial) {
        if (
          !mat.isFrozen &&
          !nome.includes('pitgarage') &&
          !nome.includes('gantrystart') &&
          !meshLower.includes('pitgarage') &&
          !meshLower.includes('gantrystart')
        ) {
          mat.maxSimultaneousLights = 4;
        }
      }

      // Acende lanternas e luminárias dos postes
      const isTaillight =
        nome.includes('lanterna') ||
        nome.includes('taillight') ||
        (nome.includes('brake') && !nome.includes('caliper') && !nome.includes('rotor'));
      if (
        !preserveEmissive &&
        !isHeadlight &&
        (isTaillight ||
          nome.includes('bulb') ||
          nome.includes('poste') ||
          nome.includes('emissive') ||
          (nome.includes('lamp') && !nome.includes('head')))
      ) {
        if (mat instanceof PBRMaterial || mat instanceof StandardMaterial) {
          mat.emissiveColor = Color3.FromHexString(isTaillight ? '#ff2a00' : '#ff5500');
          if (mat instanceof PBRMaterial) {
            mat.emissiveIntensity = isTaillight ? 1.8 : 2.2;
          }
        }
      }
    }

    if (!isCarro && !mesh.infiniteDistance) {
      mesh.isPickable = false;
    }
  });
}

interface DayNightKeyframeData {
  hour: number;
  clearColor: Color3;
  fogColor: Color3;
  fogDensity: number;
  envIntensity: number;
  hemiDiffuse: Color3;
  hemiGround: Color3;
  hemiIntensity: number;
  keyDiffuse: Color3;
  keySpecular: Color3;
  keyIntensity: number;
  skyTop: Color3;
  skyUpper: Color3;
  skyMid: Color3;
  skyHorizon: Color3;
  skyBelow: Color3;
  cloudDiffuse: Color3;
  cloudEmissive: Color3;
  mistBase: Color3;
  mistSun: Color3;
  mistAlphaScale: number;
}

function makeDayNightNightKeyframe(hour: number): DayNightKeyframeData {
  return {
    hour,
    clearColor: Color3.FromHexString('#080d1b'),
    fogColor: Color3.FromHexString('#080d1b'),
    fogDensity: 0.00135,
    envIntensity: 0.098,
    hemiDiffuse: Color3.FromHexString('#263556'),
    hemiGround: Color3.FromHexString('#0c121e'),
    hemiIntensity: 0.297,
    keyDiffuse: Color3.FromHexString('#394a6a'),
    keySpecular: Color3.FromHexString('#53647e'),
    keyIntensity: 0.604,
    skyTop: Color3.FromHexString('#02050d'),
    skyUpper: Color3.FromHexString('#040814'),
    skyMid: Color3.FromHexString('#060e1e'),
    skyHorizon: Color3.FromHexString('#0c162c'),
    skyBelow: Color3.FromHexString('#070d18'),
    cloudDiffuse: Color3.FromHexString('#182235'),
    cloudEmissive: Color3.FromHexString('#090e1a'),
    mistBase: Color3.FromHexString('#091120'),
    mistSun: Color3.FromHexString('#162238'),
    mistAlphaScale: 0.45,
  };
}

const DAY_NIGHT_KEYFRAMES: readonly DayNightKeyframeData[] = [
  makeDayNightNightKeyframe(0.0),
  makeDayNightNightKeyframe(4.0),
  {
    // Início do Crepúsculo Matinal (05:15)
    hour: 5.25,
    clearColor: Color3.FromHexString('#b37673'),
    fogColor: Color3.FromHexString('#b37673'),
    fogDensity: 0.0014,
    envIntensity: 0.29,
    hemiDiffuse: Color3.FromHexString('#6c78b3'),
    hemiGround: Color3.FromHexString('#2b2436'),
    hemiIntensity: 0.68,
    keyDiffuse: Color3.FromHexString('#f59467'),
    keySpecular: Color3.FromHexString('#ffc29e'),
    keyIntensity: 1.55,
    skyTop: Color3.FromHexString('#141a3d'),
    skyUpper: Color3.FromHexString('#212752'),
    skyMid: Color3.FromHexString('#7a4866'),
    skyHorizon: Color3.FromHexString('#f09d71'),
    skyBelow: Color3.FromHexString('#a36764'),
    cloudDiffuse: Color3.FromHexString('#f5c5b3'),
    cloudEmissive: Color3.FromHexString('#4a3142'),
    mistBase: Color3.FromHexString('#735878'),
    mistSun: Color3.FromHexString('#e09377'),
    mistAlphaScale: 0.95,
  },
  {
    // Crepúsculo Matinal Estendido (06:30 — +1h de crepúsculo pela manhã)
    hour: 6.5,
    clearColor: Color3.FromHexString('#cf8c7e'),
    fogColor: Color3.FromHexString('#cf8c7e'),
    fogDensity: 0.00135,
    envIntensity: 0.34,
    hemiDiffuse: Color3.FromHexString('#7d8ac4'),
    hemiGround: Color3.FromHexString('#342c3e'),
    hemiIntensity: 0.78,
    keyDiffuse: Color3.FromHexString('#ffa26e'),
    keySpecular: Color3.FromHexString('#ffd2b2'),
    keyIntensity: 2.1,
    skyTop: Color3.FromHexString('#212b58'),
    skyUpper: Color3.FromHexString('#313b6e'),
    skyMid: Color3.FromHexString('#9c627b'),
    skyHorizon: Color3.FromHexString('#ffb882'),
    skyBelow: Color3.FromHexString('#c98574'),
    cloudDiffuse: Color3.FromHexString('#ffd8c4'),
    cloudEmissive: Color3.FromHexString('#593d4c'),
    mistBase: Color3.FromHexString('#8b6c88'),
    mistSun: Color3.FromHexString('#f0a886'),
    mistAlphaScale: 0.95,
  },
  {
    // Dia (12:00 — luz solar natural sem ofuscamento, 10% mais escuro)
    hour: 12.0,
    clearColor: Color3.FromHexString('#7aa6d1'),
    fogColor: Color3.FromHexString('#80a9d1'),
    fogDensity: 0.00085,
    envIntensity: 0.342,
    hemiDiffuse: Color3.FromHexString('#8badcb'),
    hemiGround: Color3.FromHexString('#424039'),
    hemiIntensity: 0.648,
    keyDiffuse: Color3.FromHexString('#ebd8c2'),
    keySpecular: Color3.FromHexString('#ebd8c2'),
    keyIntensity: 1.935,
    skyTop: Color3.FromHexString('#174695'),
    skyUpper: Color3.FromHexString('#235eb3'),
    skyMid: Color3.FromHexString('#4383d1'),
    skyHorizon: Color3.FromHexString('#8ab3da'),
    skyBelow: Color3.FromHexString('#688eb0'),
    cloudDiffuse: Color3.FromHexString('#cfd5dd'),
    cloudEmissive: Color3.FromHexString('#607793'),
    mistBase: Color3.FromHexString('#759bc5'),
    mistSun: Color3.FromHexString('#b1c8de'),
    mistAlphaScale: 0.55,
  },
  {
    // Golden Hour (17:30 — abertura padrão, 10% mais escuro)
    hour: 17.5,
    clearColor: new Color3(0.819, 0.549, 0.378),
    fogColor: Color3.FromHexString('#d18c60'),
    fogDensity: 0.0014,
    envIntensity: 0.308,
    hemiDiffuse: Color3.FromHexString('#7e609f'),
    hemiGround: Color3.FromHexString('#302132'),
    hemiIntensity: 0.693,
    keyDiffuse: Color3.FromHexString('#e6994d'),
    keySpecular: Color3.FromHexString('#e6b87a'),
    keyIntensity: 2.831,
    skyTop: Color3.FromHexString('#271a3b'),
    skyUpper: Color3.FromHexString('#271a3b'),
    skyMid: Color3.FromHexString('#c3603c'),
    skyHorizon: Color3.FromHexString('#e6ab6a'),
    skyBelow: Color3.FromHexString('#d18c60'),
    cloudDiffuse: Color3.FromHexString('#e6c1a1'),
    cloudEmissive: Color3.FromHexString('#603f2f'),
    mistBase: Color3.FromHexString('#c17353'),
    mistSun: Color3.FromHexString('#e1aa6e'),
    mistAlphaScale: 1.0,
  },
  {
    // Crepúsculo Vespertino Estendido (18:45 — 10% mais escuro)
    hour: 18.75,
    clearColor: Color3.FromHexString('#8c5250'),
    fogColor: Color3.FromHexString('#955850'),
    fogDensity: 0.00145,
    envIntensity: 0.261,
    hemiDiffuse: Color3.FromHexString('#68518c'),
    hemiGround: Color3.FromHexString('#251d31'),
    hemiIntensity: 0.621,
    keyDiffuse: Color3.FromHexString('#e1854e'),
    keySpecular: Color3.FromHexString('#e6ae7c'),
    keyIntensity: 1.845,
    skyTop: Color3.FromHexString('#1b1434'),
    skyUpper: Color3.FromHexString('#221a40'),
    skyMid: Color3.FromHexString('#9a464a'),
    skyHorizon: Color3.FromHexString('#d5835c'),
    skyBelow: Color3.FromHexString('#955850'),
    cloudDiffuse: Color3.FromHexString('#cfa08b'),
    cloudEmissive: Color3.FromHexString('#452e32'),
    mistBase: Color3.FromHexString('#814c53'),
    mistSun: Color3.FromHexString('#cc8862'),
    mistAlphaScale: 0.92,
  },
  {
    // Crepúsculo Profundo (20:00 — transição tardia para a noite, 20% mais escuro)
    hour: 20.0,
    clearColor: Color3.FromHexString('#171b2d'),
    fogColor: Color3.FromHexString('#171b2d'),
    fogDensity: 0.00155,
    envIntensity: 0.118,
    hemiDiffuse: Color3.FromHexString('#2c3452'),
    hemiGround: Color3.FromHexString('#0f121b'),
    hemiIntensity: 0.307,
    keyDiffuse: Color3.FromHexString('#3f4b6b'),
    keySpecular: Color3.FromHexString('#5a6580'),
    keyIntensity: 0.502,
    skyTop: Color3.FromHexString('#060915'),
    skyUpper: Color3.FromHexString('#090c1d'),
    skyMid: Color3.FromHexString('#14132a'),
    skyHorizon: Color3.FromHexString('#382539'),
    skyBelow: Color3.FromHexString('#161a2a'),
    cloudDiffuse: Color3.FromHexString('#2e3248'),
    cloudEmissive: Color3.FromHexString('#121424'),
    mistBase: Color3.FromHexString('#151a2d'),
    mistSun: Color3.FromHexString('#2f2539'),
    mistAlphaScale: 0.56,
  },
  makeDayNightNightKeyframe(22.0),
  makeDayNightNightKeyframe(24.0),
];

const ORBIT_EAST = new Vector3(-0.72, 0, 0.694).normalize();
const ORBIT_ZENITH = (() => {
  const raw = new Vector3(0.22, 0.94, 0.25);
  const dot = Vector3.Dot(raw, ORBIT_EAST);
  return raw.subtract(ORBIT_EAST.scale(dot)).normalize();
})();

function smoothstep01(t: number): number {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return c * c * (3 - 2 * c);
}

function lerpColor3ToRef(a: Color3, b: Color3, t: number, out: Color3): void {
  out.r = a.r + (b.r - a.r) * t;
  out.g = a.g + (b.g - a.g) * t;
  out.b = a.b + (b.b - a.b) * t;
}

export function computeNightFactor(timeOfDay: number): number {
  const h = ((timeOfDay % 24) + 24) % 24;
  if (h >= 19.25 || h <= 5.5) return 1.0;
  if (h >= 6.75 && h <= 17.85) return 0.0;
  if (h > 17.85 && h < 19.25) {
    return smoothstep01((h - 17.85) / 1.4);
  }
  return 1.0 - smoothstep01((h - 5.5) / 1.25);
}

export function createEmptyDayNightState(): DayNightState {
  return {
    timeOfDay: 17.5,
    nightFactor: 0,
    sunDir: new Vector3(0.7, 0.13, -0.7),
    moonDir: new Vector3(-0.7, -0.13, 0.7),
    lightDir: new Vector3(-0.7, -0.2, 0.7),
    lightOffset: new Vector3(70, 21, -70),
    clearColor: new Color3(0.91, 0.61, 0.42),
    fogColor: Color3.FromHexString('#e89b6b'),
    fogDensity: 0.0014,
    envIntensity: 0.342,
    hemiDiffuse: Color3.FromHexString('#8c6bb1'),
    hemiGround: Color3.FromHexString('#352538'),
    hemiIntensity: 0.7695,
    keyDiffuse: Color3.FromHexString('#ffaa55'),
    keySpecular: Color3.FromHexString('#ffcc88'),
    keyIntensity: 3.146,
    skyTop: Color3.FromHexString('#2b1d42'),
    skyUpper: Color3.FromHexString('#2b1d42'),
    skyMid: Color3.FromHexString('#d96b43'),
    skyHorizon: Color3.FromHexString('#ffbe76'),
    skyBelow: Color3.FromHexString('#e89b6b'),
    cloudDiffuse: Color3.FromHexString('#ffd6b3'),
    cloudEmissive: Color3.FromHexString('#6b4735'),
    mistBase: Color3.FromHexString('#d6805c'),
    mistSun: Color3.FromHexString('#fabd7a'),
    mistAlphaScale: 1.0,
    starAlpha: 0,
    sunGlowIntensity: 1.65,
    moonGlowIntensity: 0.25,
  };
}

export function evaluateDayNightState(rawHour: number, out: DayNightState): void {
  const h = ((rawHour % 24) + 24) % 24;
  out.timeOfDay = h;
  out.nightFactor = computeNightFactor(h);

  // Orbital elevation: 06:00 sunrise (0), 12:00 zenith (+1), 18:00 sunset (0), 00:00 moon zenith
  const orbitAngle = ((h - 6.0) / 24.0) * Math.PI * 2.0;
  const cosA = Math.cos(orbitAngle);
  const sinA = Math.sin(orbitAngle);
  out.sunDir.set(
    ORBIT_EAST.x * cosA + ORBIT_ZENITH.x * sinA,
    ORBIT_EAST.y * cosA + ORBIT_ZENITH.y * sinA,
    ORBIT_EAST.z * cosA + ORBIT_ZENITH.z * sinA,
  );
  out.sunDir.normalize();
  out.moonDir.set(-out.sunDir.x, -out.sunDir.y, -out.sunDir.z);

  let k0 = DAY_NIGHT_KEYFRAMES[0];
  let k1 = DAY_NIGHT_KEYFRAMES[DAY_NIGHT_KEYFRAMES.length - 1];
  for (let i = 0; i < DAY_NIGHT_KEYFRAMES.length - 1; i++) {
    if (h >= DAY_NIGHT_KEYFRAMES[i].hour && h <= DAY_NIGHT_KEYFRAMES[i + 1].hour) {
      k0 = DAY_NIGHT_KEYFRAMES[i];
      k1 = DAY_NIGHT_KEYFRAMES[i + 1];
      break;
    }
  }
  const span = Math.max(1e-4, k1.hour - k0.hour);
  const rawT = Math.max(0, Math.min(1, (h - k0.hour) / span));
  const blend =
    k0.hour === 12.0 && k1.hour === 17.5
      ? Math.pow(rawT, 1.55)
      : rawT * rawT * (3 - 2 * rawT);

  lerpColor3ToRef(k0.clearColor, k1.clearColor, blend, out.clearColor);
  lerpColor3ToRef(k0.fogColor, k1.fogColor, blend, out.fogColor);
  out.fogDensity = k0.fogDensity + (k1.fogDensity - k0.fogDensity) * blend;
  out.envIntensity = k0.envIntensity + (k1.envIntensity - k0.envIntensity) * blend;
  lerpColor3ToRef(k0.hemiDiffuse, k1.hemiDiffuse, blend, out.hemiDiffuse);
  lerpColor3ToRef(k0.hemiGround, k1.hemiGround, blend, out.hemiGround);
  out.hemiIntensity = k0.hemiIntensity + (k1.hemiIntensity - k0.hemiIntensity) * blend;
  lerpColor3ToRef(k0.keyDiffuse, k1.keyDiffuse, blend, out.keyDiffuse);
  lerpColor3ToRef(k0.keySpecular, k1.keySpecular, blend, out.keySpecular);
  out.keyIntensity = k0.keyIntensity + (k1.keyIntensity - k0.keyIntensity) * blend;
  lerpColor3ToRef(k0.skyTop, k1.skyTop, blend, out.skyTop);
  lerpColor3ToRef(k0.skyUpper, k1.skyUpper, blend, out.skyUpper);
  lerpColor3ToRef(k0.skyMid, k1.skyMid, blend, out.skyMid);
  lerpColor3ToRef(k0.skyHorizon, k1.skyHorizon, blend, out.skyHorizon);
  lerpColor3ToRef(k0.skyBelow, k1.skyBelow, blend, out.skyBelow);
  lerpColor3ToRef(k0.cloudDiffuse, k1.cloudDiffuse, blend, out.cloudDiffuse);
  lerpColor3ToRef(k0.cloudEmissive, k1.cloudEmissive, blend, out.cloudEmissive);
  lerpColor3ToRef(k0.mistBase, k1.mistBase, blend, out.mistBase);
  lerpColor3ToRef(k0.mistSun, k1.mistSun, blend, out.mistSun);
  out.mistAlphaScale = k0.mistAlphaScale + (k1.mistAlphaScale - k0.mistAlphaScale) * blend;

  // DirectionalLight follows Sun by day and soft cool Moonlight by night, keeping relief shadows clean
  const sunElev = out.sunDir.y;
  const activeVec = sunElev >= 0 ? out.sunDir : out.moonDir;
  const minElev = sunElev >= 0 ? 0.125 : 0.17;
  const srcY = Math.max(minElev, activeVec.y);
  const len = Math.hypot(activeVec.x, srcY, activeVec.z) || 1;
  const srcX = activeVec.x / len;
  const srcNormY = srcY / len;
  const srcZ = activeVec.z / len;
  out.lightDir.set(-srcX, -srcNormY, -srcZ);
  out.lightOffset.set(srcX * 105.0, srcNormY * 105.0, srcZ * 105.0);

  // Subtle intensity dip at exact horizon crossover so shadow handoff is seamless
  const horizonFade = Math.min(1.0, Math.max(0.28, Math.abs(sunElev) / 0.055));
  out.keyIntensity *= horizonFade;

  let starRise = 0;
  if (h >= 20.1 || h <= 5.1) {
    starRise = 1.0;
  } else if (h > 18.6 && h < 20.1) {
    starRise = smoothstep01((h - 18.6) / 1.5);
  } else if (h > 5.1 && h < 6.25) {
    starRise = 1.0 - smoothstep01((h - 5.1) / 1.15);
  }
  out.starAlpha = starRise;
  out.sunGlowIntensity = sunElev >= -0.08 ? 1.05 + Math.max(0, 1 - sunElev * 1.15) * 0.72 : 0.0;
  out.moonGlowIntensity = out.moonDir.y >= -0.08 ? 0.45 + out.nightFactor * 1.05 : 0.0;
}

function color3ToCssRgb(c: Color3): string {
  const r = Math.max(0, Math.min(255, Math.round(c.r * 255)));
  const g = Math.max(0, Math.min(255, Math.round(c.g * 255)));
  const b = Math.max(0, Math.min(255, Math.round(c.b * 255)));
  return `rgb(${r}, ${g}, ${b})`;
}

export function criarCeuPorDoSol(scene: Scene): {
  mesh: Mesh;
  updateGradient: (state: DayNightState) => void;
} {
  const skyTexture = new DynamicTexture('skyGrad', { width: 1, height: 128 }, scene, false);
  skyTexture.wrapU = Texture.CLAMP_ADDRESSMODE;
  skyTexture.wrapV = Texture.CLAMP_ADDRESSMODE;
  const ctx = skyTexture.getContext();

  const updateGradient = (state: DayNightState) => {
    const grad = ctx.createLinearGradient(0, 0, 0, 128);
    // CreateSphere (useOpenGLOrientationForUV = false) mapeia v=0 no topo (+Y), v=0.5 no horizonte e v=1.0 na base (-Y).
    grad.addColorStop(0.0, color3ToCssRgb(state.skyTop));
    grad.addColorStop(0.38, color3ToCssRgb(state.skyUpper));
    grad.addColorStop(0.445, color3ToCssRgb(state.skyMid));
    grad.addColorStop(0.50, color3ToCssRgb(state.skyHorizon));
    grad.addColorStop(0.58, color3ToCssRgb(state.skyBelow));
    grad.addColorStop(1.0, color3ToCssRgb(state.skyBelow));
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1, 128);
    skyTexture.update(false);
  };

  const initialState = createEmptyDayNightState();
  evaluateDayNightState(17.5, initialState);
  updateGradient(initialState);

  const skyMat = new StandardMaterial('skyMat', scene);
  skyMat.emissiveTexture = skyTexture;
  skyMat.disableLighting = true;
  skyMat.fogEnabled = false;
  skyMat.backFaceCulling = false;
  skyMat.disableDepthWrite = true;

  const skyDome = MeshBuilder.CreateSphere('skyDome', { diameter: 5600, segments: 16 }, scene);
  skyDome.material = skyMat;
  skyDome.parent = null; // CRÍTICO: parent DEVE ser null para que infiniteDistance funcione no Babylon.js!
  skyDome.infiniteDistance = true;
  skyDome.alwaysSelectAsActiveMesh = true;
  skyDome.applyFog = false;
  skyDome.isPickable = false;
  return { mesh: skyDome, updateGradient };
}

function criarEstrelasCeu(scene: Scene): { mesh: Mesh; mat: StandardMaterial } {
  const starTexSize = 128;
  const half = starTexSize * 0.5;
  const starTex = new DynamicTexture('skyStarSpriteTex', starTexSize, scene, true);
  const ctx = starTex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, starTexSize, starTexSize);

  // Soft celestial halo + bright crisp core
  const halo = ctx.createRadialGradient(half, half, 0, half, half, half * 0.92);
  halo.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  halo.addColorStop(0.14, 'rgba(255, 255, 255, 0.96)');
  halo.addColorStop(0.32, 'rgba(225, 240, 255, 0.42)');
  halo.addColorStop(0.62, 'rgba(190, 220, 255, 0.10)');
  halo.addColorStop(1.0, 'rgba(190, 220, 255, 0.0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, starTexSize, starTexSize);

  // Subtle 4-point diffraction sparkle
  const hFlare = ctx.createLinearGradient(0, half, starTexSize, half);
  hFlare.addColorStop(0.0, 'rgba(255, 255, 255, 0.0)');
  hFlare.addColorStop(0.35, 'rgba(255, 255, 255, 0.16)');
  hFlare.addColorStop(0.5, 'rgba(255, 255, 255, 0.52)');
  hFlare.addColorStop(0.65, 'rgba(255, 255, 255, 0.16)');
  hFlare.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = hFlare;
  ctx.fillRect(4, half - 2.2, starTexSize - 8, 4.4);

  const vFlare = ctx.createLinearGradient(half, 0, half, starTexSize);
  vFlare.addColorStop(0.0, 'rgba(255, 255, 255, 0.0)');
  vFlare.addColorStop(0.35, 'rgba(255, 255, 255, 0.16)');
  vFlare.addColorStop(0.5, 'rgba(255, 255, 255, 0.52)');
  vFlare.addColorStop(0.65, 'rgba(255, 255, 255, 0.16)');
  vFlare.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = vFlare;
  ctx.fillRect(half - 2.2, 4, 4.4, starTexSize - 8);

  starTex.hasAlpha = true;
  starTex.update(true);

  const starCount = 720;
  const radius = 2500;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const hash = (n: number, seed: number) => ((Math.sin(n * 12.9898 + seed) * 43758.5453) % 1 + 1) % 1;

  for (let i = 0; i < starCount; i++) {
    const u = hash(i + 1, 1.23);
    const v = hash(i + 1, 4.56);
    const w = hash(i + 1, 7.89);
    const cHash = hash(i + 1, 9.41);

    let theta = u * Math.PI * 2;
    let sinPhi = 0.045 + Math.pow(v, 1.22) * 0.94;
    // Concentrate ~25% of stars into a subtle Milky Way diagonal band across the night dome
    if (i >= 540) {
      const bandT = (i - 540) / 180;
      const spread = (v - 0.5) * 0.24;
      theta = bandT * Math.PI * 2 + (w - 0.5) * 0.18;
      const bandBase = 0.36 + 0.32 * Math.sin(theta * 1.0 + 0.65);
      sinPhi = Math.max(0.05, Math.min(0.985, bandBase + spread));
    }
    const cosPhi = Math.sqrt(Math.max(0, 1 - sinPhi * sinPhi));

    const nx = -Math.cos(theta) * cosPhi;
    const ny = -sinPhi;
    const nz = -Math.sin(theta) * cosPhi;
    const cx = -nx * radius;
    const cy = -ny * radius;
    const cz = -nz * radius;

    // Tangent basis facing origin
    let rx = -nz;
    let rz = nx;
    const rLen = Math.hypot(rx, rz) || 1;
    rx /= rLen;
    rz /= rLen;
    const ux = ny * rz;
    const uy = nz * rx - nx * rz;
    const uz = -ny * rx;

    const rot = w * Math.PI * 2;
    const cr = Math.cos(rot);
    const sr = Math.sin(rot);
    const tx = rx * cr + ux * sr;
    const ty = uy * sr;
    const tz = rz * cr + uz * sr;
    const bx = ux * cr - rx * sr;
    const by = uy * cr;
    const bz = uz * cr - rz * sr;

    const halfSize =
      i % 11 === 0
        ? 14.5 + w * 4.5
        : i % 3 === 0
          ? 9.2 + w * 3.5
          : 5.8 + w * 2.8;

    let crCol = 1.0;
    let cgCol = 1.0;
    let cbCol = 1.0;
    if (cHash < 0.28) {
      // Cool blue-white star
      crCol = 0.80;
      cgCol = 0.90;
      cbCol = 1.0;
    } else if (cHash < 0.48) {
      // Warm golden-white star
      crCol = 1.0;
      cgCol = 0.91;
      cbCol = 0.75;
    }
    const lum = i % 11 === 0 ? 1.0 : i % 3 === 0 ? 0.78 + w * 0.2 : 0.56 + w * 0.26;
    crCol *= lum;
    cgCol *= lum;
    cbCol *= lum;

    const baseV = i * 4;
    for (const [sx, sy, uCoord, vCoord] of [
      [-1, -1, 0, 0],
      [1, -1, 1, 0],
      [1, 1, 1, 1],
      [-1, 1, 0, 1],
    ] as const) {
      positions.push(
        cx + (tx * sx + bx * sy) * halfSize,
        cy + (ty * sx + by * sy) * halfSize,
        cz + (tz * sx + bz * sy) * halfSize,
      );
      normals.push(nx, ny, nz);
      uvs.push(uCoord, vCoord);
      colors.push(crCol, cgCol, cbCol, 1.0);
    }
    indices.push(baseV, baseV + 1, baseV + 2, baseV, baseV + 2, baseV + 3);
  }

  const starsMesh = new Mesh('skyNightStars', scene);
  const vd = new VertexData();
  vd.positions = positions;
  vd.normals = normals;
  vd.uvs = uvs;
  vd.colors = colors;
  vd.indices = indices;
  vd.applyToMesh(starsMesh, false);
  starsMesh.hasVertexAlpha = false;

  const mat = new StandardMaterial('skyNightStarsMat', scene);
  mat.diffuseTexture = starTex;
  mat.emissiveTexture = starTex;
  mat.useAlphaFromDiffuseTexture = true;
  mat.diffuseColor = Color3.Black();
  mat.emissiveColor = Color3.White();
  mat.specularColor = Color3.Black();
  mat.disableLighting = true;
  mat.fogEnabled = false;
  mat.disableDepthWrite = true;
  mat.backFaceCulling = false;
  mat.alpha = 0;
  mat.transparencyMode = StandardMaterial.MATERIAL_ALPHABLEND;
  mat.alphaMode = Engine.ALPHA_ADD;

  starsMesh.material = mat;
  starsMesh.parent = null;
  starsMesh.infiniteDistance = true;
  starsMesh.alwaysSelectAsActiveMesh = true;
  starsMesh.applyFog = false;
  starsMesh.isPickable = false;
  starsMesh.receiveShadows = false;
  starsMesh.alphaIndex = -10;
  starsMesh.isVisible = false;
  return { mesh: starsMesh, mat };
}

function criarSolELua(scene: Scene): {
  sunMesh: Mesh;
  sunMat: PBRMaterial;
  moonMesh: Mesh;
  moonMat: PBRMaterial;
} {
  const sunMat = new PBRMaterial('celestialSunMat', scene);
  sunMat.unlit = true;
  sunMat.albedoColor = Color3.FromHexString('#ffcf6e');
  sunMat.emissiveColor = Color3.FromHexString('#ffcf6e');
  sunMat.emissiveIntensity = 1.65;
  sunMat.fogEnabled = false;
  sunMat.backFaceCulling = true;

  const sunMesh = MeshBuilder.CreateIcoSphere(
    'celestialSun',
    { radius: 82, subdivisions: 2 },
    scene,
  );
  sunMesh.convertToFlatShadedMesh();
  sunMesh.disableEdgesRendering();
  sunMesh.material = sunMat;
  sunMesh.parent = null;
  sunMesh.infiniteDistance = false;
  sunMesh.alwaysSelectAsActiveMesh = true;
  sunMesh.applyFog = false;
  sunMesh.isPickable = false;
  sunMesh.receiveShadows = false;

  const moonMat = new PBRMaterial('celestialMoonMat', scene);
  moonMat.unlit = true;
  moonMat.albedoColor = Color3.FromHexString('#cfe4ff');
  moonMat.emissiveColor = Color3.FromHexString('#cfe4ff');
  moonMat.emissiveIntensity = 1.35;
  moonMat.fogEnabled = false;
  moonMat.backFaceCulling = true;

  const moonMesh = MeshBuilder.CreateIcoSphere(
    'celestialMoon',
    { radius: 62, subdivisions: 2 },
    scene,
  );
  moonMesh.convertToFlatShadedMesh();
  moonMesh.disableEdgesRendering();
  moonMesh.material = moonMat;
  moonMesh.parent = null;
  moonMesh.infiniteDistance = false;
  moonMesh.alwaysSelectAsActiveMesh = true;
  moonMesh.applyFog = false;
  moonMesh.isPickable = false;
  moonMesh.receiveShadows = false;

  return { sunMesh, sunMat, moonMesh, moonMat };
}

const blobShadowMatCache = new WeakMap<Scene, StandardMaterial>();

export function criarSombraContato(scene: Scene, largura = 2.78, comprimento = 5.6): Mesh {
  let mat = blobShadowMatCache.get(scene);
  if (!mat) {
    const size = 512;
    const half = size * 0.5;
    const tex = new DynamicTexture('blobShadowTex', size, scene, true);
    tex.anisotropicFilteringLevel = 4;
    const ctx = tex.getContext();
    ctx.clearRect(0, 0, size, size);

    // 1. Soft under-chassis radial footprint envelope (transparent at outer perimeter)
    const outerGrad = ctx.createRadialGradient(half, half, 28, half, half, half);
    outerGrad.addColorStop(0.0, 'rgba(0, 0, 0, 1.0)');
    outerGrad.addColorStop(0.45, 'rgba(0, 0, 0, 0.94)');
    outerGrad.addColorStop(0.70, 'rgba(0, 0, 0, 0.58)');
    outerGrad.addColorStop(0.88, 'rgba(0, 0, 0, 0.22)');
    outerGrad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
    ctx.fillStyle = outerGrad;
    ctx.fillRect(0, 0, size, size);

    // 2. Dense underbody core + 4 tire-to-asphalt contact pools aligned to chassis footprint
    ctx.save();
    ctx.translate(half, half);
    ctx.scale(0.76, 0.92);
    const coreGrad = ctx.createRadialGradient(0, 0, 20, 0, 0, half * 0.84);
    coreGrad.addColorStop(0.0, 'rgba(0, 0, 0, 1.0)');
    coreGrad.addColorStop(0.56, 'rgba(0, 0, 0, 0.92)');
    coreGrad.addColorStop(0.84, 'rgba(0, 0, 0, 0.38)');
    coreGrad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
    ctx.fillStyle = coreGrad;
    ctx.fillRect(-half, -half, size, size);
    ctx.restore();

    const wheelCoords: ReadonlyArray<readonly [number, number]> = [
      [size * 0.22, size * 0.26],
      [size * 0.78, size * 0.26],
      [size * 0.22, size * 0.74],
      [size * 0.78, size * 0.74],
    ];
    const wheelRadius = 84;
    for (const [wx, wy] of wheelCoords) {
      const wGrad = ctx.createRadialGradient(wx, wy, 6, wx, wy, wheelRadius);
      wGrad.addColorStop(0.0, 'rgba(0, 0, 0, 1.0)');
      wGrad.addColorStop(0.52, 'rgba(0, 0, 0, 0.58)');
      wGrad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
      ctx.fillStyle = wGrad;
      ctx.fillRect(wx - wheelRadius, wy - wheelRadius, wheelRadius * 2, wheelRadius * 2);
    }

    tex.hasAlpha = true;
    tex.update(true);

    mat = new StandardMaterial('blobShadowMat', scene);
    mat.diffuseTexture = tex;
    mat.useAlphaFromDiffuseTexture = true;
    mat.transparencyMode = StandardMaterial.MATERIAL_ALPHABLEND;
    mat.diffuseColor = Color3.Black();
    mat.emissiveColor = Color3.Black();
    mat.specularColor = Color3.Black();
    mat.disableLighting = true;
    mat.disableDepthWrite = true;
    mat.backFaceCulling = false;
    mat.zOffset = -5;
    blobShadowMatCache.set(scene, mat);
  }

  const plane = MeshBuilder.CreateGround('blobShadow', { width: largura, height: comprimento }, scene);
  plane.material = mat;
  plane.position.y = 0.02;
  plane.rotationQuaternion = Quaternion.Identity();
  plane.receiveShadows = false;
  plane.isPickable = false;
  return plane;
}

function criarNuvensLowPoly(scene: Scene): { mesh: Mesh; mat: StandardMaterial } | null {
  const cloudMat = new StandardMaterial('lowPolyCloudMat', scene);
  cloudMat.diffuseColor = Color3.FromHexString('#ffd6b3');
  cloudMat.emissiveColor = Color3.FromHexString('#6b4735');
  cloudMat.specularColor = Color3.Black();
  cloudMat.fogEnabled = false;
  cloudMat.maxSimultaneousLights = 2;
  cloudMat.alpha = 0.6;
  cloudMat.disableDepthWrite = true;

  const cloudParts: Mesh[] = [];
  // 6 volumetric low-poly clouds evenly distributed across the visible sunset sky band (7°-15° above horizon)
  const cloudConfigs = [
    { az: 0.56, dist: 255, y: 42, puffs: 4, spread: 25, scale: 1.06 },
    { az: 1.24, dist: 270, y: 48, puffs: 4, spread: 28, scale: 1.12 },
    { az: 2.06, dist: 262, y: 38, puffs: 3, spread: 22, scale: 0.98 },
    { az: 3.16, dist: 278, y: 54, puffs: 4, spread: 29, scale: 1.14 },
    { az: 4.24, dist: 258, y: 40, puffs: 3, spread: 21, scale: 0.96 },
    { az: 5.36, dist: 266, y: 50, puffs: 4, spread: 26, scale: 1.08 },
  ];

  for (let i = 0; i < cloudConfigs.length; i++) {
    const cfg = cloudConfigs[i];
    const dirX = Math.cos(cfg.az);
    const dirZ = Math.sin(cfg.az);
    const tanX = -dirZ;
    const tanZ = dirX;

    for (let p = 0; p < cfg.puffs; p++) {
      const t = cfg.puffs === 1 ? 0 : p / (cfg.puffs - 1) - 0.5;
      const centerWeight = 1 - Math.abs(t) * 0.48;
      const puffRad = centerWeight * (10.5 + ((i * 2 + p) % 3) * 1.9) * cfg.scale;
      const ico = MeshBuilder.CreateIcoSphere(
        `cloudPuff_${i}_${p}`,
        { radius: 1, subdivisions: 1 },
        scene,
      );
      ico.convertToFlatShadedMesh();
      ico.scaling.set(puffRad * 1.28, puffRad * 0.72, puffRad * 1.02);
      const lateral = t * cfg.spread;
      const depthJitter = (p % 2 === 0 ? 1 : -1) * 4.2 * cfg.scale;
      ico.position.set(
        dirX * (cfg.dist + depthJitter) + tanX * lateral,
        cfg.y + centerWeight * 5.2 * cfg.scale,
        dirZ * (cfg.dist + depthJitter) + tanZ * lateral,
      );
      ico.rotation.y = -cfg.az + p * 0.65;
      ico.rotation.x = p % 2 === 0 ? 0.14 : -0.12;
      cloudParts.push(ico);
    }
  }

  const mergedClouds = Mesh.MergeMeshes(cloudParts, true, true, undefined, false, false);
  if (mergedClouds) {
    mergedClouds.name = 'lowPolySunsetClouds';
    mergedClouds.convertToFlatShadedMesh();
    mergedClouds.disableEdgesRendering();
    cloudMat.wireframe = false;
    mergedClouds.material = cloudMat;
    mergedClouds.parent = null; // CRÍTICO: parent DEVE ser null para infiniteDistance funcionar!
    mergedClouds.infiniteDistance = true;
    mergedClouds.alwaysSelectAsActiveMesh = true;
    mergedClouds.applyFog = false;
    mergedClouds.isPickable = false;
    mergedClouds.receiveShadows = false;
    mergedClouds.alphaIndex = 0;
    return { mesh: mergedClouds, mat: cloudMat };
  }
  return null;
}

const SKY_NOISE_MASK = 4095;
const SKY_NOISE_LUT = (() => {
  const arr = new Float32Array(SKY_NOISE_MASK + 1);
  for (let i = 0; i <= SKY_NOISE_MASK; i++) {
    const s = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
    arr[i] = s - Math.floor(s);
  }
  return arr;
})();

function hashNoise3(x: number, y: number, z: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);

  const h = (px: number, py: number, pz: number) =>
    SKY_NOISE_LUT[(px * 73 + py * 179 + pz * 283) & SKY_NOISE_MASK];

  const c000 = h(ix, iy, iz);
  const c100 = h(ix + 1, iy, iz);
  const c010 = h(ix, iy + 1, iz);
  const c110 = h(ix + 1, iy + 1, iz);
  const c001 = h(ix, iy, iz + 1);
  const c101 = h(ix + 1, iy, iz + 1);
  const c011 = h(ix, iy + 1, iz + 1);
  const c111 = h(ix + 1, iy + 1, iz + 1);

  const x00 = c000 + (c100 - c000) * ux;
  const x10 = c010 + (c110 - c010) * ux;
  const x01 = c001 + (c101 - c001) * ux;
  const x11 = c011 + (c111 - c011) * ux;
  const y0 = x00 + (x10 - x00) * uy;
  const y1 = x01 + (x11 - x01) * uy;
  return y0 + (y1 - y0) * uz;
}

function fbm3(x: number, y: number, z: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1.0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * hashNoise3(x * freq, y * freq, z * freq);
    freq *= 2.04;
    amp *= 0.5;
  }
  return sum;
}

function registerSunsetSkyShaders() {
  if (Effect.ShadersStore.sunsetSkyVertexShader) return;

  Effect.ShadersStore.sunsetSkyVertexShader = `
    precision highp float;
    attribute vec3 position;
    uniform mat4 worldViewProjection;
    varying vec3 vSkyDir;
    void main(void) {
      vSkyDir = normalize(position);
      gl_Position = worldViewProjection * vec4(position, 1.0);
    }
  `;

  Effect.ShadersStore.sunsetSkyFragmentShader = `
    precision highp float;
    varying vec3 vSkyDir;
    uniform vec3 uSunDir;
    uniform vec3 uFogColor;
    uniform float uTime;
    uniform float uHdrMode;

    float hash21(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }

    float vnoise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      float a = hash21(i);
      float b = hash21(i + vec2(1.0, 0.0));
      float c = hash21(i + vec2(0.0, 1.0));
      float d = hash21(i + vec2(1.0, 1.0));
      return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
    }

    float fbmCloud(vec2 p) {
      float sum = 0.0;
      float amp = 0.5;
      mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
      for (int i = 0; i < 6; i++) {
        sum += amp * vnoise(p);
        p = rot * p * 2.04 + vec2(1.7, 9.2);
        amp *= 0.5;
      }
      return sum;
    }

    float sampleCumulus(vec3 d, float timeShift) {
      if (d.y < 0.045 || d.y > 0.90) return 0.0;
      // Perspective-projected altocumulus / stratocumulus bands with crisp wispy edges
      vec2 proj = d.xz / (d.y + 0.16);
      vec2 p = vec2(proj.x * 1.15, proj.y * 1.48) + vec2(timeShift * 0.010, timeShift * 0.004);
      float warp = fbmCloud(p * 0.48 + vec2(2.3, -1.4));
      float mainDeck = fbmCloud(p * 1.08 + vec2(warp * 1.35, -warp * 1.05));
      float fineWisp = fbmCloud(p * 3.15 + vec2(-warp * 0.85, warp * 1.15));
      float billow = 1.0 - abs(vnoise(p * 4.4 + warp * 1.5) * 2.0 - 1.0);
      float band = smoothstep(0.045, 0.155, d.y) * (1.0 - smoothstep(0.28, 0.86, d.y));
      float threshold = 0.47 + smoothstep(0.24, 0.78, d.y) * 0.14;
      float sculpted = mainDeck * 0.68 + fineWisp * 0.24 + billow * 0.14;
      float dens = smoothstep(threshold, threshold + 0.21, sculpted) * band;
      return clamp(dens, 0.0, 1.0);
    }

    vec3 acesApprox(vec3 x) {
      return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
    }

    void main(void) {
      vec3 d = normalize(vSkyDir);
      float dy = d.y;
      float sunDot = max(dot(d, uSunDir), 0.0);

      // Rich Forza-style vibrant summer blue sky: deep royal cobalt zenith -> vivid azure mid-sky -> crisp sky-blue horizon
      vec3 zenithCol = vec3(0.015, 0.11, 0.56);
      vec3 midSkyCol = vec3(0.055, 0.30, 0.84);
      vec3 horizonCol = vec3(0.26, 0.56, 0.94);

      float elev = clamp(max(dy, 0.0), 0.0, 1.0);
      float tMid = pow(1.0 - elev, 1.65);
      float tHor = pow(1.0 - elev, 5.2);
      vec3 sky = mix(zenithCol, midSkyCol, tMid);
      sky = mix(sky, horizonCol, tHor);

      // Clean Sunlit Atmospheric Scattering + Crisp Solar Corona + Bright Sun Disc
      float mieBroad = pow(sunDot, 4.5);
      float mieWarm = pow(sunDot, 16.0);
      float mieTight = pow(sunDot, 52.0);
      float sunDisc = smoothstep(0.99925, 0.99980, sunDot);
      sky += vec3(0.14, 0.17, 0.18) * mieBroad;
      sky += vec3(0.44, 0.42, 0.28) * mieWarm;
      sky += vec3(1.22, 1.12, 0.86) * mieTight;
      sky += vec3(4.2, 3.9, 3.2) * sunDisc;

      // Subtle Crisp Sunbeams radiating softly through high clouds
      vec3 sideAxis = normalize(cross(vec3(0.0, 1.0, 0.0), uSunDir));
      float beamAngle = atan(dy - uSunDir.y, dot(d, sideAxis));
      float rays = 0.5 + 0.5 * sin(beamAngle * 11.0 + 0.6) * cos(beamAngle * 5.0 - 0.3);
      float beamMask = pow(sunDot, 5.5) * smoothstep(0.04, 0.28, dy);
      sky += vec3(0.16, 0.21, 0.24) * rays * beamMask * 0.20;

      if (dy < 0.0) {
        // Below horizon ground bounce color
        float gMix = clamp(-dy * 4.5, 0.0, 1.0);
        sky = mix(uFogColor, vec3(0.22, 0.34, 0.20), gMix);
      }

      // Clean blue horizon transition locked to valley haze & scene fog
      float horizonHaze = exp(-abs(dy) * 17.5);
      vec3 coolHorizon = uFogColor * 0.98;
      vec3 brightSkyHorizon = vec3(0.38, 0.66, 0.96);
      vec3 brightHorizonHaze = mix(coolHorizon, brightSkyHorizon, 0.35 + mieBroad * 0.30);
      sky = mix(sky, brightHorizonHaze, horizonHaze * 0.44);

      if (uHdrMode < 0.5) {
        sky = acesApprox(sky * 1.02);
        sky = pow(sky, vec3(1.0 / 2.2));
      }

      gl_FragColor = vec4(sky, 1.0);
    }
  `;
}

function createSunsetSkyMaterial(
  scene: Scene,
  fogColor: Color3,
  isHdrPipeline: boolean,
): ShaderMaterial {
  registerSunsetSkyShaders();
  const mat = new ShaderMaterial(
    'sunsetSkyShaderMat',
    scene,
    { vertex: 'sunsetSky', fragment: 'sunsetSky' },
    {
      attributes: ['position'],
      uniforms: ['worldViewProjection', 'uSunDir', 'uFogColor', 'uTime', 'uHdrMode'],
      needAlphaBlending: false,
    },
  );
  mat.setVector3('uSunDir', SUN_DIR);
  mat.setColor3('uFogColor', fogColor);
  mat.setFloat('uTime', 0);
  mat.setFloat('uHdrMode', isHdrPipeline ? 1.0 : 0.0);
  mat.backFaceCulling = false;
  mat.disableDepthWrite = true;
  return mat;
}

function registerValleyHazeShaders() {
  if (Effect.ShadersStore.valleyHazeVertexShader) return;

  Effect.ShadersStore.valleyHazeVertexShader = `
    precision highp float;
    attribute vec3 position;
    attribute vec2 uv;
    uniform mat4 world;
    uniform mat4 worldViewProjection;
    varying vec3 vWorldPos;
    varying vec2 vUv;
    void main(void) {
      vec4 wp = world * vec4(position, 1.0);
      vWorldPos = wp.xyz;
      vUv = uv;
      gl_Position = worldViewProjection * vec4(position, 1.0);
    }
  `;

  Effect.ShadersStore.valleyHazeFragmentShader = `
    precision highp float;
    varying vec3 vWorldPos;
    varying vec2 vUv;
    uniform vec3 uSunDir;
    uniform vec3 uCamPos;
    uniform vec3 uMistBaseColor;
    uniform vec3 uMistSunColor;
    uniform float uAlphaScale;
    uniform float uTime;
    uniform float uLayerAlpha;
    uniform float uWarmBias;
    uniform float uPhaseOffset;

    float hHash(vec2 p) {
      p = fract(p * vec2(127.1, 311.7));
      p += dot(p, p + 34.23);
      return fract(p.x * p.y);
    }

    float hNoise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(hHash(i), hHash(i + vec2(1.0, 0.0)), u.x),
        mix(hHash(i + vec2(0.0, 1.0)), hHash(i + vec2(1.0, 1.0)), u.x),
        u.y
      );
    }

    float fbmHaze(vec2 p) {
      float s = 0.0;
      float a = 0.5;
      for (int i = 0; i < 2; i++) {
        s += a * hNoise(p);
        p = p * 2.05 + vec2(3.1, 1.7);
        a *= 0.5;
      }
      return s;
    }

    void main(void) {
      vec3 viewDir = normalize(vWorldPos - uCamPos);
      float sunDot = max(dot(viewDir, uSunDir), 0.0);

      // Soft vertical valley mist envelope peaking in lower foothills, fading to zero at top & bottom
      float v = clamp(vUv.y, 0.0, 1.0);
      float bottomFade = smoothstep(0.0, 0.22, v);
      float topFade = 1.0 - smoothstep(0.32, 0.98, v);
      float heightProfile = bottomFade * topFade;

      // Drifting organic mist banks across horizontal angle (wrapping smoothly around ring)
      float ang = vUv.x * 6.2831853 + uPhaseOffset;
      vec2 ringCoord = vec2(cos(ang) * 3.4, sin(ang) * 3.4) + vec2(uTime * 0.008, v * 2.2);
      float wisp = fbmHaze(ringCoord * 1.45);
      float softBand = mix(0.62, 1.15, wisp);

      // Dynamic day/night valley mist driven by atmospheric keyframes
      float sunScatter = clamp(pow(sunDot, 2.2) * 0.75 + uWarmBias * 0.18, 0.0, 1.0);
      vec3 mistCol = mix(uMistBaseColor, uMistSunColor, sunScatter);
      mistCol += uMistSunColor * (0.24 * pow(sunDot, 6.0) + 0.14 * smoothstep(0.25, 0.72, v));

      float alpha = clamp(heightProfile * softBand * uLayerAlpha * uAlphaScale, 0.0, 0.52);
      if (alpha < 0.004) discard;
      gl_FragColor = vec4(mistCol, alpha);
    }
  `;
}

function createValleyHazeMaterial(
  scene: Scene,
  name: string,
  layerAlpha: number,
  warmBias: number,
  phaseOffset: number,
): ShaderMaterial {
  registerValleyHazeShaders();
  const mat = new ShaderMaterial(
    name,
    scene,
    { vertex: 'valleyHaze', fragment: 'valleyHaze' },
    {
      attributes: ['position', 'uv'],
      uniforms: [
        'world',
        'worldViewProjection',
        'uSunDir',
        'uCamPos',
        'uMistBaseColor',
        'uMistSunColor',
        'uAlphaScale',
        'uTime',
        'uLayerAlpha',
        'uWarmBias',
        'uPhaseOffset',
      ],
      needAlphaBlending: true,
    },
  );
  mat.setVector3('uSunDir', SUN_DIR);
  mat.setVector3('uCamPos', new Vector3(0, 2, -5));
  mat.setColor3('uMistBaseColor', Color3.FromHexString('#d6805c'));
  mat.setColor3('uMistSunColor', Color3.FromHexString('#fabd7a'));
  mat.setFloat('uAlphaScale', 1.0);
  mat.setFloat('uTime', 0);
  mat.setFloat('uLayerAlpha', layerAlpha);
  mat.setFloat('uWarmBias', warmBias);
  mat.setFloat('uPhaseOffset', phaseOffset);
  mat.backFaceCulling = false;
  mat.disableDepthWrite = true;
  mat.alphaMode = Engine.ALPHA_COMBINE;
  return mat;
}

export function createSunsetEnvironmentCube(scene: Scene, isLowRes = false): RawCubeTexture {
  const size = isLowRes ? 128 : 256;
  const faces: Uint8Array[] = [];

  const faceDir = (face: number, u: number, v: number): Vector3 => {
    switch (face) {
      case 0:
        return new Vector3(1, -v, -u);
      case 1:
        return new Vector3(-1, -v, u);
      case 2:
        return new Vector3(u, 1, v);
      case 3:
        return new Vector3(u, -1, -v);
      case 4:
        return new Vector3(u, -v, 1);
      default:
        return new Vector3(-u, -v, -1);
    }
  };

  for (let f = 0; f < 6; f++) {
    const buf = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      const v = (2 * (y + 0.5)) / size - 1;
      for (let x = 0; x < size; x++) {
        const u = (2 * (x + 0.5)) / size - 1;
        const d = faceDir(f, u, v).normalize();
        const elev = d.y;
        const az = Math.atan2(d.z, d.x);
        const sunDot = Math.max(0, Vector3.Dot(d, SUN_DIR));

        let r: number;
        let g: number;
        let b: number;

        if (elev >= 0) {
          const horizon = Math.pow(1 - Math.min(1, elev), 3.6);
          const midLift = Math.pow(1 - Math.min(1, elev), 1.45);
          // Zenith #2b1d42 (43,29,66) -> Coral #d96b43 (217,107,67) -> Golden #ffbe76 (255,190,118)
          r = 43 + midLift * 145 + horizon * 67;
          g = 29 + midLift * 68 + horizon * 93;
          b = 66 + midLift * 8 + horizon * 44;

          const ridge =
            0.055 +
            0.032 * Math.abs(Math.sin(az * 4.5 + 0.6)) +
            0.014 * Math.cos(az * 11.0);
          if (elev < ridge) {
            const mMix = 0.55;
            r = r * (1 - mMix) + 172 * mMix;
            g = g * (1 - mMix) + 118 * mMix;
            b = b * (1 - mMix) + 88 * mMix;
          }
        } else {
          const gMix = Math.min(1, -elev * 2.4);
          // Horizon #e89b6b (232,155,107) -> Ground #4a3525 (74,53,37)
          r = 232 * (1 - gMix) + 74 * gMix;
          g = 155 * (1 - gMix) + 53 * gMix;
          b = 107 * (1 - gMix) + 37 * gMix;
        }

        const sunSpec = Math.pow(sunDot, 72) * 195 + Math.pow(sunDot, 8) * 58;
        const lampRing =
          d.y > 0.36 && d.y < 0.78 ? Math.pow(Math.max(0, Math.cos(az * 6.0)), 18) * 32 : 0;

        const idx = (y * size + x) * 4;
        buf[idx] = Math.min(255, Math.round(r + sunSpec + lampRing));
        buf[idx + 1] = Math.min(255, Math.round(g + sunSpec * 0.72 + lampRing * 0.78));
        buf[idx + 2] = Math.min(255, Math.round(b + sunSpec * 0.38 + lampRing * 0.55));
        buf[idx + 3] = 255;
      }
    }
    faces.push(buf);
  }

  return new RawCubeTexture(
    scene,
    faces,
    size,
    Engine.TEXTUREFORMAT_RGBA,
    Engine.TEXTURETYPE_UNSIGNED_BYTE,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
}


/**
 * Furrowed ponderosa/redwood pine bark texture + vertical fissure normal map.
 */
function createPineBarkTextures(scene: Scene, maxAniso: number): { albedo: DynamicTexture; bump: DynamicTexture } {
  const size = 256;
  const albedo = new DynamicTexture('pineBarkTex', { width: size, height: size }, scene, true);
  const bump = new DynamicTexture('pineBarkBumpTex', { width: size, height: size }, scene, true);
  const aCtx = albedo.getContext() as unknown as CanvasRenderingContext2D;
  const bCtx = bump.getContext() as unknown as CanvasRenderingContext2D;

  aCtx.fillStyle = '#472c1e';
  aCtx.fillRect(0, 0, size, size);

  bCtx.fillStyle = '#8080ff';
  bCtx.fillRect(0, 0, size, size);

  for (let i = 0; i < 480; i++) {
    const x = (i * 37) % size;
    const y = (i * 61) % size;
    const w = 3 + (i % 7);
    const h = 24 + (i % 48);
    const isFissure = i % 3 === 0;
    aCtx.fillStyle = isFissure ? 'rgba(20, 13, 10, 0.78)' : 'rgba(116, 74, 50, 0.54)';
    aCtx.fillRect(x, y, w, h);
    aCtx.fillRect(x, y - size, w, h);

    bCtx.fillStyle = isFissure ? 'rgb(90, 128, 228)' : 'rgb(162, 136, 245)';
    bCtx.fillRect(x, y, w, h);
    bCtx.fillRect(x, y - size, w, h);
  }

  for (const t of [albedo, bump]) {
    t.wrapU = Texture.WRAP_ADDRESSMODE;
    t.wrapV = Texture.WRAP_ADDRESSMODE;
    t.uScale = 2;
    t.vScale = 3;
    t.anisotropicFilteringLevel = maxAniso;
    t.update(true);
  }
  return { albedo, bump };
}



interface LowPolyFacetGrid {
  cells: number;
  pts: Array<{ x: number; y: number }>;
  tris: Array<[number, number, number, number]>; // [i0, i1, i2, seed]
}

function buildLowPolyWaterFacetGrid(cells = 10): LowPolyFacetGrid {
  const pts: Array<{ x: number; y: number }> = [];
  const stride = cells + 1;
  const jitter = (ix: number, iy: number, ch: number) => {
    const wx = ((ix % cells) + cells) % cells;
    const wy = ((iy % cells) + cells) % cells;
    const n = Math.sin(wx * 127.1 + wy * 311.7 + ch * 74.7) * 43758.5453;
    return n - Math.floor(n);
  };

  for (let iy = 0; iy <= cells; iy++) {
    for (let ix = 0; ix <= cells; ix++) {
      const jx = (jitter(ix, iy, 1) - 0.5) * 0.62;
      const jy = (jitter(ix, iy, 2) - 0.5) * 0.62;
      pts.push({
        x: (ix + jx) / cells,
        y: (iy + jy) / cells,
      });
    }
  }

  const tris: Array<[number, number, number, number]> = [];
  for (let iy = 0; iy < cells; iy++) {
    for (let ix = 0; ix < cells; ix++) {
      const a = iy * stride + ix;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      const diagFlip = jitter(ix, iy, 3) > 0.5;
      const s1 = jitter(ix, iy, 4);
      const s2 = jitter(ix, iy, 5);
      if (diagFlip) {
        tris.push([a, b, d, s1], [a, d, c, s2]);
      } else {
        tris.push([a, b, c, s1], [b, d, c, s2]);
      }
    }
  }
  return { cells, pts, tris };
}

const SHARED_LOWPOLY_WATER_GRID = buildLowPolyWaterFacetGrid(10);

/**
 * Tileable faceted low-poly water normal map: flat planar normal tilt per triangular facet
 * so sunlight and azure sky sparkle cleanly across crisp geometric water planes.
 */
function createWaterBumpTexture(scene: Scene, maxAniso: number): DynamicTexture {
  const size = 512;
  const tex = new DynamicTexture('waterBumpTex', { width: size, height: size }, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;

  ctx.fillStyle = 'rgb(128, 128, 255)';
  ctx.fillRect(0, 0, size, size);

  const { pts, tris } = SHARED_LOWPOLY_WATER_GRID;
  for (let t = 0; t < tris.length; t++) {
    const [i0, i1, i2, seed] = tris[t];
    const p0 = pts[i0];
    const p1 = pts[i1];
    const p2 = pts[i2];

    const ang = seed * Math.PI * 2;
    const tilt = 0.24 + (seed * 17 % 1) * 0.22;
    const nx = Math.cos(ang) * tilt;
    const ny = Math.sin(ang) * tilt;
    const nz = Math.sqrt(Math.max(0.2, 1 - nx * nx - ny * ny));

    const r = Math.round((nx * 0.5 + 0.5) * 255);
    const g = Math.round((ny * 0.5 + 0.5) * 255);
    const b = Math.round((nz * 0.5 + 0.5) * 255);
    const fill = `rgb(${r}, ${g}, ${b})`;

    for (const ox of [-1, 0, 1]) {
      for (const oy of [-1, 0, 1]) {
        const minX = Math.min(p0.x, p1.x, p2.x) + ox;
        const maxX = Math.max(p0.x, p1.x, p2.x) + ox;
        const minY = Math.min(p0.y, p1.y, p2.y) + oy;
        const maxY = Math.max(p0.y, p1.y, p2.y) + oy;
        if (maxX < 0 || minX > 1 || maxY < 0 || minY > 1) continue;

        ctx.beginPath();
        ctx.moveTo((p0.x + ox) * size, (p0.y + oy) * size);
        ctx.lineTo((p1.x + ox) * size, (p1.y + oy) * size);
        ctx.lineTo((p2.x + ox) * size, (p2.y + oy) * size);
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
        // Crisp crease bevel between facets
        ctx.strokeStyle = 'rgb(142, 146, 250)';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
    }
  }

  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = 10;
  tex.vScale = 6;
  tex.anisotropicFilteringLevel = maxAniso;
  tex.update(true);
  return tex;
}

/**
 * Feathered coastal palm-frond leaf texture with alpha cutout ribs.
 */
function createPalmFrondTexture(scene: Scene, maxAniso: number): DynamicTexture {
  const size = 256;
  const tex = new DynamicTexture('palmFrondTex', { width: size, height: size }, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, size, size);

  ctx.strokeStyle = '#7ea64e';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(size * 0.5, size);
  ctx.lineTo(size * 0.5, 10);
  ctx.stroke();

  for (let y = 20; y < size - 14; y += 7) {
    const t = y / size;
    const spread = Math.sin(t * Math.PI) * (size * 0.45) + 12;
    ctx.strokeStyle = t < 0.4 ? '#6ea64c' : '#52873a';
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.moveTo(size * 0.5, y);
    ctx.quadraticCurveTo(size * 0.5 - spread * 0.55, y - 10, size * 0.5 - spread, y + 6);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(size * 0.5, y);
    ctx.quadraticCurveTo(size * 0.5 + spread * 0.55, y - 10, size * 0.5 + spread, y + 6);
    ctx.stroke();
  }

  tex.hasAlpha = true;
  tex.anisotropicFilteringLevel = maxAniso;
  tex.update(true);
  return tex;
}

/**
 * Clean Stylized Low-Poly Racing Asphalt Texture:
 * - Matte dark slate-grey (#383a42) without photographic pebble grain
 * - Subtle smooth longitudinal rubber tire grooves along the racing lanes
 * - Crisp solid white edge boundary lines and dashed center line
 */
function createLowPolyAsphaltTexture(
  scene: Scene,
  maxAniso: number,
  lowRes: boolean,
): DynamicTexture {
  const size = lowRes ? 512 : 1024;
  const albedo = new DynamicTexture('asphaltTex', { width: size, height: size }, scene, true);
  const ctx = albedo.getContext() as unknown as CanvasRenderingContext2D;

  // Base fosca cinza-asfalto 20% mais clara (#656b79)
  ctx.fillStyle = '#656b79';
  ctx.fillRect(0, 0, size, size);

  // Faixas longitudinais sutis de desgaste de pneu ao longo das duas pistas
  for (const laneU of [0.21, 0.34, 0.66, 0.79]) {
    const cx = laneU * size;
    const halfW = size * 0.048;
    const gTrack = ctx.createLinearGradient(cx - halfW, 0, cx + halfW, 0);
    gTrack.addColorStop(0, 'rgba(68, 73, 84, 0.0)');
    gTrack.addColorStop(0.5, 'rgba(68, 73, 84, 0.36)');
    gTrack.addColorStop(1, 'rgba(68, 73, 84, 0.0)');
    ctx.fillStyle = gTrack;
    ctx.fillRect(cx - halfW, 0, halfW * 2, size);
  }

  // Faixas brancas laterais contínuas bem nítidas
  const edgeOffset = Math.round(size * 0.022);
  const edgeThick = Math.max(5, Math.round(size * 0.015));
  ctx.fillStyle = '#f4f6fa';
  ctx.fillRect(edgeOffset, 0, edgeThick, size);
  ctx.fillRect(size - edgeOffset - edgeThick, 0, edgeThick, size);

  // Faixa central branca tracejada bem nítida
  const dashW = Math.max(4, Math.round(size * 0.014));
  const dashH = Math.round(size * 0.25);
  ctx.fillRect(size * 0.5 - dashW * 0.5, Math.round(size * 0.08), dashW, dashH);
  ctx.fillRect(size * 0.5 - dashW * 0.5, Math.round(size * 0.58), dashW, dashH);

  albedo.wrapU = Texture.CLAMP_ADDRESSMODE;
  albedo.wrapV = Texture.WRAP_ADDRESSMODE;
  albedo.anisotropicFilteringLevel = maxAniso;
  albedo.update(true);

  return albedo;
}

/**
 * Procedural PBR Asphalt Shader Plugin:
 * Adds seamless world-space tarmac aggregate micro-grain, subtle patching variation,
 * mineral sun sparkle, micro-bump normal perturbation, curb-edge grounding, and
 * tire-polished racing-line specular sheen while preserving full PBR shadows & day/night.
 */
class AsphaltSurfaceShaderPlugin extends MaterialPluginBase {
  constructor(material: Material) {
    super(material, 'AsphaltSurfaceShader', 200, { ASPHALT_SHADER: false }, true, true);
    this._bindsMaterialValuesOnly = true;
    this._enable(true);
  }

  public override getClassName(): string {
    return 'AsphaltSurfaceShaderPlugin';
  }

  public override isCompatible(shaderLanguage: ShaderLanguage): boolean {
    return shaderLanguage === ShaderLanguage.GLSL;
  }

  public override prepareDefines(defines: MaterialDefines): void {
    (defines as MaterialDefines & { ASPHALT_SHADER: boolean }).ASPHALT_SHADER = true;
  }

  public override getCustomCode(shaderType: string, shaderLanguage = ShaderLanguage.GLSL) {
    if (shaderLanguage !== ShaderLanguage.GLSL || shaderType !== 'fragment') {
      return null;
    }

    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `
        #ifdef ASPHALT_SHADER
          float asphaltHash21(vec2 p) {
            p = mod(p, 289.0);
            p = fract(p * vec2(123.34, 456.21));
            p += dot(p, p + 45.32);
            return fract(p.x * p.y);
          }

          float asphaltNoise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            vec2 u = f * f * (3.0 - 2.0 * f);
            float a = asphaltHash21(i);
            float b = asphaltHash21(i + vec2(1.0, 0.0));
            float c = asphaltHash21(i + vec2(0.0, 1.0));
            float d = asphaltHash21(i + vec2(1.0, 1.0));
            return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
          }

          float asphaltFbm2(vec2 p) {
            float v = 0.0;
            v += 0.65 * asphaltNoise(p);
            v += 0.35 * asphaltNoise(p * 2.13 + vec2(17.1, 31.7));
            return v;
          }

          float asphaltHeight(vec2 wp, float fineFade, float midFade) {
            float h = (asphaltNoise(wp * 2.8) - 0.5) * 0.55 * midFade;
            h += (asphaltNoise(wp * 11.5) - 0.5) * 0.45 * fineFade;
            return h;
          }

          vec2 asphaltMicroGrad(vec2 wp, float fineFade, float midFade) {
            float eps = 0.035;
            float h0 = asphaltHeight(wp, fineFade, midFade);
            float hx = asphaltHeight(wp + vec2(eps, 0.0), fineFade, midFade);
            float hz = asphaltHeight(wp + vec2(0.0, eps), fineFade, midFade);
            return vec2(h0 - hx, h0 - hz) / eps;
          }
        #endif
      `,
      CUSTOM_FRAGMENT_UPDATE_ALPHA: `
        #ifdef ASPHALT_SHADER
          float aspCamDist = length(vEyePosition.xyz - vPositionW);
          float aspFineFade = 1.0 - smoothstep(14.0, 58.0, aspCamDist);
          float aspMidFade = 1.0 - smoothstep(42.0, 165.0, aspCamDist);
          float aspLuma = dot(surfaceAlbedo, vec3(0.299, 0.587, 0.114));
          float aspPaintMask = smoothstep(0.32, 0.58, aspLuma);
          float aspLaneU = 0.5;
          #ifdef ALBEDO
            aspLaneU = vAlbedoUV.x;
          #endif
          float aspEdgeAO = smoothstep(0.0, 0.045, aspLaneU) * smoothstep(1.0, 0.955, aspLaneU);

          float aspMacro = asphaltFbm2(vPositionW.xz * 0.072);
          float aspMed = asphaltNoise(vPositionW.xz * 2.8);
          float aspFine = asphaltHash21(floor(vPositionW.xz * 26.0));
          float aspSparkle = smoothstep(0.955, 0.998, asphaltHash21(floor(vPositionW.xz * 34.0))) * aspFineFade;

          float aspTone = mix(0.93, 1.08, aspMacro);
          float aspDetail = 1.0 + (aspMed - 0.5) * 0.12 * aspMidFade + (aspFine - 0.5) * 0.14 * aspFineFade;
          vec3 aspTarmac = surfaceAlbedo * aspTone * aspDetail;
          aspTarmac *= mix(0.92, 1.0, aspEdgeAO);
          aspTarmac += vec3(0.026, 0.027, 0.029) * aspSparkle;

          vec3 aspPaint = surfaceAlbedo * (1.0 - (1.0 - aspFine) * 0.06 * aspFineFade);
          surfaceAlbedo = mix(aspTarmac, aspPaint, aspPaintMask);
        #endif
      `,
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: `
        #ifdef ASPHALT_SHADER
          vec2 aspGrad = asphaltMicroGrad(vPositionW.xz, aspFineFade, aspMidFade);
          float aspBumpAmp = mix(0.075, 0.018, aspPaintMask);
          normalW = normalize(normalW + vec3(aspGrad.x, 0.0, aspGrad.y) * aspBumpAmp);
        #endif
      `,
      CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS: `
        #ifdef ASPHALT_SHADER
          float aspMR_dist = length(vEyePosition.xyz - vPositionW);
          float aspMR_fine = 1.0 - smoothstep(14.0, 58.0, aspMR_dist);
          float aspMR_mid = 1.0 - smoothstep(42.0, 165.0, aspMR_dist);
          float aspMR_luma = dot(surfaceAlbedo, vec3(0.299, 0.587, 0.114));
          float aspMR_paint = smoothstep(0.32, 0.58, aspMR_luma);
          float aspMR_u = 0.5;
          #ifdef ALBEDO
            aspMR_u = vAlbedoUV.x;
          #endif
          float dTrack1 = (aspMR_u - 0.21) / 0.065;
          float dTrack2 = (aspMR_u - 0.34) / 0.065;
          float dTrack3 = (aspMR_u - 0.66) / 0.065;
          float dTrack4 = (aspMR_u - 0.79) / 0.065;
          float aspMR_tracks =
            exp(-(dTrack1 * dTrack1)) +
            exp(-(dTrack2 * dTrack2)) +
            exp(-(dTrack3 * dTrack3)) +
            exp(-(dTrack4 * dTrack4));
          aspMR_tracks = clamp(aspMR_tracks, 0.0, 1.0);
          float aspMR_grain = asphaltNoise(vPositionW.xz * 2.8);
          float aspMR_fineGrain = asphaltHash21(floor(vPositionW.xz * 26.0));
          float aspMR_rough = metallicRoughness.g;
          aspMR_rough -= aspMR_tracks * 0.12;
          aspMR_rough += (aspMR_grain - 0.5) * 0.10 * aspMR_mid + (aspMR_fineGrain - 0.5) * 0.10 * aspMR_fine;
          aspMR_rough = mix(aspMR_rough, 0.48, aspMR_paint * 0.85);
          metallicRoughness.g = clamp(aspMR_rough, 0.40, 0.92);
        #endif
      `,
    };
  }
}

/**
 * Clean longitudinal dual-tire skid-mark texture for corners and braking zones.
 */
function createSkidMarkTexture(scene: Scene, maxAniso: number): DynamicTexture {
  const tex = new DynamicTexture('skidMarkTex', { width: 256, height: 256 }, scene, true);
  const ctx = tex.getContext();
  ctx.clearRect(0, 0, 256, 256);

  for (const cx of [54, 202]) {
    const g = ctx.createLinearGradient(cx - 34, 0, cx + 34, 0);
    g.addColorStop(0, 'rgba(20, 22, 28, 0)');
    g.addColorStop(0.26, 'rgba(22, 24, 30, 0.58)');
    g.addColorStop(0.5, 'rgba(18, 20, 26, 0.78)');
    g.addColorStop(0.74, 'rgba(22, 24, 30, 0.58)');
    g.addColorStop(1, 'rgba(20, 22, 28, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - 34, 0, 68, 256);
  }

  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.anisotropicFilteringLevel = maxAniso;
  tex.update(true);
  return tex;
}





/**
 * Paved pit lane plaza floor with concrete expansion seams, yellow hazard zones,
 * 4 illuminated pit-stop bay boxes, red pit-lane lane divider, and realistic oil/tire wear.
 */
function createPlazaTexture(scene: Scene, maxAniso: number): DynamicTexture {
  const size = 512;
  const tex = new DynamicTexture('plazaTex', { width: size, height: size }, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;

  // Industrial concrete slab color
  ctx.fillStyle = '#252a34';
  ctx.fillRect(0, 0, size, size);

  // Concrete slabs expansion grid with black bitumen joints
  ctx.strokeStyle = '#101319';
  ctx.lineWidth = 3;
  const grid = 64;
  for (let p = 0; p <= size; p += grid) {
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  // Concrete micro-speckle
  for (let i = 0; i < 4500; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const v = 46 + Math.floor(Math.random() * 44);
    ctx.fillStyle = `rgba(${v}, ${v + 3}, ${v + 6}, 0.35)`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Red & white FIA pit lane fast-lane boundary line
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(size - 52, 0, 10, size);
  ctx.fillStyle = '#f8fafc';
  for (let y = 0; y < size; y += 36) {
    ctx.fillRect(size - 52, y, 10, 18);
  }

  // Yellow & black hazard stripes along pit entrance edge
  ctx.fillStyle = '#eab308';
  ctx.fillRect(size - 28, 0, 24, size);
  ctx.fillStyle = '#111827';
  for (let y = -20; y < size + 40; y += 32) {
    ctx.beginPath();
    ctx.moveTo(size - 28, y);
    ctx.lineTo(size - 4, y + 24);
    ctx.lineTo(size - 4, y + 36);
    ctx.lineTo(size - 28, y + 12);
    ctx.closePath();
    ctx.fill();
  }

  // 4 Pit Stop Bays aligned with the illuminated 4-bay Pit Complex
  const boxLabels = ['BOX 01', 'BOX 02', 'BOX 03', 'BOX 04'];
  for (let i = 0; i < 4; i++) {
    const by = 48 + i * 108;
    ctx.fillStyle = 'rgba(245, 186, 38, 0.08)';
    ctx.fillRect(28, by, 195, 84);
    ctx.strokeStyle = 'rgba(245, 186, 38, 0.88)';
    ctx.lineWidth = 4;
    ctx.strokeRect(28, by, 195, 84);

    ctx.fillStyle = '#fbbf24';
    ctx.font = 'bold 30px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(boxLabels[i], 126, by + 52);
  }

  // Black oil leaks & tire burnout stains near garage aprons
  ctx.fillStyle = 'rgba(8, 10, 14, 0.62)';
  for (let b = 0; b < 14; b++) {
    const bx = 230 + ((b * 37) % 180);
    const by = 40 + ((b * 53) % 430);
    ctx.beginPath();
    ctx.ellipse(bx, by, 16 + (b % 4) * 8, 8 + (b % 3) * 6, b * 0.4, 0, Math.PI * 2);
    ctx.fill();
  }

  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  tex.anisotropicFilteringLevel = maxAniso;
  tex.update(true);
  return tex;
}


/**
 * Continuous trackside concrete barrier sponsor strip texture (alternating brand bays + chevrons).
 */
function createCircuitSponsorStripTexture(
  scene: Scene,
  name: string,
  maxAniso: number,
  uScale = 1,
): DynamicTexture {
  const width = 1024;
  const height = 128;
  const tex = new DynamicTexture(name, { width, height }, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, width, height);

  const panels = [
    { brand: 'MOPAR', sub: 'HEMI 426', bg: '#0b1325', fg: '#38bdf8', stripe: '#dc2626' },
    { brand: 'GOODYEAR', sub: 'RACING EAGLE', bg: '#111827', fg: '#facc15', stripe: '#2563eb' },
    { brand: 'DODGE R/T', sub: 'MUSCLE DIVISION', bg: '#1a0b0e', fg: '#f8fafc', stripe: '#ef4444' },
    { brand: 'PENNZOIL', sub: 'SYNTHETIC PRO', bg: '#1e1b08', fg: '#fde047', stripe: '#dc2626' },
  ];

  const pw = width / panels.length;
  for (let i = 0; i < panels.length; i++) {
    const p = panels[i];
    const x0 = i * pw;
    ctx.fillStyle = p.bg;
    ctx.fillRect(x0, 0, pw, height);

    // Top & bottom red/white FIA safety kerbing band
    ctx.fillStyle = i % 2 === 0 ? '#dc2626' : '#f1f5f9';
    ctx.fillRect(x0, 0, pw, 12);
    ctx.fillStyle = i % 2 === 0 ? '#f1f5f9' : '#dc2626';
    ctx.fillRect(x0, height - 10, pw, 10);

    // Diagonal racing accent slash
    ctx.fillStyle = p.stripe;
    ctx.beginPath();
    ctx.moveTo(x0 + 8, 12);
    ctx.lineTo(x0 + 26, 12);
    ctx.lineTo(x0 + 16, height - 10);
    ctx.lineTo(x0, height - 10);
    ctx.closePath();
    ctx.fill();

    // Panel divider seam
    ctx.fillStyle = '#020617';
    ctx.fillRect(x0, 0, 3, height);

    ctx.fillStyle = p.fg;
    ctx.font = '900 34px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(p.brand, x0 + pw * 0.54, 68);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = 'bold 15px sans-serif';
    ctx.fillText(p.sub, x0 + pw * 0.54, 98);
  }

  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  tex.uScale = uScale;
  tex.anisotropicFilteringLevel = maxAniso;
  tex.update(false);
  return tex;
}

/**
 * Illuminated pit garage interior back-wall graphics with bay numbers, checkered dado & sponsor badge.
 */
function createPitBoxWallTexture(
  scene: Scene,
  bayLabel: string,
  teamName: string,
  accentHex: string,
  maxAniso: number,
): DynamicTexture {
  const tex = new DynamicTexture(`pitWallTex_${bayLabel}`, { width: 512, height: 256 }, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;

  // Bright clean motorsport garage wall
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(0, 0, 512, 256);

  // Upper shadow & lower dark epoxy dado wainscoting
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 176, 512, 80);

  // Checkered racing trim stripe separating wall & dado
  const sq = 16;
  for (let x = 0; x < 512; x += sq) {
    ctx.fillStyle = (x / sq) % 2 === 0 ? '#0f172a' : '#f8fafc';
    ctx.fillRect(x, 162, sq, 14);
  }

  // Team color racing stripe
  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 34, 512, 22);

  // Large Pit Box Number & Team Banner
  ctx.fillStyle = '#0f172a';
  ctx.font = '900 68px monospace';
  ctx.textAlign = 'left';
  ctx.fillText(bayLabel, 28, 128);

  ctx.fillStyle = accentHex;
  ctx.font = '900 32px sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(teamName, 484, 114);

  ctx.fillStyle = '#334155';
  ctx.font = 'bold 18px sans-serif';
  ctx.fillText('PIT STOP & TELEMETRIA', 484, 144);

  tex.anisotropicFilteringLevel = maxAniso;
  tex.update(true);
  return tex;
}

/**
 * Professional motorsport sponsor banners for trackside barriers and hoardings.
 */
function createSponsorBannerTexture(
  scene: Scene,
  name: string,
  brand: string,
  sub: string,
  mainColor: string,
  accentColor: string,
  bgColor = '#111827',
  maxAniso = 4,
): DynamicTexture {
  const tex = new DynamicTexture(name, { width: 512, height: 128 }, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;

  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, 512, 128);

  // Racing colored slash stripes
  ctx.fillStyle = accentColor;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(28, 0);
  ctx.lineTo(8, 128);
  ctx.lineTo(0, 128);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = mainColor;
  ctx.beginPath();
  ctx.moveTo(24, 0);
  ctx.lineTo(44, 0);
  ctx.lineTo(24, 128);
  ctx.lineTo(4, 128);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = mainColor;
  ctx.font = '900 48px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(brand, 268, 68);

  ctx.fillStyle = '#94a3b8';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText(sub, 268, 104);

  tex.anisotropicFilteringLevel = maxAniso;
  tex.update(true);
  return tex;
}

function formatChronoMs(ms: number): string {
  const safe = Math.max(0, Math.floor(ms));
  const mins = Math.floor(safe / 60000);
  const secs = Math.floor((safe % 60000) / 1000);
  const hundredths = Math.floor((safe % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

function drawStartChronoPanel(tex: DynamicTexture, formattedTime = '00:00.00'): void {
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  const W = 512;
  const H = 160;

  ctx.fillStyle = '#070b14';
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = 'rgba(255, 207, 112, 0.38)';
  ctx.lineWidth = 4;
  ctx.strokeRect(7, 7, W - 14, H - 14);

  ctx.fillStyle = '#ffcf70';
  ctx.font = 'bold 83px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(formattedTime, W / 2, H / 2 + 4);
  ctx.textBaseline = 'alphabetic';

  tex.update(false);
}

function drawStartBannerPanel(tex: DynamicTexture, title: string, subtitle: string, bg: string): void {
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  const W = 512;
  const H = 160;

  ctx.fillStyle = '#090d16';
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = bg;
  ctx.fillRect(10, 10, W - 20, H - 20);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
  ctx.lineWidth = 4;
  ctx.strokeRect(10, 10, W - 20, H - 20);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 34px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, W / 2, 62);

  ctx.fillStyle = '#fde68a';
  ctx.font = 'bold 20px monospace';
  ctx.fillText(subtitle, W / 2, 112);
  ctx.textBaseline = 'alphabetic';

  tex.update(false);
}



/**
 * Live Trackside Timing & Sector Scoreboard Texture (Control Tower & Circuit Gantries).
 */
function drawTimingScoreboard(
  tex: DynamicTexture,
  title: string,
  state: GantryTelemetryState,
  accentHex: string,
) {
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  const W = 512;
  const H = 160;

  ctx.fillStyle = '#060a14';
  ctx.fillRect(0, 0, W, H);

  const frameColor =
    state.phase === 'countdown'
      ? '#ef4444'
      : state.phase === 'racing' && state.isGreen
        ? '#22c55e'
        : accentHex;

  ctx.strokeStyle = frameColor;
  ctx.lineWidth = 6;
  ctx.strokeRect(5, 5, W - 10, H - 10);

  ctx.fillStyle = 'rgba(30, 58, 138, 0.35)';
  ctx.fillRect(8, 8, W - 16, 36);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 21px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, W / 2, 26);

  const clockStr =
    state.phase === 'ready' || state.phase === 'countdown'
      ? '00:00.00'
      : state.raceFinished
        ? formatChronoMs(state.totalRaceMs)
        : formatChronoMs(state.lapTimeMs);

  ctx.fillStyle =
    state.phase === 'countdown'
      ? '#f87171'
      : state.phase === 'racing' && state.isGreen
        ? '#4ade80'
        : '#fbbf24';
  ctx.font = 'bold 52px monospace';
  ctx.fillText(clockStr, W / 2, 82);

  const footerText =
    state.phase === 'ready'
      ? `GRID PRONTO · ${state.totalRacers} CARROS`
      : state.phase === 'countdown'
        ? `LARGADA · LUZES ${state.litRedCount}/5`
        : state.raceFinished
          ? `FINAL ${state.position}º/${state.totalRacers} · MELHOR ${state.bestLapMs ? formatChronoMs(state.bestLapMs) : '--:--.--'}`
          : `VOLTA ${state.lap}/${state.totalLaps} · ${state.position}º/${state.totalRacers} · MELHOR ${state.bestLapMs ? formatChronoMs(state.bestLapMs) : '--:--.--'}`;

  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 18px monospace';
  ctx.fillText(footerText, W / 2, 134);
  ctx.textBaseline = 'alphabetic';

  tex.update(false);
}



function createWaterTexture(scene: Scene, maxAniso: number): DynamicTexture {
  const size = 512;
  const tex = new DynamicTexture('waterTex', { width: size, height: size }, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;

  const palette = [
    '#1476b4',
    '#1a88c8',
    '#229bd8',
    '#2fafe4',
    '#12689e',
    '#43c2ee',
    '#1e92cf',
  ];

  ctx.fillStyle = '#1b8cc9';
  ctx.fillRect(0, 0, size, size);

  const { pts, tris } = SHARED_LOWPOLY_WATER_GRID;
  for (let t = 0; t < tris.length; t++) {
    const [i0, i1, i2, seed] = tris[t];
    const p0 = pts[i0];
    const p1 = pts[i1];
    const p2 = pts[i2];
    const col = palette[Math.floor(seed * palette.length) % palette.length];
    const foamEdge = seed > 0.72;

    for (const ox of [-1, 0, 1]) {
      for (const oy of [-1, 0, 1]) {
        const minX = Math.min(p0.x, p1.x, p2.x) + ox;
        const maxX = Math.max(p0.x, p1.x, p2.x) + ox;
        const minY = Math.min(p0.y, p1.y, p2.y) + oy;
        const maxY = Math.max(p0.y, p1.y, p2.y) + oy;
        if (maxX < 0 || minX > 1 || maxY < 0 || minY > 1) continue;

        ctx.beginPath();
        ctx.moveTo((p0.x + ox) * size, (p0.y + oy) * size);
        ctx.lineTo((p1.x + ox) * size, (p1.y + oy) * size);
        ctx.lineTo((p2.x + ox) * size, (p2.y + oy) * size);
        ctx.closePath();
        ctx.fillStyle = col;
        ctx.fill();
        ctx.strokeStyle = foamEdge ? 'rgba(218, 248, 255, 0.56)' : 'rgba(130, 222, 255, 0.24)';
        ctx.lineWidth = foamEdge ? 2.2 : 1.2;
        ctx.stroke();
      }
    }
  }

  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = 10;
  tex.vScale = 6;
  tex.anisotropicFilteringLevel = maxAniso;
  tex.update(true);
  return tex;
}

function createSignTexture(
  scene: Scene,
  name: string,
  title: string,
  subtitle: string,
  bg = '#14532d',
  maxAniso = 4,
): DynamicTexture {
  const tex = new DynamicTexture(name, { width: 512, height: 160 }, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 160);
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, 492, 140);
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 44px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(title, 256, 76);
  ctx.fillStyle = '#fcd34d';
  ctx.font = 'bold 26px sans-serif';
  ctx.fillText(subtitle, 256, 122);
  tex.anisotropicFilteringLevel = maxAniso;
  tex.update(true);
  return tex;
}

function createCheckeredLineTexture(scene: Scene, maxAniso: number): DynamicTexture {
  const tex = new DynamicTexture('checkerTex', { width: 512, height: 128 }, scene, true);
  const ctx = tex.getContext();
  const cols = 16;
  const rows = 4;
  const cw = 512 / cols;
  const ch = 128 / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#f1f5f9' : '#111827';
      ctx.fillRect(c * cw, r * ch, cw, ch);
    }
  }
  tex.anisotropicFilteringLevel = maxAniso;
  tex.update(true);
  return tex;
}

function createChevronTexture(
  scene: Scene,
  maxAniso: number,
  direction: 'left' | 'right',
): DynamicTexture {
  const tex = new DynamicTexture(`chevronTex_${direction}`, { width: 256, height: 192 }, scene, true);
  const ctx = tex.getContext();
  ctx.fillStyle = '#facc15';
  ctx.fillRect(0, 0, 256, 192);
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, 246, 182);

  ctx.fillStyle = '#111827';
  for (const ox of [38, 132]) {
    ctx.beginPath();
    if (direction === 'right') {
      ctx.moveTo(ox, 26);
      ctx.lineTo(ox + 44, 26);
      ctx.lineTo(ox + 86, 96);
      ctx.lineTo(ox + 44, 166);
      ctx.lineTo(ox, 166);
      ctx.lineTo(ox + 42, 96);
    } else {
      ctx.moveTo(ox + 86, 26);
      ctx.lineTo(ox + 42, 26);
      ctx.lineTo(ox, 96);
      ctx.lineTo(ox + 42, 166);
      ctx.lineTo(ox + 86, 166);
      ctx.lineTo(ox + 44, 96);
    }
    ctx.closePath();
    ctx.fill();
  }
  tex.anisotropicFilteringLevel = maxAniso;
  tex.update(true);
  return tex;
}

function createDistanceBoardTexture(scene: Scene, label: string, maxAniso: number): DynamicTexture {
  const tex = new DynamicTexture(`distTex_${label}`, { width: 160, height: 220 }, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 160, 220);
  ctx.strokeStyle = '#b91c1c';
  ctx.lineWidth = 12;
  ctx.strokeRect(6, 6, 148, 208);
  ctx.fillStyle = '#b91c1c';
  ctx.fillRect(16, 168, 128, 14);
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 64px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(label, 80, 108);
  ctx.font = 'bold 26px sans-serif';
  ctx.fillText('METROS', 80, 145);
  tex.anisotropicFilteringLevel = maxAniso;
  tex.update(true);
  return tex;
}

function composeThinBuffer(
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

function applyThinInstances(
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

function mergeStaticGroup(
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

function consolidateGlbMeshesByMaterial(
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

function shouldFreezeStaticMaterial(mat: unknown): mat is PBRMaterial | StandardMaterial {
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
    lower.includes('gantrystart')
  ) {
    return false;
  }
  return true;
}

function freezeStaticSubtree(
  root: BabylonNode,
  options?: { freezeMaterials?: boolean; freezeBounds?: boolean },
): void {
  const freezeMaterials = options?.freezeMaterials ?? true;
  const freezeBounds = options?.freezeBounds ?? true;

  const visitNode = (node: BabylonNode) => {
    const lower = (node.name || '').toLowerCase();
    if (
      lower.startsWith('distboard_') ||
      lower.startsWith('dpst_') ||
      lower.startsWith('dbrd_')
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

function loadThinInstancedGlb(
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

function createStaticBoxBody(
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

function createStaticCylinderBody(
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

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const c = new Color3();
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h * 12) % 12;
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  c.set(f(0), f(8), f(4));
  return [c.r, c.g, c.b];
}

export function buildDrivingWorld(
  scene: Scene,
  maxAniso: number,
  isMobile: boolean,
  isSoftwareGl: boolean,
  shadowGenerator: ShadowGenerator | null = null,
): WorldBuildResult {
  clearCurbSurfaces();
  const worldRoot = new TransformNode('DrivingWorld', scene);
  const colliderRoot = new TransformNode('StaticColliders', scene);
  const destructibleWorld = new DestructibleWorldManager(scene, worldRoot);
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
          shadowGenerator?.addShadowCaster(valid[i], false);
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

  // 1. Céu gradiente dinâmico Dia/Noite + estrelas noturnas + nuvens 3D facetadas + Sol e Lua low-poly
  // skyDome, nuvens e estrelas NÃO devem ter parent (parent = null) para infiniteDistance funcionar no Babylon.js.
  const skyResult = criarCeuPorDoSol(scene);
  const skyDome = skyResult.mesh;
  skyDome.parent = null;
  freezeStaticSubtree(skyDome, { freezeMaterials: false, freezeBounds: true });
  const skyMat: ShaderMaterial | null = null;
  const cloudsResult = criarNuvensLowPoly(scene);
  if (cloudsResult) {
    cloudsResult.mesh.parent = null;
    freezeStaticSubtree(cloudsResult.mesh, { freezeMaterials: false, freezeBounds: true });
  }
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

  // Shared exclusion check for road surface, curbs/shoulders, start-side pit plaza, diner apron, bridge, and trackside structures
  const isRestrictedPropZone = (
    px: number,
    pz: number,
    roadClearance: number,
    structMargin = 1.5,
  ): boolean => {
    if (distToRoadFast(px, pz) < roadClearance) return true;
    if (isOverBridgeDeck(px, pz)) return true;
    // Coastal arch bridge corridor & abutment slopes
    if (px > 498 - structMargin && px < 542 + structMargin && pz > -234 - structMargin && pz < -46 + structMargin) {
      return true;
    }
    // Start/finish pit plaza (plazaPad x:[-33,-9], z:[-34,38]), pit walls, control tower, pit garages & grandstand (x:[9,31.5], z:[-20,39])
    if (px > -34.5 - structMargin && px < 33.0 + structMargin && pz > -36.0 - structMargin && pz < 40.5 + structMargin) {
      return true;
    }
    // Hemi 426 Diner & concrete apron (-22, -78), footprint x:[-30,-14], z:[-87,-69]
    if (px > -30.5 - structMargin && px < -13.5 + structMargin && pz > -87.5 - structMargin && pz < -68.5 + structMargin) {
      return true;
    }
    // Serra do Canyon Overlook timber deck (240, 526), footprint 15.0 x 7.2
    if (px > 232.0 - structMargin && px < 248.0 + structMargin && pz > 522.0 - structMargin && pz < 530.0 + structMargin) {
      return true;
    }
    // Coastal Lighthouse headland base (585, -195)
    if (Math.hypot(px - 585, pz + 195) < 5.5 + structMargin) {
      return true;
    }
    return false;
  };

  // Unified terrain surface height helper matching terrainMesh vertices for grounded prop placement
  const terrainSurfaceHeightAt = (px: number, pz: number): number => {
    let y = terrainBedHeightAt(px, pz);
    const dRoad = distToRoadFast(px, pz);
    if (!isBridgeCorridor(px, pz) && dRoad < 15.0) {
      const roadH = groundHeightAt(px, pz);
      const roadBlend = Math.min(1, Math.max(0, (15.0 - dRoad) / 8.0));
      y = y * (1 - roadBlend) + roadH * roadBlend;
    }
    return y;
  };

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

      let y = terrainBedHeightAt(x, z);
      const dRoad = distToRoadFast(x, z);
      if (!isBridgeCorridor(x, z) && dRoad < 15.0) {
        const roadH = groundHeightAt(x, z);
        const roadBlend = Math.min(1, Math.max(0, (15.0 - dRoad) / 8.0));
        y = y * (1 - roadBlend) + roadH * roadBlend;
        if (dRoad < 11.2) {
          y -= 0.085 * Math.min(1, (11.2 - dRoad) / 3.2);
        }
      }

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

  const terrainMat = new PBRMaterial('terrainMat', scene);
  terrainMat.wireframe = false;
  terrainMat.albedoColor = Color3.FromHexString('#3f6329');
  terrainMat.roughness = 0.95;
  terrainMat.metallic = 0.0;
  terrainMat.environmentIntensity = 0.4;
  terrainMat.maxSimultaneousLights = 4;
  terrainMesh.material = terrainMat;
  terrainMesh.receiveShadows = true;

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

  interface AlpinePeakSpec {
    x: number;
    z: number;
    h: number;
    rx: number;
    rz: number;
    rot: number;
    ribAngles: number[];
    ribStrength: number;
    slopeExp: number;
  }

  interface AlpineRidgeVariant {
    peaks: AlpinePeakSpec[];
    ridgeLinks: Array<[number, number, number]>; // [peakIdxA, peakIdxB, saddleWidth]
    seed: number;
  }

  const mountainVariants: AlpineRidgeVariant[] = [
    // Variant 0: Grand central alpine massif flanked by twin shoulder summits
    {
      seed: 17,
      peaks: [
        { x: -128, z: 14, h: 66, rx: 112, rz: 92, rot: 0.25, ribAngles: [-2.4, -0.7, 1.1, 2.5], ribStrength: 0.34, slopeExp: 1.24 },
        { x: -8, z: -10, h: 96, rx: 132, rz: 108, rot: -0.18, ribAngles: [-2.1, -0.55, 0.95, 2.25], ribStrength: 0.38, slopeExp: 1.22 },
        { x: 122, z: 12, h: 74, rx: 118, rz: 96, rot: 0.14, ribAngles: [-2.5, -0.85, 0.7, 2.0], ribStrength: 0.34, slopeExp: 1.25 },
      ],
      ridgeLinks: [
        [0, 1, 74],
        [1, 2, 76],
      ],
    },
    // Variant 1: Twin scenic horns separated by a sweeping glacial col
    {
      seed: 43,
      peaks: [
        { x: -94, z: -6, h: 92, rx: 124, rz: 102, rot: -0.22, ribAngles: [-2.6, -1.0, 0.45, 1.9], ribStrength: 0.36, slopeExp: 1.21 },
        { x: 6, z: 18, h: 52, rx: 98, rz: 86, rot: 0.12, ribAngles: [-2.2, -0.4, 1.5, 2.7], ribStrength: 0.28, slopeExp: 1.32 },
        { x: 102, z: -8, h: 86, rx: 122, rz: 100, rot: 0.28, ribAngles: [-2.3, -0.7, 0.85, 2.45], ribStrength: 0.36, slopeExp: 1.22 },
      ],
      ridgeLinks: [
        [0, 1, 72],
        [1, 2, 72],
      ],
    },
    // Variant 2: Sweeping asymmetric crest stepping down along terraced arêtes
    {
      seed: 79,
      peaks: [
        { x: -136, z: 18, h: 58, rx: 108, rz: 90, rot: -0.1, ribAngles: [-2.4, -0.8, 0.9, 2.3], ribStrength: 0.32, slopeExp: 1.28 },
        { x: -34, z: -12, h: 100, rx: 136, rz: 108, rot: 0.2, ribAngles: [-2.55, -0.95, 0.55, 1.95], ribStrength: 0.38, slopeExp: 1.20 },
        { x: 84, z: 6, h: 78, rx: 118, rz: 98, rot: -0.24, ribAngles: [-2.15, -0.5, 1.15, 2.55], ribStrength: 0.34, slopeExp: 1.24 },
        { x: 158, z: 22, h: 48, rx: 94, rz: 80, rot: 0.15, ribAngles: [-2.3, -0.6, 1.2, 2.6], ribStrength: 0.28, slopeExp: 1.34 },
      ],
      ridgeLinks: [
        [0, 1, 72],
        [1, 2, 78],
        [2, 3, 66],
      ],
    },
    // Variant 3: Layered triplet with rugged foothill spurs facing the valley
    {
      seed: 113,
      peaks: [
        { x: -116, z: -14, h: 80, rx: 118, rz: 98, rot: 0.18, ribAngles: [-2.5, -0.85, 0.75, 2.25], ribStrength: 0.35, slopeExp: 1.23 },
        { x: 14, z: 10, h: 90, rx: 128, rz: 104, rot: -0.14, ribAngles: [-2.25, -0.6, 0.95, 2.45], ribStrength: 0.37, slopeExp: 1.22 },
        { x: 128, z: -10, h: 70, rx: 114, rz: 94, rot: 0.22, ribAngles: [-2.6, -0.9, 0.65, 2.1], ribStrength: 0.33, slopeExp: 1.26 },
        { x: -42, z: -48, h: 42, rx: 86, rz: 66, rot: -0.32, ribAngles: [-2.4, -0.75, 0.9, 2.35], ribStrength: 0.30, slopeExp: 1.30 },
      ],
      ridgeLinks: [
        [0, 1, 76],
        [1, 2, 74],
        [1, 3, 58],
      ],
    },
  ];

  const mtnLinFoothill = Color3.FromHexString('#4c5c34').toLinearSpace();
  const mtnLinMeadowRock = Color3.FromHexString('#67614c').toLinearSpace();
  const mtnLinMidRock = Color3.FromHexString('#695d62').toLinearSpace();
  const mtnLinCliffSlate = Color3.FromHexString('#574e5e').toLinearSpace();
  const mtnLinUpperCrag = Color3.FromHexString('#8b7a78').toLinearSpace();
  const mtnLinSnowDust = Color3.FromHexString('#bda9a2').toLinearSpace();
  const mtnLinSnowCap = Color3.FromHexString('#ecddd1').toLinearSpace();

  const createMountainVariantMesh = (variantIdx: number, spec: AlpineRidgeVariant): Mesh => {
    const spanX = 468;
    const spanZ = 256;
    const cols = 22;
    const rows = 12;
    const cellX = spanX / cols;
    const cellZ = spanZ / rows;
    const stride = cols + 1;

    const hash2 = (a: number, b: number, salt: number): number => {
      const n = Math.sin(a * 127.1 + b * 311.7 + salt * 74.7) * 43758.5453123;
      return n - Math.floor(n);
    };

    const smax = (a: number, b: number, k: number): number => {
      const h = Math.max(k - Math.abs(a - b), 0) / k;
      return Math.max(a, b) + h * h * k * 0.25;
    };

    const evalHeight = (px: number, pz: number): number => {
      let elev = 0;

      for (let p = 0; p < spec.peaks.length; p++) {
        const pk = spec.peaks[p];
        const dx0 = px - pk.x;
        const dz0 = pz - pk.z;
        const cosR = Math.cos(pk.rot);
        const sinR = Math.sin(pk.rot);
        const dx = dx0 * cosR - dz0 * sinR;
        const dz = dx0 * sinR + dz0 * cosR;
        const r = Math.hypot(dx / pk.rx, dz / pk.rz);
        if (r >= 1.35) continue;

        const ang = Math.atan2(dz, dx);
        let rib = 0;
        for (let k = 0; k < pk.ribAngles.length; k++) {
          const dAng = Math.abs(Math.atan2(Math.sin(ang - pk.ribAngles[k]), Math.cos(ang - pk.ribAngles[k])));
          const angularCone = Math.max(0, 1 - dAng / 0.88);
          rib = Math.max(rib, Math.pow(angularCone, 1.35));
        }

        const radialScale = 0.74 + pk.ribStrength * rib;
        const u = r / radialScale;
        if (u < 1) {
          const hPeak = pk.h * Math.pow(Math.max(0, 1 - u), pk.slopeExp);
          elev = smax(elev, hPeak, 9.5);
        }
      }

      for (let l = 0; l < spec.ridgeLinks.length; l++) {
        const [idxA, idxB, saddleW] = spec.ridgeLinks[l];
        const a = spec.peaks[idxA];
        const b = spec.peaks[idxB];
        const abx = b.x - a.x;
        const abz = b.z - a.z;
        const abLenSq = abx * abx + abz * abz;
        const t = abLenSq > 1e-4 ? Math.max(0, Math.min(1, ((px - a.x) * abx + (pz - a.z) * abz) / abLenSq)) : 0;
        const cx = a.x + abx * t;
        const cz = a.z + abz * t;
        const dSeg = Math.hypot(px - cx, pz - cz);
        const uSeg = dSeg / saddleW;
        if (uSeg < 1) {
          const sag = 1 - 0.34 * Math.sin(t * Math.PI);
          const ridgeH = (a.h * (1 - t) + b.h * t) * 0.62 * sag * Math.pow(1 - uSeg, 1.42);
          elev = smax(elev, ridgeH, 11.0);
        }
      }

      const ex = Math.max(0, Math.min(1, (spanX * 0.5 - Math.abs(px)) / 42));
      const ez = Math.max(0, Math.min(1, (spanZ * 0.5 - Math.abs(pz)) / 34));
      const skirtFade = ex * ex * (3 - 2 * ex) * ez * ez * (3 - 2 * ez);
      return elev * skirtFade - 5.5;
    };

    const gridX = new Float32Array((cols + 1) * (rows + 1));
    const gridY = new Float32Array((cols + 1) * (rows + 1));
    const gridZ = new Float32Array((cols + 1) * (rows + 1));
    let maxVariantH = 1;

    for (let iz = 0; iz <= rows; iz++) {
      for (let ix = 0; ix <= cols; ix++) {
        const idx = iz * stride + ix;
        const isEdgeX = ix === 0 || ix === cols;
        const isEdgeZ = iz === 0 || iz === rows;
        const jx = isEdgeX ? 0 : (hash2(ix, iz, spec.seed) - 0.5) * cellX * 0.52;
        const jz = isEdgeZ ? 0 : (hash2(ix, iz, spec.seed + 19) - 0.5) * cellZ * 0.52;
        const vx = -spanX * 0.5 + ix * cellX + jx;
        const vz = -spanZ * 0.5 + iz * cellZ + jz;
        const vy = evalHeight(vx, vz);
        gridX[idx] = vx;
        gridY[idx] = vy;
        gridZ[idx] = vz;
        if (vy > maxVariantH) maxVariantH = vy;
      }
    }

    const pos: number[] = [];
    const norm: number[] = [];
    const colsOut: number[] = [];
    const indices: number[] = [];
    let vertCursor = 0;

    const cTmp = new Color3();
    const cRock = new Color3();
    const mixColor = (a: Color3, b: Color3, t: number, out: Color3) => {
      const k = Math.max(0, Math.min(1, t));
      out.r = a.r + (b.r - a.r) * k;
      out.g = a.g + (b.g - a.g) * k;
      out.b = a.b + (b.b - a.b) * k;
    };

    const pushTriangle = (ia: number, ib: number, ic: number, triId: number) => {
      const ax = gridX[ia];
      const ay = gridY[ia];
      const az = gridZ[ia];
      const bx = gridX[ib];
      const by = gridY[ib];
      const bz = gridZ[ib];
      const cx = gridX[ic];
      const cy = gridY[ic];
      const cz = gridZ[ic];

      // Exact clockwise RHS flat normal matching Babylon _getFlattenedNormals: (p1 - p2) x (p3 - p2)
      const p12x = ax - bx;
      const p12y = ay - by;
      const p12z = az - bz;
      const p32x = cx - bx;
      const p32y = cy - by;
      const p32z = cz - bz;
      let nx = p12y * p32z - p12z * p32y;
      let ny = p12z * p32x - p12x * p32z;
      let nz = p12x * p32y - p12y * p32x;
      const nLen = Math.hypot(nx, ny, nz) || 1;
      nx /= nLen;
      ny /= nLen;
      nz /= nLen;

      const midY = (ay + by + cy) / 3;
      const hRatio = Math.max(0, Math.min(1, midY / maxVariantH));
      const steepness = Math.max(0, Math.min(1, 1 - ny));
      const facetJitter = hash2(triId, variantIdx, spec.seed + 53) - 0.5;

      if (hRatio < 0.22) {
        mixColor(mtnLinFoothill, mtnLinMeadowRock, hRatio / 0.22, cTmp);
      } else if (hRatio < 0.56) {
        mixColor(mtnLinMeadowRock, mtnLinMidRock, (hRatio - 0.22) / 0.34, cTmp);
      } else {
        mixColor(mtnLinMidRock, mtnLinUpperCrag, (hRatio - 0.56) / 0.44, cTmp);
      }

      // Steeper faces expose cooler twilight slate crag stone
      const cliffBlend = Math.max(0, Math.min(0.82, (steepness - 0.16) * 2.1));
      mixColor(mtnLinCliffSlate, mtnLinMidRock, hRatio * 0.55, cRock);
      mixColor(cTmp, cRock, cliffBlend, cTmp);

      // Gentle alpine summit snow cap along high ridge crests & non-vertical summit facets
      const snowScore = hRatio - steepness * 0.26 + facetJitter * 0.045;
      if (snowScore > 0.63) {
        mixColor(cTmp, mtnLinSnowCap, Math.min(1, (snowScore - 0.63) / 0.10), cTmp);
      } else if (snowScore > 0.54) {
        mixColor(cTmp, mtnLinSnowDust, ((snowScore - 0.54) / 0.09) * 0.65, cTmp);
      }

      const facetScale = 1 + facetJitter * 0.07;
      const r = Math.max(0, Math.min(1, cTmp.r * facetScale));
      const g = Math.max(0, Math.min(1, cTmp.g * facetScale));
      const b = Math.max(0, Math.min(1, cTmp.b * facetScale));

      pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
      norm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
      colsOut.push(r, g, b, 1, r, g, b, 1, r, g, b, 1);
      indices.push(vertCursor, vertCursor + 1, vertCursor + 2);
      vertCursor += 3;
    };

    let triId = 0;
    for (let iz = 0; iz < rows; iz++) {
      for (let ix = 0; ix < cols; ix++) {
        const a = iz * stride + ix;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        // Align diagonal along the ridge contour (smaller elevation delta) for razor-sharp facets
        if (Math.abs(gridY[a] - gridY[d]) <= Math.abs(gridY[b] - gridY[c])) {
          pushTriangle(a, b, d, triId++);
          pushTriangle(a, d, c, triId++);
        } else {
          pushTriangle(a, b, c, triId++);
          pushTriangle(b, d, c, triId++);
        }
      }
    }

    const mesh = new Mesh(`mountainRangeVar_${variantIdx}`, scene);
    const vd = new VertexData();
    vd.positions = pos;
    vd.normals = norm;
    vd.colors = colsOut;
    vd.indices = indices;
    vd.applyToMesh(mesh, false);
    mesh.parent = worldRoot;
    mesh.isPickable = false;
    mesh.receiveShadows = false;
    mesh.disableEdgesRendering();

    const mat = new PBRMaterial(`mountainRangeMat_${variantIdx}`, scene);
    mat.albedoColor = Color3.White();
    mat.roughness = 0.94;
    mat.metallic = 0.0;
    mat.environmentIntensity = 0.24;
    mat.maxSimultaneousLights = 4;
    mat.fogEnabled = false;
    mat.backFaceCulling = true;
    mesh.material = mat;
    return mesh;
  };

  const mountainVariantBuckets: Array<
    Array<{ pos: Vector3; yaw: number; scale: Vector3; color: [number, number, number] }>
  > = mountainVariants.map(() => []);
  const sunAzimuth = Math.atan2(SUN_DIR.z, SUN_DIR.x);
  const mountainCount = 98;
  for (let i = 0; i < mountainCount; i++) {
    const tier = i < 42 ? 0 : i < 72 ? 1 : 2;
    const tierIdx = tier === 0 ? i : tier === 1 ? i - 42 : i - 72;
    const tierTotal = tier === 0 ? 42 : tier === 1 ? 30 : mountainCount - 72;
    const ang = (tierIdx / tierTotal) * Math.PI * 2 + tier * 0.095;
    const variantIdx = (i + tier * 2) % mountainVariants.length;

    const wScale =
      tier === 0
        ? 0.86 + (i % 4) * 0.06
        : tier === 1
          ? 1.06 + (i % 4) * 0.07
          : 1.32 + (i % 3) * 0.10;
    const hScale =
      tier === 0
        ? 0.78 + ((i * 7) % 5) * 0.05
        : tier === 1
          ? 0.98 + ((i * 7) % 5) * 0.06
          : 1.18 + ((i * 5) % 4) * 0.07;
    let radX = (tier === 0 ? 755 : tier === 1 ? 925 : 1170) + (i % 3) * 28;
    let radZ = (tier === 0 ? 775 : tier === 1 ? 945 : 1195) + (i % 3) * 28;
    let mx = 165 + Math.cos(ang) * radX;
    let mz = 45 + Math.sin(ang) * radZ;

    const minClearance = 195 * wScale + 36;
    let guard = 0;
    while (distToRoadExact(mx, mz) < minClearance && guard < 12) {
      radX += 36;
      radZ += 36;
      mx = 165 + Math.cos(ang) * radX;
      mz = 45 + Math.sin(ang) * radZ;
      guard++;
    }

    const sunFacing = 0.5 - 0.5 * Math.cos(ang - sunAzimuth);
    const color: [number, number, number] =
      tier === 2
        ? [0.90 + sunFacing * 0.08, 0.74 + sunFacing * 0.06, 0.76]
        : tier === 1
          ? [0.95 + sunFacing * 0.07, 0.84 + sunFacing * 0.06, 0.82]
          : [1.00 + sunFacing * 0.06, 0.94 + sunFacing * 0.05, 0.90];
    const flipYaw = ((i >> 1) & 1) === 1 ? Math.PI : 0;

    mountainVariantBuckets[variantIdx].push({
      pos: new Vector3(mx, -4, mz),
      yaw: ang + Math.PI * 0.5 + flipYaw + ((i % 5) - 2) * 0.10,
      scale: new Vector3(wScale, hScale, wScale * 0.94),
      color,
    });
  }

  for (let v = 0; v < mountainVariants.length; v++) {
    const mMesh = createMountainVariantMesh(v, mountainVariants[v]);
    applyThinInstances(mMesh, mountainVariantBuckets[v], true);
    freezeStaticSubtree(mMesh, { freezeMaterials: true, freezeBounds: false });
  }

  // 2c. Layered Airy Sky-Blue Valley Atmospheric Mist Rings nestled between mountain tiers
  const hazeLayerSpecs = [
    { name: 'valleyHazeNear', radius: 700, height: 76, y: 13, alpha: 0.16, warmBias: 0.08, phase: 0.4 },
    { name: 'valleyHazeFar', radius: 1030, height: 100, y: 21, alpha: 0.24, warmBias: 0.14, phase: 2.8 },
  ];
  const hazeMats: ShaderMaterial[] = [];
  for (const spec of hazeLayerSpecs) {
    const hazeMat = createValleyHazeMaterial(
      scene,
      `${spec.name}Mat`,
      spec.alpha,
      spec.warmBias,
      spec.phase,
    );
    const hazeRing = MeshBuilder.CreateCylinder(
      spec.name,
      {
        diameter: spec.radius * 2,
        height: spec.height,
        tessellation: isMobile ? 48 : 72,
        cap: Mesh.NO_CAP,
        sideOrientation: Mesh.BACKSIDE,
      },
      scene,
    );
    hazeRing.parent = worldRoot;
    hazeRing.position.set(165, spec.y, 45);
    hazeRing.material = hazeMat;
    hazeRing.isPickable = false;
    hazeMats.push(hazeMat);
  }

  // 3. Stylized Low-Poly Flat-Shaded Coastal Bay Water with Faceted Wave Geometry & Caustic Sparkle
  const waterTex = createWaterTexture(scene, maxAniso);
  const waterBumpTex = createWaterBumpTexture(scene, maxAniso);
  const waterCols = isMobile ? 28 : 42;
  const waterRows = isMobile ? 18 : 26;
  const waterW = 380;
  const waterD = 225;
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
      const wy = isBorder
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
  waterMesh.position.set(520, WATER_LEVEL, -140);
  const waterMat = new PBRMaterial('waterMat', scene);
  waterMat.wireframe = false;
  waterMat.albedoTexture = waterTex;
  waterMat.bumpTexture = waterBumpTex;
  waterMat.bumpTexture.level = 0.72;
  waterMat.albedoColor = Color3.FromHexString('#95b9c7');
  waterMat.roughness = 0.24;
  waterMat.metallic = 0.12;
  waterMat.specularIntensity = 0.75;
  waterMat.environmentIntensity = 0.45;
  waterMesh.material = waterMat;
  waterMesh.receiveShadows = true;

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
  plazaMat.zOffset = -1;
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

  const halfW = ROAD_WIDTH * 0.5;
  const curbW = 1.08;
  const gravelW = 2.2;
  const vergeW = 3.4;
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
    const gCoord = (accumDist / totalLen) * 120;
    gravelUvs.push(0, gCoord, 1, gCoord, 0, gCoord, 1, gCoord);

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
    const vVergeCoord = (accumDist / totalLen) * 90;
    vergeUvs.push(0, vVergeCoord, 1, vVergeCoord, 0, vVergeCoord, 1, vVergeCoord);

    if (i < segments) {
      // Road Indices
      const b = i * 2;
      roadIndices.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);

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
  roadMat.albedoColor = Color3.White();
  roadMat.roughness = 0.70;
  roadMat.metallic = 0.0;
  roadMat.environmentIntensity = 0.52;
  roadMat.specularIntensity = 0.46;
  roadMat.enableSpecularAntiAliasing = true;
  roadMat.clearCoat.isEnabled = false;
  roadMat.maxSimultaneousLights = 4;
  roadMat.backFaceCulling = false;
  roadMat.zOffset = -2;
  new AsphaltSurfaceShaderPlugin(roadMat);
  roadMesh.material = roadMat;
  roadMesh.receiveShadows = true;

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
    skidMat.albedoColor = Color3.FromHexString('#262830');
    skidMat.roughness = 0.9;
    skidMat.metallic = 0.0;
    skidMat.environmentIntensity = 0.4;
    skidMat.specularIntensity = 0.16;
    skidMat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
    skidMat.disableDepthWrite = true;
    skidMat.backFaceCulling = false;
    skidMat.zOffset = -3;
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
    if (ny < 0) {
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
    bucket.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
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
        const h = 0.125 * Math.max(0, taper);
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

  const buildCurbMesh = (name: string, bucket: CurbMeshBucket, hex: string) => {
    if (bucket.indices.length === 0) return;
    const mesh = new Mesh(name, scene);
    mesh.parent = worldRoot;
    const vd = new VertexData();
    vd.positions = bucket.positions;
    vd.normals = bucket.normals;
    vd.indices = bucket.indices;
    vd.applyToMesh(mesh, false);
    mesh.convertToFlatShadedMesh();
    mesh.disableEdgesRendering();

    const mat = new PBRMaterial(`${name}Mat`, scene);
    mat.wireframe = false;
    mat.albedoColor = Color3.FromHexString(hex);
    mat.roughness = 0.65;
    mat.metallic = 0.0;
    mat.environmentIntensity = 0.4;
    mat.backFaceCulling = false;
    mesh.material = mat;
    mesh.receiveShadows = true;
  };

  buildCurbMesh('trackCurbRed', curbRedBucket, '#d63c2f');
  buildCurbMesh('trackCurbWhite', curbWhiteBucket, '#f0ece6');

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

  // Gramado lateral limpo em estilo low poly unificado com o terreno (#3f6329, roughness = 0.95)
  const gravelMat = new PBRMaterial('gravelMat', scene);
  gravelMat.wireframe = false;
  gravelMat.albedoColor = Color3.FromHexString('#3f6329');
  gravelMat.roughness = 0.95;
  gravelMat.metallic = 0.0;
  gravelMat.environmentIntensity = 0.4;
  gravelMat.backFaceCulling = true;
  gravelMat.zOffset = -1;
  gravelMat.maxSimultaneousLights = 4;
  gravelMesh.material = gravelMat;
  gravelMesh.receiveShadows = true;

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
  vergeMat.albedoColor = Color3.FromHexString('#3f6329');
  vergeMat.roughness = 0.95;
  vergeMat.metallic = 0.0;
  vergeMat.environmentIntensity = 0.4;
  vergeMat.backFaceCulling = true;
  vergeMat.zOffset = -1;
  vergeMat.maxSimultaneousLights = 4;
  vergeMesh.material = vergeMat;
  vergeMesh.receiveShadows = true;

  // Shared high-detail architectural materials
  const concreteMat = new PBRMaterial('concreteMat', scene);
  concreteMat.albedoColor = Color3.FromHexString('#4b5563');
  concreteMat.roughness = 0.78;
  concreteMat.metallic = 0.12;

  const steelMat = new PBRMaterial('steelMat', scene);
  steelMat.albedoColor = Color3.FromHexString('#2a3140');
  steelMat.roughness = 0.38;
  steelMat.metallic = 0.78;

  const yellowSafetyMat = new PBRMaterial('yellowSafetyMat', scene);
  yellowSafetyMat.albedoColor = Color3.FromHexString('#eab308');
  yellowSafetyMat.roughness = 0.42;
  yellowSafetyMat.metallic = 0.15;

  const bridgeAmberMat = new PBRMaterial('bridgeAmberMat', scene);
  bridgeAmberMat.albedoColor = Color3.FromHexString('#ffd79a');
  bridgeAmberMat.emissiveColor = Color3.FromHexString('#ff5500');
  bridgeAmberMat.emissiveIntensity = 2.5;
  bridgeAmberMat.roughness = 0.25;
  bridgeAmberMat.metallic = 0.1;

  const redTrimMat = new PBRMaterial('redTrimMat', scene);
  redTrimMat.albedoColor = Color3.FromHexString('#991b1b');
  redTrimMat.roughness = 0.38;
  redTrimMat.metallic = 0.3;

  const aluminumMat = new PBRMaterial('aluminumMat', scene);
  aluminumMat.albedoColor = Color3.FromHexString('#94a3b8');
  aluminumMat.roughness = 0.32;
  aluminumMat.metallic = 0.76;

  const darkGlassMat = new PBRMaterial('darkGlassMat', scene);
  darkGlassMat.albedoColor = Color3.FromHexString('#0b1120');
  darkGlassMat.roughness = 0.08;
  darkGlassMat.metallic = 0.85;
  darkGlassMat.alpha = 0.88;

  const redBeaconMat = new PBRMaterial('redBeaconMat', scene);
  redBeaconMat.albedoColor = Color3.FromHexString('#fca5a5');
  redBeaconMat.emissiveColor = Color3.FromHexString('#ef4444');
  redBeaconMat.roughness = 0.2;

  // 6. Pit Straight Speed Strips (z = 34m & z = 48m)
  const bumpMat = new PBRMaterial('bumpMat', scene);
  bumpMat.albedoColor = Color3.FromHexString('#333844');
  bumpMat.roughness = 0.65;
  bumpMat.metallic = 0.2;

  const stripeMat = new PBRMaterial('stripeMat', scene);
  stripeMat.albedoColor = Color3.FromHexString('#d99b26');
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
    cableBase.material = steelMat;
    applyThinInstances(cableBase, cableInstances);

    const strutBase = MeshBuilder.CreateBox(
      'bridgeStruts',
      { width: (halfW + 1.25) * 2, height: 0.4, depth: 0.4 },
      scene,
    );
    strutBase.material = steelMat;
    applyThinInstances(strutBase, strutInstances);

    const beaconBase = MeshBuilder.CreateBox('bridgeBeacons', { width: 1.8, height: 0.22, depth: 0.26 }, scene);
    beaconBase.material = bridgeAmberMat;
    applyThinInstances(beaconBase, beaconInstances);

    const archMat = new PBRMaterial('bridgeArchMat', scene);
    archMat.albedoColor = Color3.FromHexString('#b91c1c');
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
        [cableBase, strutBase, archMerged, deckMerged],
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
          m.albedoColor = Color3.FromHexString('#ff2020');
          m.emissiveColor = Color3.FromHexString('#ff1414');
          m.emissiveIntensity = 5.4;
        } else if (phase === 'racing' && isGreen) {
          m.albedoColor = Color3.FromHexString('#22ff66');
          m.emissiveColor = Color3.FromHexString('#10ff60');
          m.emissiveIntensity = 5.6;
        } else if (phase === 'ready') {
          m.albedoColor = Color3.FromHexString('#1e2028');
          m.emissiveColor = Color3.FromHexString('#5c1212');
          m.emissiveIntensity = 0.22;
        } else {
          m.albedoColor = Color3.FromHexString('#16181f');
          m.emissiveColor = Color3.FromHexString('#090b10');
          m.emissiveIntensity = 0.06;
        }
      }

      if (startSigRedMat) {
        if (phase === 'countdown') {
          startSigRedMat.emissiveColor = Color3.FromHexString('#ff1e1e');
          startSigRedMat.emissiveIntensity = 5.0;
        } else if (phase === 'ready') {
          startSigRedMat.emissiveColor = Color3.FromHexString('#b91c1c');
          startSigRedMat.emissiveIntensity = 0.9;
        } else {
          startSigRedMat.emissiveColor = Color3.FromHexString('#2a0b0b');
          startSigRedMat.emissiveIntensity = 0.08;
        }
      }

      if (startSigGreenMat) {
        if (phase === 'racing') {
          startSigGreenMat.emissiveColor = Color3.FromHexString('#14ff66');
          startSigGreenMat.emissiveIntensity = isGreen ? 5.4 : 1.6;
        } else {
          startSigGreenMat.emissiveColor = Color3.FromHexString('#092413');
          startSigGreenMat.emissiveIntensity = 0.08;
        }
      }

      if (startSignalLight && !isSoftwareGl) {
        const nearStart =
          Math.abs(trackedPlayerX) < 90 && Math.abs(trackedPlayerZ - 24) < 110;
        if (phase === 'countdown' && nearStart) {
          startSignalLight.setEnabled(true);
          startSignalLight.diffuse = Color3.FromHexString('#ff2a2a');
          startSignalLight.specular = Color3.FromHexString('#ff3b3b');
          startSignalLight.intensity = 10 + litRedCount * 7.5;
        } else if (phase === 'racing' && isGreen && nearStart) {
          startSignalLight.setEnabled(true);
          startSignalLight.diffuse = Color3.FromHexString('#22ff66');
          startSignalLight.specular = Color3.FromHexString('#4ade80');
          startSignalLight.intensity = 46;
        } else {
          startSignalLight.setEnabled(false);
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
      const towerInterval = nearTower ? 100 : 750;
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

    for (let i = 0; i < sectorScoreboards.length; i++) {
      const sb = sectorScoreboards[i];
      const sbMetaChanged =
        phase !== sb.lastPhase ||
        litRedCount !== sb.lastLitRed ||
        isGreen !== sb.lastGreen ||
        gantryStateBuf.lap !== sb.lastLap ||
        gantryStateBuf.position !== sb.lastPos ||
        gantryStateBuf.raceFinished !== sb.lastFinished;
      if (!lightChanged && !gantryStateBuf.raceFinished && !sbMetaChanged) continue;
      const sdx = trackedPlayerX - sb.x;
      const sdz = trackedPlayerZ - sb.z;
      const nearSector = sdx * sdx + sdz * sdz < 175 * 175;
      const sectorInterval = nearSector ? 160 : 900;
      if (lightChanged || gantryStateBuf.raceFinished || nowMs - sb.lastDrawMs >= sectorInterval) {
        sb.lastPhase = phase;
        sb.lastLitRed = litRedCount;
        sb.lastGreen = isGreen;
        sb.lastLap = gantryStateBuf.lap;
        sb.lastPos = gantryStateBuf.position;
        sb.lastFinished = gantryStateBuf.raceFinished;
        sb.lastDrawMs = nowMs;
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
        const inst = container.instantiateModelsToScene((srcName) => `${name}_${srcName}`, false);
        const root = inst.rootNodes[0] as TransformNode | undefined;
        if (root) {
          root.parent = g;
          root.position.set(0, 0, 0);
          const gantryMeshes: Mesh[] = [];
          for (const m of root.getChildMeshes()) {
            if (
              m.name.includes('Gantry_LEDs') ||
              m.material?.name?.includes('Gantry_LED') ||
              m.name.includes('Gantry_Panel') ||
              m.material?.name?.includes('Gantry_Panel')
            ) {
              m.isVisible = false;
              m.setEnabled(false);
              continue;
            }
            if (m instanceof Mesh) {
              if (m.name.includes('Gantry_DarkSteel') || m.name.includes('Gantry_Steel')) {
                if (m.geometry) {
                  m.geometry.copy(`${name}_${m.name}_uniq`).applyToMesh(m);
                }
                g.computeWorldMatrix(true);
                m.computeWorldMatrix(true);
                const toGantryLocal = m.getWorldMatrix().multiply(Matrix.Invert(g.getWorldMatrix()));
                const positions = m.getVerticesData(VertexBuffer.PositionKind);
                const indices = m.getIndices();
                if (positions && indices && indices.length >= 3) {
                  const v0 = new Vector3();
                  const v1 = new Vector3();
                  const v2 = new Vector3();
                  const filteredIndices: number[] = [];
                  for (let idx = 0; idx + 2 < indices.length; idx += 3) {
                    const i0 = indices[idx];
                    const i1 = indices[idx + 1];
                    const i2 = indices[idx + 2];
                    v0.set(positions[i0 * 3], positions[i0 * 3 + 1], positions[i0 * 3 + 2]);
                    v1.set(positions[i1 * 3], positions[i1 * 3 + 1], positions[i1 * 3 + 2]);
                    v2.set(positions[i2 * 3], positions[i2 * 3 + 1], positions[i2 * 3 + 2]);
                    Vector3.TransformCoordinatesToRef(v0, toGantryLocal, v0);
                    Vector3.TransformCoordinatesToRef(v1, toGantryLocal, v1);
                    Vector3.TransformCoordinatesToRef(v2, toGantryLocal, v2);
                    const cx = (v0.x + v1.x + v2.x) / 3;
                    const cy = (v0.y + v1.y + v2.y) / 3;
                    // On start gantry remove flanking LeftTimer & RightTimer housings; on sector gantries remove all 3 static timer housings
                    const stripTimerBox = isStartFinish
                      ? cy < 6.66 && Math.abs(cx) > 2.48 && Math.abs(cx) < 8.4
                      : cy < 6.66 && Math.abs(cx) < 8.4;
                    if (stripTimerBox) {
                      continue;
                    }
                    filteredIndices.push(i0, i1, i2);
                  }
                  m.setIndices(filteredIndices, null, false);
                  m.refreshBoundingInfo();
                }
              }
              gantryMeshes.push(m);
            }
            m.receiveShadows = true;
            if (m.material && 'maxSimultaneousLights' in m.material) {
              (m.material as any).maxSimultaneousLights = isStartFinish ? 5 : 4;
            }
            if (m.material instanceof PBRMaterial) {
              if (m.name.includes('SigRed')) {
                const cloned = m.material.clone(`${name}_SigRedMat`);
                m.material = cloned;
                if (isStartFinish) {
                  startSigRedMat = cloned;
                } else {
                  cloned.emissiveColor = Color3.FromHexString('#261212');
                  cloned.emissiveIntensity = 0.15;
                }
              } else if (m.name.includes('SigGreen')) {
                const cloned = m.material.clone(`${name}_SigGreenMat`);
                m.material = cloned;
                if (isStartFinish) {
                  startSigGreenMat = cloned;
                } else {
                  cloned.emissiveColor = Color3.FromHexString('#14532d');
                  cloned.emissiveIntensity = 0.8;
                }
              }
            }
          }
          aplicarEstiloLowPoly(gantryMeshes, {
            isCarro: false,
            gerarSombra: true,
            receberSombra: true,
            shadowGenerator: null,
            preserveEmissive: true,
          });
          for (const gm of gantryMeshes) {
            if (gm.material && 'maxSimultaneousLights' in gm.material) {
              (gm.material as any).maxSimultaneousLights = isStartFinish ? 5 : 4;
            }
          }
          const gantryCasters = consolidateGlbMeshesByMaterial(`${name}_glb`, gantryMeshes, worldRoot, {
            receiveShadows: true,
            castShadows: true,
          });
          registerShadowZone(x, z, 90, gantryCasters, false);
          if (isStartFinish) {
            const prevPhase: GantryStartPhase = lastLightPhase || 'ready';
            const prevLit = lastLightLitRed >= 0 ? lastLightLitRed : 0;
            const prevGreen = lastLightIsGreen;
            lastLightPhase = '';
            lastScreenPhase = '';
            applyStartGantryState(prevPhase, prevLit, prevGreen, gantryStateBuf);
          }
          freezeStaticSubtree(g, { freezeMaterials: !isStartFinish, freezeBounds: true });
        }
      })
      .catch((err) => {
        if (!scene.isDisposed) {
          console.error(`Failed to load start_gantry.glb for ${name}:`, err);
        }
      });

    if (isStartFinish) {
      // Top centered race banner inside SponsorFrame (y = 7.45) using upright CreateBox F/B orientation
      const bannerTex = new DynamicTexture(`${name}_bannerTex`, { width: 512, height: 160 }, scene, false);
      bannerTex.anisotropicFilteringLevel = maxAniso;
      drawStartBannerPanel(bannerTex, title, _subtitle, bg);

      const bannerMat = new PBRMaterial(`${name}_bannerMat`, scene);
      bannerMat.albedoTexture = bannerTex;
      bannerMat.emissiveTexture = bannerTex;
      bannerMat.emissiveColor = new Color3(0.55, 0.55, 0.55);
      bannerMat.roughness = 0.42;
      bannerMat.metallic = 0.06;

      const bannerF = MeshBuilder.CreateBox(`${name}_bannerF`, { width: 4.56, height: 1.50, depth: 0.08 }, scene);
      bannerF.parent = g;
      bannerF.position.set(0, 7.45, 0.56);
      bannerF.material = bannerMat;

      const bannerB = MeshBuilder.CreateBox(`${name}_bannerB`, { width: 4.56, height: 1.50, depth: 0.08 }, scene);
      bannerB.parent = g;
      bannerB.position.set(0, 7.45, -0.56);
      bannerB.rotationQuaternion = Quaternion.RotationYawPitchRoll(Math.PI, 0, 0);
      bannerB.material = bannerMat;
      mergeStaticGroup(`${name}_banners`, [bannerF, bannerB], worldRoot, { receiveShadows: false });

      // Single centered digital chronometer panel (MM:SS.cc) replacing the 3 split displays (00 0:00 00)
      startChronoTex = new DynamicTexture(
        `${name}_chronoTex`,
        { width: 512, height: 160 },
        scene,
        false,
      );
      startChronoTex.anisotropicFilteringLevel = maxAniso;
      lastStartChronoStr = '00:00.00';
      drawStartChronoPanel(startChronoTex, '00:00.00');

      const chronoMat = new PBRMaterial(`${name}_chronoMat`, scene);
      chronoMat.albedoTexture = startChronoTex;
      chronoMat.emissiveTexture = startChronoTex;
      chronoMat.emissiveColor = new Color3(0.92, 0.92, 0.92);
      chronoMat.emissiveIntensity = 1.25;
      chronoMat.roughness = 0.34;
      chronoMat.metallic = 0.05;

      const chronoScreenF = MeshBuilder.CreateBox(
        `${name}_chronoF`,
        { width: 4.44, height: 1.42, depth: 0.08 },
        scene,
      );
      chronoScreenF.parent = g;
      chronoScreenF.position.set(0, 5.82, 0.265);
      chronoScreenF.material = chronoMat;

      const chronoScreenB = MeshBuilder.CreateBox(
        `${name}_chronoB`,
        { width: 4.44, height: 1.42, depth: 0.08 },
        scene,
      );
      chronoScreenB.parent = g;
      chronoScreenB.position.set(0, 5.82, -0.265);
      chronoScreenB.rotationQuaternion = Quaternion.RotationYawPitchRoll(Math.PI, 0, 0);
      chronoScreenB.material = chronoMat;
      mergeStaticGroup(`${name}_chronoFB`, [chronoScreenF, chronoScreenB], worldRoot, {
        receiveShadows: false,
      });

      // Mount prominent 5-Pod Motorsport Race Start Light Bridge cleanly below the centered chronometer
      const bridgeHousingMat = new PBRMaterial(`${name}_lightBridgeHousingMat`, scene);
      bridgeHousingMat.albedoColor = Color3.FromHexString('#090d16');
      bridgeHousingMat.roughness = 0.78;
      bridgeHousingMat.metallic = 0.14;
      bridgeHousingMat.backFaceCulling = false;

      const housingParts: Mesh[] = [];
      const lightBarY = 4.34;
      const lightBar = MeshBuilder.CreateBox(
        `${name}_lightBar`,
        { width: 6.1, height: 0.94, depth: 0.38 },
        scene,
      );
      lightBar.parent = g;
      lightBar.position.set(0, lightBarY, -0.56);
      lightBar.material = bridgeHousingMat;
      housingParts.push(lightBar);

      for (const hx of [-1.75, 1.75]) {
        const hanger = MeshBuilder.CreateBox(
          `${name}_lightHanger_${hx}`,
          { width: 0.14, height: 0.28, depth: 0.28 },
          scene,
        );
        hanger.parent = g;
        hanger.position.set(hx, 4.88, -0.4);
        hanger.material = bridgeHousingMat;
        housingParts.push(hanger);
      }

      // Order left-to-right from the starting grid perspective (+X is screen left in RHS)
      const podOffsets = [2.2, 1.1, 0, -1.1, -2.2];
      for (let idx = 0; idx < podOffsets.length; idx++) {
        const px = podOffsets[idx];
        const visor = MeshBuilder.CreateCylinder(
          `${name}_podVisor_${idx}`,
          { diameter: 0.74, height: 0.34, tessellation: 18, cap: Mesh.NO_CAP },
          scene,
        );
        visor.parent = g;
        visor.position.set(px, lightBarY, -0.84);
        visor.rotation.x = Math.PI * 0.5;
        visor.material = bridgeHousingMat;
        housingParts.push(visor);

        const podMat = new PBRMaterial(`${name}_podMat_${idx}`, scene);
        podMat.albedoColor = Color3.FromHexString('#1e2028');
        podMat.emissiveColor = Color3.FromHexString('#5c1212');
        podMat.emissiveIntensity = 0.22;
        podMat.roughness = 0.18;
        podMat.metallic = 0.05;
        startPodMats.push(podMat);

        const lens = MeshBuilder.CreateCylinder(
          `${name}_podLens_${idx}`,
          { diameter: 0.6, height: 0.14, tessellation: 18 },
          scene,
        );
        lens.parent = g;
        lens.position.set(px, lightBarY, -0.79);
        lens.rotation.x = Math.PI * 0.5;
        lens.material = podMat;
      }
      mergeStaticGroup(`${name}_lightBridgeHousing`, housingParts, worldRoot, {
        receiveShadows: false,
      });

      if (!isSoftwareGl) {
        startSignalLight = new PointLight('startSignalLight', new Vector3(0, lightBarY - 0.85, -2.5), scene);
        startSignalLight.parent = g;
        startSignalLight.range = 34;
        startSignalLight.intensity = 0;
        startSignalLight.setEnabled(false);
      }

      applyStartGantryState('ready', 0, false);
    } else {
      // Live functional sector timing & chronometer scoreboards across the circuit
      const sectorTex = new DynamicTexture(`${name}_sectorTex`, { width: 512, height: 160 }, scene, false);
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
      signMat.albedoTexture = sectorTex;
      signMat.emissiveTexture = sectorTex;
      signMat.emissiveColor = new Color3(0.75, 0.75, 0.75);
      signMat.roughness = 0.34;
      signMat.metallic = 0.06;

      const signF = MeshBuilder.CreateBox(`${name}_signF`, { width: 4.56, height: 1.52, depth: 0.08 }, scene);
      signF.parent = g;
      signF.position.set(0, 7.45, 0.58);
      signF.material = signMat;

      const signB = MeshBuilder.CreateBox(`${name}_signB`, { width: 4.56, height: 1.52, depth: 0.08 }, scene);
      signB.parent = g;
      signB.position.set(0, 7.45, -0.58);
      signB.rotationQuaternion = Quaternion.RotationYawPitchRoll(Math.PI, 0, 0);
      signB.material = signMat;
      mergeStaticGroup(`${name}_signFB`, [signF, signB], worldRoot, { receiveShadows: false });
    }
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

  buildGantry('gantryStart', 0, 24, 0, 'CHALLENGER R/T 426', 'LARGADA · CIRCUITO 3.7 KM', '#7f1d1d', true);
  const summitPose = findNearestCurvePose(235, 505);
  buildGantry('gantrySummit', summitPose.x, summitPose.z, summitPose.yaw, 'SERRA DO CANYON', 'SWITCHBACKS · ALTITUDE 720m', '#14532d');
  const southPose = findNearestCurvePose(22, -428);
  buildGantry('gantrySouth', southPose.x, southPose.z, southPose.yaw, 'CURVAS DO SUL', 'TRECHO TÉCNICO · RETORNO', '#7c2d12');

  const northBridgeSample = spine.length > 0 ? spine[spine.length - 1] : null;
  if (northBridgeSample) {
    buildGantry('gantryBridge', northBridgeSample.x, northBridgeSample.z, Math.atan2(northBridgeSample.tanX, northBridgeSample.tanZ), 'PONTE DA BAÍA', 'VIA COSTEIRA SUL', '#1e3a8a');
  }

  // 8b. Checkered Start/Finish Line & Grid Markings
  const checkerMat = new PBRMaterial('checkerMat', scene);
  checkerMat.albedoTexture = createCheckeredLineTexture(scene, maxAniso);
  checkerMat.roughness = 0.58;
  checkerMat.metallic = 0.05;
  checkerMat.backFaceCulling = false;
  checkerMat.zOffset = -3;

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
  gridLineMat.albedoColor = Color3.FromHexString('#e2e8f0');
  gridLineMat.roughness = 0.6;
  gridLineMat.metallic = 0.05;
  gridLineMat.zOffset = -3;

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
      onMeshesReady?: (meshes: AbstractMesh[]) => void;
    },
  ) => {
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
          gerarSombra: true,
          receberSombra: true,
          shadowGenerator: options.shadowGen ?? null,
        });
        options.onMeshesReady?.(result.meshes);

        tempOrigin.computeWorldMatrix(true);
        holder.computeWorldMatrix(true);
        const consolidated = consolidateGlbMeshesByMaterial(prefix, result.meshes, worldRoot, {
          receiveShadows: true,
          castShadows: true,
          shadowGenerator: options.shadowGen ?? null,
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
          m.receiveShadows = true;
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
          m.material.albedoColor = Color3.FromHexString('#c7beb4');
          m.material.roughness = 0.92;
          m.material.metallic = 0.0;
        }
      }
    },
  });

  // Low-poly 3D diamond-lattice debris catch-fence generated via Blender CLI
  loadGrandstandThinPart('gsFence', 'grandstand_fence.glb', {
    localPos: new Vector3(0, 1.07, -5.7),
    localYaw: Math.PI / 2,
    shadowGen: shadowGenerator,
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
  doorMat.albedoColor = Color3.FromHexString('#38bdf8');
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
  towerLedTex = new DynamicTexture('towerLedTex', { width: 512, height: 160 }, scene, false);
  towerLedTex.anisotropicFilteringLevel = maxAniso;
  drawTimingScoreboard(towerLedTex, 'TORRE DE CRONOMETRAGEM', defaultGantryTelemetry, '#38bdf8');
  const towerSignMat = new PBRMaterial('towerSignMat', scene);
  towerSignMat.albedoTexture = towerLedTex;
  towerSignMat.emissiveTexture = towerLedTex;
  towerSignMat.emissiveColor = new Color3(0.75, 0.75, 0.75);
  towerSignMat.roughness = 0.30;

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
  registerShadowZone(9.4, 12, 92, [pitWall], true);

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
          gerarSombra: true,
          receberSombra: true,
          shadowGenerator,
        });
        consolidateGlbMeshesByMaterial('pitWallFence', result.meshes, worldRoot, {
          receiveShadows: true,
          castShadows: true,
          shadowGenerator,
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
            receberSombra: true,
            shadowGenerator,
          });
          consolidateGlbMeshesByMaterial(seg.name, result.meshes, worldRoot, {
            receiveShadows: true,
            castShadows: false,
            shadowGenerator,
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
  const tireMat = new PBRMaterial('tireBarrierMat', scene);
  tireMat.albedoColor = Color3.White();
  tireMat.roughness = 0.86;
  tireMat.metallic = 0.04;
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
  applyThinInstances(tireMesh, tireInstances);
  registerShadowZone(0, 10, 92, [tireMesh], true);
  addBoxCol('tireRowEast', 10.4, 1.5, 9, 1.1, 4, 58);
  addBoxCol('tireRowWestSouth', -9.8, 1.5, -17.0, 1.1, 4, 8);
  addBoxCol('tireRowWestNorth', -9.8, 1.5, 29.0, 1.1, 4, 20);

  // 9. Illuminated 4-Bay Pit Box Complex ("BOX 01 - BOX 04 · HEMI 426 SPEED SHOP")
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
    intLight.diffuse = Color3.FromHexString('#fff0d8');
    intLight.specular = Color3.FromHexString('#ffe0b5');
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
        bulbMesh.material = bridgeAmberMat;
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
        });
      }
      if (poleMesh) {
        destructibleWorld.registerLampTemplates(poleMesh, bulbMesh, lampInstances.length);
        applyThinInstances(poleMesh, lampInstances, true, false);
        freezeStaticSubtree(poleMesh, { freezeMaterials: true, freezeBounds: false });
      }
      if (bulbMesh) {
        applyThinInstances(bulbMesh, lampInstances, true, false);
        freezeStaticSubtree(bulbMesh, { freezeMaterials: true, freezeBounds: false });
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
  while (outcropInstances.length < 110 && oAttempt < 1100) {
    oAttempt++;
    const ba = oAttempt * 2.39996 + 0.7;
    const brad = 48 + ((oAttempt * 71) % 525);
    const bx = 165 + Math.cos(ba) * brad * 1.04;
    const bz = 45 + Math.sin(ba) * brad * 0.98;
    if (bx > -42 && bx < 36 && Math.abs(bz) < 52) continue;
    const by = terrainSurfaceHeightAt(bx, bz);
    if (by < WATER_LEVEL + 0.2) continue;
    if (isRestrictedPropZone(bx, bz, 15.0, 3.0)) continue;
    const bsc = 0.55 + ((oAttempt * 17) % 95) / 100;
    outcropInstances.push({
      pos: new Vector3(bx, by - 0.10 * bsc, bz),
      yaw: oAttempt * 1.3,
      scale: new Vector3(bsc * 1.32, bsc * 1.08, bsc * 1.18),
      color: [0.90 + (oAttempt % 4) * 0.035, 0.90 + (oAttempt % 3) * 0.03, 0.91 + (oAttempt % 5) * 0.02],
    });
    if (distToRoadFast(bx, bz) < 42) {
      addCylCol(`outcropCol_${oAttempt}`, bx, by + 1.2 * bsc, bz, 1.8 * bsc, 2.8 * bsc);
    }
  }
  loadThinInstancedGlb(scene, worldRoot, 'rock_cluster.glb', () => outcropInstances, {
    shadowGenerator,
    castShadows: false,
    receiveShadows: true,
  });

  // 12. ThinInstanced Low-Poly Pine & Broadleaf Forests generated via Blender CLI
  const barkTex = createPineBarkTextures(scene, maxAniso);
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

  loadThinInstancedGlb(
    scene,
    worldRoot,
    'pine_tree.glb',
    (name) => {
      if (name.includes('Trunk')) return pineTrunkInst;
      if (name.includes('Canopy')) return pineCanopyInst;
      return null;
    },
    {
      shadowGenerator: null,
      castShadows: false,
      receiveShadows: false,
    },
  );
  loadThinInstancedGlb(
    scene,
    worldRoot,
    'leafy_tree.glb',
    (name) => {
      if (name.includes('Trunk')) return leafyTrunkInst;
      if (name.includes('Canopy')) return leafyCanopyInst;
      return null;
    },
    {
      shadowGenerator: null,
      castShadows: false,
      receiveShadows: false,
    },
  );

  // 12b. Coastal Fan Palms with Textured Bark & Arched Feathered Fronds
  const palmTrunkMesh = MeshBuilder.CreateCylinder(
    'palmTrunks',
    { diameterTop: 0.26, diameterBottom: 0.54, height: 7.0, tessellation: 8 },
    scene,
  );
  palmTrunkMesh.bakeTransformIntoVertices(Matrix.Translation(0, 2.9, 0));
  const palmTrunkMat = new PBRMaterial('palmTrunkMat', scene);
  palmTrunkMat.albedoTexture = barkTex.albedo;
  palmTrunkMat.bumpTexture = barkTex.bump;
  palmTrunkMat.albedoColor = Color3.FromHexString('#a38b74');
  palmTrunkMat.roughness = 0.9;
  palmTrunkMat.metallic = 0.02;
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
  palmCrownMat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
  palmCrownMat.alphaCutOff = 0.28;
  palmCrownMat.backFaceCulling = false;
  palmCrownMat.roughness = 0.72;
  palmCrownMat.metallic = 0.02;
  palmCrownMesh.material = palmCrownMat;

  const palmTrunkInst: Array<{ pos: Vector3; yaw: number; scale: Vector3 }> = [];
  const palmCrownInst: Array<{ pos: Vector3; yaw: number; scale: Vector3; color: [number, number, number] }> = [];
  let pAttempt = 0;
  while (palmTrunkInst.length < 48 && pAttempt < 600) {
    pAttempt++;
    const px = pAttempt < 6 ? -34 - (pAttempt % 3) * 7 : 365 + ((pAttempt * 41) % 240);
    const pz = pAttempt < 6 ? -65 - pAttempt * 9 : -255 + ((pAttempt * 59) % 235);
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
  applyThinInstances(palmTrunkMesh, palmTrunkInst, true);
  palmCrownMesh.parent = worldRoot;
  palmCrownMesh.receiveShadows = false;
  applyThinInstances(palmCrownMesh, palmCrownInst, true);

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
      const cx = p.x + rxDir * chevOuterSide * (halfW + 5.4);
      const cz = p.z + rzDir * chevOuterSide * (halfW + 5.4);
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

  let firstLandIdx = 0;
  for (let i = 0; i < perimN; i++) {
    if (!perimOnBridge[i] && perimOnBridge[(i - 1 + perimN) % perimN]) {
      firstLandIdx = i;
      break;
    }
  }
  const landIndices: number[] = [];
  for (let step = 0; step < perimN; step++) {
    const idx = (firstLandIdx + step) % perimN;
    if (perimOnBridge[idx]) break;
    landIndices.push(idx);
  }

  const landCount = landIndices.length;
  const centerStepM = totalLen / perimN;
  const baseRunoffOff = halfW + 6.5; // 13.75m from center (~5.4m of gravel + grass runoff beyond curbs)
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

      // Taper smoothly from bridge parapet width (8.25m) out to grass perimeter (13.75m) at bridge ends
      const distToBridge = Math.min(k + 0.5, landCount - 1 - k + 0.5) * centerStepM;
      const bridgeBlend = distToBridge < 26 ? 0.5 * (1 - Math.cos(Math.PI * (distToBridge / 26))) : 1.0;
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

    const totalPolyArc = accumArc;
    const segCount = Math.max(2, Math.round(totalPolyArc / 5.2));
    const samplePolyAtArc = (s: number): PerimNode => {
      const clamped = Math.max(0, Math.min(totalPolyArc, s));
      let lo = 0;
      let hi = landCount - 1;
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
          bodyMesh.material.albedoColor = Color3.FromHexString('#c7beb4');
          bodyMesh.material.roughness = 0.92;
          bodyMesh.material.metallic = 0.0;
        }
        for (const tm of templates) {
          applyThinInstances(tm, guardrailInstances, true);
          freezeStaticSubtree(tm, { freezeMaterials: true, freezeBounds: false });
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
          receberSombra: true,
          shadowGenerator: null,
        });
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
  chevPanelLeftMesh.material = chevLeftMat;
  applyThinInstances(chevPanelLeftMesh, chevronLeftInstances, true, false);
  chevPanelLeftMesh.receiveShadows = true;

  const chevPanelRightMesh = MeshBuilder.CreateBox(
    'chevPanelsRight',
    { width: 1.56, height: 1.16, depth: 0.08 },
    scene,
  );
  chevPanelRightMesh.bakeTransformIntoVertices(Matrix.Translation(0, 2.05, 0));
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

    const bMat = new PBRMaterial(`dMat_${label}_${z}`, scene);
    bMat.albedoTexture = createDistanceBoardTexture(scene, label, maxAniso);
    bMat.roughness = 0.42;
    bMat.metallic = 0.05;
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
  flagPoleMesh.material = aluminumMat;

  const flagBannerMesh = MeshBuilder.CreateBox('flagBanners', { width: 0.04, height: 2.5, depth: 0.78 }, scene);
  flagBannerMesh.bakeTransformIntoVertices(Matrix.Translation(0, 3.85, 0.42));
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
  const bolMat = new PBRMaterial('bolMat', scene);
  bolMat.albedoColor = Color3.FromHexString('#1e293b');
  bolMat.roughness = 0.7;
  bolMat.metallic = 0.1;
  bolMesh.material = bolMat;

  const bolCapMesh = MeshBuilder.CreateCylinder(
    'bollardCaps',
    { diameter: 0.15, height: 0.16, tessellation: 6 },
    scene,
  );
  bolCapMesh.bakeTransformIntoVertices(Matrix.Translation(0, 0.8, 0));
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

  // 15. Streamlined 1970 Art-Deco "HEMI 426 DINER" & Vintage Gas Pumps (-22, z=-78)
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
  dinerMat.albedoColor = Color3.FromHexString('#d8e0e8');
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
  dinerWinMat.albedoColor = Color3.FromHexString('#fef08a');
  dinerWinMat.emissiveColor = Color3.FromHexString('#f59e0b');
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
    'HEMI 426 DINER',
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

  // 16. Serra do Canyon Summit Overlook Timber Deck (x=240, z=526)
  const overlook = new TransformNode('OverlookDeck', scene);
  overlook.parent = worldRoot;
  const overlookY = groundHeightAt(240, 526);
  overlook.position.set(240, overlookY, 526);
  const woodMat = new PBRMaterial('woodMat', scene);
  woodMat.albedoColor = Color3.FromHexString('#5c3a24');
  woodMat.roughness = 0.88;
  woodMat.metallic = 0.02;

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
  whiteMat.albedoColor = Color3.FromHexString('#f1f5f9');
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
  sailMat.albedoColor = Color3.FromHexString('#fef3c7');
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

  // 18. ThinInstanced Low-Poly Rocks/Boulders, Bush Shrubs & Grass Tufts generated via Blender CLI
  const boulderInst: Array<{ pos: Vector3; yaw: number; scale: Vector3; color: [number, number, number] }> = [];
  let bAttempt = 0;
  const maxBoulders = isMobile ? 120 : 180;
  while (boulderInst.length < maxBoulders && bAttempt < 1400) {
    bAttempt++;
    const ang = bAttempt * 2.39996;
    const rad = 28 + ((bAttempt * 67) % 500);
    const bx = 165 + Math.cos(ang) * rad * 1.03;
    const bz = 45 + Math.sin(ang) * rad * 0.96;
    const by = terrainSurfaceHeightAt(bx, bz);
    if (by < WATER_LEVEL + 0.35) continue;
    if (isRestrictedPropZone(bx, bz, 12.6, 2.2)) continue;
    const bs = 0.55 + ((bAttempt * 19) % 120) / 100;
    boulderInst.push({
      pos: new Vector3(bx, by - 0.12 * bs, bz),
      yaw: bAttempt * 0.85,
      scale: new Vector3(bs * 1.15, bs * 0.86, bs),
      color: [0.88 + (bAttempt % 5) * 0.03, 0.89 + (bAttempt % 4) * 0.03, 0.90 + (bAttempt % 6) * 0.025],
    });
    addCylCol(`boulderCol_${bAttempt}`, bx, by + 0.6, bz, 1.05 * bs, 1.6);
  }

  for (let i = 0; i < 42; i++) {
    const t = (i * 0.0238 + 0.03) % 1;
    const p = getCurvePointAt(t);
    const tan = getCurveTangentAt(t);
    const side = i % 2 === 0 ? 1 : -1;
    const distLat = halfW + 5.6 + (i % 3) * 1.6;
    const bx = p.x + -tan.z * side * distLat;
    const bz = p.z + tan.x * side * distLat;
    const by = terrainSurfaceHeightAt(bx, bz);
    if (
      by > WATER_LEVEL + 0.4 &&
      !isBridgeCorridor(bx, bz) &&
      !isRestrictedPropZone(bx, bz, 12.6, 2.2)
    ) {
      const bs = 0.52 + (i % 4) * 0.22;
      boulderInst.push({
        pos: new Vector3(bx, by - 0.12 * bs, bz),
        yaw: i * 0.92,
        scale: new Vector3(bs * 1.25, bs * 0.90, bs * 1.05),
        color: [0.88 + (i % 4) * 0.035, 0.89 + (i % 5) * 0.03, 0.90 + (i % 3) * 0.03],
      });
      addCylCol(`roadsideBoulderCol_${i}`, bx, by + 0.5, bz, 0.95 * bs, 1.4);
    }
  }
  loadThinInstancedGlb(scene, worldRoot, 'rock_boulder.glb', () => boulderInst, {
    shadowGenerator,
    castShadows: false,
    receiveShadows: true,
  });

  const shrubInst: Array<{ pos: Vector3; yaw: number; scale: Vector3; color: [number, number, number] }> = [];
  let sAttempt = 0;
  const maxShrubs = isMobile ? 280 : 480;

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
        color: [0.88 + (sAttempt % 5) * 0.04, 0.92 + (sAttempt % 4) * 0.035, 0.84 + (sAttempt % 3) * 0.04],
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
      color: [0.86 + (sAttempt % 6) * 0.035, 0.90 + (sAttempt % 5) * 0.035, 0.82 + (sAttempt % 4) * 0.04],
    });
  }

  for (let i = 0; i < 140; i++) {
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
        color: [0.88 + (i % 5) * 0.035, 0.92 + (i % 4) * 0.03, 0.84 + (i % 3) * 0.04],
      });
    }
  }
  loadThinInstancedGlb(scene, worldRoot, 'bush_shrub.glb', () => shrubInst, {
    shadowGenerator,
    castShadows: false,
    receiveShadows: true,
  });

  const grassInst: Array<{ pos: Vector3; yaw: number; scale: Vector3; color: [number, number, number] }> = [];
  for (let z = -125; z <= 215; z += 6.4) {
    for (let lx = -14.2; lx >= -32; lx -= 5.8) {
      const jz = z + ((Math.abs(lx) * 7 + z * 3) % 5) - 2.5;
      const jx = lx + ((z * 11) % 4) - 2.0;
      if (isRestrictedPropZone(jx, jz, 11.6, 1.6)) continue;
      const gy = terrainSurfaceHeightAt(jx, jz);
      if (gy > WATER_LEVEL + 0.25) {
        const gs = (0.85 + ((z * 13 + lx * 7) % 35) / 100) * 0.4;
        grassInst.push({
          pos: new Vector3(jx, gy - 0.01, jz),
          yaw: (z * 1.7 + lx) % (Math.PI * 2),
          scale: new Vector3(gs * 1.15, gs, gs * 1.15),
          color: [0.90 + ((z * 3) % 5) * 0.035, 0.95 + ((z * 7) % 4) * 0.03, 0.85 + ((z * 5) % 3) * 0.04],
        });
      }
    }
    if (z < -36 || z > 42) {
      const rx = 13.2 + ((z * 5) % 4) * 1.1;
      const rz = z + ((z * 7) % 3) - 1.5;
      if (isRestrictedPropZone(rx, rz, 11.6, 1.6)) continue;
      const gy = terrainSurfaceHeightAt(rx, rz);
      if (gy > WATER_LEVEL + 0.25) {
        const gs = (0.80 + ((z * 17) % 30) / 100) * 0.4;
        grassInst.push({
          pos: new Vector3(rx, gy - 0.01, rz),
          yaw: z * 1.4,
          scale: new Vector3(gs * 1.15, gs, gs * 1.15),
          color: [0.90 + ((z * 5) % 4) * 0.035, 0.94 + ((z * 3) % 4) * 0.03, 0.86 + ((z * 7) % 3) * 0.035],
        });
      }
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

  const vergeGrassCount = isMobile ? 450 : 900;
  for (let i = 0; i < vergeGrassCount; i++) {
    const t = (i / vergeGrassCount + (i % 7) * 0.0006) % 1;
    const p = getCurvePointAt(t);
    const tan = getCurveTangentAt(t);
    const side = i % 2 === 0 ? 1 : -1;
    const distLat = halfW + curbW + 1.0 + (i % 6) * 0.56;
    const gx = p.x + -tan.z * side * distLat;
    const gz = p.z + tan.x * side * distLat;
    if (isBridgeCorridor(gx, gz)) continue;
    if (isRestrictedPropZone(gx, gz, 9.1, 1.2)) continue;
    const gy = lateralGrassHeightAt(gx, gz, distLat);
    if (gy < WATER_LEVEL + 0.2) continue;
    const gs = (0.78 + ((i * 19) % 55) / 100) * 0.4;
    grassInst.push({
      pos: new Vector3(gx, gy - 0.01, gz),
      yaw: i * 1.7,
      scale: new Vector3(gs * 1.15, gs, gs * 1.15),
      color: [0.88 + (i % 6) * 0.03, 0.93 + (i % 5) * 0.03, 0.84 + (i % 4) * 0.035],
    });
  }

  const meadowCount = isMobile ? 160 : 300;
  for (let m = 0; m < meadowCount; m++) {
    const ang = m * 2.39996 + 1.2;
    const rad = 24 + ((m * 37) % 520);
    const mx = 165 + Math.cos(ang) * rad * 1.02;
    const mz = 45 + Math.sin(ang) * rad * 0.98;
    if (isBridgeCorridor(mx, mz)) continue;
    if (isRestrictedPropZone(mx, mz, 12.0, 1.8)) continue;
    const my = terrainSurfaceHeightAt(mx, mz);
    if (my < WATER_LEVEL + 0.3) continue;
    const ms = (0.82 + ((m * 23) % 55) / 100) * 0.4;
    grassInst.push({
      pos: new Vector3(mx, my - 0.01, mz),
      yaw: m * 1.45,
      scale: new Vector3(ms * 1.2, ms, ms * 1.2),
      color: [0.89 + (m % 5) * 0.03, 0.94 + (m % 4) * 0.03, 0.85 + (m % 3) * 0.04],
    });
  }
  loadThinInstancedGlb(scene, worldRoot, 'grass_tuft.glb', () => grassInst, {
    shadowGenerator,
    castShadows: false,
    receiveShadows: true,
  });

  // Pequenas pedras angulares cinzas (#8c8881) próximas aos tufos de grama
  const pebbleMesh = MeshBuilder.CreateIcoSphere(
    'lowPolyGrassPebbles',
    { radius: 0.5, subdivisions: 1 },
    scene,
  );
  pebbleMesh.convertToFlatShadedMesh();
  pebbleMesh.disableEdgesRendering();
  pebbleMesh.parent = worldRoot;
  pebbleMesh.receiveShadows = true;

  const pebbleMat = new PBRMaterial('lowPolyPebbleMat', scene);
  pebbleMat.wireframe = false;
  pebbleMat.albedoColor = Color3.FromHexString('#8c8881');
  pebbleMat.roughness = 0.92;
  pebbleMat.metallic = 0.0;
  pebbleMat.environmentIntensity = 0.4;
  pebbleMesh.material = pebbleMat;

  const pebbleInst: Array<{ pos: Vector3; yaw: number; scale: Vector3 }> = [];
  const pebbleStride = isMobile ? 3 : 2;
  for (let i = 0; i < grassInst.length; i += pebbleStride) {
    const tuft = grassInst[i];
    const clusterCount = i % 4 === 0 ? 2 : 1;
    for (let k = 0; k < clusterCount; k++) {
      const angle = (i * 2.17 + k * 2.41) % (Math.PI * 2);
      const offsetDist = 0.42 + ((i * 13 + k * 7) % 10) * 0.075;
      const px = tuft.pos.x + Math.cos(angle) * offsetDist;
      const pz = tuft.pos.z + Math.sin(angle) * offsetDist;
      if (isBridgeCorridor(px, pz)) continue;
      if (isRestrictedPropZone(px, pz, 9.0, 1.2)) continue;

      const dRoad = distToRoadFast(px, pz);
      const py =
        dRoad <= halfW + curbW + gravelW + vergeW
          ? lateralGrassHeightAt(px, pz, dRoad)
          : terrainSurfaceHeightAt(px, pz);
      if (py < WATER_LEVEL + 0.2) continue;

      const sx = 0.26 + ((i * 7 + k * 11) % 24) * 0.012;
      const sy = sx * (0.52 + ((i + k) % 4) * 0.07);
      const sz = sx * (0.78 + ((i * 3 + k) % 5) * 0.08);
      pebbleInst.push({
        pos: new Vector3(px, py + sy * 0.16, pz),
        yaw: (i * 1.37 + k * 2.1) % (Math.PI * 2),
        scale: new Vector3(sx, sy, sz),
      });
    }
  }
  applyThinInstances(pebbleMesh, pebbleInst, true);

  // 19. Roadside Delineators (Flexible white highway guide posts with amber reflectors)
  const delinPostMesh = MeshBuilder.CreateCylinder(
    'delinPosts',
    { diameter: 0.08, height: 1.1, tessellation: 6 },
    scene,
  );
  delinPostMesh.bakeTransformIntoVertices(Matrix.Translation(0, 0.55, 0));
  const delinMat = new PBRMaterial('delinMat', scene);
  delinMat.albedoColor = Color3.FromHexString('#e2e8f0');
  delinMat.roughness = 0.45;
  delinMat.metallic = 0.1;
  delinPostMesh.material = delinMat;

  const delinRefMesh = MeshBuilder.CreateCylinder(
    'delinReflectors',
    { diameter: 0.086, height: 0.18, tessellation: 6 },
    scene,
  );
  delinRefMesh.bakeTransformIntoVertices(Matrix.Translation(0, 0.88, 0));
  const delinRefMat = new PBRMaterial('delinRefMat', scene);
  delinRefMat.albedoColor = Color3.FromHexString('#fbbf24');
  delinRefMat.emissiveColor = Color3.FromHexString('#f59e0b');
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
      for (let i = 0; i < pitLights.length; i++) {
        pitLights[i].setEnabled(nearPit);
      }
    }
    if (startSignalLight && startSignalLight.isEnabled()) {
      const nearStart = Math.abs(playerX) < 90 && Math.abs(playerZ - 24) < 110;
      if (!nearStart) {
        startSignalLight.setEnabled(false);
      }
    }
    if (shadowGenerator) {
      for (let i = 0; i < shadowZones.length; i++) {
        const zone = shadowZones[i];
        const dx = playerX - zone.x;
        const dz = playerZ - zone.z;
        const inRange = dx * dx + dz * dz <= zone.radiusSq;
        if (inRange !== zone.active) {
          zone.active = inRange;
          for (let m = 0; m < zone.meshes.length; m++) {
            if (inRange) {
              shadowGenerator.addShadowCaster(zone.meshes[m], false);
            } else {
              shadowGenerator.removeShadowCaster(zone.meshes[m], false);
            }
          }
        }
      }
    }
  };

  freezeStaticSubtree(worldRoot, { freezeMaterials: true, freezeBounds: true });
  freezeStaticSubtree(colliderRoot, { freezeMaterials: false, freezeBounds: true });

  const CELESTIAL_DIST = 2350;
  let lastSkyGradientHour = -999;
  const updateCelestialPositions = (state: DayNightState, camPos: Vector3) => {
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

      if (cloudsResult) {
        cloudsResult.mat.diffuseColor.copyFrom(state.cloudDiffuse);
        cloudsResult.mat.emissiveColor.copyFrom(state.cloudEmissive);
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

      updateCelestialPositions(state, camPos);
    },
    updateCelestialPositions,
  };

  const initialSkyState = createEmptyDayNightState();
  evaluateDayNightState(17.5, initialSkyState);
  skyAtmosphere.update(initialSkyState, new Vector3(0, 2, -5), true);

  return {
    waterTex,
    waterBumpTex,
    skyMat,
    hazeMats,
    skyAtmosphere,
    shadowCasters,
    colliderCount,
    destructibleWorld,
    startGantryLights: {
      setState: applyStartGantryState,
      setChronoTimeMs: setStartChronoTimeMs,
    },
    updateProximityCulling,
  };
}
