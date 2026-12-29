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
const _moonColor = new Color3(0.56, 0.75, 1.0);
const _vp = new Matrix();

// Stores the combined shaft + Mie halo mask divided by this scale so bright peaks
// fit cleanly inside an 8-bit unsigned render target without clipping.
const RAY_MASK_SCALE = 1.65;
const RAY_RESOLUTION_SCALE = 0.5;
const MIN_ACTIVE_STRENGTH = 0.002;
const COMPOSITE_SHADER_NAME = 'volumetricLightComposite_v2';

function registerHalfResRayShader(sampleCount: number): string {
  const key = `volumetricLightRaysHalf_v3_${sampleCount}`;
  if (Effect.ShadersStore[`${key}FragmentShader`]) return key;

  Effect.ShadersStore[`${key}FragmentShader`] = `
    precision mediump float;
    varying vec2 vUV;
    uniform sampler2D textureSampler;
    uniform vec2 uSunPos;
    uniform float uAspect;
    uniform float uHaloBoost;
    uniform float uEmitterLow;
    uniform float uEmitterHigh;
    uniform float uFocusFalloff;

    float ign(vec2 p) {
      return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
    }

    void main(void) {
      vec2 aspectScale = vec2(max(1.0, uAspect), 1.0);
      vec2 toSun = uSunPos - vUV;
      float sunDist = length(toSun * aspectScale);

      // Jitter the starting offset along the ray with interleaved gradient noise
      // to eliminate radial banding completely even with 12-20 taps.
      float jitter = ign(gl_FragCoord.xy);
      vec2 stepVec = (vUV - uSunPos) * (0.94 / ${sampleCount}.0);
      vec2 sampleUv = vUV - stepVec * jitter;

      float illuminationDecay = 1.0;
      float rayAccum = 0.0;

      for (int i = 0; i < ${sampleCount}; i++) {
        sampleUv -= stepVec;
        vec2 inMask = step(vec2(0.0), sampleUv) * step(sampleUv, vec2(1.0));
        float inBounds = inMask.x * inMask.y;
        vec2 clampedUv = clamp(sampleUv, 0.001, 0.999);

        vec3 col = texture2D(textureSampler, clampedUv).rgb;
        float lum = dot(col, vec3(0.299, 0.587, 0.114));
        float peak = max(col.r, max(col.g, col.b));
        float lightEnergy = mix(lum, peak, 0.44);

        // Adaptive threshold: sunlit sky cuts sharp golden shafts past trees/mountains,
        // while the lower night threshold lets the moon cast visible silver shafts
        // through the night atmosphere without triggering distant unrelated geometry.
        float emitter = smoothstep(uEmitterLow, uEmitterHigh, lightEnergy);

        float dFromSun = length((sampleUv - uSunPos) * aspectScale);
        float sunFocus = 0.24 + 0.76 * exp(-dFromSun * uFocusFalloff);

        rayAccum += emitter * sunFocus * inBounds * illuminationDecay;
        illuminationDecay *= 0.925;
      }

      float normRays = rayAccum * (1.78 / ${sampleCount}.0);
      float shafts = pow(clamp(normRays, 0.0, 1.4), 1.08) * 0.98;

      // Two-lobe atmospheric Mie scattering halo around the sun/moon disc
      float innerCore = exp(-sunDist * 6.8) * 0.60;
      float wideHalo = exp(-sunDist * 1.95) * 0.40;
      float halo = (innerCore + wideHalo) * uHaloBoost;

      float radialFade = 1.0 - smoothstep(0.22, 1.62, sunDist);
      float shaftMask = clamp((shafts + halo) * radialFade / ${RAY_MASK_SCALE.toFixed(2)}, 0.0, 1.0);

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
    uniform sampler2D uDepthSampler;
    uniform vec3 uRayColor;
    uniform vec3 uFogColor;
    uniform float uStrength;
    uniform vec2 uSunPos;
    uniform float uAspect;
    uniform vec2 uInvRes;
    uniform float uAtmosBlurEnabled;
    uniform float uMinZ;
    uniform float uMaxZ;
    uniform float uNearBlurDist;
    uniform float uFarBlurDist;
    uniform float uBlurScale;
    uniform float uHazeStrength;
    uniform float uSunWarmth;
    uniform vec3 uSunTint;

    float readLinearDist(vec2 uv) {
      float d = texture2D(uDepthSampler, clamp(uv, 0.001, 0.999)).r;
      return uMinZ + d * (uMaxZ - uMinZ);
    }

    void main(void) {
      vec4 base = texture2D(textureSampler, vUV);
      vec3 sceneCol = base.rgb;
      float distM = 0.0;

      // 1. Subtle depth-aware distant atmospheric softening ("embaçado" in the far field).
      // Foreground car, road & nearby props stay razor sharp with edge-aware weights.
      if (uAtmosBlurEnabled > 0.5) {
        distM = readLinearDist(vUV);
        // Protect crisp sky/stars/celestial discs while gently softening distant terrain, trees & mountains
        float isNotSky = 1.0 - smoothstep(uMaxZ * 0.80, uMaxZ * 0.95, distM);
        float farT = smoothstep(uNearBlurDist, uFarBlurDist, distM) * isNotSky;

        if (farT > 0.01 && uBlurScale > 0.01) {
          vec2 radius = uInvRes * (farT * uBlurScale);
          vec3 accum = sceneCol * 1.4;
          float wSum = 1.4;
          float minAcceptDist = distM * 0.78;

          // 6-tap hexagonal ring for silky isotropic aerial softness at low cost
          vec2 o0 = vec2( 1.0,  0.0) * radius;
          vec2 o1 = vec2(-1.0,  0.0) * radius;
          vec2 o2 = vec2( 0.5,  0.866) * radius;
          vec2 o3 = vec2(-0.5,  0.866) * radius;
          vec2 o4 = vec2( 0.5, -0.866) * radius;
          vec2 o5 = vec2(-0.5, -0.866) * radius;

          float d0 = readLinearDist(vUV + o0);
          float w0 = step(minAcceptDist, d0) * (1.0 - smoothstep(uMaxZ * 0.82, uMaxZ * 0.96, d0));
          accum += texture2D(textureSampler, clamp(vUV + o0, 0.001, 0.999)).rgb * w0;
          wSum += w0;

          float d1 = readLinearDist(vUV + o1);
          float w1 = step(minAcceptDist, d1) * (1.0 - smoothstep(uMaxZ * 0.82, uMaxZ * 0.96, d1));
          accum += texture2D(textureSampler, clamp(vUV + o1, 0.001, 0.999)).rgb * w1;
          wSum += w1;

          float d2 = readLinearDist(vUV + o2);
          float w2 = step(minAcceptDist, d2) * (1.0 - smoothstep(uMaxZ * 0.82, uMaxZ * 0.96, d2));
          accum += texture2D(textureSampler, clamp(vUV + o2, 0.001, 0.999)).rgb * w2;
          wSum += w2;

          float d3 = readLinearDist(vUV + o3);
          float w3 = step(minAcceptDist, d3) * (1.0 - smoothstep(uMaxZ * 0.82, uMaxZ * 0.96, d3));
          accum += texture2D(textureSampler, clamp(vUV + o3, 0.001, 0.999)).rgb * w3;
          wSum += w3;

          float d4 = readLinearDist(vUV + o4);
          float w4 = step(minAcceptDist, d4) * (1.0 - smoothstep(uMaxZ * 0.82, uMaxZ * 0.96, d4));
          accum += texture2D(textureSampler, clamp(vUV + o4, 0.001, 0.999)).rgb * w4;
          wSum += w4;

          float d5 = readLinearDist(vUV + o5);
          float w5 = step(minAcceptDist, d5) * (1.0 - smoothstep(uMaxZ * 0.82, uMaxZ * 0.96, d5));
          accum += texture2D(textureSampler, clamp(vUV + o5, 0.001, 0.999)).rgb * w5;
          wSum += w5;

          sceneCol = mix(sceneCol, accum / max(wSum, 0.001), farT * 0.82);
        }

        // Subtle atmospheric veil that thickens with distance & picks up forward Mie scatter
        // plus a delicate golden-hour/dawn reflection of low sunlight.
        if (uHazeStrength > 0.001) {
          float veilT = smoothstep(85.0, 920.0, distM) * (1.0 - smoothstep(uMaxZ * 0.84, uMaxZ * 0.98, distM));
          vec2 aspectScale = vec2(max(1.0, uAspect), 1.0);
          float sunDist = length((vUV - uSunPos) * aspectScale);
          float mieScatter = exp(-sunDist * 1.85) * clamp(uStrength * 2.2, 0.0, 1.0);
          float warmMix = clamp(uSunWarmth * (0.28 + 0.42 * mieScatter), 0.0, 0.56);
          vec3 baseAtmos = mix(uFogColor, uSunTint, warmMix);
          vec3 atmosTint = mix(baseAtmos, uRayColor, mieScatter * 0.48);
          float hazeAmt = veilT * (uHazeStrength * (0.28 + 0.14 * uSunWarmth + 0.58 * mieScatter));
          sceneCol = mix(sceneCol, atmosTint, clamp(hazeAmt, 0.0, 0.36));
        }
      }

      // 2. Volumetric sun / moon rays passing through the atmosphere
      if (uStrength > ${MIN_ACTIVE_STRENGTH.toFixed(3)}) {
        float shaftAmt = texture2D(uRaysSampler, vUV).r * ${RAY_MASK_SCALE.toFixed(2)} * uStrength;
        // Depth-aware air column weighting: shafts shine richest through mid/far hazy air
        // and stay gently restrained right on top of the player car so visibility stays crisp.
        float depthWeight = 1.0;
        if (uAtmosBlurEnabled > 0.5) {
          depthWeight = 0.58 + 0.56 * smoothstep(18.0, 320.0, distM);
        }
        vec3 damp = 1.0 - clamp(sceneCol, 0.0, 0.90) * 0.40;
        sceneCol += uRayColor * shaftAmt * depthWeight * damp;
      }

      gl_FragColor = vec4(sceneCol, base.a);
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

  private depthTexture: Texture | null = null;
  private atmosBlurEnabled = false;
  private blurScale = 1.65;
  private hazeStrength = 0.36;
  private sunWarmth = 0;
  private sunTintR = 1.0;
  private sunTintG = 0.72;
  private sunTintB = 0.46;
  private fogR = 0.62;
  private fogG = 0.70;
  private fogB = 0.78;

  private sunPosX = 0.5;
  private sunPosY = 0.5;
  private rayR = 1.0;
  private rayG = 0.72;
  private rayB = 0.42;
  private haloBoost = 1.0;
  private emitterLow = 0.42;
  private emitterHigh = 0.90;
  private focusFalloff = 1.9;
  private strength = 0;
  private aspect = 1.6;
  private invResX = 1 / 1280;
  private invResY = 1 / 720;

  constructor(
    engine: Engine,
    camera: Camera,
    isMobile: boolean,
    isSoftwareGl: boolean,
  ) {
    this.engine = engine;
    this.camera = camera;

    const samples = isMobile || isSoftwareGl ? 12 : 20;
    const halfResShaderName = registerHalfResRayShader(samples);
    const compositeShaderName = registerCompositeShader();

    this.effectRenderer = new EffectRenderer(engine);
    this.raysEffectWrapper = new EffectWrapper({
      engine,
      name: 'volumetricSunRaysHalfRes',
      fragmentShader: halfResShaderName,
      useShaderStore: true,
      uniformNames: [
        'uSunPos',
        'uAspect',
        'uHaloBoost',
        'uEmitterLow',
        'uEmitterHigh',
        'uFocusFalloff',
      ],
      samplerNames: ['textureSampler'],
    });

    this.postProcess = new PostProcess(
      'volumetricSunRays',
      compositeShaderName,
      [
        'uRayColor',
        'uFogColor',
        'uStrength',
        'uSunPos',
        'uAspect',
        'uInvRes',
        'uAtmosBlurEnabled',
        'uMinZ',
        'uMaxZ',
        'uNearBlurDist',
        'uFarBlurDist',
        'uBlurScale',
        'uHazeStrength',
        'uSunWarmth',
        'uSunTint',
      ],
      ['uRaysSampler', 'uDepthSampler'],
      1.0,
      camera,
      Texture.BILINEAR_SAMPLINGMODE,
      engine,
      false,
    );

    this.postProcess.onApply = (effect) => {
      const activeStrength =
        this.raysReady && this.raysThinTexture ? this.strength : 0;
      const useDepth = Boolean(this.atmosBlurEnabled && this.depthTexture);
      if (this.raysThinTexture) {
        effect.setTexture('uRaysSampler', this.raysThinTexture);
      }
      if (useDepth && this.depthTexture) {
        effect.setTexture('uDepthSampler', this.depthTexture);
      } else if (this.raysThinTexture) {
        // Keep sampler bound even when depth softening is off
        effect.setTexture('uDepthSampler', this.raysThinTexture);
      }
      effect.setFloat3('uRayColor', this.rayR, this.rayG, this.rayB);
      effect.setFloat3('uFogColor', this.fogR, this.fogG, this.fogB);
      effect.setFloat('uStrength', activeStrength);
      effect.setFloat2('uSunPos', this.sunPosX, this.sunPosY);
      effect.setFloat('uAspect', this.aspect);
      effect.setFloat2('uInvRes', this.invResX, this.invResY);
      effect.setFloat('uAtmosBlurEnabled', useDepth ? 1.0 : 0.0);
      effect.setFloat('uMinZ', this.camera.minZ);
      effect.setFloat('uMaxZ', this.camera.maxZ);
      effect.setFloat('uNearBlurDist', 135.0);
      effect.setFloat('uFarBlurDist', 680.0);
      effect.setFloat('uBlurScale', this.blurScale);
      effect.setFloat('uHazeStrength', this.hazeStrength);
      effect.setFloat('uSunWarmth', this.sunWarmth);
      effect.setFloat3('uSunTint', this.sunTintR, this.sunTintG, this.sunTintB);
    };

    this.beforeRenderObserver = this.postProcess.onBeforeRenderObservable.add(() => {
      this.renderHalfResRays();
    });
  }

  public setDepthTexture(
    depthTexture: Texture | null,
    enabled: boolean,
    blurScale = 1.65,
  ): void {
    this.depthTexture = depthTexture;
    this.atmosBlurEnabled = Boolean(enabled && depthTexture);
    this.blurScale = Math.max(0, Math.min(3.5, blurScale));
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
    if (this.disposed) {
      this.raysReady = false;
      return;
    }

    const srcTex = this.postProcess.inputTexture;
    if (!srcTex || srcTex.width <= 0 || srcTex.height <= 0) {
      this.raysReady = false;
      return;
    }
    this.invResX = 1 / srcTex.width;
    this.invResY = 1 / srcTex.height;

    // Ensure a valid texture binding exists even when rays are idle so uDepthSampler fallback never fails
    const halfW = Math.max(1, Math.round(srcTex.width * RAY_RESOLUTION_SCALE));
    const halfH = Math.max(1, Math.round(srcTex.height * RAY_RESOLUTION_SCALE));
    this.ensureRaysTarget(halfW, halfH);

    if (this.strength <= MIN_ACTIVE_STRENGTH) {
      this.raysReady = false;
      return;
    }

    const raysEffect = this.raysEffectWrapper.effect;
    if (!raysEffect || !raysEffect.isReady() || !this.raysRtt || !this.raysThinTexture) {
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
    raysEffect.setFloat('uHaloBoost', this.haloBoost);
    raysEffect.setFloat('uEmitterLow', this.emitterLow);
    raysEffect.setFloat('uEmitterHigh', this.emitterHigh);
    raysEffect.setFloat('uFocusFalloff', this.focusFalloff);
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
    fogColor?: Color3,
    fogDensity = 0,
  ): void {
    this.aspect = Math.max(0.55, aspect);
    if (fogColor) {
      // Convert sRGB fogColor into approximate linear space so it blends smoothly with ACES output
      this.fogR = fogColor.r;
      this.fogG = fogColor.g;
      this.fogB = fogColor.b;
    }
    this.hazeStrength = enabled ? Math.max(0.12, Math.min(0.85, fogDensity * 420)) : 0;
    const sunElevWarm = dayNight.sunDir.y;
    const lowSunBand =
      smoothstep(-0.08, 0.04, sunElevWarm) * (1.0 - smoothstep(0.10, 0.34, sunElevWarm));
    this.sunWarmth = enabled ? lowSunBand * (1.0 - dayNight.nightFactor * 0.72) : 0;
    const horizonClose = Math.max(0, Math.min(1, 1.0 - (sunElevWarm - 0.02) / 0.24));
    this.sunTintR = 1.0;
    this.sunTintG = 0.78 - horizonClose * 0.14;
    this.sunTintB = 0.56 - horizonClose * 0.18;

    if (!enabled) {
      this.strength = 0;
      this.raysReady = false;
      return;
    }

    const camPos = this.camera.position;
    if (typeof this.camera.getForwardRay === 'function') {
      _fwd.copyFrom(this.camera.getForwardRay(1).direction);
    } else {
      const camTarget =
        'target' in this.camera ? (this.camera as { target: Vector3 }).target : Vector3.Forward();
      _fwd.copyFrom(camTarget).subtractInPlace(camPos);
    }
    if (_fwd.lengthSquared() < 1e-6) {
      this.strength *= Math.exp(-Math.min(0.05, Math.max(0, dt)) * 10);
      if (this.strength < 0.001) this.strength = 0;
      return;
    }
    _fwd.normalize();

    // Smooth handoff between sun and moon so twilight never snaps abruptly
    const sunElev = dayNight.sunDir.y;
    const moonElev = dayNight.moonDir.y;
    const sunAlign = Vector3.Dot(_fwd, dayNight.sunDir);
    const moonAlign = Vector3.Dot(_fwd, dayNight.moonDir);
    const sunVisScore =
      smoothstep(-0.10, 0.08, sunElev) * (1.0 - dayNight.nightFactor * 0.45) * Math.max(0.12, sunAlign + 0.15);
    const moonVisScore =
      smoothstep(-0.10, 0.10, moonElev) * (0.42 + 0.58 * dayNight.nightFactor) * Math.max(0.12, moonAlign + 0.15);

    const useSun = sunVisScore >= moonVisScore;
    const activeDir = useSun ? dayNight.sunDir : dayNight.moonDir;
    const elev = useSun ? sunElev : moonElev;
    const align = useSun ? sunAlign : moonAlign;

    if (elev <= -0.10) {
      this.strength *= Math.exp(-Math.min(0.05, Math.max(0, dt)) * 10);
      if (this.strength < 0.001) this.strength = 0;
      return;
    }

    const alignFactor = smoothstep(-0.10, 0.54, align);
    let targetStrength = 0;
    if (alignFactor > 0.001 && elev > -0.09) {
      const elevFade = smoothstep(-0.09, 0.10, elev);
      // Slight dominance damping during twilight crossover prevents sudden brightness pop
      const scoreSum = Math.max(0.001, sunVisScore + moonVisScore);
      const dominance = Math.min(1, ((useSun ? sunVisScore : moonVisScore) / scoreSum) * 1.45);
      // Denser atmosphere amplifies visible scattering shafts slightly
      const atmosBoost = 0.88 + Math.min(0.45, fogDensity * 260);

      if (useSun) {
        const goldenT = 1.0 - Math.max(0, Math.min(1, (elev - 0.06) / 0.48));
        Color3.LerpToRef(_noonColor, _sunsetColor, goldenT, _tmpColor);
        const basePower = (0.36 + goldenT * 0.30) * atmosBoost;
        targetStrength = basePower * elevFade * alignFactor * dominance;
        this.haloBoost = (0.92 + goldenT * 0.48) * atmosBoost;
        this.emitterLow = 0.42;
        this.emitterHigh = 0.90;
        this.focusFalloff = 1.95;
      } else {
        _tmpColor.copyFrom(_moonColor);
        const nightBoost = 0.65 + 0.35 * dayNight.nightFactor;
        targetStrength = 0.38 * nightBoost * atmosBoost * elevFade * alignFactor * dominance;
        this.haloBoost = 0.96 * atmosBoost;
        // Lower luminance threshold so the cool moon disc & corona slice visible silver shafts
        // through the night atmosphere.
        this.emitterLow = 0.22;
        this.emitterHigh = 0.72;
        this.focusFalloff = 2.65;
      }

      _lightWorld.set(
        camPos.x + activeDir.x * 1000,
        camPos.y + activeDir.y * 1000,
        camPos.z + activeDir.z * 1000,
      );
      this.camera.getViewMatrix().multiplyToRef(this.camera.getProjectionMatrix(), _vp);
      Vector3.TransformCoordinatesToRef(_lightWorld, _vp, _lightClip);
      this.sunPosX = _lightClip.x * 0.5 + 0.5;
      this.sunPosY = _lightClip.y * 0.5 + 0.5;

      const offX = Math.max(0, Math.max(-this.sunPosX, this.sunPosX - 1.0));
      const offY = Math.max(0, Math.max(-this.sunPosY, this.sunPosY - 1.0));
      const offDist = Math.hypot(offX, offY);
      targetStrength *= 1.0 - smoothstep(0.18, 0.95, offDist);

      this.rayR = _tmpColor.r;
      this.rayG = _tmpColor.g;
      this.rayB = _tmpColor.b;
    }

    const safeDt = Math.min(0.05, Math.max(0, dt));
    const lerpRate = targetStrength > this.strength ? 7.0 : 9.0;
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
