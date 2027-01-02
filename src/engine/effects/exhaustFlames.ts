import {
  Color3,
  Constants,
  Effect,
  Matrix,
  Mesh,
  MeshBuilder,
  PointLight,
  Scene,
  ShaderMaterial,
  Vector3,
} from '@babylonjs/core';
import type { ExhaustVehicleSource } from './exhaustSmoke';

interface FlameJet {
  active: boolean;
  src: ExhaustVehicleSource | null;
  lx: number;
  ly: number;
  lz: number;
  age: number;
  life: number;
  intensity: number;
  diameter: number;
  length: number;
  seed: number;
  spreadX: number;
  spreadY: number;
  speedFactor: number;
}

interface Ember {
  active: boolean;
  px: number;
  py: number;
  pz: number;
  vx: number;
  vy: number;
  vz: number;
  groundY: number;
  age: number;
  life: number;
  size: number;
  seed: number;
  intensity: number;
}

const MAX_INSTANCES_DESKTOP = 180;
const MAX_INSTANCES_LOW = 96;
const MAX_MUZZLES = 16;

const _tipWorld = new Vector3();
const _backDir = new Vector3();
const _sideDir = new Vector3();
const _upDir = new Vector3();
const _tmpV = new Vector3();
const _localTip = new Vector3();
const _localBack = new Vector3(0, 0, -1);
const _camRight = new Vector3(1, 0, 0);
const _camUp = new Vector3(0, 1, 0);
const _camFwd = new Vector3(0, 0, 1);
const _invView = new Matrix();
const _flameWarm = new Color3(1.0, 0.44, 0.10);
const _flameHot = new Color3(1.0, 0.68, 0.30);
const _tmpLightCol = new Color3();
const _axisX = new Vector3(1, 0, 0);
const _axisY = new Vector3(0, 1, 0);
const _axisZ = new Vector3(0, 0, 1);
const DEFAULT_PIPE_DIAMETER = 0.085;

/** Diâmetro real da ponteira em metros (limita a faixa para dados ausentes/absurdos). */
function pipeDiameterOf(src: ExhaustVehicleSource | null): number {
  const d = src?.exhaustPipeDiameter;
  return Number.isFinite(d) && (d as number) > 0.02 ? Math.max(0.03, Math.min(0.16, d as number)) : DEFAULT_PIPE_DIAMETER;
}

function registerFlameShaders() {
  if (!Effect.ShadersStore['exhaustFlameV2VertexShader']) {
    Effect.ShadersStore['exhaustFlameV2VertexShader'] = `
      precision highp float;

      attribute vec3 position;
      attribute vec3 normal;
      attribute vec2 uv;
      attribute vec4 world0;
      attribute vec4 world1;
      attribute vec4 world2;
      attribute vec4 world3;
      attribute vec4 aFlame;

      uniform mat4 viewProjection;
      uniform float uTime;

      varying vec2 vUv;
      varying float vAxial;
      varying vec4 vFlame;
      varying vec3 vWorldPos;
      varying vec3 vNormalW;

      void main(void) {
        mat4 instanceWorld = mat4(world0, world1, world2, world3);
        float t = clamp(position.y, 0.0, 1.0);
        float seed = aFlame.y;
        float mode = aFlame.w;
        vec3 p = position;

        // Subtle organic whip/billow along the flame plume (skip embers)
        if (mode < 3.5) {
          float wave = sin(t * 9.0 - uTime * 36.0 + seed * 19.0) * 0.16;
          float wave2 = cos(t * 14.0 - uTime * 48.0 + seed * 11.0) * 0.12;
          float swell = 1.0 + sin(t * 3.14159) * 0.42 * (1.0 - t * 0.35);
          p.x = p.x * swell + wave * t * t;
          p.z = p.z * swell + wave2 * t * t;
          // Gentle upward thermal buoyancy near the tip
          p.z += t * t * 0.18;
        }

        vec4 worldPos = instanceWorld * vec4(p, 1.0);
        vUv = uv;
        vAxial = t;
        vFlame = aFlame;
        vWorldPos = worldPos.xyz;
        vNormalW = normalize(mat3(instanceWorld) * normal);
        gl_Position = viewProjection * worldPos;
      }
    `;

    Effect.ShadersStore['exhaustFlameV2FragmentShader'] = `
      precision highp float;

      varying vec2 vUv;
      varying float vAxial;
      varying vec4 vFlame;
      varying vec3 vWorldPos;
      varying vec3 vNormalW;

      uniform float uTime;
      uniform vec3 uCamPos;

      float hash21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.5);
        return fract(p.x * p.y);
      }

      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float amp = 0.52;
        for (int i = 0; i < 3; i++) {
          v += amp * vnoise(p);
          p = p * 2.08 + vec2(1.7, -9.2);
          amp *= 0.48;
        }
        return v;
      }

      void main(void) {
        float intensity = clamp(vFlame.x, 0.0, 1.8);
        float seed = vFlame.y;
        float age = clamp(vFlame.z, 0.0, 1.0);
        float mode = vFlame.w;

        if (intensity < 0.01) discard;

        float t = clamp(vAxial, 0.0, 1.0);
        bool isEmber = mode >= 3.5;

        if (isEmber) {
          float emberFade = smoothstep(0.0, 0.12, t) * pow(1.0 - t, 1.35);
          vec3 ecol = mix(vec3(1.5, 1.15, 0.65), vec3(1.1, 0.28, 0.03), smoothstep(0.15, 0.95, t));
          float ea = emberFade * intensity * 0.25;
          if (ea < 0.005) discard;
          gl_FragColor = vec4(ecol * ea, ea);
          return;
        }

        bool isCore = mode >= 0.5 && mode < 1.5;

        // Soft camera-facing Fresnel kills all hard cylinder edges from any view angle
        vec3 V = normalize(uCamPos - vWorldPos);
        float ndv = abs(dot(normalize(vNormalW), V));
        float edgeSoft = pow(ndv, isCore ? 1.05 : 1.55);

        // Domain-warped scrolling turbulence streaming back along the plume
        float ang = vUv.x * 6.2831853;
        vec2 polarUv = vec2(cos(ang) * 1.15 + seed * 11.0, t * 2.8 - uTime * 22.0 + seed * 5.0);
        float warp = fbm(polarUv + vec2(sin(ang) * 0.7, t * 1.4));
        float turb = fbm(vec2(ang * 1.8 + warp * 1.4 + seed * 7.0, t * 4.5 - uTime * 34.0));

        // Break the tail into licking jagged tongues
        float tailCut = mix(1.0, smoothstep(0.18, 0.72, turb + (1.0 - t) * 0.68), smoothstep(0.16, 0.95, t));

        // Smooth axial envelope anchored right at the pipe mouth
        float rootIn = smoothstep(0.0, 0.06, t);
        float tipOut = pow(1.0 - t, isCore ? 1.55 : 1.15);
        float lifeFade = mix(1.0, 0.18, age * age);
        float env = rootIn * tipOut * tailCut * lifeFade;

        // Standing Mach shock diamonds inside the high-velocity core
        float shock = pow(max(0.0, cos(t * 24.0 - uTime * 44.0 + seed * 9.0)), 4.0)
          * (1.0 - smoothstep(0.12, 0.72, t))
          * smoothstep(0.02, 0.10, t);

        // Physically grounded blackbody combustion gradient:
        // mouth cyan-blue -> incandescent white-gold -> saturated orange -> crimson tip
        vec3 col;
        float alpha;
        if (isCore) {
          vec3 blueRoot = vec3(0.32, 0.66, 1.45);
          vec3 whiteHot = vec3(1.55, 1.28, 0.78);
          vec3 goldMid  = vec3(1.42, 0.68, 0.14);
          vec3 rootMix = mix(blueRoot, whiteHot, smoothstep(0.04, 0.24, t));
          col = mix(rootMix, goldMid, smoothstep(0.30, 0.85, t));
          col += vec3(0.75, 0.85, 1.15) * shock * 0.62;
          alpha = env * edgeSoft * (0.76 + 0.44 * turb) * intensity;
        } else {
          vec3 blueRim   = vec3(0.22, 0.48, 1.22);
          vec3 amberBody = vec3(1.32, 0.44, 0.06);
          vec3 deepRed   = vec3(0.82, 0.10, 0.01);
          col = mix(amberBody, deepRed, smoothstep(0.45, 0.98, t));
          col = mix(blueRim, col, smoothstep(0.04, 0.22, t));
          col += vec3(1.0, 0.62, 0.20) * shock * 0.22;
          alpha = env * edgeSoft * (0.42 + 0.68 * turb) * intensity * 0.72;
        }

        float finalA = clamp(alpha, 0.0, 1.35) * 0.46;
        if (finalA < 0.004) discard;
        gl_FragColor = vec4(col * finalA, finalA);
      }
    `;
  }

  if (!Effect.ShadersStore['exhaustMuzzleVertexShader']) {
    Effect.ShadersStore['exhaustMuzzleVertexShader'] = `
      precision highp float;
      attribute vec3 position;
      attribute vec2 uv;
      attribute vec4 world0;
      attribute vec4 world1;
      attribute vec4 world2;
      attribute vec4 world3;
      attribute vec4 aMuzzle;
      uniform mat4 viewProjection;
      varying vec2 vUv;
      varying vec4 vMuzzle;
      void main(void) {
        mat4 instanceWorld = mat4(world0, world1, world2, world3);
        vUv = uv;
        vMuzzle = aMuzzle;
        gl_Position = viewProjection * (instanceWorld * vec4(position, 1.0));
      }
    `;

    Effect.ShadersStore['exhaustMuzzleFragmentShader'] = `
      precision highp float;
      varying vec2 vUv;
      varying vec4 vMuzzle;
      void main(void) {
        vec2 p = vUv * 2.0 - 1.0;
        float d2 = dot(p, p);
        if (d2 >= 1.0) discard;
        float intensity = vMuzzle.x;
        if (intensity < 0.01) discard;
        // Tight inner pipe-bore flash only — no round halo ball overlapping the bumper paint
        float core = exp(-d2 * 18.0) * (1.0 - smoothstep(0.32, 0.85, sqrt(d2)));
        vec3 col = mix(vec3(1.15, 0.42, 0.08), vec3(0.55, 0.84, 1.45), smoothstep(0.30, 0.90, core));
        col = mix(col, vec3(1.35, 1.22, 0.98), pow(core, 2.4) * 0.55);
        float a = core * 0.65 * intensity * 0.28;
        if (a < 0.004) discard;
        gl_FragColor = vec4(col * a, a);
      }
    `;
  }

  if (!Effect.ShadersStore['exhaustGroundGlowVertexShader']) {
    Effect.ShadersStore['exhaustGroundGlowVertexShader'] = `
      precision highp float;
      attribute vec3 position;
      attribute vec2 uv;
      uniform mat4 worldViewProjection;
      varying vec2 vUv;
      void main(void) {
        vUv = uv;
        gl_Position = worldViewProjection * vec4(position, 1.0);
      }
    `;

    Effect.ShadersStore['exhaustGroundGlowFragmentShader'] = `
      precision highp float;
      varying vec2 vUv;
      uniform float uIntensity;
      uniform float uTime;
      uniform float uSpreadX;

      float hash21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.5);
        return fract(p.x * p.y);
      }

      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      void main(void) {
        if (uIntensity < 0.01) discard;
        // uv.x in [0..1] = left..right across rear of car, uv.y in [0..1] = rearward..under-bumper
        vec2 p = vec2((vUv.x - 0.5) * 2.0, (vUv.y - 0.62) * 2.0);
        // Twin hot reflection lobes aligned to left/right exhaust banks
        vec2 lLobe = (p - vec2(-uSpreadX, 0.0)) * vec2(1.45, 0.92);
        vec2 rLobe = (p - vec2( uSpreadX, 0.0)) * vec2(1.45, 0.92);
        float dL = dot(lLobe, lLobe);
        float dR = dot(rLobe, rLobe);
        float glowL = exp(-dL * 3.1);
        float glowR = exp(-dR * 3.1);
        // Broad merged asphalt bounce stretching back behind the car
        vec2 wideP = p * vec2(0.95, 0.72);
        float wide = exp(-dot(wideP, wideP) * 2.2) * 0.65;
        float dist = length(vUv * 2.0 - 1.0);
        float edge = 1.0 - smoothstep(0.55, 1.0, dist);
        float shimmer = 0.84 + 0.16 * vnoise(vec2(vUv.x * 7.0, vUv.y * 5.0 + uTime * 28.0));
        float mask = (glowL * 0.62 + glowR * 0.62 + wide) * edge * shimmer;
        float a = mask * uIntensity * 0.25;
        if (a < 0.004) discard;
        // Intense warm amber core fading into rich burnt-orange reflection on the asphalt
        vec3 col = mix(vec3(1.15, 0.28, 0.04), vec3(1.45, 0.74, 0.22), clamp((glowL + glowR) * 0.78, 0.0, 1.0));
        gl_FragColor = vec4(col * a, a);
      }
    `;
  }
}

export class ExhaustFlamesSystem {
  private readonly scene: Scene;
  private readonly mesh: Mesh;
  private readonly material: ShaderMaterial;
  private readonly muzzleMesh: Mesh;
  private readonly muzzleMat: ShaderMaterial;
  private readonly groundGlowMesh: Mesh;
  private readonly groundGlowMat: ShaderMaterial;
  private readonly maxInstances: number;
  private readonly maxJets: number;
  private readonly maxEmbers: number;
  private readonly jets: FlameJet[] = [];
  private readonly embers: Ember[] = [];
  private readonly matrices: Float32Array;
  private readonly params: Float32Array;
  private readonly muzzleMatrices: Float32Array;
  private readonly muzzleParams: Float32Array;
  private readonly emitAcc = new Map<string, number>();
  private jetCursor = 0;
  private emberCursor = 0;
  private timeSec = 0;
  private lightA: PointLight;
  private lightB: PointLight;
  private playerBackfireEnv = 0;
  private lightFlickerPhase = 0;

  constructor(scene: Scene, isMobile: boolean, isSoftwareGl: boolean) {
    this.scene = scene;
    this.maxInstances = isMobile || isSoftwareGl ? MAX_INSTANCES_LOW : MAX_INSTANCES_DESKTOP;
    this.maxJets = Math.floor((this.maxInstances * 0.80) / 2);
    this.maxEmbers = Math.max(10, this.maxInstances - this.maxJets * 2);
    this.matrices = new Float32Array(this.maxInstances * 16);
    this.params = new Float32Array(this.maxInstances * 4);
    this.muzzleMatrices = new Float32Array(MAX_MUZZLES * 16);
    this.muzzleParams = new Float32Array(MAX_MUZZLES * 4);

    registerFlameShaders();

    // 1. Multi-layered volumetric plume shader (outer turbulent tongue + inner shock-diamond core + embers)
    this.material = new ShaderMaterial(
      'exhaustFlameMat',
      scene,
      { vertex: 'exhaustFlameV2', fragment: 'exhaustFlameV2' },
      {
        attributes: ['position', 'normal', 'uv', 'world0', 'world1', 'world2', 'world3', 'aFlame'],
        uniforms: ['viewProjection', 'uTime', 'uCamPos'],
        needAlphaBlending: true,
      },
    );
    this.material.alphaMode = Constants.ALPHA_ADD;
    this.material.disableDepthWrite = true;
    this.material.backFaceCulling = false;
    this.material.fogEnabled = false;
    this.material.setFloat('uTime', 0);
    this.material.setVector3('uCamPos', Vector3.Zero());

    // Unit-diameter tapered nozzle plume: radius 0.5 at exhaust mouth (y=0), tapering to 0.06 at tip (y=1).
    this.mesh = MeshBuilder.CreateCylinder(
      'exhaustFlamesPool',
      {
        height: 1,
        diameterBottom: 1.0,
        diameterTop: 0.12,
        tessellation: 18,
        subdivisions: 8,
        cap: Mesh.NO_CAP,
      },
      scene,
    );
    this.mesh.bakeTransformIntoVertices(Matrix.Translation(0, 0.5, 0));
    this.mesh.disableEdgesRendering();
    this.mesh.isPickable = false;
    this.mesh.receiveShadows = false;
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.mesh.doNotSyncBoundingInfo = true;
    this.mesh.material = this.material;
    this.mesh.thinInstanceSetBuffer('matrix', this.matrices, 16, false);
    this.mesh.thinInstanceSetBuffer('aFlame', this.params, 4, false);
    // Warm up shader compile with one zero-scale degenerate instance.
    this.mesh.thinInstanceCount = 1;
    this.mesh.isVisible = true;

    // 2. Camera-facing radial muzzle flash right inside each firing exhaust bore
    this.muzzleMat = new ShaderMaterial(
      'exhaustMuzzleMat',
      scene,
      { vertex: 'exhaustMuzzle', fragment: 'exhaustMuzzle' },
      {
        attributes: ['position', 'uv', 'world0', 'world1', 'world2', 'world3', 'aMuzzle'],
        uniforms: ['viewProjection'],
        needAlphaBlending: true,
      },
    );
    this.muzzleMat.alphaMode = Constants.ALPHA_ADD;
    this.muzzleMat.disableDepthWrite = true;
    this.muzzleMat.backFaceCulling = false;
    this.muzzleMat.fogEnabled = false;

    this.muzzleMesh = MeshBuilder.CreatePlane('exhaustMuzzleGlow', { width: 1, height: 1 }, scene);
    this.muzzleMesh.disableEdgesRendering();
    this.muzzleMesh.isPickable = false;
    this.muzzleMesh.receiveShadows = false;
    this.muzzleMesh.alwaysSelectAsActiveMesh = true;
    this.muzzleMesh.doNotSyncBoundingInfo = true;
    this.muzzleMesh.material = this.muzzleMat;
    this.muzzleMesh.thinInstanceSetBuffer('matrix', this.muzzleMatrices, 16, false);
    this.muzzleMesh.thinInstanceSetBuffer('aMuzzle', this.muzzleParams, 4, false);
    this.muzzleMesh.thinInstanceCount = 1;
    this.muzzleMesh.isVisible = true;

    // 3. Dedicated asphalt reflection pool directly under & behind the player's exhaust pipes
    this.groundGlowMat = new ShaderMaterial(
      'exhaustGroundGlowMat',
      scene,
      { vertex: 'exhaustGroundGlow', fragment: 'exhaustGroundGlow' },
      {
        attributes: ['position', 'uv'],
        uniforms: ['worldViewProjection', 'uIntensity', 'uTime', 'uSpreadX'],
        needAlphaBlending: true,
      },
    );
    this.groundGlowMat.alphaMode = Constants.ALPHA_ADD;
    this.groundGlowMat.disableDepthWrite = true;
    this.groundGlowMat.backFaceCulling = false;
    this.groundGlowMat.fogEnabled = false;
    this.groundGlowMat.zOffset = 0;
    this.groundGlowMat.zOffsetUnits = -7;
    this.groundGlowMat.setFloat('uIntensity', 0);
    this.groundGlowMat.setFloat('uTime', 0);
    this.groundGlowMat.setFloat('uSpreadX', 0.34);

    this.groundGlowMesh = MeshBuilder.CreateGround(
      'exhaustGroundGlow',
      { width: 2.9, height: 3.1, subdivisions: 1 },
      scene,
    );
    this.groundGlowMesh.disableEdgesRendering();
    this.groundGlowMesh.isPickable = false;
    this.groundGlowMesh.receiveShadows = false;
    this.groundGlowMesh.alwaysSelectAsActiveMesh = true;
    this.groundGlowMesh.doNotSyncBoundingInfo = true;
    this.groundGlowMesh.material = this.groundGlowMat;
    this.groundGlowMesh.isVisible = false;

    for (let i = 0; i < this.maxJets; i++) {
      this.jets.push({
        active: false,
        src: null,
        lx: 0,
        ly: 0,
        lz: 0,
        age: 0,
        life: 0.1,
        intensity: 1,
        diameter: 0.12,
        length: 0.6,
        seed: 0,
        spreadX: 0,
        spreadY: 0,
        speedFactor: 0,
      });
    }
    for (let i = 0; i < this.maxEmbers; i++) {
      this.embers.push({
        active: false,
        px: 0,
        py: 0,
        pz: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        groundY: 0,
        age: 0,
        life: 0.35,
        size: 0.025,
        seed: 0,
        intensity: 1,
      });
    }

    // 4. Two pooled real PointLights (no shadows) illuminating rear bumper, diffuser, chrome tips & asphalt
    this.lightA = new PointLight('exhaustFlameLightA', new Vector3(0, -50, 0), scene);
    this.lightB = new PointLight('exhaustFlameLightB', new Vector3(0, -50, 0), scene);
    for (const l of [this.lightA, this.lightB]) {
      l.intensity = 0;
      l.range = 11.5;
      l.shadowEnabled = false;
      l.renderPriority = 2;
      l.diffuse = new Color3(1.0, 0.46, 0.12);
      l.specular = new Color3(0, 0, 0);
      // Keep enabled at intensity 0 so toggling backfire never dirties scene light shaders.
      l.setEnabled(true);
    }

    const groundMats = new Set([
      'roadMat',
      'terrainMat',
      'gravelMat',
      'vergeMat',
      'plazaMat',
      'concreteMat',
    ]);
    for (const mat of scene.materials) {
      if (groundMats.has(mat.name)) {
        const anyMat = mat as unknown as { maxSimultaneousLights?: number };
        if (typeof anyMat.maxSimultaneousLights === 'number' && anyMat.maxSimultaneousLights < 8) {
          anyMat.maxSimultaneousLights = 8;
        }
      }
    }
  }

  public reset() {
    for (const j of this.jets) j.active = false;
    for (const e of this.embers) e.active = false;
    this.emitAcc.clear();
    this.jetCursor = 0;
    this.emberCursor = 0;
    this.playerBackfireEnv = 0;
    this.mesh.isVisible = false;
    this.mesh.thinInstanceCount = 0;
    this.muzzleMesh.isVisible = false;
    this.muzzleMesh.thinInstanceCount = 0;
    this.groundGlowMesh.isVisible = false;
    this.groundGlowMat.setFloat('uIntensity', 0);
    this.lightA.intensity = 0;
    this.lightB.intensity = 0;
    this.lightA.position.set(0, -50, 0);
    this.lightB.position.set(0, -50, 0);
  }

  private spawnJet(
    src: ExhaustVehicleSource,
    tip: readonly [number, number, number],
    intensity: number,
    speed: number,
  ) {
    let jet: FlameJet | null = null;
    for (let n = 0; n < this.maxJets; n++) {
      const idx = (this.jetCursor + n) % this.maxJets;
      if (!this.jets[idx].active) {
        jet = this.jets[idx];
        this.jetCursor = (idx + 1) % this.maxJets;
        break;
      }
    }
    if (!jet) return;
    jet.active = true;
    jet.src = src;
    // Anchor cleanly at the exact visible chrome tip mouth (never jittering forward into the bumper).
    jet.lx = tip[0] + (Math.random() - 0.5) * 0.008;
    jet.ly = tip[1] + (Math.random() - 0.5) * 0.006;
    jet.lz = tip[2] - 0.006 - Math.random() * 0.012;
    jet.age = 0;
    jet.life = 0.055 + Math.random() * 0.065;
    jet.intensity = intensity * (0.72 + Math.random() * 0.42);
    // Escala o jato pelo diâmetro real da ponteira deste carro: boca do jato ~igual ao
    // furo do escapamento (1.05–1.35× o diâmetro interno) e comprimento proporcional.
    const pipeDia = pipeDiameterOf(src);
    jet.diameter = pipeDia * (0.92 + Math.random() * 0.22);
    jet.length = (0.30 + intensity * 0.28 + Math.random() * 0.18) * (pipeDia / 0.09);
    jet.seed = Math.random();
    jet.spreadX = (Math.random() - 0.5) * 0.14;
    jet.spreadY = (Math.random() - 0.25) * 0.12;
    jet.speedFactor = Math.min(1, Math.abs(speed) / 58);
  }

  private spawnEmber(src: ExhaustVehicleSource, tip: readonly [number, number, number], strength: number) {
    let ember: Ember | null = null;
    for (let n = 0; n < this.maxEmbers; n++) {
      const idx = (this.emberCursor + n) % this.maxEmbers;
      if (!this.embers[idx].active) {
        ember = this.embers[idx];
        this.emberCursor = (idx + 1) % this.maxEmbers;
        break;
      }
    }
    if (!ember) return;
    const shell = src.bodyShell ?? src.root;
    shell.computeWorldMatrix(true);
    const wm = shell.getWorldMatrix();
    _localTip.set(tip[0], tip[1], tip[2] - 0.02);
    Vector3.TransformCoordinatesToRef(_localTip, wm, _tipWorld);
    Vector3.TransformNormalToRef(_localBack, wm, _backDir);
    _backDir.normalize();

    ember.active = true;
    ember.px = _tipWorld.x;
    ember.py = _tipWorld.y;
    ember.pz = _tipWorld.z;
    ember.groundY = src.root.position.y + 0.03;
    const backSpeed = 3.2 + Math.random() * 5.8 + Math.abs(src.speed) * 0.28;
    ember.vx = _backDir.x * backSpeed + (Math.random() - 0.5) * 1.4;
    ember.vy = 0.35 + Math.random() * 1.65;
    ember.vz = _backDir.z * backSpeed + (Math.random() - 0.5) * 1.4;
    ember.age = 0;
    ember.life = 0.20 + Math.random() * 0.28;
    ember.size = 0.014 + Math.random() * 0.016;
    ember.seed = Math.random();
    ember.intensity = (0.85 + Math.random() * 0.45) * strength;
  }

  public update(dt: number, sources: ExhaustVehicleSource[], nightFactor = 0) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    const safeDt = Math.min(dt, 0.05);
    this.timeSec += safeDt;
    this.material.setFloat('uTime', this.timeSec);
    this.groundGlowMat.setFloat('uTime', this.timeSec);

    const cam = this.scene.activeCamera;
    if (cam) {
      this.material.setVector3('uCamPos', cam.position);
      const view = cam.getViewMatrix();
      view.invertToRef(_invView);
      Vector3.TransformNormalToRef(_axisX, _invView, _camRight);
      Vector3.TransformNormalToRef(_axisY, _invView, _camUp);
      Vector3.TransformNormalToRef(_axisZ, _invView, _camFwd);
      _camRight.normalize();
      _camUp.normalize();
      _camFwd.normalize();
    }

    let spawnedThisFrame = 0;
    const maxSpawnsPerFrame = 20;

    // --- 1. Emit new jets / embers from heatBurst (backfire pops, upshifts, redline bangs) ---
    for (let s = 0; s < sources.length; s++) {
      const src = sources[s];
      const shell = src.bodyShell ?? src.root;
      if (!shell) continue;
      const tips =
        src.exhaustTipOffsets && src.exhaustTipOffsets.length > 0 ? src.exhaustTipOffsets : null;
      if (!tips || tips.length === 0) continue;

      const heat = Number.isFinite(src.heatBurst) ? Math.max(0, Math.min(1, src.heatBurst)) : 0;
      if (heat < 0.05) {
        this.emitAcc.set(src.id, 0);
        continue;
      }

      let backfireAcc = this.emitAcc.get(src.id) ?? 0;
      const isPlayer = src.isPlayer;
      const emberProb = isPlayer ? 0.34 : 0.14;
      const rate = (20 + heat * 32) * (isPlayer ? 1 : 0.55);
      backfireAcc += safeDt * rate;
      while (backfireAcc >= 1 && spawnedThisFrame < maxSpawnsPerFrame) {
        backfireAcc -= 1;
        // Favor slight asymmetry so left/right banks pop like a real V8/turbo exhaust
        const tip = tips[Math.floor(Math.random() * tips.length)];
        this.spawnJet(src, tip, Math.min(1.25, 0.55 + heat * 0.65), src.speed);
        spawnedThisFrame++;
        if (Math.random() < emberProb) {
          this.spawnEmber(src, tip, Math.min(1.2, 0.55 + heat * 0.6));
        }
      }
      this.emitAcc.set(src.id, backfireAcc);
    }

    // --- 2. Advance embers (bounce gently off local road height) ---
    for (let i = 0; i < this.maxEmbers; i++) {
      const e = this.embers[i];
      if (!e.active) continue;
      e.age += safeDt;
      if (e.age >= e.life) {
        e.active = false;
        continue;
      }
      e.vy -= 5.8 * safeDt;
      e.px += e.vx * safeDt;
      e.py += e.vy * safeDt;
      e.pz += e.vz * safeDt;
      if (e.py < e.groundY && e.vy < 0) {
        e.py = e.groundY;
        e.vy *= -0.34;
        e.vx *= 0.68;
        e.vz *= 0.68;
      }
    }

    // --- 3. Build thin-instance buffers (plume outer + core + embers, plus muzzle glows) ---
    let count = 0;
    let muzzleCount = 0;
    let playerBackfireWrite = 0;
    const maxInst = this.maxInstances;
    const tipFlashStrength = new Map<string, number>();

    const writeInstance = (
      px: number,
      py: number,
      pz: number,
      ax: number,
      ay: number,
      az: number,
      bx: number,
      by: number,
      bz: number,
      cx: number,
      cy: number,
      cz: number,
      width: number,
      length: number,
      intensity: number,
      seed: number,
      ageNorm: number,
      mode: number,
    ) => {
      if (count >= maxInst) return;
      const off = count * 16;
      this.matrices[off] = ax * width;
      this.matrices[off + 1] = ay * width;
      this.matrices[off + 2] = az * width;
      this.matrices[off + 3] = 0;
      this.matrices[off + 4] = bx * length;
      this.matrices[off + 5] = by * length;
      this.matrices[off + 6] = bz * length;
      this.matrices[off + 7] = 0;
      this.matrices[off + 8] = cx * width;
      this.matrices[off + 9] = cy * width;
      this.matrices[off + 10] = cz * width;
      this.matrices[off + 11] = 0;
      this.matrices[off + 12] = px;
      this.matrices[off + 13] = py;
      this.matrices[off + 14] = pz;
      this.matrices[off + 15] = 1;

      const pOff = count * 4;
      this.params[pOff] = intensity;
      this.params[pOff + 1] = seed;
      this.params[pOff + 2] = ageNorm;
      this.params[pOff + 3] = mode;
      count++;
    };

    for (let i = 0; i < this.maxJets; i++) {
      const jet = this.jets[i];
      if (!jet.active || !jet.src) continue;
      jet.age += safeDt;
      if (jet.age >= jet.life) {
        jet.active = false;
        continue;
      }
      const shell = jet.src.bodyShell ?? jet.src.root;
      if (!shell) {
        jet.active = false;
        continue;
      }
      shell.computeWorldMatrix(true);
      const wm = shell.getWorldMatrix();
      _localTip.set(jet.lx, jet.ly, jet.lz);
      Vector3.TransformCoordinatesToRef(_localTip, wm, _tipWorld);

      const lifeT = jet.age / jet.life;
      const spread = 0.08 + lifeT * 0.22;
      _tmpV.set(jet.spreadX * spread, 0.05 + jet.spreadY * spread, -1).normalize();
      Vector3.TransformNormalToRef(_tmpV, wm, _backDir);
      _backDir.normalize();

      Vector3.CrossToRef(_backDir, Vector3.Up(), _sideDir);
      if (_sideDir.lengthSquared() < 1e-5) {
        _sideDir.set(1, 0, 0);
      } else {
        _sideDir.normalize();
      }
      Vector3.CrossToRef(_sideDir, _backDir, _upDir);
      _upDir.normalize();

      const speedStretch = 1 + jet.speedFactor * 0.34 + lifeT * 0.24;
      const len = jet.length * speedStretch;
      const dia = jet.diameter * (0.95 + lifeT * 0.45);

      // Outer turbulent licking flame sheath
      writeInstance(
        _tipWorld.x,
        _tipWorld.y,
        _tipWorld.z,
        _sideDir.x,
        _sideDir.y,
        _sideDir.z,
        _backDir.x,
        _backDir.y,
        _backDir.z,
        _upDir.x,
        _upDir.y,
        _upDir.z,
        dia * 1.18,
        len,
        jet.intensity,
        jet.seed,
        lifeT,
        0,
      );
      // Inner incandescent shock-diamond plasma core
      writeInstance(
        _tipWorld.x + _backDir.x * 0.008,
        _tipWorld.y + _backDir.y * 0.008,
        _tipWorld.z + _backDir.z * 0.008,
        _sideDir.x,
        _sideDir.y,
        _sideDir.z,
        _backDir.x,
        _backDir.y,
        _backDir.z,
        _upDir.x,
        _upDir.y,
        _upDir.z,
        dia * 0.62,
        len * 0.72,
        jet.intensity * 1.12,
        jet.seed + 0.37,
        lifeT,
        1,
      );

      // Accumulate brightest muzzle glow per unique tip position (capped to MAX_MUZZLES)
      const tipKey = `${jet.src.id}:${jet.lx.toFixed(2)}:${jet.ly.toFixed(2)}`;
      const flash = jet.intensity * (1 - lifeT * 0.85);
      const prevFlash = tipFlashStrength.get(tipKey) ?? 0;
      if (flash > prevFlash) {
        tipFlashStrength.set(tipKey, flash);
      }

      if (jet.src.isPlayer) {
        playerBackfireWrite = Math.max(playerBackfireWrite, flash);
      }
    }

    // Write camera-facing muzzle glow right at each firing tailpipe bore
    const seenMuzzle = new Set<string>();
    for (let i = 0; i < this.maxJets && muzzleCount < MAX_MUZZLES; i++) {
      const jet = this.jets[i];
      if (!jet.active || !jet.src) continue;
      const tipKey = `${jet.src.id}:${jet.lx.toFixed(2)}:${jet.ly.toFixed(2)}`;
      if (seenMuzzle.has(tipKey)) continue;
      seenMuzzle.add(tipKey);
      const glowStrength = tipFlashStrength.get(tipKey) ?? 0;
      if (glowStrength < 0.05) continue;
      const shell = jet.src.bodyShell ?? jet.src.root;
      if (!shell) continue;
      const wm = shell.getWorldMatrix();
      _localTip.set(jet.lx, jet.ly, jet.lz - 0.012);
      Vector3.TransformCoordinatesToRef(_localTip, wm, _tipWorld);

      const mSize = pipeDiameterOf(jet.src) * (1.05 + glowStrength * 0.6);
      const mo = muzzleCount * 16;
      this.muzzleMatrices[mo] = _camRight.x * mSize;
      this.muzzleMatrices[mo + 1] = _camRight.y * mSize;
      this.muzzleMatrices[mo + 2] = _camRight.z * mSize;
      this.muzzleMatrices[mo + 3] = 0;
      this.muzzleMatrices[mo + 4] = _camUp.x * mSize;
      this.muzzleMatrices[mo + 5] = _camUp.y * mSize;
      this.muzzleMatrices[mo + 6] = _camUp.z * mSize;
      this.muzzleMatrices[mo + 7] = 0;
      this.muzzleMatrices[mo + 8] = _camFwd.x;
      this.muzzleMatrices[mo + 9] = _camFwd.y;
      this.muzzleMatrices[mo + 10] = _camFwd.z;
      this.muzzleMatrices[mo + 11] = 0;
      this.muzzleMatrices[mo + 12] = _tipWorld.x;
      this.muzzleMatrices[mo + 13] = _tipWorld.y;
      this.muzzleMatrices[mo + 14] = _tipWorld.z;
      this.muzzleMatrices[mo + 15] = 1;

      const mp = muzzleCount * 4;
      this.muzzleParams[mp] = Math.min(1.35, glowStrength * 0.92);
      this.muzzleParams[mp + 1] = 0;
      this.muzzleParams[mp + 2] = 0;
      this.muzzleParams[mp + 3] = 0;
      muzzleCount++;
    }

    // Embers rendered as glowing hot streaky sparks behind the car
    for (let i = 0; i < this.maxEmbers; i++) {
      const e = this.embers[i];
      if (!e.active) continue;
      const t = e.age / e.life;
      const spd = Math.hypot(e.vx, e.vy, e.vz);
      const invSpeed = 1 / Math.max(0.001, spd);
      const bx = e.vx * invSpeed;
      const by = e.vy * invSpeed;
      const bz = e.vz * invSpeed;
      Vector3.CrossToRef(_tmpV.set(bx, by, bz), Vector3.Up(), _sideDir);
      if (_sideDir.lengthSquared() < 1e-5) _sideDir.set(1, 0, 0);
      else _sideDir.normalize();
      Vector3.CrossToRef(_sideDir, _tmpV, _upDir);
      _upDir.normalize();
      writeInstance(
        e.px,
        e.py,
        e.pz,
        _sideDir.x,
        _sideDir.y,
        _sideDir.z,
        bx,
        by,
        bz,
        _upDir.x,
        _upDir.y,
        _upDir.z,
        e.size * (1 - t * 0.4),
        e.size * (4.2 + Math.min(spd, 24) * 0.36),
        e.intensity * (1 - t * 0.65),
        e.seed,
        t,
        4,
      );
    }

    if (count === 0) {
      this.mesh.isVisible = false;
      this.mesh.thinInstanceCount = 0;
    } else {
      this.mesh.isVisible = true;
      this.mesh.thinInstanceCount = count;
      this.mesh.thinInstanceBufferUpdated('matrix');
      this.mesh.thinInstanceBufferUpdated('aFlame');
    }

    if (muzzleCount === 0) {
      this.muzzleMesh.isVisible = false;
      this.muzzleMesh.thinInstanceCount = 0;
    } else {
      this.muzzleMesh.isVisible = true;
      this.muzzleMesh.thinInstanceCount = muzzleCount;
      this.muzzleMesh.thinInstanceBufferUpdated('matrix');
      this.muzzleMesh.thinInstanceBufferUpdated('aMuzzle');
    }

    // --- 4. Asphalt reflection pool + real pooled PointLights illuminating bumper, paint & road ---
    this.playerBackfireEnv +=
      (playerBackfireWrite - this.playerBackfireEnv) * (1 - Math.exp(-26 * safeDt));
    this.lightFlickerPhase += safeDt * (24 + this.playerBackfireEnv * 36);

    const playerSrc = sources.find((s) => s.isPlayer);
    const kNight = Math.max(0, Math.min(1, nightFactor));
    const lightNightScale = 0.68 + 0.62 * kNight;
    const poolNightScale = 0.56 + 0.44 * kNight;
    const flamePower = Math.min(1.35, this.playerBackfireEnv * 1.25);

    if (playerSrc && flamePower > 0.025) {
      const shell = playerSrc.bodyShell ?? playerSrc.root;
      const tips = playerSrc.exhaustTipOffsets;
      if (shell && tips && tips.length > 0) {
        shell.computeWorldMatrix(true);
        playerSrc.root.computeWorldMatrix(true);
        const wm = shell.getWorldMatrix();
        const rootWm = playerSrc.root.getWorldMatrix();
        const tA = tips[0];
        const tB = tips[tips.length - 1];

        const flicker =
          0.82 +
          0.18 * Math.sin(this.lightFlickerPhase) +
          0.11 * Math.sin(this.lightFlickerPhase * 2.13 + 0.7);

        // Place point lights low and well behind the tailpipes with near-zero specular so they
        // never create bright circular hotspots ("bolas de luz") on the glossy rear bumper paint.
        _localTip.set(tA[0], Math.max(0.10, tA[1] - 0.06), tA[2] - 1.18);
        Vector3.TransformCoordinatesToRef(_localTip, wm, _tipWorld);
        this.lightA.position.copyFrom(_tipWorld);

        _localTip.set(tB[0], Math.max(0.10, tB[1] - 0.06), tB[2] - 1.18);
        Vector3.TransformCoordinatesToRef(_localTip, wm, _tipWorld);
        this.lightB.position.copyFrom(_tipWorld);

        const hotMix = Math.max(0, Math.min(1, (flamePower - 0.35) * 0.85));
        Color3.LerpToRef(_flameWarm, _flameHot, hotMix, _tmpLightCol);
        const baseIntensity = (0.42 + 0.68 * flamePower) * flamePower * lightNightScale * Math.max(0.45, flicker);

        for (const l of [this.lightA, this.lightB]) {
          l.diffuse.copyFrom(_tmpLightCol);
          l.specular.set(0, 0, 0);
          l.intensity = baseIntensity;
          l.range = 6.5;
        }

        // Terrain-hugging asphalt reflection quad directly under and trailing behind the exhaust tips
        const avgZ = (tA[2] + tB[2]) * 0.5;
        const spreadX = Math.max(0.18, Math.min(0.55, Math.abs(tB[0] - tA[0]) * 0.5 / 1.45));
        _localTip.set(0, 0.045, avgZ - 0.78);
        Vector3.TransformCoordinatesToRef(_localTip, rootWm, _tipWorld);
        this.groundGlowMesh.position.copyFrom(_tipWorld);
        if (playerSrc.root.rotationQuaternion) {
          if (!this.groundGlowMesh.rotationQuaternion) {
            this.groundGlowMesh.rotationQuaternion = playerSrc.root.rotationQuaternion.clone();
          } else {
            this.groundGlowMesh.rotationQuaternion.copyFrom(playerSrc.root.rotationQuaternion);
          }
        } else {
          this.groundGlowMesh.rotationQuaternion = null;
          this.groundGlowMesh.rotation.copyFrom(playerSrc.root.rotation);
        }
        this.groundGlowMat.setFloat('uSpreadX', spreadX);
        this.groundGlowMat.setFloat('uIntensity', Math.min(0.95, flamePower * 0.62 * poolNightScale * flicker));
        this.groundGlowMesh.isVisible = true;
      }
    } else {
      if (this.lightA.intensity > 0 || this.lightB.intensity > 0) {
        this.lightA.intensity = 0;
        this.lightB.intensity = 0;
      }
      if (this.groundGlowMesh.isVisible) {
        this.groundGlowMesh.isVisible = false;
        this.groundGlowMat.setFloat('uIntensity', 0);
      }
    }
  }

  public dispose() {
    this.mesh.dispose();
    this.material.dispose();
    this.muzzleMesh.dispose();
    this.muzzleMat.dispose();
    this.groundGlowMesh.dispose();
    this.groundGlowMat.dispose();
    this.lightA.dispose();
    this.lightB.dispose();
  }
}
