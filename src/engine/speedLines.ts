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

const STREAK_COUNT = 36;

const _fwd = new Vector3();
const _right = new Vector3();
const _up = new Vector3();
const _pos = new Vector3();
const _dir = new Vector3();
const _sRight = new Vector3();
const _sUp = new Vector3();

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
    this.material.alpha = 0;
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

    // Distribuir 36 traços finos nas bordas externas do campo de visão para forte sensação de velocidade
    for (let i = 0; i < STREAK_COUNT; i++) {
      const side = i % 4; // 0: esquerda, 1: direita, 2: canto sup./inf., 3: cantos externos
      const frac = ((i * 0.61803398875) % 1) * 2 - 1; // -1..+1 distribuído
      const outer = 0.78 + ((i * 7) % 6) * 0.035; // 0.78..0.955 nas bordas externas

      let nx = 0;
      let ny = 0;
      if (side === 0) {
        nx = -outer;
        ny = frac * 0.88;
      } else if (side === 1) {
        nx = outer;
        ny = frac * 0.88;
      } else if (side === 2) {
        nx = frac * 0.92;
        ny = i % 8 === 2 ? outer : -outer;
      } else {
        nx = (i % 2 === 0 ? 1 : -1) * (0.74 + ((i * 3) % 4) * 0.05);
        ny = (i % 8 < 4 ? 1 : -1) * (0.60 + ((i * 5) % 4) * 0.08);
      }

      const zMin = 1.15;
      const zMax = 4.95;
      this.streaks.push({
        nx,
        ny,
        z: zMin + ((i + 0.5) / STREAK_COUNT) * (zMax - zMin),
        zMin,
        zMax,
        length: 0.48 + (i % 5) * 0.15,
        thickness: 0.0042 + (i % 3) * 0.0012,
        speedMul: 0.85 + (i % 6) * 0.08,
      });
    }

    this.mesh.thinInstanceSetBuffer('matrix', this.matrices, 16, false);
    this.mesh.thinInstanceCount = STREAK_COUNT;
  }

  public reset() {
    this.material.alpha = 0;
    this.mesh.isVisible = false;
  }

  public update(
    dt: number,
    camera: Camera,
    aspect: number,
    speedKmh: number,
    enabled: boolean,
    nitroActive = false,
  ) {
    if (!enabled || (speedKmh <= 125 && !nitroActive)) {
      this.material.alpha = 0;
      this.mesh.isVisible = false;
      return;
    }

    const speedIntensity = Math.min(1, Math.max(0, (speedKmh - 125) / 85));
    const nitroIntensity = nitroActive
      ? Math.min(1, 0.24 + (Math.max(0, speedKmh) / 185) * 0.76)
      : 0;
    const intensity = Math.max(speedIntensity, nitroIntensity);
    this.material.alpha = (nitroActive ? 0.44 : 0.38) * intensity;
    this.material.emissiveColor.set(
      nitroActive ? 0.84 : 1.0,
      nitroActive ? 0.94 : 1.0,
      1.0,
    );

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
    const travelSpeed =
      (15.0 + Math.max(0, speedKmh - 95) * 0.2 + (nitroActive ? 7.5 : 0)) * dt;
    const lenScale = 0.85 + intensity * 0.85;

    for (let i = 0; i < STREAK_COUNT; i++) {
      const s = this.streaks[i];
      s.z -= travelSpeed * s.speedMul;
      if (s.z < s.zMin) {
        s.z = s.zMax - ((s.zMin - s.z) % (s.zMax - s.zMin));
      }

      const rx = s.nx * tanHalfH;
      const ry = s.ny * tanHalfV;

      _dir
        .set(
          _fwd.x + _right.x * rx + _up.x * ry,
          _fwd.y + _right.y * rx + _up.y * ry,
          _fwd.z + _right.z * rx + _up.z * ry,
        )
        .normalize();

      Vector3.CrossToRef(_dir, _up, _sRight);
      if (_sRight.lengthSquared() < 1e-6) {
        _sRight.copyFrom(_right);
      } else {
        _sRight.normalize();
      }
      Vector3.CrossToRef(_sRight, _dir, _sUp);
      _sUp.normalize();

      _pos.set(
        camPos.x + (_fwd.x + _right.x * rx + _up.x * ry) * s.z,
        camPos.y + (_fwd.y + _right.y * rx + _up.y * ry) * s.z,
        camPos.z + (_fwd.z + _right.z * rx + _up.z * ry) * s.z,
      );

      const t = s.thickness;
      const l = s.length * lenScale;
      const mOff = i * 16;

      this.matrices[mOff] = _sRight.x * t;
      this.matrices[mOff + 1] = _sRight.y * t;
      this.matrices[mOff + 2] = _sRight.z * t;
      this.matrices[mOff + 3] = 0;

      this.matrices[mOff + 4] = _sUp.x * t;
      this.matrices[mOff + 5] = _sUp.y * t;
      this.matrices[mOff + 6] = _sUp.z * t;
      this.matrices[mOff + 7] = 0;

      this.matrices[mOff + 8] = _dir.x * l;
      this.matrices[mOff + 9] = _dir.y * l;
      this.matrices[mOff + 10] = _dir.z * l;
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
