import {
  Camera,
  Color3,
  Effect,
  Engine,
  Matrix,
  Mesh,
  MeshBuilder,
  Quaternion,
  Scene,
  ShaderMaterial,
  TransformNode,
  Vector3,
} from '@babylonjs/core';
import { SUN_DIR } from './worldMap';

export interface ExhaustVehicleSource {
  id: string;
  bodyShell: TransformNode | null;
  root: TransformNode;
  speed: number;
  rpmNorm: number; // 0..1
  throttle: number; // 0..1
  driftFactor: number; // 0..1 (burnout / tire slip)
  slipRatio: number; // 0..1 tire slip ratio (> 0.25 triggers tire smoke)
  heatBurst: number; // 0..1 (upshift / rev blip)
  nitroActive?: boolean;
  isPlayer: boolean;
  exhaustTipOffsets?: ReadonlyArray<readonly [number, number, number]>;
  rearTireOffsets?: ReadonlyArray<readonly [number, number, number]>;
}

interface PuffParticle {
  active: boolean;
  pos: Vector3;
  vel: Vector3;
  age: number;
  life: number;
  startScale: number;
  endScale: number;
  aspectX: number;
  aspectY: number;
  aspectZ: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  rotVelX: number;
  rotVelY: number;
  rotVelZ: number;
  r: number;
  g: number;
  b: number;
  peakAlpha: number;
  heat: number;
  seed: number;
  drag: number;
  buoyancy: number;
  distSq: number;
}

interface FlameParticle {
  active: boolean;
  pos: Vector3;
  vel: Vector3;
  dir: Vector3;
  age: number;
  life: number;
  radiusScale: number;
  lengthScale: number;
  intensity: number;
  seed: number;
  blueMode: number; // 0 = backfire orange+blue, 1 = continuous blue nitrous jet
}

const MAX_PUFFS_DESKTOP = 360;
const MAX_PUFFS_LOW = 180;
const MAX_FLAMES = 128;

// Exact 1970 Dodge Challenger R/T dual-twin rear exhaust tip bore coordinates in bodyShell space
const QUAD_TIP_OFFSETS: ReadonlyArray<readonly [number, number, number]> = [
  [-0.618, 0.235, -2.51],
  [-0.502, 0.235, -2.51],
  [0.502, 0.235, -2.51],
  [0.618, 0.235, -2.51],
];

// Rear tire ground contact patches in root space for drift / burnout plumes
const REAR_TIRE_OFFSETS: ReadonlyArray<readonly [number, number, number]> = [
  [-0.92, 0.06, -1.38],
  [0.92, 0.06, -1.38],
];

// Cor branca/cinza-clara (#e8eaed) para as partículas low poly
const SMOKE_BASE_COLOR = Color3.FromHexString('#e8eaed');

const _localPt = new Vector3();
const _localBack = new Vector3(0, 0.06, -1);
const _worldPt = new Vector3();
const _worldBack = new Vector3();
const _worldFwd = new Vector3();
const _worldRight = new Vector3();
const _flameUp = new Vector3();
const _flameRight = new Vector3();
const _upRef = new Vector3(0, 1, 0);
const _mat4 = new Matrix();
const _rotMat = new Matrix();
const _rotQuat = new Quaternion();
const _scaleVec = new Vector3();

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

function registerLowPolySmokeShaders() {
  if (Effect.ShadersStore['lowPolySmokeVertexShader']) return;

  Effect.ShadersStore['lowPolySmokeVertexShader'] = `
    precision highp float;

    attribute vec3 position;
    attribute vec3 normal;
    attribute vec4 world0;
    attribute vec4 world1;
    attribute vec4 world2;
    attribute vec4 world3;
    attribute vec4 aSmokeColor;
    attribute vec4 aSmokeParam;

    uniform mat4 viewProjection;

    varying vec3 vNormalW;
    varying vec3 vWorldPos;
    varying vec4 vSmokeColor;
    varying vec4 vSmokeParam;

    void main(void) {
      mat4 instanceWorld = mat4(world0, world1, world2, world3);
      vec4 worldPos = instanceWorld * vec4(position, 1.0);
      mat3 normalMat = mat3(world0.xyz, world1.xyz, world2.xyz);

      vWorldPos = worldPos.xyz;
      vNormalW = normalize(normalMat * normal);
      vSmokeColor = aSmokeColor;
      vSmokeParam = aSmokeParam;

      gl_Position = viewProjection * worldPos;
    }
  `;

  Effect.ShadersStore['lowPolySmokeFragmentShader'] = `
    precision highp float;

    varying vec3 vNormalW;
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
      float alpha = clamp(vSmokeColor.a, 0.0, 1.0);
      if (alpha < 0.01) {
        discard;
      }

      vec3 n = normalize(vNormalW);
      float ndl = dot(n, normalize(uSunDir));
      float sunWrap = clamp(ndl * 0.5 + 0.5, 0.0, 1.0);
      float upSky = clamp(n.y * 0.5 + 0.5, 0.0, 1.0);

      // Iluminação facetada low poly com alto contraste (luz quente do pôr do sol + sombra levemente arroxeada)
      vec3 shadowTint = vSmokeColor.rgb * vec3(0.72, 0.71, 0.79);
      vec3 sunTint = vSmokeColor.rgb * vec3(1.12, 1.05, 0.98);
      vec3 litColor = mix(shadowTint, sunTint, smoothstep(0.18, 0.85, sunWrap));
      litColor += vec3(0.08, 0.07, 0.11) * upSky;

      // Brilho sutil de combustão na saída do escapamento em trocas/aceleração forte
      float ageNorm = vSmokeParam.x;
      float heatGlow = vSmokeParam.z;
      float hotFactor = heatGlow * (1.0 - smoothstep(0.0, 0.25, ageNorm));
      litColor += vec3(0.65, 0.24, 0.06) * hotFactor;

      float camDist = length(vWorldPos - uCameraPos);
      float fogFactor = exp(-pow(camDist * uFogDensity, 2.0));
      vec3 outColor = mix(uFogColor, litColor, fogFactor);

      if (uHdrMode < 0.5) {
        outColor = acesApprox(outColor * 1.06);
        outColor = pow(outColor, vec3(1.0 / 2.2));
      }

      gl_FragColor = vec4(outColor, alpha);
    }
  `;

  Effect.ShadersStore['lowPolyFlameVertexShader'] = `
    precision highp float;

    attribute vec3 position;
    attribute vec4 world0;
    attribute vec4 world1;
    attribute vec4 world2;
    attribute vec4 world3;
    attribute vec4 aFlameParam;

    uniform mat4 viewProjection;

    varying float vFlameAxial;
    varying vec4 vFlameParam;

    void main(void) {
      mat4 instanceWorld = mat4(world0, world1, world2, world3);
      vec4 worldPos = instanceWorld * vec4(position, 1.0);
      vFlameAxial = clamp(position.z, 0.0, 1.0);
      vFlameParam = aFlameParam;
      gl_Position = viewProjection * worldPos;
    }
  `;

  Effect.ShadersStore['lowPolyFlameFragmentShader'] = `
    precision highp float;

    varying float vFlameAxial;
    varying vec4 vFlameParam;

    void main(void) {
      float ageNorm = clamp(vFlameParam.x, 0.0, 1.0);
      float seed = vFlameParam.y;
      float intensity = vFlameParam.z;
      float blueMode = clamp(vFlameParam.w, 0.0, 1.0);

      float lifeFade = (1.0 - smoothstep(0.12, 1.0, ageNorm));
      float tipFade = 1.0 - smoothstep(0.18, 1.0, vFlameAxial);
      float flicker = 0.78 + 0.22 * sin(ageNorm * 42.0 + seed * 31.4 + vFlameAxial * 9.0);
      float alpha = clamp(lifeFade * tipFade * flicker * intensity, 0.0, 1.0);
      if (alpha < 0.015) {
        discard;
      }

      // Blue (#44aaff) unburned-fuel core right at the exhaust tip -> blazing orange (#ff6600) flame tongue
      vec3 blueCore = vec3(0.267, 0.667, 1.000);
      vec3 orangeMid = vec3(1.000, 0.400, 0.000);
      vec3 goldTip = vec3(1.000, 0.680, 0.140);
      float orangeBlend = smoothstep(0.06, 0.40, vFlameAxial + ageNorm * 0.24);
      float tipBlend = smoothstep(0.46, 0.94, vFlameAxial);
      vec3 backfireCol = mix(blueCore, orangeMid, orangeBlend);
      backfireCol = mix(backfireCol, goldTip, tipBlend * 0.48);

      // Pure electric cyan-blue nitrous jet
      vec3 nitroCore = vec3(0.76, 0.95, 1.00);
      vec3 nitroMid = vec3(0.267, 0.667, 1.000);
      vec3 nitroTip = vec3(0.08, 0.34, 0.98);
      vec3 nitroCol = mix(nitroCore, nitroMid, smoothstep(0.06, 0.46, vFlameAxial));
      nitroCol = mix(nitroCol, nitroTip, smoothstep(0.48, 0.94, vFlameAxial) * 0.82);

      vec3 flameCol = mix(backfireCol, nitroCol, blueMode);

      gl_FragColor = vec4(flameCol * (1.35 + intensity * 0.62), alpha);
    }
  `;
}

export class VolumetricExhaustSmokeSystem {
  private mesh: Mesh;
  private material: ShaderMaterial;
  private pool: PuffParticle[] = [];
  private activeScratch: PuffParticle[] = [];
  private maxPuffs: number;

  private matrices: Float32Array;
  private colors: Float32Array;
  private params: Float32Array;

  private flameMesh: Mesh;
  private flameMaterial: ShaderMaterial;
  private flamePool: FlameParticle[] = [];
  private flameMatrices: Float32Array;
  private flameParams: Float32Array;

  private tireAccumByVehicle = new Map<string, number>();
  private nitroFlameAccumByVehicle = new Map<string, number>();

  constructor(scene: Scene, _maxAniso: number, isMobile: boolean, isSoftwareGl: boolean) {
    this.maxPuffs = isMobile || isSoftwareGl ? MAX_PUFFS_LOW : MAX_PUFFS_DESKTOP;
    this.matrices = new Float32Array(this.maxPuffs * 16);
    this.colors = new Float32Array(this.maxPuffs * 4);
    this.params = new Float32Array(this.maxPuffs * 4);

    registerLowPolySmokeShaders();

    this.material = new ShaderMaterial(
      'lowPolySmokeShaderMat',
      scene,
      { vertex: 'lowPolySmoke', fragment: 'lowPolySmoke' },
      {
        attributes: ['position', 'normal', 'world0', 'world1', 'world2', 'world3', 'aSmokeColor', 'aSmokeParam'],
        uniforms: ['viewProjection', 'uSunDir', 'uCameraPos', 'uFogColor', 'uFogDensity', 'uHdrMode'],
        needAlphaBlending: true,
      },
    );
    this.material.setVector3('uSunDir', SUN_DIR);
    this.material.setVector3('uCameraPos', Vector3.Zero());
    this.material.setColor3('uFogColor', scene.fogColor.clone());
    this.material.setFloat('uFogDensity', scene.fogDensity);
    this.material.setFloat('uHdrMode', !isMobile && !isSoftwareGl ? 1.0 : 0.0);
    this.material.alphaMode = Engine.ALPHA_COMBINE;
    this.material.disableDepthWrite = true;
    this.material.backFaceCulling = true;

    // Esfera facetada low poly (subdivisions: 1 + convertToFlatShadedMesh())
    this.mesh = MeshBuilder.CreateIcoSphere(
      'lowPolyExhaustSmokeParticles',
      { radius: 0.5, subdivisions: 1 },
      scene,
    );
    this.mesh.convertToFlatShadedMesh();
    this.mesh.disableEdgesRendering();
    this.mesh.isPickable = false;
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.mesh.doNotSyncBoundingInfo = true;
    this.mesh.receiveShadows = false;
    this.mesh.material = this.material;
    this.mesh.isVisible = false;

    for (let i = 0; i < this.maxPuffs; i++) {
      this.pool.push({
        active: false,
        pos: new Vector3(),
        vel: new Vector3(),
        age: 0,
        life: 0.4,
        startScale: 0.1,
        endScale: 0.36,
        aspectX: 1,
        aspectY: 1,
        aspectZ: 1,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        rotVelX: 0,
        rotVelY: 0,
        rotVelZ: 0,
        r: SMOKE_BASE_COLOR.r,
        g: SMOKE_BASE_COLOR.g,
        b: SMOKE_BASE_COLOR.b,
        peakAlpha: 0.6,
        heat: 0,
        seed: Math.random(),
        drag: 2.6,
        buoyancy: 0.75,
        distSq: 0,
      });
    }

    this.mesh.thinInstanceSetBuffer('matrix', this.matrices, 16, false);
    this.mesh.thinInstanceSetBuffer('aSmokeColor', this.colors, 4, false);
    this.mesh.thinInstanceSetBuffer('aSmokeParam', this.params, 4, false);
    this.mesh.thinInstanceCount = 0;

    // Additive Blue/Orange Backfire Exhaust Flame Jets
    this.flameMatrices = new Float32Array(MAX_FLAMES * 16);
    this.flameParams = new Float32Array(MAX_FLAMES * 4);
    this.flameMaterial = new ShaderMaterial(
      'lowPolyFlameShaderMat',
      scene,
      { vertex: 'lowPolyFlame', fragment: 'lowPolyFlame' },
      {
        attributes: ['position', 'world0', 'world1', 'world2', 'world3', 'aFlameParam'],
        uniforms: ['viewProjection'],
        needAlphaBlending: true,
      },
    );
    this.flameMaterial.alphaMode = Engine.ALPHA_ADD;
    this.flameMaterial.disableDepthWrite = true;
    this.flameMaterial.backFaceCulling = false;

    this.flameMesh = MeshBuilder.CreateCylinder(
      'lowPolyExhaustFlameJets',
      { diameterTop: 0.018, diameterBottom: 0.16, height: 1.0, tessellation: 7 },
      scene,
    );
    this.flameMesh.bakeTransformIntoVertices(
      Matrix.RotationX(Math.PI * 0.5).multiply(Matrix.Translation(0, 0, 0.5)),
    );
    this.flameMesh.disableEdgesRendering();
    this.flameMesh.isPickable = false;
    this.flameMesh.alwaysSelectAsActiveMesh = true;
    this.flameMesh.doNotSyncBoundingInfo = true;
    this.flameMesh.receiveShadows = false;
    this.flameMesh.material = this.flameMaterial;
    this.flameMesh.isVisible = false;

    for (let i = 0; i < MAX_FLAMES; i++) {
      this.flamePool.push({
        active: false,
        pos: new Vector3(),
        vel: new Vector3(),
        dir: new Vector3(0, 0, -1),
        age: 0,
        life: 0.09,
        radiusScale: 1,
        lengthScale: 0.6,
        intensity: 1,
        seed: Math.random(),
        blueMode: 0,
      });
    }
    this.flameMesh.thinInstanceSetBuffer('matrix', this.flameMatrices, 16, false);
    this.flameMesh.thinInstanceSetBuffer('aFlameParam', this.flameParams, 4, false);
    this.flameMesh.thinInstanceCount = 0;
  }

  private allocFlameSlot(): FlameParticle | null {
    let oldest: FlameParticle | null = null;
    let oldestFrac = -1;
    for (let i = 0; i < this.flamePool.length; i++) {
      const f = this.flamePool[i];
      if (!f.active) return f;
      const frac = f.age / f.life;
      if (frac > oldestFrac) {
        oldestFrac = frac;
        oldest = f;
      }
    }
    return oldest;
  }

  public triggerBackfireFlame(src: ExhaustVehicleSource, intensity = 1.0) {
    src.root.computeWorldMatrix(true);
    const anchor = src.bodyShell ?? src.root;
    anchor.computeWorldMatrix(true);
    const bodyMat = anchor.getWorldMatrix();

    Vector3.TransformNormalToRef(_localBack, bodyMat, _worldBack);
    _worldBack.normalize();
    _worldFwd.set(-_worldBack.x, -_worldBack.y, -_worldBack.z);
    _worldRight.set(_worldFwd.z, 0, -_worldFwd.x).normalize();

    const tips =
      src.exhaustTipOffsets && src.exhaustTipOffsets.length > 0
        ? src.exhaustTipOffsets
        : QUAD_TIP_OFFSETS;

    for (let i = 0; i < tips.length; i++) {
      const tip = tips[i];
      const flame = this.allocFlameSlot();
      if (!flame) break;

      _localPt.set(tip[0], tip[1], tip[2]);
      Vector3.TransformCoordinatesToRef(_localPt, bodyMat, _worldPt);

      // Primary blue (#44aaff) + orange (#ff6600) exhaust fire cone
      flame.active = true;
      flame.age = 0;
      flame.life = 0.086 + Math.random() * 0.042;
      flame.radiusScale = 0.88 + Math.random() * 0.34;
      flame.lengthScale = 0.38 + intensity * 0.46 + Math.random() * 0.24;
      flame.intensity = Math.max(0.75, Math.min(1.45, intensity * (0.90 + Math.random() * 0.35)));
      flame.seed = Math.random();
      flame.blueMode = 0.0;
      flame.pos.copyFrom(_worldPt);
      flame.dir.copyFrom(_worldBack);
      flame.vel.set(
        _worldFwd.x * src.speed * 0.96 + _worldBack.x * 2.4,
        _worldFwd.y * src.speed * 0.96 + _worldBack.y * 2.4,
        _worldFwd.z * src.speed * 0.96 + _worldBack.z * 2.4,
      );

      // Secondary fast glowing fire spark/ember jet shooting rearward with slight spread
      const ember = this.allocFlameSlot();
      if (!ember) continue;
      const spreadX = (Math.random() - 0.5) * 0.22;
      const spreadY = (Math.random() - 0.35) * 0.16;
      const ejectSpeed = 4.6 + intensity * 3.2 + Math.random() * 2.4;

      ember.active = true;
      ember.age = 0;
      ember.life = 0.11 + Math.random() * 0.055;
      ember.radiusScale = 0.42 + Math.random() * 0.24;
      ember.lengthScale = 0.18 + Math.random() * 0.16;
      ember.intensity = Math.max(0.8, Math.min(1.4, intensity * 0.95));
      ember.seed = Math.random();
      ember.blueMode = Math.random() < 0.35 ? 0.85 : 0.0;
      ember.pos.set(
        _worldPt.x + _worldBack.x * 0.08,
        _worldPt.y + _worldBack.y * 0.08,
        _worldPt.z + _worldBack.z * 0.08,
      );
      ember.dir
        .set(
          _worldBack.x + _worldRight.x * spreadX,
          _worldBack.y + spreadY,
          _worldBack.z + _worldRight.z * spreadX,
        )
        .normalize();
      ember.vel.set(
        _worldFwd.x * src.speed * 0.85 + ember.dir.x * ejectSpeed,
        _worldFwd.y * src.speed * 0.85 + ember.dir.y * ejectSpeed,
        _worldFwd.z * src.speed * 0.85 + ember.dir.z * ejectSpeed,
      );
    }
  }

  private allocSlot(): PuffParticle | null {
    let oldest: PuffParticle | null = null;
    let oldestFrac = -1;
    for (let i = 0; i < this.pool.length; i++) {
      const p = this.pool[i];
      if (!p.active) return p;
      const frac = p.age / p.life;
      if (frac > oldestFrac) {
        oldestFrac = frac;
        oldest = p;
      }
    }
    return oldest;
  }

  public update(dt: number, camera: Camera, vehicles: ExhaustVehicleSource[]) {
    const camPos = camera.globalPosition;
    this.material.setVector3('uCameraPos', camPos);

    // 1. Emitir esferas facetadas low poly pelos dois escapamentos e pneus traseiros no drift
    for (let v = 0; v < vehicles.length; v++) {
      const src = vehicles[v];
      const rootPos = src.root.position;
      const dxApprox = rootPos.x - camPos.x;
      const dyApprox = rootPos.y - camPos.y;
      const dzApprox = rootPos.z - camPos.z;
      const carDistSq = dxApprox * dxApprox + dyApprox * dyApprox + dzApprox * dzApprox;
      if (!src.isPlayer && carDistSq > 145 * 145) {
        continue;
      }

      src.root.computeWorldMatrix(true);
      const anchor = src.bodyShell ?? src.root;
      anchor.computeWorldMatrix(true);
      const bodyMat = anchor.getWorldMatrix();

      Vector3.TransformNormalToRef(_localBack, bodyMat, _worldBack);
      _worldBack.normalize();
      _worldFwd.set(-_worldBack.x, -_worldBack.y, -_worldBack.z);
      _worldRight.set(_worldFwd.z, 0, -_worldFwd.x).normalize();

      const tips = src.exhaustTipOffsets && src.exhaustTipOffsets.length > 0 ? src.exhaustTipOffsets : QUAD_TIP_OFFSETS;
      const rearTires = src.rearTireOffsets && src.rearTireOffsets.length > 0 ? src.rearTireOffsets : REAR_TIRE_OFFSETS;

      // Trilha orgânica de pneus traseiros APENAS quando slipRatio > 0.25 (derrapagem ou patinagem)
      if (src.slipRatio > 0.25) {
        src.root.computeWorldMatrix(true);
        const rootMat = src.root.getWorldMatrix();
        const slipStrength = Math.max(0, Math.min(1, (src.slipRatio - 0.25) / 0.65));
        const distScale = src.isPlayer ? 1.0 : carDistSq > 75 * 75 ? 0.45 : 0.75;
        const emitHz = (14 + slipStrength * 22) * distScale;

        const prevTireAcc = this.tireAccumByVehicle.get(src.id) ?? 0.65;
        let tireAcc = prevTireAcc + dt * emitHz;

        while (tireAcc >= 1.0) {
          tireAcc -= 1.0 + (Math.random() - 0.5) * 0.35;
          for (let t = 0; t < rearTires.length; t++) {
            const tp = rearTires[t];
            const slot = this.allocSlot();
            if (!slot) break;

            const sideSign = t === 0 ? -1 : 1;
            const jitterLat = (Math.random() - 0.5) * 0.24;
            const jitterLong = (Math.random() - 0.5) * 0.26;
            const jitterY = Math.random() * 0.05;
            _localPt.set(tp[0] + jitterLat, tp[1] + jitterY, tp[2] + jitterLong);
            Vector3.TransformCoordinatesToRef(_localPt, rootMat, _worldPt);

            slot.active = true;
            slot.age = 0;
            slot.life = 0.54 + slipStrength * 0.32 + Math.random() * 0.22;
            slot.startScale = 0.18 + slipStrength * 0.08 + Math.random() * 0.05;
            slot.endScale = 0.72 + slipStrength * 0.46 + Math.random() * 0.26;
            slot.aspectX = 0.88 + Math.random() * 0.36;
            slot.aspectY = 0.72 + Math.random() * 0.32;
            slot.aspectZ = 0.88 + Math.random() * 0.36;
            slot.rotX = Math.random() * Math.PI * 2;
            slot.rotY = Math.random() * Math.PI * 2;
            slot.rotZ = Math.random() * Math.PI * 2;
            slot.rotVelX = (Math.random() - 0.5) * 6.2;
            slot.rotVelY = (Math.random() - 0.5) * 6.2;
            slot.rotVelZ = (Math.random() - 0.5) * 6.2;

            const tone = 0.92 + Math.random() * 0.10;
            slot.r = SMOKE_BASE_COLOR.r * tone;
            slot.g = SMOKE_BASE_COLOR.g * tone;
            slot.b = SMOKE_BASE_COLOR.b * tone;
            slot.peakAlpha =
              (0.38 + slipStrength * 0.30) * (0.82 + Math.random() * 0.30) * (src.isPlayer ? 1.0 : 0.82);
            slot.heat = 0;
            slot.seed = Math.random();
            slot.drag = 2.1 + Math.random() * 0.9;
            slot.buoyancy = 0.62 + slipStrength * 0.42 + Math.random() * 0.25;

            const outwardSpeed = sideSign * (0.95 + Math.random() * 1.45) + (Math.random() - 0.5) * 1.1;
            const backSlipSpeed = 0.55 + Math.random() * 1.35;
            const forwardCarry = Math.max(-2.0, Math.min(src.speed * 0.14, 2.2));
            slot.pos.copyFrom(_worldPt);
            slot.vel.set(
              _worldBack.x * backSlipSpeed + _worldFwd.x * forwardCarry + _worldRight.x * outwardSpeed,
              0.32 + Math.random() * 0.44,
              _worldBack.z * backSlipSpeed + _worldFwd.z * forwardCarry + _worldRight.z * outwardSpeed,
            );
          }
        }
        this.tireAccumByVehicle.set(src.id, Math.max(0, tireAcc));
      } else {
        this.tireAccumByVehicle.set(src.id, 0.5);
      }

      // Chamas azuis contínuas nos escapamentos durante o NITRO
      if (src.nitroActive) {
        const prevNitroAcc = this.nitroFlameAccumByVehicle.get(src.id) ?? 1.0;
        let nitroAcc = prevNitroAcc + dt * 42.0;
        while (nitroAcc >= 1.0) {
          nitroAcc -= 1.0;
          for (let tIdx = 0; tIdx < tips.length; tIdx++) {
            const tip = tips[tIdx];
            const flame = this.allocFlameSlot();
            if (!flame) break;

            _localPt.set(tip[0], tip[1], tip[2]);
            Vector3.TransformCoordinatesToRef(_localPt, bodyMat, _worldPt);

            flame.active = true;
            flame.age = 0;
            flame.life = 0.058 + Math.random() * 0.022;
            flame.radiusScale = 0.78 + Math.random() * 0.24;
            flame.lengthScale = 0.62 + Math.random() * 0.34;
            flame.intensity = 1.05 + Math.random() * 0.3;
            flame.seed = Math.random();
            flame.blueMode = 1.0;
            flame.pos.copyFrom(_worldPt);
            flame.dir.copyFrom(_worldBack);
            flame.vel.set(
              _worldFwd.x * src.speed * 0.98 + _worldBack.x * 2.8,
              _worldFwd.y * src.speed * 0.98 + _worldBack.y * 2.8,
              _worldFwd.z * src.speed * 0.98 + _worldBack.z * 2.8,
            );
          }
        }
        this.nitroFlameAccumByVehicle.set(src.id, nitroAcc);
      } else {
        this.nitroFlameAccumByVehicle.set(src.id, 1.0);
      }
    }

    // 2. Atualizar movimento, rotação 3D e coletar partículas ativas
    this.activeScratch.length = 0;
    for (let i = 0; i < this.pool.length; i++) {
      const p = this.pool[i];
      if (!p.active) continue;

      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        continue;
      }

      const dampFactor = Math.exp(-p.drag * dt);
      p.vel.x *= dampFactor;
      p.vel.z *= dampFactor;
      p.vel.y = p.vel.y * dampFactor + p.buoyancy * dt;

      const lifeFrac = p.age / p.life;
      const curlPhase = p.age * 4.8 + p.seed * 19.0;
      const latTurbulence = 0.42 + lifeFrac * 0.55;
      p.pos.x += (p.vel.x + Math.sin(curlPhase) * latTurbulence) * dt;
      p.pos.y += p.vel.y * dt;
      p.pos.z += (p.vel.z + Math.cos(curlPhase * 0.85) * latTurbulence) * dt;

      p.rotX += p.rotVelX * dt;
      p.rotY += p.rotVelY * dt;
      p.rotZ += p.rotVelZ * dt;

      const dx = p.pos.x - camPos.x;
      const dy = p.pos.y - camPos.y;
      const dz = p.pos.z - camPos.z;
      p.distSq = dx * dx + dy * dy + dz * dz;

      this.activeScratch.push(p);
    }

    const activeCount = this.activeScratch.length;
    if (activeCount === 0) {
      this.mesh.isVisible = false;
      this.mesh.thinInstanceCount = 0;
      this.updateFlames(dt);
      return;
    }

    // 3. Ordenação back-to-front para transparência suave sem pop
    this.activeScratch.sort((a, b) => b.distSq - a.distSq);

    for (let i = 0; i < activeCount; i++) {
      const p = this.activeScratch[i];
      const t = p.age / p.life;

      // Expansão lateral orgânica a partir do contato do pneu e decaimento suave de alpha até sumir
      const growCurve = 1.0 - Math.pow(1.0 - t, 2.0);
      const scale = p.startScale + (p.endScale - p.startScale) * growCurve;

      const fadeIn = smoothstep(0.0, 0.09, t);
      const fadeOut = Math.pow(1.0 - smoothstep(0.14, 1.0, t), 1.65);
      const alpha = p.peakAlpha * fadeIn * fadeOut;

      const lateralSpread = 1.0 + t * 0.34;
      _scaleVec.set(
        scale * p.aspectX * lateralSpread,
        scale * p.aspectY * (1.0 - t * 0.14),
        scale * p.aspectZ * lateralSpread,
      );
      Quaternion.RotationYawPitchRollToRef(p.rotY, p.rotX, p.rotZ, _rotQuat);
      Matrix.ComposeToRef(_scaleVec, _rotQuat, p.pos, _mat4);
      _mat4.copyToArray(this.matrices, i * 16);

      const cIdx = i * 4;
      this.colors[cIdx] = p.r;
      this.colors[cIdx + 1] = p.g;
      this.colors[cIdx + 2] = p.b;
      this.colors[cIdx + 3] = alpha;

      this.params[cIdx] = t;
      this.params[cIdx + 1] = p.rotZ;
      this.params[cIdx + 2] = p.heat;
      this.params[cIdx + 3] = p.seed;
    }

    this.mesh.isVisible = true;
    this.mesh.thinInstanceCount = activeCount;
    this.mesh.thinInstanceBufferUpdated('matrix');
    this.mesh.thinInstanceBufferUpdated('aSmokeColor');
    this.mesh.thinInstanceBufferUpdated('aSmokeParam');

    this.updateFlames(dt);
  }

  private updateFlames(dt: number) {
    let flameCount = 0;
    for (let i = 0; i < this.flamePool.length; i++) {
      const f = this.flamePool[i];
      if (!f.active) continue;
      f.age += dt;
      if (f.age >= f.life) {
        f.active = false;
        continue;
      }

      f.pos.x += f.vel.x * dt;
      f.pos.y += f.vel.y * dt;
      f.pos.z += f.vel.z * dt;

      Vector3.CrossToRef(_upRef, f.dir, _flameRight);
      if (_flameRight.lengthSquared() < 1e-6) {
        _flameRight.set(1, 0, 0);
      } else {
        _flameRight.normalize();
      }
      Vector3.CrossToRef(f.dir, _flameRight, _flameUp);
      _flameUp.normalize();

      Matrix.FromValuesToRef(
        _flameRight.x, _flameRight.y, _flameRight.z, 0,
        _flameUp.x, _flameUp.y, _flameUp.z, 0,
        f.dir.x, f.dir.y, f.dir.z, 0,
        0, 0, 0, 1,
        _rotMat,
      );
      Quaternion.FromRotationMatrixToRef(_rotMat, _rotQuat);

      const t = f.age / f.life;
      const pulse = 1.0 - t * 0.45;
      _scaleVec.set(f.radiusScale * pulse, f.radiusScale * pulse, f.lengthScale * (0.75 + 0.45 * (1 - t)));
      Matrix.ComposeToRef(_scaleVec, _rotQuat, f.pos, _mat4);
      _mat4.copyToArray(this.flameMatrices, flameCount * 16);

      const pIdx = flameCount * 4;
      this.flameParams[pIdx] = t;
      this.flameParams[pIdx + 1] = f.seed;
      this.flameParams[pIdx + 2] = f.intensity;
      this.flameParams[pIdx + 3] = f.blueMode;
      flameCount++;
    }

    if (flameCount === 0) {
      this.flameMesh.isVisible = false;
      this.flameMesh.thinInstanceCount = 0;
      return;
    }
    this.flameMesh.isVisible = true;
    this.flameMesh.thinInstanceCount = flameCount;
    this.flameMesh.thinInstanceBufferUpdated('matrix');
    this.flameMesh.thinInstanceBufferUpdated('aFlameParam');
  }

  public reset() {
    for (let i = 0; i < this.pool.length; i++) {
      this.pool[i].active = false;
    }
    for (let i = 0; i < this.flamePool.length; i++) {
      this.flamePool[i].active = false;
    }
    this.tireAccumByVehicle.clear();
    this.nitroFlameAccumByVehicle.clear();
    this.mesh.isVisible = false;
    this.mesh.thinInstanceCount = 0;
    this.flameMesh.isVisible = false;
    this.flameMesh.thinInstanceCount = 0;
  }

  public dispose() {
    this.mesh.dispose();
    this.material.dispose();
    this.flameMesh.dispose();
    this.flameMaterial.dispose();
  }
}
