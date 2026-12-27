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

          const isUrusBlackPaint = nome.includes('carpaint_urusnero');

          if (isUrusBlackPaint) {
            // Black Urus: deep jet-black metallic obsidian base + mirror clearcoat.
            mat.albedoColor = Color3.FromHexString('#0a0d12');
            mat.metallic = 0.50;
            mat.roughness = 0.11;
            mat.environmentIntensity = 1.65;
            mat.directIntensity = 1.36;
            mat.specularIntensity = 1.48;
            mat.backFaceCulling = true;
            mat.clearCoat.isEnabled = true;
            mat.clearCoat.intensity = 1.0;
            mat.clearCoat.roughness = 0.03;
            mat.clearCoat.indexOfRefraction = 1.52;
          } else if (isGlass) {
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
            mat.metallic = 0.36;
            mat.roughness = 0.13;
            mat.environmentIntensity = 1.15;
            mat.specularIntensity = 1.38;
            mat.directIntensity = 1.28;
            mat.backFaceCulling = false;
            mat.clearCoat.isEnabled = true;
            mat.clearCoat.intensity = 0.85;
            mat.clearCoat.roughness = 0.06;
          } else if (isBumperOrDiffuser) {
            mat.albedoColor = new Color3(0.038, 0.041, 0.048);
            mat.roughness = 0.72;
            mat.metallic = 0.06;
            mat.environmentIntensity = 0.34;
            mat.specularIntensity = 0.34;
            mat.directIntensity = 0.98;
            mat.backFaceCulling = false;
            mat.clearCoat.isEnabled = false;
          } else if (isPaint) {
            if (nome.includes('carpaint_porschesilver')) {
              mat.albedoColor = Color3.FromHexString('#c8d0dc');
              mat.metallic = 0.68;
              mat.roughness = 0.17;
              mat.environmentIntensity = 1.55;
              mat.directIntensity = 1.34;
              mat.specularIntensity = 1.42;
              mat.backFaceCulling = false;
              mat.clearCoat.isEnabled = true;
              mat.clearCoat.intensity = 0.85;
              mat.clearCoat.roughness = 0.055;
              mat.clearCoat.indexOfRefraction = 1.50;
            } else if (nome.includes('carpaint_bajapetrolblue')) {
              mat.albedoColor = Color3.FromHexString('#337ea3');
              mat.metallic = 0.44;
              mat.roughness = 0.24;
              mat.environmentIntensity = 1.30;
              mat.directIntensity = 1.30;
              mat.specularIntensity = 1.30;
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
                mat.albedoColor = Color3.FromHexString('#1d70b8');
              }
              mat.metallic = 0.46;
              mat.roughness = 0.19;
              mat.environmentIntensity = 1.25;
              mat.directIntensity = 1.32;
              mat.specularIntensity = 1.35;
              mat.backFaceCulling = false;
              mat.clearCoat.isEnabled = true;
              mat.clearCoat.intensity = 0.85;
              mat.clearCoat.roughness = 0.065;
              mat.clearCoat.indexOfRefraction = 1.50;
            } else {
              if (nome.includes('carpaint_crimson')) {
                mat.albedoColor = Color3.FromHexString('#b81d18');
              }
              mat.metallic = 0.46;
              mat.roughness = 0.19;
              mat.environmentIntensity = 1.25;
              mat.directIntensity = 1.32;
              mat.specularIntensity = 1.35;
              mat.clearCoat.isEnabled = true;
              mat.clearCoat.intensity = 0.85;
              mat.clearCoat.roughness = 0.065;
              mat.clearCoat.indexOfRefraction = 1.50;
            }
          } else if (isStripe) {
            mat.albedoColor = Color3.FromHexString('#0b0d11');
            mat.roughness = 0.36;
            mat.metallic = 0.22;
            mat.environmentIntensity = 0.85;
            mat.specularIntensity = 0.90;
            mat.directIntensity = 1.05;
            mat.clearCoat.isEnabled = true;
            mat.clearCoat.intensity = 0.30;
            mat.clearCoat.roughness = 0.24;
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
          } else if (isMetalHardware) {
            mat.environmentIntensity = Math.max(mat.environmentIntensity || 1.0, 1.35);
            mat.directIntensity = Math.max(mat.directIntensity || 1.0, 1.30);
            mat.specularIntensity = Math.max(mat.specularIntensity || 1.0, 1.35);
          } else if (!isLamp) {
            mat.roughness = 0.24;
            mat.metallic = 0.38;
            mat.environmentIntensity = 0.95;
            mat.directIntensity = 1.28;
            mat.specularIntensity = 1.30;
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
    // 00:00 — Madrugada fechada: indigo quase preto, estrelas densas, azul lunar discreto
    hour: 0.0,
    clearColor: Color3.FromHexString('#0a1022'),
    fogColor: Color3.FromHexString('#0a1022'),
    fogDensity: 0.00105,
    envIntensity: 0.09,
    hemiDiffuse: Color3.FromHexString('#243356'),
    hemiGround: Color3.FromHexString('#0a0f1c'),
    hemiIntensity: 0.27,
    keyDiffuse: Color3.FromHexString('#36496f'),
    keySpecular: Color3.FromHexString('#4d6088'),
    keyIntensity: 0.52,
    skyTop: Color3.FromHexString('#050a1c'),
    skyUpper: Color3.FromHexString('#081228'),
    skyMid: Color3.FromHexString('#0c1937'),
    skyHorizon: Color3.FromHexString('#142647'),
    skyBelow: Color3.FromHexString('#0a1226'),
    cloudDiffuse: Color3.FromHexString('#18233a'),
    cloudEmissive: Color3.FromHexString('#0a111e'),
    mistBase: Color3.FromHexString('#0c1729'),
    mistSun: Color3.FromHexString('#18263f'),
    mistAlphaScale: 0.46,
  },
  {
    // 02:12 — Madrugada: ar mais limpo, horizonte azul-frio um pouco mais alto
    hour: 2.2,
    clearColor: Color3.FromHexString('#0b1226'),
    fogColor: Color3.FromHexString('#0b1226'),
    fogDensity: 0.001,
    envIntensity: 0.095,
    hemiDiffuse: Color3.FromHexString('#27375c'),
    hemiGround: Color3.FromHexString('#0b1120'),
    hemiIntensity: 0.28,
    keyDiffuse: Color3.FromHexString('#394d74'),
    keySpecular: Color3.FromHexString('#50638a'),
    keyIntensity: 0.55,
    skyTop: Color3.FromHexString('#060c20'),
    skyUpper: Color3.FromHexString('#09152e'),
    skyMid: Color3.FromHexString('#0e1d3e'),
    skyHorizon: Color3.FromHexString('#17294c'),
    skyBelow: Color3.FromHexString('#0b142a'),
    cloudDiffuse: Color3.FromHexString('#1b2740'),
    cloudEmissive: Color3.FromHexString('#0b1220'),
    mistBase: Color3.FromHexString('#0e1a2e'),
    mistSun: Color3.FromHexString('#1a2a46'),
    mistAlphaScale: 0.48,
  },
  {
    // 04:21 — Pré-alvorada: horizonte levanta num violeta profundo, estrelas ainda densas
    hour: 4.35,
    clearColor: Color3.FromHexString('#161d38'),
    fogColor: Color3.FromHexString('#171e3a'),
    fogDensity: 0.00115,
    envIntensity: 0.14,
    hemiDiffuse: Color3.FromHexString('#32406f'),
    hemiGround: Color3.FromHexString('#141726'),
    hemiIntensity: 0.38,
    keyDiffuse: Color3.FromHexString('#4f5d86'),
    keySpecular: Color3.FromHexString('#66749a'),
    keyIntensity: 0.76,
    skyTop: Color3.FromHexString('#081024'),
    skyUpper: Color3.FromHexString('#0e1836'),
    skyMid: Color3.FromHexString('#1b2046'),
    skyHorizon: Color3.FromHexString('#40355f'),
    skyBelow: Color3.FromHexString('#18203c'),
    cloudDiffuse: Color3.FromHexString('#2a3150'),
    cloudEmissive: Color3.FromHexString('#141628'),
    mistBase: Color3.FromHexString('#1f2346'),
    mistSun: Color3.FromHexString('#322e54'),
    mistAlphaScale: 0.74,
  },
  {
    // 05:21 — Alvorada: rosa-lilás, névoa fria densa no vale, estrelas apagando
    hour: 5.35,
    clearColor: Color3.FromHexString('#9a7f9e'),
    fogColor: Color3.FromHexString('#937c9a'),
    fogDensity: 0.0015,
    envIntensity: 0.19,
    hemiDiffuse: Color3.FromHexString('#7c81bb'),
    hemiGround: Color3.FromHexString('#342f45'),
    hemiIntensity: 0.50,
    keyDiffuse: Color3.FromHexString('#f2a08c'),
    keySpecular: Color3.FromHexString('#ffc7b0'),
    keyIntensity: 1.08,
    skyTop: Color3.FromHexString('#191d47'),
    skyUpper: Color3.FromHexString('#2a2a63'),
    skyMid: Color3.FromHexString('#8a629b'),
    skyHorizon: Color3.FromHexString('#f2a39a'),
    skyBelow: Color3.FromHexString('#9c7c9f'),
    cloudDiffuse: Color3.FromHexString('#ecc3cc'),
    cloudEmissive: Color3.FromHexString('#4c405e'),
    mistBase: Color3.FromHexString('#8d7da5'),
    mistSun: Color3.FromHexString('#e8a294'),
    mistAlphaScale: 1.28,
  },
  {
    // 06:06 — Nascer do sol: brasa laranja no horizonte sob céu lilás-azul
    hour: 6.1,
    clearColor: Color3.FromHexString('#e89a6c'),
    fogColor: Color3.FromHexString('#da9678'),
    fogDensity: 0.0012,
    envIntensity: 0.245,
    hemiDiffuse: Color3.FromHexString('#9298c8'),
    hemiGround: Color3.FromHexString('#40364a'),
    hemiIntensity: 0.59,
    keyDiffuse: Color3.FromHexString('#ffab6a'),
    keySpecular: Color3.FromHexString('#ffd1a8'),
    keyIntensity: 1.48,
    skyTop: Color3.FromHexString('#28305f'),
    skyUpper: Color3.FromHexString('#4a4d8a'),
    skyMid: Color3.FromHexString('#ab7694'),
    skyHorizon: Color3.FromHexString('#ffa85c'),
    skyBelow: Color3.FromHexString('#e59b74'),
    cloudDiffuse: Color3.FromHexString('#ffcfa7'),
    cloudEmissive: Color3.FromHexString('#6a4750'),
    mistBase: Color3.FromHexString('#a4889d'),
    mistSun: Color3.FromHexString('#f6ac7f'),
    mistAlphaScale: 1.15,
  },
  {
    // 07:12 — Manhã cedo: azul-claro limpo, sol ainda dourado, névoa matinal residual
    hour: 7.2,
    clearColor: Color3.FromHexString('#8fb4d6'),
    fogColor: Color3.FromHexString('#a2bed9'),
    fogDensity: 0.00095,
    envIntensity: 0.30,
    hemiDiffuse: Color3.FromHexString('#9cb4cf'),
    hemiGround: Color3.FromHexString('#4a453c'),
    hemiIntensity: 0.64,
    keyDiffuse: Color3.FromHexString('#ffe1b3'),
    keySpecular: Color3.FromHexString('#ffe7c6'),
    keyIntensity: 1.92,
    skyTop: Color3.FromHexString('#1b4d9c'),
    skyUpper: Color3.FromHexString('#3871bf'),
    skyMid: Color3.FromHexString('#6d9ed9'),
    skyHorizon: Color3.FromHexString('#cbd9e7'),
    skyBelow: Color3.FromHexString('#9db3c9'),
    cloudDiffuse: Color3.FromHexString('#ece8e4'),
    cloudEmissive: Color3.FromHexString('#7f92aa'),
    mistBase: Color3.FromHexString('#a8c0d9'),
    mistSun: Color3.FromHexString('#e8d3b3'),
    mistAlphaScale: 0.88,
  },
  {
    // 09:00 — Manhã: azul limpo, nuvens brancas, névoa baixa
    hour: 9.0,
    clearColor: Color3.FromHexString('#7eafdd'),
    fogColor: Color3.FromHexString('#92b8de'),
    fogDensity: 0.00072,
    envIntensity: 0.34,
    hemiDiffuse: Color3.FromHexString('#90b4d7'),
    hemiGround: Color3.FromHexString('#44413a'),
    hemiIntensity: 0.66,
    keyDiffuse: Color3.FromHexString('#f5e6cd'),
    keySpecular: Color3.FromHexString('#f6e8d4'),
    keyIntensity: 2.08,
    skyTop: Color3.FromHexString('#164794'),
    skyUpper: Color3.FromHexString('#2963b6'),
    skyMid: Color3.FromHexString('#5590d8'),
    skyHorizon: Color3.FromHexString('#a9c7e3'),
    skyBelow: Color3.FromHexString('#7d9ebd'),
    cloudDiffuse: Color3.FromHexString('#eff3f7'),
    cloudEmissive: Color3.FromHexString('#8aa0ba'),
    mistBase: Color3.FromHexString('#8fb0d4'),
    mistSun: Color3.FromHexString('#c4d5e7'),
    mistAlphaScale: 0.62,
  },
  {
    // 10:48 — Manhã tardia: azul mais fundo, ar secando
    hour: 10.8,
    clearColor: Color3.FromHexString('#74a9da'),
    fogColor: Color3.FromHexString('#86aed4'),
    fogDensity: 0.00062,
    envIntensity: 0.345,
    hemiDiffuse: Color3.FromHexString('#90b5d9'),
    hemiGround: Color3.FromHexString('#45423a'),
    hemiIntensity: 0.67,
    keyDiffuse: Color3.FromHexString('#f4e5cd'),
    keySpecular: Color3.FromHexString('#f6ecd7'),
    keyIntensity: 2.15,
    skyTop: Color3.FromHexString('#134293'),
    skyUpper: Color3.FromHexString('#2058b0'),
    skyMid: Color3.FromHexString('#4585d5'),
    skyHorizon: Color3.FromHexString('#97bfe5'),
    skyBelow: Color3.FromHexString('#6f96ba'),
    cloudDiffuse: Color3.FromHexString('#f0f4f8'),
    cloudEmissive: Color3.FromHexString('#8197b3'),
    mistBase: Color3.FromHexString('#82a6ce'),
    mistSun: Color3.FromHexString('#b8cce1'),
    mistAlphaScale: 0.52,
  },
  {
    // 12:30 — Meio-dia: azul forte, contraste alto, névoa mínima
    hour: 12.5,
    clearColor: Color3.FromHexString('#73a9dc'),
    fogColor: Color3.FromHexString('#85aed6'),
    fogDensity: 0.00052,
    envIntensity: 0.35,
    hemiDiffuse: Color3.FromHexString('#92b6da'),
    hemiGround: Color3.FromHexString('#4a463c'),
    hemiIntensity: 0.69,
    keyDiffuse: Color3.FromHexString('#f2e4cf'),
    keySpecular: Color3.FromHexString('#f7eedb'),
    keyIntensity: 2.18,
    skyTop: Color3.FromHexString('#113d90'),
    skyUpper: Color3.FromHexString('#1c55af'),
    skyMid: Color3.FromHexString('#3d80d3'),
    skyHorizon: Color3.FromHexString('#8dbae6'),
    skyBelow: Color3.FromHexString('#6891b8'),
    cloudDiffuse: Color3.FromHexString('#f7f9fb'),
    cloudEmissive: Color3.FromHexString('#8198b4'),
    mistBase: Color3.FromHexString('#7ba3cc'),
    mistSun: Color3.FromHexString('#b6cde2'),
    mistAlphaScale: 0.42,
  },
  {
    // 14:18 — Início da tarde: azul levemente aquecido, horizonte ganhando pó dourado
    hour: 14.3,
    clearColor: Color3.FromHexString('#84aed4'),
    fogColor: Color3.FromHexString('#9db1c6'),
    fogDensity: 0.00058,
    envIntensity: 0.345,
    hemiDiffuse: Color3.FromHexString('#9bb5d0'),
    hemiGround: Color3.FromHexString('#4a443a'),
    hemiIntensity: 0.68,
    keyDiffuse: Color3.FromHexString('#f5e2c1'),
    keySpecular: Color3.FromHexString('#fae8c9'),
    keyIntensity: 2.2,
    skyTop: Color3.FromHexString('#164393'),
    skyUpper: Color3.FromHexString('#2a60b0'),
    skyMid: Color3.FromHexString('#6294d1'),
    skyHorizon: Color3.FromHexString('#c4ced8'),
    skyBelow: Color3.FromHexString('#90a3b8'),
    cloudDiffuse: Color3.FromHexString('#f2efe6'),
    cloudEmissive: Color3.FromHexString('#8a97a6'),
    mistBase: Color3.FromHexString('#a3b0bd'),
    mistSun: Color3.FromHexString('#d9d0bd'),
    mistAlphaScale: 0.58,
  },
  {
    // 15:54 — Tarde: azul quente dourado, luz âmbar entrando
    hour: 15.9,
    clearColor: Color3.FromHexString('#aab3c4'),
    fogColor: Color3.FromHexString('#bbb29e'),
    fogDensity: 0.0007,
    envIntensity: 0.33,
    hemiDiffuse: Color3.FromHexString('#a5abb8'),
    hemiGround: Color3.FromHexString('#4b4032'),
    hemiIntensity: 0.67,
    keyDiffuse: Color3.FromHexString('#f8d9a4'),
    keySpecular: Color3.FromHexString('#ffdfae'),
    keyIntensity: 2.22,
    skyTop: Color3.FromHexString('#1c3f86'),
    skyUpper: Color3.FromHexString('#3360a6'),
    skyMid: Color3.FromHexString('#7e9cc9'),
    skyHorizon: Color3.FromHexString('#e2c79c'),
    skyBelow: Color3.FromHexString('#b0a38f'),
    cloudDiffuse: Color3.FromHexString('#f6e1bd'),
    cloudEmissive: Color3.FromHexString('#a08660'),
    mistBase: Color3.FromHexString('#c4b096'),
    mistSun: Color3.FromHexString('#f1cf97'),
    mistAlphaScale: 0.72,
  },
  {
    // 16:54 — Golden hour entrando: âmbar saturado, primeira púrpura no zênito
    hour: 16.9,
    clearColor: Color3.FromHexString('#d99c66'),
    fogColor: Color3.FromHexString('#cf9b6f'),
    fogDensity: 0.00082,
    envIntensity: 0.315,
    hemiDiffuse: Color3.FromHexString('#8b7aa8'),
    hemiGround: Color3.FromHexString('#3a2b36'),
    hemiIntensity: 0.665,
    keyDiffuse: Color3.FromHexString('#f0a45c'),
    keySpecular: Color3.FromHexString('#f6c489'),
    keyIntensity: 2.34,
    skyTop: Color3.FromHexString('#262a58'),
    skyUpper: Color3.FromHexString('#352e66'),
    skyMid: Color3.FromHexString('#b0694a'),
    skyHorizon: Color3.FromHexString('#f5ba78'),
    skyBelow: Color3.FromHexString('#d9a070'),
    cloudDiffuse: Color3.FromHexString('#f4c79c'),
    cloudEmissive: Color3.FromHexString('#7a5136'),
    mistBase: Color3.FromHexString('#cf9c70'),
    mistSun: Color3.FromHexString('#efb97c'),
    mistAlphaScale: 0.88,
  },
  {
    // 17:30 — Golden hour (referência de qualidade): laranja/âmbar, névoa dourada
    hour: 17.5,
    clearColor: new Color3(0.819, 0.549, 0.378),
    fogColor: Color3.FromHexString('#d18c60'),
    fogDensity: 0.0009,
    envIntensity: 0.29,
    hemiDiffuse: Color3.FromHexString('#7e609f'),
    hemiGround: Color3.FromHexString('#302132'),
    hemiIntensity: 0.64,
    keyDiffuse: Color3.FromHexString('#e6994d'),
    keySpecular: Color3.FromHexString('#e6b87a'),
    keyIntensity: 2.24,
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
    // 18:12 — Pôr do sol: disco solar tocando o horizonte, brasa vermelha e púrpura acima
    hour: 18.2,
    clearColor: Color3.FromHexString('#b85c46'),
    fogColor: Color3.FromHexString('#b45f4a'),
    fogDensity: 0.00098,
    envIntensity: 0.245,
    hemiDiffuse: Color3.FromHexString('#7a5288'),
    hemiGround: Color3.FromHexString('#2e1f31'),
    hemiIntensity: 0.57,
    keyDiffuse: Color3.FromHexString('#e87842'),
    keySpecular: Color3.FromHexString('#eda069'),
    keyIntensity: 1.72,
    skyTop: Color3.FromHexString('#20143c'),
    skyUpper: Color3.FromHexString('#2e1848'),
    skyMid: Color3.FromHexString('#a03f45'),
    skyHorizon: Color3.FromHexString('#ff8040'),
    skyBelow: Color3.FromHexString('#b25f48'),
    cloudDiffuse: Color3.FromHexString('#e88a62'),
    cloudEmissive: Color3.FromHexString('#6b3030'),
    mistBase: Color3.FromHexString('#a85a4c'),
    mistSun: Color3.FromHexString('#ea8a50'),
    mistAlphaScale: 1.0,
  },
  {
    // 18:51 — Crepúsculo: magenta/índigo, horizonte em brasa, primeiras estrelas
    hour: 18.85,
    clearColor: Color3.FromHexString('#6f3f5c'),
    fogColor: Color3.FromHexString('#744158'),
    fogDensity: 0.00105,
    envIntensity: 0.19,
    hemiDiffuse: Color3.FromHexString('#5c4783'),
    hemiGround: Color3.FromHexString('#201930'),
    hemiIntensity: 0.48,
    keyDiffuse: Color3.FromHexString('#cf6f58'),
    keySpecular: Color3.FromHexString('#dd9b76'),
    keyIntensity: 1.18,
    skyTop: Color3.FromHexString('#140e2e'),
    skyUpper: Color3.FromHexString('#23164a'),
    skyMid: Color3.FromHexString('#7a3560'),
    skyHorizon: Color3.FromHexString('#e26c50'),
    skyBelow: Color3.FromHexString('#7a4058'),
    cloudDiffuse: Color3.FromHexString('#d98a86'),
    cloudEmissive: Color3.FromHexString('#4c2638'),
    mistBase: Color3.FromHexString('#6d3d56'),
    mistSun: Color3.FromHexString('#d1795f'),
    mistAlphaScale: 0.9,
  },
  {
    // 19:33 — Hora azul: índigo profundo, última faixa de vinho no horizonte
    hour: 19.55,
    clearColor: Color3.FromHexString('#1f2548'),
    fogColor: Color3.FromHexString('#20264a'),
    fogDensity: 0.00105,
    envIntensity: 0.145,
    hemiDiffuse: Color3.FromHexString('#3f4576'),
    hemiGround: Color3.FromHexString('#151626'),
    hemiIntensity: 0.39,
    keyDiffuse: Color3.FromHexString('#556088'),
    keySpecular: Color3.FromHexString('#6c7896'),
    keyIntensity: 0.82,
    skyTop: Color3.FromHexString('#081028'),
    skyUpper: Color3.FromHexString('#111a40'),
    skyMid: Color3.FromHexString('#2c2a58'),
    skyHorizon: Color3.FromHexString('#6f3a55'),
    skyBelow: Color3.FromHexString('#262a52'),
    cloudDiffuse: Color3.FromHexString('#42385e'),
    cloudEmissive: Color3.FromHexString('#1b1830'),
    mistBase: Color3.FromHexString('#26284c'),
    mistSun: Color3.FromHexString('#4e3556'),
    mistAlphaScale: 0.64,
  },
  {
    // 20:24 — Noite: azul profundo com luar, estrelas e glow frio
    hour: 20.4,
    clearColor: Color3.FromHexString('#101830'),
    fogColor: Color3.FromHexString('#101830'),
    fogDensity: 0.001,
    envIntensity: 0.125,
    hemiDiffuse: Color3.FromHexString('#2f4267'),
    hemiGround: Color3.FromHexString('#0f1524'),
    hemiIntensity: 0.34,
    keyDiffuse: Color3.FromHexString('#45578a'),
    keySpecular: Color3.FromHexString('#60739b'),
    keyIntensity: 0.68,
    skyTop: Color3.FromHexString('#060c20'),
    skyUpper: Color3.FromHexString('#0a152e'),
    skyMid: Color3.FromHexString('#10203f'),
    skyHorizon: Color3.FromHexString('#1a3055'),
    skyBelow: Color3.FromHexString('#0e1a30'),
    cloudDiffuse: Color3.FromHexString('#23324e'),
    cloudEmissive: Color3.FromHexString('#0e1626'),
    mistBase: Color3.FromHexString('#13203a'),
    mistSun: Color3.FromHexString('#24395f'),
    mistAlphaScale: 0.58,
  },
  {
    // 22:00 — Noite alta: índigo profundo, estrelas no auge
    hour: 22.0,
    clearColor: Color3.FromHexString('#0c1226'),
    fogColor: Color3.FromHexString('#0c1226'),
    fogDensity: 0.001,
    envIntensity: 0.108,
    hemiDiffuse: Color3.FromHexString('#2a3a5e'),
    hemiGround: Color3.FromHexString('#0d1320'),
    hemiIntensity: 0.31,
    keyDiffuse: Color3.FromHexString('#3d4f76'),
    keySpecular: Color3.FromHexString('#54668b'),
    keyIntensity: 0.6,
    skyTop: Color3.FromHexString('#040a1c'),
    skyUpper: Color3.FromHexString('#071129'),
    skyMid: Color3.FromHexString('#0b1a3a'),
    skyHorizon: Color3.FromHexString('#142a4e'),
    skyBelow: Color3.FromHexString('#0a152b'),
    cloudDiffuse: Color3.FromHexString('#1c2944'),
    cloudEmissive: Color3.FromHexString('#0a111f'),
    mistBase: Color3.FromHexString('#0c172c'),
    mistSun: Color3.FromHexString('#1a2a48'),
    mistAlphaScale: 0.52,
  },
  {
    // 23:12 — Rumo à madrugada: fecha o ciclo de volta ao estado de 00:00
    hour: 23.2,
    clearColor: Color3.FromHexString('#0a1022'),
    fogColor: Color3.FromHexString('#0a1022'),
    fogDensity: 0.00102,
    envIntensity: 0.094,
    hemiDiffuse: Color3.FromHexString('#243354'),
    hemiGround: Color3.FromHexString('#0a0f1c'),
    hemiIntensity: 0.28,
    keyDiffuse: Color3.FromHexString('#35476c'),
    keySpecular: Color3.FromHexString('#4b5e84'),
    keyIntensity: 0.53,
    skyTop: Color3.FromHexString('#050a1b'),
    skyUpper: Color3.FromHexString('#07122a'),
    skyMid: Color3.FromHexString('#0c1937'),
    skyHorizon: Color3.FromHexString('#142647'),
    skyBelow: Color3.FromHexString('#0a1426'),
    cloudDiffuse: Color3.FromHexString('#17223a'),
    cloudEmissive: Color3.FromHexString('#09111e'),
    mistBase: Color3.FromHexString('#0c1629'),
    mistSun: Color3.FromHexString('#182640'),
    mistAlphaScale: 0.47,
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

  // Sun/moon glow values fade smoothly instead of popping at the visibility cutoffs
  const sunGlowFade = smoothstep01((sunElev + 0.15) / 0.07);
  out.sunGlowIntensity = (1.05 + Math.max(0, 1 - sunElev * 1.15) * 0.72) * sunGlowFade;
  const moonElev = out.moonDir.y;
  const moonGlowFade = smoothstep01((moonElev + 0.15) / 0.07);
  out.moonGlowIntensity = (0.45 + out.nightFactor * 1.05) * moonGlowFade;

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
    const w = sunsetW * 0.66;
    // alpenglow: rose/peach horizon, rose-lilac mid sky, violet zenith
    tintColorMix(out.skyTop, 0.16, 0.11, 0.34, w);
    tintColorMix(out.skyUpper, 0.3, 0.18, 0.45, w);
    tintColorMix(out.skyMid, 0.82, 0.4, 0.56, w);
    tintColorMix(out.skyHorizon, 1.0, 0.68, 0.68, w);
    tintColorMix(out.skyBelow, 0.9, 0.62, 0.68, w);
    tintColorMix(out.clearColor, 0.88, 0.57, 0.66, w);
    tintColorMix(out.fogColor, 0.82, 0.56, 0.66, w);
    tintColorMix(out.cloudDiffuse, 1.0, 0.78, 0.82, w);
    tintColorMix(out.cloudEmissive, 0.46, 0.27, 0.38, w);
    tintColorMix(out.mistBase, 0.8, 0.56, 0.68, w);
    tintColorMix(out.mistSun, 1.0, 0.74, 0.68, w);
    tintColorMix(out.hemiDiffuse, 0.62, 0.46, 0.74, w * 0.35);
  }
}

interface SkySceneLinks {
  skyMat: ShaderMaterial | null;
  state: DayNightState | null;
  cloudMats: StandardMaterial[];
  sunMat: PBRMaterial | null;
}

const skySceneLinks = new WeakMap<Scene, SkySceneLinks>();

function getSkySceneLinks(scene: Scene): SkySceneLinks {
  let links = skySceneLinks.get(scene);
  if (!links) {
    links = { skyMat: null, state: null, cloudMats: [], sunMat: null };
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

      // Layered vertical gradient packed into the gameplay-visible elevation band:
      // horizon glow (0-1 deg) -> mid band (~1-8 deg) -> upper (~5-17 deg) -> zenith
      vec3 col = mix(uSkyHorizon, uSkyMid, smoothstep(0.0, 0.075, e));
      col = mix(col, uSkyUpper, smoothstep(0.05, 0.175, e));
      col = mix(col, uSkyTop, smoothstep(0.145, 0.44, e));

      // Sun-side atmospheric scattering: wide warm lobe hugging the horizon + tight corona
      float sunDot = max(dot(d, uSunDir), 0.0);
      float sunVis = smoothstep(-0.12, 0.02, uSunDir.y);
      vec3 scatterTint = mix(uSkyMid, uSkyHorizon, 0.55);
      float horizonWeight = 1.0 - smoothstep(0.03, 0.55, e);
      col += scatterTint * pow(sunDot, 3.0) * (0.08 + 0.40 * horizonWeight) * (0.35 + 0.65 * sunVis);
      col += mix(vec3(1.0, 0.95, 0.84), uSkyHorizon, 0.5) * pow(sunDot, 26.0) * 0.34 * uSunGlow * sunVis;

      // Anti-solar twilight: belt of Venus above an earth-shadow wedge (dawn & dusk only)
      vec2 flatDir = normalize(d.xz + vec2(1e-4));
      float anti = max(dot(flatDir, -normalize(uSunDir.xz + vec2(1e-4))), 0.0);
      float anti2 = anti * anti;
      float sunLow = 1.0 - smoothstep(0.02, 0.30, abs(uSunDir.y));
      float beltBand = (1.0 - smoothstep(0.06, 0.36, e)) * smoothstep(0.0, 0.05, e);
      col += mix(uSkyMid, uSkyHorizon, 0.5) * anti2 * beltBand * sunLow * 0.5 * (1.0 - uNight * 0.75);
      col *= 1.0 - anti2 * (1.0 - smoothstep(0.0, 0.09, e)) * sunLow * 0.28 * (1.0 - uNight);

      // Moon: cold halo + broad moonlit scatter over the night-dome horizon
      float moonDot = max(dot(d, uMoonDir), 0.0);
      float moonVis = smoothstep(-0.10, 0.04, uMoonDir.y);
      float moonHalo = pow(moonDot, 90.0) * 0.9 + pow(moonDot, 9.0) * 0.2;
      col += vec3(0.58, 0.73, 1.0) * moonHalo * min(uMoonGlow, 1.7) * moonVis * 0.5;

      // Milky Way haze tracing the same band that holds the star-field's dense cluster
      if (uStarAlpha > 0.01 && d.y > 0.01) {
        float theta = atan(d.z, d.x);
        float bandCenter = 0.36 + 0.32 * sin(theta + 0.65);
        float band = exp(-pow((d.y - bandCenter) / 0.075, 2.0));
        float streaks = 0.55 + 0.45 * sin(theta * 15.0 + d.y * 42.0) * sin(theta * 5.0 - d.y * 21.0 + 1.7);
        col += vec3(0.30, 0.36, 0.60) * band * (0.22 + 0.55 * streaks) * uStarAlpha * 0.22;
      }

      // Below the horizon the dome melts into fog/valley color; above it the last degrees
      // are washed with fog so distant fogged terrain meets the sky without a seam.
      if (d.y < 0.0) {
        col = mix(uSkyHorizon, uFogColor, smoothstep(0.0, 0.025, -d.y));
        col = mix(col, uSkyBelow, smoothstep(0.05, 0.28, -d.y));
      } else {
        col = mix(col, uFogColor, exp(-d.y * 24.0) * 0.5);
      }

      // sRGB palette -> linear HDR (pipeline applies ACES + exposure); relative dither kills banding
      vec3 lin = pow(max(col, 0.0), vec3(2.2));
      float lum = dot(lin, vec3(0.3333));
      lin += (skyHash(gl_FragCoord.xy) - 0.5) * (0.003 + 0.02 * lum);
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
      links.sunMat.emissiveColor.copyFromFloats(1.0, 0.93 - t * 0.44, 0.86 - t * 0.66);
      links.sunMat.albedoColor.copyFrom(links.sunMat.emissiveColor);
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

export function criarNuvensLowPoly(scene: Scene): { mesh: Mesh; mat: StandardMaterial } | null {
  const cloudMat = new StandardMaterial('lowPolyCloudMat', scene);
  cloudMat.diffuseColor = Color3.FromHexString('#ffd6b3');
  cloudMat.emissiveColor = Color3.FromHexString('#6b4735');
  cloudMat.specularColor = Color3.Black();
  cloudMat.fogEnabled = false;
  cloudMat.maxSimultaneousLights = 2;
  cloudMat.alpha = 0.56;
  cloudMat.disableDepthWrite = true;
  getSkySceneLinks(scene).cloudMats.push(cloudMat);

  const cloudParts: Mesh[] = [];
  // 6 volumetric low-poly clouds evenly distributed across the visible sunset sky band (7°-15° above horizon)
  const cloudConfigs = [
    // Low horizon deck: reads as sunlit silhouettes through sunrise, golden hour and dusk
    { az: 0.56, dist: 255, y: 42, puffs: 4, spread: 25, scale: 1.06 },
    { az: 1.24, dist: 270, y: 48, puffs: 4, spread: 28, scale: 1.12 },
    { az: 2.06, dist: 262, y: 38, puffs: 3, spread: 22, scale: 0.98 },
    { az: 3.16, dist: 278, y: 54, puffs: 4, spread: 29, scale: 1.14 },
    { az: 4.24, dist: 258, y: 40, puffs: 3, spread: 21, scale: 0.96 },
    { az: 5.36, dist: 266, y: 50, puffs: 4, spread: 26, scale: 1.08 },
    // Higher mid-sky decks: give the daytime/dawn dome structure so it never reads as one stretched gradient
    { az: 0.92, dist: 470, y: 168, puffs: 5, spread: 64, scale: 1.85 },
    { az: 2.72, dist: 520, y: 205, puffs: 5, spread: 76, scale: 2.05 },
    { az: 4.62, dist: 485, y: 176, puffs: 4, spread: 58, scale: 1.75 },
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

      // Dynamic day/night valley mist driven by atmospheric keyframes
      float sunScatter = clamp(pow(sunDot, 2.2) * 0.75 + uWarmBias * 0.18, 0.0, 1.0);
      vec3 mistCol = mix(uMistBaseColor, uMistSunColor, sunScatter);
      mistCol += uMistSunColor * (0.24 * pow(sunDot, 6.0) + 0.20 * pow(sunDot, 14.0) + 0.14 * smoothstep(0.25, 0.72, v));

      float alpha = clamp(heightProfile * softBand * uLayerAlpha * uAlphaScale, 0.0, 0.58);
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

          // Horizon scattering glow on the sun side + crisp studio horizon belt for metallic panels
          const sunDirDot = Math.max(0, dx * sunC.x + dy * sunC.y + dz * sunC.z);
          const glow = Math.pow(sunDirDot, 5) * 0.55 * sunRise * Math.min(1, sunPower + 0.15);
          r += 255 * glow * 0.95;
          g += 170 * glow * 0.85;
          b += 90 * glow * 0.6;

          const horizonRim = Math.exp(-elev * 12.0) * 0.14 * (1 - nightAmt * 0.55);
          r = r * (1 - horizonRim) + Math.min(255, horR * 1.08 + 16) * horizonRim;
          g = g * (1 - horizonRim) + Math.min(255, horG * 1.08 + 15) * horizonRim;
          b = b * (1 - horizonRim) + Math.min(255, horB * 1.08 + 14) * horizonRim;

          const ridge =
            0.055 +
            0.032 * Math.abs(Math.sin(az * 4.5 + 0.6)) +
            0.014 * Math.cos(az * 11.0);
          if (elev < ridge) {
            const mMix = 0.50 * (1 - nightAmt * 0.55);
            r = r * (1 - mMix) + (midR * 0.80) * mMix;
            g = g * (1 - mMix) + (midG * 0.74) * mMix;
            b = b * (1 - mMix) + (midB * 0.70) * mMix;
          }
        } else {
          const gMix = Math.min(1, -elev * 2.6);
          // Below horizon: balanced ground bounce keeps lower body panels from turning muddy brown
          r = belR * (1 - gMix) + gndR * 0.88 * gMix;
          g = belG * (1 - gMix) + gndG * 0.88 * gMix;
          b = belB * (1 - gMix) + gndB * 0.88 * gMix;
        }

        const sunDot = Math.max(0, dx * sunC.x + dy * sunC.y + dz * sunC.z);
        const sunSpec =
          (Math.pow(sunDot, 76) * 200 + Math.pow(sunDot, 9) * 56) * sunRise * Math.min(1.2, sunPower);
        const moonDot = Math.max(0, dx * moonC.x + dy * moonC.y + dz * moonC.z);
        const moonSpec = Math.pow(moonDot, 68) * 72 * nightAmt;
        const lampRing =
          dy > 0.34 && dy < 0.78
            ? Math.pow(Math.max(0, Math.cos(az * 6.0)), 16) * 32 * (1 - nightAmt * 0.75)
            : 0;

        buf[idx] = Math.min(255, Math.max(0, Math.round(r + sunSpec + moonSpec * 0.75 + lampRing)));
        buf[idx + 1] = Math.min(255, Math.max(0, Math.round(g + sunSpec * 0.74 + moonSpec * 0.86 + lampRing * 0.80)));
        buf[idx + 2] = Math.min(255, Math.max(0, Math.round(b + sunSpec * 0.42 + moonSpec + lampRing * 0.58)));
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