import {
  Camera,
  Color3,
  Effect,
  Engine,
  Matrix,
  Mesh,
  MeshBuilder,
  Scene,
  ShaderMaterial,
  TransformNode,
  Vector3,
} from '@babylonjs/core';
import { getActiveMapDef } from '../world/mapDefs';
import { ROAD_WIDTH, distToRoadXZ, groundHeightAt, isOverBridgeDeck } from '../world/mapLayout';
import { SUN_DIR } from '../world/dayNightSky';

/**
 * Fumaça de pneu / poeira ciente do solo.
 *
 * Emissores partem dos pontos de contato reais dos 4 pneus (geometria do spec do carro),
 * e os gatilhos usam telemetria física do controlador:
 *  - deslizamento lateral por eixo: sin(ângulo de deriva) ponderado pela saturação de grip;
 *  - deslizamento longitudinal: spin de tração (roda motriz) ou travamento de freio/trava de mão;
 *  - limiares e intensidade variam conforme o solo sob cada pneu (asfalto, concreto, zebra,
 *    cascalho, grama/terra, areia, neve e gelo).
 *
 * Renderização: 1 draw call para fumaça/poeira (billboards instanciados com shader próprio)
 * e 1 draw call para pedriscos/grãos (caixas low-poly instanciadas). Pools reciclados por
 * cursor circular — sem alocações por frame.
 */

export type GroundSurfaceKind =
  | 'asphalt'
  | 'concrete'
  | 'curb'
  | 'gravel'
  | 'dirt'
  | 'sand'
  | 'snow'
  | 'ice';

export interface TireSmokeVehicleSource {
  id: string;
  root: TransformNode;
  isPlayer: boolean;
  /** Velocidade longitudinal assinada (m/s) e velocidade lateral local (m/s). */
  speed: number;
  latVel: number;
  throttle: number;
  brake: number;
  handbrake: boolean;
  /** Geometria real dos eixos (espaço local do root, y=0 no contato do pneu). */
  frontHalfTrack: number;
  rearHalfTrack: number;
  frontTireZ: number;
  rearTireZ: number;
  frontHalfTireW: number;
  rearHalfTireW: number;
  /** Telemetria física 0..1+ por eixo. */
  frontLatSlip: number;
  rearLatSlip: number;
  frontLongSlip: number;
  rearLongSlip: number;
  frontGripUse: number;
  rearGripUse: number;
  tireHeatFront: number;
  tireHeatRear: number;
}

interface SurfaceProfile {
  kind: GroundSurfaceKind;
  baseR: number;
  baseG: number;
  baseB: number;
  accR: number;
  accG: number;
  accB: number;
  /** Limiar de deslizamento lateral (sin do ângulo de deriva já ponderado pelo grip). */
  latThreshold: number;
  latRange: number;
  /** Limiar de deslizamento longitudinal (spin de tração / travamento). */
  longThreshold: number;
  longRange: number;
  /** Poeira/serviço de rolamento em solos soltos (0 = nenhum, como no asfalto). */
  rolling: number;
  emitScale: number;
  alphaScale: number;
  sizeScale: number;
  lifeScale: number;
  buoyancy: number;
  drag: number;
  /** Fração da velocidade do carro herdada pela fumaça e impulsos para trás / cima / fora. */
  velocityInherit: number;
  backKick: number;
  upKick: number;
  outKick: number;
  /** Pedriscos/grãos (0 = só fumaça). */
  debrisRate: number;
  debrisSize: number;
  debrisGravity: number;
  debrisR: number;
  debrisG: number;
  debrisB: number;
}

interface SmokeParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  startScale: number;
  endScale: number;
  aspectX: number;
  aspectY: number;
  rot: number;
  rotVel: number;
  r: number;
  g: number;
  b: number;
  peakAlpha: number;
  drag: number;
  buoyancy: number;
  seed: number;
  distSq: number;
}

interface DebrisParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  groundY: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  sx: number;
  sy: number;
  sz: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  spinX: number;
  spinY: number;
  spinZ: number;
  r: number;
  g: number;
  b: number;
  gravity: number;
  bounced: boolean;
}

interface VehicleEmitState {
  puffAccum: Float32Array;
  debrisAccum: Float32Array;
}

const MAX_PUFFS_DESKTOP = 520;
const MAX_PUFFS_LOW = 260;
const MAX_DEBRIS_DESKTOP = 180;
const MAX_DEBRIS_LOW = 90;

const HALF_ROAD = ROAD_WIDTH * 0.5; // 7.25 m
const CURB_OUTER = HALF_ROAD + 1.08 * 1.2; // 8.55 m (zebra)
const GRAVEL_OUTER = CURB_OUTER + 2.2; // 10.75 m (cascalho/ombro)

const _camFwd = new Vector3();

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

function linearRgb(hex: string): [number, number, number] {
  const c = Color3.FromHexString(hex).toLinearSpace();
  return [c.r, c.g, c.b];
}

function makeProfile(
  kind: GroundSurfaceKind,
  baseHex: string,
  accentHex: string,
  params: {
    latThreshold: number;
    latRange: number;
    longThreshold: number;
    longRange: number;
    rolling: number;
    emitScale: number;
    alphaScale: number;
    sizeScale: number;
    lifeScale: number;
    buoyancy: number;
    drag: number;
    velocityInherit: number;
    backKick: number;
    upKick: number;
    outKick: number;
    debrisRate: number;
    debrisSize: number;
    debrisGravity: number;
    debrisHex: string;
  },
): SurfaceProfile {
  const [baseR, baseG, baseB] = linearRgb(baseHex);
  const [accR, accG, accB] = linearRgb(accentHex);
  const [debrisR, debrisG, debrisB] = linearRgb(params.debrisHex);
  return {
    kind,
    baseR,
    baseG,
    baseB,
    accR,
    accG,
    accB,
    latThreshold: params.latThreshold,
    latRange: params.latRange,
    longThreshold: params.longThreshold,
    longRange: params.longRange,
    rolling: params.rolling,
    emitScale: params.emitScale,
    alphaScale: params.alphaScale,
    sizeScale: params.sizeScale,
    lifeScale: params.lifeScale,
    buoyancy: params.buoyancy,
    drag: params.drag,
    velocityInherit: params.velocityInherit,
    backKick: params.backKick,
    upKick: params.upKick,
    outKick: params.outKick,
    debrisRate: params.debrisRate,
    debrisSize: params.debrisSize,
    debrisGravity: params.debrisGravity,
    debrisR,
    debrisG,
    debrisB,
  };
}

// Perfis por tipo de solo. Asfalto exige derrapagem forte; solos soltos disparam fácil
// e ainda levantam um rastro leve de poeira/neve em velocidade.
const PROFILES: Record<GroundSurfaceKind, SurfaceProfile> = {
  asphalt: makeProfile('asphalt', '#e7edf6', '#c9d3e2', {
    latThreshold: 0.19,
    latRange: 0.3,
    longThreshold: 0.42,
    longRange: 0.38,
    rolling: 0,
    emitScale: 1.0,
    alphaScale: 0.56,
    sizeScale: 1.12,
    lifeScale: 1.25,
    buoyancy: 0.85,
    drag: 1.45,
    velocityInherit: 0.84,
    backKick: 0.75,
    upKick: 1.35,
    outKick: 0.9,
    debrisRate: 0,
    debrisSize: 0.03,
    debrisGravity: 1,
    debrisHex: '#3a3a3a',
  }),
  concrete: makeProfile('concrete', '#dcdad2', '#c4c1b6', {
    latThreshold: 0.2,
    latRange: 0.3,
    longThreshold: 0.54,
    longRange: 0.42,
    rolling: 0,
    emitScale: 0.9,
    alphaScale: 0.5,
    sizeScale: 1.1,
    lifeScale: 1.08,
    buoyancy: 0.72,
    drag: 1.55,
    velocityInherit: 0.82,
    backKick: 0.65,
    upKick: 1.2,
    outKick: 0.82,
    debrisRate: 0.05,
    debrisSize: 0.018,
    debrisGravity: 1,
    debrisHex: '#a9a69c',
  }),
  curb: makeProfile('curb', '#d2d0c8', '#b9b2a3', {
    latThreshold: 0.17,
    latRange: 0.28,
    longThreshold: 0.46,
    longRange: 0.42,
    rolling: 0.08,
    emitScale: 0.9,
    alphaScale: 0.44,
    sizeScale: 1.0,
    lifeScale: 0.95,
    buoyancy: 0.6,
    drag: 1.65,
    velocityInherit: 0.8,
    backKick: 0.6,
    upKick: 1.1,
    outKick: 0.78,
    debrisRate: 0.18,
    debrisSize: 0.018,
    debrisGravity: 1,
    debrisHex: '#9e9789',
  }),
  gravel: makeProfile('gravel', '#d0bfa1', '#b6a486', {
    latThreshold: 0.075,
    latRange: 0.2,
    longThreshold: 0.2,
    longRange: 0.36,
    rolling: 0.42,
    emitScale: 1.15,
    alphaScale: 0.46,
    sizeScale: 1.04,
    lifeScale: 0.98,
    buoyancy: 0.45,
    drag: 1.75,
    velocityInherit: 0.78,
    backKick: 0.72,
    upKick: 1.25,
    outKick: 1.0,
    debrisRate: 1.15,
    debrisSize: 0.055,
    debrisGravity: 1.1,
    debrisHex: '#93866f',
  }),
  dirt: makeProfile('dirt', '#8c7b59', '#74694a', {
    latThreshold: 0.085,
    latRange: 0.2,
    longThreshold: 0.22,
    longRange: 0.36,
    rolling: 0.36,
    emitScale: 1.05,
    alphaScale: 0.5,
    sizeScale: 1.14,
    lifeScale: 1.08,
    buoyancy: 0.46,
    drag: 1.65,
    velocityInherit: 0.78,
    backKick: 0.68,
    upKick: 1.2,
    outKick: 0.95,
    debrisRate: 0.45,
    debrisSize: 0.05,
    debrisGravity: 1.15,
    debrisHex: '#6d6047',
  }),
  sand: makeProfile('sand', '#dcc08d', '#c9a874', {
    latThreshold: 0.065,
    latRange: 0.18,
    longThreshold: 0.18,
    longRange: 0.34,
    rolling: 0.44,
    emitScale: 1.2,
    alphaScale: 0.48,
    sizeScale: 1.26,
    lifeScale: 1.16,
    buoyancy: 0.48,
    drag: 1.5,
    velocityInherit: 0.78,
    backKick: 0.7,
    upKick: 1.3,
    outKick: 1.05,
    debrisRate: 0.35,
    debrisSize: 0.042,
    debrisGravity: 0.9,
    debrisHex: '#c2a271',
  }),
  snow: makeProfile('snow', '#a6c6e0', '#7ea3c3', {
    latThreshold: 0.04,
    latRange: 0.15,
    longThreshold: 0.1,
    longRange: 0.28,
    rolling: 0.4,
    emitScale: 1.3,
    alphaScale: 0.62,
    sizeScale: 1.42,
    lifeScale: 0.84,
    buoyancy: 0.3,
    drag: 1.8,
    velocityInherit: 0.82,
    backKick: 0.75,
    upKick: 1.5,
    outKick: 1.05,
    debrisRate: 0.65,
    debrisSize: 0.045,
    debrisGravity: 0.78,
    debrisHex: '#9bbcd9',
  }),
  ice: makeProfile('ice', '#e9f3fb', '#cfe4f4', {
    latThreshold: 0.032,
    latRange: 0.14,
    longThreshold: 0.085,
    longRange: 0.26,
    rolling: 0.22,
    emitScale: 1.1,
    alphaScale: 0.46,
    sizeScale: 1.12,
    lifeScale: 0.8,
    buoyancy: 0.26,
    drag: 1.7,
    velocityInherit: 0.8,
    backKick: 0.72,
    upKick: 1.25,
    outKick: 0.98,
    debrisRate: 0.22,
    debrisSize: 0.026,
    debrisGravity: 1.0,
    debrisHex: '#cfe4f4',
  }),
};

function sortPuffsBackToFront(a: SmokeParticle, b: SmokeParticle): number {
  return b.distSq - a.distSq;
}

function registerTireSmokeShaders() {
  if (Effect.ShadersStore['tireSmokeVertexShader']) return;

  Effect.ShadersStore['tireSmokeVertexShader'] = `
    precision highp float;

    attribute vec3 position;
    attribute vec4 world0;
    attribute vec4 world1;
    attribute vec4 world2;
    attribute vec4 world3;
    attribute vec4 aSmokeColor;
    attribute vec4 aSmokeParam;

    uniform mat4 viewProjection;

    varying vec2 vQuadUv;
    varying vec3 vWorldPos;
    varying vec4 vSmokeColor;
    varying vec4 vSmokeParam;

    void main(void) {
      mat4 instanceWorld = mat4(world0, world1, world2, world3);
      vec4 worldPos = instanceWorld * vec4(position, 1.0);

      vQuadUv = position.xy * 2.0;
      vWorldPos = worldPos.xyz;
      vSmokeColor = aSmokeColor;
      vSmokeParam = aSmokeParam;

      gl_Position = viewProjection * worldPos;
    }
  `;

  Effect.ShadersStore['tireSmokeFragmentShader'] = `
    precision highp float;

    varying vec2 vQuadUv;
    varying vec3 vWorldPos;
    varying vec4 vSmokeColor;
    varying vec4 vSmokeParam;

    uniform vec3 uSunDir;
    uniform vec3 uCameraPos;
    uniform vec3 uFogColor;
    uniform float uFogDensity;
    uniform float uHdrMode;

    vec3 acesApprox(vec3 x) {
      return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
    }

    void main(void) {
      float dist = length(vQuadUv);
      if (dist >= 1.0) discard;

      float ageNorm = vSmokeParam.x;
      float seed = vSmokeParam.w * 6.2831853;

      // Nuvem macia com borda irregular (sem textura): queda radial suave + sopro procedural
      float radialFalloff = exp(-(dist * dist) * 3.4) * (1.0 - smoothstep(0.56, 1.0, dist));
      float wisp = 0.84 + 0.16 * sin(vQuadUv.x * 4.4 + seed + ageNorm * 2.3)
                         * cos(vQuadUv.y * 4.1 - seed * 1.3);
      float alpha = clamp(vSmokeColor.a * radialFalloff * wisp, 0.0, 1.0);
      if (alpha < 0.004) discard;

      // Iluminação direcional suave (topo mais quente, base mais fria)
      float topLight = clamp(vQuadUv.y * 0.5 + 0.5, 0.0, 1.0);
      vec3 shadowTint = vSmokeColor.rgb * vec3(0.78, 0.80, 0.86);
      vec3 sunTint = vSmokeColor.rgb * vec3(1.05, 1.03, 0.98);
      vec3 litColor = mix(shadowTint, sunTint, smoothstep(0.15, 0.88, topLight));

      float camDist = length(vWorldPos - uCameraPos);
      float fogFactor = exp(-pow(camDist * uFogDensity, 2.0));
      vec3 outColor = mix(uFogColor, litColor, fogFactor);

      if (uHdrMode < 0.5) {
        outColor = acesApprox(outColor * 1.04);
        outColor = pow(outColor, vec3(1.0 / 2.2));
      }

      gl_FragColor = vec4(outColor, alpha);
    }
  `;

  Effect.ShadersStore['tireDebrisVertexShader'] = `
    precision highp float;

    attribute vec3 position;
    attribute vec3 normal;
    attribute vec4 world0;
    attribute vec4 world1;
    attribute vec4 world2;
    attribute vec4 world3;
    attribute vec4 aDebrisColor;

    uniform mat4 viewProjection;

    varying vec3 vNormal;
    varying vec3 vWorldPos;
    varying vec4 vDebrisColor;

    void main(void) {
      mat4 instanceWorld = mat4(world0, world1, world2, world3);
      vec4 worldPos = instanceWorld * vec4(position, 1.0);
      vWorldPos = worldPos.xyz;
      vNormal = normalize(mat3(instanceWorld) * normal);
      vDebrisColor = aDebrisColor;
      gl_Position = viewProjection * worldPos;
    }
  `;

  Effect.ShadersStore['tireDebrisFragmentShader'] = `
    precision highp float;

    varying vec3 vNormal;
    varying vec3 vWorldPos;
    varying vec4 vDebrisColor;

    uniform vec3 uSunDir;
    uniform vec3 uCameraPos;
    uniform vec3 uFogColor;
    uniform float uFogDensity;
    uniform float uHdrMode;

    void main(void) {
      vec3 n = normalize(vNormal);
      float ndl = clamp(dot(n, normalize(uSunDir)), 0.0, 1.0);
      float light = 0.62 + 0.5 * ndl;
      vec3 color = vDebrisColor.rgb * light;
      float camDist = length(vWorldPos - uCameraPos);
      float fogFactor = exp(-pow(camDist * uFogDensity, 2.0));
      vec3 outColor = mix(uFogColor, color, fogFactor);
      if (uHdrMode < 0.5) {
        outColor = pow(clamp(outColor, 0.0, 1.0), vec3(1.0 / 2.2));
      }
      gl_FragColor = vec4(outColor, 1.0);
    }
  `;
}

export class TireSmokeSystem {
  private readonly scene: Scene;
  private readonly theme: string;
  private readonly maxPuffs: number;
  private readonly maxDebris: number;
  private readonly isLow: boolean;

  private puffPool: SmokeParticle[] = [];
  private puffCursor = 0;
  private activePuffs: SmokeParticle[] = [];
  private puffMatrices: Float32Array;
  private puffColors: Float32Array;
  private puffParams: Float32Array;
  private puffMesh: Mesh;
  private puffMaterial: ShaderMaterial;

  private debrisPool: DebrisParticle[] = [];
  private debrisCursor = 0;
  private debrisMatrices: Float32Array;
  private debrisColors: Float32Array;
  private debrisMesh: Mesh;
  private debrisMaterial: ShaderMaterial;

  private emitStates = new Map<string, VehicleEmitState>();

  private debugActivePuffs = 0;
  private debugActiveDebris = 0;
  private debugLastSurface: GroundSurfaceKind | '' = '';
  private debugLastIntensity = 0;

  constructor(scene: Scene, isMobile: boolean, isSoftwareGl: boolean) {
    this.scene = scene;
    this.theme = getActiveMapDef().theme;
    this.isLow = isMobile || isSoftwareGl;
    this.maxPuffs = this.isLow ? MAX_PUFFS_LOW : MAX_PUFFS_DESKTOP;
    this.maxDebris = this.isLow ? MAX_DEBRIS_LOW : MAX_DEBRIS_DESKTOP;
    this.puffMatrices = new Float32Array(this.maxPuffs * 16);
    this.puffColors = new Float32Array(this.maxPuffs * 4);
    this.puffParams = new Float32Array(this.maxPuffs * 4);
    this.debrisMatrices = new Float32Array(this.maxDebris * 16);
    this.debrisColors = new Float32Array(this.maxDebris * 4);

    registerTireSmokeShaders();

    this.puffMaterial = new ShaderMaterial(
      'tireSmokeShaderMat',
      scene,
      { vertex: 'tireSmoke', fragment: 'tireSmoke' },
      {
        attributes: ['position', 'world0', 'world1', 'world2', 'world3', 'aSmokeColor', 'aSmokeParam'],
        uniforms: ['viewProjection', 'uSunDir', 'uCameraPos', 'uFogColor', 'uFogDensity', 'uHdrMode'],
        needAlphaBlending: true,
      },
    );
    this.puffMaterial.setVector3('uSunDir', SUN_DIR);
    this.puffMaterial.setVector3('uCameraPos', Vector3.Zero());
    this.puffMaterial.setColor3('uFogColor', scene.fogColor.clone());
    this.puffMaterial.setFloat('uFogDensity', scene.fogDensity);
    this.puffMaterial.setFloat('uHdrMode', !this.isLow ? 1.0 : 0.0);
    this.puffMaterial.alphaMode = Engine.ALPHA_COMBINE;
    this.puffMaterial.disableDepthWrite = true;
    this.puffMaterial.backFaceCulling = false;

    this.puffMesh = MeshBuilder.CreatePlane(
      'tireSmokeParticles',
      { size: 1.0, sideOrientation: Mesh.DOUBLESIDE },
      scene,
    );
    this.puffMesh.disableEdgesRendering();
    this.puffMesh.isPickable = false;
    this.puffMesh.alwaysSelectAsActiveMesh = true;
    this.puffMesh.doNotSyncBoundingInfo = true;
    this.puffMesh.receiveShadows = false;
    this.puffMesh.material = this.puffMaterial;
    this.puffMesh.isVisible = false;
    this.puffMesh.thinInstanceSetBuffer('matrix', this.puffMatrices, 16, false);
    this.puffMesh.thinInstanceSetBuffer('aSmokeColor', this.puffColors, 4, false);
    this.puffMesh.thinInstanceSetBuffer('aSmokeParam', this.puffParams, 4, false);
    this.puffMesh.thinInstanceCount = 0;

    this.debrisMaterial = new ShaderMaterial(
      'tireDebrisShaderMat',
      scene,
      { vertex: 'tireDebris', fragment: 'tireDebris' },
      {
        attributes: ['position', 'normal', 'world0', 'world1', 'world2', 'world3', 'aDebrisColor'],
        uniforms: ['viewProjection', 'uSunDir', 'uCameraPos', 'uFogColor', 'uFogDensity', 'uHdrMode'],
        needAlphaBlending: false,
      },
    );
    this.debrisMaterial.setVector3('uSunDir', SUN_DIR);
    this.debrisMaterial.setVector3('uCameraPos', Vector3.Zero());
    this.debrisMaterial.setColor3('uFogColor', scene.fogColor.clone());
    this.debrisMaterial.setFloat('uFogDensity', scene.fogDensity);
    this.debrisMaterial.setFloat('uHdrMode', !this.isLow ? 1.0 : 0.0);
    this.debrisMaterial.backFaceCulling = true;

    this.debrisMesh = MeshBuilder.CreateBox('tireDebrisParticles', { size: 1.0 }, scene);
    this.debrisMesh.disableEdgesRendering();
    this.debrisMesh.isPickable = false;
    this.debrisMesh.alwaysSelectAsActiveMesh = true;
    this.debrisMesh.doNotSyncBoundingInfo = true;
    this.debrisMesh.receiveShadows = false;
    this.debrisMesh.material = this.debrisMaterial;
    this.debrisMesh.isVisible = false;
    this.debrisMesh.thinInstanceSetBuffer('matrix', this.debrisMatrices, 16, false);
    this.debrisMesh.thinInstanceSetBuffer('aDebrisColor', this.debrisColors, 4, false);
    this.debrisMesh.thinInstanceCount = 0;

    for (let i = 0; i < this.maxPuffs; i++) {
      this.puffPool.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        life: 1,
        startScale: 0.12,
        endScale: 0.5,
        aspectX: 1,
        aspectY: 1,
        rot: 0,
        rotVel: 0,
        r: 1,
        g: 1,
        b: 1,
        peakAlpha: 0.4,
        drag: 2.4,
        buoyancy: 0.3,
        seed: 0,
        distSq: 0,
      });
    }
    for (let i = 0; i < this.maxDebris; i++) {
      this.debrisPool.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        groundY: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        life: 0.8,
        sx: 0.03,
        sy: 0.03,
        sz: 0.03,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        spinX: 0,
        spinY: 0,
        spinZ: 0,
        r: 1,
        g: 1,
        b: 1,
        gravity: 9.8,
        bounced: false,
      });
    }
  }

  private getEmitState(id: string): VehicleEmitState {
    let state = this.emitStates.get(id);
    if (!state) {
      state = {
        puffAccum: new Float32Array(4),
        debrisAccum: new Float32Array(4),
      };
      this.emitStates.set(id, state);
    }
    return state;
  }

  private profileAt(x: number, z: number, roadDist: number): SurfaceProfile {
    if (this.theme === 'alpine') {
      // Mapa alpino: pista gelada/compactada e ombros/fora de pista nevados.
      if (roadDist <= HALF_ROAD) return PROFILES.ice;
      return PROFILES.snow;
    }
    if (isOverBridgeDeck(x, z)) return PROFILES.concrete;
    if (roadDist <= HALF_ROAD) return PROFILES.asphalt;
    if (roadDist <= CURB_OUTER) return PROFILES.curb;
    if (this.theme === 'desert') return PROFILES.sand;
    if (roadDist <= GRAVEL_OUTER) return PROFILES.gravel;
    return PROFILES.dirt;
  }

  private allocPuff(): SmokeParticle {
    const p = this.puffPool[this.puffCursor];
    this.puffCursor = (this.puffCursor + 1) % this.maxPuffs;
    p.active = true;
    return p;
  }

  private allocDebris(): DebrisParticle {
    const d = this.debrisPool[this.debrisCursor];
    this.debrisCursor = (this.debrisCursor + 1) % this.maxDebris;
    d.active = true;
    return d;
  }

  private spawnPuff(
    profile: SurfaceProfile,
    intensity: number,
    wx: number,
    wz: number,
    groundY: number,
    fwdX: number,
    fwdZ: number,
    rightX: number,
    rightZ: number,
    velX: number,
    velZ: number,
    velLen: number,
    sideSign: number,
    tireHalfW: number,
  ) {
    const p = this.allocPuff();
    const rand = Math.random();
    const wJit = (Math.random() - 0.5) * tireHalfW * 2.1;
    const lJit = (Math.random() - 0.5) * 0.22;
    const sideOffset = sideSign * (0.1 + Math.random() * 0.12) * (0.5 + intensity);
    p.x = wx + rightX * (wJit + sideOffset) + fwdX * lJit;
    p.z = wz + rightZ * (wJit + sideOffset) + fwdZ * lJit;
    p.y = groundY + 0.06 + Math.random() * 0.1;

    // A fumaça herda parte da velocidade do carro (fração alta) e só é lançada
    // para trás/fora em relação a ele; assim o rastro acompanha o carro em vez
    // de sumir instantaneamente atrás da câmera.
    const inheritFactor = profile.velocityInherit * (0.9 + rand * 0.1);
    const dirX = velLen > 0.8 ? -velX / velLen : -fwdX;
    const dirZ = velLen > 0.8 ? -velZ / velLen : -fwdZ;
    const kickBack = profile.backKick * (0.25 + intensity * 0.75) * (0.6 + Math.random() * 0.6);
    const out = sideSign * profile.outKick * (0.35 + intensity * 0.9) * (0.6 + Math.random() * 0.8);
    const lateralJitter = (Math.random() - 0.5) * profile.outKick * 0.6;
    p.vx = velX * inheritFactor + dirX * kickBack + rightX * (out + lateralJitter);
    p.vz = velZ * inheritFactor + dirZ * kickBack + rightZ * (out + lateralJitter);
    p.vy = profile.upKick * (0.35 + intensity * 0.95) * (0.6 + Math.random() * 0.8);

    p.age = 0;
    p.life = profile.lifeScale * (0.72 + Math.random() * 0.5) * (0.82 + intensity * 0.35);
    const size = profile.sizeScale;
    p.startScale = (0.12 + intensity * 0.08) * size;
    p.endScale = (0.5 + intensity * 0.48) * size * (0.85 + Math.random() * 0.3);
    p.aspectX = 0.9 + Math.random() * 0.22;
    p.aspectY = 0.82 + Math.random() * 0.26;
    p.rot = Math.random() * Math.PI * 2;
    p.rotVel = (Math.random() - 0.5) * (profile.kind === 'asphalt' ? 2.4 : 3.4);

    const tone = 0.9 + Math.random() * 0.16;
    const mix = Math.random() * 0.38;
    p.r = (profile.baseR + (profile.accR - profile.baseR) * mix) * tone;
    p.g = (profile.baseG + (profile.accG - profile.baseG) * mix) * tone;
    p.b = (profile.baseB + (profile.accB - profile.baseB) * mix) * tone;
    p.peakAlpha = Math.min(
      0.68,
      profile.alphaScale * (0.5 + intensity * 0.72) * (0.82 + Math.random() * 0.3),
    );
    p.drag = profile.drag * (0.85 + Math.random() * 0.32);
    p.buoyancy = profile.buoyancy * (0.75 + Math.random() * 0.5);
    p.seed = Math.random();
    p.distSq = 0;
  }

  private spawnDebris(
    profile: SurfaceProfile,
    intensity: number,
    wx: number,
    wz: number,
    groundY: number,
    fwdX: number,
    fwdZ: number,
    rightX: number,
    rightZ: number,
    velX: number,
    velZ: number,
    velLen: number,
    sideSign: number,
    tireHalfW: number,
  ) {
    const d = this.allocDebris();
    const wJit = (Math.random() - 0.5) * tireHalfW * 2.0;
    const lJit = (Math.random() - 0.5) * 0.18;
    d.x = wx + rightX * wJit + fwdX * lJit;
    d.z = wz + rightZ * wJit + fwdZ * lJit;
    d.y = groundY + 0.035 + Math.random() * 0.05;
    d.groundY = groundY + 0.02;

    const dirX = velLen > 0.8 ? -velX / velLen : -fwdX;
    const dirZ = velLen > 0.8 ? -velZ / velLen : -fwdZ;
    const inherit = velLen * (0.55 + Math.random() * 0.25);
    const trail = velLen * (0.1 + Math.random() * 0.18) + profile.backKick * (0.3 + intensity * 0.6);
    const outward = sideSign * (0.35 + Math.random() * 1.1) * (0.5 + intensity);
    const upBase = profile.kind === 'snow' ? 1.05 : profile.kind === 'sand' ? 1.25 : 1.55;
    d.vx = velX * (inherit / Math.max(velLen, 1)) + dirX * trail + rightX * outward + (Math.random() - 0.5) * 0.6;
    d.vz = velZ * (inherit / Math.max(velLen, 1)) + dirZ * trail + rightZ * outward + (Math.random() - 0.5) * 0.6;
    d.vy = upBase * (0.55 + Math.random() * 0.75) * (0.55 + intensity * 0.75);

    d.age = 0;
    d.life = 0.55 + Math.random() * 0.65;
    const s = profile.debrisSize * (0.55 + Math.random() * 0.9) * (0.7 + intensity * 0.5);
    d.sx = s * (0.65 + Math.random() * 0.7);
    d.sy = s * (0.55 + Math.random() * 0.65);
    d.sz = s * (0.65 + Math.random() * 0.7);
    d.rotX = Math.random() * Math.PI * 2;
    d.rotY = Math.random() * Math.PI * 2;
    d.rotZ = Math.random() * Math.PI * 2;
    d.spinX = (Math.random() - 0.5) * 11;
    d.spinY = (Math.random() - 0.5) * 11;
    d.spinZ = (Math.random() - 0.5) * 11;
    const tone = 0.82 + Math.random() * 0.32;
    d.r = profile.debrisR * tone;
    d.g = profile.debrisG * tone;
    d.b = profile.debrisB * tone;
    d.gravity = 9.8 * profile.debrisGravity;
    d.bounced = false;
  }

  public update(dt: number, camera: Camera, vehicles: TireSmokeVehicleSource[]) {
    const safeDt = Math.max(0.001, Math.min(0.05, dt));
    const camPos = camera.globalPosition;
    camera.getDirectionToRef(Vector3.Forward(), _camFwd);
    this.puffMaterial.setVector3('uCameraPos', camPos);
    this.puffMaterial.setColor3('uFogColor', this.scene.fogColor);
    this.puffMaterial.setFloat('uFogDensity', this.scene.fogDensity);
    this.puffMaterial.setVector3('uSunDir', SUN_DIR);
    this.debrisMaterial.setVector3('uCameraPos', camPos);
    this.debrisMaterial.setColor3('uFogColor', this.scene.fogColor);
    this.debrisMaterial.setFloat('uFogDensity', this.scene.fogDensity);
    this.debrisMaterial.setVector3('uSunDir', SUN_DIR);

    const qualityEmitScale = this.isLow ? 0.65 : 1.0;

    for (let v = 0; v < vehicles.length; v++) {
      const src = vehicles[v];
      const root = src.root;
      const rp = root.position;
      const dxCam = rp.x - camPos.x;
      const dyCam = rp.y - camPos.y;
      const dzCam = rp.z - camPos.z;
      const distSq = dxCam * dxCam + dyCam * dyCam + dzCam * dzCam;
      const fwdDot = dxCam * _camFwd.x + dyCam * _camFwd.y + dzCam * _camFwd.z;
      if (!src.isPlayer && (distSq > 95 * 95 || (fwdDot < -0.25 && distSq > 24 * 24))) {
        continue;
      }

      root.computeWorldMatrix(true);
      const m = root.getWorldMatrix().m;
      let fwdX = m[8];
      let fwdZ = m[10];
      const fwdLen = Math.hypot(fwdX, fwdZ);
      if (fwdLen < 1e-4) {
        fwdX = 0;
        fwdZ = 1;
      } else {
        fwdX /= fwdLen;
        fwdZ /= fwdLen;
      }
      const rightX = fwdZ;
      const rightZ = -fwdX;

      const absSpeed = Math.abs(src.speed);
      // Descarta rapidamente carros parados/andando devagar sem nenhum deslizamento relevante.
      if (
        absSpeed < 1.5 &&
        src.frontLatSlip < 0.034 &&
        src.rearLatSlip < 0.034 &&
        src.frontLongSlip < 0.086 &&
        src.rearLongSlip < 0.086
      ) {
        const idleState = this.emitStates.get(src.id);
        if (idleState) {
          idleState.puffAccum.fill(0);
          idleState.debrisAccum.fill(0);
        }
        continue;
      }
      const velX = fwdX * src.speed + rightX * src.latVel;
      const velZ = fwdZ * src.speed + rightZ * src.latVel;
      const velLen = Math.hypot(velX, velZ);
      const state = this.getEmitState(src.id);

      for (let w = 0; w < 4; w++) {
        const isFront = w < 2;
        const lx = isFront
          ? w === 0
            ? src.frontHalfTrack
            : -src.frontHalfTrack
          : w === 2
            ? src.rearHalfTrack
            : -src.rearHalfTrack;
        const lz = isFront ? src.frontTireZ : src.rearTireZ;
        const tireHalfW = isFront ? src.frontHalfTireW : src.rearHalfTireW;
        const sideSign = lx >= 0 ? 1 : -1;

        // Ponto de contato real do pneu no mundo (geometria do spec transformada pelo root)
        const wx = lx * m[0] + lz * m[8] + m[12];
        const wz = lx * m[2] + lz * m[10] + m[14];
        const roadDist = distToRoadXZ(wx, wz);
        const profile = this.profileAt(wx, wz, roadDist);

        const latSlip = isFront ? src.frontLatSlip : src.rearLatSlip;
        const longSlip = isFront ? src.frontLongSlip : src.rearLongSlip;
        const gripUse = isFront ? src.frontGripUse : src.rearGripUse;
        const tireHeat = isFront ? src.tireHeatFront : src.tireHeatRear;

        const speedGateLat = smoothstep(1.8, 5.5, absSpeed);
        const heatThreshold = 1.0 - clamp(tireHeat, 0, 1) * 0.12;
        // Dianteiros entram com peso menor no deslizamento lateral (deriva/handbrake
        // puxa fumaça principalmente do eixo traseiro); travamento dianteiro continua forte.
        const axleLatScale = isFront ? 0.82 : 1.0;
        const latWeighted = latSlip * axleLatScale * speedGateLat * (0.55 + 0.45 * gripUse);
        const latNorm = clamp(
          (latWeighted - profile.latThreshold * heatThreshold) / profile.latRange,
          0,
          1,
        );
        const longNorm = clamp(
          (longSlip - profile.longThreshold * heatThreshold) / profile.longRange,
          0,
          1,
        );
        const slipIntensity = Math.min(1, Math.sqrt(latNorm * latNorm + longNorm * longNorm));
        const heatEmit = 1.0 + clamp(tireHeat, 0, 1) * 0.25;

        // Poeira/spray de rolamento em solos soltos (aumenta com velocidade e acelerador).
        let rolling = 0;
        if (profile.rolling > 0) {
          const rollingSpeed = clamp((absSpeed - 1.5) / 14.0, 0, 1);
          const rollingThrottle = 0.3 + 0.5 * clamp(src.throttle, 0, 1);
          const axleRollFactor = isFront ? 0.55 : 1.0;
          rolling = profile.rolling * rollingSpeed * rollingThrottle * axleRollFactor;
        }
        const intensity = clamp(slipIntensity + rolling, 0, 1);
        if (intensity <= 0.004) {
          state.puffAccum[w] = 0;
          state.debrisAccum[w] = 0;
          continue;
        }

        this.debugLastSurface = profile.kind;
        this.debugLastIntensity = intensity;
        const groundY = groundHeightAt(wx, wz) + 0.035;

        // Emissão de fumaça/poeira (partículas macias)
        const puffHz =
          (10 + 80 * Math.pow(intensity, 0.85)) *
          profile.emitScale *
          heatEmit *
          qualityEmitScale *
          (isFront ? 0.72 : 1.0);
        let puffAcc = state.puffAccum[w] + puffHz * safeDt;
        if (puffAcc > 3.0) puffAcc = 3.0;
        while (puffAcc >= 1.0) {
          puffAcc -= 1.0;
          this.spawnPuff(
            profile,
            intensity,
            wx,
            wz,
            groundY,
            fwdX,
            fwdZ,
            rightX,
            rightZ,
            velX,
            velZ,
            velLen,
            sideSign,
            tireHalfW,
          );
        }
        state.puffAccum[w] = puffAcc;

        // Pedriscos/grãos em cascalho, areia, terra e neve
        if (profile.debrisRate > 0 && intensity > 0.06) {
          const debrisHz =
            10 *
            profile.debrisRate *
            clamp(absSpeed / 14.0 + intensity, 0, 1.5) *
            qualityEmitScale *
            (isFront ? 0.45 : 1.0);
          let debAcc = state.debrisAccum[w] + debrisHz * safeDt;
          if (debAcc > 2.0) debAcc = 2.0;
          while (debAcc >= 1.0) {
            debAcc -= 1.0;
            this.spawnDebris(
              profile,
              intensity,
              wx,
              wz,
              groundY,
              fwdX,
              fwdZ,
              rightX,
              rightZ,
              velX,
              velZ,
              velLen,
              sideSign,
              tireHalfW,
            );
          }
          state.debrisAccum[w] = debAcc;
        } else {
          state.debrisAccum[w] = 0;
        }
      }
    }

    // ---- Atualizar fumaça/poeira e montar billboards ----
    this.activePuffs.length = 0;
    for (let i = 0; i < this.maxPuffs; i++) {
      const p = this.puffPool[i];
      if (!p.active) continue;
      p.age += safeDt;
      if (p.age >= p.life) {
        p.active = false;
        continue;
      }

      const dampFactor = Math.exp(-p.drag * safeDt);
      p.vx *= dampFactor;
      p.vz *= dampFactor;
      p.vy = p.vy * dampFactor + p.buoyancy * safeDt;

      const lifeFrac = p.age / p.life;
      const curlPhase = p.age * 4.6 + p.seed * 19.0;
      const turbulence = (0.3 + lifeFrac * 0.55) * (profileTurbulence(p));
      p.x += (p.vx + Math.sin(curlPhase) * turbulence) * safeDt;
      p.y += p.vy * safeDt;
      p.z += (p.vz + Math.cos(curlPhase * 0.85) * turbulence) * safeDt;
      p.rot += p.rotVel * safeDt;

      const dx = p.x - camPos.x;
      const dy = p.y - camPos.y;
      const dz = p.z - camPos.z;
      p.distSq = dx * dx + dy * dy + dz * dz;
      this.activePuffs.push(p);
    }

    const activePuffCount = this.activePuffs.length;
    this.debugActivePuffs = activePuffCount;
    if (activePuffCount === 0) {
      this.puffMesh.isVisible = false;
      this.puffMesh.thinInstanceCount = 0;
    } else {
      this.activePuffs.sort(sortPuffsBackToFront);
      const vm = camera.getViewMatrix().m;
      const camRightX = vm[0];
      const camRightY = vm[4];
      const camRightZ = vm[8];
      const camUpX = vm[1];
      const camUpY = vm[5];
      const camUpZ = vm[9];
      const camFwdX = vm[2];
      const camFwdY = vm[6];
      const camFwdZ = vm[10];

      for (let i = 0; i < activePuffCount; i++) {
        const p = this.activePuffs[i];
        const t = p.age / p.life;
        const growCurve = 1.0 - Math.pow(1.0 - t, 1.8);
        const scale = p.startScale + (p.endScale - p.startScale) * growCurve;
        const fadeIn = Math.min(1, t * 9.0);
        const alpha = p.peakAlpha * fadeIn * Math.pow(1.0 - t, 1.35);
        const cosR = Math.cos(p.rot);
        const sinR = Math.sin(p.rot);
        const sx = scale * p.aspectX;
        const sy = scale * p.aspectY;

        const mIdx = i * 16;
        this.puffMatrices[mIdx] = (camRightX * cosR + camUpX * sinR) * sx;
        this.puffMatrices[mIdx + 1] = (camRightY * cosR + camUpY * sinR) * sx;
        this.puffMatrices[mIdx + 2] = (camRightZ * cosR + camUpZ * sinR) * sx;
        this.puffMatrices[mIdx + 3] = 0;
        this.puffMatrices[mIdx + 4] = (-camRightX * sinR + camUpX * cosR) * sy;
        this.puffMatrices[mIdx + 5] = (-camRightY * sinR + camUpY * cosR) * sy;
        this.puffMatrices[mIdx + 6] = (-camRightZ * sinR + camUpZ * cosR) * sy;
        this.puffMatrices[mIdx + 7] = 0;
        this.puffMatrices[mIdx + 8] = camFwdX;
        this.puffMatrices[mIdx + 9] = camFwdY;
        this.puffMatrices[mIdx + 10] = camFwdZ;
        this.puffMatrices[mIdx + 11] = 0;
        this.puffMatrices[mIdx + 12] = p.x;
        this.puffMatrices[mIdx + 13] = p.y;
        this.puffMatrices[mIdx + 14] = p.z;
        this.puffMatrices[mIdx + 15] = 1;

        const cIdx = i * 4;
        this.puffColors[cIdx] = p.r;
        this.puffColors[cIdx + 1] = p.g;
        this.puffColors[cIdx + 2] = p.b;
        this.puffColors[cIdx + 3] = alpha;
        this.puffParams[cIdx] = t;
        this.puffParams[cIdx + 1] = p.rot;
        this.puffParams[cIdx + 2] = 0;
        this.puffParams[cIdx + 3] = p.seed;
      }

      this.puffMesh.isVisible = true;
      this.puffMesh.thinInstanceCount = activePuffCount;
      this.puffMesh.thinInstanceBufferUpdated('matrix');
      this.puffMesh.thinInstanceBufferUpdated('aSmokeColor');
      this.puffMesh.thinInstanceBufferUpdated('aSmokeParam');
    }

    // ---- Atualizar pedriscos/grãos (baixo poliéster, com gravidade e quique) ----
    let debrisCount = 0;
    for (let i = 0; i < this.maxDebris; i++) {
      const d = this.debrisPool[i];
      if (!d.active) continue;
      d.age += safeDt;
      if (d.age >= d.life) {
        d.active = false;
        continue;
      }
      d.vy -= d.gravity * safeDt;
      d.x += d.vx * safeDt;
      d.y += d.vy * safeDt;
      d.z += d.vz * safeDt;
      d.rotX += d.spinX * safeDt;
      d.rotY += d.spinY * safeDt;
      d.rotZ += d.spinZ * safeDt;

      if (d.y <= d.groundY) {
        d.y = d.groundY;
        if (!d.bounced && d.vy < -0.8) {
          d.bounced = true;
          d.vy = -d.vy * 0.28;
          d.vx *= 0.55;
          d.vz *= 0.55;
          d.spinX *= 0.6;
          d.spinY *= 0.6;
          d.spinZ *= 0.6;
        } else {
          d.vx = 0;
          d.vz = 0;
          d.vy = 0;
          d.spinX = 0;
          d.spinY = 0;
          d.spinZ = 0;
          if (d.age > d.life * 0.45) {
            d.active = false;
            continue;
          }
        }
      }

      const t = d.age / d.life;
      const shrink = 1.0 - smoothstep(0.72, 1.0, t);
      const sx = d.sx * shrink;
      const sy = d.sy * shrink;
      const sz = d.sz * shrink;
      Matrix.RotationYawPitchRollToRef(d.rotY, d.rotX, d.rotZ, _debrisRot);
      const rm = _debrisRot.m;
      const mIdx = debrisCount * 16;
      this.debrisMatrices[mIdx] = rm[0] * sx;
      this.debrisMatrices[mIdx + 1] = rm[1] * sx;
      this.debrisMatrices[mIdx + 2] = rm[2] * sx;
      this.debrisMatrices[mIdx + 3] = 0;
      this.debrisMatrices[mIdx + 4] = rm[4] * sy;
      this.debrisMatrices[mIdx + 5] = rm[5] * sy;
      this.debrisMatrices[mIdx + 6] = rm[6] * sy;
      this.debrisMatrices[mIdx + 7] = 0;
      this.debrisMatrices[mIdx + 8] = rm[8] * sz;
      this.debrisMatrices[mIdx + 9] = rm[9] * sz;
      this.debrisMatrices[mIdx + 10] = rm[10] * sz;
      this.debrisMatrices[mIdx + 11] = 0;
      this.debrisMatrices[mIdx + 12] = d.x;
      this.debrisMatrices[mIdx + 13] = d.y;
      this.debrisMatrices[mIdx + 14] = d.z;
      this.debrisMatrices[mIdx + 15] = 1;

      const cIdx = debrisCount * 4;
      this.debrisColors[cIdx] = d.r;
      this.debrisColors[cIdx + 1] = d.g;
      this.debrisColors[cIdx + 2] = d.b;
      this.debrisColors[cIdx + 3] = 1;
      debrisCount++;
    }

    this.debugActiveDebris = debrisCount;
    if (debrisCount === 0) {
      this.debrisMesh.isVisible = false;
      this.debrisMesh.thinInstanceCount = 0;
    } else {
      this.debrisMesh.isVisible = true;
      this.debrisMesh.thinInstanceCount = debrisCount;
      this.debrisMesh.thinInstanceBufferUpdated('matrix');
      this.debrisMesh.thinInstanceBufferUpdated('aDebrisColor');
    }
  }

  public getDebugStats(): {
    activePuffs: number;
    activeDebris: number;
    lastSurface: GroundSurfaceKind | '';
    lastIntensity: number;
    maxPuffs: number;
    maxDebris: number;
  } {
    return {
      activePuffs: this.debugActivePuffs,
      activeDebris: this.debugActiveDebris,
      lastSurface: this.debugLastSurface,
      lastIntensity: Math.round(this.debugLastIntensity * 1000) / 1000,
      maxPuffs: this.maxPuffs,
      maxDebris: this.maxDebris,
    };
  }

  public reset() {
    for (let i = 0; i < this.puffPool.length; i++) this.puffPool[i].active = false;
    for (let i = 0; i < this.debrisPool.length; i++) this.debrisPool[i].active = false;
    this.puffCursor = 0;
    this.debrisCursor = 0;
    this.activePuffs.length = 0;
    this.emitStates.clear();
    this.debugActivePuffs = 0;
    this.debugActiveDebris = 0;
    this.debugLastSurface = '';
    this.debugLastIntensity = 0;
    this.puffMesh.isVisible = false;
    this.puffMesh.thinInstanceCount = 0;
    this.debrisMesh.isVisible = false;
    this.debrisMesh.thinInstanceCount = 0;
  }

  public dispose() {
    this.puffMesh.dispose();
    this.puffMaterial.dispose();
    this.debrisMesh.dispose();
    this.debrisMaterial.dispose();
    this.emitStates.clear();
  }
}

const _debrisRot = new Matrix();

function profileTurbulence(p: SmokeParticle): number {
  // Turbulência proporcional ao tamanho final: nuvens grandes da neve/poeira balançam mais.
  return p.endScale * 1.15;
}
