import {
  Camera,
  Color3,
  Mesh,
  MeshBuilder,
  Scene,
  StandardMaterial,
  Vector3,
} from '@babylonjs/core';

interface SpeedStreak {
  nx: number;
  ny: number;
  z: number;
  zMin: number;
  zMax: number;
  length: number;
  thickness: number;
  speedMul: number;
}

const STREAK_COUNT = 18;

const _fwd = new Vector3();
const _right = new Vector3();
const _up = new Vector3();
const _pos = new Vector3();

export class SpeedLinesSystem {
  public readonly mesh: Mesh;
  private material: StandardMaterial;
  private streaks: SpeedStreak[] = [];
  private matrices = new Float32Array(STREAK_COUNT * 16);

  constructor(scene: Scene) {
    this.material = new StandardMaterial('speedLinesMat', scene);
    this.material.diffuseColor = Color3.White();
    this.material.emissiveColor = Color3.White();
    this.material.specularColor = Color3.Black();
    this.material.alpha = 0.25;
    this.material.disableLighting = true;
    this.material.fogEnabled = false;
    this.material.disableDepthWrite = true;
    this.material.backFaceCulling = false;

    this.mesh = MeshBuilder.CreateBox(
      'highSpeedWindLines',
      { width: 1.0, height: 1.0, depth: 1.0 },
      scene,
    );
    this.mesh.material = this.material;
    this.mesh.isPickable = false;
    this.mesh.receiveShadows = false;
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.mesh.doNotSyncBoundingInfo = true;
    this.mesh.isVisible = false;

    // Distribuir 18 traços finos exclusivamente nas bordas externas do campo de visão
    for (let i = 0; i < STREAK_COUNT; i++) {
      const side = i % 4; // 0: esquerda, 1: direita, 2: canto sup., 3: bordas lat. externas
      const frac = ((i * 0.61803398875) % 1) * 2 - 1; // -1..+1 distribuído
      const outer = 0.80 + ((i * 7) % 5) * 0.036; // 0.80..0.944 nas bordas externas

      let nx = 0;
      let ny = 0;
      if (side === 0) {
        nx = -outer;
        ny = frac * 0.86;
      } else if (side === 1) {
        nx = outer;
        ny = frac * 0.86;
      } else if (side === 2) {
        nx = frac * 0.90;
        ny = i % 8 === 2 ? outer : -outer;
      } else {
        nx = (i % 2 === 0 ? 1 : -1) * (0.76 + ((i * 3) % 4) * 0.045);
        ny = (i % 8 < 4 ? 1 : -1) * (0.58 + ((i * 5) % 4) * 0.085);
      }

      const zMin = 4.9;
      const zMax = 9.8;
      this.streaks.push({
        nx,
        ny,
        z: zMin + ((i + 0.5) / STREAK_COUNT) * (zMax - zMin),
        zMin,
        zMax,
        length: 1.15 + (i % 4) * 0.32,
        thickness: 0.011 + (i % 3) * 0.0025,
        speedMul: 0.88 + (i % 5) * 0.08,
      });
    }

    this.mesh.thinInstanceSetBuffer('matrix', this.matrices, 16, false);
    this.mesh.thinInstanceCount = STREAK_COUNT;
  }

  public update(
    dt: number,
    camera: Camera,
    aspect: number,
    speedKmh: number,
    enabled: boolean,
  ) {
    if (!enabled || speedKmh <= 110) {
      this.mesh.isVisible = false;
      return;
    }

    const intensity = Math.min(1, (speedKmh - 110) / 55);
    this.material.alpha = 0.25 * (0.35 + 0.65 * intensity);

    const camPos = camera.position;
    const camTarget =
      'target' in camera ? (camera as { target: Vector3 }).target : Vector3.Forward();
    _fwd.copyFrom(camTarget).subtractInPlace(camPos);
    if (_fwd.lengthSquared() < 1e-6) {
      this.mesh.isVisible = false;
      return;
    }
    _fwd.normalize();

    Vector3.CrossToRef(_fwd, camera.upVector, _right);
    if (_right.lengthSquared() < 1e-6) {
      _right.set(1, 0, 0);
    } else {
      _right.normalize();
    }
    Vector3.CrossToRef(_right, _fwd, _up);
    _up.normalize();

    const tanHalfV = Math.tan(camera.fov * 0.5);
    const tanHalfH = tanHalfV * Math.max(0.55, aspect);
    const zRef = 7.4;
    const travelSpeed = (22.0 + (speedKmh - 110) * 0.24) * dt;
    const lenScale = 0.85 + intensity * 0.75;

    for (let i = 0; i < STREAK_COUNT; i++) {
      const s = this.streaks[i];
      s.z -= travelSpeed * s.speedMul;
      if (s.z < s.zMin) {
        s.z = s.zMax - ((s.zMin - s.z) % (s.zMax - s.zMin));
      }

      const xOff = s.nx * zRef * tanHalfH;
      const yOff = s.ny * zRef * tanHalfV;

      _pos.set(
        camPos.x + _fwd.x * s.z + _right.x * xOff + _up.x * yOff,
        camPos.y + _fwd.y * s.z + _right.y * xOff + _up.y * yOff,
        camPos.z + _fwd.z * s.z + _right.z * xOff + _up.z * yOff,
      );

      const t = s.thickness;
      const l = s.length * lenScale;
      const mOff = i * 16;

      this.matrices[mOff] = _right.x * t;
      this.matrices[mOff + 1] = _right.y * t;
      this.matrices[mOff + 2] = _right.z * t;
      this.matrices[mOff + 3] = 0;

      this.matrices[mOff + 4] = _up.x * t;
      this.matrices[mOff + 5] = _up.y * t;
      this.matrices[mOff + 6] = _up.z * t;
      this.matrices[mOff + 7] = 0;

      this.matrices[mOff + 8] = _fwd.x * l;
      this.matrices[mOff + 9] = _fwd.y * l;
      this.matrices[mOff + 10] = _fwd.z * l;
      this.matrices[mOff + 11] = 0;

      this.matrices[mOff + 12] = _pos.x;
      this.matrices[mOff + 13] = _pos.y;
      this.matrices[mOff + 14] = _pos.z;
      this.matrices[mOff + 15] = 1;
    }

    this.mesh.isVisible = true;
    this.mesh.thinInstanceBufferUpdated('matrix');
  }

  public dispose() {
    this.mesh.dispose();
    this.material.dispose();
  }
}
