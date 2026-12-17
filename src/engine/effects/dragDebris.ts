import {
  Camera,
  Color3,
  DynamicTexture,
  Mesh,
  MeshBuilder,
  Scene,
  StandardMaterial,
  Vector3,
} from '@babylonjs/core';

/**
 * Drag debris: dust specks / petals / leaves that sit in the world and rush past the camera when
 * driving fast. Because each particle is stationary in world space, the parallax is free and
 * physically correct; the car simply overtakes them. One thin-instance draw call, zero per-frame
 * allocations (matrices are written into a preallocated Float32Array).
 *
 * Density ramps from ~55 km/h, doubles off-road and gets denser with nitro.
 */

const MAX_DEBRIS_DESKTOP = 64;
const MAX_DEBRIS_LOW = 40;

const _fwd = new Vector3();
const _right = new Vector3();
const _up = new Vector3();

function createSpeckTexture(scene: Scene): DynamicTexture {
  const size = 48;
  const tex = new DynamicTexture('dragDebrisTex', { width: size, height: size }, scene, false);
  tex.hasAlpha = true;
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, size, size);
  // Soft irregular dust/leaf speck: bright core with a ragged warm halo.
  const cx = size * 0.5;
  const cy = size * 0.5;
  for (let i = 0; i < 14; i++) {
    const ang = (i / 14) * Math.PI * 2;
    const rad = size * (0.10 + 0.16 * ((i * 7) % 5) / 4);
    const px = cx + Math.cos(ang) * rad * 0.72;
    const py = cy + Math.sin(ang) * rad * 0.55;
    const r = size * (0.14 + 0.06 * (i % 3));
    const g = ctx.createRadialGradient(px, py, 0, px, py, r);
    g.addColorStop(0, 'rgba(255, 246, 226, 0.85)');
    g.addColorStop(0.55, 'rgba(236, 214, 178, 0.42)');
    g.addColorStop(1, 'rgba(210, 186, 150, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // slightly elongated core
  ctx.fillStyle = 'rgba(255, 250, 238, 0.92)';
  ctx.beginPath();
  ctx.ellipse(cx, cy, size * 0.16, size * 0.1, 0.7, 0, Math.PI * 2);
  ctx.fill();
  tex.update(false);
  tex.anisotropicFilteringLevel = 1;
  return tex;
}

export class DragDebrisSystem {
  private readonly mesh: Mesh;
  private readonly material: StandardMaterial;
  private readonly tex: DynamicTexture;
  private readonly count: number;
  private readonly matrices: Float32Array;
  private readonly pos: Float32Array; // world xyz per particle
  private readonly size: Float32Array;
  private readonly alive: Uint8Array;
  private spawnAcc = 0;
  private intensity = 0;
  private activeCount = 1;
  private cursor = 0;

  constructor(scene: Scene, isMobile: boolean, isSoftwareGl: boolean) {
    this.count = isMobile || isSoftwareGl ? MAX_DEBRIS_LOW : MAX_DEBRIS_DESKTOP;
    this.matrices = new Float32Array(this.count * 16);
    this.pos = new Float32Array(this.count * 3);
    this.size = new Float32Array(this.count);
    this.alive = new Uint8Array(this.count);
    for (let i = 0; i < this.count; i++) {
      this.size[i] = 0.022 + ((i * 37) % 11) * 0.0055;
      // park unused particles far below the world (zero-scale matrix written in update)
      this.pos[i * 3 + 1] = -500;
    }

    this.tex = createSpeckTexture(scene);
    this.material = new StandardMaterial('dragDebrisMat', scene);
    this.material.diffuseTexture = this.tex;
    this.material.useAlphaFromDiffuseTexture = true;
    this.material.diffuseColor = new Color3(1.0, 0.94, 0.84);
    this.material.emissiveColor = new Color3(0.30, 0.26, 0.20);
    this.material.specularColor = Color3.Black();
    this.material.disableLighting = true;
    this.material.backFaceCulling = false;
    this.material.disableDepthWrite = true;
    this.material.alpha = 0;
    this.material.fogEnabled = false;

    this.mesh = MeshBuilder.CreatePlane('dragDebrisPool', { size: 1 }, scene);
    this.mesh.material = this.material;
    this.mesh.isPickable = false;
    this.mesh.receiveShadows = false;
    this.mesh.applyFog = false;
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.mesh.doNotSyncBoundingInfo = true;
    this.mesh.thinInstanceSetBuffer('matrix', this.matrices, 16, false);
    // One degenerate instance visible at init so the material compiles during loading.
    this.mesh.thinInstanceCount = 1;
    this.mesh.isVisible = true;
  }

  public reset(): void {
    for (let i = 0; i < this.count; i++) {
      this.alive[i] = 0;
      this.pos[i * 3 + 1] = -500;
    }
    this.spawnAcc = 0;
    this.intensity = 0;
    this.material.alpha = 0;
    if (this.mesh) this.mesh.thinInstanceCount = 1;
  }

  private spawnOne(i: number, camPos: Vector3, fwd: Vector3, right: Vector3, up: Vector3, spread: number): void {
    // Deterministic-ish cheap pseudo random so we allocate nothing.
    const r1 = Math.sin(i * 12.9898 + this.spawnAcc * 78.233) * 43758.5453;
    const r2 = Math.sin(i * 4.1414 + this.spawnAcc * 3.717) * 24634.6345;
    const r3 = Math.sin(i * 7.233 + this.spawnAcc * 9.191) * 52341.7231;
    const u = r1 - Math.floor(r1);
    const v = r2 - Math.floor(r2);
    const w = r3 - Math.floor(r3);
    const ahead = 9 + u * (34 * spread);
    const lateral = (v * 2 - 1) * (3.2 + 7.5 * w);
    const height = 0.08 + w * w * (1.2 + 1.6 * spread);
    const px = camPos.x + fwd.x * ahead + right.x * lateral + up.x * height;
    const py = camPos.y + fwd.y * ahead + right.y * lateral + up.y * height;
    const pz = camPos.z + fwd.z * ahead + right.z * lateral + up.z * height;
    const o = i * 3;
    this.pos[o] = px;
    this.pos[o + 1] = Math.max(-0.2, py);
    this.pos[o + 2] = pz;
    this.alive[i] = 1;
  }

  public update(
    dt: number,
    camera: Camera,
    speedKmh: number,
    enabled: boolean,
    nitroActive: boolean,
    offRoad: boolean,
  ): void {
    const safeSpeed = Number.isFinite(speedKmh) ? Math.max(0, speedKmh) : 0;
    const speedNorm = Math.max(0, Math.min(1, (safeSpeed - 52) / 150));
    const targetIntensity = enabled && safeSpeed > 52 ? Math.pow(speedNorm, 0.85) : 0;

    if (targetIntensity <= 0.01) {
      if (this.material.alpha !== 0) this.material.alpha = 0;
      if (this.mesh.isVisible) this.mesh.isVisible = false;
      // keep particles "behind" so the next burst spawns fresh ones
      for (let i = 0; i < this.count; i++) this.alive[i] = 0;
      return;
    }
    this.intensity = targetIntensity;
    this.mesh.isVisible = true;

    const camPos = camera.position;
    const camTarget =
      'target' in camera ? (camera as { target: Vector3 }).target : Vector3.Forward();
    _fwd.copyFrom(camTarget).subtractInPlace(camPos);
    if (_fwd.lengthSquared() < 1e-6) {
      this.material.alpha = 0;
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

    // --- recycle: anything behind the camera or too far away is respawned/disabled ---
    for (let i = 0; i < this.count; i++) {
      if (!this.alive[i]) continue;
      const o = i * 3;
      const dx = this.pos[o] - camPos.x;
      const dy = this.pos[o + 1] - camPos.y;
      const dz = this.pos[o + 2] - camPos.z;
      const forwardDot = dx * _fwd.x + dy * _fwd.y + dz * _fwd.z;
      const distSq = dx * dx + dy * dy + dz * dz;
      if (forwardDot < 0.9 || distSq > 70 * 70) {
        this.alive[i] = 0;
      }
    }

    // --- spawn: rate scales with speed, off-road and nitro ---
    const density = (offRoad ? 1.55 : 1.0) * (nitroActive ? 1.55 : 1.0);
    const rate = 26 * density * Math.pow(speedNorm, 0.7);
    this.spawnAcc += rate * Math.min(0.05, Math.max(0, dt));
    const spread = offRoad ? 1.35 : 1.0;
    let guard = 0;
    while (this.spawnAcc >= 1 && guard < 6) {
      this.spawnAcc -= 1;
      guard += 1;
      // pick a dead slot (round-robin scan from a rolling cursor)
      for (let k = 0; k < this.count; k++) {
        const idx = (this.cursor + k) % this.count;
        if (!this.alive[idx]) {
          this.cursor = (idx + 1) % this.count;
          this.spawnOne(idx, camPos, _fwd, _right, _up, spread);
          break;
        }
      }
    }
    if (this.spawnAcc > 2) this.spawnAcc = 2;

    // --- write thin-instance matrices (camera facing, stretched along view dir) ---
    const stretch = 1.6 + Math.min(2.6, safeSpeed / 70);
    let active = 0;
    for (let i = 0; i < this.count; i++) {
      const m = i * 16;
      if (!this.alive[i]) {
        // collapse off-screen (zero scale)
        this.matrices.fill(0, m, m + 16);
        this.matrices[m] = 1e-6;
        this.matrices[m + 5] = 1e-6;
        this.matrices[m + 10] = 1e-6;
        this.matrices[m + 15] = 1;
        continue;
      }
      active++;
      const o = i * 3;
      const px = this.pos[o];
      const py = this.pos[o + 1];
      const pz = this.pos[o + 2];
      const s = this.size[i] * (0.8 + this.intensity * 0.5);
      // Fade particles that get very close to the camera so they don't pop across the near plane.
      const dx = px - camPos.x;
      const dy = py - camPos.y;
      const dz = pz - camPos.z;
      const near = Math.min(1, Math.max(0, (Math.sqrt(dx * dx + dy * dy + dz * dz) - 1.1) / 2.2));
      const size = s * near;
      const len = size * stretch;

      this.matrices[m] = _right.x * size;
      this.matrices[m + 1] = _right.y * size;
      this.matrices[m + 2] = _right.z * size;
      this.matrices[m + 3] = 0;
      this.matrices[m + 4] = _up.x * size;
      this.matrices[m + 5] = _up.y * size;
      this.matrices[m + 6] = _up.z * size;
      this.matrices[m + 7] = 0;
      this.matrices[m + 8] = _fwd.x * len;
      this.matrices[m + 9] = _fwd.y * len;
      this.matrices[m + 10] = _fwd.z * len;
      this.matrices[m + 11] = 0;
      this.matrices[m + 12] = px;
      this.matrices[m + 13] = py;
      this.matrices[m + 14] = pz;
      this.matrices[m + 15] = 1;
    }
    this.activeCount = Math.max(1, active);
    this.mesh.thinInstanceCount = this.activeCount;
    this.mesh.thinInstanceBufferUpdated('matrix');
    this.material.alpha = Math.min(0.92, 0.34 + 0.58 * this.intensity + (nitroActive ? 0.08 : 0));
  }

  public dispose(): void {
    this.mesh.dispose();
    this.material.dispose();
    this.tex.dispose();
  }
}
