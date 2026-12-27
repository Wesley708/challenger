import {
  Camera,
  Constants,
  Effect,
  Mesh,
  MeshBuilder,
  Scene,
  ShaderMaterial,
  Vector3,
} from '@babylonjs/core';

interface AirParticle {
  px: number;
  py: number;
  pz: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  seed: number;
  kind: number;
  spin: number;
  alphaMul: number;
  alive: boolean;
}

// Reduced by 40% from 170/92 for cleaner visibility at high speed.
const PARTICLE_COUNT_DESKTOP = 102;
const PARTICLE_COUNT_LOW = 55;
const SPEED_LINES_START_KMH = 150;

const _fwd = new Vector3();
const _right = new Vector3();
const _up = new Vector3();
const _viewDir = new Vector3();
const _perp = new Vector3();
const _along = new Vector3();

function registerAirParticleShaders(): void {
  if (Effect.ShadersStore['airSpeedParticleVertexShader']) return;

  Effect.ShadersStore['airSpeedParticleVertexShader'] = `
    precision highp float;

    attribute vec3 position;
    attribute vec2 uv;
    attribute vec4 world0;
    attribute vec4 world1;
    attribute vec4 world2;
    attribute vec4 world3;
    attribute vec4 aAirParticle;

    uniform mat4 viewProjection;

    varying vec2 vUv;
    varying vec4 vParam;

    void main(void) {
      mat4 instanceWorld = mat4(world0, world1, world2, world3);
      vec4 worldPos = instanceWorld * vec4(position, 1.0);
      vUv = uv;
      vParam = aAirParticle;
      gl_Position = viewProjection * worldPos;
    }
  `;

  Effect.ShadersStore['airSpeedParticleFragmentShader'] = `
    precision highp float;

    varying vec2 vUv;
    varying vec4 vParam;

    uniform float uNight;
    uniform float uTime;

    void main(void) {
      float alphaIn = vParam.x;
      float seed = vParam.y;
      float kind = vParam.z;
      float blurFactor = vParam.w;

      if (alphaIn <= 0.004) {
        discard;
      }

      // p.x: cross-streak width [-1..1], p.y: velocity motion-blur axis [-1..1]
      vec2 p = vUv * 2.0 - 1.0;

      // Cross-section profile: soft Gaussian blur halo + brighter fine particle center
      float ax = abs(p.x);
      float crossCore = exp(-ax * ax * mix(7.0, 14.0, blurFactor));
      float crossHalo = exp(-ax * ax * 3.2) * 0.34;
      float crossProfile = clamp(crossCore + crossHalo, 0.0, 1.0);

      // Longitudinal motion-blur shutter envelope: smooth feathered leading & trailing streak
      float ay = abs(p.y);
      float streakBody = pow(max(0.0, 1.0 - ay), mix(1.85, 0.82, blurFactor));
      float headPeak = exp(-pow(p.y + 0.12 * blurFactor, 2.0) * mix(4.2, 2.1, blurFactor));
      float longProfile = mix(streakBody, headPeak * streakBody * 1.35, 0.45);

      // Subtle organic variation per particle so each streak feels physical
      float grain = 0.84 + 0.16 * sin(p.y * 6.0 + seed * 29.0);
      float shapeAlpha = crossProfile * longProfile * grain;
      float coreHot = crossCore * longProfile;

      float shimmer = 0.80 + 0.20 * sin(uTime * (4.5 + seed * 5.0) + seed * 43.0);
      // Slight energy conservation when stretched into motion-blurred lines
      float energyScale = mix(1.0, 0.78, blurFactor);
      float finalAlpha = clamp(alphaIn * shapeAlpha * shimmer * energyScale, 0.0, 0.88);
      if (finalAlpha < 0.008) {
        discard;
      }

      // Day: warm sunlit dust & aerodynamic white wisps; Night: silver-blue
      vec3 dayDust = mix(vec3(0.96, 0.90, 0.78), vec3(1.0, 0.98, 0.92), coreHot);
      vec3 dayStreak = mix(vec3(0.84, 0.90, 0.98), vec3(0.98, 0.99, 1.0), coreHot);
      vec3 baseDay = mix(dayDust, dayStreak, smoothstep(0.35, 0.75, max(kind, blurFactor * 0.8)));
      vec3 baseNight = mix(vec3(0.56, 0.68, 0.88), vec3(0.88, 0.94, 1.0), coreHot);
      vec3 col = mix(baseDay, baseNight, clamp(uNight, 0.0, 1.0));

      gl_FragColor = vec4(col, finalAlpha);
    }
  `;
}

export class SpeedLinesSystem {
  public readonly mesh: Mesh;
  private material: ShaderMaterial;
  private particles: AirParticle[] = [];
  private count: number;
  private matrices: Float32Array;
  private params: Float32Array;
  private spawnAcc = 0;
  private cursor = 0;
  private time = 0;
  private rngState = 1337;
  private warmupFrames = 2;

  constructor(scene: Scene, isMobile = false, isSoftwareGl = false) {
    this.count = isMobile || isSoftwareGl ? PARTICLE_COUNT_LOW : PARTICLE_COUNT_DESKTOP;
    this.matrices = new Float32Array(this.count * 16);
    this.params = new Float32Array(this.count * 4);

    registerAirParticleShaders();
    this.material = new ShaderMaterial(
      'airSpeedParticleMat',
      scene,
      { vertex: 'airSpeedParticle', fragment: 'airSpeedParticle' },
      {
        attributes: ['position', 'uv', 'world0', 'world1', 'world2', 'world3', 'aAirParticle'],
        uniforms: ['viewProjection', 'uNight', 'uTime'],
        needAlphaBlending: true,
      },
    );
    this.material.alphaMode = Constants.ALPHA_COMBINE;
    this.material.disableDepthWrite = true;
    this.material.backFaceCulling = false;
    this.material.fogEnabled = false;
    this.material.setFloat('uNight', 0);
    this.material.setFloat('uTime', 0);

    this.mesh = MeshBuilder.CreatePlane('highSpeedAirParticles', { size: 1 }, scene);
    this.mesh.material = this.material;
    this.mesh.isPickable = false;
    this.mesh.receiveShadows = false;
    this.mesh.applyFog = false;
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.mesh.doNotSyncBoundingInfo = true;

    for (let i = 0; i < this.count; i++) {
      const s = this.nextRand();
      const k = this.nextRand();
      const baseSize = k >= 0.80 ? 0.036 + s * 0.022 : 0.018 + s * 0.018;
      this.particles.push({
        px: 0,
        py: -500,
        pz: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        size: baseSize,
        seed: s,
        kind: k,
        spin: this.nextRand() * Math.PI * 2,
        alphaMul: 0.52 + this.nextRand() * 0.48,
        alive: false,
      });
      this.collapseInstance(i);
    }

    this.mesh.thinInstanceSetBuffer('matrix', this.matrices, 16, false);
    this.mesh.thinInstanceSetBuffer('aAirParticle', this.params, 4, false);
    this.mesh.thinInstanceCount = 1;
    // Draw a couple of zero-alpha frames at init so the shader compiles during loading.
    this.mesh.isVisible = true;
  }

  private nextRand(): number {
    this.rngState = (this.rngState * 1664525 + 1013904223) >>> 0;
    return this.rngState / 4294967296;
  }

  private collapseInstance(i: number): void {
    const m = i * 16;
    this.matrices.fill(0, m, m + 16);
    this.matrices[m] = 1e-6;
    this.matrices[m + 5] = 1e-6;
    this.matrices[m + 10] = 1e-6;
    this.matrices[m + 15] = 1;
    const p = i * 4;
    this.params[p] = 0;
    this.params[p + 1] = 0;
    this.params[p + 2] = 0;
    this.params[p + 3] = 0;
  }

  private spawnParticle(
    p: AirParticle,
    camPos: Vector3,
    fwd: Vector3,
    right: Vector3,
    up: Vector3,
    initialFill: boolean,
  ): void {
    const ahead = initialFill
      ? 3.0 + this.nextRand() * 38.0
      : 18.0 + this.nextRand() * 24.0;
    const sideSign = this.nextRand() < 0.5 ? -1 : 1;
    const lanePick = this.nextRand();
    const lateralMag =
      lanePick < 0.74
        ? 1.15 + this.nextRand() * 8.5
        : this.nextRand() * 1.4;
    const lateral = sideSign * lateralMag;
    const heightOff = -1.25 + Math.pow(this.nextRand(), 0.9) * 6.4;

    p.px = camPos.x + fwd.x * ahead + right.x * lateral + up.x * heightOff;
    p.py = Math.max(camPos.y - 1.55, camPos.y + fwd.y * ahead + right.y * lateral + up.y * heightOff);
    p.pz = camPos.z + fwd.z * ahead + right.z * lateral + up.z * heightOff;

    const windSpeed = 1.0 + this.nextRand() * 1.8;
    const windAngle = this.nextRand() * Math.PI * 2;
    p.vx = Math.cos(windAngle) * windSpeed;
    p.vy = (this.nextRand() - 0.38) * 1.05;
    p.vz = Math.sin(windAngle) * windSpeed;
    p.spin = this.nextRand() * Math.PI * 2;
    p.alive = true;
  }

  public reset(): void {
    for (let i = 0; i < this.count; i++) {
      this.particles[i].alive = false;
      this.particles[i].py = -500;
      this.collapseInstance(i);
    }
    this.spawnAcc = 0;
    this.mesh.thinInstanceCount = 1;
    this.mesh.thinInstanceBufferUpdated('matrix');
    this.mesh.thinInstanceBufferUpdated('aAirParticle');
    this.mesh.isVisible = false;
  }

  public update(
    dt: number,
    camera: Camera,
    _aspect: number,
    speedKmh: number,
    enabled: boolean,
    nightFactor = 0,
  ): void {
    const safeDt = Math.min(0.05, Math.max(0, dt));
    const safeSpeed = Number.isFinite(speedKmh) ? Math.max(0, speedKmh) : 0;

    if (this.warmupFrames > 0) {
      this.warmupFrames -= 1;
      this.mesh.isVisible = true;
      this.mesh.thinInstanceCount = 1;
      this.mesh.thinInstanceBufferUpdated('matrix');
      this.mesh.thinInstanceBufferUpdated('aAirParticle');
      return;
    }

    if (!enabled || safeSpeed <= SPEED_LINES_START_KMH) {
      if (this.mesh.isVisible) {
        this.reset();
      }
      return;
    }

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

    this.time = (this.time + safeDt) % 1000;

    // Density and velocity motion-blur ramp strictly above 150 km/h.
    const speedIntensity = Math.min(1, Math.max(0, (safeSpeed - SPEED_LINES_START_KMH) / 70));
    const intensity = Math.pow(speedIntensity, 0.85);

    let aliveNow = 0;
    for (let i = 0; i < this.count; i++) {
      if (this.particles[i].alive) aliveNow++;
    }
    const targetPool = Math.max(15, Math.round(this.count * (0.42 + 0.58 * intensity)));
    if (aliveNow < 10) {
      let seeded = 0;
      for (let i = 0; i < this.count && seeded < Math.min(targetPool, 29); i++) {
        if (!this.particles[i].alive) {
          this.spawnParticle(this.particles[i], camPos, _fwd, _right, _up, true);
          seeded++;
        }
      }
    }

    // Advect real world-space particles with subtle air turbulence and recycle behind camera.
    const swirlAmp = 0.75 + intensity * 1.15;
    for (let i = 0; i < this.count; i++) {
      const p = this.particles[i];
      if (!p.alive) continue;

      const phase = this.time * (2.6 + p.seed * 2.2) + p.seed * 31.4;
      p.px += (p.vx + Math.sin(phase) * swirlAmp) * safeDt;
      p.py += (p.vy + Math.cos(phase * 1.3) * swirlAmp * 0.40) * safeDt;
      p.pz += (p.vz + Math.cos(phase * 0.85) * swirlAmp) * safeDt;

      const dx = p.px - camPos.x;
      const dy = p.py - camPos.y;
      const dz = p.pz - camPos.z;
      const forwardDot = dx * _fwd.x + dy * _fwd.y + dz * _fwd.z;
      const distSq = dx * dx + dy * dy + dz * dz;
      if (forwardDot < 0.65 || distSq > 48 * 48) {
        p.alive = false;
      }
    }

    // 40% lower spawn rate than previous 85 + 185 * intensity.
    const spawnRate = 51 + intensity * 111;
    this.spawnAcc += spawnRate * safeDt;
    let spawnGuard = 0;
    while (this.spawnAcc >= 1 && spawnGuard < 9) {
      this.spawnAcc -= 1;
      spawnGuard++;
      let placed = false;
      for (let k = 0; k < this.count; k++) {
        const idx = (this.cursor + k) % this.count;
        if (!this.particles[idx].alive) {
          this.cursor = (idx + 1) % this.count;
          this.spawnParticle(this.particles[idx], camPos, _fwd, _right, _up, false);
          placed = true;
          break;
        }
      }
      if (!placed) break;
    }
    if (this.spawnAcc > 3) this.spawnAcc = 3;

    // Velocity motion blur: elongate particles along relative airflow direction (_fwd vs viewDir).
    const maxBlurStretch = 3.2 + intensity * 7.8;
    const blurNorm = Math.min(1, 0.35 + intensity * 0.65);

    let activeCount = 0;
    for (let i = 0; i < this.count; i++) {
      const p = this.particles[i];
      if (!p.alive) continue;

      const dx = p.px - camPos.x;
      const dy = p.py - camPos.y;
      const dz = p.pz - camPos.z;
      const distSq = dx * dx + dy * dy + dz * dz;
      if (distSq < 1e-4) continue;

      const dist = Math.sqrt(distSq);
      const nearFade = Math.min(1, Math.max(0, (dist - 0.95) / 2.2));
      const farFade = 1 - Math.min(1, Math.max(0, (dist - 28.0) / 17.0));
      const alpha = (0.46 + 0.48 * intensity) * p.alphaMul * nearFade * farFade;
      if (alpha <= 0.01) continue;

      _viewDir.set(dx / dist, dy / dist, dz / dist);
      Vector3.CrossToRef(_viewDir, _fwd, _perp);
      const sinAngle = _perp.length();
      if (sinAngle < 1e-4) {
        _perp.copyFrom(_right);
      } else {
        _perp.scaleInPlace(1 / sinAngle);
      }
      Vector3.CrossToRef(_perp, _viewDir, _along);
      _along.normalize();

      // Perspective foreshortening: near screen center particles stay softer/shorter; toward edges they streak cleanly.
      const foreshorten = 0.25 + 0.75 * Math.min(1, sinAngle * 2.2);
      const sWidth = p.size * (0.72 + 0.24 * intensity);
      const stretch = 1.0 + (maxBlurStretch - 1.0) * foreshorten * (0.75 + p.seed * 0.50);
      const sLength = sWidth * stretch;

      const mOff = activeCount * 16;
      const aOff = activeCount * 4;

      this.matrices[mOff] = _perp.x * sWidth;
      this.matrices[mOff + 1] = _perp.y * sWidth;
      this.matrices[mOff + 2] = _perp.z * sWidth;
      this.matrices[mOff + 3] = 0;

      this.matrices[mOff + 4] = _along.x * sLength;
      this.matrices[mOff + 5] = _along.y * sLength;
      this.matrices[mOff + 6] = _along.z * sLength;
      this.matrices[mOff + 7] = 0;

      this.matrices[mOff + 8] = _viewDir.x * sWidth;
      this.matrices[mOff + 9] = _viewDir.y * sWidth;
      this.matrices[mOff + 10] = _viewDir.z * sWidth;
      this.matrices[mOff + 11] = 0;

      this.matrices[mOff + 12] = p.px;
      this.matrices[mOff + 13] = p.py;
      this.matrices[mOff + 14] = p.pz;
      this.matrices[mOff + 15] = 1;

      this.params[aOff] = alpha;
      this.params[aOff + 1] = p.seed;
      this.params[aOff + 2] = p.kind;
      this.params[aOff + 3] = blurNorm * foreshorten;
      activeCount++;
    }

    if (activeCount === 0) {
      this.collapseInstance(0);
      this.mesh.thinInstanceCount = 1;
    } else {
      this.mesh.thinInstanceCount = activeCount;
    }

    this.material.setFloat('uNight', Math.max(0, Math.min(1, nightFactor)));
    this.material.setFloat('uTime', this.time);

    this.mesh.isVisible = true;
    this.mesh.thinInstanceBufferUpdated('matrix');
    this.mesh.thinInstanceBufferUpdated('aAirParticle');
  }

  public dispose(): void {
    this.mesh.dispose();
    this.material.dispose();
  }
}
