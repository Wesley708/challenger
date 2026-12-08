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
import { driveSurfaceHeightAt } from './mapLayout';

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
}

interface SkidSegment {
  active: boolean;
  midX: number;
  midY: number;
  midZ: number;
  dirX: number;
  dirY: number;
  dirZ: number;
  length: number;
  width: number;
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
const SKID_LIFETIME_SEC = 18.0;
const SKID_FADE_START_SEC = 14.5;
const SKID_SURFACE_Y_OFFSET = 0.015;
const MIN_SEGMENT_LEN = 0.34;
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

      // Charcoal gray rgba(15, 15, 18, 0.55) calibrated for both HDR linear and LDR sRGB pipelines
      vec3 charcoalSrgb = vec3(15.0 / 255.0, 15.0 / 255.0, 18.0 / 255.0);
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
  private mesh: Mesh;
  private material: ShaderMaterial;
  private pool: SkidSegment[] = [];
  private maxSkids: number;
  private writeCursor = 0;

  private matrices: Float32Array;
  private params: Float32Array;
  private tireCursors = new Map<string, TireTrackCursor>();

  constructor(scene: Scene, isMobile: boolean, isSoftwareGl: boolean) {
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
    this.material.zOffset = -3;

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
        midX: 0,
        midY: 0,
        midZ: 0,
        dirX: 0,
        dirY: 0,
        dirZ: 1,
        length: 0.4,
        width: 0.34,
        age: 0,
        life: SKID_LIFETIME_SEC,
        baseAlpha: 0.55,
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

    for (let v = 0; v < vehicles.length; v++) {
      const src = vehicles[v];
      const rootPos = src.root.position;
      const dxCam = rootPos.x - camPos.x;
      const dzCam = rootPos.z - camPos.z;
      if (!src.isPlayer && dxCam * dxCam + dzCam * dzCam > 155 * 155) {
        for (let t = 0; t < src.rearTireOffsets.length; t++) {
          const cur = this.tireCursors.get(`${src.id}_${t}`);
          if (cur) cur.hasPrev = false;
        }
        continue;
      }

      const absSpeed = Math.abs(src.speed);
      const isSlipping = src.slipRatio > 0.35;
      const isHardBraking =
        (src.brake > 0.62 && absSpeed > 4.2) || (src.handbrake && absSpeed > 3.2);

      if (!isSlipping && !isHardBraking) {
        for (let t = 0; t < src.rearTireOffsets.length; t++) {
          const cur = this.tireCursors.get(`${src.id}_${t}`);
          if (cur) cur.hasPrev = false;
        }
        continue;
      }

      const slipStrength = isSlipping ? clamp((src.slipRatio - 0.35) / 0.48, 0.35, 1.0) : 0;
      const brakeStrength = isHardBraking
        ? clamp(Math.max(src.brake, src.handbrake ? 0.92 : 0) - 0.15, 0.45, 0.96)
        : 0;
      const skidIntensity = Math.max(slipStrength, brakeStrength);
      const segmentAlpha = 0.55 * (0.68 + 0.32 * skidIntensity);

      src.root.computeWorldMatrix(true);
      const rootMat = src.root.getWorldMatrix();

      for (let t = 0; t < src.rearTireOffsets.length; t++) {
        const tp = src.rearTireOffsets[t];
        const key = `${src.id}_${t}`;
        let cursor = this.tireCursors.get(key);
        if (!cursor) {
          cursor = { hasPrev: false, prevX: 0, prevY: 0, prevZ: 0 };
          this.tireCursors.set(key, cursor);
        }

        _localTire.set(tp[0], 0.0, tp[2]);
        Vector3.TransformCoordinatesToRef(_localTire, rootMat, _worldTire);

        const currX = _worldTire.x;
        const currZ = _worldTire.z;
        const currY = driveSurfaceHeightAt(currX, currZ).y + SKID_SURFACE_Y_OFFSET;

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
        const midGroundY = driveSurfaceHeightAt(midX, midZ).y + SKID_SURFACE_Y_OFFSET;
        const midY = Math.max(midGroundY, (cursor.prevY + currY) * 0.5);

        const seg = this.allocSegment();
        seg.active = true;
        seg.midX = midX;
        seg.midY = midY;
        seg.midZ = midZ;
        seg.dirX = segDx * invDist;
        seg.dirY = segDy * invDist;
        seg.dirZ = segDz * invDist;
        seg.length = segDist + 0.025;
        seg.width = src.tireWidth;
        seg.age = 0;
        seg.life = SKID_LIFETIME_SEC;
        seg.baseAlpha = segmentAlpha;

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

      _fwdVec.set(seg.dirX, seg.dirY, seg.dirZ).normalize();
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
      _scaleVec.set(seg.width, 1, seg.length);
      _posVec.set(seg.midX, seg.midY, seg.midZ);
      Matrix.ComposeToRef(_scaleVec, _rotQuat, _posVec, _mat4);
      _mat4.copyToArray(this.matrices, activeCount * 16);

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
