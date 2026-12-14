import { getAssetUrl } from '../utils/assets';
import {
  AbstractMesh,
  AssetContainer,
  Color3,
  DynamicTexture,
  Effect,
  Engine,
  Geometry,
  Light,
  LinesMesh,
  Material,
  Mesh,
  MeshBuilder,
  Node,
  PBRMaterial,
  PhysicsBody,
  PhysicsMotionType,
  PhysicsShapeBox,
  Quaternion,
  Scene,
  ShaderMaterial,
  SpotLight,
  TransformNode,
  Vector3,
  VertexBuffer,
  VertexData,
} from '@babylonjs/core';
import {
  distToRoadXZ,
  driveSurfaceHeightAt,
  driveSurfaceHeightAtToRef,
  type DriveSurfaceSample,
  findNearestWaypointIdx,
  groundHeightAt,
  MAP_BOUNDS,
  TRACK_WAYPOINTS,
} from './mapLayout';
import type { CollisionSparkEvent } from './collisionSparks';

export { driveSurfaceHeightAt, groundHeightAt };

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

export type CarModelId = 'challenger' | 'i30' | 'baja_buggy' | 'porsche_911' | 'lancia_fulvia';

export type EngineTorqueProfile =
  | 'v8_muscle'
  | 'turbo_hatch'
  | 'baja_offroad'
  | 'flat6_sport'
  | 'rally_v4';

export interface VehicleSpec {
  id: CarModelId;
  name: string;
  shortName: string;
  subtitle: string;
  standingsName: string;
  swatchHex: string;
  standingsColor: string;
  glbPath: string;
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
    glbPath: getAssetUrl('models/baja_buggy.glb'),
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
    glbPath: getAssetUrl('models/porsche_911.glb'),
    rideHeight: 0.12,
    wheelbase: 2.326,
    trackWidth: 1.572,
    frontHalfTrack: 0.777,
    rearHalfTrack: 0.795,
    frontTireZ: 1.163,
    rearTireZ: -1.163,
    wheelRadius: 0.322,
    frontRadius: 0.322,
    rearRadius: 0.322,
    frontHalfTireW: 0.1206,
    rearHalfTireW: 0.1387,
    maxSteerDeg: 45.0,
    gearRatios: [3.42, 2.46, 1.86, 1.44, 1.14, 0.90],
    gearMaxSpeeds: [17.5, 27.0, 37.5, 48.0, 58.5, 68.0],
    gearTorque: [15.6, 12.6, 10.2, 8.3, 6.9, 5.8],
    finalDrive: 3.58,
    peakLatAccel: { normal: 23.2, sport: 25.1, drift: 20.9 },
    steerRespBoost: 1.24,
    physBoxSize: [1.94, 1.18, 4.40],
    mass: 1380,
    yawInertia: 2850,
    centerOfMassOffset: [0, 0.47, -0.14],
    offRoadRetention: 0.04,
    suspTravelScale: 0.86,
    torqueProfile: 'flat6_sport',
    contactShadowSize: [2.58, 5.05],
    headlightPos: [0.653, 0.645, 1.791],
    taillightZ: -2.20,
    taillightY: 0.49,
    exhaustTips: [[0.59, 0.262, -2.115]],
    rearTireSmokeOffsets: [
      [-0.795, 0.06, -1.163],
      [0.795, 0.06, -1.163],
    ],
    cameraBaseDistOffset: -0.22,
  },
  lancia_fulvia: {
    id: 'lancia_fulvia',
    name: 'Lancia Fulvia Rallye 1.6 HF',
    shortName: 'Fulvia Rallye',
    subtitle: '1.6 V4 · Rally HF',
    standingsName: 'Você (Fulvia)',
    swatchHex: '#c92a2a',
    standingsColor: '#f87171',
    glbPath: getAssetUrl('models/lancia_fulvia.glb'),
    rideHeight: 0.166,
    wheelbase: 2.439,
    trackWidth: 1.38,
    frontHalfTrack: 0.71,
    rearHalfTrack: 0.67,
    frontTireZ: 1.219,
    rearTireZ: -1.219,
    wheelRadius: 0.315,
    frontRadius: 0.315,
    rearRadius: 0.315,
    frontHalfTireW: 0.098,
    rearHalfTireW: 0.098,
    maxSteerDeg: 46.0,
    gearRatios: [3.52, 2.52, 1.90, 1.46, 1.16, 0.92],
    gearMaxSpeeds: [16.0, 24.5, 34.0, 44.0, 53.5, 62.5],
    gearTorque: [14.8, 12.0, 9.8, 8.0, 6.6, 5.5],
    finalDrive: 3.88,
    peakLatAccel: { normal: 22.8, sport: 24.8, drift: 21.4 },
    steerRespBoost: 1.34,
    physBoxSize: [1.64, 1.21, 4.17],
    mass: 960,
    yawInertia: 1850,
    centerOfMassOffset: [0, 0.46, 0.14],
    offRoadRetention: 0.26,
    suspTravelScale: 1.12,
    torqueProfile: 'rally_v4',
    contactShadowSize: [2.24, 4.78],
    headlightPos: [0.568, 0.519, 1.950],
    taillightZ: -2.046,
    taillightY: 0.719,
    exhaustTips: [[0.399, 0.320, -1.857]],
    rearTireSmokeOffsets: [
      [-0.67, 0.06, -1.219],
      [0.67, 0.06, -1.219],
    ],
    cameraBaseDistOffset: -0.35,
  },
};

export const CAR_LIST: readonly VehicleSpec[] = [
  CAR_SPECS.challenger,
  CAR_SPECS.i30,
  CAR_SPECS.baja_buggy,
  CAR_SPECS.porsche_911,
  CAR_SPECS.lancia_fulvia,
];

const FRONT_RADIUS = 0.345;
const REAR_RADIUS = 0.355;
const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

const _tmpVel = new Vector3();
const _tmpFwd = new Vector3();
const _tmpLinVel = new Vector3();
const _tmpAngVel = new Vector3();
const _tmpSurfSample: DriveSurfaceSample = { y: 0, curbFactor: 0 };
const _sFL: DriveSurfaceSample = { y: 0, curbFactor: 0 };
const _sFR: DriveSurfaceSample = { y: 0, curbFactor: 0 };
const _sRL: DriveSurfaceSample = { y: 0, curbFactor: 0 };
const _sRR: DriveSurfaceSample = { y: 0, curbFactor: 0 };
const TAILLIGHT_NORMAL_EMISSIVE = Color3.FromHexString('#b80a00');
const TAILLIGHT_BRAKE_EMISSIVE = Color3.FromHexString('#ff1100');

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

function wrapAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function extractYawFromQuat(q: Quaternion): number {
  _tmpFwd.set(0, 0, 1).rotateByQuaternionToRef(q, _tmpFwd);
  return Math.atan2(_tmpFwd.x, _tmpFwd.z);
}

export function freezeCarStaticMaterials(root: Node): void {
  for (const m of root.getChildMeshes(false)) {
    const mat = m.material;
    if (!(mat instanceof PBRMaterial) || mat.isFrozen) continue;
    const lower = (mat.name || '').toLowerCase();
    const meshLower = (m.name || '').toLowerCase();
    if (
      lower.includes('headlight') ||
      lower.includes('taillight') ||
      lower.includes('marker') ||
      lower.includes('lamp') ||
      lower.includes('brake') ||
      lower.includes('signal') ||
      lower.includes('reverse') ||
      meshLower.includes('headlight') ||
      meshLower.includes('taillight') ||
      meshLower.includes('marker')
    ) {
      continue;
    }
    if (mat.emissiveTexture) continue;
    mat.freeze();
  }
}

function stripPrefix(name: string, prefix: string): string {
  return name.startsWith(prefix) ? name.slice(prefix.length) : name;
}

const UNSEEN_INTERNAL_NODE_NAMES = new Set([
  'MechanicsGroup',
  'Chassis_Frame',
  'EngineAssembly',
  'V8_EngineBlock',
  'V8_ValveCovers',
  'V8_IntakeAndPulleys',
  'EngineFanPivot',
  'Engine_CoolingFan',
  'ShakerScoopPivot',
  'Engine_AirCleaner',
  'I4_EngineBlock',
  'I4_IntakeAndTurbo',
  'I4_TurboValveCover',
  'Exhaust_Headers_And_RearPipes',
  'Exhaust_RearMufflers',
  'Exhaust_Midpipe',
  'Exhaust_RearMuffler',
  'Transmission_4Speed',
  'DriveshaftPivot',
  'Driveshaft_Tube',
  'Front_Halfshafts',
  'RearAxleAssembly',
  'Rear_LiveAxle_And_Leafs',
  'Rear_MultiLinkBeam',
  'ControlArms_FL',
  'ControlArms_FR',
  'CoilSpring_FL',
  'CoilSpring_FR',
]);

function isUnseenInternalNode(node: Node): boolean {
  let cur: Node | null = node;
  while (cur) {
    const baseName = (cur.name || '').replace(/_primitive\d+$/, '');
    const lower = baseName.toLowerCase();
    if (
      UNSEEN_INTERNAL_NODE_NAMES.has(baseName) ||
      lower.includes('creaselines') ||
      lower.includes('outline')
    ) {
      return true;
    }
    cur = cur.parent;
  }
  return false;
}

export function pruneUnseenInternalCarParts(container: AssetContainer): void {
  if (container.transformNodes.some((n) => n.name.includes('SpareWheel'))) return;
  const prunedMeshes = container.meshes.filter((m) => isUnseenInternalNode(m));
  const prunedNodes = container.transformNodes.filter((n) => isUnseenInternalNode(n));

  container.meshes = container.meshes.filter((m) => !isUnseenInternalNode(m));
  container.transformNodes = container.transformNodes.filter((n) => !isUnseenInternalNode(n));
  container.rootNodes = container.rootNodes.filter((n) => !isUnseenInternalNode(n));

  for (const m of prunedMeshes) {
    m.dispose(true, false);
  }
  for (const n of prunedNodes) {
    n.dispose(true, false);
  }

  const usedGeometries = new Set<Geometry>();
  const usedMaterials = new Set<Material>();
  for (const m of container.meshes) {
    if (m instanceof Mesh && m.geometry) {
      usedGeometries.add(m.geometry);
    }
    const mat = m.material;
    if (mat) {
      usedMaterials.add(mat);
      if ('subMaterials' in mat && Array.isArray((mat as { subMaterials?: (Material | null)[] }).subMaterials)) {
        for (const sub of (mat as { subMaterials: (Material | null)[] }).subMaterials) {
          if (sub) usedMaterials.add(sub);
        }
      }
    }
  }

  const unusedGeometries = container.geometries.filter((g) => !usedGeometries.has(g));
  container.geometries = container.geometries.filter((g) => usedGeometries.has(g));
  for (const g of unusedGeometries) {
    g.dispose();
  }

  const unusedMaterials = container.materials.filter((mat) => !usedMaterials.has(mat));
  container.materials = container.materials.filter((mat) => usedMaterials.has(mat));
  for (const mat of unusedMaterials) {
    mat.dispose(false, false);
  }
}

const INTERNAL_CAR_SHADOW_PARENTS = new Set([
  'InteriorGroup',
  'MechanicsGroup',
  'EngineAssembly',
  'Chassis_Frame',
  'Suspension_FL',
  'Suspension_FR',
  'Suspension_RL',
  'Suspension_RR',
  'RearAxleAssembly',
  'DriveshaftPivot',
  'SteeringWheelPivot',
]);

export function isCarShadowCasterMesh(mesh: AbstractMesh, prefix: string): boolean {
  const clean = stripPrefix(mesh.name || '', prefix);
  const lower = clean.toLowerCase();
  if (
    lower.includes('glass') ||
    lower.includes('lamp') ||
    lower.includes('marker') ||
    lower.includes('reverse') ||
    lower.includes('lugnuts') ||
    lower.includes('bigrotor') ||
    lower.includes('creaselines') ||
    lower.includes('blobshadow') ||
    lower.includes('headlightbeam') ||
    lower.includes('headlightcone') ||
    lower.includes('headlightflare') ||
    lower.includes('wiper') ||
    lower.includes('plate') ||
    lower.includes('emblem') ||
    lower.includes('antenna') ||
    lower.includes('trim_') ||
    lower.includes('motionblur')
  ) {
    return false;
  }

  if (
    lower.includes('mudtire') ||
    lower.includes('beadlockrim') ||
    lower.includes('rearengine') ||
    lower.includes('exhaust_headers') ||
    lower.includes('cabin_seats')
  ) {
    return true;
  }

  let cur = mesh.parent;
  while (cur) {
    const parentClean = stripPrefix(cur.name || '', prefix);
    if (INTERNAL_CAR_SHADOW_PARENTS.has(parentClean)) {
      return false;
    }
    cur = cur.parent;
  }
  return true;
}

function clearQuatForEuler(node: TransformNode | null) {
  if (!node) return;
  if (node.rotationQuaternion) {
    node.rotation = node.rotationQuaternion.toEulerAngles();
    node.rotationQuaternion = null;
  }
}

function buildRoundedRectLoopPath(
  cx: number,
  cy: number,
  z: number,
  width: number,
  height: number,
  radius: number,
  cornerSegs = 6,
): Vector3[] {
  const hw = width * 0.5;
  const hh = height * 0.5;
  const r = Math.min(radius, hw * 0.45, hh * 0.45);
  const pts: Vector3[] = [new Vector3(cx, cy + hh, z)];

  const corners = [
    { acx: cx + hw - r, acy: cy + hh - r, a0: Math.PI * 0.5, a1: 0 },
    { acx: cx + hw - r, acy: cy - hh + r, a0: 0, a1: -Math.PI * 0.5 },
    { acx: cx - hw + r, acy: cy - hh + r, a0: -Math.PI * 0.5, a1: -Math.PI },
    { acx: cx - hw + r, acy: cy + hh - r, a0: -Math.PI, a1: -Math.PI * 1.5 },
  ];

  for (const c of corners) {
    for (let i = 0; i <= cornerSegs; i++) {
      const a = c.a0 + ((c.a1 - c.a0) * i) / cornerSegs;
      pts.push(new Vector3(c.acx + Math.cos(a) * r, c.acy + Math.sin(a) * r, z));
    }
  }

  pts.push(new Vector3(cx, cy + hh, z));
  return pts;
}

export function upgradeChallengerTaillights(
  rootNode: TransformNode,
  scene: Scene,
  prefix: string,
  ledMatOverride?: PBRMaterial | null,
): PBRMaterial {
  const allDescendants = rootNode.getDescendants(false);
  const oldMesh = allDescendants.find(
    (n): n is AbstractMesh =>
      n instanceof AbstractMesh && stripPrefix(n.name, prefix) === 'TaillightLamps',
  );
  const bodyShell = allDescendants.find(
    (n): n is TransformNode =>
      n instanceof TransformNode && stripPrefix(n.name, prefix) === 'BodyShell',
  );

  if (oldMesh) {
    oldMesh.isVisible = false;
  }

  const tailPivot = new TransformNode(`${prefix}TailPanel_Root`, scene);
  tailPivot.parent = oldMesh?.parent ?? bodyShell ?? rootNode;
  tailPivot.position.set(0, 0.764, -2.448);
  tailPivot.rotation.set(0.032, 0, 0);

  // 1. Matte black recessed rear fascia panel & outer bezel frame
  const matteBlackMat = new PBRMaterial(`${prefix}TailPanel_MatteBlackMat`, scene);
  matteBlackMat.albedoColor = Color3.FromHexString('#22242a');
  matteBlackMat.metallic = 0.0;
  matteBlackMat.roughness = 0.88;
  matteBlackMat.environmentIntensity = 0.35;

  const smokedLensMat = new PBRMaterial(`${prefix}TailLens_SmokedMat`, scene);
  smokedLensMat.albedoColor = Color3.FromHexString('#030406');
  smokedLensMat.metallic = 0.12;
  smokedLensMat.roughness = 0.18;
  smokedLensMat.clearCoat.isEnabled = true;
  smokedLensMat.clearCoat.intensity = 0.85;
  smokedLensMat.clearCoat.roughness = 0.08;

  const housingParts: Mesh[] = [];
  const addBox = (name: string, w: number, h: number, d: number, x: number, y: number, z: number) => {
    const b = MeshBuilder.CreateBox(`${prefix}${name}`, { width: w, height: h, depth: d }, scene);
    b.position.set(x, y, z);
    housingParts.push(b);
  };

  // Recessed main backing plate
  addBox('TailBackPlate', 1.58, 0.215, 0.022, 0, 0, 0.004);
  // Top, bottom, and side perimeter housing rails
  addBox('TailBezelTop', 1.62, 0.024, 0.036, 0, 0.104, -0.002);
  addBox('TailBezelBot', 1.62, 0.024, 0.036, 0, -0.104, -0.002);
  addBox('TailBezelLeft', 0.028, 0.232, 0.036, -0.796, 0, -0.002);
  addBox('TailBezelRight', 0.028, 0.232, 0.036, 0.796, 0, -0.002);
  // Sculpted center divider between left & right LED clusters
  addBox('TailCenterDivider', 0.21, 0.195, 0.032, 0, 0, -0.003);

  const mergedHousing = Mesh.MergeMeshes(housingParts, true, true, undefined, false, false);
  if (mergedHousing) {
    mergedHousing.name = `${prefix}TailPanel_MatteBlack`;
    mergedHousing.parent = tailPivot;
    mergedHousing.material = matteBlackMat;
    mergedHousing.receiveShadows = false;
  }

  // Dark smoked acrylic pockets inside each dual-ring cluster
  const lensParts: Mesh[] = [];
  for (const cx of [-0.445, 0.445]) {
    const lens = MeshBuilder.CreateBox(
      `${prefix}TailSmokedCore`,
      { width: 0.55, height: 0.146, depth: 0.012 },
      scene,
    );
    lens.position.set(cx, 0, -0.008);
    lensParts.push(lens);
  }
  const mergedLens = Mesh.MergeMeshes(lensParts, true, true, undefined, false, false);
  if (mergedLens) {
    mergedLens.name = `${prefix}TailLens_DarkCore`;
    mergedLens.parent = tailPivot;
    mergedLens.material = smokedLensMat;
    mergedLens.receiveShadows = false;
  }

  // 2. Dual Concentric Hollow LED Rings (Left & Right)
  const ledMat =
    ledMatOverride ??
    new PBRMaterial(`${prefix}LedTaillightMat`, scene);
  ledMat.albedoColor = Color3.FromHexString('#580404');
  ledMat.metallic = 0.05;
  ledMat.roughness = 0.14;
  ledMat.emissiveColor = Color3.FromHexString('#ff2a00');
  if (!ledMatOverride) {
    ledMat.emissiveIntensity = 1.8;
  }

  const ledTubes: Mesh[] = [];
  for (const cx of [-0.445, 0.445]) {
    const outerLoop = MeshBuilder.CreateTube(
      `${prefix}LedOuter`,
      {
        path: buildRoundedRectLoopPath(cx, 0, -0.016, 0.555, 0.146, 0.026, 6),
        radius: 0.0115,
        tessellation: 10,
        cap: Mesh.NO_CAP,
        sideOrientation: Mesh.DOUBLESIDE,
      },
      scene,
    );
    const innerLoop = MeshBuilder.CreateTube(
      `${prefix}LedInner`,
      {
        path: buildRoundedRectLoopPath(cx, 0, -0.014, 0.365, 0.068, 0.014, 5),
        radius: 0.0068,
        tessellation: 10,
        cap: Mesh.NO_CAP,
        sideOrientation: Mesh.DOUBLESIDE,
      },
      scene,
    );
    ledTubes.push(outerLoop, innerLoop);
  }

  const mergedLed = Mesh.MergeMeshes(ledTubes, true, true, undefined, false, false);
  if (mergedLed) {
    mergedLed.name = `${prefix}TaillightLamps_LED`;
    mergedLed.parent = tailPivot;
    mergedLed.material = ledMat;
    mergedLed.receiveShadows = false;
  }

  return ledMat;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function widebodyBodyFlareDelta(x: number, z: number): { dx: number; dy: number } {
  const absX = Math.abs(x);
  const xMask = smoothstep(0.64, 0.88, absX);
  if (xMask <= 0.0001) return { dx: 0, dy: 0 };

  const sign = x >= 0 ? 1 : -1;
  // Smooth front fender flare (+4.8 cm/side) tapering cleanly to zero at door shutline (z=0.56)
  const frontEnv =
    Math.exp(-((z - 1.42) * (z - 1.42)) / 0.36) *
    smoothstep(0.56, 0.86, z) *
    (1 - 0.55 * smoothstep(2.02, 2.42, z));

  // Muscular rear haunch widebody flare (+6.8 cm/side) tapering cleanly to door & tail bezel
  const rearEnv =
    Math.exp(-((z + 1.38) * (z + 1.38)) / 0.54) *
    smoothstep(-0.56, -0.88, z) *
    (1 - 0.68 * smoothstep(-2.02, -2.44, z));

  const dx = sign * (frontEnv * 0.048 + rearEnv * 0.068) * xMask;
  const dy = rearEnv * 0.012 * xMask;
  return { dx, dy };
}

function buildWidebodyFlaresMesh(
  name: string,
  scene: Scene,
  paintMat: Material | null,
  parent: TransformNode,
): Mesh {
  const positions: number[] = [];
  const indices: number[] = [];

  const pushQuad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (!flip) {
      indices.push(a, b, c, a, c, d);
    } else {
      indices.push(a, c, b, a, d, c);
    }
  };

  // Sculpted high-resolution Widebody Wheel Arch Overfenders (front & rear)
  const archConfigs = [
    { zCenter: 1.42, yCenter: 0.345, rArch: 0.405, baseHw: 0.995, bulge: 0.056 },
    { zCenter: -1.38, yCenter: 0.355, rArch: 0.422, baseHw: 1.045, bulge: 0.078 },
  ];

  const angSteps = 40;
  for (const cfg of archConfigs) {
    for (const sign of [1, -1]) {
      const grid: number[][] = [];
      for (let i = 0; i <= angSteps; i++) {
        const deg = -6 + (192 * i) / angSteps;
        const ang = (deg * Math.PI) / 180;
        const dz = Math.cos(ang);
        const dy = Math.sin(ang);
        const crestEnv = Math.pow(Math.max(0, Math.sin(ang)), 0.52);
        const b = cfg.bulge * crestEnv;
        const lipHw = cfg.baseHw + b;

        const profile = [
          { x: sign * (lipHw - 0.052), rOff: -0.004 },
          { x: sign * (lipHw + 0.006), rOff: 0.0 },
          { x: sign * (lipHw + 0.015), rOff: 0.022 },
          { x: sign * (lipHw + 0.004), rOff: 0.058 },
          { x: sign * (cfg.baseHw + b * 0.42), rOff: 0.105 },
          { x: sign * (cfg.baseHw - 0.030), rOff: 0.145 },
        ];

        const row: number[] = [];
        for (const p of profile) {
          const rr = cfg.rArch + p.rOff;
          const pz = cfg.zCenter + rr * dz;
          const py = Math.max(0.205, cfg.yCenter + rr * dy);
          row.push(positions.length / 3);
          positions.push(p.x, py, pz);
        }
        grid.push(row);
      }

      for (let i = 0; i < grid.length - 1; i++) {
        for (let j = 0; j < grid[i].length - 1; j++) {
          // On +X side, (i=CW, j=outward) -> CCW outward is (v1, v4, v3, v2)
          pushQuad(grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1], sign < 0);
        }
      }
    }
  }

  // Sculpted Widebody Side Rocker Skirts connecting front & rear flares cleanly
  const skirtSteps = 18;
  for (const sign of [1, -1]) {
    const sGrid: number[][] = [];
    for (let i = 0; i <= skirtSteps; i++) {
      const t = i / skirtSteps;
      const z = -0.96 + 1.98 * t;
      const hwBlend =
        0.975 +
        0.052 * Math.exp(-((z + 0.96) * (z + 0.96)) / 0.06) +
        0.024 * Math.exp(-((z - 1.02) * (z - 1.02)) / 0.06);
      const pts: [number, number][] = [
        [sign * (hwBlend - 0.095), 0.198],
        [sign * (hwBlend + 0.012), 0.204],
        [sign * (hwBlend + 0.024), 0.238],
        [sign * (hwBlend + 0.008), 0.282],
        [sign * (hwBlend - 0.058), 0.304],
      ];
      const row: number[] = [];
      for (const [px, py] of pts) {
        row.push(positions.length / 3);
        positions.push(px, py, z);
      }
      sGrid.push(row);
    }

    for (let i = 0; i < sGrid.length - 1; i++) {
      for (let j = 0; j < sGrid[i].length - 1; j++) {
        pushQuad(sGrid[i][j], sGrid[i][j + 1], sGrid[i + 1][j + 1], sGrid[i + 1][j], sign < 0);
      }
    }
  }

  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals, { useRightHandedSystem: true });

  const mesh = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = positions;
  vd.normals = normals;
  vd.indices = indices;
  vd.applyToMesh(mesh, false);

  mesh.parent = parent;
  if (paintMat) {
    mesh.material = paintMat;
  }
  mesh.receiveShadows = false;
  return mesh;
}

export function upgradeChallengerWidebody(
  rootNode: TransformNode,
  scene: Scene,
  prefix: string,
  paintMatOverride?: Material | null,
): Mesh | null {
  const allNodes = rootNode.getDescendants(false);
  const byClean = (target: string) =>
    allNodes.find((n) => stripPrefix(n.name, prefix) === target);

  const bodyShell = byClean('BodyShell') as TransformNode | undefined;
  const interiorGroup = byClean('InteriorGroup') as TransformNode | undefined;
  const mechanicsGroup = byClean('MechanicsGroup') as TransformNode | undefined;

  // 1. Lowered planted stance (-4.8 cm ride height)
  const BODY_DROP = 0.048;
  for (const grp of [bodyShell, interiorGroup, mechanicsGroup]) {
    if (grp) {
      grp.position.y -= BODY_DROP;
    }
  }

  // 2. Widen wheel track outward so tires sit flush under widebody flares
  const trackDeltas: [string, number][] = [
    ['Suspension_FL', 0.068],
    ['Suspension_FR', -0.068],
    ['Suspension_RL', 0.092],
    ['Suspension_RR', -0.092],
  ];
  for (const [name, dx] of trackDeltas) {
    const node = byClean(name);
    if (node instanceof TransformNode) {
      node.position.x += dx;
    }
  }

  // 3. Smoothly widen CarBody_Main (including all sub-primitives) & side markers along front fenders & rear haunches
  let resolvedPaintMat: Material | null = paintMatOverride ?? null;
  for (const meshName of ['CarBody_Main', 'MarkerLamps', 'RearSideMarkers']) {
    const matchedMeshes = allNodes.filter((n): n is Mesh => {
      if (!(n instanceof Mesh)) return false;
      const c = stripPrefix(n.name, prefix);
      return c === meshName || c.startsWith(`${meshName}_primitive`);
    });

    for (const mesh of matchedMeshes) {
      if (meshName === 'CarBody_Main' && !resolvedPaintMat && mesh.material) {
        const m = mesh.material;
        if (m.name.includes('CarPaint_Crimson') || m.name.includes('Paint')) {
          resolvedPaintMat = m;
        } else if ('subMaterials' in m && Array.isArray((m as { subMaterials: Material[] }).subMaterials)) {
          resolvedPaintMat = (m as { subMaterials: Material[] }).subMaterials[0] ?? null;
        }
      }

      mesh.makeGeometryUnique();
      const pos = mesh.getVerticesData(VertexBuffer.PositionKind);
      const idx = mesh.getIndices();
      if (!pos || !idx) continue;

      const updated = new Float32Array(pos.length);
      for (let i = 0; i < pos.length; i += 3) {
        const x = pos[i];
        const y = pos[i + 1];
        const z = pos[i + 2];
        const { dx, dy } = widebodyBodyFlareDelta(x, z);
        updated[i] = x + dx;
        updated[i + 1] = y + dy;
        updated[i + 2] = z;
      }

      const normals: number[] = [];
      VertexData.ComputeNormals(updated, idx, normals, { useRightHandedSystem: true });
      mesh.updateVerticesData(VertexBuffer.PositionKind, updated);
      mesh.updateVerticesData(VertexBuffer.NormalKind, normals);
    }
  }

  // 4. Add smooth high-density sculpted Widebody Wheel Arch Flares + Side Rocker Skirts
  if (bodyShell) {
    return buildWidebodyFlaresMesh(`${prefix}Widebody_Flares`, scene, resolvedPaintMat, bodyShell);
  }
  return null;
}

export function upgradeChallengerRearDiffuserAndExhaust(
  rootNode: TransformNode,
  scene: Scene,
  prefix: string,
  sharedChromeMat?: Material | null,
): void {
  const allNodes = rootNode.getDescendants(false);
  const byClean = (target: string) =>
    allNodes.find((n) => stripPrefix(n.name, prefix) === target);

  const bodyShell = byClean('BodyShell') as TransformNode | undefined;
  const mechanicsGroup = byClean('MechanicsGroup') as TransformNode | undefined;
  if (!bodyShell) return;

  // 1. Hide old side-exit tips and protruding rear chrome bumper bar
  const oldSideTips = byClean('SideExhaust_ChromeTips');
  if (oldSideTips instanceof AbstractMesh) {
    oldSideTips.isVisible = false;
  }
  const oldRearBumper = byClean('RearBumper_Chrome');
  if (oldRearBumper instanceof AbstractMesh) {
    oldRearBumper.isVisible = false;
  }

  // Keep only the V8 tubular headers (z >= 1.12) in Exhaust_Headers_And_SidePipes; trim old side-pipe sweeps
  const oldExhaust = byClean('Exhaust_Headers_And_SidePipes');
  let headerSteelMat: Material | null = null;
  if (oldExhaust instanceof Mesh) {
    headerSteelMat = oldExhaust.material;
    oldExhaust.makeGeometryUnique();
    const pos = oldExhaust.getVerticesData(VertexBuffer.PositionKind);
    const idx = oldExhaust.getIndices();
    if (pos && idx) {
      const kept: number[] = [];
      for (let i = 0; i < idx.length; i += 3) {
        const a = idx[i];
        const b = idx[i + 1];
        const c = idx[i + 2];
        if (pos[a * 3 + 2] >= 1.12 && pos[b * 3 + 2] >= 1.12 && pos[c * 3 + 2] >= 1.12) {
          kept.push(a, b, c);
        }
      }
      oldExhaust.setIndices(kept);
    }
  }

  // 2. Sculpted Matte Dark Grey Aerodynamic Rear Diffuser
  const diffuserMat = new PBRMaterial(`${prefix}RearDiffuser_Mat`, scene);
  diffuserMat.albedoColor = Color3.FromHexString('#22242a');
  diffuserMat.metallic = 0.0;
  diffuserMat.roughness = 0.88;
  diffuserMat.environmentIntensity = 0.35;

  const diffParts: Mesh[] = [];
  const pushBox = (
    name: string,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ) => {
    const b = MeshBuilder.CreateBox(`${prefix}${name}`, { width: w, height: h, depth: d }, scene);
    b.position.set(x, y, z);
    if (rx !== 0 || ry !== 0 || rz !== 0) {
      b.rotation.set(rx, ry, rz);
    }
    diffParts.push(b);
  };

  // Upper rear valance transition cap & full recessed backing plate (no hollow gaps)
  pushBox('DiffUpperCap', 1.66, 0.068, 0.095, 0, 0.376, -2.405, -0.14, 0, 0);
  pushBox('DiffBackWall', 1.62, 0.148, 0.055, 0, 0.312, -2.378);

  // Center underbody diffuser floor ramp sloping up cleanly toward tail
  pushBox('DiffCenterFloor', 0.88, 0.022, 0.56, 0, 0.242, -2.165, 0.14, 0, 0);

  // 6 center vertical aerodynamic diffuser strakes / fins
  for (const fx of [-0.36, -0.215, -0.072, 0.072, 0.215, 0.36]) {
    pushBox(`DiffFin_${fx.toFixed(2)}`, 0.018, 0.122, 0.50, fx, 0.244, -2.195, 0.10, 0, 0);
  }

  // Left & right exhaust pocket framing, divider walls & outer aero corner spats
  for (const sign of [1, -1]) {
    pushBox(`DiffPocketTop_${sign}`, 0.31, 0.024, 0.095, sign * 0.56, 0.332, -2.416);
    pushBox(`DiffInnerWall_${sign}`, 0.022, 0.142, 0.46, sign * 0.435, 0.262, -2.21, 0.08, 0, 0);
    pushBox(`DiffOuterWall_${sign}`, 0.028, 0.132, 0.14, sign * 0.71, 0.275, -2.395);
    pushBox(
      `DiffCornerSpat_${sign}`,
      0.044,
      0.162,
      0.38,
      sign * 0.795,
      0.284,
      -2.24,
      0.06,
      sign * -0.06,
      0,
    );
    pushBox(`DiffOutTray_${sign}`, 0.22, 0.024, 0.44, sign * 0.70, 0.228, -2.14);
  }

  const mergedDiffuser = Mesh.MergeMeshes(diffParts, true, true, undefined, false, false);
  if (mergedDiffuser) {
    mergedDiffuser.name = `${prefix}RearDiffuser_MatteBlack`;
    mergedDiffuser.parent = bodyShell;
    mergedDiffuser.material = diffuserMat;
    mergedDiffuser.receiveShadows = false;
  }

  // 3. Dual Twin Rear Exhaust Tips (thick-walled brushed-chrome sleeves + deep soot bores)
  let chromeMat = sharedChromeMat ?? null;
  if (!chromeMat && oldRearBumper instanceof AbstractMesh && oldRearBumper.material) {
    chromeMat = oldRearBumper.material;
  }
  if (!chromeMat) {
    const fallbackChrome = new PBRMaterial(`${prefix}RearExhaustChromeMat`, scene);
    fallbackChrome.albedoColor = Color3.FromHexString('#e5e7eb');
    fallbackChrome.metallic = 1.0;
    fallbackChrome.roughness = 0.08;
    chromeMat = fallbackChrome;
  }

  const sootMat = new PBRMaterial(`${prefix}RearExhaustSootMat`, scene);
  sootMat.albedoColor = Color3.FromHexString('#050507');
  sootMat.metallic = 0.1;
  sootMat.roughness = 0.92;

  const tipParts: Mesh[] = [];
  const boreParts: Mesh[] = [];
  const tipXOffsets = [0.502, 0.618];
  // Thick-walled hollow tip lathe profile (revolved around Y, then rotated onto Z)
  const tipProfile = [
    new Vector3(0.036, -0.18, 0),
    new Vector3(0.045, -0.18, 0),
    new Vector3(0.045, 0.014, 0),
    new Vector3(0.041, 0.022, 0),
    new Vector3(0.036, 0.016, 0),
    new Vector3(0.036, -0.16, 0),
  ];

  for (const sign of [1, -1]) {
    for (const xAbs of tipXOffsets) {
      const tip = MeshBuilder.CreateLathe(
        `${prefix}Tip_${sign}_${xAbs}`,
        { shape: tipProfile, tessellation: 22, sideOrientation: Mesh.DOUBLESIDE },
        scene,
      );
      tip.rotation.x = -Math.PI * 0.5; // +Y lathe axis -> -Z (toward rear)
      tip.position.set(sign * xAbs, 0.264, -2.444);
      tipParts.push(tip);

      const bore = MeshBuilder.CreateCylinder(
        `${prefix}TipBore_${sign}_${xAbs}`,
        { diameter: 0.070, height: 0.16, tessellation: 16 },
        scene,
      );
      bore.rotation.x = Math.PI * 0.5;
      bore.position.set(sign * xAbs, 0.264, -2.355);
      boreParts.push(bore);
    }
  }

  const mergedTips = Mesh.MergeMeshes(tipParts, true, true, undefined, false, false);
  if (mergedTips) {
    mergedTips.name = `${prefix}Exhaust_RearDualTips`;
    mergedTips.parent = bodyShell;
    mergedTips.material = chromeMat;
    mergedTips.receiveShadows = false;
  }

  const mergedBores = Mesh.MergeMeshes(boreParts, true, true, undefined, false, false);
  if (mergedBores) {
    mergedBores.name = `${prefix}Exhaust_RearDualBores`;
    mergedBores.parent = bodyShell;
    mergedBores.material = sootMat;
    mergedBores.receiveShadows = false;
  }

  // 4. Full-length Dual Underbody Pipes & Twin Rear Mufflers (visible underneath & in X-Ray mode)
  if (mechanicsGroup) {
    let steelMat = headerSteelMat;
    if (!steelMat) {
      const fallbackSteel = new PBRMaterial(`${prefix}RearExhaustSteelMat`, scene);
      fallbackSteel.albedoColor = Color3.FromHexString('#857566');
      fallbackSteel.metallic = 0.90;
      fallbackSteel.roughness = 0.28;
      steelMat = fallbackSteel;
    }

    const underParts: Mesh[] = [];
    for (const sign of [1, -1]) {
      const pipe = MeshBuilder.CreateTube(
        `${prefix}RearPipe_${sign}`,
        {
          path: [
            new Vector3(sign * 0.31, 0.24, 1.18),
            new Vector3(sign * 0.25, 0.185, 0.55),
            new Vector3(sign * 0.26, 0.175, -0.58),
            new Vector3(sign * 0.29, 0.22, -1.05),
            new Vector3(sign * 0.32, 0.42, -1.38),
            new Vector3(sign * 0.40, 0.28, -1.68),
            new Vector3(sign * 0.50, 0.258, -1.88),
            new Vector3(sign * 0.56, 0.264, -2.32),
          ],
          radius: 0.027,
          tessellation: 12,
          cap: Mesh.CAP_ALL,
        },
        scene,
      );
      underParts.push(pipe);

      const muffler = MeshBuilder.CreateCylinder(
        `${prefix}RearMuffler_${sign}`,
        { diameter: 0.155, height: 0.36, tessellation: 16 },
        scene,
      );
      muffler.rotation.x = Math.PI * 0.5;
      muffler.scaling.set(1.12, 1.0, 0.68);
      muffler.position.set(sign * 0.50, 0.255, -2.04);
      underParts.push(muffler);
    }

    const mergedUnder = Mesh.MergeMeshes(underParts, true, true, undefined, false, false);
    if (mergedUnder) {
      mergedUnder.name = `${prefix}Exhaust_RearDualPipes`;
      mergedUnder.parent = mechanicsGroup;
      mergedUnder.material = steelMat;
      mergedUnder.receiveShadows = false;
    }
  }
}

export function upgradeChallengerSpoilerAndStripes(
  rootNode: TransformNode,
  scene: Scene,
  prefix: string,
): Mesh | null {
  const allNodes = rootNode.getDescendants(false);
  const byClean = (target: string) =>
    allNodes.find((n) => stripPrefix(n.name, prefix) === target);

  const bodyShell = byClean('BodyShell') as TransformNode | undefined;

  // 1. Align Roof_And_Pillars racing stripe edges (0.295m -> 0.270m, 0.347m -> 0.310m) to match Hood & Trunk
  for (const node of allNodes) {
    if (!(node instanceof Mesh)) continue;
    const clean = stripPrefix(node.name, prefix);
    if (clean === 'Roof_And_Pillars' || clean.startsWith('Roof_And_Pillars_primitive')) {
      node.makeGeometryUnique();
      const pos = node.getVerticesData(VertexBuffer.PositionKind);
      const idx = node.getIndices();
      if (pos && idx) {
        let changed = false;
        const updated = new Float32Array(pos.length);
        for (let i = 0; i < pos.length; i += 3) {
          let x = pos[i];
          const y = pos[i + 1];
          const z = pos[i + 2];
          if (y > 1.15) {
            const absX = Math.abs(x);
            if (absX > 0.280 && absX < 0.310) {
              x = Math.sign(x) * 0.270;
              changed = true;
            } else if (absX > 0.330 && absX < 0.365) {
              x = Math.sign(x) * 0.310;
              changed = true;
            }
          }
          updated[i] = x;
          updated[i + 1] = y;
          updated[i + 2] = z;
        }
        if (changed) {
          const normals: number[] = [];
          VertexData.ComputeNormals(updated, idx, normals, { useRightHandedSystem: true });
          node.updateVerticesData(VertexBuffer.PositionKind, updated);
          node.updateVerticesData(VertexBuffer.NormalKind, normals);
        }
      }
    }

    // Refine RacingStripe_SatinBlack material across nose, hood, roof, and trunk
    if (node.material instanceof PBRMaterial && node.material.name.includes('RacingStripe')) {
      node.material.albedoColor = Color3.FromHexString('#090a0d');
      node.material.metallic = 0.08;
      node.material.roughness = 0.38;
      node.material.environmentIntensity = 0.72;
      node.material.clearCoat.isEnabled = true;
      node.material.clearCoat.intensity = 0.26;
      node.material.clearCoat.roughness = 0.28;
    }
  }

  // 2. Replace old boxy crimson ducktail with a sleek integrated Satin-Black Ducktail Spoiler
  const oldSpoiler = byClean('RearSpoiler_Ducktail');
  if (oldSpoiler instanceof AbstractMesh) {
    oldSpoiler.isVisible = false;
  }

  if (!bodyShell) return null;

  const spoilerMat = new PBRMaterial(`${prefix}RearSpoiler_SatinBlackMat`, scene);
  spoilerMat.albedoColor = Color3.FromHexString('#0a0b0e');
  spoilerMat.metallic = 0.14;
  spoilerMat.roughness = 0.38;
  spoilerMat.environmentIntensity = 0.80;
  spoilerMat.enableSpecularAntiAliasing = true;
  spoilerMat.clearCoat.isEnabled = true;
  spoilerMat.clearCoat.intensity = 0.26;
  spoilerMat.clearCoat.roughness = 0.26;

  const positions: number[] = [];
  const indices: number[] = [];
  const xHalf = 0.82;
  const latSteps = 28;
  const rings: number[][] = [];

  for (let i = 0; i <= latSteps; i++) {
    const t = (i / latSteps) * 2 - 1; // -1..+1
    const x = t * xHalf;
    const u = Math.abs(t);
    const wingTaper = 1 - 0.56 * smoothstep(0.76, 1.0, u);

    // Flush trunk crown contour underneath spoiler
    const yLead = 0.985 - 0.022 * u * u;
    const yRear = 0.952 - 0.016 * u * u;
    const kick = 0.094 * wingTaper;
    const rearExt = -2.478 + 0.038 * smoothstep(0.76, 1.0, u);
    const leadZ = -2.165 - 0.045 * smoothstep(0.78, 1.0, u);

    // Closed 6-point sculpted airfoil / ducktail section around x
    const prof: [number, number][] = [
      [yLead - 0.010, leadZ],
      [yLead + 0.012 * wingTaper, leadZ - 0.07],
      [yRear + kick * 0.62, -2.35],
      [yRear + kick, rearExt + 0.008],
      [yRear + kick - 0.010, rearExt],
      [yRear - 0.016, -2.415],
    ];

    const ring: number[] = [];
    for (const [py, pz] of prof) {
      ring.push(positions.length / 3);
      positions.push(x, py, pz);
    }
    rings.push(ring);
  }

  const pCount = 6;
  for (let i = 0; i < rings.length - 1; i++) {
    const r0 = rings[i];
    const r1 = rings[i + 1];
    for (let j = 0; j < pCount; j++) {
      const jn = (j + 1) % pCount;
      indices.push(r0[j], r1[j], r1[jn], r0[j], r1[jn], r0[jn]);
    }
  }

  // Cap left (-X) and right (+X) outer winglet ends
  const rLeft = rings[0];
  const rRight = rings[rings.length - 1];
  for (let j = 1; j < pCount - 1; j++) {
    indices.push(rLeft[0], rLeft[j + 1], rLeft[j]);
    indices.push(rRight[0], rRight[j], rRight[j + 1]);
  }

  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals, { useRightHandedSystem: true });

  const spoilerMesh = new Mesh(`${prefix}RearSpoiler_Ducktail_SatinBlack`, scene);
  const vd = new VertexData();
  vd.positions = positions;
  vd.normals = normals;
  vd.indices = indices;
  vd.applyToMesh(spoilerMesh, false);

  spoilerMesh.parent = bodyShell;
  spoilerMesh.material = spoilerMat;
  spoilerMesh.receiveShadows = false;
  return spoilerMesh;
}

function buildGroupCreaseLines(
  _groupNode: TransformNode,
  _meshes: Mesh[],
  _scene: Scene,
  _name: string,
  _creaseDotThreshold: number,
  _includeOpenBorders: boolean,
): LinesMesh | null {
  // Linhas e fios pretos desativados — sombreamento puramente facetado (flat shading)
  return null;
}

export function upgradeChallengerGeometryAndOutlines(
  rootNode: TransformNode,
  _scene: Scene,
  _prefix: string,
): LinesMesh[] {
  // Remove completamente quaisquer linhas de contorno ou fios pretos dos carros
  const allNodes = [rootNode, ...rootNode.getDescendants(false)];
  for (const node of allNodes) {
    if (node instanceof AbstractMesh) {
      if (typeof node.disableEdgesRendering === 'function') {
        node.disableEdgesRendering();
      }
      if (node instanceof Mesh) {
        try {
          node.convertToFlatShadedMesh();
        } catch {
          // ignora se já for flat-shaded ou sem vértices
        }
      }
      if (node.material && 'wireframe' in node.material) {
        (node.material as { wireframe: boolean }).wireframe = false;
      }
      const lower = (node.name || '').toLowerCase();
      if (lower.includes('creaselines') || lower.includes('outline')) {
        node.dispose();
      }
    }
  }
  return [];
}

export function upgradeChallengerPaintAndGlass(rootNode: TransformNode): void {
  const allNodes = [rootNode, ...rootNode.getDescendants(false)];
  const visited = new Set<Material>();

  for (const n of allNodes) {
    if (n instanceof AbstractMesh) {
      if (typeof n.disableEdgesRendering === 'function') {
        n.disableEdgesRendering();
      }
      if (n instanceof Mesh) {
        try {
          n.convertToFlatShadedMesh();
        } catch {
          // ignora se já for flat-shaded ou sem vértices
        }
      }
      if (n.material) {
        if ('wireframe' in n.material) {
          (n.material as { wireframe: boolean }).wireframe = false;
        }
        if ('pointsCloud' in n.material) {
          (n.material as { pointsCloud: boolean }).pointsCloud = false;
        }
      }
    }
    if (!(n instanceof AbstractMesh) || !n.material) continue;
    const mat = n.material;
    if (!(mat instanceof PBRMaterial) || visited.has(mat)) continue;
    visited.add(mat);
    mat.enableSpecularAntiAliasing = true;

    if (mat.name.includes('CarPaint_BajaPetrolBlue')) {
      mat.albedoColor = Color3.FromHexString('#5b9bb8');
      mat.metallic = 0.06;
      mat.roughness = 0.56;
      mat.environmentIntensity = 0.48;
      mat.directIntensity = 1.22;
      mat.specularIntensity = 0.65;
      mat.clearCoat.isEnabled = false;
    } else if (mat.name.includes('CarPaint_PorscheSilver')) {
      mat.albedoColor = Color3.FromHexString('#bcc3ce');
      mat.metallic = 0.38;
      mat.roughness = 0.23;
      mat.environmentIntensity = 0.82;
      mat.directIntensity = 1.30;
      mat.specularIntensity = 1.35;
      mat.backFaceCulling = false;
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.intensity = 0.72;
      mat.clearCoat.roughness = 0.09;
    } else if (
      mat.name.includes('CarPaint_PerformanceBlue') ||
      mat.name.includes('CarPaint_SportRed') ||
      mat.name.includes('CarPaint_NardoGray')
    ) {
      if (mat.name.includes('CarPaint_PerformanceBlue')) {
        mat.albedoColor = Color3.FromHexString('#1d70b8');
      }
      mat.metallic = 0.26;
      mat.roughness = 0.30;
      mat.environmentIntensity = 0.72;
      mat.directIntensity = 1.28;
      mat.specularIntensity = 1.32;
      mat.backFaceCulling = false;
      mat.clearCoat.isEnabled = false;
    } else if (
      mat.name.includes('CarPaint_Crimson') ||
      mat.name.endsWith('Paint')
    ) {
      if (mat.name.includes('CarPaint_Crimson')) {
        mat.albedoColor = Color3.FromHexString('#a6231e');
      }
      mat.metallic = 0.2;
      mat.roughness = 0.266;
      mat.environmentIntensity = 0.504;
      mat.directIntensity = 1.26;
      mat.specularIntensity = 1.26;
      mat.clearCoat.isEnabled = false;
    } else if (mat.name.includes('Accent_SportRed')) {
      mat.albedoColor = Color3.FromHexString('#dc2626');
      mat.metallic = 0.2;
      mat.roughness = 0.266;
      mat.environmentIntensity = 0.504;
      mat.directIntensity = 1.26;
      mat.specularIntensity = 1.26;
      mat.clearCoat.isEnabled = false;
    } else if (mat.name.includes('Engine_TurboRed')) {
      mat.albedoColor = Color3.FromHexString('#c92a2a');
      mat.metallic = 0.18;
      mat.roughness = 0.276;
      mat.environmentIntensity = 0.655;
      mat.directIntensity = 1.26;
    } else if (mat.name.includes('Wheel_DarkPocket')) {
      mat.albedoColor = Color3.FromHexString('#14171f');
      mat.metallic = 0.58;
      mat.roughness = 0.25;
      mat.environmentIntensity = 0.72;
      mat.directIntensity = 1.24;
      mat.specularIntensity = 1.26;
    } else if (mat.name.includes('Wheel_MachinedLip')) {
      mat.albedoColor = Color3.FromHexString('#dce2ec');
      mat.metallic = 0.94;
      mat.roughness = 0.13;
      mat.environmentIntensity = 1.15;
      mat.directIntensity = 1.32;
      mat.specularIntensity = 1.35;
    } else if (mat.name.includes('Wheel_PorscheGunmetal')) {
      mat.albedoColor = Color3.FromHexString('#58606c');
      mat.metallic = 0.86;
      mat.roughness = 0.21;
      mat.environmentIntensity = 1.05;
      mat.directIntensity = 1.30;
      mat.specularIntensity = 1.32;
      mat.backFaceCulling = false;
    } else if (mat.name.includes('Wheel_ForgedSpoke')) {
      mat.albedoColor = Color3.FromHexString('#87909e');
      mat.metallic = 0.88;
      mat.roughness = 0.19;
      mat.environmentIntensity = 1.05;
      mat.directIntensity = 1.30;
      mat.specularIntensity = 1.32;
    } else if (mat.name.includes('Brake_RotorSteel')) {
      mat.albedoColor = Color3.FromHexString('#8b93a0');
      mat.metallic = 0.90;
      mat.roughness = 0.27;
      mat.environmentIntensity = 1.02;
      mat.directIntensity = 1.26;
      mat.specularIntensity = 1.25;
    } else if (mat.name.includes('Brake_CaliperRed')) {
      mat.albedoColor = Color3.FromHexString('#cc1410');
      mat.metallic = 0.34;
      mat.roughness = 0.26;
      mat.environmentIntensity = 0.78;
      mat.directIntensity = 1.32;
      mat.specularIntensity = 1.28;
    } else if (mat.name.includes('Plate_White') || mat.name.includes('Lamp_WhiteReverse')) {
      mat.environmentIntensity = 0.529;
      mat.directIntensity = 1.26;
    } else if (mat.name.includes('RacingStripe')) {
      mat.albedoColor = new Color3(0.036, 0.039, 0.046);
      mat.metallic = 0.0;
      mat.roughness = 0.76;
      mat.environmentIntensity = 0.28;
      mat.specularIntensity = 0.28;
      mat.directIntensity = 0.95;
      mat.clearCoat.isEnabled = false;
    } else if (mat.name.includes('Trim_GlossBlack')) {
      mat.albedoColor = Color3.FromHexString('#111318');
      mat.metallic = 0.22;
      mat.roughness = 0.14;
      mat.environmentIntensity = 0.95;
      mat.specularIntensity = 1.35;
      mat.directIntensity = 1.28;
      mat.backFaceCulling = false;
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.intensity = 0.85;
      mat.clearCoat.roughness = 0.08;
    } else if (
      mat.name.includes('TailPanel_MatteBlack') ||
      mat.name.includes('Trim_DarkAnodized') ||
      mat.name.includes('RearDiffuser')
    ) {
      mat.albedoColor = new Color3(0.036, 0.039, 0.046);
      mat.metallic = 0.0;
      mat.roughness = 0.78;
      mat.environmentIntensity = 0.28;
      mat.specularIntensity = 0.28;
      mat.directIntensity = 0.95;
      mat.backFaceCulling = false;
      mat.clearCoat.isEnabled = false;
    } else if (mat.name.includes('Interior_Vinyl') || mat.name.includes('Chassis_Steel')) {
      mat.backFaceCulling = false;
    } else if (mat.name.includes('Engine_CastAluminum')) {
      mat.albedoColor = Color3.FromHexString('#9aa3b2');
      mat.metallic = 0.78;
      mat.roughness = 0.25;
      mat.environmentIntensity = 0.907;
      mat.directIntensity = 1.26;
    } else if (mat.name.includes('Tire_Rubber')) {
      mat.albedoColor = new Color3(0.036, 0.039, 0.046);
      mat.metallic = 0.0;
      mat.roughness = 0.84;
      mat.environmentIntensity = 0.24;
      mat.specularIntensity = 0.24;
      mat.directIntensity = 0.95;
      mat.clearCoat.isEnabled = false;
    } else if (mat.name.includes('Cabin_Glass_Smoked')) {
      mat.albedoColor = Color3.FromHexString('#0a0d12');
      mat.metallic = 0.08;
      mat.roughness = 0.10;
      mat.alpha = 0.84;
      mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
      mat.backFaceCulling = false;
      mat.needDepthPrePass = false;
      mat.environmentIntensity = 2.05;
      mat.directIntensity = 1.52;
      mat.specularIntensity = 2.20;
      mat.zOffset = 0;
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.intensity = 1.0;
      mat.clearCoat.roughness = 0.03;
    } else if (mat.name.includes('Cabin_Glass')) {
      mat.albedoColor = Color3.FromHexString('#121822');
      mat.metallic = 0.08;
      mat.roughness = 0.036;
      mat.alpha = 0.38;
      mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
      mat.backFaceCulling = true;
      mat.needDepthPrePass = false;
      mat.environmentIntensity = 1.62;
      mat.directIntensity = 1.26;
      mat.specularIntensity = 1.8;
      mat.zOffset = 0;
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.intensity = 1.0;
      mat.clearCoat.roughness = 0.03;
    } else if (mat.name.includes('Lamp_Taillight') || mat.name.endsWith('Taillight')) {
      mat.albedoColor = Color3.FromHexString('#420200');
      mat.emissiveColor = Color3.FromHexString('#b80a00');
      mat.emissiveIntensity = 1.15;
      mat.metallic = 0.04;
      mat.roughness = 0.16;
    } else if (mat.name.includes('Chrome_Mirror')) {
      mat.metallic = 0.94;
      mat.roughness = 0.105;
      mat.environmentIntensity = 1.071;
      mat.directIntensity = 1.26;
      mat.specularIntensity = 1.26;
    }
  }
}

function buildRevolvedRingMesh(
  name: string,
  scene: Scene,
  prof: [number, number][], // [radius, x]
  segs: number,
  flipWinding: boolean,
  mat: Material,
  parent: TransformNode,
): Mesh {
  const positions: number[] = [];
  const indices: number[] = [];
  const pLen = prof.length;

  for (let i = 0; i < segs; i++) {
    const a = (2 * Math.PI * i) / segs;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    for (let j = 0; j < pLen; j++) {
      const [rr, xx] = prof[j];
      positions.push(xx, rr * ca, rr * sa);
    }
  }

  for (let i = 0; i < segs; i++) {
    const inext = (i + 1) % segs;
    for (let j = 0; j < pLen; j++) {
      const jn = (j + 1) % pLen;
      const a = i * pLen + j;
      const b = inext * pLen + j;
      const c = inext * pLen + jn;
      const d = i * pLen + jn;
      if (!flipWinding) {
        indices.push(a, b, c, a, c, d);
      } else {
        indices.push(a, c, b, a, d, c);
      }
    }
  }

  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals, { useRightHandedSystem: true });

  const mesh = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = positions;
  vd.normals = normals;
  vd.indices = indices;
  vd.applyToMesh(mesh, false);

  mesh.parent = parent;
  mesh.material = mat;
  mesh.receiveShadows = false;
  return mesh;
}

export function upgradeChallengerWheels(
  rootNode: TransformNode,
  scene: Scene,
  prefix: string,
): void {
  const allNodes = rootNode.getDescendants(false);
  const byClean = (target: string) =>
    allNodes.find((n) => stripPrefix(n.name, prefix) === target);

  // Nudge wheel track slightly outward (+1.2 cm/side) so wider 285/345 tires sit razor-flush to widebody arches
  for (const [suspName, dx] of [
    ['Suspension_FL', 0.012],
    ['Suspension_FR', -0.012],
    ['Suspension_RL', 0.012],
    ['Suspension_RR', -0.012],
  ] as [string, number][]) {
    const node = byClean(suspName);
    if (node instanceof TransformNode) {
      node.position.x += dx;
    }
  }

  // Shared materials per car for deep-dish black wheels & wide tires
  const tireMat = new PBRMaterial(`${prefix}WideTire_Mat`, scene);
  tireMat.albedoColor = new Color3(0.036, 0.039, 0.046);
  tireMat.metallic = 0.0;
  tireMat.roughness = 0.84;
  tireMat.environmentIntensity = 0.24;
  tireMat.specularIntensity = 0.24;
  tireMat.directIntensity = 0.95;
  tireMat.clearCoat.isEnabled = false;

  const barrelMat = new PBRMaterial(`${prefix}DeepDishBlack_Mat`, scene);
  barrelMat.albedoColor = Color3.FromHexString('#090b0f');
  barrelMat.metallic = 0.74;
  barrelMat.roughness = 0.14;
  barrelMat.environmentIntensity = 1.55;
  barrelMat.enableSpecularAntiAliasing = true;
  barrelMat.clearCoat.isEnabled = true;
  barrelMat.clearCoat.intensity = 0.95;
  barrelMat.clearCoat.roughness = 0.05;

  const spokeMat = new PBRMaterial(`${prefix}BlackSpoke_Mat`, scene);
  spokeMat.albedoColor = Color3.FromHexString('#0d0f14');
  spokeMat.metallic = 0.62;
  spokeMat.roughness = 0.22;
  spokeMat.environmentIntensity = 1.40;
  spokeMat.enableSpecularAntiAliasing = true;
  spokeMat.clearCoat.isEnabled = true;
  spokeMat.clearCoat.intensity = 0.75;
  spokeMat.clearCoat.roughness = 0.10;

  const lugMat = new PBRMaterial(`${prefix}WheelLug_Mat`, scene);
  lugMat.albedoColor = Color3.FromHexString('#d1d5db');
  lugMat.metallic = 1.0;
  lugMat.roughness = 0.12;
  lugMat.environmentIntensity = 1.4;
  lugMat.enableSpecularAntiAliasing = true;

  const rotorMat = new PBRMaterial(`${prefix}BigRotor_Mat`, scene);
  rotorMat.albedoColor = Color3.FromHexString('#9ca3af');
  rotorMat.metallic = 0.92;
  rotorMat.roughness = 0.24;
  rotorMat.environmentIntensity = 1.25;
  rotorMat.enableSpecularAntiAliasing = true;

  const wheelSpecs: { tag: string; isLeft: boolean; radius: number; width: number }[] = [
    { tag: 'FL', isLeft: true, radius: 0.345, width: 0.285 },
    { tag: 'FR', isLeft: false, radius: 0.345, width: 0.285 },
    { tag: 'RL', isLeft: true, radius: 0.355, width: 0.345 },
    { tag: 'RR', isLeft: false, radius: 0.355, width: 0.345 },
  ];

  for (const spec of wheelSpecs) {
    const wheelNode = byClean(`Wheel_${spec.tag}`);
    if (!(wheelNode instanceof TransformNode)) continue;

    // Hide old Magnum 500 submeshes
    for (const suffix of ['_Tire', '_ChromeBarrel', '_ChromeSpokes', '_DarkInserts', '_BrakeRotor']) {
      const oldPart = byClean(`Wheel_${spec.tag}${suffix}`);
      if (oldPart instanceof AbstractMesh) {
        oldPart.isVisible = false;
      }
    }

    const sign = spec.isLeft ? 1 : -1;
    const hw = spec.width * 0.5;
    const rOuter = spec.radius;
    const rRim = rOuter * 0.785; // Modern widebody 20/21-inch low-profile proportion
    const segs = 40;

    // 1. Wide low-profile radial tire
    const tireProf: [number, number][] = [
      [rRim, -hw * 0.86],
      [rRim + 0.022, -hw * 1.01],
      [rOuter - 0.022, -hw * 0.99],
      [rOuter, -hw * 0.88],
      [rOuter, hw * 0.88],
      [rOuter - 0.022, hw * 0.99],
      [rRim + 0.022, hw * 1.01],
      [rRim, hw * 0.86],
    ];
    buildRevolvedRingMesh(
      `${prefix}Wheel_${spec.tag}_WideTire`,
      scene,
      tireProf,
      segs,
      false,
      tireMat,
      wheelNode,
    );

    // 2. Deep-dish stepped gloss-black outer barrel
    const dishStepX = sign * (hw * 0.14);
    const barrelProf: [number, number][] = [
      [rRim + 0.010, sign * (hw * 0.93)],
      [rRim - 0.015, sign * (hw * 0.93)],
      [rRim - 0.023, sign * (hw * 0.42)],
      [rRim - 0.026, dishStepX],
      [rRim - 0.026, -sign * (hw * 0.78)],
      [rRim + 0.006, -sign * (hw * 0.86)],
      [rRim - 0.008, -sign * (hw * 0.86)],
      [rRim - 0.036, -sign * (hw * 0.76)],
      [rRim - 0.036, dishStepX],
      [rRim - 0.005, sign * (hw * 0.42)],
    ];
    buildRevolvedRingMesh(
      `${prefix}Wheel_${spec.tag}_DeepDishBarrel`,
      scene,
      barrelProf,
      segs,
      !spec.isLeft,
      barrelMat,
      wheelNode,
    );

    // 3. Recessed concave Split-5 (10-spoke Y-pattern) gloss-black spider + center hub
    const spokeParts: Mesh[] = [];
    const hubX = sign * (hw * 0.10);
    const rimAttachX = sign * (hw * 0.20);
    const spokeLen = rRim - 0.052;

    const hub = MeshBuilder.CreateCylinder(
      `${prefix}Hub_${spec.tag}`,
      { diameterTop: 0.118, diameterBottom: 0.132, height: 0.044, tessellation: 20 },
      scene,
    );
    hub.rotation.z = sign * -Math.PI * 0.5;
    hub.position.set(hubX + sign * 0.008, 0, 0);
    spokeParts.push(hub);

    // Inner lip step ring for crisp spoke attachment
    for (let k = 0; k < 5; k++) {
      const baseAng = (k * 72 * Math.PI) / 180;
      for (const splay of [-0.19, 0.19]) {
        const ang = baseAng + splay;
        const rMid = 0.052 + spokeLen * 0.5;
        const yMid = Math.cos(ang) * rMid;
        const zMid = Math.sin(ang) * rMid;

        const branch = MeshBuilder.CreateBox(
          `${prefix}Spk_${spec.tag}_${k}_${splay}`,
          { width: 0.024, height: spokeLen * 1.04, depth: 0.022 },
          scene,
        );
        branch.position.set((hubX + rimAttachX) * 0.5, yMid, zMid);
        // Rotate radial branch in YZ plane and tilt slightly outward into deep barrel (concave dish)
        branch.rotation.set(ang + splay * 0.42, 0, sign * -0.09);
        spokeParts.push(branch);
      }
    }

    const mergedSpokes = Mesh.MergeMeshes(spokeParts, true, true, undefined, false, false);
    if (mergedSpokes) {
      mergedSpokes.name = `${prefix}Wheel_${spec.tag}_BlackSpokes`;
      mergedSpokes.parent = wheelNode;
      mergedSpokes.material = spokeMat;
      mergedSpokes.receiveShadows = false;
    }

    // 4. Center cap ring + 5 bright metallic lug nuts recessed in the deep dish
    const lugParts: Mesh[] = [];
    const capRing = MeshBuilder.CreateCylinder(
      `${prefix}Cap_${spec.tag}`,
      { diameter: 0.056, height: 0.014, tessellation: 18 },
      scene,
    );
    capRing.rotation.z = Math.PI * 0.5;
    capRing.position.set(hubX + sign * 0.032, 0, 0);
    lugParts.push(capRing);

    for (let k = 0; k < 5; k++) {
      const ang = ((k * 72 + 36) * Math.PI) / 180;
      const lug = MeshBuilder.CreateCylinder(
        `${prefix}Lug_${spec.tag}_${k}`,
        { diameter: 0.015, height: 0.022, tessellation: 6 },
        scene,
      );
      lug.rotation.z = Math.PI * 0.5;
      lug.position.set(hubX + sign * 0.028, Math.cos(ang) * 0.046, Math.sin(ang) * 0.046);
      lugParts.push(lug);
    }

    const mergedLugs = Mesh.MergeMeshes(lugParts, true, true, undefined, false, false);
    if (mergedLugs) {
      mergedLugs.name = `${prefix}Wheel_${spec.tag}_LugNuts`;
      mergedLugs.parent = wheelNode;
      mergedLugs.material = lugMat;
      mergedLugs.receiveShadows = false;
    }

    // 5. Large slotted metallic brake rotor clearly visible behind slim black Y-spokes
    const rotor = MeshBuilder.CreateCylinder(
      `${prefix}Wheel_${spec.tag}_BigRotor`,
      { diameter: 0.39, height: 0.022, tessellation: 28 },
      scene,
    );
    rotor.rotation.z = Math.PI * 0.5;
    rotor.position.set(-sign * 0.026, 0, 0);
    rotor.parent = wheelNode;
    rotor.material = rotorMat;
    rotor.receiveShadows = false;
  }
}

export interface ChallengerControllerOptions {
  enableHeadlightSpots?: boolean;
  initialX?: number;
  initialZ?: number;
  physPrefix?: string;
}

function buildCarUnderbodyFloorpan(
  bodyShell: TransformNode,
  scene: Scene,
  prefix: string,
  isI30: boolean,
  wheelWellsMesh: AbstractMesh | null,
): Mesh | null {
  const mat = new PBRMaterial(`${prefix}Underbody_InteriorFloorMat`, scene);
  mat.albedoColor = Color3.FromHexString('#111318');
  mat.metallic = 0.0;
  mat.roughness = 0.85;
  mat.environmentIntensity = 0.28;
  mat.specularIntensity = 0.24;
  mat.directIntensity = 0.95;
  mat.clearCoat.isEnabled = false;
  mat.backFaceCulling = false;

  if (wheelWellsMesh) {
    wheelWellsMesh.material = mat;
  }

  const parts: Mesh[] = [];
  const addPan = (
    name: string,
    width: number,
    height: number,
    depth: number,
    y: number,
    z: number,
  ) => {
    const box = MeshBuilder.CreateBox(
      `${prefix}${name}`,
      { width, height, depth },
      scene,
    );
    box.position.set(0, y, z);
    parts.push(box);
  };

  if (isI30) {
    // Hot Hatch i30 N: fitted inside rocker sills (|x|>=0.711), wheel wells (|x|>=0.420), and strictly clear of rear exhaust bays (|x|~0.485, z=-1.95..-1.75)
    addPan('Underbody_CabinPan', 1.48, 0.030, 1.98, 0.215, 0.0);
    addPan('Underbody_FrontTunnelPan', 0.82, 0.030, 0.78, 0.222, 1.33);
    addPan('Underbody_FrontApronPan', 1.28, 0.028, 0.38, 0.234, 1.86);
    addPan('Underbody_RearAxlePan', 0.80, 0.030, 0.78, 0.222, -1.32);
    addPan('Underbody_RearTrunkPan', 0.72, 0.028, 0.34, 0.242, -1.70);
  } else {
    // Dodge Challenger R/T: fitted inside rocker sills (|x|>=0.713), wheel wells (|x|>=0.440), and strictly clear of rear exhaust bays (|x|~0.505, z=-2.44..-1.85)
    addPan('Underbody_CabinPan', 1.50, 0.030, 2.12, 0.224, 0.04);
    addPan('Underbody_FrontTunnelPan', 0.86, 0.032, 0.80, 0.236, 1.45);
    addPan('Underbody_FrontApronPan', 1.48, 0.030, 0.56, 0.246, 2.07);
    addPan('Underbody_RearAxlePan', 0.82, 0.032, 0.84, 0.236, -1.38);
    addPan('Underbody_RearTrunkPan', 0.68, 0.028, 0.46, 0.252, -2.02);
  }

  const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false);
  if (!merged) return null;
  merged.name = `${prefix}Underbody_Floorpan`;
  merged.parent = bodyShell;
  merged.material = mat;
  merged.receiveShadows = false;
  return merged;
}

function buildI30InteriorCockpitShell(
  bodyShell: TransformNode,
  scene: Scene,
  prefix: string,
): Mesh | null {
  const mat = new PBRMaterial(`${prefix}Interior_CockpitLiner_Mat`, scene);
  mat.albedoColor = new Color3(0.032, 0.035, 0.042);
  mat.metallic = 0.0;
  mat.roughness = 0.86;
  mat.environmentIntensity = 0.22;
  mat.specularIntensity = 0.18;
  mat.directIntensity = 0.85;
  mat.clearCoat.isEnabled = false;
  mat.backFaceCulling = false;

  const parts: Mesh[] = [];
  const addBox = (
    name: string,
    width: number,
    height: number,
    depth: number,
    x: number,
    y: number,
    z: number,
  ) => {
    const box = MeshBuilder.CreateBox(`${prefix}${name}`, { width, height, depth }, scene);
    box.position.set(x, y, z);
    parts.push(box);
  };

  // Front firewall bulkhead sealing engine bay / front wheel wells from cabin
  addBox('Cabin_Firewall', 1.38, 0.64, 0.03, 0, 0.55, 0.80);

  // Rocker sill inner ledges under front doors (preserves door opening swing)
  for (const sign of [1, -1]) {
    addBox(`Cabin_SillLedge_${sign}`, 0.03, 0.08, 1.12, sign * 0.71, 0.265, 0.26);
    // Rear door inner trim wall (B-pillar z=-0.30 back to rear wheelhouse z=-0.94)
    addBox(`Cabin_RearDoorWall_${sign}`, 0.03, 0.69, 0.64, sign * 0.695, 0.575, -0.62);
    // Upper rear quarter trim wall above rear wheelhouse & below vigia/beltline
    addBox(`Cabin_QuarterWallFwd_${sign}`, 0.03, 0.26, 0.42, sign * 0.67, 0.79, -1.15);
    addBox(`Cabin_QuarterWallAft_${sign}`, 0.03, 0.24, 0.36, sign * 0.60, 0.78, -1.54);
    // Inner rear wheelhouse vertical side walls facing cargo bay
    addBox(`Cabin_WheelhouseWall_${sign}`, 0.03, 0.45, 0.78, sign * 0.415, 0.455, -1.33);
  }

  // Rear cargo floor pan, parcel shelf behind rear bench, and tailgate inner bulkhead
  addBox('Cabin_CargoFloor', 0.84, 0.03, 0.86, 0, 0.235, -1.39);
  addBox('Cabin_RearParcelShelf', 1.18, 0.026, 0.74, 0, 0.65, -1.43);
  addBox('Cabin_TailgateBulkhead', 1.04, 0.52, 0.03, 0, 0.64, -1.78);

  // Curved dark matte roof headliner tucked 2.6-3.9 cm below Roof_And_Pillars
  const headlinerStations: [number, number, number, number][] = [
    [0.20, 0.50, 1.346, 1.324],
    [-0.34, 0.51, 1.374, 1.344],
    [-0.96, 0.49, 1.340, 1.310],
    [-1.42, 0.45, 1.274, 1.246],
  ];
  const hlPos: number[] = [];
  const hlUvs: number[] = [];
  const hlIdx: number[] = [];
  for (let i = 0; i < headlinerStations.length; i++) {
    const [z, hw, yCenter, yEdge] = headlinerStations[i];
    const vCoord = i / Math.max(1, headlinerStations.length - 1);
    hlPos.push(-hw, yEdge, z, 0, yCenter, z, hw, yEdge, z);
    hlUvs.push(0, vCoord, 0.5, vCoord, 1, vCoord);
  }
  for (let i = 0; i < headlinerStations.length - 1; i++) {
    const r0 = i * 3;
    const r1 = (i + 1) * 3;
    hlIdx.push(r0, r0 + 1, r1 + 1, r0, r1 + 1, r1);
    hlIdx.push(r0 + 1, r0 + 2, r1 + 2, r0 + 1, r1 + 2, r1 + 1);
  }
  const hlNorm: number[] = [];
  VertexData.ComputeNormals(hlPos, hlIdx, hlNorm, { useRightHandedSystem: true });
  const headliner = new Mesh(`${prefix}Cabin_Headliner`, scene);
  const hlVd = new VertexData();
  hlVd.positions = hlPos;
  hlVd.normals = hlNorm;
  hlVd.uvs = hlUvs;
  hlVd.indices = hlIdx;
  hlVd.applyToMesh(headliner, false);
  parts.push(headliner);

  const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false);
  if (!merged) return null;
  merged.name = `${prefix}Cabin_InteriorShell`;
  merged.parent = bodyShell;
  merged.material = mat;
  merged.receiveShadows = false;
  return merged;
}

export function extractCarRig(
  rootNode: TransformNode,
  prefix = 'player_',
): CarRig {
  const allNodes = [rootNode, ...rootNode.getDescendants(false)];
  const nodeMap = new Map<string, TransformNode>();
  const meshMap = new Map<string, AbstractMesh>();

  for (const n of allNodes) {
    const clean = stripPrefix(n.name, prefix);
    if (n instanceof AbstractMesh) {
      meshMap.set(clean, n);
    }
    if (n instanceof TransformNode) {
      nodeMap.set(clean, n);
    }
  }

  const byName = (name: string): TransformNode | null => nodeMap.get(name) ?? null;
  const meshByName = (name: string): AbstractMesh | null => meshMap.get(name) ?? null;

  const suspFL = byName('Suspension_FL');
  const suspFR = byName('Suspension_FR');
  const suspRL = byName('Suspension_RL');
  const suspRR = byName('Suspension_RR');
  const bodyShell = byName('BodyShell');
  const interiorGroup = byName('InteriorGroup');
  const doorFL = byName('Door_FL_Pivot');
  const doorFR = byName('Door_FR_Pivot');
  const steerFL = byName('SteerKnuckle_FL');
  const steerFR = byName('SteerKnuckle_FR');
  const wheelFL = byName('Wheel_FL');
  const wheelFR = byName('Wheel_FR');
  const wheelRL = byName('Wheel_RL');
  const wheelRR = byName('Wheel_RR');

  // Clear glTF quaternions on Euler-animated nodes once at setup
  [
    bodyShell,
    interiorGroup,
    doorFL,
    doorFR,
    suspFL,
    suspFR,
    suspRL,
    suspRR,
    steerFL,
    steerFR,
    wheelFL,
    wheelFR,
    wheelRL,
    wheelRR,
  ].forEach(clearQuatForEuler);

  const isBaja =
    prefix.toLowerCase().includes('baja') ||
    (rootNode.name || '').toLowerCase().includes('baja') ||
    meshByName('RollCage_SantoAntonio') !== null;

  if (bodyShell && interiorGroup && interiorGroup.parent !== bodyShell) {
    interiorGroup.setParent(bodyShell);
  }
  if (isBaja && bodyShell) {
    const rollCageGroup = byName('RollCageGroup');
    const mechanicsGroup = byName('MechanicsGroup');
    if (rollCageGroup && rollCageGroup.parent !== bodyShell) {
      rollCageGroup.setParent(bodyShell);
    }
    if (mechanicsGroup && mechanicsGroup.parent !== bodyShell) {
      mechanicsGroup.setParent(bodyShell);
    }
  }

  const isI30 =
    prefix.toLowerCase().includes('i30') ||
    (rootNode.name || '').toLowerCase().includes('i30') ||
    meshByName('RearHatch_Emblem') !== null;

  const isPorsche =
    prefix.toLowerCase().includes('porsche') ||
    (rootNode.name || '').toLowerCase().includes('porsche') ||
    nodeMap.has('Porsche_930_Turbo_Root') ||
    nodeMap.has('Porsche_911_Root');

  const isLancia =
    prefix.toLowerCase().includes('lancia') ||
    (rootNode.name || '').toLowerCase().includes('lancia') ||
    nodeMap.has('Lancia_Fulvia_Rallye_Root');

  if (bodyShell && !isBaja && !isPorsche && !isLancia && !meshByName('Underbody_Floorpan')) {
    const floorpan = buildCarUnderbodyFloorpan(
      bodyShell,
      rootNode.getScene(),
      prefix,
      isI30,
      meshByName('WheelWells_Inner'),
    );
    if (floorpan) {
      meshMap.set('Underbody_Floorpan', floorpan);
    }
  }
  if (bodyShell && isI30 && !meshByName('Cabin_InteriorShell')) {
    const cockpitShell = buildI30InteriorCockpitShell(
      bodyShell,
      rootNode.getScene(),
      prefix,
    );
    if (cockpitShell) {
      meshMap.set('Cabin_InteriorShell', cockpitShell);
    }
  }

  let headlightMat: PBRMaterial | null = null;
  let taillightMat: PBRMaterial | null = null;

  if (isPorsche) {
    const scaleAlbedo = (mat: PBRMaterial, factor: number, minFloor = 0) => {
      const c = mat.albedoColor;
      if (!c) return;
      c.r = clamp(Math.max(c.r * factor, minFloor), 0, 1);
      c.g = clamp(Math.max(c.g * factor, minFloor), 0, 1);
      c.b = clamp(Math.max(c.b * factor, minFloor), 0, 1);
    };
    const visitedPorscheMats = new Set<Material>();
    for (const mesh of rootNode.getChildMeshes(false)) {
      mesh.receiveShadows = false;
      if (typeof mesh.disableEdgesRendering === 'function') {
        mesh.disableEdgesRendering();
      }
      const mat = mesh.material;
      if (!mat) continue;
      if ('wireframe' in mat) {
        (mat as { wireframe: boolean }).wireframe = false;
      }
      if ('pointsCloud' in mat) {
        (mat as { pointsCloud: boolean }).pointsCloud = false;
      }
      if (!(mat instanceof PBRMaterial) || visitedPorscheMats.has(mat)) continue;
      visitedPorscheMats.add(mat);
      mat.enableSpecularAntiAliasing = true;
      mat.directIntensity = 1.62;

      if (mat.name === 'paint') {
        // Replace dark gunmetal/lead (metallic=1.0, baseColor ~0.09) with crisp bright Porsche Silver metallic
        mat.albedoColor = Color3.FromHexString('#c4cbd6');
        mat.metallic = 0.36;
        mat.roughness = 0.24;
        mat.ambientTextureStrength = 0.45;
        mat.clearCoat.isEnabled = true;
        mat.clearCoat.intensity = 0.82;
        mat.clearCoat.roughness = 0.11;
        mat.directIntensity = 1.52;
        mat.environmentIntensity = 1.18;
        mat.specularIntensity = 1.38;
      } else if (mat.name === 'coat') {
        // Original coat mesh blends a dark grey surface grime texture over the whole shell
        mat.albedoColor = Color3.White();
        mat.alpha = 0.04;
        mat.environmentIntensity = 1.15;
      } else if (mat.name === '930_rim') {
        scaleAlbedo(mat, 1.32);
        mat.metallic = 0.78;
        if (typeof mat.roughness === 'number') {
          mat.roughness = Math.min(mat.roughness, 0.40);
        }
        mat.environmentIntensity = 1.38;
        mat.specularIntensity = 1.4;
      } else if (mat.name === '930_chromes') {
        scaleAlbedo(mat, 1.25);
        if (typeof mat.roughness === 'number') {
          mat.roughness = Math.min(mat.roughness, 0.35);
        }
        mat.environmentIntensity = 1.38;
      } else if (mat.name === '930_plastics') {
        scaleAlbedo(mat, 1.44);
        mat.environmentIntensity = 1.04;
      } else if (mat.name === '930_tire') {
        scaleAlbedo(mat, 1.45);
        mat.environmentIntensity = 1.02;
      } else if (mat.name === '930_stickers') {
        scaleAlbedo(mat, 1.42);
        mat.environmentIntensity = 1.22;
      } else if (mat.name === 'plate') {
        scaleAlbedo(mat, 1.55);
        mat.environmentIntensity = 1.06;
      } else if (mat.name === '930_wunderbaum') {
        scaleAlbedo(mat, 1.38);
        mat.environmentIntensity = 1.02;
      } else if (mat.name === 'glass') {
        mat.directIntensity = 1.55;
        mat.environmentIntensity = 1.60;
        mat.specularIntensity = 1.55;
      } else if (mat.name === 'black' || mat.name === 'material_0') {
        mat.directIntensity = 1.48;
        mat.environmentIntensity = 0.86;
      } else {
        mat.environmentIntensity = 1.15;
      }

      if (mat.name === 'Lamp_Headlight_930') {
        mat.emissiveColor = Color3.FromHexString('#ffefd1');
        mat.emissiveIntensity = 1.1;
        headlightMat = mat;
      } else if (mat.name === 'Lamp_Taillight_930') {
        mat.emissiveColor.copyFrom(TAILLIGHT_NORMAL_EMISSIVE);
        mat.emissiveIntensity = 0.75;
        taillightMat = mat;
      }
    }
    if (!rootNode.rotationQuaternion) {
      rootNode.rotationQuaternion = Quaternion.Identity();
    }
  } else if (isLancia) {
    const visitedLanciaMats = new Set<Material>();
    for (const mesh of rootNode.getChildMeshes(false)) {
      mesh.receiveShadows = false;
      if (typeof mesh.disableEdgesRendering === 'function') {
        mesh.disableEdgesRendering();
      }
      const mat = mesh.material;
      if (!mat) continue;
      if ('wireframe' in mat) {
        (mat as { wireframe: boolean }).wireframe = false;
      }
      if ('pointsCloud' in mat) {
        (mat as { pointsCloud: boolean }).pointsCloud = false;
      }
      if (!(mat instanceof PBRMaterial) || visitedLanciaMats.has(mat)) continue;
      visitedLanciaMats.add(mat);
      mat.enableSpecularAntiAliasing = true;
      mat.directIntensity = 1.56;

      if (mat.name === '00_exter') {
        mat.metallic = 0.25;
        mat.roughness = 0.26;
        mat.ambientTextureStrength = 0.50;
        mat.clearCoat.isEnabled = true;
        mat.clearCoat.intensity = 0.78;
        mat.clearCoat.roughness = 0.12;
        mat.environmentIntensity = 1.24;
        mat.specularIntensity = 1.38;
      } else if (mat.name === '00_chrome') {
        mat.metallic = 0.88;
        mat.roughness = 0.22;
        mat.ambientTextureStrength = 0.55;
        mat.directIntensity = 1.65;
        mat.environmentIntensity = 1.42;
      } else if (mat.name === '00_roues') {
        mat.metallic = 0.28;
        mat.ambientTextureStrength = 0.45;
        mat.environmentIntensity = 1.08;
      } else if (mat.name === '00_tech') {
        mat.metallic = 0.42;
        mat.ambientTextureStrength = 0.45;
        mat.environmentIntensity = 1.04;
      } else if (mat.name === '00_autres') {
        mat.metallic = 0.45;
        mat.ambientTextureStrength = 0.50;
        mat.environmentIntensity = 1.12;
      } else if (mat.name === '00_decals') {
        mat.metallic = 0.05;
        mat.roughness = 0.45;
        mat.environmentIntensity = 1.12;
      } else if (mat.name === '00_vitres') {
        mat.directIntensity = 1.55;
        mat.environmentIntensity = 1.58;
        mat.specularIntensity = 1.55;
      } else if (mat.name === '00_inter') {
        mat.directIntensity = 1.40;
        mat.environmentIntensity = 0.85;
      } else if (mat.name === 'glass_flou') {
        mat.environmentIntensity = 1.35;
      } else if (
        mat.name === 'Lamp_Headlight_Fulvia_Ext' ||
        mat.name === 'Lamp_Taillight_Fulvia_Ext'
      ) {
        mat.environmentIntensity = 1.42;
      } else {
        mat.environmentIntensity = 1.15;
      }

      if (mat.name === 'Lamp_Headlight_Fulvia_Int') {
        mat.emissiveColor = Color3.FromHexString('#fff0cc');
        mat.emissiveIntensity = 1.15;
        headlightMat = mat;
      } else if (mat.name === 'Lamp_Taillight_Fulvia_Int') {
        mat.emissiveColor.copyFrom(TAILLIGHT_NORMAL_EMISSIVE);
        mat.emissiveIntensity = 0.85;
        taillightMat = mat;
      }
    }
    if (!rootNode.rotationQuaternion) {
      rootNode.rotationQuaternion = Quaternion.Identity();
    }
  } else {
    upgradeChallengerPaintAndGlass(rootNode);
    upgradeChallengerGeometryAndOutlines(
      rootNode,
      rootNode.getScene(),
      prefix,
    );

    for (const mesh of meshMap.values()) {
      mesh.receiveShadows = false;
      const mat = mesh.material;
      if (mat instanceof PBRMaterial) {
        mat.enableSpecularAntiAliasing = true;
      }
      if (
        mat &&
        mat instanceof PBRMaterial &&
        !mat.name.includes('CarPaint_Crimson') &&
        !mat.name.includes('CarPaint_PerformanceBlue') &&
        !mat.name.includes('CarPaint_SportRed') &&
        !mat.name.includes('CarPaint_NardoGray') &&
        !mat.name.includes('CarPaint_PorscheSilver') &&
        !mat.name.endsWith('Paint') &&
        !mat.name.includes('Accent_SportRed') &&
        !mat.name.includes('Wheel_DarkPocket') &&
        !mat.name.includes('Wheel_MachinedLip') &&
        !mat.name.includes('Wheel_PorscheGunmetal') &&
        !mat.name.includes('Wheel_ForgedSpoke') &&
        !mat.name.includes('Brake_RotorSteel') &&
        !mat.name.includes('Brake_CaliperRed') &&
        !mat.name.includes('Plate_White') &&
        !mat.name.includes('Lamp_WhiteReverse') &&
        !mat.name.includes('Cabin_Glass') &&
        !mat.name.includes('Chrome_Mirror') &&
        !mat.name.includes('RacingStripe') &&
        !mat.name.includes('TailPanel_MatteBlack') &&
        !mat.name.includes('Trim_GlossBlack') &&
        !mat.name.includes('Trim_DarkAnodized') &&
        !mat.name.includes('Tire_Rubber') &&
        !mat.name.includes('Underbody_InteriorFloorMat') &&
        !mat.name.includes('Interior_CockpitLiner')
      ) {
        mat.environmentIntensity = 0.504;
        mat.directIntensity = 1.26;
      }
    }

    const getEmissiveMat = (meshName: string, defaultHex: string): PBRMaterial | null => {
      const m = meshByName(meshName);
      if (!m || !(m.material instanceof PBRMaterial)) return null;
      if (m.material.emissiveColor.r === 0 && m.material.emissiveColor.g === 0 && m.material.emissiveColor.b === 0) {
        m.material.emissiveColor = Color3.FromHexString(defaultHex);
      }
      if (meshName === 'HeadlightLamps') {
        m.material.backFaceCulling = true;
        if (isI30) {
          m.material.albedoColor = Color3.FromHexString('#f4f9ff');
          m.material.emissiveColor = Color3.FromHexString('#ffffff');
          m.material.emissiveIntensity = 1.55;
        } else {
          m.material.albedoColor = Color3.FromHexString('#fff6e5');
          m.material.emissiveColor = Color3.FromHexString('#ffefd1');
        }
      }
      return m.material;
    };

    if (!rootNode.rotationQuaternion) {
      rootNode.rotationQuaternion = Quaternion.Identity();
    }
    headlightMat = getEmissiveMat('HeadlightLamps', '#fff2d4');
    taillightMat = getEmissiveMat('TaillightLamps', '#b80a00');
    if (taillightMat) {
      if (prefix.startsWith('player_') && !taillightMat.name.startsWith(prefix)) {
        const clonedTailMat = taillightMat.clone(`${prefix}TaillightMat`);
        const tailMesh = meshByName('TaillightLamps');
        if (tailMesh) {
          tailMesh.material = clonedTailMat;
        }
        taillightMat = clonedTailMat;
      }
      taillightMat.albedoColor = Color3.FromHexString('#420200');
      taillightMat.emissiveColor.copyFrom(TAILLIGHT_NORMAL_EMISSIVE);
      taillightMat.emissiveIntensity = 1.15;
      for (const [cleanName, m] of meshMap.entries()) {
        if (
          cleanName.includes('TaillightLamps') ||
          cleanName.includes('ThirdBrake') ||
          m.material?.name.includes('Lamp_Taillight')
        ) {
          m.material = taillightMat;
        }
      }
    }
  }
  const hasCustomLights = isPorsche || isLancia;
  const markerMat = hasCustomLights
    ? null
    : (() => {
        const m = meshByName('MarkerLamps');
        if (!m || !(m.material instanceof PBRMaterial)) return null;
        if (m.material.emissiveColor.r === 0 && m.material.emissiveColor.g === 0 && m.material.emissiveColor.b === 0) {
          m.material.emissiveColor = Color3.FromHexString('#f59e0b');
        }
        return m.material;
      })();
  const rearMarkerMat = hasCustomLights
    ? null
    : (() => {
        const m = meshByName('RearSideMarkers');
        if (!m || !(m.material instanceof PBRMaterial)) return null;
        if (m.material.emissiveColor.r === 0 && m.material.emissiveColor.g === 0 && m.material.emissiveColor.b === 0) {
          m.material.emissiveColor = Color3.FromHexString('#dc2626');
        }
        return m.material;
      })();

  return {
    root: rootNode,
    bodyShell,
    doorFL,
    doorFR,
    steerFL,
    steerFR,
    wheelFL,
    wheelFR,
    wheelRL,
    wheelRR,
    suspFL,
    suspFR,
    suspRL,
    suspRR,
    headlightMat,
    taillightMat,
    markerMat,
    rearMarkerMat,
    baseHeights: {
      suspFL: suspFL ? suspFL.position.y : FRONT_RADIUS,
      suspFR: suspFR ? suspFR.position.y : FRONT_RADIUS,
      suspRL: suspRL ? suspRL.position.y : REAR_RADIUS,
      suspRR: suspRR ? suspRR.position.y : REAR_RADIUS,
      bodyY: bodyShell ? bodyShell.position.y : 0,
    },
  };
}

interface HeadlightPodCoord {
  x: number;
  y: number;
  z: number;
  flareW: number;
  flareH: number;
  flareWeight: number;
}

interface VehicleHeadlightProfile {
  spotHex: string;
  coneRgb: readonly [number, number, number];
  pods: readonly HeadlightPodCoord[];
}

function getHeadlightProfile(carId: CarModelId): VehicleHeadlightProfile {
  if (carId === 'i30') {
    return {
      spotHex: '#e8f4ff',
      coneRgb: [0.80, 0.91, 1.0],
      pods: [
        { x: -0.656, y: 0.653, z: 1.925, flareW: 0.56, flareH: 0.28, flareWeight: 0.95 },
        { x: -0.564, y: 0.636, z: 1.955, flareW: 0.72, flareH: 0.34, flareWeight: 1.0 },
        { x: 0.564, y: 0.636, z: 1.955, flareW: 0.72, flareH: 0.34, flareWeight: 1.0 },
        { x: 0.656, y: 0.653, z: 1.925, flareW: 0.56, flareH: 0.28, flareWeight: 0.95 },
      ],
    };
  }
  if (carId === 'lancia_fulvia') {
    return {
      spotHex: '#fff0cc',
      coneRgb: [1.0, 0.92, 0.74],
      pods: [
        { x: -0.568, y: 0.519, z: 1.950, flareW: 0.64, flareH: 0.34, flareWeight: 0.96 },
        { x: -0.389, y: 0.515, z: 1.981, flareW: 0.70, flareH: 0.36, flareWeight: 1.0 },
        { x: 0.389, y: 0.515, z: 1.981, flareW: 0.70, flareH: 0.36, flareWeight: 1.0 },
        { x: 0.568, y: 0.519, z: 1.950, flareW: 0.64, flareH: 0.34, flareWeight: 0.96 },
        { x: -0.324, y: 0.331, z: 2.079, flareW: 0.48, flareH: 0.26, flareWeight: 0.74 },
        { x: 0.324, y: 0.331, z: 2.079, flareW: 0.48, flareH: 0.26, flareWeight: 0.74 },
      ],
    };
  }
  if (carId === 'porsche_911') {
    return {
      spotHex: '#ffebc4',
      coneRgb: [1.0, 0.90, 0.72],
      pods: [
        { x: -0.653, y: 0.645, z: 1.791, flareW: 0.74, flareH: 0.38, flareWeight: 1.0 },
        { x: 0.653, y: 0.645, z: 1.791, flareW: 0.74, flareH: 0.38, flareWeight: 1.0 },
        { x: -0.488, y: 0.264, z: 2.022, flareW: 0.44, flareH: 0.24, flareWeight: 0.68 },
        { x: 0.488, y: 0.264, z: 2.022, flareW: 0.44, flareH: 0.24, flareWeight: 0.68 },
      ],
    };
  }
  if (carId === 'baja_buggy') {
    return {
      spotHex: '#fff0c8',
      coneRgb: [1.0, 0.92, 0.73],
      pods: [
        { x: -0.368, y: 0.750, z: 1.926, flareW: 0.72, flareH: 0.36, flareWeight: 1.0 },
        { x: 0.368, y: 0.750, z: 1.926, flareW: 0.72, flareH: 0.36, flareWeight: 1.0 },
        { x: -0.135, y: 0.858, z: 2.049, flareW: 0.54, flareH: 0.28, flareWeight: 0.88 },
        { x: 0.135, y: 0.858, z: 2.049, flareW: 0.54, flareH: 0.28, flareWeight: 0.88 },
      ],
    };
  }
  // Challenger twin quad angel-eye pods
  return {
    spotHex: '#ffebbf',
    coneRgb: [1.0, 0.89, 0.67],
    pods: [
      { x: -0.652, y: 0.568, z: 2.356, flareW: 0.68, flareH: 0.34, flareWeight: 1.0 },
      { x: -0.490, y: 0.568, z: 2.375, flareW: 0.56, flareH: 0.28, flareWeight: 0.88 },
      { x: 0.490, y: 0.568, z: 2.375, flareW: 0.56, flareH: 0.28, flareWeight: 0.88 },
      { x: 0.652, y: 0.568, z: 2.356, flareW: 0.68, flareH: 0.34, flareWeight: 1.0 },
    ],
  };
}

const headlightFlareTexCache = new WeakMap<Scene, DynamicTexture>();

function getHeadlightFlareTexture(scene: Scene): DynamicTexture {
  let tex = headlightFlareTexCache.get(scene);
  if (tex) return tex;

  const size = 128;
  const half = size * 0.5;
  tex = new DynamicTexture('headlightFlareTex', size, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, size, size);

  // Soft circular radial optical halo
  const halo = ctx.createRadialGradient(half, half, 0, half, half, half * 0.92);
  halo.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  halo.addColorStop(0.14, 'rgba(255, 255, 255, 0.88)');
  halo.addColorStop(0.32, 'rgba(255, 255, 255, 0.34)');
  halo.addColorStop(0.62, 'rgba(255, 255, 255, 0.08)');
  halo.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, size, size);

  // Sleek horizontal anamorphic automotive lens streak
  ctx.save();
  ctx.translate(half, half);
  ctx.scale(1.0, 0.14);
  const streak = ctx.createRadialGradient(0, 0, 1, 0, 0, half * 0.96);
  streak.addColorStop(0.0, 'rgba(255, 255, 255, 0.92)');
  streak.addColorStop(0.28, 'rgba(255, 255, 255, 0.42)');
  streak.addColorStop(0.68, 'rgba(255, 255, 255, 0.10)');
  streak.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = streak;
  ctx.beginPath();
  ctx.arc(0, 0, half * 0.96, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Subtle vertical star ray
  ctx.save();
  ctx.translate(half, half);
  ctx.scale(0.16, 0.65);
  const vStreak = ctx.createRadialGradient(0, 0, 1, 0, 0, half * 0.85);
  vStreak.addColorStop(0.0, 'rgba(255, 255, 255, 0.62)');
  vStreak.addColorStop(0.45, 'rgba(255, 255, 255, 0.16)');
  vStreak.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = vStreak;
  ctx.beginPath();
  ctx.arc(0, 0, half * 0.85, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  tex.hasAlpha = true;
  tex.update(true);
  headlightFlareTexCache.set(scene, tex);
  return tex;
}

function registerHeadlightShaders(): void {
  if (!Effect.ShadersStore['headlightFlareVertexShader']) {
    Effect.ShadersStore['headlightFlareVertexShader'] = `
      precision highp float;
      attribute vec3 position;
      attribute vec2 uv;
      attribute vec4 color;

      uniform mat4 world;
      uniform mat4 view;
      uniform mat4 viewProjection;
      uniform vec3 uCamPos;

      varying vec2 vUv;
      varying float vCamAlign;

      void main(void) {
        vec3 centerW = (world * vec4(position, 1.0)).xyz;
        vec3 toCam = uCamPos - centerW;
        float distToCam = length(toCam);
        vec3 dirToCam = distToCam > 0.001 ? toCam / distToCam : vec3(0.0, 0.0, 1.0);
        vec3 fwdW = normalize((world * vec4(0.0, 0.0, 1.0, 0.0)).xyz);
        
        // Headlights shine forward (+Z in car local space).
        // Flares should only appear when the camera is actually in front of the headlights looking back at them.
        // Behind or perpendicular to the headlight plane (dot(fwdW, dirToCam) <= 0.12), flare is completely hidden.
        float facingDot = dot(fwdW, dirToCam);
        float frontFactor = smoothstep(0.12, 0.45, facingDot);
        vCamAlign = frontFactor * color.a;

        vec3 camRight = vec3(view[0][0], view[1][0], view[2][0]);
        vec3 camUp = vec3(view[0][1], view[1][1], view[2][1]);
        vec2 cOffset = (uv - 0.5) * 2.0;
        // Position flare precisely at the pod without pushing through objects
        vec3 worldPos = centerW + camRight * (cOffset.x * color.r) + camUp * (cOffset.y * color.g);

        vUv = uv;
        gl_Position = viewProjection * vec4(worldPos, 1.0);
      }
    `;

    Effect.ShadersStore['headlightFlareFragmentShader'] = `
      precision highp float;
      uniform sampler2D uFlareTex;
      uniform vec3 uBeamColor;
      uniform float uIntensity;

      varying vec2 vUv;
      varying float vCamAlign;

      void main(void) {
        if (uIntensity <= 0.002 || vCamAlign <= 0.002) {
          discard;
        }
        vec4 texSample = texture2D(uFlareTex, vUv);
        float alpha = texSample.a * vCamAlign * uIntensity;
        if (alpha < 0.004) {
          discard;
        }
        vec3 flareCol = mix(uBeamColor, vec3(1.0), texSample.r * 0.45);
        gl_FragColor = vec4(flareCol * texSample.rgb, clamp(alpha, 0.0, 1.0));
      }
    `;
  }
}

function buildHeadlightFlareMesh(
  name: string,
  scene: Scene,
  profile: VehicleHeadlightProfile,
): { mesh: Mesh; mat: ShaderMaterial } {
  registerHeadlightShaders();

  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  for (let p = 0; p < profile.pods.length; p++) {
    const pod = profile.pods[p];
    const baseV = p * 4;
    for (const [u, v] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ] as const) {
      positions.push(pod.x, pod.y, pod.z);
      uvs.push(u, v);
      colors.push(pod.flareW, pod.flareH, 0.0, pod.flareWeight);
    }
    indices.push(baseV, baseV + 1, baseV + 2, baseV, baseV + 2, baseV + 3);
  }

  const mesh = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = positions;
  vd.uvs = uvs;
  vd.colors = colors;
  vd.indices = indices;
  vd.applyToMesh(mesh, false);
  mesh.hasVertexAlpha = false;
  mesh.receiveShadows = false;
  mesh.isPickable = false;

  const mat = new ShaderMaterial(
    `${name}_mat`,
    scene,
    { vertex: 'headlightFlare', fragment: 'headlightFlare' },
    {
      attributes: ['position', 'uv', 'color'],
      uniforms: ['world', 'view', 'viewProjection', 'uCamPos', 'uBeamColor', 'uIntensity'],
      samplers: ['uFlareTex'],
      needAlphaBlending: true,
    },
  );
  mat.alphaMode = Engine.ALPHA_ADD;
  mat.disableDepthWrite = true;
  mat.depthFunction = Engine.LEQUAL;
  mat.backFaceCulling = false;
  mat.setTexture('uFlareTex', getHeadlightFlareTexture(scene));
  mat.setColor3('uBeamColor', new Color3(profile.coneRgb[0], profile.coneRgb[1], profile.coneRgb[2]));
  mat.setFloat('uIntensity', 0);
  mat.setVector3('uCamPos', Vector3.Zero());
  mesh.onBeforeRenderObservable.add(() => {
    const camPos = scene.activeCamera?.globalPosition;
    if (camPos) {
      mat.setVector3('uCamPos', camPos);
    }
  });

  mesh.material = mat;
  mesh.isVisible = false;
  return { mesh, mat };
}

export class ChallengerMechanicsController {
  public readonly spec: VehicleSpec;
  public rig: CarRig;
  public physNode: TransformNode;
  public physBody: PhysicsBody;

  public pos = new Vector3(0, groundHeightAt(0, 0), 0);
  public yaw = 0; // radians, 0 = facing +Z
  public speed = 0; // m/s signed (+ forward, - reverse)
  public latVel = 0; // m/s along local +X (left axis)
  public slipAngleRad = 0; // signed slip angle (>0 when tail swings right)
  public yawRate = 0; // current yaw rate (rad/s)
  public steer = 0; // -1..1 speed-sensitive smoothed
  public rpm = 840;
  public gear = 1; // 1..6, 0 = N, -1 = R

  private doorAnim = 0;
  private pitchRad = 0;
  private rollRad = 0;
  public slipRatio = 0;
  public slopePitchRad = 0;
  public slopeRollRad = 0;
  private heaveY = groundHeightAt(0, 0);
  private prevGroundY = groundHeightAt(0, 0);
  private smoothVy = 0;
  private prevSpeed = 0;
  private smoothLongAccel = 0;
  private smoothLatAccel = 0;
  private smoothBrake = 0;
  private prevSteer = 0;
  private flickYawBoost = 0;
  private shiftDipTimer = 0;
  private revMatchTimer = 0;
  private autoShiftCooldown = 0;
  private lastGear = 1;
  private curbBlend = 0;
  private offRoadBlend = 0;
  public wheelspinSlip = 0;
  public nitro = 0.35;
  public nitroActive = false;
  public get nitroCharge(): number {
    return this.nitro;
  }
  private nitroTopSpeedBoost = 0;
  private visualSteer = 0;
  private wheelAngleFront = 0;
  private wheelAngleRear = 0;
  private elapsed = 0;
  private suspOffsets: [number, number, number, number] = [0, 0, 0, 0];

  private readonly isPlayerHeadlights: boolean;
  private readonly headlightProfile: VehicleHeadlightProfile;
  private nightFactor = 0;
  private forwardObstacleDist = 132;
  private leftSpotLight: SpotLight | null = null;
  private rightSpotLight: SpotLight | null = null;
  private headlightFlareMesh: Mesh | null = null;
  private headlightFlareMat: ShaderMaterial | null = null;
  private readonly initialX: number;
  private readonly initialZ: number;
  private impactCooldown = 0;
  private sparkCooldown = 0;
  private wallGrazeCooldown = 0;
  private wallScrapeIntensity = 0;
  private trackWpHint = 0;
  private lastCommandedVx = 0;
  private lastCommandedVz = 0;
  private lastCommandedYaw = 0;
  private hasPrevCommand = false;
  private pendingImpactSpeed = 0;
  private pendingImpactScrape = 0;
  public pendingCameraImpact = 0;
  public pendingCameraImpactSide = 0;
  public readonly pendingSpark: CollisionSparkEvent = {
    active: false,
    worldX: 0,
    worldY: 0,
    worldZ: 0,
    normalX: 0,
    normalZ: 0,
    carVx: 0,
    carVz: 0,
    deltaV: 0,
    scrapeFactor: 0,
  };
  private needsPreStepSync = false;
  private impactPitchJolt = 0;
  private impactRollJolt = 0;
  private prevWheelCurb: [number, number, number, number] = [0, 0, 0, 0];
  private handlingTuning: CarHandlingTuning = { ...DEFAULT_HANDLING_TUNING };
  private readonly telemetryBuf: CarTelemetry = {
    speedKmh: 0,
    rpm: 840,
    gear: 1,
    gearLabel: 'P',
    steerDeg: 0,
    pitchDeg: 0,
    rollDeg: 0,
    suspTravelMm: [0, 0, 0, 0],
    isBraking: false,
    throttle: 0,
    brake: 0,
    posX: 0,
    posZ: 0,
    yawRad: 0,
    impactSpeed: 0,
    impactLateralScrape: 0,
    lap: 1,
    totalLaps: 3,
    position: 1,
    totalRacers: 5,
    lapTimeMs: 0,
    bestLapMs: null,
    totalRaceMs: 0,
    racePhase: 'ready',
    countdownLights: 0,
    raceStarted: false,
    raceFinished: false,
    isVictory: false,
    latAccel: 0,
    nitro: 0,
    nitroActive: false,
    npcDots: [],
    standings: [],
  };

  constructor(
    rig: CarRig,
    scene: Scene,
    isSoftwareGl: boolean,
    spec: VehicleSpec = CAR_SPECS.challenger,
    options: ChallengerControllerOptions = {},
  ) {
    this.spec = spec;
    this.rig = rig;
    this.initialX = options.initialX ?? 0;
    this.initialZ = options.initialZ ?? 0;
    const physPrefix = options.physPrefix ?? 'player_';
    const enableHeadlightSpots = options.enableHeadlightSpots ?? true;
    const startY = driveSurfaceHeightAt(this.initialX, this.initialZ).y;
    this.pos.set(this.initialX, startY, this.initialZ);
    this.heaveY = startY;
    this.prevGroundY = startY;
    this.smoothVy = 0;

    // Dedicated Havok Dynamic Rigid Body node
    this.physNode = new TransformNode(`${physPrefix}phys_${spec.id}`, scene);
    this.physNode.position.set(this.initialX, startY, this.initialZ);
    this.physNode.rotationQuaternion = Quaternion.Identity();

    const [bx, by, bz] = spec.physBoxSize;
    const [cmX, cmY, cmZ] = spec.centerOfMassOffset;
    this.physBody = new PhysicsBody(this.physNode, PhysicsMotionType.DYNAMIC, false, scene);
    const carShape = new PhysicsShapeBox(
      new Vector3(0, 0.56 + spec.rideHeight, 0),
      Quaternion.Identity(),
      new Vector3(bx, by, bz),
      scene,
    );
    carShape.material = { restitution: 0.12, friction: 0.03 };
    this.physBody.shape = carShape;
    this.physBody.setMassProperties({
      mass: spec.mass,
      centerOfMass: new Vector3(cmX, cmY, cmZ),
      // Infinite pitch/roll inertia so Havok never flips the car, only yaws on impacts
      inertia: new Vector3(1e9, spec.yawInertia, 1e9),
    });
    this.physBody.setGravityFactor(0);
    this.physBody.setLinearDamping(0);
    this.physBody.setAngularDamping(2.0);
    this.physBody.disablePreStep = true;

    this.isPlayerHeadlights = enableHeadlightSpots;
    this.headlightProfile = getHeadlightProfile(spec.id);

    if (!isSoftwareGl) {
      // 1. Optical starburst lens flares anchored to exact pods
      const lightParent = rig.bodyShell ?? rig.root;
      const flare = buildHeadlightFlareMesh(
        `${physPrefix}headlightFlare`,
        scene,
        this.headlightProfile,
      );
      flare.mesh.parent = lightParent;
      flare.mesh.position.set(0, 0, 0);
      flare.mesh.rotationQuaternion = Quaternion.Identity();
      this.headlightFlareMesh = flare.mesh;
      this.headlightFlareMat = flare.mat;

      // 2. Real dynamic dual SpotLights illuminating road, guardrails, terrain, props & NPCs straight ahead
      if (enableHeadlightSpots) {
        const spotCol = Color3.FromHexString(this.headlightProfile.spotHex);
        const [hx, hy, hz] = spec.headlightPos;
        const spotY = hy + 0.14;
        const spotZ = hz + 0.28;
        const makeSpot = (sideName: string, sideSign: number) => {
          const spot = new SpotLight(
            `${physPrefix}headlightSpot_${sideName}`,
            new Vector3(sideSign * hx, spotY, spotZ),
            new Vector3(sideSign * 0.018, -0.383, 1.0).normalize(),
            1.15,
            4.2,
            scene,
          );
          spot.parent = lightParent;
          spot.falloffType = Light.FALLOFF_STANDARD;
          spot.range = 132;
          spot.diffuse = spotCol.clone();
          spot.specular = spotCol.clone();
          spot.intensity = 1.0;
          spot.setEnabled(false);
          return spot;
        };
        this.leftSpotLight = makeSpot('L', -1);
        this.rightSpotLight = makeSpot('R', 1);
      }
    }
  }

  public setNightFactor(nightFactor: number) {
    this.nightFactor = clamp(nightFactor, 0, 1);
  }

  public setForwardObstacleDistance(dist: number) {
    this.forwardObstacleDist = Math.max(2.5, dist);
  }

  public dispose() {
    this.leftSpotLight?.dispose();
    this.leftSpotLight = null;
    this.rightSpotLight?.dispose();
    this.rightSpotLight = null;
    this.headlightFlareMesh?.dispose();
    this.headlightFlareMesh = null;
    this.headlightFlareMat?.dispose();
    this.headlightFlareMat = null;
    this.physBody.shape?.dispose();
    this.physBody.dispose();
    this.physNode.dispose();
    this.rig.root.dispose(false, false);
  }

  public resetPosition(x = this.initialX, z = this.initialZ) {
    const startY = driveSurfaceHeightAt(x, z).y;
    this.pos.set(x, startY, z);
    this.yaw = 0;
    this.speed = 0;
    this.latVel = 0;
    this.slipAngleRad = 0;
    this.yawRate = 0;
    this.prevSpeed = 0;
    this.smoothLongAccel = 0;
    this.smoothLatAccel = 0;
    this.smoothBrake = 0;
    this.prevSteer = 0;
    this.flickYawBoost = 0;
    this.shiftDipTimer = 0;
    this.revMatchTimer = 0;
    this.autoShiftCooldown = 0;
    this.lastGear = 1;
    this.curbBlend = 0;
    this.offRoadBlend = 0;
    this.wheelspinSlip = 0;
    this.slipRatio = 0;
    this.nitro = 0.35;
    this.nitroActive = false;
    this.nitroTopSpeedBoost = 0;
    this.steer = 0;
    this.visualSteer = 0;
    this.gear = 1;
    this.pitchRad = 0;
    this.rollRad = 0;
    this.slopePitchRad = 0;
    this.slopeRollRad = 0;
    this.heaveY = startY;
    this.prevGroundY = startY;
    this.smoothVy = 0;
    this.hasPrevCommand = false;
    this.lastCommandedVx = 0;
    this.lastCommandedVz = 0;
    this.lastCommandedYaw = 0;
    this.wallGrazeCooldown = 0;
    this.wallScrapeIntensity = 0;
    this.trackWpHint = 0;
    this.pendingImpactSpeed = 0;
    this.pendingImpactScrape = 0;
    this.pendingCameraImpact = 0;
    this.pendingCameraImpactSide = 0;
    this.pendingSpark.active = false;
    this.sparkCooldown = 0;
    this.impactPitchJolt = 0;
    this.impactRollJolt = 0;
    this.prevWheelCurb = [0, 0, 0, 0];
    this.suspOffsets = [0, 0, 0, 0];
    if (this.rig.suspFL) this.rig.suspFL.rotation.z = 0;
    if (this.rig.suspFR) this.rig.suspFR.rotation.z = 0;
    if (this.rig.suspRL) this.rig.suspRL.rotation.z = 0;
    if (this.rig.suspRR) this.rig.suspRR.rotation.z = 0;
    if (this.rig.bodyShell) {
      const staticPitchRad =
        this.spec.id === 'challenger'
          ? -0.015
          : this.spec.id === 'baja_buggy'
            ? 0.004
            : this.spec.id === 'porsche_911'
              ? -0.006
              : -0.008;
      const staticBodyLiftY =
        this.spec.id === 'challenger'
          ? 0.021
          : this.spec.id === 'baja_buggy'
            ? 0.0
            : this.spec.id === 'porsche_911'
              ? 0.008
              : 0.011;
      this.rig.bodyShell.position.y = this.rig.baseHeights.bodyY + staticBodyLiftY;
      this.rig.bodyShell.rotation.x = staticPitchRad;
    }

    this.physBody.disablePreStep = false;
    this.needsPreStepSync = true;
    this.physNode.position.set(x, startY, z);
    if (this.physNode.rotationQuaternion) {
      this.physNode.rotationQuaternion.copyFromFloats(0, 0, 0, 1);
    }
    this.physBody.setLinearVelocity(Vector3.Zero());
    this.physBody.setAngularVelocity(Vector3.Zero());
  }

  public syncExternalPose(x: number, z: number, yaw: number, speedScale = 0.85) {
    const y = driveSurfaceHeightAt(x, z).y;
    this.pos.set(x, y, z);
    this.yaw = yaw;
    this.speed *= speedScale;
    this.latVel *= 0.4;
    this.physBody.disablePreStep = false;
    this.needsPreStepSync = true;
    this.physNode.position.set(x, y, z);
    if (this.physNode.rotationQuaternion) {
      Quaternion.RotationYawPitchRollToRef(yaw, 0, 0, this.physNode.rotationQuaternion);
    }
  }

  public getCommandedVelocity(): { vx: number; vz: number } {
    return { vx: this.lastCommandedVx, vz: this.lastCommandedVz };
  }

  /**
   * Applies realistic mild deceleration, lateral deflection, and suspension jolt
   * when breaking through roadside poles, bollards, or stakes.
   */
  public applyPropImpact(
    speedFactor: number,
    flatLossMs: number,
    lateralOffsetNorm: number,
    joltStrength: number,
  ) {
    const absSpd = Math.abs(this.speed);
    if (absSpd > 0.25) {
      const sign = Math.sign(this.speed);
      const reduced = Math.max(absSpd > 1.2 ? 0.85 : 0, absSpd * speedFactor - flatLossMs);
      this.speed = sign * reduced;
    }

    const sideDir = Math.abs(lateralOffsetNorm) > 0.08 ? Math.sign(lateralOffsetNorm) : 0;
    this.latVel += sideDir * joltStrength * 0.45;
    this.impactPitchJolt = clamp(
      this.impactPitchJolt + Math.sign(this.speed || 1) * joltStrength * 0.024,
      -0.048,
      0.048,
    );
    this.impactRollJolt = clamp(
      this.impactRollJolt + sideDir * joltStrength * 0.02,
      -0.04,
      0.04,
    );

    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    const vx = sinY * this.speed + cosY * this.latVel;
    const vz = cosY * this.speed - sinY * this.latVel;
    const targetGroundY = driveSurfaceHeightAtToRef(this.pos.x, this.pos.z, _tmpSurfSample).y;
    const vy = clamp((targetGroundY - this.physNode.position.y) * 18.0, -12, 12);
    this.lastCommandedVx = vx;
    this.lastCommandedVz = vz;
    _tmpLinVel.set(vx, vy, vz);
    this.physBody.setLinearVelocity(_tmpLinVel);
  }

  public shiftUp() {
    if (this.gear < this.spec.gearMaxSpeeds.length) {
      this.gear += 1;
    }
  }

  public shiftDown() {
    if (this.gear > 0) {
      this.gear -= 1;
    } else if (this.gear === 0 && this.speed < 2.2) {
      this.gear = -1;
    }
  }

  public get surfaceCurb(): number {
    return this.curbBlend;
  }

  public get surfaceOffRoad(): number {
    return this.offRoadBlend;
  }

  public get wallScrape(): number {
    return this.wallScrapeIntensity;
  }

  public get smoothedLongAccel(): number {
    return this.smoothLongAccel;
  }

  public setHandlingTuning(next: Partial<CarHandlingTuning>) {
    this.handlingTuning = normalizeHandlingTuning({ ...this.handlingTuning, ...next });
  }

  public getHandlingTuning(): CarHandlingTuning {
    return { ...this.handlingTuning };
  }

  /**
   * Called BEFORE scene.render() steps Havok physics.
   * Reads post-collision Havok state from last step, applies engine/steering/grip,
   * and feeds linear & angular velocity into Havok.
   */
  public prePhysicsStep(dt: number, input: CarInputState, flags: CarControlFlags) {
    const safeDt = Math.min(dt, 0.05);
    this.elapsed += safeDt;
    if (this.impactCooldown > 0) this.impactCooldown = Math.max(0, this.impactCooldown - safeDt);
    if (this.sparkCooldown > 0) this.sparkCooldown = Math.max(0, this.sparkCooldown - safeDt);
    if (this.wallGrazeCooldown > 0) this.wallGrazeCooldown = Math.max(0, this.wallGrazeCooldown - safeDt);
    if (this.wallScrapeIntensity > 0) {
      this.wallScrapeIntensity = Math.max(0, this.wallScrapeIntensity - safeDt * 7.5);
    }
    if (this.autoShiftCooldown > 0) this.autoShiftCooldown = Math.max(0, this.autoShiftCooldown - safeDt);

    if (this.needsPreStepSync) {
      this.needsPreStepSync = false;
    } else {
      this.physBody.disablePreStep = true;
    }

    // Read Havok post-collision position, orientation, and linear velocity
    this.pos.x = this.physNode.position.x;
    this.pos.z = this.physNode.position.z;
    if (this.physNode.rotationQuaternion) {
      this.yaw = extractYawFromQuat(this.physNode.rotationQuaternion);
    }

    this.physBody.getLinearVelocityToRef(_tmpVel);
    this.pendingImpactSpeed = 0;
    this.pendingImpactScrape = 0;
    this.pendingCameraImpact = 0;
    this.pendingCameraImpactSide = 0;
    this.pendingSpark.active = false;
    const roadDist = distToRoadXZ(this.pos.x, this.pos.z);
    let wallGrazeNormalX = 0;
    let wallGrazeNormalZ = 0;
    if (this.hasPrevCommand) {
      const preVx = this.lastCommandedVx;
      const preVz = this.lastCommandedVz;
      const preVelMag = Math.hypot(preVx, preVz);
      const dvx = _tmpVel.x - preVx;
      const dvz = _tmpVel.z - preVz;
      const deltaV = Math.hypot(dvx, dvz);
      const nearBarrier = roadDist >= 6.8;
      const minReprojDeltaV = this.wallGrazeCooldown > 0 ? 0.45 : 1.15;

      let resolvedWallNx = 0;
      let resolvedWallNz = 0;
      let grazingAngleDeg = 90;

      if (deltaV > minReprojDeltaV && preVelMag > 1.5) {
        const impNx = dvx / deltaV;
        const impNz = dvz / deltaV;
        const vDotImpN = (preVx * impNx + preVz * impNz) / preVelMag;
        const angleToNormalDeg = Math.acos(clamp(Math.abs(vDotImpN), 0, 1)) * RAD2DEG;
        grazingAngleDeg = 90 - angleToNormalDeg;
        resolvedWallNx = impNx;
        resolvedWallNz = impNz;

        // Guard against curved segmented barrier seams falsely reporting a frontal impulse on shallow wall slides
        if (nearBarrier) {
          this.trackWpHint = findNearestWaypointIdx(this.pos.x, this.pos.z, this.trackWpHint);
          const wp = TRACK_WAYPOINTS[this.trackWpHint];
          const trackLat = (this.pos.x - wp.x) * wp.rightX + (this.pos.z - wp.z) * wp.rightZ;
          const inPitYard =
            Math.abs(this.pos.x) < 35 && this.pos.z > -62 && this.pos.z < 68 && Math.abs(trackLat) > 10.5;
          if (!inPitYard && Math.abs(trackLat) >= 7.55) {
            const barNx = -Math.sign(trackLat) * wp.rightX;
            const barNz = -Math.sign(trackLat) * wp.rightZ;
            const impIntoTrack = dvx * barNx + dvz * barNz;
            const vDotBarN = (preVx * barNx + preVz * barNz) / preVelMag;
            if (impIntoTrack >= -0.15 * deltaV && vDotBarN <= 0.35) {
              const barGrazingDeg = 90 - Math.acos(clamp(Math.abs(vDotBarN), 0, 1)) * RAD2DEG;
              if (barGrazingDeg < 34 && barGrazingDeg < grazingAngleDeg) {
                resolvedWallNx = barNx;
                resolvedWallNz = barNz;
                grazingAngleDeg = barGrazingDeg;
              }
            }
          }
        }
      }

      if (deltaV > 1.15) {
        const sinPre = Math.sin(this.yaw);
        const cosPre = Math.cos(this.yaw);
        const dvLocalX = dvx * cosPre - dvz * sinPre;
        const dvLocalZ = dvx * sinPre + dvz * cosPre;
        const longImpulseRatio = Math.abs(dvLocalZ) / deltaV;
        const latImpulseRatio = Math.abs(dvLocalX) / deltaV;
        const preSpeed = preVx * sinPre + preVz * cosPre;
        const lateralContact = (longImpulseRatio < 0.84 && latImpulseRatio > 0.30) || grazingAngleDeg < 34;
        const slideFactor = clamp((Math.abs(preSpeed) - 1.5) / 14.0, 0, 1);

        if (this.sparkCooldown <= 0 && (nearBarrier || lateralContact || deltaV > 2.0)) {
          const halfW = this.spec.physBoxSize[0] * 0.5;
          const halfL = this.spec.physBoxSize[2] * 0.5;
          const wallSideLocal =
            nearBarrier && (resolvedWallNx !== 0 || resolvedWallNz !== 0)
              ? -(resolvedWallNx * cosPre - resolvedWallNz * sinPre)
              : 0;
          const localX =
            Math.abs(dvLocalX) > 0.25
              ? -Math.sign(dvLocalX) * halfW
              : Math.abs(wallSideLocal) > 0.15
                ? Math.sign(wallSideLocal) * halfW
                : (Math.random() - 0.5) * halfW * 1.1;
          const localZ =
            Math.abs(dvLocalX) > 0.25 || Math.abs(wallSideLocal) > 0.15
              ? dvLocalZ < -0.35
                ? halfL * 0.62
                : dvLocalZ > 0.35
                  ? -halfL * 0.58
                  : (Math.random() - 0.5) * halfL * 0.85
              : dvLocalZ < 0
                ? halfL * 0.92
                : -halfL * 0.92;

          this.pendingSpark.active = true;
          this.pendingSpark.worldX = this.pos.x + localX * cosPre + localZ * sinPre;
          this.pendingSpark.worldY = this.pos.y + 0.36 + Math.random() * 0.24;
          this.pendingSpark.worldZ = this.pos.z - localX * sinPre + localZ * cosPre;
          this.pendingSpark.normalX = resolvedWallNx || dvx / deltaV;
          this.pendingSpark.normalZ = resolvedWallNz || dvz / deltaV;
          this.pendingSpark.carVx = preVx;
          this.pendingSpark.carVz = preVz;
          this.pendingSpark.deltaV = deltaV;
          this.pendingSpark.scrapeFactor =
            nearBarrier || lateralContact
              ? clamp(Math.max(latImpulseRatio, grazingAngleDeg < 34 ? 0.65 : 0.35) * (0.4 + 0.6 * slideFactor), 0.2, 1.0)
              : 0.25;
          this.sparkCooldown = 0.028;
        }

        if (deltaV > 1.15 && this.impactCooldown <= 0) {
          this.pendingImpactSpeed = deltaV;
          const strictLateral = (longImpulseRatio < 0.78 && latImpulseRatio > 0.40) || grazingAngleDeg < 34;
          this.pendingImpactScrape =
            (nearBarrier || strictLateral) && slideFactor > 0.05
              ? clamp(Math.max(latImpulseRatio, grazingAngleDeg < 34 ? 0.60 : 0.45) * (0.45 + 0.55 * slideFactor), 0.15, 1.0)
              : 0;
          this.impactCooldown = 0.15;
        }
      }

      if (nearBarrier && deltaV > 0.35 && preVelMag > 1.5) {
        const scrapeTarget = clamp(
          (preVelMag / 24.0) * (0.45 + 0.55 * clamp(deltaV / 5.0, 0.25, 1.0)),
          0.16,
          1.0,
        );
        this.wallScrapeIntensity = Math.max(this.wallScrapeIntensity, scrapeTarget);
      }

      if (deltaV > minReprojDeltaV) {
        const sinPre = Math.sin(this.yaw);
        const cosPre = Math.cos(this.yaw);
        const preSpeed = preVx * sinPre + preVz * cosPre;
        const postLongSpeed = _tmpVel.x * sinPre + _tmpVel.z * cosPre;
        const postLatVel = _tmpVel.x * cosPre - _tmpVel.z * sinPre;

        const maxAllowedPostSpeed = Math.max(
          78.0,
          this.spec.gearMaxSpeeds[this.spec.gearMaxSpeeds.length - 1] * 1.2,
        );

        if (grazingAngleDeg < 34 && Math.abs(preSpeed) > 2.0 && preVelMag > 1.5) {
          // Shallow (<34 deg) lateral barrier graze: project tangential velocity, preserve 88% on entry,
          // apply light sliding friction on sustained contact, apply 0.45 m/s lateral separation away from guardrail
          const scrapeStrength = clamp(
            (preVelMag / 24.0) * (0.5 + 0.5 * clamp(deltaV / 4.5, 0.25, 1.0)),
            0.22,
            1.0,
          );
          this.wallScrapeIntensity = Math.max(this.wallScrapeIntensity, scrapeStrength);

          const vDotWallN = preVx * resolvedWallNx + preVz * resolvedWallNz;
          const vTangX = preVx - vDotWallN * resolvedWallNx;
          const vTangZ = preVz - vDotWallN * resolvedWallNz;
          const tangLongSpeed = vTangX * sinPre + vTangZ * cosPre;
          const tangMag = Math.hypot(vTangX, vTangZ);
          const baseTangSpeed = Math.max(Math.abs(tangLongSpeed), tangMag * 0.90);

          const isInitialGraze = this.wallGrazeCooldown <= 0;
          const sideSign =
            Math.sign(resolvedWallNx * cosPre - resolvedWallNz * sinPre) ||
            Math.sign(dvx * cosPre - dvz * sinPre);

          if (isInitialGraze) {
            const preservedSpeed =
              Math.sign(preSpeed) * Math.max(Math.abs(postLongSpeed), baseTangSpeed * 0.88);
            this.speed = clamp(preservedSpeed, -15, maxAllowedPostSpeed);
            this.wallGrazeCooldown = 0.24;

            const camStrength =
              clamp((deltaV - 0.6) / 14.0, 0.22, 0.68) * clamp(preVelMag / 22.0, 0.35, 1.0);
            this.pendingCameraImpact = Math.max(this.pendingCameraImpact, camStrength);
            this.pendingCameraImpactSide = sideSign;
            this.impactRollJolt = clamp(
              this.impactRollJolt - sideSign * camStrength * 0.024,
              -0.045,
              0.045,
            );
            this.impactPitchJolt = clamp(
              this.impactPitchJolt + Math.sign(preSpeed || 1) * camStrength * 0.015,
              -0.048,
              0.048,
            );
          } else {
            const slideFriction = Math.exp(-0.95 * safeDt);
            const slideSpeed =
              Math.sign(preSpeed) * Math.max(Math.abs(postLongSpeed), baseTangSpeed * slideFriction);
            this.speed = clamp(slideSpeed, -15, maxAllowedPostSpeed);
            this.wallGrazeCooldown = 0.16;

            const scrapeTremor = 0.10 * clamp(preVelMag / 28.0, 0.25, 0.80);
            this.pendingCameraImpact = Math.max(this.pendingCameraImpact, scrapeTremor);
            this.pendingCameraImpactSide = sideSign || this.pendingCameraImpactSide;
          }

          wallGrazeNormalX = resolvedWallNx;
          wallGrazeNormalZ = resolvedWallNz;
          this.latVel = clamp(postLatVel * 0.16 + sideSign * 0.45, -3.2, 3.2);
          this.yawRate *= 0.22;
          const yawKick = wrapAngle(this.yaw - this.lastCommandedYaw);
          if (Math.abs(yawKick) > 0.065) {
            this.yaw = wrapAngle(this.lastCommandedYaw + Math.sign(yawKick) * 0.065);
            this.physBody.disablePreStep = false;
            this.needsPreStepSync = true;
            if (this.physNode.rotationQuaternion) {
              Quaternion.RotationYawPitchRollToRef(this.yaw, 0, 0, this.physNode.rotationQuaternion);
            }
          }
        } else if (deltaV > 1.15) {
          this.speed = clamp(postLongSpeed, -15, maxAllowedPostSpeed);
          this.latVel = clamp(postLatVel, -24, 24);
          if (deltaV > 2.2) {
            const heavyStrength = clamp((deltaV - 1.5) / 16.0, 0.28, 1.0);
            this.pendingCameraImpact = Math.max(this.pendingCameraImpact, heavyStrength);
            this.pendingCameraImpactSide = Math.sign(dvx * cosPre - dvz * sinPre);
          }
        }
      }
    }

    // Hard map perimeter containment
    const minX = MAP_BOUNDS.minX + 12;
    const maxX = MAP_BOUNDS.maxX - 12;
    const minZ = MAP_BOUNDS.minZ + 12;
    const maxZ = MAP_BOUNDS.maxZ - 12;
    if (this.pos.x < minX || this.pos.x > maxX || this.pos.z < minZ || this.pos.z > maxZ) {
      this.physBody.disablePreStep = false;
      this.needsPreStepSync = true;
      this.pos.x = clamp(this.pos.x, minX, maxX);
      this.pos.z = clamp(this.pos.z, minZ, maxZ);
      this.physNode.position.x = this.pos.x;
      this.physNode.position.z = this.pos.z;
      this.speed *= 0.6;
      this.latVel *= 0.4;
    }

    const absSpeed = Math.abs(this.speed);
    const isSport = flags.driveMode === 'sport';
    const isDrift = flags.driveMode === 'drift';
    const isManual = flags.transmissionMode === 'manual';
    const tune = this.handlingTuning;

    // Surface detection: crisp asphalt vs curbs ("zebras") vs Horizon off-road grass/verge
    this.curbBlend = clamp(1.0 - Math.abs(roadDist - 7.85) / 0.62, 0, 1);
    this.offRoadBlend = clamp((roadDist - 8.45) / 2.1, 0, 1);
    const offRoadRetention = clamp(this.spec.offRoadRetention, 0, 0.9);
    const offRoadPenaltyFactor = 1.0 - offRoadRetention;
    const offRoadPenalty =
      (this.offRoadBlend * 0.18 * offRoadPenaltyFactor +
        this.curbBlend * 0.02 * offRoadPenaltyFactor) /
      Math.max(0.45, tune.offRoadGripScale);
    const minSurfaceGrip = 0.82 + 0.14 * offRoadRetention;
    const surfaceGrip = clamp(1.0 - offRoadPenalty, minSurfaceGrip, 1.0);
    const surfaceRollDrag = Math.min(
      0.85 * offRoadPenaltyFactor * this.offRoadBlend,
      (this.offRoadBlend * 0.85 * offRoadPenaltyFactor) / Math.max(0.5, tune.offRoadGripScale),
    );

    // 1. Forza Horizon 5 Progressive Non-Linear Steering + Speed-Sensitive Authority & Caster Auto-Align
    const rawSteer = input.steerInput;
    const absRawSteer = Math.abs(rawSteer);
    const linWeight = clamp(tune.steerLinearity, 0.1, 1.0);
    const shapedSteer =
      Math.sign(rawSteer) * (linWeight * absRawSteer + (1 - linWeight) * absRawSteer * absRawSteer);
    const maxSteerDeg = clamp(
      (isDrift ? 55.4 : this.spec.maxSteerDeg) * tune.steerAngleScale,
      20,
      72,
    );
    const maxSteerRad = maxSteerDeg * DEG2RAD;
    const rawBaseSteerSpeedFactor =
      (isDrift ? 0.80 : isSport ? 0.60 : 0.55) +
      (isDrift ? 0.20 : isSport ? 0.40 : 0.45) *
        Math.exp(-absSpeed / (isDrift ? 40.0 : isSport ? 35.5 : 32.0));
    const baseSteerSpeedFactor = clamp(
      1.0 - (1.0 - rawBaseSteerSpeedFactor) / Math.max(0.4, tune.highSpeedSteerAuthority),
      0.22,
      1.0,
    );
    const trailBrakeLevel = clamp(Math.max(input.brake, this.smoothBrake), 0, 1);
    const brakeTurnAuthority =
      trailBrakeLevel > 0.08 && this.speed > 2.0
        ? (0.68 + 0.16 * smoothstep(0.08, 0.65, trailBrakeLevel)) *
          Math.min(1.15, tune.trailBrakeTurnIn)
        : 0;
    const steerSpeedFactor = Math.max(baseSteerSpeedFactor, brakeTurnAuthority);
    const currentSlipAngle = absSpeed > 1.8 ? Math.atan2(-this.latVel, absSpeed) : 0;
    const absSlip = Math.abs(currentSlipAngle);
    const slipAssistBlend = smoothstep(0.025, 0.11, absSlip);
    const steerInputPresence = smoothstep(0.03, 0.18, absRawSteer);
    const opposingSteer =
      absSlip > 0.01 &&
      absRawSteer > 0.01 &&
      Math.sign(rawSteer) !== Math.sign(currentSlipAngle)
        ? 1
        : 0;
    const counterBlend = opposingSteer * steerInputPresence * slipAssistBlend;
    const handsOffBlend =
      (1 - smoothstep(0.02, 0.13, absRawSteer)) * smoothstep(0.04, 0.14, absSlip);

    const assistGain = clamp(tune.counterSteerAssist, 0, 1.5);
    const targetCounterSteer = clamp(
      (-currentSlipAngle * 0.82) / Math.max(0.15, maxSteerRad),
      -1,
      1,
    );
    const counterSpeedFloor = isDrift ? 0.96 : 0.88;
    const effectiveSteerSpeedFactor =
      steerSpeedFactor +
      (Math.max(steerSpeedFactor, counterSpeedFloor) - steerSpeedFactor) *
        counterBlend *
        Math.min(1.0, assistGain);
    const driverTargetSteer = shapedSteer * effectiveSteerSpeedFactor;
    const autoCounterSteer =
      targetCounterSteer * (isDrift ? 0.82 : isSport ? 0.74 : 0.66) * clamp(assistGain, 0, 1.35);
    const targetSteer =
      driverTargetSteer +
      (autoCounterSteer - driverTargetSteer) * handsOffBlend * Math.min(1.0, assistGain);

    const speedNorm = clamp(absSpeed / 52.0, 0, 1);
    const turnInLambda = (17.4 - speedNorm * 4.0) * this.spec.steerRespBoost;
    const centerReturnBlend = 1 - smoothstep(0.02, 0.14, absRawSteer);
    const baseDriverLambda = isDrift
      ? Math.max(12.0, turnInLambda + 1.0)
      : turnInLambda;
    const activeSteerLambda =
      baseDriverLambda + (15.5 - baseDriverLambda) * centerReturnBlend;
    const handsOffLambda = isDrift ? 14.5 : 16.5;
    const steerLambda =
      (activeSteerLambda +
        (handsOffLambda - activeSteerLambda) * handsOffBlend +
        (19.0 - activeSteerLambda) * counterBlend * (1 - handsOffBlend)) *
      tune.steerSpeedScale;
    this.steer = damp(this.steer, targetSteer, steerLambda, safeDt);

    // Visual front wheels show driver steering + smooth caster alignment during drifts
    const casterRatio = clamp(-currentSlipAngle / (32 * DEG2RAD), -0.65, 0.65);
    const visualCasterWeight =
      (1 - smoothstep(0.03, 0.20, absRawSteer)) * (1 - handsOffBlend);
    const targetVisualSteer = clamp(
      this.steer + casterRatio * 0.52 * visualCasterWeight,
      -1,
      1,
    );
    this.visualSteer = damp(this.visualSteer, targetVisualSteer, 14.5 * tune.steerSpeedScale, safeDt);

    // 2. 6-Speed Gearbox (Auto OR Pushbutton Manual) + Progressive ABS Braking
    if (input.throttle > 0.02 && input.brake <= 0.02) {
      this.smoothBrake = 0;
    } else {
      const brakeBuildRate =
        (input.brake > this.smoothBrake ? 14.5 : 19.0) * clamp(tune.brakeForceScale, 0.7, 1.5);
      this.smoothBrake = damp(this.smoothBrake, input.brake, brakeBuildRate, safeDt);
    }
    const absMod = 0.94 + 0.06 * Math.exp(-absSpeed / 28.0);
    const peakBrakeDecel =
      (isSport ? 15.0 : isDrift ? 13.0 : 13.8) * absMod * surfaceGrip * tune.brakeForceScale;

    // Nitro boost activation (requires nitroCharge > 0.15 to initiate, drains smoothly while held)
    const canEngageNitro = this.nitroActive ? this.nitro > 0.001 : this.nitro > 0.15;
    const wantsNitro =
      Boolean(input.nitro) &&
      canEngageNitro &&
      !input.handbrake &&
      input.brake <= 0.05 &&
      this.gear !== -1 &&
      !(isManual && this.gear === 0) &&
      this.speed >= -0.25;
    const draftFactor = clamp(input.slipstreamDraft ?? 0, 0, 1.65);
    if (wantsNitro) {
      this.nitroActive = true;
      this.nitro = Math.max(0, this.nitro - 0.23 * safeDt);
      if (this.nitro <= 0.001) {
        this.nitro = 0;
      }
    } else {
      this.nitroActive = false;
      let rechargeRate = 0;
      if (
        absSpeed > 4.0 &&
        (this.slipRatio > 0.28 || (input.handbrake && absSpeed > 5.0))
      ) {
        const driftStrength = clamp(
          Math.max(this.slipRatio, Math.abs(this.slipAngleRad) / 0.35),
          0.35,
          1.0,
        );
        rechargeRate += 0.18 * driftStrength;
      }
      if (draftFactor > 0.05 && absSpeed > 12.0) {
        rechargeRate += 0.16 * draftFactor;
      }
      const speedKmhNow = absSpeed * 3.6;
      if (speedKmhNow > 140) {
        rechargeRate += 0.085 * clamp((speedKmhNow - 140) / 80, 0.25, 1.0);
      }
      if (rechargeRate > 0) {
        this.nitro = Math.min(1.0, this.nitro + rechargeRate * safeDt);
      }
    }

    const targetNitroBoost = this.nitroActive ? 0.10 * tune.nitroPowerScale : 0;
    this.nitroTopSpeedBoost = damp(
      this.nitroTopSpeedBoost,
      targetNitroBoost,
      this.nitroActive ? 14.0 : 1.8,
      safeDt,
    );
    const nitroSpeedMult = 1.0 + this.nitroTopSpeedBoost;
    const slipstreamSpeedMult = 1.0 + draftFactor * 0.06;
    const driveThrottle = this.nitroActive ? Math.max(input.throttle, 1.0) : input.throttle;

    const maxReverseSpeed = 13.5 * clamp(tune.topSpeedScale, 0.8, 1.25);
    const torqueMult = (isSport ? 1.15 : isDrift ? 1.12 : 1.0) * tune.engineTorqueScale;
    const topSpeedScale = tune.topSpeedScale;
    const gearMaxSpeeds = this.spec.gearMaxSpeeds;
    const gearTorque = this.spec.gearTorque;
    const numGears = gearMaxSpeeds.length;
    const topGearIdx = numGears - 1;
    const maxCarSpeed =
      (isSport ? gearMaxSpeeds[topGearIdx] * 1.05 : gearMaxSpeeds[topGearIdx]) *
      topSpeedScale *
      nitroSpeedMult *
      slipstreamSpeedMult;
    let engineAccel = 0;
    let brakeDecel = 0;
    const kickdown = driveThrottle > 0.85 ? 1.0 : 0.0;

    const evalV8TorqueCurve = (rawRatio: number): number => {
      const r = clamp(rawRatio, 0.15, 1.0);
      if (this.spec.torqueProfile === 'baja_offroad') {
        if (r < 0.42) {
          const t = (r - 0.15) / 0.27;
          return 0.96 + 0.22 * Math.sin(t * Math.PI * 0.5);
        }
        if (r <= 0.74) {
          return 1.18 - 0.06 * ((r - 0.42) / 0.32);
        }
        const t = (r - 0.74) / 0.26;
        return 1.12 - 0.20 * (t * t);
      }
      if (this.spec.torqueProfile === 'rally_v4') {
        if (r < 0.48) {
          const t = (r - 0.15) / 0.33;
          return 0.78 + 0.32 * Math.sin(t * Math.PI * 0.5);
        }
        if (r <= 0.86) {
          const mid = 1.0 - Math.abs((r - 0.70) / 0.18);
          return 1.10 + 0.08 * Math.max(0, mid);
        }
        const t = (r - 0.86) / 0.14;
        return 1.10 - 0.11 * (t * t);
      }
      if (this.spec.torqueProfile === 'flat6_sport') {
        if (r < 0.50) {
          const t = (r - 0.15) / 0.35;
          return 0.76 + 0.34 * Math.sin(t * Math.PI * 0.5);
        }
        if (r <= 0.88) {
          const mid = 1.0 - Math.abs((r - 0.72) / 0.18);
          return 1.10 + 0.08 * Math.max(0, mid);
        }
        const t = (r - 0.88) / 0.12;
        return 1.10 - 0.10 * (t * t);
      }
      if (r < 0.55) {
        const t = (r - 0.15) / 0.40;
        return 0.74 + 0.38 * Math.sin(t * Math.PI * 0.5);
      }
      if (r <= 0.82) {
        const mid = 1.0 - Math.abs((r - 0.685) / 0.135);
        return 1.10 + 0.04 * Math.max(0, mid);
      }
      const t = (r - 0.82) / 0.18;
      return 1.10 - 0.18 * (t * t);
    };

    if (input.handbrake) {
      brakeDecel = (isDrift ? 7.6 : 13.8) * (0.7 + 0.3 * tune.handbrakePowerScale);
    } else if (isManual) {
      if (input.brake > 0.02 || (this.smoothBrake > 0.02 && driveThrottle <= 0.02)) {
        brakeDecel = peakBrakeDecel * this.smoothBrake;
      } else if (this.gear === 0) {
        engineAccel = 0;
      } else if (this.gear === -1) {
        if (input.throttle > 0.01) {
          if (this.speed > 0.45) {
            brakeDecel = 15.5 * tune.brakeForceScale * input.throttle;
          } else {
            const revRatio = clamp(-this.speed / maxReverseSpeed, 0, 1);
            engineAccel = -10.2 * torqueMult * (1.0 - 0.68 * revRatio) * input.throttle;
          }
        }
      } else {
        const gearIdx = clamp(this.gear - 1, 0, topGearIdx);
        const maxGearSpd =
          gearMaxSpeeds[gearIdx] *
          topSpeedScale *
          (isSport ? 1.05 : 1.0) *
          (gearIdx === topGearIdx ? nitroSpeedMult * slipstreamSpeedMult : 1.0);
        const baseTorque = gearTorque[gearIdx] * torqueMult;
        if (driveThrottle > 0.01) {
          if (this.speed < -0.45) {
            brakeDecel = 16.0 * tune.brakeForceScale * driveThrottle;
          } else {
            const fwd = Math.max(0, this.speed);
            const speedRatio = fwd / maxGearSpd;
            const rpmRatio = clamp(0.15 + 0.85 * clamp(speedRatio, 0, 1) + this.wheelspinSlip * 0.18, 0.15, 1.0);
            const torqueCurve = evalV8TorqueCurve(rpmRatio);
            const limiterFade = speedRatio > 0.94 ? Math.max(-0.4, 1.0 - (speedRatio - 0.94) / 0.06) : 1.0;
            engineAccel = baseTorque * torqueCurve * limiterFade * driveThrottle;
          }
        } else {
          brakeDecel = (numGears - gearIdx) * 0.30;
        }
      }
    } else if (input.brake > 0.02 || (this.smoothBrake > 0.02 && this.speed > 0.45 && driveThrottle <= 0.02)) {
      if (this.gear !== -1 && this.speed > 0.45) {
        brakeDecel = peakBrakeDecel * this.smoothBrake;
        // FH5-style performance auto-downshift under braking so corners exit in the powerband
        let targetBrakeGear = numGears;
        for (let g = 1; g <= numGears; g++) {
          if (this.speed < gearMaxSpeeds[g - 1] * topSpeedScale * 0.74) {
            targetBrakeGear = g;
            break;
          }
        }
        if (targetBrakeGear < this.gear) this.gear = targetBrakeGear;
      } else {
        this.gear = -1;
        const revRatio = clamp(-this.speed / maxReverseSpeed, 0, 1);
        engineAccel = -9.2 * torqueMult * (1.0 - 0.68 * revRatio) * input.brake;
      }
    } else if (driveThrottle > 0.01) {
      if (this.gear === -1 && this.speed < -0.35) {
        brakeDecel = 16.5 * tune.brakeForceScale * driveThrottle;
      } else {
        if (this.gear < 1) this.gear = 1;
        const fwd = Math.max(0, this.speed);
        const shiftBias = isSport || isDrift ? 1.04 : 1.0;
        if (this.autoShiftCooldown <= 0) {
          const prevGear = this.gear;
          if (this.gear < numGears && fwd > gearMaxSpeeds[this.gear - 1] * topSpeedScale * 0.93 * shiftBias) {
            this.gear += 1;
          } else if (
            this.gear > 1 &&
            fwd < gearMaxSpeeds[this.gear - 2] * topSpeedScale * (0.76 + kickdown * 0.08)
          ) {
            this.gear -= 1;
          }
          if (this.gear !== prevGear) {
            this.autoShiftCooldown = isSport || isDrift ? 0.28 : 0.36;
          }
        }

        const gearIdx = clamp(this.gear - 1, 0, topGearIdx);
        const maxGearSpd =
          gearMaxSpeeds[gearIdx] *
          topSpeedScale *
          (isSport ? 1.05 : 1.0) *
          (gearIdx === topGearIdx ? nitroSpeedMult * slipstreamSpeedMult : 1.0);
        const baseTorque = gearTorque[gearIdx] * torqueMult;
        const speedRatio = clamp(fwd / maxGearSpd, 0, 1);
        const rpmRatio = clamp(0.15 + 0.85 * speedRatio + this.wheelspinSlip * 0.18, 0.15, 1.0);
        engineAccel = baseTorque * evalV8TorqueCurve(rpmRatio) * driveThrottle;
      }
    } else if (this.speed >= 0) {
      for (let g = 1; g <= numGears; g++) {
        if (this.speed < gearMaxSpeeds[g - 1] * topSpeedScale * 0.72 || g === numGears) {
          this.gear = g;
          break;
        }
      }
    }

    if (this.nitroActive && engineAccel > 0) {
      engineAccel *= 1.0 + 0.20 * tune.nitroPowerScale;
    }
    if (draftFactor > 0 && engineAccel > 0) {
      engineAccel *= 1.0 + draftFactor * 0.08;
    }
    if (this.offRoadBlend > 0 && engineAccel > 0) {
      engineAccel *= 1.0 - this.offRoadBlend * 0.30 * offRoadPenaltyFactor;
    }

    // Crisp 0.05 s physical gear-engagement ignition cut on every shift + downshift rev-match blip
    if (this.gear !== this.lastGear && this.gear >= 1 && this.lastGear >= 1) {
      this.shiftDipTimer = 0.05;
      if (this.gear < this.lastGear && this.speed > 4.0) {
        this.revMatchTimer = 0.22;
      }
    }
    this.lastGear = this.gear;
    if (this.shiftDipTimer > 0) {
      this.shiftDipTimer = Math.max(0, this.shiftDipTimer - safeDt);
      engineAccel *= 0.08;
    }
    if (this.revMatchTimer > 0) {
      this.revMatchTimer = Math.max(0, this.revMatchTimer - safeDt);
    }

    // 1st & 2nd gear launch wheelspin (Normal TCS limits spin; Sport/Drift unleash rear tires)
    const launchGearFactor =
      this.gear === 1
        ? clamp(1.0 - absSpeed / 16.5, 0, 1)
        : this.gear === 2
          ? (isDrift ? 0.70 : isSport ? 0.50 : 0.08) * clamp(1.0 - absSpeed / 23.0, 0, 1)
          : 0;
    const rawLaunchWheelspin = clamp(
      (this.gear >= 1 &&
      this.gear <= 2 &&
      input.throttle > 0.8 &&
      this.speed >= -0.2 &&
      !input.handbrake
        ? (isDrift ? 0.85 : isSport ? 0.68 : 0.16) *
          ((input.throttle - 0.8) / 0.2) *
          launchGearFactor
        : 0) * tune.launchWheelspinScale,
      0,
      1.0,
    );
    this.wheelspinSlip = damp(this.wheelspinSlip, rawLaunchWheelspin, 11.0, safeDt);
    if (engineAccel > 0 && this.wheelspinSlip > 0.06) {
      engineAccel *= 1.0 - clamp(this.wheelspinSlip * 0.30, 0, 0.28);
    }

    // 3. Dynamic Weight Transfer with Suspension Settling Delay (Trail Braking & Scandinavian Flick)
    const rawLongAccel = engineAccel - Math.sign(this.speed || 1) * brakeDecel;
    const rawLatAccel = absSpeed > 0.25 ? this.speed * this.yawRate : 0;
    this.smoothLongAccel = damp(this.smoothLongAccel, rawLongAccel, 7.5, safeDt);
    this.smoothLatAccel = damp(this.smoothLatAccel, rawLatAccel, 8.0, safeDt);

    // Scandinavian flick transient rotation boost on rapid steering reversal at speed
    const steerDelta = this.steer - this.prevSteer;
    this.prevSteer = this.steer;
    const steerDeltaRate = Math.abs(steerDelta) / Math.max(safeDt, 0.008);
    const isWeightReversal =
      Math.abs(this.smoothLatAccel) > 3.2 &&
      Math.sign(steerDelta) !== 0 &&
      Math.sign(steerDelta) !== Math.sign(this.smoothLatAccel);
    if (absSpeed > 10.0 && steerDeltaRate > 1.65 && Math.abs(steerDelta) > 0.03) {
      const speedGain = clamp((absSpeed - 10.0) / 22.0, 0, 1);
      const flickMag =
        clamp((steerDeltaRate - 1.65) * 0.075, 0, 0.24) *
        speedGain *
        (isWeightReversal ? 1.18 : 0.65) *
        tune.driftSlideScale;
      const flickCap = 0.36 * Math.max(1.0, tune.driftSlideScale);
      this.flickYawBoost = clamp(
        this.flickYawBoost + Math.sign(steerDelta) * flickMag,
        -flickCap,
        flickCap,
      );
    }
    this.flickYawBoost = damp(this.flickYawBoost, 0, 8.5, safeDt);

    const rearBiasShift = clamp(-this.spec.centerOfMassOffset[2] * 0.25, -0.05, 0.08);
    const weightTransferScale = tune.weightTransferScale * (1.0 + Math.max(0, this.spec.suspTravelScale - 1.0) * 0.25);
    const weightShift = clamp(
      -this.smoothLongAccel * 0.034 * weightTransferScale,
      -0.36 * Math.max(1.0, weightTransferScale),
      0.44 * Math.max(1.0, weightTransferScale),
    );
    const latLoadTransfer =
      clamp(Math.abs(this.smoothLatAccel) / 15.5, 0, 1) * 0.065 * weightTransferScale;
    const flickRearUnload = 1.0 - clamp(Math.abs(this.flickYawBoost) * 0.20, 0, 0.14);
    const frontLoad = clamp(1.0 - rearBiasShift + weightShift - latLoadTransfer * 0.35, 0.62, 1.52);
    const rearLoad = clamp((1.0 + rearBiasShift - weightShift * 0.70 - latLoadTransfer * 0.38) * flickRearUnload, 0.66, 1.42);

    // 4. Longitudinal Integration + Tire Scrub & Off-Road Drag
    const aeroDrag =
      (0.00062 * absSpeed * absSpeed + 0.022 * absSpeed) * (1.0 - draftFactor * 0.34);
    const coastDrag = Math.abs(engineAccel) < 0.05 && brakeDecel === 0 ? 0.72 : 0;
    const cornerScrubDrag =
      input.throttle > 0.5
        ? Math.abs(this.latVel) * (isDrift ? 0.035 : 0.075)
        : Math.abs(this.latVel) * (isDrift ? 0.08 : 0.14);

    this.speed += engineAccel * safeDt;
    const totalDecel = (brakeDecel + aeroDrag + coastDrag + surfaceRollDrag + cornerScrubDrag) * safeDt;
    if (absSpeed <= totalDecel && Math.abs(engineAccel) < 0.05) {
      this.speed = 0;
    } else if (Math.abs(this.speed) <= totalDecel) {
      this.speed = 0;
    } else {
      this.speed -= Math.sign(this.speed) * totalDecel;
    }
    this.speed = clamp(this.speed, -maxReverseSpeed, maxCarSpeed);

    // 5. Forza Horizon 5 Tire-Force Lateral & Yaw Dynamics (Front/Rear Axle Balance + Trail Braking + Progressive Anti-Spin)
    const wheelbase = this.spec.wheelbase;
    const steerAngleRad = this.steer * maxSteerRad;
    const nextAbsSpeed = Math.abs(this.speed);
    const latSpec = this.spec.peakLatAccel;
    const peakLatAccel =
      (isDrift ? latSpec.drift : isSport ? latSpec.sport : latSpec.normal) *
      surfaceGrip *
      tune.lateralGripScale;

    const rearLoadFactor = clamp(rearLoad, 0.72, 1.20);
    const lowGearPowerSlide =
      this.gear <= 2 &&
      input.throttle > 0.75 &&
      nextAbsSpeed > 4.0 &&
      (Math.abs(this.steer) > 0.22 || Math.abs(currentSlipAngle) > 0.05);
    const midGearPowerSlide =
      input.throttle > 0.75 && nextAbsSpeed > 8.0 && Math.abs(currentSlipAngle) > 0.08;
    const basePowerSlipMul = lowGearPowerSlide
      ? isDrift
        ? 0.68
        : isSport
          ? 0.88
          : 0.97
      : midGearPowerSlide
        ? isDrift
          ? 0.72
          : isSport
            ? 0.90
            : 0.97
        : 1.0;
    const powerSlipMul = clamp(1.0 - (1.0 - basePowerSlipMul) * tune.driftSlideScale, 0.42, 1.0);

    let targetYawRate = 0;
    if (this.speed < -0.25) {
      // Clean Ackermann reversing
      targetYawRate = (this.speed / wheelbase) * Math.tan(steerAngleRad);
    } else if (nextAbsSpeed > 0.12) {
      const kinematicYaw = (this.speed / wheelbase) * Math.tan(steerAngleRad);
      const absKinYaw = Math.abs(kinematicYaw);

      // Front axle turn-in authority + trail-braking bite driven by forward weight transfer (frontLoad)
      const isActivelyBraking = brakeDecel > 0.8 && this.speed > 1.5;
      const brakeLoadRatio = isActivelyBraking
        ? clamp(brakeDecel / Math.max(1.0, peakBrakeDecel), 0, 1)
        : 0;
      const trailWeightBonus = isActivelyBraking
        ? (clamp((frontLoad - 0.98) / 0.44, 0, 1) * 0.16 +
            smoothstep(0.06, 0.68, brakeLoadRatio) * 0.18) *
          tune.trailBrakeTurnIn
        : 0;
      const trailBrakeBite = 1.0 + trailWeightBonus;
      const frontYawCap =
        (peakLatAccel * 1.14 * frontLoad * trailBrakeBite) / Math.max(3.6, nextAbsSpeed);
      const excessFrontTurn =
        absKinYaw > frontYawCap ? (absKinYaw - frontYawCap) / Math.max(0.25, frontYawCap) : 0;
      const understeerDrop = isActivelyBraking
        ? Math.tanh(excessFrontTurn * 0.20) * 0.03
        : Math.tanh(excessFrontTurn * 0.62) * 0.16;
      const frontLimitedYaw =
        Math.sign(kinematicYaw) * Math.min(absKinYaw, frontYawCap) * (1.0 - understeerDrop);

      const rearUnloadBoost =
        (rearLoadFactor < 0.98 ? (0.98 - rearLoadFactor) * 0.65 : 0) * tune.driftSlideScale;
      const rearPowerBoost = powerSlipMul < 0.99 ? (1.0 - powerSlipMul) * 0.55 : 0;
      const baseThrottleKick =
        input.throttle > 0.65 && Math.abs(this.steer) > 0.22 && nextAbsSpeed > 6.0
          ? isDrift
            ? 1.20
            : isSport
              ? 1.03
              : 1.0
          : 1.0;
      const throttleKick = 1.0 + (baseThrottleKick - 1.0) * tune.driftSlideScale;
      const handbrakeYawMult =
        input.handbrake && nextAbsSpeed > 3.0 ? 1.0 + 0.40 * tune.handbrakePowerScale : 1.0;
      const modeYawAllowance = isDrift ? 1.12 : isSport ? 1.04 : 1.0;
      const balancedDriverYaw =
        frontLimitedYaw *
        modeYawAllowance *
        (1.0 + rearUnloadBoost + rearPowerBoost) *
        throttleKick *
        handbrakeYawMult;

      // FH5 progressive self-aligning toward equilibrium drift angle (currentSlipAngle * 0.82) without snap-oversteer
      const equilibriumSlip = currentSlipAngle * 0.82;
      const releaseAlignMask =
        absSlip > 0.08 && absRawSteer < 0.05
          ? smoothstep(0.08, 0.16, absSlip) * (1 - absRawSteer / 0.05)
          : 0;
      const handsOffAlignGain =
        (isDrift ? 1.15 : isSport ? 1.65 : 2.15) *
        (1 - smoothstep(0.02, 0.16, absRawSteer)) *
        smoothstep(0.03, 0.11, absSlip) *
        assistGain;
      const counterAssistGain = (isDrift ? 1.05 : 1.75) * counterBlend * assistGain;
      const offRoadAlignScale = 1.0 - this.offRoadBlend * 0.35 * offRoadPenaltyFactor;
      const selfAlignRate =
        -equilibriumSlip *
        (handsOffAlignGain + counterAssistGain + releaseAlignMask * 0.75 * Math.min(1.0, assistGain)) *
        offRoadAlignScale;

      targetYawRate = balancedDriverYaw + selfAlignRate + this.flickYawBoost;
      if (releaseAlignMask > 0.01 && absSlip > 0.001) {
        const slipDir = Math.sign(currentSlipAngle);
        const maxRecoveryYaw = (isDrift ? 1.55 : 1.85) * absSlip;
        const curRecoveryYaw = -targetYawRate * slipDir;
        if (curRecoveryYaw > maxRecoveryYaw) {
          const dampedRecovery =
            maxRecoveryYaw + (curRecoveryYaw - maxRecoveryYaw) * (1 - releaseAlignMask * 0.85);
          targetYawRate = -slipDir * dampedRecovery;
        }
      }
    }

    const absSlipAngle = Math.abs(currentSlipAngle);
    const isNormalMode = !isSport && !isDrift;
    const stmSlipStartRad = 8.0 * DEG2RAD;
    const rawNormalStmStrength =
      isNormalMode &&
      nextAbsSpeed > 3.5 &&
      absSlipAngle > stmSlipStartRad &&
      !input.handbrake &&
      input.brake < 0.2
        ? smoothstep(stmSlipStartRad, stmSlipStartRad + 7.5 * DEG2RAD, absSlipAngle)
        : 0;
    const stmStrength = rawNormalStmStrength * tune.stabilityControl;

    // Progressive anti-spin guard (continuous envelope cushioning inside targetYawRate — zero snap-oversteer)
    const maxSlipAngleRad =
      (isDrift ? 32.0 : isSport ? 16.5 : 10.0) * tune.maxDriftAngleScale * DEG2RAD +
      (input.handbrake ? 10.0 * clamp(tune.maxDriftAngleScale, 0.7, 1.5) * DEG2RAD : 0);
    const softGuardStart = maxSlipAngleRad * 0.68;
    const driftSlipSign = absSlipAngle > 0.001 ? Math.sign(currentSlipAngle) : 0;
    const intoSpinFactor =
      driftSlipSign !== 0 ? clamp((targetYawRate * driftSlipSign) / 0.35, 0, 1) : 0;

    if (stmStrength > 0 && intoSpinFactor > 0) {
      targetYawRate *= clamp(1 - stmStrength * 0.42 * intoSpinFactor, 0.35, 1.0);
    }

    const guardScale = clamp(tune.stabilityControl, 0, 1.5);
    if (nextAbsSpeed > 3.5 && absSlipAngle > softGuardStart && guardScale > 0.01) {
      const guardSpan = Math.max(0.08, maxSlipAngleRad * 0.55);
      const smoothStabilize = smoothstep(softGuardStart, softGuardStart + guardSpan, absSlipAngle);
      const guardCut = input.brake > 0.2 ? 0.32 : 0.64;
      if (intoSpinFactor > 0) {
        targetYawRate *= clamp(1 - smoothStabilize * guardCut * intoSpinFactor * Math.min(1.25, guardScale), 0.2, 1.0);
      }
      targetYawRate += -currentSlipAngle * smoothStabilize * (isDrift ? 0.72 : 1.15) * guardScale;
    }

    const baseYawLambda = input.handbrake ? 15.0 : isSport ? 15.2 : 14.2;
    const yawLambda =
      baseYawLambda +
      (16.8 - baseYawLambda) * counterBlend * Math.min(1.0, assistGain) +
      (18.0 - baseYawLambda) * handsOffBlend * (1 - counterBlend) * Math.min(1.0, assistGain);
    this.yawRate = damp(this.yawRate, targetYawRate, yawLambda, safeDt);

    // Coriolis momentum transfer into local lateral axis (+X = left)
    if (nextAbsSpeed > 0.4) {
      this.latVel -= this.speed * this.yawRate * safeDt;
    }

    // Pacejka-style lateral tire force saturation (progressive drift holding & smooth straight-line exit)
    if (nextAbsSpeed < 1.4 || this.speed < -0.25) {
      this.latVel = damp(this.latVel, 0, 15.0, safeDt);
    } else {
      const handbrakeMul = input.handbrake
        ? clamp(1.0 - 0.66 * tune.handbrakePowerScale, 0.14, 0.75)
        : 1.0;
      const centerSteerBlend = input.handbrake ? 0 : 1 - smoothstep(0.02, 0.22, absRawSteer);
      const recoveryBonus = 1.0 + 0.12 * centerSteerBlend;
      const stmGripBonus = 1.0 + stmStrength * 0.36;

      let effectiveLatGrip =
        peakLatAccel * rearLoadFactor * powerSlipMul * handbrakeMul * recoveryBonus * stmGripBonus;

      const excessGripStart = maxSlipAngleRad * 0.92;
      if (absSlipAngle > excessGripStart && guardScale > 0.01) {
        const excessBlend = smoothstep(excessGripStart, excessGripStart + 10.0 * DEG2RAD, absSlipAngle);
        effectiveLatGrip *= 1.0 + excessBlend * 0.36 * guardScale;
      }

      const slipNow = Math.atan2(-this.latVel, Math.max(1.5, nextAbsSpeed));
      const offRoadSlipScale = 1.0 + this.offRoadBlend * 0.45 * offRoadPenaltyFactor;
      const peakSlipRad =
        (isDrift ? 14.8 : isSport ? 11.5 : 9.5) *
        DEG2RAD *
        offRoadSlipScale *
        (0.7 + 0.3 * tune.maxDriftAngleScale);
      const slipNorm = Math.abs(slipNow) / peakSlipRad;
      const curveFactor =
        Math.tanh(slipNorm * 1.45) * (1.0 - 0.08 * clamp(slipNorm - 1.2, 0, 2.5));
      const restoreAccel = effectiveLatGrip * curveFactor;
      const stepDv = Math.min(Math.abs(this.latVel), restoreAccel * safeDt);
      const pacejkaLatVel = this.latVel - Math.sign(this.latVel) * stepDv;

      // Blend smoothly from linear low-speed crawling (1.4..3.8 m/s) to full Pacejka tire dynamics
      const crawlBlend = clamp((nextAbsSpeed - 1.4) / 2.4, 0, 1);
      const linearLatVel = damp(this.latVel, 0, 14.0, safeDt);
      this.latVel = linearLatVel + (pacejkaLatVel - linearLatVel) * crawlBlend;
      this.latVel = clamp(this.latVel, -nextAbsSpeed * 0.82, nextAbsSpeed * 0.82);
    }

    this.slipAngleRad = nextAbsSpeed > 1.8 ? Math.atan2(-this.latVel, nextAbsSpeed) : 0;

    // Tire slip telemetry for smoke & sound
    const latSlipNorm =
      nextAbsSpeed > 2.5 ? clamp(Math.abs(this.latVel) / Math.max(4.4, nextAbsSpeed * 0.28), 0, 1) : 0;
    const handbrakeSlip = input.handbrake && nextAbsSpeed > 3.5 ? 0.88 : 0;
    const burnoutSlip =
      (input.handbrake || (this.gear === 1 && input.brake > 0.2)) &&
      driveThrottle > 0.25 &&
      nextAbsSpeed < 1.8
        ? 0.85
        : 0;
    this.slipRatio = damp(
      this.slipRatio,
      Math.max(latSlipNorm, this.wheelspinSlip, handbrakeSlip, burnoutSlip),
      12.0,
      safeDt,
    );

    // Command Havok rigid-body velocities (forward + lateral slip + barrier separation) & damped vertical suspension spring
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    let vx = sinY * this.speed + cosY * this.latVel;
    let vz = cosY * this.speed - sinY * this.latVel;
    if (wallGrazeNormalX !== 0 || wallGrazeNormalZ !== 0) {
      const vDotWall = vx * wallGrazeNormalX + vz * wallGrazeNormalZ;
      if (vDotWall < 0.45) {
        const pushDelta = 0.45 - vDotWall;
        vx += wallGrazeNormalX * pushDelta;
        vz += wallGrazeNormalZ * pushDelta;
      }
    }
    const targetGroundY = driveSurfaceHeightAtToRef(this.pos.x, this.pos.z, _tmpSurfSample).y;
    const groundDeltaVel = (targetGroundY - this.prevGroundY) / Math.max(safeDt, 0.008);
    this.prevGroundY = targetGroundY;
    const suspStiffSqrt = Math.sqrt(clamp(tune.suspensionStiffnessScale, 0.45, 2.0));
    const springVy = clamp((targetGroundY - this.physNode.position.y) * 22.3 * suspStiffSqrt, -10, 10);
    const dampedTargetVy = springVy + clamp(groundDeltaVel * 0.20, -2.5, 2.5);
    this.smoothVy = damp(this.smoothVy, dampedTargetVy, 27.7 * suspStiffSqrt, safeDt);
    const vy = clamp(this.smoothVy, -10, 10);

    this.lastCommandedVx = vx;
    this.lastCommandedVz = vz;
    this.lastCommandedYaw = this.yaw;
    this.hasPrevCommand = true;

    _tmpLinVel.set(vx, vy, vz);
    _tmpAngVel.set(0, this.yawRate, 0);
    this.physBody.setLinearVelocity(_tmpLinVel);
    this.physBody.setAngularVelocity(_tmpAngVel);
  }

  /**
   * Called AFTER Havok steps (inside scene.onAfterPhysicsObservable)
   * so car meshes, wheels, suspension, and camera render the exact resolved pose.
   */
  public postPhysicsSync(
    dt: number,
    input: CarInputState,
    flags: CarControlFlags,
    isSoftwareGl: boolean,
    skipTelemetry = false,
    reuseBuffer = false,
  ): CarTelemetry {
    const safeDt = Math.min(dt, 0.05);

    // Read Havok-resolved XZ position and yaw right after physics step
    this.pos.x = this.physNode.position.x;
    this.pos.z = this.physNode.position.z;
    if (this.physNode.rotationQuaternion) {
      this.yaw = extractYawFromQuat(this.physNode.rotationQuaternion);
    }

    const isSport = flags.driveMode === 'sport';
    const isDrift = flags.driveMode === 'drift';
    const isManual = flags.transmissionMode === 'manual';
    const tune = this.handlingTuning;
    const maxSteerDeg = clamp(
      (isDrift ? 55.4 : this.spec.maxSteerDeg) * tune.steerAngleScale,
      20,
      72,
    );
    const maxSteerRad = maxSteerDeg * DEG2RAD;
    const wheelbase = this.spec.wheelbase;
    const trackWidth = this.spec.trackWidth;
    const frontHalfTrack = this.spec.frontHalfTrack;
    const rearHalfTrack = this.spec.rearHalfTrack;
    const effectiveTrackWidth = frontHalfTrack + rearHalfTrack;
    const frontRadius = this.spec.frontRadius;
    const rearRadius = this.spec.rearRadius;
    const centerSteerRad = this.visualSteer * maxSteerRad;

    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);

    // 4. Ackermann Front Steering Geometry
    let flAngle = centerSteerRad;
    let frAngle = centerSteerRad;
    if (Math.abs(centerSteerRad) > 0.01) {
      const r = wheelbase / Math.tan(Math.abs(centerSteerRad));
      const inner = Math.atan(wheelbase / Math.max(0.55, r - trackWidth * 0.5));
      const outer = Math.atan(wheelbase / (r + trackWidth * 0.5));
      if (centerSteerRad > 0) {
        flAngle = inner;
        frAngle = outer;
      } else {
        flAngle = -outer;
        frAngle = -inner;
      }
    }

    if (this.rig.steerFL) this.rig.steerFL.rotation.y = flAngle;
    if (this.rig.steerFR) this.rig.steerFR.rotation.y = frAngle;

    // 5. Wheel Spin & Gearbox Engine RPM
    const absSpeed = Math.abs(this.speed);
    const effectiveThrottle = this.nitroActive ? Math.max(input.throttle, 1.0) : input.throttle;
    const frontRollSpeed = input.brake > 0.65 ? this.speed * 0.28 : this.speed;
    const wheelOmegaFront = frontRollSpeed / frontRadius;
    const rearSpinBoost =
      effectiveThrottle > 0.35 && this.slipRatio > 0.15
        ? 1.0 + effectiveThrottle * this.slipRatio * 0.42
        : 1.0;
    const wheelOmegaRear = input.handbrake ? 0 : (this.speed / rearRadius) * rearSpinBoost;
    const isBurnout =
      (input.handbrake || (this.gear === 1 && input.brake > 0.2)) &&
      effectiveThrottle > 0.25 &&
      absSpeed < 1.5;

    this.wheelAngleFront += wheelOmegaFront * safeDt;
    this.wheelAngleRear += (isBurnout ? 22.0 : wheelOmegaRear) * safeDt;

    if (this.rig.wheelFL) this.rig.wheelFL.rotation.x = this.wheelAngleFront;
    if (this.rig.wheelFR) this.rig.wheelFR.rotation.x = this.wheelAngleFront;
    if (this.rig.wheelRL) this.rig.wheelRL.rotation.x = this.wheelAngleRear;
    if (this.rig.wheelRR) this.rig.wheelRR.rotation.x = this.wheelAngleRear;

    let targetRpm = 840;
    if (
      input.revBlip ||
      this.gear === 0 ||
      isBurnout ||
      (absSpeed < 0.35 && effectiveThrottle > 0.05 && input.brake < 0.05)
    ) {
      const revInput = input.revBlip ? 1.0 : effectiveThrottle;
      targetRpm = 840 + revInput * 5450;
    } else {
      const gearIdx = clamp(this.gear - 1, 0, this.spec.gearRatios.length - 1);
      const ratio = this.gear === -1 ? 2.68 : this.spec.gearRatios[gearIdx];
      const wheelRpm = (absSpeed / (2 * Math.PI * rearRadius)) * 60;
      const spinSource = Math.max(this.slipRatio, this.wheelspinSlip);
      const slipRpmFlare = effectiveThrottle * spinSource * 1150;
      const revMatchFlare = (this.revMatchTimer / 0.22) * 950;
      targetRpm = Math.max(
        840,
        wheelRpm * ratio * this.spec.finalDrive * 1.07 +
          effectiveThrottle * 460 +
          slipRpmFlare +
          revMatchFlare +
          (this.nitroActive ? 220 : 0),
      );
    }
    targetRpm = clamp(targetRpm, 800, 6500);
    this.rpm = damp(
      this.rpm,
      targetRpm,
      effectiveThrottle > 0.1 || input.revBlip || this.revMatchTimer > 0.01 ? 10.5 : 4.4,
      safeDt,
    );

    // 7. 4-Corner Tire Footprint Sampling (including 3D Curbs) & Suspension Articulation + Pitch/Roll
    const px = this.pos.x;
    const pz = this.pos.z;
    const sampleTirePatchInto = (
      lx: number,
      lz: number,
      halfTireW: number,
      out: DriveSurfaceSample,
    ): DriveSurfaceSample => {
      const sign = lx >= 0 ? 1 : -1;
      let bestY = -Infinity;
      let maxCurb = 0;

      for (let i = 0; i < 3; i++) {
        const latOff = i === 0 ? 0 : i === 1 ? sign * halfTireW * 0.78 : -sign * halfTireW * 0.65;
        const clx = lx + latOff;
        const wx = px + clx * cosY + lz * sinY;
        const wz = pz - clx * sinY + lz * cosY;
        driveSurfaceHeightAtToRef(wx, wz, _tmpSurfSample);
        if (_tmpSurfSample.y > bestY) bestY = _tmpSurfSample.y;
        if (_tmpSurfSample.curbFactor > maxCurb) maxCurb = _tmpSurfSample.curbFactor;
      }
      // Circular tire tread leading/trailing edge clearance (+/-0.15m)
      const edgeLx = lx + sign * halfTireW * 0.35;
      for (let i = 0; i < 2; i++) {
        const clz = lz + (i === 0 ? 0.15 : -0.15);
        const wx = px + edgeLx * cosY + clz * sinY;
        const wz = pz - edgeLx * sinY + clz * cosY;
        driveSurfaceHeightAtToRef(wx, wz, _tmpSurfSample);
        const arcDropY = _tmpSurfSample.y - 0.032;
        if (arcDropY > bestY) bestY = arcDropY;
        if (_tmpSurfSample.curbFactor > maxCurb) maxCurb = _tmpSurfSample.curbFactor;
      }
      out.y = bestY;
      out.curbFactor = maxCurb;
      return out;
    };

    const sFL = sampleTirePatchInto(frontHalfTrack, this.spec.frontTireZ, this.spec.frontHalfTireW, _sFL);
    const sFR = sampleTirePatchInto(-frontHalfTrack, this.spec.frontTireZ, this.spec.frontHalfTireW, _sFR);
    const sRL = sampleTirePatchInto(rearHalfTrack, this.spec.rearTireZ, this.spec.rearHalfTireW, _sRL);
    const sRR = sampleTirePatchInto(-rearHalfTrack, this.spec.rearTireZ, this.spec.rearHalfTireW, _sRR);

    const gFL = sFL.y;
    const gFR = sFR.y;
    const gRL = sRL.y;
    const gRR = sRR.y;

    const rawCurbBlend = Math.max(sFL.curbFactor, sFR.curbFactor, sRL.curbFactor, sRR.curbFactor);
    this.curbBlend = damp(this.curbBlend, rawCurbBlend, 20.0, safeDt);

    // Subtle tactile suspension jolt when a wheel climbs onto a raised curb at speed
    if (absSpeed > 2.5) {
      const speedKick = clamp(absSpeed / 26.0, 0.25, 1.0);
      const dCFL = Math.max(0, sFL.curbFactor - this.prevWheelCurb[0]);
      const dCFR = Math.max(0, sFR.curbFactor - this.prevWheelCurb[1]);
      const dCRL = Math.max(0, sRL.curbFactor - this.prevWheelCurb[2]);
      const dCRR = Math.max(0, sRR.curbFactor - this.prevWheelCurb[3]);
      if (dCFL > 0.14) {
        this.impactRollJolt = clamp(this.impactRollJolt + dCFL * 0.012 * speedKick, -0.045, 0.045);
        this.impactPitchJolt = clamp(this.impactPitchJolt - dCFL * 0.008 * speedKick, -0.048, 0.048);
      }
      if (dCFR > 0.14) {
        this.impactRollJolt = clamp(this.impactRollJolt - dCFR * 0.012 * speedKick, -0.045, 0.045);
        this.impactPitchJolt = clamp(this.impactPitchJolt - dCFR * 0.008 * speedKick, -0.048, 0.048);
      }
      if (dCRL > 0.14) {
        this.impactRollJolt = clamp(this.impactRollJolt + dCRL * 0.0096 * speedKick, -0.041, 0.041);
        this.impactPitchJolt = clamp(this.impactPitchJolt + dCRL * 0.0064 * speedKick, -0.046, 0.051);
      }
      if (dCRR > 0.14) {
        this.impactRollJolt = clamp(this.impactRollJolt - dCRR * 0.0096 * speedKick, -0.041, 0.041);
        this.impactPitchJolt = clamp(this.impactPitchJolt + dCRR * 0.0064 * speedKick, -0.046, 0.051);
      }
    }
    this.prevWheelCurb[0] = sFL.curbFactor;
    this.prevWheelCurb[1] = sFR.curbFactor;
    this.prevWheelCurb[2] = sRL.curbFactor;
    this.prevWheelCurb[3] = sRR.curbFactor;

    const avgGroundY = (gFL + gFR + gRL + gRR) * 0.25;
    this.heaveY = damp(this.heaveY, avgGroundY, 28.0, safeDt);
    this.pos.y = this.heaveY;

    const gFront = (gFL + gFR) * 0.5;
    const gRear = (gRL + gRR) * 0.5;
    const gLeft = (gFL + gRL) * 0.5;
    const gRight = (gFR + gRR) * 0.5;

    const targetSlopePitch = -Math.atan2(gFront - gRear, wheelbase);
    const targetSlopeRoll = Math.atan2(gLeft - gRight, effectiveTrackWidth);
    this.slopePitchRad = damp(this.slopePitchRad, targetSlopePitch, 21.0, safeDt);
    this.slopeRollRad = damp(this.slopeRollRad, targetSlopeRoll, 21.0, safeDt);

    const rawLongAccel = (this.speed - this.prevSpeed) / Math.max(safeDt, 0.001);
    this.prevSpeed = this.speed;
    const longAccel = clamp(rawLongAccel, -22, 22);
    const latAccel = absSpeed > 0.15 ? this.speed * this.yawRate : 0;

    this.impactPitchJolt = damp(this.impactPitchJolt, 0, 11.0, safeDt);
    this.impactRollJolt = damp(this.impactRollJolt, 0, 11.0, safeDt);

    const suspStiff = clamp(tune.suspensionStiffnessScale, 0.45, 2.0);
    const travelScale = clamp(this.spec.suspTravelScale, 0.8, 1.85);
    const offRoadDampAbsorb = 1.0 - clamp(this.spec.offRoadRetention, 0, 0.9) * 0.55;
    const bodyLeanScale = (1.0 / suspStiff) * travelScale;
    const suspDampScale = Math.sqrt(suspStiff);
    const rollScale = (isSport ? 0.92 : isDrift ? 1.06 : 1.0) * bodyLeanScale;
    const curbFlutter =
      this.curbBlend > 0.1 && absSpeed > 3.0
        ? Math.sin(this.elapsed * (32 + absSpeed * 1.4)) * 0.008 * this.curbBlend * offRoadDampAbsorb
        : 0;
    const grassFlutter =
      this.offRoadBlend > 0.1 && absSpeed > 3.0
        ? Math.sin(this.elapsed * (22 + absSpeed * 1.1)) * 0.011 * this.offRoadBlend * offRoadDampAbsorb
        : 0;
    const pitchGain = (longAccel >= 0 ? 0.00298 : 0.00335) * bodyLeanScale;
    const maxPitchDown = -0.046 * Math.max(1.0, bodyLeanScale);
    const maxPitchUp = 0.051 * Math.max(1.0, bodyLeanScale);
    const maxRollClamp = 0.041 * Math.max(1.0, bodyLeanScale);
    const targetPitch = clamp(
      -longAccel * pitchGain + this.impactPitchJolt + grassFlutter * 0.9,
      maxPitchDown,
      maxPitchUp,
    );
    const targetRoll = clamp(
      latAccel * 0.00302 * rollScale + this.impactRollJolt + curbFlutter * 0.9,
      -maxRollClamp,
      maxRollClamp,
    );
    this.pitchRad = damp(this.pitchRad, targetPitch, 16.0 * suspDampScale, safeDt);
    this.rollRad = damp(this.rollRad, targetRoll, 17.7 * suspDampScale, safeDt);

    // Dynamic negative camber (-0.04 rad) on outside wheels proportional to lateral acceleration
    const camberLatNorm = clamp((this.smoothLatAccel * 0.65 + latAccel * 0.35) / 14.0, -1, 1);
    const camberFL = camberLatNorm < 0 ? -camberLatNorm * 0.04 : 0;
    const camberFR = camberLatNorm > 0 ? -camberLatNorm * 0.04 : 0;
    const camberRL = camberLatNorm < 0 ? -camberLatNorm * 0.04 : 0;
    const camberRR = camberLatNorm > 0 ? -camberLatNorm * 0.04 : 0;

    const cornerPlaneFront = -this.slopePitchRad * (wheelbase * 0.5);
    const cornerPlaneLeftF = this.slopeRollRad * frontHalfTrack;
    const cornerPlaneLeftR = this.slopeRollRad * rearHalfTrack;
    const minWheelDrop = -0.10 * travelScale;
    const maxWheelLift = 0.12 * travelScale;
    const dFL = clamp(gFL - (this.heaveY + cornerPlaneFront + cornerPlaneLeftF), minWheelDrop, maxWheelLift);
    const dFR = clamp(gFR - (this.heaveY + cornerPlaneFront - cornerPlaneLeftF), minWheelDrop, maxWheelLift);
    const dRL = clamp(gRL - (this.heaveY - cornerPlaneFront + cornerPlaneLeftR), minWheelDrop, maxWheelLift);
    const dRR = clamp(gRR - (this.heaveY - cornerPlaneFront - cornerPlaneLeftR), minWheelDrop, maxWheelLift);

    const ribFreq = 34 + absSpeed * 1.6;
    const ribFL = sFL.curbFactor > 0.12 && absSpeed > 2.5 ? Math.sin(this.elapsed * ribFreq) * 0.0045 * sFL.curbFactor * offRoadDampAbsorb : 0;
    const ribFR = sFR.curbFactor > 0.12 && absSpeed > 2.5 ? Math.sin(this.elapsed * ribFreq + 0.9) * 0.0045 * sFR.curbFactor * offRoadDampAbsorb : 0;
    const ribRL = sRL.curbFactor > 0.12 && absSpeed > 2.5 ? Math.sin(this.elapsed * ribFreq + 1.7) * 0.0036 * sRL.curbFactor * offRoadDampAbsorb : 0;
    const ribRR = sRR.curbFactor > 0.12 && absSpeed > 2.5 ? Math.sin(this.elapsed * ribFreq + 2.5) * 0.0036 * sRR.curbFactor * offRoadDampAbsorb : 0;

    // Compensate cambered tire edge drop & loaded outside sidewall flex so tires track heaveY & rollRad without floating or sinking
    const rollFlexLeft = this.rollRad < 0 ? -clamp(-this.rollRad * 0.025, 0, 0.003) : 0;
    const rollFlexRight = this.rollRad > 0 ? -clamp(this.rollRad * 0.025, 0, 0.003) : 0;
    const camberLiftFL = this.spec.frontHalfTireW * Math.sin(Math.abs(camberFL)) + rollFlexLeft;
    const camberLiftFR = this.spec.frontHalfTireW * Math.sin(Math.abs(camberFR)) + rollFlexRight;
    const camberLiftRL = this.spec.rearHalfTireW * Math.sin(Math.abs(camberRL)) + rollFlexLeft;
    const camberLiftRR = this.spec.rearHalfTireW * Math.sin(Math.abs(camberRR)) + rollFlexRight;

    const tFL = dFL + ribFL + camberLiftFL;
    const tFR = dFR + ribFR + camberLiftFR;
    const tRL = dRL + ribRL + camberLiftRL + grassFlutter * 0.28;
    const tRR = dRR + ribRR + camberLiftRR - grassFlutter * 0.28;

    if (this.rig.suspFL) {
      this.rig.suspFL.position.y = this.rig.baseHeights.suspFL + tFL;
      this.rig.suspFL.rotation.z = camberFL;
    }
    if (this.rig.suspFR) {
      this.rig.suspFR.position.y = this.rig.baseHeights.suspFR + tFR;
      this.rig.suspFR.rotation.z = camberFR;
    }
    if (this.rig.suspRL) {
      this.rig.suspRL.position.y = this.rig.baseHeights.suspRL + tRL;
      this.rig.suspRL.rotation.z = camberRL;
    }
    if (this.rig.suspRR) {
      this.rig.suspRR.position.y = this.rig.baseHeights.suspRR + tRR;
      this.rig.suspRR.rotation.z = camberRR;
    }

    const staticPitchRad =
      this.spec.id === 'challenger'
        ? -0.015
        : this.spec.id === 'baja_buggy'
          ? 0.004
          : this.spec.id === 'porsche_911'
            ? -0.006
            : -0.008;
    const staticBodyLiftY =
      this.spec.id === 'challenger'
        ? 0.021
        : this.spec.id === 'baja_buggy'
          ? 0.0
          : this.spec.id === 'porsche_911'
            ? 0.008
            : 0.011;
    const bodyHeave = -clamp(Math.abs(this.pitchRad) * 0.05 + Math.abs(this.rollRad) * 0.07, 0, 0.013);
    if (this.rig.bodyShell) {
      this.rig.bodyShell.position.y = this.rig.baseHeights.bodyY + staticBodyLiftY + bodyHeave;
      this.rig.bodyShell.rotation.x = this.pitchRad + staticPitchRad;
      this.rig.bodyShell.rotation.z = this.rollRad;
    }

    const bodyCornerFront = -this.pitchRad * (wheelbase * 0.5) + bodyHeave;
    const bodyCornerRear = this.pitchRad * (wheelbase * 0.5) + bodyHeave;
    this.suspOffsets[0] = (tFL - (bodyCornerFront + this.rollRad * frontHalfTrack)) * 1000;
    this.suspOffsets[1] = (tFR - (bodyCornerFront - this.rollRad * frontHalfTrack)) * 1000;
    this.suspOffsets[2] = (tRL - (bodyCornerRear + this.rollRad * rearHalfTrack)) * 1000;
    this.suspOffsets[3] = (tRR - (bodyCornerRear - this.rollRad * rearHalfTrack)) * 1000;

    // Apply visual car root transform (true physical yaw + ground slope)
    this.rig.root.position.set(this.pos.x, this.heaveY, this.pos.z);
    if (this.rig.root.rotationQuaternion) {
      Quaternion.RotationYawPitchRollToRef(
        this.yaw,
        this.slopePitchRad,
        this.slopeRollRad,
        this.rig.root.rotationQuaternion,
      );
    }

    // 8. Articulated Doors (only animate when open or closing)
    if (flags.doorsOpen || this.doorAnim > 0.001) {
      this.doorAnim = damp(this.doorAnim, flags.doorsOpen ? 1.0 : 0.0, 6.5, safeDt);
      if (this.doorAnim <= 0.001 && !flags.doorsOpen) {
        this.doorAnim = 0;
      }
      if (this.rig.doorFL) {
        this.rig.doorFL.rotation.y = -this.doorAnim * 56 * DEG2RAD;
      }
      if (this.rig.doorFR) {
        this.rig.doorFR.rotation.y = this.doorAnim * 56 * DEG2RAD;
      }
    }

    // 9. Headlights, Taillights, Brake Lights & Hazard Blinkers
    const isBraking = input.brake > 0.05 || (input.handbrake && absSpeed > 0.45);
    const hlOn = flags.headlightsOn;
    const nf = this.nightFactor;

    if (this.rig.headlightMat) {
      this.rig.headlightMat.emissiveIntensity = hlOn
        ? (this.isPlayerHeadlights
            ? 2.1 + nf * 1.7
            : 1.75 + nf * 1.45) * 0.63
        : 0.18;
    }
    if (this.headlightFlareMesh && this.headlightFlareMat) {
      const showFlares = hlOn && !isSoftwareGl;
      this.headlightFlareMesh.isVisible = showFlares;
      if (showFlares) {
        const flareInt = (this.isPlayerHeadlights ? 1.0 : 0.85) * (0.14 + nf * 0.80) * 0.63;
        this.headlightFlareMat.setFloat('uIntensity', flareInt);
      }
    }
    if (this.leftSpotLight && this.rightSpotLight) {
      const spotOn = hlOn && !isSoftwareGl && nf > 0.05;
      this.leftSpotLight.setEnabled(spotOn);
      this.rightSpotLight.setEnabled(spotOn);
      if (spotOn) {
        const spotIntensity = (0.95 + nf * 4.45) * 0.63;
        this.leftSpotLight.intensity = spotIntensity;
        this.rightSpotLight.intensity = spotIntensity;
        // Adaptive range stops the headlight beam cleanly at the surface of obstacles ahead (rival cars, barriers, walls)
        // so light physically stops and never penetrates through objects
        const targetRange = clamp(this.forwardObstacleDist + 0.4, 3.2, 132);
        this.leftSpotLight.range = targetRange;
        this.rightSpotLight.range = targetRange;
        // Adaptive cornering aim subtly sweeps the beams down the lane (~21° downward pitch)
        const cornerYaw = clamp(this.steer, -1, 1) * 0.14;
        this.leftSpotLight.direction.set(-0.018 + cornerYaw, -0.383, 1.0).normalize();
        this.rightSpotLight.direction.set(0.018 + cornerYaw, -0.383, 1.0).normalize();
      }
    }
    if (this.rig.taillightMat) {
      this.rig.taillightMat.emissiveColor.copyFrom(
        isBraking ? TAILLIGHT_BRAKE_EMISSIVE : TAILLIGHT_NORMAL_EMISSIVE,
      );
      this.rig.taillightMat.emissiveIntensity = isBraking ? 2.65 : 1.15;
    }

    const blinkOn = flags.hazardsOn && Math.floor(this.elapsed * 2.4) % 2 === 0;
    if (this.rig.markerMat) {
      this.rig.markerMat.emissiveIntensity = blinkOn ? 4.0 : flags.headlightsOn ? 1.4 : 0.3;
    }
    if (this.rig.rearMarkerMat) {
      this.rig.rearMarkerMat.emissiveIntensity = blinkOn ? 3.5 : flags.headlightsOn ? 1.2 : 0.3;
    }

    if (skipTelemetry) {
      const buf = this.telemetryBuf;
      buf.rpm = Math.round(this.rpm);
      buf.gear = this.gear;
      buf.speedKmh = Math.round(absSpeed * 3.6);
      buf.isBraking = isBraking;
      return buf;
    }

    const isParked = absSpeed < 0.15 && effectiveThrottle < 0.05 && input.brake < 0.05;
    const gearLabel = isManual
      ? this.gear === -1
        ? 'R'
        : this.gear === 0
          ? 'N'
          : String(this.gear)
      : this.gear === -1
        ? 'R'
        : isParked
          ? 'P'
          : 'D';

    if (reuseBuffer) {
      const buf = this.telemetryBuf;
      buf.speedKmh = Math.round(absSpeed * 3.6);
      buf.rpm = Math.round(this.rpm);
      buf.gear = this.gear;
      buf.gearLabel = gearLabel;
      buf.steerDeg = Math.round(centerSteerRad * RAD2DEG);
      buf.pitchDeg = Number((this.pitchRad * RAD2DEG).toFixed(1));
      buf.rollDeg = Number((this.rollRad * RAD2DEG).toFixed(1));
      buf.suspTravelMm[0] = Math.round(this.suspOffsets[0]);
      buf.suspTravelMm[1] = Math.round(this.suspOffsets[1]);
      buf.suspTravelMm[2] = Math.round(this.suspOffsets[2]);
      buf.suspTravelMm[3] = Math.round(this.suspOffsets[3]);
      buf.isBraking = isBraking;
      buf.throttle = input.throttle;
      buf.brake = input.brake;
      buf.posX = this.pos.x;
      buf.posZ = this.pos.z;
      buf.yawRad = this.yaw;
      buf.impactSpeed = this.pendingImpactSpeed;
      buf.impactLateralScrape = this.pendingImpactScrape;
      buf.lap = 1;
      buf.totalLaps = 3;
      buf.position = 1;
      buf.totalRacers = 5;
      buf.lapTimeMs = 0;
      buf.bestLapMs = null;
      buf.totalRaceMs = 0;
      buf.racePhase = 'ready';
      buf.countdownLights = 0;
      buf.raceStarted = false;
      buf.raceFinished = false;
      buf.isVictory = false;
      buf.latAccel = this.speed * this.yawRate;
      buf.nitro = Number(this.nitro.toFixed(3));
      buf.nitroActive = this.nitroActive;
      return buf;
    }

    return {
      speedKmh: Math.round(absSpeed * 3.6),
      rpm: Math.round(this.rpm),
      gear: this.gear,
      gearLabel,
      steerDeg: Math.round(centerSteerRad * RAD2DEG),
      pitchDeg: Number((this.pitchRad * RAD2DEG).toFixed(1)),
      rollDeg: Number((this.rollRad * RAD2DEG).toFixed(1)),
      suspTravelMm: [
        Math.round(this.suspOffsets[0]),
        Math.round(this.suspOffsets[1]),
        Math.round(this.suspOffsets[2]),
        Math.round(this.suspOffsets[3]),
      ],
      isBraking,
      throttle: input.throttle,
      brake: input.brake,
      posX: this.pos.x,
      posZ: this.pos.z,
      yawRad: this.yaw,
      impactSpeed: this.pendingImpactSpeed,
      impactLateralScrape: this.pendingImpactScrape,
      lap: 1,
      totalLaps: 3,
      position: 1,
      totalRacers: 5,
      lapTimeMs: 0,
      bestLapMs: null,
      totalRaceMs: 0,
      racePhase: 'ready',
      countdownLights: 0,
      raceStarted: false,
      raceFinished: false,
      isVictory: false,
      latAccel: this.speed * this.yawRate,
      nitro: Number(this.nitro.toFixed(3)),
      nitroActive: this.nitroActive,
      npcDots: [],
      standings: [],
    };
  }
}
