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
  Vector3,
} from '@babylonjs/core';
import { driveSurfaceHeightAtToRef, type DriveSurfaceSample } from '../world/mapLayout';

export interface CollisionSparkEvent {
  active: boolean;
  worldX: number;
  worldY: number;
  worldZ: number;
  normalX: number;
  normalZ: number;
  carVx: number;
  carVz: number;
  deltaV: number;
  scrapeFactor: number;
}

interface SparkParticle {
  active: boolean;
  pos: Vector3;
  vel: Vector3;
  age: number;
  life: number;
  thickness: number;
  baseLength: number;
  intensity: number;
  seed: number;
}

const MAX_SPARKS_DESKTOP = 78;
const MAX_SPARKS_LOW = 42;
const SPARK_GRAVITY = -16.5;

const _dir = new Vector3();
const _right = new Vector3();
const _up = new Vector3();
const _upRef = new Vector3(0, 1, 0);
const _altRef = new Vector3(1, 0, 0);
const _rotMat = new Matrix();
const _rotQuat = new Quaternion();
const _scaleVec = new Vector3();
const _mat4 = new Matrix();
const _sparkSurfSample: DriveSurfaceSample = { y: 0, curbFactor: 0 };

function registerCollisionSparkShaders() {
  if (Effect.ShadersStore['collisionSparkVertexShader']) return;

  Effect.ShadersStore['collisionSparkVertexShader'] = `
    precision highp float;

    attribute vec3 position;
    attribute vec4 world0;
    attribute vec4 world1;
    attribute vec4 world2;
    attribute vec4 world3;
    attribute vec4 aSparkParam;

    uniform mat4 viewProjection;

    varying float vAxial;
    varying vec4 vSparkParam;

    void main(void) {
      mat4 instanceWorld = mat4(world0, world1, world2, world3);
      vec4 worldPos = instanceWorld * vec4(position, 1.0);
      vAxial = clamp(position.z + 0.5, 0.0, 1.0);
      vSparkParam = aSparkParam;
      gl_Position = viewProjection * worldPos;
    }
  `;

  Effect.ShadersStore['collisionSparkFragmentShader'] = `
    precision highp float;

    varying float vAxial;
    varying vec4 vSparkParam;

    void main(void) {
      float ageNorm = clamp(vSparkParam.x, 0.0, 1.0);
      float seed = vSparkParam.y;
      float intensity = vSparkParam.z;

      float lifeFade = pow(1.0 - smoothstep(0.05, 1.0, ageNorm), 1.35);
      float headWeight = smoothstep(0.0, 0.72, vAxial);
      float flicker = 0.78 + 0.22 * sin(ageNorm * 58.0 + seed * 41.0);
      float alpha = clamp(lifeFade * (0.35 + 0.65 * headWeight) * flicker * intensity, 0.0, 1.0);
      if (alpha < 0.015) {
        discard;
      }

      // Bright orange sparks (#ff6600) with warm ember tail and hot core
      vec3 emberTail = vec3(1.00, 0.22, 0.01);
      vec3 brightOrange = vec3(1.00, 0.42, 0.02);
      vec3 goldCore = vec3(1.00, 0.72, 0.18);

      vec3 col = mix(emberTail, brightOrange, smoothstep(0.05, 0.50, vAxial));
      col = mix(col, goldCore, smoothstep(0.60, 0.98, vAxial) * (1.0 - ageNorm * 0.55));

      gl_FragColor = vec4(col * (1.75 + intensity * 0.90), alpha);
    }
  `;
}

export class CollisionSparksSystem {
  private mesh: Mesh;
  private material: ShaderMaterial;
  private pool: SparkParticle[] = [];
  private matrices: Float32Array;
  private params: Float32Array;

  constructor(scene: Scene, isMobile: boolean, isSoftwareGl: boolean) {
    const maxSparks = isMobile || isSoftwareGl ? MAX_SPARKS_LOW : MAX_SPARKS_DESKTOP;
    this.matrices = new Float32Array(maxSparks * 16);
    this.params = new Float32Array(maxSparks * 4);

    registerCollisionSparkShaders();

    this.material = new ShaderMaterial(
      'collisionSparkShaderMat',
      scene,
      { vertex: 'collisionSpark', fragment: 'collisionSpark' },
      {
        attributes: ['position', 'world0', 'world1', 'world2', 'world3', 'aSparkParam'],
        uniforms: ['viewProjection'],
        needAlphaBlending: true,
      },
    );
    this.material.alphaMode = Engine.ALPHA_ADD;
    this.material.disableDepthWrite = true;
    this.material.backFaceCulling = false;

    // Tapered low-poly streak aligned along local Z (-0.5..+0.5)
    this.mesh = MeshBuilder.CreateBox(
      'collisionSparkParticles',
      { width: 0.036, height: 0.036, depth: 1.0 },
      scene,
    );
    this.mesh.disableEdgesRendering();
    this.mesh.isPickable = false;
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.mesh.doNotSyncBoundingInfo = true;
    this.mesh.receiveShadows = false;
    this.mesh.material = this.material;
    this.mesh.isVisible = false;

    for (let i = 0; i < maxSparks; i++) {
      this.pool.push({
        active: false,
        pos: new Vector3(),
        vel: new Vector3(),
        age: 0,
        life: 0.35,
        thickness: 1.0,
        baseLength: 0.22,
        intensity: 1.0,
        seed: Math.random(),
      });
    }

    this.mesh.thinInstanceSetBuffer('matrix', this.matrices, 16, false);
    this.mesh.thinInstanceSetBuffer('aSparkParam', this.params, 4, false);
    this.mesh.thinInstanceCount = 0;
  }

  private allocSlot(): SparkParticle | null {
    let oldest: SparkParticle | null = null;
    let oldestFrac = -1;
    for (let i = 0; i < this.pool.length; i++) {
      const s = this.pool[i];
      if (!s.active) return s;
      const frac = s.age / s.life;
      if (frac > oldestFrac) {
        oldestFrac = frac;
        oldest = s;
      }
    }
    return oldest;
  }

  public emit(ev: CollisionSparkEvent, isPlayer = true, countScale = 1.0) {
    if (!ev.active || ev.deltaV <= 1.15 || countScale <= 0) return;

    const strength = Math.max(0.25, Math.min(1.6, (ev.deltaV - 1.0) / 5.5 + ev.scrapeFactor * 0.45));
    const rawCount = isPlayer
      ? Math.min(18, Math.max(12, Math.round(12 + Math.min(6, Math.max(0, strength - 0.15) * 4.8))))
      : Math.min(14, Math.max(6, Math.round(6 + Math.min(8, strength * 5.2))));
    const baseCount = Math.max(1, Math.round(rawCount * 0.3 * countScale));

    const carSpeed = Math.hypot(ev.carVx, ev.carVz);
    const invCarSpd = carSpeed > 0.5 ? 1 / carSpeed : 0;
    const travelX = ev.carVx * invCarSpd;
    const travelZ = ev.carVz * invCarSpd;

    // Outward vector away from the barrier
    const nx = ev.normalX;
    const nz = ev.normalZ;
    // Perpendicular tangent in XZ
    const tx = -nz;
    const tz = nx;

    for (let i = 0; i < baseCount; i++) {
      const slot = this.allocSlot();
      if (!slot) break;

      const spreadTan = (Math.random() - 0.5) * 1.4;
      const outPush = 1.6 + Math.random() * (4.4 + strength * 3.8);
      const backTrail = carSpeed > 1.5 ? -(carSpeed * (0.22 + Math.random() * 0.34)) : 0;
      const upKick = 1.4 + Math.random() * (4.2 + strength * 2.8);

      slot.active = true;
      slot.age = 0;
      slot.life = 0.24 + Math.random() * 0.38;
      slot.thickness = 0.72 + Math.random() * 0.65;
      slot.baseLength = 0.16 + Math.random() * 0.14;
      slot.intensity = 0.95 + Math.random() * 0.55;
      slot.seed = Math.random();

      slot.pos.set(
        ev.worldX + tx * (Math.random() - 0.5) * 0.35 + nx * 0.04,
        ev.worldY + (Math.random() - 0.5) * 0.18,
        ev.worldZ + tz * (Math.random() - 0.5) * 0.35 + nz * 0.04,
      );

      slot.vel.set(
        ev.carVx * 0.48 + nx * outPush + tx * spreadTan * 2.8 + travelX * backTrail,
        upKick,
        ev.carVz * 0.48 + nz * outPush + tz * spreadTan * 2.8 + travelZ * backTrail,
      );
    }
  }

  public update(dt: number, camera: Camera) {
    const camPos = camera.globalPosition;
    let activeCount = 0;

    for (let i = 0; i < this.pool.length; i++) {
      const s = this.pool[i];
      if (!s.active) continue;

      s.age += dt;
      if (s.age >= s.life) {
        s.active = false;
        continue;
      }

      const drag = Math.exp(-1.35 * dt);
      s.vel.x *= drag;
      s.vel.z *= drag;
      s.vel.y = s.vel.y * drag + SPARK_GRAVITY * dt;

      s.pos.x += s.vel.x * dt;
      s.pos.y += s.vel.y * dt;
      s.pos.z += s.vel.z * dt;

      // Ground bounce so bright orange sparks skitter across the asphalt
      const groundY = driveSurfaceHeightAtToRef(s.pos.x, s.pos.z, _sparkSurfSample).y + 0.025;
      if (s.pos.y <= groundY && s.vel.y < 0) {
        s.pos.y = groundY;
        s.vel.y = -s.vel.y * (0.35 + Math.random() * 0.20);
        s.vel.x *= 0.85;
        s.vel.z *= 0.85;
      }

      const dx = s.pos.x - camPos.x;
      const dy = s.pos.y - camPos.y;
      const dz = s.pos.z - camPos.z;
      if (dx * dx + dy * dy + dz * dz > 95 * 95) {
        continue;
      }

      const velLen = s.vel.length();
      if (velLen > 0.05) {
        _dir.copyFrom(s.vel).scaleInPlace(1 / velLen);
      } else {
        _dir.set(0, 1, 0);
      }

      const refAxis = Math.abs(_dir.y) > 0.94 ? _altRef : _upRef;
      Vector3.CrossToRef(refAxis, _dir, _right);
      _right.normalize();
      Vector3.CrossToRef(_dir, _right, _up);
      _up.normalize();

      Matrix.FromValuesToRef(
        _right.x, _right.y, _right.z, 0,
        _up.x, _up.y, _up.z, 0,
        _dir.x, _dir.y, _dir.z, 0,
        0, 0, 0, 1,
        _rotMat,
      );
      Quaternion.FromRotationMatrixToRef(_rotMat, _rotQuat);

      const t = s.age / s.life;
      const stretch = s.baseLength + Math.min(velLen, 34) * 0.024;
      const thick = s.thickness * (1.0 - t * 0.45);
      _scaleVec.set(thick, thick, stretch);
      Matrix.ComposeToRef(_scaleVec, _rotQuat, s.pos, _mat4);
      _mat4.copyToArray(this.matrices, activeCount * 16);

      const pIdx = activeCount * 4;
      this.params[pIdx] = t;
      this.params[pIdx + 1] = s.seed;
      this.params[pIdx + 2] = s.intensity;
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
    this.mesh.thinInstanceBufferUpdated('aSparkParam');
  }

  public reset() {
    for (let i = 0; i < this.pool.length; i++) {
      this.pool[i].active = false;
    }
    this.mesh.isVisible = false;
    this.mesh.thinInstanceCount = 0;
  }

  public dispose() {
    this.mesh.dispose();
    this.material.dispose();
  }
}
