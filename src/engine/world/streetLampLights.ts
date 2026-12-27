import {
  Camera,
  Color3,
  Constants,
  Effect,
  Matrix,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  PointLight,
  Scene,
  ShaderMaterial,
  Vector3,
} from '@babylonjs/core';

/**
 * Street-lamp volumetric lighting system:
 *  - All street lamps stay ON continuously across the entire track at night (nightFactor > 0.02)
 *    and turn completely OFF during the day (nightFactor <= 0.02).
 *  - Volumetric light shafts: soft additive translucent cones streaming down from ALL intact lamps
 *    across the entire circuit (single thin-instance draw call, proper alpha blending).
 *  - Tight pinpoint bulb bloom: subtle soft glare right around each bulb head (no hard/large yellow disc).
 *  - Real pooled PointLights smoothly blended around & ahead of the player car for physical PBR
 *    illumination on asphalt, curbs, barriers, and car paint.
 */
export interface StreetLampSite {
  /** World position of the lamp bulb (the light source). */
  x: number;
  y: number;
  z: number;
  /** Ground height directly under the bulb. */
  groundY: number;
  /** 0 = sodium amber, 1 = cool blue-white (bridge). */
  tone: number;
}

const LIGHT_COUNT = 4;
const HALO_SIZE = 1.45;
const CONE_RADIUS_FACTOR = 0.56;

const TONE_COLORS: ReadonlyArray<readonly [number, number, number]> = [
  [1.0, 0.66, 0.32], // warm sodium amber
  [0.62, 0.82, 1.0], // cool blue-white (bridge)
  [0.94, 0.96, 1.0], // neutral white
];

let shadersReady = false;
function ensureShaders(): void {
  if (shadersReady) return;
  shadersReady = true;

  Effect.ShadersStore['streetLampHaloVertexShader'] = `
    precision highp float;
    attribute vec3 position;
    attribute vec2 uv;
    attribute vec4 world0;
    attribute vec4 world1;
    attribute vec4 world2;
    attribute vec4 world3;
    attribute vec4 aLamp;
    uniform mat4 viewProjection;
    varying vec2 vHaloUv;
    varying vec4 vHalo;
    void main(void) {
      mat4 instanceWorld = mat4(world0, world1, world2, world3);
      vec4 wp = instanceWorld * vec4(position, 1.0);
      vHaloUv = uv;
      vHalo = aLamp;
      gl_Position = viewProjection * wp;
    }
  `;

  Effect.ShadersStore['streetLampHaloFragmentShader'] = `
    precision highp float;
    varying vec2 vHaloUv;
    varying vec4 vHalo;
    uniform float uIntensity;
    void main(void) {
      vec2 p = vHaloUv * 2.0 - 1.0;
      float d = length(p);
      if (d >= 1.0) discard;
      float core = exp(-d * d * 42.0) * 0.75 + exp(-d * d * 12.0) * 0.28;
      core *= 1.0 - smoothstep(0.32, 0.92, d);
      float a = core * vHalo.a * uIntensity;
      if (a < 0.002) discard;
      gl_FragColor = vec4(vHalo.rgb, a);
    }
  `;

  Effect.ShadersStore['streetLampConeVertexShader'] = `
    precision highp float;
    attribute vec3 position;
    attribute vec3 normal;
    attribute vec2 uv;
    attribute vec4 world0;
    attribute vec4 world1;
    attribute vec4 world2;
    attribute vec4 world3;
    attribute vec4 aLamp;
    uniform mat4 viewProjection;
    varying vec2 vConeUv;
    varying vec4 vCone;
    varying vec3 vConePos;
    varying vec3 vConeNormal;
    void main(void) {
      mat4 instanceWorld = mat4(world0, world1, world2, world3);
      vec4 wp = instanceWorld * vec4(position, 1.0);
      vConeUv = uv;
      vCone = aLamp;
      vConePos = wp.xyz;
      vConeNormal = normalize(mat3(instanceWorld) * normal);
      gl_Position = viewProjection * wp;
    }
  `;

  Effect.ShadersStore['streetLampConeFragmentShader'] = `
    precision highp float;
    varying vec2 vConeUv;
    varying vec4 vCone;
    varying vec3 vConePos;
    varying vec3 vConeNormal;
    uniform float uIntensity;
    uniform vec3 uCamPos;
    void main(void) {
      vec3 V = normalize(uCamPos - vConePos);
      float ndv = abs(dot(normalize(vConeNormal), V));
      float radial = pow(ndv, 2.35);
      // Softly fade near ground (uv.y = 0) and right at lamp apex (uv.y = 1) for pure volumetric mist.
      float bottomFade = smoothstep(0.0, 0.34, vConeUv.y);
      float topFade = smoothstep(1.0, 0.88, vConeUv.y);
      float shaftGradient = 0.14 + 0.86 * pow(vConeUv.y, 1.25);
      float a = radial * bottomFade * topFade * shaftGradient * 0.24 * vCone.a * uIntensity;
      if (a < 0.002) discard;
      gl_FragColor = vec4(vCone.rgb, a);
    }
  `;
}

export class StreetLampLights {
  private readonly scene: Scene;
  private readonly sites: StreetLampSite[];
  private readonly brokenFlags: Uint8Array;

  private haloMesh: Mesh | null = null;
  private haloMat: ShaderMaterial | null = null;
  private readonly haloMatrices: Float32Array;
  private readonly haloParams: Float32Array;

  private coneMesh: Mesh | null = null;
  private coneMat: ShaderMaterial | null = null;
  private readonly coneMatrices: Float32Array;
  private readonly coneParams: Float32Array;

  private readonly lights: PointLight[] = [];
  private readonly lightLampIdx: number[] = [];

  private bulbMaterial: PBRMaterial | null = null;

  private readonly _selLightIdx = new Int32Array(LIGHT_COUNT);
  private readonly _selLightD2 = new Float64Array(LIGHT_COUNT);

  private readonly _invView = new Matrix();
  private readonly _camRight = new Vector3(1, 0, 0);
  private readonly _camUp = new Vector3(0, 1, 0);
  private readonly _camFwd = new Vector3(0, 0, 1);
  private readonly _tmpColor = new Color3();

  private _enabled = false;
  private _lastBulbInt = -1;
  private _targetBulbInt = 0;
  private _staticDirty = true;
  private _coneCount = 0;
  private _lastFocusSelX = 1e9;
  private _lastFocusSelZ = 1e9;
  private _haloMeshEnabled = false;
  private _coneMeshEnabled = false;

  constructor(scene: Scene, sites: StreetLampSite[], _heightAt?: (x: number, z: number) => number) {
    ensureShaders();
    this.scene = scene;
    this.sites = sites;
    void _heightAt;
    this.brokenFlags = new Uint8Array(sites.length);

    const n = Math.max(1, sites.length);
    this.haloMatrices = new Float32Array(n * 16);
    this.haloParams = new Float32Array(n * 4);
    this.coneMatrices = new Float32Array(n * 16);
    this.coneParams = new Float32Array(n * 4);

    if (sites.length === 0) return;

    this.buildHalos();
    this.buildCones();
    this.buildLights();
    this.rebuildStaticBuffers();

    for (let i = 0; i < LIGHT_COUNT; i++) this.lightLampIdx.push(-1);

    // Start off until update() observes current nightFactor.
    this.update(0, scene.activeCamera, Vector3.Zero(), 0.016);
  }

  public setBulbMaterial(mat: PBRMaterial | null): void {
    this.bulbMaterial = mat;
    this._lastBulbInt = -1;
    if (mat) {
      if (mat.isFrozen) mat.unfreeze();
      mat.emissiveIntensity = this._targetBulbInt;
      this._lastBulbInt = this._targetBulbInt;
    }
  }

  public setLampBroken(instanceIndex: number, broken: boolean): void {
    if (instanceIndex < 0) {
      this.brokenFlags.fill(0);
      this._staticDirty = true;
      this._lastFocusSelX = 1e9;
      return;
    }
    if (instanceIndex >= this.sites.length) return;
    const next = broken ? 1 : 0;
    if (this.brokenFlags[instanceIndex] === next) return;
    this.brokenFlags[instanceIndex] = next;
    this._staticDirty = true;
    this._lastFocusSelX = 1e9;
    if (broken) {
      for (let i = 0; i < LIGHT_COUNT; i++) {
        if (this.lightLampIdx[i] === instanceIndex) {
          this.lightLampIdx[i] = -1;
          if (this.lights[i]) this.lights[i].intensity = 0;
        }
      }
    }
  }

  private buildHalos(): void {
    const mat = new ShaderMaterial(
      'streetLampHaloMat',
      this.scene,
      { vertex: 'streetLampHalo', fragment: 'streetLampHalo' },
      {
        attributes: ['position', 'uv', 'world0', 'world1', 'world2', 'world3', 'aLamp'],
        uniforms: ['viewProjection', 'uIntensity'],
        needAlphaBlending: true,
      },
    );
    mat.alphaMode = Constants.ALPHA_ADD;
    mat.disableDepthWrite = true;
    mat.backFaceCulling = false;
    mat.fogEnabled = false;
    mat.setFloat('uIntensity', 0);

    const mesh = MeshBuilder.CreatePlane('streetLampHalos', { width: 1, height: 1 }, this.scene);
    mesh.isPickable = false;
    mesh.receiveShadows = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.doNotSyncBoundingInfo = true;
    mesh.material = mat;
    mesh.thinInstanceSetBuffer('matrix', this.haloMatrices, 16, false);
    mesh.thinInstanceSetBuffer('aLamp', this.haloParams, 4, false);
    mesh.thinInstanceCount = 0;
    mesh.setEnabled(false);

    this.haloMesh = mesh;
    this.haloMat = mat;
  }

  private buildCones(): void {
    const mat = new ShaderMaterial(
      'streetLampConeMat',
      this.scene,
      { vertex: 'streetLampCone', fragment: 'streetLampCone' },
      {
        attributes: ['position', 'normal', 'uv', 'world0', 'world1', 'world2', 'world3', 'aLamp'],
        uniforms: ['viewProjection', 'uIntensity', 'uCamPos'],
        needAlphaBlending: true,
      },
    );
    mat.alphaMode = Constants.ALPHA_ADD;
    mat.disableDepthWrite = true;
    mat.backFaceCulling = true;
    mat.fogEnabled = false;
    mat.setFloat('uIntensity', 0);
    mat.setVector3('uCamPos', Vector3.Zero());

    // Unit cone: base radius 0.5 at y=0, apex at y=1 (aligned like a lamp volumetric shaft).
    const mesh = MeshBuilder.CreateCylinder(
      'streetLampCones',
      {
        height: 1,
        diameterBottom: 1,
        diameterTop: 0.08,
        tessellation: 20,
        subdivisions: 1,
        cap: Mesh.NO_CAP,
      },
      this.scene,
    );
    mesh.bakeTransformIntoVertices(Matrix.Translation(0, 0.5, 0));
    mesh.disableEdgesRendering();
    mesh.isPickable = false;
    mesh.receiveShadows = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.doNotSyncBoundingInfo = true;
    mesh.material = mat;
    mesh.thinInstanceSetBuffer('matrix', this.coneMatrices, 16, false);
    mesh.thinInstanceSetBuffer('aLamp', this.coneParams, 4, false);
    mesh.thinInstanceCount = 0;
    mesh.setEnabled(false);

    this.coneMesh = mesh;
    this.coneMat = mat;
  }

  private buildLights(): void {
    for (let i = 0; i < LIGHT_COUNT; i++) {
      const light = new PointLight(`streetLampLight_${i}`, new Vector3(0, 400, 0), this.scene);
      light.intensity = 0;
      light.range = 46;
      light.diffuse = new Color3(1, 0.66, 0.32);
      light.specular = new Color3(0.6, 0.4, 0.2);
      light.shadowEnabled = false;
      light.renderPriority = 4;
      light.setEnabled(false);
      this.lights.push(light);
    }
  }

  /** Rebuilds volumetric cone thin-instance buffers for ALL intact lamps across the circuit. */
  private rebuildStaticBuffers(): void {
    this._staticDirty = false;
    const sites = this.sites;
    let cc = 0;

    for (let i = 0; i < sites.length; i++) {
      if (this.brokenFlags[i]) continue;
      const s = sites[i];
      const tint = TONE_COLORS[s.tone] ?? TONE_COLORS[0];

      const h = Math.max(1.5, s.y - s.groundY);
      const rBase = h * CONE_RADIUS_FACTOR;
      const sx = rBase * 2;
      const co = cc * 16;
      const cm = this.coneMatrices;
      cm[co] = sx;
      cm[co + 1] = 0;
      cm[co + 2] = 0;
      cm[co + 3] = 0;
      cm[co + 4] = 0;
      cm[co + 5] = h;
      cm[co + 6] = 0;
      cm[co + 7] = 0;
      cm[co + 8] = 0;
      cm[co + 9] = 0;
      cm[co + 10] = sx;
      cm[co + 11] = 0;
      cm[co + 12] = s.x;
      cm[co + 13] = s.groundY + 0.02;
      cm[co + 14] = s.z;
      cm[co + 15] = 1;
      const cp = cc * 4;
      this.coneParams[cp] = tint[0];
      this.coneParams[cp + 1] = tint[1];
      this.coneParams[cp + 2] = tint[2];
      this.coneParams[cp + 3] = 1.0;
      cc++;
    }

    this._coneCount = cc;

    if (this.coneMesh) {
      if (cc > 0) {
        this.coneMesh.thinInstanceBufferUpdated('matrix');
        this.coneMesh.thinInstanceBufferUpdated('aLamp');
      }
      this.coneMesh.thinInstanceCount = cc;
    }
  }

  /** Fills `out` with the indices of the `maxCount` intact sites nearest to (fx,fz), sorted ascending. */
  private selectNearestLights(
    fx: number,
    fz: number,
    maxCount: number,
    maxDist: number,
    out: Int32Array,
    dists: Float64Array,
  ): number {
    let count = 0;
    const maxD2 = maxDist * maxDist;
    const sites = this.sites;
    for (let i = 0; i < sites.length; i++) {
      if (this.brokenFlags[i]) continue;
      const s = sites[i];
      const dx = s.x - fx;
      const dz = s.z - fz;
      const d2 = dx * dx + dz * dz;
      if (d2 > maxD2) continue;
      if (count < maxCount) {
        let j = count;
        while (j > 0 && dists[j - 1] > d2) {
          dists[j] = dists[j - 1];
          out[j] = out[j - 1];
          j--;
        }
        dists[j] = d2;
        out[j] = i;
        count++;
      } else if (d2 < dists[maxCount - 1]) {
        let j = maxCount - 1;
        while (j > 0 && dists[j - 1] > d2) {
          dists[j] = dists[j - 1];
          out[j] = out[j - 1];
          j--;
        }
        dists[j] = d2;
        out[j] = i;
      }
    }
    return count;
  }

  /**
   * @param nightFactor 0 (day) .. 1 (full night)
   * @param camera active scene camera
   * @param focus world position used to choose the real lamp lights (player car)
   * @param dt frame delta (seconds)
   */
  public update(nightFactor: number, camera: Camera | null, focus: Vector3, dt: number): void {
    if (this.sites.length === 0) return;
    const k = Math.max(0, Math.min(1, Number.isFinite(nightFactor) ? nightFactor : 0));
    const on = k > 0.02;
    const nightBlend = on ? Math.max(0, Math.min(1, (k - 0.02) / 0.98)) : 0;

    // Lamp bulb emissive: completely OFF by day, blazing ON across the entire track by night.
    const targetBulbInt = on ? nightBlend * 3.2 : 0;
    this._targetBulbInt = targetBulbInt;
    if (this.bulbMaterial) {
      if (this.bulbMaterial.isFrozen) this.bulbMaterial.unfreeze();
      if (Math.abs(targetBulbInt - this._lastBulbInt) > 0.005) {
        this._lastBulbInt = targetBulbInt;
        this.bulbMaterial.emissiveIntensity = targetBulbInt;
      }
    }

    if (!on || !camera) {
      if (this._enabled) {
        this._enabled = false;
        if (this._haloMeshEnabled) {
          this._haloMeshEnabled = false;
          this.haloMesh?.setEnabled(false);
        }
        if (this._coneMeshEnabled) {
          this._coneMeshEnabled = false;
          this.coneMesh?.setEnabled(false);
        }
        for (const l of this.lights) {
          l.intensity = 0;
          if (l.isEnabled()) l.setEnabled(false);
        }
      }
      return;
    }

    if (!this._enabled) {
      this._enabled = true;
      this._lastFocusSelX = 1e9;
      // Enable pooled lights once on entering night so driving past lamps never recompiles shaders.
      for (const l of this.lights) {
        if (!l.isEnabled()) l.setEnabled(true);
      }
    }

    if (this._staticDirty) {
      this.rebuildStaticBuffers();
    }

    // Camera basis for tight pinpoint bulb glare
    const view = camera.getViewMatrix();
    view.invertToRef(this._invView);
    Vector3.TransformNormalToRef(_axisX, this._invView, this._camRight);
    Vector3.TransformNormalToRef(_axisY, this._invView, this._camUp);
    Vector3.TransformNormalToRef(_axisZ, this._invView, this._camFwd);
    this._camRight.normalize();
    this._camUp.normalize();
    this._camFwd.normalize();

    // In right-handed mode view +Z points toward camera; in left-handed mode +Z points forward.
    const fwdSign = this.scene.useRightHandedSystem ? -1 : 1;
    const lookX = this._camFwd.x * fwdSign;
    const lookY = this._camFwd.y * fwdSign;
    const lookZ = this._camFwd.z * fwdSign;

    const camPos = camera.position;

    // --- Tight bulb bloom (ALL intact lamps across the entire map) ---
    if (this.haloMesh && this.haloMat) {
      const sites = this.sites;
      const size = HALO_SIZE;
      const right = this._camRight;
      const up = this._camUp;
      const fwd = this._camFwd;
      let hc = 0;
      for (let i = 0; i < sites.length; i++) {
        if (this.brokenFlags[i]) continue;
        const s = sites[i];
        const tint = TONE_COLORS[s.tone] ?? TONE_COLORS[0];
        const dx = s.x - camPos.x;
        const dz = s.z - camPos.z;
        const d = Math.sqrt(dx * dx + dz * dz);
        const fade = d > 1200 ? 1 - Math.min(0.45, ((d - 1200) / 1000) * 0.45) : 1.0;
        const o = hc * 16;
        const m = this.haloMatrices;
        m[o] = right.x * size;
        m[o + 1] = right.y * size;
        m[o + 2] = right.z * size;
        m[o + 3] = 0;
        m[o + 4] = up.x * size;
        m[o + 5] = up.y * size;
        m[o + 6] = up.z * size;
        m[o + 7] = 0;
        m[o + 8] = fwd.x;
        m[o + 9] = fwd.y;
        m[o + 10] = fwd.z;
        m[o + 11] = 0;
        m[o + 12] = s.x - lookX * 0.35;
        m[o + 13] = s.y - 0.05 - lookY * 0.35;
        m[o + 14] = s.z - lookZ * 0.35;
        m[o + 15] = 1;
        const p = hc * 4;
        this.haloParams[p] = tint[0];
        this.haloParams[p + 1] = tint[1];
        this.haloParams[p + 2] = tint[2];
        this.haloParams[p + 3] = fade;
        hc++;
      }
      this.haloMat.setFloat('uIntensity', nightBlend);
      if (hc > 0) {
        this.haloMesh.thinInstanceBufferUpdated('matrix');
        this.haloMesh.thinInstanceBufferUpdated('aLamp');
      }
      this.haloMesh.thinInstanceCount = hc;
      const showHalos = hc > 0;
      if (showHalos !== this._haloMeshEnabled) {
        this._haloMeshEnabled = showHalos;
        this.haloMesh.setEnabled(showHalos);
      }
    }

    // --- Volumetric light shafts (ALL intact lamps across the entire map) ---
    if (this.coneMesh && this.coneMat) {
      this.coneMat.setFloat('uIntensity', nightBlend);
      this.coneMat.setVector3('uCamPos', camPos);
      const showCones = this._coneCount > 0;
      if (showCones !== this._coneMeshEnabled) {
        this._coneMeshEnabled = showCones;
        this.coneMesh.setEnabled(showCones);
      }
    }

    // --- Real pooled PointLights biased slightly forward of the car to light the road naturally ---
    const fwdLen = Math.hypot(lookX, lookZ) || 1;
    const lookAnchorX = focus.x + (lookX / fwdLen) * 14;
    const lookAnchorZ = focus.z + (lookZ / fwdLen) * 14;

    const focusMoved =
      (lookAnchorX - this._lastFocusSelX) * (lookAnchorX - this._lastFocusSelX) +
        (lookAnchorZ - this._lastFocusSelZ) * (lookAnchorZ - this._lastFocusSelZ) >
      1.44;
    if (focusMoved) {
      this._lastFocusSelX = lookAnchorX;
      this._lastFocusSelZ = lookAnchorZ;
      this.selectNearestLights(
        lookAnchorX,
        lookAnchorZ,
        LIGHT_COUNT,
        66,
        this._selLightIdx,
        this._selLightD2,
      );
    }
    for (let i = 0; i < LIGHT_COUNT; i++) {
      const light = this.lights[i];
      let lampIdx = this.lightLampIdx[i];
      let keep = false;
      if (lampIdx >= 0 && lampIdx < this.sites.length && !this.brokenFlags[lampIdx]) {
        const ls = this.sites[lampIdx];
        const dx = ls.x - lookAnchorX;
        const dz = ls.z - lookAnchorZ;
        if (dx * dx + dz * dz < 72 * 72) keep = true;
      }
      if (!keep) {
        lampIdx = -1;
        for (let c = 0; c < LIGHT_COUNT; c++) {
          const candIdx = this._selLightIdx[c];
          const cand = this.sites[candIdx];
          if (!cand || this.brokenFlags[candIdx]) continue;
          let used = false;
          for (let j = 0; j < LIGHT_COUNT; j++) {
            if (j !== i && this.lightLampIdx[j] === candIdx) {
              used = true;
              break;
            }
          }
          if (!used) {
            lampIdx = candIdx;
            break;
          }
        }
        this.lightLampIdx[i] = lampIdx;
      }
      if (lampIdx >= 0 && lampIdx < this.sites.length && !this.brokenFlags[lampIdx]) {
        const ls = this.sites[lampIdx];
        const dx = ls.x - lookAnchorX;
        const dz = ls.z - lookAnchorZ;
        const dist = Math.sqrt(dx * dx + dz * dz);
        const proxFade = 1 - Math.min(1, Math.max(0, (dist - 44) / 28));
        const tint = TONE_COLORS[ls.tone] ?? TONE_COLORS[0];
        this._tmpColor.set(tint[0], tint[1], tint[2]);
        light.position.set(ls.x, ls.y - 0.05, ls.z);
        light.diffuse.copyFrom(this._tmpColor);
        light.specular.set(tint[0] * 0.5, tint[1] * 0.5, tint[2] * 0.5);
        light.intensity = nightBlend * proxFade * 115;
      } else {
        light.intensity = 0;
      }
    }
    void dt;
  }

  public dispose(): void {
    for (const l of this.lights) l.dispose();
    this.lights.length = 0;
    this.haloMesh?.dispose();
    this.haloMat?.dispose();
    this.coneMesh?.dispose();
    this.coneMat?.dispose();
    this.haloMesh = null;
    this.haloMat = null;
    this.coneMesh = null;
    this.coneMat = null;
    this.bulbMaterial = null;
  }
}

const _axisX = new Vector3(1, 0, 0);
const _axisY = new Vector3(0, 1, 0);
const _axisZ = new Vector3(0, 0, 1);
