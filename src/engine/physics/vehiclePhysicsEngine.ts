import type { CarHandlingTuning } from '../vehicles/carMechanics';

export type CarPhysicsEngineId = 'arcade' | 'jolt' | 'rapier' | 'ammo' | 'cannon';

export interface CarPhysicsEngineMeta {
  id: CarPhysicsEngineId;
  label: string;
  shortLabel: string;
  description: string;
  accentHex: string;
}

/**
 * Registry of independent car physics engines selectable in real time.
 * Each engine maintains its own isolated solver state and never alters the others.
 * All 5 independent engines are installed and selectable in real time.
 */
export const CAR_PHYSICS_ENGINES: readonly CarPhysicsEngineMeta[] = [
  {
    id: 'arcade',
    label: 'Havok + Arcade',
    shortLabel: 'HAVOK',
    description: 'Motor 1: Havok nas colisões + modelo raycast arcade calibrado.',
    accentHex: '#38bdf8',
  },
  {
    id: 'jolt',
    label: 'Jolt Physics',
    shortLabel: 'JOLT',
    description:
      'Motor 2: Jolt WASM independente com WheeledVehicleController, suspensão, pneus, câmbio, embreagem e diferencial.',
    accentHex: '#f59e0b',
  },
  {
    id: 'rapier',
    label: 'Rapier 3D',
    shortLabel: 'RAPIER',
    description:
      'Motor 3: Rapier 3D WASM (Rust) independente com DynamicRayCastVehicleController, molas, amortecimento e aderência própria.',
    accentHex: '#10b981',
  },
  {
    id: 'ammo',
    label: 'Ammo.js (Bullet)',
    shortLabel: 'AMMO',
    description:
      'Motor 4: Bullet Physics WASM independente com btRaycastVehicle, suspensão, roll influence, EBD/ABS e atrito por roda.',
    accentHex: '#a855f7',
  },
  {
    id: 'cannon',
    label: 'Cannon-es',
    shortLabel: 'CANNON',
    description:
      'Motor 5: Cannon-es (JS/TS puro, zero espera WASM) independente com RaycastVehicle, suspensão, roll influence e EBD/ABS.',
    accentHex: '#f43f5e',
  },
];

/** Exact handling parameters actively read by each physics engine solver. */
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
    'brakeForceScale',
    'trailBrakeTurnIn',
    'suspensionStiffnessScale',
    'weightTransferScale',
  ],
  jolt: [
    'steerAngleScale',
    'steerSpeedScale',
    'highSpeedSteerAuthority',
    'steerLinearity',
    'lateralGripScale',
    'driftSlideScale',
    'stabilityControl',
    'handbrakePowerScale',
    'offRoadGripScale',
    'engineTorqueScale',
    'brakeForceScale',
    'suspensionStiffnessScale',
    'weightTransferScale',
  ],
  rapier: [
    'steerAngleScale',
    'steerSpeedScale',
    'highSpeedSteerAuthority',
    'steerLinearity',
    'lateralGripScale',
    'driftSlideScale',
    'stabilityControl',
    'handbrakePowerScale',
    'offRoadGripScale',
    'engineTorqueScale',
    'brakeForceScale',
    'suspensionStiffnessScale',
  ],
  ammo: [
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
    'launchWheelspinScale',
    'brakeForceScale',
    'trailBrakeTurnIn',
    'suspensionStiffnessScale',
    'weightTransferScale',
  ],
  cannon: [
    'steerAngleScale',
    'steerSpeedScale',
    'highSpeedSteerAuthority',
    'steerLinearity',
    'lateralGripScale',
    'driftSlideScale',
    'stabilityControl',
    'handbrakePowerScale',
    'offRoadGripScale',
    'engineTorqueScale',
    'brakeForceScale',
    'suspensionStiffnessScale',
  ],
};

/**
 * Native solver parameters tailored to each physics engine's own internal model.
 * Every field is a normalized multiplier (1.0 = engine's calibrated default) wired
 * straight into the live solver — zero cosmetic/fake controls.
 */
export interface EngineNativeParams {
  // Arcade / Havok
  aeroDragScale: number;
  downforceScale: number;
  frontGripBias: number;
  rearGripBias: number;
  // Shared ARB (Arcade + Jolt)
  antiRollFrontScale: number;
  antiRollRearScale: number;
  // Jolt Physics native
  springDampingScale: number;
  clutchStrengthScale: number;
  limitedSlipRatioScale: number;
  maxPitchRollScale: number;
  // Raycast Vehicle native (Rapier, Ammo/Bullet, Cannon-es)
  compressionDampingScale: number;
  relaxationDampingScale: number;
  frictionSlipScale: number;
  maxTravelScale: number;
  // Rapier native
  sideFrictionScale: number;
  // Ammo/Bullet & Cannon-es native
  rollInfluenceScale: number;
}

export const DEFAULT_ENGINE_NATIVE_PARAMS: EngineNativeParams = {
  aeroDragScale: 1.0,
  downforceScale: 1.0,
  frontGripBias: 1.0,
  rearGripBias: 1.0,
  antiRollFrontScale: 1.0,
  antiRollRearScale: 1.0,
  springDampingScale: 1.0,
  clutchStrengthScale: 1.0,
  limitedSlipRatioScale: 1.0,
  maxPitchRollScale: 1.0,
  compressionDampingScale: 1.0,
  relaxationDampingScale: 1.0,
  frictionSlipScale: 1.0,
  maxTravelScale: 1.0,
  sideFrictionScale: 1.0,
  rollInfluenceScale: 1.0,
};

export interface EngineNativeSliderDef {
  key: keyof EngineNativeParams;
  label: string;
  hint: string;
  min: number;
  max: number;
  step: number;
}

const ENGINE_NATIVE_RANGES: Record<keyof EngineNativeParams, [number, number]> = {
  aeroDragScale: [0.5, 1.8],
  downforceScale: [0.4, 2.0],
  frontGripBias: [0.7, 1.3],
  rearGripBias: [0.7, 1.3],
  antiRollFrontScale: [0.4, 2.0],
  antiRollRearScale: [0.4, 2.0],
  springDampingScale: [0.5, 1.8],
  clutchStrengthScale: [0.5, 1.8],
  limitedSlipRatioScale: [0.7, 1.8],
  maxPitchRollScale: [0.5, 1.8],
  compressionDampingScale: [0.5, 1.8],
  relaxationDampingScale: [0.5, 1.8],
  frictionSlipScale: [0.6, 1.5],
  maxTravelScale: [0.6, 1.6],
  sideFrictionScale: [0.6, 1.5],
  rollInfluenceScale: [0.2, 2.0],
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

/** Engine-specific solver controls shown in that mode's configuration menu. */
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
  ],
  jolt: [
    {
      key: 'springDampingScale',
      label: 'Amortecimento da Mola (mDamping)',
      hint: 'Controla quão rápido as molas do Jolt absorvem impactos, zebras e ondulações sem deixar o chassi quicando.',
      min: 0.5,
      max: 1.8,
      step: 0.05,
    },
    {
      key: 'antiRollFrontScale',
      label: 'Anti-Roll Dianteiro (Jolt ARB)',
      hint: 'Força real da barra estabilizadora dianteira do Jolt ligando as rodas esquerda e direita para conter inclinação nas curvas.',
      min: 0.4,
      max: 2.0,
      step: 0.05,
    },
    {
      key: 'antiRollRearScale',
      label: 'Anti-Roll Traseiro (Jolt ARB)',
      hint: 'Força real da barra estabilizadora traseira do Jolt. Mais rígida segura a carroceria e ajuda a traseira a rotacionar.',
      min: 0.4,
      max: 2.0,
      step: 0.05,
    },
    {
      key: 'clutchStrengthScale',
      label: 'Força da Embreagem (mClutchStrength)',
      hint: 'Velocidade e firmeza com que o motor do Jolt acopla torque nas rodas durante arrancadas e trocas de marcha.',
      min: 0.5,
      max: 1.8,
      step: 0.05,
    },
    {
      key: 'limitedSlipRatioScale',
      label: 'Diferencial Autoblocante (LSD)',
      hint: 'Controla quanto torque é bloqueado entre as rodas esquerda e direita. Maior dá mais tração saindo da curva e ajuda a sustentar drift.',
      min: 0.7,
      max: 1.8,
      step: 0.05,
    },
    {
      key: 'maxPitchRollScale',
      label: 'Limite de Inclinação (Pitch/Roll)',
      hint: 'Ângulo máximo que o chassi pode inclinar (rolagem e mergulho) no solver de restrição do Jolt.',
      min: 0.5,
      max: 1.8,
      step: 0.05,
    },
  ],
  rapier: [
    {
      key: 'compressionDampingScale',
      label: 'Amortecimento de Compressão',
      hint: 'Resistência do amortecedor do Rapier quando a suspensão comprime em freadas fortes, zebras e descidas.',
      min: 0.5,
      max: 1.8,
      step: 0.05,
    },
    {
      key: 'relaxationDampingScale',
      label: 'Amortecimento de Retorno',
      hint: 'Velocidade com que o amortecedor devolve a roda ao chão após comprimir. Evita que o carro fique oscilando.',
      min: 0.5,
      max: 1.8,
      step: 0.05,
    },
    {
      key: 'frictionSlipScale',
      label: 'Atrito do Pneu (frictionSlip)',
      hint: 'Limite geral de aderência antes de escorregar no controlador raycast do Rapier (Rust WASM).',
      min: 0.6,
      max: 1.5,
      step: 0.05,
    },
    {
      key: 'sideFrictionScale',
      label: 'Rigidez Lateral (sideFrictionStiffness)',
      hint: 'Força lateral aplicada pelo Rapier para segurar o carro no trilho durante curvas rápidas.',
      min: 0.6,
      max: 1.5,
      step: 0.05,
    },
    {
      key: 'maxTravelScale',
      label: 'Curso Máximo da Suspensão',
      hint: 'Distância vertical máxima que cada roda pode subir ou descer antes de atingir o batente.',
      min: 0.6,
      max: 1.6,
      step: 0.05,
    },
  ],
  ammo: [
    {
      key: 'compressionDampingScale',
      label: 'Amortecimento de Compressão',
      hint: 'Firmeza do amortecedor do Bullet quando a mola comprime em freadas bruscas e irregularidades do asfalto.',
      min: 0.5,
      max: 1.8,
      step: 0.05,
    },
    {
      key: 'relaxationDampingScale',
      label: 'Amortecimento de Retorno',
      hint: 'Controla a extensão da mola ao sair de zebras e ondulações, impedindo o efeito pula-pula.',
      min: 0.5,
      max: 1.8,
      step: 0.05,
    },
    {
      key: 'frictionSlipScale',
      label: 'Atrito do Pneu (m_frictionSlip)',
      hint: 'Coeficiente de aderência real aplicado em cada roda no solver btRaycastVehicle do Bullet.',
      min: 0.6,
      max: 1.5,
      step: 0.05,
    },
    {
      key: 'rollInfluenceScale',
      label: 'Influência de Rolagem (m_rollInfluence)',
      hint: 'O quanto as forças laterais dos pneus inclinam o chassi nas curvas. Valores baixos deixam o carro mais firme e difícil de tombar.',
      min: 0.2,
      max: 2.0,
      step: 0.05,
    },
    {
      key: 'maxTravelScale',
      label: 'Curso da Suspensão (maxTravel)',
      hint: 'Amplitude vertical máxima de trabalho de cada roda antes de bater no fim de curso no Bullet.',
      min: 0.6,
      max: 1.6,
      step: 0.05,
    },
  ],
  cannon: [
    {
      key: 'compressionDampingScale',
      label: 'Amortecimento de Compressão',
      hint: 'Resistência do amortecedor do Cannon-es ao comprimir a mola em freadas e ondulações.',
      min: 0.5,
      max: 1.8,
      step: 0.05,
    },
    {
      key: 'relaxationDampingScale',
      label: 'Amortecimento de Retorno',
      hint: 'Evita que a carroceria continue quicando depois de passar em zebras e ressaltos.',
      min: 0.5,
      max: 1.8,
      step: 0.05,
    },
    {
      key: 'frictionSlipScale',
      label: 'Atrito do Pneu (frictionSlip)',
      hint: 'Aderência máxima de cada roda antes de escorregar no RaycastVehicle do Cannon-es.',
      min: 0.6,
      max: 1.5,
      step: 0.05,
    },
    {
      key: 'rollInfluenceScale',
      label: 'Influência de Rolagem (rollInfluence)',
      hint: 'Quanto a força lateral inclina a carroceria nas curvas. Reduzir evita inclinação excessiva e capotamento.',
      min: 0.2,
      max: 2.0,
      step: 0.05,
    },
    {
      key: 'maxTravelScale',
      label: 'Curso da Suspensão (maxSuspensionTravel)',
      hint: 'Distância vertical máxima que cada roda percorre no solver do Cannon-es.',
      min: 0.6,
      max: 1.6,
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

export function getNextCarPhysicsEngineId(current: CarPhysicsEngineId): CarPhysicsEngineId {
  const idx = CAR_PHYSICS_ENGINES.findIndex((e) => e.id === current);
  if (idx < 0) return CAR_PHYSICS_ENGINES[0].id;
  return CAR_PHYSICS_ENGINES[(idx + 1) % CAR_PHYSICS_ENGINES.length].id;
}
