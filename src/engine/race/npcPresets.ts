import { DEFAULT_NPC_TUNING, type NpcTuningConfig } from './npcRacers';

export interface OfficialNpcPreset {
  id: string;
  name: string;
  description: string;
  /** Rótulo curto de ritmo exibido no cartão do preset (ex.: '+6–9 s/volta'). */
  paceHint?: string;
  patch: Partial<NpcTuningConfig>;
}

const D = DEFAULT_NPC_TUNING;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const cap = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Campos globais do padrão do jogo, sem `perNpc`.
 * Presets não mexem em `perNpc` para preservar nome/cor/ajustes individuais dos pilotos.
 */
function baseTuning(): Partial<NpcTuningConfig> {
  const { perNpc: _perNpc, ...rest } = DEFAULT_NPC_TUNING;
  return rest;
}

/**
 * Todo preset é um patch COMPLETO sobre o padrão global: trocar de preset nunca
 * herda valores residuais do preset anterior. Campos de "capacidade" (freio, freada,
 * volante, traçado, tração, final, aceleração, curva/aderência) são expressos como
 * múltiplos do DEFAULT_NPC_TUNING atual — se a IA-1 retunar o padrão, a escada
 * continua coerente. Todos os valores ficam dentro dos clamps de normalizeNpcTuning
 * (verificado por scratch/ia2/validate_presets.mjs).
 */
function preset(overrides: Partial<NpcTuningConfig>): Partial<NpcTuningConfig> {
  return { ...baseTuning(), ...overrides };
}

export const OFFICIAL_NPC_PRESETS: OfficialNpcPreset[] = [
  {
    id: 'sunday_cruiser',
    name: 'Domingueiro (Fácil)',
    description:
      'Ritmo baixo, freiam cedo, erram de vez em quando e aliviam o pé quando abrem vantagem sobre você. Sem catch-up: não disputam volta.',
    paceHint: '+8–10 s/volta',
    patch: preset({
      enabled: true,
      activeCount: 4,
      driveMode: 'normal',
      topSpeedScale: r3(D.topSpeedScale * 0.88),
      accelerationScale: r3(D.accelerationScale * 0.86),
      throttleLimit: cap(r3(D.throttleLimit * 0.84), 0.35, 1.0),
      rubberBandStrength: 0.0,
      slowdownWhenAhead: 0.55,
      slipstreamBoostScale: 0.3,
      cornerSkillScale: r3(D.cornerSkillScale * 0.96),
      lateralGripScale: r3(D.lateralGripScale * 1.0),
      driftTendencyScale: 0.3,
      brakeForceScale: r3(D.brakeForceScale * 0.85),
      brakeMarginScale: cap(r3(D.brakeMarginScale * 1.4), 0.45, 1.85),
      steerResponseScale: r3(D.steerResponseScale * 0.9),
      racingLineAdherence: r3(D.racingLineAdherence * 0.75),
      tractionControlAssist: cap(r3(D.tractionControlAssist * 1.3), 0.0, 1.6),
      aggressionScale: 0.35,
      defensivenessScale: 0.2,
      overtakeGapMinScale: 1.4,
      avoidanceStrength: 1.4,
      errorRateScale: 1.2,
      stuckRecoverySpeed: 1.3,
    }),
  },
  {
    id: 'balanced_pro',
    name: 'Equilibrado (Padrão)',
    description:
      'Ritmo de campeonato com briga até a bandeira: freiam tarde, dividem curva, usam vácuo e, se você abrir vantagem, aliviam só um pouco; se você queda atrás do pelotão, eles voltam com tudo (catch-up) e, na última volta, apertam o ritmo. Vencer exige pilotar no limite e sem erros.',
    paceHint: 'briga até a bandeira · volta no limite',
    patch: preset({}),
  },
  {
    id: 'competitive_pro',
    name: 'Competitivo (Hard)',
    description:
      'Um degrau acima: mais final e arrancada, freia mais tarde, usa vácuo e defende a posição — mas ainda dá brecha para punir.',
    paceHint: '≈ −1,5 s/volta',
    patch: preset({
      enabled: true,
      activeCount: 4,
      driveMode: 'sport',
      topSpeedScale: r3(D.topSpeedScale * 1.03),
      accelerationScale: r3(D.accelerationScale * 1.04),
      throttleLimit: 1.0,
      rubberBandStrength: 1.15,
      slowdownWhenAhead: 0.0,
      slipstreamBoostScale: 1.35,
      cornerSkillScale: r3(D.cornerSkillScale * 1.02),
      lateralGripScale: r3(D.lateralGripScale * 1.02),
      driftTendencyScale: 0.25,
      brakeForceScale: r3(D.brakeForceScale * 1.3),
      brakeMarginScale: cap(r3(D.brakeMarginScale * 0.78), 0.45, 1.85),
      steerResponseScale: cap(r3(D.steerResponseScale * 1.35), 0.5, 1.7),
      racingLineAdherence: cap(r3(D.racingLineAdherence * 1.25), 0.0, 1.25),
      tractionControlAssist: cap(r3(D.tractionControlAssist * 1.2), 0.0, 1.6),
      aggressionScale: 1.25,
      defensivenessScale: 1.15,
      overtakeGapMinScale: 0.6,
      avoidanceStrength: 1.0,
      errorRateScale: 0.0,
      stuckRecoverySpeed: 1.0,
    }),
  },
  {
    id: 'alien_legend',
    name: 'Lenda (Impossível)',
    description:
      'Pace de outro planeta: mais final e aceleração, freada tardia no limite, aderência no teto físico e traçado sem derrapagens.',
    paceHint: '≈ −4 s/volta',
    patch: preset({
      enabled: true,
      activeCount: 4,
      driveMode: 'sport',
      topSpeedScale: r3(D.topSpeedScale * 1.07),
      accelerationScale: r3(D.accelerationScale * 1.14),
      throttleLimit: 1.0,
      rubberBandStrength: 0.8,
      slowdownWhenAhead: 0.0,
      slipstreamBoostScale: 1.6,
      cornerSkillScale: r3(D.cornerSkillScale * 1.05),
      lateralGripScale: r3(D.lateralGripScale * 1.07),
      driftTendencyScale: 0.2,
      brakeForceScale: r3(D.brakeForceScale * 1.5),
      brakeMarginScale: cap(r3(D.brakeMarginScale * 0.56), 0.45, 1.85),
      steerResponseScale: cap(r3(D.steerResponseScale * 1.45), 0.5, 1.7),
      racingLineAdherence: cap(r3(D.racingLineAdherence * 1.25), 0.0, 1.25),
      tractionControlAssist: cap(r3(D.tractionControlAssist * 1.2), 0.0, 1.6),
      aggressionScale: 1.45,
      defensivenessScale: 1.35,
      overtakeGapMinScale: 0.55,
      avoidanceStrength: 0.9,
      errorRateScale: 0.0,
      stuckRecoverySpeed: 1.6,
    }),
  },
  {
    id: 'chaos_rivals',
    name: 'Agressivo / Caos',
    description:
      'Rápidos e imprevisíveis: derrapam de propósito, mergulham por dentro, fecham a porta e passam raspando. Ritmo acima do Hard, com muito mais risco.',
    paceHint: 'Hard+ caótico',
    patch: preset({
      enabled: true,
      activeCount: 4,
      driveMode: 'sport',
      topSpeedScale: r3(D.topSpeedScale * 1.05),
      accelerationScale: r3(D.accelerationScale * 1.12),
      throttleLimit: 1.0,
      rubberBandStrength: 1.25,
      slowdownWhenAhead: 0.15,
      slipstreamBoostScale: 1.4,
      cornerSkillScale: r3(D.cornerSkillScale * 1.03),
      lateralGripScale: r3(D.lateralGripScale * 1.04),
      driftTendencyScale: 1.25,
      brakeForceScale: r3(D.brakeForceScale * 1.45),
      brakeMarginScale: cap(r3(D.brakeMarginScale * 0.65), 0.45, 1.85),
      steerResponseScale: cap(r3(D.steerResponseScale * 1.45), 0.5, 1.7),
      racingLineAdherence: r3(D.racingLineAdherence * 0.85),
      tractionControlAssist: r3(D.tractionControlAssist * 0.45),
      aggressionScale: 1.55,
      defensivenessScale: 1.45,
      overtakeGapMinScale: 0.55,
      avoidanceStrength: 0.35,
      errorRateScale: 1.4,
      stuckRecoverySpeed: 1.5,
    }),
  },
  {
    id: 'drift_show',
    name: 'Drift Show',
    description:
      'Modo Drift com ângulos grandes, traseira solta e muita fumaça nas saídas; ritmo de exibição (~10 s/volta mais lento que o padrão).',
    paceHint: 'cênico (≈ +10 s)',
    patch: preset({
      enabled: true,
      activeCount: 4,
      driveMode: 'drift',
      topSpeedScale: r3(D.topSpeedScale * 0.98),
      accelerationScale: r3(D.accelerationScale * 1.15),
      throttleLimit: cap(r3(D.throttleLimit * 0.95), 0.35, 1.0),
      rubberBandStrength: 0.6,
      slowdownWhenAhead: 0.35,
      slipstreamBoostScale: 1.0,
      cornerSkillScale: r3(D.cornerSkillScale * 1.05),
      lateralGripScale: r3(D.lateralGripScale * 1.18),
      driftTendencyScale: 1.7,
      brakeForceScale: r3(D.brakeForceScale * 1.4),
      brakeMarginScale: r3(D.brakeMarginScale * 1.06),
      steerResponseScale: cap(r3(D.steerResponseScale * 1.3), 0.5, 1.7),
      racingLineAdherence: r3(D.racingLineAdherence * 0.8),
      tractionControlAssist: r3(D.tractionControlAssist * 0.2),
      aggressionScale: 1.0,
      defensivenessScale: 0.5,
      overtakeGapMinScale: 1.15,
      avoidanceStrength: 1.15,
      errorRateScale: 0.8,
      stuckRecoverySpeed: 1.2,
    }),
  },
  {
    id: 'tight_pack',
    name: 'Comboio Parelho',
    description:
      'Rubber-band no máximo e alívio forte na liderança: o grid fica colado em você o tempo todo, com ritmo quase idêntico ao padrão.',
    paceHint: 'grid colado (rubber-band 200%)',
    patch: preset({
      enabled: true,
      activeCount: 4,
      driveMode: 'sport',
      topSpeedScale: r3(D.topSpeedScale * 0.99),
      accelerationScale: r3(D.accelerationScale * 1.0),
      throttleLimit: 1.0,
      rubberBandStrength: 2.0,
      slowdownWhenAhead: 0.85,
      slipstreamBoostScale: 1.5,
      cornerSkillScale: r3(D.cornerSkillScale * 1.0),
      lateralGripScale: r3(D.lateralGripScale * 1.0),
      driftTendencyScale: 0.2,
      brakeForceScale: r3(D.brakeForceScale * 1.0),
      brakeMarginScale: r3(D.brakeMarginScale * 1.0),
      steerResponseScale: r3(D.steerResponseScale * 1.0),
      racingLineAdherence: r3(D.racingLineAdherence * 1.0),
      tractionControlAssist: r3(D.tractionControlAssist * 1.0),
      aggressionScale: r3(D.aggressionScale * 1.2),
      defensivenessScale: r3(D.defensivenessScale * 0.9),
      overtakeGapMinScale: 0.9,
      avoidanceStrength: 1.15,
      errorRateScale: 0.1,
      stuckRecoverySpeed: 1.1,
    }),
  },
  {
    id: 'free_track',
    name: 'Pista Livre (Sem NPCs)',
    description: 'Desliga os rivais na pista para treinar voltas rápidas sozinho.',
    paceHint: 'sem rivais',
    patch: preset({
      enabled: false,
      activeCount: 0,
    }),
  },
];

/** Id do preset usado como padrão do jogo (patch = DEFAULT_NPC_TUNING). */
export const DEFAULT_NPC_PRESET_ID = 'balanced_pro';

/** True quando todos os campos globais do preset batem com o tuning atual. */
export function isNpcPresetActive(
  preset: OfficialNpcPreset,
  tuning: NpcTuningConfig,
): boolean {
  return Object.entries(preset.patch).every(([key, value]) => {
    if (key === 'perNpc') return true;
    return tuning[key as keyof NpcTuningConfig] === value;
  });
}
