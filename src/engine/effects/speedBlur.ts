import {
  Camera,
  Effect,
  Engine,
  PostProcess,
  Texture,
} from '@babylonjs/core';

const SPEED_BLUR_START_KMH = 65;
const SPEED_BLUR_FULL_KMH = 210;

function registerSpeedBlurShader(sampleCount: number): string {
  const key = `speedRadialBlur_${sampleCount}`;
  if (Effect.ShadersStore[`${key}FragmentShader`]) return key;

  Effect.ShadersStore[`${key}FragmentShader`] = `
    precision mediump float;
    varying vec2 vUV;
    uniform sampler2D textureSampler;
    uniform float uStrength;
    uniform float uAspect;
    uniform float uCenterY;

    void main(void) {
      if (uStrength <= 0.002) {
        gl_FragColor = texture2D(textureSampler, vUV);
        return;
      }

      vec2 center = vec2(0.5, uCenterY);
      vec2 delta = vUV - center;
      vec2 scaled = vec2(delta.x * max(1.0, uAspect), delta.y);
      float distSq = dot(scaled, scaled);

      // Fast squared-distance early-out keeps the entire central car/road zone at 1 texture fetch.
      if (distSq <= 0.0484) {
        gl_FragColor = texture2D(textureSampler, vUV);
        return;
      }

      float mask = smoothstep(0.22, 0.80, sqrt(distSq));
      float amt = uStrength * mask;
      // Skip multi-tap fetches where the masked offset is still sub-pixel / imperceptible.
      if (amt <= 0.0012) {
        gl_FragColor = texture2D(textureSampler, vUV);
        return;
      }

      // Preserve the original outermost smear reach (0.8 * amt) with fewer taps.
      vec2 stepUv = delta * ((amt * 0.80) / ${sampleCount - 1}.0);

      vec4 acc = texture2D(textureSampler, vUV);
      float weightSum = 1.0;
      for (int i = 1; i < ${sampleCount}; i++) {
        float fi = float(i);
        float w = 1.0 - (fi / ${sampleCount}.0) * 0.45;
        vec2 uv = clamp(vUV - stepUv * fi, 0.001, 0.999);
        acc += texture2D(textureSampler, uv) * w;
        weightSum += w;
      }
      gl_FragColor = acc / weightSum;
    }
  `;

  return key;
}

export class SpeedBlurSystem {
  public readonly postProcess: PostProcess;
  private readonly camera: Camera;
  private strength = 0;
  private aspect = 1.6;
  private centerY = 0.48;

  constructor(
    engine: Engine,
    camera: Camera,
    isMobile: boolean,
    isSoftwareGl: boolean,
  ) {
    this.camera = camera;
    const samples = isMobile || isSoftwareGl ? 3 : 4;
    const shaderName = registerSpeedBlurShader(samples);

    this.postProcess = new PostProcess(
      'speedRadialBlur',
      shaderName,
      ['uStrength', 'uAspect', 'uCenterY'],
      null,
      1.0,
      camera,
      Texture.BILINEAR_SAMPLINGMODE,
      engine,
      false,
    );
    this.postProcess.onApply = (effect) => {
      effect.setFloat('uStrength', this.strength);
      effect.setFloat('uAspect', this.aspect);
      effect.setFloat('uCenterY', this.centerY);
    };
  }

  public reset(): void {
    this.strength = 0;
  }

  public update(
    dt: number,
    aspect: number,
    speedKmh: number,
    enabled: boolean,
    isHoodCamera = false,
  ): void {
    const safeSpeed = Number.isFinite(speedKmh) ? Math.max(0, speedKmh) : 0;
    let target = 0;
    if (enabled && safeSpeed > SPEED_BLUR_START_KMH) {
      const t = Math.max(
        0,
        Math.min(1, (safeSpeed - SPEED_BLUR_START_KMH) / (SPEED_BLUR_FULL_KMH - SPEED_BLUR_START_KMH)),
      );
      const speedCurve = Math.pow(t, 1.15);
      target = Math.min(0.072, speedCurve * 0.044);
    }

    const safeDt = Math.min(0.05, Math.max(0, dt));
    const lerpRate = target > this.strength ? 6.5 : 8.5;
    const k = 1 - Math.exp(-safeDt * lerpRate);
    this.strength += (target - this.strength) * k;
    if (this.strength < 0.0005 && target === 0) {
      this.strength = 0;
    }

    this.aspect = Math.max(0.55, aspect);
    this.centerY = isHoodCamera ? 0.50 : 0.46;
  }

  public dispose(): void {
    this.postProcess.dispose(this.camera);
  }
}
