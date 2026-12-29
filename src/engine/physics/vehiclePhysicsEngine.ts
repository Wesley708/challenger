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
    'launchWheelspinScale',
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
  rapier: [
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
    'topSpeedScale',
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
  // Cannon-es exclusive native parameters (isolated from all other engines)
  cannonRestLengthScale: number;
  cannonMaxSuspForceScale: number;
  cannonSlidingSpeedScale: number;
  cannonLinearDampingScale: number;
  cannonAngularDampingScale: number;
  cannonSolverIterations: number;
  cannonAsphaltFrictionScale: number;
  cannonOffroadFrictionScale: number;
  cannonDriveBiasOffset: number;
  cannonBrakeBiasFront: number;
  cannonAeroDragScale: number;
  cannonDownforceScale: number;
  cannonFrontGripScale: number;
  cannonRearGripScale: number;
  cannonAntiRollFrontScale: number;
  cannonAntiRollRearScale: number;
  // Havok + Arcade exclusive native parameters (isolated from all other engines)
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
  // Rapier 3D exclusive native parameters (isolated from all other engines)
  rapierRestLengthScale: number;
  rapierMaxSuspForceScale: number;
  rapierFrontGripScale: number;
  rapierRearGripScale: number;
  rapierFrontSideStiffScale: number;
  rapierRearSideStiffScale: number;
  rapierAntiRollFrontScale: number;
  rapierAntiRollRearScale: number;
  rapierDriveBiasOffset: number;
  rapierBrakeBiasFront: number;
  rapierAeroDragScale: number;
  rapierDownforceScale: number;
  rapierLinearDampingScale: number;
  rapierAngularDampingScale: number;
  rapierSolverIterations: number;
  rapierPgsIterations: number;
  // Ammo.js (Bullet WASM) exclusive native parameters (isolated from all other engines)
  ammoRestLengthScale: number;
  ammoMaxSuspForceScale: number;
  ammoBumpStopScale: number;
  ammoFrontGripScale: number;
  ammoRearGripScale: number;
  ammoAntiRollFrontScale: number;
  ammoAntiRollRearScale: number;
  ammoChassisDampScale: number;
  ammoDriveBiasOffset: number;
  ammoBrakeBiasFront: number;
  ammoEbdScale: number;
  ammoAbsStrengthScale: number;
  ammoEngineBrakingScale: number;
  ammoAeroDragScale: number;
  ammoDownforceScale: number;
  ammoCurbRumbleScale: number;
  ammoOffroadDragScale: number;
  ammoLinearDampingScale: number;
  ammoAngularDampingScale: number;
  ammoSolverIterations: number;
  // Jolt Physics (WASM) exclusive native parameters (isolated from all other engines)
  joltRideHeightScale: number;
  joltFrontGripScale: number;
  joltRearGripScale: number;
  joltLongGripScale: number;
  joltDriveBiasOffset: number;
  joltBrakeBiasFront: number;
  joltEngineInertiaScale: number;
  joltEngineDampingScale: number;
  joltShiftTimeScale: number;
  joltShiftUpRpmScale: number;
  joltShiftDownRpmScale: number;
  joltTcsStrengthScale: number;
  joltAeroDragScale: number;
  joltDownforceScale: number;
  joltLinearDampingScale: number;
  joltAngularDampingScale: number;
  joltVelocitySteps: number;
  joltPositionSteps: number;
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
  cannonRestLengthScale: 1.0,
  cannonMaxSuspForceScale: 1.0,
  cannonSlidingSpeedScale: 1.0,
  cannonLinearDampingScale: 1.0,
  cannonAngularDampingScale: 1.0,
  cannonSolverIterations: 10,
  cannonAsphaltFrictionScale: 1.0,
  cannonOffroadFrictionScale: 1.0,
  cannonDriveBiasOffset: 0.0,
  cannonBrakeBiasFront: 0.73,
  cannonAeroDragScale: 1.0,
  cannonDownforceScale: 1.0,
  cannonFrontGripScale: 1.0,
  cannonRearGripScale: 1.0,
  cannonAntiRollFrontScale: 1.0,
  cannonAntiRollRearScale: 1.0,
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
  rapierRestLengthScale: 1.0,
  rapierMaxSuspForceScale: 1.0,
  rapierFrontGripScale: 1.0,
  rapierRearGripScale: 1.0,
  rapierFrontSideStiffScale: 1.0,
  rapierRearSideStiffScale: 1.0,
  rapierAntiRollFrontScale: 1.0,
  rapierAntiRollRearScale: 1.0,
  rapierDriveBiasOffset: 0.0,
  rapierBrakeBiasFront: 0.74,
  rapierAeroDragScale: 1.0,
  rapierDownforceScale: 1.0,
  rapierLinearDampingScale: 1.0,
  rapierAngularDampingScale: 1.0,
  rapierSolverIterations: 4,
  rapierPgsIterations: 1,
  ammoRestLengthScale: 1.0,
  ammoMaxSuspForceScale: 1.0,
  ammoBumpStopScale: 1.0,
  ammoFrontGripScale: 1.0,
  ammoRearGripScale: 1.0,
  ammoAntiRollFrontScale: 1.0,
  ammoAntiRollRearScale: 1.0,
  ammoChassisDampScale: 1.0,
  ammoDriveBiasOffset: 0.0,
  ammoBrakeBiasFront: 0.85,
  ammoEbdScale: 1.0,
  ammoAbsStrengthScale: 1.0,
  ammoEngineBrakingScale: 1.0,
  ammoAeroDragScale: 1.0,
  ammoDownforceScale: 1.0,
  ammoCurbRumbleScale: 1.0,
  ammoOffroadDragScale: 1.0,
  ammoLinearDampingScale: 1.0,
  ammoAngularDampingScale: 1.0,
  ammoSolverIterations: 10,
  joltRideHeightScale: 1.0,
  joltFrontGripScale: 1.0,
  joltRearGripScale: 1.0,
  joltLongGripScale: 1.0,
  joltDriveBiasOffset: 0.0,
  joltBrakeBiasFront: 0.67,
  joltEngineInertiaScale: 1.0,
  joltEngineDampingScale: 1.0,
  joltShiftTimeScale: 1.0,
  joltShiftUpRpmScale: 1.0,
  joltShiftDownRpmScale: 1.0,
  joltTcsStrengthScale: 1.0,
  joltAeroDragScale: 1.0,
  joltDownforceScale: 1.0,
  joltLinearDampingScale: 1.0,
  joltAngularDampingScale: 1.0,
  joltVelocitySteps: 10,
  joltPositionSteps: 2,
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
  cannonRestLengthScale: [0.65, 1.5],
  cannonMaxSuspForceScale: [0.5, 2.0],
  cannonSlidingSpeedScale: [0.2, 2.0],
  cannonLinearDampingScale: [0.0, 4.0],
  cannonAngularDampingScale: [0.2, 2.5],
  cannonSolverIterations: [4, 24],
  cannonAsphaltFrictionScale: [0.3, 2.0],
  cannonOffroadFrictionScale: [0.3, 2.0],
  cannonDriveBiasOffset: [-0.35, 0.35],
  cannonBrakeBiasFront: [0.35, 0.9],
  cannonAeroDragScale: [0.5, 1.8],
  cannonDownforceScale: [0.4, 2.0],
  cannonFrontGripScale: [0.7, 1.3],
  cannonRearGripScale: [0.7, 1.3],
  cannonAntiRollFrontScale: [0.0, 2.0],
  cannonAntiRollRearScale: [0.0, 2.0],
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
  rapierRestLengthScale: [0.65, 1.5],
  rapierMaxSuspForceScale: [0.5, 2.0],
  rapierFrontGripScale: [0.7, 1.3],
  rapierRearGripScale: [0.7, 1.3],
  rapierFrontSideStiffScale: [0.6, 1.5],
  rapierRearSideStiffScale: [0.6, 1.5],
  rapierAntiRollFrontScale: [0.0, 2.0],
  rapierAntiRollRearScale: [0.0, 2.0],
  rapierDriveBiasOffset: [-0.35, 0.35],
  rapierBrakeBiasFront: [0.35, 0.9],
  rapierAeroDragScale: [0.5, 1.8],
  rapierDownforceScale: [0.4, 2.0],
  rapierLinearDampingScale: [0.0, 4.0],
  rapierAngularDampingScale: [0.2, 2.5],
  rapierSolverIterations: [2, 16],
  rapierPgsIterations: [1, 8],
  ammoRestLengthScale: [0.65, 1.5],
  ammoMaxSuspForceScale: [0.5, 2.0],
  ammoBumpStopScale: [0.0, 2.5],
  ammoFrontGripScale: [0.7, 1.3],
  ammoRearGripScale: [0.7, 1.3],
  ammoAntiRollFrontScale: [0.0, 2.0],
  ammoAntiRollRearScale: [0.0, 2.0],
  ammoChassisDampScale: [0.3, 2.2],
  ammoDriveBiasOffset: [-0.35, 0.35],
  ammoBrakeBiasFront: [0.45, 0.95],
  ammoEbdScale: [0.0, 2.0],
  ammoAbsStrengthScale: [0.0, 2.0],
  ammoEngineBrakingScale: [0.0, 2.5],
  ammoAeroDragScale: [0.5, 1.8],
  ammoDownforceScale: [0.4, 2.0],
  ammoCurbRumbleScale: [0.0, 2.5],
  ammoOffroadDragScale: [0.2, 2.5],
  ammoLinearDampingScale: [0.0, 4.0],
  ammoAngularDampingScale: [0.2, 2.5],
  ammoSolverIterations: [4, 24],
  joltRideHeightScale: [0.7, 1.4],
  joltFrontGripScale: [0.7, 1.3],
  joltRearGripScale: [0.7, 1.3],
  joltLongGripScale: [0.6, 1.5],
  joltDriveBiasOffset: [-0.35, 0.35],
  joltBrakeBiasFront: [0.4, 0.9],
  joltEngineInertiaScale: [0.4, 2.2],
  joltEngineDampingScale: [0.3, 2.5],
  joltShiftTimeScale: [0.3, 2.5],
  joltShiftUpRpmScale: [0.75, 1.15],
  joltShiftDownRpmScale: [0.7, 1.25],
  joltTcsStrengthScale: [0.0, 2.0],
  joltAeroDragScale: [0.5, 1.8],
  joltDownforceScale: [0.4, 2.0],
  joltLinearDampingScale: [0.0, 4.0],
  joltAngularDampingScale: [0.2, 2.5],
  joltVelocitySteps: [4, 24],
  joltPositionSteps: [1, 8],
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
  jolt: [
    {
      key: 'joltRideHeightScale',
      label: 'Altura da Suspensão (mSuspensionMaxLength)',
      hint: 'Ajusta o comprimento máximo real da mola no WheeledVehicleController do Jolt, subindo ou baixando o carro.',
      min: 0.7,
      max: 1.4,
      step: 0.05,
    },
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
      key: 'maxPitchRollScale',
      label: 'Limite de Inclinação (Pitch/Roll)',
      hint: 'Ângulo máximo que o chassi pode inclinar (rolagem e mergulho) no solver de restrição do Jolt.',
      min: 0.5,
      max: 1.8,
      step: 0.05,
    },
    {
      key: 'joltFrontGripScale',
      label: 'Aderência Lateral Dianteira',
      hint: 'Multiplica a aderência lateral das rodas dianteiras no callback GetCombinedFriction do Jolt.',
      min: 0.7,
      max: 1.3,
      step: 0.02,
    },
    {
      key: 'joltRearGripScale',
      label: 'Aderência Lateral Traseira',
      hint: 'Multiplica a aderência lateral das rodas traseiras no callback GetCombinedFriction do Jolt.',
      min: 0.7,
      max: 1.3,
      step: 0.02,
    },
    {
      key: 'joltLongGripScale',
      label: 'Aderência Longitudinal (Aceleração/Freio)',
      hint: 'Multiplica o atrito longitudinal dos pneus no callback nativo do Jolt.',
      min: 0.6,
      max: 1.5,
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
      key: 'joltDriveBiasOffset',
      label: 'Balanço de Tração (Traseira ↔ Dianteira)',
      hint: 'Ajusta mEngineTorqueRatio entre os diferenciais dianteiro e traseiro do Jolt em tempo real.',
      min: -0.35,
      max: 0.35,
      step: 0.05,
      format: (v) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}%`,
    },
    {
      key: 'joltBrakeBiasFront',
      label: 'Balanço de Freio Dianteiro',
      hint: 'Fração do torque total de frenagem aplicada nas rodas dianteiras no Jolt.',
      min: 0.4,
      max: 0.9,
      step: 0.01,
      format: (v) => `${Math.round(v * 100)}%`,
    },
    {
      key: 'joltEngineInertiaScale',
      label: 'Inércia do Motor (mInertia)',
      hint: 'Menor faz o motor subir e cair de giro mais rápido; maior deixa a entrega de potência mais pesada.',
      min: 0.4,
      max: 2.2,
      step: 0.05,
    },
    {
      key: 'joltEngineDampingScale',
      label: 'Freio-Motor Interno (mAngularDamping)',
      hint: 'Controla o amortecimento rotacional real do motor do Jolt ao tirar o pé do acelerador.',
      min: 0.3,
      max: 2.5,
      step: 0.05,
    },
    {
      key: 'joltShiftTimeScale',
      label: 'Tempo de Troca de Marcha',
      hint: 'Multiplica mSwitchTime e mClutchReleaseTime da transmissão do Jolt.',
      min: 0.3,
      max: 2.5,
      step: 0.05,
    },
    {
      key: 'joltShiftUpRpmScale',
      label: 'RPM de Troca para Cima (Shift Up)',
      hint: 'Ajusta mShiftUpRPM na transmissão automática do Jolt.',
      min: 0.75,
      max: 1.15,
      step: 0.02,
      format: (v) => `${Math.round(v * 100)}%`,
    },
    {
      key: 'joltShiftDownRpmScale',
      label: 'RPM de Redução (Shift Down)',
      hint: 'Ajusta mShiftDownRPM na transmissão automática do Jolt.',
      min: 0.7,
      max: 1.25,
      step: 0.02,
      format: (v) => `${Math.round(v * 100)}%`,
    },
    {
      key: 'joltTcsStrengthScale',
      label: 'Intensidade do Controle de Tração (TCS)',
      hint: 'Força com que o TCS do Jolt corta acelerador ao detectar patinagem das rodas.',
      min: 0.0,
      max: 2.0,
      step: 0.05,
    },
    {
      key: 'joltAeroDragScale',
      label: 'Arrasto Aerodinâmico (Cd)',
      hint: 'Resistência do ar aplicada diretamente ao corpo rígido do Jolt em alta velocidade.',
      min: 0.5,
      max: 1.8,
      step: 0.05,
    },
    {
      key: 'joltDownforceScale',
      label: 'Downforce (Aderência Aero)',
      hint: 'Força descendente aplicada ao chassi no Jolt empurrando os pneus contra a pista.',
      min: 0.4,
      max: 2.0,
      step: 0.05,
    },
    {
      key: 'joltLinearDampingScale',
      label: 'Amortecimento Linear (MotionProperties)',
      hint: 'Controla SetLinearDamping real do corpo rígido do Jolt.',
      min: 0.0,
      max: 4.0,
      step: 0.1,
    },
    {
      key: 'joltAngularDampingScale',
      label: 'Amortecimento Angular (MotionProperties)',
      hint: 'Controla SetAngularDamping real do corpo rígido do Jolt.',
      min: 0.2,
      max: 2.5,
      step: 0.05,
    },
    {
      key: 'joltVelocitySteps',
      label: 'Passos de Velocidade (Solver Jolt)',
      hint: 'Define PhysicsSettings.mNumVelocitySteps no solver nativo do Jolt.',
      min: 4,
      max: 24,
      step: 1,
      format: (v) => `${Math.round(v)} it.`,
    },
    {
      key: 'joltPositionSteps',
      label: 'Passos de Posição (Solver Jolt)',
      hint: 'Define PhysicsSettings.mNumPositionSteps no solver nativo do Jolt.',
      min: 1,
      max: 8,
      step: 1,
      format: (v) => `${Math.round(v)} it.`,
    },
  ],
  rapier: [
    {
      key: 'rapierRestLengthScale',
      label: 'Altura da Suspensão (restLength)',
      hint: 'Comprimento de repouso real das molas no DynamicRayCastVehicleController do Rapier. Alterar sobe ou baixa o chassi.',
      min: 0.65,
      max: 1.5,
      step: 0.05,
    },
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
      key: 'maxTravelScale',
      label: 'Curso Máximo da Suspensão',
      hint: 'Distância vertical máxima que cada roda pode subir ou descer antes de atingir o batente no Rapier.',
      min: 0.6,
      max: 1.6,
      step: 0.05,
    },
    {
      key: 'rapierMaxSuspForceScale',
      label: 'Força Máxima da Mola (maxSuspensionForce)',
      hint: 'Teto real de força vertical aplicado por cada roda no solver Rust/WASM do Rapier.',
      min: 0.5,
      max: 2.0,
      step: 0.05,
    },
    {
      key: 'frictionSlipScale',
      label: 'Atrito Geral do Pneu (frictionSlip)',
      hint: 'Limite geral de aderência antes de escorregar no controlador raycast do Rapier (Rust WASM).',
      min: 0.6,
      max: 1.5,
      step: 0.05,
    },
    {
      key: 'rapierFrontGripScale',
      label: 'Aderência Dianteira (frictionSlip)',
      hint: 'Ajusta apenas o frictionSlip das rodas dianteiras no Rapier.',
      min: 0.7,
      max: 1.3,
      step: 0.02,
    },
    {
      key: 'rapierRearGripScale',
      label: 'Aderência Traseira (frictionSlip)',
      hint: 'Ajusta apenas o frictionSlip das rodas traseiras no Rapier.',
      min: 0.7,
      max: 1.3,
      step: 0.02,
    },
    {
      key: 'sideFrictionScale',
      label: 'Rigidez Lateral Geral (sideFriction)',
      hint: 'Força lateral base aplicada pelo Rapier para segurar o carro no trilho durante curvas rápidas.',
      min: 0.6,
      max: 1.5,
      step: 0.05,
    },
    {
      key: 'rapierFrontSideStiffScale',
      label: 'Rigidez Lateral Dianteira',
      hint: 'Ajusta apenas sideFrictionStiffness das rodas dianteiras para afinar a entrada de curva.',
      min: 0.6,
      max: 1.5,
      step: 0.05,
    },
    {
      key: 'rapierRearSideStiffScale',
      label: 'Rigidez Lateral Traseira',
      hint: 'Ajusta apenas sideFrictionStiffness das rodas traseiras para segurar ou soltar a traseira.',
      min: 0.6,
      max: 1.5,
      step: 0.05,
    },
    {
      key: 'rapierAntiRollFrontScale',
      label: 'Barra Estabilizadora Dianteira (ARB)',
      hint: 'Torque físico estabilizador aplicado entre as rodas dianteiras no corpo rígido do Rapier.',
      min: 0.0,
      max: 2.0,
      step: 0.05,
    },
    {
      key: 'rapierAntiRollRearScale',
      label: 'Barra Estabilizadora Traseira (ARB)',
      hint: 'Torque físico estabilizador aplicado entre as rodas traseiras no corpo rígido do Rapier.',
      min: 0.0,
      max: 2.0,
      step: 0.05,
    },
    {
      key: 'rapierDriveBiasOffset',
      label: 'Balanço de Tração (Traseira ↔ Dianteira)',
      hint: 'Desloca a distribuição de torque do motor no Rapier: negativo manda mais para trás, positivo para frente.',
      min: -0.35,
      max: 0.35,
      step: 0.05,
      format: (v) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}%`,
    },
    {
      key: 'rapierBrakeBiasFront',
      label: 'Balanço de Freio Dianteiro',
      hint: 'Fração do impulso total de frenagem aplicada nas rodas dianteiras; o restante vai para as traseiras.',
      min: 0.35,
      max: 0.9,
      step: 0.01,
      format: (v) => `${Math.round(v * 100)}%`,
    },
    {
      key: 'rapierAeroDragScale',
      label: 'Arrasto Aerodinâmico (Cd)',
      hint: 'Resistência do ar aplicada diretamente ao RigidBody do Rapier em alta velocidade.',
      min: 0.5,
      max: 1.8,
      step: 0.05,
    },
    {
      key: 'rapierDownforceScale',
      label: 'Downforce (Aderência Aero)',
      hint: 'Força descendente aplicada ao chassi no Rapier empurrando os pneus contra a pista.',
      min: 0.4,
      max: 2.0,
      step: 0.05,
    },
    {
      key: 'rapierLinearDampingScale',
      label: 'Amortecimento Linear (RigidBody)',
      hint: 'Controla setLinearDamping real do chassi no Rapier para desaceleração natural.',
      min: 0.0,
      max: 4.0,
      step: 0.1,
    },
    {
      key: 'rapierAngularDampingScale',
      label: 'Amortecimento Angular (RigidBody)',
      hint: 'Controla setAngularDamping real do chassi no Rapier, estabilizando giros, rolagem e mergulho.',
      min: 0.2,
      max: 2.5,
      step: 0.05,
    },
    {
      key: 'rapierSolverIterations',
      label: 'Iterações do Solver (Rapier)',
      hint: 'Define world.integrationParameters.numSolverIterations no solver Rust/WASM.',
      min: 2,
      max: 16,
      step: 1,
      format: (v) => `${Math.round(v)} it.`,
    },
    {
      key: 'rapierPgsIterations',
      label: 'Iterações PGS Internas (Rapier)',
      hint: 'Define world.integrationParameters.numInternalPgsIterations para maior rigidez de contato.',
      min: 1,
      max: 8,
      step: 1,
      format: (v) => `${Math.round(v)} it.`,
    },
  ],
  ammo: [
    {
      key: 'ammoRestLengthScale',
      label: 'Altura da Suspensão (restLength)',
      hint: 'Comprimento de repouso real das molas (m_suspensionRestLength1) no Bullet. Alterar sobe ou baixa a carroceria.',
      min: 0.65,
      max: 1.5,
      step: 0.05,
    },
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
      key: 'maxTravelScale',
      label: 'Curso da Suspensão (maxTravel)',
      hint: 'Amplitude vertical máxima de trabalho de cada roda antes de bater no fim de curso no Bullet.',
      min: 0.6,
      max: 1.6,
      step: 0.05,
    },
    {
      key: 'ammoMaxSuspForceScale',
      label: 'Força Máxima da Mola (maxSuspensionForce)',
      hint: 'Limite real de força vertical aplicado por cada roda no solver btRaycastVehicle do Bullet.',
      min: 0.5,
      max: 2.0,
      step: 0.05,
    },
    {
      key: 'ammoBumpStopScale',
      label: 'Progressão do Batente (Bump Stop)',
      hint: 'Intensidade com que a mola endurece no final do curso ao passar em zebras e ressaltos.',
      min: 0.0,
      max: 2.5,
      step: 0.05,
    },
    {
      key: 'frictionSlipScale',
      label: 'Atrito Geral do Pneu (m_frictionSlip)',
      hint: 'Coeficiente de aderência base aplicado em todas as rodas no solver btRaycastVehicle do Bullet.',
      min: 0.6,
      max: 1.5,
      step: 0.05,
    },
    {
      key: 'ammoFrontGripScale',
      label: 'Aderência Dianteira (m_frictionSlip)',
      hint: 'Ajusta apenas o m_frictionSlip das rodas dianteiras no Bullet.',
      min: 0.7,
      max: 1.3,
      step: 0.02,
    },
    {
      key: 'ammoRearGripScale',
      label: 'Aderência Traseira (m_frictionSlip)',
      hint: 'Ajusta apenas o m_frictionSlip das rodas traseiras no Bullet.',
      min: 0.7,
      max: 1.3,
      step: 0.02,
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
      key: 'ammoAntiRollFrontScale',
      label: 'Barra Estabilizadora Dianteira (ARB)',
      hint: 'Força física real aplicada entre as rodas dianteiras para conter inclinação nas curvas no Bullet.',
      min: 0.0,
      max: 2.0,
      step: 0.05,
    },
    {
      key: 'ammoAntiRollRearScale',
      label: 'Barra Estabilizadora Traseira (ARB)',
      hint: 'Força física real aplicada entre as rodas traseiras para estabilizar ou ajudar a rotacionar o carro.',
      min: 0.0,
      max: 2.0,
      step: 0.05,
    },
    {
      key: 'ammoChassisDampScale',
      label: 'Amortecimento de Roll/Pitch do Chassi',
      hint: 'Controla o torque amortecedor contra oscilação angular em chicanes e ressaltos no Bullet.',
      min: 0.3,
      max: 2.2,
      step: 0.05,
    },
    {
      key: 'ammoDriveBiasOffset',
      label: 'Balanço de Tração (Traseira ↔ Dianteira)',
      hint: 'Desloca a distribuição de torque entre os eixos no Bullet: negativo manda mais para trás, positivo para frente.',
      min: -0.35,
      max: 0.35,
      step: 0.05,
      format: (v) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}%`,
    },
    {
      key: 'ammoBrakeBiasFront',
      label: 'Balanço de Freio Dianteiro',
      hint: 'Fração do impulso total de frenagem aplicada nas rodas dianteiras; o restante vai para as traseiras.',
      min: 0.45,
      max: 0.95,
      step: 0.01,
      format: (v) => `${Math.round(v * 100)}%`,
    },
    {
      key: 'ammoEbdScale',
      label: 'Intensidade do EBD (Freio Dinâmico)',
      hint: 'Força com que o sistema eletrônico reduz o freio traseiro em frenagens fortes para evitar travamento.',
      min: 0.0,
      max: 2.0,
      step: 0.05,
    },
    {
      key: 'ammoAbsStrengthScale',
      label: 'Modulação do ABS (por Eixo)',
      hint: 'Força de alívio do ABS quando os pneus começam a travar durante freadas fortes no Bullet.',
      min: 0.0,
      max: 2.0,
      step: 0.05,
    },
    {
      key: 'ammoEngineBrakingScale',
      label: 'Freio-Motor ao Tirar o Pé',
      hint: 'Resistência natural de desaceleração do motor proporcional à marcha e rotação atual.',
      min: 0.0,
      max: 2.5,
      step: 0.05,
    },
    {
      key: 'ammoAeroDragScale',
      label: 'Arrasto Aerodinâmico (Cd)',
      hint: 'Resistência do ar aplicada diretamente ao corpo rígido Bullet em alta velocidade.',
      min: 0.5,
      max: 1.8,
      step: 0.05,
    },
    {
      key: 'ammoDownforceScale',
      label: 'Downforce (Aderência Aero)',
      hint: 'Força descendente aplicada ao chassi no Bullet pressionando os pneus contra a pista.',
      min: 0.4,
      max: 2.0,
      step: 0.05,
    },
    {
      key: 'ammoCurbRumbleScale',
      label: 'Vibração de Zebra (Curb Rumble)',
      hint: 'Intensidade dos impulsos verticais e deslocamento de roda ao passar pelas zebras.',
      min: 0.0,
      max: 2.5,
      step: 0.05,
    },
    {
      key: 'ammoOffroadDragScale',
      label: 'Arrasto Fora da Pista',
      hint: 'Resistência adicional de rolagem ao sair para grama ou brita no Bullet.',
      min: 0.2,
      max: 2.5,
      step: 0.05,
    },
    {
      key: 'ammoLinearDampingScale',
      label: 'Amortecimento Linear (btRigidBody)',
      hint: 'Controla setDamping linear real do corpo rígido Bullet.',
      min: 0.0,
      max: 4.0,
      step: 0.1,
    },
    {
      key: 'ammoAngularDampingScale',
      label: 'Amortecimento Angular (btRigidBody)',
      hint: 'Controla setDamping angular real do corpo rígido Bullet.',
      min: 0.2,
      max: 2.5,
      step: 0.05,
    },
    {
      key: 'ammoSolverIterations',
      label: 'Iterações do Solver (Bullet)',
      hint: 'Define world.getSolverInfo().set_m_numIterations no solver sequencial de impulsos do Bullet.',
      min: 4,
      max: 24,
      step: 1,
      format: (v) => `${Math.round(v)} it.`,
    },
  ],
  cannon: [
    {
      key: 'cannonRestLengthScale',
      label: 'Altura da Suspensão (restLength)',
      hint: 'Comprimento de repouso da mola no RaycastVehicle do Cannon-es. Alterar sobe ou baixa a carroceria.',
      min: 0.65,
      max: 1.5,
      step: 0.05,
    },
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
      key: 'maxTravelScale',
      label: 'Curso da Suspensão (maxSuspensionTravel)',
      hint: 'Distância vertical máxima que cada roda percorre no solver do Cannon-es.',
      min: 0.6,
      max: 1.6,
      step: 0.05,
    },
    {
      key: 'cannonMaxSuspForceScale',
      label: 'Força Máxima da Mola (maxSuspensionForce)',
      hint: 'Limite máximo de força vertical que cada mola do Cannon-es pode aplicar antes de saturar.',
      min: 0.5,
      max: 2.0,
      step: 0.05,
    },
    {
      key: 'frictionSlipScale',
      label: 'Atrito Geral do Pneu (frictionSlip)',
      hint: 'Aderência máxima base de cada roda antes de escorregar no RaycastVehicle do Cannon-es.',
      min: 0.6,
      max: 1.5,
      step: 0.05,
    },
    {
      key: 'cannonFrontGripScale',
      label: 'Aderência Lateral Dianteira',
      hint: 'Ajusta apenas o frictionSlip das rodas dianteiras no Cannon-es.',
      min: 0.7,
      max: 1.3,
      step: 0.02,
    },
    {
      key: 'cannonRearGripScale',
      label: 'Aderência Lateral Traseira',
      hint: 'Ajusta apenas o frictionSlip das rodas traseiras no Cannon-es.',
      min: 0.7,
      max: 1.3,
      step: 0.02,
    },
    {
      key: 'cannonSlidingSpeedScale',
      label: 'Rotação no Deslizamento',
      hint: 'Multiplica customSlidingRotationalSpeed nas rodas quando derrapando no Cannon-es.',
      min: 0.2,
      max: 2.0,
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
      key: 'cannonAntiRollFrontScale',
      label: 'Barra Estabilizadora Dianteira (ARB)',
      hint: 'Força física da barra estabilizadora entre as rodas dianteiras no corpo rígido do Cannon-es.',
      min: 0.0,
      max: 2.0,
      step: 0.05,
    },
    {
      key: 'cannonAntiRollRearScale',
      label: 'Barra Estabilizadora Traseira (ARB)',
      hint: 'Força física da barra estabilizadora entre as rodas traseiras no corpo rígido do Cannon-es.',
      min: 0.0,
      max: 2.0,
      step: 0.05,
    },
    {
      key: 'cannonDriveBiasOffset',
      label: 'Balanço de Tração (Traseira ↔ Dianteira)',
      hint: 'Desloca a distribuição de torque do carro: negativo manda mais para trás, positivo para frente.',
      min: -0.35,
      max: 0.35,
      step: 0.05,
      format: (v) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}%`,
    },
    {
      key: 'cannonBrakeBiasFront',
      label: 'Balanço de Freio Dianteiro',
      hint: 'Porcentagem da força de frenagem aplicada nas rodas da frente; o restante vai para as de trás.',
      min: 0.35,
      max: 0.9,
      step: 0.01,
    },
    {
      key: 'cannonAeroDragScale',
      label: 'Arrasto Aerodinâmico (Cd)',
      hint: 'Resistência do ar aplicada diretamente ao corpo rígido do Cannon-es em alta velocidade.',
      min: 0.5,
      max: 1.8,
      step: 0.05,
    },
    {
      key: 'cannonDownforceScale',
      label: 'Downforce (Aderência Aero)',
      hint: 'Força descendente aplicada pelo Cannon-es empurrando o chassi contra a pista.',
      min: 0.4,
      max: 2.0,
      step: 0.05,
    },
    {
      key: 'cannonLinearDampingScale',
      label: 'Amortecimento Linear do Chassi',
      hint: 'Controla carBody.linearDamping no Cannon-es para desaceleração natural por arrasto interno.',
      min: 0.0,
      max: 4.0,
      step: 0.1,
    },
    {
      key: 'cannonAngularDampingScale',
      label: 'Amortecimento Angular do Chassi',
      hint: 'Controla carBody.angularDamping no Cannon-es, estabilizando giros, rolagem e mergulho.',
      min: 0.2,
      max: 2.5,
      step: 0.05,
    },
    {
      key: 'cannonAsphaltFrictionScale',
      label: 'ContactMaterial · Fricção Asfalto',
      hint: 'Coeficiente de atrito do material de contato do chassi no asfalto no CANNON.World.',
      min: 0.3,
      max: 2.0,
      step: 0.05,
    },
    {
      key: 'cannonOffroadFrictionScale',
      label: 'ContactMaterial · Fricção Fora da Pista',
      hint: 'Coeficiente de atrito do material de contato do chassi na grama e cascalho no CANNON.World.',
      min: 0.3,
      max: 2.0,
      step: 0.05,
    },
    {
      key: 'cannonSolverIterations',
      label: 'Iterações do Solver (GSSolver)',
      hint: 'Precisão numérica do solver de restrições do Cannon-es. Mais iterações aumentam a rigidez.',
      min: 4,
      max: 24,
      step: 1,
      format: (v) => `${Math.round(v)} it.`,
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
