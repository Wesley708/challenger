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
 * (chase or hood). Draws a subtle vignette that closes as speed rises. One draw call, no
 * render-target/post-process cost, and it sits on the periphery so the centre of the screen stays
 * clean (less motion sickness).
 *
 * Cost: 1 full-screen quad with ~40 ALU + a few smoothsteps/hashes per pixel. Negligible.
 */

const SPEED_START_KMH = 150;
const SPEED_FULL_KMH = 235;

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

      // --- subtle speed vignette: closes gently toward the edges as speed builds ---
      float vigInner = mix(1.06, 0.76, uIntensity);
      float vigOuter = mix(1.32, 1.02, uIntensity);
      float dark = smoothstep(vigInner, vigOuter, length(vec2(q.x / max(1.0, uAspect), q.y)));

      float darkA = dark * (0.10 + 0.36 * uIntensity);

      // Premultiplied-alpha output: subtle edge atmosphere without screen-space lines.
      gl_FragColor = vec4(vec3(0.0), clamp(darkA, 0.0, 0.55));
    }
  `;
}

export function computeSpeedRushIntensity(speedKmh: number): number {
  if (speedKmh <= SPEED_START_KMH) return 0;
  const t = Math.max(0, Math.min(1, (speedKmh - SPEED_START_KMH) / (SPEED_FULL_KMH - SPEED_START_KMH)));
  return Math.pow(t, 1.25);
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
        uniforms: ['worldViewProjection', 'uIntensity', 'uTime', 'uAspect'],
        needAlphaBlending: true,
      },
    );
    // Premultiplied alpha: alpha darkens (vignette) in one pass.
    this.material.alphaMode = Constants.ALPHA_PREMULTIPLIED;
    this.material.disableDepthWrite = true;
    this.material.backFaceCulling = false;
    this.material.fogEnabled = false;
    this.material.setFloat('uIntensity', 0);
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
  }

  public update(
    dt: number,
    camera: Camera,
    aspect: number,
    speedKmh: number,
    enabled: boolean,
  ): void {
    if (this.warmupFrames > 0) {
      this.warmupFrames -= 1;
      this.mesh.isVisible = true;
      this.material.setFloat('uIntensity', 0);
      this.fitToCamera(camera, aspect);
      return;
    }

    const safeSpeed = Number.isFinite(speedKmh) ? Math.max(0, speedKmh) : 0;
    const intensity = enabled ? computeSpeedRushIntensity(safeSpeed) : 0;
    if (intensity <= 0.012) {
      if (this.mesh.isVisible) this.mesh.isVisible = false;
      return;
    }
    if (!this.mesh.isVisible) this.mesh.isVisible = true;

    this.time += Math.min(0.05, Math.max(0, dt)) * (1.0 + 0.35 * Math.min(1, intensity));
    this.fitToCamera(camera, aspect);
    this.material.setFloat('uIntensity', Math.min(1, intensity));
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
