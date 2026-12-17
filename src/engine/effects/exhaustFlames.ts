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
  width: number;
  length: number;
  nitro: boolean;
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
  age: number;
  life: number;
  size: number;
  seed: number;
  intensity: number;
}

const MAX_INSTANCES_DESKTOP = 150;
const MAX_INSTANCES_LOW = 84;

const _mat4 = new Matrix();
const _tipWorld = new Vector3();
const _backDir = new Vector3();
const _sideDir = new Vector3();
const _upDir = new Vector3();
const _tmpV = new Vector3();
const _localTip = new Vector3();
const _localBack = new Vector3(0, 0, -1);

function registerFlameShaders() {
  if (Effect.ShadersStore['exhaustFlameVertexShader']) return;

  Effect.ShadersStore['exhaustFlameVertexShader'] = `
    precision highp float;

    attribute vec3 position;
    attribute vec2 uv;
    attribute vec4 world0;
    attribute vec4 world1;
    attribute vec4 world2;
    attribute vec4 world3;
    attribute vec4 aFlame;

    uniform mat4 viewProjection;

    varying vec2 vUv;
    varying float vAxial;
    varying vec4 vFlame;

    void main(void) {
      mat4 instanceWorld = mat4(world0, world1, world2, world3);
      vec4 worldPos = instanceWorld * vec4(position, 1.0);
      vUv = uv;
      vAxial = position.y;
      vFlame = aFlame;
      gl_Position = viewProjection * worldPos;
    }
  `;

  Effect.ShadersStore['exhaustFlameFragmentShader'] = `
    precision highp float;

    varying vec2 vUv;
    varying float vAxial;
    varying vec4 vFlame;

    uniform float uTime;

    float hash21(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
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
      float intensity = clamp(vFlame.x, 0.0, 1.4);
      float seed = vFlame.y;
      float age = clamp(vFlame.z, 0.0, 1.0);
      float mode = vFlame.w;

      if (intensity < 0.01) discard;

      bool isEmber = mode >= 3.5;
      bool isNitro = mode >= 1.5 && mode < 3.5;
      bool isCore = (mode >= 0.5 && mode < 1.5) || (mode >= 2.5 && mode < 3.5);

      float t = clamp(vAxial, 0.0, 1.0);
      float ang = vUv.x * 6.2831853;

      // Organic turbulent flicker streaming backwards along the jet
      float n1 = vnoise(vec2(ang * 1.6 + seed * 13.0, t * 3.2 - uTime * 16.0 + seed * 7.0));
      float n2 = vnoise(vec2(ang * 3.4 - seed * 9.0, t * 6.5 - uTime * 26.0 + seed * 3.0));
      float turb = 0.58 + 0.42 * n1 + 0.20 * n2;

      // Axial envelope: starts hot at the pipe, tapers to a ragged tip
      float fade = pow(1.0 - t, 1.25) * smoothstep(0.0, 0.07, t);
      fade *= 0.82 + 0.18 * vnoise(vec2(seed * 31.0, t * 5.0 - uTime * 9.0));
      fade *= mix(1.0, 0.45, age);

      vec3 col;
      float alpha;

      if (isEmber) {
        // Short warm speck streaking backwards
        col = mix(vec3(1.0, 0.86, 0.55), vec3(1.0, 0.32, 0.06), smoothstep(0.0, 1.0, t));
        alpha = intensity * fade * 0.8;
      } else if (isNitro) {
        // Nitro: blue-violet collar with blazing white-hot core
        vec3 outerCol = mix(vec3(0.28, 0.42, 1.25), vec3(0.55, 0.35, 1.15), t);
        vec3 coreCol = mix(vec3(0.95, 0.98, 1.15), vec3(0.55, 0.78, 1.30), smoothstep(0.25, 1.0, t));
        col = isCore ? coreCol : outerCol;
        alpha = intensity * fade * turb * (isCore ? 1.0 : 0.55);
      } else {
        // Backfire: blue-ish root -> yellow/white core -> orange/red outer tail
        float rootBlue = 1.0 - smoothstep(0.0, 0.22, t);
        vec3 outerCol = mix(vec3(1.05, 0.36, 0.06), vec3(0.95, 0.14, 0.02), smoothstep(0.35, 1.0, t));
        outerCol = mix(outerCol, vec3(0.30, 0.50, 1.10), rootBlue * 0.75);
        vec3 coreCol = mix(vec3(1.18, 1.02, 0.72), vec3(1.05, 0.48, 0.10), smoothstep(0.3, 1.0, t));
        coreCol = mix(coreCol, vec3(0.45, 0.65, 1.15), rootBlue * 0.55);
        col = isCore ? coreCol : outerCol;
        alpha = intensity * fade * turb * (isCore ? 1.0 : 0.55);
      }

      // Subtle HDR-friendly additive output
      float finalAlpha = clamp(alpha, 0.0, 1.6);
      if (finalAlpha < 0.006) discard;
      gl_FragColor = vec4(col * finalAlpha, finalAlpha);
    }
  `;
}

export class ExhaustFlamesSystem {
  private readonly scene: Scene;
  private readonly mesh: Mesh;
  private readonly material: ShaderMaterial;
  private readonly maxInstances: number;
  private readonly maxJets: number;
  private readonly maxEmbers: number;
  private readonly jets: FlameJet[] = [];
  private readonly embers: Ember[] = [];
  private readonly matrices: Float32Array;
  private readonly params: Float32Array;
  private readonly emitAcc = new Map<string, { backfire: number; nitro: number }>();
  private jetCursor = 0;
  private emberCursor = 0;
  private timeSec = 0;
  private lightA: PointLight;
  private lightB: PointLight;
  private playerBackfireEnv = 0;
  private playerNitroEnv = 0;
  private lightFlickerPhase = 0;

  constructor(scene: Scene, isMobile: boolean, isSoftwareGl: boolean) {
    this.scene = scene;
    this.maxInstances = isMobile || isSoftwareGl ? MAX_INSTANCES_LOW : MAX_INSTANCES_DESKTOP;
    this.maxJets = Math.floor((this.maxInstances * 0.82) / 2);
    this.maxEmbers = Math.max(8, this.maxInstances - this.maxJets * 2);
    this.matrices = new Float32Array(this.maxInstances * 16);
    this.params = new Float32Array(this.maxInstances * 4);

    registerFlameShaders();

    this.material = new ShaderMaterial(
      'exhaustFlameMat',
      scene,
      { vertex: 'exhaustFlame', fragment: 'exhaustFlame' },
      {
        attributes: ['position', 'uv', 'world0', 'world1', 'world2', 'world3', 'aFlame'],
        uniforms: ['viewProjection', 'uTime'],
        needAlphaBlending: true,
      },
    );
    this.material.alphaMode = Constants.ALPHA_ADD;
    this.material.disableDepthWrite = true;
    this.material.backFaceCulling = false;
    this.material.fogEnabled = false;
    this.material.setFloat('uTime', 0);

    this.mesh = MeshBuilder.CreateCylinder(
      'exhaustFlamesPool',
      {
        height: 1,
        diameterBottom: 0.17,
        diameterTop: 0.015,
        tessellation: 10,
        subdivisions: 4,
        cap: Mesh.NO_CAP,
      },
      scene,
    );
    // Anchor the jet at y=0 (exhaust mouth) and extend along +Y to y=1
    this.mesh.bakeTransformIntoVertices(Matrix.Translation(0, 0.5, 0));
    this.mesh.disableEdgesRendering();
    this.mesh.isPickable = false;
    this.mesh.receiveShadows = false;
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.mesh.doNotSyncBoundingInfo = true;
    this.mesh.material = this.material;
    this.mesh.isVisible = false;
    this.mesh.thinInstanceSetBuffer('matrix', this.matrices, 16, false);
    this.mesh.thinInstanceSetBuffer('aFlame', this.params, 4, false);
    // Render one zero-scale degenerate instance on the first frame so the additive shader
    // compiles during init (no runtime hitch when the first backfire pops).
    this.mesh.thinInstanceCount = 1;
    this.mesh.isVisible = true;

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
        width: 0.18,
        length: 0.8,
        nitro: false,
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
        age: 0,
        life: 0.4,
        size: 0.04,
        seed: 0,
        intensity: 1,
      });
    }

    // Two pooled point lights (no shadows) for real ground/smoke/barrier illumination
    this.lightA = new PointLight('exhaustFlameLightA', new Vector3(0, -50, 0), scene);
    this.lightB = new PointLight('exhaustFlameLightB', new Vector3(0, -50, 0), scene);
    for (const l of [this.lightA, this.lightB]) {
      l.intensity = 0;
      l.range = 7.2;
      l.shadowEnabled = false;
      l.diffuse = new Color3(1, 0.5, 0.2);
      l.specular = new Color3(1, 0.55, 0.25);
      l.setEnabled(false);
    }

    // Road/terrain PBR materials cap lights at 4 by default; give them room for the two flame
    // lights without touching the world module (only a handful of ground materials recompile).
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
        if (typeof anyMat.maxSimultaneousLights === 'number' && anyMat.maxSimultaneousLights < 6) {
          anyMat.maxSimultaneousLights = 6;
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
    this.playerNitroEnv = 0;
    this.mesh.isVisible = false;
    this.mesh.thinInstanceCount = 0;
    this.lightA.intensity = 0;
    this.lightB.intensity = 0;
    this.lightA.setEnabled(false);
    this.lightB.setEnabled(false);
  }

  private spawnJet(
    src: ExhaustVehicleSource,
    tip: readonly [number, number, number],
    nitro: boolean,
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
    jet.lx = tip[0] + (Math.random() - 0.5) * 0.02;
    jet.ly = tip[1];
    jet.lz = tip[2] + (Math.random() - 0.5) * 0.04;
    jet.age = 0;
    jet.life = nitro ? 0.045 + Math.random() * 0.035 : 0.04 + Math.random() * 0.055;
    jet.intensity = intensity * (nitro ? 0.62 + Math.random() * 0.18 : 0.30 + Math.random() * 0.18);
    jet.width = nitro ? 0.10 + Math.random() * 0.05 : 0.07 + Math.random() * 0.04;
    jet.length = nitro ? 0.60 + Math.random() * 0.35 : 0.24 + Math.random() * 0.22;
    jet.nitro = nitro;
    jet.seed = Math.random();
    jet.spreadX = (Math.random() - 0.5) * 0.22;
    jet.spreadY = (Math.random() - 0.5) * 0.16;
    jet.speedFactor = Math.min(1, Math.abs(speed) / 60);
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
    if (!ember || !src.bodyShell) return;
    src.bodyShell.computeWorldMatrix(true);
    const wm = src.bodyShell.getWorldMatrix();
    _localTip.set(tip[0], tip[1], tip[2]);
    Vector3.TransformCoordinatesToRef(_localTip, wm, _tipWorld);
    Vector3.TransformNormalToRef(_localBack, wm, _backDir);
    _backDir.normalize();

    ember.active = true;
    ember.px = _tipWorld.x;
    ember.py = _tipWorld.y;
    ember.pz = _tipWorld.z;
    const backSpeed = 2.6 + Math.random() * 4.8 + Math.abs(src.speed) * 0.35;
    ember.vx = _backDir.x * backSpeed + (Math.random() - 0.5) * 1.6;
    ember.vy = 0.5 + Math.random() * 1.9;
    ember.vz = _backDir.z * backSpeed + (Math.random() - 0.5) * 1.6;
    ember.age = 0;
    ember.life = 0.22 + Math.random() * 0.34;
    ember.size = 0.013 + Math.random() * 0.016;
    ember.seed = Math.random();
    ember.intensity = (0.60 + Math.random() * 0.40) * strength;
  }

  public update(dt: number, sources: ExhaustVehicleSource[], nightFactor = 0) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    const safeDt = Math.min(dt, 0.05);
    this.timeSec += safeDt;
    this.material.setFloat('uTime', this.timeSec);

    let spawnedThisFrame = 0;
    const maxSpawnsPerFrame = 16;

    // --- 1. Emit new jets / embers from heatBurst (backfire) and active nitro ---
    for (let s = 0; s < sources.length; s++) {
      const src = sources[s];
      const shell = src.bodyShell ?? src.root;
      if (!shell) continue;
      const tips =
        src.exhaustTipOffsets && src.exhaustTipOffsets.length > 0 ? src.exhaustTipOffsets : null;
      if (!tips || tips.length === 0) continue;

      const heat = Number.isFinite(src.heatBurst) ? Math.max(0, Math.min(1, src.heatBurst)) : 0;
      const nitro = Boolean(src.nitroActive);
      if (heat < 0.05 && !nitro) {
        const acc = this.emitAcc.get(src.id);
        if (acc) {
          acc.backfire = 0;
          acc.nitro = 0;
        }
        continue;
      }

      let acc = this.emitAcc.get(src.id);
      if (!acc) {
        acc = { backfire: 0, nitro: 0 };
        this.emitAcc.set(src.id, acc);
      }

      const isPlayer = src.isPlayer;
      const emberProb = isPlayer ? 0.18 : 0.10;

      if (heat >= 0.05) {
        const rate = (16 + heat * 26) * (isPlayer ? 1 : 0.5);
        acc.backfire += safeDt * rate;
        while (acc.backfire >= 1 && spawnedThisFrame < maxSpawnsPerFrame) {
          acc.backfire -= 1;
          const tip = tips[Math.floor(Math.random() * tips.length)];
          this.spawnJet(src, tip, false, Math.min(0.8, 0.4 + heat * 0.42), src.speed);
          spawnedThisFrame++;
          if (Math.random() < emberProb) {
            this.spawnEmber(src, tip, Math.min(1, 0.42 + heat * 0.5));
          }
        }
      } else {
        acc.backfire = 0;
      }

      if (nitro) {
        const rate = isPlayer ? 58 : 22;
        acc.nitro += safeDt * rate;
        while (acc.nitro >= 1 && spawnedThisFrame < maxSpawnsPerFrame) {
          acc.nitro -= 1;
          const tip = tips[Math.floor(Math.random() * tips.length)];
          this.spawnJet(src, tip, true, 0.72, src.speed);
          spawnedThisFrame++;
          if (Math.random() < emberProb * 0.18) {
            this.spawnEmber(src, tip, 0.45);
          }
        }
      } else {
        acc.nitro = 0;
      }
    }

    // --- 2. Advance embers ---
    for (let i = 0; i < this.maxEmbers; i++) {
      const e = this.embers[i];
      if (!e.active) continue;
      e.age += safeDt;
      if (e.age >= e.life) {
        e.active = false;
        continue;
      }
      e.vy -= 4.2 * safeDt;
      e.px += e.vx * safeDt;
      e.py += e.vy * safeDt;
      e.pz += e.vz * safeDt;
      if (e.py < 0.03 && e.vy < 0) {
        e.py = 0.03;
        e.vy *= -0.28;
        e.vx *= 0.6;
        e.vz *= 0.6;
      }
    }

    // --- 3. Build thin-instance buffers (all flames + embers in one draw call) ---
    let count = 0;
    let playerBackfireWrite = 0;
    let playerNitroWrite = 0;
    const maxInst = this.maxInstances;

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
      // X = side axis, Y = flame axis (length), Z = up axis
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
      Vector3.TransformNormalToRef(_localBack, wm, _backDir);
      _backDir.normalize();

      const lifeT = jet.age / jet.life;
      const spread = 0.10 + lifeT * 0.28;
      // Back axis with organic spread (local axes of shell approximated in world)
      _tmpV.set(jet.spreadX * spread, jet.spreadY * spread, -1).normalize();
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

      const speedStretch = 1 + jet.speedFactor * 0.45 + lifeT * 0.35;
      const len = jet.length * speedStretch;
      const wid = jet.width * (0.78 + lifeT * 0.55);

      // Outer shell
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
        wid,
        len,
        jet.intensity,
        jet.seed,
        lifeT,
        jet.nitro ? 2 : 0,
      );
      // Inner hot core
      writeInstance(
        _tipWorld.x - _backDir.x * 0.02,
        _tipWorld.y - _backDir.y * 0.02,
        _tipWorld.z - _backDir.z * 0.02,
        _sideDir.x,
        _sideDir.y,
        _sideDir.z,
        _backDir.x,
        _backDir.y,
        _backDir.z,
        _upDir.x,
        _upDir.y,
        _upDir.z,
        wid * 0.52,
        len * 0.74,
        jet.intensity,
        jet.seed + 0.37,
        lifeT,
        jet.nitro ? 3 : 1,
      );
      if (jet.src.isPlayer && Math.abs(jet.ly) < 2) {
        // approximate player cluster intensities (tips y~0.25)
        if (jet.nitro) playerNitroWrite = Math.max(playerNitroWrite, jet.intensity * (1 - lifeT));
        else playerBackfireWrite = Math.max(playerBackfireWrite, jet.intensity * (1 - lifeT));
      }
    }

    // Embers rendered as small stretched warm shards using the same shader/material
    for (let i = 0; i < this.maxEmbers; i++) {
      const e = this.embers[i];
      if (!e.active) continue;
      const t = e.age / e.life;
      const invSpeed = 1 / Math.max(0.001, Math.hypot(e.vx, e.vy, e.vz));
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
        e.size * (1 - t * 0.35),
        e.size * (2.4 + Math.abs(e.vx) * 0.35),
        e.intensity * (1 - t * 0.55),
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

    // --- 4. Pooled point lights following the player's exhaust clusters ---
    this.playerBackfireEnv +=
      (playerBackfireWrite - this.playerBackfireEnv) * (1 - Math.exp(-22 * safeDt));
    this.playerNitroEnv += (playerNitroWrite - this.playerNitroEnv) * (1 - Math.exp(-22 * safeDt));
    this.lightFlickerPhase += safeDt * (17 + this.playerBackfireEnv * 24);

    const playerSrc = sources.find((s) => s.isPlayer);
    const nightBoost = 0.22 + 0.30 * Math.max(0, Math.min(1, nightFactor));
    const env = Math.max(this.playerBackfireEnv * 1.15, 0.0);
    const nEnv = this.playerNitroEnv;
    const flamePower = Math.max(env, nEnv * 0.95);

    if (playerSrc && flamePower > 0.01) {
      const shell = playerSrc.bodyShell ?? playerSrc.root;
      const tips = playerSrc.exhaustTipOffsets;
      if (shell && tips && tips.length > 0) {
        shell.computeWorldMatrix(true);
        const wm = shell.getWorldMatrix();
        const tA = tips[0];
        const tB = tips[tips.length - 1];
        _localTip.set(tA[0], tA[1] + 0.05, tA[2] - 0.18);
        Vector3.TransformCoordinatesToRef(_localTip, wm, _tipWorld);
        this.lightA.position.copyFrom(_tipWorld);
        _localTip.set(tB[0], tB[1] + 0.05, tB[2] - 0.18);
        Vector3.TransformCoordinatesToRef(_localTip, wm, _tipWorld);
        this.lightB.position.copyFrom(_tipWorld);

        // Determine dominant color: nitro blue-white vs backfire orange
        const nitroMix = nEnv > env ? 1 : Math.min(1, nEnv / Math.max(0.001, env + nEnv));
        const flicker =
          0.82 +
          0.18 * Math.sin(this.lightFlickerPhase) +
          0.10 * Math.sin(this.lightFlickerPhase * 1.9 + 0.7);
        const baseIntensity = (5.5 + 5 * flamePower) * flamePower * nightBoost * Math.max(0.35, flicker);

        const warm = new Color3(1.0, 0.44, 0.14);
        const cool = new Color3(0.52, 0.7, 1.0);
        const col = Color3.Lerp(warm, cool, nitroMix);
        for (const l of [this.lightA, this.lightB]) {
          l.diffuse.copyFrom(col);
          l.specular.copyFrom(col);
          l.intensity = baseIntensity;
          l.range = 7.2;
          l.setEnabled(true);
        }
      }
    } else {
      if (this.lightA.isEnabled()) {
        this.lightA.intensity = 0;
        this.lightB.intensity = 0;
        this.lightA.setEnabled(false);
        this.lightB.setEnabled(false);
      }
    }
    void _mat4;
    void _localBack;
    void _emitDummy;
  }

  public dispose() {
    this.mesh.dispose();
    this.material.dispose();
    this.lightA.dispose();
    this.lightB.dispose();
  }
}

const _emitDummy = 0;
