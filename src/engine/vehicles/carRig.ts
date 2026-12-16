import {
  AbstractMesh,
  Color3,
  DynamicTexture,
  Effect,
  Engine,
  Material,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Quaternion,
  Scene,
  ShaderMaterial,
  TransformNode,
  Vector3,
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

export const FRONT_RADIUS = 0.345;
export const REAR_RADIUS = 0.355;
export const TAILLIGHT_NORMAL_EMISSIVE = Color3.FromHexString('#b80a00');
export const TAILLIGHT_BRAKE_EMISSIVE = Color3.FromHexString('#ff1100');

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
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

  if (bodyShell && !isBaja && !isPorsche && !meshByName('Underbody_Floorpan')) {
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
        // Low-poly Porsche Silver: crisp flat-shaded facets without glossy blur
        mat.albedoColor = Color3.FromHexString('#c4cbd6');
        mat.metallic = 0.24;
        mat.roughness = 0.26;
        mat.clearCoat.isEnabled = false;
        mat.directIntensity = 1.38;
        mat.environmentIntensity = 0.68;
        mat.specularIntensity = 1.24;
      } else if (mat.name === 'paint') {
        // Replace dark gunmetal/lead (metallic=1.0, baseColor ~0.09) with crisp bright Porsche Silver metallic
        mat.albedoColor = Color3.FromHexString('#c4cbd6');
        mat.metallic = 0.30;
        mat.roughness = 0.26;
        mat.ambientTextureStrength = 0.45;
        mat.clearCoat.isEnabled = false;
        mat.directIntensity = 1.42;
        mat.environmentIntensity = 0.78;
        mat.specularIntensity = 1.28;
      } else if (mat.name === 'coat') {
        // Original coat mesh blends a dark grey surface grime texture over the whole shell
        mat.albedoColor = Color3.White();
        mat.alpha = 0.04;
        mat.environmentIntensity = 1.15;
      } else if (mat.name.endsWith('Wheel_PorscheGunmetal')) {
        mat.albedoColor = Color3.FromHexString('#1e222a');
        mat.metallic = 0.62;
        mat.roughness = 0.30;
        mat.environmentIntensity = 1.18;
      } else if (mat.name.endsWith('Wheel_MachinedLip') || mat.name.endsWith('Chrome_Mirror')) {
        mat.metallic = 0.90;
        mat.roughness = 0.16;
        mat.environmentIntensity = 1.35;
      } else if (mat.name.endsWith('Brake_CaliperRed')) {
        mat.albedoColor = Color3.FromHexString('#c9140e');
        mat.metallic = 0.28;
        mat.roughness = 0.28;
      } else if (mat.name.endsWith('Trim_RedReflector')) {
        mat.albedoColor = Color3.FromHexString('#620504');
        mat.metallic = 0.14;
        mat.roughness = 0.18;
        mat.emissiveColor = Color3.FromHexString('#360301');
        mat.emissiveIntensity = 0.28;
        mat.environmentIntensity = 1.10;
      } else if (mat.name === '930_rim') {
        scaleAlbedo(mat, 1.32);
        mat.metallic = 0.78;
        if (typeof mat.roughness === 'number') {
          mat.roughness = Math.min(mat.roughness, 0.40);
        }
        mat.environmentIntensity = 1.38;
        mat.specularIntensity = 1.4;
      } else if (mat.name === '930_chromes') {
        scaleAlbedo(mat, 1.25);
        if (typeof mat.roughness === 'number') {
          mat.roughness = Math.min(mat.roughness, 0.35);
        }
        mat.environmentIntensity = 1.38;
      } else if (mat.name === '930_plastics') {
        scaleAlbedo(mat, 1.44);
        mat.environmentIntensity = 1.04;
      } else if (mat.name === '930_tire') {
        scaleAlbedo(mat, 1.45);
        mat.environmentIntensity = 1.02;
      } else if (mat.name === '930_stickers') {
        scaleAlbedo(mat, 1.42);
        mat.environmentIntensity = 1.22;
      } else if (mat.name === 'plate') {
        scaleAlbedo(mat, 1.55);
        mat.environmentIntensity = 1.06;
      } else if (mat.name === '930_wunderbaum') {
        scaleAlbedo(mat, 1.38);
        mat.environmentIntensity = 1.02;
      } else if (mat.name === 'glass') {
        mat.directIntensity = 1.55;
        mat.environmentIntensity = 1.60;
        mat.specularIntensity = 1.55;
      } else if (mat.name === 'black' || mat.name === 'material_0') {
        mat.directIntensity = 1.48;
        mat.environmentIntensity = 0.86;
      } else {
        mat.environmentIntensity = 1.15;
      }

      if (mat.name.endsWith('Lamp_Headlight_930')) {
        mat.emissiveColor = Color3.FromHexString('#ffefd1');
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
  } else {
    upgradeChallengerPaintAndGlass(rootNode);
    upgradeChallengerGeometryAndOutlines(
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
        mat.environmentIntensity = 0.504;
        mat.directIntensity = 1.26;
      }
    }

    const getEmissiveMat = (meshName: string, defaultHex: string): PBRMaterial | null => {
      const m = meshByName(meshName);
      if (!m || !(m.material instanceof PBRMaterial)) return null;
      if (m.material.emissiveColor.r === 0 && m.material.emissiveColor.g === 0 && m.material.emissiveColor.b === 0) {
        m.material.emissiveColor = Color3.FromHexString(defaultHex);
      }
      if (meshName === 'HeadlightLamps') {
        m.material.backFaceCulling = true;
        if (isI30) {
          m.material.albedoColor = Color3.FromHexString('#f4f9ff');
          m.material.emissiveColor = Color3.FromHexString('#ffffff');
          m.material.emissiveIntensity = 1.55;
        } else {
          m.material.albedoColor = Color3.FromHexString('#fff6e5');
          m.material.emissiveColor = Color3.FromHexString('#ffefd1');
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
      taillightMat.albedoColor = Color3.FromHexString('#420200');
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
  const hasCustomLights = isPorsche;
  const markerMat = hasCustomLights
    ? null
    : (() => {
        const m = meshByName('MarkerLamps');
        if (!m || !(m.material instanceof PBRMaterial)) return null;
        if (m.material.emissiveColor.r === 0 && m.material.emissiveColor.g === 0 && m.material.emissiveColor.b === 0) {
          m.material.emissiveColor = Color3.FromHexString('#f59e0b');
        }
        return m.material;
      })();
  const rearMarkerMat = hasCustomLights
    ? null
    : (() => {
        const m = meshByName('RearSideMarkers');
        if (!m || !(m.material instanceof PBRMaterial)) return null;
        if (m.material.emissiveColor.r === 0 && m.material.emissiveColor.g === 0 && m.material.emissiveColor.b === 0) {
          m.material.emissiveColor = Color3.FromHexString('#dc2626');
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
        vec3 centerW = (world * vec4(position, 1.0)).xyz;
        vec3 toCam = uCamPos - centerW;
        float distToCam = length(toCam);
        vec3 dirToCam = distToCam > 0.001 ? toCam / distToCam : vec3(0.0, 0.0, 1.0);
        vec3 fwdW = normalize((world * vec4(0.0, 0.0, 1.0, 0.0)).xyz);
        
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
