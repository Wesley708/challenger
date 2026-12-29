import {
  Camera,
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
import { driveSurfaceHeightAtToRef, type DriveSurfaceSample } from '../world/mapLayout';

export interface SkidVehicleSource {
  id: string;
  root: TransformNode;
  speed: number;
  slipRatio: number;
  brake: number;
  handbrake: boolean;
  isPlayer: boolean;
  tireWidth: number;
  rearTireOffsets: ReadonlyArray<readonly [number, number, number]>;
  /** Per-axle tire work (0..1) and front tire contact points for front-lock / understeer marks. */
  frontSlip?: number;
  rearSlip?: number;
  frontTireOffsets?: ReadonlyArray<readonly [number, number, number]>;
  frontTireWidth?: number;
}

interface SkidSegment {
  active: boolean;
  mat: Float32Array;
  age: number;
  life: number;
  baseAlpha: number;
}

interface TireTrackCursor {
  hasPrev: boolean;
  prevX: number;
  prevY: number;
  prevZ: number;
}

const MAX_SKIDS_DESKTOP = 1400;
const MAX_SKIDS_MOBILE = 800;
const SKID_FADE_START_SEC = 18.0;
const SKID_LIFETIME_SEC = 21.5;
const SKID_SURFACE_Y_OFFSET = 0.015;
const MIN_SEGMENT_LEN = 0.28;
const MAX_CONTINUOUS_GAP = 3.5;

const _localTire = new Vector3();
const _worldTire = new Vector3();
const _upRef = new Vector3(0, 1, 0);
const _fwdVec = new Vector3();
const _rightVec = new Vector3();
const _upVec = new Vector3();
const _posVec = new Vector3();
const _scaleVec = new Vector3();
const _rotMat = new Matrix();
const _rotQuat = new Quaternion();
const _mat4 = new Matrix();
const _skidSurfSample: DriveSurfaceSample = { y: 0, curbFactor: 0 };

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

function registerSkidMarkShaders() {
  if (Effect.ShadersStore['dynamicSkidMarkVertexShader']) return;

  Effect.ShadersStore['dynamicSkidMarkVertexShader'] = `
    precision highp float;

    attribute vec3 position;
    attribute vec2 uv;
    attribute vec4 world0;
    attribute vec4 world1;
    attribute vec4 world2;
    attribute vec4 world3;
    attribute vec4 aSkidParam;

    uniform mat4 viewProjection;

    varying vec2 vUv;
    varying vec3 vWorldPos;
    varying vec4 vSkidParam;

    void main(void) {
      mat4 instanceWorld = mat4(world0, world1, world2, world3);
      vec4 worldPos = instanceWorld * vec4(position, 1.0);
      vWorldPos = worldPos.xyz;
      vUv = uv;
      vSkidParam = aSkidParam;
      gl_Position = viewProjection * worldPos;
    }
  `;

  Effect.ShadersStore['dynamicSkidMarkFragmentShader'] = `
    precision highp float;

    varying vec2 vUv;
    varying vec3 vWorldPos;
    varying vec4 vSkidParam;

    uniform vec3 uCameraPos;
    uniform vec3 uFogColor;
    uniform float uFogDensity;
    uniform float uHdrMode;

    vec3 acesApprox(vec3 x) {
      return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
    }

    void main(void) {
      float alpha = clamp(vSkidParam.x, 0.0, 1.0);
      if (alpha < 0.008) {
        discard;
      }

      // Soft tire-edge feathering + subtle dual tread ribs so marks read like real rubber on asphalt
      float edgeMask = smoothstep(0.0, 0.14, vUv.x) * (1.0 - smoothstep(0.86, 1.0, vUv.x));
      float ribPattern = 0.88 + 0.12 * cos((vUv.x - 0.5) * 26.0);
      float finalAlpha = alpha * edgeMask * ribPattern;
      if (finalAlpha < 0.006) {
        discard;
      }

      // Cinza-carvão semitransparente rgba(15, 16, 20, 0.58) calibrado para HDR linear e LDR sRGB
      vec3 charcoalSrgb = vec3(15.0 / 255.0, 16.0 / 255.0, 20.0 / 255.0);
      vec3 charcoalColor = uHdrMode > 0.5 ? pow(charcoalSrgb, vec3(2.2)) : charcoalSrgb;

      float camDist = length(vWorldPos - uCameraPos);
      float fogFactor = exp(-pow(camDist * uFogDensity, 2.0));
      vec3 outColor = mix(uFogColor, charcoalColor, fogFactor);

      if (uHdrMode < 0.5) {
        outColor = acesApprox(outColor * 1.05);
        outColor = pow(outColor, vec3(1.0 / 2.2));
      }

      gl_FragColor = vec4(outColor, finalAlpha);
    }
  `;
}

export class SkidMarkSystem {
  private readonly scene: Scene;
  private mesh: Mesh;
  private material: ShaderMaterial;
  private pool: SkidSegment[] = [];
  private maxSkids: number;
  private writeCursor = 0;

  private matrices: Float32Array;
  private params: Float32Array;
  private tireCursors = new Map<string, TireTrackCursor[]>();

  constructor(scene: Scene, isMobile: boolean, isSoftwareGl: boolean) {
    this.scene = scene;
    this.maxSkids = isMobile || isSoftwareGl ? MAX_SKIDS_MOBILE : MAX_SKIDS_DESKTOP;
    this.matrices = new Float32Array(this.maxSkids * 16);
    this.params = new Float32Array(this.maxSkids * 4);

    registerSkidMarkShaders();

    this.material = new ShaderMaterial(
      'dynamicSkidMarkShaderMat',
      scene,
      { vertex: 'dynamicSkidMark', fragment: 'dynamicSkidMark' },
      {
        attributes: ['position', 'uv', 'world0', 'world1', 'world2', 'world3', 'aSkidParam'],
        uniforms: ['viewProjection', 'uCameraPos', 'uFogColor', 'uFogDensity', 'uHdrMode'],
        needAlphaBlending: true,
      },
    );
    this.material.setVector3('uCameraPos', Vector3.Zero());
    this.material.setColor3('uFogColor', scene.fogColor.clone());
    this.material.setFloat('uFogDensity', scene.fogDensity);
    this.material.setFloat('uHdrMode', !isMobile && !isSoftwareGl ? 1.0 : 0.0);
    this.material.alphaMode = Engine.ALPHA_COMBINE;
    this.material.disableDepthWrite = true;
    this.material.backFaceCulling = false;
    this.material.zOffset = 0;
    this.material.zOffsetUnits = -5;

    // Plane baked flat onto XZ (X = tire width, Z = displacement vector, Y = normal up)
    this.mesh = MeshBuilder.CreatePlane('dynamicSkidMarksPool', { width: 1, height: 1 }, scene);
    this.mesh.bakeTransformIntoVertices(Matrix.RotationX(Math.PI * 0.5));
    this.mesh.disableEdgesRendering();
    this.mesh.isPickable = false;
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.mesh.doNotSyncBoundingInfo = true;
    this.mesh.receiveShadows = false;
    this.mesh.material = this.material;
    this.mesh.isVisible = false;

    for (let i = 0; i < this.maxSkids; i++) {
      this.pool.push({
        active: false,
        mat: new Float32Array(16),
        age: 0,
        life: SKID_LIFETIME_SEC,
        baseAlpha: 0.58,
      });
    }

    this.mesh.thinInstanceSetBuffer('matrix', this.matrices, 16, false);
    this.mesh.thinInstanceSetBuffer('aSkidParam', this.params, 4, false);
    this.mesh.thinInstanceCount = 0;
  }

  private allocSegment(): SkidSegment {
    const slot = this.pool[this.writeCursor];
    this.writeCursor = (this.writeCursor + 1) % this.maxSkids;
    return slot;
  }

  public update(dt: number, camera: Camera, vehicles: SkidVehicleSource[]) {
    const camPos = camera.globalPosition;
    this.material.setVector3('uCameraPos', camPos);
    this.material.setColor3('uFogColor', this.scene.fogColor);
    this.material.setFloat('uFogDensity', this.scene.fogDensity);

    for (let v = 0; v < vehicles.length; v++) {
      const src = vehicles[v];
      const rootPos = src.root.position;
      const dxCam = rootPos.x - camPos.x;
      const dzCam = rootPos.z - camPos.z;
      if (!src.isPlayer && dxCam * dxCam + dzCam * dzCam > 95 * 95) {
        const cursors = this.tireCursors.get(src.id);
        if (cursors) {
          for (let t = 0; t < cursors.length; t++) {
            cursors[t].hasPrev = false;
          }
        }
        continue;
      }

      const absSpeed = Math.abs(src.speed);
      const frontOffsets = src.frontTireOffsets ?? [];
      const totalTires = src.rearTireOffsets.length + frontOffsets.length;
      const rearSlipVal = src.rearSlip ?? src.slipRatio;
      const frontSlipVal = src.frontSlip ?? 0;
      const isHardBraking = (src.brake > 0.70 && absSpeed > 4.0) || (src.handbrake && absSpeed > 1.5);
      const brakeStrength =
        isHardBraking && src.brake > 0.70
          ? clamp(src.brake - 0.15, 0.45, 0.98)
          : src.handbrake && absSpeed > 1.5
            ? clamp(0.9, 0.45, 0.98)
            : 0;
      const rearSlipStrength =
        rearSlipVal > 0.30 ? clamp((rearSlipVal - 0.30) / 0.50, 0.34, 1.0) : 0;
      const frontSlipStrength =
        frontSlipVal > 0.30 ? clamp((frontSlipVal - 0.30) / 0.50, 0.34, 1.0) : 0;
      const rearActive =
        rearSlipStrength > 0 || brakeStrength > 0 || (src.handbrake && absSpeed > 1.5);
      const frontActive = frontSlipStrength > 0 || brakeStrength > 0;

      if (!rearActive && !frontActive) {
        const cursors = this.tireCursors.get(src.id);
        if (cursors) {
          for (let t = 0; t < cursors.length; t++) {
            cursors[t].hasPrev = false;
          }
        }
        continue;
      }

      src.root.computeWorldMatrix(true);
      const rootMat = src.root.getWorldMatrix();

      let vehicleCursors = this.tireCursors.get(src.id);
      if (!vehicleCursors || vehicleCursors.length < totalTires) {
        vehicleCursors = Array.from({ length: totalTires }, () => ({
          hasPrev: false,
          prevX: 0,
          prevY: 0,
          prevZ: 0,
        }));
        this.tireCursors.set(src.id, vehicleCursors);
      }

      for (let t = 0; t < totalTires; t++) {
        const isFrontTire = t >= src.rearTireOffsets.length;
        const tp = isFrontTire
          ? frontOffsets[t - src.rearTireOffsets.length]
          : src.rearTireOffsets[t];
        const cursor = vehicleCursors[t];
        const tireStrength = isFrontTire
          ? Math.max(frontSlipStrength, brakeStrength * 0.92)
          : Math.max(
              rearSlipStrength,
              brakeStrength,
              src.handbrake && absSpeed > 1.5 ? 0.9 : 0,
            );
        if (tireStrength <= 0.01) {
          cursor.hasPrev = false;
          continue;
        }
        const tireWidth = isFrontTire
          ? (src.frontTireWidth ?? src.tireWidth * 0.9)
          : src.tireWidth;
        const segmentAlpha = 0.58 * (0.72 + 0.28 * Math.max(0.34, tireStrength));

        _localTire.set(tp[0], 0.0, tp[2]);
        Vector3.TransformCoordinatesToRef(_localTire, rootMat, _worldTire);

        const currX = _worldTire.x;
        const currZ = _worldTire.z;
        const currY = driveSurfaceHeightAtToRef(currX, currZ, _skidSurfSample).y + SKID_SURFACE_Y_OFFSET;

        if (!cursor.hasPrev) {
          cursor.hasPrev = true;
          cursor.prevX = currX;
          cursor.prevY = currY;
          cursor.prevZ = currZ;
          continue;
        }

        const segDx = currX - cursor.prevX;
        const segDy = currY - cursor.prevY;
        const segDz = currZ - cursor.prevZ;
        const segDist = Math.hypot(segDx, segDy, segDz);

        if (segDist > MAX_CONTINUOUS_GAP) {
          cursor.prevX = currX;
          cursor.prevY = currY;
          cursor.prevZ = currZ;
          continue;
        }

        if (segDist < MIN_SEGMENT_LEN) {
          continue;
        }

        const invDist = 1.0 / segDist;
        const midX = (cursor.prevX + currX) * 0.5;
        const midZ = (cursor.prevZ + currZ) * 0.5;
        const midGroundY = driveSurfaceHeightAtToRef(midX, midZ, _skidSurfSample).y + SKID_SURFACE_Y_OFFSET;
        const midY = Math.max(midGroundY, (cursor.prevY + currY) * 0.5);

        const seg = this.allocSegment();
        seg.active = true;
        seg.age = 0;
        seg.life = SKID_LIFETIME_SEC;
        seg.baseAlpha = segmentAlpha;

        _fwdVec.set(segDx * invDist, segDy * invDist, segDz * invDist).normalize();
        Vector3.CrossToRef(_upRef, _fwdVec, _rightVec);
        if (_rightVec.lengthSquared() < 1e-6) {
          _rightVec.set(1, 0, 0);
        } else {
          _rightVec.normalize();
        }
        Vector3.CrossToRef(_fwdVec, _rightVec, _upVec);
        _upVec.normalize();

        Matrix.FromValuesToRef(
          _rightVec.x, _rightVec.y, _rightVec.z, 0,
          _upVec.x, _upVec.y, _upVec.z, 0,
          _fwdVec.x, _fwdVec.y, _fwdVec.z, 0,
          0, 0, 0, 1,
          _rotMat,
        );
        Quaternion.FromRotationMatrixToRef(_rotMat, _rotQuat);
        _scaleVec.set(tireWidth, 1, segDist + 0.04);
        _posVec.set(midX, midY, midZ);
        Matrix.ComposeToRef(_scaleVec, _rotQuat, _posVec, _mat4);
        _mat4.copyToArray(seg.mat, 0);

        cursor.prevX = currX;
        cursor.prevY = currY;
        cursor.prevZ = currZ;
      }
    }

    let activeCount = 0;
    for (let i = 0; i < this.pool.length; i++) {
      const seg = this.pool[i];
      if (!seg.active) continue;

      seg.age += dt;
      if (seg.age >= seg.life) {
        seg.active = false;
        continue;
      }

      const fadeOut =
        seg.age > SKID_FADE_START_SEC
          ? 1.0 - smoothstep(SKID_FADE_START_SEC, seg.life, seg.age)
          : 1.0;
      const alpha = seg.baseAlpha * fadeOut;

      this.matrices.set(seg.mat, activeCount * 16);

      const pIdx = activeCount * 4;
      this.params[pIdx] = alpha;
      this.params[pIdx + 1] = 0;
      this.params[pIdx + 2] = 0;
      this.params[pIdx + 3] = 0;
      activeCount++;
    }

    if (activeCount === 0) {
      this.mesh.isVisible = false;
      this.mesh.thinInstanceCount = 0;
      return;
    }

    this.mesh.isVisible = true;
    this.mesh.thinInstanceCount = activeCount;
    this.mesh.thinInstanceBufferUpdated('matrix');
    this.mesh.thinInstanceBufferUpdated('aSkidParam');
  }

  public reset() {
    for (let i = 0; i < this.pool.length; i++) {
      this.pool[i].active = false;
    }
    this.writeCursor = 0;
    this.tireCursors.clear();
    this.mesh.isVisible = false;
    this.mesh.thinInstanceCount = 0;
  }

  public dispose() {
    this.tireCursors.clear();
    this.mesh.dispose();
    this.material.dispose();
  }
}
