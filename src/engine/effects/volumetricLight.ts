import {
  Camera,
  Color3,
  Constants,
  Effect,
  EffectRenderer,
  EffectWrapper,
  Engine,
  Matrix,
  Nullable,
  Observer,
  PostProcess,
  RenderTargetWrapper,
  Texture,
  ThinTexture,
  Vector3,
  Viewport,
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

// Stores (normRays * 0.82 + halo) * radialFade divided by this scale so even the
// 5-sample peak on the sun disc fits cleanly in [0, 1] inside an 8-bit target.
const RAY_MASK_SCALE = 1.25;
const RAY_RESOLUTION_SCALE = 0.5;
const MIN_ACTIVE_STRENGTH = 0.002;
const COMPOSITE_SHADER_NAME = 'volumetricLightComposite';

function registerHalfResRayShader(sampleCount: number): string {
  const key = `volumetricLightRaysHalf_${sampleCount}`;
  if (Effect.ShadersStore[`${key}FragmentShader`]) return key;

  Effect.ShadersStore[`${key}FragmentShader`] = `
    precision mediump float;
    varying vec2 vUV;
    uniform sampler2D textureSampler;
    uniform vec2 uSunPos;
    uniform float uAspect;

    void main(void) {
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
      float shaftMask = clamp((normRays * 0.82 + halo) * radialFade / ${RAY_MASK_SCALE.toFixed(2)}, 0.0, 1.0);

      gl_FragColor = vec4(shaftMask, 0.0, 0.0, 1.0);
    }
  `;

  return key;
}

function registerCompositeShader(): string {
  if (Effect.ShadersStore[`${COMPOSITE_SHADER_NAME}FragmentShader`]) {
    return COMPOSITE_SHADER_NAME;
  }

  Effect.ShadersStore[`${COMPOSITE_SHADER_NAME}FragmentShader`] = `
    precision mediump float;
    varying vec2 vUV;
    uniform sampler2D textureSampler;
    uniform sampler2D uRaysSampler;
    uniform vec3 uRayColor;
    uniform float uStrength;

    void main(void) {
      vec4 base = texture2D(textureSampler, vUV);
      if (uStrength <= ${MIN_ACTIVE_STRENGTH.toFixed(3)}) {
        gl_FragColor = base;
        return;
      }

      float shaftAmt = texture2D(uRaysSampler, vUV).r * ${RAY_MASK_SCALE.toFixed(2)} * uStrength;
      gl_FragColor = vec4(base.rgb + uRayColor * shaftAmt, base.a);
    }
  `;

  return COMPOSITE_SHADER_NAME;
}

export class VolumetricLightSystem {
  public readonly postProcess: PostProcess;
  private readonly engine: Engine;
  private readonly camera: Camera;
  private readonly effectRenderer: EffectRenderer;
  private readonly raysEffectWrapper: EffectWrapper;
  private readonly fullViewport = new Viewport(0, 0, 1, 1);
  private readonly beforeRenderObserver: Nullable<Observer<Effect>>;

  private raysRtt: RenderTargetWrapper | null = null;
  private raysThinTexture: ThinTexture | null = null;
  private raysWidth = 0;
  private raysHeight = 0;
  private raysReady = false;
  private disposed = false;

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
    this.engine = engine;
    this.camera = camera;

    const samples = isMobile || isSoftwareGl ? 5 : 8;
    const halfResShaderName = registerHalfResRayShader(samples);
    const compositeShaderName = registerCompositeShader();

    this.effectRenderer = new EffectRenderer(engine);
    this.raysEffectWrapper = new EffectWrapper({
      engine,
      name: 'volumetricSunRaysHalfRes',
      fragmentShader: halfResShaderName,
      useShaderStore: true,
      uniformNames: ['uSunPos', 'uAspect'],
      samplerNames: ['textureSampler'],
    });

    // Keep the camera-attached composite pass at full resolution (1.0) so the
    // main scene stays crisp native 1080p while rays are computed in 0.5x.
    this.postProcess = new PostProcess(
      'volumetricSunRays',
      compositeShaderName,
      ['uRayColor', 'uStrength'],
      ['uRaysSampler'],
      1.0,
      camera,
      Texture.BILINEAR_SAMPLINGMODE,
      engine,
      false,
    );

    this.postProcess.onApply = (effect) => {
      const activeStrength =
        this.raysReady && this.raysThinTexture ? this.strength : 0;
      if (this.raysThinTexture) {
        effect.setTexture('uRaysSampler', this.raysThinTexture);
      }
      effect.setFloat3('uRayColor', this.rayR, this.rayG, this.rayB);
      effect.setFloat('uStrength', activeStrength);
    };

    this.beforeRenderObserver = this.postProcess.onBeforeRenderObservable.add(() => {
      this.renderHalfResRays();
    });
  }

  private ensureRaysTarget(width: number, height: number): void {
    if (this.raysRtt && this.raysWidth === width && this.raysHeight === height) {
      return;
    }
    this.releaseRaysTarget();

    const wrapper = this.engine.createRenderTargetTexture(
      { width, height },
      {
        generateMipMaps: false,
        generateDepthBuffer: false,
        generateStencilBuffer: false,
        samplingMode: Constants.TEXTURE_BILINEAR_SAMPLINGMODE,
        type: Constants.TEXTURETYPE_UNSIGNED_BYTE,
        format: Constants.TEXTUREFORMAT_RGBA,
      },
    );
    const thinTex = new ThinTexture(wrapper);
    thinTex.wrapU = Constants.TEXTURE_CLAMP_ADDRESSMODE;
    thinTex.wrapV = Constants.TEXTURE_CLAMP_ADDRESSMODE;

    this.raysRtt = wrapper;
    this.raysThinTexture = thinTex;
    this.raysWidth = width;
    this.raysHeight = height;
    this.raysReady = false;
  }

  private releaseRaysTarget(): void {
    this.raysThinTexture = null;
    if (this.raysRtt) {
      this.raysRtt.dispose();
      this.raysRtt = null;
    }
    this.raysWidth = 0;
    this.raysHeight = 0;
    this.raysReady = false;
  }

  private renderHalfResRays(): void {
    if (this.disposed || this.strength <= MIN_ACTIVE_STRENGTH) {
      this.raysReady = false;
      return;
    }

    const raysEffect = this.raysEffectWrapper.effect;
    if (!raysEffect || !raysEffect.isReady()) {
      this.raysReady = false;
      return;
    }

    const srcTex = this.postProcess.inputTexture;
    if (!srcTex || srcTex.width <= 0 || srcTex.height <= 0) {
      this.raysReady = false;
      return;
    }

    const halfW = Math.max(1, Math.round(srcTex.width * RAY_RESOLUTION_SCALE));
    const halfH = Math.max(1, Math.round(srcTex.height * RAY_RESOLUTION_SCALE));
    this.ensureRaysTarget(halfW, halfH);
    if (!this.raysRtt || !this.raysThinTexture) {
      this.raysReady = false;
      return;
    }

    const outputTarget = this.postProcess._outputTexture;

    this.effectRenderer.saveStates();
    this.engine.bindFramebuffer(this.raysRtt);
    this.effectRenderer.setViewport();
    this.effectRenderer.applyEffectWrapper(this.raysEffectWrapper);
    raysEffect.setTextureFromPostProcess('textureSampler', this.postProcess);
    raysEffect.setFloat2('uSunPos', this.sunPosX, this.sunPosY);
    raysEffect.setFloat('uAspect', this.aspect);
    this.effectRenderer.draw();
    this.effectRenderer.restoreStates();

    if (outputTarget) {
      this.engine.bindFramebuffer(outputTarget);
      this.engine.setViewport(this.fullViewport);
    } else {
      this.engine.restoreDefaultFramebuffer();
      this.engine.setViewport(this.camera.viewport);
    }

    this.raysReady = true;
    this.postProcess.apply();
  }

  public reset(): void {
    this.strength = 0;
    this.raysReady = false;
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
      this.raysReady = false;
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
    this.disposed = true;
    if (this.beforeRenderObserver) {
      this.postProcess.onBeforeRenderObservable.remove(this.beforeRenderObserver);
    }
    this.releaseRaysTarget();
    this.raysEffectWrapper.dispose();
    this.effectRenderer.dispose();
    this.postProcess.dispose(this.camera);
  }
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}
