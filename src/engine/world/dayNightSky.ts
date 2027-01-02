import {
  Color3,
  DynamicTexture,
  Effect,
  Engine,
  Matrix,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Quaternion,
  RawCubeTexture,
  Scene,
  ShaderMaterial,
  ShadowGenerator,
  StandardMaterial,
  Texture,
  Vector3,
  Vector4,
  VertexBuffer,
  VertexData,
} from '@babylonjs/core';
import { getActiveMapId } from './mapDefs';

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

          const CAR_METALLIC_SCALE = 0.8;

          if (isGlass) {
            if (nome.includes('cabin_glass_smoked')) {
              mat.albedoColor = Color3.FromHexString('#141922').toLinearSpace();
              mat.roughness = 0.10;
              mat.metallic = 0.08;
              mat.alpha = 0.84;
              mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
              mat.backFaceCulling = false;
              mat.needDepthPrePass = false;
              mat.environmentIntensity = 1.65;
              mat.directIntensity = 1.35;
              mat.specularIntensity = 1.65;
              mat.clearCoat.isEnabled = true;
              mat.clearCoat.intensity = 1.0;
              mat.clearCoat.roughness = 0.03;
            } else {
              mat.albedoColor = Color3.FromHexString('#18202c').toLinearSpace();
              mat.roughness = 0.028;
              mat.metallic = 0.10;
              mat.alpha = 0.45;
              mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
              mat.backFaceCulling = true;
              mat.needDepthPrePass = false;
              mat.environmentIntensity = 1.55;
              mat.directIntensity = 1.28;
              mat.specularIntensity = 1.60;
              mat.clearCoat.isEnabled = true;
              mat.clearCoat.intensity = 1.0;
              mat.clearCoat.roughness = 0.02;
            }
          } else if (isGlossBlack) {
            mat.albedoColor = Color3.FromHexString('#191c22').toLinearSpace();
            mat.metallic = 0.36 * CAR_METALLIC_SCALE;
            mat.roughness = 0.13;
            mat.environmentIntensity = 1.15;
            mat.specularIntensity = 1.32;
            mat.directIntensity = 1.25;
            mat.backFaceCulling = false;
            mat.clearCoat.isEnabled = true;
            mat.clearCoat.intensity = 0.85;
            mat.clearCoat.roughness = 0.06;
          } else if (isBumperOrDiffuser) {
            mat.albedoColor = new Color3(0.032, 0.035, 0.042);
            mat.roughness = 0.74;
            mat.metallic = 0.06;
            mat.environmentIntensity = 0.32;
            mat.specularIntensity = 0.32;
            mat.directIntensity = 0.96;
            mat.backFaceCulling = false;
            mat.clearCoat.isEnabled = false;
          } else if (isPaint) {
            if (nome.includes('carpaint_porschesilver')) {
              mat.albedoColor = Color3.FromHexString('#c8d0dc').toLinearSpace();
              mat.metallic = 0.68 * CAR_METALLIC_SCALE;
              mat.roughness = 0.17;
              mat.environmentIntensity = 1.40;
              mat.directIntensity = 1.30;
              mat.specularIntensity = 1.35;
              mat.backFaceCulling = false;
              mat.clearCoat.isEnabled = true;
              mat.clearCoat.intensity = 0.85;
              mat.clearCoat.roughness = 0.055;
              mat.clearCoat.indexOfRefraction = 1.50;
            } else if (nome.includes('carpaint_bajapetrolblue')) {
              mat.albedoColor = Color3.FromHexString('#337ea3').toLinearSpace();
              mat.metallic = 0.44 * CAR_METALLIC_SCALE;
              mat.roughness = 0.24;
              mat.environmentIntensity = 1.20;
              mat.directIntensity = 1.26;
              mat.specularIntensity = 1.25;
              mat.backFaceCulling = false;
              mat.clearCoat.isEnabled = true;
              mat.clearCoat.intensity = 0.65;
              mat.clearCoat.roughness = 0.08;
              mat.clearCoat.indexOfRefraction = 1.50;
            } else if (
              nome.includes('carpaint_performanceblue') ||
              nome.includes('carpaint_sportred') ||
              nome.includes('carpaint_nardogray')
            ) {
              if (nome.includes('carpaint_performanceblue')) {
                mat.albedoColor = Color3.FromHexString('#1d70b8').toLinearSpace();
              }
              mat.metallic = 0.46 * CAR_METALLIC_SCALE;
              mat.roughness = 0.19;
              mat.environmentIntensity = 1.18;
              mat.directIntensity = 1.28;
              mat.specularIntensity = 1.28;
              mat.backFaceCulling = false;
              mat.clearCoat.isEnabled = true;
              mat.clearCoat.intensity = 0.85;
              mat.clearCoat.roughness = 0.065;
              mat.clearCoat.indexOfRefraction = 1.50;
            } else {
              if (nome.includes('carpaint_crimson')) {
                mat.albedoColor = Color3.FromHexString('#b81d18').toLinearSpace();
              }
              mat.metallic = 0.46 * CAR_METALLIC_SCALE;
              mat.roughness = 0.19;
              mat.environmentIntensity = 1.18;
              mat.directIntensity = 1.28;
              mat.specularIntensity = 1.28;
              mat.clearCoat.isEnabled = true;
              mat.clearCoat.intensity = 0.85;
              mat.clearCoat.roughness = 0.065;
              mat.clearCoat.indexOfRefraction = 1.50;
            }
          } else if (isStripe) {
            mat.albedoColor = Color3.FromHexString('#171a20').toLinearSpace();
            mat.roughness = 0.36;
            mat.metallic = 0.22 * CAR_METALLIC_SCALE;
            mat.environmentIntensity = 0.80;
            mat.specularIntensity = 0.85;
            mat.directIntensity = 1.05;
            mat.clearCoat.isEnabled = true;
            mat.clearCoat.intensity = 0.30;
            mat.clearCoat.roughness = 0.24;
          } else if (isTire) {
            mat.albedoColor = new Color3(0.034, 0.037, 0.043);
            mat.roughness = 0.84;
            mat.metallic = 0.0;
            mat.environmentIntensity = 0.24;
            mat.specularIntensity = 0.24;
            mat.directIntensity = 0.95;
            mat.clearCoat.isEnabled = false;
          } else if (isRubberOrInterior) {
            mat.roughness = 0.85;
            mat.metallic = 0.0;
            mat.environmentIntensity = 0.34;
            mat.directIntensity = 1.18;
            mat.backFaceCulling = false;
            mat.clearCoat.isEnabled = false;
          } else if (isMetalHardware) {
            const meta = (
              mat.metadata && typeof mat.metadata === 'object' ? mat.metadata : {}
            ) as Record<string, unknown>;
            if (
              !meta.metallicReduced20 &&
              !mat.isFrozen &&
              typeof mat.metallic === 'number' &&
              mat.metallic > 0
            ) {
              mat.metallic *= CAR_METALLIC_SCALE;
              meta.metallicReduced20 = true;
              mat.metadata = meta;
            }
            mat.environmentIntensity = Math.max(mat.environmentIntensity || 1.0, 1.30);
            mat.directIntensity = Math.max(mat.directIntensity || 1.0, 1.26);
            mat.specularIntensity = Math.max(mat.specularIntensity || 1.0, 1.30);
          } else if (!isLamp) {
            mat.roughness = 0.24;
            mat.metallic = 0.38 * CAR_METALLIC_SCALE;
            mat.environmentIntensity = 0.90;
            mat.directIntensity = 1.22;
            mat.specularIntensity = 1.24;
            mat.clearCoat.isEnabled = false;
          }
        } else {
          if (mat instanceof PBRMaterial && !isGlass) {
            const hasVertexColors =
              typeof (mesh as { isVerticesDataPresent?: (kind: string) => boolean }).isVerticesDataPresent ===
                'function' &&
              (mesh as unknown as Mesh).isVerticesDataPresent('color');
            const isUntexturedVertexColored =
              hasVertexColors && !mat.albedoTexture && !mat.emissiveTexture;
            if (isUntexturedVertexColored) {
              // Foliage/rock meshes with baked vertex colours (Quaternius nature pack): keep the
              // white base so COLOR_0 * instance tint is the albedo, but make the surface matte
              // (no plastic sky sheen) and let vertex colours drive the hue without double tinting.
              (mesh as unknown as Mesh).useVertexColors = true;
              mat.albedoColor = Color3.White();
              mat.roughness = 0.94;
              mat.metallic = 0.0;
              mat.specularIntensity = 0.16;
              mat.environmentIntensity = 0.32;
              mat.directIntensity = 1.0;
              mat.clearCoat.isEnabled = false;
            } else if (nome.includes('jersey_concrete')) {
              mat.albedoColor = Color3.FromHexString('#c7beb4').toLinearSpace();
              mat.roughness = 0.92;
            } else {
              mat.roughness = 0.88;
            }
            mat.metallic = 0.0;
            mat.environmentIntensity = isUntexturedVertexColored ? 0.32 : 0.4; // Evita reflexos lavados do ambiente padrão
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
          mat.emissiveColor = Color3.FromHexString(isTaillight ? '#ff2a00' : '#ff6b14').toLinearSpace();
          if (mat instanceof PBRMaterial) {
            mat.emissiveIntensity = isTaillight ? 1.4 : 1.7;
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

const KF_COLOR_KEYS = [
  'clearColor',
  'fogColor',
  'hemiDiffuse',
  'hemiGround',
  'keyDiffuse',
  'keySpecular',
  'skyTop',
  'skyUpper',
  'skyMid',
  'skyHorizon',
  'skyBelow',
  'cloudDiffuse',
  'cloudEmissive',
  'mistBase',
  'mistSun',
] as const;
const KF_SCALAR_KEYS = [
  'fogDensity',
  'envIntensity',
  'hemiIntensity',
  'keyIntensity',
  'mistAlphaScale',
] as const;
const KF_COLOR_COMPONENT_COUNT = KF_COLOR_KEYS.length * 3;
const KF_CHANNEL_COUNT = KF_COLOR_COMPONENT_COUNT + KF_SCALAR_KEYS.length;

function readKeyframeChannel(kf: DayNightKeyframeData, channel: number): number {
  if (channel < KF_COLOR_COMPONENT_COUNT) {
    const colorKey = KF_COLOR_KEYS[(channel / 3) | 0];
    const col = (kf as unknown as Record<string, Color3>)[colorKey];
    const component = channel % 3;
    return component === 0 ? col.r : component === 1 ? col.g : col.b;
  }
  const scalarKey = KF_SCALAR_KEYS[channel - KF_COLOR_COMPONENT_COUNT];
  return (kf as unknown as Record<string, number>)[scalarKey];
}

function writeStateChannel(state: DayNightState, channel: number, value: number): void {
  if (channel < KF_COLOR_COMPONENT_COUNT) {
    const colorKey = KF_COLOR_KEYS[(channel / 3) | 0];
    const col = (state as unknown as Record<string, Color3>)[colorKey];
    const v = value < 0 ? 0 : value > 1 ? 1 : value;
    const component = channel % 3;
    if (component === 0) col.r = v;
    else if (component === 1) col.g = v;
    else col.b = v;
    return;
  }
  const scalarKey = KF_SCALAR_KEYS[channel - KF_COLOR_COMPONENT_COUNT];
  (state as unknown as Record<string, number>)[scalarKey] = Math.max(0, value);
}

// Each hour of the day is authored as its own palette: every stop below is a deliberate
// art direction for that phase (not one gradient stretched across the day).
// Order matters (hours ascending); the array wraps cyclically at 24h -> 0h.
const DAY_NIGHT_KEYFRAMES: readonly DayNightKeyframeData[] = [
  {
    // 00:00 — Madrugada limpa: azul-marinho neutro com luar legível (sem roxo)
    hour: 0.0,
    clearColor: Color3.FromHexString('#121a28'),
    fogColor: Color3.FromHexString('#131d2d'),
    fogDensity: 0.00095,
    envIntensity: 0.145,
    hemiDiffuse: Color3.FromHexString('#445978'),
    hemiGround: Color3.FromHexString('#1b2230'),
    hemiIntensity: 0.40,
    keyDiffuse: Color3.FromHexString('#6d83a8'),
    keySpecular: Color3.FromHexString('#9ab0d4'),
    keyIntensity: 0.72,
    skyTop: Color3.FromHexString('#09101f'),
    skyUpper: Color3.FromHexString('#0e1930'),
    skyMid: Color3.FromHexString('#162642'),
    skyHorizon: Color3.FromHexString('#223552'),
    skyBelow: Color3.FromHexString('#111a2b'),
    cloudDiffuse: Color3.FromHexString('#2c3a50'),
    cloudEmissive: Color3.FromHexString('#121926'),
    mistBase: Color3.FromHexString('#162338'),
    mistSun: Color3.FromHexString('#263854'),
    mistAlphaScale: 0.42,
  },
  {
    // 02:12 — Madrugada alta: ar limpo e luar discreto
    hour: 2.2,
    clearColor: Color3.FromHexString('#141d2d'),
    fogColor: Color3.FromHexString('#152031'),
    fogDensity: 0.00092,
    envIntensity: 0.155,
    hemiDiffuse: Color3.FromHexString('#485e7f'),
    hemiGround: Color3.FromHexString('#1d2433'),
    hemiIntensity: 0.42,
    keyDiffuse: Color3.FromHexString('#7389ae'),
    keySpecular: Color3.FromHexString('#a0b6d9'),
    keyIntensity: 0.76,
    skyTop: Color3.FromHexString('#0a1224'),
    skyUpper: Color3.FromHexString('#101c34'),
    skyMid: Color3.FromHexString('#192a48'),
    skyHorizon: Color3.FromHexString('#263a59'),
    skyBelow: Color3.FromHexString('#131d30'),
    cloudDiffuse: Color3.FromHexString('#304057'),
    cloudEmissive: Color3.FromHexString('#141c2b'),
    mistBase: Color3.FromHexString('#19273e'),
    mistSun: Color3.FromHexString('#293d5b'),
    mistAlphaScale: 0.44,
  },
  {
    // 04:21 — Pré-alvorada: azul-ardósia limpo no horizonte, estrelas ainda visíveis
    hour: 4.35,
    clearColor: Color3.FromHexString('#1f2c42'),
    fogColor: Color3.FromHexString('#212f46'),
    fogDensity: 0.00105,
    envIntensity: 0.185,
    hemiDiffuse: Color3.FromHexString('#566d91'),
    hemiGround: Color3.FromHexString('#232936'),
    hemiIntensity: 0.46,
    keyDiffuse: Color3.FromHexString('#7b8fae'),
    keySpecular: Color3.FromHexString('#a4b6cf'),
    keyIntensity: 0.84,
    skyTop: Color3.FromHexString('#0d1629'),
    skyUpper: Color3.FromHexString('#142440'),
    skyMid: Color3.FromHexString('#263a5c'),
    skyHorizon: Color3.FromHexString('#4a5b75'),
    skyBelow: Color3.FromHexString('#1e2a3f'),
    cloudDiffuse: Color3.FromHexString('#425169'),
    cloudEmissive: Color3.FromHexString('#1d2536'),
    mistBase: Color3.FromHexString('#2c3b54'),
    mistSun: Color3.FromHexString('#4c5970'),
    mistAlphaScale: 0.62,
  },
  {
    // 05:21 — Alvorada: azul-claro frio no alto e faixa pêssego suave refletida na atmosfera
    hour: 5.35,
    clearColor: Color3.FromHexString('#9aa5b5'),
    fogColor: Color3.FromHexString('#a9a7b0'),
    fogDensity: 0.00125,
    envIntensity: 0.24,
    hemiDiffuse: Color3.FromHexString('#8b9db8'),
    hemiGround: Color3.FromHexString('#424344'),
    hemiIntensity: 0.54,
    keyDiffuse: Color3.FromHexString('#ebbaa2'),
    keySpecular: Color3.FromHexString('#f7d8c6'),
    keyIntensity: 1.16,
    skyTop: Color3.FromHexString('#233a61'),
    skyUpper: Color3.FromHexString('#3d5a87'),
    skyMid: Color3.FromHexString('#8a98b0'),
    skyHorizon: Color3.FromHexString('#e8c2a8'),
    skyBelow: Color3.FromHexString('#98a2b0'),
    cloudDiffuse: Color3.FromHexString('#ebd9cc'),
    cloudEmissive: Color3.FromHexString('#626d80'),
    mistBase: Color3.FromHexString('#989fae'),
    mistSun: Color3.FromHexString('#dec4b4'),
    mistAlphaScale: 0.96,
  },
  {
    // 06:06 — Nascer do sol: dourado suave refletido no ar sob céu azul-ardósia natural
    hour: 6.1,
    clearColor: Color3.FromHexString('#c9b29f'),
    fogColor: Color3.FromHexString('#c2bdba'),
    fogDensity: 0.00105,
    envIntensity: 0.29,
    hemiDiffuse: Color3.FromHexString('#96a9c4'),
    hemiGround: Color3.FromHexString('#4a4742'),
    hemiIntensity: 0.61,
    keyDiffuse: Color3.FromHexString('#f5c090'),
    keySpecular: Color3.FromHexString('#ffdeb8'),
    keyIntensity: 1.56,
    skyTop: Color3.FromHexString('#29497d'),
    skyUpper: Color3.FromHexString('#4b70a3'),
    skyMid: Color3.FromHexString('#9ea8b8'),
    skyHorizon: Color3.FromHexString('#f0c596'),
    skyBelow: Color3.FromHexString('#c7af9a'),
    cloudDiffuse: Color3.FromHexString('#f5e1c9'),
    cloudEmissive: Color3.FromHexString('#7a7572'),
    mistBase: Color3.FromHexString('#b3b9c4'),
    mistSun: Color3.FromHexString('#ebd0b5'),
    mistAlphaScale: 0.86,
  },
  {
    // 07:12 — Manhã cedo: azul limpo, sol dourado suave, neblina leve
    hour: 7.2,
    clearColor: Color3.FromHexString('#9dbad6'),
    fogColor: Color3.FromHexString('#adc4d9'),
    fogDensity: 0.00084,
    envIntensity: 0.34,
    hemiDiffuse: Color3.FromHexString('#a2b7cf'),
    hemiGround: Color3.FromHexString('#4e4b45'),
    hemiIntensity: 0.65,
    keyDiffuse: Color3.FromHexString('#fce7c7'),
    keySpecular: Color3.FromHexString('#fff0d8'),
    keyIntensity: 1.88,
    skyTop: Color3.FromHexString('#2b5ca3'),
    skyUpper: Color3.FromHexString('#4d80c4'),
    skyMid: Color3.FromHexString('#83add9'),
    skyHorizon: Color3.FromHexString('#d0dce6'),
    skyBelow: Color3.FromHexString('#a6b9cb'),
    cloudDiffuse: Color3.FromHexString('#f2f0ec'),
    cloudEmissive: Color3.FromHexString('#8b9db0'),
    mistBase: Color3.FromHexString('#afc3d6'),
    mistSun: Color3.FromHexString('#cbd9e6'),
    mistAlphaScale: 0.68,
  },
  {
    // 09:00 — Manhã: azul natural, luz neutra clara, nuvens brancas
    hour: 9.0,
    clearColor: Color3.FromHexString('#94b8db'),
    fogColor: Color3.FromHexString('#a5c2dc'),
    fogDensity: 0.00066,
    envIntensity: 0.365,
    hemiDiffuse: Color3.FromHexString('#9eb8d4'),
    hemiGround: Color3.FromHexString('#504e48'),
    hemiIntensity: 0.67,
    keyDiffuse: Color3.FromHexString('#fff2de'),
    keySpecular: Color3.FromHexString('#fff7ea'),
    keyIntensity: 2.00,
    skyTop: Color3.FromHexString('#24569e'),
    skyUpper: Color3.FromHexString('#4178c2'),
    skyMid: Color3.FromHexString('#74a5db'),
    skyHorizon: Color3.FromHexString('#bfd4e8'),
    skyBelow: Color3.FromHexString('#91adc7'),
    cloudDiffuse: Color3.FromHexString('#f4f6f8'),
    cloudEmissive: Color3.FromHexString('#8fa2b5'),
    mistBase: Color3.FromHexString('#9fb8d1'),
    mistSun: Color3.FromHexString('#d3e0ed'),
    mistAlphaScale: 0.50,
  },
  {
    // 10:48 — Manhã tardia: luz solar equilibrada, céu azul claro natural
    hour: 10.8,
    clearColor: Color3.FromHexString('#8fb6dc'),
    fogColor: Color3.FromHexString('#a0c0dc'),
    fogDensity: 0.00056,
    envIntensity: 0.375,
    hemiDiffuse: Color3.FromHexString('#9eb9d6'),
    hemiGround: Color3.FromHexString('#52504a'),
    hemiIntensity: 0.68,
    keyDiffuse: Color3.FromHexString('#fff6e8'),
    keySpecular: Color3.FromHexString('#fffaf2'),
    keyIntensity: 2.05,
    skyTop: Color3.FromHexString('#21529a'),
    skyUpper: Color3.FromHexString('#3b73bf'),
    skyMid: Color3.FromHexString('#6b9fda'),
    skyHorizon: Color3.FromHexString('#b5cde4'),
    skyBelow: Color3.FromHexString('#8aa8c4'),
    cloudDiffuse: Color3.FromHexString('#f5f7fa'),
    cloudEmissive: Color3.FromHexString('#8da0b3'),
    mistBase: Color3.FromHexString('#96b2ce'),
    mistSun: Color3.FromHexString('#cadbe9'),
    mistAlphaScale: 0.42,
  },
  {
    // 12:30 — Meio-dia: balanço de branco neutro, contraste natural, sem áreas lavadas
    hour: 12.5,
    clearColor: Color3.FromHexString('#8cb4db'),
    fogColor: Color3.FromHexString('#9ebed9'),
    fogDensity: 0.00048,
    envIntensity: 0.38,
    hemiDiffuse: Color3.FromHexString('#9eb8d6'),
    hemiGround: Color3.FromHexString('#56534d'),
    hemiIntensity: 0.69,
    keyDiffuse: Color3.FromHexString('#fff8ee'),
    keySpecular: Color3.FromHexString('#fffdf8'),
    keyIntensity: 2.08,
    skyTop: Color3.FromHexString('#1e4f96'),
    skyUpper: Color3.FromHexString('#366ebd'),
    skyMid: Color3.FromHexString('#649ad6'),
    skyHorizon: Color3.FromHexString('#b0cae3'),
    skyBelow: Color3.FromHexString('#86a5c2'),
    cloudDiffuse: Color3.FromHexString('#f7f8fa'),
    cloudEmissive: Color3.FromHexString('#8b9eb2'),
    mistBase: Color3.FromHexString('#92b0cc'),
    mistSun: Color3.FromHexString('#c6d7e6'),
    mistAlphaScale: 0.36,
  },
  {
    // 14:18 — Início da tarde: azul limpo levemente aquecido
    hour: 14.3,
    clearColor: Color3.FromHexString('#98b8d6'),
    fogColor: Color3.FromHexString('#aac0d4'),
    fogDensity: 0.00054,
    envIntensity: 0.37,
    hemiDiffuse: Color3.FromHexString('#a3b8cf'),
    hemiGround: Color3.FromHexString('#524e47'),
    hemiIntensity: 0.68,
    keyDiffuse: Color3.FromHexString('#fff0d9'),
    keySpecular: Color3.FromHexString('#fff5e6'),
    keyIntensity: 2.08,
    skyTop: Color3.FromHexString('#235194'),
    skyUpper: Color3.FromHexString('#3e72b8'),
    skyMid: Color3.FromHexString('#76a2d4'),
    skyHorizon: Color3.FromHexString('#c8d3de'),
    skyBelow: Color3.FromHexString('#97acc0'),
    cloudDiffuse: Color3.FromHexString('#f5f2eb'),
    cloudEmissive: Color3.FromHexString('#919eab'),
    mistBase: Color3.FromHexString('#a6b6c6'),
    mistSun: Color3.FromHexString('#c8d5e2'),
    mistAlphaScale: 0.46,
  },
  {
    // 15:54 — Tarde: luz âmbar delicada com céu azul natural
    hour: 15.9,
    clearColor: Color3.FromHexString('#adb8c7'),
    fogColor: Color3.FromHexString('#adc0d2'),
    fogDensity: 0.00064,
    envIntensity: 0.355,
    hemiDiffuse: Color3.FromHexString('#a4b1c2'),
    hemiGround: Color3.FromHexString('#4d483f'),
    hemiIntensity: 0.67,
    keyDiffuse: Color3.FromHexString('#fce0b6'),
    keySpecular: Color3.FromHexString('#ffebc9'),
    keyIntensity: 2.10,
    skyTop: Color3.FromHexString('#264c85'),
    skyUpper: Color3.FromHexString('#446ea8'),
    skyMid: Color3.FromHexString('#87a2c4'),
    skyHorizon: Color3.FromHexString('#dfd0b8'),
    skyBelow: Color3.FromHexString('#b0a89b'),
    cloudDiffuse: Color3.FromHexString('#f5e8d3'),
    cloudEmissive: Color3.FromHexString('#968f86'),
    mistBase: Color3.FromHexString('#a8b8c8'),
    mistSun: Color3.FromHexString('#c5d4e2'),
    mistAlphaScale: 0.56,
  },
  {
    // 16:54 — Golden hour suave: zênite azul-ardósia e horizonte dourado natural (sem roxo)
    hour: 16.9,
    clearColor: Color3.FromHexString('#c4ab92'),
    fogColor: Color3.FromHexString('#b8bec6'),
    fogDensity: 0.00076,
    envIntensity: 0.335,
    hemiDiffuse: Color3.FromHexString('#96a5ba'),
    hemiGround: Color3.FromHexString('#44413c'),
    hemiIntensity: 0.665,
    keyDiffuse: Color3.FromHexString('#f7cb94'),
    keySpecular: Color3.FromHexString('#ffe0b5'),
    keyIntensity: 2.16,
    skyTop: Color3.FromHexString('#28426e'),
    skyUpper: Color3.FromHexString('#43618f'),
    skyMid: Color3.FromHexString('#9e9a9c'),
    skyHorizon: Color3.FromHexString('#e8c499'),
    skyBelow: Color3.FromHexString('#c2aa92'),
    cloudDiffuse: Color3.FromHexString('#f2dcc2'),
    cloudEmissive: Color3.FromHexString('#7f7775'),
    mistBase: Color3.FromHexString('#aeb6c2'),
    mistSun: Color3.FromHexString('#e2d1be'),
    mistAlphaScale: 0.68,
  },
  {
    // 17:30 — Golden hour (padrão inicial): azul natural no alto, leve reflexo dourado no ar e horizonte
    hour: 17.5,
    clearColor: new Color3(0.76, 0.62, 0.50),
    fogColor: Color3.FromHexString('#b8b8c0'),
    fogDensity: 0.00088,
    envIntensity: 0.32,
    hemiDiffuse: Color3.FromHexString('#8b9eb8'),
    hemiGround: Color3.FromHexString('#3e3d3a'),
    hemiIntensity: 0.66,
    keyDiffuse: Color3.FromHexString('#f5be82'),
    keySpecular: Color3.FromHexString('#ffe0b5'),
    keyIntensity: 2.15,
    skyTop: Color3.FromHexString('#283d5f'),
    skyUpper: Color3.FromHexString('#3e5880'),
    skyMid: Color3.FromHexString('#a88878'),
    skyHorizon: Color3.FromHexString('#e8be92'),
    skyBelow: Color3.FromHexString('#c2a086'),
    cloudDiffuse: Color3.FromHexString('#f0d8be'),
    cloudEmissive: Color3.FromHexString('#6e686b'),
    mistBase: Color3.FromHexString('#a8aeb9'),
    mistSun: Color3.FromHexString('#e6c6a8'),
    mistAlphaScale: 0.78,
  },
  {
    // 18:12 — Pôr do sol: azul-aço profundo acima, faixa âmbar suave refletida na névoa distante
    hour: 18.2,
    clearColor: Color3.FromHexString('#a67e6a'),
    fogColor: Color3.FromHexString('#98939e'),
    fogDensity: 0.00095,
    envIntensity: 0.275,
    hemiDiffuse: Color3.FromHexString('#6f82a3'),
    hemiGround: Color3.FromHexString('#313236'),
    hemiIntensity: 0.56,
    keyDiffuse: Color3.FromHexString('#e69362'),
    keySpecular: Color3.FromHexString('#f5b88c'),
    keyIntensity: 1.62,
    skyTop: Color3.FromHexString('#1f3052'),
    skyUpper: Color3.FromHexString('#32456b'),
    skyMid: Color3.FromHexString('#9c6b62'),
    skyHorizon: Color3.FromHexString('#e89a68'),
    skyBelow: Color3.FromHexString('#a37d6b'),
    cloudDiffuse: Color3.FromHexString('#e8b28e'),
    cloudEmissive: Color3.FromHexString('#594c52'),
    mistBase: Color3.FromHexString('#8b8d9f'),
    mistSun: Color3.FromHexString('#deb092'),
    mistAlphaScale: 0.78,
  },
  {
    // 18:51 — Crepúsculo: marinho limpo com resto de luz âmbar suave no horizonte
    hour: 18.85,
    clearColor: Color3.FromHexString('#5a5a70'),
    fogColor: Color3.FromHexString('#6e6370'),
    fogDensity: 0.0010,
    envIntensity: 0.225,
    hemiDiffuse: Color3.FromHexString('#596c8e'),
    hemiGround: Color3.FromHexString('#242934'),
    hemiIntensity: 0.49,
    keyDiffuse: Color3.FromHexString('#b88570'),
    keySpecular: Color3.FromHexString('#d6ad98'),
    keyIntensity: 1.08,
    skyTop: Color3.FromHexString('#121e38'),
    skyUpper: Color3.FromHexString('#1f3052'),
    skyMid: Color3.FromHexString('#5c566e'),
    skyHorizon: Color3.FromHexString('#c4866b'),
    skyBelow: Color3.FromHexString('#5d5c70'),
    cloudDiffuse: Color3.FromHexString('#b89488'),
    cloudEmissive: Color3.FromHexString('#363847'),
    mistBase: Color3.FromHexString('#63667a'),
    mistSun: Color3.FromHexString('#ab8880'),
    mistAlphaScale: 0.68,
  },
  {
    // 19:33 — Hora azul: azul crepuscular limpo e nítido
    hour: 19.55,
    clearColor: Color3.FromHexString('#26344d'),
    fogColor: Color3.FromHexString('#27364f'),
    fogDensity: 0.00098,
    envIntensity: 0.185,
    hemiDiffuse: Color3.FromHexString('#4a5f84'),
    hemiGround: Color3.FromHexString('#1e2533'),
    hemiIntensity: 0.44,
    keyDiffuse: Color3.FromHexString('#7a8eb0'),
    keySpecular: Color3.FromHexString('#a2b5d1'),
    keyIntensity: 0.84,
    skyTop: Color3.FromHexString('#0b152b'),
    skyUpper: Color3.FromHexString('#142544'),
    skyMid: Color3.FromHexString('#2b4066'),
    skyHorizon: Color3.FromHexString('#4c607d'),
    skyBelow: Color3.FromHexString('#25334a'),
    cloudDiffuse: Color3.FromHexString('#465770'),
    cloudEmissive: Color3.FromHexString('#1d283b'),
    mistBase: Color3.FromHexString('#2d3e59'),
    mistSun: Color3.FromHexString('#50617a'),
    mistAlphaScale: 0.54,
  },
  {
    // 20:24 — Noite: azul-ardósia com luar suave e boa visibilidade
    hour: 20.4,
    clearColor: Color3.FromHexString('#172236'),
    fogColor: Color3.FromHexString('#182438'),
    fogDensity: 0.00095,
    envIntensity: 0.165,
    hemiDiffuse: Color3.FromHexString('#4a6082'),
    hemiGround: Color3.FromHexString('#1d2534'),
    hemiIntensity: 0.42,
    keyDiffuse: Color3.FromHexString('#748ab0'),
    keySpecular: Color3.FromHexString('#a0b6d6'),
    keyIntensity: 0.78,
    skyTop: Color3.FromHexString('#0a1224'),
    skyUpper: Color3.FromHexString('#111f38'),
    skyMid: Color3.FromHexString('#1b2e4d'),
    skyHorizon: Color3.FromHexString('#293f61'),
    skyBelow: Color3.FromHexString('#162236'),
    cloudDiffuse: Color3.FromHexString('#34455e'),
    cloudEmissive: Color3.FromHexString('#162030'),
    mistBase: Color3.FromHexString('#1c2b44'),
    mistSun: Color3.FromHexString('#2f4463'),
    mistAlphaScale: 0.48,
  },
  {
    // 22:00 — Noite alta: céu estrelado limpo com contraste equilibrado
    hour: 22.0,
    clearColor: Color3.FromHexString('#141d2e'),
    fogColor: Color3.FromHexString('#141f31'),
    fogDensity: 0.00094,
    envIntensity: 0.155,
    hemiDiffuse: Color3.FromHexString('#465c7e'),
    hemiGround: Color3.FromHexString('#1c2432'),
    hemiIntensity: 0.41,
    keyDiffuse: Color3.FromHexString('#7086ab'),
    keySpecular: Color3.FromHexString('#9db3d4'),
    keyIntensity: 0.75,
    skyTop: Color3.FromHexString('#091121'),
    skyUpper: Color3.FromHexString('#0f1b33'),
    skyMid: Color3.FromHexString('#182946'),
    skyHorizon: Color3.FromHexString('#243857'),
    skyBelow: Color3.FromHexString('#131d2e'),
    cloudDiffuse: Color3.FromHexString('#2f3f57'),
    cloudEmissive: Color3.FromHexString('#131c2b'),
    mistBase: Color3.FromHexString('#18263d'),
    mistSun: Color3.FromHexString('#293d5b'),
    mistAlphaScale: 0.44,
  },
  {
    // 23:12 — Rumo à madrugada: fecha o ciclo de volta a 00:00
    hour: 23.2,
    clearColor: Color3.FromHexString('#121a28'),
    fogColor: Color3.FromHexString('#131d2d'),
    fogDensity: 0.00095,
    envIntensity: 0.148,
    hemiDiffuse: Color3.FromHexString('#445978'),
    hemiGround: Color3.FromHexString('#1b2230'),
    hemiIntensity: 0.40,
    keyDiffuse: Color3.FromHexString('#6e84a9'),
    keySpecular: Color3.FromHexString('#9bb1d4'),
    keyIntensity: 0.73,
    skyTop: Color3.FromHexString('#09101f'),
    skyUpper: Color3.FromHexString('#0e1930'),
    skyMid: Color3.FromHexString('#162642'),
    skyHorizon: Color3.FromHexString('#223552'),
    skyBelow: Color3.FromHexString('#111a2b'),
    cloudDiffuse: Color3.FromHexString('#2d3b51'),
    cloudEmissive: Color3.FromHexString('#121926'),
    mistBase: Color3.FromHexString('#162338'),
    mistSun: Color3.FromHexString('#263854'),
    mistAlphaScale: 0.42,
  },
];

interface CompiledDayNightKeyframe {
  hour: number;
  values: Float64Array;
  tangents: Float64Array;
}

// Compile all channels into typed arrays with cyclic Fritsch-Carlson monotone-cubic tangents
// (C1 smooth through every keyframe and through the 24h -> 0h seam, never overshooting colours).
const COMPILED_KEYFRAMES: readonly CompiledDayNightKeyframe[] = (() => {
  const count = DAY_NIGHT_KEYFRAMES.length;
  const compiled: CompiledDayNightKeyframe[] = DAY_NIGHT_KEYFRAMES.map((kf) => ({
    hour: kf.hour,
    values: new Float64Array(KF_CHANNEL_COUNT),
    tangents: new Float64Array(KF_CHANNEL_COUNT),
  }));
  for (let j = 0; j < count; j++) {
    for (let c = 0; c < KF_CHANNEL_COUNT; c++) {
      compiled[j].values[c] = readKeyframeChannel(DAY_NIGHT_KEYFRAMES[j], c);
    }
  }
  for (let j = 0; j < count; j++) {
    const cur = compiled[j];
    const prev = compiled[(j - 1 + count) % count];
    const next = compiled[(j + 1) % count];
    const prevHour = j === 0 ? prev.hour - 24 : prev.hour;
    const nextHour = j === count - 1 ? next.hour + 24 : next.hour;
    const hPrev = Math.max(1e-4, cur.hour - prevHour);
    const hNext = Math.max(1e-4, nextHour - cur.hour);
    for (let c = 0; c < KF_CHANNEL_COUNT; c++) {
      const dPrev = (cur.values[c] - prev.values[c]) / hPrev;
      const dNext = (next.values[c] - cur.values[c]) / hNext;
      let m = 0;
      if (dPrev * dNext > 0) {
        const w1 = 2 * hNext + hPrev;
        const w2 = hNext + 2 * hPrev;
        m = (w1 + w2) / (w1 / dPrev + w2 / dNext);
      }
      cur.tangents[c] = m;
    }
  }
  return compiled;
})();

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

export function computeNightFactor(timeOfDay: number): number {
  const h = ((timeOfDay % 24) + 24) % 24;
  // Full night from late twilight (19:33) until first light (05:15); headlights follow this.
  if (h >= 19.55 || h <= 5.25) return 1.0;
  if (h >= 6.6 && h <= 18.15) return 0.0;
  if (h > 18.15 && h < 19.55) {
    return smoothstep01((h - 18.15) / 1.4);
  }
  return 1.0 - smoothstep01((h - 5.25) / 1.35);
}

export function createEmptyDayNightState(): DayNightState {
  return {
    timeOfDay: 17.5,
    nightFactor: 0,
    sunDir: new Vector3(0.7, 0.13, -0.7),
    moonDir: new Vector3(-0.7, -0.13, 0.7),
    lightDir: new Vector3(-0.7, -0.2, 0.7),
    lightOffset: new Vector3(70, 21, -70),
    clearColor: new Color3(0.76, 0.62, 0.50),
    fogColor: Color3.FromHexString('#b8b8c0'),
    fogDensity: 0.00088,
    envIntensity: 0.32,
    hemiDiffuse: Color3.FromHexString('#8b9eb8'),
    hemiGround: Color3.FromHexString('#3e3d3a'),
    hemiIntensity: 0.66,
    keyDiffuse: Color3.FromHexString('#f5be82'),
    keySpecular: Color3.FromHexString('#ffe0b5'),
    keyIntensity: 2.15,
    skyTop: Color3.FromHexString('#283d5f'),
    skyUpper: Color3.FromHexString('#3e5880'),
    skyMid: Color3.FromHexString('#a88878'),
    skyHorizon: Color3.FromHexString('#e8be92'),
    skyBelow: Color3.FromHexString('#c2a086'),
    cloudDiffuse: Color3.FromHexString('#f0d8be'),
    cloudEmissive: Color3.FromHexString('#6e686b'),
    mistBase: Color3.FromHexString('#a8aeb9'),
    mistSun: Color3.FromHexString('#e6c6a8'),
    mistAlphaScale: 0.78,
    starAlpha: 0,
    sunGlowIntensity: 1.22,
    moonGlowIntensity: 0.55,
  };
}

// Day/night keyframes blend over ~1h game-time (~60s real), so re-evaluating the
// full gradient state on every frame is imperceptible; quantize to ~0.05s of real time.
const DAY_NIGHT_EVAL_HOUR_EPSILON = 0.0008;
const dayNightStateHourCache = new WeakMap<DayNightState, number>();

export function evaluateDayNightState(rawHour: number, out: DayNightState): void {
  const h = ((rawHour % 24) + 24) % 24;
  const cachedHour = dayNightStateHourCache.get(out);
  if (cachedHour !== undefined && Math.abs(h - cachedHour) < DAY_NIGHT_EVAL_HOUR_EPSILON) {
    return;
  }
  dayNightStateHourCache.set(out, h);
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

  // Cyclic monotone cubic Hermite interpolation across the authored hourly keyframes
  const kfCount = COMPILED_KEYFRAMES.length;
  let seg = kfCount - 1;
  for (let i = 0; i < kfCount - 1; i++) {
    if (h >= COMPILED_KEYFRAMES[i].hour && h < COMPILED_KEYFRAMES[i + 1].hour) {
      seg = i;
      break;
    }
  }
  const k0 = COMPILED_KEYFRAMES[seg];
  const k1 = COMPILED_KEYFRAMES[(seg + 1) % kfCount];
  const h0 = k0.hour;
  const h1 = seg === kfCount - 1 ? COMPILED_KEYFRAMES[0].hour + 24 : k1.hour;
  const span = Math.max(1e-4, h1 - h0);
  const localH = h < h0 ? h + 24 : h;
  const u = Math.max(0, Math.min(1, (localH - h0) / span));
  const u2 = u * u;
  const u3 = u2 * u;
  const h00 = 2 * u3 - 3 * u2 + 1;
  const h10 = u3 - 2 * u2 + u;
  const h01 = -2 * u3 + 3 * u2;
  const h11 = u3 - u2;
  for (let c = 0; c < KF_CHANNEL_COUNT; c++) {
    const v0 = k0.values[c];
    const v1 = k1.values[c];
    const value = h00 * v0 + h10 * span * k0.tangents[c] + h01 * v1 + h11 * span * k1.tangents[c];
    writeStateChannel(out, c, value);
  }

  // DirectionalLight smoothly hands off between Sun and Moonlight across the horizon
  // (no sudden 180-degree shadow flip or hard V-shaped brightness dip at sunrise/sunset).
  const sunElev = out.sunDir.y;
  const handoffT = smoothstep01((sunElev + 0.08) / 0.16); // 0 = moon, 1 = sun
  const blendX = out.moonDir.x + (out.sunDir.x - out.moonDir.x) * handoffT;
  const blendY = out.moonDir.y + (out.sunDir.y - out.moonDir.y) * handoffT;
  const blendZ = out.moonDir.z + (out.sunDir.z - out.moonDir.z) * handoffT;
  const minElev = 0.17 + (0.125 - 0.17) * handoffT;
  const srcY = Math.max(minElev, blendY);
  const len = Math.hypot(blendX, srcY, blendZ) || 1;
  const srcX = blendX / len;
  const srcNormY = srcY / len;
  const srcZ = blendZ / len;
  out.lightDir.set(-srcX, -srcNormY, -srcZ);
  out.lightOffset.set(srcX * 105.0, srcNormY * 105.0, srcZ * 105.0);

  // Soft cosine-like dip during horizon crossover keeps exposure transitions silky smooth
  const horizonFade = 0.42 + 0.58 * smoothstep01(Math.abs(sunElev) / 0.14);
  out.keyIntensity *= horizonFade;

  // Stars: emerge during civil twilight (18:21) and dissolve through dawn (05:09 -> 06:15)
  let starRise = 0;
  if (h >= 19.6 || h <= 5.15) {
    starRise = 1.0;
  } else if (h > 18.35 && h < 19.6) {
    starRise = smoothstep01((h - 18.35) / 1.25);
  } else if (h > 5.15 && h < 6.25) {
    starRise = 1.0 - smoothstep01((h - 5.15) / 1.1);
  }
  out.starAlpha = starRise;

  // Sun/moon glow values fade smoothly without creating blown-out bloom halos
  const sunGlowFade = smoothstep01((sunElev + 0.15) / 0.07);
  out.sunGlowIntensity = (0.95 + Math.max(0, 1 - sunElev * 1.15) * 0.35) * sunGlowFade;
  const moonElev = out.moonDir.y;
  const moonGlowFade = smoothstep01((moonElev + 0.15) / 0.07);
  out.moonGlowIntensity = (0.55 + out.nightFactor * 0.55) * moonGlowFade;

  // Per-map atmosphere tint: "Pico Glacial" (alpine) gets a cleaner, more saturated crystal-blue
  // sky by day and a rosy/lilac alpenglow at sunrise/sunset. Coast & desert keep the base keyframes.
  if (getActiveMapId() === 'alpine') applyAlpineAtmosphereTint(out);
}

function tintColorMix(c: Color3, r: number, g: number, b: number, w: number): void {
  if (w <= 0) return;
  const k = Math.max(0, Math.min(1, w));
  c.r = Math.max(0, Math.min(1, c.r + (r - c.r) * k));
  c.g = Math.max(0, Math.min(1, c.g + (g - c.g) * k));
  c.b = Math.max(0, Math.min(1, c.b + (b - c.b) * k));
}

function applyAlpineAtmosphereTint(out: DayNightState): void {
  const sunElev = out.sunDir.y;
  const night = out.nightFactor;
  const sm = (t: number) => {
    const c = t < 0 ? 0 : t > 1 ? 1 : t;
    return c * c * (3 - 2 * c);
  };
  // crisp cold daylight (weak at dawn/dusk)
  const dayW = sm((sunElev - 0.14) / 0.34) * (1 - night);
  // low-sun alpenglow (peaks around sun elevation ~0.1, fades into twilight/night)
  const lowSun = 1 - sm(Math.abs(sunElev - 0.1) / 0.3);
  const sunsetW = lowSun * (1 - sm((night - 0.3) / 0.55));

  if (dayW > 0.001) {
    const w = dayW * 0.6;
    tintColorMix(out.skyTop, 0.03, 0.21, 0.62, w);
    tintColorMix(out.skyUpper, 0.06, 0.32, 0.78, w);
    tintColorMix(out.skyMid, 0.18, 0.49, 0.88, w);
    tintColorMix(out.skyHorizon, 0.62, 0.8, 0.94, w);
    tintColorMix(out.skyBelow, 0.47, 0.66, 0.82, w);
    tintColorMix(out.clearColor, 0.42, 0.66, 0.89, w);
    tintColorMix(out.fogColor, 0.56, 0.72, 0.88, w);
    tintColorMix(out.cloudDiffuse, 0.99, 0.995, 1.0, w * 0.8);
    tintColorMix(out.mistBase, 0.38, 0.58, 0.78, w * 0.7);
    tintColorMix(out.mistSun, 0.78, 0.87, 0.96, w * 0.7);
    // thin crisp mountain air
    out.fogDensity *= 1 - 0.16 * dayW;
  }
  if (sunsetW > 0.001) {
    const w = sunsetW * 0.52;
    // gentle alpine alpenglow: crisp slate-blue zenith, soft peach-rose horizon (no magenta/purple wash)
    tintColorMix(out.skyTop, 0.15, 0.23, 0.42, w);
    tintColorMix(out.skyUpper, 0.24, 0.36, 0.56, w);
    tintColorMix(out.skyMid, 0.66, 0.56, 0.62, w);
    tintColorMix(out.skyHorizon, 0.94, 0.76, 0.68, w);
    tintColorMix(out.skyBelow, 0.76, 0.68, 0.70, w);
    tintColorMix(out.clearColor, 0.76, 0.66, 0.68, w);
    tintColorMix(out.fogColor, 0.74, 0.72, 0.78, w);
    tintColorMix(out.cloudDiffuse, 0.96, 0.86, 0.84, w);
    tintColorMix(out.cloudEmissive, 0.44, 0.40, 0.48, w);
    tintColorMix(out.mistBase, 0.64, 0.67, 0.76, w);
    tintColorMix(out.mistSun, 0.90, 0.78, 0.74, w);
    tintColorMix(out.hemiDiffuse, 0.58, 0.64, 0.78, w * 0.30);
  }
}

interface SkySceneLinks {
  skyMat: ShaderMaterial | null;
  state: DayNightState | null;
  cloudMats: StandardMaterial[];
  sunMat: PBRMaterial | null;
  sunCoronaMat: ShaderMaterial | null;
  moonCoronaMat: ShaderMaterial | null;
}

const skySceneLinks = new WeakMap<Scene, SkySceneLinks>();

function getSkySceneLinks(scene: Scene): SkySceneLinks {
  let links = skySceneLinks.get(scene);
  if (!links) {
    links = {
      skyMat: null,
      state: null,
      cloudMats: [],
      sunMat: null,
      sunCoronaMat: null,
      moonCoronaMat: null,
    };
    skySceneLinks.set(scene, links);
  }
  return links;
}

function registerDayNightSkyDomeShaders() {
  if (Effect.ShadersStore.dayNightSkyDomeVertexShader) return;

  Effect.ShadersStore.dayNightSkyDomeVertexShader = `
    precision highp float;
    attribute vec3 position;
    uniform mat4 worldViewProjection;
    varying vec3 vSkyDir;
    void main(void) {
      vSkyDir = position;
      gl_Position = worldViewProjection * vec4(position, 1.0);
    }
  `;

  Effect.ShadersStore.dayNightSkyDomeFragmentShader = `
    precision highp float;
    varying vec3 vSkyDir;

    // Hourly palette authored in sRGB hex (same units as the old gradient dome)
    uniform vec3 uSkyTop;
    uniform vec3 uSkyUpper;
    uniform vec3 uSkyMid;
    uniform vec3 uSkyHorizon;
    uniform vec3 uSkyBelow;
    uniform vec3 uFogColor;
    uniform vec3 uSunDir;
    uniform vec3 uMoonDir;
    uniform float uSunGlow;
    uniform float uMoonGlow;
    uniform float uNight;
    uniform float uStarAlpha;

    float skyHash(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }

    void main(void) {
      vec3 d = normalize(vSkyDir);
      float e = clamp(d.y, 0.0, 1.0);

      // Airy vertical gradient spanning the visible sky band cleanly without pressing dark zenith low
      vec3 col = mix(uSkyHorizon, uSkyMid, smoothstep(0.0, 0.095, e));
      col = mix(col, uSkyUpper, smoothstep(0.07, 0.26, e));
      col = mix(col, uSkyTop, smoothstep(0.22, 0.58, e));

      // Below the horizon blend into fog/ground bounce; near horizon match fog seamlessly
      if (d.y < 0.0) {
        col = mix(uSkyHorizon, uFogColor, smoothstep(0.0, 0.03, -d.y));
        col = mix(col, uSkyBelow, smoothstep(0.06, 0.32, -d.y));
      } else {
        col = mix(col, uFogColor, exp(-d.y * 20.0) * 0.45);
      }

      // Convert base sRGB palette to linear HDR BEFORE adding atmospheric scattering lobes
      // (avoids sRGB addition boosting saturation and creating neon orange/purple horizons)
      vec3 lin = pow(max(col, 0.0), vec3(2.2));
      vec3 linMid = pow(max(uSkyMid, 0.0), vec3(2.2));
      vec3 linHor = pow(max(uSkyHorizon, 0.0), vec3(2.2));

      // Sun-side atmospheric scattering: subtle golden-peach Mie haze radiating along the horizon
      float sunDot = max(dot(d, uSunDir), 0.0);
      float sunVis = smoothstep(-0.12, 0.04, uSunDir.y);
      float sunLow = 1.0 - smoothstep(0.02, 0.32, abs(uSunDir.y));
      vec3 scatterTint = mix(linMid, linHor, 0.72);
      vec3 lowSunGold = mix(vec3(1.0, 0.72, 0.44), linHor, 0.40);
      float horizonWeight = 1.0 - smoothstep(0.04, 0.58, e);
      float wideHorizon = 1.0 - smoothstep(0.0, 0.34, e);
      lin += scatterTint * pow(sunDot, 3.0) * (0.08 + 0.28 * horizonWeight) * (0.3 + 0.7 * sunVis);
      lin += lowSunGold * pow(sunDot, 2.0) * wideHorizon * sunLow * 0.20 * (0.35 + 0.65 * sunVis) * (1.0 - uNight * 0.82);
      lin += mix(vec3(1.0, 0.94, 0.84), linHor, 0.42) * pow(sunDot, 20.0) * (0.38 + 0.14 * sunLow) * min(uSunGlow, 1.45) * sunVis;

      // Subtle anti-solar twilight band (Belt of Venus) with soft reflected peach warmth
      vec2 flatDir = normalize(d.xz + vec2(1e-4));
      float anti = max(dot(flatDir, -normalize(uSunDir.xz + vec2(1e-4))), 0.0);
      float anti2 = anti * anti;
      float beltBand = (1.0 - smoothstep(0.07, 0.36, e)) * smoothstep(0.0, 0.06, e);
      lin += mix(linMid, linHor, 0.58) * anti2 * beltBand * sunLow * 0.24 * (1.0 - uNight * 0.8);
      lin *= 1.0 - anti2 * (1.0 - smoothstep(0.0, 0.09, e)) * sunLow * 0.12 * (1.0 - uNight);

      // Moon: crisp cool halo + soft atmospheric scatter
      float moonDot = max(dot(d, uMoonDir), 0.0);
      float moonVis = smoothstep(-0.10, 0.04, uMoonDir.y);
      float moonHalo = pow(moonDot, 96.0) * 0.45 + pow(moonDot, 10.0) * 0.08;
      lin += vec3(0.45, 0.60, 0.88) * moonHalo * min(uMoonGlow, 1.2) * moonVis;

      // Subtle neutral-cool Milky Way band
      if (uStarAlpha > 0.01 && d.y > 0.01) {
        float theta = atan(d.z, d.x);
        float bandCenter = 0.36 + 0.32 * sin(theta + 0.65);
        float band = exp(-pow((d.y - bandCenter) / 0.075, 2.0));
        float streaks = 0.55 + 0.45 * sin(theta * 15.0 + d.y * 42.0) * sin(theta * 5.0 - d.y * 21.0 + 1.7);
        lin += vec3(0.07, 0.09, 0.14) * band * (0.25 + 0.55 * streaks) * uStarAlpha * 0.55;
      }

      // Relative dither removes 8-bit gradient banding
      float lum = dot(lin, vec3(0.3333));
      lin += (skyHash(gl_FragCoord.xy) - 0.5) * (0.002 + 0.014 * lum);
      gl_FragColor = vec4(max(lin, 0.0), 1.0);
    }
  `;
}

export function criarCeuPorDoSol(scene: Scene): {
  mesh: Mesh;
  updateGradient: (state: DayNightState) => void;
} {
  registerDayNightSkyDomeShaders();
  const links = getSkySceneLinks(scene);

  const skyMat = new ShaderMaterial(
    'skyDomeGradientMat',
    scene,
    { vertex: 'dayNightSkyDome', fragment: 'dayNightSkyDome' },
    {
      attributes: ['position'],
      uniforms: [
        'worldViewProjection',
        'uSkyTop',
        'uSkyUpper',
        'uSkyMid',
        'uSkyHorizon',
        'uSkyBelow',
        'uFogColor',
        'uSunDir',
        'uMoonDir',
        'uSunGlow',
        'uMoonGlow',
        'uNight',
        'uStarAlpha',
      ],
      needAlphaBlending: false,
    },
  );
  skyMat.backFaceCulling = false;
  skyMat.disableDepthWrite = true;

  // ShaderMaterial keeps references to Color3/Vector3 uniforms and re-binds the live values every
  // frame, so the state object (mutated in place by evaluateDayNightState) animates the dome for free.
  const updateGradient = (state: DayNightState) => {
    links.state = state;
    skyMat.setColor3('uSkyTop', state.skyTop);
    skyMat.setColor3('uSkyUpper', state.skyUpper);
    skyMat.setColor3('uSkyMid', state.skyMid);
    skyMat.setColor3('uSkyHorizon', state.skyHorizon);
    skyMat.setColor3('uSkyBelow', state.skyBelow);
    skyMat.setColor3('uFogColor', state.fogColor);
    skyMat.setVector3('uSunDir', state.sunDir);
    skyMat.setVector3('uMoonDir', state.moonDir);
    skyMat.setFloat('uSunGlow', state.sunGlowIntensity);
    skyMat.setFloat('uMoonGlow', state.moonGlowIntensity);
    skyMat.setFloat('uNight', state.nightFactor);
    skyMat.setFloat('uStarAlpha', state.starAlpha);
  };

  const initialState = createEmptyDayNightState();
  evaluateDayNightState(17.5, initialState);
  updateGradient(initialState);
  links.skyMat = skyMat;

  // Cheap per-frame polish: cloud deck opacity and sun body tint follow the hourly state.
  scene.onBeforeRenderObservable.add(() => {
    const st = links.state;
    if (!st) return;
    if (links.skyMat) {
      // Scalars are snapshotted by setFloat, so keep them live every frame (no ~1 Hz micro-steps)
      links.skyMat.setFloat('uSunGlow', st.sunGlowIntensity);
      links.skyMat.setFloat('uMoonGlow', st.moonGlowIntensity);
      links.skyMat.setFloat('uNight', st.nightFactor);
      links.skyMat.setFloat('uStarAlpha', st.starAlpha);
    }
    if (links.cloudMats.length > 0) {
      const warm = Math.max(0, Math.min(1, (st.cloudDiffuse.r - st.cloudDiffuse.b) * 1.7));
      const cloudAlpha = 0.5 + warm * 0.18;
      for (let i = 0; i < links.cloudMats.length; i++) {
        links.cloudMats[i].alpha = cloudAlpha;
      }
    }
    if (links.sunMat) {
      const lowT = 1 - Math.max(0, Math.min(1, st.sunDir.y / 0.42));
      const t = lowT * lowT * (3 - 2 * lowT);
      links.sunMat.emissiveColor.copyFromFloats(1.0, 0.96 - t * 0.24, 0.90 - t * 0.45);
      links.sunMat.albedoColor.copyFrom(links.sunMat.emissiveColor);
      if (links.sunCoronaMat) {
        const sunFade = smoothstep01((st.sunDir.y + 0.12) / 0.14);
        links.sunCoronaMat.setColor3(
          'uColor',
          new Color3(1.0, 0.93 - t * 0.28, 0.78 - t * 0.44),
        );
        links.sunCoronaMat.setFloat('uIntensity', (0.72 + t * 0.36) * sunFade);
      }
    }
    if (links.moonCoronaMat) {
      const moonFade = smoothstep01((st.moonDir.y + 0.12) / 0.14);
      links.moonCoronaMat.setFloat('uIntensity', 0.64 * moonFade * (0.45 + 0.55 * st.nightFactor));
    }
  });

  const skyDome = MeshBuilder.CreateSphere('skyDome', { diameter: 5600, segments: 16 }, scene);
  skyDome.material = skyMat;
  skyDome.parent = null; // CRÍTICO: parent DEVE ser null para que infiniteDistance funcione no Babylon.js!
  skyDome.infiniteDistance = true;
  skyDome.alwaysSelectAsActiveMesh = true;
  skyDome.applyFog = false;
  skyDome.isPickable = false;
  return { mesh: skyDome, updateGradient };
}

export function criarEstrelasCeu(scene: Scene): { mesh: Mesh; mat: StandardMaterial } {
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

  const starCount = 1120;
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
    if (i >= 860) {
      const bandT = (i - 860) / 260;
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
        ? 14.5 + w * 4.4
        : i % 3 === 0
          ? 9.0 + w * 3.2
          : 5.0 + w * 2.5;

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

export function criarSolELua(scene: Scene): {
  sunMesh: Mesh;
  sunMat: PBRMaterial;
  moonMesh: Mesh;
  moonMat: PBRMaterial;
} {
  const sunMat = new PBRMaterial('celestialSunMat', scene);
  sunMat.unlit = true;
  sunMat.albedoColor = Color3.FromHexString('#ffe6bf');
  sunMat.emissiveColor = Color3.FromHexString('#ffe6bf');
  sunMat.emissiveIntensity = 1.25;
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
  moonMat.albedoColor = Color3.FromHexString('#e4efff');
  moonMat.emissiveColor = Color3.FromHexString('#dbeaff');
  moonMat.emissiveIntensity = 1.32;
  moonMat.fogEnabled = false;
  moonMat.backFaceCulling = true;
  getSkySceneLinks(scene).sunMat = sunMat;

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

  if (!Effect.ShadersStore['celestialCoronaVertexShader']) {
    Effect.ShadersStore['celestialCoronaVertexShader'] = `
      precision mediump float;
      attribute vec3 position;
      attribute vec2 uv;
      uniform mat4 worldViewProjection;
      varying vec2 vUv;
      void main(void) {
        vUv = uv;
        gl_Position = worldViewProjection * vec4(position, 1.0);
      }
    `;
    Effect.ShadersStore['celestialCoronaFragmentShader'] = `
      precision mediump float;
      varying vec2 vUv;
      uniform vec3 uColor;
      uniform float uIntensity;
      uniform float uRayStrength;
      void main(void) {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r >= 1.0 || uIntensity <= 0.002) discard;

        float angle = atan(p.y, p.x);
        float raysA = pow(max(0.0, cos(angle * 8.0 + 0.35)), 6.0);
        float raysB = pow(max(0.0, sin(angle * 13.0 - 0.8)), 8.0);
        float rays = (raysA * 0.62 + raysB * 0.38) * exp(-r * 3.1) * uRayStrength;

        float core = exp(-r * r * 28.0) * 0.72;
        float mid = exp(-r * 4.4) * 0.42;
        float outer = exp(-r * 2.2) * 0.22;
        float edgeFade = 1.0 - smoothstep(0.62, 1.0, r);

        float alpha = (core + mid + outer + rays) * edgeFade * uIntensity;
        if (alpha < 0.002) discard;
        vec3 col = mix(uColor, vec3(1.0, 0.98, 0.92), clamp(core * 0.85, 0.0, 1.0));
        gl_FragColor = vec4(col * alpha, alpha);
      }
    `;
  }

  const sunCoronaMat = new ShaderMaterial(
    'celestialSunCoronaMat',
    scene,
    { vertex: 'celestialCorona', fragment: 'celestialCorona' },
    {
      attributes: ['position', 'uv'],
      uniforms: ['worldViewProjection', 'uColor', 'uIntensity', 'uRayStrength'],
      needAlphaBlending: true,
    },
  );
  sunCoronaMat.alphaMode = Engine.ALPHA_ADD;
  sunCoronaMat.disableDepthWrite = true;
  sunCoronaMat.backFaceCulling = false;
  sunCoronaMat.fogEnabled = false;
  sunCoronaMat.setColor3('uColor', new Color3(1.0, 0.84, 0.54));
  sunCoronaMat.setFloat('uIntensity', 0.85);
  sunCoronaMat.setFloat('uRayStrength', 0.42);

  const sunCoronaMesh = MeshBuilder.CreatePlane('celestialSunCorona', { size: 780 }, scene);
  sunCoronaMesh.parent = sunMesh;
  sunCoronaMesh.position.set(0, 0, 0);
  sunCoronaMesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
  sunCoronaMesh.material = sunCoronaMat;
  sunCoronaMesh.applyFog = false;
  sunCoronaMesh.isPickable = false;
  sunCoronaMesh.receiveShadows = false;
  sunCoronaMesh.alwaysSelectAsActiveMesh = true;

  const moonCoronaMat = new ShaderMaterial(
    'celestialMoonCoronaMat',
    scene,
    { vertex: 'celestialCorona', fragment: 'celestialCorona' },
    {
      attributes: ['position', 'uv'],
      uniforms: ['worldViewProjection', 'uColor', 'uIntensity', 'uRayStrength'],
      needAlphaBlending: true,
    },
  );
  moonCoronaMat.alphaMode = Engine.ALPHA_ADD;
  moonCoronaMat.disableDepthWrite = true;
  moonCoronaMat.backFaceCulling = false;
  moonCoronaMat.fogEnabled = false;
  moonCoronaMat.setColor3('uColor', new Color3(0.62, 0.80, 1.0));
  moonCoronaMat.setFloat('uIntensity', 0.0);
  moonCoronaMat.setFloat('uRayStrength', 0.28);

  const moonCoronaMesh = MeshBuilder.CreatePlane('celestialMoonCorona', { size: 520 }, scene);
  moonCoronaMesh.parent = moonMesh;
  moonCoronaMesh.position.set(0, 0, 0);
  moonCoronaMesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
  moonCoronaMesh.material = moonCoronaMat;
  moonCoronaMesh.applyFog = false;
  moonCoronaMesh.isPickable = false;
  moonCoronaMesh.receiveShadows = false;
  moonCoronaMesh.alwaysSelectAsActiveMesh = true;

  const links = getSkySceneLinks(scene);
  links.sunCoronaMat = sunCoronaMat;
  links.moonCoronaMat = moonCoronaMat;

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
    mat.zOffset = 0;
    mat.zOffsetUnits = -7;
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

export function criarNuvensLowPoly(scene: Scene): { mesh: Mesh; mat: StandardMaterial } | null {
  const cloudMat = new StandardMaterial('lowPolyCloudMat', scene);
  cloudMat.diffuseColor = Color3.FromHexString('#f0d8be');
  cloudMat.emissiveColor = Color3.FromHexString('#6e686b');
  cloudMat.specularColor = Color3.Black();
  cloudMat.fogEnabled = false;
  cloudMat.maxSimultaneousLights = 2;
  cloudMat.alpha = 0.52;
  cloudMat.disableDepthWrite = true;
  getSkySceneLinks(scene).cloudMats.push(cloudMat);

  const cloudParts: Mesh[] = [];
  // Stationary high-altitude volumetric low-poly clouds placed well outside the track perimeter
  const cloudConfigs = [
    // Main high-altitude horizon ring (y = 310..380m, 15°-17° above horizon from center)
    { az: 0.56, dist: 1220, y: 315, puffs: 4, spread: 118, scale: 4.3 },
    { az: 1.24, dist: 1310, y: 345, puffs: 4, spread: 132, scale: 4.7 },
    { az: 2.06, dist: 1260, y: 310, puffs: 3, spread: 108, scale: 4.1 },
    { az: 3.16, dist: 1360, y: 370, puffs: 4, spread: 140, scale: 4.9 },
    { az: 4.24, dist: 1240, y: 325, puffs: 3, spread: 105, scale: 4.0 },
    { az: 5.36, dist: 1290, y: 355, puffs: 4, spread: 128, scale: 4.5 },
    // Upper sky cloud decks (y = 475..555m)
    { az: 0.92, dist: 1460, y: 475, puffs: 5, spread: 185, scale: 5.4 },
    { az: 2.72, dist: 1580, y: 545, puffs: 5, spread: 215, scale: 6.0 },
    { az: 4.62, dist: 1500, y: 495, puffs: 4, spread: 175, scale: 5.2 },
  ];

  for (let i = 0; i < cloudConfigs.length; i++) {
    const cfg = cloudConfigs[i];
    const dirX = Math.cos(cfg.az);
    const dirZ = Math.sin(cfg.az);

    const ico = MeshBuilder.CreateIcoSphere(
      `cloudBlock_${i}`,
      { radius: 1, subdivisions: 2 },
      scene,
    );

    const halfW = cfg.spread * 0.52 + 12.5 * cfg.scale;
    const halfH = 9.5 * cfg.scale;
    const halfD = 12.0 * cfg.scale;
    const phase = i * 2.17;
    const positions = ico.getVerticesData(VertexBuffer.PositionKind);
    if (positions) {
      for (let v = 0; v < positions.length; v += 3) {
        const px = positions[v];
        const py = positions[v + 1];
        const pz = positions[v + 2];
        const lobe =
          0.16 * Math.sin(px * 3.1 + phase) * Math.cos(pz * 2.2 - phase * 0.6) +
          0.10 * Math.cos(px * 5.2 - phase * 0.8 + pz * 1.7) +
          0.07 * Math.sin(py * 2.8 + px * 2.3 + phase * 1.3);
        const radial = 1.0 + lobe;
        const topArch = py > 0 ? 1.0 + 0.18 * (1.0 - px * px) : 1.0;
        const bottomFlatten = py < 0 ? 0.58 : 1.0;
        positions[v] = px * radial * halfW;
        positions[v + 1] = py * radial * topArch * bottomFlatten * halfH;
        positions[v + 2] = pz * radial * halfD;
      }
      ico.updateVerticesData(VertexBuffer.PositionKind, positions);
    }

    ico.convertToFlatShadedMesh();
    ico.position.set(dirX * cfg.dist, cfg.y + 4.2 * cfg.scale, dirZ * cfg.dist);
    // Align wide axis (local X) tangent to the sky ring around the track.
    ico.rotation.y = Math.PI * 0.5 - cfg.az;
    ico.rotation.x = i % 2 === 0 ? 0.06 : -0.05;
    cloudParts.push(ico);
  }

  const mergedClouds = Mesh.MergeMeshes(cloudParts, true, true, undefined, false, false);
  if (mergedClouds) {
    mergedClouds.name = 'lowPolySunsetClouds';
    mergedClouds.convertToFlatShadedMesh();
    mergedClouds.disableEdgesRendering();
    cloudMat.wireframe = false;
    mergedClouds.material = cloudMat;
    mergedClouds.parent = null;
    // Keep clouds anchored in world coordinates (infiniteDistance=true locks them to the camera/car)
    mergedClouds.infiniteDistance = false;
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

export function fbm3(x: number, y: number, z: number, octaves = 4): number {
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
      float bottomFade = smoothstep(0.0, 0.34, v);
      float topFade = 1.0 - smoothstep(0.36, 0.98, v);
      float heightProfile = bottomFade * topFade * 0.7 + exp(-pow((v - 0.26) / 0.15, 2.0)) * 0.38;
      // Drifting organic mist banks across horizontal angle (wrapping smoothly around ring)
      float ang = vUv.x * 6.2831853 + uPhaseOffset;
      vec2 ringCoord = vec2(cos(ang) * 3.4, sin(ang) * 3.4) + vec2(uTime * 0.008, v * 2.2);
      float wisp = fbmHaze(ringCoord * 1.45);
      float softBand = mix(0.62, 1.15, wisp);

      // Dynamic day/night valley mist converted from sRGB palette to linear HDR to match sky dome
      vec3 baseLin = pow(max(uMistBaseColor, 0.0), vec3(2.2));
      vec3 sunLin = pow(max(uMistSunColor, 0.0), vec3(2.2));
      float lowSun = 1.0 - smoothstep(0.04, 0.34, abs(uSunDir.y));
      float sunScatter = clamp(pow(sunDot, 2.0) * (0.65 + 0.24 * lowSun) + uWarmBias * 0.16, 0.0, 1.0);
      vec3 mistCol = mix(baseLin, sunLin, sunScatter);
      mistCol += sunLin * (0.16 * pow(sunDot, 5.2) + 0.15 * pow(sunDot, 14.0) + 0.06 * smoothstep(0.25, 0.72, v));
      mistCol += vec3(0.45, 0.26, 0.14) * lowSun * (0.10 + 0.22 * pow(sunDot, 1.9)) * smoothstep(-0.10, 0.06, uSunDir.y);

      float camHorizDist = length(vWorldPos.xz - uCamPos.xz);
      float nearFade = smoothstep(220.0, 460.0, camHorizDist);
      float pitchFade = 1.0 - smoothstep(0.18, 0.45, abs(viewDir.y));
      float alpha = clamp(heightProfile * softBand * nearFade * pitchFade * uLayerAlpha * uAlphaScale, 0.0, 0.42);
      if (alpha < 0.004) discard;
      gl_FragColor = vec4(mistCol, alpha);
    }
  `;
}

export function createValleyHazeMaterial(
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
  mat.setColor3('uMistBaseColor', Color3.FromHexString('#9fb2c8'));
  mat.setColor3('uMistSunColor', Color3.FromHexString('#c2d2e2'));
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

const _envCubeState = createEmptyDayNightState();
export function createSunsetEnvironmentCube(scene: Scene, isLowRes = false, hour = 17.5): RawCubeTexture {
  // Drive the reflection cube from the day/night state of the requested hour so car paint and
  // metals reflect the current sky instead of a fixed golden-hour environment.
  evaluateDayNightState(hour, _envCubeState);
  const st = _envCubeState;
  const topR = st.skyTop.r * 255, topG = st.skyTop.g * 255, topB = st.skyTop.b * 255;
  const midR = st.skyMid.r * 255, midG = st.skyMid.g * 255, midB = st.skyMid.b * 255;
  const horR = st.skyHorizon.r * 255, horG = st.skyHorizon.g * 255, horB = st.skyHorizon.b * 255;
  const belR = st.skyBelow.r * 255, belG = st.skyBelow.g * 255, belB = st.skyBelow.b * 255;
  const gndR = st.hemiGround.r * 210, gndG = st.hemiGround.g * 210, gndB = st.hemiGround.b * 210;
  const sunC = st.sunDir;
  const moonC = st.moonDir;
  const sunPower = Math.min(1.5, Math.max(0, st.keyIntensity / 2.8));
  const nightAmt = Math.min(1, Math.max(0, st.nightFactor));
  const sunRise = Math.min(1, Math.max(0, (sunC.y + 0.12) / 0.3));
  const size = isLowRes ? 128 : 256;
  const faces: Uint8Array[] = [];

  for (let f = 0; f < 6; f++) {
    const buf = new Uint8Array(size * size * 4);
    let idx = 0;
    for (let y = 0; y < size; y++) {
      const v = (2 * (y + 0.5)) / size - 1;
      for (let x = 0; x < size; x++) {
        const u = (2 * (x + 0.5)) / size - 1;
        // Inline cube-face direction + normalize (was allocating a Vector3 per pixel: ~98k
        // allocations + GC hitch every time the reflection cube was rebuilt mid-race).
        let dx: number;
        let dy: number;
        let dz: number;
        switch (f) {
          case 0:
            dx = 1; dy = -v; dz = -u;
            break;
          case 1:
            dx = -1; dy = -v; dz = u;
            break;
          case 2:
            dx = u; dy = 1; dz = v;
            break;
          case 3:
            dx = u; dy = -1; dz = -v;
            break;
          case 4:
            dx = u; dy = -v; dz = 1;
            break;
          default:
            dx = -u; dy = -v; dz = -1;
            break;
        }
        const invLen = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz);
        dx *= invLen;
        dy *= invLen;
        dz *= invLen;

        const elev = dy;
        const az = Math.atan2(dz, dx);

        let r: number;
        let g: number;
        let b: number;

        if (elev >= 0) {
          // Three-stop vertical palette: horizon color -> mid sky -> zenith color
          const topW = Math.pow(elev, 0.55);
          if (topW < 0.55) {
            const k = topW / 0.55;
            r = horR + (midR - horR) * k;
            g = horG + (midG - horG) * k;
            b = horB + (midB - horB) * k;
          } else {
            const k = (topW - 0.55) / 0.45;
            r = midR + (topR - midR) * k;
            g = midG + (topG - midG) * k;
            b = midB + (topB - midB) * k;
          }

          // Horizon scattering glow tinted by the current key light color (neutral at midday, warm at golden hour)
          const sunDirDot = Math.max(0, dx * sunC.x + dy * sunC.y + dz * sunC.z);
          const glow = Math.pow(sunDirDot, 5) * 0.42 * sunRise * Math.min(1, sunPower + 0.15);
          r += st.keyDiffuse.r * 255 * glow;
          g += st.keyDiffuse.g * 255 * glow;
          b += st.keyDiffuse.b * 255 * glow;

          const horizonRim = Math.exp(-elev * 12.0) * 0.12 * (1 - nightAmt * 0.55);
          r = r * (1 - horizonRim) + Math.min(255, horR * 1.05 + 12) * horizonRim;
          g = g * (1 - horizonRim) + Math.min(255, horG * 1.05 + 12) * horizonRim;
          b = b * (1 - horizonRim) + Math.min(255, horB * 1.05 + 12) * horizonRim;

          const ridge =
            0.055 +
            0.032 * Math.abs(Math.sin(az * 4.5 + 0.6)) +
            0.014 * Math.cos(az * 11.0);
          if (elev < ridge) {
            const mMix = 0.45 * (1 - nightAmt * 0.55);
            r = r * (1 - mMix) + (midR * 0.80) * mMix;
            g = g * (1 - mMix) + (midG * 0.78) * mMix;
            b = b * (1 - mMix) + (midB * 0.78) * mMix;
          }
        } else {
          const gMix = Math.min(1, -elev * 2.6);
          // Below horizon: balanced ground bounce keeps lower body panels neutral
          r = belR * (1 - gMix) + gndR * 0.90 * gMix;
          g = belG * (1 - gMix) + gndG * 0.90 * gMix;
          b = belB * (1 - gMix) + gndB * 0.90 * gMix;
        }

        const sunDot = Math.max(0, dx * sunC.x + dy * sunC.y + dz * sunC.z);
        const sunSpec =
          (Math.pow(sunDot, 76) * 185 + Math.pow(sunDot, 9) * 44) * sunRise * Math.min(1.15, sunPower);
        const moonDot = Math.max(0, dx * moonC.x + dy * moonC.y + dz * moonC.z);
        const moonSpec = Math.pow(moonDot, 68) * 76 * nightAmt;
        const lampRing =
          dy > 0.34 && dy < 0.78
            ? Math.pow(Math.max(0, Math.cos(az * 6.0)), 16) * 26 * (1 - nightAmt * 0.75)
            : 0;

        buf[idx] = Math.min(255, Math.max(0, Math.round(r + sunSpec * st.keySpecular.r + moonSpec * 0.78 + lampRing)));
        buf[idx + 1] = Math.min(255, Math.max(0, Math.round(g + sunSpec * st.keySpecular.g + moonSpec * 0.88 + lampRing * 0.88)));
        buf[idx + 2] = Math.min(255, Math.max(0, Math.round(b + sunSpec * st.keySpecular.b + moonSpec + lampRing * 0.74)));
        buf[idx + 3] = 255;
        idx += 4;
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