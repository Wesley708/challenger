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
  | 'muscle'
  | 'hatch'
  | 'buggy'
  | 'flat6'
  | 'rally'
  | 'phoenix'
  | 'asti'
  | 'jdm'
  | 'stinger'
  | 'lasley'
  | 'hotrod'
  | 'hotrod33'
  | 'thunderbolt'
  | 'sialia'
  | 'sanremo'
  | 'goblin'
  | 'goblin_ps2'
  | 'palomino'
  | 'palomino_ps2'
  | 'duntov'
  | 'milano'
  | 'kiri'
  | 'libeccio'
  | 'exterminator'
  | 'lightbody'
  | 'bokaroo'
  | 'shvantraveller'
  | 'eugene'
  | 'shvancustom'
  | 'conquer'
  | 'fairheavensw80'
  | 'fairheavenlt'
  | 'fairheavensw84'
  | 'shvan92'
  | 'doutrive'
  | 'negotiator'
  | 'apx'
  | 'trinity'
  | 'carter'
  | 'canyon';

export type EngineTorqueProfile =
  | 'v8_muscle'
  | 'turbo_hatch'
  | 'buggy_offroad'
  | 'flat6_sport'
  | 'rally_turbo'
  | 'flat4_classic';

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
  /** Diâmetro interno real da ponteira (m) — dimensiona o jato de chama proporcional ao escapamento. */
  exhaustPipeDiameter?: number;
  rearTireSmokeOffsets: ReadonlyArray<readonly [number, number, number]>;
  cameraBaseDistOffset: number;
}

export const CAR_SPECS: Record<CarModelId, VehicleSpec> = {
  muscle: {
    id: 'muscle',
    name: 'Muscle 1970',
    shortName: 'Muscle 1970',
    subtitle: 'V8 7.0 · Muscle',
    standingsName: 'Você (Muscle)',
    swatchHex: '#b91c1c',
    standingsColor: '#ef4444',
    glbPath: getAssetUrl('models/muscle_1970.glb'),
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
      [-0.562, 0.25, -2.448],
      [-0.458, 0.25, -2.468],
      [0.458, 0.25, -2.468],
      [0.562, 0.25, -2.448],
    ],
    exhaustPipeDiameter: 0.065,
    rearTireSmokeOffsets: [
      [-0.92, 0.06, -1.38],
      [0.92, 0.06, -1.38],
    ],
    cameraBaseDistOffset: 0,
  },
  hatch: {
    id: 'hatch',
    name: 'Hatch 2.0T',
    shortName: 'Hatch 2.0T',
    subtitle: '2.0 Turbo · Ágil',
    standingsName: 'Você (Hatch)',
    swatchHex: '#1d70b8',
    standingsColor: '#3b82f6',
    glbPath: getAssetUrl('models/hatch_turbo.glb'),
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
      [-0.485, 0.225, -1.972],
      [0.485, 0.225, -1.972],
    ],
    exhaustPipeDiameter: 0.084,
    rearTireSmokeOffsets: [
      [-0.816, 0.06, -1.33],
      [0.816, 0.06, -1.33],
    ],
    cameraBaseDistOffset: -0.35,
  },
  buggy: {
    id: 'buggy',
    name: 'Buggy Off-Road V8',
    shortName: 'Buggy Off-Road',
    subtitle: 'V8 Traseiro · Off-Road',
    standingsName: 'Você (Buggy)',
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
    torqueProfile: 'buggy_offroad',
    contactShadowSize: [3.22, 5.15],
    headlightPos: [0.368, 0.750, 1.925],
    taillightZ: -1.968,
    taillightY: 0.815,
    exhaustTips: [
      [-0.56, 0.655, -2.038],
      [0.56, 0.655, -2.038],
    ],
    exhaustPipeDiameter: 0.072,
    rearTireSmokeOffsets: [
      [-0.98, 0.06, -1.32],
      [0.98, 0.06, -1.32],
    ],
    cameraBaseDistOffset: -0.20,
  },
  flat6: {
    id: 'flat6',
    name: 'Cupê Flat-6 Turbo',
    shortName: 'Flat-6 Turbo',
    subtitle: '3.0 Turbo · Flat-6',
    standingsName: 'Você (Flat-6)',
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
      [0.555, 0.264, -2.166],
      [-0.555, 0.264, -2.166],
    ],
    exhaustPipeDiameter: 0.076,
    rearTireSmokeOffsets: [
      [-0.868, 0.06, -1.163],
      [0.868, 0.06, -1.163],
    ],
    cameraBaseDistOffset: -0.22,
  },
  rally: {
    id: 'rally',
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
    exhaustTips: [[0.53, 0.252, -2.31]],
    exhaustPipeDiameter: 0.095,
    rearTireSmokeOffsets: [
      [-0.792, 0.06, -1.32],
      [0.792, 0.06, -1.32],
    ],
    cameraBaseDistOffset: -0.18,
  },
  phoenix: {
    id: 'phoenix',
    name: 'Phoenix 455',
    shortName: 'Phoenix 455',
    subtitle: 'V8 7.5 · Muscle 1971',
    standingsName: 'Você (Phoenix)',
    swatchHex: '#b45309',
    standingsColor: '#fb923c',
    glbPath: getAssetUrl('models/phoenix_455.glb'),
    // "Phoenix 455 '71" por Daniel Zhabotinsky (CC BY 4.0), modelo fictício estilo GTA.
    // Geometria rigada em scripts/build_phoenix_glb.py: comprimento 4,84 m, bitola 1,694 m,
    // entre-eixos 2,712 m, rodas raio 0,319 m (dianteiras em z=+1,528 / traseiras z=-1,184).
    rideHeight: 0.16,
    wheelbase: 2.712,
    trackWidth: 1.694,
    frontHalfTrack: 0.848,
    rearHalfTrack: 0.847,
    frontTireZ: 1.528,
    rearTireZ: -1.184,
    wheelRadius: 0.319,
    frontRadius: 0.319,
    rearRadius: 0.319,
    frontHalfTireW: 0.145,
    rearHalfTireW: 0.145,
    maxSteerDeg: 44.05,
    gearRatios: [3.42, 2.36, 1.76, 1.36, 1.08, 0.86],
    gearMaxSpeeds: [16.0, 24.5, 34.0, 44.0, 54.0, 64.0],
    gearTorque: [16.4, 13.4, 10.9, 8.9, 7.4, 6.2],
    finalDrive: 3.38,
    peakLatAccel: { normal: 19.9, sport: 21.8, drift: 18.8 },
    steerRespBoost: 1.08,
    physBoxSize: [2.08, 1.15, 4.84],
    mass: 1620,
    yawInertia: 3750,
    centerOfMassOffset: [0, 0.54, 0.06],
    offRoadRetention: 0.0,
    suspTravelScale: 1.0,
    torqueProfile: 'v8_muscle',
    contactShadowSize: [2.78, 5.5],
    headlightPos: [0.66, 0.60, 2.21],
    taillightZ: -2.32,
    taillightY: 0.70,
    exhaustTips: [
      [-0.497, 0.392, -2.353],
      [0.497, 0.392, -2.353],
    ],
    exhaustPipeDiameter: 0.095,
    rearTireSmokeOffsets: [
      [-0.847, 0.06, -1.184],
      [0.847, 0.06, -1.184],
    ],
    cameraBaseDistOffset: 0.0,
  },
  asti: {
    id: 'asti',
    name: "Asti Stradale '89",
    shortName: 'Asti Stradale',
    subtitle: '2.0 Turbo · Rally AWD',
    standingsName: 'Você (Asti)',
    swatchHex: '#1f5f45',
    standingsColor: '#2ea36f',
    glbPath: getAssetUrl('models/asti_stradale.glb'),
    // "Asti Stradale '89" por Daniel Zhabotinsky (CC BY 4.0), hatch de rali italiano fictício.
    // Geometria rigada em scripts/build_asti_glb.py: comprimento 4,00 m, bitolas 1,473/1,511 m,
    // entre-eixos 2,583 m, rodas raio 0,305 m (dianteiras z=+1,267 / traseiras z=-1,316).
    rideHeight: 0.15,
    wheelbase: 2.583,
    trackWidth: 1.492,
    frontHalfTrack: 0.736,
    rearHalfTrack: 0.755,
    frontTireZ: 1.267,
    rearTireZ: -1.316,
    wheelRadius: 0.305,
    frontRadius: 0.305,
    rearRadius: 0.305,
    frontHalfTireW: 0.117,
    rearHalfTireW: 0.117,
    maxSteerDeg: 45.0,
    gearRatios: [3.6, 2.28, 1.64, 1.21, 0.91],
    gearMaxSpeeds: [15.5, 24.5, 34.0, 46.0, 61.0],
    gearTorque: [17.2, 13.8, 10.8, 8.6, 6.8],
    finalDrive: 4.1,
    peakLatAccel: { normal: 23.0, sport: 25.0, drift: 20.8 },
    steerRespBoost: 1.26,
    physBoxSize: [1.9, 1.18, 4.02],
    mass: 1300,
    yawInertia: 2800,
    centerOfMassOffset: [0, 0.5, 0.06],
    offRoadRetention: 0.34,
    suspTravelScale: 1.12,
    torqueProfile: 'rally_turbo',
    contactShadowSize: [2.66, 4.7],
    headlightPos: [0.55, 0.64, 1.91],
    taillightZ: -1.91,
    taillightY: 0.72,
    exhaustTips: [
      [-0.617, 0.285, -1.926],
      [0.617, 0.285, -1.926],
    ],
    exhaustPipeDiameter: 0.078,
    rearTireSmokeOffsets: [
      [-0.755, 0.06, -1.316],
      [0.755, 0.06, -1.316],
    ],
    cameraBaseDistOffset: -0.26,
  },
  jdm: {
    id: 'jdm',
    name: "JDM Sport '99",
    shortName: "JDM Sport '99",
    subtitle: '3.0 Biturbo · JDM',
    standingsName: 'Você (JDM)',
    swatchHex: '#3730a3',
    standingsColor: '#818cf8',
    glbPath: getAssetUrl('models/jdm_sport.glb'),
    // "JDM Sport '99" por Daniel Zhabotinsky (CC BY 4.0), cupê esportivo japonês fictício.
    // Geometria rigada em scripts/build_jdm_glb.py: comprimento 4,40 m, bitola 1,436 m,
    // entre-eixos 2,558 m, rodas raio 0,306 m (dianteiras z=+1,275 / traseiras z=-1,282).
    rideHeight: 0.13,
    wheelbase: 2.558,
    trackWidth: 1.436,
    frontHalfTrack: 0.718,
    rearHalfTrack: 0.718,
    frontTireZ: 1.275,
    rearTireZ: -1.282,
    wheelRadius: 0.306,
    frontRadius: 0.306,
    rearRadius: 0.306,
    frontHalfTireW: 0.125,
    rearHalfTireW: 0.125,
    maxSteerDeg: 45.0,
    gearRatios: [3.5, 2.4, 1.76, 1.35, 1.08, 0.86],
    gearMaxSpeeds: [17.5, 26.5, 37.0, 48.0, 57.5, 66.0],
    gearTorque: [18.4, 14.8, 12.0, 9.8, 8.1, 6.8],
    finalDrive: 3.65,
    peakLatAccel: { normal: 23.8, sport: 25.8, drift: 21.8 },
    steerRespBoost: 1.28,
    physBoxSize: [1.9, 1.16, 4.42],
    mass: 1450,
    yawInertia: 2920,
    centerOfMassOffset: [0, 0.47, -0.08],
    offRoadRetention: 0.05,
    suspTravelScale: 0.98,
    torqueProfile: 'flat6_sport',
    contactShadowSize: [2.66, 4.96],
    headlightPos: [0.574, 0.605, 1.82],
    taillightZ: -2.07,
    taillightY: 0.79,
    exhaustTips: [
      [-0.436, 0.306, -2.097],
      [-0.35, 0.306, -2.097],
      [0.35, 0.306, -2.097],
      [0.436, 0.306, -2.097],
    ],
    exhaustPipeDiameter: 0.07,
    rearTireSmokeOffsets: [
      [-0.718, 0.06, -1.282],
      [0.718, 0.06, -1.282],
    ],
    cameraBaseDistOffset: -0.20,
  },
  stinger: {
    id: 'stinger',
    name: "Stinger '96",
    shortName: "Stinger '96",
    subtitle: 'Flat-6 3.6 · Esportivo',
    standingsName: 'Você (Stinger)',
    swatchHex: '#b8860b',
    standingsColor: '#facc15',
    glbPath: getAssetUrl('models/stinger_96.glb'),
    // "Stinger '96" por Daniel Zhabotinsky (CC BY 4.0), cupê esportivo boxer fictício.
    // Geometria rigada em scripts/build_stinger_glb.py: comprimento 4,20 m, bitola 1,528/1,494 m,
    // entre-eixos 2,450 m, rodas raio 0,316 m (dianteiras z=+1,191 / traseiras z=-1,259).
    rideHeight: 0.125,
    wheelbase: 2.45,
    trackWidth: 1.511,
    frontHalfTrack: 0.764,
    rearHalfTrack: 0.747,
    frontTireZ: 1.191,
    rearTireZ: -1.259,
    wheelRadius: 0.316,
    frontRadius: 0.316,
    rearRadius: 0.316,
    frontHalfTireW: 0.128,
    rearHalfTireW: 0.153,
    maxSteerDeg: 44.5,
    gearRatios: [3.6, 2.32, 1.72, 1.34, 1.08, 0.89],
    gearMaxSpeeds: [16.5, 25.5, 34.5, 44.5, 55.0, 66.0],
    gearTorque: [15.2, 12.5, 10.2, 8.4, 7.0, 5.9],
    finalDrive: 3.62,
    peakLatAccel: { normal: 23.3, sport: 25.2, drift: 20.9 },
    steerRespBoost: 1.22,
    physBoxSize: [1.96, 1.16, 4.2],
    mass: 1370,
    yawInertia: 2800,
    centerOfMassOffset: [0, 0.47, -0.12],
    offRoadRetention: 0.02,
    suspTravelScale: 0.84,
    torqueProfile: 'flat6_sport',
    contactShadowSize: [2.74, 4.86],
    headlightPos: [0.60, 0.62, 1.66],
    taillightZ: -1.82,
    taillightY: 0.72,
    exhaustTips: [[0, 0.284, -2.07]],
    exhaustPipeDiameter: 0.11,
    rearTireSmokeOffsets: [
      [-0.747, 0.06, -1.259],
      [0.747, 0.06, -1.259],
    ],
    cameraBaseDistOffset: -0.20,
  },
  lasley: {
    id: 'lasley',
    name: "Lasley '67",
    shortName: "Lasley '67",
    subtitle: '1.3 · Compacto Clássico',
    standingsName: 'Você (Lasley)',
    swatchHex: '#e5e7eb',
    standingsColor: '#f1f5f9',
    glbPath: getAssetUrl('models/lasley_67.glb'),
    // "Lasley '67" por Daniel Zhabotinsky (CC BY 4.0), compacto clássico britânico fictício.
    // Geometria rigada em scripts/build_lasley_glb.py: comprimento 3,10 m, bitola 1,228 m,
    // entre-eixos 2,004 m, rodas raio 0,234 m (dianteiras z=+1,029 / traseiras z=-0,975).
    rideHeight: 0.14,
    wheelbase: 2.004,
    trackWidth: 1.228,
    frontHalfTrack: 0.614,
    rearHalfTrack: 0.614,
    frontTireZ: 1.029,
    rearTireZ: -0.975,
    wheelRadius: 0.234,
    frontRadius: 0.234,
    rearRadius: 0.234,
    frontHalfTireW: 0.091,
    rearHalfTireW: 0.091,
    maxSteerDeg: 46.5,
    gearRatios: [3.38, 1.88, 1.2, 0.86],
    gearMaxSpeeds: [15.0, 26.0, 39.5, 54.5],
    gearTorque: [17.4, 13.4, 10.4, 8.2],
    finalDrive: 3.44,
    peakLatAccel: { normal: 22.6, sport: 24.4, drift: 20.8 },
    steerRespBoost: 1.32,
    physBoxSize: [1.52, 1.14, 3.1],
    mass: 810,
    yawInertia: 1580,
    centerOfMassOffset: [0, 0.44, 0.05],
    offRoadRetention: 0.05,
    suspTravelScale: 1.05,
    torqueProfile: 'flat4_classic',
    contactShadowSize: [1.9, 3.72],
    headlightPos: [0.496, 0.596, 1.44],
    taillightZ: -1.44,
    taillightY: 0.534,
    exhaustTips: [[-0.002, 0.18, -1.19]],
    exhaustPipeDiameter: 0.1,
    rearTireSmokeOffsets: [
      [-0.614, 0.06, -0.975],
      [0.614, 0.06, -0.975],
    ],
    cameraBaseDistOffset: -0.45,
  },
hotrod: {
    id: 'hotrod',
    name: "Coupe '33 Hot Rod",
    shortName: "Hot Rod '33",
    subtitle: 'V8 Blower · Hot Rod',
    standingsName: 'Você (Hot Rod)',
    swatchHex: '#7f1d1d',
    standingsColor: '#f59e0b',
    glbPath: getAssetUrl('models/coupe_33_hotrod.glb'),
    // "Coupe '33 Hotrod #1" por Daniel Zhabotinsky (CC BY 4.0), hot rod americano fictício.
    // Geometria rigada em scripts/build_hotrod_glb.py: comprimento 4,10 m, bitolas 1,538/1,648 m,
    // entre-eixos 2,959 m, rodas diant. r=0,343 / tras. r=0,379 (z=+1,631 / -1,329).
    rideHeight: 0.14,
    wheelbase: 2.959,
    trackWidth: 1.593,
    frontHalfTrack: 0.769,
    rearHalfTrack: 0.824,
    frontTireZ: 1.631,
    rearTireZ: -1.329,
    wheelRadius: 0.379,
    frontRadius: 0.343,
    rearRadius: 0.379,
    frontHalfTireW: 0.11,
    rearHalfTireW: 0.142,
    maxSteerDeg: 43.5,
    gearRatios: [3.8, 2.3, 1.5, 1.0],
    gearMaxSpeeds: [16.3, 27.0, 41.3, 62.0],
    gearTorque: [19.0, 14.8, 11.4, 5.2],
    finalDrive: 3.85,
    peakLatAccel: { normal: 18.8, sport: 20.4, drift: 17.8 },
    steerRespBoost: 1.18,
    physBoxSize: [1.72, 1.15, 4.1],
    mass: 1050,
    yawInertia: 1800,
    centerOfMassOffset: [0, 0.52, 0.1],
    offRoadRetention: 0.0,
    suspTravelScale: 0.85,
    torqueProfile: 'v8_muscle',
    contactShadowSize: [2.3, 4.62],
    headlightPos: [0.401, 0.555, 1.84],
    taillightZ: -2.01,
    taillightY: 0.682,
    exhaustTips: [
      [-0.494, 0.425, -1.862],
      [0.494, 0.425, -1.862],
    ],
    exhaustPipeDiameter: 0.088,
    rearTireSmokeOffsets: [
      [-0.824, 0.06, -1.329],
      [0.824, 0.06, -1.329],
    ],
    cameraBaseDistOffset: -0.36,
  },
  hotrod33: {
    id: 'hotrod33',
    name: "Coupe '33 Hot Rod #3",
    shortName: "Hot Rod '33 #3",
    subtitle: 'V8 · Hot Rod Anos 30',
    standingsName: 'Você (Hot Rod #3)',
    // Roxo-uva / lavanda: conferido no arquivo real (inclui trinity, carter e demais
    // carros), sem colisão com nenhum swatch/standingsColor existente.
    swatchHex: '#3b0764',
    standingsColor: '#d8b4fe',
    glbPath: getAssetUrl('models/coupe_33_hot_rod.glb'),
    // "Coupe '33 Hot Rod #3 - Low Poly Model" por Daniel Zhabotinsky (CC BY 4.0).
    // Geometria rigada em scripts/build_hotrod33_glb.py (escala nativa 1,000, bbox
    // centralizada em X/Z, pneus em y=0): L 4,2758 m, W 1,7915 m (para-lamas), H 1,5434 m,
    // vão livre 0,0918 m; entre-eixos 2,91065 m (diant. z +1,58259 / tras. z −1,32805);
    // bitola diant. 1,50488 m (±0,75244) / tras. 1,48420 m (±0,74210); rodas escalonadas:
    // diant. r 0,29118 m (halfW 0,11805), tras. r 0,33343 m (halfW 0,15136).
    rideHeight: 0.14,
    wheelbase: 2.91065,
    trackWidth: 1.50488,
    frontHalfTrack: 0.75244,
    rearHalfTrack: 0.74210,
    frontTireZ: 1.58259,
    rearTireZ: -1.32805,
    wheelRadius: 0.33343,
    frontRadius: 0.29118,
    rearRadius: 0.33343,
    frontHalfTireW: 0.11805,
    rearHalfTireW: 0.15136,
    maxSteerDeg: 43.5,
    gearRatios: [3.8, 2.3, 1.5, 1.0],
    gearMaxSpeeds: [16.4, 27.3, 41.8, 63.0],
    gearTorque: [17.4, 13.8, 10.8, 6.1],
    finalDrive: 3.8,
    peakLatAccel: { normal: 21.2, sport: 23.0, drift: 19.8 },
    steerRespBoost: 1.20,
    physBoxSize: [1.80, 1.22, 4.28],
    mass: 1280,
    yawInertia: 2300,
    centerOfMassOffset: [0, 0.50, 0.08],
    offRoadRetention: 0.10,
    suspTravelScale: 1.00,
    torqueProfile: 'v8_muscle',
    contactShadowSize: [2.50, 4.75],
    // 2 faróis redondos Ø 0,2007 m: lentes em x ±0,3688, y 0,6975 (z 1,8119..1,8317;
    // flare em z 1,8917).
    headlightPos: [0.3688, 0.6975, 1.8917],
    // 2 lanternas de freio redondas Ø 0,0759 em x ±0,4015, y 0,6585, z −2,0035
    // (flare em z −2,0678).
    taillightZ: -2.0678,
    taillightY: 0.6585,
    // Escape duplo simétrico: bocas em x ±0,3728, y 0,3940, z −2,1187 (eixo +6,14° para
    // cima), Ø interno 0,0571 m (externo 0,0649); âncora de fumaça um pouco atrás/acima.
    exhaustTips: [
      [-0.3728, 0.398, -2.13],
      [0.3728, 0.398, -2.13],
    ],
    exhaustPipeDiameter: 0.0571,
    rearTireSmokeOffsets: [
      [-0.74210, 0.06, -1.32805],
      [0.74210, 0.06, -1.32805],
    ],
    cameraBaseDistOffset: -0.30,
  },
  thunderbolt: {
    id: 'thunderbolt',
    name: "Thunderbolt '96",
    shortName: "Thunderbolt '96",
    subtitle: '2.0 Turbo · Rally AWD',
    standingsName: 'Você (Thunderbolt)',
    swatchHex: '#eab308',
    standingsColor: '#22d3ee',
    glbPath: getAssetUrl('models/thunderbolt_96.glb'),
    // "Thunderbolt '96" por Daniel Zhabotinsky (CC BY 4.0), sedã/cupê de rali japonês fictício.
    // Geometria rigada em scripts/build_thunderbolt_glb.py: comprimento 4,40 m, bitola 1,450 m,
    // entre-eixos 2,538 m, rodas raio 0,306 m (dianteiras z=+1,327 / traseiras z=-1,212).
    rideHeight: 0.15,
    wheelbase: 2.538,
    trackWidth: 1.45,
    frontHalfTrack: 0.725,
    rearHalfTrack: 0.725,
    frontTireZ: 1.327,
    rearTireZ: -1.212,
    wheelRadius: 0.306,
    frontRadius: 0.306,
    rearRadius: 0.306,
    frontHalfTireW: 0.123,
    rearHalfTireW: 0.123,
    maxSteerDeg: 45.0,
    gearRatios: [3.46, 2.34, 1.72, 1.32, 1.06, 0.88],
    gearMaxSpeeds: [16.0, 24.0, 32.5, 42.0, 52.5, 63.0],
    gearTorque: [17.6, 14.4, 11.7, 9.6, 8.0, 6.7],
    finalDrive: 4.05,
    peakLatAccel: { normal: 23.6, sport: 25.7, drift: 21.5 },
    steerRespBoost: 1.28,
    physBoxSize: [1.94, 1.18, 4.4],
    mass: 1350,
    yawInertia: 2880,
    centerOfMassOffset: [0, 0.5, 0.04],
    offRoadRetention: 0.36,
    suspTravelScale: 1.2,
    torqueProfile: 'rally_turbo',
    contactShadowSize: [2.86, 5.16],
    headlightPos: [0.476, 0.59, 1.99],
    taillightZ: -2.01,
    taillightY: 0.736,
    exhaustTips: [
      [-0.403, 0.325, -2.156],
      [0.403, 0.325, -2.156],
    ],
    exhaustPipeDiameter: 0.083,
    rearTireSmokeOffsets: [
      [-0.725, 0.06, -1.212],
      [0.725, 0.06, -1.212],
    ],
    cameraBaseDistOffset: -0.24,
  },
  sialia: {
    id: 'sialia',
    name: "Sialia SW '68",
    shortName: 'Sialia SW',
    subtitle: '1.5 · Perua Clássica',
    standingsName: 'Você (Sialia)',
    swatchHex: '#3f6212',
    standingsColor: '#65a30d',
    glbPath: getAssetUrl('models/sialia_sw.glb'),
    // "Sialia SW '68" por Daniel Zhabotinsky (CC BY 4.0), perua clássica fictícia.
    // Geometria rigada em scripts/build_sialia_glb.py: comprimento 4,15 m, bitola 1,223 m,
    // entre-eixos 2,416 m, rodas raio 0,2745 m (dianteiras z=+1,350 / traseiras z=-1,066).
    rideHeight: 0.15,
    wheelbase: 2.416,
    trackWidth: 1.223,
    frontHalfTrack: 0.612,
    rearHalfTrack: 0.6115,
    frontTireZ: 1.35,
    rearTireZ: -1.066,
    wheelRadius: 0.2745,
    frontRadius: 0.2745,
    rearRadius: 0.2745,
    frontHalfTireW: 0.0998,
    rearHalfTireW: 0.0998,
    maxSteerDeg: 45.5,
    gearRatios: [3.5, 2.05, 1.32, 0.84],
    gearMaxSpeeds: [15.0, 26.0, 39.0, 55.0],
    gearTorque: [14.6, 11.0, 8.6, 6.8],
    finalDrive: 3.48,
    peakLatAccel: { normal: 19.8, sport: 21.2, drift: 18.4 },
    steerRespBoost: 1.15,
    physBoxSize: [1.68, 1.24, 4.15],
    mass: 1000,
    yawInertia: 2050,
    centerOfMassOffset: [0, 0.5, 0.1],
    offRoadRetention: 0.05,
    suspTravelScale: 1.05,
    torqueProfile: 'flat4_classic',
    contactShadowSize: [2.24, 4.78],
    headlightPos: [0.512, 0.628, 1.931],
    taillightZ: -2.016,
    taillightY: 0.657,
    exhaustTips: [[0.328, 0.248, -1.9]],
    exhaustPipeDiameter: 0.062,
    rearTireSmokeOffsets: [
      [-0.611, 0.06, -1.066],
      [0.611, 0.06, -1.066],
    ],
    cameraBaseDistOffset: -0.32,
  },
  sanremo: {
    id: 'sanremo',
    name: "Sanremo '70",
    shortName: "Sanremo '70",
    subtitle: '1.6 · Cupê Clássico',
    standingsName: 'Você (Sanremo)',
    swatchHex: '#0e7490',
    standingsColor: '#38bdf8',
    glbPath: getAssetUrl('models/sanremo_70.glb'),
    // "Sanremo '70" por Daniel Zhabotinsky (CC BY 4.0), cupê esportivo italiano fictício.
    // Geometria rigada em scripts/build_sanremo_glb.py: comprimento 4,20 m, bitola 1,419 m,
    // entre-eixos 2,503 m, rodas raio 0,285 m (dianteiras z=+1,294 / traseiras z=-1,209).
    rideHeight: 0.14,
    wheelbase: 2.503,
    trackWidth: 1.419,
    frontHalfTrack: 0.709,
    rearHalfTrack: 0.709,
    frontTireZ: 1.294,
    rearTireZ: -1.209,
    wheelRadius: 0.285,
    frontRadius: 0.285,
    rearRadius: 0.285,
    frontHalfTireW: 0.111,
    rearHalfTireW: 0.111,
    maxSteerDeg: 45.5,
    gearRatios: [3.6, 2.2, 1.56, 1.2, 0.95],
    gearMaxSpeeds: [15.5, 25.0, 35.0, 45.0, 55.5],
    gearTorque: [16.0, 12.9, 10.3, 8.4, 6.9],
    finalDrive: 3.55,
    peakLatAccel: { normal: 20.6, sport: 22.5, drift: 19.3 },
    steerRespBoost: 1.22,
    physBoxSize: [1.78, 1.18, 4.2],
    mass: 980,
    yawInertia: 2050,
    centerOfMassOffset: [0, 0.46, 0.02],
    offRoadRetention: 0.03,
    suspTravelScale: 0.95,
    torqueProfile: 'flat4_classic',
    contactShadowSize: [2.62, 4.86],
    headlightPos: [0.549, 0.499, 1.965],
    taillightZ: -2.08,
    taillightY: 0.59,
    exhaustTips: [
      [-0.375, 0.233, -1.999],
      [0.375, 0.233, -1.999],
    ],
    exhaustPipeDiameter: 0.07,
    rearTireSmokeOffsets: [
      [-0.709, 0.06, -1.209],
      [0.709, 0.06, -1.209],
    ],
    cameraBaseDistOffset: -0.36,
  },
  goblin: {
    id: 'goblin',
    name: 'V12 Goblin',
    shortName: 'Goblin V12',
    subtitle: 'V12 6.0 · Supercarro',
    standingsName: 'Você (Goblin)',
    swatchHex: '#4d7c0f',
    standingsColor: '#84cc16',
    glbPath: getAssetUrl('models/v12_goblin.glb'),
    // "Fictional supercar - V12 Goblin" por ollitei (CC BY 4.0), supercarro fictício.
    // Geometria rigada em scripts/build_goblin_glb.py: comprimento 4,35 m, bitola 1,514/1,718 m,
    // entre-eixos 2,489 m, rodas raio 0,334 (diant.) / 0,350 (tras.).
    rideHeight: 0.105,
    wheelbase: 2.489,
    trackWidth: 1.616,
    frontHalfTrack: 0.757,
    rearHalfTrack: 0.859,
    frontTireZ: 1.151,
    rearTireZ: -1.338,
    wheelRadius: 0.343,
    frontRadius: 0.325,
    rearRadius: 0.343,
    frontHalfTireW: 0.163,
    rearHalfTireW: 0.174,
    maxSteerDeg: 43.5,
    gearRatios: [3.42, 2.28, 1.68, 1.32, 1.06, 0.84],
    gearMaxSpeeds: [17.8, 26.7, 36.2, 46.1, 57.5, 72.5],
    gearTorque: [16.8, 13.3, 10.8, 8.8, 7.3, 6.1],
    finalDrive: 3.7,
    peakLatAccel: { normal: 24.1, sport: 26.3, drift: 21.8 },
    steerRespBoost: 1.27,
    physBoxSize: [2.06, 1.1, 4.35],
    mass: 1480,
    yawInertia: 3000,
    centerOfMassOffset: [0, 0.44, -0.18],
    offRoadRetention: 0.02,
    suspTravelScale: 0.85,
    torqueProfile: 'flat6_sport',
    contactShadowSize: [2.84, 5.05],
    headlightPos: [0.539, 0.485, 1.903],
    taillightZ: -1.98,
    taillightY: 0.702,
    exhaustTips: [
      [-0.236, 0.604, -2.107],
      [0.236, 0.604, -2.107],
    ],
    exhaustPipeDiameter: 0.11,
    rearTireSmokeOffsets: [
      [-0.859, 0.06, -1.338],
      [0.859, 0.06, -1.338],
    ],
    cameraBaseDistOffset: -0.24,
  },

  goblin_ps2: {
    id: 'goblin_ps2',
    name: 'V12 Goblin PS2-HD',
    shortName: 'Goblin PS2',
    subtitle: 'V12 6.0 · Supercarro PS2-HD',
    standingsName: 'Você (Goblin PS2)',
    swatchHex: '#166534',
    standingsColor: '#4ade80',
    glbPath: getAssetUrl('models/goblin_ps2.glb'),
    // Cópia PS2-HD do "Fictional supercar - V12 Goblin" por ollitei (CC BY 4.0).
    // Geometria/física idênticas ao goblin original; GLB próprio (raiz GoblinPS2_Root).
    rideHeight: 0.105,
    wheelbase: 2.489,
    trackWidth: 1.616,
    frontHalfTrack: 0.757,
    rearHalfTrack: 0.859,
    frontTireZ: 1.151,
    rearTireZ: -1.338,
    wheelRadius: 0.343,
    frontRadius: 0.325,
    rearRadius: 0.343,
    frontHalfTireW: 0.163,
    rearHalfTireW: 0.174,
    maxSteerDeg: 43.5,
    gearRatios: [3.42, 2.28, 1.68, 1.32, 1.06, 0.84],
    gearMaxSpeeds: [17.8, 26.7, 36.2, 46.1, 57.5, 72.5],
    gearTorque: [16.8, 13.3, 10.8, 8.8, 7.3, 6.1],
    finalDrive: 3.7,
    peakLatAccel: { normal: 24.1, sport: 26.3, drift: 21.8 },
    steerRespBoost: 1.27,
    physBoxSize: [2.06, 1.1, 4.35],
    mass: 1480,
    yawInertia: 3000,
    centerOfMassOffset: [0, 0.44, -0.18],
    offRoadRetention: 0.02,
    suspTravelScale: 0.85,
    torqueProfile: 'flat6_sport',
    contactShadowSize: [2.84, 5.05],
    headlightPos: [0.539, 0.485, 1.903],
    taillightZ: -1.98,
    taillightY: 0.702,
    exhaustTips: [
      [-0.236, 0.604, -2.107],
      [0.236, 0.604, -2.107],
    ],
    exhaustPipeDiameter: 0.11,
    rearTireSmokeOffsets: [
      [-0.859, 0.06, -1.338],
      [0.859, 0.06, -1.338],
    ],
    cameraBaseDistOffset: -0.24,
  },

  palomino: {
    id: 'palomino',
    name: "Palomino Special '67",
    shortName: 'Palomino',
    subtitle: 'V8 5.0 · Muscle 1967',
    standingsName: 'Você (Palomino)',
    swatchHex: '#8b5e34',
    standingsColor: '#e0b57a',
    glbPath: getAssetUrl('models/palomino_special.glb'),
    // "Palomino Special '67" por Daniel Zhabotinsky (CC BY 4.0), muscle fictício.
    // Geometria final (L 4,50 m): entre-eixos 2,679 m, bitola 1,441 m, rodas r=0,2913 m.
    rideHeight: 0.16,
    wheelbase: 2.679,
    trackWidth: 1.441,
    frontHalfTrack: 0.7204,
    rearHalfTrack: 0.7204,
    frontTireZ: 1.4417,
    rearTireZ: -1.2375,
    wheelRadius: 0.2913,
    frontRadius: 0.2913,
    rearRadius: 0.2913,
    frontHalfTireW: 0.1224,
    rearHalfTireW: 0.1224,
    maxSteerDeg: 44.5,
    gearRatios: [3.35, 2.12, 1.5, 1.12, 0.85],
    gearMaxSpeeds: [15.5, 24.5, 34.5, 46.0, 60.0],
    gearTorque: [15.6, 12.6, 10.2, 8.3, 6.8],
    finalDrive: 3.75,
    peakLatAccel: { normal: 20.0, sport: 21.9, drift: 18.9 },
    steerRespBoost: 1.1,
    physBoxSize: [1.78, 1.22, 4.5],
    mass: 1540,
    yawInertia: 3450,
    centerOfMassOffset: [0, 0.54, 0.05],
    offRoadRetention: 0.0,
    suspTravelScale: 0.98,
    torqueProfile: 'v8_muscle',
    contactShadowSize: [2.62, 5.06],
    headlightPos: [0.658, 0.605, 1.97],
    taillightZ: -2.17,
    taillightY: 0.643,
    exhaustTips: [
      [-0.449, 0.295, -2.071],
      [0.449, 0.295, -2.071],
    ],
    exhaustPipeDiameter: 0.07,
    rearTireSmokeOffsets: [
      [-0.7204, 0.06, -1.2375],
      [0.7204, 0.06, -1.2375],
    ],
    cameraBaseDistOffset: -0.05,
  },
  palomino_ps2: {
    id: 'palomino_ps2',
    name: "Palomino Special '67 PS2-HD",
    shortName: 'Palomino PS2',
    subtitle: 'V8 5.0 · Muscle 1967 PS2-HD',
    standingsName: 'Você (Palomino PS2)',
    swatchHex: '#c0392b',
    standingsColor: '#f87171',
    glbPath: getAssetUrl('models/palomino_ps2.glb'),
    // Cópia PS2-HD do "Palomino Special '67" por Daniel Zhabotinsky (CC BY 4.0).
    // Geometria/física idênticas ao palomino original; GLB próprio (raiz PalominoPS2_Root).
    rideHeight: 0.16,
    wheelbase: 2.679,
    trackWidth: 1.441,
    frontHalfTrack: 0.7204,
    rearHalfTrack: 0.7204,
    frontTireZ: 1.4417,
    rearTireZ: -1.2375,
    wheelRadius: 0.2913,
    frontRadius: 0.2913,
    rearRadius: 0.2913,
    frontHalfTireW: 0.1224,
    rearHalfTireW: 0.1224,
    maxSteerDeg: 44.5,
    gearRatios: [3.35, 2.12, 1.5, 1.12, 0.85],
    gearMaxSpeeds: [15.5, 24.5, 34.5, 46.0, 60.0],
    gearTorque: [15.6, 12.6, 10.2, 8.3, 6.8],
    finalDrive: 3.75,
    peakLatAccel: { normal: 20.0, sport: 21.9, drift: 18.9 },
    steerRespBoost: 1.1,
    physBoxSize: [1.78, 1.22, 4.5],
    mass: 1540,
    yawInertia: 3450,
    centerOfMassOffset: [0, 0.54, 0.05],
    offRoadRetention: 0.0,
    suspTravelScale: 0.98,
    torqueProfile: 'v8_muscle',
    contactShadowSize: [2.62, 5.06],
    headlightPos: [0.658, 0.605, 1.97],
    taillightZ: -2.17,
    taillightY: 0.643,
    exhaustTips: [
      [-0.449, 0.295, -2.071],
      [0.449, 0.295, -2.071],
    ],
    exhaustPipeDiameter: 0.07,
    rearTireSmokeOffsets: [
      [-0.7204, 0.06, -1.2375],
      [0.7204, 0.06, -1.2375],
    ],
    cameraBaseDistOffset: -0.05,
  },
  duntov: {
    id: 'duntov',
    name: "Duntov '57",
    shortName: 'Duntov',
    subtitle: 'V8 4.6 · Clássico 1957',
    standingsName: 'Você (Duntov)',
    swatchHex: '#86198f',
    standingsColor: '#e879f9',
    glbPath: getAssetUrl('models/duntov_57.glb'),
    // "Duntov '57" por Daniel Zhabotinsky (CC BY 4.0), esportivo clássico fictício.
    // Geometria final (L 4,30 m): entre-eixos 2,586 m, bitola 1,433 m, rodas r=0,316 m.
    rideHeight: 0.15,
    wheelbase: 2.586,
    trackWidth: 1.433,
    frontHalfTrack: 0.7163,
    rearHalfTrack: 0.7163,
    frontTireZ: 1.5261,
    rearTireZ: -1.0602,
    wheelRadius: 0.316,
    frontRadius: 0.316,
    rearRadius: 0.316,
    frontHalfTireW: 0.1104,
    rearHalfTireW: 0.1104,
    maxSteerDeg: 45.0,
    gearRatios: [3.3, 2.1, 1.42, 1.0],
    gearMaxSpeeds: [17.4, 27.4, 40.5, 57.5],
    gearTorque: [16.4, 12.6, 9.9, 7.8],
    finalDrive: 3.36,
    peakLatAccel: { normal: 21.3, sport: 23.2, drift: 20.0 },
    steerRespBoost: 1.18,
    physBoxSize: [1.74, 1.26, 4.3],
    mass: 1300,
    yawInertia: 2400,
    centerOfMassOffset: [0, 0.46, 0.02],
    offRoadRetention: 0.02,
    suspTravelScale: 0.92,
    torqueProfile: 'v8_muscle',
    contactShadowSize: [2.58, 4.9],
    headlightPos: [0.687, 0.69, 2.14],
    taillightZ: -1.71,
    taillightY: 0.73,
    exhaustTips: [
      [-0.102, 0.301, -1.99],
      [0.102, 0.301, -1.99],
    ],
    exhaustPipeDiameter: 0.065,
    rearTireSmokeOffsets: [
      [-0.7163, 0.06, -1.0602],
      [0.7163, 0.06, -1.0602],
    ],
    cameraBaseDistOffset: -0.28,
  },
  milano: {
    id: 'milano',
    name: "Milano '95",
    shortName: 'Milano',
    subtitle: '1.4 Turbo · Hatch 1995',
    standingsName: 'Você (Milano)',
    swatchHex: '#9f1239',
    standingsColor: '#fb7185',
    glbPath: getAssetUrl('models/milano_95.glb'),
    // "Milano '95" por Daniel Zhabotinsky (CC BY 4.0), hatch italiano fictício.
    // Geometria final (L 4,00 m): entre-eixos 2,516 m, bitola 1,463 m, rodas r=0,2875 m.
    rideHeight: 0.15,
    wheelbase: 2.516,
    trackWidth: 1.463,
    frontHalfTrack: 0.7317,
    rearHalfTrack: 0.7317,
    frontTireZ: 1.189,
    rearTireZ: -1.3265,
    wheelRadius: 0.2875,
    frontRadius: 0.2875,
    rearRadius: 0.2875,
    frontHalfTireW: 0.0979,
    rearHalfTireW: 0.0979,
    maxSteerDeg: 46.0,
    gearRatios: [3.45, 2.1, 1.45, 1.08, 0.84],
    gearMaxSpeeds: [12.7, 20.8, 30.1, 40.4, 52.0],
    gearTorque: [13.8, 10.6, 8.2, 6.6, 5.4],
    finalDrive: 4.75,
    peakLatAccel: { normal: 21.4, sport: 23.3, drift: 19.7 },
    steerRespBoost: 1.24,
    physBoxSize: [1.98, 1.44, 4.0],
    mass: 1060,
    yawInertia: 2350,
    centerOfMassOffset: [0, 0.48, 0.16],
    offRoadRetention: 0.08,
    suspTravelScale: 0.98,
    torqueProfile: 'turbo_hatch',
    contactShadowSize: [2.72, 4.56],
    headlightPos: [0.524, 0.653, 1.91],
    taillightZ: -1.52,
    taillightY: 1.206,
    exhaustTips: [[0.344, 0.213, -1.87]],
    exhaustPipeDiameter: 0.051,
    rearTireSmokeOffsets: [
      [-0.7317, 0.06, -1.3265],
      [0.7317, 0.06, -1.3265],
    ],
    cameraBaseDistOffset: -0.38,
  },
  kiri: {
    id: 'kiri',
    name: "Kiri '86",
    shortName: 'Kiri',
    subtitle: '2.0 · Sedã 1986',
    standingsName: 'Você (Kiri)',
    swatchHex: '#6b21a8',
    standingsColor: '#c084fc',
    glbPath: getAssetUrl('models/kiri_86.glb'),
    // "Kiri '86" por Daniel Zhabotinsky (CC BY 4.0), sedã oitentista fictício.
    // Geometria final (L 4,40 m): entre-eixos 2,508 m, bitola 1,450 m, rodas r=0,2915 m.
    rideHeight: 0.15,
    wheelbase: 2.508,
    trackWidth: 1.45,
    frontHalfTrack: 0.725,
    rearHalfTrack: 0.725,
    frontTireZ: 1.3497,
    rearTireZ: -1.1584,
    wheelRadius: 0.2915,
    frontRadius: 0.2915,
    rearRadius: 0.2915,
    frontHalfTireW: 0.0972,
    rearHalfTireW: 0.0972,
    maxSteerDeg: 45.5,
    gearRatios: [3.2, 1.96, 1.34, 1.0, 0.8],
    gearMaxSpeeds: [13.5, 22.0, 32.2, 43.2, 54.0],
    gearTorque: [15.0, 11.8, 9.3, 7.5, 6.2],
    finalDrive: 4.4,
    peakLatAccel: { normal: 20.4, sport: 22.2, drift: 19.1 },
    steerRespBoost: 1.18,
    physBoxSize: [1.82, 1.32, 4.4],
    mass: 1200,
    yawInertia: 2650,
    centerOfMassOffset: [0, 0.5, 0.1],
    offRoadRetention: 0.05,
    suspTravelScale: 1.02,
    torqueProfile: 'flat4_classic',
    contactShadowSize: [2.6, 5.02],
    headlightPos: [0.593, 0.652, 2.03],
    taillightZ: -2.0,
    taillightY: 0.771,
    exhaustTips: [
      [-0.417, 0.328, -2.151],
      [0.417, 0.328, -2.151],
    ],
    exhaustPipeDiameter: 0.055,
    rearTireSmokeOffsets: [
      [-0.725, 0.06, -1.1584],
      [0.725, 0.06, -1.1584],
    ],
    cameraBaseDistOffset: -0.3,
  },
  libeccio: {
    id: 'libeccio',
    name: 'Libeccio V6',
    shortName: 'Libeccio',
    subtitle: 'V6 3.0 · Cupê 1991',
    standingsName: 'Você (Libeccio)',
    swatchHex: '#115e59',
    standingsColor: '#5eead4',
    glbPath: getAssetUrl('models/libeccio_v6.glb'),
    // "Libeccio V6 '91" por Daniel Zhabotinsky (CC BY 4.0), cupê italiano fictício.
    // Geometria final (L 4,20 m): entre-eixos 2,522 m, bitola 1,526 m, rodas r=0,3002 m.
    rideHeight: 0.16,
    wheelbase: 2.522,
    trackWidth: 1.526,
    frontHalfTrack: 0.763,
    rearHalfTrack: 0.763,
    frontTireZ: 1.1858,
    rearTireZ: -1.3358,
    wheelRadius: 0.3002,
    frontRadius: 0.3002,
    rearRadius: 0.3002,
    frontHalfTireW: 0.1194,
    rearHalfTireW: 0.1194,
    maxSteerDeg: 45.0,
    gearRatios: [3.3, 2.05, 1.42, 1.06, 0.84],
    gearMaxSpeeds: [15.8, 25.4, 36.7, 49.1, 62.0],
    gearTorque: [16.6, 12.9, 10.2, 8.4, 6.7],
    finalDrive: 4.2,
    peakLatAccel: { normal: 22.8, sport: 24.8, drift: 20.6 },
    steerRespBoost: 1.24,
    physBoxSize: [1.94, 1.3, 4.2],
    mass: 1300,
    yawInertia: 2700,
    centerOfMassOffset: [0, 0.46, -0.02],
    offRoadRetention: 0.03,
    suspTravelScale: 0.9,
    torqueProfile: 'flat6_sport',
    contactShadowSize: [2.64, 4.82],
    headlightPos: [0.573, 0.627, 1.96],
    taillightZ: -1.9,
    taillightY: 0.762,
    exhaustTips: [[0.423, 0.285, -2.022]],
    exhaustPipeDiameter: 0.078,
    rearTireSmokeOffsets: [
      [-0.763, 0.06, -1.3358],
      [0.763, 0.06, -1.3358],
    ],
    cameraBaseDistOffset: -0.28,
  },
  exterminator: {
    id: 'exterminator',
    name: "Exterminator '00",
    shortName: 'Exterminator',
    subtitle: 'V8 Biturbo · Supercarro 2000',
    standingsName: 'Você (Exterminator)',
    swatchHex: '#27272a',
    standingsColor: '#a1a1aa',
    glbPath: getAssetUrl('models/exterminator_00.glb'),
    // "Exterminator '00" por Daniel Zhabotinsky (CC BY 4.0), supercarro fictício.
    // Geometria final (L 4,40 m): entre-eixos 2,410 m, bitola 1,371 m, rodas r=0,3127 m.
    rideHeight: 0.12,
    wheelbase: 2.41,
    trackWidth: 1.371,
    frontHalfTrack: 0.6855,
    rearHalfTrack: 0.6855,
    frontTireZ: 1.1755,
    rearTireZ: -1.2346,
    wheelRadius: 0.3127,
    frontRadius: 0.3127,
    rearRadius: 0.3127,
    frontHalfTireW: 0.1321,
    rearHalfTireW: 0.1321,
    maxSteerDeg: 43.5,
    gearRatios: [3.4, 2.28, 1.66, 1.28, 1.02, 0.82],
    gearMaxSpeeds: [17.0, 25.4, 34.8, 45.2, 56.7, 70.5],
    gearTorque: [17.2, 13.4, 10.6, 8.6, 7.1, 6.0],
    finalDrive: 4.2,
    peakLatAccel: { normal: 24.0, sport: 26.0, drift: 21.7 },
    steerRespBoost: 1.27,
    physBoxSize: [1.88, 1.2, 4.4],
    mass: 1460,
    yawInertia: 3000,
    centerOfMassOffset: [0, 0.43, -0.14],
    offRoadRetention: 0.02,
    suspTravelScale: 0.84,
    torqueProfile: 'flat6_sport',
    contactShadowSize: [2.62, 4.98],
    headlightPos: [0.42, 0.565, 2.03],
    taillightZ: -2.0,
    taillightY: 0.745,
    // Saídas laterais reais (2 por lado, logo atrás da porta).
    exhaustTips: [
      [-0.74, 0.142, -0.591],
      [-0.74, 0.143, -0.714],
      [0.74, 0.142, -0.591],
      [0.74, 0.143, -0.714],
    ],
    exhaustPipeDiameter: 0.062,
    rearTireSmokeOffsets: [
      [-0.6855, 0.06, -1.2346],
      [0.6855, 0.06, -1.2346],
    ],
    cameraBaseDistOffset: -0.24,
  },
  lightbody: {
    id: 'lightbody',
    name: "Lightbody Lifted '85",
    shortName: 'Lightbody',
    subtitle: '4x4 · Picape Off-road',
    standingsName: 'Você (Lightbody)',
    // Laranja-ferrugem / pêssego: novos e distintos dos 23 carros anteriores.
    swatchHex: '#c2410c',
    standingsColor: '#fdba74',
    glbPath: getAssetUrl('models/lightbody_lifted.glb'),
    // "Lightbody Lifted '85" por Daniel Zhabotinsky (CC BY 4.0), picape 4x4 off-road
    // japonesa fictícia (generic Japanese-made 2-door lifted pickup truck).
    // Geometria final do GLB (L 5,00 m, W 2,173 m c/ retrovisores, H 1,947 m):
    // entre-eixos 2,944 m, bitola 1,583 m, rodas r=0,3537 m (pneu Ø 0,707 m, largura 0,325 m).
    rideHeight: 0.34,
    wheelbase: 2.9441,
    trackWidth: 1.5834,
    frontHalfTrack: 0.7917,
    rearHalfTrack: 0.7917,
    frontTireZ: 1.61,
    rearTireZ: -1.3342,
    wheelRadius: 0.35367,
    frontRadius: 0.35367,
    rearRadius: 0.35367,
    frontHalfTireW: 0.16247,
    rearHalfTireW: 0.16247,
    maxSteerDeg: 43.5,
    gearRatios: [3.93, 2.33, 1.45, 1.0, 0.85],
    gearMaxSpeeds: [15.0, 23.5, 33.0, 44.5, 58.0],
    gearTorque: [13.8, 10.8, 8.7, 7.1, 6.0],
    finalDrive: 4.3,
    peakLatAccel: { normal: 21.4, sport: 23.0, drift: 19.8 },
    steerRespBoost: 1.14,
    physBoxSize: [2.0, 1.5, 4.98],
    mass: 1780,
    yawInertia: 4100,
    centerOfMassOffset: [0, 0.64, 0.04],
    offRoadRetention: 0.42,
    suspTravelScale: 1.3,
    torqueProfile: 'buggy_offroad',
    contactShadowSize: [2.9, 5.65],
    headlightPos: [0.533, 0.868, 2.345],
    taillightZ: -2.312,
    taillightY: 0.976,
    // 2 ponteiras gêmeas no lado esquerdo (+x), sob o para-choque traseiro (Ø interno 0,079 m).
    exhaustTips: [
      [0.44, 0.559, -2.42],
      [0.538, 0.558, -2.425],
    ],
    exhaustPipeDiameter: 0.079,
    rearTireSmokeOffsets: [
      [-0.7917, 0.06, -1.3342],
      [0.7917, 0.06, -1.3342],
    ],
    cameraBaseDistOffset: 0.15,
  },
  bokaroo: {
    id: 'bokaroo',
    name: "Bokaroo '67",
    shortName: 'Bokaroo',
    subtitle: '4x4 · Off-road Clássico',
    standingsName: 'Você (Bokaroo)',
    // Verde-oliva militar / verde-claro: novos e distintos dos demais carros.
    swatchHex: '#556b2f',
    standingsColor: '#a3b85c',
    glbPath: getAssetUrl('models/bokaroo_67.glb'),
    // "Bokaroo '67 - Low poly model" por Daniel Zhabotinsky (CC BY 4.0), 4x4 off-road
    // clássico fictício dos anos 60 (inspirado em SUVs utilitários suburbanos, tag 'scout').
    // Geometria final do GLB (L 4,60 m, W 2,217 m c/ retrovisores, H 1,952 m):
    // entre-eixos 2,6195 m, bitola 1,5684 m, rodas r=0,3899 m (pneu Ø 0,7799 m, largura 0,3150 m).
    rideHeight: 0.3,
    wheelbase: 2.6195,
    trackWidth: 1.5684,
    frontHalfTrack: 0.78422,
    rearHalfTrack: 0.78422,
    frontTireZ: 1.4286,
    rearTireZ: -1.19093,
    wheelRadius: 0.38993,
    frontRadius: 0.38993,
    rearRadius: 0.38993,
    frontHalfTireW: 0.15752,
    rearHalfTireW: 0.15752,
    maxSteerDeg: 43.5,
    gearRatios: [3.85, 2.45, 1.62, 1.16, 0.90],
    gearMaxSpeeds: [14.5, 23.0, 32.5, 43.5, 57.0],
    gearTorque: [14.6, 11.5, 9.2, 7.6, 6.3],
    finalDrive: 4.1,
    peakLatAccel: { normal: 22.0, sport: 23.8, drift: 20.2 },
    steerRespBoost: 1.2,
    physBoxSize: [2.02, 1.5, 4.58],
    mass: 1580,
    yawInertia: 3500,
    centerOfMassOffset: [0, 0.62, 0.02],
    offRoadRetention: 0.4,
    suspTravelScale: 1.28,
    torqueProfile: 'buggy_offroad',
    contactShadowSize: [2.8, 5.25],
    headlightPos: [0.67, 1.014, 2.136],
    taillightZ: -2.158,
    taillightY: 1.09,
    // 1 ponteira única no lado direito (-x), saída lateral atrás da roda traseira direita
    // (boca em x=-0,755, y=0,569, z=-1,900; Ø interno 0,0665 m).
    exhaustTips: [[-0.772, 0.567, -1.905]],
    exhaustPipeDiameter: 0.0665,
    rearTireSmokeOffsets: [
      [-0.78422, 0.06, -1.19093],
      [0.78422, 0.06, -1.19093],
    ],
    cameraBaseDistOffset: -0.2,
  },
  shvantraveller: {
    id: 'shvantraveller',
    name: 'Shvan 92 Traveller',
    shortName: 'Shvan Traveller',
    subtitle: 'Van Motorhome · Anos 90',
    standingsName: 'Você (Shvan)',
    // Rosa-antigo/ameixa e rosa-poeira claro: novos e distintos dos 25 carros anteriores.
    swatchHex: '#a34d7f',
    standingsColor: '#f0a6ca',
    glbPath: getAssetUrl('models/shvan_92_traveller.glb'),
    // "Shvan 92 Traveller - Low poly model" por Daniel Zhabotinsky (CC BY 4.0),
    // van/motorhome anos 90 (base Shvan '92 com kit Traveller: teto alto, saias e estepe).
    // Geometria final do GLB (L 5,184 m, W 2,349 m c/ retrovisores, H 2,107 m):
    // entre-eixos 3,1353 m, bitola 1,7056 m, rodas r=0,350 m (pneu Ø 0,700 m, largura 0,316 m).
    rideHeight: 0.26,
    wheelbase: 3.1353,
    trackWidth: 1.7056,
    frontHalfTrack: 0.85282,
    rearHalfTrack: 0.85282,
    frontTireZ: 1.80406,
    rearTireZ: -1.3312,
    wheelRadius: 0.35,
    frontRadius: 0.35,
    rearRadius: 0.35,
    frontHalfTireW: 0.15783,
    rearHalfTireW: 0.15783,
    maxSteerDeg: 42.5,
    gearRatios: [3.06, 1.63, 1.0, 0.7],
    gearMaxSpeeds: [16.5, 28.0, 40.0, 50.0],
    gearTorque: [11.0, 8.6, 6.7, 5.4],
    finalDrive: 3.42,
    peakLatAccel: { normal: 20.2, sport: 21.8, drift: 18.9 },
    steerRespBoost: 1.08,
    physBoxSize: [2.08, 1.82, 5.18],
    mass: 2050,
    yawInertia: 5200,
    centerOfMassOffset: [0, 0.66, 0.08],
    offRoadRetention: 0.28,
    suspTravelScale: 1.2,
    torqueProfile: 'v8_muscle',
    contactShadowSize: [2.92, 5.78],
    headlightPos: [0.663, 0.96, 2.405],
    taillightZ: -2.39,
    taillightY: 0.87,
    // 2 ponteiras gêmeas no lado esquerdo (+x), saída inclinada atrás da roda traseira
    // esquerda (bocas em x=0,896, y=0,376, z=-2,057 e z=-1,964; Ø interno 0,0597 m).
    exhaustTips: [
      [0.896, 0.376, -2.057],
      [0.896, 0.376, -1.964],
    ],
    exhaustPipeDiameter: 0.0597,
    rearTireSmokeOffsets: [
      [-0.85282, 0.06, -1.3312],
      [0.85282, 0.06, -1.3312],
    ],
    cameraBaseDistOffset: 0.25,
  },
  eugene: {
    id: 'eugene',
    name: "Eugene MK6 '65",
    shortName: 'Eugene MK6',
    subtitle: '2.8 · SUV 4x4 Clássico',
    standingsName: 'Você (Eugene)',
    // Framboesa / rosa-antigo: novos e distintos dos demais carros.
    swatchHex: '#db2777',
    standingsColor: '#f9a8d4',
    glbPath: getAssetUrl('models/eugene_mk6.glb'),
    // "Eugene MK6 '65 - Low poly model" por Daniel Zhabotinsky (CC BY 4.0), SUV 4x4
    // clássico dos anos 60 (2 portas, entre-eixos alongado, LHD).
    // Geometria final do GLB normalizado (L 4,40 m, W 1,906 m c/ retrovisores, H 1,898 m):
    // entre-eixos 2,9347 m, bitola 1,4083 m (simetrizada), rodas r=0,37417 m
    // (pneu Ø 0,7483 m, largura 0,3182 m), vão livre da carroceria 0,2129 m.
    rideHeight: 0.28,
    wheelbase: 2.93467,
    trackWidth: 1.40829,
    frontHalfTrack: 0.70415,
    rearHalfTrack: 0.70415,
    frontTireZ: 1.5258,
    rearTireZ: -1.40887,
    wheelRadius: 0.37417,
    frontRadius: 0.37417,
    rearRadius: 0.37417,
    frontHalfTireW: 0.1591,
    rearHalfTireW: 0.1591,
    maxSteerDeg: 43.5,
    gearRatios: [3.7, 2.25, 1.48, 1.0, 0.82],
    gearMaxSpeeds: [12.9, 21.2, 32.3, 47.7, 58.2],
    gearTorque: [13.2, 10.3, 8.3, 6.9, 5.8],
    finalDrive: 3.9,
    peakLatAccel: { normal: 21.8, sport: 23.6, drift: 20.0 },
    steerRespBoost: 1.16,
    physBoxSize: [1.88, 1.5, 4.4],
    mass: 1600,
    yawInertia: 3200,
    centerOfMassOffset: [0, 0.6, 0.02],
    offRoadRetention: 0.4,
    suspTravelScale: 1.28,
    torqueProfile: 'buggy_offroad',
    contactShadowSize: [2.05, 4.9],
    // Faróis redondos em ±0,353, y 1,002, z 1,926 (lente) / 1,946 (vidro).
    headlightPos: [0.353, 1.0017, 1.9458],
    // Lanternas de freio redondas em x ±0,517, y 0,676, face z −2,157.
    taillightZ: -2.157,
    taillightY: 0.6758,
    // 1 ponteira única no lado esquerdo (+x), saída lateral atrás da roda traseira
    // esquerda (boca em x=0,7555, y=0,4534, z=−1,8953; Ø interno 0,0667 m).
    exhaustTips: [[0.7555, 0.4534, -1.8953]],
    exhaustPipeDiameter: 0.0667,
    rearTireSmokeOffsets: [
      [-0.70415, 0.06, -1.40887],
      [0.70415, 0.06, -1.40887],
    ],
    cameraBaseDistOffset: -0.2,
  },
  shvancustom: {
    id: 'shvancustom',
    name: 'Shvan 92 Custom',
    shortName: 'Shvan Custom',
    subtitle: 'V8 5.7 · Van Custom',
    standingsName: 'Você (Shvan Custom)',
    // Ametista escuro / lilás neon: novos e distintos dos 27 carros atuais.
    swatchHex: '#4a044e',
    standingsColor: '#f0abfc',
    glbPath: getAssetUrl('models/shvan_92_custom.glb'),
    // "Shvan 92 Custom - Low poly model" por Daniel Zhabotinsky (CC BY 4.0), 25.155 tris.
    // Van de painel custom anos 90 (base Shvan '92 com kit Infvan: saias, air dam, spoiler
    // de teto, bullbar agressivo, rodas custom). Geometria medida do GLB final (bbox
    // centralizado em X/Z): L 5,013 m, W 2,348 m c/ retrovisores (carroceria 2,040 m),
    // H 2,018 m; entre-eixos 3,1352 m, bitola 1,7056 m, rodas r=0,350 m (Ø 0,700 m x 0,316 m).
    rideHeight: 0.24,
    wheelbase: 3.13524,
    trackWidth: 1.70564,
    frontHalfTrack: 0.85282,
    rearHalfTrack: 0.85282,
    frontTireZ: 1.71871,
    rearTireZ: -1.41653,
    wheelRadius: 0.35,
    frontRadius: 0.35,
    rearRadius: 0.35,
    frontHalfTireW: 0.15784,
    rearHalfTireW: 0.15784,
    maxSteerDeg: 43.5,
    gearRatios: [3.25, 2.05, 1.46, 1.10, 0.82],
    gearMaxSpeeds: [14.2, 22.6, 31.8, 42.2, 56.5],
    gearTorque: [18.8, 14.3, 10.9, 8.6, 6.9],
    finalDrive: 3.55,
    peakLatAccel: { normal: 21.6, sport: 23.3, drift: 19.9 },
    steerRespBoost: 1.10,
    physBoxSize: [2.04, 1.62, 5.0],
    mass: 1920,
    yawInertia: 4600,
    centerOfMassOffset: [0, 0.68, 0.05],
    offRoadRetention: 0.20,
    suspTravelScale: 1.08,
    torqueProfile: 'v8_muscle',
    contactShadowSize: [3.02, 5.55],
    // 4 lentes retangulares (2 por lado): interna ±0,583 e externa ±0,743, y≈0,961;
    // frente do vidro z≈2,348 (coordenadas já centralizadas no bbox).
    headlightPos: [0.663, 0.961, 2.35],
    taillightZ: -2.45,
    taillightY: 0.90,
    // 2 ponteiras gêmeas no lado esquerdo (+x), saída lateral-traseira atrás da roda
    // traseira esquerda (bocas em x=0,861, y=0,384, z=-2,129 e z=-2,036; Ø externo
    // 0,0749 m, Ø interno do lábio 0,0604 m).
    exhaustTips: [
      [0.861, 0.384, -2.129],
      [0.861, 0.384, -2.036],
    ],
    exhaustPipeDiameter: 0.0604,
    rearTireSmokeOffsets: [
      [-0.85282, 0.06, -1.41653],
      [0.85282, 0.06, -1.41653],
    ],
    cameraBaseDistOffset: 0.2,
  },
  conquer: {
    id: 'conquer',
    name: "Conquer '89 Pickup",
    shortName: 'Conquer',
    subtitle: 'V8 · Picape Anos 80',
    standingsName: 'Você (Conquer)',
    // Turquesa/teal oitentista / creme-amarelo claro: novos e distintos dos 28 carros atuais.
    swatchHex: '#14b8a6',
    standingsColor: '#fef9c3',
    glbPath: getAssetUrl('models/conquer_89_pickup.glb'),
    // "Conquer '89 Pickup - Low poly model" por Daniel Zhabotinsky (CC BY 4.0), 21.129 tris.
    // Picape leve de 2 portas (LUV) V8 RWD anos 80; rodas 5 furos fundidas no pneu.
    // Geometria final do GLB normalizado (L 5,00 m, W 2,011 m c/ retrovisores, H 1,764 m):
    // entre-eixos 2,8884 m, bitola 1,3532 m (simetrizada), rodas r=0,33537 m
    // (pneu Ø 0,6707 m, largura 0,2549 m), vão livre da carroceria 0,2172 m.
    rideHeight: 0.2,
    wheelbase: 2.88836,
    trackWidth: 1.35322,
    frontHalfTrack: 0.67661,
    rearHalfTrack: 0.67661,
    frontTireZ: 1.67051,
    rearTireZ: -1.21785,
    wheelRadius: 0.33537,
    frontRadius: 0.33537,
    rearRadius: 0.33537,
    frontHalfTireW: 0.12746,
    rearHalfTireW: 0.12746,
    maxSteerDeg: 43.5,
    gearRatios: [3.55, 2.18, 1.48, 1.08, 0.84],
    gearMaxSpeeds: [13.5, 22.0, 32.4, 44.3, 57.0],
    gearTorque: [15.6, 12.4, 10.0, 8.4, 7.0],
    finalDrive: 4.49,
    peakLatAccel: { normal: 21.6, sport: 23.2, drift: 20.0 },
    steerRespBoost: 1.12,
    physBoxSize: [1.9, 1.5, 5.0],
    mass: 1680,
    yawInertia: 3800,
    centerOfMassOffset: [0, 0.58, 0.04],
    offRoadRetention: 0.22,
    suspTravelScale: 1.12,
    torqueProfile: 'v8_muscle',
    contactShadowSize: [2.55, 5.6],
    // 2 faróis retangulares sealed-beam (lente x ±0,551, y 0,805, centro z 2,348; vidro até z 2,393).
    headlightPos: [0.5505, 0.8046, 2.393],
    // Lanternas verticais no canto traseiro (x ±0,716, y 0,857, lente z -2,354; vidro z -2,389).
    taillightZ: -2.354,
    taillightY: 0.857,
    // 2 ponteiras gêmeas slash-cut no lado DIREITO (-x), sob o para-choque traseiro
    // (bocas em x -0,401 e -0,489, y 0,435, z -2,243 / -2,238; Ø interno 0,0674 m).
    exhaustTips: [
      [-0.401, 0.435, -2.243],
      [-0.489, 0.436, -2.238],
    ],
    exhaustPipeDiameter: 0.0674,
    rearTireSmokeOffsets: [
      [-0.67661, 0.06, -1.21785],
      [0.67661, 0.06, -1.21785],
    ],
    cameraBaseDistOffset: 0.05,
  },
  fairheavensw80: {
    id: 'fairheavensw80',
    name: "Fairheaven SW '80",
    shortName: 'Fairheaven SW',
    subtitle: 'V8 5.0 · Perua Anos 80',
    standingsName: 'Você (Fairheaven)',
    // Azul-cobalto / azul-claro: novos e distintos dos 29 carros atuais.
    swatchHex: '#1d4ed8',
    standingsColor: '#93c5fd',
    glbPath: getAssetUrl('models/fairheaven_sw_80.glb'),
    // "Fairheaven SW '80 - Low poly model" por Daniel Zhabotinsky (CC BY 4.0),
    // 23.231 tris. Perua/station wagon 1980 fictícia com frisos woody, bagageiro de teto,
    // 4 faróis retangulares e V8. Geometria medida do GLB final (bbox centralizado em X/Z):
    // L 5,0013 m, W 1,8323 m c/ retrovisores (carroceria 1,7661 m), H 1,3971 m (c/ roofrack;
    // teto 1,3489 m), entre-eixos 2,6516 m, bitola 1,4640 m (simetrizada), rodas r=0,30308 m
    // (pneu Ø 0,6062 m, largura 0,2239 m).
    rideHeight: 0.17,
    wheelbase: 2.65163,
    trackWidth: 1.464,
    frontHalfTrack: 0.732,
    rearHalfTrack: 0.732,
    frontTireZ: 1.43357,
    rearTireZ: -1.21805,
    wheelRadius: 0.30308,
    frontRadius: 0.30308,
    rearRadius: 0.30308,
    frontHalfTireW: 0.11197,
    rearHalfTireW: 0.11197,
    maxSteerDeg: 44.5,
    gearRatios: [2.45, 1.50, 1.00, 0.68],
    gearMaxSpeeds: [15.5, 25.5, 37.5, 56.5],
    gearTorque: [17.2, 12.7, 9.5, 6.9],
    finalDrive: 4.10,
    peakLatAccel: { normal: 21.0, sport: 22.5, drift: 19.5 },
    steerRespBoost: 1.12,
    physBoxSize: [1.86, 1.28, 5.0],
    mass: 1660,
    yawInertia: 3850,
    centerOfMassOffset: [0, 0.52, 0.04],
    offRoadRetention: 0.18,
    suspTravelScale: 1.06,
    torqueProfile: 'v8_muscle',
    contactShadowSize: [2.86, 5.58],
    // 4 faróis retangulares (2 por lado): interno x ±0,500 e externo x ±0,673, y≈0,680.
    headlightPos: [0.671, 0.686, 2.31],
    taillightZ: -2.37,
    taillightY: 0.66,
    // 2 ponteiras traseiras simétricas (bocas medidas em x=±0,404, y=0,262, z=-2,328;
    // Ø interno 0,0543 m, Ø externo do lábio 0,0615 m).
    exhaustTips: [
      [-0.4042, 0.2619, -2.3277],
      [0.4042, 0.2619, -2.3277],
    ],
    exhaustPipeDiameter: 0.05426,
    rearTireSmokeOffsets: [
      [-0.732, 0.06, -1.21805],
      [0.732, 0.06, -1.21805],
    ],
    cameraBaseDistOffset: 0.15,
  },
  fairheavensw84: {
    id: 'fairheavensw84',
    name: "Fairheaven SW '84",
    shortName: 'Fairheaven SW 84',
    subtitle: 'V8 5.0 · Perua 1984',
    standingsName: 'Você (Fairheaven 84)',
    // Cinza-ardósia / amarelo-manteiga: par NOVO, conferido no arquivo real contra
    // TODOS os carros atuais (as propostas #14b8a6 e #99f6e4/#fef9c3 colidiam com
    // conquer #14b8a6/#fef9c3 e canyon #99f6e4). #6b7280 e #fef08a não existem em
    // nenhum swatch/standings do jogo.
    swatchHex: '#6b7280',
    standingsColor: '#fef08a',
    glbPath: getAssetUrl('models/fairheaven_sw_84.glb'),
    // "Fairheaven SW '84 - Low poly model" por Daniel Zhabotinsky (CC BY 4.0),
    // perua/station wagon 1984 fictícia (facelift da plataforma Fairheaven, V8 5.0).
    // Geometria medida no GLB final (escala nativa 1,000, bbox centralizado em X/Z):
    // L 5,0278 m, W 1,8556 m c/ espelhos (carroceria 1,7660 m), H 1,3973 m c/ roofrack
    // (teto 1,3489 m), entre-eixos 2,65163 m (diant. z +1,44180 / tras. z −1,20983),
    // bitola 1,46372 m (simetrizada ±0,73186), rodas r 0,30308 m (Ø 0,60617 m,
    // largura 0,22275 m, centros y 0,30308).
    rideHeight: 0.17,
    wheelbase: 2.65163,
    trackWidth: 1.46372,
    frontHalfTrack: 0.73186,
    rearHalfTrack: 0.73186,
    frontTireZ: 1.4418,
    rearTireZ: -1.20983,
    wheelRadius: 0.30308,
    frontRadius: 0.30308,
    rearRadius: 0.30308,
    frontHalfTireW: 0.11138,
    rearHalfTireW: 0.11138,
    maxSteerDeg: 44.5,
    gearRatios: [2.45, 1.50, 1.00, 0.68],
    gearMaxSpeeds: [15.3, 25.2, 37.2, 57.0], // top 57,0 m/s = 205,2 km/h
    gearTorque: [17.4, 12.8, 9.6, 6.9],
    finalDrive: 4.10,
    peakLatAccel: { normal: 21.0, sport: 22.6, drift: 19.5 },
    steerRespBoost: 1.12,
    physBoxSize: [1.86, 1.28, 5.03],
    mass: 1650,
    yawInertia: 3850,
    centerOfMassOffset: [0, 0.52, 0.04],
    offRoadRetention: 0.18,
    suspTravelScale: 1.06,
    torqueProfile: 'v8_muscle',
    contactShadowSize: [2.86, 5.60],
    // 4 faróis retangulares (2 por lado): externo x ±0,6793, y 0,6764, vidro z 2,1708;
    // interno x ±0,5200, y 0,6764, vidro z 2,2106.
    headlightPos: [0.6793, 0.6764, 2.1708],
    // Lanternas traseiras: faces z ≈ −2,36, y ±0,65, altura 0,55..0,76.
    taillightZ: -2.36,
    taillightY: 0.67,
    // Escape duplo simétrico: bocas em (±0,4042, 0,2619, −2,3195), Ø interno 0,0543 m.
    exhaustTips: [
      [-0.4042, 0.2619, -2.3195],
      [0.4042, 0.2619, -2.3195],
    ],
    exhaustPipeDiameter: 0.0543,
    rearTireSmokeOffsets: [
      [-0.73186, 0.06, -1.20983],
      [0.73186, 0.06, -1.20983],
    ],
    cameraBaseDistOffset: 0.15,
  },
  shvan92: {
    id: 'shvan92',
    name: "Shvan '92",
    shortName: 'Shvan',
    subtitle: 'V8 · Van de Painel',
    standingsName: "Você (Shvan '92)",
    // Azul-petróleo escuro / azul-gelo: novos e distintos dos 30 carros atuais.
    swatchHex: '#1b4965',
    standingsColor: '#a8dadc',
    glbPath: getAssetUrl('models/shvan_92.glb'),
    // "Shvan '92 - Low poly model" por Daniel Zhabotinsky (CC BY 4.0), van de painel
    // genérica anos 90 (pintura preta autoral, 23.045 tris). Geometria medida do GLB final
    // (bbox centralizado em X/Z, L normalizado para 5,184 m como o Traveller):
    // L 5,184 x W 2,4853 (c/ retrovisores; carroceria 2,058) x H 2,0308 m;
    // entre-eixos 3,3175 m, bitola 1,7544 m (simetrizada), rodas r=0,37035 m
    // (pneu Ø 0,7407 m, largura 0,2823 m).
    rideHeight: 0.25,
    wheelbase: 3.31754,
    trackWidth: 1.75444,
    frontHalfTrack: 0.87722,
    rearHalfTrack: 0.87722,
    frontTireZ: 1.87903,
    rearTireZ: -1.43851,
    wheelRadius: 0.37035,
    frontRadius: 0.37035,
    rearRadius: 0.37035,
    frontHalfTireW: 0.14116,
    rearHalfTireW: 0.14116,
    maxSteerDeg: 42.5,
    gearRatios: [3.33, 2.09, 1.52, 1.2, 0.98],
    gearMaxSpeeds: [16.0, 25.5, 35.0, 44.5, 54.0],
    gearTorque: [13.8, 10.9, 8.7, 7.1, 5.8],
    finalDrive: 3.42,
    peakLatAccel: { normal: 20.9, sport: 22.5, drift: 19.4 },
    steerRespBoost: 1.08,
    physBoxSize: [2.08, 1.7, 5.16],
    mass: 1950,
    yawInertia: 5000,
    centerOfMassOffset: [0, 0.63, 0.06],
    offRoadRetention: 0.26,
    suspTravelScale: 1.16,
    torqueProfile: 'v8_muscle',
    contactShadowSize: [2.98, 5.6],
    // 4 faróis retangulares quad-lamps (2 por lado): interno ±0,606 e externo ±0,777,
    // y≈1,018; frente do vidro z≈2,545 (coordenadas medidas no GLB final).
    headlightPos: [0.703, 1.018, 2.545],
    // Lanternas traseiras: freio ±0,794, y 0,922, face z≈−2,558; ré y≈1,026.
    taillightZ: -2.55,
    taillightY: 0.922,
    // 2 ponteiras gêmeas no lado esquerdo (+x), atrás da roda traseira esquerda
    // (bocas em x=0,947, y=0,398, z=−2,206 e z=−2,108; Ø interno 0,0632 m).
    exhaustTips: [
      [0.947, 0.398, -2.206],
      [0.947, 0.398, -2.108],
    ],
    exhaustPipeDiameter: 0.0632,
    rearTireSmokeOffsets: [
      [-0.87722, 0.06, -1.43851],
      [0.87722, 0.06, -1.43851],
    ],
    cameraBaseDistOffset: 0.25,
  },
  doutrive: {
    id: 'doutrive',
    name: "Doutrive '78",
    shortName: 'Doutrive',
    subtitle: 'V8 · Picape Esportiva',
    standingsName: 'Você (Doutrive)',
    // Laranja vivo / âmbar-dourado claro: novos e distintos dos 31 carros atuais
    // (os tons de laranja existentes são escuros: phoenix #b45309 e lightbody #c2410c).
    swatchHex: '#ff7f00',
    standingsColor: '#ffd166',
    glbPath: getAssetUrl('models/doutrive_78.glb'),
    // "Doutrive '78 - Low poly model" por Daniel Zhabotinsky (CC BY 4.0),
    // 24.580 tris. Picape esportiva/derby fictícia dos anos 70 com gaiola interna.
    // Geometria medida do GLB final (L normalizado 4,95 m, bbox centralizado em X/Z):
    // L 4,95 x W 1,8377 (c/ retrovisores; carroceria 1,7816) x H 1,4656 m (faróis aux. do
    // rollbar; teto 1,3525 m), entre-eixos 2,86967 m, bitola 1,53218 m (simetrizada),
    // rodas r=0,30132 m (Ø 0,6026 m, largura 0,2227 m).
    rideHeight: 0.17,
    wheelbase: 2.86967,
    trackWidth: 1.53218,
    frontHalfTrack: 0.76609,
    rearHalfTrack: 0.76609,
    frontTireZ: 1.47761,
    rearTireZ: -1.39206,
    wheelRadius: 0.30132,
    frontRadius: 0.30132,
    rearRadius: 0.30132,
    frontHalfTireW: 0.11135,
    rearHalfTireW: 0.11135,
    maxSteerDeg: 44.0,
    gearRatios: [3.40, 2.24, 1.58, 1.16, 0.92],
    gearMaxSpeeds: [16.8, 27.0, 38.0, 49.5, 61.0],
    gearTorque: [16.4, 13.3, 10.8, 9.0, 7.5],
    // Ajustado de 3.55 -> 2.97 para compensar o raio real 0,30132 m (o spec original
    // assumia r=0,36): mantém ~6,0-6,3 mil RPM no corte de cada marcha.
    finalDrive: 2.97,
    peakLatAccel: { normal: 21.6, sport: 23.4, drift: 20.1 },
    steerRespBoost: 1.12,
    physBoxSize: [1.9, 1.28, 4.92],
    mass: 1520,
    yawInertia: 3550,
    centerOfMassOffset: [0, 0.56, 0.04],
    offRoadRetention: 0.16,
    suspTravelScale: 1.06,
    torqueProfile: 'v8_muscle',
    contactShadowSize: [2.7, 5.4],
    // 2 faróis redondos (lentes x ±0,6466, y 0,7024, z 2,119..2,157; centro 2,138).
    headlightPos: [0.6466, 0.7024, 2.16],
    // Cluster traseiro vertical no canto (freio/reversão/seta em y 0,535..0,759, z ≈ -2,316).
    taillightZ: -2.316,
    taillightY: 0.645,
    // 2 ponteiras side-exit no lado ESQUERDO (+x), atrás da cabine
    // (bocas em x=0,7403, y=0,2209, z=-0,7940 / -0,7104; Ø interno 0,0493 m).
    exhaustTips: [
      [0.7403, 0.2209, -0.794],
      [0.7403, 0.2209, -0.7104],
    ],
    exhaustPipeDiameter: 0.0493,
    rearTireSmokeOffsets: [
      [-0.76609, 0.06, -1.39206],
      [0.76609, 0.06, -1.39206],
    ],
    cameraBaseDistOffset: 0.0,
  },
  negotiator: {
    id: 'negotiator',
    name: "Negotiator '80",
    shortName: 'Negotiator',
    subtitle: 'V8 5.0 · Sedã Americano',
    standingsName: 'Você (Negotiator)',
    // Verde-detective escuro / verde-menta claro: novos e distintos dos demais carros.
    swatchHex: '#0d3b2e',
    standingsColor: '#86efac',
    glbPath: getAssetUrl('models/negotiator_80.glb'),
    // "Negotiator '80 - Low poly model" por Daniel Zhabotinsky (CC BY 4.0), 19.764 tris.
    // Sedã americano anos 80 inspirado em sedan policial americano dos anos 70
    // (pintura verde-detective). Geometria medida do GLB final (escala nativa 1,000):
    // L 4,940 m, W 1,875 m c/ espelhos (carroceria 1,806 m), H 1,391 m,
    // entre-eixos 2,6496 m, bitola 1,5027 m, rodas r=0,30895 m
    // (pneu Ø 0,6179 m, largura 0,2070 m), vão livre 0,178 m.
    rideHeight: 0.17,
    wheelbase: 2.64959,
    trackWidth: 1.50274,
    frontHalfTrack: 0.75137,
    rearHalfTrack: 0.75137,
    frontTireZ: 1.41896,
    rearTireZ: -1.23063,
    wheelRadius: 0.30895,
    frontRadius: 0.30895,
    rearRadius: 0.30895,
    frontHalfTireW: 0.1035,
    rearHalfTireW: 0.1035,
    maxSteerDeg: 44.0,
    gearRatios: [2.84, 1.60, 1.00, 0.70],
    gearMaxSpeeds: [15.0, 26.0, 41.0, 54.0],
    gearTorque: [14.6, 11.1, 8.7, 6.8],
    // Ajustado de 3.27 -> 3.51 para compensar o raio real 0,30895 m (o spec original
    // assumia r=0,3316): mantém ~3,8-4,3 mil RPM nos cortes de marcha.
    finalDrive: 3.51,
    peakLatAccel: { normal: 20.5, sport: 22.3, drift: 19.2 },
    steerRespBoost: 1.12,
    physBoxSize: [1.81, 1.24, 4.88],
    mass: 1650,
    yawInertia: 3700,
    centerOfMassOffset: [0, 0.52, 0.05],
    offRoadRetention: 0.05,
    suspTravelScale: 1.02,
    torqueProfile: 'v8_muscle',
    contactShadowSize: [2.53, 5.38],
    // 4 faróis retangulares sealed-beam (2 por lado): externos x ±0,6127,
    // internos x ±0,4268, y 0,6633, lente z ≈2,202/2,207 (frente até z 2,219).
    headlightPos: [0.6127, 0.6633, 2.22],
    // Lanternas traseiras: freios x ±0,365..0,731, y 0,6237, lente z ≈ -2,228..-2,268.
    taillightZ: -2.263,
    taillightY: 0.624,
    // 1 ponteira única no lado ESQUERDO (+x), sob o para-choque traseiro
    // (boca +0,3927, 0,2665, -2,0873; Ø interno 0,0527 m).
    exhaustTips: [
      [0.39266, 0.2665, -2.0873],
    ],
    exhaustPipeDiameter: 0.05273,
    rearTireSmokeOffsets: [
      [-0.75137, 0.06, -1.23063],
      [0.75137, 0.06, -1.23063],
    ],
    cameraBaseDistOffset: 0.2,
  },
  apx: {
    id: 'apx',
    name: "APX '70",
    shortName: 'APX',
    subtitle: 'V8 5.0 · Wedge Concept 70s',
    standingsName: 'Você (APX)',
    // Cobalto profundo / verde-limão pastel: novos e distintos dos demais carros
    // e das cores reservadas/pendentes do pipeline.
    swatchHex: '#0e10b8',
    standingsColor: '#caf391',
    glbPath: getAssetUrl('models/apx_70.glb'),
    // "APX '70 - Low poly model" por Daniel Zhabotinsky (CC BY 4.0), concept car
    // americano dos anos 70 em cunha (wedge, usa, conceptcar), V8 dianteiro RWD.
    // Geometria medida no GLB final (escala nativa 1.0):
    // L 4,46292 m, W 1,84576 m c/ retrovisores (carroceria 1,82068 m), H 1,10769 m,
    // entre-eixos 2,718222 m, bitola 1,462066 m (simetrizada ±0,731033), rodas
    // r=0,340128 m (Ø 0,680256 m x 0,25580 m), aro Ø 0,4964 m.
    rideHeight: 0.125,
    wheelbase: 2.718222,
    trackWidth: 1.462066,
    frontHalfTrack: 0.731033,
    rearHalfTrack: 0.731033,
    frontTireZ: 1.206906,
    rearTireZ: -1.511316,
    wheelRadius: 0.340128,
    frontRadius: 0.340128,
    rearRadius: 0.340128,
    frontHalfTireW: 0.1279,
    rearHalfTireW: 0.1279,
    maxSteerDeg: 44.5,
    // Câmbio manual 5 marchas (esportivo de época): ~6.200 rpm em todas as marchas
    // no fim de curso (r=0,340128 m, finalDrive 3,60; throttle cheio ~6.650 rpm).
    gearRatios: [3.3, 2.08, 1.45, 1.08, 0.925],
    gearMaxSpeeds: [17.4, 27.5, 39.5, 53.0, 62.0],
    gearTorque: [16.0, 12.6, 9.9, 8.0, 6.5],
    finalDrive: 3.6,
    peakLatAccel: { normal: 22.3, sport: 24.3, drift: 20.7 },
    steerRespBoost: 1.2,
    physBoxSize: [1.88, 1.14, 4.46],
    mass: 1420,
    yawInertia: 2850,
    centerOfMassOffset: [0, 0.46, 0.03],
    offRoadRetention: 0.12,
    suspTravelScale: 1.02,
    torqueProfile: 'v8_muscle',
    contactShadowSize: [2.74, 5.06],
    // Faróis principais: pod no Body em ±0,6615 / y 0,6643, abertura frontal z≈2,0413
    // (sem malha de lente; tampa Headlights_Covers é pintura da carroceria).
    headlightPos: [0.6615, 0.6643, 2.04],
    // Lanternas traseiras em barras: freio sup. y 0,5770 face z −2,1506; freio inf.
    // y 0,5027 face z −2,1351; ré ±0,2638 y 0,5770 face z −2,1534. Sem setas.
    taillightZ: -2.15,
    taillightY: 0.577,
    // 2 ponteiras traseiras espelhadas: boca aberta real em (±0,5255, 0,2886, −2,103)
    // (centro do tubo ±0,5255, 0,2901, −2,0589), Ø interno 0,0722 m, inclinação 2°.
    exhaustTips: [
      [-0.5255, 0.2886, -2.103],
      [0.5255, 0.2886, -2.103],
    ],
    exhaustPipeDiameter: 0.0722,
    rearTireSmokeOffsets: [
      [-0.731033, 0.06, -1.511316],
      [0.731033, 0.06, -1.511316],
    ],
    cameraBaseDistOffset: -0.28,
  },
  trinity: {
    id: 'trinity',
    name: "Trinity '03",
    shortName: 'Trinity',
    subtitle: 'V8 4.6 · Sedã Esportivo 2003',
    standingsName: 'Você (Trinity)',
    // Turquesa-vivo / ciano-elétrico claro: conferido no arquivo real, sem colisão
    // com os demais carros (inclui shvancustom #4a044e/#f0abfc, fairheavensw80
    // #1d4ed8/#93c5fd, shvan92 #1b4965/#a8dadc, eugene #db2777/#f9a8d4,
    // conquer #14b8a6/#fef9c3, doutrive #ff7f00/#ffd166, negotiator #0d3b2e/#86efac,
    // apx #0e10b8/#caf391).
    swatchHex: '#0fb5b5',
    standingsColor: '#7df9ff',
    glbPath: getAssetUrl('models/trinity_03.glb'),
    // "Trinity '03 - Low Poly model" por Daniel Zhabotinsky (CC BY 4.0), sedã
    // esportivo americano fictício dos anos 2000 (silhueta baixa/larga, para-lamas
    // alargados; 19.612 tris). Geometria medida no GLB FINAL (normalizado para
    // L = 4,70 m, ×1,060052 sobre a fonte 4,4337 m, bbox centralizada em X/Z):
    // L 4,700 m, W 2,0111 m c/ retrovisores (carroceria 1,768 m), H 1,3941 m,
    // entre-eixos 2,80221 m (diant. z +1,51159 / tras. z −1,29062), bitola
    // 1,50330 m (simetrizada ±0,75165), rodas r 0,32128 m (Ø 0,64256 m, largura
    // 0,2650 m, centros y 0,32128), vão livre do body 0,1175 m.
    rideHeight: 0.12,
    wheelbase: 2.80221,
    trackWidth: 1.50330,
    frontHalfTrack: 0.75165,
    rearHalfTrack: 0.75165,
    frontTireZ: 1.51159,
    rearTireZ: -1.29062,
    wheelRadius: 0.32128,
    frontRadius: 0.32128,
    rearRadius: 0.32128,
    frontHalfTireW: 0.1325,
    rearHalfTireW: 0.1325,
    maxSteerDeg: 45.0,
    gearRatios: [3.36, 2.10, 1.48, 1.10, 0.78],
    gearMaxSpeeds: [14.2, 22.7, 32.1, 43.3, 61.0],
    gearTorque: [17.8, 14.4, 11.4, 9.1, 7.4],
    finalDrive: 4.10,
    peakLatAccel: { normal: 23.2, sport: 25.3, drift: 21.2 },
    steerRespBoost: 1.24,
    physBoxSize: [1.90, 1.20, 4.70],
    mass: 1560,
    yawInertia: 3400,
    centerOfMassOffset: [0, 0.49, 0.02],
    offRoadRetention: 0.04,
    suspTravelScale: 0.9,
    torqueProfile: 'v8_muscle',
    contactShadowSize: [2.62, 5.30],
    // Farol principal: lente normalizada em x ±0,6892, y 0,6199, z 2,0404 (face
    // frontal z 2,0719). Auxiliar/superior: x ±0,6797, y 0,7248, z 2,0079 (face
    // z 2,0140). Neblinas no para-choque: x ±0,6433, y 0,3455, z 2,1912.
    headlightPos: [0.6892, 0.6199, 2.078],
    // Lanternas: lente/freio lateral em x ±0,6529, y 0,8248, z −2,102 (glass até
    // z −2,174); 3ª luz alta no centro em y 0,9987, z −2,186. Campos legados.
    taillightZ: -2.174,
    taillightY: 0.8248,
    // Escape duplo simétrico sob o para-choque traseiro: bocas em ±0,4752,
    // y 0,2901, z −2,2175, direção (0,0,−1), Ø interno 0,0606 m (Ø ext 0,0738).
    exhaustTips: [
      [-0.4752, 0.2901, -2.2175],
      [0.4752, 0.2901, -2.2175],
    ],
    exhaustPipeDiameter: 0.0606,
    rearTireSmokeOffsets: [
      [-0.75165, 0.06, -1.29062],
      [0.75165, 0.06, -1.29062],
    ],
    cameraBaseDistOffset: -0.12,
  },
  carter: {
    id: 'carter',
    name: "Carter '98",
    shortName: 'Carter',
    subtitle: 'V6 3.0 · Sedã 1998',
    standingsName: 'Você (Carter)',
    // Azul-marinho / azul-gelo claro: swatch novo e distinto dos demais carros;
    // standingsColor #bfdbfe escolhido para não colidir com o #93c5fd já usado
    // pelo fairheavensw80 (e distinto de #a8dadc/#7df9ff/#a1a1aa etc.).
    swatchHex: '#1e3a5f',
    standingsColor: '#bfdbfe',
    glbPath: getAssetUrl('models/carter_98.glb'),
    // "Carter '98 - Low Poly Model" por Daniel Zhabotinsky (CC BY 4.0), sedã
    // esportivo/luxo americano-europeu genérico do fim dos anos 90 (19.924 tris).
    // Geometria medida no GLB final (escala nativa 1,000, bbox centralizado em X/Z):
    // L 5,02280 m, W 2,09036 m c/ retrovisores (carroceria 1,87754 m), H 1,42197 m,
    // entre-eixos 2,80682 m, bitola 1,56298 m, rodas r=0,33385 m
    // (pneu Ø 0,66770 m, largura 0,25759 m), vão livre da carroceria 0,1257 m.
    rideHeight: 0.15,
    wheelbase: 2.80682,
    trackWidth: 1.56298,
    frontHalfTrack: 0.78149,
    rearHalfTrack: 0.78149,
    frontTireZ: 1.3948,
    rearTireZ: -1.41202,
    wheelRadius: 0.33385,
    frontRadius: 0.33385,
    rearRadius: 0.33385,
    frontHalfTireW: 0.1288,
    rearHalfTireW: 0.1288,
    maxSteerDeg: 44.5,
    gearRatios: [3.4, 2.1, 1.45, 1.05, 0.8],
    gearMaxSpeeds: [13.2, 21.3, 30.9, 42.7, 56.0],
    gearTorque: [14.8, 11.8, 9.5, 7.8, 6.5],
    finalDrive: 4.1,
    peakLatAccel: { normal: 20.8, sport: 22.6, drift: 19.5 },
    steerRespBoost: 1.12,
    physBoxSize: [2.04, 1.38, 5.0],
    mass: 1500,
    yawInertia: 3350,
    centerOfMassOffset: [0, 0.52, 0.1],
    offRoadRetention: 0.06,
    suspTravelScale: 1.06,
    torqueProfile: 'flat6_sport',
    contactShadowSize: [2.84, 5.62],
    // Faróis principais horizontais (lente x ±0,5055, y 0,6395, z 2,299; frente
    // da lente/capa até z 2,343/2,365); neblinas no para-choque x ±0,6547, y 0,3317, z 2,258.
    headlightPos: [0.64, 0.642, 2.34],
    // Lanternas traseiras: freio central/ré na face z ≈ -2,41, y 0,677..0,891;
    // barra de freio alta (CHMSL) em y 0,944..1,010, z ≈ -2,40..-2,34.
    taillightZ: -2.41,
    taillightY: 0.78,
    // 4 ponteiras ovais (2 por lado) embutidas no assoalho, bocas em x ±0,5098 e
    // ±0,6105, y 0,3467, z -2,4302 (interna) / -2,4108 (externa); Ø interno eq. 0,0588 m.
    exhaustTips: [
      [-0.5098, 0.3467, -2.4302],
      [-0.6105, 0.3467, -2.4108],
      [0.5098, 0.3467, -2.4302],
      [0.6105, 0.3467, -2.4108],
    ],
    exhaustPipeDiameter: 0.0588,
    rearTireSmokeOffsets: [
      [-0.78149, 0.06, -1.41202],
      [0.78149, 0.06, -1.41202],
    ],
    cameraBaseDistOffset: 0.08,
  },
  canyon: {
    id: 'canyon',
    name: "Canyon '75 Custom",
    shortName: 'Canyon',
    subtitle: 'V8 · Táxi Hot Rod Anos 70',
    standingsName: 'Você (Canyon)',
    // Orquídea/magenta elétrico + água-marinha claro: conferido no arquivo real,
    // sem colisão com os demais carros (#c026d3 e #99f6e4 não existiam).
    swatchHex: '#c026d3',
    standingsColor: '#99f6e4',
    glbPath: getAssetUrl('models/canyon_75_custom.glb'),
    // "Canyon '75 Custom - Low poly model" por Daniel Zhabotinsky (CC BY 4.0):
    // táxi americano full-size dos anos 70 levemente customizado como hot rod
    // "obeso" (não é picape). Geometria medida no GLB final (normalizado para
    // L = 5,00 m, escala 0,942617 sobre a fonte 5,30438 m; bbox centralizada em
    // X/Z): L 5,000 m, W 2,00813 m c/ retrovisores (carroceria 1,8705 m), H 1,53442 m,
    // entre-eixos 3,01007 m (diant. z +1,67894 / tras. z −1,33113), bitola 1,48684 m
    // (simetrizada ±0,74342), rodas staggered: diant. r 0,32992 m (Ø 0,65984 m,
    // largura 0,2493 m) / tras. r 0,38418 m (Ø 0,76836 m, largura 0,2789 m),
    // pinças independentes (228 tris), 22.382 tris, vão livre do diferencial 0,0506 m.
    rideHeight: 0.16,
    wheelbase: 3.01007,
    trackWidth: 1.48684,
    frontHalfTrack: 0.74342,
    rearHalfTrack: 0.74342,
    frontTireZ: 1.67894,
    rearTireZ: -1.33113,
    wheelRadius: 0.38418,
    frontRadius: 0.32992,
    rearRadius: 0.38418,
    frontHalfTireW: 0.12464,
    rearHalfTireW: 0.13947,
    maxSteerDeg: 43.5,
    gearRatios: [3.3, 2.1, 1.46, 1.08, 0.84],
    gearMaxSpeeds: [15.5, 24.5, 34.5, 46.0, 60.0],
    gearTorque: [16.0, 12.9, 10.4, 8.6, 7.0],
    finalDrive: 4.4,
    peakLatAccel: { normal: 21.0, sport: 22.6, drift: 19.6 },
    steerRespBoost: 1.08,
    physBoxSize: [1.9, 1.25, 5.0],
    mass: 1650,
    yawInertia: 4050,
    centerOfMassOffset: [0, 0.58, 0.1],
    offRoadRetention: 0.18,
    suspTravelScale: 1.05,
    torqueProfile: 'v8_muscle',
    contactShadowSize: [2.7, 5.64],
    // 4 faróis redondos: externos em x ±0,76069, internos ±0,60205, y 0,85342;
    // frente do vidro z 2,41129 (centro da lente z 2,39885, flares z 2,44541).
    headlightPos: [0.76069, 0.85342, 2.411],
    // Lanternas traseiras redondas (3 empilhadas): freio no meio (x ±0,78105,
    // y 0,71778, face z −2,38823); ré acima (y 0,82099) e seta âmbar abaixo
    // (y 0,63605, lente embutida no Bottom, sem material emissivo próprio).
    taillightZ: -2.38823,
    taillightY: 0.71778,
    // 2 ponteiras traseiras simétricas sob o para-choque: bocas em ±0,47451,
    // y 0,2164, z −2,4217; Ø interno 0,07418 m (Ø ext 0,08427 m), saída −Z.
    exhaustTips: [
      [-0.47451, 0.2164, -2.4217],
      [0.47451, 0.2164, -2.4217],
    ],
    exhaustPipeDiameter: 0.07418,
    rearTireSmokeOffsets: [
      [-0.74342, 0.06, -1.33113],
      [0.74342, 0.06, -1.33113],
    ],
    cameraBaseDistOffset: 0.1,
  },
  fairheavenlt: {
    id: 'fairheavenlt',
    name: "Fairheaven LT '80",
    shortName: 'Fairheaven LT',
    subtitle: 'V8 5.0 · Sedã Anos 80',
    standingsName: 'Você (Fairheaven LT)',
    // Ameixa-velho / salmão-claro: par NOVO, conferido no arquivo real contra todos os
    // carros atuais — o swatch proposto #6b7280 colidia com o Fairheaven SW '84
    // (#6b7280/#fef08a) e #fde047 ficava perto de #ffd166 (Doutrive); este par tem
    // folga mínima de 59,4 (swatch) e 37,2 (standings) no RGB.
    swatchHex: '#6b405c',
    standingsColor: '#ffa8a8',
    glbPath: getAssetUrl('models/fairheaven_lt_80.glb'),
    // "Fairheaven LT '80 - Low poly model" por Daniel Zhabotinsky (CC BY 4.0), 19.703 tris.
    // Sedã americano genérico "downsized" da era CAFE (1980), 4 portas, plataforma da
    // Fairheaven SW '80. Geometria medida do GLB final (centralizado em X/Z, escala 1,000):
    // L 5,00125 m, W 1,83233 m c/ frisos (carroceria 1,7661 m, sem retrovisores), H 1,34882 m,
    // entre-eixos 2,65162 m, bitola 1,464 m (simetrizada ±0,732), rodas r=0,30308 m
    // (pneu Ø 0,60617 m, largura 0,22392 m, half 0,11196 m), cardã central no assoalho.
    rideHeight: 0.17,
    wheelbase: 2.65162,
    trackWidth: 1.464,
    frontHalfTrack: 0.732,
    rearHalfTrack: 0.732,
    frontTireZ: 1.43357,
    rearTireZ: -1.21805,
    wheelRadius: 0.30308,
    frontRadius: 0.30308,
    rearRadius: 0.30308,
    frontHalfTireW: 0.11196,
    rearHalfTireW: 0.11196,
    maxSteerDeg: 44.5,
    gearRatios: [2.45, 1.50, 1.00, 0.68],
    gearMaxSpeeds: [15.5, 25.5, 38.0, 57.5],
    gearTorque: [17.6, 13.0, 9.7, 7.1],
    finalDrive: 3.95,
    peakLatAccel: { normal: 21.3, sport: 22.9, drift: 19.8 },
    steerRespBoost: 1.14,
    physBoxSize: [1.86, 1.26, 4.98],
    mass: 1540,
    yawInertia: 3350,
    centerOfMassOffset: [0, 0.5, 0.03],
    offRoadRetention: 0.12,
    suspTravelScale: 0.98,
    torqueProfile: 'v8_muscle',
    contactShadowSize: [2.86, 5.58],
    // 4 faróis retangulares (2 por lado): externos x ±0,673 (lente 0,155×0,097, vidro até
    // z 2,246), internos x ±0,500 (0,158×0,099, vidro até z 2,277), y 0,680.
    headlightPos: [0.673, 0.68, 2.246],
    // Lanternas traseiras verticais: freio sup. x ±0,649 y 0,709; freio inf. x ±0,651
    // y 0,589 (face z −2,370); ré x ±0,653 y 0,584 (z −2,367). Sem seta traseira.
    taillightZ: -2.37,
    taillightY: 0.649,
    // SEM escapamento no modelo (só o cardã central no assoalho; nenhum tubo/ponteira):
    // lista vazia desliga jato de chama e fumaça de escape no studioScene.
    exhaustTips: [],
    rearTireSmokeOffsets: [
      [-0.732, 0.06, -1.21805],
      [0.732, 0.06, -1.21805],
    ],
    cameraBaseDistOffset: 0.12,
  },
};

export const CAR_LIST: readonly VehicleSpec[] = [
  CAR_SPECS.muscle,
  CAR_SPECS.hatch,
  CAR_SPECS.buggy,
  CAR_SPECS.flat6,
  CAR_SPECS.rally,
  CAR_SPECS.sanremo,
  CAR_SPECS.sialia,
  CAR_SPECS.goblin,
  CAR_SPECS.phoenix,
  CAR_SPECS.asti,
  CAR_SPECS.jdm,
  CAR_SPECS.stinger,
  CAR_SPECS.lasley,
  CAR_SPECS.hotrod,
  CAR_SPECS.hotrod33,
  CAR_SPECS.thunderbolt,
  CAR_SPECS.palomino,
  CAR_SPECS.duntov,
  CAR_SPECS.milano,
  CAR_SPECS.kiri,
  CAR_SPECS.libeccio,
  CAR_SPECS.exterminator,
  CAR_SPECS.palomino_ps2,
  CAR_SPECS.goblin_ps2,
  CAR_SPECS.lightbody,
  CAR_SPECS.bokaroo,
  CAR_SPECS.shvantraveller,
  CAR_SPECS.eugene,
  CAR_SPECS.shvancustom,
  CAR_SPECS.conquer,
  CAR_SPECS.fairheavensw80,
  CAR_SPECS.fairheavenlt,
  CAR_SPECS.fairheavensw84,
  CAR_SPECS.shvan92,
  CAR_SPECS.doutrive,
  CAR_SPECS.negotiator,
  CAR_SPECS.apx,
  CAR_SPECS.trinity,
  CAR_SPECS.carter,
  CAR_SPECS.canyon,
];

