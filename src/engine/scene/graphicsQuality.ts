export type GraphicsQualityId = 'auto' | 'performance' | 'balanced' | 'high' | 'ultra';
export type ResolvedGraphicsQuality = Exclude<GraphicsQualityId, 'auto'>;

export interface GraphicsQualityPreset {
  id: ResolvedGraphicsQuality;
  label: string;
  shortLabel: string;
  description: string;
  /** Multiplies the base hardware scaling level (higher renders fewer pixels -> more FPS). */
  scaleMultiplier: number;
  /** Lowest dynamic-resolution ratio allowed before effects are downgraded instead. */
  drsFloor: number;
  shadows: boolean;
  shadowRefreshRate: number;
  shadowMapSize: number;
  shadowHalfSpan: number;
  shadowFilterQuality: 'low' | 'medium' | 'high';
  shadowZoneScale: number;
  /** Number of CSM cascades (0 = simple single ShadowGenerator). */
  shadowCascades: number;
  /** Max shadow reach in meters when CSM is active (0 when unused). */
  shadowMaxDist: number;
  glow: boolean;
  glowIntensity: number;
  fxaa: boolean;
  bloom: boolean;
  bloomWeight: number;
  bloomThreshold: number;
  sharpen: boolean;
  sharpenEdge: number;
  /** 0 disables chromatic aberration; otherwise pixel aberration amount. */
  chromaticAberration: number;
  grain: boolean;
  grainIntensity: number;
  vignette: boolean;
  vignetteWeight: number;
  exposure: number;
  contrast: number;
  saturation: number;
  /** Maximum anisotropic filtering level for track, decal, and foliage textures. */
  maxAnisotropy: number;
  /** Toggles decorative alpha-blended transition/atmosphere overlays to save overdraw. */
  alphaLayers: boolean;
  /** Alpha cutout threshold for foliage cards (higher cuts fringes faster on low-end GPUs). */
  palmAlphaCutOff: number;
}

export const GRAPHICS_QUALITY_PRESETS: Record<ResolvedGraphicsQuality, GraphicsQualityPreset> = {
  performance: {
    id: 'performance',
    label: 'Desempenho',
    shortLabel: 'FPS',
    description: 'Sem sombras/bloom e resolução reduzida. Máximo de FPS em qualquer máquina.',
    scaleMultiplier: 1.25,
    drsFloor: 0.6,
    shadows: false,
    shadowRefreshRate: 4,
    shadowMapSize: 512,
    shadowHalfSpan: 18,
    shadowFilterQuality: 'low',
    shadowZoneScale: 0.6,
    shadowCascades: 0,
    shadowMaxDist: 0,
    glow: false,
    glowIntensity: 0.24,
    fxaa: true,
    bloom: false,
    bloomWeight: 0,
    bloomThreshold: 1,
    sharpen: false,
    sharpenEdge: 0,
    chromaticAberration: 0,
    grain: false,
    grainIntensity: 0,
    vignette: false,
    vignetteWeight: 0,
    exposure: 1.00,
    contrast: 1.02,
    saturation: 0,
    maxAnisotropy: 2,
    alphaLayers: false,
    palmAlphaCutOff: 0.45,
  },
  balanced: {
    id: 'balanced',
    label: 'Equilibrado',
    shortLabel: 'EQ',
    description: 'Visual limpo com pós-processamento leve e resolução dinâmica agressiva.',
    scaleMultiplier: 1.05,
    drsFloor: 0.7,
    shadows: true,
    shadowRefreshRate: 2,
    shadowMapSize: 1024,
    shadowHalfSpan: 22,
    shadowFilterQuality: 'low',
    shadowZoneScale: 0.85,
    shadowCascades: 0,
    shadowMaxDist: 0,
    glow: true,
    glowIntensity: 0.28,
    fxaa: true,
    bloom: false,
    bloomWeight: 0,
    bloomThreshold: 1,
    sharpen: false,
    sharpenEdge: 0,
    chromaticAberration: 0,
    grain: false,
    grainIntensity: 0,
    vignette: true,
    vignetteWeight: 0.95,
    exposure: 1.02,
    contrast: 1.03,
    saturation: 2,
    maxAnisotropy: 4,
    alphaLayers: true,
    palmAlphaCutOff: 0.40,
  },
  high: {
    id: 'high',
    label: 'Alto',
    shortLabel: 'ALTO',
    description: 'Bloom suave, nitidez, vinheta, sombras completas e grading de cor.',
    scaleMultiplier: 1.0,
    drsFloor: 0.8,
    shadows: true,
    shadowRefreshRate: 1,
    shadowMapSize: 1536,
    shadowHalfSpan: 28,
    shadowFilterQuality: 'medium',
    shadowZoneScale: 1.0,
    shadowCascades: 2,
    shadowMaxDist: 105,
    glow: true,
    glowIntensity: 0.30,
    fxaa: true,
    bloom: true,
    bloomWeight: 0.07,
    bloomThreshold: 0.93,
    sharpen: true,
    sharpenEdge: 0.35,
    chromaticAberration: 0,
    grain: false,
    grainIntensity: 0,
    vignette: true,
    vignetteWeight: 1.15,
    exposure: 1.03,
    contrast: 1.04,
    saturation: 4,
    maxAnisotropy: 8,
    alphaLayers: true,
    palmAlphaCutOff: 0.36,
  },
  ultra: {
    id: 'ultra',
    label: 'Ultra',
    shortLabel: 'ULTRA',
    description: 'Resolução nativa, sombras 1536, aberração cromática, grão de filme e bloom forte.',
    scaleMultiplier: 1.0,
    drsFloor: 0.85,
    shadows: true,
    shadowRefreshRate: 1,
    shadowMapSize: 1536,
    shadowHalfSpan: 34,
    shadowFilterQuality: 'high',
    shadowZoneScale: 1.25,
    shadowCascades: 2,
    shadowMaxDist: 120,
    glow: true,
    glowIntensity: 0.32,
    fxaa: true,
    bloom: true,
    bloomWeight: 0.09,
    bloomThreshold: 0.91,
    sharpen: true,
    sharpenEdge: 0.42,
    chromaticAberration: 2,
    grain: true,
    grainIntensity: 3,
    vignette: true,
    vignetteWeight: 1.35,
    exposure: 1.04,
    contrast: 1.05,
    saturation: 5,
    maxAnisotropy: 8,
    alphaLayers: true,
    palmAlphaCutOff: 0.34,
  },
};

export const GRAPHICS_QUALITY_OPTIONS: readonly {
  id: GraphicsQualityId;
  label: string;
  description: string;
}[] = [
  {
    id: 'auto',
    label: 'Automático',
    description: 'Escolhe o melhor preset para o seu aparelho.',
  },
  { id: 'performance', label: 'Desempenho', description: GRAPHICS_QUALITY_PRESETS.performance.description },
  { id: 'balanced', label: 'Equilibrado', description: GRAPHICS_QUALITY_PRESETS.balanced.description },
  { id: 'high', label: 'Alto', description: GRAPHICS_QUALITY_PRESETS.high.description },
  { id: 'ultra', label: 'Ultra', description: GRAPHICS_QUALITY_PRESETS.ultra.description },
];

export function isGraphicsQualityId(value: unknown): value is GraphicsQualityId {
  return (
    value === 'auto' ||
    value === 'performance' ||
    value === 'balanced' ||
    value === 'high' ||
    value === 'ultra'
  );
}

export function detectDefaultGraphicsQuality(env: {
  softwareGl: boolean;
  mobile: boolean;
  cores: number;
}): ResolvedGraphicsQuality {
  if (env.softwareGl) return 'performance';
  if (env.mobile) return 'balanced';
  // 8+ logical cores: assume a discrete/modern GPU and start on High (the DRS still protects FPS).
  if (env.cores >= 8) return 'high';
  return 'balanced';
}

export function resolveGraphicsPreset(
  id: GraphicsQualityId,
  env: { softwareGl: boolean; mobile: boolean; cores: number },
): GraphicsQualityPreset {
  if (id === 'auto') {
    // Automatic mode is conservative: software GL always gets the cheapest preset.
    return GRAPHICS_QUALITY_PRESETS[detectDefaultGraphicsQuality(env)];
  }
  // Explicit choices are always honoured, even on software renderers.
  return GRAPHICS_QUALITY_PRESETS[id];
}
