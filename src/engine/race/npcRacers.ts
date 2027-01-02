import {
  AbstractMesh,
  AssetContainer,
  Color3,
  Mesh,
  PBRMaterial,
  Quaternion,
  Scene,
  ShadowGenerator,
  Texture,
  TransformNode,
} from '@babylonjs/core';
import {
  CAR_SPECS,
  type CarControlFlags,
  type CarHandlingTuning,
  type CarInputState,
  type CarModelId,
  CarMechanicsController,
  DEFAULT_HANDLING_TUNING,
  type DriveMode,
  extractCarRig,
  isCarShadowCasterMesh,
  normalizeHandlingTuning,
  type VehicleSpec,
} from '../vehicles/carMechanics';
import { consolidateNpcCarMeshes } from '../vehicles/npcCarConsolidation';
import type { CollisionSparkEvent } from '../effects/collisionSparks';
import type { DestructibleVehicleCollider } from '../world/destructibleProps';
import type { ExhaustVehicleSource } from '../effects/exhaustSmoke';
import type { TireSmokeVehicleSource } from '../effects/tireSmoke';
import type { SkidVehicleSource } from '../effects/skidMarks';
import {
  bounceRapierRival,
  type RapierRivalImpulse,
  type RapierRivalSyncInput,
  resetRapierRivals,
} from '../physics/rapierRivalBridge';
import {
  driveSurfaceHeightAt,
  driveSurfaceHeightAtToRef,
  type DriveSurfaceSample,
  findNearestWaypointIdx,
  FINISH_T,
  getCircuitLength,
  getCurvePointAt,
  getCurveTangentAt,
  getTrackProgressFromXZ,
  isBridgeCorridor,
  TRACK_WAYPOINTS,
} from '../world/mapLayout';
import { aplicarEstiloLowPoly, criarSombraContato } from '../world/dayNightSky';

const _npcGroundSample: DriveSurfaceSample = { y: 0, curbFactor: 0 };

export interface NpcTelemetryDot {
  id: number;
  name: string;
  colorHex: string;
  posX: number;
  posZ: number;
  yawRad: number;
  totalProgress: number;
}

export interface NpcAudioSource {
  id: number;
  posX: number;
  posY: number;
  posZ: number;
  vx: number;
  vz: number;
  rpm: number;
  throttle: number;
}

export interface RacingNode {
  index: number;
  s: number;
  ds: number;
  x: number;
  z: number;
  centerX: number;
  centerZ: number;
  tanX: number;
  tanZ: number;
  rightX: number;
  rightZ: number;
  laneOffset: number;
  maxSafeLane: number;
  onBridge: boolean;
  curvature: number;
  signedCurvature: number;
  maxCornerSpeed: number;
  targetSpeed: number;
}

export interface NpcSpec {
  id: number;
  name: string;
  cssHex: string;
  startX: number;
  startZ: number;
  baseTopSpeedMs: number;
  cornerSkill: number;
  preferredLane: number;
  aggression: number;
  brakingBias: number;
  defensiveness: number;
  consistency: number;
}

export const NPC_SPECS: NpcSpec[] = [
  {
    id: 1,
    name: 'Vortex #17',
    cssHex: '#d95b14',
    startX: -3.0,
    startZ: 14.5,
    baseTopSpeedMs: 67.6,
    cornerSkill: 1.125,
    preferredLane: 2.1,
    aggression: 0.96,
    brakingBias: 1.10,
    defensiveness: 0.90,
    consistency: 0.98,
  },
  {
    id: 2,
    name: 'Plum Fury #44',
    cssHex: '#6d28a8',
    startX: 3.0,
    startZ: 9.5,
    baseTopSpeedMs: 66.9,
    cornerSkill: 1.112,
    preferredLane: -2.1,
    aggression: 0.86,
    brakingBias: 1.08,
    defensiveness: 0.95,
    consistency: 0.99,
  },
  {
    id: 3,
    name: 'Venom #08',
    cssHex: '#4b8f1f',
    startX: -3.0,
    startZ: -6.5,
    baseTopSpeedMs: 66.2,
    cornerSkill: 1.10,
    preferredLane: 1.9,
    aggression: 0.82,
    brakingBias: 1.06,
    defensiveness: 0.88,
    consistency: 0.98,
  },
  {
    id: 4,
    name: 'Cobalt #23',
    cssHex: '#1d5bbf',
    startX: 3.0,
    startZ: -11.5,
    baseTopSpeedMs: 65.5,
    cornerSkill: 1.088,
    preferredLane: -1.9,
    aggression: 0.74,
    brakingBias: 1.04,
    defensiveness: 0.85,
    consistency: 0.97,
  },
];

const NPC_INDIVIDUAL_DEFAULTS: Record<
  number,
  { topSpeedScale: number; accelerationScale: number; cornerSkillScale: number }
> = {
  1: { topSpeedScale: 1.012, accelerationScale: 1.0, cornerSkillScale: 1.01 },
  2: { topSpeedScale: 1.005, accelerationScale: 1.0, cornerSkillScale: 1.0 },
  3: { topSpeedScale: 0.997, accelerationScale: 0.992, cornerSkillScale: 0.992 },
  4: { topSpeedScale: 0.99, accelerationScale: 0.985, cornerSkillScale: 0.985 },
};

/**
 * Personalidade de largada por piloto (não altera presets de ritmo em npcPresets):
 * reação ao verde, rampa de acelerador com "bite" de torque, patinação curta e rev no grid.
 */
interface NpcLaunchStyle {
  reaction: number;
  rampSec: number;
  bite: number;
  spinScale: number;
  spinDur: number;
  gridRev: boolean;
}

export const NPC_LAUNCH_STYLES: Record<number, NpcLaunchStyle> = {
  // #1 Vortex: pole agressivo — reage rápido, ataca o acelerador e patina de leve
  1: { reaction: 0.10, rampSec: 0.20, bite: 0.68, spinScale: 0.9, spinDur: 0.68, gridRev: true },
  // #2 Plum Fury: rápido, porém mais controlado na embreagem
  2: { reaction: 0.17, rampSec: 0.24, bite: 0.62, spinScale: 0.56, spinDur: 0.46, gridRev: true },
  // #3 Venom: reação intermediária, saída limpa com leve deslize
  3: { reaction: 0.24, rampSec: 0.30, bite: 0.54, spinScale: 0.3, spinDur: 0.32, gridRev: false },
  // #4 Cobalt: largada paciente e progressiva, sem patinação
  4: { reaction: 0.33, rampSec: 0.40, bite: 0.48, spinScale: 0, spinDur: 0, gridRev: false },
};

export const DEFAULT_NPC_LAUNCH_STYLE: NpcLaunchStyle = {
  reaction: 0.2,
  rampSec: 0.3,
  bite: 0.55,
  spinScale: 0.3,
  spinDur: 0.3,
  gridRev: false,
};

export interface NpcIndividualTuning {
  id: number;
  enabled: boolean;
  name: string;
  cssHex: string;
  baseTopSpeedMs: number;
  cornerSkill: number;
  preferredLane: number;
  aggression: number;
  brakingBias: number;
  defensiveness: number;
  consistency: number;
  topSpeedScale: number;
  accelerationScale: number;
  cornerSkillScale: number;
}

export interface NpcTuningConfig {
  enabled: boolean;
  activeCount: number;
  driveMode: DriveMode;
  headlightsOn: boolean;
  hazardsOn: boolean;
  doorsOpen: boolean;
  ignoreCountdown: boolean;
  topSpeedScale: number;
  accelerationScale: number;
  throttleLimit: number;
  rubberBandStrength: number;
  slowdownWhenAhead: number;
  slipstreamBoostScale: number;
  cornerSkillScale: number;
  lateralGripScale: number;
  driftTendencyScale: number;
  brakeForceScale: number;
  brakeMarginScale: number;
  steerResponseScale: number;
  racingLineAdherence: number;
  tractionControlAssist: number;
  aggressionScale: number;
  defensivenessScale: number;
  overtakeGapMinScale: number;
  avoidanceStrength: number;
  errorRateScale: number;
  stuckRecoverySpeed: number;
  perNpc: Record<number, NpcIndividualTuning>;
}

const DEFAULT_PER_NPC: Record<number, NpcIndividualTuning> = Object.fromEntries(
  NPC_SPECS.map((spec: NpcSpec) => [
    spec.id,
    {
      id: spec.id,
      enabled: true,
      name: spec.name,
      cssHex: spec.cssHex,
      baseTopSpeedMs: spec.baseTopSpeedMs,
      cornerSkill: spec.cornerSkill,
      preferredLane: spec.preferredLane,
      aggression: spec.aggression,
      brakingBias: spec.brakingBias,
      defensiveness: spec.defensiveness,
      consistency: spec.consistency,
      topSpeedScale: NPC_INDIVIDUAL_DEFAULTS[spec.id]?.topSpeedScale ?? 1.0,
      accelerationScale: NPC_INDIVIDUAL_DEFAULTS[spec.id]?.accelerationScale ?? 1.0,
      cornerSkillScale: NPC_INDIVIDUAL_DEFAULTS[spec.id]?.cornerSkillScale ?? 1.0,
    },
  ]),
);

export const DEFAULT_NPC_TUNING: NpcTuningConfig = {
  enabled: true,
  activeCount: 4,
  driveMode: 'sport',
  headlightsOn: true,
  hazardsOn: false,
  doorsOpen: false,
  ignoreCountdown: false,
  topSpeedScale: 1.0,
  accelerationScale: 1.0,
  throttleLimit: 1.0,
  rubberBandStrength: 1.35,
  slowdownWhenAhead: 0.5,
  slipstreamBoostScale: 1.0,
  cornerSkillScale: 1.0,
  lateralGripScale: 1.0,
  driftTendencyScale: 0.20,
  brakeForceScale: 1.05,
  brakeMarginScale: 0.80,
  steerResponseScale: 1.15,
  racingLineAdherence: 1.0,
  tractionControlAssist: 1.25,
  aggressionScale: 1.05,
  defensivenessScale: 1.0,
  overtakeGapMinScale: 1.0,
  avoidanceStrength: 1.0,
  errorRateScale: 0.0,
  stuckRecoverySpeed: 1.0,
  perNpc: DEFAULT_PER_NPC,
};

function clampNpcNum(val: unknown, fallback: number, min: number, max: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return val < min ? min : val > max ? max : val;
}

function normalizeHexColor(val: unknown, fallback: string): string {
  if (typeof val === 'string' && /^#[0-9a-fA-F]{6}$/.test(val.trim())) {
    return val.trim().toLowerCase();
  }
  return fallback;
}

export function normalizeNpcTuning(raw?: Partial<NpcTuningConfig> | null): NpcTuningConfig {
  const src = raw ?? {};
  const perNpc: Record<number, NpcIndividualTuning> = {};
  for (const spec of NPC_SPECS) {
    const def = DEFAULT_PER_NPC[spec.id];
    const srcNpc = src.perNpc?.[spec.id];
    const cleanName =
      typeof srcNpc?.name === 'string' && srcNpc.name.trim().length > 0
        ? srcNpc.name.trim().slice(0, 22)
        : def.name;
    perNpc[spec.id] = {
      id: spec.id,
      enabled: typeof srcNpc?.enabled === 'boolean' ? srcNpc.enabled : def.enabled,
      name: cleanName,
      cssHex: normalizeHexColor(srcNpc?.cssHex, def.cssHex),
      baseTopSpeedMs: clampNpcNum(srcNpc?.baseTopSpeedMs, def.baseTopSpeedMs, 42, 155),
      cornerSkill: clampNpcNum(srcNpc?.cornerSkill, def.cornerSkill, 0.7, 1.35),
      preferredLane: clampNpcNum(srcNpc?.preferredLane, def.preferredLane, -4.5, 4.5),
      aggression: clampNpcNum(srcNpc?.aggression, def.aggression, 0.05, 1.5),
      brakingBias: clampNpcNum(srcNpc?.brakingBias, def.brakingBias, 0.85, 1.18),
      defensiveness: clampNpcNum(srcNpc?.defensiveness, def.defensiveness, 0.0, 1.0),
      consistency: clampNpcNum(srcNpc?.consistency, def.consistency, 0.65, 1.0),
      topSpeedScale: clampNpcNum(srcNpc?.topSpeedScale, def.topSpeedScale, 0.5, 1.5),
      accelerationScale: clampNpcNum(srcNpc?.accelerationScale, def.accelerationScale, 0.5, 1.6),
      cornerSkillScale: clampNpcNum(srcNpc?.cornerSkillScale, def.cornerSkillScale, 0.6, 1.4),
    };
  }

  const driveMode: DriveMode =
    src.driveMode === 'normal' || src.driveMode === 'sport' || src.driveMode === 'drift'
      ? src.driveMode
      : DEFAULT_NPC_TUNING.driveMode;

  return {
    enabled: typeof src.enabled === 'boolean' ? src.enabled : DEFAULT_NPC_TUNING.enabled,
    activeCount: Math.round(clampNpcNum(src.activeCount, DEFAULT_NPC_TUNING.activeCount, 0, 4)),
    driveMode,
    headlightsOn:
      typeof src.headlightsOn === 'boolean' ? src.headlightsOn : DEFAULT_NPC_TUNING.headlightsOn,
    hazardsOn: typeof src.hazardsOn === 'boolean' ? src.hazardsOn : DEFAULT_NPC_TUNING.hazardsOn,
    doorsOpen: typeof src.doorsOpen === 'boolean' ? src.doorsOpen : DEFAULT_NPC_TUNING.doorsOpen,
    ignoreCountdown:
      typeof src.ignoreCountdown === 'boolean'
        ? src.ignoreCountdown
        : DEFAULT_NPC_TUNING.ignoreCountdown,
    topSpeedScale: clampNpcNum(src.topSpeedScale, DEFAULT_NPC_TUNING.topSpeedScale, 0.45, 1.5),
    accelerationScale: clampNpcNum(
      src.accelerationScale,
      DEFAULT_NPC_TUNING.accelerationScale,
      0.45,
      1.65,
    ),
    throttleLimit: clampNpcNum(src.throttleLimit, DEFAULT_NPC_TUNING.throttleLimit, 0.35, 1.0),
    rubberBandStrength: clampNpcNum(
      src.rubberBandStrength,
      DEFAULT_NPC_TUNING.rubberBandStrength,
      0.0,
      2.0,
    ),
    slowdownWhenAhead: clampNpcNum(
      src.slowdownWhenAhead,
      DEFAULT_NPC_TUNING.slowdownWhenAhead,
      0.0,
      1.0,
    ),
    slipstreamBoostScale: clampNpcNum(
      src.slipstreamBoostScale,
      DEFAULT_NPC_TUNING.slipstreamBoostScale,
      0.0,
      2.0,
    ),
    cornerSkillScale: clampNpcNum(
      src.cornerSkillScale,
      DEFAULT_NPC_TUNING.cornerSkillScale,
      0.55,
      1.45,
    ),
    lateralGripScale: clampNpcNum(
      src.lateralGripScale,
      DEFAULT_NPC_TUNING.lateralGripScale,
      0.5,
      1.6,
    ),
    driftTendencyScale: clampNpcNum(
      src.driftTendencyScale,
      DEFAULT_NPC_TUNING.driftTendencyScale,
      0.2,
      1.8,
    ),
    brakeForceScale: clampNpcNum(
      src.brakeForceScale,
      DEFAULT_NPC_TUNING.brakeForceScale,
      0.55,
      1.6,
    ),
    brakeMarginScale: clampNpcNum(
      src.brakeMarginScale,
      DEFAULT_NPC_TUNING.brakeMarginScale,
      0.45,
      1.85,
    ),
    steerResponseScale: clampNpcNum(
      src.steerResponseScale,
      DEFAULT_NPC_TUNING.steerResponseScale,
      0.5,
      1.7,
    ),
    racingLineAdherence: clampNpcNum(
      src.racingLineAdherence,
      DEFAULT_NPC_TUNING.racingLineAdherence,
      0.0,
      1.25,
    ),
    tractionControlAssist: clampNpcNum(
      src.tractionControlAssist,
      DEFAULT_NPC_TUNING.tractionControlAssist,
      0.0,
      1.6,
    ),
    aggressionScale: clampNpcNum(
      src.aggressionScale,
      DEFAULT_NPC_TUNING.aggressionScale,
      0.0,
      1.6,
    ),
    defensivenessScale: clampNpcNum(
      src.defensivenessScale,
      DEFAULT_NPC_TUNING.defensivenessScale,
      0.0,
      1.6,
    ),
    overtakeGapMinScale: clampNpcNum(
      src.overtakeGapMinScale,
      DEFAULT_NPC_TUNING.overtakeGapMinScale,
      0.55,
      1.6,
    ),
    avoidanceStrength: clampNpcNum(
      src.avoidanceStrength,
      DEFAULT_NPC_TUNING.avoidanceStrength,
      0.0,
      1.6,
    ),
    errorRateScale: clampNpcNum(src.errorRateScale, DEFAULT_NPC_TUNING.errorRateScale, 0.0, 3.0),
    stuckRecoverySpeed: clampNpcNum(
      src.stuckRecoverySpeed,
      DEFAULT_NPC_TUNING.stuckRecoverySpeed,
      0.3,
      2.2,
    ),
    perNpc,
  };
}

export const NPC_VEHICLE_SPEC: VehicleSpec = {
  ...CAR_SPECS.muscle,
  gearMaxSpeeds: [16.19, 25.76, 35.42, 45.54, 55.20, 64.77],
  gearTorque: [22.26, 18.95, 15.64, 12.97, 10.86, 9.20],
  peakLatAccel: { normal: 62, sport: 78, drift: 52 },
  steerRespBoost: 1.25,
};

const RACING_NODE_COUNT = 1200;
const LAND_SAFE_HALF_WIDTH = 6.10;
const BRIDGE_SAFE_HALF_WIDTH = 4.35;
const DEG2RAD = Math.PI / 180;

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

const NPC_MASS = CAR_SPECS.muscle.mass;
const NPC_AERO_DRAG = (0.5 * 1.225 * 0.30 * 2.25) / NPC_MASS;
const NPC_ROLLING_DRAG = 0.28;
const NPC_PLANNER_TOP_SPEED = 66.7;
const NPC_LAT_BASE = NPC_VEHICLE_SPEC.peakLatAccel.sport * 0.3701; // 28.87 m/s^2 nominal grip envelope

/**
 * Effective lateral grip available at a given speed for the NPC chassis & sport mode:
 * base grip + high-speed speed-sensitive tire boost + aero downforce.
 */
export function estimateLatGripAtSpeed(speedMs: number): number {
  const v = Math.max(0, speedMs);
  const speedBoost = 1.0 + 0.07 * clamp((v - 10) / 30, 0, 1);
  const downforce = 1.0 + (0.30 * v * v) / (NPC_MASS * 9.81);
  return NPC_LAT_BASE * speedBoost * downforce;
}

export function evalV8TorqueCurve(rawRatio: number): number {
  const r = clamp(rawRatio, 0.15, 1.0);
  if (r < 0.55) {
    const t = (r - 0.15) / 0.40;
    return 0.74 + 0.38 * Math.sin(t * Math.PI * 0.5);
  }
  if (r <= 0.82) {
    const mid = 1.0 - Math.abs((r - 0.685) / 0.135);
    return 1.10 + 0.04 * Math.max(0, mid);
  }
  const t = (r - 0.82) / 0.18;
  return 1.10 - 0.18 * t * t;
}

/** Curva de torque por perfil — espelha `carController.evalV8TorqueCurve`. */
export function evalTorqueCurveForProfile(
  profile: VehicleSpec['torqueProfile'],
  rawRatio: number,
): number {
  const r = clamp(rawRatio, 0.15, 1.0);
  if (profile === 'buggy_offroad') {
    if (r < 0.42) {
      const t = (r - 0.15) / 0.27;
      return 0.96 + 0.22 * Math.sin(t * Math.PI * 0.5);
    }
    if (r <= 0.74) return 1.18 - 0.06 * ((r - 0.42) / 0.32);
    const t = (r - 0.74) / 0.26;
    return 1.12 - 0.2 * (t * t);
  }
  if (profile === 'rally_turbo') {
    if (r < 0.38) {
      const t = (r - 0.15) / 0.23;
      return 0.82 + 0.22 * Math.sin(t * Math.PI * 0.5);
    }
    if (r <= 0.84) {
      const mid = 1.0 - Math.abs((r - 0.68) / 0.16);
      return 1.06 + 0.09 * Math.max(0, mid);
    }
    const t = (r - 0.84) / 0.16;
    return 1.06 - 0.13 * (t * t);
  }
  if (profile === 'flat6_sport') {
    if (r < 0.5) {
      const t = (r - 0.15) / 0.35;
      return 0.76 + 0.34 * Math.sin(t * Math.PI * 0.5);
    }
    if (r <= 0.88) {
      const mid = 1.0 - Math.abs((r - 0.72) / 0.18);
      return 1.1 + 0.08 * Math.max(0, mid);
    }
    const t = (r - 0.88) / 0.12;
    return 1.1 - 0.1 * (t * t);
  }
  if (profile === 'flat4_classic') {
    if (r < 0.46) {
      const t = (r - 0.15) / 0.31;
      return 0.98 + 0.16 * Math.sin(t * Math.PI * 0.5);
    }
    if (r <= 0.78) return 1.14 - 0.05 * ((r - 0.46) / 0.32);
    const t = (r - 0.78) / 0.22;
    return 1.09 - 0.27 * (t * t);
  }
  return evalV8TorqueCurve(r);
}

/** Velocidade máxima de planejamento (m/s) do carro no modo NPC (topSpeedScale 1.0). */
export function npcSpecTopSpeedMs(spec: VehicleSpec): number {
  const gears = spec.gearMaxSpeeds;
  return gears[gears.length - 1] ?? NPC_PLANNER_TOP_SPEED;
}

/**
 * Envelope de grip lateral usado pelo planejador de IA para um carro específico da classe.
 * O controlador do NPC entrega `peakLatAccel.sport * 1.35`; o planejador usa 1.15× para
 * manter uma margem segura (equivalente ao envelope de 28,9 m/s² do NPC legado para
 * carros com ~25 m/s² de grip).
 */
export function estimateLatGripForSpec(spec: VehicleSpec, speedMs: number): number {
  if (spec === NPC_VEHICLE_SPEC) return estimateLatGripAtSpeed(speedMs);
  const v = Math.max(0, speedMs);
  const speedBoost = 1.0 + 0.07 * clamp((v - 10) / 30, 0, 1);
  const downforce = 1.0 + (0.30 * v * v) / (Math.max(400, spec.mass) * 9.81);
  return spec.peakLatAccel.sport * 1.15 * speedBoost * downforce;
}

/**
 * Aceleração líquida (m/s²) de um NPC com a spec real de um carro da classe
 * (mesma caixa de marchas, curva de torque e arrasto do controlador em modo esporte).
 */
export function evalNpcAccelForSpec(spec: VehicleSpec, speedMs: number, torqueScale = 1.0): number {
  if (spec === NPC_VEHICLE_SPEC) return evalNpcAccelAtSpeed(speedMs, torqueScale);
  const gears = spec.gearMaxSpeeds;
  const torques = spec.gearTorque;
  const n = gears.length;
  if (n === 0) return 0;
  const v = Math.max(0, speedMs);
  let gear = 1;
  for (let g = 1; g < n; g++) {
    if (v > gears[g - 1] * 0.93 * 1.04) {
      gear = g + 1;
    } else {
      break;
    }
  }
  const gIdx = Math.min(n - 1, gear - 1);
  const maxGearSpd = gears[gIdx] * 1.05;
  const speedRatio = clamp(v / Math.max(1, maxGearSpd), 0, 1.04);
  const rpmRatio = clamp(0.15 + 0.85 * clamp(speedRatio, 0, 1), 0.15, 1.0);
  const curve = evalTorqueCurveForProfile(spec.torqueProfile, rpmRatio);
  const limiter =
    gIdx === n - 1 && speedRatio > 0.96 ? clamp(1.0 - (speedRatio - 0.96) / 0.045, 0, 1) : 1;
  const engine = torques[gIdx] * 1.15 * torqueScale * curve * limiter;
  const drag = (0.5 * 1.225 * 0.30 * 2.25 * v * v) / Math.max(400, spec.mass) + NPC_ROLLING_DRAG;
  return engine - drag;
}

/**
 * Net forward acceleration (m/s^2) the NPC car can produce at a given speed in sport mode,
 * mirroring the controller gearbox: sequential auto-upshift, torque curve, limiter fade, aero drag.
 */
export function evalNpcAccelAtSpeed(speedMs: number, torqueScale = 1.0): number {
  const gears = NPC_VEHICLE_SPEC.gearMaxSpeeds;
  const torques = NPC_VEHICLE_SPEC.gearTorque;
  const n = gears.length;
  const v = Math.max(0, speedMs);
  let gear = 1;
  for (let g = 1; g < n; g++) {
    if (v > gears[g - 1] * 1.05 * 0.93 * 1.04) {
      gear = g + 1;
    } else {
      break;
    }
  }
  const gIdx = gear - 1;
  const maxGearSpd = gears[gIdx] * 1.05;
  const speedRatio = clamp(v / maxGearSpd, 0, 1.04);
  const rpmRatio = clamp(0.15 + 0.85 * clamp(speedRatio, 0, 1), 0.15, 1.0);
  const curve = evalV8TorqueCurve(rpmRatio);
  const limiter = gIdx === n - 1 && speedRatio > 0.96 ? clamp(1.0 - (speedRatio - 0.96) / 0.045, 0, 1) : 1;
  const torqueMult = 1.15 * torqueScale;
  const engine = torques[gIdx] * torqueMult * curve * limiter;
  const drag = NPC_AERO_DRAG * v * v + NPC_ROLLING_DRAG;
  return engine - drag;
}

let cachedRacingNodes: RacingNode[] | null = null;


/**
 * Solves a closed-loop minimum-curvature racing line across the entire circuit
 * within safe asphalt limits (±6.10m land / ±4.35m bridge) using a multi-scale
 * outside-inside-outside k²+k⁴ optimizer upsampled via Catmull-Rom, then computes
 * a 2-pass physical speed profile (corner grip + backward brake + forward accel).
 */
export function buildGlobalRacingLine(): RacingNode[] {
  if (cachedRacingNodes) return cachedRacingNodes;

  // Stage 1: Coarse M=240 multi-scale minimum-curvature & peak-curvature (k²+k⁴) optimization
  const M = 240;
  const mcx = new Float64Array(M);
  const mcz = new Float64Array(M);
  const mrx = new Float64Array(M);
  const mrz = new Float64Array(M);
  const mmax = new Float64Array(M);
  const mlanes = new Float64Array(M);

  for (let i = 0; i < M; i++) {
    const t = i / M;
    const p = getCurvePointAt(t);
    const tan = getCurveTangentAt(t);
    const bridge = isBridgeCorridor(p.x, p.z);
    mcx[i] = p.x;
    mcz[i] = p.z;
    mrx[i] = -tan.z;
    mrz[i] = tan.x;
    mmax[i] = bridge ? BRIDGE_SAFE_HALF_WIDTH : LAND_SAFE_HALF_WIDTH;
  }

  const coarseCurvAt = (idx: number, span: number): number => {
    const im = (idx - span + M) % M;
    const ip = (idx + span) % M;
    const xm = mcx[im] + mrx[im] * mlanes[im];
    const zm = mcz[im] + mrz[im] * mlanes[im];
    const xi = mcx[idx] + mrx[idx] * mlanes[idx];
    const zi = mcz[idx] + mrz[idx] * mlanes[idx];
    const xp = mcx[ip] + mrx[ip] * mlanes[ip];
    const zp = mcz[ip] + mrz[ip] * mlanes[ip];
    const d1x = xi - xm;
    const d1z = zi - zm;
    const d2x = xp - xi;
    const d2z = zp - zi;
    const l1 = Math.hypot(d1x, d1z) + 1e-6;
    const l2 = Math.hypot(d2x, d2z) + 1e-6;
    const theta = Math.atan2(d1x * d2z - d1z * d2x, d1x * d2x + d1z * d2z);
    return theta / ((l1 + l2) * 0.5);
  };

  // Seed with smooth apex-clipping prior so tight chicanes & hairpins enter from the outside and kiss the apex
  for (let i = 0; i < M; i++) {
    mlanes[i] = clamp(Math.tanh(coarseCurvAt(i, 2) * 75) * mmax[i] * 0.65, -mmax[i], mmax[i]);
  }

  const nodeCost = (idx: number): number => {
    const k1 = coarseCurvAt(idx, 1);
    const k2 = coarseCurvAt(idx, 2);
    const k3 = coarseCurvAt(idx, 3);
    const im = (idx - 1 + M) % M;
    const ip = (idx + 1) % M;
    const dx = mcx[ip] + mrx[ip] * mlanes[ip] - (mcx[idx] + mrx[idx] * mlanes[idx]);
    const dz = mcz[ip] + mrz[ip] * mlanes[ip] - (mcz[idx] + mrz[idx] * mlanes[idx]);
    const ds = Math.hypot(dx, dz);
    const k1Sq = k1 * k1;
    const k2Sq = k2 * k2;
    const k2w = k1Sq * 0.48 + k2Sq * 0.37 + k3 * k3 * 0.15;
    const k4w = k1Sq * k1Sq * 0.65 + k2Sq * k2Sq * 0.35;
    const d2 = mlanes[im] - 2 * mlanes[idx] + mlanes[ip];
    return (k2w * 1e5 + k4w * 1.8e8) * ds + d2 * d2 * 1.8;
  };

  const savedBuf = new Float64Array(16);
  const weightBuf = new Float64Array(16);
  const stages: ReadonlyArray<readonly [number, number, number]> = [
    [6, 18, 0.54],
    [4, 24, 0.36],
    [2, 34, 0.24],
    [1, 40, 0.12],
  ];

  for (const [win, passes, step0] of stages) {
    for (let off = -win; off <= win; off++) {
      weightBuf[off + win] = Math.cos((off / (win + 1)) * Math.PI * 0.5);
    }
    const spanMax = win + 4;
    for (let pass = 0; pass < passes; pass++) {
      const step = step0 * (1 - 0.55 * (pass / passes));
      for (let i = 0; i < M; i++) {
        for (let off = -win; off <= win; off++) {
          savedBuf[off + win] = mlanes[(i + off + M) % M];
        }
        let c0 = 0;
        for (let off = -spanMax; off <= spanMax; off++) {
          c0 += nodeCost((i + off + M) % M);
        }

        const evalShift = (delta: number): number => {
          for (let off = -win; off <= win; off++) {
            const idx = (i + off + M) % M;
            mlanes[idx] = clamp(savedBuf[off + win] + delta * weightBuf[off + win], -mmax[idx], mmax[idx]);
          }
          let c = 0;
          for (let off = -spanMax; off <= spanMax; off++) {
            c += nodeCost((i + off + M) % M);
          }
          return c;
        };

        const cp = evalShift(step);
        const cm = evalShift(-step);
        const best = cp < c0 && cp <= cm ? step : cm < c0 ? -step : 0;
        for (let off = -win; off <= win; off++) {
          const idx = (i + off + M) % M;
          mlanes[idx] =
            best !== 0
              ? clamp(savedBuf[off + win] + best * weightBuf[off + win], -mmax[idx], mmax[idx])
              : savedBuf[off + win];
        }
      }
    }
  }

  // Stage 2: Smooth Catmull-Rom upsample from M=240 -> N=1200 nodes + silk polish
  const N = RACING_NODE_COUNT;
  const cx = new Float64Array(N);
  const cz = new Float64Array(N);
  const crx = new Float64Array(N);
  const crz = new Float64Array(N);
  const maxLane = new Float64Array(N);
  const onBridgeArr = new Uint8Array(N);
  const lanes = new Float64Array(N);

  for (let i = 0; i < N; i++) {
    const t = i / N;
    const p = getCurvePointAt(t);
    const tan = getCurveTangentAt(t);
    const bridge = isBridgeCorridor(p.x, p.z);
    cx[i] = p.x;
    cz[i] = p.z;
    crx[i] = -tan.z;
    crz[i] = tan.x;
    onBridgeArr[i] = bridge ? 1 : 0;
    maxLane[i] = bridge ? BRIDGE_SAFE_HALF_WIDTH : LAND_SAFE_HALF_WIDTH;

    const u = t * M;
    const s0 = Math.floor(u) % M;
    const f = u - Math.floor(u);
    const p0 = mlanes[(s0 - 1 + M) % M];
    const p1 = mlanes[s0];
    const p2 = mlanes[(s0 + 1) % M];
    const p3 = mlanes[(s0 + 2) % M];
    const f2 = f * f;
    const f3 = f2 * f;
    const cr =
      0.5 *
      (2 * p1 +
        (-p0 + p2) * f +
        (2 * p0 - 5 * p1 + 4 * p2 - p3) * f2 +
        (-p0 + 3 * p1 - 3 * p2 + p3) * f3);
    lanes[i] = clamp(cr, -maxLane[i], maxLane[i]);
  }

  const smoothBuf = new Float64Array(N);
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < N; i++) {
      const im = (i - 1 + N) % N;
      const ip = (i + 1) % N;
      smoothBuf[i] = clamp(0.15 * lanes[im] + 0.70 * lanes[i] + 0.15 * lanes[ip], -maxLane[i], maxLane[i]);
    }
    lanes.set(smoothBuf);
  }

  // World positions along the exact solved racing line
  const px = new Float64Array(N);
  const pz = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    px[i] = cx[i] + crx[i] * lanes[i];
    pz[i] = cz[i] + crz[i] * lanes[i];
  }

  // Arc-length distances, tangents, normals & multi-span curvature directly from (px, pz)
  const dsArr = new Float64Array(N);
  const sArr = new Float64Array(N);
  const tanXArr = new Float64Array(N);
  const tanZArr = new Float64Array(N);
  const rightXArr = new Float64Array(N);
  const rightZArr = new Float64Array(N);
  const signedCurvArr = new Float64Array(N);
  const absCurvArr = new Float64Array(N);

  let sAccum = 0;
  for (let i = 0; i < N; i++) {
    sArr[i] = sAccum;
    const next = (i + 1) % N;
    const ds = Math.max(0.1, Math.hypot(px[next] - px[i], pz[next] - pz[i]));
    dsArr[i] = ds;
    sAccum += ds;

    const prev2 = (i - 2 + N) % N;
    const next2 = (i + 2) % N;
    const tx = px[next2] - px[prev2];
    const tz = pz[next2] - pz[prev2];
    const tLen = Math.hypot(tx, tz) || 1;
    const txN = tx / tLen;
    const tzN = tz / tLen;
    tanXArr[i] = txN;
    tanZArr[i] = tzN;
    rightXArr[i] = -tzN;
    rightZArr[i] = txN;
  }

  const measureSignedCurv = (idx: number, span: number): number => {
    const im = (idx - span + N) % N;
    const ip = (idx + span) % N;
    const v1x = px[idx] - px[im];
    const v1z = pz[idx] - pz[im];
    const v2x = px[ip] - px[idx];
    const v2z = pz[ip] - pz[idx];
    const l1 = Math.hypot(v1x, v1z) + 1e-6;
    const l2 = Math.hypot(v2x, v2z) + 1e-6;
    const theta = Math.atan2(v1x * v2z - v1z * v2x, v1x * v2x + v1z * v2z);
    return theta / ((l1 + l2) * 0.5);
  };

  const rawAbsCurv = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const k2 = measureSignedCurv(i, 2);
    const k4 = measureSignedCurv(i, 4);
    const k8 = measureSignedCurv(i, 8);
    signedCurvArr[i] = Math.abs(k8) >= Math.abs(k4) ? k8 : k4;
    rawAbsCurv[i] = Math.max(Math.abs(k2) * 0.94, Math.abs(k4), Math.abs(k8));
  }

  // ±1 neighbor envelope dilation eliminates Catmull-Rom knot surprises
  for (let i = 0; i < N; i++) {
    absCurvArr[i] = Math.max(
      rawAbsCurv[i],
      rawAbsCurv[(i - 1 + N) % N] * 0.96,
      rawAbsCurv[(i + 1) % N] * 0.96,
    );
  }

  const nodes: RacingNode[] = new Array(N);
  for (let i = 0; i < N; i++) {
    nodes[i] = {
      index: i,
      s: sArr[i],
      ds: dsArr[i],
      x: px[i],
      z: pz[i],
      centerX: cx[i],
      centerZ: cz[i],
      tanX: tanXArr[i],
      tanZ: tanZArr[i],
      rightX: rightXArr[i],
      rightZ: rightZArr[i],
      laneOffset: lanes[i],
      maxSafeLane: maxLane[i],
      onBridge: onBridgeArr[i] === 1,
      curvature: absCurvArr[i],
      signedCurvature: signedCurvArr[i],
      maxCornerSpeed: 0,
      targetSpeed: 0,
    };
  }

  solveTwoPassSpeedProfile(nodes);
  cachedRacingNodes = nodes;
  return nodes;
}

/**
 * 2-Pass Physical Speed Profile Solver (Corner Grip Cap -> Backward Braking Pass -> Forward Accel Pass)
 * Computes exact targetSpeed (m/s) along every meter of the closed racing line.
 */
export function solveTwoPassSpeedProfile(
  nodes: RacingNode[],
  options?: {
    topSpeedMs?: number;
    maxLatAccelMs2?: number;
    brakeDecelMs2?: number;
    torqueScale?: number;
    /** Quando informado, usa a física do carro da classe (NPCs do campeonato). */
    spec?: VehicleSpec;
  },
): void {
  const N = nodes.length;
  if (N === 0) return;

  const spec = options?.spec;
  const topSpeed = options?.topSpeedMs ?? (spec ? npcSpecTopSpeedMs(spec) : NPC_PLANNER_TOP_SPEED);
  const customLat = options?.maxLatAccelMs2;
  const brakeCap = options?.brakeDecelMs2 ?? 14.5;
  const torqueScale = options?.torqueScale ?? 1.0;
  const latAt = (v: number): number =>
    customLat !== undefined
      ? customLat
      : spec
        ? estimateLatGripForSpec(spec, v)
        : estimateLatGripAtSpeed(v);

  const speeds = new Float64Array(N);

  // Pass 0: Lateral grip envelope v <= sqrt(a_lat(v) / kappa), solved iteratively (grip varies with speed)
  for (let i = 0; i < N; i++) {
    const node = nodes[i];
    const bridgeFactor = node.onBridge ? 0.94 : 1.0;
    const k = Math.max(1e-6, node.curvature);
    let v = Math.min(topSpeed, Math.sqrt((latAt(35) * bridgeFactor) / k));
    for (let it = 0; it < 3; it++) {
      v = Math.min(topSpeed, Math.sqrt((latAt(v) * bridgeFactor) / k));
    }
    node.maxCornerSpeed = v;
    speeds[i] = v;
  }

  // Pass 1: Backward Braking Pass (2 closed loops for seamless wrap-around at s=0)
  for (let lap = 0; lap < 2; lap++) {
    for (let i = N - 1; i >= 0; i--) {
      const next = (i + 1) % N;
      const node = nodes[i];
      const vNext = speeds[next];
      const bridgeFactor = node.onBridge ? 0.91 : 1.0;
      const latUse = clamp((vNext * vNext * node.curvature) / Math.max(1, latAt(vNext)), 0, 1);
      const availBrake = brakeCap * bridgeFactor * clamp(1.0 - 0.30 * latUse, 0.65, 1.0);
      const vBrake = Math.sqrt(vNext * vNext + 2.0 * availBrake * node.ds);
      if (vBrake < speeds[i]) {
        speeds[i] = vBrake;
      }
    }
  }

  // Pass 2: Forward Acceleration Pass (2 closed loops using the exact V8 gear/limiter curve)
  for (let lap = 0; lap < 2; lap++) {
    for (let i = 0; i < N; i++) {
      const next = (i + 1) % N;
      const node = nodes[i];
      const vCurr = speeds[i];
      const latUse = clamp((vCurr * vCurr * node.curvature) / Math.max(1, latAt(vCurr)), 0, 1);
      const engineAccel = Math.max(
        0.08,
        spec
          ? evalNpcAccelForSpec(spec, vCurr, torqueScale)
          : evalNpcAccelAtSpeed(vCurr, torqueScale),
      );
      const availAccel = engineAccel * clamp(1.0 - 0.25 * latUse, 0.55, 1.0);
      const vAccel = Math.sqrt(vCurr * vCurr + 2.0 * availAccel * node.ds);
      if (vAccel < speeds[next]) {
        speeds[next] = vAccel;
      }
    }
  }

  for (let i = 0; i < N; i++) {
    nodes[i].targetSpeed = clamp(speeds[i], 6.5, topSpeed);
  }
}

export function findNearestRacingNodeIdx(
  nodes: RacingNode[],
  x: number,
  z: number,
  hintIdx?: number,
): number {
  const n = nodes.length;
  if (n === 0) return 0;
  if (hintIdx !== undefined) {
    let bestIdx = hintIdx % n;
    let bestSq = Infinity;
    for (let off = -36; off <= 64; off++) {
      const idx = (hintIdx + off + n) % n;
      const node = nodes[idx];
      const dx = x - node.x;
      const dz = z - node.z;
      const sq = dx * dx + dz * dz;
      if (sq < bestSq) {
        bestSq = sq;
        bestIdx = idx;
      }
    }
    if (bestSq < 900) return bestIdx;
  }

  let bestIdx = 0;
  let bestSq = Infinity;
  for (let i = 0; i < n; i++) {
    const node = nodes[i];
    const dx = x - node.x;
    const dz = z - node.z;
    const sq = dx * dx + dz * dz;
    if (sq < bestSq) {
      bestSq = sq;
      bestIdx = i;
    }
  }
  return bestIdx;
}

interface RacingLineSample {
  s: number;
  x: number;
  z: number;
  tanX: number;
  tanZ: number;
  rightX: number;
  rightZ: number;
  laneOffset: number;
  maxSafeLane: number;
  curvature: number;
  signedCurvature: number;
  targetSpeed: number;
}

function createRacingSampleBuf(): RacingLineSample {
  return {
    s: 0,
    x: 0,
    z: 0,
    tanX: 0,
    tanZ: 1,
    rightX: -1,
    rightZ: 0,
    laneOffset: 0,
    maxSafeLane: LAND_SAFE_HALF_WIDTH,
    curvature: 0,
    signedCurvature: 0,
    targetSpeed: 30,
  };
}

/**
 * Perfil de velocidades-alvo por nó para um carro específico (NPCs de campeonato).
 * Copia os nós para não sobrescrever o perfil global usado pelos NPCs legados.
 */
function computeSpeedProfileForSpec(nodes: RacingNode[], spec: VehicleSpec): Float32Array {
  const clone = nodes.map((n) => ({ ...n }));
  solveTwoPassSpeedProfile(clone, { spec });
  const out = new Float32Array(clone.length);
  for (let i = 0; i < clone.length; i++) out[i] = clone[i].targetSpeed;
  return out;
}

function sampleRacingLineAtS(
  nodes: RacingNode[],
  totalLen: number,
  targetS: number,
  out: RacingLineSample,
  speedProfile?: Float32Array | null,
): void {
  const n = nodes.length;
  if (n === 0) return;
  const s = ((targetS % totalLen) + totalLen) % totalLen;

  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (nodes[mid].s <= s) lo = mid;
    else hi = mid - 1;
  }

  const a = nodes[lo];
  const b = nodes[(lo + 1) % n];
  const frac = clamp((s - a.s) / Math.max(0.05, a.ds), 0, 1);

  const txRaw = a.tanX + (b.tanX - a.tanX) * frac;
  const tzRaw = a.tanZ + (b.tanZ - a.tanZ) * frac;
  const tLen = Math.hypot(txRaw, tzRaw) || 1;
  const tanX = txRaw / tLen;
  const tanZ = tzRaw / tLen;

  out.s = s;
  out.x = a.x + (b.x - a.x) * frac;
  out.z = a.z + (b.z - a.z) * frac;
  out.tanX = tanX;
  out.tanZ = tanZ;
  out.rightX = -tanZ;
  out.rightZ = tanX;
  out.laneOffset = a.laneOffset + (b.laneOffset - a.laneOffset) * frac;
  out.maxSafeLane = a.maxSafeLane + (b.maxSafeLane - a.maxSafeLane) * frac;
  out.curvature = a.curvature + (b.curvature - a.curvature) * frac;
  out.signedCurvature = a.signedCurvature + (b.signedCurvature - a.signedCurvature) * frac;
  if (speedProfile && speedProfile.length === n) {
    const va = speedProfile[lo];
    const vb = speedProfile[(lo + 1) % n];
    out.targetSpeed = va + (vb - va) * frac;
  } else {
    out.targetSpeed = a.targetSpeed + (b.targetSpeed - a.targetSpeed) * frac;
  }
}

interface NearbyCarSample {
  ahead: number;
  relLat: number;
  obsOffsetFromLine: number;
  speed: number;
  isPlayer: boolean;
}

type NpcDriveState = 'GRID_HOLD' | 'LAUNCH' | 'RACING' | 'OVERTAKE' | 'RECOVERY';

interface AiDriverState {
  driveState: NpcDriveState;
  nodeIdx: number;
  tacticalLaneOffset: number;
  passOffset: number | null;
  passSide: number;
  passLockTimer: number;
  defendOffset: number;
  defendLockTimer: number;
  slipstreamTimer: number;
  inPlayerSlipstreamTimer: number;
  stuckTimer: number;
  recoveryTimer: number;
  postRecoveryTimer: number;
  errorTimer: number;
  errorCooldown: number;
  errorType: number;
  rngState: number;
  launchDelay: number;
  paceSmooth: number;
  lastInput: CarInputState;
}

interface AiTrafficVehicle {
  x: number;
  z: number;
  speed: number;
  isPrimaryRival: boolean;
}

interface NpcCarInstance extends AiDriverState {
  spec: NpcSpec;
  /** Carro real usado por este NPC (campeonato por classe) ou 'muscle' no modo legado. */
  carId: CarModelId;
  vehicleSpec: VehicleSpec;
  /** Perfil de velocidades-alvo próprio (apenas quando usa spec real de carro da classe). */
  speedProfile: Float32Array | null;
  isCustomSpec: boolean;
  controller: CarMechanicsController;
  paintMat: PBRMaterial | null;
  blobShadow: Mesh;
  shadowCasters: AbstractMesh[];
  inShadowRange: boolean;
  runtimeEnabled: boolean;
  prevX: number;
  prevZ: number;
  trackIdx: number;
  nemesisBoost: number;
  completedLaps: number;
  lapProgress: number;
  prevLapProgress: number;
  checkpointMask: number;
  lastRpm: number;
  lastGear: number;
  prevThrottle: number;
  backfireCooldown: number;
  heatBurst: number;
  launchRampSec: number;
  launchBite: number;
  launchSpinScale: number;
  launchSpinDur: number;
  launchSpinActive: boolean;
  gridRevEnabled: boolean;
  gridRevTimer: number;
  gridRevBlip: boolean;
  gridPopPending: boolean;
  gridShudder: number;
  rapier3DActive: boolean;
  rapier3DPosX: number;
  rapier3DPosY: number;
  rapier3DPosZ: number;
  rapier3DQuat: [number, number, number, number];
  rapier3DCenterLocalY: number;
  rapier3DVx: number;
  rapier3DVy: number;
  rapier3DVz: number;
  rapier3DYaw: number;
  rapier3DYawRate: number;
  rapier3DScrape: number;
  rapier3DScrapeX: number;
  rapier3DScrapeY: number;
  rapier3DScrapeZ: number;
  rapier3DSparkCooldown: number;
  rapier3DSmokeCooldown: number;
  readonly audioTag: string;
}

interface CompetitiveAiOptions {
  driveMode: DriveMode;
  isLaunchPhase: boolean;
  isLaunchInstant: boolean;
  allowStuckRecovery: boolean;
  stuckTriggerSec: number;
  preferredLane: number;
  launchMergeWeight: number;
  aggression: number;
  defensiveness: number;
  brakingBias: number;
  baseTopSpeedMs: number;
  topSpeedScale: number;
  nemesisTopScale: number;
  cornerGripScale: number;
  effDecelBase: number;
  trafficCount: number;
  launchElapsed: number;
  launchReactionSec: number;
  launchRampSec: number;
  launchBite: number;
  consistency: number;
  errorRate: number;
  paceBoost: number;
  avoidanceStrength: number;
  /** Spec real do carro da classe (apenas NPCs de campeonato); null = física legada. */
  plannerSpec: VehicleSpec | null;
  speedProfile: Float32Array | null;
}

function isCorridorFreeWithin(
  buf: NearbyCarSample[],
  nearbyCount: number,
  candOffset: number,
  minAhead: number,
  maxAhead: number,
  ignoreIdx: number,
  safeMinOffset: number,
  safeMaxOffset: number,
): boolean {
  if (candOffset < safeMinOffset || candOffset > safeMaxOffset) return false;
  for (let k = 0; k < nearbyCount; k++) {
    if (k === ignoreIdx) continue;
    const other = buf[k];
    if (other.ahead < minAhead || other.ahead > maxAhead) continue;
    if (Math.abs(other.obsOffsetFromLine - candOffset) < 2.4) return false;
  }
  return true;
}

export class NpcRacerManager {
  private npcs: NpcCarInstance[] = [];
  private exhaustSourcesBuf: ExhaustVehicleSource[] = [];
  private tireSourcesBuf: TireSmokeVehicleSource[] = [];
  private skidSourcesBuf: SkidVehicleSource[] = [];
  private destructibleCollidersBuf: DestructibleVehicleCollider[] = [];
  private telemetryDotsBuf: NpcTelemetryDot[] = [];
  private audioSourcesBuf: NpcAudioSource[] = [];
  private sparkEventsBuf: CollisionSparkEvent[] = [];
  private scrapeSmokeBuf: Array<{
    x: number;
    y: number;
    z: number;
    vx: number;
    vz: number;
    intensity: number;
  }> = [];
  private rapierRivalsBuf: RapierRivalSyncInput[] = [];
  private nearbyCarsBuf: NearbyCarSample[] = Array.from({ length: 6 }, () => ({
    ahead: 0,
    relLat: 0,
    obsOffsetFromLine: 0,
    speed: 0,
    isPlayer: false,
  }));
  private readonly aiOptsBuf: CompetitiveAiOptions = {
    driveMode: 'normal',
    isLaunchPhase: false,
    isLaunchInstant: false,
    allowStuckRecovery: true,
    stuckTriggerSec: 1.2,
    preferredLane: 0,
    launchMergeWeight: 0,
    aggression: 1,
    defensiveness: 1,
    brakingBias: 1,
    baseTopSpeedMs: 40,
    topSpeedScale: 1,
    nemesisTopScale: 1,
    cornerGripScale: 1,
    effDecelBase: 10,
    trafficCount: 0,
    launchElapsed: 0,
    launchReactionSec: 0,
    launchRampSec: 0.3,
    launchBite: 0.55,
    consistency: 0.98,
    errorRate: 0,
    paceBoost: 0,
    avoidanceStrength: 1,
    plannerSpec: null,
    speedProfile: null,
  };
  /** Atribuições de carro por NPC (campeonato por classe). Vazio = NPCs legados. */
  private readonly npcAssignments: Map<
    number,
    { carId: CarModelId; vehicleSpec: VehicleSpec; container: AssetContainer }
  > = new Map();
  private exhaustOwners: NpcCarInstance[] = [];
  private tireOwners: NpcCarInstance[] = [];
  private skidOwners: NpcCarInstance[] = [];
  private readonly isSoftwareGl: boolean;
  private tuning: NpcTuningConfig = normalizeNpcTuning(DEFAULT_NPC_TUNING);
  private npcFlags: CarControlFlags = {
    doorsOpen: false,
    headlightsOn: true,
    hazardsOn: false,
    transmissionMode: 'auto',
    driveMode: 'sport',
  };

  private readonly racingNodes: RacingNode[];
  private readonly totalLineLen: number;
  private nightFactor = 0;
  private raceResetCount = 0;
  private raceElapsed = 0;
  private playerWpHint = 0;
  private playerTotalProgress = 0;
  private currSampleBuf: RacingLineSample = createRacingSampleBuf();
  private aimSampleBuf: RacingLineSample = createRacingSampleBuf();
  private brakeSampleBuf: RacingLineSample = createRacingSampleBuf();
  private ahead38SampleBuf: RacingLineSample = createRacingSampleBuf();
  private ffPrevSampleBuf: RacingLineSample = createRacingSampleBuf();
  private ffNextSampleBuf: RacingLineSample = createRacingSampleBuf();
  private aiTrafficBuf: AiTrafficVehicle[] = Array.from({ length: 6 }, () => ({
    x: 0,
    z: 0,
    speed: 0,
    isPrimaryRival: false,
  }));
  private playerAiElapsed = 0;
  private playerAiState: AiDriverState = {
    driveState: 'RACING',
    nodeIdx: 0,
    tacticalLaneOffset: 0,
    passOffset: null,
    passSide: 0,
    passLockTimer: 0,
    defendOffset: 0,
    defendLockTimer: 0,
    slipstreamTimer: 0,
    inPlayerSlipstreamTimer: 0,
    stuckTimer: 0,
    recoveryTimer: 0,
    postRecoveryTimer: 0,
    errorTimer: 0,
    errorCooldown: 0,
    errorType: 0,
    rngState: 12345,
    launchDelay: 0,
    paceSmooth: 0,
    lastInput: {
      throttle: 0,
      brake: 0,
      steerInput: 0,
      handbrake: false,
      revBlip: false,
      slipstreamDraft: 0,
    },
  };

  constructor(
    scene: Scene,
    container: AssetContainer,
    shadowGenerator: ShadowGenerator | null = null,
    isSoftwareGl = false,
    initialTuning?: Partial<NpcTuningConfig> | null,
    npcAssignments?: ReadonlyArray<{
      npcId: number;
      carId: CarModelId;
      container: AssetContainer;
    }> | null,
  ) {
    this.isSoftwareGl = isSoftwareGl;
    if (initialTuning) {
      this.tuning = normalizeNpcTuning(initialTuning);
    }
    if (npcAssignments) {
      for (const a of npcAssignments) {
        const vehicleSpec = CAR_SPECS[a.carId];
        if (!vehicleSpec) continue;
        this.npcAssignments.set(a.npcId, { carId: a.carId, vehicleSpec, container: a.container });
      }
    }
    this.racingNodes = buildGlobalRacingLine();
    const lastNode = this.racingNodes[this.racingNodes.length - 1];
    this.totalLineLen = lastNode ? lastNode.s + lastNode.ds : getCircuitLength();
    this.spawnNpcs(scene, container, shadowGenerator);
    this.applyTuningSideEffects();
  }

  /** Lista de pilotos/carros atuais (debug/UI). */
  public getNpcLineup(): Array<{
    npcId: number;
    driverName: string;
    carId: CarModelId;
    vehicleName: string;
    isCustomSpec: boolean;
    topSpeedKmh: number;
  }> {
    return this.npcs.map((npc) => ({
      npcId: npc.spec.id,
      driverName: this.tuning.perNpc[npc.spec.id]?.name ?? npc.spec.name,
      carId: npc.carId,
      vehicleName: npc.vehicleSpec.name,
      isCustomSpec: npc.isCustomSpec,
      topSpeedKmh: Math.round(
        (npc.vehicleSpec.gearMaxSpeeds[npc.vehicleSpec.gearMaxSpeeds.length - 1] ?? 0) * 3.6,
      ),
    }));
  }

  public getRacingNodes(): readonly RacingNode[] {
    return this.racingNodes;
  }

  public setNpcTuning(next: Partial<NpcTuningConfig>) {
    this.tuning = normalizeNpcTuning({
      ...this.tuning,
      ...next,
      perNpc: next.perNpc
        ? { ...this.tuning.perNpc, ...next.perNpc }
        : this.tuning.perNpc,
    });
    this.applyTuningSideEffects();
  }

  public setNightFactor(nightFactor: number) {
    this.nightFactor = nightFactor;
    this.npcFlags.headlightsOn = nightFactor > 0.2 || this.tuning.headlightsOn;
    for (let i = 0; i < this.npcs.length; i++) {
      this.npcs[i].controller.setNightFactor(nightFactor);
    }
  }

  public getNpcTuning(): NpcTuningConfig {
    return normalizeNpcTuning(this.tuning);
  }

  public getAiDriveMode(): DriveMode {
    return this.tuning.driveMode;
  }

  private isNpcActive(index: number, npc: NpcCarInstance): boolean {
    if (!this.tuning.enabled) return false;
    if (index >= this.tuning.activeCount) return false;
    const profile = this.tuning.perNpc[npc.spec.id];
    return profile ? profile.enabled : true;
  }

  /** Reação ao verde: base por piloto + jitter determinístico por corrida (±~0.03 s). */
  private computeLaunchReaction(spec: NpcSpec, profile?: NpcIndividualTuning): number {
    const style = NPC_LAUNCH_STYLES[spec.id] ?? DEFAULT_NPC_LAUNCH_STYLE;
    const h =
      (Math.imul(
        (Math.imul(spec.id, 374761393) + (this.raceResetCount + 1) * 668265263) >>> 0,
        1274126177,
      ) >>>
        0) ^
      0;
    const mixed = (h ^ (h >>> 15)) >>> 0;
    const rnd = mixed / 4294967296;
    const consistency = profile?.consistency ?? spec.consistency;
    // Pilotos mais consistentes variam menos entre largadas.
    const amp = 0.055 + (1.0 - consistency) * 0.45;
    return clamp(style.reaction + (rnd - 0.5) * amp, 0.08, 0.38);
  }

  private buildControllerHandlingTuning(npc: NpcCarInstance, nemesisCatchup: number): CarHandlingTuning {
    const profile = this.tuning.perNpc[npc.spec.id];
    const indTop = profile?.topSpeedScale ?? 1.0;
    const indAccel = profile?.accelerationScale ?? 1.0;
    const indCorner = profile?.cornerSkillScale ?? 1.0;
    const isDrift = this.tuning.driveMode === 'drift';
    return normalizeHandlingTuning({
      ...DEFAULT_HANDLING_TUNING,
      steerAngleScale: 1.0,
      steerLinearity: 0.38,
      handbrakePowerScale: 1.0,
      offRoadGripScale: 1.0,
      suspensionStiffnessScale: 1.0,
      topSpeedScale: clamp(this.tuning.topSpeedScale * indTop * (1.0 + nemesisCatchup * 0.45), 0.7, 1.4),
      engineTorqueScale: clamp(this.tuning.accelerationScale * indAccel * (1.0 + nemesisCatchup * 1.30), 0.6, 1.6),
      lateralGripScale: clamp(this.tuning.lateralGripScale * indCorner * (1.0 + nemesisCatchup * 0.75), 0.55, 1.5),
      driftSlideScale: clamp(this.tuning.driftTendencyScale, 0.2, 1.7),
      maxDriftAngleScale: clamp(0.55 + this.tuning.driftTendencyScale * 0.5, 0.6, 1.8),
      stabilityControl: clamp(this.tuning.tractionControlAssist, 0.0, 1.5),
      launchWheelspinScale: clamp(
        npc.launchSpinActive
          ? Number.isFinite(npc.launchSpinScale)
            ? npc.launchSpinScale
            : 0
          : (1.15 - Math.min(1.15, this.tuning.tractionControlAssist)) * 0.55,
        0.0,
        1.2,
      ),
      brakeForceScale: clamp(this.tuning.brakeForceScale, 0.6, 1.6),
      trailBrakeTurnIn: isDrift ? 1.25 : 0.75,
      // Squat/pitch progressivo: pilotos mais agressivos transferem mais peso na arrancada.
      weightTransferScale: isDrift
        ? 1.15
        : clamp(
            0.40 + 0.11 * ((Number.isFinite(npc.launchSpinScale) ? npc.launchSpinScale : 0) / 0.9),
            0.40,
            0.55,
          ),
      steerSpeedScale: clamp(this.tuning.steerResponseScale, 0.5, 1.8),
      highSpeedSteerAuthority: clamp(0.95 + (this.tuning.steerResponseScale - 1) * 0.8, 0.4, 1.5),
      counterSteerAssist: clamp(0.85 + this.tuning.tractionControlAssist * 0.40, 0.0, 1.5),
    });
  }

  private resetSingleNpcInstance(npc: NpcCarInstance) {
    npc.controller.resetPosition(npc.spec.startX, npc.spec.startZ);
    npc.driveState = 'GRID_HOLD';
    npc.prevX = npc.spec.startX;
    npc.prevZ = npc.spec.startZ;
    npc.completedLaps = 0;
    const startInfo = this.getProgressFromXZ(npc.spec.startX, npc.spec.startZ);
    npc.trackIdx = startInfo.wpIdx;
    npc.nodeIdx = findNearestRacingNodeIdx(this.racingNodes, npc.spec.startX, npc.spec.startZ);
    sampleRacingLineAtS(this.racingNodes, this.totalLineLen, this.racingNodes[npc.nodeIdx]?.s ?? 0, this.currSampleBuf);
    const startLineOffset = this.currSampleBuf.laneOffset;
    const profile = this.tuning.perNpc[npc.spec.id];
    const startPrefLane = profile?.preferredLane ?? npc.spec.preferredLane;
    npc.tacticalLaneOffset = clamp(startPrefLane - startLineOffset, -4.2, 4.2);
    npc.passOffset = null;
    npc.passSide = 0;
    npc.passLockTimer = 0;
    npc.defendOffset = 0;
    npc.defendLockTimer = 0;
    npc.slipstreamTimer = 0;
    npc.inPlayerSlipstreamTimer = 0;
    npc.stuckTimer = 0;
    npc.recoveryTimer = 0;
    npc.postRecoveryTimer = 0;
    npc.errorTimer = 0;
    npc.errorCooldown = 4.0 + npc.spec.id * 1.5;
    npc.errorType = 0;
    npc.rngState = (npc.spec.id * 2654435761) >>> 0;
    const launchStyle = NPC_LAUNCH_STYLES[npc.spec.id] ?? DEFAULT_NPC_LAUNCH_STYLE;
    npc.launchDelay = this.computeLaunchReaction(npc.spec, profile ?? undefined);
    npc.launchRampSec = launchStyle.rampSec;
    npc.launchBite = launchStyle.bite;
    npc.launchSpinScale = launchStyle.spinScale;
    npc.launchSpinDur = launchStyle.spinDur;
    npc.launchSpinActive = false;
    npc.gridRevEnabled = launchStyle.gridRev;
    npc.gridRevTimer = npc.spec.id * 0.37;
    npc.gridRevBlip = false;
    npc.gridPopPending = false;
    npc.gridShudder = 0;
    npc.rapier3DActive = false;
    npc.rapier3DScrape = 0;
    npc.rapier3DSparkCooldown = 0;
    npc.rapier3DSmokeCooldown = 0;
    npc.rapier3DQuat[0] = 0;
    npc.rapier3DQuat[1] = 0;
    npc.rapier3DQuat[2] = 0;
    npc.rapier3DQuat[3] = 1;
    if (npc.blobShadow.parent !== npc.controller.rig.root) {
      npc.blobShadow.parent = npc.controller.rig.root;
    }
    npc.blobShadow.position.set(0, 0.02, 0);
    if (npc.blobShadow.rotationQuaternion) {
      npc.blobShadow.rotationQuaternion.set(0, 0, 0, 1);
    }
    npc.paceSmooth = 0;
    npc.nemesisBoost = 0;
    npc.lapProgress = startInfo.progress > 0.85 ? startInfo.progress - 1 : startInfo.progress;
    npc.prevLapProgress = npc.lapProgress;
    npc.checkpointMask = 0;
    npc.lastInput = {
      throttle: 0,
      brake: 0,
      steerInput: 0,
      handbrake: true,
      revBlip: false,
    };
    npc.lastRpm = 840;
    npc.lastGear = 1;
    npc.prevThrottle = 0;
    npc.backfireCooldown = 0;
    npc.heatBurst = 0;
    npc.controller.setHandlingTuning(this.buildControllerHandlingTuning(npc, 0));
    npc.controller.postPhysicsSync(1 / 60, npc.lastInput, this.npcFlags, this.isSoftwareGl);
  }

  public respawnNpcs() {
    for (let i = 0; i < this.npcs.length; i++) {
      const npc = this.npcs[i];
      if (this.isNpcActive(i, npc)) {
        this.resetSingleNpcInstance(npc);
      }
    }
  }

  private applyTuningSideEffects() {
    this.npcFlags = {
      doorsOpen: this.tuning.doorsOpen,
      headlightsOn: this.tuning.headlightsOn,
      hazardsOn: this.tuning.hazardsOn,
      transmissionMode: 'auto',
      driveMode: this.tuning.driveMode,
    };

    for (let i = 0; i < this.npcs.length; i++) {
      const npc = this.npcs[i];
      const profile = this.tuning.perNpc[npc.spec.id];
      if (profile && npc.paintMat) {
        npc.paintMat.albedoColor = Color3.FromHexString(profile.cssHex).toLinearSpace();
      }
      npc.nemesisBoost = 0;
      npc.paceSmooth = 0;
      npc.controller.setHandlingTuning(this.buildControllerHandlingTuning(npc, 0));

      const active = this.isNpcActive(i, npc);
      if (active !== npc.runtimeEnabled) {
        npc.runtimeEnabled = active;
        npc.controller.rig.root.setEnabled(active);
        npc.blobShadow.setEnabled(active);
        if (!active) {
          npc.controller.syncExternalPose(9000 + i * 60, 9000 + i * 60, 0, 0);
        } else {
          this.resetSingleNpcInstance(npc);
        }
      }
    }
  }

  public getProgressFromXZ(x: number, z: number, hintIdx?: number) {
    return getTrackProgressFromXZ(x, z, hintIdx);
  }

  public getShadowCasterMeshes(): AbstractMesh[] {
    const casters: AbstractMesh[] = [];
    for (const npc of this.npcs) {
      const prefix = `npc${npc.spec.id}_`;
      for (const mesh of npc.controller.rig.root.getChildMeshes(false)) {
        const clean = mesh.name.startsWith(prefix) ? mesh.name.slice(prefix.length) : mesh.name;
        if (clean.includes('Glass') || clean.includes('CreaseLines') || clean === 'blobShadow') continue;
        casters.push(mesh);
      }
    }
    return casters;
  }

  private spawnNpcs(scene: Scene, container: AssetContainer, shadowGenerator: ShadowGenerator | null) {
    for (const spec of NPC_SPECS) {
      const prefix = `npc${spec.id}_`;
      const assignment = this.npcAssignments.get(spec.id);
      const carId: CarModelId = assignment?.carId ?? 'muscle';
      const vehicleSpec: VehicleSpec = assignment?.vehicleSpec ?? NPC_VEHICLE_SPEC;
      const isCustomSpec = Boolean(assignment);
      const sourceContainer = assignment?.container ?? container;
      const inst = sourceContainer.instantiateModelsToScene(
        (name: string) => `${prefix}${name}`,
        false,
        { doNotInstantiate: true },
      );

      const root = (inst.rootNodes[0] as TransformNode) ?? new TransformNode(`${prefix}root`, scene);
      root.rotationQuaternion = Quaternion.Identity();

      const customMatCache = new Map<string, PBRMaterial>();
      for (const node of [root, ...root.getDescendants(false)]) {
        if (!(node instanceof AbstractMesh)) continue;
        node.receiveShadows = false;
        const m = node.material;
        if (!(m instanceof PBRMaterial)) continue;

        if (m.name === 'CarPaint_Crimson') {
          let painted = customMatCache.get(m.name);
          if (!painted) {
            painted = m.clone(`${prefix}Paint`);
            painted.albedoColor = Color3.FromHexString(spec.cssHex).toLinearSpace();
            painted.metallic = 0.46 * 0.8;
            painted.roughness = 0.19;
            painted.environmentIntensity = 1.15;
            painted.directIntensity = 1.28;
            painted.specularIntensity = 1.25;
            painted.enableSpecularAntiAliasing = true;
            painted.clearCoat.isEnabled = true;
            painted.clearCoat.intensity = 0.85;
            painted.clearCoat.roughness = 0.065;
            painted.clearCoat.indexOfRefraction = 1.50;
            customMatCache.set(m.name, painted);
          }
          node.material = painted;
        } else if (m.name === 'Lamp_Headlight') {
          let hl = customMatCache.get(m.name);
          if (!hl) {
            hl = m.clone(`${prefix}Headlight`);
            hl.emissiveColor = Color3.FromHexString('#fff2d4').toLinearSpace();
            hl.emissiveIntensity = 1.45;
            hl.enableSpecularAntiAliasing = true;
            customMatCache.set(m.name, hl);
          }
          node.material = hl;
        } else if (m.name === 'Lamp_Taillight') {
          let tl = customMatCache.get(m.name);
          if (!tl) {
            tl = m.clone(`${prefix}Taillight`);
            tl.albedoColor = Color3.FromHexString('#420200').toLinearSpace();
            tl.emissiveColor = Color3.FromHexString('#b80a00').toLinearSpace();
            tl.emissiveIntensity = 1.15;
            tl.enableSpecularAntiAliasing = true;
            customMatCache.set(m.name, tl);
          }
          node.material = tl;
        } else if (m.name === 'Lamp_Marker' || m.name === 'Lamp_RearMarker') {
          let mk = customMatCache.get(m.name);
          if (!mk) {
            mk = m.clone(`${prefix}${m.name}`);
            mk.enableSpecularAntiAliasing = true;
            customMatCache.set(m.name, mk);
          }
          node.material = mk;
        }
      }

      const rig = extractCarRig(root, prefix);
      aplicarEstiloLowPoly(root.getChildMeshes(false), {
        isCarro: true,
        gerarSombra: false,
        receberSombra: false,
        shadowGenerator: null,
        preserveEmissive: true,
      });

      for (const m of root.getChildMeshes(false)) {
        if (typeof m.disableEdgesRendering === 'function') {
          m.disableEdgesRendering();
        }
        if (m instanceof Mesh) {
          try {
            m.convertToFlatShadedMesh();
          } catch {
            // ignore
          }
        }
        if (m.material && 'wireframe' in m.material) {
          (m.material as { wireframe: boolean }).wireframe = false;
        }
      }

      // Static NPC body parts are rigid: merge them per material (keeping wheels/steering/suspension/
      // doors as separate animated pivots) to cut ~55 draw calls per NPC with identical visuals.
      consolidateNpcCarMeshes(root, rig, prefix);

      // Let rival car materials receive the dedicated overhead street-lamp PointLights.
      for (const m of root.getChildMeshes(false)) {
        const mat = m.material as unknown as { maxSimultaneousLights?: number } | null;
        if (mat && typeof mat.maxSimultaneousLights === 'number') {
          mat.maxSimultaneousLights = Math.max(mat.maxSimultaneousLights, 12);
        }
      }

      const controller = new CarMechanicsController(
        rig,
        scene,
        this.isSoftwareGl,
        vehicleSpec,
        {
          enableHeadlightSpots: false,
          initialX: spec.startX,
          initialZ: spec.startZ,
          physPrefix: prefix,
        },
      );

      const [shadowW, shadowL] = vehicleSpec.contactShadowSize;
      const blobShadow = criarSombraContato(scene, shadowW, shadowL);
      blobShadow.parent = rig.root;
      blobShadow.position.set(0, 0.02, 0);
      blobShadow.rotationQuaternion = Quaternion.Identity();

      const idleInput: CarInputState = {
        throttle: 0,
        brake: 0,
        steerInput: 0,
        handbrake: true,
        revBlip: false,
        slipstreamDraft: 0,
      };
      controller.setNightFactor(this.nightFactor);
      controller.postPhysicsSync(1 / 60, idleInput, this.npcFlags, this.isSoftwareGl, true);

      const npcShadowCasters: AbstractMesh[] = [];
      const inShadowRange =
        Boolean(shadowGenerator) &&
        Math.abs(spec.startX) <= 30 &&
        Math.abs(spec.startZ) <= 30;
      for (const mesh of root.getChildMeshes(false)) {
        if (isCarShadowCasterMesh(mesh, prefix)) {
          npcShadowCasters.push(mesh);
          if (inShadowRange && shadowGenerator) {
            shadowGenerator.addShadowCaster(mesh, false);
          }
        }
      }

      const startInfo = this.getProgressFromXZ(spec.startX, spec.startZ);
      const startNodeIdx = findNearestRacingNodeIdx(this.racingNodes, spec.startX, spec.startZ);
      const startLineOffset = this.racingNodes[startNodeIdx]?.laneOffset ?? 0;
      const paintMat = customMatCache.get('CarPaint_Crimson') ?? null;
      const speedProfile = isCustomSpec
        ? computeSpeedProfileForSpec(this.racingNodes, vehicleSpec)
        : null;
      this.npcs.push({
        spec,
        carId,
        vehicleSpec,
        speedProfile,
        isCustomSpec,
        controller,
        paintMat,
        blobShadow,
        shadowCasters: npcShadowCasters,
        inShadowRange,
        runtimeEnabled: true,
        driveState: 'GRID_HOLD',
        prevX: spec.startX,
        prevZ: spec.startZ,
        trackIdx: startInfo.wpIdx,
        nodeIdx: startNodeIdx,
        tacticalLaneOffset: clamp(spec.preferredLane - startLineOffset, -4.2, 4.2),
        passOffset: null,
        passSide: 0,
        passLockTimer: 0,
        defendOffset: 0,
        defendLockTimer: 0,
        slipstreamTimer: 0,
        inPlayerSlipstreamTimer: 0,
        stuckTimer: 0,
        recoveryTimer: 0,
        postRecoveryTimer: 0,
        errorTimer: 0,
        errorCooldown: 4.0 + spec.id * 1.5,
        errorType: 0,
        rngState: (spec.id * 2654435761) >>> 0,
        launchDelay: this.computeLaunchReaction(spec, this.tuning.perNpc[spec.id]),
        launchRampSec: (NPC_LAUNCH_STYLES[spec.id] ?? DEFAULT_NPC_LAUNCH_STYLE).rampSec,
        launchBite: (NPC_LAUNCH_STYLES[spec.id] ?? DEFAULT_NPC_LAUNCH_STYLE).bite,
        launchSpinScale: (NPC_LAUNCH_STYLES[spec.id] ?? DEFAULT_NPC_LAUNCH_STYLE).spinScale,
        launchSpinDur: (NPC_LAUNCH_STYLES[spec.id] ?? DEFAULT_NPC_LAUNCH_STYLE).spinDur,
        launchSpinActive: false,
        gridRevEnabled: (NPC_LAUNCH_STYLES[spec.id] ?? DEFAULT_NPC_LAUNCH_STYLE).gridRev,
        gridRevTimer: spec.id * 0.37,
        gridRevBlip: false,
        gridPopPending: false,
        gridShudder: 0,
        rapier3DActive: false,
        rapier3DPosX: spec.startX,
        rapier3DPosY: 0.78,
        rapier3DPosZ: spec.startZ,
        rapier3DQuat: [0, 0, 0, 1],
        rapier3DCenterLocalY: 0.78,
        rapier3DVx: 0,
        rapier3DVy: 0,
        rapier3DVz: 0,
        rapier3DYaw: 0,
        rapier3DYawRate: 0,
        rapier3DScrape: 0,
        rapier3DScrapeX: spec.startX,
        rapier3DScrapeY: 0.05,
        rapier3DScrapeZ: spec.startZ,
        rapier3DSparkCooldown: 0,
        rapier3DSmokeCooldown: 0,
        paceSmooth: 0,
        nemesisBoost: 0,
        completedLaps: 0,
        lapProgress: startInfo.progress > 0.85 ? startInfo.progress - 1 : startInfo.progress,
        prevLapProgress: startInfo.progress,
        checkpointMask: 0,
        lastInput: idleInput,
        lastRpm: 840,
        lastGear: 1,
        prevThrottle: 0,
        backfireCooldown: 0,
        heatBurst: 0,
        audioTag: `npc_${spec.id}`,
      });
    }
  }

  public updateShadowCasters(
    playerX: number,
    playerZ: number,
    shadowGenerator: ShadowGenerator | null,
    maxRangeM = 30,
  ) {
    if (!shadowGenerator) return;
    const rangeSq = maxRangeM * maxRangeM;
    for (let i = 0; i < this.npcs.length; i++) {
      const npc = this.npcs[i];
      const dx = npc.controller.pos.x - playerX;
      const dz = npc.controller.pos.z - playerZ;
      const inRange = npc.runtimeEnabled && dx * dx + dz * dz <= rangeSq;
      if (inRange !== npc.inShadowRange) {
        npc.inShadowRange = inRange;
        for (let m = 0; m < npc.shadowCasters.length; m++) {
          if (inRange) {
            shadowGenerator.addShadowCaster(npc.shadowCasters[m], false);
          } else {
            shadowGenerator.removeShadowCaster(npc.shadowCasters[m], false);
          }
        }
      }
    }
  }

  public resetRace() {
    resetRapierRivals();
    this.raceResetCount += 1;
    this.raceElapsed = 0;
    this.playerWpHint = 0;
    this.playerTotalProgress = 0;
    this.playerAiElapsed = 0;
    this.playerAiState.driveState = 'RACING';
    this.playerAiState.nodeIdx = 0;
    this.playerAiState.tacticalLaneOffset = 0;
    this.playerAiState.passOffset = null;
    this.playerAiState.passSide = 0;
    this.playerAiState.passLockTimer = 0;
    this.playerAiState.defendOffset = 0;
    this.playerAiState.defendLockTimer = 0;
    this.playerAiState.slipstreamTimer = 0;
    this.playerAiState.inPlayerSlipstreamTimer = 0;
    this.playerAiState.stuckTimer = 0;
    this.playerAiState.recoveryTimer = 0;
    this.playerAiState.postRecoveryTimer = 0;
    this.playerAiState.errorTimer = 0;
    this.playerAiState.errorCooldown = 0;
    this.playerAiState.errorType = 0;
    this.playerAiState.paceSmooth = 0;
    this.playerAiState.lastInput.throttle = 0;
    this.playerAiState.lastInput.brake = 0;
    this.playerAiState.lastInput.steerInput = 0;
    this.playerAiState.lastInput.handbrake = false;
    this.playerAiState.lastInput.revBlip = false;
    this.playerAiState.lastInput.slipstreamDraft = 0;
    for (let i = 0; i < this.npcs.length; i++) {
      const npc = this.npcs[i];
      if (this.isNpcActive(i, npc)) {
        npc.runtimeEnabled = true;
        npc.controller.rig.root.setEnabled(true);
        npc.blobShadow.setEnabled(true);
        this.resetSingleNpcInstance(npc);
      } else {
        npc.runtimeEnabled = false;
        npc.rapier3DActive = false;
        npc.rapier3DScrape = 0;
        npc.controller.rig.root.setEnabled(false);
        npc.blobShadow.setEnabled(false);
        npc.controller.syncExternalPose(9000 + i * 60, 9000 + i * 60, 0, 0);
      }
    }
  }

  /** Restore all rivals back to normal flat racing mode (used when switching physics engine away from Rapier). */
  public clearRapier3DStates(): void {
    resetRapierRivals();
    for (let i = 0; i < this.npcs.length; i++) {
      const npc = this.npcs[i];
      if (!npc.rapier3DActive) continue;
      npc.rapier3DActive = false;
      npc.rapier3DScrape = 0;
      if (npc.blobShadow.parent !== npc.controller.rig.root) {
        npc.blobShadow.parent = npc.controller.rig.root;
      }
      npc.blobShadow.position.set(0, 0.02, 0);
      if (npc.blobShadow.rotationQuaternion) {
        npc.blobShadow.rotationQuaternion.set(0, 0, 0, 1);
      }
      npc.controller.syncExternalPose(npc.controller.pos.x, npc.controller.pos.z, npc.controller.yaw, 0.65);
    }
  }

  private computeCompetitiveAiInput(
    safeDt: number,
    ctrl: CarMechanicsController,
    state: AiDriverState,
    outInput: CarInputState,
    opts: CompetitiveAiOptions,
  ): void {
    const nodes = this.racingNodes;
    const nodeCount = nodes.length;
    if (nodeCount === 0) {
      outInput.throttle = 0;
      outInput.brake = 0.5;
      outInput.steerInput = 0;
      outInput.handbrake = false;
      outInput.revBlip = false;
      outInput.slipstreamDraft = 0;
      return;
    }

    const isDriftMode = opts.driveMode === 'drift';
    const isSportMode = opts.driveMode === 'sport';
    const tune = ctrl.getHandlingTuning();
    const absSpeed = Math.abs(ctrl.speed);
    const totalLen = this.totalLineLen;
    // NPCs de campeonato usam a física do carro sorteado da classe; NPCs legados e o
    // piloto automático do jogador mantêm exatamente o caminho antigo (planSpec = null).
    const planSpec = opts.plannerSpec;
    const planProfile = opts.speedProfile;
    const latEstimate = (v: number): number =>
      planSpec ? estimateLatGripForSpec(planSpec, v) : estimateLatGripAtSpeed(v);
    const accelEstimate = (v: number, torqueScale: number): number =>
      planSpec ? evalNpcAccelForSpec(planSpec, v, torqueScale) : evalNpcAccelAtSpeed(v, torqueScale);
    const holdDragAt = (v: number): number =>
      planSpec
        ? ((0.5 * 1.225 * 0.30 * 2.25) / Math.max(400, planSpec.mass)) * v * v + NPC_ROLLING_DRAG
        : NPC_AERO_DRAG * v * v + NPC_ROLLING_DRAG;
    const plannerTopSpeed = planSpec ? npcSpecTopSpeedMs(planSpec) : NPC_PLANNER_TOP_SPEED;
    const nextRand = (): number => {
      state.rngState = (Math.imul(state.rngState, 1664525) + 1013904223) >>> 0;
      return state.rngState / 4294967296;
    };

    // 1. Project car continuously onto the global RacingNode[] curve
    state.nodeIdx = findNearestRacingNodeIdx(nodes, ctrl.pos.x, ctrl.pos.z, state.nodeIdx);
    const nearestNode = nodes[state.nodeIdx];
    const alongNode =
      (ctrl.pos.x - nearestNode.x) * nearestNode.tanX +
      (ctrl.pos.z - nearestNode.z) * nearestNode.tanZ;
    const currS = (((nearestNode.s + alongNode) % totalLen) + totalLen) % totalLen;
    sampleRacingLineAtS(nodes, totalLen, currS, this.currSampleBuf, planProfile);
    const curr = this.currSampleBuf;

    // Signed cross-track error relative to the drawn line & road centerline
    const cteLine = (ctrl.pos.x - curr.x) * curr.rightX + (ctrl.pos.z - curr.z) * curr.rightZ;
    const roadLat = curr.laneOffset + cteLine;
    const onBridge = isBridgeCorridor(ctrl.pos.x, ctrl.pos.z);

    // Rare physics-tunneling failsafe: only if clipped beyond the 3D outer perimeter barriers
    const inPitZone = Math.abs(ctrl.pos.x) < 35 && ctrl.pos.z > -62 && ctrl.pos.z < 68;
    const maxBarrierLat = inPitZone ? 38.0 : onBridge ? 11.0 : 16.8;
    if (Math.abs(roadLat) > maxBarrierLat) {
      const lineYaw = Math.atan2(curr.tanX, curr.tanZ);
      const yDiff = wrapAngle(lineYaw - ctrl.yaw);
      ctrl.syncExternalPose(curr.x, curr.z, ctrl.yaw + yDiff * 0.75, 0.80);
    }

    // Upcoming curvature & signed turn direction (~55 m ahead along the racing line)
    let peakUpcomingCurv = curr.curvature;
    let peakUpcomingSignedCurv = curr.signedCurvature;
    let scanDist = 0;
    for (let step = 1; step < 46 && scanDist < 55.0; step++) {
      const nAhead = nodes[(state.nodeIdx + step) % nodeCount];
      scanDist += nAhead.ds;
      if (nAhead.curvature > peakUpcomingCurv) peakUpcomingCurv = nAhead.curvature;
      if (Math.abs(nAhead.signedCurvature) > Math.abs(peakUpcomingSignedCurv)) {
        peakUpcomingSignedCurv = nAhead.signedCurvature;
      }
    }
    const cornerTightness = clamp((peakUpcomingCurv - 0.0020) / 0.0085, 0, 1);
    sampleRacingLineAtS(nodes, totalLen, currS + 40.0, this.ahead38SampleBuf, planProfile);

    // 2. Stuck & Incident Detection -> Explicit RECOVERY State
    const isOffAsphaltStalled = Math.abs(roadLat) > (onBridge ? 6.0 : 8.5) && absSpeed < 4.5;
    if (
      opts.allowStuckRecovery &&
      state.recoveryTimer <= 0 &&
      state.postRecoveryTimer <= 0 &&
      (absSpeed < 2.3 || isOffAsphaltStalled)
    ) {
      state.stuckTimer += safeDt * (isOffAsphaltStalled ? 1.6 : 1.0);
      if (state.stuckTimer >= opts.stuckTriggerSec) {
        const fwdX = Math.sin(ctrl.yaw);
        const fwdZ = Math.cos(ctrl.yaw);
        const carRightX = -fwdZ;
        const carRightZ = fwdX;
        let blockedAhead = false;
        let blockedBehind = false;

        for (let tIdx = 0; tIdx < opts.trafficCount; tIdx++) {
          const other = this.aiTrafficBuf[tIdx];
          const dx = other.x - ctrl.pos.x;
          const dz = other.z - ctrl.pos.z;
          const carAhead = dx * fwdX + dz * fwdZ;
          const carLat = dx * carRightX + dz * carRightZ;
          if (Math.abs(carLat) < 2.6) {
            if (carAhead > 0.3 && carAhead < 6.0) blockedAhead = true;
            if (carAhead < -0.3 && carAhead > -6.0) blockedBehind = true;
          }
        }

        if (Math.abs(roadLat) > 6.4) {
          const fwdRightProj = (fwdX * curr.rightX + fwdZ * curr.rightZ) * 3.5;
          const fwdLat = roadLat + fwdRightProj;
          const revLat = roadLat - fwdRightProj;
          if (Math.abs(fwdLat) > Math.abs(roadLat) + 0.25) blockedAhead = true;
          if (Math.abs(revLat) > Math.abs(roadLat) + 0.25) blockedBehind = true;
        }

        state.stuckTimer = 0;
        state.passOffset = null;
        state.passLockTimer = 0;
        state.defendOffset = 0;
        state.defendLockTimer = 0;
        if (blockedBehind && !blockedAhead) {
          state.postRecoveryTimer = 0.65;
        } else {
          state.recoveryTimer = 0.75;
        }
      }
    } else {
      state.stuckTimer = Math.max(0, state.stuckTimer - safeDt * 2.0);
    }

    if (state.recoveryTimer > 0) {
      state.driveState = 'RECOVERY';
      state.recoveryTimer = Math.max(0, state.recoveryTimer - safeDt);
      if (state.recoveryTimer === 0) {
        state.postRecoveryTimer = 0.65;
      }
      const lineYaw = Math.atan2(curr.tanX, curr.tanZ);
      const offSide = Math.abs(cteLine) > 0.6 ? Math.sign(cteLine) : 0;
      const targetReverseYaw = lineYaw - offSide * 0.45;
      const revErr = wrapAngle(targetReverseYaw - ctrl.yaw);
      const reverseSteer = Math.abs(revErr) > 0.04 ? clamp(-revErr * 2.6, -1, 1) : 0;
      outInput.throttle = 0;
      outInput.brake = 0.9;
      outInput.steerInput = reverseSteer;
      outInput.handbrake = false;
      outInput.revBlip = false;
      outInput.slipstreamDraft = 0;
      return;
    }

    if (state.postRecoveryTimer > 0) {
      state.driveState = 'RECOVERY';
      state.postRecoveryTimer = Math.max(0, state.postRecoveryTimer - safeDt);
      sampleRacingLineAtS(nodes, totalLen, currS + 8.5, this.aimSampleBuf, planProfile);
      const rejoinYaw = Math.atan2(
        this.aimSampleBuf.x - ctrl.pos.x,
        this.aimSampleBuf.z - ctrl.pos.z,
      );
      const yawErr = wrapAngle(rejoinYaw - ctrl.yaw);
      const rejoinSteer = clamp(yawErr * 2.2, -1, 1);
      outInput.throttle = 0.62;
      outInput.brake = 0;
      outInput.steerInput = rejoinSteer;
      outInput.handbrake = false;
      outInput.revBlip = false;
      outInput.slipstreamDraft = 0;
      return;
    }

    // 3. Traffic picture: rivals around us, slipstream & side-by-side awareness
    state.passLockTimer = Math.max(0, state.passLockTimer - safeDt);
    state.defendLockTimer = Math.max(0, state.defendLockTimer - safeDt);

    let nearbyCount = 0;
    let inSlipstreamNow = false;
    let inPrimarySlipstreamNow = false;
    let primaryRivalSample: NearbyCarSample | null = null;
    let closestRivalAhead: NearbyCarSample | null = null;
    let closestRivalAheadDist = Infinity;
    let closestFastRivalBehind: NearbyCarSample | null = null;
    let closestRivalBehindDist = Infinity;
    let hasSideOverlap = false;
    let hasCloseNeighbor = false;

    for (let tIdx = 0; tIdx < opts.trafficCount; tIdx++) {
      const other = this.aiTrafficBuf[tIdx];
      const dx = other.x - ctrl.pos.x;
      const dz = other.z - ctrl.pos.z;
      const ahead = dx * curr.tanX + dz * curr.tanZ;
      const relLat = dx * curr.rightX + dz * curr.rightZ;
      // Road-relative lateral offset of the other car (0 = road centreline, + = right vector)
      const obsOffsetFromLine = curr.laneOffset + (other.x - curr.x) * curr.rightX + (other.z - curr.z) * curr.rightZ;

      if (ahead >= -30.0 && ahead <= 38.0 && nearbyCount < this.nearbyCarsBuf.length) {
        const slot = this.nearbyCarsBuf[nearbyCount++];
        slot.ahead = ahead;
        slot.relLat = relLat;
        slot.obsOffsetFromLine = obsOffsetFromLine;
        slot.speed = other.speed;
        slot.isPlayer = other.isPrimaryRival;
        if (other.isPrimaryRival) {
          primaryRivalSample = slot;
        }
        if (ahead > 0 && ahead < closestRivalAheadDist) {
          closestRivalAheadDist = ahead;
          closestRivalAhead = slot;
        }
        if (ahead < 0 && -ahead < closestRivalBehindDist && other.speed > -0.5) {
          closestRivalBehindDist = -ahead;
          closestFastRivalBehind = slot;
        }
      }

      if (ahead >= -3.8 && ahead <= 4.0 && Math.abs(relLat) < 2.45) {
        hasSideOverlap = true;
      }
      if (Math.abs(ahead) < 4.6 && Math.abs(obsOffsetFromLine - roadLat) < 3.1) {
        hasCloseNeighbor = true;
      }

      if (
        !opts.isLaunchPhase &&
        ahead >= 3.2 &&
        ahead <= 30.0 &&
        Math.abs(relLat) < 2.35 &&
        ctrl.speed > 14.0
      ) {
        inSlipstreamNow = true;
        if (other.isPrimaryRival) inPrimarySlipstreamNow = true;
      }
    }

    if (inSlipstreamNow && this.tuning.slipstreamBoostScale > 0.01) {
      state.slipstreamTimer = 0.45;
    } else {
      state.slipstreamTimer = Math.max(0, state.slipstreamTimer - safeDt);
    }
    if (inPrimarySlipstreamNow && this.tuning.slipstreamBoostScale > 0.01) {
      state.inPlayerSlipstreamTimer = 0.55;
    } else {
      state.inPlayerSlipstreamTimer = Math.max(0, state.inPlayerSlipstreamTimer - safeDt);
    }
    const slipScaleTune = this.tuning.slipstreamBoostScale;
    const hasSlipstream = state.slipstreamTimer > 0 && slipScaleTune > 0.01;
    const hasPrimarySlipstream = state.inPlayerSlipstreamTimer > 0 && slipScaleTune > 0.01;
    const effectiveSlipstreamScale = hasPrimarySlipstream
      ? Math.max(slipScaleTune, 1.45)
      : slipScaleTune;

    // Respect narrow sections ahead (bridge) before committing to wide lateral moves
    // The coastal bridge deck is ~10.5 m wide per side, so its racing-line safe lane (4.35 m) is not
    // a hard lateral wall for overtaking; use a generous lane half-width there.
    const currLaneHalf = onBridge ? 6.6 : curr.maxSafeLane;
    let narrowAheadLane = currLaneHalf;
    let narrowScan = 0;
    for (let step = 1; step < 60 && narrowScan < 65.0; step++) {
      const nn = nodes[(state.nodeIdx + step) % nodeCount];
      narrowScan += nn.ds;
      const lw = nn.onBridge ? 6.6 : nn.maxSafeLane;
      if (lw < narrowAheadLane) narrowAheadLane = lw;
    }
    const laneLimit = Math.min(currLaneHalf, narrowAheadLane + 0.2);
    const minOffsetFromLine = -laneLimit - curr.laneOffset;
    const maxOffsetFromLine = laneLimit - curr.laneOffset;
    const cornerMargin = onBridge ? 1.0 : cornerTightness * 1.25;
    const safeMinOffset = -laneLimit + cornerMargin;
    const safeMaxOffset = laneLimit - cornerMargin;
    const effAggression = clamp(opts.aggression * this.tuning.aggressionScale, 0.05, 1.6);
    const effDefensiveness = clamp(opts.defensiveness * this.tuning.defensivenessScale, 0.0, 1.5);
    const passClearance = clamp(2.6 + 0.4 * (this.tuning.overtakeGapMinScale - 1.0), 2.15, 3.2);
    let passLookDist = 18.0 + clamp(effAggression, 0.3, 1.3) * 8.5;
    const avoidance = clamp(opts.avoidanceStrength, 0, 1.6);

    // Blocker detection (a slower car in our lane that we can realistically attack)
    const activeLaneBias = state.passOffset ?? roadLat;
    let blockerIdx = -1;
    let closestBlockerAhead = 999;
    for (let k = 0; k < nearbyCount; k++) {
      const obs = this.nearbyCarsBuf[k];
      if (obs.ahead <= 2.0) continue;
      if (Math.abs(obs.obsOffsetFromLine - activeLaneBias) > 2.6) continue;
      const faster = ctrl.speed >= obs.speed + 0.35;
      const drafting = hasSlipstream && ctrl.speed >= obs.speed - 0.6;
      if (faster || drafting) {
        const closing = Math.max(0, ctrl.speed - obs.speed);
        const reach = Math.max(passLookDist, closing * 2.4 + 8.0);
        if (obs.ahead > reach) continue;
        if (obs.ahead < closestBlockerAhead) {
          closestBlockerAhead = obs.ahead;
          blockerIdx = k;
        }
      }
    }

    // Keep the committed passing lane until the move is actually completed (the car is behind us),
    // otherwise the driver would steer back onto the line right alongside the rival and lose the pass
    if (state.passOffset !== null && state.passLockTimer <= 0) {
      let keepPass = false;
      for (let k = 0; k < nearbyCount; k++) {
        const obs = this.nearbyCarsBuf[k];
        if (obs.ahead <= -1.5 || obs.ahead > 18.0) continue;
        if (
          Math.abs(obs.obsOffsetFromLine - state.passOffset) < 3.2 ||
          Math.abs(obs.ahead) < 4.5
        ) {
          keepPass = true;
          break;
        }
      }
      if (!keepPass) state.passOffset = null;
    }

    let isInsideDive = false;
    const approachingBrakingZone =
      this.ahead38SampleBuf.targetSpeed < ctrl.speed - 2.5 && peakUpcomingCurv > 0.0022;

    if (
      !opts.isLaunchPhase &&
      !onBridge &&
      blockerIdx >= 0 &&
      effAggression > 0.15 &&
      state.passLockTimer <= 0 &&
      !hasSideOverlap &&
      peakUpcomingCurv < 0.040
    ) {
      const blocker = this.nearbyCarsBuf[blockerIdx];
      const leftCand = blocker.obsOffsetFromLine - passClearance;
      const rightCand = blocker.obsOffsetFromLine + passClearance;
      const leftOk = isCorridorFreeWithin(
        this.nearbyCarsBuf,
        nearbyCount,
        leftCand,
        -11.0,
        22.0,
        blockerIdx,
        safeMinOffset,
        safeMaxOffset,
      );
      const rightOk = isCorridorFreeWithin(
        this.nearbyCarsBuf,
        nearbyCount,
        rightCand,
        -11.0,
        22.0,
        blockerIdx,
        safeMinOffset,
        safeMaxOffset,
      );

      if (leftOk || rightOk) {
        let chosenCand: number;
        const sideOfBlocker = roadLat - blocker.obsOffsetFromLine;
        if (sideOfBlocker > 0.4 && rightOk) {
          // Already on the right of the blocker: keep that side (never switch sides mid-pass)
          chosenCand = rightCand;
        } else if (sideOfBlocker < -0.4 && leftOk) {
          chosenCand = leftCand;
        } else if (leftOk && !rightOk) {
          chosenCand = leftCand;
        } else if (rightOk && !leftOk) {
          chosenCand = rightCand;
        } else {
          const insideSign = Math.sign(peakUpcomingSignedCurv);
          if (peakUpcomingCurv > 0.0022 && insideSign !== 0 && effAggression > 0.55) {
            chosenCand = insideSign < 0 ? leftCand : rightCand;
          } else {
            chosenCand =
              Math.abs(leftCand - roadLat) <= Math.abs(rightCand - roadLat) ? leftCand : rightCand;
          }
        }
        state.passOffset = clamp(chosenCand, safeMinOffset, safeMaxOffset);
        state.passSide = chosenCand >= blocker.obsOffsetFromLine ? 1 : -1;
        state.passLockTimer = 2.0 + 0.6 * clamp(effAggression, 0.3, 1.3);
        const insideSign = Math.sign(peakUpcomingSignedCurv);
        if (
          approachingBrakingZone &&
          insideSign !== 0 &&
          Math.sign(chosenCand - blocker.obsOffsetFromLine) === insideSign &&
          effAggression >= 0.55
        ) {
          isInsideDive = true;
        }
      }
    }

    // Late-braking inside dive: commits to the inside when a braking zone is close
    const diveTarget = primaryRivalSample ?? closestRivalAhead;
    if (
      !opts.isLaunchPhase &&
      !onBridge &&
      approachingBrakingZone &&
      diveTarget !== null &&
      diveTarget.ahead >= 0.5 &&
      diveTarget.ahead <= 17.0 &&
      (ctrl.speed >= diveTarget.speed - 2.0 || hasPrimarySlipstream || hasSlipstream) &&
      effAggression >= 0.65 &&
      peakUpcomingCurv < 0.040
    ) {
      const insideSign = Math.sign(peakUpcomingSignedCurv);
      if (insideSign !== 0) {
        const diveCand = diveTarget.obsOffsetFromLine + insideSign * passClearance;
        const targetIdx = this.nearbyCarsBuf.indexOf(diveTarget);
        if (
          Math.abs(diveCand - diveTarget.obsOffsetFromLine) >= 2.1 &&
          isCorridorFreeWithin(
            this.nearbyCarsBuf,
            nearbyCount,
            diveCand,
            -9.0,
            20.0,
            targetIdx,
            safeMinOffset,
            safeMaxOffset,
          )
        ) {
          if (
            state.passOffset === null ||
            Math.sign(state.passOffset - diveTarget.obsOffsetFromLine) === insideSign
          ) {
            state.passOffset = clamp(diveCand, safeMinOffset, safeMaxOffset);
            state.passSide = insideSign;
            state.passLockTimer = Math.max(state.passLockTimer, 1.8);
            isInsideDive = true;
          }
        }
      }
    }

    // Defensive positioning: close the inside legally when a faster rival is closing behind
    const onStraightBeforeBraking =
      peakUpcomingCurv < 0.0030 &&
      this.ahead38SampleBuf.targetSpeed >= ctrl.speed - 1.5 &&
      outInput.brake <= 0.06;
    const defendTarget = primaryRivalSample ?? closestFastRivalBehind;
    if (!onStraightBeforeBraking || state.passOffset !== null || opts.isLaunchPhase) {
      state.defendOffset = 0;
      state.defendLockTimer = 0;
    } else if (
      defendTarget !== null &&
      defendTarget.ahead <= -4.5 &&
      defendTarget.ahead >= -22.0 &&
      defendTarget.speed > ctrl.speed + 0.5 &&
      -defendTarget.ahead / Math.max(0.5, defendTarget.speed - ctrl.speed) > 1.15 &&
      !hasSideOverlap &&
      effDefensiveness >= 0.45 &&
      state.defendLockTimer <= 0
    ) {
      const nextInsideSign = Math.sign(this.ahead38SampleBuf.signedCurvature);
      const defendGain = clamp(effDefensiveness, 0.5, 1.15);
      const defendRaw =
        nextInsideSign !== 0
          ? curr.laneOffset + nextInsideSign * 1.5 * defendGain
          : clamp(curr.laneOffset, -laneLimit + 1.2, laneLimit - 1.2);
      state.defendOffset = clamp(defendRaw, safeMinOffset, safeMaxOffset);
      state.defendLockTimer = 1.5;
    } else if (state.defendLockTimer <= 0) {
      state.defendOffset = 0;
    }

    // Explicit Drive State assignment
    state.driveState = opts.isLaunchPhase
      ? 'LAUNCH'
      : state.passOffset !== null
        ? 'OVERTAKE'
        : 'RACING';

    // Keep the passing lane locked at `clearance` from the rival ahead (it moves as the rival / line sweeps)
    if (state.passOffset !== null && state.passSide !== 0 && !opts.isLaunchPhase) {
      let trackIdx = -1;
      let bestAhead = 12.0;
      for (let k = 0; k < nearbyCount; k++) {
        const obs = this.nearbyCarsBuf[k];
        if (obs.ahead <= -0.5 || obs.ahead > 26.0) continue;
        if (Math.abs(obs.obsOffsetFromLine - state.passOffset) > 4.2) continue;
        if (obs.ahead < bestAhead) {
          bestAhead = obs.ahead;
          trackIdx = k;
        }
      }
      if (trackIdx >= 0) {
        const obs = this.nearbyCarsBuf[trackIdx];
        const extra = Math.abs(obs.ahead) < 4.5 ? 0.55 : 0.0;
        state.passOffset = clamp(
          obs.obsOffsetFromLine + state.passSide * (passClearance + extra),
          -laneLimit + 0.15,
          laneLimit - 0.15,
        );
      }
    }

    // If the committed pass line gets squeezed by a narrow section while a car is alongside,
    // abandon the move and hold the current lane instead of cutting across it
    if (state.passOffset !== null) {
      const clampedPassRoad = clamp(state.passOffset, -laneLimit, laneLimit);
      if (Math.abs(clampedPassRoad - state.passOffset) > 0.2 && hasCloseNeighbor) {
        state.passOffset = null;
        state.passLockTimer = Math.max(state.passLockTimer, 0.9);
      }
    }

    // Base tactical lateral target, in ROAD coordinates (0 = road centreline; stable as the
    // racing line itself sweeps left/right across the road)
    const launchBiasRoad = clamp(
      (opts.preferredLane - roadLat) * opts.launchMergeWeight * 0.4,
      -laneLimit,
      laneLimit,
    );
    let baseTactical: number;
    if (opts.isLaunchPhase) {
      baseTactical = clamp(roadLat + launchBiasRoad, -laneLimit, laneLimit);
    } else if (state.passOffset !== null) {
      baseTactical = state.passOffset;
    } else if (Math.abs(state.defendOffset) > 0.001) {
      baseTactical = clamp(state.defendOffset, -laneLimit, laneLimit);
    } else if (hasCloseNeighbor) {
      baseTactical = clamp(roadLat, -laneLimit, laneLimit);
    } else {
      baseTactical = clamp(curr.laneOffset, -laneLimit, laneLimit);
    }

    // Side-by-side cooperation: drift away from cars alongside so nobody pushes or parks the other
    let sideShift = 0;
    if (avoidance > 0.05) {
      for (let k = 0; k < nearbyCount; k++) {
        const obs = this.nearbyCarsBuf[k];
        if (Math.abs(obs.ahead) > 8.0) continue;
        // Stay on whichever side of that car we already are (never cut across a car alongside/ahead)
        const lateralFromCar = roadLat - obs.obsOffsetFromLine;
        const gap = Math.abs(lateralFromCar);
        if (gap < 3.2) {
          const dir = lateralFromCar > 0.05 ? 1 : lateralFromCar < -0.05 ? -1 : roadLat >= baseTactical ? 1 : -1;
          const closerBehind = obs.ahead < 0 && obs.speed > ctrl.speed + 1.0;
          const w = clamp(avoidance, 0.3, 1.4) * (obs.ahead > -0.5 || closerBehind ? 1.0 : 0.7) * 1.15;
          const clearTarget = obs.obsOffsetFromLine + dir * 3.3;
          const push = clearTarget - baseTactical;
          sideShift += push * Math.min(1, (3.2 - gap) / 3.2) * w;
        }
      }
      sideShift = clamp(sideShift, -3.4, 3.4);
    }
    // Clamp in ROAD coordinates (stable as the racing line itself sweeps across the road)
    const tacticalRoad = clamp(baseTactical + sideShift, -laneLimit, laneLimit);
    const tacticalTarget = clamp(tacticalRoad - curr.laneOffset, minOffsetFromLine, maxOffsetFromLine);
    const dampRate = opts.isLaunchPhase ? 8.0 : hasSideOverlap ? 7.2 : state.passOffset !== null || sideShift !== 0 ? 5.8 : 4.2;
    state.tacticalLaneOffset = clamp(
      damp(state.tacticalLaneOffset, tacticalTarget, dampRate, safeDt),
      minOffsetFromLine,
      maxOffsetFromLine,
    );
    let desiredLatOffset = state.tacticalLaneOffset;
    const effCte = cteLine - desiredLatOffset;

    // 4. Speed planning from the physical grip/brake envelope of this car
    const gripScale = opts.cornerGripScale;
    const topProfile = plannerTopSpeed;
    const gripScaleAt = (vTarget: number): number => {
      const t = clamp((vTarget / topProfile - 0.72) / 0.24, 0, 1);
      return gripScale + (1 - gripScale) * t;
    };
    const bridgeBrake = onBridge ? 0.90 : 1.0;
    const brakePhys = Math.max(4.0, opts.effDecelBase) * bridgeBrake;
    const marginScale = clamp(this.tuning.brakeMarginScale, 0.45, 1.85);
    const marginUtil = clamp(1.0 - 0.26 * (marginScale - 0.45), 0.58, 1.0);
    const brakingBias = clamp(opts.brakingBias * (isInsideDive ? 1.06 : 1.0), 0.85, 1.24);
    let effDecelBase = brakePhys * marginUtil * brakingBias;

    // Plausible driver errors (only when errorRateScale > 0): late braking, wide exits, oversteer moments
    if (state.errorCooldown > 0) state.errorCooldown = Math.max(0, state.errorCooldown - safeDt);
    if (state.errorTimer > 0) {
      state.errorTimer = Math.max(0, state.errorTimer - safeDt);
      if (state.errorTimer === 0) state.errorCooldown = 5.0 + 5.0 * nextRand();
    } else if (
      opts.errorRate > 0.0001 &&
      !opts.isLaunchPhase &&
      state.errorCooldown <= 0 &&
      absSpeed > 14 &&
      this.raceElapsed > 6.0
    ) {
      if (nextRand() < opts.errorRate * safeDt) {
        const r1 = nextRand();
        state.errorType = r1 < 0.45 ? 1 : r1 < 0.8 ? 2 : 3;
        state.errorTimer = state.errorType === 1 ? 2.8 : state.errorType === 2 ? 3.2 : 0.9;
      }
    }
    if (state.errorTimer > 0 && state.errorType === 1) {
      effDecelBase *= 0.76; // overruns the braking zone slightly
    }
    if (state.errorTimer > 0 && state.errorType === 2 && !opts.isLaunchPhase) {
      // runs wide on corner exit
      const outSign =
        -Math.sign(peakUpcomingSignedCurv || 0) || (state.tacticalLaneOffset >= 0 ? 1 : -1);
      const wideRoad = clamp(
        curr.laneOffset + desiredLatOffset + outSign * 1.05,
        -laneLimit,
        laneLimit,
      );
      desiredLatOffset = clamp(wideRoad - curr.laneOffset, minOffsetFromLine, maxOffsetFromLine);
    }

    // Scan the profile ahead: braking envelope + required deceleration (feed-forward for trail braking)
    const scanStep = 3.0;
    let plannedSpeed = curr.targetSpeed * gripScaleAt(curr.targetSpeed);
    let decelReq = 0;
    const vNow = Math.max(0, ctrl.speed);
    for (let d = scanStep; d <= 168.0; d += scanStep) {
      sampleRacingLineAtS(nodes, totalLen, currS + d, this.brakeSampleBuf, planProfile);
      const bs = this.brakeSampleBuf;
      const vFut = bs.targetSpeed * gripScaleAt(bs.targetSpeed);
      const latUseF = clamp(
        (vFut * vFut * bs.curvature) /
          Math.max(1, latEstimate(vFut) * Math.max(0.5, gripScale)),
        0,
        1,
      );
      const dec = effDecelBase * clamp(1.0 - 0.30 * latUseF, 0.62, 1.0);
      const vAllowed = Math.sqrt(vFut * vFut + 2.0 * dec * Math.max(0.5, d - 2.0));
      if (vAllowed < plannedSpeed) plannedSpeed = vAllowed;
      if (vNow > vFut + 0.1) {
        const need = (vNow * vNow - vFut * vFut) / (2.0 * Math.max(1.0, d - 1.0));
        if (need > decelReq) decelReq = need;
      }
    }

    const latUseNow = clamp(
      (ctrl.speed * ctrl.speed * curr.curvature) /
        Math.max(1, latEstimate(absSpeed) * Math.max(0.5, gripScale)),
      0,
      1,
    );
    const brakeAvailNow =
      brakePhys * brakingBias * clamp(1.0 - 0.30 * latUseNow, 0.62, 1.0);

    // Slipstream straight boost on long straights
    const autoStraightFactor = clamp(
      (curr.targetSpeed * gripScaleAt(curr.targetSpeed)) / topProfile - 0.76,
      0,
      1,
    );
    const straightFactor = autoStraightFactor / 0.20;
    const effTop = clamp(opts.baseTopSpeedMs * opts.topSpeedScale * opts.nemesisTopScale, 28, 170);
    const slipBonus = hasSlipstream ? 0.025 * clamp(effectiveSlipstreamScale, 0.5, 1.8) : 0;
    const straightBoost = clamp(straightFactor, 0, 1) * slipBonus;
    let goalSpeed = Math.min(
      effTop * (1 + straightBoost),
      plannedSpeed * (1 + straightBoost * 0.85),
    );

    // Traffic-aware follow cap (keeps a gap when boxed in but never freezes alongside a rival)
    const laneThreshold = state.passOffset !== null ? 1.75 : 2.05;
    let followGap = 999;
    let followSpeed = effTop;
    let closeSafetyAllow = 999;
    for (let k = 0; k < nearbyCount; k++) {
      const obs = this.nearbyCarsBuf[k];
      if (obs.ahead <= 1.35) continue;
      const sepNow = Math.abs(obs.obsOffsetFromLine - roadLat);
      // Close-quarters guard: never drive into a car that is actually still beside/in front of us
      if (obs.ahead < 7.5 && sepNow < 2.4) {
        const allowNow = Math.max(5.5, obs.speed - 0.4 + (obs.ahead - 3.2) * 0.6);
        if (allowNow < closeSafetyAllow) closeSafetyAllow = allowNow;
      }
      if (obs.ahead > 26.0) continue;
      if (Math.abs(obs.obsOffsetFromLine - (curr.laneOffset + desiredLatOffset)) > laneThreshold) continue;
      if (obs.ahead < followGap) {
        followGap = obs.ahead;
        followSpeed = obs.speed;
      }
    }
    if (goalSpeed > closeSafetyAllow) goalSpeed = closeSafetyAllow;
    if (!opts.isLaunchPhase && followGap < 42.0) {
      const safeGap = 3.9 + absSpeed * 0.045;
      const gapAvail = Math.max(0, followGap - safeGap);
      const aFollow = Math.max(5.0, brakePhys * marginUtil * 0.92);
      const leadSpeed = Math.max(0, followSpeed);
      const allow = Math.max(5.5, Math.sqrt(leadSpeed * leadSpeed + 2.0 * aFollow * gapAvail));
      if (gapAvail < 1.0) {
        const tightAllow = Math.max(5.5, leadSpeed - 0.5 + gapAvail * 1.5);
        if (goalSpeed > tightAllow) goalSpeed = tightAllow;
      } else if (goalSpeed > allow) {
        goalSpeed = allow;
      }
    }

    if (!opts.isLaunchPhase && Math.abs(desiredLatOffset) > 0.35 && cornerTightness > 0.15) {
      goalSpeed *= clamp(1.0 - Math.abs(desiredLatOffset) * cornerTightness * 0.06, 0.82, 1.0);
    }
    if (!opts.isLaunchPhase && Math.abs(effCte) > 1.8 && cornerTightness > 0.25) {
      goalSpeed *= clamp(1.0 - (Math.abs(effCte) - 1.8) * 0.06, 0.78, 1.0);
    }
    const roadEdgeCap = onBridge ? 7.2 : 7.35;
    if (!opts.isLaunchPhase && Math.abs(roadLat) > roadEdgeCap) {
      goalSpeed *= clamp(1.0 - (Math.abs(roadLat) - roadEdgeCap) * 0.08, 0.78, 0.97);
    }
    goalSpeed = clamp(goalSpeed, 6.0, effTop * 1.12);

    // 5. Progressive throttle / brake (feed-forward + feedback, never binary)
    const speedErr = goalSpeed - ctrl.speed;
    const engineAvail = Math.max(
      0.8,
      accelEstimate(
        Math.max(0, ctrl.speed),
        tune.engineTorqueScale * (isSportMode ? 1.15 : 1.0),
      ),
    );
    const holdDrag = holdDragAt(ctrl.speed);
    let throttleCmd = 0;
    let brakeCmd = 0;
    if (opts.isLaunchPhase) {
      const tL = opts.launchElapsed;
      if (tL < opts.launchReactionSec) {
        throttleCmd = 0;
        brakeCmd = 0.12;
      } else {
        const since = tL - opts.launchReactionSec;
        const spinExcess = Math.max(0, ctrl.slipRatio - 0.32);
        const tcTrim = clamp((this.tuning.tractionControlAssist - 0.5) * 0.5, 0.0, 0.6);
        const slipTrim = clamp(spinExcess * 1.6, 0, 0.28) * (1.15 - tcTrim);
        // Bite de torque progressivo: entrada firme + rampa ease-out até 1.0 (nunca binário/tranco)
        const rampSec =
          Number.isFinite(opts.launchRampSec) && opts.launchRampSec > 0.05 ? opts.launchRampSec : 0.3;
        const bite = Number.isFinite(opts.launchBite) ? clamp(opts.launchBite, 0, 0.9) : 0.9;
        const ramp = clamp(since / rampSec, 0, 1);
        const shaped = 1 - (1 - ramp) * (1 - ramp);
        const rampThrottle = bite + (1 - bite) * shaped;
        throttleCmd = clamp(rampThrottle - slipTrim, 0.55, 1.0);
        brakeCmd = 0;
      }
    } else if (opts.isLaunchInstant) {
      throttleCmd = 1.0;
      brakeCmd = 0;
    } else {
      const speedErr = goalSpeed - ctrl.speed;
      const aErr = clamp(speedErr * 3.2, -brakeAvailNow, engineAvail);
      const aBrakeFF = decelReq > 0.3 ? Math.min(decelReq, brakeAvailNow) : 0;
      const aDesired = aErr - (ctrl.speed > 2.0 ? aBrakeFF : 0);
      if (aDesired > 0.35) {
        if (speedErr > 0.4 && aBrakeFF < 0.9) {
          throttleCmd = 1.0;
        } else {
          throttleCmd = clamp((aDesired + holdDrag) / engineAvail, 0, 1);
        }
        brakeCmd = 0;
      } else if (aDesired < -0.35) {
        brakeCmd = clamp(-aDesired / Math.max(2.0, brakeAvailNow), 0, 1);
        throttleCmd = 0;
      } else {
        throttleCmd = clamp((holdDrag + aDesired) / engineAvail, 0.04, 0.5);
        brakeCmd = 0;
      }
    }
    if (state.errorTimer > 0 && state.errorType === 3) {
      throttleCmd *= 0.72; // oversteer moment: lift
    } else if (state.errorTimer > 0 && state.errorType === 2 && cornerTightness > 0.35 && ctrl.speed > 18) {
      throttleCmd *= 0.82;
    }

    const throttleLim = clamp(this.tuning.throttleLimit, 0.35, 1.0);
    const targetThrottle = clamp(throttleCmd * throttleLim, 0, 1);
    const targetBrake = clamp(brakeCmd, 0, 1);
    if (opts.isLaunchInstant) {
      outInput.throttle = targetThrottle;
      outInput.brake = targetBrake;
    } else {
      outInput.throttle = damp(
        outInput.throttle,
        targetThrottle,
        targetThrottle > outInput.throttle ? 15.0 : 20.0,
        safeDt,
      );
      outInput.brake = damp(outInput.brake, targetBrake, targetBrake > outInput.brake ? 26.0 : 16.0, safeDt);
      if (outInput.brake > 0.08 && outInput.throttle > 0.05) {
        outInput.throttle = Math.max(0, outInput.throttle - safeDt * 6.0);
      }
    }

    // 6. Steering: speed-proportional pure pursuit + yaw stabilisation
    const modePeakLatForLook = isDriftMode
      ? ctrl.spec.peakLatAccel.drift
      : isSportMode
        ? ctrl.spec.peakLatAccel.sport
        : ctrl.spec.peakLatAccel.normal;
    const gripNorm = clamp((modePeakLatForLook * tune.lateralGripScale) / 60.0, 0.3, 1.3);
    const ldGripScale = clamp(1.0 / Math.sqrt(gripNorm), 0.95, 1.85);
    const ldBase = (3.8 + absSpeed * (0.25 + 0.05 * clamp(opts.consistency, 0, 1))) * ldGripScale;
    const ldCurve = 1.45 / Math.max(0.0035, peakUpcomingCurv);
    const ld = clamp(Math.min(ldBase, ldCurve), 4.0, 34.0);
    sampleRacingLineAtS(nodes, totalLen, currS + ld, this.aimSampleBuf, planProfile);
    const aim = this.aimSampleBuf;
    const alignment = clamp(this.tuning.racingLineAdherence, 0, 1.25);
    const aimOffset = desiredLatOffset + aim.laneOffset * (alignment - 1) * 0.85;
    const aimX = aim.x + aim.rightX * aimOffset;
    const aimZ = aim.z + aim.rightZ * aimOffset;

    const cmdVel = ctrl.getCommandedVelocity();
    const velSpeed = Math.hypot(cmdVel.vx, cmdVel.vz);
    const travelYaw = velSpeed > 4.0 ? Math.atan2(cmdVel.vx, cmdVel.vz) : ctrl.yaw;
    const absSlipRad = Math.abs(ctrl.slipAngleRad);
    const slipBlend = clamp((absSlipRad - 0.03) / 0.14, 0, 0.72);
    const blendYaw = ctrl.yaw + wrapAngle(travelYaw - ctrl.yaw) * slipBlend;
    const predX = ctrl.pos.x + cmdVel.vx * 0.12;
    const predZ = ctrl.pos.z + cmdVel.vz * 0.12;
    const aimYaw = Math.atan2(aimX - predX, aimZ - predZ);
    const alpha = wrapAngle(aimYaw - blendYaw);
    const aimDist = Math.max(2.5, Math.hypot(aimX - predX, aimZ - predZ));
    const ppKappa = (2.0 * Math.sin(alpha)) / aimDist;

    const modePeakLat = modePeakLatForLook;
    const safeMaxYaw =
      (modePeakLat * tune.lateralGripScale * (isDriftMode ? 0.95 : 0.85)) / Math.max(5.0, absSpeed);
    let desYawRate = absSpeed * ppKappa - ctrl.yawRate * 0.03;
    if (absSlipRad > 0.10) {
      desYawRate += clamp(-ctrl.slipAngleRad * 2.2, -0.6, 0.6);
    }
    desYawRate = clamp(desYawRate, -safeMaxYaw, safeMaxYaw);
    // Kinematic Ackermann angle + understeer/slip-angle feed-forward (scales with a_lat / available grip)
    const slipSteerRad =
      (desYawRate * absSpeed * 0.108) / Math.max(4.0, modePeakLat * tune.lateralGripScale);
    const desiredSteerRad =
      Math.atan((desYawRate * ctrl.spec.wheelbase) / Math.max(4.5, absSpeed)) + slipSteerRad;

    const maxSteerRad =
      (isDriftMode ? 55.4 : ctrl.spec.maxSteerDeg) * tune.steerAngleScale * DEG2RAD;
    const rawBaseSteerFactor =
      (isDriftMode ? 0.80 : isSportMode ? 0.60 : 0.55) +
      (isDriftMode ? 0.20 : isSportMode ? 0.40 : 0.45) *
        Math.exp(-absSpeed / (isDriftMode ? 40.0 : isSportMode ? 35.5 : 32.0));
    const highSpeedAuthority = clamp(tune.highSpeedSteerAuthority, 0.4, 1.5);
    const baseSteerFactor = clamp(
      1.0 - (1.0 - rawBaseSteerFactor) / highSpeedAuthority,
      0.22,
      1.0,
    );
    const brakeT = clamp((outInput.brake - 0.08) / 0.57, 0, 1);
    const brakeTurnAuthority =
      outInput.brake > 0.08 && ctrl.speed > 2.0
        ? (0.68 + 0.16 * (brakeT * brakeT * (3 - 2 * brakeT))) * (isDriftMode ? 1.15 : 0.75)
        : 0;
    const steerSpeedFactor = Math.max(baseSteerFactor, brakeTurnAuthority);
    const shapedTarget = clamp(
      desiredSteerRad / Math.max(0.05, maxSteerRad * steerSpeedFactor),
      -1,
      1,
    );
    const lin = clamp(tune.steerLinearity, 0.15, 0.95);
    const quad = 1.0 - lin;
    const invQuadMag =
      quad > 0.001
        ? (Math.sqrt(lin * lin + 4 * quad * Math.abs(shapedTarget)) - lin) / (2 * quad)
        : Math.abs(shapedTarget);
    const targetSteerInput = Math.sign(shapedTarget) * clamp(invQuadMag, 0, 1);
    let steerInput = opts.isLaunchInstant
      ? targetSteerInput
      : damp(
          outInput.steerInput,
          targetSteerInput,
          (opts.isLaunchPhase ? 22.0 : 18.0) * this.tuning.steerResponseScale,
          safeDt,
        );
    if (state.errorTimer > 0 && state.errorType === 3) {
      steerInput = clamp(steerInput + Math.sin(this.raceElapsed * 11.0) * 0.16, -1, 1);
    }

    outInput.steerInput = steerInput;
    outInput.handbrake = false;
    outInput.revBlip = false;
    outInput.slipstreamDraft = hasSlipstream ? clamp(effectiveSlipstreamScale, 0, 1.65) : 0;
  }

  public prePhysicsStep(
    dt: number,
    playerPos: { x: number; z: number; speed: number },
    raceStarted: boolean,
    playerTotalProgress?: number,
  ) {
    const safeDt = Math.min(dt, 0.05);
    const effectiveRaceStarted = raceStarted || this.tuning.ignoreCountdown;
    const isLaunchInstant = effectiveRaceStarted && this.raceElapsed === 0;

    if (effectiveRaceStarted) {
      this.raceElapsed += safeDt;
      if (playerTotalProgress !== undefined) {
        this.playerTotalProgress = playerTotalProgress;
      } else {
        const pInfo = getTrackProgressFromXZ(playerPos.x, playerPos.z, this.playerWpHint);
        this.playerWpHint = pInfo.wpIdx;
        this.playerTotalProgress =
          pInfo.progress > 0.88 && this.raceElapsed < 15 ? pInfo.progress - 1 : pInfo.progress;
      }
    }

    const isLaunchPhase = effectiveRaceStarted && this.raceElapsed < 1.8;
    const nodeCount = this.racingNodes.length;
    const stuckTriggerSec = 1.2 / clamp(this.tuning.stuckRecoverySpeed, 0.3, 2.2);
    const launchMergeWeight = isLaunchPhase ? clamp(1.0 - (this.raceElapsed - 0.15) / 1.4, 0, 1) : 0;

    for (let i = 0; i < this.npcs.length; i++) {
      const npc = this.npcs[i];
      if (!npc.runtimeEnabled) continue;
      const ctrl = npc.controller;
      const profile = this.tuning.perNpc[npc.spec.id];
      npc.prevX = ctrl.pos.x;
      npc.prevZ = ctrl.pos.z;

      if (npc.rapier3DActive) {
        // Rival is currently sliding/spinning/tipping/flipping under Rapier's 3D solver.
        // Skip AI steering & Havok velocity override so the reaction plays out authentically.
        const wpIdx = findNearestWaypointIdx(npc.rapier3DPosX, npc.rapier3DPosZ, npc.trackIdx);
        const wp = TRACK_WAYPOINTS[wpIdx];
        if (wp) {
          const rightX = wp.tanZ;
          const rightZ = -wp.tanX;
          const dx = npc.rapier3DPosX - wp.x;
          const dz = npc.rapier3DPosZ - wp.z;
          const latOff = dx * rightX + dz * rightZ;
          const maxSafeLat = 8.4;
          if (Math.abs(latOff) > maxSafeLat) {
            const sideSign = Math.sign(latOff);
            const nx = -rightX * sideSign;
            const nz = -rightZ * sideSign;
            const clampX = wp.x + rightX * (sideSign * maxSafeLat) + wp.tanX * (dx * wp.tanX + dz * wp.tanZ);
            const clampZ = wp.z + rightZ * (sideSign * maxSafeLat) + wp.tanZ * (dx * wp.tanX + dz * wp.tanZ);
            const bImp = bounceRapierRival(npc.spec.id, nx, nz, clampX, clampZ);
            if (bImp > 1.8) {
              const sp = ctrl.pendingSpark;
              sp.active = true;
              sp.worldX = clampX;
              sp.worldY = Math.max(0.45, npc.rapier3DPosY);
              sp.worldZ = clampZ;
              sp.normalX = nx;
              sp.normalZ = nz;
              sp.carVx = npc.rapier3DVx;
              sp.carVz = npc.rapier3DVz;
              sp.deltaV = Math.max(2.6, bImp);
              sp.scrapeFactor = clamp(bImp / 10, 0.35, 1.0);
            }
          }
        }
        npc.lastInput.throttle = 0;
        npc.lastInput.brake = 0;
        npc.lastInput.steerInput = 0;
        npc.lastInput.handbrake = false;
        npc.lastInput.revBlip = false;
        continue;
      }

      if (!effectiveRaceStarted || nodeCount === 0) {
        npc.driveState = 'GRID_HOLD';
        npc.stuckTimer = 0;
        npc.recoveryTimer = 0;
        npc.postRecoveryTimer = 0;
        npc.lastInput.throttle = 0;
        npc.lastInput.brake = 0;
        npc.lastInput.steerInput = 0;
        npc.lastInput.handbrake = true;
        // Revs de grid no countdown: 1-2 rivais aceleram em seco (vibração + pop/fumaça no escape).
        npc.gridShudder = (Number.isFinite(npc.gridShudder) ? npc.gridShudder : 0) + safeDt;
        let revBlip = false;
        if (npc.gridRevEnabled && !isLaunchInstant) {
          const period = 2.35 + npc.spec.id * 0.33;
          npc.gridRevTimer =
            (Number.isFinite(npc.gridRevTimer) ? npc.gridRevTimer : 0) + safeDt;
          const phase = npc.gridRevTimer % period;
          revBlip = phase >= period - 0.52 && phase < period - 0.06;
        }
        if (npc.gridRevBlip && !revBlip) {
          // Dispara o pop/fumaça de escape em postPhysicsSync (após o decaimento de heatBurst).
          npc.gridPopPending = true;
        }
        npc.gridRevBlip = revBlip;
        npc.lastInput.revBlip = revBlip;
        npc.lastInput.slipstreamDraft = 0;
        ctrl.prePhysicsStep(safeDt, npc.lastInput, this.npcFlags);
        continue;
      }

      if (isLaunchInstant) {
        npc.lastInput.brake = 0;
        npc.lastInput.handbrake = false;
        npc.lastInput.throttle = 1.0;
      }

      // Smooth rubber-band: gentle catch-up when behind the player, optional ease-off when far ahead
      const npcTotalProg = npc.completedLaps + npc.lapProgress;
      const progDiff = this.playerTotalProgress - npcTotalProg; // > 0 => player is ahead of this NPC
      const gapSec = progDiff * 92.0;
      let paceTarget = 0;
      if (this.raceElapsed > 3.0) {
        // Late-race drama: on the final lap the chasers push harder (catch-up x1.25) and the
        // leader who is ahead eases a bit less, so the fight stays alive to the flag.
        const lateRace = clamp((this.raceElapsed - 150) / 40, 0, 1);
        const catchRaw = clamp((gapSec - 0.35) / 3.0, 0, 1);
        paceTarget += catchRaw * this.tuning.rubberBandStrength * 0.042 * (1 + lateRace * 0.25);
        if (this.tuning.slowdownWhenAhead > 0) {
          const aheadSec = -gapSec;
          const easeRaw = clamp((aheadSec - 0.8) / 5.0, 0, 1);
          paceTarget -= easeRaw * this.tuning.slowdownWhenAhead * 0.05 * (1 - lateRace * 0.3);
        }
      }
      npc.paceSmooth = damp(npc.paceSmooth, paceTarget, 0.5, safeDt);
      const paceBoost = clamp(npc.paceSmooth, -0.08, 0.09);
      if (Math.abs(paceBoost - npc.nemesisBoost) > 0.003) {
        npc.nemesisBoost = paceBoost;
        ctrl.setHandlingTuning(this.buildControllerHandlingTuning(npc, paceBoost));
      }

      // Personalidade de arrancada: janela curta de patinação (wheelspin) logo após a reação.
      const sinceReaction = this.raceElapsed - npc.launchDelay;
      const spinDur = Number.isFinite(npc.launchSpinDur) ? npc.launchSpinDur : 0;
      const wantLaunchSpin =
        isLaunchPhase &&
        spinDur > 0 &&
        sinceReaction > 0.02 &&
        sinceReaction < 0.02 + spinDur;
      if (wantLaunchSpin !== npc.launchSpinActive) {
        npc.launchSpinActive = wantLaunchSpin;
        ctrl.setHandlingTuning(this.buildControllerHandlingTuning(npc, paceBoost));
      }

      let trafficCount = 0;
      const pSlot = this.aiTrafficBuf[trafficCount++];
      pSlot.x = playerPos.x;
      pSlot.z = playerPos.z;
      pSlot.speed = playerPos.speed;
      pSlot.isPrimaryRival = true;
      for (let j = 0; j < this.npcs.length; j++) {
        if (i !== j && this.npcs[j].runtimeEnabled && trafficCount < this.aiTrafficBuf.length) {
          const oSlot = this.aiTrafficBuf[trafficCount++];
          oSlot.x = this.npcs[j].controller.pos.x;
          oSlot.z = this.npcs[j].controller.pos.z;
          oSlot.speed = this.npcs[j].controller.speed;
          oSlot.isPrimaryRival = false;
        }
      }

      const npcCornerSkill = profile?.cornerSkill ?? npc.spec.cornerSkill;
      const skillPace = 1.0 + (npcCornerSkill - 1.12) * 0.5;
      const modeGripFactor = this.tuning.driveMode === 'drift' ? 0.80 : 1.0;
      const cornerGripScale = clamp(
        Math.sqrt(
          this.tuning.lateralGripScale *
            this.tuning.cornerSkillScale *
            (profile?.cornerSkillScale ?? 1.0),
        ) *
          skillPace *
          0.928 *
          modeGripFactor *
          (1.0 + paceBoost),
        0.55,
        1.35,
      );
      const consistency = profile?.consistency ?? npc.spec.consistency;
      const errorRate =
        this.tuning.errorRateScale * 0.04 * clamp(1.5 - consistency, 0.25, 1.0);

      const aiOpts = this.aiOptsBuf;
      aiOpts.driveMode = this.tuning.driveMode;
      aiOpts.isLaunchPhase = isLaunchPhase;
      aiOpts.isLaunchInstant = isLaunchInstant;
      aiOpts.launchElapsed = this.raceElapsed;
      aiOpts.launchReactionSec = npc.launchDelay;
      aiOpts.launchRampSec = Number.isFinite(npc.launchRampSec) ? npc.launchRampSec : 0.3;
      aiOpts.launchBite = Number.isFinite(npc.launchBite) ? npc.launchBite : 0.9;
      aiOpts.allowStuckRecovery = !isLaunchPhase && this.raceElapsed > 2.5;
      aiOpts.stuckTriggerSec = stuckTriggerSec;
      aiOpts.preferredLane = profile?.preferredLane ?? npc.spec.preferredLane;
      aiOpts.launchMergeWeight = launchMergeWeight;
      aiOpts.aggression = profile?.aggression ?? npc.spec.aggression;
      aiOpts.defensiveness = profile?.defensiveness ?? npc.spec.defensiveness;
      aiOpts.brakingBias = profile?.brakingBias ?? npc.spec.brakingBias;
      aiOpts.baseTopSpeedMs = npc.isCustomSpec
        ? npcSpecTopSpeedMs(npc.vehicleSpec)
        : (profile?.baseTopSpeedMs ?? npc.spec.baseTopSpeedMs);
      aiOpts.plannerSpec = npc.isCustomSpec ? npc.vehicleSpec : null;
      aiOpts.speedProfile = npc.isCustomSpec ? npc.speedProfile : null;
      aiOpts.topSpeedScale = this.tuning.topSpeedScale * (profile?.topSpeedScale ?? 1.0);
      aiOpts.nemesisTopScale = 1.0 + paceBoost * 0.55;
      aiOpts.cornerGripScale = cornerGripScale;
      const brakeBaseDecel =
        (this.tuning.driveMode === 'drift' ? 13.5 : this.tuning.driveMode === 'sport' ? 16.8 : 15.5) *
        clamp(this.tuning.brakeForceScale, 0.55, 1.6);
      aiOpts.effDecelBase = brakeBaseDecel;
      aiOpts.trafficCount = trafficCount;
      aiOpts.consistency = consistency;
      aiOpts.errorRate = errorRate;
      aiOpts.paceBoost = paceBoost;
      aiOpts.avoidanceStrength = this.tuning.avoidanceStrength;
      this.computeCompetitiveAiInput(safeDt, ctrl, npc, npc.lastInput, aiOpts);
      ctrl.prePhysicsStep(safeDt, npc.lastInput, this.npcFlags);
    }
  }

  public computePlayerAutopilotInput(
    dt: number,
    playerCtrl: CarMechanicsController,
    outInput: CarInputState,
    flags: CarControlFlags,
    initialSteer?: number,
  ): void {
    const safeDt = Math.min(Math.max(dt, 1 / 240), 0.05);
    const nodes = this.racingNodes;
    if (nodes.length === 0) {
      outInput.throttle = 0;
      outInput.brake = 0.5;
      outInput.steerInput = 0;
      outInput.handbrake = false;
      outInput.revBlip = false;
      outInput.slipstreamDraft = 0;
      return;
    }

    if (this.playerAiElapsed === 0) {
      this.playerAiState.lastInput.steerInput = clamp(initialSteer ?? outInput.steerInput, -1, 1);
      this.playerAiState.lastInput.brake = clamp(outInput.brake, 0, 1);
      this.playerAiState.lastInput.throttle = clamp(outInput.throttle, 0, 1);
      this.playerAiState.lastInput.handbrake = false;
      this.playerAiState.lastInput.revBlip = false;
      this.playerAiState.lastInput.slipstreamDraft = 0;
      this.playerAiState.passOffset = null;
      this.playerAiState.passSide = 0;
      this.playerAiState.passLockTimer = 0;
      this.playerAiState.defendOffset = 0;
      this.playerAiState.defendLockTimer = 0;
      this.playerAiState.slipstreamTimer = 0;
      this.playerAiState.inPlayerSlipstreamTimer = 0;
      this.playerAiState.stuckTimer = 0;
      this.playerAiState.recoveryTimer = 0;
      this.playerAiState.postRecoveryTimer = 0;
      this.playerAiState.nodeIdx = findNearestRacingNodeIdx(
        nodes,
        playerCtrl.pos.x,
        playerCtrl.pos.z,
        this.playerWpHint,
      );
      const initNode = nodes[this.playerAiState.nodeIdx];
      const initAlong =
        (playerCtrl.pos.x - initNode.x) * initNode.tanX +
        (playerCtrl.pos.z - initNode.z) * initNode.tanZ;
      const initS =
        (((initNode.s + initAlong) % this.totalLineLen) + this.totalLineLen) % this.totalLineLen;
      sampleRacingLineAtS(nodes, this.totalLineLen, initS, this.currSampleBuf);
      this.playerAiState.tacticalLaneOffset = clamp(
        (playerCtrl.pos.x - this.currSampleBuf.x) * this.currSampleBuf.rightX +
          (playerCtrl.pos.z - this.currSampleBuf.z) * this.currSampleBuf.rightZ,
        -6.0,
        6.0,
      );
    }
    this.playerAiElapsed += safeDt;

    let trafficCount = 0;
    for (let j = 0; j < this.npcs.length; j++) {
      if (this.npcs[j].runtimeEnabled && trafficCount < this.aiTrafficBuf.length) {
        const slot = this.aiTrafficBuf[trafficCount++];
        slot.x = this.npcs[j].controller.pos.x;
        slot.z = this.npcs[j].controller.pos.z;
        slot.speed = this.npcs[j].controller.speed;
        slot.isPrimaryRival = false;
      }
    }

    const tune = playerCtrl.getHandlingTuning();
    const isDriftMode = flags.driveMode === 'drift';
    const isSportMode = flags.driveMode === 'sport';
    const modePeakLat = isDriftMode
      ? playerCtrl.spec.peakLatAccel.drift
      : isSportMode
        ? playerCtrl.spec.peakLatAccel.sport
        : playerCtrl.spec.peakLatAccel.normal;
    const playerLatCap = modePeakLat * tune.lateralGripScale;
    const playerGripRatio = Math.sqrt(Math.max(0.25, playerLatCap / 28.8678));
    const cornerGripScale = clamp(playerGripRatio * 0.98, 0.58, 1.0);
    const specTopSpeed =
      (playerCtrl.spec.gearMaxSpeeds[playerCtrl.spec.gearMaxSpeeds.length - 1] ?? 64.5) *
      (isSportMode ? 1.05 : 1.0);

    const aiOpts = this.aiOptsBuf;
    aiOpts.driveMode = flags.driveMode;
    aiOpts.isLaunchPhase = false;
    aiOpts.isLaunchInstant = false;
    aiOpts.allowStuckRecovery = this.playerAiElapsed > 0.6;
    aiOpts.stuckTriggerSec = 1.1;
    aiOpts.preferredLane = 0;
    aiOpts.launchMergeWeight = 0;
    aiOpts.aggression = 0.96;
    aiOpts.defensiveness = 0.90;
    aiOpts.brakingBias = 1.12;
    aiOpts.baseTopSpeedMs = specTopSpeed;
    aiOpts.topSpeedScale = tune.topSpeedScale;
    aiOpts.nemesisTopScale = 1.0;
    aiOpts.cornerGripScale = cornerGripScale;
    aiOpts.effDecelBase = (isSportMode ? 16.8 : 15.5) * clamp(tune.brakeForceScale, 0.55, 1.6);
    aiOpts.trafficCount = trafficCount;
    aiOpts.launchElapsed = 0;
    aiOpts.launchReactionSec = 0;
    aiOpts.consistency = 0.98;
    aiOpts.errorRate = 0;
    aiOpts.paceBoost = 0;
    aiOpts.avoidanceStrength = this.tuning.avoidanceStrength;
    aiOpts.plannerSpec = null;
    aiOpts.speedProfile = null;
    this.computeCompetitiveAiInput(
      safeDt,
      playerCtrl,
      this.playerAiState,
      this.playerAiState.lastInput,
      aiOpts,
    );

    outInput.throttle = this.playerAiState.lastInput.throttle;
    outInput.brake = this.playerAiState.lastInput.brake;
    outInput.steerInput = this.playerAiState.lastInput.steerInput;
    outInput.handbrake = this.playerAiState.lastInput.handbrake;
    outInput.revBlip = this.playerAiState.lastInput.revBlip;
    outInput.slipstreamDraft = this.playerAiState.lastInput.slipstreamDraft;
  }

  public postPhysicsSync(dt: number) {
    const safeDt = Math.min(dt, 0.05);
    const n = TRACK_WAYPOINTS.length;

    for (let i = 0; i < this.npcs.length; i++) {
      const npc = this.npcs[i];
      if (!npc.runtimeEnabled) continue;
      const ctrl = npc.controller;
      if (npc.rapier3DActive) {
        // Apply exact full 3D Rapier rigid-body quaternion pivoted around chassis center of mass
        const qx = npc.rapier3DQuat[0];
        const qy = npc.rapier3DQuat[1];
        const qz = npc.rapier3DQuat[2];
        const qw = npc.rapier3DQuat[3];
        const c = -npc.rapier3DCenterLocalY;
        const offX = 2 * (qx * qy - qw * qz) * c;
        const offY = (1 - 2 * (qx * qx + qz * qz)) * c;
        const offZ = 2 * (qy * qz + qw * qx) * c;
        const groundY = driveSurfaceHeightAtToRef(
          npc.rapier3DPosX,
          npc.rapier3DPosZ,
          _npcGroundSample,
        ).y;
        const centerWorldY = Math.max(groundY + 0.35, npc.rapier3DPosY);
        ctrl.rig.root.position.set(
          npc.rapier3DPosX + offX,
          centerWorldY + offY,
          npc.rapier3DPosZ + offZ,
        );
        if (ctrl.rig.root.rotationQuaternion) {
          ctrl.rig.root.rotationQuaternion.set(qx, qy, qz, qw);
        }
        // Keep contact shadow flat on the asphalt underneath the airborne / flipping rival
        if (npc.blobShadow.parent !== null) {
          npc.blobShadow.parent = null;
        }
        npc.blobShadow.position.set(npc.rapier3DPosX, groundY + 0.03, npc.rapier3DPosZ);
        if (npc.blobShadow.rotationQuaternion) {
          npc.blobShadow.rotationQuaternion.set(0, Math.sin(npc.rapier3DYaw * 0.5), 0, Math.cos(npc.rapier3DYaw * 0.5));
        }
        npc.heatBurst = Math.max(0, npc.heatBurst - safeDt * 3.8);
        npc.trackIdx = findNearestWaypointIdx(npc.rapier3DPosX, npc.rapier3DPosZ, npc.trackIdx);
        const rawU = (npc.trackIdx / n - FINISH_T + 1) % 1;
        npc.lapProgress =
          npc.completedLaps === 0 && npc.checkpointMask === 0 && rawU > 0.9 ? rawU - 1 : rawU;
        npc.prevLapProgress = rawU;
        continue;
      }

      const telemetry = ctrl.postPhysicsSync(safeDt, npc.lastInput, this.npcFlags, this.isSoftwareGl, true);
      npc.lastRpm = telemetry.rpm;
      // Rev no grid: microtremor visual da carroceria enquanto o motor sobe de giro (sem tocar na física).
      if (npc.gridRevBlip && ctrl.rig.bodyShell) {
        const shudder = clamp((npc.lastRpm - 1200) / 4200, 0, 1);
        if (shudder > 0.01) {
          const ph = (Number.isFinite(npc.gridShudder) ? npc.gridShudder : 0) * 56.0;
          ctrl.rig.bodyShell.position.y += Math.sin(ph) * 0.004 * shudder;
          ctrl.rig.bodyShell.rotation.x += Math.sin(ph * 1.13 + 0.7) * 0.0032 * shudder;
          ctrl.rig.bodyShell.rotation.z += Math.sin(ph * 0.87 + 1.9) * 0.0022 * shudder;
        }
      }
      npc.backfireCooldown = Math.max(0, npc.backfireCooldown - safeDt);
      const npcShiftPop =
        (telemetry.gear > npc.lastGear && npc.lastInput.throttle > 0.32) ||
        (telemetry.gear > 0 && npc.lastGear > 0 && telemetry.gear < npc.lastGear && telemetry.rpm > 2800);
      const npcLiftPop =
        npc.prevThrottle > 0.42 &&
        npc.lastInput.throttle <= 0.14 &&
        telemetry.rpm > 3700 &&
        npc.backfireCooldown <= 0;
      if (npcShiftPop || npcLiftPop) {
        npc.heatBurst = 1.0;
        npc.backfireCooldown = 0.25;
      } else {
        npc.heatBurst = Math.max(0, npc.heatBurst - safeDt * 3.8);
      }
      if (npc.gridPopPending) {
        npc.gridPopPending = false;
        npc.heatBurst = 1.0;
      }
      npc.prevThrottle = npc.lastInput.throttle;
      npc.lastGear = telemetry.gear;

      const groundDeltaY =
        driveSurfaceHeightAtToRef(ctrl.pos.x, ctrl.pos.z, _npcGroundSample).y - ctrl.rig.root.position.y;
      npc.blobShadow.position.y = Math.max(-0.08, groundDeltaY + 0.02);

      npc.trackIdx = findNearestWaypointIdx(ctrl.pos.x, ctrl.pos.z, npc.trackIdx);
      // npc.nodeIdx is refreshed at the start of the next prePhysicsStep AI update;
      // re-running the node search here only duplicated the same window scan.
      const rawU = (npc.trackIdx / n - FINISH_T + 1) % 1;
      if (npc.prevLapProgress > 0.9 && rawU < 0.15 && npc.checkpointMask === 0b111) {
        npc.completedLaps += 1;
        npc.checkpointMask = 0;
      } else if (npc.completedLaps === 0 && npc.prevLapProgress > 0.9 && rawU < 0.15) {
        npc.checkpointMask = 0;
      }
      if (rawU >= 0.2 && rawU < 0.45) npc.checkpointMask |= 0b001;
      if (rawU >= 0.45 && rawU < 0.7 && (npc.checkpointMask & 0b001)) npc.checkpointMask |= 0b010;
      if (rawU >= 0.7 && (npc.checkpointMask & 0b010)) npc.checkpointMask |= 0b100;

      npc.lapProgress =
        npc.completedLaps === 0 && npc.checkpointMask === 0 && rawU > 0.9 ? rawU - 1 : rawU;
      npc.prevLapProgress = rawU;
    }
  }

  public getCarMeshCount(): number {
    let total = 0;
    for (let i = 0; i < this.npcs.length; i++) {
      total += this.npcs[i].controller.rig.root.getChildMeshes(false).length;
    }
    return total;
  }

  public getCarMeshes(): AbstractMesh[] {
    const out: AbstractMesh[] = [];
    for (let i = 0; i < this.npcs.length; i++) {
      const meshes = this.npcs[i].controller.rig.root.getChildMeshes(false);
      for (let j = 0; j < meshes.length; j++) {
        out.push(meshes[j]);
      }
    }
    return out;
  }

  public getExhaustSources(): ExhaustVehicleSource[] {
    let outIdx = 0;
    for (let i = 0; i < this.npcs.length; i++) {
      const n = this.npcs[i];
      if (!n.runtimeEnabled) continue;
      const ctrl = n.controller;
      const rpmNorm = clamp((n.lastRpm - 750) / 5750, 0.05, 1.0);
      let entry = this.exhaustSourcesBuf[outIdx];
      if (!entry || this.exhaustOwners[outIdx] !== n) {
        this.exhaustOwners[outIdx] = n;
        if (!entry) {
          entry = {
            id: n.audioTag,
            bodyShell: ctrl.rig.bodyShell,
            root: ctrl.rig.root,
            speed: ctrl.speed,
            rpmNorm,
            throttle: n.lastInput.throttle,
            heatBurst: n.heatBurst,
            isPlayer: false,
            exhaustTipOffsets: ctrl.spec.exhaustTips,
            exhaustPipeDiameter: ctrl.spec.exhaustPipeDiameter,
          };
          this.exhaustSourcesBuf[outIdx] = entry;
        } else {
          entry.id = n.audioTag;
          entry.bodyShell = ctrl.rig.bodyShell;
          entry.root = ctrl.rig.root;
          entry.speed = ctrl.speed;
          entry.rpmNorm = rpmNorm;
          entry.throttle = n.lastInput.throttle;
          entry.heatBurst = n.heatBurst;
          entry.exhaustTipOffsets = ctrl.spec.exhaustTips;
          entry.exhaustPipeDiameter = ctrl.spec.exhaustPipeDiameter;
        }
      } else {
        entry.speed = ctrl.speed;
        entry.rpmNorm = rpmNorm;
        entry.throttle = n.lastInput.throttle;
        entry.heatBurst = n.heatBurst;
      }
      outIdx++;
    }
    this.exhaustSourcesBuf.length = outIdx;
    return this.exhaustSourcesBuf;
  }

  /** Fontes de fumaça/poeira de pneu dos NPCs (mesma telemetria física do jogador). */
  public getTireSmokeSources(): TireSmokeVehicleSource[] {
    let outIdx = 0;
    for (let i = 0; i < this.npcs.length; i++) {
      const n = this.npcs[i];
      if (!n.runtimeEnabled) continue;
      const ctrl = n.controller;
      const spec = ctrl.spec;
      let entry = this.tireSourcesBuf[outIdx];
      if (!entry || this.tireOwners[outIdx] !== n) {
        this.tireOwners[outIdx] = n;
        if (!entry) {
          entry = {
            id: n.audioTag,
            root: ctrl.rig.root,
            isPlayer: false,
            speed: ctrl.speed,
            latVel: ctrl.latVel,
            throttle: n.lastInput.throttle,
            brake: n.lastInput.brake,
            handbrake: n.lastInput.handbrake,
            frontHalfTrack: spec.frontHalfTrack,
            rearHalfTrack: spec.rearHalfTrack,
            frontTireZ: spec.frontTireZ,
            rearTireZ: spec.rearTireZ,
            frontHalfTireW: spec.frontHalfTireW,
            rearHalfTireW: spec.rearHalfTireW,
            frontLatSlip: ctrl.tireFrontLatSlip,
            rearLatSlip: ctrl.tireRearLatSlip,
            frontLongSlip: ctrl.tireFrontLongSlip,
            rearLongSlip: ctrl.tireRearLongSlip,
            frontGripUse: ctrl.tireFrontGripUse,
            rearGripUse: ctrl.tireRearGripUse,
            tireHeatFront: ctrl.tireHeatFront,
            tireHeatRear: ctrl.tireHeatRear,
          };
          this.tireSourcesBuf[outIdx] = entry;
        }
      }
      entry.root = ctrl.rig.root;
      entry.speed = ctrl.speed;
      entry.latVel = ctrl.latVel;
      entry.throttle = n.lastInput.throttle;
      entry.brake = n.lastInput.brake;
      entry.handbrake = n.lastInput.handbrake;
      entry.frontLatSlip = ctrl.tireFrontLatSlip;
      entry.rearLatSlip = ctrl.tireRearLatSlip;
      entry.frontLongSlip = ctrl.tireFrontLongSlip;
      entry.rearLongSlip = ctrl.tireRearLongSlip;
      entry.frontGripUse = ctrl.tireFrontGripUse;
      entry.rearGripUse = ctrl.tireRearGripUse;
      entry.tireHeatFront = ctrl.tireHeatFront;
      entry.tireHeatRear = ctrl.tireHeatRear;
      outIdx++;
    }
    this.tireSourcesBuf.length = outIdx;
    return this.tireSourcesBuf;
  }

  public getSkidSources(): SkidVehicleSource[] {
    let outIdx = 0;
    for (let i = 0; i < this.npcs.length; i++) {
      const n = this.npcs[i];
      if (!n.runtimeEnabled) continue;
      const ctrl = n.controller;
      let entry = this.skidSourcesBuf[outIdx];
      if (!entry || this.skidOwners[outIdx] !== n) {
        this.skidOwners[outIdx] = n;
        if (!entry) {
          entry = {
            id: n.audioTag,
            root: ctrl.rig.root,
            speed: ctrl.speed,
            slipRatio: ctrl.slipRatio,
            brake: n.lastInput.brake,
            handbrake: n.lastInput.handbrake,
            isPlayer: false,
            tireWidth: ctrl.spec.rearHalfTireW * 2,
            rearTireOffsets: ctrl.spec.rearTireSmokeOffsets,
          };
          this.skidSourcesBuf[outIdx] = entry;
        } else {
          entry.id = n.audioTag;
          entry.root = ctrl.rig.root;
          entry.speed = ctrl.speed;
          entry.slipRatio = ctrl.slipRatio;
          entry.brake = n.lastInput.brake;
          entry.handbrake = n.lastInput.handbrake;
          entry.tireWidth = ctrl.spec.rearHalfTireW * 2;
          entry.rearTireOffsets = ctrl.spec.rearTireSmokeOffsets;
        }
      } else {
        entry.speed = ctrl.speed;
        entry.slipRatio = ctrl.slipRatio;
        entry.brake = n.lastInput.brake;
        entry.handbrake = n.lastInput.handbrake;
      }
      outIdx++;
    }
    this.skidSourcesBuf.length = outIdx;
    return this.skidSourcesBuf;
  }

  public getPendingSparks(): CollisionSparkEvent[] {
    let count = 0;
    for (let i = 0; i < this.npcs.length; i++) {
      if (!this.npcs[i].runtimeEnabled) continue;
      const sp = this.npcs[i].controller.pendingSpark;
      if (sp.active) {
        this.sparkEventsBuf[count++] = sp;
      }
    }
    this.sparkEventsBuf.length = count;
    return this.sparkEventsBuf;
  }

  public getRapierRivals(): RapierRivalSyncInput[] {
    let outIdx = 0;
    for (let i = 0; i < this.npcs.length; i++) {
      const n = this.npcs[i];
      if (!n.runtimeEnabled) continue;
      const ctrl = n.controller;
      const cmdVel = ctrl.getCommandedVelocity();
      const halfW = Math.max(0.80, Math.min(1.28, ctrl.spec.physBoxSize[0] * 0.5));
      // Full cabin roof height so flipped rivals rest cleanly on their roof without sinking into asphalt
      const halfH = Math.max(0.56, Math.min(0.80, ctrl.spec.physBoxSize[1] * 0.52));
      const halfL = Math.max(1.85, Math.min(2.75, ctrl.spec.physBoxSize[2] * 0.48));
      const groundY = driveSurfaceHeightAtToRef(ctrl.pos.x, ctrl.pos.z, _npcGroundSample).y;
      let entry = this.rapierRivalsBuf[outIdx];
      if (!entry) {
        entry = {
          id: n.spec.id,
          x: ctrl.pos.x,
          y: groundY,
          z: ctrl.pos.z,
          yaw: ctrl.yaw,
          vx: cmdVel.vx,
          vz: cmdVel.vz,
          yawRate: ctrl.yawRate,
          mass: ctrl.spec.mass,
          halfW,
          halfH,
          halfL,
        };
        this.rapierRivalsBuf[outIdx] = entry;
      } else {
        entry.id = n.spec.id;
        entry.x = ctrl.pos.x;
        entry.y = groundY;
        entry.z = ctrl.pos.z;
        entry.yaw = ctrl.yaw;
        entry.vx = cmdVel.vx;
        entry.vz = cmdVel.vz;
        entry.yawRate = ctrl.yawRate;
        entry.mass = ctrl.spec.mass;
        entry.halfW = halfW;
        entry.halfH = halfH;
        entry.halfL = halfL;
      }
      outIdx++;
    }
    this.rapierRivalsBuf.length = outIdx;
    return this.rapierRivalsBuf;
  }

  public applyRapierImpulses(impulses: readonly RapierRivalImpulse[], dt = 1 / 60): void {
    const safeDt = Math.min(0.05, Math.max(1 / 240, dt));
    // Clear stale sparks from rivals currently controlled by Rapier 3D
    for (let j = 0; j < this.npcs.length; j++) {
      const n = this.npcs[j];
      if (n.rapier3DActive) {
        n.controller.pendingSpark.active = false;
        n.rapier3DSparkCooldown = Math.max(0, n.rapier3DSparkCooldown - safeDt);
        n.rapier3DSmokeCooldown = Math.max(0, n.rapier3DSmokeCooldown - safeDt);
      }
    }

    for (let i = 0; i < impulses.length; i++) {
      const imp = impulses[i];
      for (let j = 0; j < this.npcs.length; j++) {
        const n = this.npcs[j];
        if (!n.runtimeEnabled || n.spec.id !== imp.id) continue;
        const ctrl = n.controller;

        if (imp.recovered) {
          n.rapier3DActive = false;
          n.rapier3DScrape = 0;
          if (n.blobShadow.parent !== ctrl.rig.root) {
            n.blobShadow.parent = ctrl.rig.root;
          }
          n.blobShadow.position.set(0, 0.02, 0);
          if (n.blobShadow.rotationQuaternion) {
            n.blobShadow.rotationQuaternion.set(0, 0, 0, 1);
          }
          ctrl.syncExternalPose(imp.x, imp.z, imp.yaw, 0.72);
          n.postRecoveryTimer = 0.85;
          break;
        }

        if (imp.isDynamic3D) {
          n.rapier3DActive = true;
          n.rapier3DPosX = imp.x;
          n.rapier3DPosY = imp.y;
          n.rapier3DPosZ = imp.z;
          n.rapier3DQuat[0] = imp.quat[0];
          n.rapier3DQuat[1] = imp.quat[1];
          n.rapier3DQuat[2] = imp.quat[2];
          n.rapier3DQuat[3] = imp.quat[3];
          n.rapier3DCenterLocalY = imp.centerLocalY;
          n.rapier3DVx = imp.vx;
          n.rapier3DVy = imp.vy;
          n.rapier3DVz = imp.vz;
          n.rapier3DYaw = imp.yaw;
          n.rapier3DYawRate = imp.yawRate;
          n.rapier3DScrape = imp.scrapeIntensity;
          n.rapier3DScrapeX = imp.scrapeX;
          n.rapier3DScrapeY = imp.scrapeY;
          n.rapier3DScrapeZ = imp.scrapeZ;

          const groundY = driveSurfaceHeightAtToRef(imp.x, imp.z, _npcGroundSample).y;
          ctrl.pos.set(imp.x, groundY, imp.z);
          ctrl.yaw = imp.yaw;
          const sinY = Math.sin(imp.yaw);
          const cosY = Math.cos(imp.yaw);
          ctrl.speed = imp.vx * sinY + imp.vz * cosY;
          ctrl.latVel = imp.vx * cosY - imp.vz * sinY;
          ctrl.yawRate = imp.yawRate;

          // Emit real contact sparks on impact OR continuous metallic scrape sparks when roof/side drags
          const sp = ctrl.pendingSpark;
          if (imp.impactSpeed > 1.6) {
            const invImp = 1 / Math.max(0.01, imp.impactSpeed);
            sp.active = true;
            sp.worldX = imp.contactX;
            sp.worldY = imp.contactY;
            sp.worldZ = imp.contactZ;
            sp.normalX = -imp.dvx * invImp;
            sp.normalZ = -imp.dvz * invImp;
            sp.carVx = imp.vx;
            sp.carVz = imp.vz;
            sp.deltaV = Math.max(2.6, imp.impactSpeed);
            sp.scrapeFactor = Math.min(1, Math.max(0.35, imp.impactSpeed / 10));
            n.rapier3DSparkCooldown = 0.036;
          } else if (imp.scrapeIntensity > 0.08 && n.rapier3DSparkCooldown <= 0) {
            const spd = Math.hypot(imp.vx, imp.vz);
            const invSpd = spd > 0.5 ? 1 / spd : 0;
            const sideSign = Math.random() < 0.5 ? -1 : 1;
            sp.active = true;
            sp.worldX = imp.scrapeX;
            sp.worldY = imp.scrapeY;
            sp.worldZ = imp.scrapeZ;
            sp.normalX = -imp.vx * invSpd * 0.7 + imp.vz * invSpd * 0.35 * sideSign;
            sp.normalZ = -imp.vz * invSpd * 0.7 - imp.vx * invSpd * 0.35 * sideSign;
            sp.carVx = imp.vx;
            sp.carVz = imp.vz;
            sp.deltaV = Math.max(imp.groundImpactSpeed, 2.2 + spd * 0.38);
            sp.scrapeFactor = Math.min(1, 0.45 + imp.scrapeIntensity * 0.55);
            n.rapier3DSparkCooldown = 0.04;
          }
          break;
        }

        // Light flat contact nudge (below 3D flip/spin threshold)
        ctrl.applyExternalImpulse(imp.dvx, imp.dvz, imp.dYawRate);
        if (imp.impactSpeed > 1.4) {
          const sp = ctrl.pendingSpark;
          const cmdVel = ctrl.getCommandedVelocity();
          sp.active = true;
          sp.worldX = imp.contactX;
          sp.worldY = imp.contactY;
          sp.worldZ = imp.contactZ;
          sp.normalX = -imp.dvx / Math.max(0.01, imp.impactSpeed);
          sp.normalZ = -imp.dvz / Math.max(0.01, imp.impactSpeed);
          sp.carVx = cmdVel.vx;
          sp.carVz = cmdVel.vz;
          sp.deltaV = imp.impactSpeed;
          sp.scrapeFactor = Math.min(1, imp.impactSpeed / 10);
        }
        break;
      }
    }
  }

  /** Collect dusty/burnt-metal smoke puffs for rivals currently scraping roof, sides, or bumpers in Rapier. */
  public getRapierScrapeSmoke(): Array<{
    x: number;
    y: number;
    z: number;
    vx: number;
    vz: number;
    intensity: number;
  }> {
    let count = 0;
    for (let i = 0; i < this.npcs.length; i++) {
      const n = this.npcs[i];
      if (!n.runtimeEnabled || !n.rapier3DActive) continue;
      if (n.rapier3DScrape <= 0.12 || n.rapier3DSmokeCooldown > 0) continue;
      n.rapier3DSmokeCooldown = 0.052;
      let entry = this.scrapeSmokeBuf[count];
      if (!entry) {
        entry = {
          x: n.rapier3DScrapeX,
          y: n.rapier3DScrapeY,
          z: n.rapier3DScrapeZ,
          vx: n.rapier3DVx,
          vz: n.rapier3DVz,
          intensity: n.rapier3DScrape,
        };
        this.scrapeSmokeBuf[count] = entry;
      } else {
        entry.x = n.rapier3DScrapeX;
        entry.y = n.rapier3DScrapeY;
        entry.z = n.rapier3DScrapeZ;
        entry.vx = n.rapier3DVx;
        entry.vz = n.rapier3DVz;
        entry.intensity = n.rapier3DScrape;
      }
      count++;
    }
    this.scrapeSmokeBuf.length = count;
    return this.scrapeSmokeBuf;
  }

  public getDestructibleColliders(): DestructibleVehicleCollider[] {
    let outIdx = 0;
    for (let i = 0; i < this.npcs.length; i++) {
      const n = this.npcs[i];
      if (!n.runtimeEnabled) continue;
      const ctrl = n.controller;
      const cmdVel = ctrl.getCommandedVelocity();
      let entry = this.destructibleCollidersBuf[outIdx];
      if (!entry) {
        entry = {
          id: n.spec.id,
          x: ctrl.pos.x,
          z: ctrl.pos.z,
          prevX: n.prevX,
          prevZ: n.prevZ,
          yaw: ctrl.yaw,
          speed: ctrl.speed,
          vx: cmdVel.vx,
          vz: cmdVel.vz,
        };
        this.destructibleCollidersBuf[outIdx] = entry;
      } else {
        entry.id = n.spec.id;
        entry.x = ctrl.pos.x;
        entry.z = ctrl.pos.z;
        entry.prevX = n.prevX;
        entry.prevZ = n.prevZ;
        entry.yaw = ctrl.yaw;
        entry.speed = ctrl.speed;
        entry.vx = cmdVel.vx;
        entry.vz = cmdVel.vz;
      }
      outIdx++;
    }
    this.destructibleCollidersBuf.length = outIdx;
    return this.destructibleCollidersBuf;
  }

  public applyPropSlowdown(
    npcId: number,
    speedFactor: number,
    flatLossMs: number,
    lateralOffsetNorm = 0,
    joltStrength = 0.6,
  ) {
    const npc = this.npcs.find((n: NpcCarInstance) => n.spec.id === npcId && n.runtimeEnabled);
    if (!npc) return;
    npc.controller.applyPropImpact(speedFactor, flatLossMs, lateralOffsetNorm, joltStrength);
  }

  public getPlayerSlipstreamDraft(
    x: number,
    z: number,
    wpIdxHint: number,
    speedMs: number,
  ): number {
    if (speedMs < 12.0 || this.npcs.length === 0) return 0;
    const idx = findNearestWaypointIdx(x, z, wpIdxHint);
    const wp = TRACK_WAYPOINTS[idx];
    let bestDraft = 0;
    for (let i = 0; i < this.npcs.length; i++) {
      if (!this.npcs[i].runtimeEnabled) continue;
      const npcPos = this.npcs[i].controller.pos;
      const dx = npcPos.x - x;
      const dz = npcPos.z - z;
      const ahead = dx * wp.tanX + dz * wp.tanZ;
      const latDiff = Math.abs(dx * wp.rightX + dz * wp.rightZ);
      if (ahead >= 3.5 && ahead <= 28.0 && latDiff < 2.2) {
        const distFactor = ahead <= 16.0 ? 1.0 : clamp(1.0 - (ahead - 16.0) / 12.0, 0.25, 1.0);
        const latFactor = clamp(1.0 - latDiff / 2.2, 0.25, 1.0);
        const speedFactor = clamp((speedMs - 12.0) / 16.0, 0.35, 1.0);
        const draft = distFactor * latFactor * speedFactor;
        if (draft > bestDraft) bestDraft = draft;
      }
    }
    return bestDraft;
  }

  public getTelemetryDots(): NpcTelemetryDot[] {
    let outIdx = 0;
    for (let i = 0; i < this.npcs.length; i++) {
      const n = this.npcs[i];
      if (!n.runtimeEnabled) continue;
      const profile = this.tuning.perNpc[n.spec.id];
      const totalProgress = n.completedLaps + n.lapProgress;
      let entry = this.telemetryDotsBuf[outIdx];
      if (!entry) {
        entry = {
          id: n.spec.id,
          name: profile?.name ?? n.spec.name,
          colorHex: profile?.cssHex ?? n.spec.cssHex,
          posX: n.controller.pos.x,
          posZ: n.controller.pos.z,
          yawRad: n.controller.yaw,
          totalProgress,
        };
        this.telemetryDotsBuf[outIdx] = entry;
      } else {
        entry.id = n.spec.id;
        entry.name = profile?.name ?? n.spec.name;
        entry.colorHex = profile?.cssHex ?? n.spec.cssHex;
        entry.posX = n.controller.pos.x;
        entry.posZ = n.controller.pos.z;
        entry.yawRad = n.controller.yaw;
        entry.totalProgress = totalProgress;
      }
      outIdx++;
    }
    this.telemetryDotsBuf.length = outIdx;
    return this.telemetryDotsBuf;
  }

  public getLeaderPose(): {
    x: number;
    y: number;
    z: number;
    yaw: number;
    id: number;
    name: string;
    colorHex: string;
  } | null {
    let leader: (typeof this.npcs)[number] | null = null;
    let bestProg = -Infinity;
    for (let i = 0; i < this.npcs.length; i++) {
      const n = this.npcs[i];
      if (!n.runtimeEnabled) continue;
      const totalProg = n.completedLaps + n.lapProgress;
      if (totalProg > bestProg) {
        bestProg = totalProg;
        leader = n;
      }
    }
    if (!leader) return null;
    const profile = this.tuning.perNpc[leader.spec.id];
    return {
      x: leader.controller.pos.x,
      y: leader.controller.pos.y,
      z: leader.controller.pos.z,
      yaw: leader.controller.yaw,
      id: leader.spec.id,
      name: profile?.name ?? leader.spec.name,
      colorHex: profile?.cssHex ?? leader.spec.cssHex,
    };
  }

  public getAudioSources(): NpcAudioSource[] {
    let outIdx = 0;
    for (let i = 0; i < this.npcs.length; i++) {
      const n = this.npcs[i];
      if (!n.runtimeEnabled) continue;
      const ctrl = n.controller;
      const cmdVel = ctrl.getCommandedVelocity();
      let entry = this.audioSourcesBuf[outIdx];
      if (!entry) {
        entry = {
          id: n.spec.id,
          posX: ctrl.pos.x,
          posY: ctrl.pos.y,
          posZ: ctrl.pos.z,
          vx: cmdVel.vx,
          vz: cmdVel.vz,
          rpm: n.lastRpm,
          throttle: n.lastInput.throttle,
        };
        this.audioSourcesBuf[outIdx] = entry;
      } else {
        entry.id = n.spec.id;
        entry.posX = ctrl.pos.x;
        entry.posY = ctrl.pos.y;
        entry.posZ = ctrl.pos.z;
        entry.vx = cmdVel.vx;
        entry.vz = cmdVel.vz;
        entry.rpm = n.lastRpm;
        entry.throttle = n.lastInput.throttle;
      }
      outIdx++;
    }
    this.audioSourcesBuf.length = outIdx;
    return this.audioSourcesBuf;
  }

  public dispose() {
    for (const npc of this.npcs) {
      npc.blobShadow.dispose();
      npc.controller.dispose();
    }
    this.npcs = [];
    this.exhaustSourcesBuf = [];
    this.tireSourcesBuf = [];
    this.skidSourcesBuf = [];
    this.exhaustOwners = [];
    this.tireOwners = [];
    this.skidOwners = [];
    this.sparkEventsBuf = [];
    this.destructibleCollidersBuf = [];
    this.telemetryDotsBuf = [];
    this.audioSourcesBuf = [];
  }
}
