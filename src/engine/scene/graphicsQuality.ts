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
    glow: false,
    glowIntensity: 0.4,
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
    exposure: 1.12,
    contrast: 1.03,
    saturation: 4,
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
    glow: true,
    glowIntensity: 0.5,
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
    vignetteWeight: 1.25,
    exposure: 1.12,
    contrast: 1.05,
    saturation: 7,
  },
  high: {
    id: 'high',
    label: 'Alto',
    shortLabel: 'ALTO',
    description: 'Bloom suave, nitidez, vinheta, sombras completas e grading de cor.',
    scaleMultiplier: 0.95,
    drsFloor: 0.8,
    shadows: true,
    shadowRefreshRate: 1,
    shadowMapSize: 1536,
    glow: true,
    glowIntensity: 0.62,
    fxaa: true,
    bloom: true,
    bloomWeight: 0.16,
    bloomThreshold: 0.78,
    sharpen: true,
    sharpenEdge: 0.35,
    chromaticAberration: 0,
    grain: false,
    grainIntensity: 0,
    vignette: true,
    vignetteWeight: 1.5,
    exposure: 1.14,
    contrast: 1.07,
    saturation: 11,
  },
  ultra: {
    id: 'ultra',
    label: 'Ultra',
    shortLabel: 'ULTRA',
    description: 'Supersampling, sombras 2048, aberração cromática, grão de filme e bloom forte.',
    scaleMultiplier: 0.85,
    drsFloor: 0.85,
    shadows: true,
    shadowRefreshRate: 1,
    shadowMapSize: 2048,
    glow: true,
    glowIntensity: 0.76,
    fxaa: true,
    bloom: true,
    bloomWeight: 0.22,
    bloomThreshold: 0.72,
    sharpen: true,
    sharpenEdge: 0.45,
    chromaticAberration: 10,
    grain: true,
    grainIntensity: 6,
    vignette: true,
    vignetteWeight: 1.8,
    exposure: 1.16,
    contrast: 1.09,
    saturation: 14,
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
