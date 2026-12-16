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
  nitroPowerScale: number;
  suspensionStiffnessScale: number;
  weightTransferScale: number;
}

export const DEFAULT_HANDLING_TUNING: CarHandlingTuning = {
  steerAngleScale: 0.85,
  steerSpeedScale: 0.7,
  highSpeedSteerAuthority: 0.85,
  steerLinearity: 0.25,
  counterSteerAssist: 1.5,
  lateralGripScale: 1.2,
  driftSlideScale: 0.6,
  maxDriftAngleScale: 0.8,
  stabilityControl: 1.5,
  handbrakePowerScale: 0.8,
  offRoadGripScale: 1.1,
  engineTorqueScale: 0.9,
  topSpeedScale: 0.95,
  launchWheelspinScale: 0.1,
  brakeForceScale: 1.0,
  trailBrakeTurnIn: 0.4,
  nitroPowerScale: 0.9,
  suspensionStiffnessScale: 0.75,
  weightTransferScale: 0.7,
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
    nitroPowerScale: clampTuningVal(src.nitroPowerScale, DEFAULT_HANDLING_TUNING.nitroPowerScale, 0.5, 1.8),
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
  nitro?: boolean;
  slipstreamDraft?: number;
}

export interface RaceStandingEntry {
  name: string;
  colorHex: string;
  isPlayer: boolean;
  position: number;
  totalProgress: number;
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
  nitro: number; // 0..1
  nitroActive: boolean;
  npcDots: RaceNpcDot[];
  standings: RaceStandingEntry[];
}

export type CarModelId = 'challenger' | 'i30' | 'baja_buggy' | 'porsche_911';

export type EngineTorqueProfile =
  | 'v8_muscle'
  | 'turbo_hatch'
  | 'baja_offroad'
  | 'flat6_sport';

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
    exhaustTips: [
      [-0.562, 0.250, -2.438],
      [-0.458, 0.250, -2.454],
      [0.458, 0.250, -2.454],
      [0.562, 0.250, -2.438],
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
    exhaustTips: [
      [-0.485, 0.225, -1.970],
      [0.485, 0.225, -1.970],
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
      [-0.56, 0.64, -2.045],
      [0.56, 0.64, -2.045],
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
      [0.555, 0.272, -2.165],
      [-0.555, 0.272, -2.165],
    ],
    rearTireSmokeOffsets: [
      [-0.868, 0.06, -1.163],
      [0.868, 0.06, -1.163],
    ],
    cameraBaseDistOffset: -0.22,
  },
};

export const CAR_LIST: readonly VehicleSpec[] = [
  CAR_SPECS.challenger,
  CAR_SPECS.i30,
  CAR_SPECS.baja_buggy,
  CAR_SPECS.porsche_911,
];

