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
 * Street-lamp lighting system inspired by Need for Speed: Underground 2.
 *  - Real pooled PointLights snapped to the nearest lamps around the player car: they light the
 *    asphalt, the car paint and the surroundings with natural physical falloff (no fake flat
 *    decals painted on the road).
 *  - Lens halos: billboarded additive glare quads for the lamps nearest to the camera (pooled).
 *  - Volumetric light shafts: subtle additive cones under the nearest lamps (pooled).
 *  - Lamp bulb emissive is modulated by the day/night nightFactor.
 * Everything is driven by nightFactor (0 by day, 1 at full night).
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

const MAX_HALOS = 22;
const MAX_CONES = 14;
const LIGHT_COUNT = 4;
const HALO_SIZE = 3.9;
const CONE_RADIUS_FACTOR = 0.70;

const TONE_COLORS: ReadonlyArray<readonly [number, number, number]> = [
  [1.0, 0.60, 0.26], // sodium amber
  [0.56, 0.78, 1.0], // cool blue-white (bridge)
  [0.92, 0.95, 1.0], // neutral white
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
      float halo = exp(-d * d * 5.2) * 0.52 + exp(-d * d * 34.0) * 1.1;
      halo *= 1.0 - smoothstep(0.78, 1.0, d);
      float a = halo * vHalo.a * uIntensity;
      if (a < 0.004) discard;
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
      float shaft = pow(ndv, 1.7);
      float vfade = smoothstep(0.0, 0.16, vConeUv.y) * (0.28 + 0.72 * vConeUv.y);
      float a = shaft * vfade * 0.14 * vCone.a * uIntensity;
      if (a < 0.003) discard;
      gl_FragColor = vec4(vCone.rgb, a);
    }
  `;
}

export class StreetLampLights {
  private readonly scene: Scene;
  private readonly sites: StreetLampSite[];

  private haloMesh: Mesh | null = null;
  private haloMat: ShaderMaterial | null = null;
  private readonly haloMatrices = new Float32Array(MAX_HALOS * 16);
  private readonly haloParams = new Float32Array(MAX_HALOS * 4);

  private coneMesh: Mesh | null = null;
  private coneMat: ShaderMaterial | null = null;
  private readonly coneMatrices = new Float32Array(MAX_CONES * 16);
  private readonly coneParams = new Float32Array(MAX_CONES * 4);

  private readonly lights: PointLight[] = [];
  private readonly lightLampIdx: number[] = [];

  private bulbMaterial: PBRMaterial | null = null;

  private readonly _selHaloIdx = new Int32Array(MAX_HALOS);
  private readonly _selHaloD2 = new Float64Array(MAX_HALOS);
  private readonly _selConeIdx = new Int32Array(MAX_CONES);
  private readonly _selConeD2 = new Float64Array(MAX_CONES);
  private readonly _selLightIdx = new Int32Array(LIGHT_COUNT);
  private readonly _selLightD2 = new Float64Array(LIGHT_COUNT);

  private readonly _invView = new Matrix();
  private readonly _camRight = new Vector3(1, 0, 0);
  private readonly _camUp = new Vector3(0, 1, 0);
  private readonly _camFwd = new Vector3(0, 0, 1);
  private readonly _tmpColor = new Color3();
  private _enabled = false;
  private _lastBulbInt = -1;
  private _haloCount = 0;
  private _coneCount = 0;
  private _lastCamSelX = 1e9;
  private _lastCamSelZ = 1e9;
  private _lastFocusSelX = 1e9;
  private _lastFocusSelZ = 1e9;
  private _haloMeshEnabled = false;
  private _coneMeshEnabled = false;

  constructor(scene: Scene, sites: StreetLampSite[], _heightAt?: (x: number, z: number) => number) {
    ensureShaders();
    this.scene = scene;
    this.sites = sites;
    void _heightAt;
    if (sites.length === 0) return;

    this.buildHalos();
    this.buildCones();
    this.buildLights();

    for (let i = 0; i < LIGHT_COUNT; i++) this.lightLampIdx.push(-1);

    // Compile the additive shaders once during init (empty pools) to avoid a hitch at dusk.
    this.update(0.0001, scene.activeCamera, Vector3.Zero(), 0.016);
  }

  public setBulbMaterial(mat: PBRMaterial | null): void {
    this.bulbMaterial = mat;
  }

  private buildHalos(): void {
    const mat = new ShaderMaterial(
      'streetLampHaloMat',
      this.scene,
      { vertex: 'streetLampHalo', fragment: 'streetLampHalo' },
      {
        attributes: ['position', 'uv', 'world0', 'world1', 'world2', 'world3', 'aLamp'],
        uniforms: ['viewProjection', 'uIntensity'],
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
    mesh.isVisible = false;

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
      },
    );
    mat.alphaMode = Constants.ALPHA_ADD;
    mat.disableDepthWrite = true;
    mat.backFaceCulling = false;
    mat.fogEnabled = false;
    mat.setFloat('uIntensity', 0);
    mat.setVector3('uCamPos', Vector3.Zero());

    // Unit cone: base radius 0.5 at y=0, apex at y=1 (aligned like a lamp shaft).
    const mesh = MeshBuilder.CreateCylinder(
      'streetLampCones',
      {
        height: 1,
        diameterBottom: 1,
        diameterTop: 0.06,
        tessellation: 14,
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
    mesh.isVisible = false;

    this.coneMesh = mesh;
    this.coneMat = mat;
  }

  private buildLights(): void {
    for (let i = 0; i < LIGHT_COUNT; i++) {
      const light = new PointLight(`streetLampLight_${i}`, new Vector3(0, 400, 0), this.scene);
      light.intensity = 0;
      light.range = 34;
      light.diffuse = new Color3(1, 0.6, 0.26);
      light.specular = new Color3(0.6, 0.36, 0.16);
      light.shadowEnabled = false;
      light.renderPriority = 4;
      light.setEnabled(false);
      this.lights.push(light);
    }
  }

  /** Fills `out` with the indices of the `maxCount` sites nearest to (fx,fz), sorted ascending. */
  private selectNearest(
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

    // Lamp bulb emissive: dim by day, blazing by night (skip write if unchanged).
    if (this.bulbMaterial) {
      const targetBulbInt = 0.55 + k * 2.65;
      if (Math.abs(targetBulbInt - this._lastBulbInt) > 0.005) {
        this._lastBulbInt = targetBulbInt;
        this.bulbMaterial.emissiveIntensity = targetBulbInt;
      }
    }

    const on = k > 0.02;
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
      this._lastCamSelX = 1e9;
      this._lastFocusSelX = 1e9;
      // Enable pooled lights once on entering night so driving past lamps never recompiles shaders.
      for (const l of this.lights) {
        if (!l.isEnabled()) l.setEnabled(true);
      }
    }

    // Camera basis for billboards
    const view = camera.getViewMatrix();
    view.invertToRef(this._invView);
    Vector3.TransformNormalToRef(_axisX, this._invView, this._camRight);
    Vector3.TransformNormalToRef(_axisY, this._invView, this._camUp);
    Vector3.TransformNormalToRef(_axisZ, this._invView, this._camFwd);
    this._camRight.normalize();
    this._camUp.normalize();
    this._camFwd.normalize();

    const camPos = camera.position;

    const camMoved =
      (camPos.x - this._lastCamSelX) * (camPos.x - this._lastCamSelX) +
        (camPos.z - this._lastCamSelZ) * (camPos.z - this._lastCamSelZ) >
      2.25;
    if (camMoved) {
      this._lastCamSelX = camPos.x;
      this._lastCamSelZ = camPos.z;
      this._haloCount = this.selectNearest(
        camPos.x,
        camPos.z,
        MAX_HALOS,
        175,
        this._selHaloIdx,
        this._selHaloD2,
      );
      this._coneCount = this.selectNearest(
        camPos.x,
        camPos.z,
        MAX_CONES,
        115,
        this._selConeIdx,
        this._selConeD2,
      );
    }

    // --- Halos (nearest to camera) ---
    if (this.haloMesh && this.haloMat) {
      const hc = this._haloCount;
      const size = HALO_SIZE;
      const right = this._camRight;
      const up = this._camUp;
      const fwd = this._camFwd;
      for (let i = 0; i < hc; i++) {
        const s = this.sites[this._selHaloIdx[i]];
        const tint = TONE_COLORS[s.tone] ?? TONE_COLORS[0];
        const d = Math.sqrt(this._selHaloD2[i]);
        const fade = 1 - Math.min(1, Math.max(0, (d - 110) / 65));
        const o = i * 16;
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
        m[o + 12] = s.x - fwd.x * 0.45;
        m[o + 13] = s.y - 0.05 - fwd.y * 0.45;
        m[o + 14] = s.z - fwd.z * 0.45;
        m[o + 15] = 1;
        const p = i * 4;
        this.haloParams[p] = tint[0];
        this.haloParams[p + 1] = tint[1];
        this.haloParams[p + 2] = tint[2];
        this.haloParams[p + 3] = fade;
      }
      this.haloMat.setFloat('uIntensity', k);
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

    // --- Volumetric cones (nearest to camera, only upload when selection refreshes) ---
    if (this.coneMesh && this.coneMat) {
      const cc = this._coneCount;
      if (camMoved) {
        for (let i = 0; i < cc; i++) {
          const s = this.sites[this._selConeIdx[i]];
          const tint = TONE_COLORS[s.tone] ?? TONE_COLORS[0];
          const d = Math.sqrt(this._selConeD2[i]);
          const fade = 1 - Math.min(1, Math.max(0, (d - 62) / 53));
          const h = Math.max(1.5, s.y - s.groundY);
          const rBase = h * CONE_RADIUS_FACTOR;
          const sx = rBase * 2;
          const o = i * 16;
          const m = this.coneMatrices;
          m[o] = sx;
          m[o + 1] = 0;
          m[o + 2] = 0;
          m[o + 3] = 0;
          m[o + 4] = 0;
          m[o + 5] = h;
          m[o + 6] = 0;
          m[o + 7] = 0;
          m[o + 8] = 0;
          m[o + 9] = 0;
          m[o + 10] = sx;
          m[o + 11] = 0;
          m[o + 12] = s.x;
          m[o + 13] = s.groundY + 0.02;
          m[o + 14] = s.z;
          m[o + 15] = 1;
          const p = i * 4;
          this.coneParams[p] = tint[0];
          this.coneParams[p + 1] = tint[1];
          this.coneParams[p + 2] = tint[2];
          this.coneParams[p + 3] = fade;
        }
        if (cc > 0) {
          this.coneMesh.thinInstanceBufferUpdated('matrix');
          this.coneMesh.thinInstanceBufferUpdated('aLamp');
        }
      }
      this.coneMat.setFloat('uIntensity', k);
      this.coneMat.setVector3('uCamPos', camPos);
      this.coneMesh.thinInstanceCount = cc;
      const showCones = cc > 0;
      if (showCones !== this._coneMeshEnabled) {
        this._coneMeshEnabled = showCones;
        this.coneMesh.setEnabled(showCones);
      }
    }

    // --- Real pooled PointLights snapped to the nearest lamps around the focus (player car) ---
    const focusMoved =
      (focus.x - this._lastFocusSelX) * (focus.x - this._lastFocusSelX) +
        (focus.z - this._lastFocusSelZ) * (focus.z - this._lastFocusSelZ) >
      1.44;
    if (focusMoved) {
      this._lastFocusSelX = focus.x;
      this._lastFocusSelZ = focus.z;
      this.selectNearest(focus.x, focus.z, LIGHT_COUNT, 52, this._selLightIdx, this._selLightD2);
    }
    for (let i = 0; i < LIGHT_COUNT; i++) {
      const light = this.lights[i];
      let lampIdx = this.lightLampIdx[i];
      let keep = false;
      if (lampIdx >= 0 && lampIdx < this.sites.length) {
        const ls = this.sites[lampIdx];
        const dx = ls.x - focus.x;
        const dz = ls.z - focus.z;
        if (dx * dx + dz * dz < 58 * 58) keep = true;
      }
      if (!keep) {
        lampIdx = -1;
        for (let c = 0; c < LIGHT_COUNT; c++) {
          const candIdx = this._selLightIdx[c];
          const cand = this.sites[candIdx];
          if (!cand) break;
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
      if (lampIdx >= 0 && lampIdx < this.sites.length) {
        const ls = this.sites[lampIdx];
        const tint = TONE_COLORS[ls.tone] ?? TONE_COLORS[0];
        this._tmpColor.set(tint[0], tint[1], tint[2]);
        light.position.set(ls.x, ls.y - 0.05, ls.z);
        light.diffuse.copyFrom(this._tmpColor);
        light.specular.set(tint[0] * 0.5, tint[1] * 0.5, tint[2] * 0.5);
        light.intensity = k * 150;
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
