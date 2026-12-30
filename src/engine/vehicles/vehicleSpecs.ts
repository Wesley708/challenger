import { PBRMaterial, Quaternion, TransformNode, Vector3 } from '@babylonjs/core';
import { getAssetUrl } from '../../utils/assets';

const _yawTmpFwd = new Vector3();

export function extractYawFromQuat(q: Quaternion): number {
  _yawTmpFwd.set(0, 0, 1).rotateByQuaternionToRef(q, _yawTmpFwd);
  return Math.atan2(_yawTmpFwd.x, _yawTmpFwd.z);
}

export interface CarRig {
  root: TransformNode;
  bodyShell: TransformNode | null;
  doorFL: TransformNode | null;
  doorFR: TransformNode | null;
  steerFL: TransformNode | null;
  steerFR: TransformNode | null;
  wheelFL: TransformNode | null;
  wheelFR: TransformNode | null;
  wheelRL: TransformNode | null;
  wheelRR: TransformNode | null;
  suspFL: TransformNode | null;
  suspFR: TransformNode | null;
  suspRL: TransformNode | null;
  suspRR: TransformNode | null;
  headlightMat: PBRMaterial | null;
  taillightMat: PBRMaterial | null;
  markerMat: PBRMaterial | null;
  rearMarkerMat: PBRMaterial | null;
  baseHeights: {
    suspFL: number;
    suspFR: number;
    suspRL: number;
    suspRR: number;
    bodyY: number;
  };
}

export type SteeringControlMode = 'slider' | 'wheel' | 'arrows' | 'gyro';
export type TransmissionMode = 'auto' | 'manual';
export type DriveMode = 'normal' | 'sport' | 'drift';

export interface CarControlFlags {
  doorsOpen: boolean;
  headlightsOn: boolean;
  hazardsOn: boolean;
  transmissionMode: TransmissionMode;
  driveMode: DriveMode;
}

export interface CarHandlingTuning {
  steerAngleScale: number;
  steerSpeedScale: number;
  highSpeedSteerAuthority: number;
  steerLinearity: number;
  counterSteerAssist: number;
  lateralGripScale: number;
  driftSlideScale: number;
  maxDriftAngleScale: number;
  stabilityControl: number;
  handbrakePowerScale: number;
  offRoadGripScale: number;
  engineTorqueScale: number;
  topSpeedScale: number;
  launchWheelspinScale: number;
  brakeForceScale: number;
  trailBrakeTurnIn: number;
  suspensionStiffnessScale: number;
  weightTransferScale: number;
}

export const DEFAULT_HANDLING_TUNING: CarHandlingTuning = {
  steerAngleScale: 1.0,
  // NFSU2-like responsiveness: quick steering rack with a touch more authority at speed.
  steerSpeedScale: 1.05,
  highSpeedSteerAuthority: 1.05,
  steerLinearity: 0.48,
  counterSteerAssist: 1.25,
  lateralGripScale: 1.35,
  // Drift mode slides easily out of the box; handbrake drifts stay controllable.
  driftSlideScale: 1.0,
  maxDriftAngleScale: 0.85,
  stabilityControl: 1.3,
  handbrakePowerScale: 1.0,
  offRoadGripScale: 1.15,
  engineTorqueScale: 1.0,
  topSpeedScale: 0.95,
  launchWheelspinScale: 0.3,
  brakeForceScale: 1.15,
  trailBrakeTurnIn: 0.9,
  suspensionStiffnessScale: 0.9,
  weightTransferScale: 0.82,
};

function clampTuningVal(val: unknown, fallback: number, min: number, max: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return val < min ? min : val > max ? max : val;
}

export function normalizeHandlingTuning(
  raw?: Partial<CarHandlingTuning> | null,
): CarHandlingTuning {
  const src = raw ?? {};
  return {
    steerAngleScale: clampTuningVal(src.steerAngleScale, DEFAULT_HANDLING_TUNING.steerAngleScale, 0.6, 1.45),
    steerSpeedScale: clampTuningVal(src.steerSpeedScale, DEFAULT_HANDLING_TUNING.steerSpeedScale, 0.5, 1.8),
    highSpeedSteerAuthority: clampTuningVal(src.highSpeedSteerAuthority, DEFAULT_HANDLING_TUNING.highSpeedSteerAuthority, 0.4, 1.5),
    steerLinearity: clampTuningVal(src.steerLinearity, DEFAULT_HANDLING_TUNING.steerLinearity, 0.1, 1.0),
    counterSteerAssist: clampTuningVal(src.counterSteerAssist, DEFAULT_HANDLING_TUNING.counterSteerAssist, 0.0, 1.5),
    lateralGripScale: clampTuningVal(src.lateralGripScale, DEFAULT_HANDLING_TUNING.lateralGripScale, 0.55, 1.5),
    driftSlideScale: clampTuningVal(src.driftSlideScale, DEFAULT_HANDLING_TUNING.driftSlideScale, 0.2, 1.7),
    maxDriftAngleScale: clampTuningVal(src.maxDriftAngleScale, DEFAULT_HANDLING_TUNING.maxDriftAngleScale, 0.6, 1.8),
    stabilityControl: clampTuningVal(src.stabilityControl, DEFAULT_HANDLING_TUNING.stabilityControl, 0.0, 1.5),
    handbrakePowerScale: clampTuningVal(src.handbrakePowerScale, DEFAULT_HANDLING_TUNING.handbrakePowerScale, 0.5, 1.6),
    offRoadGripScale: clampTuningVal(src.offRoadGripScale, DEFAULT_HANDLING_TUNING.offRoadGripScale, 0.5, 1.3),
    engineTorqueScale: clampTuningVal(src.engineTorqueScale, DEFAULT_HANDLING_TUNING.engineTorqueScale, 0.6, 1.6),
    topSpeedScale: clampTuningVal(src.topSpeedScale, DEFAULT_HANDLING_TUNING.topSpeedScale, 0.7, 1.4),
    launchWheelspinScale: clampTuningVal(src.launchWheelspinScale, DEFAULT_HANDLING_TUNING.launchWheelspinScale, 0.0, 1.6),
    brakeForceScale: clampTuningVal(src.brakeForceScale, DEFAULT_HANDLING_TUNING.brakeForceScale, 0.6, 1.6),
    trailBrakeTurnIn: clampTuningVal(src.trailBrakeTurnIn, DEFAULT_HANDLING_TUNING.trailBrakeTurnIn, 0.0, 1.8),
    suspensionStiffnessScale: clampTuningVal(src.suspensionStiffnessScale, DEFAULT_HANDLING_TUNING.suspensionStiffnessScale, 0.5, 1.8),
    weightTransferScale: clampTuningVal(src.weightTransferScale, DEFAULT_HANDLING_TUNING.weightTransferScale, 0.4, 1.6),
  };
}

export interface CarInputState {
  throttle: number; // 0..1
  brake: number; // 0..1
  steerInput: number; // -1 (right) .. +1 (left)
  handbrake: boolean;
  revBlip: boolean;
  slipstreamDraft?: number;
}

export interface RaceStandingEntry {
  name: string;
  colorHex: string;
  isPlayer: boolean;
  position: number;
  totalProgress: number;
  /**
   * Diferença de tempo aproximada em relação ao jogador, em ms.
   * Positivo = atrás do jogador; negativo = à frente; 0 para o jogador.
   * Só é preenchido quando a corrida termina (snapshot de chegada).
   */
  gapMs?: number;
  /** true quando o carro já completou todas as voltas da corrida. */
  finished?: boolean;
  /** Melhor volta do carro em ms, quando conhecida. */
  bestLapMs?: number;
}

/**
 * Resumo de chegada calculado pelo studioScene quando o jogador cruza a linha.
 * Alimenta a tela de vitória/derrota (margem, largada, volta final, etc.).
 */
export interface RaceFinishSummary {
  /** Posição de largada do jogador (1..N). */
  startPosition: number;
  /** Gap até o vencedor em ms (0 se o jogador venceu). */
  gapToWinnerMs: number;
  /** Margem de vitória sobre o 2º colocado em ms (null se não venceu). */
  victoryMarginMs: number | null;
  /** Quantos carros já cruzaram a linha no momento da chegada. */
  carsFinished: number;
  /** Total de voltas da corrida. */
  totalLaps: number;
  /** Total de carros na corrida. */
  totalRacers: number;
  /** true se o jogador liderou a volta final. */
  ledFinalLap: boolean;
  /** true se a melhor volta do jogador foi a mais rápida entre as voltas registradas. */
  fastestLapOfRace: boolean;
  /** Nome do vencedor da corrida. */
  winnerName: string;
}

export interface RaceNpcDot {
  id: number;
  name: string;
  colorHex: string;
  posX: number;
  posZ: number;
  yawRad: number;
}

export type RacePhase = 'ready' | 'countdown' | 'racing';

export interface CarTelemetry {
  speedKmh: number;
  rpm: number;
  gear: number; // -1 = R, 0 = N, 1..6
  gearLabel: string;
  steerDeg: number;
  pitchDeg: number;
  rollDeg: number;
  suspTravelMm: [number, number, number, number];
  isBraking: boolean;
  throttle: number;
  brake: number;
  posX: number;
  posZ: number;
  yawRad: number;
  impactSpeed: number;
  impactLateralScrape: number;
  lap: number;
  totalLaps: number;
  position: number;
  totalRacers: number;
  lapTimeMs: number;
  bestLapMs: number | null;
  totalRaceMs: number;
  racePhase: RacePhase;
  countdownLights: number;
  raceStarted: boolean;
  raceFinished: boolean;
  isVictory: boolean;
  latAccel: number;
  npcDots: RaceNpcDot[];
  standings: RaceStandingEntry[];
  /** Resumo de chegada (preenchido apenas quando raceFinished). */
  finishSummary?: RaceFinishSummary | null;
  /** True when the Rapier vehicle is flipped upside down or on its roof. */
  isFlipped?: boolean;
  /** True when the Rapier vehicle is tilted far enough to offer instant upright recovery. */
  canRightCar?: boolean;
}

export type CarModelId =
  | 'challenger'
  | 'i30'
  | 'baja_buggy'
  | 'porsche_911'
  | 'urus'
  | 'carro_rally';

export type EngineTorqueProfile =
  | 'v8_muscle'
  | 'turbo_hatch'
  | 'baja_offroad'
  | 'flat6_sport'
  | 'rally_turbo';

export interface VehicleSpec {
  id: CarModelId;
  name: string;
  shortName: string;
  subtitle: string;
  standingsName: string;
  swatchHex: string;
  standingsColor: string;
  glbPath?: string;
  rideHeight: number;
  wheelbase: number;
  trackWidth: number;
  frontHalfTrack: number;
  rearHalfTrack: number;
  frontTireZ: number;
  rearTireZ: number;
  wheelRadius: number;
  frontRadius: number;
  rearRadius: number;
  frontHalfTireW: number;
  rearHalfTireW: number;
  maxSteerDeg: number;
  gearRatios: readonly number[];
  gearMaxSpeeds: readonly number[];
  gearTorque: readonly number[];
  finalDrive: number;
  peakLatAccel: { normal: number; sport: number; drift: number };
  steerRespBoost: number;
  physBoxSize: readonly [number, number, number];
  mass: number;
  yawInertia: number;
  centerOfMassOffset: readonly [number, number, number];
  offRoadRetention: number;
  suspTravelScale: number;
  torqueProfile: EngineTorqueProfile;
  contactShadowSize: readonly [number, number];
  headlightPos: readonly [number, number, number];
  taillightZ: number;
  taillightY: number;
  exhaustTips: ReadonlyArray<readonly [number, number, number]>;
  rearTireSmokeOffsets: ReadonlyArray<readonly [number, number, number]>;
  cameraBaseDistOffset: number;
}

export const CAR_SPECS: Record<CarModelId, VehicleSpec> = {
  challenger: {
    id: 'challenger',
    name: 'Dodge Challenger R/T 426',
    shortName: 'Challenger R/T',
    subtitle: 'V8 426 Hemi · Muscle',
    standingsName: 'Você (R/T)',
    swatchHex: '#b91c1c',
    standingsColor: '#ef4444',
    glbPath: getAssetUrl('models/challenger_rt.glb'),
    rideHeight: 0.16,
    wheelbase: 2.8,
    trackWidth: 1.61,
    frontHalfTrack: 0.965,
    rearHalfTrack: 1.016,
    frontTireZ: 1.42,
    rearTireZ: -1.38,
    wheelRadius: 0.35,
    frontRadius: 0.345,
    rearRadius: 0.355,
    frontHalfTireW: 0.1325,
    rearHalfTireW: 0.1525,
    maxSteerDeg: 44.05,
    gearRatios: [3.36, 2.38, 1.78, 1.38, 1.10, 0.88],
    gearMaxSpeeds: [16.5, 25.0, 34.5, 44.5, 54.5, 64.5],
    gearTorque: [15.8, 12.9, 10.5, 8.6, 7.2, 6.0],
    finalDrive: 3.45,
    peakLatAccel: { normal: 19.69, sport: 21.56, drift: 18.59 },
    steerRespBoost: 1.10,
    physBoxSize: [2.08, 1.15, 4.84],
    mass: 1650,
    yawInertia: 3800,
    centerOfMassOffset: [0, 0.55, 0.08],
    offRoadRetention: 0.0,
    suspTravelScale: 1.0,
    torqueProfile: 'v8_muscle',
    contactShadowSize: [2.78, 5.6],
    headlightPos: [0.58, 0.54, 2.48],
    taillightZ: -2.65,
    taillightY: 0.58,
    // BodyShell-local mouth centres of the quad exhaust (Exhaust_RearDualTips meshes):
    // tube centre y=0.296; outer pair rim z=-2.448, inner pair rim z=-2.468.
    exhaustTips: [
      [-0.562, 0.296, -2.442],
      [-0.458, 0.296, -2.462],
      [0.458, 0.296, -2.462],
      [0.562, 0.296, -2.442],
    ],
    rearTireSmokeOffsets: [
      [-0.92, 0.06, -1.38],
      [0.92, 0.06, -1.38],
    ],
    cameraBaseDistOffset: 0,
  },
  i30: {
    id: 'i30',
    name: 'Hot Hatch i30 N',
    shortName: 'Hot Hatch i30 N',
    subtitle: '2.0T Turbo · Ágil',
    standingsName: 'Você (i30 N)',
    swatchHex: '#1d70b8',
    standingsColor: '#3b82f6',
    glbPath: getAssetUrl('models/i30_hothatch.glb'),
    rideHeight: 0.14,
    wheelbase: 2.65,
    trackWidth: 1.616,
    frontHalfTrack: 0.802,
    rearHalfTrack: 0.816,
    frontTireZ: 1.32,
    rearTireZ: -1.33,
    wheelRadius: 0.335,
    frontRadius: 0.335,
    rearRadius: 0.335,
    frontHalfTireW: 0.1175,
    rearHalfTireW: 0.1175,
    maxSteerDeg: 46.35,
    gearRatios: [3.25, 2.24, 1.56, 1.06],
    gearMaxSpeeds: [18.0, 31.0, 45.5, 61.5],
    gearTorque: [14.5, 11.2, 8.6, 6.6],
    finalDrive: 3.72,
    peakLatAccel: { normal: 22.44, sport: 24.2, drift: 20.46 },
    steerRespBoost: 1.188,
    physBoxSize: [1.88, 1.24, 4.10],
    mass: 1420,
    yawInertia: 3100,
    centerOfMassOffset: [0, 0.54, 0.14],
    offRoadRetention: 0.10,
    suspTravelScale: 0.92,
    torqueProfile: 'turbo_hatch',
    contactShadowSize: [2.48, 4.70],
    headlightPos: [0.54, 0.62, 2.08],
    taillightZ: -1.97,
    taillightY: 0.86,
    // BodyShell-local mouth centres of the dual exhaust (Exhaust_RearDualTips mesh):
    // 2 round tips centered at x=±0.485, y=0.260, sleeve rim z=-1.976.
    exhaustTips: [
      [-0.485, 0.260, -1.970],
      [0.485, 0.260, -1.970],
    ],
    rearTireSmokeOffsets: [
      [-0.816, 0.06, -1.33],
      [0.816, 0.06, -1.33],
    ],
    cameraBaseDistOffset: -0.35,
  },
  baja_buggy: {
    id: 'baja_buggy',
    name: 'Baja Off-Road V8',
    shortName: 'Baja Buggy',
    subtitle: 'V8 Traseiro · Off-Road',
    standingsName: 'Você (Baja)',
    swatchHex: '#2b6d8f',
    standingsColor: '#2b6d8f',
    rideHeight: 0.37,
    wheelbase: 2.64,
    trackWidth: 1.94,
    frontHalfTrack: 0.96,
    rearHalfTrack: 0.98,
    frontTireZ: 1.32,
    rearTireZ: -1.32,
    wheelRadius: 0.425,
    frontRadius: 0.42,
    rearRadius: 0.43,
    frontHalfTireW: 0.165,
    rearHalfTireW: 0.175,
    maxSteerDeg: 48.5,
    gearRatios: [3.85, 2.75, 2.02, 1.52, 1.16],
    gearMaxSpeeds: [14.5, 23.0, 32.5, 43.0, 55.5],
    gearTorque: [18.8, 15.2, 12.1, 9.6, 7.6],
    finalDrive: 4.18,
    peakLatAccel: { normal: 21.6, sport: 23.4, drift: 19.8 },
    steerRespBoost: 1.32,
    physBoxSize: [2.26, 1.38, 4.14],
    mass: 1180,
    yawInertia: 2450,
    centerOfMassOffset: [0, 0.62, -0.22],
    offRoadRetention: 0.78,
    suspTravelScale: 1.55,
    torqueProfile: 'baja_offroad',
    contactShadowSize: [3.22, 5.15],
    headlightPos: [0.368, 0.750, 1.925],
    taillightZ: -1.968,
    taillightY: 0.815,
    exhaustTips: [
      [-0.560, 0.655, -2.038],
      [0.560, 0.655, -2.038],
    ],
    rearTireSmokeOffsets: [
      [-0.98, 0.06, -1.32],
      [0.98, 0.06, -1.32],
    ],
    cameraBaseDistOffset: -0.20,
  },
  porsche_911: {
    id: 'porsche_911',
    name: 'Porsche 911 Turbo (930)',
    shortName: 'Porsche 930',
    subtitle: '3.0 Turbo · Flat-6',
    standingsName: 'Você (930)',
    swatchHex: '#c4cbd6',
    standingsColor: '#e2e8f0',
    rideHeight: 0.12,
    wheelbase: 2.326,
    trackWidth: 1.686,
    frontHalfTrack: 0.818,
    rearHalfTrack: 0.868,
    frontTireZ: 1.163,
    rearTireZ: -1.163,
    wheelRadius: 0.322,
    frontRadius: 0.322,
    rearRadius: 0.322,
    frontHalfTireW: 0.130,
    rearHalfTireW: 0.1575,
    maxSteerDeg: 45.0,
    gearRatios: [3.42, 2.46, 1.86, 1.44, 1.14, 0.90],
    gearMaxSpeeds: [17.5, 27.0, 37.5, 48.0, 58.5, 68.0],
    gearTorque: [15.6, 12.6, 10.2, 8.3, 6.9, 5.8],
    finalDrive: 3.58,
    peakLatAccel: { normal: 23.2, sport: 25.1, drift: 20.9 },
    steerRespBoost: 1.24,
    physBoxSize: [2.10, 1.18, 4.30],
    mass: 1380,
    yawInertia: 2850,
    centerOfMassOffset: [0, 0.47, -0.14],
    offRoadRetention: 0.04,
    suspTravelScale: 0.86,
    torqueProfile: 'flat6_sport',
    contactShadowSize: [2.72, 4.92],
    headlightPos: [0.662, 0.570, 1.942],
    taillightZ: -2.090,
    taillightY: 0.581,
    exhaustTips: [
      [0.555, 0.264, -2.160],
      [-0.555, 0.264, -2.160],
    ],
    rearTireSmokeOffsets: [
      [-0.868, 0.06, -1.163],
      [0.868, 0.06, -1.163],
    ],
    cameraBaseDistOffset: -0.22,
  },
  urus: {
    id: 'urus',
    name: 'Lamborghini Urus',
    shortName: 'Urus',
    subtitle: '4.0 V8 Bi-Turbo · 700 cv',
    standingsName: 'Você (Urus)',
    swatchHex: '#1e2530',
    standingsColor: '#facc15',
    glbPath: getAssetUrl('models/lamborghini_urus.glb'),
    // GLB chassis: wheels at x=±0.845, z=±1.50, radius 0.39; body x=±1.00, z=-2.60..2.56.
    rideHeight: 0.18,
    wheelbase: 3.0,
    trackWidth: 1.69,
    frontHalfTrack: 0.845,
    rearHalfTrack: 0.845,
    frontTireZ: 1.5,
    rearTireZ: -1.5,
    wheelRadius: 0.39,
    frontRadius: 0.39,
    rearRadius: 0.39,
    frontHalfTireW: 0.15,
    rearHalfTireW: 0.165,
    maxSteerDeg: 41.5,
    gearRatios: [3.79, 2.36, 1.69, 1.30, 1.06, 0.90],
    gearMaxSpeeds: [16.5, 26.5, 37.0, 48.0, 59.0, 69.5],
    gearTorque: [16.4, 13.4, 10.9, 8.9, 7.4, 6.2],
    finalDrive: 3.60,
    peakLatAccel: { normal: 22.0, sport: 24.1, drift: 19.6 },
    steerRespBoost: 1.12,
    physBoxSize: [2.06, 1.46, 5.10],
    mass: 2200,
    yawInertia: 4800,
    centerOfMassOffset: [0, 0.56, 0.04],
    offRoadRetention: 0.18,
    suspTravelScale: 1.05,
    // Twin-turbo V8: broad mid-range plateau (reuses the existing flat6_sport curve shape, strong from 50% to redline).
    torqueProfile: 'flat6_sport',
    contactShadowSize: [2.90, 5.55],
    headlightPos: [0.66, 0.88, 2.42],
    taillightZ: -2.58,
    taillightY: 1.02,
    // Quad exhaust mouths (BodyShell-local). Synced at runtime from the GLB exhaust bore mesh in
    // carRig.extractCarRig, so these are only the fallback for the current model revision (y≈0.51).
    exhaustTips: [
      [-0.535, 0.51, -2.586],
      [-0.395, 0.51, -2.586],
      [0.395, 0.51, -2.586],
      [0.535, 0.51, -2.586],
    ],
    rearTireSmokeOffsets: [
      [-0.845, 0.06, -1.5],
      [0.845, 0.06, -1.5],
    ],
    cameraBaseDistOffset: 0.22,
  },
  carro_rally: {
    id: 'carro_rally',
    name: 'Rally Prata 4x4',
    shortName: 'Rally Prata',
    subtitle: '2.0 Turbo · Rally AWD',
    standingsName: 'Você (Rally)',
    swatchHex: '#c9ced6',
    standingsColor: '#e2e8f0',
    glbPath: getAssetUrl('models/carro_rally.glb'),
    // Blender-made rig: wheels at x=±0.792, z=+1.34 / -1.32, radius 0.34; body x=±1.01, z=±2.255.
    rideHeight: 0.15,
    wheelbase: 2.66,
    trackWidth: 1.584,
    frontHalfTrack: 0.792,
    rearHalfTrack: 0.792,
    frontTireZ: 1.34,
    rearTireZ: -1.32,
    wheelRadius: 0.34,
    frontRadius: 0.34,
    rearRadius: 0.34,
    frontHalfTireW: 0.1125,
    rearHalfTireW: 0.1125,
    maxSteerDeg: 45.0,
    gearRatios: [3.42, 2.36, 1.74, 1.36, 1.11, 0.92],
    gearMaxSpeeds: [15.5, 24.0, 33.0, 43.0, 53.0, 62.0],
    gearTorque: [17.8, 14.5, 11.8, 9.6, 8.0, 6.7],
    finalDrive: 4.05,
    peakLatAccel: { normal: 23.4, sport: 25.6, drift: 21.6 },
    steerRespBoost: 1.30,
    physBoxSize: [1.96, 1.18, 4.44],
    mass: 1150,
    yawInertia: 2350,
    centerOfMassOffset: [0, 0.48, 0.02],
    offRoadRetention: 0.42,
    suspTravelScale: 1.28,
    torqueProfile: 'rally_turbo',
    contactShadowSize: [2.88, 5.15],
    headlightPos: [0.515, 0.625, 2.10],
    taillightZ: -2.16,
    taillightY: 0.665,
    exhaustTips: [[0.53, 0.252, -2.285]],
    rearTireSmokeOffsets: [
      [-0.792, 0.06, -1.32],
      [0.792, 0.06, -1.32],
    ],
    cameraBaseDistOffset: -0.18,
  },
};

export const CAR_LIST: readonly VehicleSpec[] = [
  CAR_SPECS.challenger,
  CAR_SPECS.i30,
  CAR_SPECS.baja_buggy,
  CAR_SPECS.porsche_911,
  CAR_SPECS.urus,
  CAR_SPECS.carro_rally,
];

