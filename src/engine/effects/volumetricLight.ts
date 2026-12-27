import {
  Camera,
  Color3,
  Effect,
  Engine,
  Matrix,
  PostProcess,
  Texture,
  Vector3,
} from '@babylonjs/core';
import type { DayNightState } from '../world/dayNightSky';

const _fwd = new Vector3();
const _lightWorld = new Vector3();
const _lightClip = new Vector3();
const _tmpColor = new Color3();
const _sunsetColor = new Color3(1.0, 0.68, 0.34);
const _noonColor = new Color3(1.0, 0.94, 0.82);
const _moonColor = new Color3(0.54, 0.72, 1.0);
const _vp = new Matrix();

function registerVolumetricLightShader(sampleCount: number): string {
  const key = `volumetricLightRays_${sampleCount}`;
  if (Effect.ShadersStore[`${key}FragmentShader`]) return key;

  Effect.ShadersStore[`${key}FragmentShader`] = `
    precision mediump float;
    varying vec2 vUV;
    uniform sampler2D textureSampler;
    uniform vec2 uSunPos;
    uniform vec3 uRayColor;
    uniform float uStrength;
    uniform float uAspect;

    void main(void) {
      vec4 base = texture2D(textureSampler, vUV);
      if (uStrength <= 0.002) {
        gl_FragColor = base;
        return;
      }

      // Soft screen-space radial crepuscular light scattering from sun/moon disc
      vec2 delta = (vUV - uSunPos) * (0.90 / ${sampleCount}.0);
      vec2 sampleUv = vUV;
      float illuminationDecay = 1.0;
      float rayAccum = 0.0;

      for (int i = 0; i < ${sampleCount}; i++) {
        sampleUv -= delta;
        vec2 clampedUv = clamp(sampleUv, 0.001, 0.999);
        vec3 col = texture2D(textureSampler, clampedUv).rgb;
        float lum = dot(col, vec3(0.299, 0.587, 0.114));
        // Only bright sky pixels emit rays so gantries, trees, ridges & cars carve crisp shadows
        float skyMask = smoothstep(0.56, 0.96, lum);
        // Penalize samples that fall off-screen so borders never streak hard lines
        float inBounds = step(0.0, sampleUv.x) * step(sampleUv.x, 1.0)
          * step(0.0, sampleUv.y) * step(sampleUv.y, 1.0);
        rayAccum += skyMask * inBounds * illuminationDecay;
        illuminationDecay *= 0.86;
      }

      float normRays = rayAccum * (1.28 / ${sampleCount}.0);

      // Gentle atmospheric Mie halo right around the light source
      vec2 aspectDelta = (vUV - uSunPos) * vec2(max(1.0, uAspect), 1.0);
      float dist = length(aspectDelta);
      float halo = exp(-dist * 2.8) * 0.34;

      float radialFade = 1.0 - smoothstep(0.15, 1.35, dist);
      float shaftAmt = (normRays * 0.82 + halo) * radialFade * uStrength;

      vec3 outCol = base.rgb + uRayColor * shaftAmt;
      gl_FragColor = vec4(outCol, base.a);
    }
  `;

  return key;
}

export class VolumetricLightSystem {
  public readonly postProcess: PostProcess;
  private readonly camera: Camera;
  private sunPosX = 0.5;
  private sunPosY = 0.5;
  private rayR = 1.0;
  private rayG = 0.72;
  private rayB = 0.42;
  private strength = 0;
  private aspect = 1.6;

  constructor(
    engine: Engine,
    camera: Camera,
    isMobile: boolean,
    isSoftwareGl: boolean,
  ) {
    this.camera = camera;
    const samples = isMobile || isSoftwareGl ? 5 : 8;
    const shaderName = registerVolumetricLightShader(samples);

    this.postProcess = new PostProcess(
      'volumetricSunRays',
      shaderName,
      ['uSunPos', 'uRayColor', 'uStrength', 'uAspect'],
      null,
      1.0,
      camera,
      Texture.BILINEAR_SAMPLINGMODE,
      engine,
      false,
    );
    this.postProcess.onApply = (effect) => {
      effect.setFloat2('uSunPos', this.sunPosX, this.sunPosY);
      effect.setFloat3('uRayColor', this.rayR, this.rayG, this.rayB);
      effect.setFloat('uStrength', this.strength);
      effect.setFloat('uAspect', this.aspect);
    };
  }

  public reset(): void {
    this.strength = 0;
  }

  public update(
    dt: number,
    aspect: number,
    dayNight: DayNightState,
    enabled = true,
  ): void {
    this.aspect = Math.max(0.55, aspect);
    if (!enabled) {
      this.strength = 0;
      return;
    }

    const useSun = dayNight.sunDir.y > -0.08;
    const activeDir = useSun ? dayNight.sunDir : dayNight.moonDir;
    const elev = activeDir.y;

    const camPos = this.camera.position;
    const camTarget =
      'target' in this.camera ? (this.camera as { target: Vector3 }).target : Vector3.Forward();
    _fwd.copyFrom(camTarget).subtractInPlace(camPos);
    if (_fwd.lengthSquared() < 1e-6 || elev <= -0.08) {
      this.strength *= Math.exp(-Math.min(0.05, Math.max(0, dt)) * 10);
      if (this.strength < 0.001) this.strength = 0;
      return;
    }
    _fwd.normalize();

    const align = Vector3.Dot(_fwd, activeDir);
    const alignFactor = smoothstep(0.08, 0.72, align);

    let targetStrength = 0;
    if (alignFactor > 0.001 && elev > -0.06) {
      // Horizon elevation gate so rays emerge smoothly above terrain ridges and vanish below horizon
      const elevFade = smoothstep(-0.06, 0.14, elev);
      if (useSun) {
        // Golden hour (low sun) produces richer warm amber shafts; midday stays delicate
        const goldenT = 1.0 - Math.max(0, Math.min(1, (elev - 0.08) / 0.44));
        Color3.LerpToRef(_noonColor, _sunsetColor, goldenT, _tmpColor);
        const basePower = 0.22 + goldenT * 0.26;
        targetStrength = basePower * elevFade * alignFactor;
      } else {
        _tmpColor.copyFrom(_moonColor);
        targetStrength = 0.16 * elevFade * alignFactor;
      }

      // Project far light point along activeDir into screen UV space
      _lightWorld.set(
        camPos.x + activeDir.x * 1000,
        camPos.y + activeDir.y * 1000,
        camPos.z + activeDir.z * 1000,
      );
      this.camera.getViewMatrix().multiplyToRef(this.camera.getProjectionMatrix(), _vp);
      Vector3.TransformCoordinatesToRef(_lightWorld, _vp, _lightClip);
      this.sunPosX = _lightClip.x * 0.5 + 0.5;
      this.sunPosY = _lightClip.y * 0.5 + 0.5;

      // Softly fade if light disc drifts far outside viewport edges
      const offX = Math.max(0, Math.max(-this.sunPosX, this.sunPosX - 1.0));
      const offY = Math.max(0, Math.max(-this.sunPosY, this.sunPosY - 1.0));
      const offDist = Math.hypot(offX, offY);
      targetStrength *= 1.0 - smoothstep(0.08, 0.65, offDist);

      this.rayR = _tmpColor.r;
      this.rayG = _tmpColor.g;
      this.rayB = _tmpColor.b;
    }

    const safeDt = Math.min(0.05, Math.max(0, dt));
    const lerpRate = targetStrength > this.strength ? 6.5 : 8.5;
    const k = 1 - Math.exp(-safeDt * lerpRate);
    this.strength += (targetStrength - this.strength) * k;
    if (this.strength < 0.001 && targetStrength === 0) {
      this.strength = 0;
    }
  }

  public dispose(): void {
    this.postProcess.dispose(this.camera);
  }
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}
