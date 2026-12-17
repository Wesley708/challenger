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

const _camFwd = new Vector3();

/**
 * Full-screen "speed tunnel": a single additive/premultiplied quad parented to the active camera
 * (chase or hood). Draws radial streak bands accelerating outwards + a vignette that closes as
 * speed rises + a cold blue tint on nitro. One draw call, no render-target/post-process cost, and
 * it sits on the periphery so the centre of the screen stays clean (less motion sickness).
 *
 * Cost: 1 full-screen quad with ~40 ALU + a few smoothsteps/hashes per pixel. Negligible.
 */

const SPEED_START_KMH = 62;
const SPEED_FULL_KMH = 200;

function registerSpeedRushShaders(): void {
  if (Effect.ShadersStore['speedRushVertexShader']) return;

  Effect.ShadersStore['speedRushVertexShader'] = `
    precision highp float;
    attribute vec3 position;
    attribute vec2 uv;
    uniform mat4 worldViewProjection;
    varying vec2 vUv;
    void main(void) {
      vUv = uv;
      gl_Position = worldViewProjection * vec4(position, 1.0);
    }
  `;

  Effect.ShadersStore['speedRushFragmentShader'] = `
    precision highp float;
    varying vec2 vUv;
    uniform float uIntensity; // 0..1 speed tunnel strength
    uniform float uNitro;     // 0..1 nitro tint / extra rush
    uniform float uTime;
    uniform float uAspect;

    float hash11(float p) {
      p = fract(p * 0.1031);
      p *= p + 33.33;
      p *= p + p;
      return fract(p);
    }

    void main(void) {
      vec2 q = vUv * 2.0 - 1.0;
      float r = length(q);
      float ang = atan(q.y, q.x);

      // --- radial streak bands: periphery only, centre stays clean ---
      float seg = 64.0;
      float a = (ang * 0.15915494 + 0.5) * seg;
      float cell = floor(a);
      float f = fract(a);
      float rnd = hash11(cell * 1.37 + 4.0);
      float rnd2 = hash11(cell * 5.71 + 17.0);

      float speed = (1.35 + rnd2 * 1.25) * (0.85 + 0.8 * uIntensity) + uNitro * 1.0;
      float phase = fract(uTime * speed + rnd * 7.0);

      // Inner radius rises with intensity: the hole in the middle keeps the car/road readable.
      float inner = mix(0.54, 0.50, uIntensity);
      float centerR = mix(inner, 1.30, phase);
      float len = 0.11 + 0.15 * uIntensity + 0.07 * uNitro;
      float radial = 1.0 - smoothstep(0.0, len, abs(r - centerR));
      radial *= smoothstep(inner, inner + 0.09, r);
      radial *= 1.0 - smoothstep(1.20, 1.44, r);
      float thin = 1.0 - smoothstep(0.0, 0.11 + 0.06 * (1.0 - uIntensity), abs(f - 0.5));
      float gate = step(0.38, rnd2);
      float streak = radial * thin * gate;

      // --- vignette: closes toward the centre as speed builds ---
      float vigInner = mix(1.06, 0.74, uIntensity);
      float vigOuter = mix(1.32, 1.00, uIntensity);
      float dark = smoothstep(vigInner, vigOuter, length(vec2(q.x / max(1.0, uAspect), q.y)));

      // subtle cold tint bleeding from the edges on nitro
      float nitroGlow = smoothstep(0.62, 1.18, r) * uNitro * 0.20;

      vec3 streakCol = mix(vec3(0.93, 0.97, 1.0), vec3(0.58, 0.86, 1.0), uNitro);
      vec3 nitroCol = vec3(0.18, 0.52, 0.95);

      float streakA = streak * (0.20 + 0.54 * uIntensity + 0.26 * uNitro);
      float darkA = dark * (0.12 + 0.42 * uIntensity + 0.07 * uNitro);

      // Premultiplied-alpha output: rgb is added, alpha darkens what is behind it.
      vec3 rgb = streakCol * streakA + nitroCol * nitroGlow * (0.25 + 0.5 * uIntensity);
      gl_FragColor = vec4(rgb, clamp(darkA, 0.0, 0.62));
    }
  `;
}

export function computeSpeedRushIntensity(speedKmh: number, nitroActive: boolean): number {
  const t = Math.max(0, Math.min(1, (speedKmh - SPEED_START_KMH) / (SPEED_FULL_KMH - SPEED_START_KMH)));
  const base = Math.pow(t, 1.25);
  if (!nitroActive) return base;
  // Nitro on its own already lights a mild tunnel from low speeds and explodes above ~150.
  const nitro = 0.42 + Math.min(1, speedKmh / 180) * 0.58;
  return Math.min(1.15, Math.max(base, nitro));
}

export class SpeedRushSystem {
  public readonly mesh: Mesh;
  private readonly material: ShaderMaterial;
  private time = 0;
  private warmupFrames = 3;

  constructor(scene: Scene) {
    registerSpeedRushShaders();
    this.material = new ShaderMaterial(
      'speedRushMat',
      scene,
      { vertex: 'speedRush', fragment: 'speedRush' },
      {
        attributes: ['position', 'uv'],
        uniforms: ['worldViewProjection', 'uIntensity', 'uNitro', 'uTime', 'uAspect'],
        needAlphaBlending: true,
      },
    );
    // Premultiplied alpha: rgb adds (streaks) while alpha darkens (vignette) in one pass.
    this.material.alphaMode = Constants.ALPHA_PREMULTIPLIED;
    this.material.disableDepthWrite = true;
    this.material.backFaceCulling = false;
    this.material.fogEnabled = false;
    this.material.setFloat('uIntensity', 0);
    this.material.setFloat('uNitro', 0);
    this.material.setFloat('uTime', 0);
    this.material.setFloat('uAspect', 1.6);

    this.mesh = MeshBuilder.CreatePlane('speedRushQuad', { size: 1 }, scene);
    this.mesh.material = this.material;
    this.mesh.isPickable = false;
    this.mesh.receiveShadows = false;
    this.mesh.applyFog = false;
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.mesh.doNotSyncBoundingInfo = true;
    // Billboarded quad placed 0.42 m in front of the active camera every frame. (Parenting to the
    // ArcRotateCamera kept the camera's world matrix out of sync and the quad never drew.)
    this.mesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
    // Rendered after the world in its own group so the depth buffer never hides it.
    this.mesh.renderingGroupId = 1;
    this.mesh.position.set(0, 0, 0);
    // Keep it visible for a few frames with zero intensity so the shader compiles at load
    // (avoids a first-use hitch the moment the player crosses ~62 km/h).
    this.mesh.isVisible = true;

    try {
      this.material.isReady(this.mesh);
    } catch {
      // ignore: warmup frames below still compile it during init
    }
  }

  public reset(): void {
    this.material.setFloat('uIntensity', 0);
    this.material.setFloat('uNitro', 0);
  }

  public update(
    dt: number,
    camera: Camera,
    aspect: number,
    speedKmh: number,
    enabled: boolean,
    nitroActive = false,
  ): void {
    if (this.warmupFrames > 0) {
      this.warmupFrames -= 1;
      this.mesh.isVisible = true;
      this.material.setFloat('uIntensity', 0);
      this.material.setFloat('uNitro', 0);
      this.fitToCamera(camera, aspect);
      return;
    }

    const safeSpeed = Number.isFinite(speedKmh) ? Math.max(0, speedKmh) : 0;
    const intensity = enabled ? computeSpeedRushIntensity(safeSpeed, nitroActive) : 0;
    if (intensity <= 0.012) {
      if (this.mesh.isVisible) this.mesh.isVisible = false;
      return;
    }
    if (!this.mesh.isVisible) this.mesh.isVisible = true;

    this.time += Math.min(0.05, Math.max(0, dt)) * (1.0 + 0.35 * Math.min(1, intensity));
    this.fitToCamera(camera, aspect);
    this.material.setFloat('uIntensity', Math.min(1, intensity));
    this.material.setFloat('uNitro', nitroActive ? Math.min(1, 0.35 + intensity * 0.65) : 0);
    this.material.setFloat('uTime', this.time % 1000);
    this.material.setFloat('uAspect', Math.max(0.4, aspect));
  }

  /** Place & scale the quad so it covers the full frustum slice at 0.42 m in front of the camera. */
  private fitToCamera(camera: Camera, aspect: number): void {
    const depth = 0.42;
    const cp = camera.position;
    // Prefer the camera's current target: during onAfterPhysicsStep the camera's world matrix is
    // still the previous frame's, and getDirection could point behind the camera.
    const target = (camera as unknown as { target?: Vector3 }).target;
    if (target) {
      _camFwd.copyFrom(target).subtractInPlace(cp);
      if (_camFwd.lengthSquared() < 1e-8) {
        _camFwd.set(0, 0, 1);
      } else {
        _camFwd.normalize();
      }
    } else {
      camera.getDirectionToRef(Vector3.Forward(), _camFwd);
    }
    this.mesh.position.set(
      cp.x + _camFwd.x * depth,
      cp.y + _camFwd.y * depth,
      cp.z + _camFwd.z * depth,
    );
    const h = 2 * depth * Math.tan(camera.fov * 0.5) * 1.06;
    const w = h * Math.max(0.4, aspect);
    this.mesh.scaling.set(w, h, 1);
  }

  public dispose(): void {
    this.mesh.dispose();
    this.material.dispose();
  }
}
