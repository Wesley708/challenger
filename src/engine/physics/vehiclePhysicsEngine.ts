import type { CarHandlingTuning } from '../vehicles/carMechanics';

/**
 * Single physics engine: Havok (WASM) for rigid-body collision resolution with
 * a calibrated arcade raycast vehicle model driving the chassis each step.
 */
export type CarPhysicsEngineId = 'arcade';

export interface CarPhysicsEngineMeta {
  id: CarPhysicsEngineId;
  label: string;
  shortLabel: string;
  description: string;
  accentHex: string;
}

export const CAR_PHYSICS_ENGINES: readonly CarPhysicsEngineMeta[] = [
  {
    id: 'arcade',
    label: 'Havok Physics',
    shortLabel: 'HAVOK',
    description: 'Havok WASM nas colisões + modelo raycast arcade calibrado, capotamento e batidas físicas.',
    accentHex: '#38bdf8',
  },
];

/** Exact handling parameters actively read by the physics solver. */
export const PHYSICS_ENGINE_TUNING_KEYS: Record<
  CarPhysicsEngineId,
  ReadonlyArray<keyof CarHandlingTuning>
> = {
  arcade: [
    'steerAngleScale',
    'steerSpeedScale',
    'highSpeedSteerAuthority',
    'steerLinearity',
    'counterSteerAssist',
    'lateralGripScale',
    'driftSlideScale',
    'maxDriftAngleScale',
    'stabilityControl',
    'handbrakePowerScale',
    'offRoadGripScale',
    'engineTorqueScale',
    'topSpeedScale',
    'launchWheelspinScale',
    'brakeForceScale',
    'trailBrakeTurnIn',
    'suspensionStiffnessScale',
    'weightTransferScale',
  ],
};

/**
 * Native solver parameters tailored to the Havok + Arcade internal model.
 * Every field is a normalized multiplier (1.0 = calibrated default) wired
 * straight into the live solver — zero cosmetic/fake controls.
 */
export interface EngineNativeParams {
  // Shared tire / aero model
  aeroDragScale: number;
  downforceScale: number;
  frontGripBias: number;
  rearGripBias: number;
  antiRollFrontScale: number;
  antiRollRearScale: number;
  // Havok + Arcade exclusive native parameters
  havokRollingDragScale: number;
  havokCornerStiffnessScale: number;
  havokSpeedGripBoostScale: number;
  havokYawDampingScale: number;
  havokBrakeGripCapScale: number;
  havokPowerOversteerScale: number;
  havokSlideCarryScale: number;
  havokFrontWeightOffset: number;
  havokPitchDiveScale: number;
  havokBodyRollScale: number;
  havokBodyDampingScale: number;
  havokHeaveDampingScale: number;
  havokImpactRestitutionScale: number;
  havokBodyFrictionScale: number;
  havokAngularDampingScale: number;
  havokSpringVyScale: number;
}

export const DEFAULT_ENGINE_NATIVE_PARAMS: EngineNativeParams = {
  aeroDragScale: 1.0,
  downforceScale: 1.0,
  frontGripBias: 1.0,
  rearGripBias: 1.0,
  antiRollFrontScale: 1.0,
  antiRollRearScale: 1.0,
  havokRollingDragScale: 1.0,
  havokCornerStiffnessScale: 1.0,
  havokSpeedGripBoostScale: 1.0,
  havokYawDampingScale: 1.0,
  havokBrakeGripCapScale: 1.0,
  havokPowerOversteerScale: 1.0,
  havokSlideCarryScale: 1.0,
  havokFrontWeightOffset: 0.0,
  havokPitchDiveScale: 1.0,
  havokBodyRollScale: 1.0,
  havokBodyDampingScale: 1.0,
  havokHeaveDampingScale: 1.0,
  havokImpactRestitutionScale: 1.0,
  havokBodyFrictionScale: 1.0,
  havokAngularDampingScale: 1.0,
  havokSpringVyScale: 1.0,
};

export interface EngineNativeSliderDef {
  key: keyof EngineNativeParams;
  label: string;
  hint: string;
  min: number;
  max: number;
  step: number;
  format?: (value: number) => string;
}

const ENGINE_NATIVE_RANGES: Record<keyof EngineNativeParams, [number, number]> = {
  aeroDragScale: [0.5, 1.8],
  downforceScale: [0.4, 2.0],
  frontGripBias: [0.7, 1.3],
  rearGripBias: [0.7, 1.3],
  antiRollFrontScale: [0.4, 2.0],
  antiRollRearScale: [0.4, 2.0],
  havokRollingDragScale: [0.3, 2.5],
  havokCornerStiffnessScale: [0.6, 1.6],
  havokSpeedGripBoostScale: [0.0, 2.0],
  havokYawDampingScale: [0.4, 2.0],
  havokBrakeGripCapScale: [0.7, 1.5],
  havokPowerOversteerScale: [0.2, 2.0],
  havokSlideCarryScale: [0.2, 2.0],
  havokFrontWeightOffset: [-0.12, 0.12],
  havokPitchDiveScale: [0.3, 2.0],
  havokBodyRollScale: [0.3, 2.0],
  havokBodyDampingScale: [0.5, 2.0],
  havokHeaveDampingScale: [0.5, 2.0],
  havokImpactRestitutionScale: [0.0, 2.5],
  havokBodyFrictionScale: [0.0, 3.0],
  havokAngularDampingScale: [0.2, 2.5],
  havokSpringVyScale: [0.5, 2.0],
};

export function normalizeEngineNativeParams(
  raw?: Partial<EngineNativeParams>,
): EngineNativeParams {
  const out: EngineNativeParams = { ...DEFAULT_ENGINE_NATIVE_PARAMS };
  if (!raw) return out;
  for (const key of Object.keys(DEFAULT_ENGINE_NATIVE_PARAMS) as Array<keyof EngineNativeParams>) {
    const val = raw[key];
    if (typeof val === 'number' && Number.isFinite(val)) {
      const [lo, hi] = ENGINE_NATIVE_RANGES[key];
      out[key] = Math.max(lo, Math.min(hi, val));
    }
  }
  return out;
}

/** Solver controls shown in the handling configuration menu. */
export const ENGINE_NATIVE_SLIDERS: Record<
  CarPhysicsEngineId,
  ReadonlyArray<EngineNativeSliderDef>
> = {
  arcade: [
    {
      key: 'aeroDragScale',
      label: 'Arrasto Aerodinâmico (Cd)',
      hint: 'Resistência do ar em alta velocidade. Reduzir aumenta a velocidade final nas retas; aumentar segura mais o carro.',
      min: 0.5,
      max: 1.8,
      step: 0.05,
    },
    {
      key: 'downforceScale',
      label: 'Downforce (Aderência Aero)',
      hint: 'Pressão do ar empurrando o carro contra o asfalto. Aumentar deixa as curvas de alta velocidade muito mais firmes.',
      min: 0.4,
      max: 2.0,
      step: 0.05,
    },
    {
      key: 'antiRollFrontScale',
      label: 'Barra Estabilizadora Dianteira',
      hint: 'Rigidez contra inclinação entre as rodas da frente. Mais alta reduz a rolagem e deixa a entrada mais direta (ou sai mais de frente no limite).',
      min: 0.4,
      max: 2.0,
      step: 0.05,
    },
    {
      key: 'antiRollRearScale',
      label: 'Barra Estabilizadora Traseira',
      hint: 'Rigidez contra inclinação entre as rodas de trás. Mais alta ajuda a soltar a traseira para apontar o carro nas curvas.',
      min: 0.4,
      max: 2.0,
      step: 0.05,
    },
    {
      key: 'frontGripBias',
      label: 'Aderência Lateral Dianteira',
      hint: 'Ajusta apenas o eixo dianteiro. Aumentar faz o bico morder mais rápido na curva; reduzir deixa o carro mais subesterçante.',
      min: 0.7,
      max: 1.3,
      step: 0.02,
    },
    {
      key: 'rearGripBias',
      label: 'Aderência Lateral Traseira',
      hint: 'Ajusta apenas o eixo traseiro. Aumentar planta mais a traseira; reduzir facilita derrapagens e sobresterço.',
      min: 0.7,
      max: 1.3,
      step: 0.02,
    },
    {
      key: 'havokRollingDragScale',
      label: 'Resistência de Rolamento',
      hint: 'Atrito contínuo dos pneus contra asfalto, grama e cascalho no modelo Havok + Arcade.',
      min: 0.3,
      max: 2.5,
      step: 0.05,
    },
    {
      key: 'havokCornerStiffnessScale',
      label: 'Rigidez de Curva do Pneu (cornerStiff)',
      hint: 'Inclinação inicial da curva mágica lateral: maior deixa a resposta de esterço imediata.',
      min: 0.6,
      max: 1.6,
      step: 0.05,
    },
    {
      key: 'havokSpeedGripBoostScale',
      label: 'Ganho de Grip em Velocidade',
      hint: 'Aderência progressiva extra aplicada em curvas de média e alta velocidade.',
      min: 0.0,
      max: 2.0,
      step: 0.05,
    },
    {
      key: 'havokYawDampingScale',
      label: 'Amortecimento de Guinada (Yaw)',
      hint: 'Resistência contra rotações excessivas da carroceria durante curvas e derrapagens.',
      min: 0.4,
      max: 2.0,
      step: 0.05,
    },
    {
      key: 'havokBrakeGripCapScale',
      label: 'Limite de Frenagem (ABS Cap)',
      hint: 'Aumenta ou reduz o teto longitudinal de frenagem antes de acionar travamento/ABS.',
      min: 0.7,
      max: 1.5,
      step: 0.05,
    },
    {
      key: 'havokPowerOversteerScale',
      label: 'Sobresterço no Acelerador',
      hint: 'Intensidade com que o torque do motor rouba aderência lateral traseira (círculo de atrito).',
      min: 0.2,
      max: 2.0,
      step: 0.05,
    },
    {
      key: 'havokSlideCarryScale',
      label: 'Persistência do Drift no Acelerador',
      hint: 'Facilidade de manter a traseira escorregando enquanto segura o pé no acelerador.',
      min: 0.2,
      max: 2.0,
      step: 0.05,
    },
    {
      key: 'havokFrontWeightOffset',
      label: 'Distribuição de Peso (Traseira ↔ Dianteira)',
      hint: 'Desloca o centro de peso longitudinal do carro no solver Havok + Arcade.',
      min: -0.12,
      max: 0.12,
      step: 0.01,
      format: (v) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}%`,
    },
    {
      key: 'havokPitchDiveScale',
      label: 'Mergulho / Agachamento (Pitch)',
      hint: 'Amplitude de inclinação frontal ao frear e traseira ao acelerar no chassi.',
      min: 0.3,
      max: 2.0,
      step: 0.05,
    },
    {
      key: 'havokBodyRollScale',
      label: 'Rolagem Lateral da Carroceria (Roll)',
      hint: 'Amplitude de inclinação lateral do chassi ao contornar curvas.',
      min: 0.3,
      max: 2.0,
      step: 0.05,
    },
    {
      key: 'havokBodyDampingScale',
      label: 'Resposta / Amortecimento de Inclinação',
      hint: 'Velocidade com que a suspensão reage e estabiliza pitch e roll.',
      min: 0.5,
      max: 2.0,
      step: 0.05,
    },
    {
      key: 'havokHeaveDampingScale',
      label: 'Amortecimento Vertical (Heave)',
      hint: 'Controla quão rápido a carroceria assenta depois de ondulações e zebras.',
      min: 0.5,
      max: 2.0,
      step: 0.05,
    },
    {
      key: 'havokSpringVyScale',
      label: 'Firmeza da Mola do Havok Body',
      hint: 'Rigidez da mola vertical que ancora o PhysicsBody do Havok ao perfil da pista.',
      min: 0.5,
      max: 2.0,
      step: 0.05,
    },
    {
      key: 'havokAngularDampingScale',
      label: 'Amortecimento Angular (Havok Body)',
      hint: 'Controla setAngularDamping real do corpo rígido Havok após colisões e giros.',
      min: 0.2,
      max: 2.5,
      step: 0.05,
    },
    {
      key: 'havokImpactRestitutionScale',
      label: 'Elasticidade em Batidas (Restitution)',
      hint: 'Controla o material.restitution real do corpo rígido Havok ao bater em muros e rivais.',
      min: 0.0,
      max: 2.5,
      step: 0.05,
    },
    {
      key: 'havokBodyFrictionScale',
      label: 'Fricção em Raspadas (Friction)',
      hint: 'Controla o material.friction real do corpo rígido Havok ao raspar em barreiras.',
      min: 0.0,
      max: 3.0,
      step: 0.05,
    },
  ],
};

export const DEFAULT_CAR_PHYSICS_ENGINE: CarPhysicsEngineId = 'arcade';

export function isCarPhysicsEngineId(value: unknown): value is CarPhysicsEngineId {
  return CAR_PHYSICS_ENGINES.some((e) => e.id === value);
}

export function getCarPhysicsEngineMeta(id: CarPhysicsEngineId): CarPhysicsEngineMeta {
  return CAR_PHYSICS_ENGINES.find((e) => e.id === id) ?? CAR_PHYSICS_ENGINES[0];
}
