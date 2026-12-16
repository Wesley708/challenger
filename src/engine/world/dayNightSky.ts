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
